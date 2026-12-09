// Regras de cobrança do fornecedor externo: qual regra vale e quanto custa (T-17, docs/06 e docs/14 §4.6).
// Preço unitário em dezmilésimos (escala 4: R$ 0,0850 = 850); o resultado sai em centavos inteiros,
// arredondando meio para cima só no total. Moeda sempre acompanha o valor e nunca é convertida.

import type { DataISO } from './diasUteis'
import {
  type Centavos,
  type Dezmilesimos,
  dividirArredondando,
  formatarDecimalBR,
  formatarValorUnitario,
  type Moeda,
  multiplicarPreco,
  simboloMoeda,
} from './dinheiro'
import { type Faixas, faixasParaTexto, lerFaixas, valorPorFaixas } from './faixas'
import { lerCampoPrecoUnitario } from './formato'

/** Direção do par: tradução = estrangeiro → português; versão = português → estrangeiro. */
export type Direcao = 'traducao' | 'versao'
export type UnidadeRegra = 'lauda' | 'palavra' | 'pagina' | 'fixo' | 'manual'

export const UNIDADES_REGRA: readonly UnidadeRegra[] = ['lauda', 'palavra', 'pagina', 'fixo', 'manual']

/** Rótulos do protótipo (`UNID`). */
export const ROTULO_UNIDADE: Record<UnidadeRegra, string> = {
  lauda: 'Por lauda',
  palavra: 'Por palavra',
  pagina: 'Por página/folha do documento',
  fixo: 'Valor fixo por job',
  manual: 'Informado pelo tradutor',
}

export const PALAVRAS_POR_LAUDA_PADRAO = 180

export interface RegraCobranca {
  id?: string
  /** Código da etapa (TRD, REV, ASS…); null = qualquer etapa. */
  etapa: string | null
  /** Null = ambas as direções. */
  direcao: Direcao | null
  unidade: UnidadeRegra
  /** Preço unitário (escala 4); null em `manual` e em `pagina` só com faixas. */
  valor: Dezmilesimos | null
  moeda: Moeda
  palavrasPorLauda: number
  faixasDigital: Faixas | null
  faixasFisico: Faixas | null
  vigenteDesde: DataISO | null
  vigenteAte: DataISO | null
  ativo: boolean
}

export type ResultadoCusto =
  | { tipo: 'valor'; centavos: Centavos; moeda: Moeda }
  | { tipo: 'manual' }
  | { tipo: 'sem_dados' }

export interface EntradaCusto {
  /** Palavras da parte (contadas ou informadas). */
  palavras: number
  /** Páginas de cada documento (só para `pagina`). */
  documentos: readonly number[]
  /** Entrega física usa as faixas de físico, se a regra tiver. */
  fisico: boolean
}

/** Origem português → versão; qualquer outro → tradução (também EN → ES, como o protótipo). */
export function direcaoDoPar(origem: string, destino: string, codigoPortugues = 'pt'): Direcao {
  return origem === codigoPortugues && destino !== codigoPortugues ? 'versao' : 'traducao'
}

function inteiroNaoNegativo(x: number, nome: string): void {
  if (!Number.isSafeInteger(x) || x < 0) throw new RangeError(`${nome} inválido: ${x}`)
}

/** Quanto custa a parte pela regra. Valor zero é zero (não "sem dados"); `manual` não tem valor. */
export function custoPorRegra(regra: RegraCobranca, entrada: EntradaCusto): ResultadoCusto {
  if (regra.unidade === 'manual') return { tipo: 'manual' }
  const { moeda, valor } = regra
  const resultado = (centavos: Centavos): ResultadoCusto => ({ tipo: 'valor', centavos, moeda })

  if (regra.unidade === 'pagina') {
    if (entrada.documentos.length === 0) return { tipo: 'sem_dados' }
    for (const d of entrada.documentos) inteiroNaoNegativo(d, 'Páginas do documento')
    const faixas = entrada.fisico && regra.faixasFisico ? regra.faixasFisico : regra.faixasDigital
    if (faixas) return resultado(entrada.documentos.reduce((soma, d) => soma + valorPorFaixas(faixas, d), 0))
    if (valor === null) return { tipo: 'sem_dados' }
    const paginas = entrada.documentos.reduce((soma, d) => soma + d, 0)
    return resultado(multiplicarPreco(paginas, valor))
  }

  if (valor === null) return { tipo: 'sem_dados' }
  if (regra.unidade === 'fixo') return resultado(dividirArredondando(valor, 100))

  inteiroNaoNegativo(entrada.palavras, 'Palavras')
  if (regra.unidade === 'palavra') return resultado(multiplicarPreco(entrada.palavras, valor))
  // lauda: palavras ÷ palavras por lauda × valor; (valor / 10000 em reais) × 100 = centavos
  if (!Number.isSafeInteger(regra.palavrasPorLauda) || regra.palavrasPorLauda <= 0)
    throw new RangeError(`Palavras por lauda inválido: ${regra.palavrasPorLauda}`)
  return resultado(dividirArredondando(entrada.palavras * valor, regra.palavrasPorLauda * 100))
}

function vigenteEm(regra: RegraCobranca, data: DataISO): boolean {
  return (!regra.vigenteDesde || regra.vigenteDesde <= data) && (!regra.vigenteAte || data <= regra.vigenteAte)
}

/**
 * Regra que vale para a etapa e a direção na data (da conclusão da parte). Só ativas e vigentes.
 * Mais específica primeiro: etapa e direção iguais > etapa igual, direção vazia > qualquer etapa com a direção
 * > qualquer etapa e direção. Empate: a vigência mais recente, depois o id (nunca a ordem da lista).
 */
export function escolherRegra(
  regras: readonly RegraCobranca[],
  etapa: string,
  direcao: Direcao,
  data: DataISO,
): RegraCobranca | null {
  let melhor: { regra: RegraCobranca; pontos: number } | null = null
  const desempate = (a: RegraCobranca, b: RegraCobranca) =>
    (a.vigenteDesde ?? '').localeCompare(b.vigenteDesde ?? '') || (a.id ?? '').localeCompare(b.id ?? '')

  for (const regra of regras) {
    if (!regra.ativo || !vigenteEm(regra, data)) continue
    if (regra.etapa !== null && regra.etapa !== etapa) continue
    if (regra.direcao !== null && regra.direcao !== direcao) continue
    const pontos = (regra.etapa !== null ? 2 : 0) + (regra.direcao !== null ? 1 : 0)
    // etapa igual pesa mais que direção igual: etapa 2, direção 1 → 3 > 2 > 1 > 0
    if (!melhor || pontos > melhor.pontos || (pontos === melhor.pontos && desempate(regra, melhor.regra) > 0))
      melhor = { regra, pontos }
  }
  return melhor ? melhor.regra : null
}

// -- Serviço (etapa + direção) como aparece no formulário (protótipo `RSERV`) -----------------------------------

export interface OpcaoServico {
  chave: string
  etapa: string | null
  direcao: Direcao | null
  rotulo: string
}

export const OPCOES_SERVICO: readonly OpcaoServico[] = [
  { chave: 'TRD:traducao', etapa: 'TRD', direcao: 'traducao', rotulo: 'Tradução (estrangeiro → português)' },
  { chave: 'TRD:versao', etapa: 'TRD', direcao: 'versao', rotulo: 'Versão (português → estrangeiro)' },
  { chave: 'TRD:', etapa: 'TRD', direcao: null, rotulo: 'Tradução ou versão' },
  { chave: 'REV:', etapa: 'REV', direcao: null, rotulo: 'Revisão' },
  { chave: 'ASS:', etapa: 'ASS', direcao: null, rotulo: 'Assinatura (juramentada)' },
]

/** Chave do serviço da regra, igual à de `OPCOES_SERVICO` ("TRD:versao", "REV:", "*:"). */
export function chaveServico(regra: Pick<RegraCobranca, 'etapa' | 'direcao'>): string {
  return `${regra.etapa ?? '*'}:${regra.direcao ?? ''}`
}

/** Nome do serviço; regra importada com outra etapa mostra o nome da etapa (ou a sigla). */
export function rotuloServico(
  regra: Pick<RegraCobranca, 'etapa' | 'direcao'>,
  nomesEtapas: Readonly<Record<string, string>> = {},
): string {
  const opcao = OPCOES_SERVICO.find((o) => o.chave === chaveServico(regra))
  if (opcao) return opcao.rotulo
  const base = regra.etapa === null ? 'Qualquer etapa' : (nomesEtapas[regra.etapa] ?? regra.etapa)
  if (regra.direcao === 'traducao') return `${base} (estrangeiro → português)`
  if (regra.direcao === 'versao') return `${base} (português → estrangeiro)`
  return base
}

// -- Validação ------------------------------------------------------------------------------------------------

/** Mensagens da regra (vazio = pode salvar). O banco confere de novo. */
export function validarRegra(regra: RegraCobranca, nomesEtapas: Readonly<Record<string, string>> = {}): string[] {
  const erros: string[] = []
  const servico = rotuloServico(regra, nomesEtapas)
  const semFaixas = regra.faixasDigital === null
  if (regra.valor !== null && (!Number.isSafeInteger(regra.valor) || regra.valor < 0))
    erros.push(`${servico}: valor inválido`)
  if (['lauda', 'palavra', 'fixo'].includes(regra.unidade) && regra.valor === null)
    erros.push(`${servico}: informe o valor`)
  if (regra.unidade === 'pagina' && semFaixas && regra.valor === null)
    erros.push(`${servico}: informe o valor por página ou as faixas`)
  if (regra.unidade !== 'pagina' && (regra.faixasDigital || regra.faixasFisico))
    erros.push(`${servico}: faixas só valem na cobrança por página`)
  if (regra.faixasFisico && semFaixas) erros.push(`${servico}: informe as faixas antes das de físico`)
  if (!Number.isSafeInteger(regra.palavrasPorLauda) || regra.palavrasPorLauda <= 0)
    erros.push(`${servico}: palavras por lauda deve ser maior que zero`)
  if (regra.vigenteDesde && regra.vigenteAte && regra.vigenteDesde > regra.vigenteAte)
    erros.push(`${servico}: a vigência termina antes de começar`)
  return erros
}

/** Valida cada regra ativa e recusa duas regras abertas (sem fim de vigência) para o mesmo serviço. */
export function validarRegras(
  regras: readonly RegraCobranca[],
  nomesEtapas: Readonly<Record<string, string>> = {},
): string[] {
  const ativas = regras.filter((r) => r.ativo)
  const erros = ativas.flatMap((r) => validarRegra(r, nomesEtapas))
  const vistas = new Set<string>()
  const repetidas = new Set<string>()
  for (const r of ativas) {
    if (r.vigenteAte) continue
    const chave = chaveServico(r)
    if (vistas.has(chave)) repetidas.add(chave)
    vistas.add(chave)
  }
  for (const r of ativas)
    if (!r.vigenteAte && repetidas.delete(chaveServico(r)))
      erros.push(`Há mais de um valor para ${rotuloServico(r, nomesEtapas)}`)
  return erros
}

// -- Texto ----------------------------------------------------------------------------------------------------

/** Como a regra aparece na lista e no formulário (`regraTxt` do protótipo). */
export function textoRegra(regra: RegraCobranca): string {
  const v = regra.valor === null ? '' : formatarValorUnitario(regra.valor, regra.moeda)
  switch (regra.unidade) {
    case 'lauda':
      return `${v} a lauda`
    case 'palavra':
      return `${v} por palavra`
    case 'fixo':
      return `${v} fixo`
    case 'manual':
      return 'informado pelo tradutor'
    case 'pagina':
      if (regra.faixasDigital) {
        const fisico = regra.faixasFisico ? ` (físico: ${faixasParaTexto(regra.faixasFisico)})` : ''
        // As faixas são números puros: fora do real, o resumo diz a moeda para não parecer R$.
        const moeda = regra.moeda === 'BRL' ? '' : ` em ${simboloMoeda(regra.moeda)}`
        return `faixas${moeda}: ${faixasParaTexto(regra.faixasDigital)}${fisico}`
      }
      return `${v} por página`
  }
}

export const TEXTO_SEM_VALORES = 'Define o valor a cada job'

/** Uma linha por regra ativa que tem valor ("Revisão: R$ 0,05 por palavra"); sem nenhuma, "Define o valor a cada job". */
export function textoValores(
  regras: readonly RegraCobranca[],
  nomesEtapas: Readonly<Record<string, string>> = {},
): string[] {
  const comValor = regras.filter((r) => r.ativo && r.unidade !== 'manual')
  if (comValor.length === 0) return [TEXTO_SEM_VALORES]
  return comValor.map((r) => `${rotuloServico(r, nomesEtapas).replace(/ \(.*\)/, '')}: ${textoRegra(r)}`)
}

// -- Linha do formulário ↔ regra -------------------------------------------------------------------------------

/** O que a pessoa vê e digita numa linha de "Valores que cobra" (tudo em texto, como nos campos). */
export interface LinhaRegra {
  id?: string
  etapa: string | null
  direcao: Direcao | null
  unidade: UnidadeRegra
  /** Preço unitário digitado ("18", "0,085"). */
  valor: string
  /** Faixas digitais digitadas ("1:12 | +2"). */
  faixas: string
  faixasFisico: string
  /** Moeda do valor e das faixas; a linha nova nasce em real. Sem campo na tela quando o valor é definido a cada job. */
  moeda: Moeda
  /** Moeda gravada da regra lida (T-139): o US$ retirado da escolha continua na lista só para quem já o tem. Linha nova: ausente. */
  moedaGravada?: Moeda
  // Não aparecem na tela; voltam como vieram para a regra não mudar ao salvar (bug 14 do protótipo).
  palavrasPorLauda: number
  vigenteDesde: DataISO | null
  vigenteAte: DataISO | null
}

/** Linha em branco para "+ Valor": tradução ou versão, por lauda. */
export function novaLinhaRegra(): LinhaRegra {
  return {
    etapa: 'TRD',
    direcao: null,
    unidade: 'lauda',
    valor: '',
    faixas: '',
    faixasFisico: '',
    moeda: 'BRL',
    palavrasPorLauda: PALAVRAS_POR_LAUDA_PADRAO,
    vigenteDesde: null,
    vigenteAte: null,
  }
}

export function regraParaLinha(regra: RegraCobranca): LinhaRegra {
  return {
    id: regra.id,
    etapa: regra.etapa,
    direcao: regra.direcao,
    unidade: regra.unidade,
    valor: regra.valor === null ? '' : formatarDecimalBR(regra.valor, 4, { minimoCasas: 2 }),
    faixas: regra.faixasDigital ? faixasParaTexto(regra.faixasDigital) : '',
    faixasFisico: regra.faixasFisico ? faixasParaTexto(regra.faixasFisico) : '',
    moeda: regra.moeda,
    moedaGravada: regra.moeda,
    palavrasPorLauda: regra.palavrasPorLauda,
    vigenteDesde: regra.vigenteDesde,
    vigenteAte: regra.vigenteAte,
  }
}

export type ResultadoLinha = { regra: RegraCobranca } | { erros: string[] }

/**
 * Lê a linha digitada. A unidade escolhida é preservada exatamente; valor e faixas só entram quando a
 * unidade os usa ("manual" não tem valor; faixas só em "por página").
 */
export function linhaParaRegra(linha: LinhaRegra, nomesEtapas: Readonly<Record<string, string>> = {}): ResultadoLinha {
  const servico = rotuloServico(linha, nomesEtapas)
  const erros: string[] = []

  let valor: Dezmilesimos | null = null
  if (linha.unidade !== 'manual' && linha.valor.trim() !== '') {
    const lido = lerCampoPrecoUnitario(linha.valor)
    if (!lido.valido) erros.push(`${servico}: ${lido.erro ?? 'valor inválido'}`)
    else valor = lido.dezmilesimos
  }

  let faixasDigital: Faixas | null = null
  let faixasFisico: Faixas | null = null
  if (linha.unidade === 'pagina') {
    if (linha.faixas.trim() !== '') {
      const r = lerFaixas(linha.faixas)
      if ('erro' in r) erros.push(`${servico}: ${r.erro}`)
      else faixasDigital = r.faixas
    }
    if (linha.faixasFisico.trim() !== '') {
      const r = lerFaixas(linha.faixasFisico)
      if ('erro' in r) erros.push(`${servico} (físico): ${r.erro}`)
      else faixasFisico = r.faixas
    }
  }
  if (erros.length) return { erros }

  const regra: RegraCobranca = {
    id: linha.id,
    etapa: linha.etapa,
    direcao: linha.direcao,
    unidade: linha.unidade,
    valor,
    moeda: linha.moeda,
    palavrasPorLauda: linha.palavrasPorLauda,
    faixasDigital,
    faixasFisico,
    vigenteDesde: linha.vigenteDesde,
    vigenteAte: linha.vigenteAte,
    ativo: true,
  }
  const invalidas = validarRegra(regra, nomesEtapas)
  return invalidas.length ? { erros: invalidas } : { regra }
}

/** Todas as linhas: regras prontas para gravar ou todas as mensagens (inclusive serviço repetido). */
export function linhasParaRegras(
  linhas: readonly LinhaRegra[],
  nomesEtapas: Readonly<Record<string, string>> = {},
): { regras: RegraCobranca[] } | { erros: string[] } {
  const regras: RegraCobranca[] = []
  const erros: string[] = []
  for (const l of linhas) {
    const r = linhaParaRegra(l, nomesEtapas)
    if ('erros' in r) erros.push(...r.erros)
    else regras.push(r.regra)
  }
  if (erros.length === 0) erros.push(...validarRegras(regras, nomesEtapas))
  return erros.length ? { erros } : { regras }
}
