import { type ReactNode, useState } from 'react'
import { CampoTexto } from '@/app/ui'
import { lerInteiro } from '@/domain/clientes'
import { textoDoCampoDeDias } from '@/domain/orcamento/formularioPrazo'

/**
 * Dias úteis do prazo. Enquanto a pessoa edita, o campo mostra o que ela digitou, inclusive vazio: só ao sair é que
 * volta ao valor guardado (que, vazio, é a sugestão). Assim apagar o "5" para escrever "7" não vira "27".
 */
export function CampoDias({
  rotulo,
  valor,
  aoMudar,
  ...resto
}: {
  rotulo: ReactNode
  valor: number | null
  aoMudar: (valor: number | null) => void
  'data-campo'?: string
}) {
  const [editando, setEditando] = useState<string | null>(null)
  return (
    <CampoTexto
      rotulo={rotulo}
      inputMode="numeric"
      className="num"
      value={textoDoCampoDeDias(editando, valor)}
      onChange={(e) => {
        const lido = lerInteiro(e.target.value)
        if (!lido.valido) return
        setEditando(e.target.value)
        aoMudar(lido.valor)
      }}
      onBlur={() => setEditando(null)}
      {...resto}
    />
  )
}
