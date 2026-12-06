// Rótulo do prazo nas tabelas (protótipo pzC; docs/09 e docs/11).
// A distância até o prazo é contada em dias corridos, como no protótipo
// (pergunta aberta 1 da T-22; se mudar para dias úteis, usar a função de dias úteis).

import { formatarData, formatarDataCurta } from './formato'

export interface EntradaPrazo {
  /** Data ISO AAAA-MM-DD (aceita sufixo de hora, que é ignorado). */
  data: string | null | undefined
  /** Hora "HH:MM", opcional. */
  hora?: string | null
  /** Hoje, ISO AAAA-MM-DD. */
  hoje: string
  concluido?: boolean
  standBy?: boolean
}

export interface RotuloPrazo {
  /** Texto completo, ex.: "05/12 18:00 · 2d atraso". */
  texto: string
  /** Data curta + hora, ex.: "05/12 18:00" (vazio quando sem prazo). */
  data: string
  /** Complemento depois do "·": "hoje", "amanhã", "em 5d", "2d atraso", "stand by" ou vazio. */
  complemento: string
  /** Data completa para o title: "05/12/2026". */
  titulo: string
  atrasado: boolean
  standBy: boolean
}

const DIA_MS = 86_400_000

function diaUTC(iso: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso)
  if (!m) return null
  // meio-dia UTC: imune a horário de verão e fuso
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12)
}

/** Dias corridos de `hoje` até `data` (negativo = passou). */
export function diasAte(data: string, hoje: string): number | null {
  const a = diaUTC(data)
  const b = diaUTC(hoje)
  if (a === null || b === null) return null
  return Math.round((a - b) / DIA_MS)
}

export function rotuloPrazo({ data, hora, hoje, concluido = false, standBy = false }: EntradaPrazo): RotuloPrazo {
  const d = data ? diasAte(data, hoje) : null
  if (!data || d === null)
    return { texto: 'sem prazo', data: '', complemento: '', titulo: '', atrasado: false, standBy: false }

  const dataCurta = formatarDataCurta(data) + (hora ? ` ${hora}` : '')
  const titulo = formatarData(data)
  const montar = (complemento: string, atrasado: boolean, emStandBy: boolean): RotuloPrazo => ({
    texto: complemento ? `${dataCurta} · ${complemento}` : dataCurta,
    data: dataCurta,
    complemento,
    titulo,
    atrasado,
    standBy: emStandBy,
  })

  if (concluido) return montar('', false, false)
  // stand by congela o prazo: nunca mostra atraso (docs/11)
  if (standBy) return montar('stand by', false, true)
  if (d < 0) return montar(`${-d}d atraso`, true, false)
  if (d === 0) return montar('hoje', false, false)
  if (d === 1) return montar('amanhã', false, false)
  return montar(`em ${d}d`, false, false)
}
