/**
 * Preço sugerido pela tabela padrão da Prime (T-123, parte 1). docs/04 "Cálculo de valores"; docs/14 §4.17a
 * (`precos_padrao`); decisão da Fernanda de 09/12 (T-35, 3ª rodada).
 *
 * Ordem da sugestão: o preço do próprio cliente (para a direção pedida e, se faltar, a outra) vem primeiro; a tabela
 * padrão só entra quando o cliente não tem **nenhum** preço do serviço. Preço unitário em `Dezmilesimos`; nada aqui
 * faz conta e nenhum valor da tabela fica no código (a tabela vem do banco, editável pela coordenação).
 */

import type { TipoCliente } from '../clientes'
import type { Centavos, Dezmilesimos, Moeda } from '../dinheiro'
import { lerCampoPrecoUnitario } from '../formato'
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
  /**
   * Mínimo do orçamento inteiro, em centavos, quando o preço vem desta linha (juramentada de francês: R$ 180,00). Nulo =
   * sem mínimo. Vem do banco; nada fixo no código.
   */
  valorMinimo: Centavos | null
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
 * par, na direção exata do par (sem cair na outra direção). Revisão: a linha do idioma do texto. Sem linha (italiano, alemão, idioma raro) = nulo.
 */
export function precoPadraoSugerido(
  item: ItemOrcamento,
  tabela: readonly PrecoPadrao[],
  tipoCliente: TipoDoPadrao | null,
  alvo = 0,
): Sugestao | null {
  const linha = linhaDoPadrao(item, tabela, tipoCliente, alvo)
  return linha?.valor == null ? null : { valor: linha.valor, unidade: linha.unidade }
}

/** A linha ativa e com valor da tabela padrão que serve ao alvo do item, ou nulo. */
function linhaDoPadrao(
  item: ItemOrcamento,
  tabela: readonly PrecoPadrao[],
  tipoCliente: TipoDoPadrao | null,
  alvo: number,
): PrecoPadrao | null {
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
  return linha ?? null
}

/** O que a tabela padrão precisa saber do cliente do orçamento. */
export interface ContextoDoPadrao {
  padrao: readonly PrecoPadrao[]
  /** Tipo do cliente (cadastrado ou escolhido para o cliente novo); nulo = sem sugestão do padrão. */
  tipoCliente: TipoCliente | null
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
 * padrão da Prime pelo tipo do cliente.
 */
export function precoSugeridoComPadrao(
  item: ItemOrcamento,
  precosDoCliente: readonly PrecoDoCliente[],
  contexto: ContextoDoPadrao,
  alvo = 0,
): Sugestao | null {
  if (clienteTemPrecoDoServico(item, precosDoCliente)) return precoSugerido(item, precosDoCliente, alvo)
  return precoPadraoSugerido(item, contexto.padrao, tipoParaPadrao(contexto.tipoCliente), alvo)
}

/**
 * Mínimo do orçamento que vem da tabela padrão para este alvo do item (T-123, 4ª rodada: o trabalho nunca custa menos
 * que o mínimo da linha, pelo orçamento inteiro). Só existe quando o preço sugerido vem da tabela padrão (o cliente
 * não tem preço do serviço) e a linha tem mínimo; é guardado no item junto com a sugestão.
 */
export function minimoDoPadraoSugerido(
  item: ItemOrcamento,
  precosDoCliente: readonly PrecoDoCliente[],
  contexto: ContextoDoPadrao,
  alvo = 0,
): Centavos | null {
  if (clienteTemPrecoDoServico(item, precosDoCliente)) return null
  const linha = linhaDoPadrao(item, contexto.padrao, tipoParaPadrao(contexto.tipoCliente), alvo)
  return linha?.valorMinimo ?? null
}

/**
 * O mínimo do padrão vale para o item? Só enquanto o item tem o mínimo guardado e algum destino ainda está com o preço
 * que a tabela sugeriu para o destino que trouxe o mínimo (`precoDoMinimo`); quem digita outro preço tira o mínimo.
 * Devolve o mínimo em centavos ou nulo.
 */
export function minimoDoPadraoVigente(
  minimoGuardado: Centavos | null,
  precoDoMinimo: Dezmilesimos | null,
  precosDosDestinos: readonly (Dezmilesimos | null)[],
): Centavos | null {
  if (minimoGuardado === null || precoDoMinimo === null) return null
  return precosDosDestinos.some((p) => p === precoDoMinimo) ? minimoGuardado : null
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

/** Resultado de conferir o que foi digitado na tabela padrão: erros por linha e as linhas que mudaram. */
export interface AlteracoesDosPrecos<T> {
  erros: Record<string, string>
  alteradas: T[]
}

/**
 * Confere os valores digitados e devolve só as linhas que mudaram (valor ou ativo). `textoDe` é o texto da caixa;
 * `ativoDoPar` diz se o par ficará ativo. Qualquer erro impede a gravação (o chamador olha `erros`).
 */
export function alteracoesDosPrecos<T extends PrecoPadrao & { id: string }>(
  pares: readonly ParDoPadrao<T>[],
  textoDe: (linha: T) => string,
  ativoDoPar: (par: ParDoPadrao<T>) => boolean,
): AlteracoesDosPrecos<T> {
  const erros: Record<string, string> = {}
  const alteradas: T[] = []
  for (const p of pares) {
    const ativo = ativoDoPar(p)
    for (const l of [p.pj, p.pf]) {
      if (!l) continue
      const leitura = lerCampoPrecoUnitario(textoDe(l))
      if (!leitura.valido) erros[l.id] = leitura.erro ?? 'Valor inválido'
      else if (leitura.dezmilesimos === null) erros[l.id] = 'Informe o valor'
      else if (leitura.dezmilesimos !== l.valor || ativo !== l.ativo)
        alteradas.push({ ...l, valor: leitura.dezmilesimos, ativo })
    }
  }
  return { erros, alteradas }
}
