import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { createPortal } from 'react-dom'
import { Botao } from './Botao'
import { janelaDoTopo } from './janelasAbertas'

type Avisar = (texto: string) => void

interface Avisos {
  /** Resultado que deu certo: aparece e some sozinho. */
  avisar: Avisar
  /** Falha: fica fixa, em vermelho, até a pessoa fechar (T-147). Um aviso de sucesso de outra ação não a apaga. */
  avisarErro: Avisar
}

const AvisoContext = createContext<Avisos | null>(null)

const DURACAO_MS = 2600

/**
 * Aviso rápido embaixo, centralizado, que some sozinho (protótipo toast), e faixa de falha que fica até ser fechada.
 * Com uma janela aberta, os dois aparecem dentro da do topo: fora dela ficariam escondidos atrás do fundo escurecido.
 * Se essa janela fecha ou sai da página (o caso comum: salvar e fechar), o aviso volta para a página e continua.
 */
export function AvisoProvider({ children }: { children: ReactNode }) {
  const [texto, setTexto] = useState('')
  const [visivel, setVisivel] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const [alvo, setAlvo] = useState<HTMLElement | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const focoAnterior = useRef<HTMLElement | null>(null)

  const avisar = useCallback<Avisar>((t) => {
    setTexto(t)
    setVisivel(true)
    setAlvo(janelaDoTopo())
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setVisivel(false), DURACAO_MS)
  }, [])

  const avisarErro = useCallback<Avisar>((t) => {
    if (document.activeElement instanceof HTMLElement) focoAnterior.current = document.activeElement
    setErro(t)
    setAlvo(janelaDoTopo())
  }, [])

  const fecharErro = useCallback(() => {
    setErro(null)
    // O botão "Fechar" some: o foco volta para onde estava (quem usa teclado não perde o lugar).
    const antes = focoAnterior.current
    focoAnterior.current = null
    if (antes?.isConnected) antes.focus()
  }, [])

  useEffect(() => () => clearTimeout(timer.current), [])

  const naTela = visivel || erro !== null

  // Depois de cada desenho: a janela do topo mudou (abriu outra, a do aviso fechou ou foi removida da página)?
  // Cobre o caso de o aviso e o fechamento da ficha acontecerem no mesmo instante.
  useLayoutEffect(() => {
    const topo = naTela ? janelaDoTopo() : null
    if (topo !== alvo) setAlvo(topo)
  })

  // E entre um desenho e outro: janela que abre, fecha ou sai da página com o aviso na tela.
  useEffect(() => {
    if (!naTela) return
    const observador = new MutationObserver(() => setAlvo(janelaDoTopo()))
    observador.observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['open'],
    })
    return () => observador.disconnect()
  }, [naTela])

  const valor = useMemo(() => ({ avisar, avisarErro }), [avisar, avisarErro])
  const naJanela = alvo?.isConnected === true

  const faixas = (
    <>
      <div
        className={`${visivel ? 'aviso on' : 'aviso'}${naJanela ? ' na-janela' : ''}`}
        role="status"
        aria-live="polite"
      >
        {visivel ? texto : ''}
      </div>
      {erro !== null && (
        <div className="aviso-erro" role="alert">
          <span>{erro}</span>
          <Botao tamanho="pequeno" onClick={fecharErro}>
            Fechar
          </Botao>
        </div>
      )}
    </>
  )

  return (
    <AvisoContext.Provider value={valor}>
      {children}
      {naJanela && alvo ? createPortal(faixas, alvo) : faixas}
    </AvisoContext.Provider>
  )
}

export function useAviso(): Avisos {
  const avisos = useContext(AvisoContext)
  if (!avisos) throw new Error('useAviso precisa estar dentro de <AvisoProvider>')
  return avisos
}
