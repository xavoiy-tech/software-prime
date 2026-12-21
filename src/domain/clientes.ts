// Clientes: cadastro, tabela de preço, condição de pagamento, follow-up e filtro da lista (T-18).
// Regras: docs/04, docs/07, docs/14 §4.11 a §4.18; protótipo `cliForm`, `tabDe`/`tabUn`, `precoCli`, `tabTxt`,
// `cpgTxt`, `fupProx`/`fupDue`. Funções puras, sem React nem Supabase.
//
// Dinheiro (AGENTS.md regra 3): valor mínimo e B.V. em valor ficam em centavos (escala 2); percentual
// (urgência e B.V. em %) na escala 2 (15,5% = 1550); preço unitário em dezmilésimos (escala 4, R$ 0,085 = 850).
// Preço vazio é "sem preço" (null); zero é preço válido.

import { type DataISO, diasCorridosEntre, somarDias } from './diasUteis'
import { type Centavos, type Dezmilesimos, formatarValorUnitario, type Moeda } from './dinheiro'
import { soDigitos } from './documentos'
import { ordenarEquipe, type PessoaEquipe } from './equipe'
import type { BaseVencimento } from './parcelas'
import { normalizarBusca } from './sugestoes'

// ---------------------------------------------------------------------------
// Tipos e rótulos

export type TipoCliente = 'pf' | 'pj' | 'agencia' | 'estrangeira'

export const TIPOS_CLIENTE: readonly TipoCliente[] = ['pf', 'pj', 'agencia', 'estrangeira']

/** Tipos oferecidos para escolha na tela (T-138). Agência e empresa estrangeira seguem válidas no banco. */
export const TIPOS_CLIENTE_OFERECIDOS: readonly TipoCliente[] = ['pf', 'pj']

/** Opções da lista de tipo: as oferecidas e, se o cliente já tem um tipo antigo, esse também (para não perdê-lo). */
export function tiposParaEscolha(atual?: TipoCliente | null): readonly TipoCliente[] {
  return atual && !TIPOS_CLIENTE_OFERECIDOS.includes(atual)
    ? [...TIPOS_CLIENTE_OFERECIDOS, atual]
    : TIPOS_CLIENTE_OFERECIDOS
}

/**
 * Opções do campo Tipo na ficha do cliente. O cliente gravado sem tipo (`salvo === null`, os da planilha, T-126)
 * também tem a opção em branco (`null`), para salvar sem escolher; o cliente novo (`salvo` indefinido) e o que já tem
 * tipo não têm.
 */
export function opcoesTipoDaFicha(
  salvo: TipoCliente | null | undefined,
  atual: TipoCliente | null,
): ReadonlyArray<TipoCliente | null> {
  const tipos = tiposParaEscolha(atual)
  return salvo === null ? [null, ...tipos] : tipos
}

export const ROTULO_TIPO_CLIENTE: Record<TipoCliente, string> = {
  pf: 'Pessoa física',
  pj: 'Pessoa jurídica',
  agencia: 'Agência',
  estrangeira: 'Empresa estrangeira',
}

/** Rótulo do tipo; cliente sem tipo (T-126) fica em branco. */
export function rotuloTipoCliente(tipo: TipoCliente | null): string {
  return tipo === null ? '' : ROTULO_TIPO_CLIENTE[tipo]
}

export type DocumentoFiscal = 'nf' | 'invoice' | 'sem'

export const DOCUMENTOS_FISCAIS: readonly DocumentoFiscal[] = ['nf', 'invoice', 'sem']

export const ROTULO_DOCUMENTO_FISCAL: Record<DocumentoFiscal, string> = {
  nf: 'Emissão de nota fiscal',
  invoice: 'Emissão de invoice/fatura',
  sem: 'Sem emissão de nota fiscal',
}

export type TipoValor = 'pct' | 'valor'

export type ServicoPreco = 'simples' | 'juramentada' | 'revisao' | 'diagramacao_pagina' | 'imagem'

export type Direcao = 'traducao' | 'versao'

export type UnidadePreco = 'lauda' | 'palavra' | 'pagina' | 'imagem'

/** Unidades que o cliente escolhe na tabela (simples, juramentada, revisão). */
export type UnidadeTexto = 'lauda' | 'palavra'

export const UNIDADES_TEXTO: readonly UnidadeTexto[] = ['lauda', 'palavra']

export const ROTULO_UNIDADE_TEXTO: Record<UnidadeTexto, string> = { lauda: 'por lauda', palavra: 'por palavra' }

/** Linha da tabela de preço do cliente. Par de idiomas nulo = vale para qualquer par (hoje, sempre nulo). */
export interface PrecoCliente {
  servico: ServicoPreco
  direcao: Direcao | null
  idiomaOrigem: string | null
  idiomaDestino: string | null
  unidade: UnidadePreco
  /** Preço unitário na escala 4; null = sem preço. */
  valor: Dezmilesimos | null
}

/** A grade da tela: 3 serviços de texto (com versão e tradução) mais diagramação e imagens. */
export interface GradePrecos {
  simples: { versao: Dezmilesimos | null; traducao: Dezmilesimos | null; unidade: UnidadeTexto }
  juramentada: { versao: Dezmilesimos | null; traducao: Dezmilesimos | null; unidade: UnidadeTexto }
  revisao: { valor: Dezmilesimos | null; unidade: UnidadeTexto }
  /** Diagramação, por página. */
  diagramacaoPagina: Dezmilesimos | null
  /** Imagens, por imagem. */
  imagem: Dezmilesimos | null
}

export function gradeVazia(): GradePrecos {
  return {
    simples: { versao: null, traducao: null, unidade: 'lauda' },
    juramentada: { versao: null, traducao: null, unidade: 'lauda' },
    revisao: { valor: null, unidade: 'lauda' },
    diagramacaoPagina: null,
    imagem: null,
  }
}

/** Cliente sem tipo (nulo, T-126) não é pessoa física. */
export function ehPessoaFisica(tipo: TipoCliente | null): boolean {
  return tipo === 'pf'
}

/**
 * Agência e empresa estrangeira seguem as regras de pessoa jurídica (`tipoCli` do protótipo). O cliente sem tipo
 * (nulo, T-126) também: tem solicitantes, parcelas e a tabela de preços padrão de empresa.
 */
export function regrasComoPJ(tipo: TipoCliente | null): boolean {
  return tipo !== 'pf'
}

/** Solicitante (contato do cliente). `id` nulo = novo. O telefone existe no banco, mas a tela não mostra (T-18 #7). */
export interface Solicitante {
  id: string | null
  nome: string
  email: string
}

/** Cliente como a tela o enxerga (valores já convertidos pelo `src/lib/clientes.ts`). */
export interface ClienteCadastro {
  id: string
  nome: string
  /** Nulo = não informado (clientes da planilha, T-126); tratado como empresa. */
  tipo: TipoCliente | null
  email: string | null
  telefone: string | null
  clienteDesde: DataISO | null
  atendenteId: string | null
  moeda: Moeda
  valorMinimo: Centavos | null
  /** Percentual na escala 2 (20% = 2000). */
  urgenciaPct: number
  bvTipo: TipoValor
  /** Escala 2: centavos com `valor`, percentual com `pct`. Null = sem B.V. */
  bvValor: number | null
  condicaoPagamento: string | null
  condicaoDias: number | null
  condicaoTexto: string | null
  documentoFiscal: DocumentoFiscal
  /** De onde o vencimento conta: entrega do serviço (padrão) ou emissão da nota (T-83 B4). */
  vencimentoBase: BaseVencimento
  formaPagamento: string | null
  particularidadesTrabalho: string | null
  particularidadesFinanceiro: string | null
  obs: string | null
  followUpUltimo: DataISO | null
  followUpDias: number
  pendente: boolean
  ativo: boolean
  /** Texto exato do banco: volta como está na trava de edição simultânea (não passa por Date). */
  atualizadoEm: string
  /** CPF, CNPJ ou Tax ID como digitado; vazio quando não há ou quando o perfil não lê. */
  documento: string
  /** Endereço como digitado (T-126); vazio quando não há ou quando o perfil não lê. */
  endereco: string
  solicitantes: Solicitante[]
  precos: PrecoCliente[]
}

// ---------------------------------------------------------------------------
// Padrões de cliente novo (T-18 R10, pergunta 4)

export const FOLLOW_UP_PADRAO_DIAS = 30

export interface PadroesCliente {
  moeda: Moeda
  urgenciaPct: number
  bvTipo: TipoValor
  bvValor: number | null
  followUpDias: number
  unidade: UnidadeTexto
  /** Código da condição; null = nenhuma escolhida. */
  condicaoPagamento: string | null
  documentoFiscal: DocumentoFiscal
}

/**
 * O que o cadastro novo já traz. Pessoa física paga antecipado e não tem nota (docs/07); os demais
 * começam sem condição e com nota fiscal (sem tipo, como empresa). Tudo editável: não é regra do banco.
 */
export function padroesNovoCliente(tipo: TipoCliente | null): PadroesCliente {
  const pf = ehPessoaFisica(tipo)
  return {
    moeda: 'BRL',
    urgenciaPct: 0,
    bvTipo: 'pct',
    bvValor: null,
    followUpDias: FOLLOW_UP_PADRAO_DIAS,
    unidade: 'lauda',
    condicaoPagamento: pf ? 'avista' : null,
    documentoFiscal: pf ? 'sem' : 'nf',
  }
}

// ---------------------------------------------------------------------------
// Tabela de preço: grade da tela ↔ linhas do banco

function semPar(p: PrecoCliente): boolean {
  return p.idiomaOrigem === null && p.idiomaDestino === null
}

function linha(
  servico: ServicoPreco,
  direcao: Direcao | null,
  unidade: UnidadePreco,
  valor: Dezmilesimos | null,
): PrecoCliente {
  return { servico, direcao, idiomaOrigem: null, idiomaDestino: null, unidade, valor }
}

/**
 * Grade da tela → linhas do banco. Sempre as 7 linhas (simples e juramentada em versão e tradução,
 * revisão, diagramação, imagens): campo vazio vira `valor` nulo, nunca some a linha. A unidade do grupo
 * vale para as duas direções.
 */
export function gradeParaPrecos(grade: GradePrecos): PrecoCliente[] {
  const { simples, juramentada, revisao } = grade
  return [
    linha('simples', 'versao', simples.unidade, simples.versao),
    linha('simples', 'traducao', simples.unidade, simples.traducao),
    linha('juramentada', 'versao', juramentada.unidade, juramentada.versao),
    linha('juramentada', 'traducao', juramentada.unidade, juramentada.traducao),
    linha('revisao', null, revisao.unidade, revisao.valor),
    linha('diagramacao_pagina', null, 'pagina', grade.diagramacaoPagina),
    linha('imagem', null, 'imagem', grade.imagem),
  ]
}

function acharLinha(precos: readonly PrecoCliente[], servico: ServicoPreco, direcao: Direcao | null) {
  return precos.find((p) => semPar(p) && p.servico === servico && p.direcao === direcao)
}

function unidadeTexto(u: UnidadePreco | undefined): UnidadeTexto {
  return u === 'palavra' ? 'palavra' : 'lauda'
}

/**
 * Linhas do banco → grade da tela. Linhas com par de idiomas ficam de fora (a grade só mostra o preço
 * geral; elas continuam no banco). A unidade do grupo é a da linha de tradução, ou a da versão se faltar.
 */
export function precosParaGrade(precos: readonly PrecoCliente[]): GradePrecos {
  const grupo = (servico: 'simples' | 'juramentada') => {
    const versao = acharLinha(precos, servico, 'versao')
    const traducao = acharLinha(precos, servico, 'traducao')
    return {
      versao: versao?.valor ?? null,
      traducao: traducao?.valor ?? null,
      unidade: unidadeTexto((traducao ?? versao)?.unidade),
    }
  }
  const rev = acharLinha(precos, 'revisao', null)
  return {
    simples: grupo('simples'),
    juramentada: grupo('juramentada'),
    revisao: { valor: rev?.valor ?? null, unidade: unidadeTexto(rev?.unidade) },
    diagramacaoPagina: acharLinha(precos, 'diagramacao_pagina', null)?.valor ?? null,
    imagem: acharLinha(precos, 'imagem', null)?.valor ?? null,
  }
}

/** Linhas para gravar: a moeda de cada linha é sempre a do cliente (as duas andam juntas). */
export function precosParaGravar(
  precos: readonly PrecoCliente[],
  moeda: Moeda,
): Array<PrecoCliente & { moeda: Moeda }> {
  return precos.map((p) => ({ ...p, moeda }))
}

/** Serviço que o cliente pode ter na tabela; Transcrição não tem preço do cliente (docs/12, `precoCli`). */
export type ServicoCotado = ServicoPreco | 'transcricao'

export interface PrecoSugerido {
  valor: Dezmilesimos
  unidade: UnidadePreco
}

/**
 * Preço que a tabela do cliente sugere (protótipo `precoCli`). Versão usa o preço de versão e, se vazio,
 * o de tradução (e vice-versa); revisão usa o da revisão; Transcrição não tem preço. Zero é preço válido;
 * só `null` é "sem preço". O mapeamento "serviço do item → serviço da tabela" é da Fase 2: os serviços
 * sem linha própria pedem `simples`. Linhas com par de idiomas não entram (preço geral apenas).
 */
export function precoDoCliente(
  precos: readonly PrecoCliente[],
  { servico, direcao }: { servico: ServicoCotado; direcao: Direcao | null },
): PrecoSugerido | null {
  if (servico === 'transcricao') return null
  const pedida = direcao ?? 'traducao'
  const oposta: Direcao = pedida === 'versao' ? 'traducao' : 'versao'
  const candidatas: Array<PrecoCliente | undefined> =
    servico === 'simples' || servico === 'juramentada'
      ? [acharLinha(precos, servico, pedida), acharLinha(precos, servico, oposta)]
      : [acharLinha(precos, servico, null)]
  const achada = candidatas.find((c) => c && c.valor !== null)
  if (!achada || achada.valor === null) return null
  return { valor: achada.valor, unidade: achada.unidade }
}

function textoPreco(valor: Dezmilesimos | null, unidade: UnidadePreco, moeda: Moeda): string {
  if (valor === null) return '—'
  return formatarValorUnitario(valor, moeda) + (unidade === 'palavra' ? '/pal.' : '')
}

/**
 * Linhas de texto da tabela resumida da lista (`tabTxt`):
 * "Simples: V R$ 35,00 · T R$ 30,00", "Jur.: …", "Revisão: …". Sem preço algum → ["—"].
 */
export function resumoTabelaPrecos(precos: readonly PrecoCliente[], moeda: Moeda): string[] {
  const g = precosParaGrade(precos)
  const linhas: string[] = []
  for (const [rotulo, grupo] of [
    ['Simples', g.simples],
    ['Jur.', g.juramentada],
  ] as const) {
    if (grupo.versao !== null || grupo.traducao !== null)
      linhas.push(
        `${rotulo}: V ${textoPreco(grupo.versao, grupo.unidade, moeda)} · T ${textoPreco(grupo.traducao, grupo.unidade, moeda)}`,
      )
  }
  if (g.revisao.valor !== null) linhas.push(`Revisão: ${textoPreco(g.revisao.valor, g.revisao.unidade, moeda)}`)
  return linhas.length ? linhas : ['—']
}

// ---------------------------------------------------------------------------
// Condição de pagamento (R7)

export type ModoCobranca = 'antecipado' | 'nota' | 'mensal'

/** Linha de `condicoes_pagamento`. `dias` nulo = informado no cliente (mensal, outro). */
export interface CondicaoPagamento {
  codigo: string
  nome: string
  modo: ModoCobranca
  dias: number | null
  foraOMes: boolean
  /** Prazos de cada parcela ("30/60" = [30, 60]); nulo ou ausente = uma só (T-83 B2). */
  parcelasDias?: readonly number[] | null
}

export interface CondicaoDoCliente {
  codigo: string | null
  dias: number | null
  texto: string | null
}

const SEM_CONDICAO: CondicaoDoCliente = { codigo: null, dias: null, texto: null }

/** Primeiro número do texto ("45 dias após a nota" → 45); sem número → 0 (`cpgSave`). */
function primeiroNumero(texto: string): number {
  const m = /\d+/.exec(texto)
  return m ? Number(m[0]) : 0
}

function inteiroNaoNegativo(n: number | null | undefined): number {
  return typeof n === 'number' && Number.isSafeInteger(n) && n > 0 ? n : 0
}

/**
 * Dias efetivos e texto que vão para o banco (`cpgSave`): os dias vêm da tabela; no faturamento mensal,
 * do campo "Prazo (dias)"; em "Outro prazo", do primeiro número do texto (0 se não houver). Código vazio
 * ou desconhecido (legado) → sem condição.
 */
export function normalizarCondicao(
  entrada: CondicaoDoCliente,
  condicoes: readonly CondicaoPagamento[],
): CondicaoDoCliente {
  const c = condicoes.find((x) => x.codigo === entrada.codigo)
  if (!c) return SEM_CONDICAO
  if (c.codigo === 'outro') {
    const texto = (entrada.texto ?? '').trim()
    return { codigo: c.codigo, dias: primeiroNumero(texto), texto: texto === '' ? null : texto }
  }
  if (c.modo === 'mensal' || c.dias === null)
    return { codigo: c.codigo, dias: inteiroNaoNegativo(entrada.dias), texto: null }
  return { codigo: c.codigo, dias: c.dias, texto: null }
}

/**
 * Texto da condição para a lista e o orçamento (`cpgTxt`): "Faturamento mensal · 15 dias",
 * o texto do "Outro prazo" (ou "N dias após a entrega do serviço"), ou o nome da condição.
 */
export function textoCondicao(cond: CondicaoDoCliente, condicoes: readonly CondicaoPagamento[]): string {
  const c = condicoes.find((x) => x.codigo === cond.codigo)
  if (!c) return ''
  if (c.codigo === 'outro')
    return cond.texto?.trim() || `${inteiroNaoNegativo(cond.dias)} dias após a entrega do serviço`
  if (c.modo === 'mensal') {
    const dias = inteiroNaoNegativo(cond.dias)
    return dias ? `${c.nome} · ${dias} dias` : c.nome
  }
  return c.nome
}

// ---------------------------------------------------------------------------
// Follow-up (R12): dias corridos

export type TipoSituacaoFollowUp = 'sem-registro' | 'atrasado' | 'hoje' | 'em-breve' | 'futuro'

export interface SituacaoFollowUp {
  tipo: TipoSituacaoFollowUp
  /** Dias até o próximo (positivo), ou de atraso (positivo, tipo `atrasado`). Nulo sem registro. */
  dias: number | null
  proximo: DataISO | null
}

/** Dias de antecedência em que o follow-up já entra em "a fazer". */
export const FOLLOW_UP_ANTECEDENCIA_DIAS = 7

/** Próximo follow-up = último + intervalo, em dias corridos. Sem último → null. */
export function proximoFollowUp(ultimo: DataISO | null, intervalo: number): DataISO | null {
  if (!ultimo) return null
  return somarDias(ultimo, intervalo)
}

export function situacaoFollowUp(ultimo: DataISO | null, intervalo: number, diaDeHoje: DataISO): SituacaoFollowUp {
  const proximo = proximoFollowUp(ultimo, intervalo)
  if (!proximo) return { tipo: 'sem-registro', dias: null, proximo: null }
  const d = diasCorridosEntre(diaDeHoje, proximo)
  if (d < 0) return { tipo: 'atrasado', dias: -d, proximo }
  if (d === 0) return { tipo: 'hoje', dias: 0, proximo }
  if (d <= FOLLOW_UP_ANTECEDENCIA_DIAS) return { tipo: 'em-breve', dias: d, proximo }
  return { tipo: 'futuro', dias: d, proximo }
}

/** "A fazer": atrasado, hoje ou nos próximos 7 dias. Sem registro não conta (como o protótipo). */
export function followUpAFazer(ultimo: DataISO | null, intervalo: number, diaDeHoje: DataISO): boolean {
  const t = situacaoFollowUp(ultimo, intervalo, diaDeHoje).tipo
  return t === 'atrasado' || t === 'hoje' || t === 'em-breve'
}

/** Número da aba Clientes (T-101): ativos com follow-up atrasado ou para hoje, sem os próximos 7 dias. */
export function contarFollowUpsVencidos(
  clientes: ReadonlyArray<{ ativo: boolean; followUpUltimo: DataISO | null; followUpDias: number }>,
  diaDeHoje: DataISO,
): number {
  return clientes.filter((c) => {
    if (!c.ativo) return false
    const t = situacaoFollowUp(c.followUpUltimo, c.followUpDias, diaDeHoje).tipo
    return t === 'atrasado' || t === 'hoje'
  }).length
}

const plural = (n: number) => (n === 1 ? 'dia' : 'dias')

/** "sem registro", "atrasado há N dias", "fazer hoje", "em N dias". */
export function textoFollowUp(s: SituacaoFollowUp): string {
  switch (s.tipo) {
    case 'sem-registro':
      return 'sem registro'
    case 'atrasado':
      return `atrasado há ${s.dias} ${plural(s.dias ?? 0)}`
    case 'hoje':
      return 'fazer hoje'
    default:
      return `em ${s.dias} ${plural(s.dias ?? 0)}`
  }
}

// ---------------------------------------------------------------------------
// Validação do cadastro

/** O que o formulário já leu dos campos (números inteiros nas escalas acima). */
export interface DadosParaValidar {
  nome: string
  valorMinimo: Centavos | null
  urgenciaPct: number | null
  bvTipo: TipoValor
  bvValor: number | null
  followUpDias: number | null
  /** Dias do faturamento mensal (campo "Prazo (dias)"); null = não informado. */
  condicaoDias: number | null
}

const LIMITE_PERCENTUAL = 99_999 // numeric(6,2): 999,99%
const CEM_PORCENTO = 10_000

/** Lista de erros em português; vazia = pode salvar. */
export function validarCliente(d: DadosParaValidar): string[] {
  const erros: string[] = []
  if (d.nome.trim() === '') erros.push('Informe o nome do cliente')
  if (d.valorMinimo !== null && d.valorMinimo < 0) erros.push('O valor mínimo não pode ser negativo')
  if (d.urgenciaPct !== null && d.urgenciaPct < 0) erros.push('A urgência não pode ser negativa')
  if (d.urgenciaPct !== null && d.urgenciaPct > LIMITE_PERCENTUAL) erros.push('A urgência deve ser de até 999,99%')
  if (d.bvValor !== null) {
    if (d.bvValor < 0) erros.push('O B.V. não pode ser negativo')
    else if (d.bvTipo === 'pct' && d.bvValor > CEM_PORCENTO) erros.push('O B.V. em % não pode passar de 100')
  }
  if (d.followUpDias === null || !Number.isInteger(d.followUpDias) || d.followUpDias < 1)
    erros.push('O intervalo do follow-up deve ser de pelo menos 1 dia')
  if (d.condicaoDias !== null && (!Number.isInteger(d.condicaoDias) || d.condicaoDias < 0))
    erros.push('O prazo em dias deve ser um número inteiro, zero ou mais')
  return erros
}

/** Número inteiro digitado ("30"); vazio → null (válido); texto que não é inteiro → válido = false. */
export function lerInteiro(texto: string): { valor: number | null; valido: boolean } {
  const t = texto.trim()
  if (t === '') return { valor: null, valido: true }
  if (!/^\d{1,9}$/.test(t)) return { valor: null, valido: false }
  return { valor: Number(t), valido: true }
}

// ---------------------------------------------------------------------------
// Atendido por (R11)

/** Pessoas internas ativas de perfil comercial ou coordenação, em ordem de nº e nome. */
export function consultoresDeClientes<T extends PessoaEquipe>(pessoas: readonly T[]): T[] {
  return ordenarEquipe(
    pessoas.filter((p) => p.tipo === 'INT' && p.ativo && (p.perfil === 'comercial' || p.perfil === 'coordenacao')),
  )
}

/** Padrão do "Atendido por": a primeira pessoa ativa de perfil comercial (nunca por nome). */
export function atendentePadrao(consultores: readonly PessoaEquipe[]): string | null {
  return consultores.find((p) => p.perfil === 'comercial')?.id ?? null
}

// ---------------------------------------------------------------------------
// Lista: busca, filtros e ordem

/** O que a lista precisa de cada cliente (um subconjunto de `ClienteCadastro`). */
export interface ClienteDaLista {
  id: string
  nome: string
  email: string | null
  documento: string
  pendente: boolean
  ativo: boolean
  followUpUltimo: DataISO | null
  followUpDias: number
  solicitantes: ReadonlyArray<{ nome: string }>
}

export interface FiltroClientes {
  busca: string
  /** Só os de cadastro pendente. */
  pendentes: boolean
  /** Só os com follow-up a fazer. */
  followUp: boolean
  ordenarPorFollowUp: boolean
  /** Verdadeiro: só os ativos (padrão da lista); falso: só os desativados. */
  ativos: boolean
}

function casaBusca(c: ClienteDaLista, busca: string): boolean {
  const q = normalizarBusca(busca)
  if (q === '') return true
  const texto = [c.nome, c.email ?? '', c.documento, ...c.solicitantes.map((s) => s.nome)].map(normalizarBusca)
  if (texto.some((t) => t.includes(q))) return true
  // CNPJ/CPF com ou sem máscara
  const digitos = soDigitos(busca)
  return digitos.length > 0 && soDigitos(c.documento).includes(digitos)
}

const comparaNome = new Intl.Collator('pt-BR', { sensitivity: 'base' }).compare

/** Filtra e ordena (alfabética, ou pelo próximo follow-up com "sem registro" no fim). Não altera a lista. */
export function filtrarClientes<T extends ClienteDaLista>(
  lista: readonly T[],
  filtro: FiltroClientes,
  diaDeHoje: DataISO,
): T[] {
  const achados = lista.filter(
    (c) =>
      c.ativo === filtro.ativos &&
      (!filtro.pendentes || c.pendente) &&
      (!filtro.followUp || followUpAFazer(c.followUpUltimo, c.followUpDias, diaDeHoje)) &&
      casaBusca(c, filtro.busca),
  )
  if (!filtro.ordenarPorFollowUp) return achados.sort((a, b) => comparaNome(a.nome, b.nome))
  const proximo = (c: T) => proximoFollowUp(c.followUpUltimo, c.followUpDias)
  return achados.sort((a, b) => {
    const pa = proximo(a)
    const pb = proximo(b)
    if (pa === null && pb === null) return comparaNome(a.nome, b.nome)
    if (pa === null) return 1
    if (pb === null) return -1
    return pa < pb ? -1 : pa > pb ? 1 : comparaNome(a.nome, b.nome)
  })
}

/** O campo "Vencimento conta da" só é gravado à parte quando mudou (sem base lida, vale o padrão "entrega"). */
export function precisaGravarVencimentoBase(nova: BaseVencimento, lida: BaseVencimento | undefined): boolean {
  return nova !== (lida ?? 'entrega')
}

export const MENSAGEM_VENCIMENTO_BASE_NAO_GRAVADO =
  'Cliente salvo, mas o campo Vencimento conta da não foi gravado. Abra o cliente e tente de novo.'
