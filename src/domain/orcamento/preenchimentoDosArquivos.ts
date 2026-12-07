/**
 * Preenchimento automático a partir dos arquivos do bloco (T-55, R13 e R18).
 * Protótipo: `lerArqs` l. 1374 (páginas da formatação), `legMinDe` l. 180 e `durAV` l. 179 (minutos a legendar).
 *
 * `completarPelosArquivos` roda no fim de `normalizar`, que já recebe o estado anterior: é o único jeito de saber
 * que algo mudou (a leitura, a formatação, a lista, a legenda), e assim o campo apagado à mão para digitar outro
 * valor não é preenchido de volta.
 */

import { paginasConsideradas, tipoDeArquivo } from '../arquivos'
import type { ItemGravavel } from './gravacao'
import { cobrancaDaFormatacao } from './item'

/** Soma da duração, em segundos, dos arquivos de áudio e vídeo da lista (`durAV`). */
export function segundosDeAudioVideo(item: Pick<ItemGravavel, 'arquivos'>): number {
  return item.arquivos.reduce(
    (soma, a) => (tipoDeArquivo(a.nome).audioOuVideo ? soma + Math.max(0, a.duracaoSegundos ?? 0) : soma),
    0,
  )
}

/** Duração em minutos com 2 casas, arredondando como `legMinDe` (125 s = 2,08). */
export function minutosDaDuracao(segundos: number): number {
  return Math.round((segundos / 60) * 100) / 100
}

const nomesDaLista = (item: Pick<ItemGravavel, 'arquivos'>) => item.arquivos.map((a) => a.nome)

const consideradas = (item: Pick<ItemGravavel, 'arquivos'>) => paginasConsideradas(item.arquivos, nomesDaLista(item))

/** R13: Diagramação/Editoração com páginas vazias ou 0 recebem as páginas consideradas, quando algo mudou. */
function completarPaginas(item: ItemGravavel, antes: ItemGravavel): ItemGravavel {
  if (item.origemExtraDe || cobrancaDaFormatacao(item) !== 'pagina') return item
  if (item.paginas !== null && item.paginas > 0) return item
  const total = consideradas(item)
  if (total <= 0) return item
  const mudou =
    item.formatacao !== antes.formatacao ||
    nomesDaLista(item).join('\n') !== nomesDaLista(antes).join('\n') ||
    total !== consideradas(antes)
  return mudou ? { ...item, paginas: total } : item
}

/**
 * R18: "Minutos a legendar" (Simples com arquivo de áudio/vídeo e "Com legendagem") vem da duração dos arquivos.
 * Vazio, recebe a duração quando a legenda acabou de ser ligada ou a duração mudou; igual à duração antiga,
 * acompanha a nova; outro valor digitado fica. Sem duração, o valor que era igual à antiga é limpo.
 */
function completarMinutos(item: ItemGravavel, antes: ItemGravavel): ItemGravavel {
  if (item.servico !== 'simples') return item
  const segundos = segundosDeAudioVideo(item)
  const segundosAntes = segundosDeAudioVideo(antes)
  const atual = item.minutosLegenda
  const igualAAntiga = atual !== null && segundosAntes > 0 && atual === minutosDaDuracao(segundosAntes)
  if (segundos <= 0) return igualAAntiga ? { ...item, minutosLegenda: null } : item
  if (!item.legenda) return item
  const minutos = minutosDaDuracao(segundos)
  if (atual === null) {
    const ligouAgora = !antes.legenda
    return ligouAgora || segundos !== segundosAntes ? { ...item, minutosLegenda: minutos } : item
  }
  return igualAAntiga && segundos !== segundosAntes ? { ...item, minutosLegenda: minutos } : item
}

/**
 * Completa os campos que se preenchem sozinhos pelos arquivos (R13 e R18). `anteriores` = itens antes da ação
 * (casados pelo id); sem o anterior de um item, nada é preenchido nele.
 */
export function completarPelosArquivos(
  itens: readonly ItemGravavel[],
  anteriores: readonly ItemGravavel[] | null | undefined,
): ItemGravavel[] {
  if (!anteriores) return [...itens]
  const porId = new Map(anteriores.map((x) => [x.id, x]))
  return itens.map((item) => {
    const antes = porId.get(item.id)
    if (!antes) return item
    return completarMinutos(completarPaginas(item, antes), antes)
  })
}
