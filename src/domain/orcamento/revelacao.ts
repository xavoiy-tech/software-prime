/**
 * Revelação progressiva do formulário (T-54, R26). docs/04 "Prazo" (último item), docs/11;
 * protótipo `updStages` l. 229–235, `blocoFalta` l. 223, `svcOk` l. 218, `itemHtml` l. 333–340.
 *
 * Serviços e blocos só com cliente; dentro de cada bloco os grupos aparecem em ordem e param no primeiro
 * obrigatório vazio (ele aparece, os seguintes não); o prazo só com os serviços completos; os valores só com
 * o prazo definido (ou só Interpretação, ou prazo manual por fornecedor). Só leitura mostra tudo.
 */

import type { EstadoDoFormulario } from './formulario'
import { blocoEspelhado, temPalavrasProprias } from './formulario'
import type { ItemGravavel } from './gravacao'
import { itemDoDominio } from './gravacao'
import {
  aplicarHeranca,
  type CatalogoIdiomas,
  cobrancaDaFormatacao,
  ehOrigemExtra,
  type ItemOrcamento,
  legendaPossivel,
  palavrasOpcionais,
  precisaEnvio,
  temFormatacao,
  temPar,
  usaArquivosDoAnterior,
  usaSoOrigem,
} from './item'
import { faltaDoItem, soInterpretacao } from './validacao'

export type GrupoDoItem =
  | 'arquivos'
  | 'idiomas'
  | 'palavras'
  | 'video'
  | 'eventos'
  | 'legenda'
  | 'formatacao'
  | 'quantidadesDaFormatacao'
  | 'quantidadeArquivos'
  | 'apostilas'
  | 'entrega'

/** Frase de espera com a palavra em destaque (`<b>` do protótipo). */
export interface FraseDeEspera {
  antes: string
  destaque: string
  depois: string
}

export interface EtapasVisiveis {
  servicos: boolean
  blocos: boolean
  prazo: boolean
  valores: boolean
  /** Com idioma de tradutor externo, o "Tipo de prazo" vem depois dos "Valores" (T-135). */
  prazoDepoisDosValores: boolean
  espera: FraseDeEspera | null
}

const frase = (antes: string, destaque: string, depois: string): FraseDeEspera => ({ antes, destaque, depois })

export const ESPERA = {
  cliente: frase('Escolha o ', 'cliente', ' para continuar.'),
  pergunta: frase('Responda à ', 'pergunta acima', ' para continuar.'),
  servico: frase('Marque o ', 'serviço', ' para continuar.'),
  completar: frase('Complete as informações do ', 'serviço', ' para definir o prazo.'),
  tipoDePrazo: frase('Escolha o ', 'tipo de prazo', ' para ver os valores.'),
  prazo: frase('Informe o ', 'prazo', ' para ver os valores.'),
} as const

const positivo = (v: number | null | undefined): boolean => typeof v === 'number' && v > 0

/** `svcOk` (l. 218): há serviço, nenhum item com falta e as páginas/imagens da formatação preenchidas. */
export function servicosCompletos(itens: readonly ItemOrcamento[], catalogo: CatalogoIdiomas): boolean {
  if (!itens.length) return false
  for (let n = 0; n < itens.length; n++) if (faltaDoItem(itens, n, catalogo)) return false
  return !itens.some((it, n) => {
    if (ehOrigemExtra(itens, n)) return false
    const c = cobrancaDaFormatacao(it)
    return (c === 'pagina' && !positivo(it.paginas)) || (c === 'imagem' && !positivo(it.imagens))
  })
}

/** R26: o que aparece e a frase de espera. `sugestaoManual` = a sugestão de prazo é manual (fornecedor). */
export function etapasVisiveis(
  estado: EstadoDoFormulario,
  itens: readonly ItemOrcamento[],
  catalogo: CatalogoIdiomas,
  { sugestaoManual = false, mostrarTudo = false }: { sugestaoManual?: boolean; mostrarTudo?: boolean } = {},
): EtapasVisiveis {
  const prazoDepoisDosValores = sugestaoManual
  if (mostrarTudo) {
    return { servicos: true, blocos: true, prazo: true, valores: true, prazoDepoisDosValores, espera: null }
  }
  const { orc } = estado
  const cliente = !!estado.clienteTexto.trim()
  const completos = cliente && servicosCompletos(itens, catalogo)
  const prazo = completos && (soInterpretacao(itens) || (!!orc.prazo && !!orc.prazoTipo) || sugestaoManual)
  let espera: FraseDeEspera | null = null
  if (!cliente) espera = ESPERA.cliente
  else if (!itens.length) espera = orc.mesmoServicoEPar === null ? ESPERA.pergunta : ESPERA.servico
  else if (!completos) espera = ESPERA.completar
  else if (!prazo) espera = orc.prazoTipo ? ESPERA.prazo : ESPERA.tipoDePrazo
  return { servicos: cliente, blocos: cliente, prazo: completos, valores: prazo, prazoDepoisDosValores, espera }
}

/** Posição visual das seções finais: Valores fica sempre em 1; o Tipo de prazo, antes (0) ou depois (2) deles. */
export const ORDEM_DOS_VALORES = 1
export function ordemDoPrazo(prazoDepoisDosValores: boolean): number {
  return prazoDepoisDosValores ? ORDEM_DOS_VALORES + 1 : ORDEM_DOS_VALORES - 1
}

/** Grupos do bloco `n`, na ordem da tela, e se cada um é obrigatório e está vazio. */
function gruposDoItem(
  gravaveis: readonly ItemGravavel[],
  itens: readonly ItemOrcamento[],
  n: number,
  catalogo: CatalogoIdiomas,
  espelhada: boolean,
): { grupo: GrupoDoItem; falta: boolean }[] {
  const it = itens[n]
  const s = it.servico
  const apo = s === 'apostilamento'
  const int = s === 'interpretacao'
  const vid = s === 'video'
  const ligado = usaArquivosDoAnterior(itens, n)
  // O bloco e os seus "+ idioma" de origem (mostrados dentro dele).
  const proprios = [n]
  for (let k = n + 1; k < itens.length && ehOrigemExtra(itens, k); k++) proprios.push(k)
  // O "+ idioma" de um bloco espelhado tem origem e palavras próprias, que contam no valor: ficam à vista (T-196).
  const copiado = espelhada && proprios.length === 1
  const grupos: { grupo: GrupoDoItem; falta: boolean }[] = []
  const g = (grupo: GrupoDoItem, falta: boolean) => grupos.push({ grupo, falta })

  if (!espelhada && !ligado && !apo && !int) g('arquivos', !vid && !it.nomesArquivos.some((x) => x.trim()))
  if (!copiado && !apo) {
    const semIdioma = proprios.some((k) => !itens[k].idiomaOrigem)
    const semDestino = !usaSoOrigem(s) && temPar(s) && (!it.destinos.length || it.destinos.some((d) => !d.idioma))
    g('idiomas', semIdioma || semDestino)
  }
  if (!espelhada && vid) {
    const videos = it.videos.length ? it.videos : [{ duracaoSeg: null }]
    g('video', videos.some((v) => !positivo(v.duracaoSeg)) || (it.legenda && !it.legendaTipo))
  }
  if (!espelhada && int) {
    const dias = it.eventos.length ? it.eventos : [{ data: null, inicio: null, fim: null }]
    g(
      'eventos',
      dias.some((e) => !e.data || !e.inicio || !e.fim),
    )
  }
  if ((!copiado || temPalavrasProprias(gravaveis, n)) && !apo && !int && !vid)
    g(
      'palavras',
      proprios.some((k) => !palavrasOpcionais(itens[k], catalogo) && !positivo(itens[k].palavras)),
    )
  if (!vid && legendaPossivel(it)) g('legenda', it.legenda && (!it.legendaTipo || !positivo(it.minutosLegenda)))
  if (temFormatacao(s)) g('formatacao', !it.formatacao)
  const cobranca = cobrancaDaFormatacao(it)
  const porImagem = it.formatacao === 'imagens_diagramadas' || it.formatacao === 'imagens_texto_corrido'
  if (cobranca || porImagem) {
    const todos = cobranca === null || it.formatacaoTodosArquivos || positivo(it.formatacaoQtdArquivos)
    g(
      'quantidadesDaFormatacao',
      !todos || (cobranca === 'pagina' && !positivo(it.paginas)) || (porImagem && !positivo(it.imagens)),
    )
  }
  const comLista = gravaveis[n]?.arquivos.some((a) => a.nome.trim()) ?? false
  if (!ligado && !espelhada && !apo && !int && !vid && !comLista)
    g('quantidadeArquivos', !positivo(it.quantidadeArquivos))
  if (apo) g('apostilas', !positivo(it.quantidadeArquivos))
  if (s === 'juramentada') g('entrega', !it.entrega || (precisaEnvio(it) && !it.extras.envio?.meio))
  return grupos
}

/**
 * R26: grupos do bloco `n` que aparecem, parando no primeiro obrigatório vazio (que aparece). Com `mostrarTudo`
 * (só leitura), todos os do serviço.
 */
export function gruposVisiveisDoItem(
  orc: EstadoDoFormulario['orc'],
  n: number,
  catalogo: CatalogoIdiomas,
  { mostrarTudo = false }: { mostrarTudo?: boolean } = {},
): GrupoDoItem[] {
  const itens = aplicarHeranca(orc.itens.map(itemDoDominio))
  if (!itens[n]) return []
  const espelhada = blocoEspelhado(orc, n)
  const grupos = gruposDoItem(orc.itens, itens, n, catalogo, espelhada)
  if (mostrarTudo) return grupos.map((x) => x.grupo)
  const k = grupos.findIndex((x) => x.falta)
  return (k < 0 ? grupos : grupos.slice(0, k + 1)).map((x) => x.grupo)
}
