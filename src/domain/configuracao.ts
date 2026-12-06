// Configurações da empresa (T-14, docs/14 §4.13): validação do que a coordenação digita.
// Regras puras, sem tela. Dinheiro em centavos e percentual na escala 2 (15,5% = 1550), como em dinheiro.ts.

import { type Centavos, lerDecimalBR, ValorInvalido } from './dinheiro'

/** Tipos de chave Pix aceitos (coluna `configuracao_empresa.tipo_chave_pix`). */
export const TIPOS_CHAVE_PIX = ['cnpj', 'email', 'telefone', 'aleatoria'] as const
export type TipoChavePix = (typeof TIPOS_CHAVE_PIX)[number]

export const ROTULO_TIPO_CHAVE_PIX: Record<TipoChavePix, string> = {
  cnpj: 'CNPJ',
  email: 'E-mail',
  telefone: 'Telefone',
  aleatoria: 'Chave aleatória',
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

/** Só os dígitos do texto: "11.222.333/0001-81" → "11222333000181". */
export function soDigitos(texto: string): string {
  return texto.replace(/\D/g, '')
}

const PESOS_DV1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]
const PESOS_DV2 = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]

function digitoVerificador(digitos: string, pesos: number[]): number {
  let soma = 0
  for (let i = 0; i < pesos.length; i++) soma += Number(digitos[i]) * pesos[i]
  const resto = soma % 11
  return resto < 2 ? 0 : 11 - resto
}

/**
 * CNPJ com 14 dígitos e dígitos verificadores corretos. Aceita com ou sem máscara
 * (pontos, barra, traço e espaços); qualquer outro caractere, 14 dígitos iguais e texto vazio são inválidos.
 * Campo opcional é tratado por quem chama: `texto.trim() === ''` não passa aqui.
 */
export function validarCnpj(texto: string): boolean {
  if (/[^\d./\-\s]/.test(texto)) return false
  const d = soDigitos(texto)
  if (d.length !== 14 || /^(\d)\1{13}$/.test(d)) return false
  const dv1 = digitoVerificador(d, PESOS_DV1)
  const dv2 = digitoVerificador(d.slice(0, 12) + dv1, PESOS_DV2)
  return d.endsWith(`${dv1}${dv2}`)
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
