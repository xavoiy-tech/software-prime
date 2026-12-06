import { type ReactNode, useEffect, useRef } from 'react'
import { Botao } from './Botao'

export interface JanelaProps {
  aberta: boolean
  aoFechar: () => void
  titulo: ReactNode
  children: ReactNode
}

/** Ficha em janela (até 1040px, fundo escurecido). Fecha com Esc ou "Fechar"; o foco volta a quem abriu. */
export function Janela({ aberta, aoFechar, titulo, children }: JanelaProps) {
  const ref = useRef<HTMLDialogElement>(null)
  const anterior = useRef<HTMLElement | null>(null)

  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (aberta && !d.open) {
      anterior.current = document.activeElement as HTMLElement | null
      d.showModal()
    } else if (!aberta && d.open) {
      d.close()
    }
  }, [aberta])

  // ao desmontar aberta, devolve o foco
  useEffect(() => () => anterior.current?.focus(), [])

  return (
    <dialog
      ref={ref}
      className="janela"
      onClose={() => {
        anterior.current?.focus()
        anterior.current = null
        if (aberta) aoFechar()
      }}
    >
      <header className="janela-topo">
        <h2>{titulo}</h2>
        <Botao tamanho="pequeno" onClick={aoFechar}>
          Fechar
        </Botao>
      </header>
      {children}
    </dialog>
  )
}
