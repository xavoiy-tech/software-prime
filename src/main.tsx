import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router'
import { Acessos } from '@/app/acessos/Acessos'
import { Arquivo } from '@/app/arquivo/Arquivo'
import { Calendario } from '@/app/calendario/Calendario'
import { Clientes } from '@/app/clientes/Clientes'
import { Configuracoes } from '@/app/configuracoes/Configuracoes'
import { Executores } from '@/app/executores/Executores'
import { ExportarDados } from '@/app/exportar/ExportarDados'
import { Externos } from '@/app/externos/Externos'
import { FaixaDeTeste } from '@/app/FaixaDeTeste'
import { Financeiro } from '@/app/financeiro/Financeiro'
import { Jobs } from '@/app/jobs/Jobs'
import { Login } from '@/app/Login'
import { Orcamentos } from '@/app/orcamentos/Orcamentos'
import { VisaoGeral } from '@/app/painel/VisaoGeral'
import { SemCadastro } from '@/app/SemCadastro'
import { EmConstrucao, Shell } from '@/app/Shell'
import { AvisoProvider } from '@/app/ui'
import { LimiteDeErro } from '@/app/ui/LimiteDeErro'
import { Vitrine } from '@/app/Vitrine'
import { paginaInicial } from '@/domain/menu'
import { AuthProvider, useAuth } from '@/lib/auth'
import { OPCOES_PADRAO_DAS_CONSULTAS } from '@/lib/consultas'
import { definirDestino, registrarErro } from '@/lib/erros'
import { enviarErroParaOBanco } from '@/lib/errosNoBanco'
import { aoEstourarGravacao } from '@/lib/tempoMaximo'
import './styles.css'

// Toda falha passa por `registrarErro` (T-10): leitura, gravação, desenho da tela e o que ninguém tratou. O destino é o
// banco (função `registrar_erro`, só a coordenação lê).
definirDestino(enviarErroParaOBanco)
const queryClient = new QueryClient({
  // Validade, volta à aba e repetição das leituras: src/lib/consultas.ts (T-147, T-151).
  defaultOptions: { queries: OPCOES_PADRAO_DAS_CONSULTAS },
  queryCache: new QueryCache({ onError: (erro) => registrarErro(erro, 'leitura') }),
  mutationCache: new MutationCache({ onError: (erro) => registrarErro(erro, 'gravacao') }),
})

// Gravação que estourou o tempo pode ter chegado ao banco: relê as telas para a pessoa ver o que ficou salvo antes de
// tentar de novo (T-147).
aoEstourarGravacao(() => void queryClient.invalidateQueries())

window.addEventListener('error', (evento) => {
  // Sem o objeto do erro são só avisos do navegador, sem o que corrigir.
  if (evento.error) registrarErro(evento.error, 'navegador')
})
window.addEventListener('unhandledrejection', (evento) => registrarErro(evento.reason, 'navegador'))

function Rotas() {
  const { carregando, session, pessoa, cadastro, tentarDeNovo } = useAuth()
  if (carregando) return <SemCadastro estado="carregando" aoTentar={tentarDeNovo} />
  if (!session) return <Login />
  if (!pessoa) return <SemCadastro estado={cadastro} aoTentar={tentarDeNovo} />

  const inicio = paginaInicial(pessoa.perfil)

  return (
    <Routes>
      <Route element={<Shell />}>
        <Route index element={inicio === '/' ? <VisaoGeral /> : <Navigate to={inicio} replace />} />
        {/* A própria tela devolve quem não é coordenação, comercial nem financeiro para o início */}
        <Route path="orcamentos" element={<Orcamentos />} />
        {/* A própria tela devolve quem não é coordenação, comercial nem financeiro para o início */}
        <Route path="jobs" element={<Jobs />} />
        {/* A própria tela devolve quem não é coordenação nem comercial para o início */}
        <Route path="calendario" element={<Calendario />} />
        <Route path="executores" element={<Executores />} />
        {/* A própria tela devolve quem não é coordenação nem financeiro para o início */}
        <Route path="externos" element={<Externos />} />
        {/* A própria tela devolve quem não é coordenação, comercial nem financeiro para o início */}
        <Route path="clientes" element={<Clientes />} />
        {/* A própria tela devolve quem não é coordenação nem financeiro para o início */}
        <Route path="financeiro" element={<Financeiro />} />
        {/* A própria tela devolve quem não é coordenação, comercial nem financeiro para o início */}
        <Route path="arquivo" element={<Arquivo />} />
        {/* A própria tela devolve quem não é coordenação nem financeiro para o início */}
        <Route path="exportar" element={<ExportarDados />} />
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

createRoot(document.getElementById('root')!, {
  onCaughtError: (erro) => registrarErro(erro, 'tela'),
  onUncaughtError: (erro) => registrarErro(erro, 'tela'),
}).render(
  <StrictMode>
    {/* Último recurso, para falha fora das telas (menu, login); cada tela tem o próprio limite no Shell */}
    <LimiteDeErro>
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <AvisoProvider>
            <FaixaDeTeste />
            <BrowserRouter>
              <Rotas />
            </BrowserRouter>
          </AvisoProvider>
        </AuthProvider>
      </QueryClientProvider>
    </LimiteDeErro>
  </StrictMode>,
)
