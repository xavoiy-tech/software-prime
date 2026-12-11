import { Navigate } from 'react-router'
import { podeVerFinanceiro } from '@/domain/menu'
import { useAuth } from '@/lib/auth'
import { ClientesAReceber } from './ClientesAReceber'
import { ContasAPagar } from './ContasAPagar'
import { FluxoPrevisto } from './FluxoPrevisto'
import { ResumoEProjecao } from './ResumoEProjecao'

/**
 * Aba Financeiro (T-87 D2): só coordenação e financeiro (a RLS garante no banco). Nasce com "Clientes (a receber)";
 * a T-89 C acrescentou "Custos e fornecedores (a pagar)" e a T-90 C, "Resumo e projeção" (a primeira), cada uma como seção
 * própria; a T-92 C acrescentou "Fluxo previsto" (a última, por usar as duas anteriores).
 */
export function Financeiro() {
  const { pessoa } = useAuth()
  if (!pessoa || !podeVerFinanceiro(pessoa.perfil)) return <Navigate to="/" replace />
  return (
    <>
      <div className="cabecalho-tela">
        <h1>Financeiro</h1>
      </div>
      <section aria-label="Resumo e projeção">
        <h2>Resumo e projeção</h2>
        <ResumoEProjecao />
      </section>
      <section aria-label="Clientes (a receber)">
        <h2>Clientes (a receber)</h2>
        <ClientesAReceber />
      </section>
      <section aria-label="Custos e fornecedores (a pagar)">
        <h2>Custos e fornecedores (a pagar)</h2>
        <ContasAPagar />
      </section>
      <section aria-label="Fluxo previsto">
        <h2>Fluxo previsto</h2>
        <FluxoPrevisto />
      </section>
    </>
  )
}
