/**
 * Cálculo do orçamento na tela (T-54, R33): junta as regras já escritas (T-36, T-43, T-44) sobre o estado do
 * formulário. Subtotais de cada item, total com urgência, mínimo, desconto, B.V., total digitado e opções;
 * o total de cada opção (gravado em `orcamento_opcoes.total_sistema`); o status e a primeira falta ao salvar.
 *
 * O total digitado nunca vai para `total_sistema` (só para `total_manual`), como o `totalSist` do protótipo
 * (`sync0` l. 996): a lista da T-53 lê o total gravado para o status.
 *
 * Nunca lança erro: se alguma conta recusar o estado (valor fora do limite, moeda trocada), devolve `erro` e
 * valores zerados, e a tela mostra a frase sem cair.
 */

import type { ClienteCadastro } from '../clientes'
import type { Centavos } from '../dinheiro'
import { valorAoCliente } from './cotacao'
import type { EstadoDoFormulario } from './formulario'
import { complementoDoItem, type ItemGravavel, itemDoDominio, paraValidar } from './gravacao'
import {
  aplicarHeranca,
  type CatalogoIdiomas,
  destinoDoAlvo,
  gruposDasOpcoes,
  type ItemOrcamento,
  valorDaEquipe,
} from './item'
import { type TotalDoOrcamento, totalDoOrcamento } from './opcoes'
import { type StatusCalculado, statusDoOrcamento } from './status'
import { type ComplementoDeValor, type SubtotalDoItem, subtotaisDosItens } from './subtotais'
import { type DescontoOuBV, minimoVigente, type SituacaoParaMinimo } from './total'
import {
  type Falta,
  faltaAoSalvar,
  type OrcamentoParaValidar,
  type PadroesDoCartorio,
  type ValoresCalculados,
} from './validacao'

/** Parâmetros da empresa para os valores (`configuracao_empresa` e `taxas_arquivo`). */
export interface ParametrosDeCalculo {
  padraoApostila: Centavos | null
  padraoReconhecimento: Centavos | null
  /** Escala 2. */
  acrescimoCartorioPct: number
  /** Escala 2. */
  acrescimoCotacaoPct: number
  /** Taxas por arquivo ativas (em reais). */
  taxasArquivo: readonly { idioma: string; valor: Centavos }[]
}

export interface ContextoDoCalculo {
  catalogo: CatalogoIdiomas
  parametros: ParametrosDeCalculo
  /** O cliente cadastrado do orçamento (nulo = sem cliente ou cliente novo). */
  cliente: Pick<ClienteCadastro, 'nome' | 'tipo' | 'moeda' | 'valorMinimo' | 'solicitantes'> | null
  temJob: boolean
}

export const ERRO_DO_CALCULO = 'Não foi possível calcular os valores.'

export interface CalculoDoOrcamento {
  /** Itens no formato das regras, com a herança do "+ idioma" aplicada. */
  itens: ItemOrcamento[]
  /** Na ordem dos itens; vazio quando o cálculo falhou. */
  subtotais: SubtotalDoItem[]
  /** Nulo quando o cálculo falhou. */
  total: TotalDoOrcamento | null
  valores: ValoresCalculados
  /** Total calculado de cada opção (uma só sem opções); zero sem valor. Vai para `total_sistema`. */
  totaisPorOpcao: Centavos[]
  paraValidar: OrcamentoParaValidar
  status: StatusCalculado
  faltaAoSalvar: Falta | null
  erro: string | null
}

/** Situação para o mínimo do cliente (`minBase` l. 472): arquivado conta como recusado; com job, aprovado. */
export function situacaoParaMinimo(arquivado: boolean, temJob: boolean): SituacaoParaMinimo {
  if (arquivado) return 'recusado'
  if (temJob) return 'aprovado'
  return 'orcamento'
}

function descontoDo(tipo: 'pct' | 'valor', pct: number | null, valor: Centavos | null): DescontoOuBV | null {
  if (tipo === 'pct') return pct !== null && pct > 0 ? { tipo: 'pct', pct } : null
  return valor !== null && valor > 0 ? { tipo: 'valor', valor } : null
}

/**
 * Mínimo da tabela padrão do item (T-123; T-174): o mínimo guardado no item e as posições dos destinos que a tabela
 * marcou. Vale mesmo que o preço mude (a caixa "Não aplicar o mínimo" é tratada no total). Só em reais: o valor
 * da tabela é em reais, então orçamento em outra moeda fica sem esse mínimo.
 */
function minimoDoPadraoDoItem(
  it: ItemGravavel | undefined,
  moeda: string,
): { valor: Centavos; destinos: number[] } | null {
  if (!it || it.minimoPadrao === null || moeda !== 'BRL') return null
  const destinos = it.destinos.flatMap((d, k) => (d.sujeitoAoMinimo ? [k] : []))
  return destinos.length > 0 ? { valor: it.minimoPadrao, destinos } : null
}

function valoresZerados(): ValoresCalculados {
  return { subtotalDoItem: () => 0, valorAoClienteDaCotacao: () => null, total: 0, totalCalculado: 0 }
}

/** O orçamento no formato da validação, com o cliente digitado quando ainda não é cadastrado. */
function orcamentoParaValidar(estado: EstadoDoFormulario, ctx: ContextoDoCalculo): OrcamentoParaValidar {
  const { orc } = estado
  const cadastrado = orc.clienteId ? ctx.cliente : null
  const nome = cadastrado?.nome ?? estado.clienteTexto.trim()
  const tipo = orc.clienteId ? (cadastrado?.tipo ?? null) : estado.clienteTipoNovo
  const nomeDoSolicitante = orc.solicitanteId
    ? (ctx.cliente?.solicitantes.find((s) => s.id === orc.solicitanteId)?.nome ?? null)
    : null
  const validar = paraValidar(orc, { cliente: nome ? { nome, tipo } : null, nomeDoSolicitante, temJob: ctx.temJob })
  // Cliente novo: o id fica nulo e o nome é o digitado (faltaAoSalvar pede o tipo).
  return { ...validar, cliente: { id: orc.clienteId, nome, tipo } }
}

export function calcularOrcamento(estado: EstadoDoFormulario, ctx: ContextoDoCalculo): CalculoDoOrcamento {
  const { orc } = estado
  const p = ctx.parametros
  const dominio = orc.itens.map(itemDoDominio)
  const itens = aplicarHeranca(dominio)
  const validar = orcamentoParaValidar(estado, ctx)
  const padroesCartorio: PadroesDoCartorio = { apostila: p.padraoApostila, reconhecimento: p.padraoReconhecimento }
  const regras = { catalogo: ctx.catalogo, padroesCartorio }
  const grupos = gruposDasOpcoes(orc.itens, orc.opcoesPorServico)
  const opcoes = orc.comOpcoes ? Math.max(1, grupos.length) : 1

  let subtotais: SubtotalDoItem[] = []
  let total: TotalDoOrcamento | null = null
  let valores = valoresZerados()
  let totaisPorOpcao: Centavos[] = Array.from({ length: opcoes }, () => 0)
  let erro: string | null = null

  try {
    const complementos: ComplementoDeValor[] = orc.itens.map((it) => complementoDoItem(it, orc.previa))
    const taxasPorArquivo = new Map(p.taxasArquivo.map((t) => [t.idioma, t.valor] as const))
    subtotais = subtotaisDosItens(dominio, complementos, {
      moeda: orc.moeda,
      catalogo: ctx.catalogo,
      padraoApostila: p.padraoApostila,
      padraoReconhecimento: p.padraoReconhecimento,
      acrescimoCartorioPct: p.acrescimoCartorioPct,
      acrescimoCotacaoPct: p.acrescimoCotacaoPct,
      taxasPorArquivo,
    })
    const congelado = orc.marcos.valorMinimo !== null ? { valor: orc.marcos.valorMinimo, moeda: orc.moeda } : null
    const cadastro =
      orc.clienteId && ctx.cliente?.valorMinimo != null
        ? { valor: ctx.cliente.valorMinimo, moeda: ctx.cliente.moeda }
        : null
    total = totalDoOrcamento(
      itens.map((it, n) => ({
        servico: it.servico,
        subtotal: subtotais[n],
        minimoDoPadrao: minimoDoPadraoDoItem(orc.itens[n], orc.moeda),
      })),
      {
        moeda: orc.moeda,
        urgencia: { ativa: orc.urgente, pct: orc.urgenciaPct },
        minimo: minimoVigente(congelado, cadastro, situacaoParaMinimo(!!orc.marcos.arquivadoEm, ctx.temJob)),
        dispensarMinimo: orc.dispensaMinimo,
        desconto: descontoDo(orc.descontoTipo, orc.descontoPct, orc.descontoValor),
        bv: descontoDo(orc.bvTipo, orc.bvValor, orc.bvValor),
        totalManual: orc.totalManual,
        comOpcoes: orc.comOpcoes,
        grupos,
        valorPorArquivo: orc.valorPorArquivo,
      },
    )
    const calculado = total
    const subs = subtotais
    // O valor ao cliente de cada cotação, já validado aqui (a conta dos subtotais acima já o fez sem erro).
    const aoCliente = itens.map((it, n) =>
      it.destinos.map((_, k) => {
        const equipe = valorDaEquipe(it, k, ctx.catalogo)
        if (equipe !== null) return equipe
        const cot = complementos[n]?.cotacoes[k] ?? null
        if (!cot) return null
        return valorAoCliente(destinoDoAlvo(it, k).cotacao?.fornecedorValor ?? null, cot, p.acrescimoCotacaoPct)
      }),
    )
    valores = {
      subtotalDoItem: (n) => subs[n]?.total ?? 0,
      valorAoClienteDaCotacao: (n, k) => aoCliente[n]?.[k] ?? null,
      total: calculado.total,
      totalCalculado: calculado.totalCalculado,
    }
    totaisPorOpcao = calculado.blocos.map((b) => b.calculado)
  } catch {
    subtotais = []
    total = null
    valores = valoresZerados()
    erro = ERRO_DO_CALCULO
  }

  const ctxStatus = { ...regras, valores }
  return {
    itens,
    subtotais,
    total,
    valores,
    totaisPorOpcao,
    paraValidar: validar,
    status: statusDoOrcamento(validar, ctxStatus),
    faltaAoSalvar: faltaAoSalvar(validar, regras),
    erro,
  }
}
