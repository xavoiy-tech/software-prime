// Bloco "financeiro" (T-83, Plano §9): nota em reais com vínculo e recebimento num job liberado, recebimento de
// cliente do exterior (tudo em reais, T-140), pendência aberta, custo de parte externa pago, custo zero, meta do mês e um PDF e um PNG
// inventados nos buckets "notas" e "comprovantes-recebimento". T-83 B2: um job liberado em 30/60/90 com as três
// parcelas gravadas (job_parcelas). T-168 parte 3: baixas sem nota (uma com o pagamento que ela gravou, uma só com a
// marca num job já pago e uma estornada, com o pagamento estornado junto). Fixture em fixtures/financeiro.mjs.
//
// Por que SQL pela CLI (como o bloco jobs): os jobs de teste nascem sem a cópia congelada da aprovação, que guarda a
// moeda do job e que os gatilhos do financeiro exigem; a cópia é montada por public.orcamento_copia, que só o dono do
// banco executa. O script roda numa transação só na HOMOLOGAÇÃO (ref fixa). A cópia só entra em job que ainda não a
// tem (depois de gravada, o banco não a deixa mudar). Com `condicao`, a cópia leva essa condição de pagamento no lugar da
// do orçamento de teste (o job 30/60/90 da T-83 B2).
//
// Parcelas: são a cobrança combinada do job (como a cópia), não lançamento: a limpeza não as mexe. Ids fixos; cada uma
// só entra se o job não tiver outra parcela vigente (quem testou pode ter trocado as parcelas pela tela).
//
// Ids fixos por geração: uuidV5('<tabela>:<chave>:<n>'). Lançamento não se apaga nem se edita: a limpeza estorna
// (motivo "[TESTE] limpeza") e resolve a pendência; semear de novo cria a geração seguinte. Rodar duas vezes não
// duplica: se a geração em vigor existe, nada muda. Os arquivos têm caminho fixo (enviar de novo não cria outro).

import {
  BAIXAS,
  BAIXAS_ESTORNADAS,
  COMPROVANTES,
  COORDENACAO,
  COPIAS,
  CUSTOS,
  FINANCEIRO,
  METAS,
  NOTAS,
  PAGAMENTOS,
  PARCELAS,
  PENDENCIAS,
  RECEBIMENTOS,
} from '../fixtures/financeiro.mjs'
import { idsDasPessoas } from '../pessoas.mjs'
import { lancar } from '../sincronia.mjs'
import { URL_DESCARTAVEL } from '../trava.mjs'
import { uuidV5 } from '../uuid.mjs'
import { idJob, idParte, literal, rodarNoBanco } from './jobs.mjs'

export const MOTIVO_LIMPEZA = '[TESTE] limpeza'
/** Quantas vezes dá para limpar e semear de novo o mesmo lançamento. */
export const GERACOES = 50

// ---------------------------------------------------------------------------
// Ids e arquivos

export const idDaGeracao = (tabela, chave, n) => uuidV5(`${tabela}:${chave}:${n}`)
export const idsDasGeracoes = (tabela, chave) =>
  Array.from({ length: GERACOES }, (_, n) => idDaGeracao(tabela, chave, n))

/**
 * Geração que vale: a primeira em vigor (estornado/resolvido nulo); sem nenhuma, a primeira que ainda não existe.
 * `existentes`: Map id -> em vigor (boolean).
 */
export function geracaoAtual(tabela, chave, existentes) {
  const ids = idsDasGeracoes(tabela, chave)
  const emVigor = ids.find((id) => existentes.get(id) === true)
  if (emVigor) return { id: emVigor, nova: false }
  const livre = ids.find((id) => !existentes.has(id))
  if (!livre) throw new Error(`${tabela} ${chave}: as ${GERACOES} gerações de teste já foram usadas`)
  return { id: livre, nova: true }
}

export const caminhoDoPdf = (nota) => `2026/${uuidV5(`notas:${nota}`)}.pdf`
export const caminhoDoComprovante = (job) => `2026/${uuidV5(`comprovantes-recebimento:${job}`)}.png`

// PDF de uma página em branco e PNG de 1×1, inventados (sem dado nenhum).
const PDF = Buffer.from(
  '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n' +
    '3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n',
)
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
)

// ---------------------------------------------------------------------------
// SQL

/** Executa o comando de escrita e conta cada linha atingida em _semeados. */
const contar = (tabela, comando, criado) =>
  `with r as (\n  ${comando.replace(/\n/g, '\n  ')}\n  returning ${criado}\n) insert into _semeados select ${literal(tabela)}, criado from r;`

const moedaDoJob = (job) =>
  `(select (orcamento_aprovado ->> 'moeda')::public.moeda from public.jobs where id = ${literal(job)})`
const clienteDoJob = (job) =>
  `(select o.cliente_id from public.jobs j join public.orcamentos o on o.id = j.orcamento_id where j.id = ${literal(job)})`

/** Cópia do orçamento do job (`j`); com a condição, troca a condição de pagamento da cópia. */
const copiaDoOrcamento = (condicao) =>
  condicao
    ? `jsonb_set(public.orcamento_copia(j.orcamento_id), '{orcamento,condicao_pagamento}', to_jsonb(${literal(condicao)}::text))`
    : 'public.orcamento_copia(j.orcamento_id)'

/** Ids fixos da baixa já estornada e do pagamento dela (sem geração: já nascem estornados). */
export const idDaBaixaEstornada = (b) => uuidV5(`baixas_sem_nota:${b.chave}`)
export const idDoRecebimentoDaBaixaEstornada = (b) => uuidV5(`recebimentos:${b.chave}`)

/** Id fixo da parcela de teste (sem geração: parcela não se estorna; trocada, fica substituída). */
export const idDaParcela = (p) => uuidV5(`job_parcelas:${p.job}:${p.numero}`)

/**
 * Script inteiro, numa transação. `ids`: { pessoas: Map chave -> id, atual: (tabela, chave) => id da geração }.
 * Ordem: cópias, comprovante, notas e vínculos, recebimentos, baixas sem nota, pendências, pagamentos, custos, metas.
 */
export function sqlDoFinanceiro(ids) {
  const pessoa = (chave) => {
    const id = ids.pessoas.get(chave)
    if (!id) throw new Error(`falta a pessoa de teste ${chave} (semeie "equipe" e "externos" antes)`)
    return id
  }
  const cmds = []
  for (const c of COPIAS) {
    const job = idJob(c.job)
    cmds.push(
      contar(
        'jobs',
        `update public.jobs j set orcamento_aprovado = ${copiaDoOrcamento(c.condicao)} || jsonb_build_object(\n` +
          `  'opcao_id', j.opcao_id, 'valor', ${literal(c.valor)}, 'moeda', o.moeda, 'aprovado_em', j.aprovado_em)\n` +
          `from public.orcamentos o where o.id = j.orcamento_id and j.id = ${literal(job)} and j.orcamento_aprovado is null`,
        'false as criado',
      ),
    )
  }
  for (const c of COMPROVANTES) {
    const caminho = caminhoDoComprovante(c.job)
    cmds.push(
      contar(
        'jobs',
        `update public.jobs set comprovante_path = ${literal(caminho)}\n` +
          `where id = ${literal(idJob(c.job))} and comprovante_path is distinct from ${literal(caminho)}`,
        'false as criado',
      ),
    )
  }
  for (const n of NOTAS) {
    const id = ids.atual('documentos_fiscais', n.chave)
    const job = idJob(n.job)
    cmds.push(
      contar(
        'documentos_fiscais',
        `insert into public.documentos_fiscais (id, cliente_id, tipo, numero, emissao, vencimento, valor, moeda, descricao, pdf_path)\n` +
          `values (${literal(id)}, ${clienteDoJob(job)}, ${literal(n.tipo)}, ${literal(n.numero)}, ${literal(n.emissao)}, ` +
          `${literal(n.vencimento)}, ${literal(n.valor)}, ${moedaDoJob(job)}, ${literal(n.descricao)}, ` +
          `${literal(n.pdf ? caminhoDoPdf(n.chave) : null)})\non conflict (id) do nothing`,
        'true as criado',
      ),
      contar(
        'documento_fiscal_jobs',
        `insert into public.documento_fiscal_jobs (id, documento_fiscal_id, job_id, valor, moeda)\n` +
          `values (${literal(uuidV5(`documento_fiscal_jobs:${id}`))}, ${literal(id)}, ${literal(job)}, ${literal(n.valor)}, ` +
          `${moedaDoJob(job)})\non conflict (id) do nothing`,
        'true as criado',
      ),
    )
  }
  for (const r of RECEBIMENTOS) {
    const job = idJob(r.job)
    const nota = r.nota ? ids.atual('documentos_fiscais', r.nota) : null
    cmds.push(
      contar(
        'recebimentos',
        `insert into public.recebimentos (id, job_id, documento_fiscal_id, valor, moeda, data, forma_pagamento)\n` +
          `values (${literal(ids.atual('recebimentos', r.chave))}, ${literal(job)}, ${literal(nota)}, ${literal(r.valor)}, ` +
          `${moedaDoJob(job)}, ${literal(r.data)}, ${literal(r.forma)})\n` +
          `on conflict (id) do nothing`,
        'true as criado',
      ),
    )
  }
  // Baixas sem nota (T-168), depois dos recebimentos (a baixa aponta para o pagamento que gravou). Uma em vigor por job
  // e nunca em job com nota em vigor (quem testou pode ter dado outra baixa ou emitido a nota pela tela).
  const semBaixaNemNota = (job) =>
    `where not exists (select 1 from public.baixas_sem_nota where job_id = ${literal(job)} and estornado_em is null)\n` +
    `  and not exists (select 1 from public.documento_fiscal_jobs v join public.documentos_fiscais d on d.id = v.documento_fiscal_id\n` +
    `    where v.job_id = ${literal(job)} and d.estornado_em is null)\n`
  for (const b of BAIXAS) {
    const job = idJob(b.job)
    const recebimento = b.recebimento ? ids.atual('recebimentos', b.recebimento) : null
    cmds.push(
      contar(
        'baixas_sem_nota',
        `insert into public.baixas_sem_nota (id, job_id, recebimento_id, motivo, criado_por)\n` +
          `select ${literal(ids.atual('baixas_sem_nota', b.chave))}, ${literal(job)}, ${literal(recebimento)}, ` +
          `${literal(b.motivo)}, ${literal(pessoa(FINANCEIRO))}\n` +
          semBaixaNemNota(job) +
          `on conflict (id) do nothing`,
        'true as criado',
      ),
    )
  }
  for (const b of BAIXAS_ESTORNADAS) {
    const job = idJob(b.job)
    const estorno = `${literal(b.estornadaEm)}, ${literal(pessoa(COORDENACAO))}, ${literal(b.motivoEstorno)}`
    cmds.push(
      contar(
        'recebimentos',
        `insert into public.recebimentos (id, job_id, valor, moeda, data, forma_pagamento, estornado_em, estornado_por, motivo_estorno)\n` +
          `values (${literal(idDoRecebimentoDaBaixaEstornada(b))}, ${literal(job)}, ${literal(b.valor)}, ${moedaDoJob(job)}, ` +
          `${literal(b.data)}, ${literal(b.forma)}, ${estorno})\non conflict (id) do nothing`,
        'true as criado',
      ),
      contar(
        'baixas_sem_nota',
        `insert into public.baixas_sem_nota (id, job_id, recebimento_id, motivo, criado_por, criado_em, estornado_em, estornado_por, motivo_estorno)\n` +
          `values (${literal(idDaBaixaEstornada(b))}, ${literal(job)}, ${literal(idDoRecebimentoDaBaixaEstornada(b))}, ` +
          `${literal(b.motivo)}, ${literal(pessoa(FINANCEIRO))}, ${literal(b.criadaEm)}, ${estorno})\non conflict (id) do nothing`,
        'true as criado',
      ),
    )
  }
  for (const p of PENDENCIAS) {
    const job = idJob(p.job)
    // Uma aberta por job: se quem testou abriu outra, a de teste fica de fora.
    cmds.push(
      contar(
        'pendencias_faturamento',
        `insert into public.pendencias_faturamento (id, job_id, tipo, texto)\n` +
          `select ${literal(ids.atual('pendencias_faturamento', p.chave))}, ${literal(job)}, ${literal(p.tipo)}, ${literal(p.texto)}\n` +
          `where not exists (select 1 from public.pendencias_faturamento where job_id = ${literal(job)} and resolvida_em is null)\n` +
          `on conflict (id) do nothing`,
        'true as criado',
      ),
    )
  }
  for (const p of PAGAMENTOS) {
    cmds.push(
      contar(
        'pagamentos_fornecedores',
        `insert into public.pagamentos_fornecedores (id, fornecedor_id, valor, moeda, data, forma_pagamento)\n` +
          `values (${literal(ids.atual('pagamentos_fornecedores', p.chave))}, ${literal(pessoa(p.fornecedor))}, ` +
          `${literal(p.valor)}, ${literal(p.moeda)}, ${literal(p.data)}, ${literal(p.forma)})\non conflict (id) do nothing`,
        'true as criado',
      ),
    )
  }
  for (const c of CUSTOS) {
    const pagamento = c.pagamento ? ids.atual('pagamentos_fornecedores', c.pagamento) : null
    // Um custo por parte: se a parte já tem custo, só troca o pagamento estornado pelo da geração atual (mesmo
    // fornecedor e moeda); custo pago em vigor não muda (o banco recusaria).
    cmds.push(
      contar(
        'custos',
        `insert into public.custos as t (id, job_id, parte_id, fornecedor_id, valor_manual, valor_final, moeda, pagamento_id)\n` +
          `values (${literal(uuidV5(`custos:${c.chave}`))}, ${literal(idJob(c.job))}, ` +
          `${literal(idParte(c.job, c.parte[0], c.parte[1]))}, ${literal(pessoa(c.fornecedor))}, ${literal(c.valor_manual)}, ` +
          `${literal(c.valor_manual)}, ${literal(c.moeda)}, ${literal(pagamento)})\n` +
          `on conflict (parte_id) do update set pagamento_id = excluded.pagamento_id\n` +
          `where excluded.pagamento_id is not null and t.pagamento_id is distinct from excluded.pagamento_id\n` +
          `  and t.fornecedor_id = excluded.fornecedor_id and t.moeda = excluded.moeda\n` +
          `  and not exists (select 1 from public.pagamentos_fornecedores p where p.id = t.pagamento_id and p.estornado_em is null)`,
        '(xmax = 0) as criado',
      ),
    )
  }
  // Uma por comando: as anteriores da mesma fixture não contam como "outra parcela vigente".
  const idsDoJob = (job) => PARCELAS.filter((p) => p.job === job).map((p) => literal(idDaParcela(p)))
  for (const p of PARCELAS) {
    const job = idJob(p.job)
    cmds.push(
      contar(
        'job_parcelas',
        `insert into public.job_parcelas (id, job_id, numero, dias, valor, moeda)\n` +
          `select ${literal(idDaParcela(p))}, ${literal(job)}, ${literal(p.numero)}, ${literal(p.dias)}, ${literal(p.valor)}, 'BRL'\n` +
          `where not exists (select 1 from public.job_parcelas where job_id = ${literal(job)} and substituida_em is null\n` +
          `  and id not in (${idsDoJob(p.job).join(', ')}))\n` +
          `on conflict (id) do nothing`,
        'true as criado',
      ),
    )
  }
  for (const m of METAS) {
    cmds.push(
      contar(
        'metas_mensais',
        `insert into public.metas_mensais as t (mes, valor) values (${literal(m.mes)}, ${literal(m.valor)})\n` +
          `on conflict (mes) do update set valor = excluded.valor where t.valor is distinct from excluded.valor`,
        '(xmax = 0) as criado',
      ),
    )
  }
  return [
    '-- Gerado por scripts/dados-teste/blocos/financeiro.mjs (só o banco descartável do CI).',
    'begin;',
    'create temp table _semeados (tabela text, criado boolean) on commit drop;',
    ...cmds,
    "select json_build_object('criados', count(*) filter (where criado), 'atualizados', count(*) filter (where not criado))::text as resultado from _semeados;",
    'commit;',
    '',
  ].join('\n')
}

/** Linhas que o script cuida (para o "sem mudança" do relatório). */
export const linhasNoTotal = () =>
  COPIAS.length +
  COMPROVANTES.length +
  NOTAS.length * 2 +
  RECEBIMENTOS.length +
  BAIXAS.length +
  BAIXAS_ESTORNADAS.length * 2 +
  PENDENCIAS.length +
  PAGAMENTOS.length +
  CUSTOS.length +
  PARCELAS.length +
  METAS.length

// ---------------------------------------------------------------------------
// Leitura das gerações e limpeza (chave de serviço)

/** Coluna que diz se o lançamento ainda vale. */
const COLUNA_EM_VIGOR = {
  baixas_sem_nota: 'estornado_em',
  documentos_fiscais: 'estornado_em',
  recebimentos: 'estornado_em',
  pagamentos_fornecedores: 'estornado_em',
  pendencias_faturamento: 'resolvida_em',
}
const CHAVES = {
  baixas_sem_nota: BAIXAS.map((b) => b.chave),
  documentos_fiscais: NOTAS.map((n) => n.chave),
  recebimentos: RECEBIMENTOS.map((r) => r.chave),
  pagamentos_fornecedores: PAGAMENTOS.map((p) => p.chave),
  pendencias_faturamento: PENDENCIAS.map((p) => p.chave),
}

/** Map tabela -> Map id -> em vigor, das gerações de teste já gravadas. */
async function lerGeracoes(ctx) {
  const porTabela = new Map()
  for (const [tabela, chaves] of Object.entries(CHAVES)) {
    const coluna = COLUNA_EM_VIGOR[tabela]
    const ids = chaves.flatMap((c) => idsDasGeracoes(tabela, c))
    const { data, error } = await ctx.admin.from(tabela).select(`id, ${coluna}`).in('id', ids)
    if (error) lancar(error, `Ler ${tabela} de teste`)
    porTabela.set(tabela, new Map(data.map((l) => [l.id, l[coluna] === null])))
  }
  return porTabela
}

/** Objeto que já está no bucket (rodada anterior). */
const jaExiste = (erro) =>
  String(erro?.statusCode ?? '') === '409' || /already exists|duplicate/i.test(String(erro?.message ?? ''))

async function enviarArquivos(ctx) {
  const envios = [
    ...NOTAS.filter((n) => n.pdf).map((n) => ['notas', caminhoDoPdf(n.chave), PDF, 'application/pdf']),
    ...COMPROVANTES.map((c) => ['comprovantes-recebimento', caminhoDoComprovante(c.job), PNG, 'image/png']),
  ]
  for (const [bucket, caminho, bytes, tipo] of envios) {
    const r = await ctx.admin.storage.from(bucket).upload(caminho, bytes, { contentType: tipo, upsert: false })
    if (r.error && !jaExiste(r.error)) lancar(r.error, `Enviar o arquivo de teste ao bucket ${bucket}`)
  }
}

export default {
  nome: 'financeiro',
  depende: [
    'jobs',
    'documentos_fiscais',
    'documento_fiscal_jobs',
    'recebimentos',
    'baixas_sem_nota',
    'pendencias_faturamento',
    'pagamentos_fornecedores',
    'custos',
    'job_parcelas',
    'metas_mensais',
  ],

  async semear(ctx) {
    if (String(ctx.admin?.supabaseUrl ?? '').replace(/\/$/, '') !== URL_DESCARTAVEL) {
      throw new Error('O bloco financeiro grava só no banco descartável do CI, e o ambiente aponta para outro banco.')
    }
    const jobs = [
      ...new Set(
        [
          ...COPIAS,
          ...NOTAS,
          ...RECEBIMENTOS,
          ...BAIXAS,
          ...BAIXAS_ESTORNADAS,
          ...PENDENCIAS,
          ...CUSTOS,
          ...PARCELAS,
        ].map((x) => x.job),
      ),
    ]
    const { data, error } = await ctx.admin
      .from('jobs')
      .select('id')
      .in(
        'id',
        jobs.map((j) => idJob(j)),
      )
    if (error) lancar(error, 'Ler os jobs de teste')
    if (data.length < jobs.length) {
      throw Object.assign(new Error('faltam jobs de teste: semeie "jobs" antes'), { pular: true })
    }
    const fornecedores = [...new Set([...PAGAMENTOS, ...CUSTOS].map((x) => x.fornecedor))]
    const pessoas = await idsDasPessoas(ctx, [...fornecedores, FINANCEIRO, COORDENACAO])
    const geracoes = await lerGeracoes(ctx)
    const atual = (tabela, chave) => geracaoAtual(tabela, chave, geracoes.get(tabela)).id
    await enviarArquivos(ctx)
    const { criados, atualizados } = rodarNoBanco(sqlDoFinanceiro({ pessoas, atual }), 'o financeiro de teste')
    ctx.somar({ criados, atualizados, semMudanca: Math.max(0, linhasNoTotal() - criados - atualizados) })
  },

  // Nada se apaga: estorna os lançamentos de teste em vigor e resolve a pendência de teste aberta.
  async limpar(ctx) {
    const pessoas = await idsDasPessoas(ctx, [COORDENACAO])
    const coord = pessoas.get(COORDENACAO)
    if (!coord) throw new Error(`falta a pessoa de teste ${COORDENACAO} (semeie "equipe" antes)`)
    const geracoes = await lerGeracoes(ctx)
    const agora = new Date().toISOString()
    const total = { criados: 0, atualizados: 0, semMudanca: 0 }
    // Baixas sem nota antes dos recebimentos (o pagamento da baixa em vigor só se estorna depois dela, T-168);
    // recebimentos antes das notas e dos pagamentos (ordem de leitura de quem vê o histórico).
    for (const tabela of [
      'baixas_sem_nota',
      'recebimentos',
      'documentos_fiscais',
      'pagamentos_fornecedores',
      'pendencias_faturamento',
    ]) {
      const emVigor = [...geracoes.get(tabela)].filter(([, vale]) => vale).map(([id]) => id)
      total.semMudanca += geracoes.get(tabela).size - emVigor.length
      if (!emVigor.length) continue
      const mudanca =
        tabela === 'pendencias_faturamento'
          ? { resolvida_em: agora, resolvida_por: coord }
          : { estornado_em: agora, estornado_por: coord, motivo_estorno: MOTIVO_LIMPEZA }
      const { error } = await ctx.admin.from(tabela).update(mudanca).in('id', emVigor)
      if (error) lancar(error, `Limpar ${tabela} de teste`)
      total.atualizados += emVigor.length
    }
    ctx.somar(total)
  },
}
