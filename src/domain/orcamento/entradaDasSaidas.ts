/**
 * Entrada do modelo comum das saídas (T-50) a partir do formulário do orçamento e do cálculo (T-54): serve ao
 * e-mail (T-112), ao Word (T-66) e ao PDF (T-67), sem conta nova.
 */

import type { Calendario } from '../diasUteis'
import type { Centavos, Moeda } from '../dinheiro'
import type { ParametrosPrazo } from '../prazo-orcamento'
import type { CalculoDoOrcamento } from './calculo'
import type { EstadoDoFormulario } from './formulario'
import { diasLegadoDoOrcamento } from './formularioPrazo'
import type { ItemGravavel } from './gravacao'
import {
  alvosDoItem,
  type CatalogoIdiomas,
  ehOrigemExtra,
  gruposDasOpcoes,
  usaArquivosDoAnterior,
  vaiParaCotacao,
} from './item'
import {
  type ArquivoComValor,
  arquivosComValorDoResultado,
  type EntradaDoModelo,
  opcoesDaEntradaPelosBlocos,
  valoresDaEntradaPeloTotal,
} from './saidas'
import {
  itemTemValorPorArquivo,
  valorDaFormatacao,
  valorDoServicoDoPrimeiroDestino,
  valorPorArquivo,
} from './valorPorArquivo'

export interface OrigemDasSaidas {
  estado: EstadoDoFormulario
  calculo: CalculoDoOrcamento
  catalogo: CatalogoIdiomas
  parametrosPrazo: ParametrosPrazo
  /** Feriados: o orçamento antigo sem dias gravados conta os dias úteis até o prazo do cliente (R21 da T-37). */
  calendario: Calendario
}

/** Posições dos itens que viram uma linha das saídas (as mesmas de `montarModeloDasSaidas`). */
function posicoesDasLinhas(calculo: CalculoDoOrcamento): number[] {
  const itens = calculo.itens
  return itens.flatMap((it, n) => (it.dupla?.etapa === 2 || ehOrigemExtra(itens, n) ? [] : [n]))
}

/** Arquivos com o valor de cada um (T-44), por item; vazio quando o item não tem tabela por arquivo. */
function arquivosComValorDosItens(
  estado: EstadoDoFormulario,
  calculo: CalculoDoOrcamento,
  catalogo: CatalogoIdiomas,
): Array<ArquivoComValor[] | undefined> {
  const { orc } = estado
  return orc.itens.map((it: ItemGravavel, n) => {
    const dominio = calculo.itens[n]
    const sub = calculo.subtotais[n]
    if (!dominio || !sub) return undefined
    const tem = itemTemValorPorArquivo({
      valorPorArquivo: orc.valorPorArquivo,
      servico: it.servico,
      usaArquivosDoAnterior: usaArquivosDoAnterior(calculo.itens, n),
      arquivos: it.arquivos.length,
    })
    if (!tem) return undefined
    const taxas = sub.linhas.filter((l) => l.tipo === 'taxa_arquivo' && (l.destino === null || l.destino === 0))
    const taxaTotal = taxas.reduce<Centavos>((s, l) => s + l.centavos, 0)
    const primeiro = alvosDoItem(dominio)[0]?.indice ?? 0
    const resultado = valorPorArquivo({
      moeda: orc.moeda,
      arquivos: it.arquivos.map((a) => ({
        nome: a.nome,
        palavras: a.palavras,
        paginas: a.paginas,
        selecaoPaginas: a.selecaoPaginas,
      })),
      unidade: it.unidade === 'lauda' ? 'lauda' : 'palavra',
      preco: it.destinos[0]?.preco ?? null,
      taxaPorArquivo: Math.round(taxaTotal / it.arquivos.length),
      valorDoServico: valorDoServicoDoPrimeiroDestino(sub.linhas),
      valorDaFormatacao: valorDaFormatacao(sub.linhas),
      externo: vaiParaCotacao(dominio, primeiro, catalogo),
    })
    return arquivosComValorDoResultado(resultado, orc.moeda as Moeda)
  })
}

/** A entrada do modelo das saídas; nulo quando o cálculo não tem total. */
export function entradaDasSaidas(e: OrigemDasSaidas): EntradaDoModelo | null {
  const { estado, calculo, catalogo } = e
  const { orc } = estado
  if (!calculo.total) return null
  const comOpcoes = orc.comOpcoes
  const posicoes = posicoesDasLinhas(calculo)
  const total = calculo.total
  // O mesmo texto de prazo que a tela mostra (situacaoDoPrazo), também no orçamento antigo.
  const diasLegado = diasLegadoDoOrcamento(orc, e.calendario)
  const grupos = gruposDasOpcoes(orc.itens, orc.opcoesPorServico)
  const opcoesTodas = opcoesDaEntradaPelosBlocos(
    total,
    grupos.map(([n]) => ({
      tipo: orc.prazoTipo,
      prazoDias: orc.itens[n].prazoDaOpcao.dias,
      prazo: orc.itens[n].prazoDaOpcao.data,
      prazoHora: null,
      soInterpretacao: false,
      diasLegado,
    })),
  )
  // Com opções, cada linha das saídas (o serviço principal) traz a opção inteira de que ela faz parte (T-196).
  const opcoes =
    total.blocos.length > 1
      ? posicoes.map((n) => opcoesTodas[grupos.findIndex((g) => g.includes(n))]).filter((o) => !!o)
      : []
  const valores = valoresDaEntradaPeloTotal(total)
  const numero = orc.numero ?? orc.numeroLegado
  return {
    numero: numero === null ? null : String(numero),
    ...valores,
    itens: calculo.itens,
    catalogo,
    comOpcoes,
    valorPorArquivo: orc.valorPorArquivo,
    subtotais: calculo.subtotais.map((s) => s.total),
    arquivosComValor: arquivosComValorDosItens(estado, calculo, catalogo),
    linhasDosItens: calculo.subtotais.map((s) => s.linhas),
    urgente: orc.urgente,
    urgenciaPct: orc.urgenciaPct,
    opcoes,
    descontoAtivo: (orc.descontoPct ?? 0) > 0 || (orc.descontoValor ?? 0) > 0,
    prazo: {
      tipo: orc.prazoTipo,
      prazoDias: orc.prazoDias,
      prazo: orc.prazo,
      prazoHora: orc.prazoHora,
      soInterpretacao: false,
      diasLegado,
    },
    parametrosPrazo: e.parametrosPrazo,
  }
}
