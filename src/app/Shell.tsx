import { useCallback, useEffect, useRef, useState } from 'react'
import { BarraLateral, FaixaEstreita } from '@/app/menu/BarraLateral'
import { TelaAtual } from '@/app/TelaAtual'
import { AvisoDeBloqueio, FaixaVerComo } from '@/app/VerComo'
import { contarFollowUpsVencidos } from '@/domain/clientes'
import { hoje } from '@/domain/diasUteis'
import { menuLateral } from '@/domain/menuLateral'
import { useAuth } from '@/lib/auth'
import { useClientes } from '@/lib/clientes'
import { guardarMenuRecolhido, menuEstaRecolhido } from '@/lib/menuRecolhido'
import { useTelaEstreita } from '@/lib/useTelaEstreita'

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

/** Casca da página (T-134): barra lateral à esquerda e, ao lado, a faixa do "Ver como" e o conteúdo. */
function Casca() {
  const { pessoa, eu, verComo } = useAuth()
  const grupos = menuLateral(pessoa?.perfil)
  const estreita = useTelaEstreita()
  // A preferência é de quem está de fato no teclado (`eu`), não da pessoa vista no "Ver como" (T-102)
  const [recolhida, setRecolhida] = useState(() => (eu ? menuEstaRecolhido(eu.id) : false))
  const [gaveta, setGaveta] = useState(false)
  const botaoMenuRef = useRef<HTMLButtonElement>(null)
  const botaoFecharRef = useRef<HTMLButtonElement>(null)
  const gavetaAberta = estreita && gaveta

  function alternar() {
    const novo = !recolhida
    setRecolhida(novo)
    if (eu) guardarMenuRecolhido(eu.id, novo)
  }

  const fechar = useCallback(() => setGaveta(false), [])

  // Ao girar para a tela larga a gaveta não reabre sozinha na volta
  useEffect(() => {
    if (!estreita) setGaveta(false)
  }, [estreita])

  // Ao fechar a gaveta o foco volta ao botão de menu (depois que o conteúdo deixa de estar inerte)
  const estavaAberta = useRef(false)
  useEffect(() => {
    if (estavaAberta.current && !gavetaAberta) botaoMenuRef.current?.focus()
    estavaAberta.current = gavetaAberta
  }, [gavetaAberta])

  return (
    <div className={estreita ? 'casca casca-estreita' : 'casca'}>
      <a href="#conteudo" className="pular-conteudo">
        Ir para o conteúdo
      </a>
      <AvisoDeBloqueio />
      {(!estreita || gavetaAberta) && (
        <BarraLateral
          grupos={grupos}
          recolhida={recolhida}
          gaveta={gavetaAberta}
          aoAlternar={alternar}
          aoFechar={fechar}
          numeroDoItem={(rota) => (rota === '/clientes' ? <ContadorDeFollowUp /> : null)}
          botaoFecharRef={botaoFecharRef}
        />
      )}
      {/* Com a gaveta aberta, o que está atrás não recebe foco nem é lido (T-134) */}
      <div className="casca-coluna" inert={gavetaAberta}>
        {estreita && (
          <FaixaEstreita aberta={gavetaAberta} aoAbrir={() => setGaveta(true)} botaoMenuRef={botaoMenuRef} />
        )}
        {verComo && <FaixaVerComo nome={verComo.nome} />}
        <main className="conteudo" id="conteudo" tabIndex={-1}>
          <TelaAtual />
        </main>
      </div>
    </div>
  )
}

export function Shell() {
  const { eu } = useAuth()
  // Trocar de pessoa no mesmo navegador recomeça com a preferência dela
  return <Casca key={eu?.id ?? 'sem-pessoa'} />
}

export function EmConstrucao({ titulo }: { titulo: string }) {
  return (
    <section className="card">
      <h1>{titulo}</h1>
    </section>
  )
}
