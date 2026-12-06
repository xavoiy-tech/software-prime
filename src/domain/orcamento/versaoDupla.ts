/**
 * Versão dupla (T-36, R12–R15): par sem português e sem tradutor direto passa pelo português
 * em duas etapas. docs/04 "Idiomas e cotação"; contradição #5 (docs/12 §3); protótipo
 * `splitDupla` l. 158, `fixDupla` l. 159, `semDupla` l. 1744.
 *
 * Todas as funções devolvem lista nova; a entrada não é alterada.
 */

import {
  type CatalogoIdiomas,
  DESTINO_VAZIO,
  type DestinoItem,
  type ItemOrcamento,
  idiomaInterno,
  idiomasDeDestino,
  PORTUGUES,
  temTipoDeTraducao,
} from './item'

/**
 * O item deve virar versão dupla (R12): Simples/Juramentada/Certificada, fora de etapa e sem
 * "fazer direto", origem não português, destinos sem português, e algum idioma do par fora do
 * orçamento interno (provisório: pares só entre idiomas internos vão direto, pergunta 16 da T-32).
 */
export function precisaDividir(item: ItemOrcamento, catalogo: CatalogoIdiomas): boolean {
  if (item.dupla || item.duplaDireta || !temTipoDeTraducao(item.servico)) return false
  const de = item.idiomaOrigem
  const paras = idiomasDeDestino(item)
  if (!de || de === PORTUGUES || !paras.length || paras.includes(PORTUGUES)) return false
  return !(idiomaInterno(catalogo, de) && paras.every((p) => idiomaInterno(catalogo, p)))
}

/**
 * R12: divide os itens que precisam em etapa 1 (origem → português, sem preços e sem cotação)
 * e etapa 2 (português → destinos, mesmos arquivos, sem cotação, sem nomes de arquivo), no
 * mesmo grupo. `novoId` vem da tela (ex.: `crypto.randomUUID`), nunca aleatório aqui (R15).
 * A etapa 2 ganha um id novo (`novoId`) e herda os arquivos pelo grupo.
 */
export function dividirVersaoDupla(
  itens: readonly ItemOrcamento[],
  catalogo: CatalogoIdiomas,
  novoId: () => string,
): { itens: ItemOrcamento[]; mudou: boolean } {
  let mudou = false
  const saida = itens.flatMap((it): ItemOrcamento[] => {
    if (!precisaDividir(it, catalogo)) return [it]
    mudou = true
    const grupo = novoId()
    const etapa1: ItemOrcamento = {
      ...it,
      destinos: [{ ...DESTINO_VAZIO, idioma: PORTUGUES }],
      dupla: { grupo, etapa: 1 },
    }
    const etapa2: ItemOrcamento = {
      ...it,
      id: novoId(),
      idiomaOrigem: PORTUGUES,
      destinos: it.destinos.filter((d) => !!d.idioma).map((d) => ({ ...d, cotacao: null })),
      dupla: { grupo, etapa: 2 },
      mesmoArquivoAnterior: false,
      nomesArquivos: [],
    }
    return [etapa1, etapa2]
  })
  return { itens: saida, mudou }
}

/**
 * R13: desfaz grupos que deixaram de fazer sentido.
 * - Etapa 1 com destino diferente de português: desfaz o grupo e remove a etapa 2.
 * - Etapa 2 cujos destinos (preenchidos) viraram todos português: remove a etapa 2.
 * - Grupo com um item só: o item vira "direto" (não divide de novo).
 */
export function corrigirVersaoDupla(itens: readonly ItemOrcamento[]): ItemOrcamento[] {
  const lista = itens.map((it) => ({ ...it }))
  const remover = new Set<number>()

  lista.forEach((it, i) => {
    if (it.dupla?.etapa !== 1 || !idiomasDeDestino(it).some((p) => p !== PORTUGUES)) return
    const grupo = it.dupla.grupo
    const par = lista.findIndex((x, j) => j !== i && x.dupla?.grupo === grupo)
    if (par >= 0) remover.add(par)
    lista[i] = { ...it, dupla: null, duplaDireta: false }
  })

  lista.forEach((it, i) => {
    if (it.dupla?.etapa !== 2 || remover.has(i)) return
    const paras = idiomasDeDestino(it)
    if (!paras.length || !paras.every((p) => p === PORTUGUES)) return
    const grupo = it.dupla.grupo
    const a = lista.findIndex((x, j) => j !== i && x.dupla?.grupo === grupo)
    if (a < 0) return
    remover.add(i)
    lista[a] = { ...lista[a], dupla: null, duplaDireta: false }
  })

  const restantes = lista.filter((_, i) => !remover.has(i))
  const porGrupo = new Map<string, number>()
  for (const it of restantes) if (it.dupla) porGrupo.set(it.dupla.grupo, (porGrupo.get(it.dupla.grupo) ?? 0) + 1)
  return restantes.map((it) =>
    it.dupla && (porGrupo.get(it.dupla.grupo) ?? 0) < 2 ? { ...it, dupla: null, duplaDireta: true } : it,
  )
}

/**
 * R14 ("Fazer direto"): leva os destinos da etapa 2 (com preços e cotações) para a etapa 1,
 * marca "direto" e remove a etapa 2. Cotação que só a etapa 1 tinha para o mesmo idioma
 * é mantida. Só vale para a etapa 1 (onde fica o botão); fora dela, ou sem o par do grupo,
 * devolve a lista como está.
 */
export function fazerDireto(itens: readonly ItemOrcamento[], indice: number): ItemOrcamento[] {
  const a = itens[indice]
  if (a?.dupla?.etapa !== 1) return [...itens]
  const grupo = a.dupla.grupo
  const b = itens.findIndex((x, j) => j !== indice && x.dupla?.grupo === grupo)
  if (b < 0) return [...itens]
  const destinos: DestinoItem[] = itens[b].destinos.map((d) => ({
    ...d,
    cotacao: d.cotacao ?? a.destinos.find((x) => x.idioma === d.idioma)?.cotacao ?? null,
  }))
  const direto: ItemOrcamento = { ...a, destinos, dupla: null, duplaDireta: true }
  return itens.flatMap((it, j) => (j === b ? [] : j === indice ? [direto] : [it]))
}
