import { Navigate } from 'react-router'
import { temMeusServicos } from '@/domain/job/meusServicos'
import { useAuth } from '@/lib/auth'
import { ExecutoresDaCoordenacao } from './ExecutoresDaCoordenacao'
import { MeusServicos } from './MeusServicos'

/**
 * Aba Executores. Coordenação: resumo da equipe, trabalho de cada pessoa, processos sem executor e cadastro (T-82).
 * Executor: "Meus serviços" (T-79). Os demais perfis não têm a aba e voltam ao início (T-101).
 */
export function Executores() {
  const { pessoa } = useAuth()
  if (pessoa?.perfil === 'coordenacao') return <ExecutoresDaCoordenacao eu={pessoa} />
  if (pessoa && temMeusServicos(pessoa)) return <MeusServicos pessoa={pessoa} />
  return <Navigate to="/" replace />
}
