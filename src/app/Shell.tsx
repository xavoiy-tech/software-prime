import { NavLink, Outlet } from 'react-router'
import { Sino } from '@/app/avisos/Sino'
import { Botao, SeletorTema } from '@/app/ui'
import { PERFIS_DO_CALENDARIO } from '@/domain/calendario'
import { TITULO_MEUS_SERVICOS, temMeusServicos } from '@/domain/job/meusServicos'
import { type Perfil, useAuth } from '@/lib/auth'

interface Aba {
  rota: string
  nome: string
  perfis: readonly Perfil[]
}

// Abas do protótipo. Cada perfil vê só o que interessa a ele (docs/03 e docs/09).
const ABAS: Aba[] = [
  { rota: '/', nome: 'Visão Geral', perfis: ['coordenacao', 'comercial', 'financeiro'] },
  { rota: '/orcamentos', nome: 'Orçamentos', perfis: ['coordenacao', 'comercial', 'financeiro'] },
  { rota: '/jobs', nome: 'Jobs', perfis: ['coordenacao', 'comercial', 'financeiro'] },
  { rota: '/calendario', nome: 'Calendário', perfis: PERFIS_DO_CALENDARIO },
  { rota: '/executores', nome: 'Executores', perfis: ['coordenacao', 'executor'] },
  { rota: '/externos', nome: 'Externos', perfis: ['coordenacao', 'financeiro'] },
  { rota: '/financeiro', nome: 'Financeiro', perfis: ['coordenacao', 'financeiro'] },
  { rota: '/clientes', nome: 'Clientes', perfis: ['coordenacao', 'comercial', 'financeiro'] },
  { rota: '/arquivo', nome: 'Arquivo', perfis: ['coordenacao', 'comercial', 'financeiro'] },
  { rota: '/configuracoes', nome: 'Configurações', perfis: ['coordenacao'] },
]

export function Shell() {
  const { pessoa, sair } = useAuth()
  // Para quem tem "Meus serviços", a aba Executores leva esse nome e é a única (T-79).
  const abas = ABAS.filter((a) => pessoa && a.perfis.includes(pessoa.perfil)).map((a) =>
    a.rota === '/executores' && temMeusServicos(pessoa) ? { ...a, nome: TITULO_MEUS_SERVICOS } : a,
  )

  return (
    <>
      <header className="topo">
        <img src="/logo.png" alt="Prime Translations" className="topo-logo" />
        <nav className="abas">
          {abas.map((a) => (
            <NavLink key={a.rota} to={a.rota} end={a.rota === '/'}>
              {a.nome}
            </NavLink>
          ))}
        </nav>
        <div className="quem">
          <SeletorTema />
          {pessoa && <Sino pessoa={pessoa} />}
          {/* Gestão de logins: só coordenação; não é aba (T-19) */}
          {pessoa?.perfil === 'coordenacao' && <NavLink to="/acessos">Acessos</NavLink>}
          <span>{pessoa?.nome}</span>
          <Botao tamanho="pequeno" onClick={sair}>
            Sair
          </Botao>
        </div>
      </header>
      <main className="conteudo">
        <Outlet />
      </main>
    </>
  )
}

export function EmConstrucao({ titulo }: { titulo: string }) {
  return (
    <section className="card">
      <h1>{titulo}</h1>
    </section>
  )
}
