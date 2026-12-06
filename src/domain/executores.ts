// Lista de executores por etapa (T-47, N-15). Regra pura: quem pode ser escolhido numa etapa do job,
// já em grupos e na ordem certa. Sem tela e sem banco; a janela do job (N-38) só desenha o resultado.
// Regras: docs/05 ("Idioma raro na juramentada"), docs/06 ("Regras da lista"), docs/14 §4.3 e §17.
// A lista é montada por ID e por dados (capacidades, categorias, pares, marcas de `tipos_etapa`),
// nunca por nome de pessoa (docs/12 §5 bug 10).

import {
  type Capacidade,
  ETAPA_PAR_RARO,
  executoresInternos,
  type Funcao,
  ordenarEquipe,
  type PessoaEquipe,
  type TipoEtapa,
} from './equipe'
import { type CategoriaExterno, chavePar, funcaoDoExterno, type Par } from './externos'

/** Etapa de tradução (a mesma que aceita a marca "também em par raro"). */
export const ETAPA_TRADUCAO = ETAPA_PAR_RARO
export const ETAPA_REVISAO = 'REV'

export const MSG_MESMA_PESSOA_TRD_REV = 'A mesma pessoa está na tradução e na revisão.'

/** Externo (`tipo = EXT`) com os dados que a lista usa. */
export interface ExternoExecutor extends PessoaEquipe {
  categorias: readonly CategoriaExterno[]
  pares: readonly Par[]
  variante: string | null
}

export type PessoaDaLista = PessoaEquipe | ExternoExecutor

export interface IdiomaRaro {
  codigo: string
  nome: string
  raroJuramentada: boolean
  raroSimples: boolean
}

export interface ConsultaExecutores {
  etapaCod: string
  /** Par da etapa (origem>destino, códigos de idioma); null = ainda sem par. */
  par: Par | null
  /** O serviço do item é juramentada. */
  juramentada: boolean
  /** O orçamento foi cotado fora ou o executor atual é externo (o `ext` do protótipo). */
  externoNoProcesso: boolean
  /** Executor já escolhido (aparece em "Atual" se saiu da lista). */
  atualId: string | null
}

export interface DadosExecutores {
  pessoas: readonly PessoaDaLista[]
  tiposEtapa: readonly TipoEtapa[]
  capacidades: readonly Capacidade[]
  funcoes: readonly Funcao[]
  idiomas: readonly IdiomaRaro[]
}

export type TipoGrupoExecutores =
  | 'prioridade'
  | 'internos'
  | 'outros'
  | 'ass_mais_comuns'
  | 'ass_outros'
  | 'trd_externos_par'
  | 'trd_externos_mais_comuns'
  | 'trd_externos_outros'
  | 'atual'

export interface GrupoExecutores {
  tipo: TipoGrupoExecutores
  rotulo: string
  pessoas: PessoaDaLista[]
}

export interface ListaExecutores {
  grupos: GrupoExecutores[]
  /** TRD com par e nenhum externo cadastrado nele: a tela mostra `msgSemFornecedor`. */
  semFornecedorDoPar: boolean
  /** Executor atual cujo ID não existe no cadastro. */
  atualDesconhecido: string | null
}

const comparaNome = new Intl.Collator('pt-BR').compare

// -- Auxiliares -----------------------------------------------------------------------------------------------

/**
 * Par raro: origem ou destino com a marca de raro do idioma (`raro_juramentada` se o serviço é
 * juramentada, senão `raro_simples`). Idioma fora da lista cadastrada conta como raro. Sem par: não.
 */
export function parEhRaro(par: Par | null, juramentada: boolean, idiomas: readonly IdiomaRaro[]): boolean {
  if (!par) return false
  const raro = (codigo: string) => {
    const idioma = idiomas.find((i) => i.codigo === codigo)
    if (!idioma) return true
    return juramentada ? idioma.raroJuramentada : idioma.raroSimples
  }
  return raro(par.origem) || raro(par.destino)
}

/** "Inglês → Português" (código sem cadastro aparece em maiúsculas). */
export function textoPar(par: Par, idiomas: readonly IdiomaRaro[]): string {
  const nome = (codigo: string) => idiomas.find((i) => i.codigo === codigo)?.nome ?? codigo.toUpperCase()
  return `${nome(par.origem)} → ${nome(par.destino)}`
}

export function msgSemFornecedor(par: Par, idiomas: readonly IdiomaRaro[]): string {
  return `Nenhum fornecedor cadastrado para ${textoPar(par, idiomas)}`
}

function ehExterno(p: PessoaDaLista): p is ExternoExecutor {
  return p.tipo === 'EXT' && 'categorias' in p && 'pares' in p
}

/** "nº – nome" (ou só o nome) e " (variante)" quando o externo tem variante. */
export function rotuloExecutor(pessoa: PessoaDaLista): string {
  const num = pessoa.num?.trim()
  const base = num ? `${num} – ${pessoa.nome}` : pessoa.nome
  const variante = 'variante' in pessoa ? pessoa.variante?.trim() : ''
  return variante ? `${base} (${variante})` : base
}

/** Externos que têm o par exatamente nesse sentido. */
export function externosDoPar<T extends Pick<ExternoExecutor, 'pares'>>(externos: readonly T[], par: Par): T[] {
  const chave = chavePar(par)
  return externos.filter((e) => e.pares.some((p) => chavePar(p) === chave))
}

export function ordenarPorNum<T extends Pick<PessoaEquipe, 'num' | 'nome'>>(pessoas: readonly T[]): T[] {
  return ordenarEquipe(pessoas)
}

export function ordenarPorNome<T extends Pick<PessoaEquipe, 'nome'>>(pessoas: readonly T[]): T[] {
  return [...pessoas].sort((a, b) => comparaNome(a.nome, b.nome))
}

// -- Lista ----------------------------------------------------------------------------------------------------

function prioridadeDe(pessoaId: string, etapaCod: string, capacidades: readonly Capacidade[]): number {
  return capacidades.find((c) => c.ativo && c.pessoaId === pessoaId && c.etapaCod === etapaCod)?.prioridade ?? 0
}

/** Por prioridade decrescente e depois por nº (sem nº por último). */
function ordenarPorPrioridadeENum(
  pessoas: readonly ExternoExecutor[],
  etapaCod: string,
  capacidades: readonly Capacidade[],
): ExternoExecutor[] {
  const prio = (p: ExternoExecutor) => prioridadeDe(p.id, etapaCod, capacidades)
  return ordenarPorNum(pessoas).sort((a, b) => prio(b) - prio(a))
}

function gruposInternos(consulta: ConsultaExecutores, dados: DadosExecutores, parRaro: boolean): GrupoExecutores[] {
  const internos = executoresInternos(
    consulta.etapaCod,
    dados.pessoas.filter((p) => p.tipo === 'INT'),
    dados.tiposEtapa,
    dados.capacidades,
    dados.funcoes,
    { parRaro },
  )
  if (internos.prioridade.length === 0) {
    return internos.outros.length ? [{ tipo: 'internos', rotulo: 'Internos', pessoas: internos.outros }] : []
  }
  const grupos: GrupoExecutores[] = [{ tipo: 'prioridade', rotulo: 'Prioridade', pessoas: internos.prioridade }]
  if (internos.outros.length) grupos.push({ tipo: 'outros', rotulo: 'Outros', pessoas: internos.outros })
  return grupos
}

function gruposAssinatura(consulta: ConsultaExecutores, dados: DadosExecutores): GrupoExecutores[] {
  let juramentados = dados.pessoas.filter(ehExterno).filter((e) => e.ativo && e.categorias.includes('juramentada'))
  if (consulta.par) juramentados = externosDoPar(juramentados, consulta.par)

  const ehComum = (e: ExternoExecutor) => prioridadeDe(e.id, consulta.etapaCod, dados.capacidades) > 0
  const comuns = ordenarPorPrioridadeENum(juramentados.filter(ehComum), consulta.etapaCod, dados.capacidades)
  const outros = ordenarPorNum(juramentados.filter((e) => !ehComum(e)))

  const grupos: GrupoExecutores[] = []
  if (comuns.length) grupos.push({ tipo: 'ass_mais_comuns', rotulo: 'Mais comuns', pessoas: comuns })
  if (outros.length) grupos.push({ tipo: 'ass_outros', rotulo: 'Outros juramentados', pessoas: outros })
  return grupos
}

function gruposTraducaoExterna(
  consulta: ConsultaExecutores,
  dados: DadosExecutores,
  parRaro: boolean,
): { grupos: GrupoExecutores[]; semFornecedorDoPar: boolean } {
  const externos = dados.pessoas.filter(ehExterno).filter((e) => e.ativo)

  if (consulta.par) {
    let doPar = externosDoPar(externos, consulta.par)
    if (consulta.juramentada && parRaro) doPar = doPar.filter((e) => e.categorias.includes('juramentada'))
    if (doPar.length === 0) return { grupos: [], semFornecedorDoPar: true }
    return {
      grupos: [
        {
          tipo: 'trd_externos_par',
          rotulo: `Tradução externa · ${textoPar(consulta.par, dados.idiomas)}`,
          pessoas: ordenarPorNum(doPar),
        },
      ],
      semFornecedorDoPar: false,
    }
  }

  if (!consulta.externoNoProcesso) return { grupos: [], semFornecedorDoPar: false }

  const ehComum = (e: ExternoExecutor) => prioridadeDe(e.id, ETAPA_TRADUCAO, dados.capacidades) > 0
  const comuns = ordenarPorPrioridadeENum(externos.filter(ehComum), ETAPA_TRADUCAO, dados.capacidades)
  const outros = ordenarPorNome(
    externos.filter((e) => !ehComum(e) && funcaoDoExterno(e.categorias) === 'Tradutor externo'),
  )
  const grupos: GrupoExecutores[] = []
  if (comuns.length) {
    grupos.push({ tipo: 'trd_externos_mais_comuns', rotulo: 'Tradução externa · mais comuns', pessoas: comuns })
  }
  if (outros.length) {
    grupos.push({ tipo: 'trd_externos_outros', rotulo: 'Tradução externa · outros', pessoas: outros })
  }
  return { grupos, semFornecedorDoPar: false }
}

/**
 * Executores que podem ser escolhidos para a etapa, em grupos e na ordem certa:
 * internos (Prioridade/Outros), assinatura só com juramentados do par, tradução com externos do par
 * (ou "mais comuns"/"outros" sem par) e, no fim, o "Atual" se o escolhido saiu da lista.
 * Ninguém aparece em dois grupos; administrativo, inativo e externo desativado só entram em "Atual".
 */
export function listaExecutores(consulta: ConsultaExecutores, dados: DadosExecutores): ListaExecutores {
  const tipo = dados.tiposEtapa.find((t) => t.codigo === consulta.etapaCod)
  let brutos: GrupoExecutores[] = []
  let semFornecedorDoPar = false

  if (tipo?.ativo) {
    if (tipo.regraExecutor === 'juramentado_do_par') {
      brutos = gruposAssinatura(consulta, dados)
    } else {
      const parRaro = parEhRaro(consulta.par, consulta.juramentada, dados.idiomas)
      brutos = gruposInternos(consulta, dados, parRaro)
      if (consulta.etapaCod === ETAPA_TRADUCAO) {
        const ext = gruposTraducaoExterna(consulta, dados, parRaro)
        brutos = [...brutos, ...ext.grupos]
        semFornecedorDoPar = ext.semFornecedorDoPar
      }
    }
  }

  const vistos = new Set<string>()
  const grupos: GrupoExecutores[] = []
  for (const g of brutos) {
    const pessoas = g.pessoas.filter((p) => {
      if (vistos.has(p.id)) return false
      vistos.add(p.id)
      return true
    })
    if (pessoas.length) grupos.push({ ...g, pessoas })
  }

  let atualDesconhecido: string | null = null
  if (consulta.atualId && !vistos.has(consulta.atualId)) {
    const atual = dados.pessoas.find((p) => p.id === consulta.atualId)
    if (atual) grupos.push({ tipo: 'atual', rotulo: 'Atual', pessoas: [atual] })
    else atualDesconhecido = consulta.atualId
  }

  return { grupos, semFornecedorDoPar, atualDesconhecido }
}

// -- Aviso "mesma pessoa" -------------------------------------------------------------------------------------

export interface ParteExecutor {
  etapaCod: string
  executorId: string | null
}

/**
 * IDs que aparecem como executor da tradução e da revisão no conjunto recebido (cada parte conta).
 * O recorte (job inteiro ou um item) é de quem chama. Vazio = sem aviso (`MSG_MESMA_PESSOA_TRD_REV`).
 */
export function mesmaPessoaTrdRev(partes: readonly ParteExecutor[]): string[] {
  const idsDa = (cod: string) =>
    partes.filter((p) => p.etapaCod === cod && p.executorId).map((p) => p.executorId as string)
  const revisores = new Set(idsDa(ETAPA_REVISAO))
  return [...new Set(idsDa(ETAPA_TRADUCAO))].filter((id) => revisores.has(id))
}
