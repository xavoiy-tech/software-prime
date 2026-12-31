/**
 * Item do orçamento: tipos e regras puras (T-36, R1–R9, R11, R16–R18).
 *
 * Fontes: docs/04 "Estrutura" e "Idiomas e cotação"; docs/14 §4.8 (idiomas) e §11 (enums);
 * protótipo l. 152–201 e 270–352 (`tipoTV`, `rotSv`, `palOpc`, `extK`, `alvos`, `precEnv`,
 * `itemHtml`/`podeMesmo`, `evMin`, `evTot`, `deMaisSync`).
 *
 * Nenhuma lista fixa de idiomas: cotação externa e palavras opcionais leem o catálogo
 * (`idiomas.orca_interno` e `idiomas.conta_palavras`). Só o português é constante.
 *
 * Valores (tipos de `dinheiro.ts`, T-34) são inteiros ou nulos: `Centavos` para totais, cotações,
 * extras e taxas; `Dezmilesimos` para preço unitário (`numeric(14,4)`). Aqui só se compara com
 * zero e com nulo; nenhuma soma.
 */

import type { DataISO } from '../diasUteis'
import type { Centavos, Dezmilesimos } from '../dinheiro'

// ---------------------------------------------------------------------------
// Serviços (R1, R2)

/** Enum `servico` (docs/14 §11). */
export type Servico =
  | 'simples'
  | 'juramentada'
  | 'certificada'
  | 'revisao'
  | 'video'
  | 'transcricao'
  | 'interpretacao'
  | 'apostilamento'

/** Ordem do protótipo (`SERVICOS` l. 152), com Transcrição junto do vídeo. */
export const SERVICOS: readonly Servico[] = [
  'simples',
  'juramentada',
  'certificada',
  'revisao',
  'video',
  'transcricao',
  'interpretacao',
  'apostilamento',
]

/** Nome completo do serviço (usado nas mensagens do que falta). */
export const NOME_DO_SERVICO: Readonly<Record<Servico, string>> = {
  simples: 'Tradução Simples',
  juramentada: 'Tradução Juramentada',
  certificada: 'Tradução Certificada',
  revisao: 'Revisão',
  video: 'Tradução de Vídeo',
  transcricao: 'Transcrição',
  interpretacao: 'Interpretação',
  apostilamento: 'Apostilamento',
}

/** Nome curto da caixa de escolha do serviço (`SV_LBL` l. 153). */
export const NOME_CURTO_DO_SERVICO: Readonly<Record<Servico, string>> = {
  simples: 'Simples',
  juramentada: 'Juramentada',
  certificada: 'Certificada',
  revisao: 'Revisão',
  video: 'Áudio/Vídeo',
  transcricao: 'Transcrição (mesmo idioma)',
  interpretacao: 'Interpretação',
  apostilamento: 'Apostilamento',
}

/** Serviços que viram "Tradução/Versão/Versão dupla + Simples/Juramentada/Certificada". */
const COM_TIPO_DE_TRADUCAO: ReadonlySet<Servico> = new Set(['simples', 'juramentada', 'certificada'])

/** Verdadeiro para Simples, Juramentada e Certificada (únicos que podem virar versão dupla). */
export function temTipoDeTraducao(servico: Servico): boolean {
  return COM_TIPO_DE_TRADUCAO.has(servico)
}

/** Serviço com par de idiomas (De ≠ Para). Sem par: Revisão, Transcrição, Apostilamento (`parDif`). */
export function temPar(servico: Servico): boolean {
  return servico !== 'revisao' && servico !== 'transcricao' && servico !== 'apostilamento'
}

/** Revisão e Transcrição usam só o idioma de origem (`MONO`). */
export function usaSoOrigem(servico: Servico): boolean {
  return servico === 'revisao' || servico === 'transcricao'
}

// ---------------------------------------------------------------------------
// Idiomas

/** Código do português em `idiomas.codigo`. Única constante de idioma do domínio. */
export const PORTUGUES = 'pt'

/** O que as regras do orçamento leem da tabela `idiomas`. */
export interface IdiomaInfo {
  nome: string
  /** `idiomas.orca_interno`: a empresa orça na hora, sem cotação externa. */
  orcaInterno: boolean
  /** `idiomas.conta_palavras`: a contagem de palavras na origem é obrigatória. */
  contaPalavras: boolean
  /** `idiomas.valor_fechado`: a equipe faz com o valor final digitado (T-167). Ausente = falso. */
  valorFechado?: boolean
  /** `idiomas.caso_a_caso_sem_pt`: par sem português com ele é avaliado caso a caso (T-167). Ausente = falso. */
  casoACasoSemPt?: boolean
}

/** Catálogo de idiomas por código. Código desconhecido = não interno, não conta palavras. */
export type CatalogoIdiomas = ReadonlyMap<string, IdiomaInfo>

export function idiomaInterno(catalogo: CatalogoIdiomas, codigo: string): boolean {
  return catalogo.get(codigo)?.orcaInterno ?? false
}

export function idiomaContaPalavras(catalogo: CatalogoIdiomas, codigo: string): boolean {
  return catalogo.get(codigo)?.contaPalavras ?? false
}

/** Nome do idioma para mensagens e resumo; código desconhecido aparece como está. */
export function nomeDoIdioma(catalogo: CatalogoIdiomas, codigo: string): string {
  return catalogo.get(codigo)?.nome ?? codigo
}

// ---------------------------------------------------------------------------
// Formatação

/** Enum `formatacao` (docs/14 §11). */
export type Formatacao =
  | 'nao_aplicavel'
  | 'diagramacao'
  | 'imagens_diagramadas'
  | 'imagens_texto_corrido'
  | 'texto_corrido'
  | 'editoracao'

export const NOME_DA_FORMATACAO: Readonly<Record<Formatacao, string>> = {
  nao_aplicavel: 'Não aplicável',
  diagramacao: 'Diagramação',
  imagens_diagramadas: 'Imagens diagramadas',
  imagens_texto_corrido: 'Imagens em texto corrido',
  texto_corrido: 'Texto corrido',
  editoracao: 'Editoração',
}

/** Só Simples e Certificada escolhem formatação (`NOFMT` l. 160). */
export function temFormatacao(servico: Servico): boolean {
  return servico === 'simples' || servico === 'certificada'
}

/**
 * Como a formatação é cobrada (`fmtTipo` l. 312): Diagramação/Editoração por página,
 * Imagens diagramadas por imagem; as demais não têm preço próprio.
 */
export function cobrancaDaFormatacao(item: Pick<ItemOrcamento, 'servico' | 'formatacao'>): 'pagina' | 'imagem' | null {
  if (!temFormatacao(item.servico)) return null
  if (item.formatacao === 'diagramacao' || item.formatacao === 'editoracao') return 'pagina'
  if (item.formatacao === 'imagens_diagramadas') return 'imagem'
  return null
}

// ---------------------------------------------------------------------------
// O item

/** Cotação com o fornecedor de um alvo que vai para cotação externa. */
export interface Cotacao {
  /** Valor informado pelo fornecedor; nulo = ainda não respondeu. */
  fornecedorValor: Centavos | null
  /** Marcada pelo consultor como "valor estimado". */
  estimada: boolean
  /** T-167: valor final do serviço, digitado para a equipe fazer (só vale em `valorDaEquipe`). */
  valorFechado?: Centavos | null
  /** T-167: há fornecedor escolhido ou nome digitado (o valor da equipe deixa de valer). */
  comFornecedor?: boolean
}

/**
 * Um destino do item. Os preços e a cotação moram no destino porque, com 2 ou mais destinos,
 * cada um é um alvo com valor próprio (R9). Serviço sem par usa exatamente um destino, só para
 * guardar preço e cotação (o idioma dele é ignorado).
 */
export interface DestinoItem {
  idioma: string | null
  /** Preço unitário do serviço. */
  preco: Dezmilesimos | null
  /** Preço da tradução do vídeo. */
  precoVideo: Dezmilesimos | null
  /** Preço por minuto da legendagem. */
  precoLegendaMinuto: Dezmilesimos | null
  /**
   * T-174: a tabela de preços padrão marcou este destino com valor mínimo quando o preço foi sugerido (juramentada de
   * francês). Gravado: o mínimo vale mesmo que o preço mude depois ou o cliente tenha preço próprio.
   */
  sujeitoAoMinimo: boolean
  cotacao: Cotacao | null
}

export const DESTINO_VAZIO: DestinoItem = {
  idioma: null,
  preco: null,
  precoVideo: null,
  precoLegendaMinuto: null,
  sujeitoAoMinimo: false,
  cotacao: null,
}

/** Extras da juramentada (enum `extra_tipo`). Objeto presente = marcado. */
export interface ExtrasJuramentada {
  cdt: { valorTotal: Centavos | null } | null
  /** Valor por arquivo; nulo = usa o padrão do cartório (`configuracao_empresa.preco_apostila`). */
  apostila: { valorUnitario: Centavos | null } | null
  /** Valor por arquivo; nulo = usa o padrão (`configuracao_empresa.preco_reconhecimento_firma`). */
  reconhecimento: { valorUnitario: Centavos | null } | null
  etiqueta: boolean
  /** Taxa de serviço (deslocamento ao cartório/CDT); zero é válido, nulo falta. */
  taxaServico: Centavos | null
  /** Envio ao cliente: meio escolhido e valor (do fornecedor de envio). */
  envio: { meio: 'correios' | 'motoboy' | null; valor: Centavos | null } | null
}

export const EXTRAS_VAZIOS: ExtrasJuramentada = {
  cdt: null,
  apostila: null,
  reconhecimento: null,
  etiqueta: false,
  taxaServico: null,
  envio: null,
}

export interface DiaDoEvento {
  data: DataISO | null
  /** 'HH:MM' */
  inicio: string | null
  /** 'HH:MM' */
  fim: string | null
}

/**
 * Um bloco (serviço) do orçamento, no formato que as regras de domínio usam.
 * A T-51 decide as colunas; a T-39, T-43, T-44 e a tela usam ou adaptam este tipo.
 */
export interface ItemOrcamento {
  id: string
  servico: Servico
  idiomaOrigem: string | null
  /** Item "+ idioma" de origem: id do item principal, de quem herda quase tudo (R6). */
  origemExtraDe: string | null
  destinos: DestinoItem[]
  /** Versão dupla: grupo (vindo de fora, R15) e etapa. */
  dupla: { grupo: string; etapa: 1 | 2 } | null
  /** O consultor escolheu fazer direto, sem passar pelo português (R14). */
  duplaDireta: boolean
  mesmoArquivoAnterior: boolean
  palavras: number | null
  quantidadeArquivos: number | null
  nomesArquivos: string[]
  formatacao: Formatacao | null
  /** Calculado pela T-38 (`fmtRisco`): há PDF/imagem sem diagramação escolhida. */
  formatacaoEmRisco: boolean
  /** Caixa "Conferi, não há diagramação" (`semFmtOk`). */
  formatacaoConferida: boolean
  formatacaoTodosArquivos: boolean
  formatacaoQtdArquivos: number | null
  paginas: number | null
  imagens: number | null
  /** Preço unitário da formatação (por página ou por imagem). */
  precoFormatacao: Dezmilesimos | null
  /** Só juramentada. */
  entrega: 'digital' | 'fisico' | null
  extras: ExtrasJuramentada
  legenda: boolean
  legendaTipo: 'srt' | 'queimada' | null
  /** Calculado pela T-38: há arquivo de áudio/vídeo entre os arquivos (habilita legenda na Simples). */
  temArquivoDeMidia: boolean
  minutosLegenda: number | null
  videos: { duracaoSeg: number | null }[]
  eventos: DiaDoEvento[]
  /** Apostilamento avulso. `valorCartorio` nulo = usa o padrão do cartório. */
  apostilamento: { quantidade: number | null; valorCartorio: Centavos | null; taxaServico: Centavos | null } | null
}

/** Item vazio de um serviço (base para a tela e para os testes). */
export function novoItem(id: string, servico: Servico): ItemOrcamento {
  return {
    id,
    servico,
    idiomaOrigem: null,
    origemExtraDe: null,
    destinos: [{ ...DESTINO_VAZIO }],
    dupla: null,
    duplaDireta: false,
    mesmoArquivoAnterior: false,
    palavras: null,
    quantidadeArquivos: null,
    nomesArquivos: [],
    formatacao: null,
    formatacaoEmRisco: false,
    formatacaoConferida: false,
    formatacaoTodosArquivos: true,
    formatacaoQtdArquivos: null,
    paginas: null,
    imagens: null,
    precoFormatacao: null,
    entrega: null,
    extras: { ...EXTRAS_VAZIOS },
    legenda: false,
    legendaTipo: null,
    temArquivoDeMidia: false,
    minutosLegenda: null,
    videos: [],
    eventos: [],
    apostilamento: null,
  }
}

/** Idiomas de destino preenchidos, na ordem. */
export function idiomasDeDestino(item: Pick<ItemOrcamento, 'destinos'>): string[] {
  return item.destinos.map((d) => d.idioma).filter((x): x is string => !!x)
}

/** Item "+ idioma" de origem (o primeiro item nunca é). */
export function ehOrigemExtra(itens: readonly ItemOrcamento[], n: number): boolean {
  return n > 0 && !!itens[n]?.origemExtraDe
}

// ---------------------------------------------------------------------------
// Tipo de tradução e rótulos (R3, R4, R5)

export type TipoDeTraducao = 'Tradução' | 'Versão' | 'Versão dupla'

/** R3 (`tipoTV` l. 154). */
export function tipoDeTraducao(item: Pick<ItemOrcamento, 'idiomaOrigem' | 'destinos'>): TipoDeTraducao {
  const de = item.idiomaOrigem
  const paras = idiomasDeDestino(item)
  if (!de || !paras.length) return 'Tradução'
  if (de === PORTUGUES) return 'Versão'
  if (paras.includes(PORTUGUES)) return 'Tradução'
  return 'Versão dupla'
}

/** R4 sem o prefixo da etapa (`rotSv0` l. 155). */
export function rotuloBaseDoServico(item: Pick<ItemOrcamento, 'servico' | 'idiomaOrigem' | 'destinos'>): string {
  if (temTipoDeTraducao(item.servico)) return `${tipoDeTraducao(item)} ${NOME_CURTO_DO_SERVICO[item.servico]}`
  if (item.servico === 'video') return 'Tradução de Áudio/Vídeo'
  return NOME_DO_SERVICO[item.servico]
}

/** R4 (`rotSv` l. 156): com o prefixo da etapa da versão dupla. */
export function rotuloDoServico(item: Pick<ItemOrcamento, 'servico' | 'idiomaOrigem' | 'destinos' | 'dupla'>): string {
  const base = rotuloBaseDoServico(item)
  if (item.dupla?.etapa === 1) return `Etapa 1 · ${base} (intermediária)`
  if (item.dupla?.etapa === 2) return `Etapa 2 · ${base}`
  return base
}

/** O que liga um item a outro: "+ idioma" de origem e as etapas da versão dupla. */
export type ItemLigado = Pick<ItemOrcamento, 'id' | 'origemExtraDe' | 'dupla'>

/**
 * As opções do orçamento, cada uma com as posições dos itens que a formam, na ordem do primeiro item (T-196 T2). As
 * etapas da versão dupla e os idiomas de origem do mesmo arquivo formam uma opção só, mesmo ligados em corrente.
 * "Mesmo arquivo do bloco anterior" não liga. `porServico`: orçamento salvo no formato antigo, em que cada item é
 * uma opção.
 */
export function gruposDasOpcoes(itens: readonly ItemLigado[], porServico = false): number[][] {
  if (porServico) return itens.map((_, n) => [n])
  const grupoDe = itens.map((_, n) => n)
  itens.forEach((it, n) => {
    itens.forEach((x, k) => {
      const ligados = x.origemExtraDe === it.id || (!!it.dupla && x.dupla?.grupo === it.dupla.grupo)
      if (k === n || !ligados || grupoDe[k] === grupoDe[n]) return
      const fica = Math.min(grupoDe[k], grupoDe[n])
      const sai = Math.max(grupoDe[k], grupoDe[n])
      grupoDe.forEach((g, i) => {
        if (g === sai) grupoDe[i] = fica
      })
    })
  })
  const grupos = new Map<number, number[]>()
  grupoDe.forEach((g, n) => {
    grupos.set(g, [...(grupos.get(g) ?? []), n])
  })
  return [...grupos.values()]
}

/** A opção (posição em `gruposDasOpcoes`) de que o item `n` faz parte. */
export function opcaoDoItem(itens: readonly ItemLigado[], n: number, porServico = false): number {
  return gruposDasOpcoes(itens, porServico).findIndex((g) => g.includes(n))
}

/** Orçamento com opções só vale com 2 ou mais opções (`opcOn` l. 511; T-196: a versão dupla sozinha é uma só). */
export function opcoesAtivas(comOpcoes: boolean, itens: readonly ItemLigado[], porServico = false): boolean {
  return comOpcoes && gruposDasOpcoes(itens, porServico).length > 1
}

/**
 * Item gravado em opção separada de outro que hoje formaria a mesma opção com ele (formato antigo, T-196 T3).
 * `opcaoDe[n]` é a opção gravada do item n.
 */
export function temLigadosSeparados(itens: readonly ItemLigado[], opcaoDe: readonly unknown[]): boolean {
  return gruposDasOpcoes(itens).some((g) => g.some((n) => opcaoDe[n] !== opcaoDe[g[0]]))
}

/** Número do bloco na tela: não conta os itens "+ idioma" de origem (`ordN` l. 329). */
export function numeroDoBloco(itens: readonly ItemOrcamento[], n: number): number {
  let numero = 0
  for (let i = 0; i <= n && i < itens.length; i++) if (!ehOrigemExtra(itens, i)) numero++
  return numero
}

/** R5 (`updPalR` l. 283). */
export function rotuloDoBloco(
  itens: readonly ItemOrcamento[],
  n: number,
  comOpcoes: boolean,
  porServico = false,
): string {
  if (ehOrigemExtra(itens, n)) return '↳ Mesmo arquivo · outro idioma de origem'
  const rotulo = rotuloDoServico(itens[n])
  return opcoesAtivas(comOpcoes, itens, porServico)
    ? `Opção ${opcaoDoItem(itens, n, porServico) + 1} · ${rotulo}`
    : `${numeroDoBloco(itens, n)}. ${rotulo}`
}

/**
 * "Opção 1 · Versão dupla Juramentada": o nome da opção inteira. Com as duas etapas, o serviço é o do par inteiro
 * (origem da etapa 1, destinos da etapa 2); senão, o do primeiro item.
 */
export function rotuloDaOpcao(itens: readonly ItemOrcamento[], grupo: readonly number[], indice: number): string {
  const primeiro = itens[grupo[0]]
  const doGrupo = (etapa: 1 | 2) =>
    grupo.map((n) => itens[n]).find((x) => x.dupla?.etapa === etapa && x.dupla.grupo === primeiro.dupla?.grupo)
  const [e1, e2] = [doGrupo(1), doGrupo(2)]
  const servico = e1 && e2 ? rotuloBaseDoServico({ ...e2, idiomaOrigem: e1.idiomaOrigem }) : rotuloDoServico(primeiro)
  return `Opção ${indice + 1} · ${servico}`
}

// ---------------------------------------------------------------------------
// Herança do item "+ idioma" de origem (R6)

/**
 * O item "+ idioma" de origem com os campos herdados do principal (`deMaisSync` l. 344):
 * serviço, arquivos, formatação (e o "Conferi"), entrega, extras marcados, meio de envio e
 * idiomas de destino. Preços, cotações e valores dos extras continuam os do próprio item, como
 * no protótipo. Nunca é "mesmo arquivo".
 */
export function itemHerdado(principal: ItemOrcamento, filho: ItemOrcamento): ItemOrcamento {
  const ex = principal.extras
  const proprio = filho.extras
  return {
    ...filho,
    servico: principal.servico,
    nomesArquivos: [...principal.nomesArquivos],
    quantidadeArquivos: principal.quantidadeArquivos,
    formatacao: principal.formatacao,
    formatacaoConferida: principal.formatacaoConferida,
    entrega: principal.entrega,
    extras: {
      cdt: ex.cdt ? (proprio.cdt ?? { valorTotal: null }) : null,
      apostila: ex.apostila ? (proprio.apostila ?? { valorUnitario: null }) : null,
      reconhecimento: ex.reconhecimento ? (proprio.reconhecimento ?? { valorUnitario: null }) : null,
      etiqueta: ex.etiqueta,
      taxaServico: proprio.taxaServico,
      envio: ex.envio ? { meio: ex.envio.meio, valor: proprio.envio?.valor ?? null } : null,
    },
    destinos: principal.destinos.map((d, k) => ({ ...(filho.destinos[k] ?? DESTINO_VAZIO), idioma: d.idioma })),
    mesmoArquivoAnterior: false,
  }
}

/**
 * Aplica R6 a todos os itens "+ idioma" de origem. O principal é o item com o id de
 * `origemExtraDe`; se não for achado, o item anterior que não é "+ idioma" (como o protótipo,
 * que se guia pela posição). Devolve lista nova.
 */
export function aplicarHeranca(itens: readonly ItemOrcamento[]): ItemOrcamento[] {
  const saida: ItemOrcamento[] = []
  let anterior: ItemOrcamento | null = null
  itens.forEach((it, i) => {
    if (ehOrigemExtra(itens, i)) {
      const principal = saida.find((x) => x.id === it.origemExtraDe) ?? anterior
      saida.push(principal ? itemHerdado(principal, it) : it)
    } else {
      const proprio: ItemOrcamento = i === 0 && it.origemExtraDe ? { ...it, origemExtraDe: null } : it
      saida.push(proprio)
      anterior = proprio
    }
  })
  return saida
}

// ---------------------------------------------------------------------------
// Palavras, alvos, cotação, envio (R7–R9, R11)

/** R7 (`palOpc` l. 282): a quantidade de palavras é opcional. */
export function palavrasOpcionais(
  item: Pick<ItemOrcamento, 'servico' | 'idiomaOrigem' | 'dupla'>,
  catalogo: CatalogoIdiomas,
): boolean {
  if (item.dupla?.etapa === 2) return true
  const de = item.idiomaOrigem
  if (!de) return false
  if (item.servico === 'interpretacao' || item.servico === 'apostilamento' || item.servico === 'video') return false
  return !idiomaContaPalavras(catalogo, de)
}

/** Um alvo: o que tem valor próprio dentro do item (`alvos` l. 190). */
export interface Alvo {
  /** Posição em `item.destinos`. */
  indice: number
  /** Idioma de destino do alvo; nulo em serviço sem par ou destino ainda vazio. */
  idioma: string | null
}

/** Número de alvos (`nAlvo` l. 278): com par e 2+ destinos, um por destino; senão um. */
export function numeroDeAlvos(item: Pick<ItemOrcamento, 'servico' | 'destinos'>): number {
  return temPar(item.servico) ? Math.max(1, item.destinos.length) : 1
}

/** R9. Os destinos ainda vazios também são alvos (a validação aponta o destino que falta). */
export function alvosDoItem(item: Pick<ItemOrcamento, 'servico' | 'destinos'>): Alvo[] {
  if (!temPar(item.servico)) return [{ indice: 0, idioma: null }]
  if (item.destinos.length < 2) return [{ indice: 0, idioma: item.destinos[0]?.idioma ?? null }]
  return item.destinos.map((d, indice) => ({ indice, idioma: d.idioma }))
}

/** Destino que guarda os valores do alvo (vazio se ainda não existe). */
export function destinoDoAlvo(item: Pick<ItemOrcamento, 'destinos'>, alvo: number): DestinoItem {
  return item.destinos[alvo] ?? DESTINO_VAZIO
}

/**
 * T-167: par sem português avaliado caso a caso — os dois idiomas são orçados na hora, mas um deles é marcado
 * `idiomas.caso_a_caso_sem_pt` (inglês → francês sim; inglês → espanhol não).
 */
function parCasoACaso(de: string, para: string, catalogo: CatalogoIdiomas): boolean {
  if (de === PORTUGUES || para === PORTUGUES || de === para) return false
  if (!idiomaInterno(catalogo, de) || !idiomaInterno(catalogo, para)) return false
  return [de, para].some((c) => catalogo.get(c)?.casoACasoSemPt === true)
}

/** T-167: o destino do alvo é um par sem português avaliado caso a caso. */
export function ehParCasoACaso(item: ItemDeCotacao, alvo: number, catalogo: CatalogoIdiomas): boolean {
  const [de, para] = idiomasDoAlvo(item, alvo)
  return !!para && parCasoACaso(de, para, catalogo)
}

/**
 * R8 (`extK` l. 196): o alvo vai para cotação externa (sem preço automático).
 * Interpretação sempre; Apostilamento ou sem origem, nunca; origem não interna, sempre;
 * serviço sem par, não; destino não interno ou par sem português caso a caso (T-167), sim.
 */
export function vaiParaCotacao(
  item: Pick<ItemOrcamento, 'servico' | 'idiomaOrigem' | 'destinos'>,
  alvo: number,
  catalogo: CatalogoIdiomas,
): boolean {
  if (item.servico === 'interpretacao') return true
  if (item.servico === 'apostilamento' || !item.idiomaOrigem) return false
  if (!idiomaInterno(catalogo, item.idiomaOrigem)) return true
  if (!temPar(item.servico)) return false
  const para = numeroDeAlvos(item) > 1 ? item.destinos[alvo]?.idioma : idiomasDeDestino(item)[0]
  return !!para && (!idiomaInterno(catalogo, para) || parCasoACaso(item.idiomaOrigem, para, catalogo))
}

// ---------------------------------------------------------------------------
// Valor final digitado para a equipe (T-167: italiano, alemão e pares sem português caso a caso)

type ItemDeCotacao = Pick<ItemOrcamento, 'servico' | 'idiomaOrigem' | 'destinos'>

/** Idiomas do alvo: a origem e, no serviço com par, o destino dele. Vazio enquanto falta um dos dois. */
function idiomasDoAlvo(item: ItemDeCotacao, alvo: number): string[] {
  const de = item.idiomaOrigem
  if (!de) return []
  if (!temPar(item.servico)) return [de]
  const para = numeroDeAlvos(item) > 1 ? item.destinos[alvo]?.idioma : idiomasDeDestino(item)[0]
  return para ? [de, para] : []
}

/**
 * O alvo em cotação que a equipe também pode fazer: não é Interpretação, todos os idiomas dele são orçados na hora ou
 * de valor fechado (`idiomas.valor_fechado`) e pelo menos um é de valor fechado, ou é um par sem português caso a
 * caso. Italiano → japonês fica só com fornecedor.
 */
export function podeSerDaEquipe(item: ItemDeCotacao, alvo: number, catalogo: CatalogoIdiomas): boolean {
  if (item.servico === 'interpretacao' || !vaiParaCotacao(item, alvo, catalogo)) return false
  const idiomas = idiomasDoAlvo(item, alvo)
  const fechado = (c: string) => catalogo.get(c)?.valorFechado === true
  if (!idiomas.every((c) => idiomaInterno(catalogo, c) || fechado(c))) return false
  return idiomas.some(fechado) || (idiomas.length === 2 && parCasoACaso(idiomas[0], idiomas[1], catalogo))
}

/**
 * O valor final que a equipe digitou e que vale para o alvo: maior que zero, sem fornecedor escolhido nem valor de
 * fornecedor, num alvo que `podeSerDaEquipe`. Nulo = não há.
 */
export function valorDaEquipe(item: ItemDeCotacao, alvo: number, catalogo: CatalogoIdiomas): Centavos | null {
  const c = destinoDoAlvo(item, alvo).cotacao
  if (!c || c.comFornecedor || c.fornecedorValor !== null) return null
  const valor = c.valorFechado ?? null
  return valor !== null && valor > 0 && podeSerDaEquipe(item, alvo, catalogo) ? valor : null
}

/** O alvo vai para cotação e o valor da equipe não o resolveu: o que vale é o fornecedor (status, prazo, avisos). */
export function precisaDeFornecedor(item: ItemDeCotacao, alvo: number, catalogo: CatalogoIdiomas): boolean {
  return vaiParaCotacao(item, alvo, catalogo) && valorDaEquipe(item, alvo, catalogo) === null
}

/**
 * R11 (`precEnv` l. 170): juramentada com entrega Físico, ou Digital com CDT, Apostilamento
 * ou Reconhecimento de firma. Etiqueta sozinha não pede envio.
 */
export function precisaEnvio(item: Pick<ItemOrcamento, 'servico' | 'entrega' | 'extras'>): boolean {
  if (item.servico !== 'juramentada') return false
  if (item.entrega === 'fisico') return true
  const x = item.extras
  return item.entrega === 'digital' && (!!x.cdt || !!x.apostila || !!x.reconhecimento)
}

/** A juramentada tem algum extra de cartório/CDT (`xTem` l. 433): pede a taxa de serviço. */
export function temExtraDeCartorio(item: Pick<ItemOrcamento, 'servico' | 'extras'>): boolean {
  const x = item.extras
  return item.servico === 'juramentada' && (!!x.cdt || !!x.apostila || !!x.reconhecimento)
}

/** Legenda num item de Tradução Simples com arquivo de áudio/vídeo (`legPode` l. 167). */
export function legendaPossivel(item: Pick<ItemOrcamento, 'servico' | 'temArquivoDeMidia'>): boolean {
  return item.servico === 'simples' && item.temArquivoDeMidia
}

// ---------------------------------------------------------------------------
// Mesmo arquivo (R16, R17)

/**
 * R16 (`podeMesmo`, l. 333): a caixa "mesmo arquivo do bloco anterior" aparece. Nunca em juramentada nem em
 * Interpretação (nota da T-39, T-54 R25: diferença deliberada do protótipo; a interpretação não tem arquivo).
 */
export function podeMesmoArquivo(itens: readonly ItemOrcamento[], n: number): boolean {
  const it = itens[n]
  if (n <= 0 || !it) return false
  if (it.dupla?.etapa === 2) return true
  if (it.servico === 'juramentada' || it.servico === 'interpretacao') return false
  return it.servico === 'revisao' || itens[n - 1]?.servico === 'revisao'
}

/**
 * O item usa os arquivos do bloco anterior (não pede quantidade nem nomes).
 * A etapa 2 da versão dupla herda os arquivos pelo grupo, sem depender da caixa
 * (pergunta ao desenvolvedor 1 da T-36: a coluna `mesmo_arquivo_anterior` nunca fica
 * verdadeira em juramentada).
 */
export function usaArquivosDoAnterior(itens: readonly ItemOrcamento[], n: number): boolean {
  const it = itens[n]
  if (n <= 0 || !it) return false
  if (it.dupla?.etapa === 2) return true
  return it.mesmoArquivoAnterior && podeMesmoArquivo(itens, n)
}

/**
 * "Revisão do original" (`revOrg` l. 352): o item `n` é Revisão e o seguinte traduz o
 * documento revisado. A T-39 usa para gerar REV ORG.
 */
export function ehRevisaoDoOriginal(itens: readonly ItemOrcamento[], n: number): boolean {
  const proximo = itens[n + 1]
  return (
    itens[n]?.servico === 'revisao' &&
    !!proximo &&
    usaArquivosDoAnterior(itens, n + 1) &&
    temPar(proximo.servico) &&
    proximo.servico !== 'apostilamento'
  )
}

// ---------------------------------------------------------------------------
// Interpretação (R18)

const HORA = /^(\d{1,2}):(\d{2})$/

function minutosDoDia(hhmm: string): number | null {
  const m = HORA.exec(hhmm.trim())
  if (!m) return null
  const h = Number(m[1])
  const min = Number(m[2])
  if (h > 23 || min > 59) return null
  return h * 60 + min
}

/** R18 (`evMin` l. 322): término − início; se negativo, vira a meia-noite (+24 h). */
export function minutosDoEvento(dia: Pick<DiaDoEvento, 'inicio' | 'fim'>): number {
  if (!dia.inicio || !dia.fim) return 0
  const a = minutosDoDia(dia.inicio)
  const b = minutosDoDia(dia.fim)
  if (a === null || b === null) return 0
  const m = b - a
  return m < 0 ? m + 1440 : m
}

/** 510 → "8h30"; 240 → "4h" (`hm` l. 323). */
export function formatarHoras(minutos: number): string {
  const h = Math.floor(minutos / 60)
  const m = minutos % 60
  return `${h}h${m ? String(m).padStart(2, '0') : ''}`
}

/** R18 (`evTot` l. 325): "N dia(s) · XhMM no total", só com os dias que têm data. */
export function resumoDosEventos(eventos: readonly DiaDoEvento[]): string {
  const dias = eventos.filter((e) => !!e.data)
  if (!dias.length) return ''
  const total = dias.reduce((soma, e) => soma + minutosDoEvento(e), 0)
  return `${dias.length} dia${dias.length > 1 ? 's' : ''}${total ? ` · ${formatarHoras(total)} no total` : ''}`
}
