// Planilha de clientes → cadastro de clientes (T-126, parte 2). Funções puras: o leitor do .xlsx e o SQL ficam em
// scripts/clientes-planilha/. Mapeamento: docs/14 §15.9 e gestao/tarefas/T-126.md (respostas do desenvolvedor de 21/12).
// Protótipo: `unDe` (unidade pelo valor), `fpNorm` (forma de pagamento). Condição: `normalizarCondicao`.
//
// Dinheiro (AGENTS.md regra 3): o preço da célula ("0.10000000000000001") vira decimal exato na escala 4 por texto,
// sem Number/float. Nenhuma função daqui lança erro com o texto de uma célula (dado real).

import {
  type CondicaoDoCliente,
  type CondicaoPagamento,
  type Direcao,
  normalizarCondicao,
  type UnidadeTexto,
} from '../clientes'
import { type DataISO, somarDias } from '../diasUteis'
import { type Casas, type Dezmilesimos, formatarValorUnitario, paraNumericBanco } from '../dinheiro'
import { normalizarBusca } from '../sugestoes'

// ---------------------------------------------------------------------------
// Tipos

/** Célula lida do .xlsx: número (o texto exato gravado, ex. "0.10000000000000001") ou texto. Vazia = null. */
export interface CelulaPlanilha {
  tipo: 'numero' | 'texto'
  valor: string
}
export type Celula = CelulaPlanilha | null

export type CampoPlanilha =
  | 'empresa'
  | 'follow'
  | 'ramo'
  | 'clienteDesde'
  | 'contato'
  | 'endereco'
  | 'particularidades'
  | 'email'
  | 'telefone'
  | 'prazo'
  | 'banco'
  | 'forma'
  | 'simplesVersao'
  | 'simplesTraducao'
  | 'juramentadaVersao'
  | 'juramentadaTraducao'
  | 'revisao'
  | 'obs'

export interface LinhaDaPlanilha {
  /** Número da linha na planilha (para o resumo; nunca mostrado com o conteúdo). */
  numero: number
  celulas: Partial<Record<CampoPlanilha, Celula>>
}

export type FormaDaPlanilha = 'transferencia_pix' | 'boleto' | 'paypal'

export interface ClienteDaPlanilha {
  idLegado: string
  nome: string
  email: string | null
  telefone: string | null
  clienteDesde: DataISO | null
  followUpUltimo: DataISO | null
  condicaoPagamento: string | null
  condicaoDias: number | null
  condicaoTexto: string | null
  formaPagamento: FormaDaPlanilha | null
  particularidadesTrabalho: string | null
  obs: string | null
}

export type ServicoDaPlanilha = 'simples' | 'juramentada' | 'revisao'

export interface PrecoDaPlanilha {
  servico: ServicoDaPlanilha
  direcao: Direcao | null
  unidade: UnidadeTexto
  valor: Dezmilesimos
}

/** O que foi para as observações (só o tipo, para o resumo). */
export type Aviso =
  | 'follow-texto'
  | 'follow-data-fora'
  | 'ramo'
  | 'banco'
  | 'cliente-desde-texto'
  | 'cliente-desde-data-fora'
  | 'email-sem-valido'
  | 'prazo-sem-numero'
  | 'forma-desconhecida'
  | 'preco-texto'
  | 'preco-zero'
  | 'preco-unidades-diferentes'

export type MotivoRecusa = 'sem-nome' | 'nome-repetido'

export type ResultadoLinha =
  | {
      ok: true
      numero: number
      cliente: ClienteDaPlanilha
      /** Nome do único solicitante (texto da célula Contato); null = sem contato. */
      solicitante: string | null
      endereco: string | null
      precos: PrecoDaPlanilha[]
      avisos: Aviso[]
    }
  | { ok: false; numero: number; recusa: MotivoRecusa }

export interface ContextoDaCarga {
  /** SHA-256 em hexadecimal do texto (recebido por parâmetro para a função seguir pura). */
  hash: (texto: string) => string
  condicoes: readonly CondicaoPagamento[]
  /** Datas depois de hoje não entram (data de follow-up ou cliente desde no futuro). */
  hoje: DataISO
}

// ---------------------------------------------------------------------------
// Condições de pagamento que a carga usa (as linhas de `condicoes_pagamento`; d15 desde a parte 1 da T-126).
// A chave estrangeira do banco confere que existem.

export const CONDICOES_DA_PLANILHA: readonly CondicaoPagamento[] = [
  { codigo: 'avista', nome: 'À vista', modo: 'antecipado', dias: 0, foraOMes: false },
  { codigo: 'd14', nome: '14 dias após a entrega do serviço', modo: 'nota', dias: 14, foraOMes: false },
  { codigo: 'd15', nome: '15 dias após a entrega do serviço', modo: 'nota', dias: 15, foraOMes: false },
  { codigo: 'd21', nome: '21 dias após a entrega do serviço', modo: 'nota', dias: 21, foraOMes: false },
  { codigo: 'd28', nome: '28 dias após a entrega do serviço', modo: 'nota', dias: 28, foraOMes: false },
  { codigo: 'd30', nome: '30 dias após a entrega do serviço', modo: 'nota', dias: 30, foraOMes: false },
  {
    codigo: 'd3060',
    nome: '30/60 dias após a entrega do serviço',
    modo: 'nota',
    dias: 30,
    foraOMes: false,
    parcelasDias: [30, 60],
  },
  { codigo: 'd60', nome: '60 dias após a entrega do serviço', modo: 'nota', dias: 60, foraOMes: false },
  { codigo: 'd90', nome: '90 dias após a entrega do serviço', modo: 'nota', dias: 90, foraOMes: false },
  { codigo: 'mensal', nome: 'Faturamento mensal', modo: 'mensal', dias: null, foraOMes: false },
  { codigo: 'outro', nome: 'Outro prazo (especificar)', modo: 'nota', dias: null, foraOMes: false },
]

// ---------------------------------------------------------------------------
// Números da célula (texto exato, sem float)

const NUMERO_DA_CELULA = /^(\d+)(?:\.(\d*))?(?:[eE]([+-]?\d+))?$/

/** "1.5E+3" → { digitos: "15", ponto: 4 } (ponto = quantos dígitos ficam antes da vírgula). Inválido → null. */
function decompor(texto: string): { digitos: string; ponto: number } | null {
  const m = NUMERO_DA_CELULA.exec(texto.trim())
  if (!m) return null
  const inteira = m[1]
  const fracao = m[2] ?? ''
  const expoente = m[3] ? Number(m[3]) : 0
  if (!Number.isSafeInteger(expoente) || Math.abs(expoente) > 30) return null
  return { digitos: inteira + fracao, ponto: inteira.length + expoente }
}

/** Dígito na posição i do número decomposto (fora da faixa = 0). */
function digito(d: { digitos: string; ponto: number }, i: number): string {
  return i >= 0 && i < d.digitos.length ? d.digitos[i] : '0'
}

const MAXIMO_ESCALA_4 = 10n ** 14n // numeric(14,4): até 10 dígitos inteiros

/**
 * Texto de célula numérica → inteiro na escala `casas`, arredondado meio-para-cima, sem passar por float:
 * ("0.10000000000000001", 4) → 1000; ("21.33335", 4) → 213334; ("25", 4) → 250000. Vírgula, "R$", texto,
 * negativo ou valor grande demais para numeric(14,4) → null.
 */
export function lerDecimal(texto: string, casas: Casas): number | null {
  const d = decompor(texto)
  if (!d) return null
  let n = 0n
  const fim = d.ponto + casas // índice do primeiro dígito descartado
  for (let i = Math.min(0, d.ponto); i < fim; i++) n = n * 10n + BigInt(digito(d, i))
  if (Number(digito(d, fim)) >= 5) n += 1n
  if (n >= MAXIMO_ESCALA_4) return null
  return Number(n)
}

/** Célula numérica de telefone ("11987654321", "1.1987654321E+10") → inteiro em texto; com fração → null. */
export function inteiroDoNumero(texto: string): string | null {
  const d = decompor(texto)
  if (!d) return null
  let s = ''
  for (let i = Math.min(0, d.ponto); i < d.ponto; i++) s += digito(d, i)
  for (let i = Math.max(d.ponto, 0); i < d.digitos.length; i++) if (d.digitos[i] !== '0') return null
  return s.replace(/^0+(?=\d)/, '') || '0'
}

/** Preço abaixo de R$ 1 é por palavra; de R$ 1 para cima, por lauda (`unDe`). Zero não entra (null). */
export function unidadeDoValor(valor: Dezmilesimos): UnidadeTexto | null {
  if (valor <= 0) return null
  return valor < 10_000 ? 'palavra' : 'lauda'
}

// ---------------------------------------------------------------------------
// Datas (sistema 1900 do Excel)

const PRIMEIRO_DIA = '1990-01-01'

/**
 * Número de série do Excel (sistema 1900) → data. A hora (fração) é ignorada. O dia 60 (29/02/1900, que não existe)
 * e datas fora de 1990 até hoje → null.
 */
export function dataDoExcel(serial: string, hoje: DataISO): DataISO | null {
  const d = decompor(serial)
  if (!d || d.ponto > 7) return null
  let n = 0
  for (let i = Math.min(0, d.ponto); i < d.ponto; i++) n = n * 10 + Number(digito(d, i))
  if (n < 1 || n === 60) return null
  // O Excel conta 1900 como bissexto: do dia 61 em diante a base é 30/12/1899.
  const data = n > 60 ? somarDias('1899-12-30', n) : somarDias('1899-12-31', n)
  return data < PRIMEIRO_DIA || data > hoje ? null : data
}

function dataBR(d: DataISO): string {
  const [a, m, dia] = d.split('-')
  return `${dia}/${m}/${a}`
}

// ---------------------------------------------------------------------------
// Condição e forma de pagamento

function semAcento(texto: string): string {
  return texto.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
}

/** Texto em uma linha só: aparado, com espaços (e quebras) únicos. */
function umaLinha(texto: string): string {
  return texto.replace(/\s+/g, ' ').trim()
}

export interface CondicaoDaPlanilha extends CondicaoDoCliente {
  /** O texto não indica a condição: vai às observações. */
  paraObservacoes: boolean
}

const SEM: CondicaoDaPlanilha = { codigo: null, dias: null, texto: null, paraObservacoes: false }

/**
 * Prazo Pagto → condição do cliente. "à vista" ou "antecipado" (sem número) → avista, a condição de modo antecipado; "mensal" → mensal com o número do texto (0 se não houver);
 * "30/60" → d3060; N com condição própria (dN da lista) → dN; outro N, "úteis" ou outra barra → "Outro prazo" com o
 * texto (dias = primeiro número); sem número → sem condição e texto nas observações; vazio → sem condição.
 */
export function condicaoDaPlanilha(celula: Celula, condicoes: readonly CondicaoPagamento[]): CondicaoDaPlanilha {
  if (!celula) return SEM
  const texto = umaLinha(celula.valor)
  if (texto === '') return SEM
  const chave = semAcento(texto)
  const numeros = chave.match(/\d+/g) ?? []
  const com = (c: CondicaoDoCliente): CondicaoDaPlanilha => {
    const n = normalizarCondicao(c, condicoes)
    return { ...n, paraObservacoes: n.codigo === null }
  }
  // Célula numérica (14) vira "14 dias" no texto do "Outro prazo".
  const textoOutro = celula.tipo === 'numero' ? `${texto} dias` : texto
  const outro = () => com({ codigo: 'outro', dias: null, texto: textoOutro })
  // Na planilha recebida, os 3 "à vista" da leitura do plano estão escritos como pagamento antecipado.
  if (/\bvista\b/.test(chave) || (/\bantecipad/.test(chave) && numeros.length === 0))
    return com({ codigo: 'avista', dias: 0, texto: null })
  if (/\bmensal\b/.test(chave))
    return com({ codigo: 'mensal', dias: numeros.length ? Number(numeros[0]) : 0, texto: null })
  if (numeros.length === 0) return { ...SEM, paraObservacoes: true }
  if (chave.includes('/'))
    return numeros.join('/') === '30/60' ? com({ codigo: 'd3060', dias: null, texto: null }) : outro()
  if (/\buteis\b/.test(chave)) return outro()
  const n = Number(numeros[0])
  const propria = condicoes.find((c) => c.codigo === `d${n}`)
  return propria ? com({ codigo: propria.codigo, dias: null, texto: null }) : outro()
}

/**
 * Forma Pagto → forma do cliente. Começa com pix, transfer ou depósito = Transferência/Pix (`fpNorm`); boleto;
 * PayPal; outra = null (o texto vai às observações).
 */
export function formaDaPlanilha(texto: string): FormaDaPlanilha | null {
  const t = semAcento(texto).trim()
  if (/^(pix|transfer|deposito)/.test(t)) return 'transferencia_pix'
  if (/^boleto/.test(t)) return 'boleto'
  if (/^pay\s*pal/.test(t)) return 'paypal'
  return null
}

// ---------------------------------------------------------------------------
// Chave de reimportação (docs/14 §1.7)

/** Nome sem acento, minúsculo e com espaços únicos: o mesmo cliente escrito de jeitos diferentes dá a mesma chave. */
export function chaveDoNome(nome: string): string {
  return normalizarBusca(nome)
}

/** `planilha:clientes:` + 20 primeiros caracteres do SHA-256 da chave do nome. */
export function idLegado(nome: string, hash: (texto: string) => string): string {
  return `planilha:clientes:${hash(chaveDoNome(nome)).slice(0, 20)}`
}

// ---------------------------------------------------------------------------
// Linha → cliente

const EMAIL = /[A-Za-z0-9._%+'-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/

const PRECOS: ReadonlyArray<{ servico: ServicoDaPlanilha; grupo: Array<[CampoPlanilha, Direcao | null]> }> = [
  {
    servico: 'simples',
    grupo: [
      ['simplesVersao', 'versao'],
      ['simplesTraducao', 'traducao'],
    ],
  },
  {
    servico: 'juramentada',
    grupo: [
      ['juramentadaVersao', 'versao'],
      ['juramentadaTraducao', 'traducao'],
    ],
  },
  { servico: 'revisao', grupo: [['revisao', null]] },
]

const ROTULO_SERVICO: Record<ServicoDaPlanilha, string> = {
  simples: 'Simples',
  juramentada: 'Juramentada',
  revisao: 'Revisão',
}
const ROTULO_DIRECAO: Record<Direcao, string> = { versao: 'versão', traducao: 'tradução' }

/** "R$ 0,085" com espaço comum (texto livre das observações). */
function valorBR(valor: Dezmilesimos): string {
  return formatarValorUnitario(valor, 'BRL').replace(/\u00a0/g, ' ')
}

function rotuloPreco(servico: ServicoDaPlanilha, direcao: Direcao | null): string {
  return `Preço ${ROTULO_SERVICO[servico]}${direcao ? ` ${ROTULO_DIRECAO[direcao]}` : ''} na planilha`
}

/** Preços de um grupo (simples ou juramentada nas duas direções; revisão sozinha) e as observações dele. */
function precosDoGrupo(
  linha: LinhaDaPlanilha,
  { servico, grupo }: (typeof PRECOS)[number],
): { precos: PrecoDaPlanilha[]; observacoes: string[]; avisos: Aviso[] } {
  const observacoes: string[] = []
  const avisos: Aviso[] = []
  const validos: Array<{ direcao: Direcao | null; valor: Dezmilesimos; unidade: UnidadeTexto }> = []
  for (const [campo, direcao] of grupo) {
    const c = linha.celulas[campo] ?? null
    if (!c || c.valor.trim() === '') continue
    const valor = c.tipo === 'numero' ? lerDecimal(c.valor, 4) : null
    if (valor === null) {
      observacoes.push(`${rotuloPreco(servico, direcao)}: ${umaLinha(c.valor)}`)
      avisos.push('preco-texto')
      continue
    }
    const unidade = unidadeDoValor(valor)
    if (unidade === null) {
      observacoes.push(`${rotuloPreco(servico, direcao)}: ${valorBR(valor)}`)
      avisos.push('preco-zero')
      continue
    }
    validos.push({ direcao, valor, unidade })
  }
  // A unidade vale para o grupo todo (docs/14 §4.17): unidades diferentes no mesmo grupo vão às observações.
  if (new Set(validos.map((v) => v.unidade)).size > 1) {
    for (const v of validos) {
      observacoes.push(`${rotuloPreco(servico, v.direcao)}: ${valorBR(v.valor)}`)
      avisos.push('preco-unidades-diferentes')
    }
    return { precos: [], observacoes, avisos }
  }
  return { precos: validos.map((v) => ({ servico, ...v })), observacoes, avisos }
}

function textoDe(c: Celula | undefined): string {
  return c ? c.valor.trim() : ''
}

/**
 * Uma linha da planilha → cliente, solicitante, endereço e preços (docs/14 §15.9), ou recusa (sem nome).
 * Observações: a coluna Obs primeiro, depois Follow, Ramo, Banco, Cliente desde, E-mail, Prazo, Forma e Preços que
 * não couberam nos campos, uma por linha.
 */
export function mapearLinha(linha: LinhaDaPlanilha, ctx: ContextoDaCarga): ResultadoLinha {
  const c = linha.celulas
  const nome = umaLinha(textoDe(c.empresa))
  if (nome === '') return { ok: false, numero: linha.numero, recusa: 'sem-nome' }

  const observacoes: string[] = []
  const avisos: Aviso[] = []
  const anotar = (rotulo: string, texto: string, aviso: Aviso) => {
    observacoes.push(`${rotulo}: ${umaLinha(texto)}`)
    avisos.push(aviso)
  }

  // Datas: número = data; texto = observação; data fora de 1990 até hoje = observação com a data.
  const data = (cel: Celula | undefined, rotulo: string, avisoTexto: Aviso, avisoFora: Aviso): DataISO | null => {
    if (!cel || cel.valor.trim() === '') return null
    if (cel.tipo === 'texto') {
      anotar(rotulo, cel.valor, avisoTexto)
      return null
    }
    const d = dataDoExcel(cel.valor, ctx.hoje)
    if (d) return d
    const qualquer = dataDoExcel(cel.valor, '9999-12-31')
    anotar(rotulo, qualquer ? dataBR(qualquer) : cel.valor, avisoFora)
    return null
  }

  const followUpUltimo = data(c.follow, 'Follow', 'follow-texto', 'follow-data-fora')
  if (textoDe(c.ramo)) anotar('Ramo', textoDe(c.ramo), 'ramo')
  if (textoDe(c.banco)) anotar('Banco', textoDe(c.banco), 'banco')
  const clienteDesde = data(c.clienteDesde, 'Cliente desde', 'cliente-desde-texto', 'cliente-desde-data-fora')

  let email: string | null = null
  const textoEmail = umaLinha(textoDe(c.email))
  if (textoEmail !== '') {
    if (EMAIL.test(textoEmail)) email = textoEmail
    else anotar('E-mail', textoEmail, 'email-sem-valido')
  }

  const tel = c.telefone ?? null
  const telefone =
    tel && tel.valor.trim() !== ''
      ? tel.tipo === 'numero'
        ? (inteiroDoNumero(tel.valor) ?? tel.valor.trim())
        : umaLinha(tel.valor) || null
      : null

  const condicao = condicaoDaPlanilha(c.prazo ?? null, ctx.condicoes)
  if (condicao.paraObservacoes) anotar('Prazo de pagamento', textoDe(c.prazo), 'prazo-sem-numero')

  const textoForma = umaLinha(textoDe(c.forma))
  const formaPagamento = textoForma === '' ? null : formaDaPlanilha(textoForma)
  if (textoForma !== '' && formaPagamento === null) anotar('Forma de pagamento', textoForma, 'forma-desconhecida')

  const precos: PrecoDaPlanilha[] = []
  for (const g of PRECOS) {
    const r = precosDoGrupo(linha, g)
    precos.push(...r.precos)
    observacoes.push(...r.observacoes)
    avisos.push(...r.avisos)
  }

  const obs = [textoDe(c.obs), ...observacoes].filter((t) => t !== '').join('\n')
  const contato = umaLinha(textoDe(c.contato))
  const endereco = umaLinha(textoDe(c.endereco))
  const particularidades = textoDe(c.particularidades)

  return {
    ok: true,
    numero: linha.numero,
    cliente: {
      idLegado: idLegado(nome, ctx.hash),
      nome,
      email,
      telefone,
      clienteDesde,
      followUpUltimo,
      condicaoPagamento: condicao.codigo,
      condicaoDias: condicao.dias,
      condicaoTexto: condicao.texto,
      formaPagamento,
      particularidadesTrabalho: particularidades === '' ? null : particularidades,
      obs: obs === '' ? null : obs,
    },
    solicitante: contato === '' ? null : contato,
    endereco: endereco === '' ? null : endereco,
    precos,
    avisos,
  }
}

/** Todas as linhas; o segundo cliente com a mesma chave de nome é recusado ("nome repetido"). */
export function mapearPlanilha(linhas: readonly LinhaDaPlanilha[], ctx: ContextoDaCarga): ResultadoLinha[] {
  const vistos = new Set<string>()
  return linhas.map((l) => {
    const r = mapearLinha(l, ctx)
    if (!r.ok) return r
    if (vistos.has(r.cliente.idLegado)) return { ok: false, numero: r.numero, recusa: 'nome-repetido' }
    vistos.add(r.cliente.idLegado)
    return r
  })
}

// ---------------------------------------------------------------------------
// Resumo (só contagens) e formato da carga

export interface ResumoDaCarga {
  linhas: number
  entram: number
  recusas: Partial<Record<MotivoRecusa, number>>
  comSolicitante: number
  comEndereco: number
  comEmail: number
  comTelefone: number
  comFollowUp: number
  comClienteDesde: number
  comParticularidades: number
  comObservacoes: number
  /** Por código da condição; "sem" = sem condição. */
  condicoes: Record<string, number>
  /** Por código da forma; "sem" = sem forma. */
  formas: Record<string, number>
  /** "simples/versao/lauda" → quantidade de linhas de preço. */
  precos: Record<string, number>
  clientesSemPreco: number
  avisos: Partial<Record<Aviso, number>>
}

function somar(mapa: Record<string, number>, chave: string): void {
  mapa[chave] = (mapa[chave] ?? 0) + 1
}

export function resumo(resultados: readonly ResultadoLinha[]): ResumoDaCarga {
  const r: ResumoDaCarga = {
    linhas: resultados.length,
    entram: 0,
    recusas: {},
    comSolicitante: 0,
    comEndereco: 0,
    comEmail: 0,
    comTelefone: 0,
    comFollowUp: 0,
    comClienteDesde: 0,
    comParticularidades: 0,
    comObservacoes: 0,
    condicoes: {},
    formas: {},
    precos: {},
    clientesSemPreco: 0,
    avisos: {},
  }
  for (const x of resultados) {
    if (!x.ok) {
      r.recusas[x.recusa] = (r.recusas[x.recusa] ?? 0) + 1
      continue
    }
    const c = x.cliente
    r.entram++
    if (x.solicitante) r.comSolicitante++
    if (x.endereco) r.comEndereco++
    if (c.email) r.comEmail++
    if (c.telefone) r.comTelefone++
    if (c.followUpUltimo) r.comFollowUp++
    if (c.clienteDesde) r.comClienteDesde++
    if (c.particularidadesTrabalho) r.comParticularidades++
    if (c.obs) r.comObservacoes++
    somar(r.condicoes, c.condicaoPagamento ?? 'sem')
    somar(r.formas, c.formaPagamento ?? 'sem')
    for (const p of x.precos) somar(r.precos, `${p.servico}/${p.direcao ?? '-'}/${p.unidade}`)
    if (x.precos.length === 0) r.clientesSemPreco++
    for (const a of x.avisos) r.avisos[a] = (r.avisos[a] ?? 0) + 1
  }
  return r
}

/** Linha pronta para o SQL da carga (nomes do banco; preço como texto de numeric(14,4)). */
export interface ClienteParaCarga {
  id_legado: string
  nome: string
  email: string | null
  telefone: string | null
  cliente_desde: DataISO | null
  follow_up_ultimo: DataISO | null
  condicao_pagamento: string | null
  condicao_dias: number | null
  condicao_texto: string | null
  forma_pagamento: FormaDaPlanilha | null
  particularidades_trabalho: string | null
  obs: string | null
  solicitante: string | null
  endereco: string | null
  precos: Array<{ servico: ServicoDaPlanilha; direcao: Direcao | null; unidade: UnidadeTexto; valor: string }>
}

/** Só os que entram, na ordem da planilha. */
export function paraCarga(resultados: readonly ResultadoLinha[]): ClienteParaCarga[] {
  const lista: ClienteParaCarga[] = []
  for (const x of resultados) {
    if (!x.ok) continue
    const c = x.cliente
    lista.push({
      id_legado: c.idLegado,
      nome: c.nome,
      email: c.email,
      telefone: c.telefone,
      cliente_desde: c.clienteDesde,
      follow_up_ultimo: c.followUpUltimo,
      condicao_pagamento: c.condicaoPagamento,
      condicao_dias: c.condicaoDias,
      condicao_texto: c.condicaoTexto,
      forma_pagamento: c.formaPagamento,
      particularidades_trabalho: c.particularidadesTrabalho,
      obs: c.obs,
      solicitante: x.solicitante,
      endereco: x.endereco,
      precos: x.precos.map((p) => ({
        servico: p.servico,
        direcao: p.direcao,
        unidade: p.unidade,
        valor: paraNumericBanco(p.valor, 4),
      })),
    })
  }
  return lista
}
