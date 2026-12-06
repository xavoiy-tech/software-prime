// Faixas de preço por página do fornecedor (T-17, docs/06 "Regras de cobrança", docs/14 §4.6).
// Texto digitado: "1:12 | 3:15 | +3 até 10 | +2" = até 1 página R$ 12; até 3, R$ 15; da 4ª à 10ª
// +R$ 3 por página; acima, +R$ 2 por página. Valores em centavos inteiros (nunca float).

import { type Centavos, formatarDecimalBR, lerDecimalBR, ValorInvalido } from './dinheiro'

/** Valor total até `ate` páginas. */
export interface Patamar {
  ate: number
  valorCentavos: Centavos
}

/** Valor por página acrescentada, em sequência; `ate` nulo = sem limite (só no último). */
export interface Acrescimo {
  porPaginaCentavos: Centavos
  ate: number | null
}

export interface Faixas {
  patamares: Patamar[]
  acrescimos: Acrescimo[]
}

export type LeituraFaixas = { faixas: Faixas } | { erro: string }

const PATAMAR = /^(\d+)\s*:\s*([\d.,]+)$/
const ACRESCIMO = /^\+\s*([\d.,]+)(?:\s*at[ée]\s*(\d+))?$/i

function lerCentavos(texto: string): Centavos | null {
  try {
    return lerDecimalBR(texto, 2)
  } catch (e) {
    if (e instanceof ValorInvalido) return null
    throw e
  }
}

/**
 * Confere a coerência das faixas (a mesma regra de `faixas_validas` no banco).
 * Devolve a mensagem do primeiro problema ou null.
 */
export function validarFaixas(f: Faixas): string | null {
  if (f.patamares.length + f.acrescimos.length === 0) return 'Informe ao menos uma faixa'
  let limite = 0
  for (const p of f.patamares) {
    if (!Number.isSafeInteger(p.ate) || p.ate <= 0) return 'O número de páginas da faixa deve ser maior que zero'
    if (p.ate <= limite) return 'As páginas das faixas devem aumentar (sem repetir)'
    if (!Number.isSafeInteger(p.valorCentavos) || p.valorCentavos < 0) return 'Valor inválido na faixa'
    limite = p.ate
  }
  for (let i = 0; i < f.acrescimos.length; i++) {
    const a = f.acrescimos[i]
    if (!Number.isSafeInteger(a.porPaginaCentavos) || a.porPaginaCentavos < 0) return 'Valor inválido no acréscimo'
    if (a.ate === null) {
      if (i !== f.acrescimos.length - 1) return 'Só o último acréscimo pode ficar sem limite de páginas'
    } else {
      if (!Number.isSafeInteger(a.ate) || a.ate <= 0) return 'O número de páginas do acréscimo deve ser maior que zero'
      if (a.ate <= limite) return 'O acréscimo deve ir além das páginas já cobertas pela faixa anterior'
      limite = a.ate
    }
  }
  return null
}

/**
 * Lê o texto digitado. Parte inválida é erro (o protótipo a ignorava em silêncio, e o valor saía errado).
 * Patamares podem vir em qualquer ordem (são ordenados); acréscimos valem na ordem escrita.
 */
export function lerFaixas(texto: string): LeituraFaixas {
  const partes = texto
    .split('|')
    .map((p) => p.trim())
    .filter(Boolean)
  if (partes.length === 0) return { erro: 'Informe as faixas' }

  const patamares: Patamar[] = []
  const acrescimos: Acrescimo[] = []
  for (const parte of partes) {
    const p = PATAMAR.exec(parte)
    if (p) {
      const valorCentavos = lerCentavos(p[2])
      if (valorCentavos === null) return { erro: `Valor inválido na faixa "${parte}"` }
      patamares.push({ ate: Number(p[1]), valorCentavos })
      continue
    }
    const a = ACRESCIMO.exec(parte)
    if (a) {
      const porPaginaCentavos = lerCentavos(a[1])
      if (porPaginaCentavos === null) return { erro: `Valor inválido no acréscimo "${parte}"` }
      acrescimos.push({ porPaginaCentavos, ate: a[2] === undefined ? null : Number(a[2]) })
      continue
    }
    return { erro: `Faixa não entendida: "${parte}". Use "1:12" ou "+3 até 10"` }
  }

  patamares.sort((x, y) => x.ate - y.ate)
  const faixas: Faixas = { patamares, acrescimos }
  const erro = validarFaixas(faixas)
  return erro ? { erro } : { faixas }
}

/** Volta ao formato digitado ("1:12 | 3:15 | +3 até 10 | +2"), sem zeros à direita. */
export function faixasParaTexto(f: Faixas): string {
  const valor = (c: Centavos) => formatarDecimalBR(c, 2, { minimoCasas: 0 })
  return [
    ...f.patamares.map((p) => `${p.ate}:${valor(p.valorCentavos)}`),
    ...f.acrescimos.map((a) => `+${valor(a.porPaginaCentavos)}${a.ate === null ? '' : ` até ${a.ate}`}`),
  ].join(' | ')
}

/**
 * Valor (centavos) de um documento com `paginas` páginas. Patamares em ordem crescente: o primeiro com
 * `ate >= paginas` vence; acima do último, parte dele (ou de zero) e soma os acréscimos em sequência.
 * Página acima do teto do último acréscimo não é cobrada (como no protótipo). 0 página → 0.
 */
export function valorPorFaixas(f: Faixas, paginas: number): Centavos {
  if (!Number.isSafeInteger(paginas) || paginas < 0) throw new RangeError(`Número de páginas inválido: ${paginas}`)
  if (paginas === 0) return 0
  for (const p of f.patamares) if (paginas <= p.ate) return p.valorCentavos

  const ultimo = f.patamares[f.patamares.length - 1]
  let atual = ultimo ? ultimo.ate : 0
  let total = ultimo ? ultimo.valorCentavos : 0
  for (const a of f.acrescimos) {
    if (paginas <= atual) break
    const ate = Math.min(paginas, a.ate ?? Number.POSITIVE_INFINITY)
    if (ate > atual) {
      total += (ate - atual) * a.porPaginaCentavos
      atual = ate
    }
  }
  return total
}

/** Formato gravado no banco (`faixas_digital`/`faixas_fisico`): chaves em snake_case, valores em centavos. */
// `type` (não interface) para caber em `Json` do Supabase.
export type FaixasJson = {
  patamares: { ate: number; valor_centavos: number }[]
  acrescimos: { por_pagina_centavos: number; ate: number | null }[]
}

export function faixasParaJson(f: Faixas): FaixasJson {
  return {
    patamares: f.patamares.map((p) => ({ ate: p.ate, valor_centavos: p.valorCentavos })),
    acrescimos: f.acrescimos.map((a) => ({ por_pagina_centavos: a.porPaginaCentavos, ate: a.ate })),
  }
}

/** JSON do banco → faixas; null se vier vazio ou fora do formato. */
export function faixasDeJson(json: unknown): Faixas | null {
  if (typeof json !== 'object' || json === null) return null
  const j = json as { patamares?: unknown; acrescimos?: unknown }
  if (!Array.isArray(j.patamares) || !Array.isArray(j.acrescimos)) return null
  const faixas: Faixas = {
    patamares: j.patamares.map((p: { ate: number; valor_centavos: number }) => ({
      ate: p.ate,
      valorCentavos: p.valor_centavos,
    })),
    acrescimos: j.acrescimos.map((a: { por_pagina_centavos: number; ate: number | null }) => ({
      porPaginaCentavos: a.por_pagina_centavos,
      ate: a.ate ?? null,
    })),
  }
  return validarFaixas(faixas) ? null : faixas
}
