import { useEffect } from 'react'
import { useNavigate } from 'react-router'
import { Botao, useAviso } from '@/app/ui'
import { paginaInicial } from '@/domain/menu'
import { MENSAGEM_VER_COMO, pessoasParaVerComo } from '@/domain/verComo'
import { useAuth } from '@/lib/auth'
import { usePessoasDoVerComo } from '@/lib/equipe'
import { aoBloquear } from '@/lib/verComo'

// "Ver como" (T-102, N-70): a coordenação escolhe uma pessoa da equipe e vê o sistema como ela, sem gravar nada.
// Protótipo: seletor l. 632, faixa `vcbar` l. 633, `vcSair` l. 1649.

/** Seletor "Ver como…" no alto. Quem mostra é o Shell, só para quem é coordenação de verdade. */
export function SeletorVerComo() {
  const { eu, verComo, entrarVerComo, sairVerComo } = useAuth()
  const pessoas = usePessoasDoVerComo(true)
  const navegar = useNavigate()
  const lista = eu ? pessoasParaVerComo(pessoas.data ?? [], eu.id) : []

  function escolher(id: string) {
    const p = lista.find((x) => x.id === id)
    if (!p) {
      sairVerComo()
      return
    }
    entrarVerComo({ id: p.id, nome: p.nome, perfil: p.perfil })
    navegar(paginaInicial(p.perfil))
  }

  return (
    <select
      className="ver-como"
      aria-label="Ver o sistema como"
      value={verComo?.id ?? ''}
      onChange={(e) => escolher(e.target.value)}
    >
      <option value="">Ver como…</option>
      {lista.map((p) => (
        <option key={p.id} value={p.id}>
          {p.nome}
        </option>
      ))}
    </select>
  )
}

/** Faixa amarela fixa no alto enquanto o modo está ligado. */
export function FaixaVerComo({ nome }: { nome: string }) {
  const { sairVerComo } = useAuth()
  return (
    <div className="faixa-ver-como" role="status">
      <span>
        Você está vendo o sistema como <b>{nome}</b>. Nada é salvo neste modo.
      </span>
      <Botao tamanho="pequeno" onClick={sairVerComo}>
        Voltar a ser eu
      </Botao>
    </div>
  )
}

/** Aviso rápido a cada gravação barrada pelo modo. */
export function AvisoDeBloqueio() {
  const { avisar } = useAviso()
  useEffect(() => aoBloquear(() => avisar(MENSAGEM_VER_COMO)), [avisar])
  return null
}
