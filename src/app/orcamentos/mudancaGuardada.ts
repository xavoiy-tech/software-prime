import { type Calendario, hoje } from '@/domain/diasUteis'
import type { Centavos } from '@/domain/dinheiro'
import type { PessoaEquipe } from '@/domain/equipe'
import { formatarDinheiro } from '@/domain/formato'
import {
  conferirMudanca,
  etapasDaMudanca,
  mudancaDeValorPermitida,
  valorMantidoNoJob,
  valorNovoDoJob,
} from '@/domain/job/mudanca'
import { MSG_SEM_CALCULO, pedidoComProposta } from '@/domain/job/mudancaNoFormulario'
import { type ContextoDoCalculo, calcularOrcamento } from '@/domain/orcamento/calculo'
import type { EstadoDoFormulario } from '@/domain/orcamento/formulario'
import { clienteDoEstado, estadoInicial } from '@/domain/orcamento/formularioCabecalho'
import type { OrcamentoGravavel } from '@/domain/orcamento/gravacao'
import type { CatalogoIdiomas } from '@/domain/orcamento/item'
import type { TotalDoOrcamento } from '@/domain/orcamento/opcoes'
import type { DadosParaEtapas } from '@/lib/aprovacao'
import { aprovarMudanca, type JobDoPedido, lerEstruturaDoJob, type MudancaDoPedido } from '@/lib/mudancaDoJob'
import type { CadastrosDoFormulario } from './formulario/ProvedorDoFormulario'

// O que "Mudar o pedido" (T-162 C1, no orçamento) e o bloco da mudança na janela do job (C2) fazem igual: a conta do
// pedido pelo formulário, a diferença mantida por "Manter o valor" e o "Cliente aprovou". As regras estão em
// src/domain/job/mudanca*.ts; o banco confere tudo de novo.

/** A conta do formulário para um pedido gravado (o mesmo cálculo do orçamento, com job). */
export type ContaDoPedido = (orc: OrcamentoGravavel) => TotalDoOrcamento | null

export function contaDoPedido(
  cad: Omit<CadastrosDoFormulario, 'cliente'>,
  contexto?: (e: EstadoDoFormulario) => ContextoDoCalculo,
): ContaDoPedido {
  return (orc) => {
    const e = estadoInicial(orc, cad)
    const ctx = contexto
      ? contexto(e)
      : {
          catalogo: cad.catalogo,
          parametros: cad.parametros.calculo,
          cliente: clienteDoEstado(e, cad.clientes),
          temJob: true,
        }
    return calcularOrcamento(e, ctx).total
  }
}

/** O valor do job pela conta de um pedido (os serviços do job que estão nele); nulo sem a conta. */
function valorPelaConta(orc: OrcamentoGravavel, job: Pick<JobDoPedido, 'itensDoJob'>, conta: ContaDoPedido) {
  const total = conta(orc)
  if (!total) return null
  const noPedido = new Set(orc.itens.map((i) => i.id))
  const itensDoJob = job.itensDoJob.filter((id) => noPedido.has(id))
  if (!itensDoJob.length) return null
  return valorNovoDoJob({ pedido: orc, total, itensDoJob, semCobranca: false })
}

/**
 * A diferença mantida por "Manter o valor" (`valorMantidoNoJob`), que vai junto na mudança seguinte (revisão B5 (2),
 * detalhe 2). Sem a conta, erro: a tela não guarda um valor que perderia a diferença.
 */
export function diferencaMantida({
  leitura,
  pedido,
  semCobranca,
  conta,
}: {
  leitura: MudancaDoPedido
  pedido: OrcamentoGravavel
  semCobranca: boolean
  conta: ContaDoPedido
}): Centavos {
  const { job, mudanca } = leitura
  if (!job || !leitura.temValorMantido || semCobranca) return 0
  const temProposta = mudanca !== null && mudanca.proposta !== null
  const k = valorMantidoNoJob({
    temValorMantido: true,
    semCobranca,
    valorDoJob: job.valor,
    mudanca: mudanca ? { valorPara: mudanca.valorPara, temProposta } : null,
    peloPedidoAtual: valorPelaConta(pedido, job, conta),
    pelaProposta: temProposta ? valorPelaConta(pedidoComProposta(pedido, mudanca.proposta), job, conta) : null,
  })
  if (k === null) throw new Error(MSG_SEM_CALCULO)
  return k
}

/**
 * "Cliente aprovou": confere o valor (M13) com os fatos lidos agora, monta as etapas novas (`etapasDaMudanca`) e
 * chama `aprovar_mudanca_do_job` com o valor guardado.
 */
export async function aprovarMudancaGuardada({
  pedido,
  leitura,
  cad,
  dados,
}: {
  pedido: OrcamentoGravavel
  leitura: MudancaDoPedido
  cad: { catalogo: CatalogoIdiomas; pessoas: readonly PessoaEquipe[]; calendario: Calendario }
  dados: DadosParaEtapas | undefined
}): Promise<{ valor: Centavos; etapasCriadas: number }> {
  const { job, mudanca } = leitura
  if (!job || !mudanca) throw new Error('A mudança foi alterada por outra pessoa. Feche e abra de novo.')
  if (!dados) throw new Error('Ainda carregando. Tente de novo em instantes.')
  const estrutura = await lerEstruturaDoJob(job.id)
  const permitida = mudancaDeValorPermitida({
    valorDe: job.valor,
    valorPara: mudanca.valorPara,
    notaEmVigor: estrutura.notaEmVigor,
    recebidoEmVigor: estrutura.recebidoEmVigor,
    pagoSemNota: estrutura.pagoSemNota,
  })
  if (!permitida.ok) throw new Error(permitida.mensagem)
  let etapas: ReturnType<typeof etapasDaMudanca> = []
  if (mudanca.proposta !== null) {
    const proposta = pedidoComProposta(pedido, mudanca.proposta)
    const conferida = conferirMudanca({ pedidoAtual: pedido, proposta, catalogo: cad.catalogo })
    if (!conferida.ok) throw new Error(conferida.mensagem)
    etapas = etapasDaMudanca({
      pedidoAtual: pedido,
      pedidoNovo: proposta,
      estrutura,
      idiomas: dados.idiomas,
      tiposEtapa: dados.tiposEtapa,
      catalogo: cad.catalogo,
      fornecedoresAtivos: new Set(cad.pessoas.filter((x) => x.ativo).map((x) => x.id)),
      dataAprovacao: hoje(),
      cal: cad.calendario,
    })
  }
  return aprovarMudanca({
    mudancaId: mudanca.id,
    etapas,
    valorNovo: mudanca.valorPara,
    mudancaVersao: mudanca.atualizadoEm,
  })
}

/** O aviso depois do "Cliente aprovou": o valor do job e as etapas novas a alocar. */
export function textoDoClienteAprovou(r: { valor: Centavos; etapasCriadas: number }): string {
  const valor = `valor do job ${formatarDinheiro(r.valor, 'BRL')}`
  if (r.etapasCriadas <= 0) return `Cliente aprovou: ${valor}`
  const etapas = r.etapasCriadas === 1 ? '1 etapa nova' : `${r.etapasCriadas} etapas novas`
  return `Cliente aprovou: ${valor} · ${etapas} a alocar`
}
