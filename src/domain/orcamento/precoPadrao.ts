/**
 * Preço sugerido pela tabela padrão da Prime (T-123, parte 1). docs/04 "Cálculo de valores"; docs/14 §4.17a
 * (`precos_padrao`); decisão da Fernanda de 09/12 (T-35, 3ª rodada).
 *
 * Ordem da sugestão: o preço do próprio cliente (para a direção pedida e, se faltar, a outra) vem primeiro; a tabela
 * padrão só entra quando o cliente não tem **nenhum** preço do serviço. Preço unitário em `Dezmilesimos`; nada aqui
 * faz conta e nenhum valor da tabela fica no código (a tabela vem do banco, editável pela coordenação).
 */

import type { TipoCliente } from '../clientes'
import type { Dezmilesimos, Moeda } from '../dinheiro'
import { alvosDoItem, type ItemOrcamento, PORTUGUES } from './item'
import {
  type PrecoDoCliente,
  precoSugerido,
  type ServicoPreco,
  type Sugestao,
  servicoDoPreco,
  type Unidade,
} from './precoSugerido'

/** Tipos de cliente que têm linha no padrão: pessoa jurídica e pessoa física. */
export type TipoDoPadrao = 'pf' | 'pj'

/** Linha de `precos_padrao`. Revisão: sem direção e sem idioma de destino. */
export interface PrecoPadrao {
  servico: ServicoPreco
  direcao: 'traducao' | 'versao' | null
  idiomaOrigem: string
  idiomaDestino: string | null
  tipoCliente: TipoDoPadrao
  unidade: Unidade
  /** Nulo = sem preço; zero é preço válido. */
  valor: Dezmilesimos | null
  moeda: Moeda
  ativo: boolean
}

/** Agência e empresa estrangeira seguem as regras de pessoa jurídica; sem tipo conhecido = nulo (sem sugestão). */
export function tipoParaPadrao(tipo: TipoCliente | null): TipoDoPadrao | null {
  if (tipo === null) return null
  return tipo === 'pf' ? 'pf' : 'pj'
}

/** A direção do par: origem português = versão; destino português = tradução; qualquer outro par não tem direção. */
export function direcaoDoPar(origem: string, destino: string | null): 'traducao' | 'versao' | null {
  if (origem === PORTUGUES) return destino === null || destino === PORTUGUES ? null : 'versao'
  return destino === PORTUGUES ? 'traducao' : null
}

/**
 * Preço da tabela padrão para um alvo do item. Exige linha ativa e com valor do tipo do cliente, do serviço e do
 * par, na direção exata do par (sem cair na outra direção). Revisão: a linha do idioma do texto. Moeda do
 * orçamento diferente da da linha = sem sugestão (R23). Sem linha (italiano, alemão, idioma raro) = nulo.
 */
export function precoPadraoSugerido(
  item: ItemOrcamento,
  tabela: readonly PrecoPadrao[],
  tipoCliente: TipoDoPadrao | null,
  moedaOrcamento: Moeda,
  alvo = 0,
): Sugestao | null {
  const servico = servicoDoPreco(item.servico)
  if (!servico || tipoCliente === null || !item.idiomaOrigem) return null
  const origem = item.idiomaOrigem
  let linha: PrecoPadrao | undefined
  if (servico === 'revisao') {
    linha = tabela.find(
      (l) =>
        l.ativo &&
        l.servico === 'revisao' &&
        l.tipoCliente === tipoCliente &&
        l.idiomaOrigem === origem &&
        l.valor !== null,
    )
  } else if (servico === 'simples' || servico === 'juramentada') {
    const destino = alvosDoItem(item)[alvo]?.idioma ?? null
    const direcao = direcaoDoPar(origem, destino)
    if (!destino || !direcao) return null
    linha = tabela.find(
      (l) =>
        l.ativo &&
        l.servico === servico &&
        l.tipoCliente === tipoCliente &&
        l.direcao === direcao &&
        l.idiomaOrigem === origem &&
        l.idiomaDestino === destino &&
        l.valor !== null,
    )
  }
  // R23: nunca misturar moedas.
  if (!linha || linha.valor === null || linha.moeda !== moedaOrcamento) return null
  return { valor: linha.valor, unidade: linha.unidade }
}

/** O que a tabela padrão precisa saber do cliente do orçamento. */
export interface ContextoDoPadrao {
  padrao: readonly PrecoPadrao[]
  /** Tipo do cliente (cadastrado ou escolhido para o cliente novo); nulo = sem sugestão do padrão. */
  tipoCliente: TipoCliente | null
  /** Moeda do cliente cadastrado; nulo = cliente novo ou sem cliente. Moeda diferente da do orçamento: sem padrão. */
  moedaDoCliente: Moeda | null
}

/**
 * O cliente tem preço do serviço (qualquer direção, com valor)? Zero conta como preço. Linhas de outros serviços
 * (por exemplo só revisão pedindo simples) não contam.
 */
function clienteTemPrecoDoServico(item: ItemOrcamento, precos: readonly PrecoDoCliente[]): boolean {
  const servico = servicoDoPreco(item.servico)
  return !!servico && precos.some((l) => l.ativo && l.servico === servico && l.valor !== null)
}

/**
 * Preço sugerido na ordem da T-123: o do cliente (direção pedida, depois a outra, como no protótipo) e só então o
 * padrão da Prime pelo tipo do cliente. O padrão só vale em orçamento cuja moeda é a da linha (reais) e, com
 * cliente cadastrado, quando a moeda do cliente é a do orçamento.
 */
export function precoSugeridoComPadrao(
  item: ItemOrcamento,
  precosDoCliente: readonly PrecoDoCliente[],
  contexto: ContextoDoPadrao,
  moedaOrcamento: Moeda,
  alvo = 0,
): Sugestao | null {
  if (clienteTemPrecoDoServico(item, precosDoCliente)) return precoSugerido(item, precosDoCliente, moedaOrcamento, alvo)
  if (contexto.moedaDoCliente !== null && contexto.moedaDoCliente !== moedaOrcamento) return null
  return precoPadraoSugerido(item, contexto.padrao, tipoParaPadrao(contexto.tipoCliente), moedaOrcamento, alvo)
}

// ---------------------------------------------------------------------------
// Tela de configuração: a grade (um par por linha, uma coluna por tipo de cliente)

/** Um par da tabela padrão: o mesmo serviço e idiomas, com a linha da pessoa jurídica e a da pessoa física. */
export interface ParDoPadrao<T extends PrecoPadrao = PrecoPadrao> {
  chave: string
  servico: ServicoPreco
  direcao: 'traducao' | 'versao' | null
  idiomaOrigem: string
  idiomaDestino: string | null
  pj: T | null
  pf: T | null
}

const ORDEM_DO_SERVICO: Record<string, number> = { simples: 0, juramentada: 1, revisao: 2 }

export function chaveDoPar(servico: ServicoPreco, origem: string, destino: string | null): string {
  return [servico, origem, destino ?? ''].join('|')
}

/** Agrupa as linhas em pares (serviço, origem e destino), do simples à revisão, e dentro do serviço por idioma. */
export function agruparPares<T extends PrecoPadrao>(linhas: readonly T[]): ParDoPadrao<T>[] {
  const pares = new Map<string, ParDoPadrao<T>>()
  for (const l of linhas) {
    const chave = chaveDoPar(l.servico, l.idiomaOrigem, l.idiomaDestino)
    const par = pares.get(chave) ?? {
      chave,
      servico: l.servico,
      direcao: l.direcao,
      idiomaOrigem: l.idiomaOrigem,
      idiomaDestino: l.idiomaDestino,
      pj: null,
      pf: null,
    }
    if (l.tipoCliente === 'pj') par.pj = l
    else par.pf = l
    pares.set(chave, par)
  }
  return [...pares.values()].sort(
    (a, b) =>
      (ORDEM_DO_SERVICO[a.servico] ?? 9) - (ORDEM_DO_SERVICO[b.servico] ?? 9) ||
      a.idiomaOrigem.localeCompare(b.idiomaOrigem) ||
      (a.idiomaDestino ?? '').localeCompare(b.idiomaDestino ?? ''),
  )
}

export interface NovoPar {
  servico: 'simples' | 'juramentada' | 'revisao'
  idiomaOrigem: string
  idiomaDestino: string
}

/**
 * Confere um par novo antes de acrescentar. Nulo = pode. Simples e juramentada têm par de idiomas com o português em
 * um dos lados (é o que dá a direção); revisão tem só o idioma do texto. Par que já está ativo não se repete.
 */
export function validarNovoPar(novo: NovoPar, existentes: readonly PrecoPadrao[]): string | null {
  if (!novo.idiomaOrigem) return novo.servico === 'revisao' ? 'Escolha o idioma.' : 'Escolha o idioma de origem.'
  const destino = novo.servico === 'revisao' ? null : novo.idiomaDestino
  if (novo.servico !== 'revisao') {
    if (!destino) return 'Escolha o idioma de destino.'
    if (destino === novo.idiomaOrigem) return 'Origem e destino precisam ser diferentes.'
    if (!direcaoDoPar(novo.idiomaOrigem, destino)) return 'Um dos idiomas do par precisa ser o português.'
  }
  const repetido = existentes.some(
    (l) => l.ativo && l.servico === novo.servico && l.idiomaOrigem === novo.idiomaOrigem && l.idiomaDestino === destino,
  )
  return repetido ? 'Esse par já está na tabela.' : null
}
