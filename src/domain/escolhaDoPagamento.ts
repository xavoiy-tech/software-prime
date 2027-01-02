/**
 * O que está escolhido na janela "Pagamento a <fornecedor>" (T-198, revisão do PR 259). Funções puras, sem banco e sem tela.
 *
 * O pagamento pode ter sido gravado sem a resposta chegar (internet caiu), ou outra pessoa pode tê-lo registrado antes. Por
 * isso, quando a releitura traz valores diferentes dos que a pessoa viu, nada do que ela escolheu continua valendo: o valor
 * digitado e as marcações somem e a janela pede para conferir. Sem isto, repetir o clique pagaria de novo.
 */

import type { ItemAdiantado } from './contasAPagar'
import { type GrupoParaPagar, type OrigemDoJob, servicoComValorAberto, soOsServicos } from './contasAPagarDosJobs'
import { formatarDecimalBR } from './dinheiro'

export const MSG_CONFIRA_O_PAGAMENTO =
  'Os valores mudaram. Confira em "Pagos" se este pagamento já foi registrado antes de dar baixa.'

export interface EscolhaDoPagamento {
  /** Serviços, valores e adiantados que a pessoa viu. */
  vistos: string
  /** Só se paga o que for marcado. Uma vez assim, continua: o serviço que sobrar na lista não vira o escolhido sozinho. */
  marcaServicos: boolean
  marcados: ReadonlySet<string>
  /** Nulo = ninguém mexeu: vale o que falta pagar. */
  valorDigitado: string | null
  /** Os valores mudaram com a janela aberta: o aviso fica na tela e o valor não vem preenchido. */
  conferir: boolean
}

/** Serviços, valores e adiantados do grupo num texto só (a ordem da lista não conta). */
function valoresDoGrupo(grupo: GrupoParaPagar): string {
  return grupo.itens
    .map((i) => `${i.chave}=${i.valor.centavos}/${i.adiantado ?? 0}`)
    .sort()
    .join(';')
}

/** A janela acabou de abrir. No adiantado com mais de um serviço, nenhum vem marcado. */
export function escolhaInicial(grupo: GrupoParaPagar): EscolhaDoPagamento {
  return {
    vistos: valoresDoGrupo(grupo),
    marcaServicos: grupo.vencimento === null && grupo.itens.length > 1,
    marcados: new Set(),
    valorDigitado: null,
    conferir: false,
  }
}

/** Depois de cada releitura: a mesma escolha se nada mudou; senão, a escolha limpa, com o aviso para conferir. */
export function escolhaDepoisDaLeitura(escolha: EscolhaDoPagamento, grupo: GrupoParaPagar): EscolhaDoPagamento {
  const vistos = valoresDoGrupo(grupo)
  if (vistos === escolha.vistos) return escolha
  return {
    vistos,
    marcaServicos: grupo.vencimento === null,
    marcados: new Set(),
    valorDigitado: null,
    conferir: true,
  }
}

export function marcarServico(escolha: EscolhaDoPagamento, chave: string, marcado: boolean): EscolhaDoPagamento {
  const marcados = new Set(escolha.marcados)
  if (marcado) marcados.add(chave)
  else marcados.delete(chave)
  return { ...escolha, marcados, valorDigitado: null }
}

/** O que o "Dar baixa" paga com esta escolha e, com um só serviço adiantado, o campo "Valor pago agora". */
export function pagamentoEscolhido(
  escolha: EscolhaDoPagamento,
  grupo: GrupoParaPagar,
): { aPagar: GrupoParaPagar; comValorAberto: ItemAdiantado<OrigemDoJob> | null; textoDoValor: string } {
  const aPagar = grupo.vencimento === null && escolha.marcaServicos ? soOsServicos(grupo, escolha.marcados) : grupo
  const comValorAberto = servicoComValorAberto(aPagar)
  const sugerido = comValorAberto && !escolha.conferir ? formatarDecimalBR(comValorAberto.valor.centavos, 2) : ''
  return { aPagar, comValorAberto, textoDoValor: escolha.valorDigitado ?? sugerido }
}
