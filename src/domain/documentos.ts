// Documentos de pessoa e de empresa: só dígitos, CPF e CNPJ (T-14, T-17).
// Regra pura, sem tela. Campo opcional é tratado por quem chama (vazio não passa em validarCnpj/validarCpf).

/** Só os dígitos do texto: "11.222.333/0001-81" → "11222333000181". */
export function soDigitos(texto: string): string {
  return texto.replace(/\D/g, '')
}

const PESOS_CNPJ_DV1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]
const PESOS_CNPJ_DV2 = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]

function digitoVerificador(digitos: string, pesos: number[]): number {
  let soma = 0
  for (let i = 0; i < pesos.length; i++) soma += Number(digitos[i]) * pesos[i]
  const resto = soma % 11
  return resto < 2 ? 0 : 11 - resto
}

/** Só pontos, barra, traço e espaços são aceitos como máscara. */
const MASCARA = /[^\d./\-\s]/

/**
 * CNPJ com 14 dígitos e dígitos verificadores corretos. Aceita com ou sem máscara
 * (pontos, barra, traço e espaços); qualquer outro caractere, 14 dígitos iguais e texto vazio são inválidos.
 */
export function validarCnpj(texto: string): boolean {
  if (MASCARA.test(texto)) return false
  const d = soDigitos(texto)
  if (d.length !== 14 || /^(\d)\1{13}$/.test(d)) return false
  const dv1 = digitoVerificador(d, PESOS_CNPJ_DV1)
  const dv2 = digitoVerificador(d.slice(0, 12) + dv1, PESOS_CNPJ_DV2)
  return d.endsWith(`${dv1}${dv2}`)
}

/** CPF com 11 dígitos e dígitos verificadores corretos; mesma tolerância de máscara do CNPJ. */
export function validarCpf(texto: string): boolean {
  if (MASCARA.test(texto)) return false
  const d = soDigitos(texto)
  if (d.length !== 11 || /^(\d)\1{10}$/.test(d)) return false
  const dv1 = digitoVerificador(d, [10, 9, 8, 7, 6, 5, 4, 3, 2])
  const dv2 = digitoVerificador(d.slice(0, 9) + dv1, [11, 10, 9, 8, 7, 6, 5, 4, 3, 2])
  return d.endsWith(`${dv1}${dv2}`)
}

/** Vazio é aceito (campo opcional); com texto, precisa ser um CPF ou um CNPJ válido. */
export function validarCpfOuCnpj(texto: string): boolean {
  if (texto.trim() === '') return true
  return soDigitos(texto).length === 11 ? validarCpf(texto) : validarCnpj(texto)
}

/** Tipos de cliente que mudam a conferência do documento (T-18). */
export type TipoClienteDocumento = 'pf' | 'pj' | 'agencia' | 'estrangeira'

/**
 * Aviso (nunca bloqueio) sobre o documento do cliente: o protótipo aceita qualquer texto e dados
 * importados podem estar fora do padrão. PF confere CPF; PJ, CNPJ; Agência, um dos dois;
 * Empresa estrangeira (Tax ID) é texto livre. Vazio não avisa. Cliente sem tipo (T-126) não avisa: não se sabe
 * se o documento é CPF ou CNPJ.
 */
export function avisoDocumento(tipo: TipoClienteDocumento | null, documento: string): string | null {
  if (tipo === null || documento.trim() === '') return null
  switch (tipo) {
    case 'pf':
      return validarCpf(documento) ? null : 'CPF inválido'
    case 'pj':
      return validarCnpj(documento) ? null : 'CNPJ inválido'
    case 'agencia':
      return validarCpf(documento) || validarCnpj(documento) ? null : 'CPF ou CNPJ inválido'
    case 'estrangeira':
      return null
  }
}

/** "11222333000181" → "11.222.333/0001-81"; "12345678909" → "123.456.789-09"; outro tamanho volta como veio. */
export function formatarDocumento(texto: string): string {
  const d = soDigitos(texto)
  if (d.length === 14) return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}`
  if (d.length === 11) return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`
  return texto
}
