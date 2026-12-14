// Apoio aos testes das regras do orçamento (src/domain/orcamento/*.test.ts). Não entra na tela.

import {
  type CatalogoIdiomas,
  type IdiomaInfo,
  type ItemOrcamento,
  novoItem,
  type Servico,
} from '@/domain/orcamento/item'
import type { ContextoDoOrcamento, OrcamentoParaValidar, ValoresCalculados } from '@/domain/orcamento/validacao'

const linha = (nome: string, orcaInterno: boolean, contaPalavras: boolean): IdiomaInfo => ({
  nome,
  orcaInterno,
  contaPalavras,
})

/**
 * Valores provisórios de docs/14 §4.8: PT/EN/ES/FR internos; IT e DE contam palavras; JA e ZH nada. IT e DE são de
 * valor fechado e o francês é caso a caso nos pares sem português (T-167).
 */
export function catalogoDeTeste(ajustes: Record<string, Partial<IdiomaInfo>> = {}): CatalogoIdiomas {
  const base: Record<string, IdiomaInfo> = {
    pt: linha('Português', true, true),
    en: linha('Inglês', true, true),
    es: linha('Espanhol', true, true),
    fr: { ...linha('Francês', true, true), casoACasoSemPt: true },
    it: { ...linha('Italiano', false, true), valorFechado: true },
    de: { ...linha('Alemão', false, true), valorFechado: true },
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

/** Item que passa por todas as faltas do item e dos valores (preço 100 em cada alvo sem preço). */
export function itemCompleto(
  servico: Servico,
  de: string | null,
  para: string[],
  resto: Partial<ItemOrcamento> = {},
): ItemOrcamento {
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

/** Orçamento sem faltas (com os itens dados): cliente PJ com solicitante, prazo e condição. */
export function orcamento(itens: ItemOrcamento[], resto: Partial<OrcamentoParaValidar> = {}): OrcamentoParaValidar {
  return {
    cliente: { id: 'c1', nome: 'Acme Ltda', tipo: 'pj' },
    solicitante: 'Ana',
    consultorId: 'p1',
    itens,
    comOpcoes: false,
    prazo: { tipo: 'ideal', data: '2026-12-10', dataCliente: '2026-12-11' },
    condicaoPagamento: '50% na aprovação',
    formaPagamento: 'Pix',
    valorPorArquivo: false,
    totalManual: null,
    enviadoEm: null,
    arquivadoEm: null,
    temJob: false,
    ...resto,
  }
}

type AjusteDeValores = Partial<ValoresCalculados> & { subtotais?: number[] }

/** Valores fixos no lugar da T-43/T-44: subtotal 10000 por item; cotação ao cliente = valor do fornecedor. */
export function valoresFixos(orc: OrcamentoParaValidar, ajuste: AjusteDeValores = {}): ValoresCalculados {
  const { subtotais = orc.itens.map(() => 10000), ...resto } = ajuste
  const total = subtotais.reduce((a, b) => a + b, 0)
  return {
    subtotalDoItem: (i) => subtotais[i] ?? 0,
    valorAoClienteDaCotacao: (i, k) => orc.itens[i]?.destinos[k]?.cotacao?.fornecedorValor ?? null,
    total,
    totalCalculado: total,
    ...resto,
  }
}

export const PADROES_CARTORIO = { apostila: 4500, reconhecimento: 1200 }

export function contexto(orc: OrcamentoParaValidar, ajuste: AjusteDeValores = {}): ContextoDoOrcamento {
  return { catalogo: catalogoDeTeste(), padroesCartorio: PADROES_CARTORIO, valores: valoresFixos(orc, ajuste) }
}
