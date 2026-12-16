// Bloco "orcamentos" (T-51): os casos de borda do orçamento (Plano §7), gravados pelo login de teste da
// coordenação por salvar_orcamento (nunca insert direto), como a tela faz. Marcador: orcamentos.id_legado =
// 'teste:<chave>', gravado pela chave de serviço logo depois (o gatilho aceita de nulo para preenchido).
// Idempotente: os ids dos filhos são fixos (UUID v5); se o orçamento já existe e está igual, nada é gravado;
// se mudou, regrava com o atualizado_em lido. Limpar = arquivar com motivo "descartado" (orçamento não se apaga
// nem tem `ativo`); semear de novo desarquiva.
// Também grava os orçamentos dos jobs de exemplo (T-60, ORCAMENTOS_DE_JOBS). Esses não se arquivam na limpeza: o
// job deles (cancelado pela limpeza do bloco jobs) continua ligado, e orçamento aprovado arquivado não existe.

// E os prontos para aprovar (T-63, ORCAMENTOS_PARA_APROVAR): marcados como enviados; com job ativo não se
// regravam (a aprovação é de quem testa; para recomeçar, a coordenação desfaz) e não se arquivam na limpeza.
// Fixture com `parcelas` (T-83 B5-2, parcelas combinadas) grava por salvar_orcamento_e_parcelas, que chama
// salvar_orcamento por dentro e grava as parcelas na mesma transação.

import { ORCAMENTOS, ORCAMENTOS_DE_JOBS, ORCAMENTOS_PARA_APROVAR } from '../fixtures/orcamentos.mjs'
import { idsDasPessoas, marcador, PREFIXO_MARCADOR } from '../pessoas.mjs'
import { lancar } from '../sincronia.mjs'
import { uuidV5 } from '../uuid.mjs'
import { idCliente } from './clientes.mjs'

/** Leitura aninhada do orçamento inteiro (a mesma do app). */
export const SELECAO_ARVORE =
  '*, orcamento_opcoes(*, orcamento_itens(*, orcamento_item_destinos(*, orcamento_destino_profissionais(*)), ' +
  'orcamento_item_arquivos(*), orcamento_item_extras(*), orcamento_item_eventos(*), orcamento_item_paginas_previstas(*))), ' +
  'orcamento_parcelas(numero, valor)'

const TODOS = [...ORCAMENTOS, ...ORCAMENTOS_DE_JOBS, ...ORCAMENTOS_PARA_APROVAR]
const DE_JOBS = new Set(ORCAMENTOS_DE_JOBS.map((f) => marcador(f.chave)))
const PARA_APROVAR = new Set(ORCAMENTOS_PARA_APROVAR.map((f) => marcador(f.chave)))

const IDS_LOCAIS = new Set(['id', 'item_origem_de_id', 'dupla_grupo'])
const ORDEM_EXTRAS = ['cdt', 'apostila', 'reconhecimento_firma', 'etiqueta', 'taxa_servico', 'envio']

/** Chaves das pessoas citadas nas fixtures ('pessoa:<chave>'). */
export function pessoasCitadas(fixtures = TODOS) {
  const chaves = new Set()
  for (const m of JSON.stringify(fixtures).matchAll(/"pessoa:([\w-]+)"/g)) chaves.add(m[1])
  return [...chaves]
}

/** Troca as referências simbólicas da fixture pelos ids do banco. `pessoas`: Map chave -> id. */
export function resolverOrcamento(f, pessoas) {
  const troca = (chave, v) => {
    if (typeof v !== 'string') return v
    if (IDS_LOCAIS.has(chave)) return uuidV5(`orcamento:${f.chave}:${v}`)
    if (v.startsWith('pessoa:')) {
      const id = pessoas.get(v.slice('pessoa:'.length))
      if (!id) throw new Error(`${f.chave}: falta a pessoa de teste ${v} (semeie "equipe" e "externos" antes)`)
      return id
    }
    if (v.startsWith('cliente:')) return idCliente(v.slice('cliente:'.length))
    if (v.startsWith('solicitante:')) return uuidV5(v)
    return v
  }
  const andar = (x) => {
    if (Array.isArray(x)) return x.map(andar)
    if (x === null || typeof x !== 'object') return x
    return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, typeof v === 'object' ? andar(v) : troca(k, v)]))
  }
  return andar(f.dados)
}

const porOrdem = (xs, campo = 'ordem') => [...(xs ?? [])].sort((a, b) => a[campo] - b[campo])
const hora = (s) => (typeof s === 'string' ? s.slice(0, 5) : s)
const sem = (o, ...chaves) => Object.fromEntries(Object.entries(o).filter(([k]) => !chaves.includes(k)))
const TECNICAS = ['criado_em', 'atualizado_em', 'moeda']

/** Leitura aninhada → formato do envio (para comparar com a fixture). */
export function envioDoLido(l) {
  const cab = sem(
    l,
    'orcamento_opcoes',
    'numero',
    'numero_legado',
    'id_legado',
    'origem',
    'criado_por',
    'criado_em',
    'atualizado_em',
    'valor_minimo',
    'documento_final_em',
    'valor_revisto_de',
    'valor_revisto_para',
    'valor_revisto_em',
    'enviado_em',
    'arquivado_em',
    'motivo_arquivamento',
  )
  return {
    ...cab,
    prazo_hora: hora(l.prazo_hora),
    opcoes: porOrdem(l.orcamento_opcoes, 'numero').map((o) => ({
      ...sem(o, ...TECNICAS, 'orcamento_id', 'orcamento_itens'),
      itens: porOrdem(o.orcamento_itens).map((i) => ({
        ...sem(
          i,
          ...TECNICAS,
          'opcao_id',
          'orcamento_item_destinos',
          'orcamento_item_arquivos',
          'orcamento_item_extras',
          'orcamento_item_eventos',
          'orcamento_item_paginas_previstas',
        ),
        destinos: porOrdem(i.orcamento_item_destinos).map((d) => ({
          id: d.id,
          ordem: d.ordem,
          idioma_destino: d.idioma_destino,
          preco_unitario: d.preco_unitario,
          preco_video: d.preco_video,
          preco_legenda_minuto: d.preco_legenda_minuto,
          sujeito_ao_minimo: d.sujeito_ao_minimo,
          cotacao: d.fornecedor_moeda
            ? {
                fornecedor_id: d.fornecedor_id,
                fornecedor_valor: d.fornecedor_valor,
                fornecedor_moeda: d.fornecedor_moeda,
                fornecedor_prazo_du: d.fornecedor_prazo_du,
                acrescimo_pct: d.acrescimo_pct,
                valor_cliente_manual: d.valor_cliente_manual,
                estimada: d.estimada,
                interpretes: porOrdem(d.orcamento_destino_profissionais).map((p) => ({
                  id: p.id,
                  ordem: p.ordem,
                  pessoa_id: p.pessoa_id,
                  valor: p.valor,
                })),
              }
            : null,
        })),
        arquivos: porOrdem(i.orcamento_item_arquivos).map((a) => sem(a, ...TECNICAS, 'item_id')),
        extras: [...(i.orcamento_item_extras ?? [])]
          .sort((a, b) => ORDEM_EXTRAS.indexOf(a.tipo) - ORDEM_EXTRAS.indexOf(b.tipo))
          .map((x) => sem(x, ...TECNICAS, 'id', 'item_id')),
        eventos: porOrdem(i.orcamento_item_eventos).map((e) => ({
          ...sem(e, ...TECNICAS, 'item_id'),
          inicio: hora(e.inicio),
          fim: hora(e.fim),
        })),
        paginas_previstas: porOrdem(i.orcamento_item_paginas_previstas).map((p) => sem(p, ...TECNICAS, 'item_id')),
      })),
    })),
  }
}

const numerico = (v) => typeof v === 'number' || (typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v))

/** O que foi lido tem exatamente o conteúdo desejado? (número do banco = texto decimal do envio) */
export function mesmoConteudo(lido, desejado) {
  if (desejado === null || desejado === undefined) return lido === null || lido === undefined
  if (Array.isArray(desejado)) {
    return Array.isArray(lido) && lido.length === desejado.length && desejado.every((d, k) => mesmoConteudo(lido[k], d))
  }
  if (typeof desejado === 'object') {
    if (lido === null || typeof lido !== 'object') return false
    return Object.keys(desejado).every((k) => mesmoConteudo(lido[k], desejado[k]))
  }
  if (numerico(desejado) && numerico(lido)) return Number(lido) === Number(desejado)
  return lido === desejado
}

/** Parcelas combinadas lidas → formato da fixture ([{ numero, valor }], por número). */
export function parcelasDoLido(l) {
  return [...(l.orcamento_parcelas ?? [])]
    .sort((a, b) => a.numero - b.numero)
    .map((p) => ({ numero: p.numero, valor: p.valor }))
}

/** O que foi lido tem exatamente o conteúdo desejado, contando as parcelas combinadas quando a fixture as tem? */
export function mesmoOrcamento(lido, dados, parcelas) {
  if (!mesmoConteudo(envioDoLido(lido), dados)) return false
  return parcelas === undefined || mesmoConteudo(parcelasDoLido(lido), parcelas)
}

/** Marca como enviado o orçamento de `f.enviado` que ainda não foi (marcar_enviado, como a tela). */
async function enviar(ctx, coord, f, id) {
  if (!f.enviado) return false
  const { data, error } = await ctx.admin.from('orcamentos').select('enviado_em').eq('id', id).single()
  if (error) lancar(error, `Ler o orçamento ${f.chave}`)
  if (data.enviado_em) return false
  const { error: erroEnvio } = await coord.rpc('marcar_enviado', { p_orcamento_id: id })
  if (erroEnvio) lancar(erroEnvio, `Marcar o orçamento ${f.chave} como enviado`)
  return true
}

async function salvar(coord, dados, atualizadoEm, chave, parcelas) {
  const { data, error } =
    parcelas === undefined
      ? await coord.rpc('salvar_orcamento', { dados, atualizado_em_esperado: atualizadoEm })
      : await coord.rpc('salvar_orcamento_e_parcelas', {
          dados: { ...dados, parcelas },
          atualizado_em_esperado: atualizadoEm,
        })
  if (error) lancar(error, `Salvar o orçamento ${chave}`)
  return data
}

export default {
  nome: 'orcamentos',
  depende: [
    'clientes',
    'orcamentos',
    'orcamento_opcoes',
    'orcamento_itens',
    'orcamento_item_destinos',
    'orcamento_destino_profissionais',
    'orcamento_item_arquivos',
    'orcamento_item_extras',
    'orcamento_item_eventos',
    'orcamento_item_paginas_previstas',
    'orcamento_parcelas',
  ],

  async semear(ctx) {
    const coord = await ctx.coord()
    const pessoas = await idsDasPessoas(ctx, pessoasCitadas())
    const { data: existentes, error } = await ctx.admin
      .from('orcamentos')
      .select(SELECAO_ARVORE)
      .in(
        'id_legado',
        TODOS.map((f) => marcador(f.chave)),
      )
    if (error) lancar(error, 'Ler os orçamentos de teste')

    // Prontos para aprovar que já têm job ativo: ficam como estão (T-63).
    const idsParaAprovar = existentes.filter((e) => PARA_APROVAR.has(e.id_legado)).map((e) => e.id)
    const { data: comJob, error: erroJobs } = await ctx.admin
      .from('jobs')
      .select('orcamento_id')
      .in('orcamento_id', idsParaAprovar)
      .is('aprovacao_desfeita_em', null)
    if (erroJobs) lancar(erroJobs, 'Ler os jobs dos orçamentos de teste')
    const aprovados = new Set(comJob.map((j) => j.orcamento_id))

    const total = { criados: 0, atualizados: 0, semMudanca: 0 }
    for (const f of TODOS) {
      const dados = resolverOrcamento(f, pessoas)
      const atual = existentes.find((e) => e.id_legado === marcador(f.chave))
      if (!atual) {
        const gravado = await salvar(coord, dados, null, f.chave, f.parcelas)
        const { error: erroMarca } = await ctx.admin
          .from('orcamentos')
          .update({ id_legado: marcador(f.chave) })
          .eq('id', gravado.id)
        if (erroMarca) lancar(erroMarca, `Marcar o orçamento ${f.chave} como de teste`)
        await enviar(ctx, coord, f, gravado.id)
        total.criados++
        continue
      }
      if (aprovados.has(atual.id)) {
        total.semMudanca++
        continue
      }
      let mudou = false
      if (atual.arquivado_em) {
        const { error: erroDesarquivar } = await ctx.admin
          .from('orcamentos')
          .update({ arquivado_em: null, motivo_arquivamento: null })
          .eq('id', atual.id)
        if (erroDesarquivar) lancar(erroDesarquivar, `Desarquivar o orçamento ${f.chave}`)
        mudou = true
      }
      if (!mesmoOrcamento(atual, dados, f.parcelas)) {
        // O desarquivar acima fez o atualizado_em andar: relê para a trava (R11) não recusar.
        const { data: lido, error: erroLeitura } = await ctx.admin
          .from('orcamentos')
          .select('atualizado_em')
          .eq('id', atual.id)
          .single()
        if (erroLeitura) lancar(erroLeitura, `Ler o orçamento ${f.chave}`)
        await salvar(coord, { ...dados, id: atual.id }, lido.atualizado_em, f.chave, f.parcelas)
        mudou = true
      }
      if (await enviar(ctx, coord, f, atual.id)) mudou = true
      if (mudou) total.atualizados++
      else total.semMudanca++
    }
    ctx.somar(total)
  },

  async limpar(ctx) {
    const { data, error } = await ctx.admin
      .from('orcamentos')
      .select('id, id_legado, arquivado_em')
      .like('id_legado', `${PREFIXO_MARCADOR}%`)
    if (error) lancar(error, 'Ler os orçamentos de teste')
    const total = { criados: 0, atualizados: 0, semMudanca: 0 }
    for (const o of data) {
      if (o.arquivado_em || DE_JOBS.has(o.id_legado) || PARA_APROVAR.has(o.id_legado)) {
        total.semMudanca++
        continue
      }
      const { error: erroArquivar } = await ctx.admin
        .from('orcamentos')
        .update({ arquivado_em: new Date().toISOString(), motivo_arquivamento: 'descartado' })
        .eq('id', o.id)
      if (erroArquivar) lancar(erroArquivar, 'Arquivar orçamento de teste')
      total.atualizados++
    }
    ctx.somar(total)
  },
}
