import { useState } from 'react'
import { Botao } from '@/app/ui'
import { podeAbrirFinanceiroDoJob } from '@/domain/financeiroDoJob'
import { useAuth } from '@/lib/auth'
import { JanelaFinanceiroDoJob } from './JanelaFinanceiroDoJob'

/**
 * "Financeiro do job" nas janelas do job (resumo e alocação): abre a janela do financeiro (T-88 R11). Só aparece para
 * coordenação, comercial e financeiro; o banco confere de novo o que cada um lê e grava.
 */
export function BotaoFinanceiroDoJob({ jobId }: { jobId: string }) {
  const { pessoa } = useAuth()
  const [aberta, setAberta] = useState(false)
  if (!podeAbrirFinanceiroDoJob(pessoa?.perfil ?? null)) return null
  return (
    <>
      <div className="ficha-acoes">
        <Botao tamanho="pequeno" onClick={() => setAberta(true)}>
          Financeiro do job
        </Botao>
      </div>
      {aberta && <JanelaFinanceiroDoJob jobId={jobId} aoFechar={() => setAberta(false)} />}
    </>
  )
}
