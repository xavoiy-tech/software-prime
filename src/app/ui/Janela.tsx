import { type MouseEvent, type ReactNode, useEffect, useRef, useState } from 'react'
import { AVISO_ESC, cliqueForaFecha, criarControleEsc, ESC_CONFIRMA_MS } from '@/domain/janela'
import { Botao } from './Botao'
import { registrarJanelaAberta } from './janelasAbertas'

export interface JanelaProps {
  aberta: boolean
  aoFechar: () => void
  titulo: ReactNode
  children: ReactNode
  /** Há mudança não salva que não passou por campo (ex.: botões ↑↓): o Esc avisa antes de fechar. */
  alterado?: boolean
}

const CAMPOS = 'input:not([type=hidden]),textarea,select'

function foraDaCaixa(d: HTMLDialogElement, e: MouseEvent): boolean {
  if (e.target !== d) return false
  const r = d.getBoundingClientRect()
  return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom
}

/**
 * Ficha em janela (até 1040px, fundo escurecido); o foco volta a quem abriu.
 * Fecha pelo botão "Fechar". Esc fecha, mas se algo foi digitado o primeiro Esc só avisa
 * e o segundo fecha. Clique fora fecha só janela sem formulário.
 */
export function Janela({ aberta, aoFechar, titulo, children, alterado: alteradoPorFora = false }: JanelaProps) {
  const ref = useRef<HTMLDialogElement>(null)
  const anterior = useRef<HTMLElement | null>(null)
  const alterado = useRef(false)
  const esc = useRef(criarControleEsc())
  const apertouFora = useRef(false)
  const [aviso, setAviso] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)

  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (aberta && !d.open) {
      anterior.current = document.activeElement as HTMLElement | null
      alterado.current = false
      esc.current.reiniciar()
      setAviso(false)
      d.showModal()
      registrarJanelaAberta(d)
    } else if (!aberta && d.open) {
      d.close()
    }
  }, [aberta])

  // ao desmontar aberta, devolve o foco
  useEffect(
    () => () => {
      clearTimeout(timer.current)
      anterior.current?.focus()
    },
    [],
  )

  function apertarEsc() {
    if (esc.current.apertar(alterado.current || alteradoPorFora) === 'fechar') {
      aoFechar()
      return
    }
    setAviso(true)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setAviso(false), ESC_CONFIRMA_MS)
  }

  return (
    <dialog
      ref={ref}
      className="janela"
      onClose={() => {
        clearTimeout(timer.current)
        setAviso(false)
        anterior.current?.focus()
        anterior.current = null
        if (aberta) aoFechar()
      }}
      // tabIndex -1: clicar numa área vazia (título, margem) mantém o foco dentro da janela
      tabIndex={-1}
      // Esc com o foco fora dos campos chega como `cancel` do navegador
      onCancel={(e) => {
        e.preventDefault()
        apertarEsc()
      }}
      // Esc com o foco dentro da janela; o preventDefault evita que o `cancel` conte de novo
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return
        e.preventDefault()
        apertarEsc()
      }}
      onInput={() => {
        alterado.current = true
      }}
      // onChange cobre select e caixas de marcar; nos campos de texto repete o onInput
      onChange={() => {
        alterado.current = true
      }}
      onMouseDown={(e) => {
        apertouFora.current = !!ref.current && foraDaCaixa(ref.current, e)
      }}
      onClick={(e) => {
        const d = ref.current
        if (!d || !apertouFora.current || !foraDaCaixa(d, e)) return
        apertouFora.current = false
        if (cliqueForaFecha(!!d.querySelector(CAMPOS))) aoFechar()
      }}
    >
      <header className="janela-topo">
        <h2>{titulo}</h2>
        <Botao tamanho="pequeno" onClick={aoFechar}>
          Fechar
        </Botao>
      </header>
      {children}
      <div className={aviso ? 'aviso on' : 'aviso'} role="status" aria-live="polite">
        {aviso ? AVISO_ESC : ''}
      </div>
    </dialog>
  )
}
