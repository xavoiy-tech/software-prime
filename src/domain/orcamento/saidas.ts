/**
 * Modelo comum das saídas do orçamento (T-50, R1): o e-mail (T-50) e, depois, o Word e o PDF
 * (N-34, N-35) leem o mesmo modelo. Regra pura: sem banco, sem relógio, sem tela.
 *
 * Fontes: docs/04 "Saídas do orçamento"; protótipo `orcModel` l. 1023-1039, `deFam`/`deJoin`
 * l. 1021-1022. Nenhum nome de pessoa, CNPJ ou chave Pix aqui; tudo chega por argumento.
 *
 * Os valores chegam prontos (subtotais da T-43, rateio por arquivo da T-44) e já na moeda do
 * orçamento: moedas nunca são somadas aqui (docs/12 §5, bug 2).
 */

import { type Centavos, formatarDecimalBR, type Moeda } from '../dinheiro'
import { formatarData } from '../formato'
import { type EntradaTextoPrazoCliente, type ParametrosPrazo, textoPrazoCliente } from '../prazo-orcamento'
import {
  aplicarHeranca,
  type CatalogoIdiomas,
  ehOrigemExtra,
  type ItemOrcamento,
  idiomasDeDestino,
  NOME_CURTO_DO_SERVICO,
  nomeDoIdioma,
  numeroDeAlvos,
  opcoesAtivas,
  PORTUGUES,
  precisaEnvio,
  rotuloBaseDoServico,
  type Servico,
  usaArquivosDoAnterior,
  usaSoOrigem,
} from './item'
import type { TotalDoOrcamento } from './opcoes'
import type { LinhaDeValor, TipoDeLinha } from './subtotais'
import type { TotalDoBloco } from './total'
import { soInterpretacao } from './validacao'
import type { ResultadoPorArquivo } from './valorPorArquivo'

// ---------------------------------------------------------------------------
// Entrada

/** Arquivo com o valor rateado (T-44), quando o orçamento cobra "valor por arquivo". */
export interface ArquivoComValor {
  nome: string
  valor: Centavos
}

/** Valores e prazo de uma opção (orçamento com opções). */
export interface OpcaoDaEntrada {
  bruto: Centavos
  total: Centavos
  /** Taxa de urgência desta opção (`TotalDoBloco.urgencia`); ausente ou zero = sem. */
  urgencia?: Centavos
  /** Complemento do valor mínimo desta opção (`bruto − brutoSemMinimo`); ausente ou zero = o mínimo não entrou. */
  minimo?: Centavos
  prazo: EntradaTextoPrazoCliente
}

export interface EntradaDoModelo {
  /** Número do orçamento; nulo ou vazio = sem número. */
  numero: string | null
  moeda: Moeda
  /** Os itens do orçamento, na ordem. A herança do "+ idioma" de origem é aplicada aqui (idempotente). */
  itens: readonly ItemOrcamento[]
  catalogo: CatalogoIdiomas
  comOpcoes: boolean
  valorPorArquivo: boolean
  /** Subtotal de cada item (T-43), na mesma posição de `itens`. */
  subtotais: readonly Centavos[]
  /** Por item, os arquivos com o valor rateado (T-44). Só é lido com `valorPorArquivo`. */
  arquivosComValor: ReadonlyArray<readonly ArquivoComValor[] | undefined>
  /**
   * Por item, as linhas de valor do subtotal (T-43), na mesma posição de `itens`. Só os extras (cartório, taxa de
   * serviço e envio) são lidos, e só com `valorPorArquivo` (T-175, R1). Ausente = sem extras.
   */
  linhasDosItens?: ReadonlyArray<readonly LinhaDeValor[]>
  urgente: boolean
  /** Percentual da taxa de urgência, escala 2 (2000 = 20%); nulo = não informado. */
  urgenciaPct: number | null
  /** Soma dos itens com a urgência (e o mínimo do cliente, se entrou), antes do desconto. */
  bruto: Centavos
  /**
   * Valor da taxa de urgência já calculado (`TotalDoBloco.urgencia`, T-44). Quando vem, é o que o
   * e-mail mostra; sem ele cai em "bruto − soma dos itens", que erra com o mínimo do cliente.
   */
  urgenciaValor?: Centavos
  /**
   * Quanto o valor mínimo (do cliente ou da tabela padrão) acrescentou ao bruto (`TotalDoBloco.bruto − brutoSemMinimo`,
   * T-180). O mínimo não está nos subtotais dos itens: com "valor por arquivo" vira a linha "Complemento do valor
   * mínimo". Ausente ou zero = o mínimo não entrou.
   */
  minimoValor?: Centavos
  /** Total final (já com desconto; ou o total digitado à mão). */
  total: Centavos
  /**
   * O total foi digitado à mão: o desconto não aparece. Quem chama calcula isto como o protótipo
   * (`man` l. 1035): só é "à mão" se o total digitado DIFERE do total calculado em 1 centavo ou
   * mais. Total digitado igual ao calculado deve vir `false`; senão o desconto some do e-mail.
   */
  totalManual: boolean
  desconto: Centavos
  /**
   * Opções: uma por linha (pelo serviço principal do grupo), na ordem das linhas. Com versão dupla
   * ou "+ idioma" há menos linhas do que itens: a tela manda uma opção por linha. Se o número
   * não bater, o e-mail não é montado (aviso `opcoes_nao_batem`). Com opções ativas e uma só
   * linha (dois itens em que um é "+ idioma"), sai "Opção 1" isolada, como no protótipo.
   */
  opcoes: readonly OpcaoDaEntrada[]
  /** O desconto vale nas opções (`dscOn`). */
  descontoAtivo: boolean
  prazo: EntradaTextoPrazoCliente
  /** `configuracao_empresa` (folga do prazo do cliente). */
  parametrosPrazo: ParametrosPrazo
}

// ---------------------------------------------------------------------------
// Saída

export interface ArquivoDaLinha {
  nome: string
  /** Só com "valor por arquivo" (fora da versão dupla). */
  valor: Centavos | null
}

/** Extras que saem em linha própria quando o valor aparece arquivo por arquivo (T-175, R1). */
export const TIPOS_DE_EXTRA = [
  'cdt',
  'apostila',
  'reconhecimento',
  'taxa_servico',
  'envio',
] as const satisfies readonly TipoDeLinha[]
export type TipoDeExtra = (typeof TIPOS_DE_EXTRA)[number]

/** Um extra do serviço (cartório, taxa de serviço ou envio), já somado em centavos e na moeda do orçamento. */
export interface ExtraDaLinha {
  /**
   * `legenda` e `ajuste` fecham a conta quando os arquivos não cobrem todo o valor do serviço (legendagem, ou rateio
   * com diferença de R$ 1,00 ou mais, `valorPorArquivo.ts`); os demais são os extras do cadastro.
   */
  tipo: TipoDeExtra | 'legenda' | 'ajuste'
  /** "CDT", "Apostilamento", "Reconhecimento de firma", "Taxa de serviço", "Envio por Correios" ou "Envio por Motoboy". */
  rotulo: string
  /** Maior que zero (extra sem valor não vira linha); só o `ajuste` pode ser negativo. */
  valor: Centavos
}

export interface LinhaDasSaidas {
  titulo: string
  /** "Inglês → Português"; vazio no Apostilamento. */
  par: string
  /** Partes unidas por " · "; vazio se não há. */
  detalhe: string
  /** Soma do principal, dos "+ idioma" e da etapa 2 da versão dupla. */
  valor: Centavos
  estimado: boolean
  arquivos: ArquivoDaLinha[]
  /** Os `arquivos` trazem o valor de cada um. */
  arquivosComValor: boolean
  /**
   * 2 ou mais idiomas de destino, ou "+ idioma" de origem: o valor por arquivo só cobre o primeiro idioma e nenhuma
   * saída o mostra (T-121, R3; T-175, R2). Sai só o nome dos arquivos e o valor do serviço (`valorSemExtras`).
   */
  tabelaParcial: boolean
  /**
   * Com "valor por arquivo": os extras do serviço, um por tipo, na ordem CDT, apostilamento, reconhecimento, taxa de
   * serviço e envio, sem os de valor zero (T-175, R1). Sem "valor por arquivo", sempre vazio: os extras ficam
   * somados no valor.
   */
  extras: ExtraDaLinha[]
  /** `valor` menos os `extras`: o que cobre os arquivos (o valor do serviço). Sem "valor por arquivo", igual a `valor`. */
  valorSemExtras: Centavos
  /** Forma de entrega da juramentada, sem prefixo; nulo se não é juramentada ou nada foi marcado. */
  entrega: string | null
  /** A linha usa os mesmos arquivos da anterior (os detalhes vão para o fim do grupo). */
  mesmoArquivo: boolean
  /** Posição do item principal da linha em `aplicarHeranca(itens)` (Word e PDF leem o item). */
  indiceDoItem: number
  servico: Servico
  /**
   * Idiomas separados para o Word (T-66, R7): origens da família sem repetir, unidas por " e "; na versão dupla, o
   * idioma de origem. Vazio no Apostilamento.
   */
  origem: string
  /**
   * Destinos separados por vírgula; na versão dupla, "Português → <destinos da etapa 2>". Vazio no Apostilamento e
   * nos serviços que só têm origem (revisão, transcrição).
   */
  destino: string
}

export interface OpcaoDasSaidas {
  bruto: Centavos
  total: Centavos
  /** Taxa de urgência da opção (zero se não é urgente ou não há). */
  urgencia: Centavos
  /** Complemento do valor mínimo da opção (zero se o mínimo não entrou). */
  minimo: Centavos
  /** Desconto da opção (zero se não há ou não vale). */
  desconto: Centavos
  prazoTexto: string | null
}

export interface ModeloDasSaidas {
  numero: string
  moeda: Moeda
  linhas: LinhaDasSaidas[]
  /** Opções valem só com 2 ou mais serviços (`opcoesAtivas`). */
  comOpcoes: boolean
  valorPorArquivo: boolean
  urgente: boolean
  /** Bruto − soma dos itens; zero se não é urgente ou não há diferença. */
  urgenciaValor: Centavos
  urgenciaPct: number | null
  /** Complemento do valor mínimo (T-180): o que o mínimo acrescentou aos itens; zero se não entrou. */
  minimoValor: Centavos
  /** Desconto do orçamento; zero se não há ou o total foi digitado à mão. */
  descontoValor: Centavos
  total: Centavos
  /** Texto do prazo ao cliente; nulo se só há interpretação. */
  prazoTexto: string | null
  /** Alguma linha tem cotação estimada. */
  estimado: boolean
  opcoes: OpcaoDasSaidas[]
}

// ---------------------------------------------------------------------------
// Adaptadores dos resultados da T-44 (puros)

/** Bloco que vale como "o orçamento": o único, ou a opção de menor total (a primeira no empate). */
function blocoPrincipal(t: TotalDoOrcamento): TotalDoBloco {
  return t.blocos.reduce((a, b) => (b.calculado < a.calculado ? b : a))
}

/**
 * Campos de valor da entrada a partir de `totalDoOrcamento` (T-44): bruto, total, desconto,
 * urgência pronta e "digitado à mão" (diferença do digitado para o calculado de 1 centavo ou mais).
 */
export function valoresDaEntradaPeloTotal(
  t: TotalDoOrcamento,
): Pick<EntradaDoModelo, 'moeda' | 'bruto' | 'total' | 'desconto' | 'urgenciaValor' | 'minimoValor' | 'totalManual'> {
  const bloco = blocoPrincipal(t)
  return {
    moeda: t.moeda,
    bruto: bloco.bruto,
    total: t.total,
    desconto: bloco.desconto,
    urgenciaValor: bloco.urgencia,
    minimoValor: bloco.bruto - bloco.brutoSemMinimo,
    totalManual: !!t.ajusteManual && t.ajusteManual.diferenca !== 0,
  }
}

/** Uma opção da entrada por bloco de opção (T-44), com o prazo de cada uma. */
export function opcoesDaEntradaPelosBlocos(
  t: TotalDoOrcamento,
  prazos: readonly EntradaTextoPrazoCliente[],
): OpcaoDaEntrada[] {
  return t.blocos.map((b, n) => ({
    bruto: b.bruto,
    total: b.calculado,
    urgencia: b.urgencia,
    minimo: b.bruto - b.brutoSemMinimo,
    prazo: prazos[n],
  }))
}

/** Arquivos com valor (T-44) para a entrada; recusa moeda diferente da do orçamento. */
export function arquivosComValorDoResultado(
  r: ResultadoPorArquivo | null,
  moeda: Moeda,
): ArquivoComValor[] | undefined {
  if (!r) return undefined
  return r.arquivos.map((a) => {
    if (a.moeda !== moeda) throw new Error(`arquivo "${a.nome}" em ${a.moeda}, orçamento em ${moeda}`)
    return { nome: a.nome, valor: a.total }
  })
}

// ---------------------------------------------------------------------------
// Pedaços (exportados para teste)

/** 1234 → "1.234" (sem depender do idioma do navegador). */
export function numeroComMilhar(n: number): string {
  return String(Math.trunc(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.')
}

const ROTULO_DO_EXTRA: Record<Exclude<TipoDeExtra, 'envio'>, string> = {
  cdt: 'CDT',
  apostila: 'Apostilamento',
  reconhecimento: 'Reconhecimento de firma',
  taxa_servico: 'Taxa de serviço',
}

const ROTULO_DO_ENVIO = { correios: 'Envio por Correios', motoboy: 'Envio por Motoboy' } as const

const ehExtra = (tipo: TipoDeLinha): tipo is TipoDeExtra => (TIPOS_DE_EXTRA as readonly TipoDeLinha[]).includes(tipo)

/**
 * Extras de um serviço (T-175, R1): soma, por tipo, das linhas de valor dos itens do grupo (principal, "+ idioma" e
 * etapa 2). Zero fica de fora. O envio leva o meio do item (Correios ou Motoboy); sem meio, "Envio".
 */
function extrasDoGrupo(
  grupo: readonly number[],
  itens: readonly ItemOrcamento[],
  linhasDosItens: NonNullable<EntradaDoModelo['linhasDosItens']>,
): ExtraDaLinha[] {
  const somas = new Map<TipoDeExtra, Centavos>()
  for (const k of grupo)
    for (const l of linhasDosItens[k] ?? [])
      if (ehExtra(l.tipo)) somas.set(l.tipo, (somas.get(l.tipo) ?? 0) + l.centavos)
  const meio = grupo.map((k) => itens[k].extras.envio?.meio).find((m) => !!m)
  const rotuloDoEnvio = meio ? ROTULO_DO_ENVIO[meio] : 'Envio'
  return TIPOS_DE_EXTRA.flatMap((tipo) => {
    const valor = somas.get(tipo) ?? 0
    if (valor <= 0) return []
    return [{ tipo, rotulo: tipo === 'envio' ? rotuloDoEnvio : ROTULO_DO_EXTRA[tipo], valor }]
  })
}

/**
 * Linha que fecha a conta de um serviço com valor por arquivo (T-175): o que sobra do valor do serviço depois da soma
 * dos arquivos. Legendagem (ou vídeo) que explica toda a sobra sai como "Legendagem"; qualquer outra diferença,
 * como "Ajuste". Sem sobra, nada.
 */
function linhaQueFecha(
  grupo: readonly number[],
  linhasDosItens: NonNullable<EntradaDoModelo['linhasDosItens']>,
  sobra: Centavos,
): ExtraDaLinha | null {
  if (sobra === 0) return null
  const legendagem = grupo
    .flatMap((k) => linhasDosItens[k] ?? [])
    .filter((l) => l.tipo === 'legenda' || l.tipo === 'video')
    .reduce((soma, l) => soma + l.centavos, 0)
  if (legendagem > 0 && legendagem === sobra) return { tipo: 'legenda', rotulo: 'Legendagem', valor: sobra }
  return { tipo: 'ajuste', rotulo: 'Ajuste', valor: sobra }
}

/** Linha que mostra o que o valor mínimo acrescentou, com "valor por arquivo" (T-180; nome provisório, rodada 6). */
export const ROTULO_DO_MINIMO = 'Complemento do valor mínimo'

/** "Taxa de urgência (20%)", ou só "Taxa de urgência" sem percentual (T-175, R1). */
export function rotuloDaUrgencia(pct: number | null): string {
  return pct ? `Taxa de urgência (${formatarDecimalBR(pct, 2, { minimoCasas: 0 })}%)` : 'Taxa de urgência'
}

/** Nomes dos idiomas sem repetir, unidos por " e " (`deJoin`). */
function origensDaFamilia(familia: readonly ItemOrcamento[], catalogo: CatalogoIdiomas): string {
  const codigos = [...new Set(familia.map((x) => x.idiomaOrigem).filter((x): x is string => !!x))]
  return codigos.map((c) => nomeDoIdioma(catalogo, c)).join(' e ')
}

function nomesDosDestinos(item: ItemOrcamento, catalogo: CatalogoIdiomas): string {
  return idiomasDeDestino(item)
    .map((c) => nomeDoIdioma(catalogo, c))
    .join(', ')
}

function textoDoPar(
  item: ItemOrcamento,
  familia: readonly ItemOrcamento[],
  etapa2: ItemOrcamento | null,
  catalogo: CatalogoIdiomas,
): string {
  if (item.servico === 'apostilamento') return ''
  if (usaSoOrigem(item.servico)) return item.idiomaOrigem ? nomeDoIdioma(catalogo, item.idiomaOrigem) : ''
  const destinos = nomesDosDestinos(item, catalogo)
  if (etapa2) {
    const origem = item.idiomaOrigem ? nomeDoIdioma(catalogo, item.idiomaOrigem) : ''
    const portugues = catalogo.get(PORTUGUES)?.nome ?? 'Português'
    return `${origem} → ${portugues} → ${nomesDosDestinos(etapa2, catalogo)}`
  }
  const origem = origensDaFamilia(familia, catalogo)
  if (!origem && !destinos) return ''
  return `${origem} → ${destinos}`
}

/** Origem e destino separados (R7 da T-66), com as mesmas regras de `textoDoPar`. */
function idiomasSeparados(
  item: ItemOrcamento,
  familia: readonly ItemOrcamento[],
  etapa2: ItemOrcamento | null,
  catalogo: CatalogoIdiomas,
): { origem: string; destino: string } {
  if (item.servico === 'apostilamento') return { origem: '', destino: '' }
  if (etapa2) {
    const origem = item.idiomaOrigem ? nomeDoIdioma(catalogo, item.idiomaOrigem) : ''
    const portugues = catalogo.get(PORTUGUES)?.nome ?? 'Português'
    const destinos = nomesDosDestinos(etapa2, catalogo)
    return { origem, destino: destinos ? `${portugues} → ${destinos}` : portugues }
  }
  const origem = origensDaFamilia(familia, catalogo)
  if (usaSoOrigem(item.servico)) return { origem, destino: '' }
  return { origem, destino: nomesDosDestinos(item, catalogo) }
}

function textoDoEvento(item: ItemOrcamento): string | null {
  const dias = item.eventos.filter((e) => !!e.data)
  if (!dias.length) return null
  const partes = dias.map(
    (e) => `${formatarData(e.data)}${e.inicio ? ` das ${e.inicio}` : ''}${e.fim ? ` às ${e.fim}` : ''}`,
  )
  return `Evento: ${partes.join('; ')}`
}

function textoDaEntrega(item: ItemOrcamento): string | null {
  if (item.servico !== 'juramentada') return null
  const entrega = item.entrega === 'fisico' ? 'Via física' : item.entrega === 'digital' ? 'Digital' : ''
  const x = item.extras
  const extras = [
    x.cdt ? 'CDT' : '',
    x.apostila ? 'apostilamento' : '',
    x.reconhecimento ? 'reconhecimento de firma' : '',
  ]
  const partes = [entrega, ...extras].filter(Boolean)
  if (!partes.length) return null
  const meio = x.envio?.meio
  const envio = precisaEnvio(item) && meio ? ` · envio por ${meio === 'correios' ? 'Correios' : 'Motoboy'}` : ''
  return `${partes.join(' + ')}${envio}`
}

function detalheDoItem(item: ItemOrcamento, usaArquivosAnteriores: boolean, versaoDupla: boolean): string {
  const det: string[] = []
  if (item.servico === 'interpretacao') {
    const evento = textoDoEvento(item)
    if (evento) det.push(evento)
  } else if (item.servico === 'apostilamento') {
    det.push(`${numeroComMilhar(item.apostilamento?.quantidade ?? item.quantidadeArquivos ?? 0)} apostila(s)`)
  } else {
    const arquivos = item.quantidadeArquivos
    if (arquivos && arquivos > 0 && !(usaArquivosAnteriores && !versaoDupla))
      det.push(`${numeroComMilhar(arquivos)} arquivo(s)`)
    if (item.legenda) {
      const tipo =
        item.legendaTipo === 'srt' ? ' (arquivo SRT)' : item.legendaTipo === 'queimada' ? ' (legenda queimada)' : ''
      det.push(`com legendagem${tipo}`)
    }
  }
  const entrega = textoDaEntrega(item)
  if (entrega) det.push(`Entrega: ${entrega}`)
  return det.join(' · ')
}

// ---------------------------------------------------------------------------
// O modelo

/** R1: uma linha por serviço (a etapa 2 e os "+ idioma" entram na linha do principal). */
export function montarModeloDasSaidas(entrada: EntradaDoModelo): ModeloDasSaidas {
  const { catalogo } = entrada
  const itens = aplicarHeranca(entrada.itens)
  const subtotal = (n: number): Centavos => entrada.subtotais[n] ?? 0
  const soInt = soInterpretacao(itens)
  const linhas: LinhaDasSaidas[] = []

  itens.forEach((item, n) => {
    if (item.dupla?.etapa === 2 || ehOrigemExtra(itens, n)) return

    const indiceDaEtapa2 =
      item.dupla?.etapa === 1
        ? itens.findIndex((x, k) => k !== n && x.dupla?.grupo === item.dupla?.grupo && x.dupla?.etapa === 2)
        : -1
    const etapa2 = indiceDaEtapa2 >= 0 ? itens[indiceDaEtapa2] : null

    const indicesDaFamilia = [n]
    for (let k = n + 1; k < itens.length && ehOrigemExtra(itens, k); k++) indicesDaFamilia.push(k)
    const familia = indicesDaFamilia.map((k) => itens[k])
    const grupo = etapa2 ? [...indicesDaFamilia, indiceDaEtapa2] : indicesDaFamilia

    const titulo = etapa2 ? `Versão dupla ${NOME_CURTO_DO_SERVICO[item.servico]}` : rotuloBaseDoServico(item)
    const mesmoArquivo = usaArquivosDoAnterior(itens, n)
    const valor = grupo.reduce((soma, k) => soma + subtotal(k), 0)
    const estimado = grupo.some((k) => itens[k].destinos.some((d) => d.cotacao?.estimada === true))

    const tabelaParcial = familia.length > 1 || numeroDeAlvos(item) > 1
    // T-175, R2: com mais de um idioma o valor por arquivo só cobre o primeiro; não sai nenhum.
    const comValor = entrada.valorPorArquivo && !etapa2 && !tabelaParcial ? (entrada.arquivosComValor[n] ?? []) : []
    const extras = entrada.valorPorArquivo ? extrasDoGrupo(grupo, itens, entrada.linhasDosItens ?? []) : []
    const arquivosComValor = comValor.length > 0
    const valorSemExtras = valor - extras.reduce((soma, x) => soma + x.valor, 0)
    if (arquivosComValor) {
      const somaDosArquivos = comValor.reduce((soma, f) => soma + f.valor, 0)
      const fecha = linhaQueFecha(grupo, entrada.linhasDosItens ?? [], valorSemExtras - somaDosArquivos)
      if (fecha) extras.push(fecha)
    }
    const arquivos: ArquivoDaLinha[] = arquivosComValor
      ? comValor.map((f) => ({ nome: f.nome, valor: f.valor }))
      : item.nomesArquivos
          .map((nome) => nome.trim())
          .filter(Boolean)
          .map((nome) => ({ nome, valor: null }))

    linhas.push({
      titulo,
      par: textoDoPar(item, familia, etapa2, catalogo),
      detalhe: detalheDoItem(item, mesmoArquivo, !!etapa2),
      valor,
      estimado,
      arquivos,
      arquivosComValor,
      tabelaParcial,
      extras,
      valorSemExtras,
      entrega: textoDaEntrega(item),
      mesmoArquivo,
      indiceDoItem: n,
      servico: item.servico,
      ...idiomasSeparados(item, familia, etapa2, catalogo),
    })
  })

  const soma = itens.reduce((acc, _, n) => acc + subtotal(n), 0)
  // Urgência e desconto aparecem a partir de 1 centavo (o protótipo usa "> 0,004" sobre valor já
  // arredondado a 2 casas, que é o mesmo que 1 centavo em inteiros).
  const diferenca = entrada.urgenciaValor ?? entrada.bruto - soma - (entrada.minimoValor ?? 0)
  const urgenciaValor = entrada.urgente && diferenca > 0 ? diferenca : 0
  const minimoValor = !entrada.totalManual && (entrada.minimoValor ?? 0) > 0 ? (entrada.minimoValor ?? 0) : 0
  const descontoValor = !entrada.totalManual && entrada.desconto > 0 ? entrada.desconto : 0
  const textoDoPrazo = (p: EntradaTextoPrazoCliente) =>
    textoPrazoCliente({ ...p, soInterpretacao: soInt }, entrada.parametrosPrazo)

  return {
    numero: entrada.numero?.trim() ?? '',
    moeda: entrada.moeda,
    linhas,
    comOpcoes: opcoesAtivas(entrada.comOpcoes, itens),
    valorPorArquivo: entrada.valorPorArquivo,
    urgente: entrada.urgente,
    urgenciaValor,
    urgenciaPct: entrada.urgenciaPct,
    minimoValor,
    descontoValor,
    total: entrada.total,
    prazoTexto: textoDoPrazo(entrada.prazo),
    estimado: linhas.some((l) => l.estimado),
    opcoes: entrada.opcoes.map((o) => ({
      bruto: o.bruto,
      total: o.total,
      urgencia: entrada.urgente && (o.urgencia ?? 0) > 0 ? (o.urgencia ?? 0) : 0,
      minimo: !entrada.totalManual && (o.minimo ?? 0) > 0 ? (o.minimo ?? 0) : 0,
      desconto: entrada.descontoAtivo && o.bruto - o.total > 0 ? o.bruto - o.total : 0,
      prazoTexto: textoDoPrazo(o.prazo),
    })),
  }
}
