/**
 * Liga o formulário do orçamento ao texto do e-mail (T-112, N-18): reúne o que o modelo das saídas
 * (T-50) pede a partir do estado da tela e do cálculo (T-54), sem conta nova. Também diz quando o texto
 * não pode ser gerado (orçamento incompleto ou sem valor), com a frase em português para a tela.
 */

import type { CondicaoPagamento } from '../clientes'
import type { Calendario } from '../diasUteis'
import type { ParametrosPrazo } from '../prazo-orcamento'
import type { CalculoDoOrcamento } from './calculo'
import { type AvisoDoEmail, type ConfiguracaoDoPix, ehAVista, montarEmailDoOrcamento } from './emailOrcamento'
import { entradaDasSaidas } from './entradaDasSaidas'
import type { EstadoDoFormulario } from './formulario'
import { type CatalogoIdiomas, temOpcaoPelaMetade } from './item'
import { dadosDaPrevia, textoOrcamentoPrevio } from './previa'
import { montarModeloDasSaidas } from './saidas'
import { FALTA_OPCAO_PELA_METADE, orcamentoCompleto } from './validacao'

export interface EntradaDoEmailDoFormulario {
  estado: EstadoDoFormulario
  calculo: CalculoDoOrcamento
  catalogo: CatalogoIdiomas
  parametrosPrazo: ParametrosPrazo
  calendario: Calendario
  /** Condições de pagamento cadastradas (o modo "antecipado" decide o "à vista"). */
  condicoes: readonly Pick<CondicaoPagamento, 'codigo' | 'nome' | 'modo'>[]
  pix: ConfiguracaoDoPix
}

export type ResultadoDoEmailDoFormulario =
  | { ok: true; texto: string; avisos: AvisoDoEmail[] }
  | { ok: false; motivo: string }

export const MOTIVO_SEM_VALOR = 'Este orçamento ainda não tem valor. Preencha os valores para gerar o e-mail.'
export const MOTIVO_INCOMPLETO = 'Complete o orçamento (cliente, consultor e prazo) para gerar o e-mail.'
export const MOTIVO_NAO_MONTADO =
  'Não foi possível montar o e-mail: confira se há uma opção de valor para cada serviço.'

export const AVISO_DO_EMAIL: Record<AvisoDoEmail, string> = {
  pix_nao_configurado: 'A chave Pix da empresa não está cadastrada: o e-mail saiu sem a linha do Pix.',
  opcoes_nao_batem: MOTIVO_NAO_MONTADO,
}

/** O texto do e-mail do orçamento aberto, ou o motivo (em português) de ainda não ser possível. */
export function emailDoFormulario(e: EntradaDoEmailDoFormulario): ResultadoDoEmailDoFormulario {
  const { estado, calculo } = e
  const { orc } = estado
  if (calculo.erro || !calculo.total || calculo.valores.total <= 0) return { ok: false, motivo: MOTIVO_SEM_VALOR }
  if (calculo.faltaAoSalvar || !orcamentoCompleto(calculo.paraValidar))
    return { ok: false, motivo: calculo.faltaAoSalvar?.mensagem ?? MOTIVO_INCOMPLETO }

  if (temOpcaoPelaMetade(orc.comOpcoes, calculo.itens))
    return { ok: false, motivo: `Falta: ${FALTA_OPCAO_PELA_METADE.mensagem}` }

  const entrada = entradaDasSaidas(e)
  if (!entrada) return { ok: false, motivo: MOTIVO_SEM_VALOR }

  const condicao = e.condicoes.find((c) => c.codigo === orc.condicaoPagamento)
  const previa = textoOrcamentoPrevio(dadosDaPrevia(orc))
  const { texto, avisos } = montarEmailDoOrcamento(montarModeloDasSaidas(entrada), {
    clientePessoaFisica: calculo.paraValidar.cliente.tipo === 'pf',
    aVista: ehAVista(condicao?.modo ?? null, orc.condicaoTexto ?? condicao?.nome ?? null),
    previa,
    pix: e.pix,
  })
  if (!texto) return { ok: false, motivo: MOTIVO_NAO_MONTADO }
  return { ok: true, texto, avisos }
}
