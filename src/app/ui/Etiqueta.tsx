import type { CSSProperties, ReactNode } from 'react'
import {
  CORES_STATUS_CONSULTOR,
  CORES_STATUS_ORCAMENTO,
  corDaEtapa,
  type ParDeCores,
  type StatusConsultor,
  type StatusOrcamento,
  type Tom,
} from '@/domain/cores'

// Etiqueta é só informação: renderiza <span>, não aceita onClick (docs/09 Princípio 3).
// Para uma ação dentro da tabela, use <Botao tamanho="linha">.

interface Base {
  /** Texto de apoio ao passar o mouse (ex.: motivo do stand by). */
  title?: string
  onClick?: never
  onKeyDown?: never
  role?: never
  tabIndex?: never
}

export interface EtiquetaProps extends Base {
  children: ReactNode
  tom?: Tom
  /** Cores vindas de `src/domain/cores.ts`; têm prioridade sobre o tom. */
  cores?: ParDeCores
}

export function Etiqueta({ children, tom = 'neutro', cores, title }: EtiquetaProps) {
  const estilo = cores ? ({ background: cores.fundo, color: cores.texto } satisfies CSSProperties) : undefined
  return (
    <span className={`etiqueta ${tom}`} style={estilo} title={title}>
      {children}
    </span>
  )
}

export interface EtiquetaEtapaProps extends Base {
  sigla: string
}

/** Sigla da etapa com a cor das planilhas; sigla desconhecida usa o fundo neutro. */
export function EtiquetaEtapa({ sigla, title }: EtiquetaEtapaProps) {
  const cor = corDaEtapa(sigla)
  return (
    <span
      className={cor ? 'etiqueta etapa' : 'etiqueta etapa desconhecida'}
      style={cor ? ({ '--cor-etapa': cor } as CSSProperties) : undefined}
      title={title}
    >
      {sigla}
    </span>
  )
}

export interface EtiquetaStatusProps extends Base {
  status: StatusConsultor | StatusOrcamento | 'Cancelado'
}

/** Status do consultor ou do orçamento, com as cores combinadas. */
export function EtiquetaStatus({ status, title }: EtiquetaStatusProps) {
  const cores =
    (CORES_STATUS_CONSULTOR as Record<string, ParDeCores>)[status] ??
    (CORES_STATUS_ORCAMENTO as Record<string, ParDeCores>)[status]
  return (
    <Etiqueta cores={cores} tom={status === 'Cancelado' ? 'mudo' : undefined} title={title}>
      {status}
    </Etiqueta>
  )
}
