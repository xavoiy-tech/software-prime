import { type ReactNode, useEffect, useId, useRef, useState } from 'react'
import { Rotulado } from '@/app/ui/Campos'

interface Leitura {
  valor: number | null
  erro: string | null
}

/**
 * Campo de número decimal com texto local (T-56): o que a pessoa digita não é reescrito enquanto ela digita; ao
 * sair, o valor aceito aparece formatado. A leitura e a formatação vêm de quem usa (`CampoPreco`, `CampoPorcentagem`)
 * e precisam ser funções estáveis (definidas fora do componente).
 */
export function CampoDecimal({
  rotulo,
  valor,
  aoMudar,
  ler,
  formatar,
  sufixo,
  ...resto
}: {
  rotulo: ReactNode
  /** Valor atual do estado (inteiro na escala do campo). */
  valor: number | null
  aoMudar: (valor: number | null) => void
  ler: (texto: string) => Leitura
  formatar: (valor: number) => string
  /** Texto fixo depois do campo ("%"). */
  sufixo?: string
  title?: string
  'data-campo'?: string
  'aria-label'?: string
}) {
  const id = useId()
  const [texto, setTexto] = useState(valor === null ? '' : formatar(valor))
  const [erro, setErro] = useState<string | null>(null)
  const emFoco = useRef(false)

  // Valor mudado por fora (sugestão do cliente, carregar): mostra o novo; texto inválido fica como está.
  useEffect(() => {
    setTexto((atual) => {
      // Apagou tudo para digitar de novo: o campo fica vazio (o estado vazio pode valer um padrão, que não entra aqui).
      if (emFoco.current && atual.trim() === '') return atual
      const lido = ler(atual)
      if (lido.erro === null && lido.valor === valor) return atual
      if (lido.erro !== null && valor === null) return atual
      return valor === null ? '' : formatar(valor)
    })
  }, [valor, ler, formatar])

  return (
    <Rotulado rotulo={rotulo} erro={erro} id={id}>
      <span className="orc-com-sufixo">
        <input
          id={id}
          type="text"
          inputMode="decimal"
          className="num"
          value={texto}
          aria-invalid={erro ? true : undefined}
          aria-describedby={erro ? `${id}-erro` : undefined}
          onChange={(e) => {
            setTexto(e.target.value)
            const lido = ler(e.target.value)
            setErro(lido.erro)
            if (lido.erro === null) aoMudar(lido.valor)
          }}
          onFocus={() => {
            emFoco.current = true
          }}
          onBlur={() => {
            emFoco.current = false
            const lido = ler(texto)
            if (lido.erro === null && lido.valor !== null) setTexto(formatar(lido.valor))
            else if (lido.erro === null) setTexto(valor === null ? '' : formatar(valor))
          }}
          {...resto}
        />
        {sufixo && <span className="nota-celula">{sufixo}</span>}
      </span>
    </Rotulado>
  )
}
