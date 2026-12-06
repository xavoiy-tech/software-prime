import { createContext, type ReactNode, useCallback, useContext, useEffect, useRef, useState } from 'react'

type Avisar = (texto: string) => void

const AvisoContext = createContext<Avisar | null>(null)

const DURACAO_MS = 2600

/** Aviso rápido embaixo, centralizado, que some sozinho (protótipo toast). */
export function AvisoProvider({ children }: { children: ReactNode }) {
  const [texto, setTexto] = useState('')
  const [visivel, setVisivel] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)

  const avisar = useCallback<Avisar>((t) => {
    setTexto(t)
    setVisivel(true)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setVisivel(false), DURACAO_MS)
  }, [])

  useEffect(() => () => clearTimeout(timer.current), [])

  return (
    <AvisoContext.Provider value={avisar}>
      {children}
      <div className={visivel ? 'aviso on' : 'aviso'} role="status" aria-live="polite">
        {visivel ? texto : ''}
      </div>
    </AvisoContext.Provider>
  )
}

export function useAviso(): { avisar: Avisar } {
  const avisar = useContext(AvisoContext)
  if (!avisar) throw new Error('useAviso precisa estar dentro de <AvisoProvider>')
  return { avisar }
}
