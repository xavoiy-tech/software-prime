import { type ReactNode, type RefObject, useEffect, useState } from 'react'
import { NavLink, useLocation } from 'react-router'
import { MeuEmailDeRecuperacao } from '@/app/acessos/MeuEmailDeRecuperacao'
import { TrocarMinhaSenha } from '@/app/acessos/TrocarMinhaSenha'
import { Sino } from '@/app/avisos/Sino'
import { SeletorTema } from '@/app/ui'
import { SeletorVerComo } from '@/app/VerComo'
import { type GrupoDeMenu, type ItemDeMenu, iniciaisDoNome, temFilhos, titulosDosGrupos } from '@/domain/menuLateral'
import { podeUsarVerComo } from '@/domain/verComo'
import { useAuth } from '@/lib/auth'
import {
  IconeAcessos,
  IconeDoMenu,
  IconeEmail,
  IconeFechar,
  IconeMenu,
  IconeRecolher,
  IconeSair,
  IconeSenha,
  IconeSeta,
} from './IconesDoMenu'
import './menu.css'

/** Sino da pessoa vista. Monta em um único lugar: na barra (computador) ou na faixa de cima (celular). */
function SinoDaPessoa() {
  const { pessoa, verComo } = useAuth()
  // Sem `key` o sino guardaria a janela aberta da outra pessoa ao trocar
  return pessoa ? <Sino key={pessoa.id} pessoa={pessoa} verComo={verComo !== null} /> : null
}

interface ItensProps {
  itens: ItemDeMenu[]
  recolhida: boolean
  numeroDoItem?: (rota: string) => ReactNode
  aoEscolher: () => void
  aoExpandir: () => void
}

function Itens({ itens, recolhida, numeroDoItem, aoEscolher, aoExpandir }: ItensProps) {
  return (
    <ul className="barra-lista">
      {itens.map((item) => (
        <li key={item.rota}>
          {temFilhos(item) ? (
            <ItemComFilhos
              item={item}
              recolhida={recolhida}
              numeroDoItem={numeroDoItem}
              aoEscolher={aoEscolher}
              aoExpandir={aoExpandir}
            />
          ) : (
            <NavLink
              to={item.rota}
              end={item.rota === '/'}
              className="barra-item"
              onClick={aoEscolher}
              title={recolhida ? item.nome : undefined}
            >
              <IconeDoMenu rota={item.rota} />
              <span className={recolhida ? 'so-leitor' : 'barra-rotulo'}>{item.nome}</span>
              {numeroDoItem?.(item.rota)}
            </NavLink>
          )}
        </li>
      ))}
    </ul>
  )
}

function ItemComFilhos({
  item,
  recolhida,
  numeroDoItem,
  aoEscolher,
  aoExpandir,
}: Omit<ItensProps, 'itens'> & { item: ItemDeMenu }) {
  const { pathname } = useLocation()
  const temAtivo = (item.filhos ?? []).some((f) => f.rota === pathname)
  const [aberto, setAberto] = useState(temAtivo)
  const mostrar = aberto && !recolhida

  return (
    <>
      <button
        type="button"
        className="barra-item"
        aria-expanded={mostrar}
        // Recolhida não há onde listar os subitens: o clique expande a barra.
        onClick={() => (recolhida ? aoExpandir() : setAberto(!aberto))}
        title={recolhida ? item.nome : undefined}
      >
        <IconeDoMenu rota={item.rota} />
        <span className={recolhida ? 'so-leitor' : 'barra-rotulo'}>{item.nome}</span>
        {!recolhida && <IconeSeta aberta={mostrar} />}
      </button>
      {mostrar && (
        <Itens
          itens={item.filhos ?? []}
          recolhida={false}
          numeroDoItem={numeroDoItem}
          aoEscolher={aoEscolher}
          aoExpandir={aoExpandir}
        />
      )}
    </>
  )
}

interface BarraProps {
  grupos: GrupoDeMenu[]
  /** Barra estreita, só ícones. No celular a barra é sempre completa. */
  recolhida: boolean
  /** Celular: a barra aparece como gaveta por cima do conteúdo. */
  gaveta: boolean
  aoAlternar: () => void
  aoFechar: () => void
  numeroDoItem?: (rota: string) => ReactNode
  botaoFecharRef: RefObject<HTMLButtonElement | null>
}

/** Barra lateral de navegação (T-134). Os itens vêm de `menuLateral`; esconder item não é permissão. */
export function BarraLateral({
  grupos,
  recolhida,
  gaveta,
  aoAlternar,
  aoFechar,
  numeroDoItem,
  botaoFecharRef,
}: BarraProps) {
  const { pessoa, eu, verComo, sair } = useAuth()
  const soIcones = recolhida && !gaveta
  const rotulo = soIcones ? 'so-leitor' : 'barra-rotulo'
  const [trocandoSenha, setTrocandoSenha] = useState(false)
  const [mudandoEmail, setMudandoEmail] = useState(false)

  // No celular, ao abrir a barra o foco vai para dentro dela.
  useEffect(() => {
    if (gaveta) botaoFecharRef.current?.focus()
  }, [gaveta, botaoFecharRef])

  // Esc fecha a gaveta.
  useEffect(() => {
    if (!gaveta) return
    const aoApertar = (e: KeyboardEvent) => {
      if (e.key === 'Escape') aoFechar()
    }
    document.addEventListener('keydown', aoApertar)
    return () => document.removeEventListener('keydown', aoApertar)
  }, [gaveta, aoFechar])

  return (
    <>
      {gaveta && <div className="barra-fundo" onClick={aoFechar} aria-hidden="true" />}
      <aside
        id="barra-lateral"
        {...(gaveta ? { role: 'dialog', 'aria-modal': true, 'aria-label': 'Menu' } : {})}
        className={['barra', soIcones && 'recolhida', gaveta && 'gaveta'].filter(Boolean).join(' ')}
      >
        <div className="barra-topo">
          <span className="barra-logo">
            <img src="/logo.png" alt="Prime Translations" />
          </span>
          {gaveta ? (
            <button
              type="button"
              className="barra-icone"
              ref={botaoFecharRef}
              onClick={aoFechar}
              aria-label="Fechar menu"
            >
              <IconeFechar />
            </button>
          ) : (
            <button
              type="button"
              className="barra-icone"
              onClick={aoAlternar}
              aria-expanded={!recolhida}
              aria-controls="barra-lateral"
              aria-label="Menu lateral"
              title={recolhida ? 'Expandir' : 'Recolher'}
            >
              <IconeRecolher recolhida={recolhida} />
            </button>
          )}
        </div>

        <nav className="abas barra-menu" aria-label="Menu principal">
          {titulosDosGrupos(grupos).map((g, i) => (
            <div key={g.titulo ?? i} className="barra-grupo">
              {g.titulo && <p className="barra-grupo-titulo">{g.titulo}</p>}
              <Itens
                itens={g.itens}
                recolhida={soIcones}
                numeroDoItem={numeroDoItem}
                aoEscolher={gaveta ? aoFechar : () => {}}
                aoExpandir={aoAlternar}
              />
            </div>
          ))}
        </nav>

        <div className="barra-rodape">
          <div className="barra-acoes">
            {/* No celular o sino fica na faixa de cima */}
            {!gaveta && <SinoDaPessoa />}
            {!soIcones && <SeletorTema />}
          </div>
          {/* "Ver como": só quem é coordenação de verdade, mesmo vendo como outra pessoa (T-102) */}
          {!soIcones && podeUsarVerComo(eu?.perfil) && <SeletorVerComo />}
          <div className="barra-pessoa" title={soIcones ? pessoa?.nome : undefined}>
            <span className="barra-iniciais" aria-hidden="true">
              {iniciaisDoNome(pessoa?.nome)}
            </span>
            <span className={soIcones ? 'so-leitor' : 'barra-nome'}>{pessoa?.nome}</span>
          </div>
          {/* Gestão de logins: só coordenação (pelo perfil visto, como a rota); não é aba (T-19) */}
          {pessoa?.perfil === 'coordenacao' && (
            <NavLink
              to="/acessos"
              className="barra-item"
              onClick={gaveta ? aoFechar : undefined}
              title={soIcones ? 'Acessos' : undefined}
            >
              <IconeAcessos />
              <span className={rotulo}>Acessos</span>
            </NavLink>
          )}
          {/* Só a própria senha, e nunca no "Ver como" (T-152 C4) */}
          {eu && !verComo && (
            <button
              type="button"
              className="barra-item"
              // No celular a janela abre por cima da gaveta: fechar a gaveta desmontaria a janela junto.
              onClick={() => setTrocandoSenha(true)}
              title={soIcones ? 'Trocar minha senha' : undefined}
            >
              <IconeSenha />
              <span className={rotulo}>Trocar minha senha</span>
            </button>
          )}
          {/* Só o próprio e-mail de recuperação, e nunca no "Ver como" (T-182) */}
          {eu && !verComo && (
            <button
              type="button"
              className="barra-item"
              onClick={() => setMudandoEmail(true)}
              title={soIcones ? 'Meu e-mail de recuperação' : undefined}
            >
              <IconeEmail />
              <span className={rotulo}>Meu e-mail de recuperação</span>
            </button>
          )}
          <button type="button" className="barra-item" onClick={sair} title={soIcones ? 'Sair' : undefined}>
            <IconeSair />
            <span className={rotulo}>Sair</span>
          </button>
        </div>
      </aside>
      {trocandoSenha && !verComo && <TrocarMinhaSenha aoFechar={() => setTrocandoSenha(false)} />}
      {mudandoEmail && !verComo && <MeuEmailDeRecuperacao aoFechar={() => setMudandoEmail(false)} />}
    </>
  )
}

interface FaixaProps {
  aberta: boolean
  aoAbrir: () => void
  botaoMenuRef: RefObject<HTMLButtonElement | null>
}

/** Celular: faixa fina no alto com o botão de menu, o logo e o sino. */
export function FaixaEstreita({ aberta, aoAbrir, botaoMenuRef }: FaixaProps) {
  return (
    <div className="faixa-estreita">
      <button
        type="button"
        className="barra-icone"
        ref={botaoMenuRef}
        onClick={aoAbrir}
        aria-label="Abrir menu"
        aria-expanded={aberta}
      >
        <IconeMenu />
      </button>
      <img src="/logo.png" alt="Prime Translations" className="faixa-estreita-logo" />
      <SinoDaPessoa />
    </div>
  )
}
