/**
 * Estado do formulário do orçamento e as ações sobre os serviços e os blocos (T-54, R12–R25).
 * Protótipo: `servHtml` l. 326, `itemHtml` l. 333, `novoItem` l. 175, `splitDupla`/`fixDupla` l. 158–159,
 * `espelha`/`opcFill` l. 517–518, `OPC_KEYS`/`ESP_KEYS` l. 514–515, `deMaisSync` l. 344, handlers l. 1698–1748
 * e l. 1879–1888.
 *
 * O estado é o `OrcamentoGravavel` (T-51) mais o que só existe enquanto se digita. Toda ação é uma função pura
 * `(estado, ..., ctx) => ResultadoDaAcao`; a tela aplica a ação e depois `normalizar`, que mantém as regras
 * que dependem do conjunto (herança do "+ idioma", versão dupla, espelho das opções, "mesmo arquivo", etc.).
 *
 * Ids sempre de `ctx.novoId` (na tela, `crypto.randomUUID()`; nos testes, um contador). Partes copiadas
 * (espelho, "Igualar à opção 1", "+ outra parte") ganham ids novos; nunca se repete o id de outra parte.
 */

import { nomeDeArquivoValido, nomesDeArquivos, palavrasEstimadas } from '../arquivos'
import { somarDias } from '../diasUteis'
import type { Centavos } from '../dinheiro'
import { PALAVRAS_POR_MINUTO } from '../laudas'
import { normalizarValores } from './formularioValores'
import {
  type ArquivoGravavel,
  type DestinoGravavel,
  type EventoGravavel,
  EXTRAS_GRAVAVEIS_VAZIOS,
  type ExtrasGravaveis,
  type ItemGravavel,
  itemDoDominio,
  type MeioEnvio,
  novoItemGravavel,
  type OrcamentoGravavel,
} from './gravacao'
import {
  type CatalogoIdiomas,
  type Formatacao,
  legendaPossivel,
  NOME_CURTO_DO_SERVICO,
  opcaoDoItem,
  opcoesAtivas,
  PORTUGUES,
  podeMesmoArquivo,
  precisaEnvio,
  type Servico,
  temFormatacao,
  temPar,
  usaArquivosDoAnterior,
} from './item'
import { completarPelosArquivos } from './preenchimentoDosArquivos'
import { itemAceitaPaginasPrevistas } from './previa'
import type { TipoCliente } from './validacao'
import { corrigirVersaoDupla, precisaDividir } from './versaoDupla'

// ---------------------------------------------------------------------------
// Tipos

export interface EstadoDoFormulario {
  orc: OrcamentoGravavel
  /** Nome no campo Cliente (cadastrado ou novo). */
  clienteTexto: string
  /** Tipo escolhido para cliente novo; nulo com cliente cadastrado (o tipo vem do cadastro). */
  clienteTipoNovo: TipoCliente | null
  /** Nome no campo Solicitante. */
  solicitanteTexto: string
  /** Id do cliente cujos padrões já entraram no orçamento novo (R6, R10: uma vez por cliente). */
  padroesDoClienteAplicados: string | null
  /**
   * T-59: preenchido entre o clique em "Recebi o documento final" e a gravação (nulo ou ausente = fluxo normal).
   * Vai junto no rascunho: sem ele o rascunho recuperado salvaria sem registrar o documento final.
   */
  documentoFinal?: DocumentoFinalEmEdicao | null
}

export interface DocumentoFinalEmEdicao {
  /** Valor do orçamento gravado antes do documento final, em centavos; nulo = não comparar. */
  valorAntes: Centavos | null
}

export interface ContextoDoFormulario {
  catalogo: CatalogoIdiomas
  novoId: () => string
}

export interface ResultadoDaAcao {
  estado: EstadoDoFormulario
  /** Aviso rápido para a tela (ex.: a recusa do "Sim" ou a divisão da versão dupla). */
  aviso: string | null
}

// ---------------------------------------------------------------------------
// Serviços da tela (R13)

/** As 7 escolhas da tela: a Transcrição fica dentro de Áudio/Vídeo ("Apenas transcrição"). */
export type ServicoDaTela = Exclude<Servico, 'transcricao'>

export const SERVICOS_DA_TELA: readonly ServicoDaTela[] = [
  'simples',
  'juramentada',
  'certificada',
  'revisao',
  'video',
  'interpretacao',
  'apostilamento',
]

export const ROTULO_DO_SERVICO_DA_TELA: Readonly<Record<ServicoDaTela, string>> = {
  simples: NOME_CURTO_DO_SERVICO.simples,
  juramentada: NOME_CURTO_DO_SERVICO.juramentada,
  certificada: NOME_CURTO_DO_SERVICO.certificada,
  revisao: NOME_CURTO_DO_SERVICO.revisao,
  video: NOME_CURTO_DO_SERVICO.video,
  interpretacao: NOME_CURTO_DO_SERVICO.interpretacao,
  apostilamento: NOME_CURTO_DO_SERVICO.apostilamento,
}

/** A escolha da tela a que o serviço pertence (Transcrição conta como Áudio/Vídeo). */
export function grupoDoServico(servico: Servico): ServicoDaTela {
  return servico === 'transcricao' ? 'video' : servico
}

export function servicoMarcado(itens: readonly ItemGravavel[], servico: ServicoDaTela): boolean {
  return itens.some((it) => grupoDoServico(it.servico) === servico)
}

/** Blocos do orçamento: os itens que não são "+ idioma" de origem. */
export function quantidadeDeBlocos(itens: readonly ItemGravavel[]): number {
  return itens.filter((it, i) => !(i > 0 && it.origemExtraDe)).length
}

export const AVISO_SIM_COM_BLOCOS =
  'Há mais de um bloco/serviço neste orçamento. Para responder Sim, remova os blocos extras.'
export const AVISO_VERSAO_DUPLA = 'Versão dupla com idioma raro: dividida em duas etapas, passando pelo português'
/** T-196: a etapa removida fez o espelho trocar o par ou as palavras de um bloco. */
export const AVISO_ETAPA_REMOVIDA =
  'Com a etapa removida, a opção copiou os idiomas e as palavras da opção 1. Confira os idiomas, as palavras e o preço.'
/** T-196: "Sim, mesmos arquivos e idiomas", mas as duas etapas desta opção não cabem no par da opção 1. */
export const AVISO_NAO_ACOMPANHA =
  'Esta opção não acompanha a opção 1, porque passa pelo português em duas etapas. Confira os arquivos, os idiomas e as palavras.'
export const AVISO_PALAVRAS_PROPRIAS =
  'As palavras desta etapa são diferentes das da etapa 1 e não acompanham a opção 1. Confira.'

// ---------------------------------------------------------------------------
// Auxiliares

const resultado = (estado: EstadoDoFormulario, aviso: string | null = null): ResultadoDaAcao => ({ estado, aviso })

function comOrc(estado: EstadoDoFormulario, mudanca: Partial<OrcamentoGravavel>): EstadoDoFormulario {
  return { ...estado, orc: { ...estado.orc, ...mudanca } }
}

function comItens(estado: EstadoDoFormulario, itens: ItemGravavel[]): EstadoDoFormulario {
  return comOrc(estado, { itens })
}

function trocarItem(estado: EstadoDoFormulario, n: number, f: (it: ItemGravavel) => ItemGravavel): EstadoDoFormulario {
  const it = estado.orc.itens[n]
  if (!it) return estado
  return comItens(
    estado,
    estado.orc.itens.map((x, i) => (i === n ? f(x) : x)),
  )
}

function destinoVazio(id: string, idioma: string | null = null): DestinoGravavel {
  return { id, idioma, preco: null, precoVideo: null, precoLegendaMinuto: null, sujeitoAoMinimo: false, cotacao: null }
}

function arquivoNovo(id: string, nome: string): ArquivoGravavel {
  return {
    id,
    nome,
    paginas: null,
    imagens: null,
    digitalizado: null,
    palavrasWord: null,
    duracaoSegundos: null,
    selecaoPaginas: '',
    palavras: null,
  }
}

function novoBloco(servico: Servico, ctx: Pick<ContextoDoFormulario, 'novoId'>): ItemGravavel {
  return novoItemGravavel(ctx.novoId(), servico, ctx.novoId())
}

/** Índices dos "+ idioma" de origem logo depois do bloco `n` (como o protótipo, pela posição). */
export function filhosDoBloco(itens: readonly ItemGravavel[], n: number): number[] {
  const filhos: number[] = []
  if (itens[n]?.origemExtraDe) return filhos
  for (let k = n + 1; k < itens.length && itens[k].origemExtraDe; k++) filhos.push(k)
  return filhos
}

/** Os idiomas de `fonte` nos destinos de `alvo`: mantém os destinos (id e preços) por posição; os novos ganham id. */
function copiarIdiomas(
  fonte: readonly DestinoGravavel[],
  alvo: readonly DestinoGravavel[],
  novoId: () => string,
): DestinoGravavel[] {
  return fonte.map((d, k) => ({ ...(alvo[k] ?? destinoVazio(novoId())), idioma: d.idioma }))
}

/** Os arquivos de `fonte` para `alvo`: nome que o alvo já tinha mantém o id dele; os outros ganham id novo. */
function copiarArquivos(
  fonte: readonly ArquivoGravavel[],
  alvo: readonly ArquivoGravavel[],
  novoId: () => string,
): ArquivoGravavel[] {
  return fonte.map((a) => ({ ...a, id: alvo.find((x) => x.nome === a.nome)?.id ?? novoId() }))
}

// ---------------------------------------------------------------------------
// Nomes dos arquivos (contrato com a T-55)

/**
 * A lista de nomes do bloco: nome já existente mantém o id e o que foi lido dele; nome novo ganha id. Ignora
 * arquivos de sistema e temporários do Office (`desktop.ini`, `thumbs.db`, `~$…`) e nomes repetidos.
 */
export function definirNomesDosArquivos(
  item: ItemGravavel,
  nomes: readonly string[],
  novoId: () => string,
): ItemGravavel {
  const vistos = new Set<string>()
  const arquivos: ArquivoGravavel[] = []
  for (const bruto of nomes) {
    const nome = nomeDeArquivoValido(bruto)
    if (!nome || vistos.has(nome)) continue
    vistos.add(nome)
    arquivos.push(item.arquivos.find((a) => a.nome === nome) ?? arquivoNovo(novoId(), nome))
  }
  return { ...item, arquivos }
}

/** Texto colado ou digitado no campo "Arquivo(s)": nomes separados por linha ou ";". */
export function colarNomesDosArquivos(
  estado: EstadoDoFormulario,
  n: number,
  texto: string,
  ctx: Pick<ContextoDoFormulario, 'novoId'>,
): ResultadoDaAcao {
  return resultado(trocarItem(estado, n, (it) => definirNomesDosArquivos(it, nomesDeArquivos(texto), ctx.novoId)))
}

// ---------------------------------------------------------------------------
// Serviços (R12, R13)

/** R12: "Sim" com mais de um bloco é recusado com o aviso; nada muda. */
export function responderMesmoServico(estado: EstadoDoFormulario, sim: boolean): ResultadoDaAcao {
  if (sim && quantidadeDeBlocos(estado.orc.itens) > 1) return resultado(estado, AVISO_SIM_COM_BLOCOS)
  return resultado(comOrc(estado, { mesmoServicoEPar: sim }))
}

/**
 * R13. "Sim": escolha única; trocar o serviço substitui o bloco, levando só palavras e quantidade de arquivos.
 * "Não": marcar acrescenta um bloco no fim (com as palavras e a quantidade do último, como o protótipo);
 * desmarcar remove os blocos daquele serviço com os seus "+ idioma". Transcrição conta como Áudio/Vídeo.
 */
export function marcarServico(
  estado: EstadoDoFormulario,
  servico: ServicoDaTela,
  marcado: boolean,
  ctx: Pick<ContextoDoFormulario, 'novoId'>,
): ResultadoDaAcao {
  const itens = estado.orc.itens
  const levar = (de: ItemGravavel | undefined, para: ItemGravavel): ItemGravavel =>
    de ? { ...para, palavras: de.palavras, quantidadeArquivos: de.quantidadeArquivos } : para

  if (estado.orc.mesmoServicoEPar !== false) {
    if (!marcado || (grupoDoServico(itens[0]?.servico ?? 'simples') === servico && itens.length > 0))
      return resultado(estado)
    return resultado(comItens(estado, [levar(itens[0], novoBloco(servico, ctx))]))
  }

  if (marcado) {
    if (servicoMarcado(itens, servico)) return resultado(estado)
    const novo = levar(itens[itens.length - 1], novoBloco(servico, ctx))
    let e = comItens(estado, [...itens, novo])
    if (e.orc.comOpcoes) e = preencherOpcoesVazias(e, ctx)
    return resultado(e)
  }

  const remover = new Set<number>()
  itens.forEach((it, i) => {
    if (it.origemExtraDe && i > 0) return
    if (grupoDoServico(it.servico) !== servico) return
    remover.add(i)
    for (const k of filhosDoBloco(itens, i)) remover.add(k)
  })
  return resultado(
    comItens(
      estado,
      itens.filter((_, i) => !remover.has(i)),
    ),
  )
}

/** Áudio/Vídeo: "Tradução" × "Apenas transcrição" (`avTipo` l. 1748). A transcrição mantém as palavras. */
export function trocarTipoDoVideo(
  estado: EstadoDoFormulario,
  n: number,
  tipo: 'video' | 'transcricao',
  ctx: Pick<ContextoDoFormulario, 'novoId'>,
): ResultadoDaAcao {
  return resultado(
    trocarItem(estado, n, (it) => {
      if (it.servico === tipo) return it
      const primeiro = it.destinos[0]
      const destinos = [
        primeiro
          ? {
              ...primeiro,
              idioma: null,
              preco: null,
              precoVideo: null,
              precoLegendaMinuto: null,
              sujeitoAoMinimo: false,
              cotacao: null,
            }
          : destinoVazio(ctx.novoId()),
      ]
      return {
        ...it,
        servico: tipo,
        destinos,
        legenda: false,
        legendaTipo: null,
        minutosLegenda: null,
        palavras: tipo === 'transcricao' ? it.palavras : null,
      }
    }),
  )
}

// ---------------------------------------------------------------------------
// Opções (R14)

/** "O cliente vai escolher um desses serviços". */
export function ligarOpcoes(estado: EstadoDoFormulario, ligado: boolean): ResultadoDaAcao {
  return resultado(comOrc(estado, { comOpcoes: ligado }))
}

/** "As opções têm os mesmos arquivos e o mesmo par de idiomas?" Com "Não", preenche as vazias com a opção 1. */
export function opcoesComMesmosArquivos(
  estado: EstadoDoFormulario,
  sim: boolean,
  ctx: Pick<ContextoDoFormulario, 'novoId'>,
): ResultadoDaAcao {
  const e = comOrc(estado, { opcoesMesmosArquivos: sim })
  return resultado(sim ? e : preencherOpcoesVazias(e, ctx))
}

/** `OPC_KEYS` (l. 514): idiomas, palavras, arquivos, quantidade, formatação, páginas, imagens e "só parte das páginas". */
function igualar(alvo: ItemGravavel, fonte: ItemGravavel, novoId: () => string): ItemGravavel {
  return {
    ...alvo,
    idiomaOrigem: fonte.idiomaOrigem,
    destinos: copiarIdiomas(fonte.destinos, alvo.destinos, novoId),
    palavras: fonte.palavras,
    arquivos: copiarArquivos(fonte.arquivos, alvo.arquivos, novoId),
    quantidadeArquivos: fonte.quantidadeArquivos,
    formatacao: fonte.formatacao,
    formatacaoTodosArquivos: fonte.formatacaoTodosArquivos,
    formatacaoQtdArquivos: fonte.formatacaoQtdArquivos,
    paginas: fonte.paginas,
    imagens: fonte.imagens,
    paginasParciais: fonte.paginasParciais,
  }
}

/** A outra etapa da versão dupla do bloco, se houver. */
function outraEtapa(itens: readonly ItemGravavel[], it: ItemGravavel): ItemGravavel | null {
  return itens.find((x) => x !== it && !!it.dupla && x.dupla?.grupo === it.dupla.grupo) ?? null
}

/** Par completo e sem português: o único que as duas etapas de outra opção conseguem acompanhar. */
function parQuePassaPeloPortugues(it: ItemGravavel): boolean {
  const idiomas = [it.idiomaOrigem, ...it.destinos.map((d) => d.idioma)]
  return temPar(it.servico) && idiomas.length > 1 && idiomas.every((x) => !!x && x !== PORTUGUES)
}

/**
 * O que o bloco `n` copia da opção 1, conforme o papel dele (T-196, T5): etapa 1 com etapa 1, etapa 2 com etapa 2; o
 * bloco sem etapas recebe o par original (origem da etapa 1, destinos da etapa 2). Com a opção 1 sem etapas, a etapa 1
 * acompanha a origem dela e a etapa 2, os destinos. Nulo = o bloco tem conteúdo próprio: é parte da opção 1, é um
 * "+ idioma" de origem ou tem etapas que não cabem no par da opção 1.
 */
function fonteNaOpcao1(itens: readonly ItemGravavel[], n: number): ItemGravavel | null {
  const primeira = itens[0]
  const it = itens[n]
  if (n <= 0 || !it || it.origemExtraDe) return null
  const etapa2 = outraEtapa(itens, primeira)
  if (it === etapa2) return null
  if (!it.dupla) return etapa2 ? { ...primeira, destinos: etapa2.destinos } : primeira
  if (etapa2) return it.dupla.etapa === 1 ? primeira : etapa2
  if (!parQuePassaPeloPortugues(primeira)) return null
  if (it.dupla.etapa === 1) return { ...primeira, destinos: it.destinos }
  // As palavras da etapa 2 acompanham as da etapa 1 só quando eram as mesmas.
  const acompanha = it.palavras === outraEtapa(itens, it)?.palavras
  return {
    ...primeira,
    idiomaOrigem: it.idiomaOrigem,
    palavras: acompanha ? primeira.palavras : it.palavras,
    arquivos: [],
    quantidadeArquivos: null,
  }
}

/**
 * `opcFill(false)` (l. 518): as opções sem arquivos e sem palavras recebem o da opção 1. As etapas da versão dupla e os
 * "+ idioma" ficam de fora: neles, arquivos e palavras vazios são normais e copiar apagaria os idiomas (T-196).
 */
function preencherOpcoesVazias(
  estado: EstadoDoFormulario,
  ctx: Pick<ContextoDoFormulario, 'novoId'>,
): EstadoDoFormulario {
  const itens = estado.orc.itens
  if (!estado.orc.comOpcoes) return estado
  return comItens(
    estado,
    itens.map((it, n) => {
      if (it.dupla || it.arquivos.length || (it.palavras && it.palavras > 0)) return it
      const fonte = fonteNaOpcao1(itens, n)
      return fonte ? igualar(it, fonte, ctx.novoId) : it
    }),
  )
}

/** O bloco `n` pode ser igualado à opção 1 (não é parte dela nem tem etapas que não cabem no par dela). */
export function podeIgualarAOpcao1(itens: readonly ItemGravavel[], n: number): boolean {
  return fonteNaOpcao1(itens, n) !== null
}

/** "Igualar à opção 1" (`opcIgual` l. 1719), pelo papel do bloco (T-196). */
export function igualarAOpcao1(
  estado: EstadoDoFormulario,
  n: number,
  ctx: Pick<ContextoDoFormulario, 'novoId'>,
): ResultadoDaAcao {
  const fonte = fonteNaOpcao1(estado.orc.itens, n)
  if (!fonte) return resultado(estado)
  return resultado(
    trocarItem(estado, n, (it) => igualar(it, fonte, ctx.novoId)),
    `Opção ${opcaoDoItem(estado.orc.itens, n, estado.orc.opcoesPorServico) + 1} igualada à opção 1`,
  )
}

/** Opções com "Sim" (mesmos arquivos e idiomas): as opções 2 em diante espelham a opção 1. */
export function opcoesEspelhadas(
  orc: Pick<OrcamentoGravavel, 'comOpcoes' | 'opcoesPorServico' | 'opcoesMesmosArquivos' | 'itens'>,
): boolean {
  return opcoesAtivas(orc.comOpcoes, orc.itens, orc.opcoesPorServico) && orc.opcoesMesmosArquivos
}

/** O bloco `n` espelha a opção 1 e por isso não mostra arquivos, idiomas nem palavras. */
export function blocoEspelhado(
  orc: Pick<OrcamentoGravavel, 'comOpcoes' | 'opcoesPorServico' | 'opcoesMesmosArquivos' | 'itens'>,
  n: number,
): boolean {
  return opcoesEspelhadas(orc) && fonteNaOpcao1(orc.itens, n) !== null
}

/** A etapa 2 espelha a opção 1 (sem etapas), mas tem contagem própria de palavras: o campo fica à vista. */
export function temPalavrasProprias(itens: readonly ItemGravavel[], n: number): boolean {
  const it = itens[n]
  if (it?.dupla?.etapa !== 2 || outraEtapa(itens, itens[0]) || fonteNaOpcao1(itens, n) === null) return false
  return it.palavras !== outraEtapa(itens, it)?.palavras
}

/** O aviso do bloco que, com "Sim" nas opções, não acompanha a opção 1 em tudo (T-196); nulo = nada a avisar. */
export function avisoDoEspelho(
  orc: Pick<OrcamentoGravavel, 'comOpcoes' | 'opcoesPorServico' | 'opcoesMesmosArquivos' | 'itens'>,
  n: number,
): string | null {
  const { itens } = orc
  const it = itens[n]
  if (!opcoesEspelhadas(orc) || n <= 0 || !it?.dupla || outraEtapa(itens, itens[0]) === it) return null
  if (fonteNaOpcao1(itens, n) === null) return AVISO_NAO_ACOMPANHA
  return temPalavrasProprias(itens, n) ? AVISO_PALAVRAS_PROPRIAS : null
}

// ---------------------------------------------------------------------------
// Blocos (R15)

/** "×": remove o bloco e os seus "+ idioma" de origem (a versão dupla órfã se desfaz em `normalizar`). */
export function removerBloco(estado: EstadoDoFormulario, n: number): ResultadoDaAcao {
  const itens = estado.orc.itens
  if (!itens[n]) return resultado(estado)
  const remover = new Set([n, ...filhosDoBloco(itens, n)])
  return resultado(
    comItens(
      estado,
      itens.filter((_, i) => !remover.has(i)),
    ),
  )
}

/**
 * "+ outra parte" (`dupItem` l. 1745): novo bloco do mesmo serviço logo abaixo (depois dos "+ idioma"), já
 * marcado "mesmo arquivo", com a formatação, a entrega (e os extras marcados) e o primeiro destino copiados.
 * Nunca em Apostilamento nem em Vídeo.
 */
export function adicionarParte(
  estado: EstadoDoFormulario,
  n: number,
  ctx: Pick<ContextoDoFormulario, 'novoId'>,
): ResultadoDaAcao {
  const itens = estado.orc.itens
  const it = itens[n]
  if (!it || it.origemExtraDe || it.servico === 'apostilamento' || it.servico === 'video') return resultado(estado)
  const base = novoBloco(it.servico, ctx)
  const x = it.extras
  const novo: ItemGravavel = {
    ...base,
    destinos: temPar(it.servico) ? [{ ...base.destinos[0], idioma: it.destinos[0]?.idioma ?? null }] : base.destinos,
    formatacao: it.formatacao,
    formatacaoTodosArquivos: it.formatacaoTodosArquivos,
    entrega: it.entrega,
    extras: {
      ...EXTRAS_GRAVAVEIS_VAZIOS,
      cdt: x.cdt ? { valorTotal: null, diasUteis: x.cdt.diasUteis } : null,
      apostila: x.apostila ? { valorUnitario: null, acrescimoPct: null, diasUteis: x.apostila.diasUteis } : null,
      reconhecimento: x.reconhecimento
        ? { valorUnitario: null, acrescimoPct: null, diasUteis: x.reconhecimento.diasUteis }
        : null,
      etiqueta: x.etiqueta,
    },
    legenda: it.legenda,
    legendaTipo: it.legendaTipo,
    mesmoArquivoAnterior: true,
  }
  const depois = Math.max(n, ...filhosDoBloco(itens, n))
  return resultado(comItens(estado, [...itens.slice(0, depois + 1), novo, ...itens.slice(depois + 1)]))
}

/**
 * "+ idioma" embaixo de De (`addDe` l. 1709): outro idioma de origem do mesmo arquivo, inserido depois do último
 * filho. Herda do principal o serviço e os idiomas de destino (com ids próprios).
 */
export function adicionarOrigem(
  estado: EstadoDoFormulario,
  n: number,
  ctx: Pick<ContextoDoFormulario, 'novoId'>,
): ResultadoDaAcao {
  const itens = estado.orc.itens
  const it = itens[n]
  if (!it || it.origemExtraDe) return resultado(estado)
  const base = novoBloco(it.servico, ctx)
  const novo: ItemGravavel = {
    ...base,
    origemExtraDe: it.id,
    destinos: it.destinos.map((d, k) => destinoVazio(k === 0 ? base.destinos[0].id : ctx.novoId(), d.idioma)),
  }
  const depois = Math.max(n, ...filhosDoBloco(itens, n))
  return resultado(comItens(estado, [...itens.slice(0, depois + 1), novo, ...itens.slice(depois + 1)]))
}

/**
 * "Fazer direto (sem passar pelo português)" (`semDupla` l. 1744; `fazerDireto`, T-36 R14): leva os destinos da
 * etapa 2 (com preços e cotações) para a etapa 1, marca "direto" e remove a etapa 2.
 */
export function fazerDiretoNoFormulario(estado: EstadoDoFormulario, n: number): ResultadoDaAcao {
  const itens = estado.orc.itens
  const a = itens[n]
  if (a?.dupla?.etapa !== 1) return resultado(estado)
  const grupo = a.dupla.grupo
  const b = itens.findIndex((x, j) => j !== n && x.dupla?.grupo === grupo)
  if (b < 0) return resultado(estado)
  const destinos = itens[b].destinos.map((d) => ({
    ...d,
    cotacao: d.cotacao ?? a.destinos.find((x) => x.idioma === d.idioma)?.cotacao ?? null,
  }))
  const direto: ItemGravavel = { ...a, destinos, dupla: null, duplaDireta: true }
  return resultado(
    comItens(
      estado,
      itens.flatMap((it, j) => (j === b ? [] : j === n ? [direto] : [it])),
    ),
  )
}

/** "Mesmo arquivo do bloco anterior" (R25). Marcado, o bloco deixa de ter arquivos e quantidade próprios. */
export function marcarMesmoArquivo(estado: EstadoDoFormulario, n: number, marcado: boolean): ResultadoDaAcao {
  return resultado(trocarItem(estado, n, (it) => ({ ...it, mesmoArquivoAnterior: marcado })))
}

// ---------------------------------------------------------------------------
// Idiomas (R16)

export function mudarOrigem(estado: EstadoDoFormulario, n: number, codigo: string | null): ResultadoDaAcao {
  return resultado(trocarItem(estado, n, (it) => ({ ...it, idiomaOrigem: codigo || null })))
}

export function mudarDestino(estado: EstadoDoFormulario, n: number, k: number, codigo: string | null): ResultadoDaAcao {
  return resultado(
    trocarItem(estado, n, (it) => ({
      ...it,
      destinos: it.destinos.map((d, j) => (j === k ? { ...d, idioma: codigo || null } : d)),
    })),
  )
}

/** "+ idioma" em Para: mais um destino, vazio. */
export function adicionarDestino(
  estado: EstadoDoFormulario,
  n: number,
  ctx: Pick<ContextoDoFormulario, 'novoId'>,
): ResultadoDaAcao {
  return resultado(trocarItem(estado, n, (it) => ({ ...it, destinos: [...it.destinos, destinoVazio(ctx.novoId())] })))
}

/** "×" de um destino; o primeiro nunca sai. */
export function removerDestino(estado: EstadoDoFormulario, n: number, k: number): ResultadoDaAcao {
  if (k <= 0) return resultado(estado)
  return resultado(trocarItem(estado, n, (it) => ({ ...it, destinos: it.destinos.filter((_, j) => j !== k) })))
}

/**
 * R16 (`updLang` l. 359–360): idiomas indisponíveis no campo. Nos serviços com par, o Para não repete a origem
 * nem outro destino, e a origem não repete um destino. Revisão, Transcrição e Apostilamento: nada bloqueado.
 */
export function idiomasIndisponiveis(
  item: Pick<ItemGravavel, 'servico' | 'idiomaOrigem' | 'destinos'>,
  campo: number | 'origem',
): Set<string> {
  if (!temPar(item.servico)) return new Set()
  const destinos = item.destinos.map((d) => d.idioma)
  if (campo === 'origem') return new Set(destinos.filter((x): x is string => !!x))
  const outros = destinos.filter((x, j): x is string => !!x && j !== campo)
  return new Set(item.idiomaOrigem ? [item.idiomaOrigem, ...outros] : outros)
}

/** O que a lista De/Para precisa de cada idioma (T-135). */
export interface IdiomaParaLista {
  codigo: string
  maisComum: boolean
  ativo: boolean
}

/**
 * Lista De/Para em dois grupos: "Mais comuns" e "Todos" sem repetir os comuns. O idioma já gravado continua
 * aparecendo no seu grupo, mesmo desativado (R16); os demais desativados ficam fora. Mantém a ordem recebida.
 */
export function idiomasPorGrupo<T extends IdiomaParaLista>(
  idiomas: readonly T[],
  valorAtual: string | null,
): { maisComuns: T[]; outros: T[] } {
  const ativos = idiomas.filter((i) => i.ativo || i.codigo === valorAtual)
  return { maisComuns: ativos.filter((i) => i.maisComum), outros: ativos.filter((i) => !i.maisComum) }
}

// ---------------------------------------------------------------------------
// Campos do bloco (R18–R24)

/** Mudança genérica de campos do bloco (os que não têm regra própria). */
export function alterarItem(estado: EstadoDoFormulario, n: number, mudanca: Partial<ItemGravavel>): ResultadoDaAcao {
  return resultado(trocarItem(estado, n, (it) => ({ ...it, ...mudanca })))
}

/** R19: trocar a formatação limpa o preço da formatação (handler l. 1888). */
export function mudarFormatacao(estado: EstadoDoFormulario, n: number, formatacao: Formatacao | null): ResultadoDaAcao {
  return resultado(
    trocarItem(estado, n, (it) =>
      it.formatacao === formatacao ? it : { ...it, formatacao, precoFormatacao: null, formatacaoConferida: false },
    ),
  )
}

/** R20: "Qtd. de apostilas" grava a quantidade de arquivos e a do apostilamento. */
export function definirQuantidadeDeApostilas(
  estado: EstadoDoFormulario,
  n: number,
  quantidade: number | null,
): ResultadoDaAcao {
  return resultado(
    trocarItem(estado, n, (it) => ({
      ...it,
      quantidadeArquivos: quantidade,
      apostilamento: {
        ...(it.apostilamento ?? { valorCartorio: null, acrescimoPct: null, taxaServico: null }),
        quantidade,
      },
    })),
  )
}

/** R22: "Qtd. de vídeos": acrescenta linhas vazias ou corta as do fim. */
export function definirQuantidadeDeVideos(
  estado: EstadoDoFormulario,
  n: number,
  quantidade: number | null,
): ResultadoDaAcao {
  const q = quantidade !== null && Number.isSafeInteger(quantidade) && quantidade > 0 ? Math.min(quantidade, 200) : 0
  return resultado(
    trocarItem(estado, n, (it) => ({
      ...it,
      videos: Array.from({ length: q }, (_, k) => it.videos[k] ?? { duracaoSeg: null }),
    })),
  )
}

/** R22: duração de um vídeo em segundos (minutos × 60 + segundos); a linha que ainda não existe é criada. */
export function mudarDuracaoDoVideo(
  estado: EstadoDoFormulario,
  n: number,
  k: number,
  segundos: number | null,
): ResultadoDaAcao {
  return resultado(
    trocarItem(estado, n, (it) => {
      const videos = Array.from(
        { length: Math.max(it.videos.length, k + 1) },
        (_, j) => it.videos[j] ?? { duracaoSeg: null },
      )
      videos[k] = { duracaoSeg: segundos }
      return { ...it, videos }
    }),
  )
}

/**
 * R22: a duração depois de digitar os minutos ou os segundos de um vídeo (minutos × 60 + segundos, como o
 * protótipo). Segundos acima de 59 viram minutos: 90 s = 1 min 30 s. Os dois vazios = sem duração.
 */
export function duracaoComParte(atualSeg: number | null, parte: 'min' | 'seg', valor: number | null): number | null {
  const min = parte === 'min' ? valor : atualSeg === null ? null : Math.floor(atualSeg / 60)
  const seg = parte === 'seg' ? valor : atualSeg === null ? null : atualSeg % 60
  return min === null && seg === null ? null : (min ?? 0) * 60 + (seg ?? 0)
}

export function removerVideo(estado: EstadoDoFormulario, n: number, k: number): ResultadoDaAcao {
  return resultado(trocarItem(estado, n, (it) => ({ ...it, videos: it.videos.filter((_, j) => j !== k) })))
}

/** Dias do evento como a tela mostra: sempre pelo menos uma linha (`evsDe` l. 320). */
function diasDoEvento(it: ItemGravavel, novoId: () => string): EventoGravavel[] {
  return it.eventos.length ? it.eventos : [{ id: novoId(), data: null, inicio: null, fim: null }]
}

/**
 * R24 (`addEv` l. 1700): "+ dia do evento" copia o horário do último dia e sugere o dia seguinte **corrido**
 * (evento não segue dia útil).
 */
export function adicionarDiaDoEvento(
  estado: EstadoDoFormulario,
  n: number,
  ctx: Pick<ContextoDoFormulario, 'novoId'>,
): ResultadoDaAcao {
  return resultado(
    trocarItem(estado, n, (it) => {
      const dias = diasDoEvento(it, ctx.novoId)
      const ultimo = dias[dias.length - 1]
      const novo: EventoGravavel = {
        id: ctx.novoId(),
        data: ultimo.data ? somarDias(ultimo.data, 1) : null,
        inicio: ultimo.inicio,
        fim: ultimo.fim,
      }
      return { ...it, eventos: [...dias, novo] }
    }),
  )
}

/** Muda a data ou o horário de um dia do evento (a primeira linha é criada se ainda não existe). */
export function mudarDiaDoEvento(
  estado: EstadoDoFormulario,
  n: number,
  j: number,
  mudanca: Partial<Pick<EventoGravavel, 'data' | 'inicio' | 'fim'>>,
  ctx: Pick<ContextoDoFormulario, 'novoId'>,
): ResultadoDaAcao {
  return resultado(
    trocarItem(estado, n, (it) => ({
      ...it,
      eventos: diasDoEvento(it, ctx.novoId).map((e, i) => (i === j ? { ...e, ...mudanca } : e)),
    })),
  )
}

export function removerDiaDoEvento(estado: EstadoDoFormulario, n: number, j: number): ResultadoDaAcao {
  return resultado(trocarItem(estado, n, (it) => ({ ...it, eventos: it.eventos.filter((_, i) => i !== j) })))
}

/** R21: "Entrega *" Digital/Físico. */
export function mudarEntrega(
  estado: EstadoDoFormulario,
  n: number,
  entrega: 'digital' | 'fisico' | null,
): ResultadoDaAcao {
  return resultado(trocarItem(estado, n, (it) => ({ ...it, entrega })))
}

export type ExtraDaEntrega = 'cdt' | 'apostila' | 'reconhecimento' | 'etiqueta'

/** R21: caixas CDT, Apostilamento, Reconhecimento de firma e Etiqueta. Os valores ficam vazios até a T-56. */
export function marcarExtra(
  estado: EstadoDoFormulario,
  n: number,
  tipo: ExtraDaEntrega,
  marcado: boolean,
): ResultadoDaAcao {
  return resultado(
    trocarItem(estado, n, (it) => {
      const x: ExtrasGravaveis = { ...it.extras }
      if (tipo === 'etiqueta') x.etiqueta = marcado
      else if (tipo === 'cdt') x.cdt = marcado ? (x.cdt ?? { valorTotal: null, diasUteis: null }) : null
      else if (tipo === 'apostila')
        x.apostila = marcado ? (x.apostila ?? { valorUnitario: null, acrescimoPct: null, diasUteis: null }) : null
      else
        x.reconhecimento = marcado
          ? (x.reconhecimento ?? { valorUnitario: null, acrescimoPct: null, diasUteis: null })
          : null
      return { ...it, extras: x }
    }),
  )
}

/** R21: "+ N dias úteis" do CDT, do apostilamento, do reconhecimento ou do envio pelos Correios. */
export function mudarDiasDoExtra(
  estado: EstadoDoFormulario,
  n: number,
  tipo: 'cdt' | 'apostila' | 'reconhecimento' | 'envio',
  dias: number | null,
): ResultadoDaAcao {
  return resultado(
    trocarItem(estado, n, (it) => {
      const x = it.extras
      if (tipo === 'cdt' && x.cdt) return { ...it, extras: { ...x, cdt: { ...x.cdt, diasUteis: dias } } }
      if (tipo === 'apostila' && x.apostila)
        return { ...it, extras: { ...x, apostila: { ...x.apostila, diasUteis: dias } } }
      if (tipo === 'reconhecimento' && x.reconhecimento)
        return { ...it, extras: { ...x, reconhecimento: { ...x.reconhecimento, diasUteis: dias } } }
      if (tipo === 'envio' && x.envio) return { ...it, extras: { ...x, envio: { ...x.envio, diasUteis: dias } } }
      return it
    }),
  )
}

/** R21: "Envio ao cliente *" Correios/Motoboy (o valor do envio é da T-56). */
export function mudarMeioDeEnvio(estado: EstadoDoFormulario, n: number, meio: MeioEnvio | null): ResultadoDaAcao {
  return resultado(
    trocarItem(estado, n, (it) => ({
      ...it,
      extras: {
        ...it.extras,
        envio: {
          meio,
          valor: it.extras.envio?.valor ?? null,
          diasUteis: meio === 'correios' ? (it.extras.envio?.diasUteis ?? null) : null,
        },
      },
    })),
  )
}

// ---------------------------------------------------------------------------
// Normalizar

const assinaturaDeIdiomas = (it: ItemGravavel) =>
  `${it.idiomaOrigem ?? ''}|${it.destinos.map((d) => d.idioma ?? '').join(',')}`

/** (1) O "+ idioma" de origem herda do principal o serviço e os idiomas de destino; nunca tem arquivos próprios. */
function herdarOrigens(itens: readonly ItemGravavel[], novoId: () => string): ItemGravavel[] {
  const saida: ItemGravavel[] = []
  let anterior: ItemGravavel | null = null
  for (const it of itens) {
    if (!it.origemExtraDe) {
      saida.push(it)
      anterior = it
      continue
    }
    const principal = saida.find((x) => !x.origemExtraDe && x.id === it.origemExtraDe) ?? anterior
    if (!principal) {
      saida.push({ ...it, origemExtraDe: null })
      anterior = saida[saida.length - 1]
      continue
    }
    saida.push({
      ...it,
      origemExtraDe: principal.id,
      servico: principal.servico,
      destinos: copiarIdiomas(principal.destinos, it.destinos, novoId),
      mesmoArquivoAnterior: false,
      arquivos: [],
      quantidadeArquivos: null,
    })
  }
  return saida
}

/** (2) Divide quem precisa (só os blocos cujos idiomas mudaram) e desfaz o que deixou de fazer sentido. */
function versaoDupla(
  itens: readonly ItemGravavel[],
  ctx: ContextoDoFormulario,
  anterior: readonly ItemGravavel[] | null,
): { itens: ItemGravavel[]; dividiu: boolean } {
  const antes = anterior ? new Map(anterior.map((it) => [it.id, assinaturaDeIdiomas(it)])) : null
  let dividiu = false
  const lista: ItemGravavel[] = []
  const etapas2 = new Map<number, ItemGravavel>()
  itens.forEach((it, i) => {
    const mudou = !antes || antes.get(it.id) !== assinaturaDeIdiomas(it)
    if (it.origemExtraDe || !mudou || !precisaDividir(itemDoDominio(it), ctx.catalogo)) {
      lista.push(it)
      return
    }
    dividiu = true
    const grupo = ctx.novoId()
    lista.push({
      ...it,
      destinos: [destinoVazio(ctx.novoId(), PORTUGUES)],
      dupla: { grupo, etapa: 1 },
    })
    etapas2.set(Math.max(i, ...filhosDoBloco(itens, i)), {
      ...it,
      id: ctx.novoId(),
      idiomaOrigem: PORTUGUES,
      destinos: it.destinos.filter((d) => !!d.idioma).map((d) => ({ ...d, cotacao: null })),
      dupla: { grupo, etapa: 2 },
      mesmoArquivoAnterior: false,
      arquivos: [],
      quantidadeArquivos: null,
      paginasPrevistas: [],
    })
  })
  const divididos = etapas2.size
    ? lista.flatMap((it, i) => {
        const e2 = etapas2.get(i)
        return e2 ? [it, e2] : [it]
      })
    : lista

  const porId = new Map(divididos.map((it) => [it.id, it]))
  const corrigidos = corrigirVersaoDupla(divididos.map(itemDoDominio)).map((d) => {
    const it = porId.get(d.id) as ItemGravavel
    return it.dupla === d.dupla && it.duplaDireta === d.duplaDireta
      ? it
      : { ...it, dupla: d.dupla, duplaDireta: d.duplaDireta }
  })
  return { itens: corrigidos, dividiu }
}

/**
 * (3) Opções com "Sim": as opções 2 em diante espelham a opção 1 (`espelha` l. 517, `ESP_KEYS` l. 515), cada bloco pelo
 * seu papel (`fonteNaOpcao1`), para nenhuma etapa nem idioma se perder (T-196). Com a opção 1 em duas etapas, o bloco que
 * acabou de receber o par original também se divide; com a opção 1 inteira (vídeo, "Fazer direto"), ele fica inteiro.
 * Quando a etapa que saiu faz o par de um bloco mudar, o preço e a cotação dele eram do par antigo: são limpos.
 */
function espelharOpcoes(
  orc: OrcamentoGravavel,
  itens: ItemGravavel[],
  ctx: ContextoDoFormulario,
  anterior: readonly ItemGravavel[] | null,
): { itens: ItemGravavel[]; aviso: string | null } {
  if (!opcoesEspelhadas({ ...orc, itens })) return { itens, aviso: null }
  const { novoId } = ctx
  const perdeuEtapa = (it: ItemGravavel) => !it.dupla && !!anterior?.find((x) => x.id === it.id)?.dupla
  let mudouSemEtapa = false
  const comParNovo = new Set<string>()
  const espelhados = itens.map((it, n) => {
    const fonte = fonteNaOpcao1(itens, n)
    if (!fonte) return it
    let destinos = copiarIdiomas(fonte.destinos, it.destinos, novoId)
    if (perdeuEtapa(it) || perdeuEtapa(itens[0])) {
      const parMudou = (k: number) =>
        fonte.idiomaOrigem !== it.idiomaOrigem || destinos[k].idioma !== it.destinos[k]?.idioma
      if (destinos.some((_, k) => parMudou(k)) || fonte.palavras !== it.palavras) mudouSemEtapa = true
      comParNovo.add(it.id)
      destinos = destinos.map((d, k) => (parMudou(k) ? destinoVazio(d.id, d.idioma) : d))
    }
    return {
      ...it,
      idiomaOrigem: fonte.idiomaOrigem,
      destinos,
      palavras: fonte.palavras,
      arquivos: copiarArquivos(fonte.arquivos, it.arquivos, novoId),
      quantidadeArquivos: fonte.quantidadeArquivos,
      paginasParciais: fonte.paginasParciais,
      mesmoArquivoAnterior: false,
      // A opção espelhada não mostra a caixa de páginas previstas (`ESP_KEYS` l. 515 não as copia).
      paginasPrevistas: [],
    }
  })
  const dupla = outraEtapa(itens, itens[0])
    ? versaoDupla(espelhados, ctx, itens)
    : { itens: espelhados, dividiu: false }
  const aviso = mudouSemEtapa ? AVISO_ETAPA_REMOVIDA : dupla.dividiu ? AVISO_VERSAO_DUPLA : null
  // O "+ idioma" do bloco que perdeu a etapa segue os destinos dele: o preço e a cotação também eram do par antigo.
  const antes = new Map(itens.map((it) => [it.id, it]))
  const herdados = herdarOrigens(dupla.itens, novoId).map((it) => {
    if (!it.origemExtraDe || !comParNovo.has(it.origemExtraDe)) return it
    const mudou = (k: number) => it.destinos[k].idioma !== antes.get(it.id)?.destinos[k]?.idioma
    if (!it.destinos.some((_, k) => mudou(k))) return it
    return { ...it, destinos: it.destinos.map((d, k) => (mudou(k) ? destinoVazio(d.id, d.idioma) : d)) }
  })
  return { itens: herdados, aviso }
}

const FORMATACAO_POR_PAGINA: ReadonlySet<Formatacao> = new Set(['diagramacao', 'editoracao'])
const FORMATACAO_COM_IMAGENS: ReadonlySet<Formatacao> = new Set(['imagens_diagramadas', 'imagens_texto_corrido'])
const FORMATACAO_EM_ARQUIVOS: ReadonlySet<Formatacao> = new Set(['diagramacao', 'editoracao', 'imagens_diagramadas'])

const extrasVazios = (x: ExtrasGravaveis) =>
  !x.cdt && !x.apostila && !x.reconhecimento && !x.etiqueta && x.taxaServico === null && !x.envio

/** (4) a (7): campos que dependem do serviço e da posição do bloco. */
function limparCampos(itens: ItemGravavel[], novoId: () => string): ItemGravavel[] {
  const dominio = itens.map(itemDoDominio)
  return itens.map((original, n) => {
    let it = original
    const d = dominio[n]
    // (4) "mesmo arquivo" só onde pode
    if (it.mesmoArquivoAnterior && !podeMesmoArquivo(dominio, n)) it = { ...it, mesmoArquivoAnterior: false }
    const herda = usaArquivosDoAnterior(dominio, n)
    // (5) quantidades
    if (it.servico === 'video') {
      // Com a lista de nomes, um vídeo por nome (a duração de cada um fica na sua posição).
      const videos = it.arquivos.length
        ? Array.from({ length: it.arquivos.length }, (_, k) => it.videos[k] ?? { duracaoSeg: null })
        : it.videos
      const segundos = videos.reduce((s, v) => s + (v.duracaoSeg ?? 0), 0)
      it = {
        ...it,
        videos,
        quantidadeArquivos: videos.length ? videos.length : null,
        palavras: segundos > 0 ? palavrasEstimadas(segundos) : null,
      }
    } else if (herda || (n > 0 && it.origemExtraDe)) {
      if (it.arquivos.length || it.quantidadeArquivos !== null) it = { ...it, arquivos: [], quantidadeArquivos: null }
    } else if (it.arquivos.length && it.quantidadeArquivos !== it.arquivos.length) {
      it = { ...it, quantidadeArquivos: it.arquivos.length }
    }
    // Páginas previstas só onde a caixa aparece (T-59 R2): nada escondido pode entrar no valor.
    const semCaixaDePrevistas = herda || (n > 0 && !!it.origemExtraDe) || !itemAceitaPaginasPrevistas(it.servico)
    if (semCaixaDePrevistas && it.paginasPrevistas.length) it = { ...it, paginasPrevistas: [] }
    if (it.servico !== 'video' && it.videos.length) it = { ...it, videos: [] }
    if (it.servico !== 'interpretacao' && it.eventos.length) it = { ...it, eventos: [] }
    // (6) legenda
    const legendaPode = it.servico === 'video' || (it.servico === 'simples' && legendaPossivel(d))
    if (!legendaPode && (it.legenda || it.legendaTipo || it.minutosLegenda !== null))
      it = { ...it, legenda: false, legendaTipo: null, minutosLegenda: null }
    // (7) entrega, extras e envio só na juramentada
    if (it.servico !== 'juramentada') {
      if (it.entrega || !extrasVazios(it.extras)) it = { ...it, entrega: null, extras: { ...EXTRAS_GRAVAVEIS_VAZIOS } }
    } else if (it.extras.envio && !precisaEnvio(d)) {
      it = { ...it, extras: { ...it.extras, envio: null } }
    } else if (it.extras.envio && it.extras.envio.meio !== 'correios' && it.extras.envio.diasUteis !== null) {
      it = { ...it, extras: { ...it.extras, envio: { ...it.extras.envio, diasUteis: null } } }
    }
    // formatação só em Simples e Certificada, com os campos de quantidade da formatação escolhida
    const f = temFormatacao(it.servico) ? it.formatacao : null
    const fmt = {
      formatacao: f,
      precoFormatacao: f ? it.precoFormatacao : null,
      formatacaoConferida: f ? it.formatacaoConferida : false,
      paginas: f && FORMATACAO_POR_PAGINA.has(f) ? it.paginas : null,
      imagens: f && FORMATACAO_COM_IMAGENS.has(f) ? it.imagens : null,
      formatacaoTodosArquivos: f && FORMATACAO_EM_ARQUIVOS.has(f) ? it.formatacaoTodosArquivos : true,
      formatacaoQtdArquivos:
        f && FORMATACAO_EM_ARQUIVOS.has(f) && !it.formatacaoTodosArquivos ? it.formatacaoQtdArquivos : null,
    }
    if ((Object.keys(fmt) as (keyof typeof fmt)[]).some((k) => fmt[k] !== it[k])) it = { ...it, ...fmt }
    // serviço sem par guarda um destino só, sem idioma (só para preço e cotação)
    if (!temPar(it.servico) && (it.destinos.length !== 1 || it.destinos[0]?.idioma !== null))
      it = { ...it, destinos: [{ ...(it.destinos[0] ?? destinoVazio(novoId())), idioma: null }] }
    if (it.servico === 'apostilamento') {
      if (it.idiomaOrigem !== null) it = { ...it, idiomaOrigem: null }
      if (it.arquivos.length) it = { ...it, arquivos: [] }
    } else if (it.apostilamento) {
      it = { ...it, apostilamento: null }
    }
    return it
  })
}

/**
 * Mantém as regras que dependem do conjunto, sempre nesta ordem: (1) herança do "+ idioma" de origem;
 * (2) versão dupla (divide os blocos cujos idiomas mudaram em relação a `anterior`, ou todos sem `anterior`, com o
 * aviso de R17, e desfaz com `corrigirVersaoDupla`); (3) espelho das opções; (4) "mesmo arquivo" só onde pode;
 * (5) quantidade de arquivos = número de nomes (vídeo: de vídeos) e palavras do vídeo = estimativa; (6) legenda só
 * onde é possível; (7) entrega, extras e envio só na juramentada, formatação só em Simples e Certificada;
 * (8) o que se preenche sozinho pelos arquivos quando algo mudou (T-55: páginas da formatação e minutos a legendar);
 * (9) valores (T-56): cotação só onde o destino vai para cotação externa, taxa de serviço só com extra de cartório
 * e valor final digitado só sem opções e sem valor por arquivo.
 */
export function normalizar(
  estado: EstadoDoFormulario,
  ctx: ContextoDoFormulario,
  anterior: EstadoDoFormulario | null = null,
): ResultadoDaAcao {
  let itens = herdarOrigens(estado.orc.itens, ctx.novoId)
  const dupla = versaoDupla(itens, ctx, anterior?.orc.itens ?? null)
  itens = herdarOrigens(dupla.itens, ctx.novoId)
  const espelho = espelharOpcoes(estado.orc, itens, ctx, anterior?.orc.itens ?? null)
  itens = espelho.itens
  itens = limparCampos(itens, ctx.novoId)
  itens = completarPelosArquivos(itens, anterior?.orc.itens)
  const limpo = normalizarValores(comItens(estado, itens), ctx.catalogo)
  return resultado(limpo, espelho.aviso ?? (dupla.dividiu ? AVISO_VERSAO_DUPLA : null))
}

// ---------------------------------------------------------------------------
// O que a tela mostra em cada bloco (R14–R16, R19, R22)

/** R19 (`fmtOpts` l. 165): as 6 formatações; Certificada sem "Imagens em texto corrido". O valor atual fica. */
export function formatacoesDoServico(servico: Servico, atual: Formatacao | null = null): Formatacao[] {
  const todas: Formatacao[] = [
    'nao_aplicavel',
    'texto_corrido',
    'diagramacao',
    'editoracao',
    'imagens_diagramadas',
    'imagens_texto_corrido',
  ]
  const lista = servico === 'certificada' ? todas.filter((f) => f !== 'imagens_texto_corrido') : todas
  return atual && !lista.includes(atual) ? [...lista, atual] : lista
}

/** R15: "+ outra parte" só na resposta "Não" e nunca em Apostilamento ou Vídeo. */
export function podeAdicionarParte(orc: Pick<OrcamentoGravavel, 'mesmoServicoEPar' | 'itens'>, n: number): boolean {
  const it = orc.itens[n]
  return (
    orc.mesmoServicoEPar === false &&
    !!it &&
    !(n > 0 && it.origemExtraDe) &&
    it.servico !== 'apostilamento' &&
    it.servico !== 'video'
  )
}

/** R16: "+ idioma" embaixo de De, fora de opções, Revisão, Transcrição, Vídeo e Apostilamento. */
export function podeAdicionarOrigem(
  orc: Pick<OrcamentoGravavel, 'comOpcoes' | 'opcoesPorServico' | 'itens'>,
  n: number,
): boolean {
  const it = orc.itens[n]
  if (!it || (n > 0 && it.origemExtraDe) || opcoesAtivas(orc.comOpcoes, orc.itens, orc.opcoesPorServico)) return false
  return temPar(it.servico) && it.servico !== 'video'
}

/** R22 (`durTxt` l. 184): "Total: 3 min 0 s · ≈ 480 palavras (estimativa de 160 palavras por minuto)". */
export function textoDaDuracao(item: Pick<ItemGravavel, 'videos'>): string {
  const t = item.videos.reduce((soma, v) => soma + (v.duracaoSeg ?? 0), 0)
  if (!t) return 'Total: —'
  const palavras = palavrasEstimadas(t).toLocaleString('pt-BR')
  return `Total: ${Math.floor(t / 60)} min ${t % 60} s · ≈ ${palavras} palavras (estimativa de ${PALAVRAS_POR_MINUTO} palavras por minuto)`
}
