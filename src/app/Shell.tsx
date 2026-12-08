import { NavLink, Outlet } from 'react-router'
import { Sino } from '@/app/avisos/Sino'
import { Botao, SeletorTema } from '@/app/ui'
import { abasDoPerfil } from '@/domain/menu'
import { useAuth } from '@/lib/auth'

export function Shell() {
  const { pessoa, sair } = useAuth()
  const abas = abasDoPerfil(pessoa?.perfil)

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
