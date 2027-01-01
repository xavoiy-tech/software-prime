import { useQueryClient } from '@tanstack/react-query'
import { type ReactNode, useRef, useState } from 'react'
import { Botao, useAviso } from '@/app/ui'
import { textoDaLiberacaoNoPrazo } from '@/domain/arquivo'
import { dataDeInstante } from '@/domain/diasUteis'
import type { Perfil } from '@/domain/equipe'
import { formatarDataCurta } from '@/domain/formato'
import type { ExternoComTrabalho } from '@/domain/job/cancelamento'
import {
  acoesDaLiberacao,
  acoesDaLiberacaoNoResumo,
  type JobParaLiberacao,
  type JobResumidoParaLiberar,
} from '@/domain/job/liberacao'
import { mostraFaixaDoDocumentoFinal, podeConfirmarDocumentoFinal } from '@/domain/job/resumo'
import { marcarDocumentoFinalRecebido } from '@/lib/aprovacao'
import { useAuth } from '@/lib/auth'
import { useCalendario } from '@/lib/feriados'
import type { JobDoResumoSimples } from '@/lib/jobs'
import { BotaoLiberar } from './BotaoLiberar'
import { useCancelamentoDoJob } from './useCancelamentoDoJob'
import { useLiberacao } from './useLiberacao'

interface Props {
  job: JobDoResumoSimples
  perfil: Perfil | null
  /**
   * Do job como está agora: decide os botões da liberação. A janela do job (coordenação, com etapas) passa
   * `JobParaLiberacao`; o resumo, que não lê etapas, passa `JobResumidoParaLiberar` (só os botões de liberar e reabrir).
   */
  liberacao: JobParaLiberacao | JobResumidoParaLiberar
  /** Tradutores de fora com parte feita, para a janela do cancelamento (só a janela do job, que lê as etapas, os sabe). */
  externosComTrabalho?: readonly ExternoComTrabalho[]
  /** Depois de cancelar o job: a janela do job fecha (ela guarda uma foto do job); o resumo se atualiza sozinho. */
  aoCancelado?: () => void
}

/**
 * Faixas comuns ao resumo do job (T-69) e à janela do job (T-70): "aguardando o documento final" com o botão
 * "Documento final recebido" (R8 da T-69). A regra fica em `resumo.ts`. A faixa "Falta conferir os arquivos e a pasta"
 * saiu em 30/12/2026 (T-194): o financeiro é avisado na própria aprovação.
 *
 * Também a liberação ao cliente (T-84): a faixa "Disponível para liberar" com "Marcar como liberado", e a faixa
 * "Liberado" com "Reabrir job" e o "N dias úteis antes do prazo". O botão "Disponível para liberar" / "Realizado" da
 * coordenação vai à parte (`botaoPronto`), para a janela do job pô-lo no rodapé.
 *
 * Devolve: `faixas` vai dentro da janela de quem chama; `janelaCancelar` vai fora dela (uma janela dentro da outra
 * receberia o Esc e as digitações das duas); `botaoPronto` é nulo quando não há o que marcar.
 */
export function useFaixasDoJob({ job, perfil, liberacao, externosComTrabalho, aoCancelado }: Props): {
  faixas: ReactNode
  botaoPronto: ReactNode
  /** "Cancelar job" (T-77 C1): nulo para quem não cancela ou com o job já encerrado. */
  botaoCancelar: ReactNode
  /** A janela de confirmação do cancelamento; vai fora da janela de quem chama. */
  janelaCancelar: ReactNode
} {
  const { pessoa } = useAuth()
  const calendario = useCalendario()
  const lib = useLiberacao()
  const { avisar } = useAviso()
  const qc = useQueryClient()
  const ocupado = useRef(false)
  const [gravando, setGravando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)

  const cancelamento = useCancelamentoDoJob({ job, perfil, externos: externosComTrabalho, aoCancelado })

  const orc = job.orcamento
  const liberado = job.job.liberado_em !== null
  const cancelado = job.job.cancelado_em !== null
  const faixaDoDocumento = mostraFaixaDoDocumentoFinal({
    previa: orc.previa,
    recebidoNoJobEm: job.documentoFinalRecebidoEm,
    recebidoNoOrcamentoEm: orc.marcos.documentoFinalEm,
    liberado,
    cancelado,
  })
  async function confirmarDocumentoFinal() {
    if (ocupado.current) return
    ocupado.current = true
    setGravando(true)
    setErro(null)
    // Deu certo ou não, recarrega: um erro como "já foi registrado" mostra que a tela estava atrasada.
    const recarregar = () =>
      Promise.all([qc.invalidateQueries({ queryKey: ['jobs'] }), qc.invalidateQueries({ queryKey: ['orcamentos'] })])
    try {
      await marcarDocumentoFinalRecebido(job.job.id)
      avisar('Documento final confirmado')
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Não foi possível concluir. Tente de novo.')
    }
    try {
      await recarregar()
    } finally {
      ocupado.current = false
      setGravando(false)
    }
  }

  const pessoaId = pessoa?.id ?? null
  const acoes =
    'temEtapasVivas' in liberacao
      ? acoesDaLiberacao({ perfil, pessoaId, job: liberacao })
      : acoesDaLiberacaoNoResumo({ perfil, pessoaId, job: liberacao })
  const prontoEm = job.job.pronto_em
  const liberadoEm = job.job.liberado_em
  const standByDesde = job.periodosDeStandBy.find((p) => p.fim === null)?.inicio ?? null
  const antesDoPrazo =
    liberadoEm && calendario.pronto && calendario.calendario
      ? textoDaLiberacaoNoPrazo({
          liberadoEm: dataDeInstante(liberadoEm),
          prazo: job.job.prazo,
          houveStandBy: job.periodosDeStandBy.length > 0,
          cal: calendario.calendario,
          semLiberado: true,
        })
      : ''

  const faixas = (
    <>
      {faixaDoDocumento && (
        <div className="orc-faixa">
          <span>
            Aprovado com base em orçamento prévio · <b>aguardando o documento final</b>. A liberação ao cliente só
            aparece depois de confirmar.
          </span>
          {podeConfirmarDocumentoFinal(perfil) && (
            <>
              <span className="espaco" />
              <Botao tamanho="pequeno" disabled={gravando} onClick={() => void confirmarDocumentoFinal()}>
                Documento final recebido
              </Botao>
            </>
          )}
        </div>
      )}

      {acoes.disponivel && prontoEm && (
        <div className="orc-faixa">
          <span>
            Disponível para liberar ao cliente desde {formatarDataCurta(dataDeInstante(prontoEm))}.
            {!acoes.liberar && ' O comercial foi avisado e vai confirmar a liberação.'}
          </span>
          {acoes.liberar && (
            <>
              <span className="espaco" />
              <BotaoLiberar
                jobId={job.job.id}
                tamanho="pequeno"
                disabled={lib.gravando}
                aoLiberar={() => void lib.liberar(job.job.id, standByDesde)}
              />
            </>
          )}
        </div>
      )}

      {liberado && liberadoEm && (
        <div className="orc-faixa">
          <span>
            Liberado ao cliente em {formatarDataCurta(dataDeInstante(liberadoEm))}
            {antesDoPrazo && ` · ${antesDoPrazo}`}
          </span>
          {acoes.reabrir && (
            <>
              <span className="espaco" />
              <Botao tamanho="pequeno" disabled={lib.gravando} onClick={() => void lib.reabrir(job.job.id)}>
                Reabrir job
              </Botao>
            </>
          )}
        </div>
      )}

      {(erro ?? lib.erro) && (
        <p className="erro" role="alert">
          {erro ?? lib.erro}
        </p>
      )}
    </>
  )

  const botaoPronto = acoes.marcar ? (
    <Botao
      variante="ok"
      disabled={lib.gravando}
      title="Avisa o comercial que o job já pode ser entregue."
      onClick={() => void lib.marcarDisponivel(job.job.id, acoes.marcar ?? 'Realizado')}
    >
      {acoes.marcar}
    </Botao>
  ) : null

  return {
    faixas,
    botaoPronto,
    botaoCancelar: cancelamento.botao,
    janelaCancelar: cancelamento.janela,
  }
}
