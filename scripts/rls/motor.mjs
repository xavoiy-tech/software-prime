// Motor do teste de permissões (T-04): executa os casos contra o banco descartável do CI (T-187) e devolve só PROBLEMAS em texto
// (tabela, perfil, operação, esperado, obtido e código de erro). Nunca devolve nem imprime dado de linha (R8).
// Nenhuma escrita é gravada: ver resultado.mjs. Se uma escrita der sucesso, o motor liga `estado.gravou`, para as
// escritas seguintes e o teste falha.

import { NOME_PERFIL, PERFIS } from './perfis.mjs'
import {
  classificar,
  conferirExclusao,
  conferirIsolamento,
  conferirRecusaDoStorage,
  conferirSoAPropria,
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
      .update(caso.alteracao ?? { [caso.colunaNula]: null })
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
        `${caso.tabela}: a tabela não existe no banco do CI. Confira a migração ${caso.migracao} em supabase/migrations (o banco descartável é montado só delas).`,
      ]
    }
    return [
      `${caso.tabela}: a coordenação de teste não conseguiu ler a tabela (${testemunha.error.code ?? 'sem código'}).`,
    ]
  }
  // Tabela aposentada (podeFicarVazia): sem linha-testemunha, as escritas rodam contra um identificador que não existe
  // (ninguém tem permissão de gravar, então o esperado é o mesmo) e a leitura de quem pode ler não é conferida,
  // porque "0 linhas" não distingue permissão de tabela vazia. Quem não pode ler segue conferido.
  const semLinha = !testemunha.data?.[0] && caso.podeFicarVazia === true
  const alvo = semLinha ? { [caso.chave]: ZERO_UUID } : testemunha.data?.[0]
  if (!alvo) {
    return [
      `${caso.tabela}: sem dados de teste no banco do CI (a coordenação não vê nenhuma linha). Acrescente o bloco que falta em scripts/dados-teste/blocos.`,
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
    // Quem lê só a própria linha é conferido à parte (rodarPropriaLinha): a leitura genérica (1 linha) não distingue.
    if (operacao === 'select' && perfil === caso.propriaLinha) continue
    const r = classificar({ operacao, error, linhas })
    if (r.gravou) estado.gravou = true
    const lista = { select: caso.leitura, insert: caso.permiteInserir, update: caso.permiteAlterar }[operacao]
    if (semLinha && operacao === 'select' && lista.includes(perfil)) continue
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
  if (caso.propriaLinha) problemas.push(...(await rodarPropriaLinha(caso, clientes, alvo)))
  return problemas
}

/**
 * Só a própria linha (T-152, caso.propriaLinha = perfil cuja linha é a linha-alvo, achada por `alvoFiltro`):
 *   - esse perfil lê a tabela inteira e recebe só a linha-alvo; e não vê a `outraLinha` (de outra pessoa);
 *   - os perfis de `leitura` veem a linha-alvo e a outra linha;
 *   - os demais (desativado, visitante) não veem nenhuma das duas.
 * Só leitura de identificadores, nada é gravado.
 */
async function rodarPropriaLinha(caso, clientes, alvo) {
  const outra = await clientes.coordenacao.from(caso.tabela).select(caso.chave).match(caso.outraLinha).limit(1)
  const idOutra = outra.data?.[0]?.[caso.chave]
  if (outra.error || !idOutra) {
    return [
      `${caso.tabela}: a coordenação de teste não achou a "outra linha" do caso (${JSON.stringify(caso.outraLinha)}). Rode "npm run rls:preparar".`,
    ]
  }
  const ler = async (cliente, id) => {
    const r = await cliente.from(caso.tabela).select(caso.chave).eq(caso.chave, id)
    return { error: r.error, linhas: Array.isArray(r.data) ? r.data.length : 0 }
  }
  const resultados = await Promise.all(
    PERFIS.map(async (perfil) => {
      const [daAlvo, daOutra, tudo] = await Promise.all([
        ler(clientes[perfil], alvo[caso.chave]),
        ler(clientes[perfil], idOutra),
        perfil === caso.propriaLinha ? clientes[perfil].from(caso.tabela).select(caso.chave) : null,
      ])
      return { perfil, daAlvo, daOutra, tudo }
    }),
  )
  const problemas = []
  const dono = NOME_PERFIL[caso.propriaLinha]
  for (const { perfil, daAlvo, daOutra, tudo } of resultados) {
    const leTudo = caso.leitura.includes(perfil)
    const verificacoes = [
      [`ler a linha de ${dono}`, conferirIsolamento({ ehDono: leTudo || perfil === caso.propriaLinha, ...daAlvo })],
      ['ler a linha de outra pessoa', conferirIsolamento({ ehDono: leTudo, ...daOutra })],
    ]
    if (tudo) {
      const ids = Array.isArray(tudo.data) ? tudo.data.map((l) => l[caso.chave]) : []
      verificacoes.push([
        'ler a tabela inteira',
        conferirSoAPropria({ error: tudo.error, ids, idProprio: alvo[caso.chave] }),
      ])
    }
    for (const [oque, c] of verificacoes) {
      if (!c.ok) problemas.push(`${caso.tabela} | ${NOME_PERFIL[perfil]} | ${oque} | obtido: ${c.detalhe}`)
    }
  }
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

/**
 * Bucket do Storage (T-66). Só leitura e envios que precisam ser recusados: nada é gravado.
 *   - leitura: cada perfil baixa o objeto-testemunha (achado pela coordenação com `caso.testemunha`); quem está em
 *     `caso.leitura` precisa conseguir, os outros não;
 *   - envio: só os perfis FORA de `caso.envio` tentam enviar (num caminho que a política aceitaria). Quem pode enviar
 *     não é testado aqui (gravaria): fica no teste de banco, numa transação desfeita.
 * caso = { bucket, migracao, testemunha(coordenacao) => Promise<string|null>, leitura, envio, caminhoEnvio(perfil),
 *          tipoEnvio }
 */
export async function rodarBucket(caso, clientes, estado) {
  const caminho = await caso.testemunha(clientes.coordenacao)
  if (!caminho) {
    return [
      `bucket ${caso.bucket}: sem objeto de teste no banco do CI (a coordenação não achou nenhum). Acrescente-o nos dados de teste (scripts/dados-teste/blocos) e confira a migração ${caso.migracao}.`,
    ]
  }
  const problemas = []
  const leituras = await Promise.all(
    PERFIS.map(async (perfil) => {
      const r = await clientes[perfil].storage.from(caso.bucket).download(caminho)
      return { perfil, leu: !r.error && !!r.data, error: r.error }
    }),
  )
  for (const { perfil, leu, error } of leituras) {
    const esperado = caso.leitura.includes(perfil)
    if (leu === esperado) continue
    problemas.push(
      `bucket ${caso.bucket} | ${NOME_PERFIL[perfil]} | baixar | esperado: ${esperado ? PERMITIDO : NEGADO} | obtido: ${
        leu ? PERMITIDO : `${NEGADO} (${error?.statusCode ?? error?.status ?? 'sem código'})`
      }`,
    )
  }
  if (estado.gravou) return problemas
  const envios = await Promise.all(
    PERFIS.filter((p) => !caso.envio.includes(p)).map(async (perfil) => {
      const corpo = new Blob([new Uint8Array([0x50, 0x4b, 0x03, 0x04])], { type: caso.tipoEnvio })
      const r = await clientes[perfil].storage
        .from(caso.bucket)
        .upload(caso.caminhoEnvio(perfil), corpo, { contentType: caso.tipoEnvio, upsert: false })
      return { perfil, error: r.error }
    }),
  )
  for (const { perfil, error } of envios) {
    const c = conferirRecusaDoStorage(error)
    if (!error) estado.gravou = true
    if (!c.ok) {
      problemas.push(
        `bucket ${caso.bucket} | ${NOME_PERFIL[perfil]} | enviar | esperado: ${NEGADO} | obtido: ${c.detalhe}`,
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
        `${onde} | ${NOME_PERFIL[perfil]} | chamar | a função não foi encontrada (PGRST202): ou não existe no banco do CI (confira a migração ${caso.migracao}) ou o banco a esconde deste perfil`,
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
 * T-152 C4: "trocar_minha_senha" sem a senha atual. Todo perfil com acesso passa da autorização e recebe 400
 * ("Informe a senha atual.") antes de qualquer conferência no Auth; sem acesso, 403; sem login, 401.
 * T-182: "meu_email" sem a senha atual: igual (400 antes do Auth). "definir_admin" e "definir_email": só admin; nenhum
 * login rls.* é admin, então todos recebem 403 ("Só um admin faz isso.") sem tocar no banco.
 * @param tokens Record<perfil, string> (access token de cada login; sem o visitante)
 */
export async function rodarEdge({ url, chave, tokens }) {
  const sondas = [
    {
      corpo: { acao: 'reativar', pessoa_id: ZERO_UUID },
      esperadoPor: { anonimo: 401, coordenacao: 404, comercial: 403, financeiro: 403, executor: 403, inativo: 403 },
    },
    {
      corpo: { acao: 'trocar_minha_senha', senha_atual: '', senha: '' },
      esperadoPor: { anonimo: 401, coordenacao: 400, comercial: 400, financeiro: 400, executor: 400, inativo: 403 },
      // Passou da autorização e parou na validação: a mensagem é a da senha atual (nada foi ao Auth).
      mensagem: /senha atual/i,
    },
    {
      corpo: { acao: 'meu_email', senha_atual: '', email: '' },
      esperadoPor: { anonimo: 401, coordenacao: 400, comercial: 400, financeiro: 400, executor: 400, inativo: 403 },
      mensagem: /senha atual/i,
    },
    ...[
      { acao: 'definir_admin', pessoa_id: ZERO_UUID, admin: true },
      { acao: 'definir_email', pessoa_id: ZERO_UUID, email: 'x@exemplo.invalid' },
    ].map((corpo) => ({
      corpo,
      esperadoPor: { anonimo: 401, coordenacao: 403, comercial: 403, financeiro: 403, executor: 403, inativo: 403 },
    })),
  ]
  const problemas = []
  for (const { corpo: pedido, esperadoPor, mensagem } of sondas) {
    const respostas = await Promise.all(
      PERFIS.map(async (perfil) => {
        const cabecalhos = { 'Content-Type': 'application/json', apikey: chave }
        if (tokens[perfil]) cabecalhos.Authorization = `Bearer ${tokens[perfil]}`
        try {
          const r = await fetch(`${url}/functions/v1/logins`, {
            method: 'POST',
            headers: cabecalhos,
            body: JSON.stringify(pedido),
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
        problemas.push(
          'Edge Function logins | a função não respondeu no banco do CI (confira supabase/functions/logins e o passo que sobe o banco)',
        )
        return problemas
      }
      if (status !== esperado) {
        problemas.push(
          `Edge Function logins | ${pedido.acao} | ${NOME_PERFIL[perfil]} | chamar | esperado: HTTP ${esperado} | obtido: HTTP ${status}`,
        )
      } else if (esperado === 400 && mensagem && !mensagem.test(erro)) {
        problemas.push(
          `Edge Function logins | ${pedido.acao} | ${NOME_PERFIL[perfil]} | recusa diferente da esperada: ${erro}`,
        )
      }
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

/** Tabelas das `quantas` linhas mais novas de auditoria dos logins rls.* (só nomes de tabela, para o aviso). */
export async function tabelasDaAuditoriaRecente(coordenacao, usuariosAuth, quantas) {
  const { data, error } = await coordenacao
    .from('auditoria')
    .select('tabela')
    .in('usuario_auth', usuariosAuth)
    .order('id', { ascending: false })
    .limit(Math.max(quantas, 1))
  if (error) return `não consegui ler (${error.code ?? 'sem código'})`
  return [...new Set(data.map((l) => l.tabela))].join(', ')
}
