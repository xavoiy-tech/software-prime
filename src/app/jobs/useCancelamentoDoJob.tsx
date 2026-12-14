import { useQuery, useQueryClient } from '@tanstack/react-query'
import { type ReactNode, useRef, useState } from 'react'
import { Botao, CampoAreaTexto, Janela, useAviso } from '@/app/ui'
import { hoje } from '@/domain/diasUteis'
import { somarValores } from '@/domain/dinheiro'
import type { Perfil } from '@/domain/equipe'
import { pagamentosDoJob } from '@/domain/financeiro-leitura'
import { type ExternoComTrabalho, podeCancelar, resumoDoCancelamento } from '@/domain/job/cancelamento'
import { pedidoPendente } from '@/domain/job/prazos'
import { contagemDoPeriodo } from '@/domain/job/standby'
import { identificacaoPedido } from '@/domain/numeracao'
import { cancelarJob } from '@/lib/cancelamento'
import { useCalendario } from '@/lib/feriados'
import { lerFinanceiroDosJobs } from '@/lib/financeiro'
import type { JobDoResumoSimples } from '@/lib/jobs'

const LIMITE_DO_MOTIVO = 500
const MSG_FERIADOS_CARREGANDO = 'Os feriados ainda estão carregando. Tente de novo.'

interface Props {
  job: JobDoResumoSimples
  perfil: Perfil | null
  /** Tradutores de fora com parte feita; só quem lê as etapas (coordenação) sabe, e a coordenação não cancela (T-164): o resumo do comercial passa vazio. */
  externos?: readonly ExternoComTrabalho[]
  /** Depois de cancelar (a janela do job, que guarda uma foto do job, fecha; o resumo se atualiza sozinho). */
  aoCancelado?: () => void
}

/**
 * Cancelar o job (T-77 C1): o botão "Cancelar job" (só o comercial, e só com o job ativo) e a janela de
 * confirmação, com motivo opcional e o que acontece junto (stand by, pedido de prazo, valor a devolver, nota, tradutores
 * de fora). Quem pode e em que estado é de `src/domain/job/cancelamento.ts`; o banco confere de novo.
 */
export function useCancelamentoDoJob({ job, perfil, externos = [], aoCancelado }: Props): {
  botao: ReactNode
  janela: ReactNode
} {
  const [aberta, setAberta] = useState(false)
  const pode = podeCancelar({
    perfil,
    desfeito: false,
    cancelado: job.job.cancelado_em !== null,
    liberado: job.job.liberado_em !== null,
  })
  const botao = pode ? (
    <Botao variante="perigo" onClick={() => setAberta(true)}>
      Cancelar job
    </Botao>
  ) : null
  const janela =
    pode && aberta ? (
      <JanelaDoCancelamento job={job} externos={externos} aoFechar={() => setAberta(false)} aoCancelado={aoCancelado} />
    ) : null
  return { botao, janela }
}

function JanelaDoCancelamento({
  job,
  externos,
  aoFechar,
  aoCancelado,
}: {
  job: JobDoResumoSimples
  externos: readonly ExternoComTrabalho[]
  aoFechar: () => void
  aoCancelado?: () => void
}) {
  const { avisar } = useAviso()
  const qc = useQueryClient()
  const calendario = useCalendario()
  const ocupado = useRef(false)
  const [gravando, setGravando] = useState(false)
  const [motivo, setMotivo] = useState('')
  const [erro, setErro] = useState<string | null>(null)

  // O dinheiro recebido e a nota vêm do banco agora (a janela só abre quando alguém clica).
  const financeiro = useQuery({
    queryKey: ['jobs', 'financeiro-do-cancelamento', job.job.id],
    staleTime: 0,
    queryFn: async () => (await lerFinanceiroDosJobs([job.job.id])).get(job.job.id) ?? null,
  })

  const standByDesde = job.periodosDeStandBy.find((p) => p.fim === null)?.inicio ?? null
  const rotulo = identificacaoPedido(job.orcamento.numero ?? job.orcamento.numeroLegado ?? '', job.numero)

  let recebido = 0
  let falhaNoValor = false
  if (financeiro.data) {
    try {
      recebido = somarValores(pagamentosDoJob(financeiro.data.recebimentos), 'BRL').centavos
    } catch {
      falhaNoValor = true
    }
  }
  const linhas = resumoDoCancelamento({
    emStandBy: standByDesde !== null,
    pedidoDePrazoPendente: pedidoPendente(job.historicoDePrazo) !== null,
    recebidoEmVigor: recebido,
    notaEmVigor: financeiro.data?.nota != null,
    externosComTrabalho: externos,
  })

  function recarregar() {
    return Promise.all([
      qc.invalidateQueries({ queryKey: ['jobs'] }),
      qc.invalidateQueries({ queryKey: ['orcamentos'] }),
      qc.invalidateQueries({ queryKey: ['avisos'] }),
      // A fila e o histórico do executor (o job some da fila dele).
      qc.invalidateQueries({ queryKey: ['meus-servicos'] }),
    ])
  }

  async function confirmar() {
    if (ocupado.current) return
    ocupado.current = true
    setGravando(true)
    setErro(null)
    let deuCerto = false
    try {
      let dias: number | null = null
      if (standByDesde !== null) {
        if (!calendario.pronto || !calendario.calendario) throw new Error(MSG_FERIADOS_CARREGANDO)
        dias = contagemDoPeriodo(standByDesde, hoje(), calendario.calendario).uteis
      }
      await cancelarJob({
        jobId: job.job.id,
        motivo,
        diasUteisParados: dias,
        atualizadoEmEsperado: job.atualizadoEm,
      })
      deuCerto = true
      avisar('Job cancelado')
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Não foi possível cancelar o job. Tente de novo.')
    }
    // Deu certo ou não, recarrega: uma recusa como "já foi liberado" mostra que a tela estava atrasada.
    try {
      await recarregar()
    } finally {
      ocupado.current = false
      setGravando(false)
    }
    if (deuCerto) {
      aoFechar()
      aoCancelado?.()
    }
  }

  return (
    <Janela aberta aoFechar={aoFechar} titulo="Cancelar job">
      <fieldset disabled={gravando} className="ficha-campos">
        <p>
          <b>Cancelar o job {rotulo}?</b>
        </p>
        <p className="aviso-texto">Não é possível desfazer o cancelamento.</p>
        {linhas.map((l) => (
          <p key={l} className="aviso-texto">
            {l}
          </p>
        ))}
        {financeiro.isError && (
          <p className="aviso-texto" role="status">
            Não foi possível conferir o financeiro do job. O cancelamento continua possível.
          </p>
        )}
        {falhaNoValor && (
          <p className="aviso-texto" role="status">
            Há pagamento em outra moeda neste job: confira o valor com o financeiro.
          </p>
        )}
        <CampoAreaTexto
          rotulo="Motivo (opcional)"
          largura="linha"
          rows={3}
          maxLength={LIMITE_DO_MOTIVO}
          value={motivo}
          onChange={(e) => setMotivo(e.target.value)}
        />
        {erro && (
          <p className="erro" role="alert">
            {erro}
          </p>
        )}
        <div className="ficha-acoes">
          <span className="espaco" />
          <Botao onClick={aoFechar}>Voltar</Botao>
          <Botao variante="perigo" disabled={gravando || financeiro.isLoading} onClick={() => void confirmar()}>
            Cancelar job
          </Botao>
        </div>
      </fieldset>
    </Janela>
  )
}
