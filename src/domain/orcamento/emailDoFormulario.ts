/**
 * Liga o formulário do orçamento ao texto do e-mail (T-112, N-18): reúne o que o modelo das saídas
 * (T-50) pede a partir do estado da tela e do cálculo (T-54), sem conta nova. Também diz quando o texto
 * não pode ser gerado (orçamento incompleto ou sem valor), com a frase em português para a tela.
 */

import type { CondicaoPagamento } from '../clientes'
import type { Centavos, Moeda } from '../dinheiro'
import type { ParametrosPrazo } from '../prazo-orcamento'
import type { CalculoDoOrcamento } from './calculo'
import { type AvisoDoEmail, type ConfiguracaoDoPix, ehAVista, montarEmailDoOrcamento } from './emailOrcamento'
import type { EstadoDoFormulario } from './formulario'
import type { ItemGravavel } from './gravacao'
import { alvosDoItem, type CatalogoIdiomas, ehOrigemExtra, usaArquivosDoAnterior, vaiParaCotacao } from './item'
import { textoOrcamentoPrevio } from './previa'
import {
  type ArquivoComValor,
  arquivosComValorDoResultado,
  type EntradaDoModelo,
  montarModeloDasSaidas,
  opcoesDaEntradaPelosBlocos,
  valoresDaEntradaPeloTotal,
} from './saidas'
import { orcamentoCompleto } from './validacao'
import {
  itemTemValorPorArquivo,
  valorDaFormatacao,
  valorDoServicoDoPrimeiroDestino,
  valorPorArquivo,
} from './valorPorArquivo'

export interface EntradaDoEmailDoFormulario {
  estado: EstadoDoFormulario
  calculo: CalculoDoOrcamento
  catalogo: CatalogoIdiomas
  parametrosPrazo: ParametrosPrazo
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

/** Posições dos itens que viram uma linha do e-mail (as mesmas de `montarModeloDasSaidas`). */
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

function entradaDoModelo(e: EntradaDoEmailDoFormulario): EntradaDoModelo | null {
  const { estado, calculo, catalogo } = e
  const { orc } = estado
  if (!calculo.total) return null
  const comOpcoes = orc.comOpcoes
  const posicoes = posicoesDasLinhas(calculo)
  const total = calculo.total
  const opcoesTodas = opcoesDaEntradaPelosBlocos(
    total,
    orc.itens.map((it) => ({
      tipo: orc.prazoTipo,
      prazoDias: it.prazoDaOpcao.dias,
      prazo: it.prazoDaOpcao.data,
      prazoHora: null,
      soInterpretacao: false,
    })),
  )
  // Com opções, cada item é uma opção; o e-mail traz uma por linha (a do serviço principal).
  const opcoes = total.blocos.length > 1 ? posicoes.map((n) => opcoesTodas[n]).filter((o) => !!o) : []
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
    },
    parametrosPrazo: e.parametrosPrazo,
  }
}

/** O texto do e-mail do orçamento aberto, ou o motivo (em português) de ainda não ser possível. */
export function emailDoFormulario(e: EntradaDoEmailDoFormulario): ResultadoDoEmailDoFormulario {
  const { estado, calculo } = e
  const { orc } = estado
  if (calculo.erro || !calculo.total || calculo.valores.total <= 0) return { ok: false, motivo: MOTIVO_SEM_VALOR }
  if (calculo.faltaAoSalvar || !orcamentoCompleto(calculo.paraValidar))
    return { ok: false, motivo: calculo.faltaAoSalvar?.mensagem ?? MOTIVO_INCOMPLETO }

  const entrada = entradaDoModelo(e)
  if (!entrada) return { ok: false, motivo: MOTIVO_SEM_VALOR }

  const condicao = e.condicoes.find((c) => c.codigo === orc.condicaoPagamento)
  const previa = orc.previa
    ? textoOrcamentoPrevio({
        paginasPrevistas: orc.itens.reduce(
          (s, it) => s + it.paginasPrevistas.reduce((x, p) => x + (p.paginas ?? 0), 0),
          0,
        ),
        descricoes: orc.itens.flatMap((it) => it.paginasPrevistas.map((p) => p.descricao)),
      })
    : ''
  const { texto, avisos } = montarEmailDoOrcamento(montarModeloDasSaidas(entrada), {
    clientePessoaFisica: calculo.paraValidar.cliente.tipo === 'pf',
    aVista: ehAVista(condicao?.modo ?? null, orc.condicaoTexto ?? condicao?.nome ?? null),
    previa,
    pix: e.pix,
  })
  if (!texto) return { ok: false, motivo: MOTIVO_NAO_MONTADO }
  return { ok: true, texto, avisos }
}
