import { rotuloPrazo } from '@/domain/prazo-rotulo'
import { hojeISO } from '@/lib/datas'

export interface PrazoProps {
  /** Data ISO AAAA-MM-DD. */
  data: string | null | undefined
  hora?: string | null
  concluido?: boolean
  standBy?: boolean
  /** Motivo do stand by, mostrado ao passar o mouse. */
  motivoStandBy?: string
  /** Marcador F (fatal) ou I (ideal). */
  tipo?: 'fatal' | 'ideal'
  /** Para testes e a vitrine; padrão: hoje. */
  hoje?: string
}

/** "05/12 · 2d atraso" em vermelho, "· stand by" em marrom, marcador F/I (docs/09). */
export function Prazo({ data, hora, concluido, standBy, motivoStandBy, tipo, hoje = hojeISO() }: PrazoProps) {
  const r = rotuloPrazo({ data, hora, hoje, concluido, standBy })
  if (!r.data) return <span className="prazo">{r.texto}</span>
  return (
    <span className="prazo-celula">
      <span className={r.atrasado ? 'prazo atraso' : 'prazo'} title={r.titulo}>
        {r.standBy || !r.complemento ? r.data : r.texto}
      </span>
      {r.standBy && (
        <span className="prazo stby" title={motivoStandBy}>
          {' · stand by'}
        </span>
      )}
      {tipo && (
        <i className={tipo === 'ideal' ? 'ft id' : 'ft'} title={tipo === 'ideal' ? 'Prazo ideal' : 'Prazo fatal'}>
          {tipo === 'ideal' ? 'I' : 'F'}
        </i>
      )}
    </span>
  )
}
