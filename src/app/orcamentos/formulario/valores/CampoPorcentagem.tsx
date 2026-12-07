import type { ReactNode } from 'react'
import { formatarDecimalBR, lerDecimalBR, ValorInvalido } from '@/domain/dinheiro'
import { CampoDecimal } from './CampoDecimal'

/** Percentual em escala 2 (100% = 10000), até 999,99%. */
const MAXIMO = 99999

const lerPorcentagem = (texto: string) => {
  try {
    const v = lerDecimalBR(texto.replace('%', ''), 2)
    if (v !== null && v > MAXIMO) return { valor: null, erro: 'O percentual não pode passar de 999,99%' }
    return { valor: v, erro: null }
  } catch (e) {
    if (e instanceof ValorInvalido) return { valor: null, erro: e.message }
    throw e
  }
}
const formatarPorcentagem = (v: number) => formatarDecimalBR(v, 2, { minimoCasas: 0 })

/** Percentual com até 2 casas (acréscimo, urgência, desconto, B.V.), guardado em escala 2. */
export function CampoPorcentagem({
  rotulo,
  pct,
  aoMudar,
  ...resto
}: {
  rotulo: ReactNode
  pct: number | null
  aoMudar: (pct: number | null) => void
  title?: string
  'data-campo'?: string
  'aria-label'?: string
}) {
  return (
    <CampoDecimal
      rotulo={rotulo}
      valor={pct}
      aoMudar={aoMudar}
      ler={lerPorcentagem}
      formatar={formatarPorcentagem}
      sufixo="%"
      {...resto}
    />
  )
}
