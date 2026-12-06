import { CadastroEquipe } from '@/app/equipe/CadastroEquipe'
import { EmConstrucao } from '@/app/Shell'
import { useAuth } from '@/lib/auth'

/**
 * Aba Executores. Coordenação: cadastro da equipe interna (como no protótipo, vExec + vEq).
 * Executor: "Meus serviços" (Fase 4). Os demais perfis não têm a aba.
 */
export function Executores() {
  const { pessoa } = useAuth()
  if (pessoa?.perfil === 'coordenacao') return <CadastroEquipe />
  if (pessoa?.perfil === 'executor') return <EmConstrucao titulo="Meus serviços" />
  return <EmConstrucao titulo="Executores" />
}
