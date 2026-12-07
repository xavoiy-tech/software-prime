import { useQueryClient } from '@tanstack/react-query'
import { type ReactNode, useRef, useState } from 'react'
import { JanelaJobCriado } from '@/app/orcamentos/JanelaJobCriado'
import { Botao, useAviso } from '@/app/ui'
import type { Perfil } from '@/domain/equipe'
import { type DadosDoJobCriado, dadosDoJobCriado, podeUsarAJanelaJobCriado } from '@/domain/job/jobCriado'
import { faltaConferirJobCriado, mostraFaixaDoDocumentoFinal, podeConfirmarDocumentoFinal } from '@/domain/job/resumo'
import { type JobCriado, marcarDocumentoFinalRecebido } from '@/lib/aprovacao'
import type { JobDoResumo } from '@/lib/jobs'

interface Props {
  job: JobDoResumo
  perfil: Perfil | null
  clienteNome: string
  /** A aprovação foi desfeita pela janela "Job criado": não há mais job, a janela de quem chamou fecha. */
  aoDesfazer: () => void
}

/**
 * Faixas comuns ao resumo do job (T-69) e à janela do job (T-70): "aguardando o documento final" com o botão
 * "Documento final recebido" (R8 da T-69) e "Falta conferir os arquivos e a pasta deste job" com "Conferir", que
 * reabre a janela "Job criado" (R11 da T-69, nota da T-65). As regras ficam em `resumo.ts` e `jobCriado.ts`.
 *
 * Devolve duas partes: `faixas` vai dentro da janela de quem chama; `janelaConferir` vai fora dela (uma janela
 * dentro da outra receberia o Esc e as digitações das duas).
 */
export function useFaixasDoJob({ job, perfil, clienteNome, aoDesfazer }: Props): {
  faixas: ReactNode
  janelaConferir: ReactNode
} {
  const { avisar } = useAviso()
  const qc = useQueryClient()
  const ocupado = useRef(false)
  const [gravando, setGravando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const [conferindo, setConferindo] = useState<{ job: JobCriado; dados: DadosDoJobCriado } | null>(null)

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
  const faixaDeConferencia =
    podeUsarAJanelaJobCriado(perfil) &&
    faltaConferirJobCriado({
      arquivosRenomeados: job.arquivosRenomeados,
      pastaTransferida: job.pastaTransferida,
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

  function conferir() {
    setConferindo({
      job: {
        jobId: job.job.id,
        numero: job.numero,
        aprovadoEm: job.aprovadoEm,
        orcamentoAtualizadoEm: orc.atualizadoEm ?? '',
      },
      dados: dadosDoJobCriado(job.numero, orc, clienteNome || null, null),
    })
  }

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

      {faixaDeConferencia && (
        <div className="orc-faixa">
          <span>Falta conferir os arquivos e a pasta deste job.</span>
          <span className="espaco" />
          <Botao tamanho="pequeno" onClick={conferir}>
            Conferir
          </Botao>
        </div>
      )}

      {erro && (
        <p className="erro" role="alert">
          {erro}
        </p>
      )}
    </>
  )

  const janelaConferir = conferindo && (
    <JanelaJobCriado
      job={conferindo.job}
      dados={conferindo.dados}
      perfil={perfil}
      aoEncerrar={() => setConferindo(null)}
      aoAdiar={() => setConferindo(null)}
      // Sem aprovação não há job: a janela de quem chamou fecha junto.
      aoDesfazer={aoDesfazer}
    />
  )

  return { faixas, janelaConferir }
}
