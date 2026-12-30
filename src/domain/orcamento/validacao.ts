/**
 * O que falta preencher no orçamento (T-36, R24–R28, R32).
 * Protótipo `itemFalta` l. 284–297, `valFalta` l. 298–302, `valFaltaX` l. 310, `orcBloq`
 * l. 306–309, `orcCompl` l. 587, `salvaPed` l. 1807–1813.
 *
 * Cada função devolve a PRIMEIRA falta, na ordem do protótipo, ou `null`. A falta traz a
 * mensagem e um campo abstrato (item, alvo, posição e nome) para a tela levar o foco; nunca
 * id de elemento da tela.
 *
 * Subtotais, totais e o valor ao cliente da cotação vêm já calculados (T-43, T-44); o risco de
 * formatação e a mídia entre os arquivos, da T-38. Aqui só se compara com zero e com nulo.
 */

import type { DataISO } from '../diasUteis'
import type { Centavos } from '../dinheiro'
import {
  alvosDoItem,
  aplicarHeranca,
  type CatalogoIdiomas,
  cobrancaDaFormatacao,
  destinoDoAlvo,
  ehOrigemExtra,
  type ItemOrcamento,
  idiomasDeDestino,
  legendaPossivel,
  NOME_DA_FORMATACAO,
  NOME_DO_SERVICO,
  nomeDoIdioma,
  opcoesAtivas,
  palavrasOpcionais,
  podeSerDaEquipe,
  precisaEnvio,
  rotuloDoServico,
  temExtraDeCartorio,
  temFormatacao,
  temOpcaoPelaMetade,
  temPar,
  usaArquivosDoAnterior,
  usaSoOrigem,
  vaiParaCotacao,
} from './item'

// ---------------------------------------------------------------------------
// Tipos

/** Campos que uma falta pode apontar. */
export type NomeDoCampo =
  | 'cliente'
  | 'clienteTipo'
  | 'solicitante'
  | 'consultor'
  | 'servicos'
  | 'prazo'
  | 'prazoTipo'
  | 'prazoCliente'
  | 'formatacao'
  | 'formatacaoConferida'
  | 'formatacaoQtdArquivos'
  | 'paginas'
  | 'imagens'
  | 'entrega'
  | 'envio'
  | 'envioValor'
  | 'origem'
  | 'destino'
  | 'eventoData'
  | 'eventoInicio'
  | 'eventoFim'
  | 'quantidadeVideos'
  | 'duracaoVideo'
  | 'legendaTipo'
  | 'minutosLegenda'
  | 'palavras'
  | 'quantidadeArquivos'
  | 'nomesArquivos'
  | 'cdt'
  | 'apostila'
  | 'reconhecimento'
  | 'taxaServico'
  | 'apostilamentoCartorio'
  | 'apostilamentoTaxa'
  | 'precoLegenda'
  | 'precoVideo'
  | 'preco'
  | 'precoFormatacao'
  | 'cotacao'
  | 'totalManual'
  | 'condicaoPagamento'
  | 'formaPagamento'

export interface CampoDaFalta {
  nome: NomeDoCampo
  /** Posição do item em `itens`. */
  item?: number
  /** Alvo (destino) dentro do item. */
  alvo?: number
  /** Dia do evento ou vídeo dentro do item. */
  posicao?: number
}

export interface Falta {
  mensagem: string
  campo: CampoDaFalta
}

/** Enum `tipo_cliente` (docs/14 §11). */
export type TipoCliente = 'pf' | 'pj' | 'agencia' | 'estrangeira'

/** Enum `prazo_tipo` (docs/14 §11). */
export type PrazoTipo = 'ideal' | 'fatal' | 'data'

/** O orçamento como as regras precisam dele. */
export interface OrcamentoParaValidar {
  /** `id` nulo = cliente novo (ainda não cadastrado). */
  cliente: { id: string | null; nome: string; tipo: TipoCliente | null }
  solicitante: string | null
  consultorId: string | null
  itens: ItemOrcamento[]
  comOpcoes: boolean
  prazo: { tipo: PrazoTipo | null; data: DataISO | null; dataCliente: DataISO | null }
  condicaoPagamento: string | null
  formaPagamento: string | null
  /** "Valor por arquivo": o total não pode ser arredondado à mão. */
  valorPorArquivo: boolean
  /** Total digitado à mão; nulo = vale o calculado. */
  totalManual: Centavos | null
  enviadoEm: DataISO | null
  arquivadoEm: DataISO | null
  temJob: boolean
}

/** Padrões do cartório (`configuracao_empresa`, T-14, `numeric(14,2)`). */
export interface PadroesDoCartorio {
  apostila: Centavos | null
  reconhecimento: Centavos | null
}

/** Valores já calculados pela T-43/T-44, por posição do item. */
export interface ValoresCalculados {
  subtotalDoItem(indice: number): Centavos
  /** Nulo = falta o valor ao cliente (inclui fornecedor em moeda diferente). */
  valorAoClienteDaCotacao(indice: number, alvo: number): Centavos | null
  total: Centavos
  totalCalculado: Centavos
}

export interface ContextoDasRegras {
  catalogo: CatalogoIdiomas
  padroesCartorio: PadroesDoCartorio
}

export interface ContextoDoOrcamento extends ContextoDasRegras {
  valores: ValoresCalculados
}

// ---------------------------------------------------------------------------
// Auxiliares

const positivo = (v: number | null | undefined): boolean => typeof v === 'number' && v > 0
const vazio = (s: string | null | undefined): boolean => !s?.trim()

/** Só Interpretação: o prazo é dispensado (`soInt` l. 315). */
export function soInterpretacao(itens: readonly ItemOrcamento[]): boolean {
  return itens.length > 0 && itens.every((it) => it.servico === 'interpretacao')
}

/** " (Inglês → Português)" ou " (Inglês)" na Revisão (`pairTag` l. 311). */
function etiquetaDoPar(item: ItemOrcamento, alvo: number, catalogo: CatalogoIdiomas): string {
  const nome = (c: string | null | undefined) => (c ? nomeDoIdioma(catalogo, c) : '')
  if (item.servico === 'revisao') return item.idiomaOrigem ? ` (${nome(item.idiomaOrigem)})` : ''
  const de = nome(item.idiomaOrigem)
  const para = temPar(item.servico) ? nome(alvosDoItem(item)[alvo]?.idioma ?? idiomasDeDestino(item)[0]) : ''
  const texto = de && para ? `${de} → ${para}` : de || para
  return texto ? ` (${texto})` : ''
}

/** A formatação do item tem preço e quantidade próprios (o "+ idioma" herda e não cobra de novo). */
function cobraFormatacao(itens: readonly ItemOrcamento[], n: number) {
  return ehOrigemExtra(itens, n) ? null : cobrancaDaFormatacao(itens[n])
}

// ---------------------------------------------------------------------------
// R24: o que falta no item

/**
 * Primeira falta do item `n` (R24), na ordem do protótipo. `itens` já com a herança aplicada
 * (`aplicarHeranca`); as funções do orçamento abaixo aplicam sozinhas.
 */
export function faltaDoItem(itens: readonly ItemOrcamento[], n: number, catalogo: CatalogoIdiomas): Falta | null {
  const it = itens[n]
  const s = it.servico
  const apo = s === 'apostilamento'
  const int = s === 'interpretacao'
  const vid = s === 'video'
  const herda = usaArquivosDoAnterior(itens, n)
  const falta = (m: string, nome: NomeDoCampo, extra: Partial<CampoDaFalta> = {}): Falta => ({
    mensagem: `${n + 1}. ${NOME_DO_SERVICO[s]}: ${m}`,
    campo: { nome, item: n, ...extra },
  })

  if (temFormatacao(s) && !it.formatacao) return falta('escolha a formatação', 'formatacao')
  if (temFormatacao(s) && it.formatacaoEmRisco && !it.formatacaoConferida)
    return falta(
      'há arquivos em PDF/imagem ou com imagens: escolha a diagramação/editoração ou confirme que não há',
      'formatacaoConferida',
    )
  if (s === 'juramentada' && !it.entrega) return falta('escolha a entrega (Digital ou Físico)', 'entrega')
  if (precisaEnvio(it) && !it.extras.envio?.meio)
    return falta('escolha o envio ao cliente (Correios ou Motoboy)', 'envio')
  if (!apo && !it.idiomaOrigem)
    return falta(usaSoOrigem(s) ? 'escolha o idioma' : 'escolha o idioma de origem', 'origem')
  if (!apo && !usaSoOrigem(s)) {
    const k = it.destinos.findIndex((d) => !d.idioma)
    if (!it.destinos.length || k >= 0) return falta('escolha o idioma de destino', 'destino', { alvo: Math.max(0, k) })
  }
  if (int) {
    const dias = it.eventos.length ? it.eventos : [{ data: null, inicio: null, fim: null }]
    const j = dias.findIndex((e) => !e.data || !e.inicio || !e.fim)
    if (j >= 0) {
      const e = dias[j]
      const [o, nome]: [string, NomeDoCampo] = !e.data
        ? ['a data', 'eventoData']
        : !e.inicio
          ? ['o horário de início', 'eventoInicio']
          : ['o horário de término', 'eventoFim']
      return falta(`informe ${o} do dia ${j + 1} do evento`, nome, { posicao: j })
    }
  }
  if (vid && !positivo(it.quantidadeArquivos) && !herda)
    return falta('informe a quantidade de vídeos', 'quantidadeVideos')
  if (vid) {
    const videos = it.videos.length ? it.videos : [{ duracaoSeg: null }]
    const k = videos.findIndex((v) => !positivo(v.duracaoSeg))
    if (k >= 0) return falta(`informe a duração do vídeo ${k + 1}`, 'duracaoVideo', { posicao: k })
  }
  if (!vid && it.legenda && legendaPossivel(it)) {
    if (!it.legendaTipo) return falta('escolha a entrega da legenda (SRT ou queimada)', 'legendaTipo')
    if (!positivo(it.minutosLegenda)) return falta('informe os minutos a legendar', 'minutosLegenda')
  }
  if (vid && it.legenda && !it.legendaTipo)
    return falta('escolha a entrega da legenda (SRT ou queimada)', 'legendaTipo')
  if (!vid && !apo && !int && !palavrasOpcionais(it, catalogo) && !positivo(it.palavras))
    return falta('informe a quantidade de palavras', 'palavras')
  if (!int && !herda && !positivo(it.quantidadeArquivos))
    return falta('informe a quantidade de arquivos', 'quantidadeArquivos')
  if (!apo && !int && !vid && !herda && !it.nomesArquivos.some((x) => x.trim()))
    return falta('informe os nomes dos arquivos', 'nomesArquivos')
  return null
}

/**
 * Juramentada que precisa de envio ao cliente e ainda não tem o valor do envio (T-193). Zero vale (não se cobra).
 * O envio do item "+ idioma" de origem é o do principal (mesmo documento): não é pedido de novo. `itens` já com a
 * herança aplicada.
 */
export function faltaOValorDoEnvio(itens: readonly ItemOrcamento[], n: number): boolean {
  const it = itens[n]
  return !ehOrigemExtra(itens, n) && precisaEnvio(it) && (it.extras.envio?.valor ?? null) === null
}

// ---------------------------------------------------------------------------
// R25: valores do item

/** Extras da juramentada (`valFaltaX` l. 310). */
function faltaDosExtras(it: ItemOrcamento, n: number, padroes: PadroesDoCartorio): Falta | null {
  const x = it.extras
  const falta = (mensagem: string, nome: NomeDoCampo): Falta => ({ mensagem, campo: { nome, item: n } })
  if (x.cdt && !positivo(x.cdt.valorTotal)) return falta('Valores: informe o valor total do CDT', 'cdt')
  if (x.apostila && !positivo(x.apostila.valorUnitario ?? padroes.apostila))
    return falta('Valores: informe o valor do apostilamento por arquivo', 'apostila')
  if (x.reconhecimento && !positivo(x.reconhecimento.valorUnitario ?? padroes.reconhecimento))
    return falta('Valores: informe o valor do reconhecimento de firma', 'reconhecimento')
  if (temExtraDeCartorio(it) && x.taxaServico === null)
    return falta('Valores: informe a taxa de serviço (deslocamento ao cartório/CDT)', 'taxaServico')
  return null
}

/**
 * Primeira falta nos valores do item `n` (R25, `valFalta` l. 298). Alvos que vão para cotação
 * não pedem preço (o valor vem do fornecedor). Preço tem de ser maior que zero.
 *
 * T-167: a legendagem é cobrada à parte, nunca dentro do valor final da equipe. T-174: em destino em cotação (italiano,
 * alemão, idioma raro, par sem português) "Com legendagem" marcada pede sempre o valor da legendagem, qualquer que seja o
 * caminho (valor da equipe, fornecedor escolhido ou idioma raro só com fornecedor): sem ele a legenda sairia de graça.
 */
export function faltaDeValores(itens: readonly ItemOrcamento[], n: number, ctx: ContextoDasRegras): Falta | null {
  const it = itens[n]
  const falta = (mensagem: string, nome: NomeDoCampo, alvo?: number): Falta => ({
    mensagem,
    campo: alvo === undefined ? { nome, item: n } : { nome, item: n, alvo },
  })
  // O "+ idioma" de origem é o mesmo documento: CDT, apostila, reconhecimento, taxa e envio são
  // os do principal e não se pedem (nem se cobram, T-43) de novo na linha do outro idioma.
  if (it.servico === 'juramentada' && !ehOrigemExtra(itens, n)) {
    const f = faltaDosExtras(it, n, ctx.padroesCartorio)
    if (f) return f
  }
  if (it.servico === 'apostilamento') {
    const a = it.apostilamento
    if (!positivo(a?.valorCartorio ?? ctx.padroesCartorio.apostila))
      return falta('Valores: informe o valor do cartório por apostila', 'apostilamentoCartorio')
    if (a?.taxaServico == null) return falta('Valores: informe a taxa de serviço do apostilamento', 'apostilamentoTaxa')
    return null
  }
  const alvos = alvosDoItem(it)
  const varios = alvos.length > 1
  const vid = it.servico === 'video'
  for (const { indice: k } of alvos) {
    const d = destinoDoAlvo(it, k)
    const par = etiquetaDoPar(it, k, ctx.catalogo)
    const alvo = varios ? k : undefined
    const cotado = vaiParaCotacao(it, k, ctx.catalogo)
    const semLegenda = it.legenda && (vid || legendaPossivel(it)) && !positivo(d.precoLegendaMinuto)
    if (cotado) {
      if (semLegenda) return falta(`Valores: informe o valor da legendagem${par}`, 'precoLegenda', alvo)
      continue
    }
    if (!vid && semLegenda) return falta(`Valores: informe o valor da legendagem${par}`, 'precoLegenda', alvo)
    if (vid) {
      if (!positivo(d.precoVideo))
        return falta(`Valores: informe o valor da tradução do vídeo${par}`, 'precoVideo', alvo)
      if (semLegenda) return falta(`Valores: informe o valor da legendagem${par}`, 'precoLegenda', alvo)
    } else if (!positivo(d.preco)) {
      return falta(`Valores: informe o valor de ${rotuloDoServico(it)}${par}`, 'preco', alvo)
    }
  }
  const cobranca = cobraFormatacao(itens, n)
  if (cobranca && !positivo(it.precoFormatacao)) {
    const nome =
      cobranca === 'pagina' && it.formatacao
        ? NOME_DA_FORMATACAO[it.formatacao]
        : NOME_DA_FORMATACAO.imagens_diagramadas
    return falta(`Valores: informe o valor de ${nome}`, 'precoFormatacao')
  }
  return null
}

// ---------------------------------------------------------------------------
// R26: ao salvar

/** Quantidades da formatação (`salvaPed` l. 1812). */
function faltaDaFormatacao(itens: readonly ItemOrcamento[]): Falta | null {
  for (let n = 0; n < itens.length; n++) {
    if (ehOrigemExtra(itens, n)) continue
    const it = itens[n]
    if (!temFormatacao(it.servico) || !it.formatacao) continue
    const cobranca = cobrancaDaFormatacao(it)
    const nomeFmt = NOME_DA_FORMATACAO[it.formatacao]
    const rotulo = rotuloDoServico(it)
    const campo = (nome: NomeDoCampo): CampoDaFalta => ({ nome, item: n })
    const porImagem = it.formatacao === 'imagens_diagramadas' || it.formatacao === 'imagens_texto_corrido'
    if (cobranca && !it.formatacaoTodosArquivos && !positivo(it.formatacaoQtdArquivos))
      return {
        mensagem: `${rotulo}: informe quantos arquivos têm ${nomeFmt.toLowerCase()}`,
        campo: campo('formatacaoQtdArquivos'),
      }
    if (porImagem && !positivo(it.imagens))
      return { mensagem: `${rotulo}: informe a quantidade de imagens`, campo: campo('imagens') }
    if (
      cobranca === 'pagina' &&
      (!positivo(it.paginas) || (!usaArquivosDoAnterior(itens, n) && !positivo(it.quantidadeArquivos)))
    )
      return {
        mensagem: `${rotulo}: informe a quantidade de páginas e de arquivos (${nomeFmt})`,
        campo: campo(positivo(it.paginas) ? 'quantidadeArquivos' : 'paginas'),
      }
  }
  return null
}

/**
 * R26: primeira falta ao salvar (`salvaPed` l. 1807–1813), nesta ordem: cliente; tipo do cliente
 * novo; solicitante de cliente que não é PF; consultor; serviço; prazo (salvo só Interpretação);
 * faltas dos itens; valores (só quando não falta página/imagem da formatação); quantidades da
 * formatação; De diferente de cada Para.
 */
export function faltaAoSalvar(orc: OrcamentoParaValidar, ctx: ContextoDasRegras): Falta | null {
  const itens = aplicarHeranca(orc.itens)
  const geral = (mensagem: string, nome: NomeDoCampo): Falta => ({ mensagem, campo: { nome } })
  if (vazio(orc.cliente.nome)) return geral('Informe o cliente', 'cliente')
  if (!orc.cliente.id && !orc.cliente.tipo)
    return geral('Escolha o cliente da lista ou cadastre como cliente novo (pessoa física ou jurídica)', 'clienteTipo')
  if (orc.cliente.tipo !== 'pf' && vazio(orc.solicitante))
    return geral('Cliente pessoa jurídica: informe o nome do solicitante', 'solicitante')
  if (!orc.consultorId) return geral('Informe o consultor', 'consultor')
  if (!itens.length) return geral('Marque pelo menos um serviço', 'servicos')
  if (!soInterpretacao(itens)) {
    if (!orc.prazo.data) return geral('Informe o prazo', 'prazo')
    if (!orc.prazo.tipo) return geral('Informe o tipo de prazo (Ideal ou Fatal)', 'prazoTipo')
    if ((orc.prazo.tipo === 'ideal' || orc.prazo.tipo === 'fatal') && !opcoesAtivas(orc.comOpcoes, itens))
      if (!orc.prazo.dataCliente) return geral('Informe o prazo para o cliente', 'prazoCliente')
  }
  for (let n = 0; n < itens.length; n++) {
    const f = faltaDoItem(itens, n, ctx.catalogo)
    if (f) return f
  }
  const faltaQuantidade = itens.some((it, n) => {
    const c = cobraFormatacao(itens, n)
    return (c === 'pagina' && !positivo(it.paginas)) || (c === 'imagem' && !positivo(it.imagens))
  })
  if (!faltaQuantidade)
    for (let n = 0; n < itens.length; n++) {
      const f = faltaDeValores(itens, n, ctx)
      if (f) return f
    }
  const fmt = faltaDaFormatacao(itens)
  if (fmt) return fmt
  for (let n = 0; n < itens.length; n++) {
    const it = itens[n]
    if (!temPar(it.servico) || !it.idiomaOrigem) continue
    const k = it.destinos.findIndex((d) => d.idioma === it.idiomaOrigem)
    if (k >= 0)
      return {
        mensagem: `${NOME_DO_SERVICO[it.servico]}: os idiomas De e Para precisam ser diferentes`,
        campo: { nome: 'destino', item: n, alvo: k },
      }
  }
  return null
}

// ---------------------------------------------------------------------------
// R27, R28, R32: bloqueio e completo

/**
 * T-196: enquanto a opção não leva todas as etapas e idiomas do mesmo arquivo (entrega A2), o e-mail, o Word e o PDF
 * trariam o valor de uma parte só. Lida depois de "Falta: ".
 */
export const FALTA_OPCAO_PELA_METADE: Falta = {
  mensagem:
    'deixar uma opção só neste orçamento e fazer outro orçamento para cada uma das outras. Só depois, desmarque "O cliente vai escolher um desses serviços": com mais de uma opção aqui, o total somaria todas. Por enquanto, com etapas ou idiomas do mesmo arquivo em opções separadas, o cliente receberia o valor de só uma parte',
  campo: { nome: 'servicos' },
}

/**
 * R27 e R32 (`orcBloq` l. 306–309): o que impede o orçamento de ficar "Pronto para envio" ou
 * de ser marcado como enviado. A condição de pagamento conta sempre (lista e formulário).
 * `exigeFormaPagamento`: ao gerar Word/PDF com modelo que pede a forma de pagamento.
 */
export function bloqueioDoOrcamento(
  orc: OrcamentoParaValidar,
  ctx: ContextoDoOrcamento,
  { exigeFormaPagamento = false }: { exigeFormaPagamento?: boolean } = {},
): Falta | null {
  const itens = aplicarHeranca(orc.itens)
  const v = ctx.valores
  if (!itens.length) return { mensagem: 'Marque pelo menos um serviço', campo: { nome: 'servicos' } }
  if (temOpcaoPelaMetade(orc.comOpcoes, itens)) return FALTA_OPCAO_PELA_METADE
  for (let n = 0; n < itens.length; n++) {
    const f = faltaDoItem(itens, n, ctx.catalogo)
    if (f) return f
  }
  for (let n = 0; n < itens.length; n++) {
    const it = itens[n]
    const f = faltaDeValores(itens, n, ctx)
    if (f) return f
    if (it.servico !== 'apostilamento') {
      const alvos = alvosDoItem(it)
      for (const { indice: k } of alvos)
        if (vaiParaCotacao(it, k, ctx.catalogo) && v.valorAoClienteDaCotacao(n, k) === null) {
          const servico = `${rotuloDoServico(it)}${etiquetaDoPar(it, k, ctx.catalogo)}`
          const daEquipe = podeSerDaEquipe(it, k, ctx.catalogo) && !destinoDoAlvo(it, k).cotacao?.comFornecedor
          return {
            mensagem: daEquipe
              ? `Valores: informe o valor ao cliente de ${servico}, ou o do fornecedor`
              : `Valores: informe o valor do fornecedor de ${servico}`,
            campo: { nome: 'cotacao', item: n, alvo: k },
          }
        }
    }
    // T-193: não entra em `faltaDeValores`, porque o "Salvar" continua aceitando o envio em branco.
    if (faltaOValorDoEnvio(itens, n))
      return {
        mensagem: 'Valores: informe o valor do envio ao cliente (0 se não for cobrar)',
        campo: { nome: 'envioValor', item: n },
      }
    if (!(v.subtotalDoItem(n) > 0))
      return { mensagem: `Valores: ${rotuloDoServico(it)} está sem valor`, campo: { nome: 'preco', item: n } }
  }
  if (!(v.total > 0)) return { mensagem: 'Valores: o valor total está zerado', campo: { nome: 'totalManual' } }
  if (orc.valorPorArquivo && orc.totalManual !== null && orc.totalManual !== v.totalCalculado)
    return {
      mensagem: 'Valores: com valor por arquivo, o valor final não pode ser arredondado',
      campo: { nome: 'totalManual' },
    }
  if (vazio(orc.condicaoPagamento))
    return { mensagem: 'Valores: escolha a condição de pagamento', campo: { nome: 'condicaoPagamento' } }
  if (exigeFormaPagamento && orc.cliente.tipo !== 'pf' && vazio(orc.formaPagamento))
    return { mensagem: 'Valores: selecione a forma de pagamento deste cliente', campo: { nome: 'formaPagamento' } }
  return null
}

/**
 * Primeira falta que impede o envio: tudo o que impede salvar (R26) e depois o bloqueio (R27).
 * "Pronto para envio" e o botão "Enviado" só valem sem nenhuma delas (docs/11: orçamento
 * incompleto nunca aparece como pronto). Serve também para a mensagem do botão "Enviado".
 */
export function faltaParaEnvio(
  orc: OrcamentoParaValidar,
  ctx: ContextoDoOrcamento,
  opcoes: { exigeFormaPagamento?: boolean } = {},
): Falta | null {
  return faltaAoSalvar(orc, ctx) ?? bloqueioDoOrcamento(orc, ctx, opcoes)
}

/** R28 (`orcCompl` l. 587): cliente, consultor e prazo (dispensado só com Interpretação). */
export function orcamentoCompleto(orc: OrcamentoParaValidar): boolean {
  const temCliente = !!orc.cliente.id || !vazio(orc.cliente.nome)
  return temCliente && !!orc.consultorId && (soInterpretacao(orc.itens) || !!orc.prazo.data)
}
