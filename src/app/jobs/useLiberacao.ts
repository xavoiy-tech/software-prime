import { useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { useAviso } from '@/app/ui'
import { hoje } from '@/domain/diasUteis'
import { contagemDoPeriodo } from '@/domain/job/standby'
import { useCalendario } from '@/lib/feriados'
import { liberarJob, marcarDisponivelParaLiberar, reabrirJob, recusaPorStandBy } from '@/lib/liberacao'

const MSG_STAND_BY_MUDOU = 'O job mudou de situação (stand by). Os dados foram atualizados: confira e tente de novo.'
const MSG_FERIADOS_CARREGANDO = 'Os feriados ainda estão carregando. Tente de novo.'

/**
 * Os três cliques da liberação (T-84): "Disponível para liberar" / "Realizado", "Marcar como liberado" e "Reabrir job".
 * Cada um chama a função do banco (que confere perfil e condições), mostra o resultado e recarrega as telas (R14).
 * Um clique de cada vez; falha vira mensagem (`erro`) e a tela relê, porque a recusa quase sempre quer dizer que outra
 * pessoa mexeu antes.
 */
export function useLiberacao() {
  const { avisar } = useAviso()
  const qc = useQueryClient()
  const calendario = useCalendario()
  const ocupado = useRef(false)
  const [gravando, setGravando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)

  function recarregar() {
    return Promise.all([
      qc.invalidateQueries({ queryKey: ['jobs'] }),
      qc.invalidateQueries({ queryKey: ['orcamentos'] }),
      // Liberar marca o aviso "pronto" como lido e cria o "faturar".
      qc.invalidateQueries({ queryKey: ['avisos'] }),
    ])
  }

  /** Deu certo ou não, recarrega: uma recusa como "já foi liberado" mostra que a tela estava atrasada. */
  async function executar(passos: () => Promise<string>): Promise<boolean> {
    if (ocupado.current) return false
    ocupado.current = true
    setGravando(true)
    setErro(null)
    let deuCerto = false
    try {
      avisar(await passos())
      deuCerto = true
    } catch (e) {
      const mensagem = e instanceof Error ? e.message : 'Não foi possível concluir. Tente de novo.'
      setErro(recusaPorStandBy(mensagem) ? MSG_STAND_BY_MUDOU : mensagem)
    }
    try {
      await recarregar()
    } finally {
      ocupado.current = false
      setGravando(false)
    }
    return deuCerto
  }

  return {
    gravando,
    erro,
    limparErro: () => setErro(null),
    /** `rotulo`: "Disponível para liberar" ou "Realizado" (o mesmo clique). */
    marcarDisponivel: (jobId: string, rotulo: 'Disponível para liberar' | 'Realizado') =>
      executar(async () => {
        await marcarDisponivelParaLiberar(jobId)
        return rotulo === 'Realizado' ? 'Job marcado como realizado' : 'Job disponível para liberar'
      }),
    /** `standByDesde`: início do stand by aberto; o job parado manda os dias úteis parados, que a tela calcula. */
    liberar: (jobId: string, standByDesde: string | null) =>
      executar(async () => {
        let dias: number | null = null
        if (standByDesde !== null) {
          if (!calendario.pronto || !calendario.calendario) throw new Error(MSG_FERIADOS_CARREGANDO)
          dias = contagemDoPeriodo(standByDesde, hoje(), calendario.calendario).uteis
        }
        await liberarJob(jobId, dias)
        return 'Job liberado ao cliente'
      }),
    reabrir: (jobId: string) =>
      executar(async () => {
        await reabrirJob(jobId)
        return 'Job reaberto'
      }),
  }
}
