// Apoio aos testes das regras do orçamento (src/domain/orcamento/*.test.ts). Não entra na tela.

import {
  type CatalogoIdiomas,
  type IdiomaInfo,
  type ItemOrcamento,
  novoItem,
  type Servico,
} from '@/domain/orcamento/item'

const linha = (nome: string, orcaInterno: boolean, contaPalavras: boolean): IdiomaInfo => ({
  nome,
  orcaInterno,
  contaPalavras,
})

/** Valores provisórios de docs/14 §4.8: PT/EN/ES/FR internos; IT e DE contam palavras; JA e ZH nada. */
export function catalogoDeTeste(ajustes: Record<string, Partial<IdiomaInfo>> = {}): CatalogoIdiomas {
  const base: Record<string, IdiomaInfo> = {
    pt: linha('Português', true, true),
    en: linha('Inglês', true, true),
    es: linha('Espanhol', true, true),
    fr: linha('Francês', true, true),
    it: linha('Italiano', false, true),
    de: linha('Alemão', false, true),
    ja: linha('Japonês', false, false),
    zh: linha('Chinês', false, false),
  }
  return new Map(Object.entries(base).map(([k, v]) => [k, { ...v, ...ajustes[k] }]))
}

let seq = 0

/** Item de teste: `de` e `para` são códigos de idioma; o resto sobrescreve. */
export function item(
  servico: Servico,
  de: string | null = null,
  para: (string | null)[] = [],
  resto: Partial<ItemOrcamento> = {},
): ItemOrcamento {
  const base = novoItem(`i${++seq}`, servico)
  return {
    ...base,
    idiomaOrigem: de,
    destinos: para.length ? para.map((idioma) => ({ ...base.destinos[0], idioma })) : base.destinos,
    ...resto,
  }
}

/** Item "completo" que passa por todas as faltas do item e dos valores (preço 100 em cada alvo). */
export function itemCompleto(servico: Servico, de: string, para: string[], resto: Partial<ItemOrcamento> = {}) {
  const it = item(servico, de, para, {
    palavras: 1000,
    quantidadeArquivos: 1,
    nomesArquivos: ['contrato.docx'],
    formatacao: servico === 'simples' || servico === 'certificada' ? 'texto_corrido' : null,
    entrega: servico === 'juramentada' ? 'digital' : null,
    ...resto,
  })
  return { ...it, destinos: it.destinos.map((d) => ({ ...d, preco: d.preco ?? 100 })) }
}
