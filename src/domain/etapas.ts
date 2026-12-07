// Geração das etapas do job a partir dos itens da opção aprovada (T-39 / N-07).
// Fonte: docs/05 "Etapas padrão por tipo de serviço" e "Avanço das etapas"; docs/12 §2
// "Jobs, etapas e alocação". Comportamento do protótipo (prototipo/index.html):
// modeloIt (l. 537-544), modeloItens0 (l. 355-357), revOrg (l. 352), PREPC (l. 316),
// parDif (l. 317), CASA5/NLAT (l. 534-535, aqui substituídos pelas colunas de `idiomas`),
// avNomes (l. 536) e as cadeias de grupoAtual (l. 578).
//
// Diverge do protótipo de propósito (T-118): a certificada não tem FIN, só CERT no fim
// (modeloIt punha FIN antes da CERT; resposta da Fernanda, T-35 item 15).
//
// Fora desta regra: MM nunca é gerada (entra à mão); executor, prazo e custo da cotação
// ficam na aprovação (N-31). A função é pura: quem chama garante que só gera uma vez.

export type ServicoItem =
  | 'simples'
  | 'juramentada'
  | 'certificada'
  | 'revisao'
  | 'video'
  | 'transcricao'
  | 'interpretacao'
  | 'apostilamento'

export type FormatacaoItem =
  | 'nao_aplicavel'
  | 'diagramacao'
  | 'imagens_diagramadas'
  | 'imagens_texto_corrido'
  | 'texto_corrido'
  | 'editoracao'

export interface ItemParaEtapas {
  id: string
  servico: ServicoItem
  /** idiomas.codigo; null = sem origem. */
  idiomaOrigem: string | null
  /** Na ordem do orçamento. */
  destinos: readonly { id: string }[]
  /** null = não aplicável. */
  formatacao: FormatacaoItem | null
  /** Quem chama classifica o tipo de cada arquivo. */
  arquivos: readonly { audioVideo: boolean }[]
  legendagem: boolean
  legendaAntes: boolean
  mesmoArquivoAnterior: boolean
  duplaGrupo: string | null
  /** Extras de entrega (orcamento_item_extras). */
  entrega: { reconhecimentoFirma: boolean; apostilamento: boolean; cdt: boolean }
}

export interface IdiomaParaEtapas {
  codigo: string
  raroJuramentada: boolean
  alfabetoLatino: boolean | null
}

export interface TipoEtapaParaGeracao {
  codigo: string
  preparacao: boolean
}

export interface EtapaGerada {
  itemId: string
  destinoId: string | null
  /** 1, 2, 3… na ordem dos itens. */
  cadeia: number
  /** 1…n no job inteiro. */
  ordem: number
  /** tipos_etapa.codigo */
  etapaCod: string
}

/** Serviço com par de idiomas (parDif): não é Revisão, Transcrição nem Apostilamento. */
export function servicoTemPar(servico: ServicoItem): boolean {
  return servico !== 'revisao' && servico !== 'transcricao' && servico !== 'apostilamento'
}

/** Serviço vídeo ou pelo menos um arquivo de áudio/vídeo. */
export function temAudioVideo(item: Pick<ItemParaEtapas, 'servico' | 'arquivos'>): boolean {
  return item.servico === 'video' || item.arquivos.some((a) => a.audioVideo)
}

/** Serviço vídeo, ou item com pelo menos um arquivo e todos de áudio/vídeo. */
export function soAudioVideo(item: Pick<ItemParaEtapas, 'servico' | 'arquivos'>): boolean {
  return item.servico === 'video' || (item.arquivos.length > 0 && item.arquivos.every((a) => a.audioVideo))
}

function buscarIdioma(codigo: string, idiomas: readonly IdiomaParaEtapas[]): IdiomaParaEtapas {
  const idioma = idiomas.find((i) => i.codigo === codigo)
  if (!idioma) throw new Error(`Idioma de origem "${codigo}" não está na lista de idiomas.`)
  return idioma
}

/**
 * Origem rara: juramentada → `raroJuramentada`; demais → sem alfabeto latino
 * (`alfabetoLatino` nulo conta como latino). Sem origem → não rara.
 */
export function origemRara(
  item: Pick<ItemParaEtapas, 'servico' | 'idiomaOrigem'>,
  idiomas: readonly IdiomaParaEtapas[],
): boolean {
  if (item.idiomaOrigem == null) return false
  const idioma = buscarIdioma(item.idiomaOrigem, idiomas)
  if (item.servico === 'juramentada') return idioma.raroJuramentada
  return idioma.alfabetoLatino === false
}

/** Etapa de preparação do item (antes da tradução), ou null se não há. */
function preparacaoDoItem(item: ItemParaEtapas, idiomas: readonly IdiomaParaEtapas[]): string | null {
  if (soAudioVideo(item) || origemRara(item, idiomas)) return null
  if (item.servico === 'juramentada') return 'PR JUR'
  switch (item.formatacao) {
    case 'diagramacao':
    case 'imagens_diagramadas':
      return 'DGR'
    case 'texto_corrido':
    case 'imagens_texto_corrido':
    case 'editoracao':
      return 'PR SIM'
    default:
      return null
  }
}

/** Revisão seguida de item "mesmo arquivo" de serviço com par → só REV ORG (revOrg). */
function geraRevOrg(item: ItemParaEtapas, itemSeguinte?: ItemParaEtapas): boolean {
  return (
    item.servico === 'revisao' &&
    itemSeguinte != null &&
    itemSeguinte.mesmoArquivoAnterior &&
    servicoTemPar(itemSeguinte.servico)
  )
}

/** Siglas das etapas de um item, na ordem (modeloIt + revOrg), sem destinos. */
export function etapasDoItem(
  item: ItemParaEtapas,
  idiomas: readonly IdiomaParaEtapas[],
  itemSeguinte?: ItemParaEtapas,
): string[] {
  if (geraRevOrg(item, itemSeguinte)) return ['REV ORG']
  switch (item.servico) {
    case 'revisao':
      return ['REV', 'FIN']
    case 'transcricao':
      return ['TRN', 'REV', 'FIN']
    case 'interpretacao':
    case 'apostilamento':
      return []
  }

  const jur = item.servico === 'juramentada'
  const legAntes = item.legendagem && item.legendaAntes
  const legDepois = item.legendagem && !item.legendaAntes
  const etapas: string[] = []

  if (temAudioVideo(item)) etapas.push('TRN')
  const prep = preparacaoDoItem(item, idiomas)
  if (prep) etapas.push(prep)
  if (legAntes) etapas.push('LEG')
  etapas.push('TRD', 'REV')
  if (!jur && item.formatacao === 'editoracao') etapas.push('EDT', 'CONF EDT')
  if (legDepois) etapas.push('LEG')
  if (item.servico === 'certificada') etapas.push('CERT')
  else etapas.push('FIN')
  if (jur) {
    etapas.push('ASS')
    if (item.entrega.reconhecimentoFirma) etapas.push('RF')
    if (item.entrega.apostilamento) etapas.push('APOST')
    if (item.entrega.cdt) etapas.push('CDT')
  }
  return etapas
}

/**
 * Cadeia de cada item (1, 2, 3…): continua a do anterior se é "mesmo arquivo" ou do mesmo
 * grupo de versão dupla; senão abre nova. Item sem etapas também abre a sua.
 */
export function cadeiasDosItens(
  itens: readonly Pick<ItemParaEtapas, 'mesmoArquivoAnterior' | 'duplaGrupo'>[],
): number[] {
  const cadeias: number[] = []
  let atual = 0
  itens.forEach((item, n) => {
    const anterior = itens[n - 1]
    const continua =
      n > 0 && (item.mesmoArquivoAnterior || (item.duplaGrupo != null && item.duplaGrupo === anterior?.duplaGrupo))
    if (!continua) atual += 1
    cadeias.push(atual)
  })
  return cadeias
}

/**
 * Etapas do job inteiro: siglas de cada item, preparação uma vez e demais por destino
 * quando o serviço tem par e 2+ destinos, com cadeia e ordem contínua.
 */
export function gerarEtapas(
  itens: readonly ItemParaEtapas[],
  idiomas: readonly IdiomaParaEtapas[],
  tiposEtapa: readonly TipoEtapaParaGeracao[],
): EtapaGerada[] {
  for (const item of itens) {
    if (item.idiomaOrigem != null) buscarIdioma(item.idiomaOrigem, idiomas)
  }
  const tipos = new Map(tiposEtapa.map((t) => [t.codigo, t]))
  const ehPreparacao = (cod: string): boolean => {
    const tipo = tipos.get(cod)
    if (!tipo) throw new Error(`Tipo de etapa "${cod}" não está na lista de tipos de etapa.`)
    return tipo.preparacao
  }

  const cadeias = cadeiasDosItens(itens)
  const resultado: EtapaGerada[] = []
  const incluir = (item: ItemParaEtapas, cadeia: number, etapaCod: string, destinoId: string | null) => {
    resultado.push({ itemId: item.id, destinoId, cadeia, ordem: resultado.length + 1, etapaCod })
  }

  itens.forEach((item, n) => {
    const siglas = etapasDoItem(item, idiomas, itens[n + 1])
    const cadeia = cadeias[n]
    const preparacao = siglas.filter(ehPreparacao)
    if (!servicoTemPar(item.servico) || item.destinos.length < 2) {
      const destino = item.destinos[0]?.id ?? null
      for (const cod of siglas) incluir(item, cadeia, cod, preparacao.includes(cod) ? null : destino)
      return
    }
    const demais = siglas.filter((cod) => !ehPreparacao(cod))
    for (const cod of preparacao) incluir(item, cadeia, cod, null)
    for (const destino of item.destinos) {
      for (const cod of demais) incluir(item, cadeia, cod, destino.id)
    }
  })
  return resultado
}
