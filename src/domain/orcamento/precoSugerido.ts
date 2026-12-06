/**
 * Preço sugerido a partir da tabela do cliente (T-36, R19–R23).
 * docs/04 "Cálculo de valores"; docs/12 §2; docs/14 §4.17 (`cliente_precos`) e §17.1;
 * protótipo `precoCli` l. 273, `defaultsCli` l. 275, `fmtTipo` l. 312.
 *
 * Preço unitário em `Dezmilesimos` (`cliente_precos.valor numeric(14,4)`, `dinheiro.ts`).
 * Aqui não há conta: o valor da linha passa adiante como está.
 */

import type { Dezmilesimos, Moeda } from '../dinheiro'
import { alvosDoItem, cobrancaDaFormatacao, type ItemOrcamento, type Servico, tipoDeTraducao } from './item'

/** Enum `servico_preco` (docs/14 §11). */
export type ServicoPreco = 'simples' | 'juramentada' | 'revisao' | 'diagramacao_pagina' | 'imagem'

/** Enum `unidade` (docs/14 §11). */
export type Unidade = 'palavra' | 'lauda' | 'pagina' | 'documento' | 'imagem' | 'minuto' | 'hora'

/** Linha de `cliente_precos`. Idioma nulo = qualquer. */
export interface PrecoDoCliente {
  servico: ServicoPreco
  direcao: 'traducao' | 'versao' | null
  idiomaOrigem: string | null
  idiomaDestino: string | null
  unidade: Unidade
  /** Nulo = sem preço; zero é preço válido. */
  valor: Dezmilesimos | null
  moeda: Moeda
  ativo: boolean
}

export interface Sugestao {
  valor: Dezmilesimos
  unidade: Unidade
}

/** R19: qual linha da tabela do cliente vale para o serviço. Sem linha = sem sugestão. */
export function servicoDoPreco(servico: Servico): ServicoPreco | null {
  switch (servico) {
    case 'revisao':
      return 'revisao'
    case 'juramentada':
      return 'juramentada'
    case 'simples':
    case 'certificada':
    case 'video':
      return 'simples'
    default:
      return null
  }
}

/** Quantos idiomas da linha batem com o par (−1 = não serve). */
function encaixe(linha: PrecoDoCliente, origem: string | null, destino: string | null): number {
  if (linha.idiomaOrigem !== null && linha.idiomaOrigem !== origem) return -1
  if (linha.idiomaDestino !== null && linha.idiomaDestino !== destino) return -1
  return (linha.idiomaOrigem !== null ? 1 : 0) + (linha.idiomaDestino !== null ? 1 : 0)
}

/** A linha mais específica que serve ao par (R20: a do par prevalece sobre a geral). */
function melhorLinha(linhas: readonly PrecoDoCliente[], origem: string | null, destino: string | null) {
  let melhor: PrecoDoCliente | null = null
  let nota = -1
  for (const l of linhas) {
    const n = encaixe(l, origem, destino)
    if (n > nota) {
      melhor = l
      nota = n
    }
  }
  return melhor
}

function comMoeda(linha: PrecoDoCliente | null, moedaOrcamento: Moeda): Sugestao | null {
  if (!linha || linha.valor === null) return null
  // R23: moeda do cliente diferente da do orçamento = sem sugestão (nunca misturar moedas).
  if (linha.moeda !== moedaOrcamento) return null
  return { valor: linha.valor, unidade: linha.unidade }
}

/**
 * R19, R20, R23: preço sugerido para um alvo do item.
 * Direção = versão quando o tipo (R3) começa por "Versão"; sem preço na direção pedida, usa a
 * outra. Em cada direção, a linha do par prevalece sobre a geral.
 */
export function precoSugerido(
  item: ItemOrcamento,
  precos: readonly PrecoDoCliente[],
  moedaOrcamento: Moeda,
  alvo = 0,
): Sugestao | null {
  const servico = servicoDoPreco(item.servico)
  if (!servico) return null
  const validas = precos.filter((l) => l.ativo && l.servico === servico && l.valor !== null)
  const origem = item.idiomaOrigem
  // Serviço sem par (Revisão) tem destino nulo: só a linha geral ou a da origem servem.
  const destino = alvosDoItem(item)[alvo]?.idioma ?? null
  if (servico === 'revisao') return comMoeda(melhorLinha(validas, origem, destino), moedaOrcamento)
  const pedida = tipoDeTraducao(item).startsWith('Versão') ? 'versao' : 'traducao'
  const outra = pedida === 'versao' ? 'traducao' : 'versao'
  const linha =
    melhorLinha(
      validas.filter((l) => l.direcao === pedida),
      origem,
      destino,
    ) ??
    melhorLinha(
      validas.filter((l) => l.direcao === outra),
      origem,
      destino,
    )
  return comMoeda(linha, moedaOrcamento)
}

/**
 * R21: preço sugerido da formatação. Diagramação/Editoração = preço por página do cliente;
 * Imagens diagramadas = preço por imagem.
 */
export function precoSugeridoFormatacao(
  item: Pick<ItemOrcamento, 'servico' | 'formatacao'>,
  precos: readonly PrecoDoCliente[],
  moedaOrcamento: Moeda,
): Sugestao | null {
  const cobranca = cobrancaDaFormatacao(item)
  if (!cobranca) return null
  const servico: ServicoPreco = cobranca === 'pagina' ? 'diagramacao_pagina' : 'imagem'
  const linha = melhorLinha(
    precos.filter((l) => l.ativo && l.servico === servico && l.valor !== null),
    null,
    null,
  )
  return comMoeda(linha, moedaOrcamento)
}

/**
 * R22 (`precoAutoV`): a sugestão nova só substitui o preço se ele está vazio ou ainda é igual à
 * última sugestão (o consultor não mexeu). Devolve o preço a usar e a sugestão a guardar.
 */
export function aplicarSugestao(
  precoAtual: Dezmilesimos | null,
  sugestaoAnterior: Dezmilesimos | null,
  sugestaoNova: Dezmilesimos | null,
): { preco: Dezmilesimos | null; sugestao: Dezmilesimos | null } {
  if (sugestaoNova === null) return { preco: precoAtual, sugestao: sugestaoAnterior }
  const intocado = precoAtual === null || (sugestaoAnterior !== null && precoAtual === sugestaoAnterior)
  return intocado ? { preco: sugestaoNova, sugestao: sugestaoNova } : { preco: precoAtual, sugestao: sugestaoAnterior }
}
