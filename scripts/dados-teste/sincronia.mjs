// Núcleo sem rede dos dados de teste (T-107): comparação, gravação só do que mudou, relatório e execução
// dos blocos. Não importa o Supabase: o cliente chega pronto, o que deixa tudo testável com um cliente falso.
//
// Idempotência: antes de gravar, cada linha é comparada com a do banco. Se nada mudou, nada é gravado
// (e, por isso, a tabela de auditoria não ganha linhas na segunda rodada).

/** Erro de "tabela não existe" do PostgREST (42P01 / PGRST205) ou do Postgres. */
export function tabelaAusente(erro) {
  if (!erro) return false
  const codigo = String(erro.code ?? '')
  const texto = String(erro.message ?? '')
  return (
    codigo === 'PGRST205' ||
    codigo === '42P01' ||
    /could not find the table/i.test(texto) ||
    /relation .* does not exist/i.test(texto)
  )
}

/** Transforma o erro do Supabase (objeto simples) num Error de verdade, sem perder o código. */
export function lancar(erro, contexto) {
  const e = new Error(`${contexto}: ${erro.message ?? erro}`)
  e.code = erro.code
  throw e
}

function ordenarChaves(v) {
  if (Array.isArray(v)) return v.map(ordenarChaves)
  if (v && typeof v === 'object') {
    return Object.fromEntries(
      Object.keys(v)
        .sort()
        .map((k) => [k, ordenarChaves(v[k])]),
    )
  }
  return v
}

/** Igualdade de valores como o banco os devolve: nulo = ausente, JSON sem ordem de chaves, número é número. */
export function igual(a, b) {
  const x = a === undefined ? null : a
  const y = b === undefined ? null : b
  if (x === null || y === null) return x === y
  if (typeof x === 'object' || typeof y === 'object') {
    return JSON.stringify(ordenarChaves(x)) === JSON.stringify(ordenarChaves(y))
  }
  if (typeof x === 'number' || typeof y === 'number') return Number(x) === Number(y)
  return x === y
}

/**
 * Deixa no banco exatamente as linhas dadas (criando as que faltam e corrigindo as que mudaram).
 * Nunca apaga. Linhas que o banco tem e que não vieram em `linhas` não são tocadas.
 * @param ctx contexto do bloco (usa ctx.somar)
 * @param opcoes.cliente cliente Supabase com permissão para a tabela
 * @param opcoes.tabela nome da tabela
 * @param opcoes.chave colunas que identificam a linha (ex.: ['pessoa_id', 'etapa_cod'])
 * @param opcoes.filtro { coluna, valores }: como buscar as linhas existentes
 * @param opcoes.linhas linhas desejadas (objetos com as colunas a garantir)
 * @param opcoes.naoAtualizar colunas gravadas só na criação (padrão: id)
 */
export async function sincronizar(ctx, { cliente, tabela, chave, filtro, linhas, naoAtualizar = ['id'] }) {
  const total = { criados: 0, atualizados: 0, semMudanca: 0 }
  if (linhas.length === 0) return total

  const { data, error } = await cliente.from(tabela).select('*').in(filtro.coluna, filtro.valores)
  if (error) lancar(error, `Ler ${tabela}`)

  const idDe = (linha) => chave.map((c) => String(linha[c])).join('|')
  const existentes = new Map(data.map((r) => [idDe(r), r]))
  const novas = []

  for (const linha of linhas) {
    const atual = existentes.get(idDe(linha))
    if (!atual) {
      novas.push(linha)
      continue
    }
    const mudanca = {}
    for (const [coluna, valor] of Object.entries(linha)) {
      if (naoAtualizar.includes(coluna)) continue
      if (!igual(atual[coluna], valor)) mudanca[coluna] = valor
    }
    if (Object.keys(mudanca).length === 0) {
      total.semMudanca++
      continue
    }
    const { error: erroUpdate } = await cliente
      .from(tabela)
      .update(mudanca)
      .match(Object.fromEntries(chave.map((c) => [c, atual[c]])))
    if (erroUpdate) lancar(erroUpdate, `Atualizar ${tabela}`)
    total.atualizados++
  }

  if (novas.length > 0) {
    const { error: erroInsert } = await cliente.from(tabela).insert(novas)
    if (erroInsert) lancar(erroInsert, `Criar em ${tabela}`)
    total.criados += novas.length
  }

  ctx.somar(total)
  return total
}

/**
 * Desativa (ativo = false) as linhas encontradas que ainda estão ativas. Nunca apaga.
 * @param opcoes.linhas linhas já lidas (com a coluna `ativo` e as colunas da chave)
 */
export async function desativar(ctx, { cliente, tabela, chave, linhas }) {
  const total = { criados: 0, atualizados: 0, semMudanca: 0 }
  for (const linha of linhas) {
    if (!linha.ativo) {
      total.semMudanca++
      continue
    }
    const { error } = await cliente
      .from(tabela)
      .update({ ativo: false })
      .match(Object.fromEntries(chave.map((c) => [c, linha[c]])))
    if (error) lancar(error, `Desativar em ${tabela}`)
    total.atualizados++
  }
  ctx.somar(total)
  return total
}

// ---------------------------------------------------------------------------------------------------
// Relatório

export function criarRelatorio() {
  const blocos = new Map()
  const pegar = (nome) => {
    if (!blocos.has(nome)) blocos.set(nome, { criados: 0, atualizados: 0, semMudanca: 0, avisos: [] })
    return blocos.get(nome)
  }
  return {
    blocos,
    pegar,
    somar(nome, n) {
      const b = pegar(nome)
      b.criados += n.criados ?? 0
      b.atualizados += n.atualizados ?? 0
      b.semMudanca += n.semMudanca ?? 0
    },
    aviso(nome, texto) {
      pegar(nome).avisos.push(texto)
    },
    pular(nome, motivo) {
      pegar(nome).pulado = motivo
    },
    falhar(nome, mensagem) {
      pegar(nome).falha = mensagem
    },
    temFalha() {
      return [...blocos.values()].some((b) => b.falha)
    },
  }
}

export function formatarRelatorio(relatorio, modo) {
  const verbo = modo === 'limpar' ? { c: 'criados', a: 'desativados', s: 'já inativos' } : null
  const linhas = []
  for (const [nome, b] of relatorio.blocos) {
    if (b.falha) linhas.push(`  ${nome}: FALHOU. ${b.falha}`)
    else if (b.pulado) linhas.push(`  ${nome}: pulado (${b.pulado})`)
    else if (verbo) linhas.push(`  ${nome}: ${b.atualizados} ${verbo.a}, ${b.semMudanca} ${verbo.s}`)
    else linhas.push(`  ${nome}: ${b.criados} criados, ${b.atualizados} atualizados, ${b.semMudanca} sem mudança`)
    for (const a of b.avisos) linhas.push(`    aviso: ${a}`)
  }
  return linhas
}

// ---------------------------------------------------------------------------------------------------
// Execução dos blocos

/** Na limpeza, os blocos vão em ordem inversa e os marcados `limpaPorUltimo` (a equipe e os logins) ao fim. */
export function ordemDaLimpeza(blocos) {
  const inversa = [...blocos].reverse()
  return [...inversa.filter((b) => !b.limpaPorUltimo), ...inversa.filter((b) => b.limpaPorUltimo)]
}

/**
 * Roda os blocos. Cada bloco é independente: bloco sem tabela é pulado com aviso, falha em um bloco
 * não derruba os outros (o relatório final mostra e o comando termina com erro).
 * @param ctx contexto raiz: { relatorio, tabelaExiste(tabela), paraBloco(nome) }
 */
export async function executarBlocos(ctx, blocos, { modo, so }) {
  const lista = modo === 'limpar' ? ordemDaLimpeza(blocos) : blocos
  for (const bloco of lista) {
    if (so && !so.includes(bloco.nome)) continue
    const doBloco = ctx.paraBloco(bloco.nome)
    ctx.relatorio.pegar(bloco.nome)
    try {
      let faltando = null
      for (const tabela of bloco.depende ?? []) {
        if (!(await ctx.tabelaExiste(tabela))) {
          faltando = tabela
          break
        }
      }
      if (faltando) {
        ctx.relatorio.pular(bloco.nome, `a tabela ${faltando} ainda não existe na homologação`)
        continue
      }
      await (modo === 'limpar' ? bloco.limpar(doBloco) : bloco.semear(doBloco))
    } catch (e) {
      if (tabelaAusente(e)) ctx.relatorio.pular(bloco.nome, 'uma tabela necessária ainda não existe na homologação')
      else if (e?.pular) ctx.relatorio.pular(bloco.nome, e.message)
      else ctx.relatorio.falhar(bloco.nome, e?.message ?? String(e))
    }
  }
}
