// Executores externos: categoria, pares de idioma, lista, busca e validação (T-17, docs/06, docs/14 §4.4 e §4.5).
// Regras puras. Os pares usam o código do idioma (`idiomas.codigo`); o nome e a sigla vêm da tabela.

import { ordenarEquipe } from './equipe'
import { normalizarBusca } from './sugestoes'

export type CategoriaExterno = 'simples' | 'juramentada' | 'interpretacao'

export const CATEGORIAS_EXTERNO: readonly CategoriaExterno[] = ['simples', 'juramentada', 'interpretacao']

/** Rótulos do formulário (`CATS` do protótipo). */
export const ROTULO_CATEGORIA: Record<CategoriaExterno, string> = {
  simples: 'Tradutor Simples',
  juramentada: 'Tradutor Juramentado',
  interpretacao: 'Intérprete',
}

/** Rótulos curtos da coluna "Categoria" da lista. */
export const ROTULO_CATEGORIA_CURTO: Record<CategoriaExterno, string> = {
  simples: 'Simples',
  juramentada: 'Juramentado',
  interpretacao: 'Intérprete',
}

export const CODIGO_PORTUGUES = 'pt'

/** Função exibida: "Intérprete" se a única categoria é intérprete; senão "Tradutor externo". */
export function funcaoDoExterno(categorias: readonly CategoriaExterno[]): 'Intérprete' | 'Tradutor externo' {
  return categorias.length === 1 && categorias[0] === 'interpretacao' ? 'Intérprete' : 'Tradutor externo'
}

/** "Mais comuns" na lista de executores: assinatura (só juramentado) e tradução. */
export interface PrioridadesExterno {
  assinatura: boolean
  traducao: boolean
}

/** A marca de assinatura só vale para quem é Tradutor Juramentado. */
export function prioridadesValidas(categorias: readonly CategoriaExterno[], p: PrioridadesExterno): boolean {
  return !p.assinatura || categorias.includes('juramentada')
}

export interface FormExterno {
  /** Nº de cadastro digitado (opcional; só dígitos). */
  num?: string
  nome: string
  categorias: readonly CategoriaExterno[]
  /** "Traduz uma variante específica" marcada. */
  temVariante: boolean
  variante: string
}

/** Mensagens do formulário (vazio = pode salvar), as do protótipo. */
export function validarExterno(form: FormExterno): string[] {
  const erros: string[] = []
  if (!form.nome.trim()) erros.push('Informe o nome')
  if (form.num?.trim() && !/^[0-9]+$/.test(form.num.trim())) erros.push('O nº deve ter só números')
  if (form.categorias.length === 0) erros.push('Marque pelo menos uma categoria')
  if (form.temVariante && !form.variante.trim()) erros.push('Informe qual é a variante')
  return erros
}

// -- Pares de idioma ------------------------------------------------------------------------------------------

/** Par orientado: o externo traduz de `origem` para `destino`. */
export interface Par {
  origem: string
  destino: string
}

export const chavePar = (p: Par) => `${p.origem}>${p.destino}`

export type ResultadoPar = { pares: Par[] } | { erro: string }

/**
 * Acrescenta o par (e o inverso, com "nos dois sentidos") sem duplicar.
 * Origem igual ao destino é recusada; sem origem ou destino também.
 */
export function adicionarPar(
  pares: readonly Par[],
  origem: string,
  destino: string,
  doisSentidos: boolean,
): ResultadoPar {
  if (!origem || !destino) return { erro: 'Escolha os dois idiomas' }
  if (origem === destino) return { erro: 'Os idiomas do par devem ser diferentes' }
  const existentes = new Set(pares.map(chavePar))
  const novos: Par[] = [{ origem, destino }]
  if (doisSentidos) novos.push({ origem: destino, destino: origem })
  return { pares: [...pares, ...novos.filter((p) => !existentes.has(chavePar(p)))] }
}

/** Acrescenta o sentido contrário de um par já cadastrado ("⇄ contrário"). */
export function inverterPar(pares: readonly Par[], par: Par): Par[] {
  const r = adicionarPar(pares, par.destino, par.origem, false)
  return 'pares' in r ? r.pares : [...pares]
}

export function removerPar(pares: readonly Par[], par: Par): Par[] {
  const chave = chavePar(par)
  return pares.filter((p) => chavePar(p) !== chave)
}

export interface IdiomaRef {
  codigo: string
  nome: string
  /** Sigla curta (EN, ES…); nula = 3 primeiras letras do nome em maiúsculas. */
  sigla: string | null
}

export function siglaDoIdioma(idioma: Pick<IdiomaRef, 'nome' | 'sigla'>): string {
  return idioma.sigla ?? idioma.nome.slice(0, 3).toUpperCase()
}

/** Código → sigla, para `paresCurto`. */
export function siglasPorCodigo(idiomas: readonly IdiomaRef[]): Record<string, string> {
  return Object.fromEntries(idiomas.map((i) => [i.codigo, siglaDoIdioma(i)]))
}

/**
 * Resumo da lista: "EN ↔ PT" quando há os dois sentidos, "EN → ES" quando só um; pares com português
 * primeiro, separados por " · ". Código sem sigla conhecida aparece em maiúsculas.
 */
export function paresCurto(pares: readonly Par[], siglas: Readonly<Record<string, string>>): string {
  const sigla = (codigo: string) => siglas[codigo] ?? codigo.toUpperCase()
  const comPortugues = (p: Par) => p.origem === CODIGO_PORTUGUES || p.destino === CODIGO_PORTUGUES
  const ordenados = [...pares].sort((x, y) => Number(comPortugues(y)) - Number(comPortugues(x)))
  const existentes = new Set(pares.map(chavePar))
  const vistos = new Set<string>()
  const saida: string[] = []
  for (const p of ordenados) {
    let { origem, destino } = p
    const chave = [origem, destino].sort().join('|')
    if (vistos.has(chave)) continue
    vistos.add(chave)
    const doisSentidos = existentes.has(`${destino}>${origem}`)
    if (doisSentidos && origem === CODIGO_PORTUGUES) [origem, destino] = [destino, origem]
    saida.push(`${sigla(origem)} ${doisSentidos ? '↔' : '→'} ${sigla(destino)}`)
  }
  return saida.join(' · ')
}

/** Idiomas dos pares, sem repetir e sem o português (filtro da lista). */
export function idiomasDosPares(pares: readonly Par[]): string[] {
  return [...new Set(pares.flatMap((p) => [p.origem, p.destino]).filter((c) => c !== CODIGO_PORTUGUES))]
}

export interface IdiomaOpcao extends IdiomaRef {
  maisComum: boolean
  ordem: number
  ativo: boolean
}

/**
 * Idiomas para os campos De e Para: "Mais comuns" no topo e depois todos os outros, cada grupo na ordem da
 * tabela. Idioma desativado só entra se já estiver em uso (`emUso`).
 */
export function agruparIdiomas(
  idiomas: readonly IdiomaOpcao[],
  emUso: ReadonlySet<string> = new Set(),
): { maisComuns: IdiomaOpcao[]; outros: IdiomaOpcao[] } {
  const compara = new Intl.Collator('pt-BR').compare
  const visiveis = idiomas.filter((i) => i.ativo || emUso.has(i.codigo))
  const porOrdem = (a: IdiomaOpcao, b: IdiomaOpcao) => a.ordem - b.ordem || compara(a.nome, b.nome)
  return {
    maisComuns: visiveis.filter((i) => i.maisComum).sort(porOrdem),
    outros: visiveis.filter((i) => !i.maisComum).sort(porOrdem),
  }
}

// -- Lista ----------------------------------------------------------------------------------------------------

export interface ExternoDaLista {
  num: string | null
  nome: string
  variante: string | null
  obs: string | null
  categorias: readonly CategoriaExterno[]
  pares: readonly Par[]
}

export interface FiltroExternos {
  busca: string
  /** Código do idioma (sem ser português); vazio = todos. */
  idioma: string
  categoria: CategoriaExterno | ''
}

/** Busca sem acento em nome, nº, variante e observações; idioma em qualquer ponta de um par; categoria. */
export function filtrarExternos<T extends ExternoDaLista>(lista: readonly T[], filtro: FiltroExternos): T[] {
  const busca = normalizarBusca(filtro.busca)
  return lista.filter((x) => {
    if (busca) {
      const texto = normalizarBusca(`${x.nome} ${x.num ?? ''} ${x.variante ?? ''} ${x.obs ?? ''}`)
      if (!texto.includes(busca)) return false
    }
    if (filtro.idioma && !x.pares.some((p) => p.origem === filtro.idioma || p.destino === filtro.idioma)) return false
    if (filtro.categoria && !x.categorias.includes(filtro.categoria)) return false
    return true
  })
}

/** Por nº (numérico, sem nº por último) e depois nome. */
export function ordenarExternos<T extends Pick<ExternoDaLista, 'num' | 'nome'>>(lista: readonly T[]): T[] {
  return ordenarEquipe(lista)
}
