// Registro de falhas do sistema (T-10, parte A): o que se registra, o que é apagado do texto antes e quantas vezes.
// Regra R5 da T-10 (AGENTS.md regra 6, docs/14 §13): o registro não leva valores, CPF/CNPJ, dados bancários, e-mails,
// senhas nem o que foi digitado. Por isso `details` e `hint` do banco nunca entram (trazem a linha inteira) e da pilha
// só ficam as linhas de chamada, nunca a mensagem repetida nela.

export type OrigemDoErro = 'tela' | 'leitura' | 'gravacao' | 'navegador'

export interface RegistroDeErro {
  origem: OrigemDoErro
  rota: string
  mensagem: string
  codigo: string | null
  pilha: string | null
  versao: string
}

export const LIMITES = { rota: 200, mensagem: 500, codigo: 40, pilha: 4000, versao: 40 } as const
export const JANELA_DE_REPETICAO_MS = 5 * 60_000
export const MAXIMO_POR_ABA = 20

/** Código das recusas que o próprio sistema faz no navegador (ex.: arquivo que não é Word). */
export const CODIGO_RECUSA = 'RECUSA'

// ---------------------------------------------------------------------------
// Limpeza

const NOME_TECNICO = /^[a-z][a-z0-9]*(?:_[a-z0-9]+)+$/

// Aspas iguais na abertura e no fechamento: `"` e crase.
const ASPAS_IGUAIS = ['"', '`'] as const
// Aspas com abertura e fechamento diferentes (podem aninhar).
const ASPAS_PAREADAS: readonly (readonly [string, string])[] = [
  ['“', '”'],
  ['‘', '’'],
  ['«', '»'],
]
// Apóstrofo no meio de palavra ("can't", "D'Ávila") não abre nem fecha.
const ENTRE_APOSTROFOS = /(?<![\p{L}\p{N}])(')((?:[^'\n]|'(?=[\p{L}\p{N}]))*)(')(?![\p{L}\p{N}])/gu

const mantem = (dentro: string) => NOME_TECNICO.test(dentro)

/**
 * Aspas iguais: com um par só, o miolo sai (menos nome técnico). Com mais de um par, ou aspa sobrando, pode haver aspa
 * dentro de aspa ("Empresa "Alfa" Ltda"): sem como saber onde cada uma fecha, tudo do primeiro ao último sai, salvo se
 * todos os pares forem nomes técnicos.
 */
function limparAspasIguais(texto: string, q: string): string {
  const pos: number[] = []
  for (let i = texto.indexOf(q); i >= 0; i = texto.indexOf(q, i + 1)) pos.push(i)
  if (pos.length === 0) return texto
  // Fechamento colado numa letra (Empresa "Alfa Ltda) é, na verdade, uma abertura: trata como aspa sobrando.
  const fechamentoColado = pos.some((p, i) => i % 2 === 1 && /[\p{L}\p{N}]/u.test(texto[p + 1] ?? ''))
  if (pos.length % 2 === 0 && !fechamentoColado) {
    const miolos: string[] = []
    for (let i = 0; i < pos.length; i += 2) miolos.push(texto.slice(pos[i] + 1, pos[i + 1]))
    if (pos.length === 2 || miolos.every(mantem)) {
      let saida = ''
      let de = 0
      miolos.forEach((miolo, k) => {
        saida += texto.slice(de, pos[2 * k] + 1) + (mantem(miolo) ? miolo : '…')
        de = pos[2 * k + 1]
      })
      return saida + texto.slice(de)
    }
    return `${texto.slice(0, pos[0] + 1)}…${texto.slice(pos[pos.length - 1])}`
  }
  // Número ímpar (ou fechamento duvidoso): do primeiro ao fim do texto.
  return `${texto.slice(0, pos[0] + 1)}…${q}`
}

/** Aspas de abertura e fechamento diferentes: casa pela profundidade; aninhada ou sem fechar sai inteira. */
function limparAspasPareadas(texto: string, abre: string, fecha: string): string {
  let saida = ''
  let profundidade = 0
  let inicio = 0
  let ultimo = 0
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i]
    if (c === abre) {
      if (profundidade === 0) {
        saida += texto.slice(ultimo, i)
        inicio = i
      }
      profundidade++
    } else if (c === fecha && profundidade > 0) {
      profundidade--
      if (profundidade === 0) {
        const miolo = texto.slice(inicio + 1, i)
        saida += mantem(miolo) ? `${abre}${miolo}${fecha}` : `${abre}…${fecha}`
        ultimo = i + 1
      }
    }
  }
  if (profundidade > 0) return `${saida}${abre}…`
  return saida + texto.slice(ultimo)
}

function limparAspas(texto: string): string {
  let t = texto
  for (const q of ASPAS_IGUAIS) t = limparAspasIguais(t, q)
  for (const [a, f] of ASPAS_PAREADAS) t = limparAspasPareadas(t, a, f)
  return t.replace(ENTRE_APOSTROFOS, (tudo, abre: string, dentro: string, fecha: string) =>
    mantem(dentro) ? tudo : `${abre}…${fecha}`,
  )
}

const TROCAS: readonly (readonly [RegExp, string])[] = [
  // Chaves e tokens
  [/\bBearer\s+\S+/gi, 'Bearer [chave]'],
  [/\beyJ[\w-]+(?:\.[\w-]+){0,2}/g, '[chave]'],
  [/\bsb_(?:secret|publishable)_[\w-]+/g, '[chave]'],
  [/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, '[chave]'],
  [/[^\s@<>()[\]"',;:=/]+@[^\s@<>()[\]"',;:/]+\.[A-Za-z]{2,}/g, '[e-mail]'],
  // CNPJ (inclusive o com letras) e CPF pontuados
  [/\b[0-9A-Z]{2}\.[0-9A-Z]{3}\.[0-9A-Z]{3}\/[0-9A-Z]{4}-\d{2}\b/g, '[documento]'],
  [/\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/g, '[documento]'],
  // Dinheiro: com o símbolo da moeda, ou número com duas casas
  [/(?:R\$|US\$|€|£|\$|\b(?:BRL|USD|EUR)\b)\s*-?\d(?:[\d.,]*\d)?/g, '[valor]'],
  [/(?<!\d)(?:\d{1,3}(?:[.,]\d{3})+|\d+)[.,]\d{2}(?!\d)/g, '[valor]'],
  // Sequência longa de números: documento sem pontos, conta, telefone
  [/\+?\(?\d(?:[ .\-/()]{0,2}\d){5,}/g, '[número]'],
]

const CHAVE_LONGA = /\b(?=[\w-]*\d)(?=[\w-]*[A-Za-z])[\w-]{24,}\b/g

const cortar = (texto: string, maximo: number) => texto.slice(0, maximo)

// Número solto: não faz parte de um nome ("sha256", "ordem_2_check") nem é o código de erro do React.
const NUMERO_SOLTO = /(?<![\p{L}\p{N}_]|React error #)\d+(?:[.,]\d+)*/gu

/**
 * Só para a mensagem: valor em centavos ("45000") não tem cara de dinheiro, então todo número solto de 3 dígitos ou
 * mais sai. O código do erro e a posição na pilha ficam.
 */
const semNumeros = (texto: string) =>
  texto.replace(NUMERO_SOLTO, (n) => (n.replace(/\D/g, '').length < 3 ? n : '[número]'))

/** Tira do texto tudo que pode ser dado de pessoa, de cliente ou segredo. Nomes técnicos (`snake_case`) ficam. */
export function limparTexto(texto: unknown): string {
  if (typeof texto !== 'string') return ''
  // Primeiro o que vem do banco com os dados da linha, no texto inteiro (antes de qualquer corte).
  let t = texto
    .replace(/Failing row contains[\s\S]*/g, 'Failing row contains (…)')
    .replace(/\)=\((?:[\s\S]*\)|[\s\S]*)/g, ')=(…)')
  t = limparAspas(t)
  // Endereço sem o que vem depois de `?` ou `#`
  t = cortar(t, 8000).replace(/((?:https?:\/\/|\/)[^\s?#"'()]*)[?#][^\s"')]*/g, '$1')
  for (const [padrao, no] of TROCAS) t = t.replace(padrao, no)
  return t.replace(CHAVE_LONGA, (achado) => (NOME_TECNICO.test(achado) ? achado : '[chave]'))
}

/** Linha de chamada do Chrome/Edge ("    at x (url:1:2)") ou do Firefox/Safari ("x@url:1:2"). */
const CHAMADA = /^\s+at\s|^.*@(?:[a-z][\w+.-]*:\/\/|\/)\S*:\d+:\d+$/

/** Só as linhas de chamada, com `:linha:coluna` preservado. */
function limparPilha(pilha: unknown): string | null {
  if (typeof pilha !== 'string') return null
  const linhas = pilha
    .split('\n')
    .map((l) => l.trimEnd())
    .filter((l) => CHAMADA.test(l))
    .slice(0, 40)
    .map((linha) => {
      const [, antes = linha, posicao = ''] = /^(.*?)((?::\d+){1,2}\)?)$/.exec(linha) ?? []
      return limparTexto(antes.replace(/(\/[^\s?#()]*)[?#][^\s()]*$/, '$1')) + posicao
    })
  return linhas.length ? cortar(linhas.join('\n'), LIMITES.pilha) : null
}

// ---------------------------------------------------------------------------
// O que se registra

interface PartesDoErro {
  nome: string
  mensagem: string
  codigo: string
  pilha: unknown
}

function partes(erro: unknown): PartesDoErro {
  if (typeof erro === 'string') return { nome: '', mensagem: erro, codigo: '', pilha: null }
  const e = (typeof erro === 'object' && erro !== null ? erro : {}) as Record<string, unknown>
  const texto = (v: unknown) => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '')
  return {
    nome: texto(e.name),
    mensagem: texto(e.message),
    codigo: texto(e.code) || texto(e.codigo) || texto(e.statusCode) || texto(e.status),
    pilha: e.stack,
  }
}

export function prepararRegistro(erro: unknown, origem: OrigemDoErro, rota: string, versao: string): RegistroDeErro {
  const { nome, mensagem, codigo, pilha } = partes(erro)
  const prefixo = nome && nome !== 'Error' ? `${nome}: ` : ''
  const limpa = semNumeros(limparTexto(mensagem)).trim()
  return {
    origem,
    rota: cortar(limparTexto(rota.split(/[?#]/)[0]), LIMITES.rota),
    mensagem: cortar(prefixo + (limpa || 'Erro sem mensagem'), LIMITES.mensagem),
    codigo: cortar(limparTexto(codigo), LIMITES.codigo) || null,
    pilha: limparPilha(pilha),
    versao: cortar(versao, LIMITES.versao),
  }
}

/** Recusa que o sistema já explica na tela: regra, outra pessoa mexeu antes, "Ver como", senha errada. */
const CODIGOS_ESPERADOS = new Set(['P0001', 'PT409', '55P03', 'VER_COMO', 'invalid_credentials', CODIGO_RECUSA])
const NOMES_ESPERADOS = new Set(['AbortError', 'AuthRetryableFetchError', 'FunctionsFetchError', 'ValorInvalido'])
const MENSAGENS_ESPERADAS: readonly RegExp[] = [
  // Sem internet
  /^(?:TypeError: )?(?:Failed to fetch|NetworkError when attempting to fetch resource\.?|Load failed)(?: \([^)]*\))?$/,
  // Cancelamento
  /^AbortError\b/,
  /^Invalid login credentials$/,
  // Gravação de arquivo barrada pelo "Ver como" chega sem o código
  /^Modo Ver como\b/,
]

export function deveRegistrar(erro: unknown): boolean {
  const { nome, mensagem, codigo } = partes(erro)
  if (CODIGOS_ESPERADOS.has(codigo) || NOMES_ESPERADOS.has(nome)) return false
  return !MENSAGENS_ESPERADAS.some((m) => m.test(mensagem))
}

// ---------------------------------------------------------------------------
// Quantas vezes

export interface EstadoDeEnvio {
  enviados: number
  /** Assinatura da falha → quando foi enviada pela última vez. */
  ultimos: Readonly<Record<string, number>>
}

export const NADA_ENVIADO: EstadoDeEnvio = { enviados: 0, ultimos: {} }

/** A mesma falha conta uma vez a cada 5 minutos; no máximo 20 por aba. */
export function podeEnviar(
  estado: EstadoDeEnvio,
  assinatura: string,
  agora: number,
): { enviar: boolean; estado: EstadoDeEnvio } {
  const ultimo = estado.ultimos[assinatura]
  const repetida = ultimo !== undefined && agora - ultimo < JANELA_DE_REPETICAO_MS
  if (repetida || estado.enviados >= MAXIMO_POR_ABA) return { enviar: false, estado }
  return {
    enviar: true,
    estado: { enviados: estado.enviados + 1, ultimos: { ...estado.ultimos, [assinatura]: agora } },
  }
}
