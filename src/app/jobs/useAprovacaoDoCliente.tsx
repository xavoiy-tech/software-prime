import { useQueryClient } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import { Botao, Etiqueta } from '@/app/ui'
import {
  type LinhaDaAprovacao,
  linhasDaAprovacao,
  type MarcacaoDaAprovacao,
  partesAguardando,
  perguntaDaAprovacao,
  podeMarcarAprovacao,
  textoDaAprovacao,
  veAprovacaoDoPagamento,
} from '@/domain/aprovacaoDoPagamento'
import type { Perfil } from '@/domain/equipe'
import type { JobParaFila } from '@/domain/fila'
import { formatarData } from '@/domain/formato'
import {
  chaveDasContasAPagar,
  marcarAprovacaoDoPagamento,
  useAprovacoesDoPagamento,
  useModosDePagamento,
} from '@/lib/contasAPagar'
import { Campo } from './ResumoDoJob'

interface Entrada {
  fila: JobParaFila
  pessoas: readonly { id: string; nome: string }[]
  perfil: Perfil | null
  /** Partes com o pagamento em vigor (vindas dos custos; vazio para quem não os lê). */
  pagas: ReadonlySet<string>
}

interface Pedido {
  partes: LinhaDaAprovacao[]
  aprovada: boolean
}

/**
 * "Cliente aprovou" na janela do job (T-169 C): para cada parte concluída de tradutor "mediante aprovação" mostra
 * "Aguardando aprovação do cliente" com o botão para marcar (coordenação e comercial), ou "Aprovado em dd/mm/aaaa por
 * <nome>" com "Desfazer aprovação" enquanto o pagamento não foi feito. O financeiro vê o estado sem botão; o executor não
 * vê nada (nem lê as tabelas). O pagamento do tradutor só vence depois da marcação (`dataBaseDoPagamento`).
 */
export function useAprovacaoDoCliente({ fila, pessoas, perfil, pagas }: Entrada) {
  const qc = useQueryClient()
  const ve = veAprovacaoDoPagamento(perfil)
  const pode = podeMarcarAprovacao(perfil)

  const fornecedores = useMemo(() => {
    const ids = new Set<string>()
    for (const e of fila.etapas)
      for (const p of e.partes) if (p.executorExterno && p.executorId && p.concluidaEm) ids.add(p.executorId)
    return [...ids]
  }, [fila])
  const modos = useModosDePagamento(fornecedores, ve)
  const marcacoes = useAprovacoesDoPagamento(ve && fornecedores.length > 0)

  const [pedido, setPedido] = useState<Pedido | null>(null)
  const [gravando, setGravando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)

  const linhas = useMemo((): LinhaDaAprovacao[] => {
    if (!ve || !modos.data || !marcacoes.data) return []
    const nomes = new Map(pessoas.map((p) => [p.id, p.nome]))
    const marcadas = new Map<string, MarcacaoDaAprovacao>(
      [...marcacoes.data].map(([parteId, m]) => [
        parteId,
        { aprovadaEm: m.aprovadaEm, aprovadaPor: m.aprovadaPor ? (nomes.get(m.aprovadaPor) ?? null) : null },
      ]),
    )
    return linhasDaAprovacao({
      partes: fila.etapas.flatMap((e) =>
        e.partes.map((p) => ({
          parteId: p.id,
          executorId: p.executorId,
          executorExterno: p.executorExterno,
          etapaCod: e.etapaCod,
          etapaRemovida: e.removida === true,
          concluidaEm: p.concluidaEm,
        })),
      ),
      modoDoFornecedor: modos.data,
      marcacoes: marcadas,
      pagas,
      nomeDe: (id) => nomes.get(id) ?? '—',
      jobCancelado: fila.cancelado,
    })
  }, [ve, modos.data, marcacoes.data, pessoas, fila, pagas])

  async function confirmar() {
    if (!pedido || gravando) return
    setGravando(true)
    setErro(null)
    try {
      await marcarAprovacaoDoPagamento(
        pedido.partes.map((l) => l.parteId),
        pedido.aprovada,
      )
      setPedido(null)
      // O vencimento do pagamento muda: "A pagar", previsão de caixa e financeiro do job releem.
      await Promise.all([
        qc.invalidateQueries({ queryKey: chaveDasContasAPagar }),
        qc.invalidateQueries({ queryKey: ['jobs', 'financeiro-do-job-custos'] }),
      ])
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Não foi possível concluir. Tente de novo.')
    }
    setGravando(false)
  }

  // Partes com "Cliente aprovou" marcado: o desfazer da conclusão avisa que a marcação é zerada (T-181).
  const aprovadas = new Set(linhas.flatMap((l) => (l.estado === 'aprovada' ? [l.parteId] : [])))
  if (linhas.length === 0) return { bloco: null, aprovadas }

  const aguardando = partesAguardando(linhas)
  const pedirTodas = () => {
    setErro(null)
    setPedido({ partes: linhas.filter((l) => l.estado === 'aguardando'), aprovada: true })
  }

  const bloco = (
    <Campo rotulo="Aprovação do cliente (pagamento ao tradutor)">
      <div className="aloc-custos-servicos">
        {pode && aguardando.length > 1 && (
          <div>
            <Botao tamanho="linha" disabled={gravando} onClick={pedirTodas}>
              Cliente aprovou em todas
            </Botao>
          </div>
        )}
        {linhas.map((l) => (
          <div key={l.parteId} className="aloc-custos-servico">
            <span>{l.rotulo}</span>
            {l.estado === 'aguardando' ? (
              <>
                <Etiqueta tom="alerta">Aguardando aprovação do cliente</Etiqueta>
                {pode && (
                  <Botao
                    tamanho="linha"
                    variante="primario"
                    disabled={gravando}
                    onClick={() => {
                      setErro(null)
                      setPedido({ partes: [l], aprovada: true })
                    }}
                  >
                    Cliente aprovou
                  </Botao>
                )}
              </>
            ) : (
              <>
                <span>{textoDaAprovacao(formatarData(l.aprovadaEm), l.aprovadaPor)}</span>
                {pode && l.podeDesfazer && (
                  <Botao
                    tamanho="linha"
                    disabled={gravando}
                    onClick={() => {
                      setErro(null)
                      setPedido({ partes: [l], aprovada: false })
                    }}
                  >
                    Desfazer aprovação
                  </Botao>
                )}
              </>
            )}
          </div>
        ))}
      </div>
      {pedido && (
        <div className="aloc-custo">
          <span>
            {pedido.aprovada
              ? perguntaDaAprovacao(pedido.partes)
              : `Desfazer a aprovação do cliente para ${[...new Set(pedido.partes.map((l) => l.fornecedorNome))].join(', ')}? O pagamento volta a aguardar a aprovação.`}
          </span>
          <Botao tamanho="linha" variante="primario" disabled={gravando} onClick={() => void confirmar()}>
            {pedido.aprovada ? 'Sim, o cliente aprovou' : 'Sim, desfazer'}
          </Botao>
          <Botao tamanho="linha" disabled={gravando} onClick={() => setPedido(null)}>
            Voltar
          </Botao>
        </div>
      )}
      {erro && (
        <p className="erro" role="alert">
          {erro}
        </p>
      )}
    </Campo>
  )
  return { bloco, aprovadas }
}
