// Apoio aos testes das saídas do orçamento (saidas.test.ts e emailOrcamento.test.ts). Não entra na tela.

import type { EntradaDoModelo } from '@/domain/orcamento/saidas'
import type { ParametrosPrazo } from '@/domain/prazo-orcamento'
import { catalogoDeTeste } from './orcamento'

/** Padrões de docs/14 §4.13 (só no teste: em produção vêm de configuracao_empresa). */
export const PARAMETROS_DE_PRAZO: ParametrosPrazo = {
  laudasPorDia: 20,
  paginasPorDia: 30,
  minutosPorDia: 5,
  folgaPrazoClienteDu: 1,
  horaPadrao: '18:00',
}

/** Entrada com um item só e valores simples; cada teste sobrescreve o que importa. */
export function entradaDoModelo(resto: Partial<EntradaDoModelo> = {}): EntradaDoModelo {
  const itens = resto.itens ?? []
  const subtotais = resto.subtotais ?? itens.map(() => 10000)
  const soma = subtotais.reduce((a, b) => a + b, 0)
  return {
    numero: '123',
    moeda: 'BRL',
    itens,
    catalogo: catalogoDeTeste(),
    comOpcoes: false,
    valorPorArquivo: false,
    subtotais,
    arquivosComValor: [],
    urgente: false,
    urgenciaPct: null,
    bruto: soma,
    total: soma,
    totalManual: false,
    desconto: 0,
    opcoes: [],
    descontoAtivo: false,
    prazo: { tipo: 'ideal', prazoDias: 2, prazo: null, prazoHora: null, soInterpretacao: false },
    parametrosPrazo: PARAMETROS_DE_PRAZO,
    ...resto,
  }
}
