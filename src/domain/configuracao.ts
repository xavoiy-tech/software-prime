// Configurações da empresa (T-14, docs/14 §4.13): validação do que a coordenação digita.
// Regras puras, sem tela. Dinheiro em centavos e percentual na escala 2 (15,5% = 1550), como em dinheiro.ts.

import { type Centavos, lerDecimalBR, ValorInvalido } from './dinheiro'
import { soDigitos, validarCnpj, validarCpf } from './documentos'
import type { Perfil } from './equipe'

// CNPJ e dígitos vivem em documentos.ts (T-17); reexportados para quem já importava daqui.
export { soDigitos, validarCnpj }

/** Tipos de chave Pix aceitos (coluna `configuracao_empresa.tipo_chave_pix`). */
export const TIPOS_CHAVE_PIX = ['cnpj', 'email', 'telefone', 'aleatoria'] as const
export type TipoChavePix = (typeof TIPOS_CHAVE_PIX)[number]

export const ROTULO_TIPO_CHAVE_PIX: Record<TipoChavePix, string> = {
  cnpj: 'CNPJ',
  email: 'E-mail',
  telefone: 'Telefone',
  aleatoria: 'Chave aleatória',
}

/**
 * Tipos de chave Pix do consultor (coluna `consultores_pix.tipo_chave_pix`, T-121): os da empresa mais o CPF, que é
 * a chave comum de pessoa física. A chave da empresa nunca é CPF (a coluna dela não aceita).
 */
export const TIPOS_CHAVE_PIX_CONSULTOR = [...TIPOS_CHAVE_PIX, 'cpf'] as const
export type TipoChavePixConsultor = (typeof TIPOS_CHAVE_PIX_CONSULTOR)[number]

export const ROTULO_TIPO_CHAVE_PIX_CONSULTOR: Record<TipoChavePixConsultor, string> = {
  ...ROTULO_TIPO_CHAVE_PIX,
  cpf: 'CPF',
}

export function ehTipoChavePixConsultor(x: unknown): x is TipoChavePixConsultor {
  return typeof x === 'string' && (TIPOS_CHAVE_PIX_CONSULTOR as readonly string[]).includes(x)
}

/** Modelos de Word por consultor (coluna `assinaturas_consultores.modelo_word`). */
export const MODELOS_WORD = ['padrao', 'coordenacao'] as const
export type ModeloWord = (typeof MODELOS_WORD)[number]

export const ROTULO_MODELO_WORD: Record<ModeloWord, string> = {
  padrao: 'Padrão',
  coordenacao: 'Coordenação',
}

export function ehModeloWord(x: unknown): x is ModeloWord {
  return typeof x === 'string' && (MODELOS_WORD as readonly string[]).includes(x)
}

export function ehTipoChavePix(x: unknown): x is TipoChavePix {
  return typeof x === 'string' && (TIPOS_CHAVE_PIX as readonly string[]).includes(x)
}

/** "11222333000181" → "11.222.333/0001-81"; texto que não tem 14 dígitos volta como veio. */
export function formatarCnpj(texto: string): string {
  const d = soDigitos(texto)
  if (d.length !== 14) return texto
  return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}`
}

export const IMPOSTO_MAXIMO = 10000 // 100,00% na escala 2

/** Imposto de 0 a 100% (percentual na escala 2: 100% = 10000). */
export function validarImposto(pctEscala2: number): boolean {
  return Number.isSafeInteger(pctEscala2) && pctEscala2 >= 0 && pctEscala2 <= IMPOSTO_MAXIMO
}

export type LeituraImposto = { ok: true; pct: number | null } | { ok: false; mensagem: string }

/** Lê o imposto digitado ("5,5" → 550). Vazio é válido (campo opcional) e dá null. */
export function lerImposto(texto: string): LeituraImposto {
  let pct: number | null
  try {
    pct = lerDecimalBR(texto.replace('%', ''), 2)
  } catch (e) {
    if (!(e instanceof ValorInvalido)) throw e
    if (e.motivo === 'casas') return { ok: false, mensagem: 'Use no máximo 2 casas decimais' }
    if (e.motivo === 'negativo') return { ok: false, mensagem: 'O imposto não pode ser negativo' }
    return { ok: false, mensagem: 'Imposto inválido' }
  }
  if (pct !== null && !validarImposto(pct)) return { ok: false, mensagem: 'O imposto vai de 0 a 100' }
  return { ok: true, pct }
}

// ---------------------------------------------------------------------------
// Imposto padrão (T-168): o único imposto do sistema, sempre preenchido

/** Coordenação (em Configurações) e financeiro (no "Resumo e projeção") alteram o imposto padrão (P-168-09). */
export const PERFIS_DO_IMPOSTO_PADRAO: readonly Perfil[] = ['coordenacao', 'financeiro']

export function podeAlterarImpostoPadrao(perfil: Perfil | null | undefined): boolean {
  return !!perfil && PERFIS_DO_IMPOSTO_PADRAO.includes(perfil)
}

/** Frases de `lerImpostoPadrao`; a função do banco `salvar_imposto_padrao` (parte 2) usa as mesmas. */
export const MSG_IMPOSTO = {
  informe: 'Informe o imposto.',
  faixa: 'O imposto vai de 0 a 100.',
  negativo: 'O imposto não pode ser negativo.',
  casas: 'Use no máximo 2 casas decimais.',
  invalido: 'Imposto inválido.',
} as const

/**
 * Lê o imposto padrão digitado ("18" → 1800, "6,25" → 625; o "%" é aceito). Diferente de `lerImposto`, vazio é recusado:
 * o padrão nunca fica sem valor (T-168). De 0 a 100%, com até 2 casas.
 */
export function lerImpostoPadrao(texto: string): { ok: true; pct: number } | { ok: false; mensagem: string } {
  let pct: number | null
  try {
    pct = lerDecimalBR(texto.replace('%', ''), 2)
  } catch (e) {
    if (!(e instanceof ValorInvalido)) throw e
    if (e.motivo === 'casas') return { ok: false, mensagem: MSG_IMPOSTO.casas }
    if (e.motivo === 'negativo') return { ok: false, mensagem: MSG_IMPOSTO.negativo }
    return { ok: false, mensagem: MSG_IMPOSTO.invalido }
  }
  if (pct === null) return { ok: false, mensagem: MSG_IMPOSTO.informe }
  if (!validarImposto(pct)) return { ok: false, mensagem: MSG_IMPOSTO.faixa }
  return { ok: true, pct }
}

export type CampoConfiguracao =
  | 'cnpj'
  | 'chavePix'
  | 'tipoChavePix'
  | 'precoApostila'
  | 'precoReconhecimentoFirma'
  | 'impostoPct'

export interface ErroConfiguracao {
  campo: CampoConfiguracao
  mensagem: string
}

export interface DadosConfiguracao {
  cnpj: string
  chavePix: string
  tipoChavePix: TipoChavePix | null
  precoApostila: Centavos | null
  precoReconhecimentoFirma: Centavos | null
  /** Percentual na escala 2 (5,5% = 550). */
  impostoPct: number | null
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/** Confere os dados antes de salvar. Tudo é opcional até a coordenação preencher; devolve a lista de erros. */
export function validarConfiguracao(d: DadosConfiguracao): ErroConfiguracao[] {
  const erros: ErroConfiguracao[] = []

  if (d.cnpj.trim() !== '' && !validarCnpj(d.cnpj)) erros.push({ campo: 'cnpj', mensagem: 'CNPJ inválido' })

  const chave = d.chavePix.trim()
  if (chave !== '' && d.tipoChavePix === null)
    erros.push({ campo: 'tipoChavePix', mensagem: 'Escolha o tipo da chave Pix' })
  if (chave === '' && d.tipoChavePix !== null)
    erros.push({ campo: 'chavePix', mensagem: 'Informe a chave Pix ou limpe o tipo' })
  if (chave !== '' && d.tipoChavePix === 'cnpj' && !validarCnpj(chave))
    erros.push({ campo: 'chavePix', mensagem: 'A chave Pix não é um CNPJ válido' })
  if (chave !== '' && d.tipoChavePix === 'email' && !EMAIL.test(chave))
    erros.push({ campo: 'chavePix', mensagem: 'A chave Pix não é um e-mail válido' })

  if (d.precoApostila !== null && d.precoApostila < 0)
    erros.push({ campo: 'precoApostila', mensagem: 'O preço não pode ser negativo' })
  if (d.precoReconhecimentoFirma !== null && d.precoReconhecimentoFirma < 0)
    erros.push({ campo: 'precoReconhecimentoFirma', mensagem: 'O preço não pode ser negativo' })

  if (d.impostoPct !== null && !validarImposto(d.impostoPct))
    erros.push({ campo: 'impostoPct', mensagem: 'O imposto vai de 0 a 100' })

  return erros
}

export interface ErroChavePixConsultor {
  campo: 'tipo' | 'chave'
  mensagem: string
}

/**
 * Confere a chave Pix de um consultor (T-121, R4). Os dois campos andam juntos: os dois vazios é válido (vale a
 * chave da empresa). CNPJ, CPF e e-mail precisam ser válidos; telefone e chave aleatória ficam como digitados.
 * Devolve o primeiro problema, ou null.
 */
export function validarChavePixConsultor(d: {
  chave: string
  tipo: TipoChavePixConsultor | null
}): ErroChavePixConsultor | null {
  const chave = d.chave.trim()
  if (chave === '' && d.tipo === null) return null
  if (d.tipo === null) return { campo: 'tipo', mensagem: 'Escolha o tipo da chave Pix' }
  if (chave === '') return { campo: 'chave', mensagem: 'Informe a chave Pix ou limpe o tipo' }
  if (d.tipo === 'cnpj' && !validarCnpj(chave)) return { campo: 'chave', mensagem: 'A chave Pix não é um CNPJ válido' }
  if (d.tipo === 'cpf' && !validarCpf(chave)) return { campo: 'chave', mensagem: 'A chave Pix não é um CPF válido' }
  if (d.tipo === 'email' && !EMAIL.test(chave))
    return { campo: 'chave', mensagem: 'A chave Pix não é um e-mail válido' }
  return null
}
