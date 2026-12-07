import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router'
import { Acessos } from '@/app/acessos/Acessos'
import { Arquivo } from '@/app/arquivo/Arquivo'
import { Calendario } from '@/app/calendario/Calendario'
import { Clientes } from '@/app/clientes/Clientes'
import { Configuracoes } from '@/app/configuracoes/Configuracoes'
import { Executores } from '@/app/executores/Executores'
import { Externos } from '@/app/externos/Externos'
import { Jobs } from '@/app/jobs/Jobs'
import { Login } from '@/app/Login'
import { Orcamentos } from '@/app/orcamentos/Orcamentos'
import { VisaoGeral } from '@/app/painel/VisaoGeral'
import { EmConstrucao, Shell } from '@/app/Shell'
import { AvisoProvider } from '@/app/ui'
import { Vitrine } from '@/app/Vitrine'
import { temMeusServicos } from '@/domain/job/meusServicos'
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
          {/* Sem pessoa visível: login sem vínculo, pessoa desativada ou acesso desativado (RLS) */}
          <p>Seu acesso não está ativo. Fale com a coordenação.</p>
        </section>
      </main>
    )
  }

  // O executor só tem "Meus serviços": o início e as páginas ainda vazias levam a ela (T-79 R1).
  const emConstrucao = (titulo: string) =>
    temMeusServicos(pessoa) ? <Navigate to="/executores" replace /> : <EmConstrucao titulo={titulo} />

  return (
    <Routes>
      <Route element={<Shell />}>
        <Route index element={temMeusServicos(pessoa) ? <Navigate to="/executores" replace /> : <VisaoGeral />} />
        {/* A própria tela devolve quem não é coordenação, comercial nem financeiro para o início */}
        <Route path="orcamentos" element={<Orcamentos />} />
        {/* A própria tela devolve quem não é coordenação, comercial nem financeiro para o início */}
        <Route path="jobs" element={<Jobs />} />
        {/* A própria tela devolve quem não é coordenação nem comercial para o início */}
        <Route path="calendario" element={<Calendario />} />
        <Route path="executores" element={<Executores />} />
        {/* A própria tela devolve quem não é coordenação nem financeiro para o início */}
        <Route path="externos" element={<Externos />} />
        <Route path="financeiro" element={emConstrucao('Financeiro')} />
        {/* A própria tela devolve quem não é coordenação, comercial nem financeiro para o início */}
        <Route path="clientes" element={<Clientes />} />
        {/* A própria tela devolve quem não é coordenação, comercial nem financeiro para o início */}
        <Route path="arquivo" element={<Arquivo />} />
        {/* A própria tela devolve quem não é coordenação para o início */}
        <Route path="configuracoes" element={<Configuracoes />} />
        {pessoa.perfil === 'coordenacao' && <Route path="vitrine" element={<Vitrine />} />}
        {/* Só coordenação; para os demais cai em "Página não encontrada" */}
        {pessoa.perfil === 'coordenacao' && <Route path="acessos" element={<Acessos />} />}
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
