/**
 * Parcelas combinadas no formulário do orçamento (T-83, parte B5-3; gestao/tarefas/T-83.md §12.7, P-47 a P-52).
 *
 * O consultor marca "Valores diferentes em cada parcela" e digita o valor de cada parcela menos a última (a última
 * é o que sobra, `parcelasDoOrcamento.ts`). A caixa só existe quando a condição tem parcelas, o cliente não é
 * pessoa física e o orçamento é comum. Desmarcada, nada é gravado e valem as parcelas iguais (P-48).
 *
 * Estado: `orc.parcelas` vazio = caixa desmarcada. Marcada, uma linha por parcela da condição; nas anteriores,
 * `valor: null` é "campo ainda vazio" (o salvar recusa). Só regras de tela; os cálculos estão em
 * `parcelasDoOrcamento.ts`. Cada decisão provisória está marcada com "Provisório P-xx".
 */

import type { ClienteCadastro, CondicaoPagamento } from '../clientes'
import type { Centavos } from '../dinheiro'
import { MSG_PARCELAS } from '../parcelas'
import type { EstadoDoFormulario, ResultadoDaAcao } from './formulario'
import { tipoDoCliente } from './formularioCabecalho'
import {
  avisosPorOpcao,
  MSG_PARCELAS_DO_ORCAMENTO,
  type ParcelaCombinada,
  podeCombinarParcelas,
  prazosDaCondicao,
  ultimaParcela,
} from './parcelasDoOrcamento'

/** O que a tela sabe do cadastro para decidir quem pode combinar parcelas. */
export interface CadastrosDasParcelas {
  condicoes: readonly Pick<CondicaoPagamento, 'codigo' | 'modo' | 'parcelasDias'>[]
  clientes: readonly ClienteCadastro[]
}

const resultado = (estado: EstadoDoFormulario): ResultadoDaAcao => ({ estado, aviso: null })

function comParcelas(estado: EstadoDoFormulario, parcelas: ParcelaCombinada[]): EstadoDoFormulario {
  return { ...estado, orc: { ...estado.orc, parcelas } }
}

/**
 * Provisório P-47: os prazos de cada parcela quando este orçamento pode ter parcelas combinadas (condição de nota
 * por job com 2 ou mais prazos, cliente que não é pessoa física, orçamento comum); senão `null` e a caixa não aparece.
 */
export function prazosParaCombinar(estado: EstadoDoFormulario, cad: CadastrosDasParcelas): number[] | null {
  const { orc } = estado
  const condicao = cad.condicoes.find((c) => c.codigo === orc.condicaoPagamento)
  if (!condicao) return null
  const dosPrazos = { modo: condicao.modo, parcelasDias: condicao.parcelasDias ?? null }
  const pode = podeCombinarParcelas({
    condicao: dosPrazos,
    clientePessoaFisica: tipoDoCliente(estado, cad.clientes) === 'pf',
    orcamentoInterno: !!orc.jobOriginalId,
  })
  return pode ? prazosDaCondicao(dosPrazos) : null
}

/**
 * A caixa está marcada: há parcelas combinadas e elas casam com a condição de hoje. Parcelas de outro tamanho
 * (a coordenação mudou os prazos da condição depois de gravar) não contam: a caixa aparece desmarcada.
 */
export function parcelasEstaoMarcadas(estado: EstadoDoFormulario, cad: CadastrosDasParcelas): boolean {
  const prazos = prazosParaCombinar(estado, cad)
  return prazos !== null && estado.orc.parcelas.length === prazos.length
}

/**
 * As parcelas só se leem: janela em leitura (aprovado, financeiro) ou depois de "Recebi o documento final". Esse
 * "Salvar" grava por `receber_documento_final`, que não leva parcelas; deixar editar perderia o que foi digitado
 * sem aviso. As parcelas já gravadas continuam valendo e a última absorve o valor novo (T-83 B5, revisão do #166).
 */
export function parcelasSoParaLer(estado: EstadoDoFormulario, somenteLeitura: boolean): boolean {
  return somenteLeitura || estado.documentoFinal !== null
}

export const FRASE_PARCELAS_NO_JOB = 'As parcelas se ajustam no Financeiro do job.'

/** Marcar cria uma linha por parcela, todas sem valor; desmarcar apaga os valores digitados (P-48). */
export function marcarParcelasCombinadas(
  estado: EstadoDoFormulario,
  marcar: boolean,
  cad: CadastrosDasParcelas,
): ResultadoDaAcao {
  const prazos = prazosParaCombinar(estado, cad)
  if (!marcar || prazos === null) return resultado(estado.orc.parcelas.length === 0 ? estado : comParcelas(estado, []))
  if (parcelasEstaoMarcadas(estado, cad)) return resultado(estado)
  return resultado(
    comParcelas(
      estado,
      prazos.map((_, i) => ({ numero: i + 1, valor: null })),
    ),
  )
}

/** O valor de uma parcela que não é a última (centavos; nulo = campo vazio). */
export function mudarParcelaCombinada(
  estado: EstadoDoFormulario,
  numero: number,
  valor: Centavos | null,
): ResultadoDaAcao {
  const { parcelas } = estado.orc
  const ultima = parcelas.length
  if (numero < 1 || numero >= ultima) return resultado(estado)
  if (parcelas[numero - 1]?.valor === valor) return resultado(estado)
  return resultado(
    comParcelas(
      estado,
      parcelas.map((p) => (p.numero === numero ? { ...p, valor } : p)),
    ),
  )
}

/**
 * Provisório P-52: as parcelas que o salvar envia. Caixa marcada e casando com a condição: as digitadas. Caso
 * contrário (bloco escondido, pessoa física, condição de outro tamanho), lista **vazia**: nunca se reenvia
 * parcela de um bloco que o consultor não vê (o banco recusaria o orçamento inteiro).
 */
export function parcelasParaSalvar(estado: EstadoDoFormulario, cad: CadastrosDasParcelas): ParcelaCombinada[] {
  return parcelasEstaoMarcadas(estado, cad) ? estado.orc.parcelas.map((p) => ({ ...p })) : []
}

/** O estado com as parcelas do salvar (o estado gravado passa a ser o que foi enviado). */
export function comParcelasParaSalvar(estado: EstadoDoFormulario, cad: CadastrosDasParcelas): EstadoDoFormulario {
  const enviar = parcelasParaSalvar(estado, cad)
  const atuais = estado.orc.parcelas
  const iguais = enviar.length === atuais.length && enviar.every((p, i) => p.valor === atuais[i].valor)
  return iguais ? estado : comParcelas(estado, enviar)
}

/**
 * Provisório P-48: frase de quem bloqueia o "Salvar" (valor vazio ou zero em alguma parcela que não é a última);
 * `null` quando as parcelas estão completas ou a caixa está desmarcada.
 */
export function faltaDasParcelas(parcelas: readonly ParcelaCombinada[]): string | null {
  const anteriores = [...parcelas].sort((a, b) => a.numero - b.numero).slice(0, -1)
  if (anteriores.some((p) => p.valor === null)) return MSG_PARCELAS_DO_ORCAMENTO.valorDasAnteriores
  if (anteriores.some((p) => p.valor !== null && p.valor <= 0)) return MSG_PARCELAS.maiorQueZero
  return null
}

/** Uma opção (ou o total único) com o que sobra para a última parcela, ou `null` se as parcelas não deixam sobra. */
export interface UltimaDaOpcao {
  rotulo: string
  total: Centavos
  valor: Centavos | null
}

/** O que a última linha da tabelinha mostra, e os avisos de soma (só avisam; quem bloqueia é o Aprovar, P-49). */
export interface ResumoDaUltimaParcela {
  opcoes: UltimaDaOpcao[]
  avisos: string[]
}

/**
 * Provisório P-49: o valor da última parcela em cada total possível (sem opções, o total; com opções, o de cada
 * uma) em cálculo vivo, e os avisos "Na Opção 2 a soma das parcelas passa do valor." (sem opções, a frase da
 * soma). Parcelas incompletas (campo vazio ou zero) não têm sobra para mostrar nem aviso.
 */
export function resumoDaUltimaParcela(
  parcelas: readonly ParcelaCombinada[],
  totais: readonly { rotulo: string; total: Centavos }[],
  comOpcoes: boolean,
): ResumoDaUltimaParcela {
  if (parcelas.length === 0 || faltaDasParcelas(parcelas) !== null) return { opcoes: [], avisos: [] }
  const opcoes = totais.map(({ rotulo, total }) => {
    const r = ultimaParcela(parcelas, total)
    return { rotulo, total, valor: r.ok ? r.valor : null }
  })
  if (comOpcoes) return { opcoes, avisos: avisosPorOpcao(parcelas, totais) }
  const r = ultimaParcela(parcelas, totais[0]?.total ?? 0)
  return { opcoes, avisos: !r.ok && r.motivo === 'semSobra' ? [r.mensagem] : [] }
}
