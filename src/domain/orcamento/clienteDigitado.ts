/**
 * O que a tela diz sobre o nome digitado no campo Cliente do orçamento (T-150, C-03 da auditoria de interface).
 * docs/04 "Fluxo" 1 e docs/09 (princípio de não criar cadastro calado). O cadastro novo só nasce com a escolha
 * explícita do tipo (pessoa física ou jurídica), que o salvar e a reserva do número já exigem.
 *
 * Acento diferente continua sendo outro nome para o banco (`chaveDeNome`); por isso o nome digitado "Jose" não
 * acha "José" sozinho. Aqui ele aparece como sugestão ("Quis dizer José?"), nunca como troca automática.
 */

import type { ClienteCadastro } from '../clientes'
import { normalizarBusca } from '../sugestoes'
import { chaveDeNome } from './transicoes'
import type { TipoCliente } from './validacao'

/** Quantas sugestões "Quis dizer" a tela mostra no máximo. */
export const MAXIMO_DE_SUGESTOES_DE_CLIENTE = 3

/** Diferença máxima de letras para um nome contar como "parecido" (troca, falta ou sobra de letra). */
const DISTANCIA_MAXIMA = 2

/** Menor nome (já sem acento) em que se aceita parecido por letra trocada; abaixo disso só vale o igual sem acento. */
const TAMANHO_MINIMO_PARA_PARECIDO = 5

/** Distância de edição (inserir, apagar, trocar uma letra). */
function distancia(a: string, b: string): number {
  if (a === b) return 0
  let anterior = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    const atual = [i]
    for (let j = 1; j <= b.length; j++) {
      const custo = a[i - 1] === b[j - 1] ? 0 : 1
      atual[j] = Math.min(anterior[j] + 1, atual[j - 1] + 1, anterior[j - 1] + custo)
    }
    anterior = atual
  }
  return anterior[b.length]
}

/**
 * Clientes ativos de nome parecido com o digitado: igual sem acento (primeiro), depois o que começa com o texto e,
 * por fim, o que difere em poucas letras. Nunca devolve o cliente de nome exato (esse já é o escolhido).
 */
export function clientesSemelhantes(
  clientes: readonly ClienteCadastro[],
  texto: string,
  limite = MAXIMO_DE_SUGESTOES_DE_CLIENTE,
): ClienteCadastro[] {
  const q = normalizarBusca(texto)
  if (!q) return []
  const exato = chaveDeNome(texto)
  const pontuados: { c: ClienteCadastro; nota: number; nome: string }[] = []
  for (const c of clientes) {
    if (!c.ativo || chaveDeNome(c.nome) === exato) continue
    const nome = normalizarBusca(c.nome)
    if (nome === q) pontuados.push({ c, nota: 0, nome })
    else if (q.length >= 3 && nome.startsWith(q)) pontuados.push({ c, nota: 1, nome })
    else if (q.length >= TAMANHO_MINIMO_PARA_PARECIDO && distancia(nome, q) <= DISTANCIA_MAXIMA)
      pontuados.push({ c, nota: 2, nome })
  }
  return pontuados
    .sort((a, b) => a.nota - b.nota || a.nome.localeCompare(b.nome, 'pt-BR'))
    .slice(0, limite)
    .map((p) => p.c)
}

export type SituacaoDoClienteDigitado =
  /** Campo vazio. */
  | { situacao: 'vazio' }
  /** O nome é o de um cliente cadastrado ativo. */
  | { situacao: 'cadastrado' }
  /** Nome que não está no cadastro: com sugestões, e já confirmado como novo se o tipo foi escolhido. */
  | { situacao: 'nao_encontrado'; semelhantes: ClienteCadastro[] }
  | { situacao: 'novo'; tipo: TipoCliente; semelhantes: ClienteCadastro[] }

/**
 * Situação do campo Cliente. `clienteId` preenchido = cadastrado (mesmo desativado, no orçamento já salvo).
 * Sem cadastro: "novo" só depois de a pessoa escolher o tipo; antes disso é "não encontrado" e o salvar recusa.
 */
export function situacaoDoClienteDigitado(
  texto: string,
  clienteId: string | null,
  tipoNovo: TipoCliente | null,
  clientes: readonly ClienteCadastro[],
): SituacaoDoClienteDigitado {
  if (!texto.trim()) return { situacao: 'vazio' }
  if (clienteId) return { situacao: 'cadastrado' }
  const semelhantes = clientesSemelhantes(clientes, texto)
  return tipoNovo ? { situacao: 'novo', tipo: tipoNovo, semelhantes } : { situacao: 'nao_encontrado', semelhantes }
}
