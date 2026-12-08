import { NavLink } from 'react-router'
import { Sino } from '@/app/avisos/Sino'
import { TelaAtual } from '@/app/TelaAtual'
import { Botao, SeletorTema } from '@/app/ui'
import { AvisoDeBloqueio, FaixaVerComo, SeletorVerComo } from '@/app/VerComo'
import { contarFollowUpsVencidos } from '@/domain/clientes'
import { hoje } from '@/domain/diasUteis'
import { abasDoPerfil } from '@/domain/menu'
import { podeUsarVerComo } from '@/domain/verComo'
import { useAuth } from '@/lib/auth'
import { useClientes } from '@/lib/clientes'

/** Número na aba Clientes. Só monta para quem tem a aba; sem a leitura, ou com zero, não aparece. */
function ContadorDeFollowUp() {
  const clientes = useClientes()
  const vencidos = contarFollowUpsVencidos(clientes.data ?? [], hoje())
  if (vencidos === 0) return null
  return (
    <span className="aba-numero" title="Follow-ups vencidos">
      {vencidos}
    </span>
  )
}

export function Shell() {
  const { pessoa, eu, verComo, sair } = useAuth()
  const abas = abasDoPerfil(pessoa?.perfil)

  return (
    <>
      <AvisoDeBloqueio />
      {verComo && <FaixaVerComo nome={verComo.nome} />}
      <header className="topo">
        <img src="/logo.png" alt="Prime Translations" className="topo-logo" />
        <nav className="abas">
          {abas.map((a) => (
            <NavLink key={a.rota} to={a.rota} end={a.rota === '/'}>
              {a.nome}
              {a.rota === '/clientes' && <ContadorDeFollowUp />}
            </NavLink>
          ))}
        </nav>
        <div className="quem">
          <SeletorTema />
          {/* "Ver como": só quem é coordenação de verdade, mesmo vendo como outra pessoa (T-102) */}
          {podeUsarVerComo(eu?.perfil) && <SeletorVerComo />}
          {/* Sem `key` o sino guardaria a janela aberta da outra pessoa ao trocar */}
          {pessoa && <Sino key={pessoa.id} pessoa={pessoa} verComo={verComo !== null} />}
          {/* Gestão de logins: só coordenação (pelo perfil visto, como a rota); não é aba (T-19) */}
          {pessoa?.perfil === 'coordenacao' && <NavLink to="/acessos">Acessos</NavLink>}
          <span>{pessoa?.nome}</span>
          <Botao tamanho="pequeno" onClick={sair}>
            Sair
          </Botao>
        </div>
      </header>
      <main className="conteudo">
        <TelaAtual />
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
