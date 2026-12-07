import { CadastroEquipe } from '@/app/equipe/CadastroEquipe'
import { EmConstrucao } from '@/app/Shell'
import { temMeusServicos } from '@/domain/job/meusServicos'
import { useAuth } from '@/lib/auth'
import { MeusServicos } from './MeusServicos'

/**
 * Aba Executores. Coordenação: cadastro da equipe interna (como no protótipo, vExec + vEq).
 * Executor: "Meus serviços" (T-79). Os demais perfis não têm a aba.
 */
export function Executores() {
  const { pessoa } = useAuth()
  if (pessoa?.perfil === 'coordenacao') return <CadastroEquipe />
  if (pessoa && temMeusServicos(pessoa)) return <MeusServicos pessoa={pessoa} />
  return <EmConstrucao titulo="Executores" />
}
