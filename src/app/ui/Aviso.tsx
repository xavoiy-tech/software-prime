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

/** Aviso com um botão (T-181): fica na tela até `duracaoMs` ou até o toque, e não é apagado por outro aviso. */
export interface AvisoComAcao {
  rotulo: string
  /** Só o toque no botão chama; nenhum atalho de teclado. */
  aoClicar: () => void
  duracaoMs: number
}

interface Avisos {
  /** Resultado que deu certo: aparece e some sozinho. */
  avisar: Avisar
  /** Falha: fica fixa, em vermelho, até a pessoa fechar (T-147). Um aviso de sucesso de outra ação não a apaga. */
  avisarErro: Avisar
  /** Resultado que deu certo e ainda pode ser desfeito: traz o botão por alguns segundos (T-181). */
  avisarComAcao: (texto: string, acao: AvisoComAcao) => void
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
  const [comAcao, setComAcao] = useState<{ chave: number; texto: string; acao: AvisoComAcao } | null>(null)
  const [alvo, setAlvo] = useState<HTMLElement | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const timerDaAcao = useRef<ReturnType<typeof setTimeout>>(undefined)
  const contadorDaAcao = useRef(0)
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

  const encerrarAcao = useCallback(() => {
    clearTimeout(timerDaAcao.current)
    setComAcao(null)
  }, [])

  const avisarComAcao = useCallback<Avisos['avisarComAcao']>((texto, acao) => {
    contadorDaAcao.current += 1
    setComAcao({ chave: contadorDaAcao.current, texto, acao })
    setAlvo(janelaDoTopo())
    clearTimeout(timerDaAcao.current)
    timerDaAcao.current = setTimeout(() => setComAcao(null), acao.duracaoMs)
  }, [])

  const fecharErro = useCallback(() => {
    setErro(null)
    // O botão "Fechar" some: o foco volta para onde estava (quem usa teclado não perde o lugar).
    const antes = focoAnterior.current
    focoAnterior.current = null
    if (antes?.isConnected) antes.focus()
  }, [])

  useEffect(
    () => () => {
      clearTimeout(timer.current)
      clearTimeout(timerDaAcao.current)
    },
    [],
  )

  const naTela = visivel || erro !== null || comAcao !== null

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

  const valor = useMemo(() => ({ avisar, avisarErro, avisarComAcao }), [avisar, avisarErro, avisarComAcao])
  const naJanela = alvo?.isConnected === true

  const sobre = comAcao ? ' sobre-acao' : ''
  const faixas = (
    <>
      {comAcao && (
        <div key={comAcao.chave} className={`aviso aviso-acao on${naJanela ? ' na-janela' : ''}`} role="status">
          <span>{comAcao.texto}</span>
          <Botao
            onClick={() => {
              encerrarAcao()
              comAcao.acao.aoClicar()
            }}
          >
            {comAcao.acao.rotulo}
          </Botao>
        </div>
      )}
      <div
        className={`${visivel ? 'aviso on' : 'aviso'}${naJanela ? ' na-janela' : ''}${sobre}`}
        role="status"
        aria-live="polite"
      >
        {visivel ? texto : ''}
      </div>
      {erro !== null && (
        <div className={`aviso-erro${sobre}`} role="alert">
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
