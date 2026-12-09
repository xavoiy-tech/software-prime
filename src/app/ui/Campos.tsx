import {
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
  useEffect,
  useId,
  useState,
} from 'react'
import { formatarValor, lerCampoValor } from '@/domain/formato'

// Campos com rótulo obrigatório e sem placeholder (docs/09 Princípio 2): o tipo das props
// recusa `placeholder`, então passar um é erro de compilação.
// Tampouco há propriedade de dica ou explicação sob o campo (docs/09 Princípio 11): a tela não ganha uma.

export type Largura = 'normal' | 'dupla' | 'linha'

interface BaseCampo {
  rotulo: ReactNode
  /** Mensagem mostrada abaixo do campo. */
  erro?: string | null
  /** Ocupação na GradeFormulario. */
  largura?: Largura
  placeholder?: never
}

const CLASSE_LARGURA: Record<Largura, string> = { normal: '', dupla: ' w2', linha: ' w' }

export function Rotulado({
  rotulo,
  erro,
  largura = 'normal',
  id,
  children,
}: {
  rotulo: ReactNode
  erro?: string | null
  largura?: Largura
  id: string
  children: ReactNode
}) {
  return (
    <div className={`campo${CLASSE_LARGURA[largura]}`}>
      <label className="campo-rotulo" htmlFor={id}>
        {rotulo}
      </label>
      {children}
      {erro && (
        <span className="campo-erro" id={`${id}-erro`}>
          {erro}
        </span>
      )}
    </div>
  )
}

const aria = (erro: string | null | undefined, id: string) =>
  erro ? { id, 'aria-invalid': true, 'aria-describedby': `${id}-erro` } : { id }

type AtributosInput = Omit<InputHTMLAttributes<HTMLInputElement>, 'placeholder' | 'type'>

export interface CampoTextoProps extends AtributosInput, BaseCampo {
  tipo?: 'text' | 'password' | 'email' | 'tel'
}

export function CampoTexto({ rotulo, erro, largura, tipo = 'text', ...resto }: CampoTextoProps) {
  const id = useId()
  return (
    <Rotulado rotulo={rotulo} erro={erro} largura={largura} id={id}>
      <input type={tipo} {...aria(erro, id)} {...resto} />
    </Rotulado>
  )
}

export interface CampoDataProps extends AtributosInput, BaseCampo {}

export function CampoData({ rotulo, erro, largura, ...resto }: CampoDataProps) {
  const id = useId()
  return (
    <Rotulado rotulo={rotulo} erro={erro} largura={largura} id={id}>
      <input type="date" {...aria(erro, id)} {...resto} />
    </Rotulado>
  )
}

export interface CampoValorProps
  extends Omit<AtributosInput, 'value' | 'defaultValue' | 'onChange' | 'inputMode'>,
    BaseCampo {
  /** Valor em centavos (inteiro) ou null quando vazio. */
  centavos: number | null
  /**
   * Chamado a cada digitação. Com texto inválido recebe `null` e `valido = false`:
   * a tela não deve salvar enquanto houver campo inválido.
   */
  aoMudar: (centavos: number | null, valido: boolean) => void
  /** Aceita valor negativo (ex.: ajustes). Padrão: não. */
  permitirNegativo?: boolean
}

/** Valor em formato brasileiro ("1.234,56"); devolve centavos inteiros. */
export function CampoValor({
  rotulo,
  erro,
  largura,
  centavos,
  aoMudar,
  permitirNegativo = false,
  onBlur,
  ...resto
}: CampoValorProps) {
  const id = useId()
  const [texto, setTexto] = useState(centavos === null ? '' : formatarValor(centavos))
  const [invalido, setInvalido] = useState(false)

  // valor alterado por fora (ex.: carregou do banco)
  useEffect(() => {
    setTexto((atual) => {
      const lido = lerCampoValor(atual, { permitirNegativo })
      // texto inválido também chega aqui como null: mantém o que a pessoa digitou
      if (lido.centavos === centavos) return atual
      return centavos === null ? '' : formatarValor(centavos)
    })
  }, [centavos, permitirNegativo])

  const mensagem = erro ?? (invalido ? 'Valor inválido' : null)
  return (
    <Rotulado rotulo={rotulo} erro={mensagem} largura={largura} id={id}>
      <input
        type="text"
        inputMode="decimal"
        className="num"
        value={texto}
        {...aria(mensagem, id)}
        {...resto}
        onChange={(e) => {
          setTexto(e.target.value)
          setInvalido(false)
          const lido = lerCampoValor(e.target.value, { permitirNegativo })
          aoMudar(lido.centavos, lido.valido)
        }}
        onBlur={(e) => {
          const lido = lerCampoValor(texto, { permitirNegativo })
          setInvalido(!lido.valido)
          if (lido.centavos !== null) setTexto(formatarValor(lido.centavos))
          onBlur?.(e)
        }}
      />
    </Rotulado>
  )
}

export interface CampoSelecaoProps extends Omit<SelectHTMLAttributes<HTMLSelectElement>, 'placeholder'>, BaseCampo {
  opcoes: { valor: string; rotulo: string }[]
}

export function CampoSelecao({ rotulo, erro, largura, opcoes, ...resto }: CampoSelecaoProps) {
  const id = useId()
  return (
    <Rotulado rotulo={rotulo} erro={erro} largura={largura} id={id}>
      <select {...aria(erro, id)} {...resto}>
        {opcoes.map((o) => (
          <option key={o.valor} value={o.valor}>
            {o.rotulo}
          </option>
        ))}
      </select>
    </Rotulado>
  )
}

export interface CampoAreaTextoProps
  extends Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'placeholder'>,
    BaseCampo {}

export function CampoAreaTexto({ rotulo, erro, largura, ...resto }: CampoAreaTextoProps) {
  const id = useId()
  return (
    <Rotulado rotulo={rotulo} erro={erro} largura={largura} id={id}>
      <textarea {...aria(erro, id)} {...resto} />
    </Rotulado>
  )
}

export interface CaixaMarcarProps extends Omit<AtributosInput, 'children'> {
  rotulo: ReactNode
  placeholder?: never
}

export function CaixaMarcar({ rotulo, ...resto }: CaixaMarcarProps) {
  return (
    <label className="caixa-marcar">
      <input type="checkbox" {...resto} />
      {rotulo}
    </label>
  )
}

/** Grade de formulário: colunas automáticas de 160px (classe .f do protótipo). */
export function GradeFormulario({ children }: { children: ReactNode }) {
  return <div className="grade-form">{children}</div>
}
