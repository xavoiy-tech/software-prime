/**
 * Resumo do orçamento para a lista (T-36, R36). Protótipo `derivar` l. 349–351 e `vOrc` l. 690.
 *
 * Igual ao protótipo (pergunta ao desenvolvedor 2 da T-36): as palavras e os arquivos somam
 * todos os itens (a versão dupla e o "mesmo arquivo" contam duas vezes) e o item "+ idioma"
 * repete o nome do serviço.
 */

import {
  type CatalogoIdiomas,
  type ItemOrcamento,
  idiomasDeDestino,
  NOME_CURTO_DO_SERVICO,
  NOME_DA_FORMATACAO,
  nomeDoIdioma,
  opcoesAtivas,
  rotuloDoServico,
  usaSoOrigem,
} from './item'

export interface ResumoDoOrcamento {
  servico: string
  /** Idiomas de origem sem repetição, unidos por "/". */
  de: string
  /** Idiomas de destino sem repetição, unidos por "/". */
  para: string
  palavras: number | null
  arquivos: number | null
  formatacao: string
  /** Entrega da primeira juramentada ("Físico+Apostilamento"); nula sem juramentada. */
  entrega: string | null
}

const unicos = (lista: (string | null)[]): string[] => [...new Set(lista.filter((x): x is string => !!x))]

const soma = (lista: (number | null)[]): number | null => {
  const v = lista.filter((x): x is number => x !== null)
  return v.length ? v.reduce((a, b) => a + b, 0) : null
}

function rotuloNoResumo(it: ItemOrcamento): string {
  const base =
    it.dupla?.etapa === 1 ? `Versão dupla ${NOME_CURTO_DO_SERVICO[it.servico]} (via português)` : rotuloDoServico(it)
  return it.legenda ? `${base} com legendagem` : base
}

function textoDaEntrega(it: ItemOrcamento): string | null {
  const x = it.extras
  const partes = [
    it.entrega === 'digital' ? 'Digital' : it.entrega === 'fisico' ? 'Físico' : null,
    x.cdt ? 'CDT' : null,
    x.apostila ? 'Apostilamento' : null,
    x.reconhecimento ? 'Reconhecimento de firma' : null,
    x.etiqueta ? 'Etiqueta' : null,
  ].filter((p): p is string => !!p)
  return partes.length ? partes.join('+') : null
}

/** R36: resumo de uma linha da lista de orçamentos. */
export function resumoDoOrcamento(
  itens: readonly ItemOrcamento[],
  comOpcoes: boolean,
  catalogo: CatalogoIdiomas,
): ResumoDoOrcamento {
  const nome = (c: string) => nomeDoIdioma(catalogo, c)
  const servico = itens
    .filter((it) => it.dupla?.etapa !== 2)
    .map(rotuloNoResumo)
    .join(opcoesAtivas(comOpcoes, itens) ? ' ou ' : ' + ')
  const de = unicos(itens.map((it) => it.idiomaOrigem)).map(nome)
  const destinos = unicos(itens.filter((it) => !usaSoOrigem(it.servico)).flatMap(idiomasDeDestino))
  // Só Revisão/Transcrição: o "para" é o próprio idioma (o protótipo guarda para = de).
  const para = destinos.length
    ? destinos
    : unicos(itens.filter((it) => usaSoOrigem(it.servico)).map((it) => it.idiomaOrigem))
  const formatacao = itens.map((it) => it.formatacao).find((f) => !!f && f !== 'nao_aplicavel')
  const juramentada = itens.find((it) => it.servico === 'juramentada')
  return {
    servico,
    de: de.join('/'),
    para: para.map(nome).join('/'),
    palavras: soma(itens.map((it) => it.palavras)),
    arquivos: soma(itens.map((it) => it.quantidadeArquivos)),
    formatacao: NOME_DA_FORMATACAO[formatacao ?? 'nao_aplicavel'],
    entrega: juramentada ? textoDaEntrega(juramentada) : null,
  }
}
