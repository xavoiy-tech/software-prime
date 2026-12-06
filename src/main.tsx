import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Route, Routes } from 'react-router'
import { Clientes } from '@/app/clientes/Clientes'
import { Configuracoes } from '@/app/configuracoes/Configuracoes'
import { Executores } from '@/app/executores/Executores'
import { Externos } from '@/app/externos/Externos'
import { Login } from '@/app/Login'
import { EmConstrucao, Shell } from '@/app/Shell'
import { AvisoProvider } from '@/app/ui'
import { Vitrine } from '@/app/Vitrine'
import { AuthProvider, useAuth } from '@/lib/auth'
import './styles.css'

const queryClient = new QueryClient()

function Rotas() {
  const { carregando, session, pessoa } = useAuth()
  if (carregando) return null
  if (!session) return <Login />
  if (!pessoa) {
    return (
      <main className="login">
        <section className="card login-card">
          <p>Seu usuário ainda não está ligado a uma pessoa da equipe. Fale com a coordenação.</p>
        </section>
      </main>
    )
  }

  return (
    <Routes>
      <Route element={<Shell />}>
        <Route index element={<EmConstrucao titulo="Visão Geral" />} />
        <Route path="orcamentos" element={<EmConstrucao titulo="Orçamentos" />} />
        <Route path="jobs" element={<EmConstrucao titulo="Jobs" />} />
        <Route path="calendario" element={<EmConstrucao titulo="Calendário" />} />
        <Route path="executores" element={<Executores />} />
        {/* A própria tela devolve quem não é coordenação nem financeiro para o início */}
        <Route path="externos" element={<Externos />} />
        <Route path="financeiro" element={<EmConstrucao titulo="Financeiro" />} />
        {/* A própria tela devolve quem não é coordenação, comercial nem financeiro para o início */}
        <Route path="clientes" element={<Clientes />} />
        <Route path="arquivo" element={<EmConstrucao titulo="Arquivo" />} />
        {/* A própria tela devolve quem não é coordenação para o início */}
        <Route path="configuracoes" element={<Configuracoes />} />
        {pessoa.perfil === 'coordenacao' && <Route path="vitrine" element={<Vitrine />} />}
        <Route path="*" element={<EmConstrucao titulo="Página não encontrada" />} />
      </Route>
    </Routes>
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <AvisoProvider>
          <BrowserRouter>
            <Rotas />
          </BrowserRouter>
        </AvisoProvider>
      </AuthProvider>
    </QueryClientProvider>
  </StrictMode>,
)
