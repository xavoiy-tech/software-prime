/**
 * Janela "Emitir nota fiscal / invoice" (T-86, parte C): o que a janela mostra e confere, sem tela e sem banco.
 * `faturamento.ts` tem as listas, o vencimento sugerido e as conferências; aqui ficam a montagem do que vai na nota
 * (valores, vencimento, descrição) e a escolha entre nota única e nota por parcela (Provisório P-09 a P-11, P-15).
 *
 * Provisório (T-86, 10/12): a descrição sugerida nomeia o serviço pelo rótulo base do orçamento (`rotuloBaseDoServico`)
 * e cada idioma de destino do item é um trajeto; a pessoa edita o texto antes de emitir.
 */

import type { Calendario, DataISO } from './diasUteis'
import { aplicarPercentual, type Valor } from './dinheiro'
import {
  documentoDoJob,
  fraseDaBaseDoVencimento,
  type JobAFaturar,
  type JobParaFaturar,
  validarEmissao,
  valorDaNotaDoJob,
  valoresDaNota,
  vencimentoSugerido,
} from './faturamento'
import {
  calcularValoresDoJob,
  impostoDoJob,
  type JobFinanceiro,
  type MotivoSemImposto,
  notasEmVigorDoJob,
  parcelasDoJob,
  regraDoVencimento,
  semEmissaoDeNota,
  somaEmReais,
} from './financeiro'
import {
  descricaoNota,
  type ItemDescricaoNota,
  type JobDescricaoNota,
  rotuloCurtoPendencia,
  type TipoPendencia,
} from './financeiro-nota'
import {
  type CatalogoIdiomas,
  type ItemOrcamento,
  nomeDoIdioma,
  rotuloBaseDoServico,
  temPar,
  usaSoOrigem,
} from './orcamento/item'
import {
  dataBaseDoVencimento,
  type ModoDeEmissao,
  type Parcela,
  textoDasParcelas,
  vencimentosDaNotaUnica,
} from './parcelas'
import {
  type FiscalDaNota,
  montarTextoDaNota,
  type OrcamentoDaNota,
  type PagamentoDaNota,
  type ValorDaNota,
} from './textoDaNota'

export const MSG_ESCOLHA_A_PARCELA = 'Escolha a parcela'

/** Tipo da nota gravada: "invoice" pelo documento do cliente, senão nota fiscal (R10). */
export function tipoDaNota(documento: 'nota' | 'invoice'): 'nf' | 'invoice' {
  return documento === 'invoice' ? 'invoice' : 'nf'
}

/** Como a janela abre: nota única quando pode (a maioria dos jobs); só por parcela quando alguma já tem nota. */
export function modoInicialDaEmissao(modos: readonly ModoDeEmissao[]): ModoDeEmissao {
  return modos.includes('unica') ? 'unica' : 'parcela'
}

/** Parcela escolhida ao abrir "só a parcela": a primeira que ainda não tem nota. */
export function parcelaInicialDaEmissao(job: Pick<JobAFaturar<JobParaFaturar>, 'parcelasSemNota'>): number | null {
  const primeira = [...job.parcelasSemNota].sort((a, b) => a.numero - b.numero)[0]
  return primeira ? primeira.numero : null
}

/** Os motivos de pendência da janela (R6), na ordem do protótipo; o texto vem de `rotuloCurtoPendencia`. */
export const OPCOES_DE_PENDENCIA: readonly { valor: TipoPendencia; rotulo: string }[] = [
  { valor: 'pc', rotulo: rotuloCurtoPendencia('pc') },
  { valor: 'dados', rotulo: rotuloCurtoPendencia('dados') },
  { valor: 'aprov', rotulo: rotuloCurtoPendencia('aprov') },
  { valor: 'outro', rotulo: 'Outro' },
]

// ---------------------------------------------------------------------------
// Descrição sugerida

/** O item do orçamento como entra na descrição da nota: rótulo do serviço, documentos e trajetos de idioma. */
export function itemDaDescricaoDaNota(
  item: Pick<ItemOrcamento, 'servico' | 'idiomaOrigem' | 'destinos' | 'quantidadeArquivos' | 'nomesArquivos'>,
  catalogo: CatalogoIdiomas,
): ItemDescricaoNota {
  const origem = item.idiomaOrigem ? nomeDoIdioma(catalogo, item.idiomaOrigem) : ''
  const destinos = item.destinos.map((d) => d.idioma).filter((x): x is string => !!x)
  let trajetos: ItemDescricaoNota['trajetos'] = []
  if (origem) {
    if (usaSoOrigem(item.servico)) trajetos = [{ origem, destino: null }]
    else if (temPar(item.servico)) trajetos = destinos.map((d) => ({ origem, destino: nomeDoIdioma(catalogo, d) }))
  }
  return {
    rotuloServico: rotuloBaseDoServico(item),
    documentos: item.nomesArquivos.length || item.quantidadeArquivos || 0,
    trajetos,
  }
}

export interface EntradaDaDescricao {
  /** Itens aprovados de todos os jobs da nota, na ordem. */
  itens: readonly Pick<
    ItemOrcamento,
    'servico' | 'idiomaOrigem' | 'destinos' | 'quantidadeArquivos' | 'nomesArquivos'
  >[]
  catalogo: CatalogoIdiomas
  jobs: readonly JobDescricaoNota[]
  /** Nota única de job em parcelas: as parcelas e seus vencimentos entram no fim do texto (Provisório P-15). */
  parcelas?: { parcelas: readonly Parcela[]; vencimentos: readonly (DataISO | null)[] } | null
  /**
   * T-155: com `valor`, o texto ganha as linhas de orçamento, valor e parcela, pagamento e dados fiscais (e as
   * parcelas da nota única passam para a linha do valor). Sem `valor`, sai só a frase do serviço de sempre.
   */
  orcamentos?: readonly OrcamentoDaNota[]
  valor?: ValorDaNota
  pagamento?: PagamentoDaNota | null
  fiscal?: FiscalDaNota | null
}

/**
 * R3. Descrição sugerida (`descricaoNota`) e, na nota única com parcelas, "Parcelas: 1ª R$ …, vence …" (P-15).
 * T-155: com os campos novos, vem em linhas depois da frase do serviço (orçamento, valor e parcela, Pix, documento).
 */
export function descricaoSugeridaDaNota({
  itens,
  catalogo,
  jobs,
  parcelas,
  orcamentos,
  valor,
  pagamento,
  fiscal,
}: EntradaDaDescricao): string {
  const base = descricaoNota(
    itens.map((i) => itemDaDescricaoDaNota(i, catalogo)),
    jobs,
  )
  if (valor) {
    const resto = montarTextoDaNota({
      orcamentos: orcamentos ?? [],
      // Nota do mês (vários jobs): o total é de todos e as parcelas seriam só do primeiro; não se listam.
      valor: { ...valor, parcelas: jobs.length > 1 ? null : (valor.parcelas ?? parcelas ?? null) },
      pagamento,
      fiscal,
    })
    return `${base}\n${resto}`
  }
  return parcelas ? `${base} – ${textoDasParcelas(parcelas.parcelas, parcelas.vencimentos)}` : base
}

// ---------------------------------------------------------------------------
// Valores, vencimento e conferência

/**
 * R3. Bruto, impostos e líquido da nota: cada job com o imposto efetivo dele, somados (tudo em reais, T-140).
 * Do tempo em que cada job podia ter um percentual próprio (T-88). Com o imposto fixo (T-168), a nota usa
 * `totaisDaNota`; a parte 2 da T-168 troca a janela de emissão e esta função sai.
 */
export function valoresDaEmissao(entradas: readonly { valor: Valor; impostoPct: number }[]): {
  bruto: Valor
  imposto: Valor
  liquido: Valor
} {
  let bruto = 0
  let imposto = 0
  for (const e of entradas) {
    const v = calcularValoresDoJob({ total: e.valor, impostoPct: e.impostoPct, custos: [] })
    bruto += v.bruto.centavos
    imposto += v.imposto.centavos
  }
  return {
    bruto: { centavos: bruto, moeda: 'BRL' },
    imposto: { centavos: imposto, moeda: 'BRL' },
    liquido: { centavos: bruto - imposto, moeda: 'BRL' },
  }
}

/** Totais da nota com o imposto fixo: o que o texto da nota (T-155, passo 5) mostra. */
export interface TotaisDaNota {
  /** "Valor total bruto": a soma do valor de cada job na nota (ou da parcela, na nota por parcela). */
  bruto: Valor
  /** "Impostos (18%)": o percentual sobre o bruto da nota inteira. */
  imposto: Valor
  /** "Valor líquido a pagar": bruto − imposto (bruto = líquido + imposto, sempre). */
  liquido: Valor
  /** Percentual usado (escala 2: 18% = 1800); zero quando a nota não tem imposto. */
  impostoPct: number
  /** Por que não tem imposto (invoice de empresa de fora); nulo = tem. */
  semImposto: MotivoSemImposto | null
}

/**
 * T-168. Totais da nota (nota única, por parcela ou do mês com vários jobs): o percentual de `impostoDoJob` (o padrão de
 * Configurações; invoice sem imposto) aplicado UMA VEZ sobre o bruto da nota inteira, em centavos inteiros, meio
 * centavo para cima. Não soma o imposto arredondado de cada job: dois jobs de R$ 102,25 dão R$ 36,81 (18% de
 * R$ 204,50), não R$ 18,41 + R$ 18,41 = R$ 36,82. O cálculo job a job (`calcularValoresDoJob`) continua onde não há
 * nota agrupada: Financeiro do job e margem do Resumo.
 * Provisório P-168-10 (pergunta à Fernanda): o imposto da nota do mês sai do total da nota, como a prefeitura calcula.
 * Todos os jobs de uma nota têm o mesmo documento (a lista já separa); job pago sem nota nunca chega à emissão
 * (P-168-07), por isso a baixa não entra aqui.
 */
export function totaisDaNota(e: {
  /** O valor de cada job na nota (`dadosDaEmissao().valores`), em reais. */
  valores: readonly Valor[]
  /** Imposto padrão de Configurações (escala 2). */
  padraoPct: number
  documentoFiscal: JobFinanceiro['documentoFiscal']
}): TotaisDaNota {
  const { pct, semImposto } = impostoDoJob({ padraoPct: e.padraoPct, documentoFiscal: e.documentoFiscal })
  const bruto = somaEmReais(e.valores)
  const imposto = aplicarPercentual(bruto, pct)
  return {
    bruto: { centavos: bruto, moeda: 'BRL' },
    imposto: { centavos: imposto, moeda: 'BRL' },
    liquido: { centavos: bruto - imposto, moeda: 'BRL' },
    impostoPct: pct,
    semImposto,
  }
}

export interface EntradaDaEmissao {
  jobs: readonly JobAFaturar<JobParaFaturar>[]
  modo: ModoDeEmissao
  /** Parcela da nota por parcela; ignorada na nota única. */
  parcelaNumero: number | null
  emissao: DataISO | null
  cal: Calendario
}

export interface DadosDaEmissao {
  /** Parcela que a nota cobre; nulo = nota única (`p_parcela_numero`). */
  parcelaNumero: number | null
  /** O valor de cada job na nota (R4, P-16) e o total. */
  valores: { jobId: string; valor: Valor }[]
  total: Valor
  /** Vencimento sugerido para a emissão dada; nulo = sem sugestão (sem emissão). */
  vencimentoSugerido: DataISO | null
  /**
   * Nota única de job em 2 ou mais parcelas: cada parcela com o vencimento calculado, só para mostrar (P-10). O
   * vencimento gravado é o da última, e não se digita.
   */
  parcelasDaNotaUnica: { parcela: Parcela; vencimento: DataISO | null }[] | null
  vencimentoDigitavel: boolean
  /** "Conta da entrega" ou "Conta da nota". */
  baseDoVencimento: string
}

/** Tudo o que a janela mostra de valor e vencimento para a escolha atual (nota única ou parcela). */
export function dadosDaEmissao({ jobs, modo, parcelaNumero, emissao, cal }: EntradaDaEmissao): DadosDaEmissao {
  const porParcela = modo === 'parcela' && jobs.length === 1 && jobs[0].modos.includes('parcela')
  const numero = porParcela ? parcelaNumero : null
  const valores = jobs.map((j) => ({ id: j.id, total: valorDaNotaDoJob(j, numero) }))
  const { vinculos, total } = valoresDaNota(valores)
  // Provisório T-86 C: a nota do mês sugere o vencimento pelo primeiro job (os do mês têm a mesma condição do cliente).
  const primeiro = jobs[0]
  const sugerido = vencimentoSugerido(primeiro, emissao, cal, numero)

  let parcelasDaNotaUnica: DadosDaEmissao['parcelasDaNotaUnica'] = null
  if (numero === null && primeiro.parcelas.length >= 2) {
    const dataBase = dataBaseDoVencimento({
      base: regraDoVencimento(primeiro).base,
      liberadoEm: primeiro.liberadoEm,
      emissaoNota: emissao,
      semEmissao: semEmissaoDeNota(primeiro),
    })
    const vencimentos = vencimentosDaNotaUnica(primeiro.parcelas, dataBase, regraDoVencimento(primeiro), emissao, cal)
    parcelasDaNotaUnica = primeiro.parcelas.map((parcela, i) => ({ parcela, vencimento: vencimentos[i] }))
  }

  return {
    parcelaNumero: numero,
    valores: vinculos.map((v) => ({ jobId: v.jobId, valor: v.valor })),
    total,
    vencimentoSugerido: sugerido,
    parcelasDaNotaUnica,
    vencimentoDigitavel: parcelasDaNotaUnica === null,
    baseDoVencimento: fraseDaBaseDoVencimento(primeiro),
  }
}

export interface EntradaDaConferencia {
  numero: string
  emissao: DataISO | null
  hoje?: DataISO
  vencimento: DataISO | null
  modo: ModoDeEmissao
  parcelaNumero: number | null
  jobs: readonly (JobAFaturar<JobParaFaturar> & { pendenciaAberta: boolean })[]
}

/**
 * R4, R6, R15. O que impede "Registrar emissão" (as frases do banco, de `validarEmissao`), mais a escolha da parcela
 * quando a nota é por parcela. Lista vazia = pode registrar.
 */
export function conferirEmissaoDaJanela({
  numero,
  emissao,
  hoje,
  vencimento,
  modo,
  parcelaNumero,
  jobs,
}: EntradaDaConferencia): string[] {
  const porParcela = modo === 'parcela' && jobs.length === 1 && jobs[0].modos.includes('parcela')
  const erros: string[] = []
  if (porParcela && parcelaNumero === null) erros.push(MSG_ESCOLHA_A_PARCELA)
  erros.push(
    ...validarEmissao({
      numero,
      emissao,
      hoje,
      vencimento,
      parcelaNumero: porParcela ? parcelaNumero : null,
      jobs: jobs.map((j) => ({
        clienteId: j.clienteId,
        pendenciaAberta: j.pendenciaAberta,
        notaEmVigor: notasEmVigorDoJob(j).length > 0,
        parcelas: parcelasDoJob(j),
        notas: notasEmVigorDoJob(j),
      })),
    }),
  )
  return erros
}

/** O documento da nota (todos os jobs de uma nota têm o mesmo; a lista já separa por documento). */
export function documentoDaEmissao(jobs: readonly JobParaFaturar[]): 'nota' | 'invoice' {
  return documentoDoJob(jobs[0])
}
