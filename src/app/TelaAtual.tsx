import { Outlet, useLocation } from 'react-router'
import { LimiteDeErro } from '@/app/ui/LimiteDeErro'

/** A tela da rota, com o menu fora do limite de erro: trocar de aba limpa o aviso de falha (T-10). */
export function TelaAtual() {
  const { pathname } = useLocation()
  return (
    <LimiteDeErro key={pathname}>
      <Outlet />
    </LimiteDeErro>
  )
}
