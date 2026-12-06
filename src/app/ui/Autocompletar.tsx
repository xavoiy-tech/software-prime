import { type KeyboardEvent, useEffect, useId, useRef, useState } from 'react'
import {
  deveAbrirLista,
  type EventoLista,
  filtrarSugestoes,
  normalizarBusca,
  type Opcao,
  ordenarOpcoes,
} from '@/domain/sugestoes'
import { type Largura, Rotulado } from './Campos'

export interface AutocompletarProps {
  rotulo: string
  opcoes: Opcao[]
  /** Valor escolhido (ou o texto livre, com `permitirLivre`). */
  valor: string
  aoMudar: (valor: string, opcao: Opcao | null) => void
  /** Chamado quando o foco sai do campo (depois da escolha automática pelo nome exato, se houver). */
  aoSair?: () => void
  /** Abre a lista também ao clicar (só Solicitante do cliente e Fornecedor da cotação; docs/09). */
  abrirAoClicar?: boolean
  /** Aceita texto que não está na lista. */
  permitirLivre?: boolean
  /** Texto quando nada é encontrado; só aparece se a tela passar. */
  vazio?: string
  erro?: string | null
  largura?: Largura
  required?: boolean
  disabled?: boolean
  name?: string
  placeholder?: never
}

const rotuloDe = (opcoes: Opcao[], valor: string, permitirLivre: boolean) =>
  opcoes.find((o) => o.valor === valor)?.rotulo ?? (permitirLivre ? valor : '')

/**
 * Campo com lista de sugestões própria (não usa <datalist>, que em alguns navegadores abre
 * ao clicar). A lista só abre enquanto se digita (docs/09 Princípio 7).
 */
export function Autocompletar({
  rotulo,
  opcoes,
  valor,
  aoMudar,
  aoSair,
  abrirAoClicar = false,
  permitirLivre = false,
  vazio,
  erro,
  largura,
  required,
  disabled,
  name,
}: AutocompletarProps) {
  const id = useId()
  const idLista = `${id}-lista`
  const [texto, setTexto] = useState(() => rotuloDe(opcoes, valor, permitirLivre))
  const [aberto, setAberto] = useState(false)
  const [ativo, setAtivo] = useState(-1)
  const emitido = useRef(valor)

  // valor mudado por fora: mostra o rótulo correspondente
  useEffect(() => {
    if (valor === emitido.current) return
    emitido.current = valor
    setTexto(rotuloDe(opcoes, valor, permitirLivre))
  }, [valor, opcoes, permitirLivre])

  const sugestoes =
    abrirAoClicar && normalizarBusca(texto) === '' ? ordenarOpcoes(opcoes, 50) : filtrarSugestoes(opcoes, texto)

  const emitir = (v: string, o: Opcao | null) => {
    emitido.current = v
    aoMudar(v, o)
  }

  const tentarAbrir = (evento: EventoLista, t: string) => {
    const abrir = deveAbrirLista(evento, t, abrirAoClicar)
    setAberto(abrir)
    setAtivo(-1)
  }

  const escolher = (o: Opcao) => {
    setTexto(o.rotulo)
    setAberto(false)
    setAtivo(-1)
    emitir(o.valor, o)
  }

  const conferirAoSair = () => {
    if (permitirLivre) return
    const busca = normalizarBusca(texto)
    if (!busca) {
      if (valor !== '') emitir('', null)
      return
    }
    const exata = opcoes.find((o) => normalizarBusca(o.rotulo) === busca)
    if (exata) escolher(exata)
    else setTexto(rotuloDe(opcoes, valor, false))
  }

  const sair = () => {
    setAberto(false)
    setAtivo(-1)
    conferirAoSair()
    aoSair?.()
  }

  const teclar = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      if (!aberto) {
        if (normalizarBusca(texto) || abrirAoClicar) setAberto(true)
        return
      }
      const n = sugestoes.length
      if (!n) return
      setAtivo((a) => (e.key === 'ArrowDown' ? (a + 1) % n : (a - 1 + n) % n))
    } else if (e.key === 'Enter' && aberto && ativo >= 0 && sugestoes[ativo]) {
      e.preventDefault()
      escolher(sugestoes[ativo])
    } else if (e.key === 'Escape' && aberto) {
      e.preventDefault()
      e.stopPropagation()
      setAberto(false)
      setAtivo(-1)
    }
  }

  const mostrarLista = aberto && (sugestoes.length > 0 || Boolean(vazio))
  const idAtivo = ativo >= 0 ? `${id}-op-${ativo}` : undefined

  return (
    <Rotulado rotulo={rotulo} erro={erro} largura={largura} id={id}>
      <div className="autocompletar">
        <input
          id={id}
          name={name}
          type="text"
          role="combobox"
          autoComplete="off"
          aria-autocomplete="list"
          aria-expanded={mostrarLista}
          aria-controls={idLista}
          aria-activedescendant={mostrarLista ? idAtivo : undefined}
          aria-invalid={erro ? true : undefined}
          aria-describedby={erro ? `${id}-erro` : undefined}
          required={required}
          disabled={disabled}
          value={texto}
          onChange={(e) => {
            const t = e.target.value
            setTexto(t)
            tentarAbrir('digitacao', t)
            if (permitirLivre) emitir(t, null)
          }}
          onClick={() => {
            if (!aberto) tentarAbrir('clique', texto)
          }}
          onKeyDown={teclar}
          onBlur={sair}
        />
        {mostrarLista && (
          <div className="sugestoes" id={idLista} role="listbox" aria-label={rotulo}>
            {sugestoes.length === 0 ? (
              <div className="sugestoes-vazio">{vazio}</div>
            ) : (
              sugestoes.map((o, i) => (
                <div
                  key={o.valor}
                  tabIndex={-1}
                  id={`${id}-op-${i}`}
                  role="option"
                  aria-selected={i === ativo}
                  className={i === ativo ? 'ativo' : undefined}
                  // mousedown + preventDefault: escolhe sem tirar o foco do campo antes
                  onMouseDown={(e) => {
                    e.preventDefault()
                    escolher(o)
                  }}
                >
                  {o.rotulo}
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </Rotulado>
  )
}
