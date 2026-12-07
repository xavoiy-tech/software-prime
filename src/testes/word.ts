// Apoio aos testes do Word do orçamento (conteudoWord.test.ts e src/lib/word/*.test.ts). Não entra na tela.
// Dados inventados: CNPJ fictício válido, nomes sem relação com a Prime.

import { type ConteudoDoWord, type ContextoDoWord, montarConteudoDoWord } from '@/domain/orcamento/conteudoWord'
import { type EntradaDoModelo, montarModeloDasSaidas } from '@/domain/orcamento/saidas'
import { entradaDoModelo } from './saidas'

export const CNPJ_FICTICIO = '11222333000181'

export const CONTEXTO_DO_WORD: ContextoDoWord = {
  layout: 'padrao',
  data: '2026-12-05',
  cliente: { tipo: 'pj', nome: 'Empresa Fictícia Ltda', contato: 'Carla Dias' },
  assinatura: { nome: 'Ana Souza', cargo: 'Consultora de Projetos', temImagem: false, avisos: [] },
  pix: { chave: CNPJ_FICTICIO, tipo: 'cnpj' },
  condicao: '15 dias após a emissão da nota fiscal',
  formaPagamento: 'Boleto bancário',
  previa: '',
}

/** Conteúdo do Word de um cenário (falha o teste se o conteúdo não puder ser montado). */
export function conteudoDoWord(
  entrada: Partial<EntradaDoModelo> = {},
  ctx: Partial<ContextoDoWord> = {},
): ConteudoDoWord {
  const e = entradaDoModelo(entrada)
  const r = montarConteudoDoWord(montarModeloDasSaidas(e), e, { ...CONTEXTO_DO_WORD, ...ctx })
  if (!r.ok) throw new Error(`conteúdo não montado: ${r.motivo}`)
  return r.conteudo
}
