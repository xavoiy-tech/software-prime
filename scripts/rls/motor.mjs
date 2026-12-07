// Motor do teste de permissões (T-04): executa os casos contra a homologação e devolve só PROBLEMAS em texto
// (tabela, perfil, operação, esperado, obtido e código de erro). Nunca devolve nem imprime dado de linha (R8).
// Nenhuma escrita é gravada: ver resultado.mjs. Se uma escrita der sucesso, o motor liga `estado.gravou`, para as
// escritas seguintes e o teste falha.

import { NOME_PERFIL, PERFIS } from './perfis.mjs'
import {
  classificar,
  conferirExclusao,
  conferirIsolamento,
  funcaoNaoEncontrada,
  NEGADO,
  PERMITIDO,
  tabelaNaoEncontrada,
} from './resultado.mjs'

export const ZERO_UUID = '00000000-0000-0000-0000-000000000000'
const AVISO_PROVISORIO = ' [célula provisória (T-20 #10): se a Fernanda mudar a resposta, mude a matriz, não o teste]'

export const criarEstado = () => ({ gravou: false })

const NOME_OPERACAO = { select: 'ler', insert: 'inserir', update: 'alterar', delete: 'excluir', rpc: 'chamar' }

function linhaProblema({ onde, perfil, operacao, esperado, obtido, detalhe, provisorio }) {
  return (
    `${onde} | ${NOME_PERFIL[perfil]} | ${NOME_OPERACAO[operacao]} | esperado: ${esperado} | obtido: ${obtido} (${detalhe})` +
    (provisorio ? AVISO_PROVISORIO : '')
  )
}

/** Lê a linha-alvo da alteração como a coordenação (a "testemunha"). */
async function lerAlvo(coordenacao, caso) {
  let consulta = coordenacao.from(caso.tabela).select(caso.chave)
  if (caso.alvoFiltro) consulta = consulta.match(caso.alvoFiltro)
  return consulta.limit(1)
}

/** Executa uma operação do caso como o cliente dado. Devolve { error, linhas }. */
async function operar(cliente, caso, operacao, alvo) {
  const t = caso.tabela
  const chave = caso.chave
  let r
  if (operacao === 'select') {
    r = await cliente.from(t).select(chave).limit(1)
  } else if (operacao === 'insert') {
    const linha = caso.insercao ? caso.insercao(alvo) : {}
    r = await cliente.from(t).insert(linha).select(chave)
  } else if (operacao === 'update') {
    r = await cliente
      .from(t)
      .update({ [caso.colunaNula]: null })
      .match({ [chave]: alvo[chave] })
      .select(chave)
  } else {
    r = await cliente
      .from(t)
      .delete()
      .match({ [chave]: caso.inexistente ?? ZERO_UUID })
      .select(chave)
  }
  return { error: r.error, linhas: Array.isArray(r.data) ? r.data.length : 0 }
}

/**
 * Colunas protegidas (T-52): só funções do banco gravam (ex.: enviado_em, arquivado_em, número). Ninguém altera nem
 * insere direto, NEM a coordenação: o esperado é sempre "permission denied" (42501), que o banco dá ao conferir o
 * privilégio da coluna ANTES de olhar linhas ou políticas. Por isso nada é gravado: a alteração mira uma linha que
 * não existe e a inserção tem um cliente que não existe (se o privilégio existisse, a chave estrangeira barraria).
 * caso.colunasProtegidas = { coluna: valorDeTeste }; caso.colunaObrigatoria = coluna obrigatória da inserção.
 */
async function rodarColunasProtegidas(caso, clientes, estado) {
  const problemas = []
  const colunas = Object.entries(caso.colunasProtegidas)
  const tarefas = []
  for (const perfil of PERFIS) {
    if (estado.gravou) break
    for (const [coluna, valor] of colunas) {
      tarefas.push(
        clientes[perfil]
          .from(caso.tabela)
          .update({ [coluna]: valor })
          .match({ [caso.chave]: ZERO_UUID })
          .select(caso.chave)
          .then((r) => ({ perfil, operacao: 'update', coluna, r })),
      )
      tarefas.push(
        clientes[perfil]
          .from(caso.tabela)
          .insert({ ...(caso.insercaoProtegida ?? {}), [coluna]: valor })
          .select(caso.chave)
          .then((r) => ({ perfil, operacao: 'insert', coluna, r })),
      )
    }
  }
  for (const { perfil, operacao, coluna, r } of await Promise.all(tarefas)) {
    if (Array.isArray(r.data) && r.data.length > 0) estado.gravou = true
    if (r.error?.code === '42501') continue
    problemas.push(
      `${caso.tabela}.${coluna} | ${NOME_PERFIL[perfil]} | ${NOME_OPERACAO[operacao]} | esperado: negado (42501), só por função | obtido: ${
        r.error ? `erro ${r.error.code ?? 'sem código'}` : 'sem bloqueio de permissão'
      }`,
    )
  }
  return problemas
}

/**
 * Roda um caso de tabela. @param clientes Record<perfil, SupabaseClient> (todos os 6 perfis).
 * @returns {Promise<string[]>} problemas (vazio = tudo como esperado)
 */
export async function rodarTabela(caso, clientes, estado) {
  const problemas = []
  const testemunha = await lerAlvo(clientes.coordenacao, caso)
  if (testemunha.error) {
    if (tabelaNaoEncontrada(testemunha.error)) {
      return [
        `${caso.tabela}: a tabela não existe na homologação. Aplique a migração ${caso.migracao} (npm run db:push -- --remote da homologação, com autorização).`,
      ]
    }
    return [
      `${caso.tabela}: a coordenação de teste não conseguiu ler a tabela (${testemunha.error.code ?? 'sem código'}).`,
    ]
  }
  const alvo = testemunha.data?.[0]
  if (!alvo) {
    return [
      `${caso.tabela}: sem dados de teste na homologação (a coordenação não vê nenhuma linha). Rode "npm run dados-teste" ou acrescente o bloco que falta.`,
    ]
  }

  const tarefas = []
  for (const perfil of PERFIS) {
    for (const operacao of ['select', 'insert', 'update', 'delete']) {
      if (operacao !== 'select' && estado.gravou) continue // depois de uma gravação inesperada, só leitura
      tarefas.push(operar(clientes[perfil], caso, operacao, alvo).then((r) => ({ perfil, operacao, ...r })))
    }
  }
  const resultados = await Promise.all(tarefas)

  for (const { perfil, operacao, error, linhas } of resultados) {
    const provisorio = caso.provisorio?.includes(perfil)
    const onde = caso.tabela
    if (operacao === 'delete') {
      const c = conferirExclusao({ error, linhas })
      if (linhas > 0) estado.gravou = true
      if (!c.ok) {
        problemas.push(
          linhaProblema({
            onde,
            perfil,
            operacao,
            esperado: 'negado (42501)',
            obtido: 'liberado ou diferente',
            detalhe: c.detalhe,
            provisorio,
          }),
        )
      }
      continue
    }
    const r = classificar({ operacao, error, linhas })
    if (r.gravou) estado.gravou = true
    const lista = { select: caso.leitura, insert: caso.permiteInserir, update: caso.permiteAlterar }[operacao]
    const esperado = lista.includes(perfil) ? PERMITIDO : NEGADO
    if (r.gravou) {
      problemas.push(
        linhaProblema({
          onde,
          perfil,
          operacao,
          esperado,
          obtido: 'GRAVOU',
          detalhe: `${r.detalhe}: a escrita de teste deveria falhar numa restrição`,
          provisorio,
        }),
      )
    } else if (r.resultado !== esperado) {
      problemas.push(
        linhaProblema({ onde, perfil, operacao, esperado, obtido: r.resultado, detalhe: r.detalhe, provisorio }),
      )
    }
  }
  if (caso.colunasProtegidas) problemas.push(...(await rodarColunasProtegidas(caso, clientes, estado)))
  if (caso.soDono) problemas.push(...(await rodarSoDono(caso, clientes, alvo)))
  return problemas
}

/**
 * Isolamento por dono (T-61, caso.soDono = perfil dono da linha-alvo, que a coordenação de teste lê como testemunha):
 * cada login lê a linha-alvo por identificador. O dono vê 1; os outros (desativado e visitante também) veem 0 ou
 * são barrados. Só leitura, nada é gravado.
 */
async function rodarSoDono(caso, clientes, alvo) {
  const resultados = await Promise.all(
    PERFIS.map(async (perfil) => {
      const r = await clientes[perfil].from(caso.tabela).select(caso.chave).eq(caso.chave, alvo[caso.chave])
      return { perfil, error: r.error, linhas: Array.isArray(r.data) ? r.data.length : 0 }
    }),
  )
  const problemas = []
  for (const { perfil, error, linhas } of resultados) {
    const c = conferirIsolamento({ ehDono: perfil === caso.soDono, error, linhas })
    if (!c.ok) {
      problemas.push(
        `${caso.tabela} | ${NOME_PERFIL[perfil]} | ler a linha de ${NOME_PERFIL[caso.soDono]} | esperado: ${
          perfil === caso.soDono ? 'ver a própria' : 'não ver'
        } | obtido: ${c.detalhe}`,
      )
    }
  }
  return problemas
}

/** Roda um caso de função. @returns {Promise<string[]>} problemas */
export async function rodarFuncao(caso, clientes, estado) {
  const problemas = []
  const resultados = await Promise.all(
    PERFIS.map(async (perfil) => {
      if (estado.gravou) return { perfil, pulado: true }
      const r = await clientes[perfil].rpc(caso.funcao, caso.args)
      return { perfil, error: r.error, data: r.data }
    }),
  )
  for (const { perfil, error, data, pulado } of resultados) {
    if (pulado) continue
    const onde = caso.funcao
    const provisorio = caso.provisorio?.includes(perfil)
    if (funcaoNaoEncontrada(error)) {
      problemas.push(
        `${onde} | ${NOME_PERFIL[perfil]} | chamar | a função não foi encontrada (PGRST202): ou não existe na homologação (aplique a migração ${caso.migracao}) ou o banco a esconde deste perfil`,
      )
      continue
    }
    const r = classificar({ operacao: 'rpc', error, linhas: 0 })
    if (!error && caso.semSucesso) {
      estado.gravou = true
      problemas.push(
        linhaProblema({
          onde,
          perfil,
          operacao: 'rpc',
          esperado: 'recusa',
          obtido: 'GRAVOU',
          detalhe: 'a chamada com dado inválido terminou com sucesso',
          provisorio,
        }),
      )
      continue
    }
    const esperado = caso.executam.includes(perfil) ? PERMITIDO : NEGADO
    if (r.resultado !== esperado) {
      problemas.push(
        linhaProblema({ onde, perfil, operacao: 'rpc', esperado, obtido: r.resultado, detalhe: r.detalhe, provisorio }),
      )
      continue
    }
    if (esperado === PERMITIDO && !error && caso.verifica) {
      const texto = caso.verifica(perfil, data)
      if (texto) problemas.push(`${onde} | ${NOME_PERFIL[perfil]} | valor devolvido errado: ${texto}`)
    }
  }
  return problemas
}

/**
 * Edge Function `logins` (T-19): só os casos de recusa e um "autorizado, mas sem efeito":
 * a coordenação chama "reativar" com uma pessoa que não existe e recebe 404 (não mexe em nada).
 * @param tokens Record<perfil, string> (access token de cada login; sem o visitante)
 */
export async function rodarEdge({ url, chave, tokens }) {
  const esperadoPor = { anonimo: 401, coordenacao: 404, comercial: 403, financeiro: 403, executor: 403, inativo: 403 }
  const problemas = []
  const respostas = await Promise.all(
    PERFIS.map(async (perfil) => {
      const cabecalhos = { 'Content-Type': 'application/json', apikey: chave }
      if (tokens[perfil]) cabecalhos.Authorization = `Bearer ${tokens[perfil]}`
      try {
        const r = await fetch(`${url}/functions/v1/logins`, {
          method: 'POST',
          headers: cabecalhos,
          body: JSON.stringify({ acao: 'reativar', pessoa_id: ZERO_UUID }),
          signal: AbortSignal.timeout(20000),
        })
        const corpo = await r.json().catch(() => ({}))
        return { perfil, status: r.status, erro: String(corpo?.erro ?? '') }
      } catch (e) {
        return { perfil, status: 0, erro: e instanceof Error ? e.message : 'falha de rede' }
      }
    }),
  )
  for (const { perfil, status, erro } of respostas) {
    const esperado = esperadoPor[perfil]
    // Pessoa inexistente = 404 com mensagem da função; função não publicada = 404 do servidor, sem essa mensagem.
    const ehNaoPublicada = status === 404 && !/pessoa/i.test(erro)
    if (ehNaoPublicada) {
      problemas.push('Edge Function logins | a função não está publicada na homologação (npm run fn:deploy:hml)')
      break
    }
    if (status !== esperado) {
      problemas.push(
        `Edge Function logins | ${NOME_PERFIL[perfil]} | chamar | esperado: HTTP ${esperado} | obtido: HTTP ${status}`,
      )
    }
  }
  return problemas
}

/** Quantas linhas de auditoria foram feitas pelos logins rls.* (a coordenação de teste lê). Nunca devolve conteúdo. */
export async function contarAuditoria(coordenacao, usuariosAuth) {
  if (!usuariosAuth.length) return { erro: 'nenhum login rls.* encontrado' }
  const { count, error } = await coordenacao
    .from('auditoria')
    .select('id', { count: 'exact', head: true })
    .in('usuario_auth', usuariosAuth)
  if (error) return { erro: `não consegui contar a auditoria (${error.code ?? 'sem código'})` }
  return { total: count ?? 0 }
}
