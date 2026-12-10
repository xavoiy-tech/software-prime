import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Botao } from './Botao'

type Avisar = (texto: string) => void

interface Avisos {
  /** Resultado que deu certo: aparece e some sozinho. */
  avisar: Avisar
  /** Falha: fica fixa, em vermelho, até a pessoa fechar ou fazer outra coisa (T-147). */
  avisarErro: Avisar
}

const AvisoContext = createContext<Avisos | null>(null)

const DURACAO_MS = 2600

/** Janela (ficha) aberta, a mais recente: a janela de verdade cobre tudo, então o aviso precisa ficar dentro dela. */
function janelaAberta(): HTMLElement | null {
  const abertas = document.querySelectorAll<HTMLElement>('dialog[open]')
  return abertas.length > 0 ? (abertas[abertas.length - 1] ?? null) : null
}

/**
 * Aviso rápido embaixo, centralizado, que some sozinho (protótipo toast), e faixa de falha que fica até ser fechada.
 * Com uma janela aberta, os dois aparecem dentro dela: fora dela ficariam escondidos atrás do fundo escurecido.
 */
export function AvisoProvider({ children }: { children: ReactNode }) {
  const [texto, setTexto] = useState('')
  const [visivel, setVisivel] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const [alvo, setAlvo] = useState<HTMLElement | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)

  const avisar = useCallback<Avisar>((t) => {
    setTexto(t)
    setVisivel(true)
    setErro(null)
    setAlvo(janelaAberta())
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setVisivel(false), DURACAO_MS)
  }, [])

  const avisarErro = useCallback<Avisar>((t) => {
    clearTimeout(timer.current)
    setVisivel(false)
    setErro(t)
    setAlvo(janelaAberta())
  }, [])

  useEffect(() => () => clearTimeout(timer.current), [])

  // Janela que abre ou fecha enquanto o aviso está na tela: o aviso muda para a janela certa.
  const naTela = visivel || erro !== null
  useEffect(() => {
    if (!naTela) return
    const observador = new MutationObserver(() => setAlvo(janelaAberta()))
    observador.observe(document.body, { subtree: true, attributes: true, attributeFilter: ['open'] })
    return () => observador.disconnect()
  }, [naTela])

  const valor = useMemo(() => ({ avisar, avisarErro }), [avisar, avisarErro])

  const faixas = (
    <>
      <div className={visivel ? 'aviso on' : 'aviso'} role="status" aria-live="polite">
        {visivel ? texto : ''}
      </div>
      {erro !== null && (
        <div className="aviso-erro" role="alert">
          <span>{erro}</span>
          <Botao tamanho="pequeno" onClick={() => setErro(null)}>
            Fechar
          </Botao>
        </div>
      )}
    </>
  )

  return (
    <AvisoContext.Provider value={valor}>
      {children}
      {alvo?.isConnected ? createPortal(faixas, alvo) : faixas}
    </AvisoContext.Provider>
  )
}

export function useAviso(): Avisos {
  const avisos = useContext(AvisoContext)
  if (!avisos) throw new Error('useAviso precisa estar dentro de <AvisoProvider>')
  return avisos
}
