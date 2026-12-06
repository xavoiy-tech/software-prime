// Lista de sugestões (autocompletar). docs/09 Princípio 7: a lista só aparece enquanto se
// digita; exceções (Solicitante do cliente, Fornecedor da cotação) abrem ao clicar.

export interface Opcao {
  valor: string
  rotulo: string
}

/** Minúsculas, sem acento e com espaços aparados ("  João  " → "joao"). */
export function normalizarBusca(texto: string): string {
  return texto.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim().replace(/\s+/g, ' ')
}

const comparar = new Intl.Collator('pt-BR', { sensitivity: 'base' }).compare

function semRepetidas<T extends Opcao>(opcoes: readonly T[]): T[] {
  const vistos = new Set<string>()
  return opcoes.filter((o) => {
    if (vistos.has(o.valor)) return false
    vistos.add(o.valor)
    return true
  })
}

/** Todas as opções em ordem alfabética, sem repetidas. */
export function ordenarOpcoes<T extends Opcao>(opcoes: readonly T[], limite = Number.POSITIVE_INFINITY): T[] {
  return semRepetidas(opcoes)
    .sort((a, b) => comparar(a.rotulo, b.rotulo))
    .slice(0, limite)
}

/**
 * Opções que casam com o texto: primeiro as que começam com ele, depois as que o contêm;
 * ordem alfabética dentro de cada grupo. Texto vazio → nenhuma.
 */
export function filtrarSugestoes<T extends Opcao>(opcoes: readonly T[], texto: string, limite = 8): T[] {
  const busca = normalizarBusca(texto)
  if (!busca) return []
  const comeca: T[] = []
  const contem: T[] = []
  for (const o of semRepetidas(opcoes)) {
    const r = normalizarBusca(o.rotulo)
    if (r.startsWith(busca)) comeca.push(o)
    else if (r.includes(busca)) contem.push(o)
  }
  const ord = (l: T[]) => l.sort((a, b) => comparar(a.rotulo, b.rotulo))
  return [...ord(comeca), ...ord(contem)].slice(0, limite)
}

export type EventoLista = 'foco' | 'clique' | 'digitacao'

/** Decide se a lista abre. Foco nunca abre; clique só com `abrirAoClicar`; digitar abre se houver texto. */
export function deveAbrirLista(evento: EventoLista, texto: string, abrirAoClicar = false): boolean {
  if (evento === 'foco') return false
  if (evento === 'clique') return abrirAoClicar
  return normalizarBusca(texto) !== '' || abrirAoClicar
}
