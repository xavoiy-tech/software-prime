import type { ReactNode } from 'react'
import { type Dezmilesimos, formatarDecimalBR } from '@/domain/dinheiro'
import { lerCampoPrecoUnitario } from '@/domain/formato'
import { CampoDecimal } from './CampoDecimal'

const lerPreco = (texto: string) => {
  const r = lerCampoPrecoUnitario(texto)
  return { valor: r.dezmilesimos, erro: r.valido ? null : r.erro }
}
const formatarPreco = (v: number) => formatarDecimalBR(v, 4, { minimoCasas: 2 })

/** Preço unitário (palavra, lauda, minuto, página) com até 4 casas, guardado em dezmilésimos. */
export function CampoPreco({
  rotulo,
  preco,
  aoMudar,
  ...resto
}: {
  rotulo: ReactNode
  preco: Dezmilesimos | null
  aoMudar: (preco: Dezmilesimos | null) => void
  title?: string
  'data-campo'?: string
  'aria-label'?: string
}) {
  return (
    <CampoDecimal rotulo={rotulo} valor={preco} aoMudar={aoMudar} ler={lerPreco} formatar={formatarPreco} {...resto} />
  )
}
