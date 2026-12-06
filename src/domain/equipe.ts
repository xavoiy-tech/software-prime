// Equipe interna: ordenação, quem faz cada etapa e validação do cadastro (T-16).
// Regras: docs/03 (perfis; equipe administrativa fora da execução), docs/06 (capacidades e
// prioridade da lista), docs/14 §4.1 a §4.3 e §4.10. As capacidades vêm do banco
// (`pessoa_capacidades`), nunca do nome da pessoa (docs/12 §5 bug 10).

export type Perfil = 'coordenacao' | 'comercial' | 'financeiro' | 'executor'
export type TipoPessoa = 'INT' | 'EXT'
export type RegraExecutor = 'capacidade' | 'qualquer_executor' | 'juramentado_do_par'

export interface PessoaEquipe {
  id: string
  num: string | null
  nome: string
  tipo: TipoPessoa
  funcao: string | null
  perfil: Perfil | null
  ativo: boolean
  /** Login ligado (`pessoas.user_id`); null = sem login. */
  userId: string | null
}

export interface Funcao {
  nome: string
  administrativa: boolean
  consultor: boolean
  ativo: boolean
}

export interface TipoEtapa {
  codigo: string
  nome: string
  ordemPadrao: number
  cor: string
  regraExecutor: RegraExecutor
  ativo: boolean
}

export interface Capacidade {
  pessoaId: string
  etapaCod: string
  /** Maior aparece primeiro; > 0 = grupo "Prioridade". */
  prioridade: number
  /** Só em TRD: também aparece na tradução de par raro. */
  parRaro: boolean
  ativo: boolean
}

/** Capacidade marcada no formulário (antes de gravar). */
export interface CapacidadeSelecionada {
  etapaCod: string
  prioridade: number
  parRaro: boolean
}

/** Única etapa em que a marca "também em par raro" vale (igual ao check do banco). */
export const ETAPA_PAR_RARO = 'TRD'

const comparaNome = new Intl.Collator('pt-BR').compare

const soDigitos = (num: string) => /^[0-9]+$/.test(num)

/** "007" e "7" são o mesmo número. */
const numeroCanonico = (num: string) => num.replace(/^0+(?=[0-9])/, '')

function comparaNum(a: string | null, b: string | null): number {
  const va = a?.trim() || null
  const vb = b?.trim() || null
  if (va === vb) return 0
  if (va === null) return 1
  if (vb === null) return -1
  if (soDigitos(va) && soDigitos(vb)) {
    const ca = numeroCanonico(va)
    const cb = numeroCanonico(vb)
    if (ca.length !== cb.length) return ca.length - cb.length
    return ca < cb ? -1 : ca > cb ? 1 : 0
  }
  return va.localeCompare(vb, 'pt-BR', { numeric: true })
}

/** Por nº (numérico, sem nº no fim) e depois por nome. Não altera a lista recebida. */
export function ordenarEquipe<T extends Pick<PessoaEquipe, 'num' | 'nome'>>(pessoas: readonly T[]): T[] {
  return [...pessoas].sort((a, b) => comparaNum(a.num, b.num) || comparaNome(a.nome, b.nome))
}

function funcaoAdministrativa(funcao: string | null, funcoes: readonly Funcao[]): boolean {
  if (!funcao) return false
  return funcoes.some((f) => f.nome === funcao && f.administrativa)
}

/** Interno, ativo e de função que não é administrativa (função vazia conta como execução). */
export function participaDaExecucao(pessoa: PessoaEquipe, funcoes: readonly Funcao[]): boolean {
  return pessoa.tipo === 'INT' && pessoa.ativo && !funcaoAdministrativa(pessoa.funcao, funcoes)
}

export interface EquipeSeparada<T extends PessoaEquipe = PessoaEquipe> {
  execucao: T[]
  administrativa: T[]
  inativos: T[]
}

/** Só internos, separados nos cards da tela e já ordenados. */
export function separarEquipe<T extends PessoaEquipe>(
  pessoas: readonly T[],
  funcoes: readonly Funcao[],
): EquipeSeparada<T> {
  const internos = ordenarEquipe(pessoas.filter((p) => p.tipo === 'INT'))
  return {
    execucao: internos.filter((p) => participaDaExecucao(p, funcoes)),
    administrativa: internos.filter((p) => p.ativo && funcaoAdministrativa(p.funcao, funcoes)),
    inativos: internos.filter((p) => !p.ativo),
  }
}

export interface OpcoesEtapa {
  /** Par de idiomas raro (só muda algo na TRD). */
  parRaro?: boolean
}

function capacidadeAtiva(pessoaId: string, etapaCod: string, capacidades: readonly Capacidade[]) {
  return capacidades.find((c) => c.ativo && c.pessoaId === pessoaId && c.etapaCod === etapaCod)
}

/** Se o interno pode receber a etapa. Externos são tratados na T-17. */
export function podeFazer(
  pessoa: PessoaEquipe,
  tipoEtapa: TipoEtapa,
  capacidades: readonly Capacidade[],
  funcoes: readonly Funcao[],
  opcoes: OpcoesEtapa = {},
): boolean {
  if (!tipoEtapa.ativo || !participaDaExecucao(pessoa, funcoes)) return false
  switch (tipoEtapa.regraExecutor) {
    case 'qualquer_executor':
      return true
    case 'juramentado_do_par':
      return false
    case 'capacidade': {
      const cap = capacidadeAtiva(pessoa.id, tipoEtapa.codigo, capacidades)
      if (!cap) return false
      if (tipoEtapa.codigo === ETAPA_PAR_RARO && opcoes.parRaro) return cap.parRaro
      return true
    }
  }
}

export interface ExecutoresDaEtapa {
  prioridade: PessoaEquipe[]
  outros: PessoaEquipe[]
}

/**
 * Internos que aparecem na lista de executores da etapa: "Prioridade" (prioridade > 0) e
 * "Outros", cada grupo por prioridade decrescente e nome. Base da alocação (Fase 3).
 */
export function executoresInternos(
  etapaCod: string,
  pessoas: readonly PessoaEquipe[],
  tiposEtapa: readonly TipoEtapa[],
  capacidades: readonly Capacidade[],
  funcoes: readonly Funcao[],
  opcoes: OpcoesEtapa = {},
): ExecutoresDaEtapa {
  const tipo = tiposEtapa.find((t) => t.codigo === etapaCod)
  if (!tipo) return { prioridade: [], outros: [] }
  const prio = (p: PessoaEquipe) => capacidadeAtiva(p.id, etapaCod, capacidades)?.prioridade ?? 0
  const aptos = pessoas
    .filter((p) => podeFazer(p, tipo, capacidades, funcoes, opcoes))
    .sort((a, b) => prio(b) - prio(a) || comparaNome(a.nome, b.nome))
  return {
    prioridade: aptos.filter((p) => prio(p) > 0),
    outros: aptos.filter((p) => prio(p) === 0),
  }
}

/** Etapas que se marcam por pessoa (caixas do formulário), ativas e na ordem padrão. */
export function etapasPorCapacidade(tiposEtapa: readonly TipoEtapa[]): TipoEtapa[] {
  return tiposEtapa
    .filter((t) => t.ativo && t.regraExecutor === 'capacidade')
    .sort((a, b) => a.ordemPadrao - b.ordemPadrao)
}

/**
 * Deixa a seleção do formulário no formato que o banco aceita: só etapas por capacidade,
 * sem repetição, par raro só na TRD, prioridade inteira >= 0. Função administrativa → nenhuma.
 */
export function normalizarCapacidades(
  selecionadas: readonly CapacidadeSelecionada[],
  tiposEtapa: readonly TipoEtapa[],
  funcao: Funcao | null,
): CapacidadeSelecionada[] {
  if (funcao?.administrativa) return []
  const permitidas = new Set(etapasPorCapacidade(tiposEtapa).map((t) => t.codigo))
  const vistas = new Set<string>()
  const saida: CapacidadeSelecionada[] = []
  for (const c of selecionadas) {
    if (!permitidas.has(c.etapaCod) || vistas.has(c.etapaCod)) continue
    vistas.add(c.etapaCod)
    saida.push({
      etapaCod: c.etapaCod,
      prioridade: Number.isInteger(c.prioridade) && c.prioridade > 0 ? c.prioridade : 0,
      parRaro: c.etapaCod === ETAPA_PAR_RARO && c.parRaro,
    })
  }
  return saida
}

export interface FormPessoaInterna {
  /** Ausente ao criar. */
  id?: string
  num: string
  nome: string
  funcao: string | null
  /** Função gravada antes da edição: uma função desativada depois continua aceita para quem já a tinha. */
  funcaoAnterior?: string | null
}

/** Mensagens de erro do formulário (vazio = pode salvar). O banco confere de novo. */
export function validarPessoaInterna(
  form: FormPessoaInterna,
  existentes: readonly Pick<PessoaEquipe, 'id' | 'num' | 'nome'>[],
  funcoes: readonly Funcao[],
): string[] {
  const erros: string[] = []
  if (!form.nome.trim()) erros.push('Informe o nome')

  const num = form.num.trim()
  if (num && !soDigitos(num)) erros.push('O nº deve ter só números')
  else if (num) {
    const dono = existentes.find(
      (p) =>
        p.id !== form.id && p.num && soDigitos(p.num.trim()) && numeroCanonico(p.num.trim()) === numeroCanonico(num),
    )
    if (dono) erros.push(`O nº ${num} já é de ${dono.nome}`)
  }

  if (form.funcao) {
    const f = funcoes.find((x) => x.nome === form.funcao)
    if (!f) erros.push('Escolha uma função da lista')
    else if (!f.ativo && form.funcao !== form.funcaoAnterior) erros.push(`A função ${form.funcao} está desativada`)
  }
  return erros
}

const coordenacaoAtiva = (p: Pick<PessoaEquipe, 'perfil' | 'ativo'>) => p.ativo && p.perfil === 'coordenacao'

export const MSG_PROPRIA_COORDENACAO = 'Você não pode remover o seu próprio acesso de coordenação.'
export const MSG_ULTIMA_COORDENACAO = 'O sistema precisa de pelo menos uma pessoa da coordenação ativa.'

/**
 * Mesma regra do gatilho `pessoas_protege_coordenacao`, para avisar antes de enviar:
 * ninguém tira o próprio acesso de coordenação e sempre resta uma coordenação ativa com login.
 * `eu` = id da pessoa logada. Devolve a mensagem ou null.
 */
export function checarCoordenacao(
  eu: string | null,
  antes: PessoaEquipe | null,
  depois: Pick<PessoaEquipe, 'perfil' | 'ativo'>,
  todas: readonly PessoaEquipe[],
): string | null {
  if (!antes || !coordenacaoAtiva(antes) || coordenacaoAtiva(depois)) return null
  if (antes.id === eu) return MSG_PROPRIA_COORDENACAO
  if (antes.userId) {
    const outra = todas.some((p) => p.id !== antes.id && coordenacaoAtiva(p) && p.userId)
    if (!outra) return MSG_ULTIMA_COORDENACAO
  }
  return null
}
