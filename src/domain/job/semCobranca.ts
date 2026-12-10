/**
 * Trabalho sem cobrança (T-120, parte A): job novo, ligado a um job que já existe ("correção do job 21500"), com o
 * mesmo número dele, valor R$ 0,00, que entregue vai ao Arquivo sem nota nem recebimento.
 *
 * Fontes: gestao/tarefas/T-120.md (R1 a R11), docs/04 "Trabalho sem cobrança", docs/07 "Arquivo", T-35 (3ª rodada,
 * resposta 8, e complementares de 09/12/2026).
 *
 * Só regras puras, sem banco e sem tela. O banco (parte B) confere os mesmos fatos e grava; a tela (parte C) usa estas
 * funções para esconder o botão e escrever os textos. Nenhum cálculo novo de preço, prazo ou status: o prazo e as
 * etapas seguem o fluxo normal de aprovação (`montarAprovacao`).
 *
 * Moeda: o trabalho sem cobrança é sempre em reais (R$ 0,00). Não há valor em moeda estrangeira aqui.
 */

import { type Moeda, paraNumericBanco, type Valor } from '../dinheiro'
import type { Perfil } from '../equipe'
import { formatarDinheiro } from '../formato'
import type { OrcamentoGravavel } from '../orcamento/gravacao'
import { totalDoOrcamento } from '../orcamento/opcoes'
import { type EntradaDaAprovacao, type EnvioAprovacao, montarAprovacao } from './aprovacao'

// ---------------------------------------------------------------------------
// Textos

export const ETIQUETA_SEM_COBRANCA = 'Sem cobrança'

export const MSG_SEM_PERMISSAO_SEM_COBRANCA = 'Só a coordenação e o comercial criam trabalho sem cobrança.'
export const MSG_JOB_CANCELADO_SEM_COBRANCA = 'Este job foi cancelado: não dá para criar trabalho sem cobrança.'
export const MSG_JOB_DESFEITO_SEM_COBRANCA =
  'A aprovação deste job foi desfeita: não dá para criar trabalho sem cobrança.'
export const MSG_ORIGINAL_CANCELADO_SEM_COBRANCA =
  'O job original foi cancelado: não dá para criar trabalho sem cobrança a partir dele.'
export const MSG_ORIGINAL_DESFEITO_SEM_COBRANCA =
  'A aprovação do job original foi desfeita: não dá para criar trabalho sem cobrança a partir dele.'
export const MSG_ORIGINAL_NAO_ENCONTRADO_SEM_COBRANCA = 'Não foi possível achar o job original deste trabalho.'
export const MSG_JOB_SEM_NUMERO_SEM_COBRANCA = 'Este job ainda não tem número: não dá para criar trabalho sem cobrança.'
export const MSG_ESCOLHA_UM_SERVICO = 'Marque pelo menos um serviço que precisa ser refeito.'
export const MSG_SERVICO_FORA_DO_JOB = 'Um dos serviços marcados não faz parte deste job.'
export const MSG_DESFAZER_COM_SEM_COBRANCA =
  'Este job tem trabalho sem cobrança ligado. Desfaça primeiro o trabalho sem cobrança.'

// ---------------------------------------------------------------------------
// Quem pode e a partir de que job (R3, R6)

/** Quem cria (R3). Financeiro, executor e quem não tem perfil: não. O banco confere de novo. */
export const PERFIS_QUE_CRIAM_SEM_COBRANCA: readonly Perfil[] = ['coordenacao', 'comercial']

/** O que as regras precisam saber de um job. */
export interface JobParaSemCobranca {
  id: string
  /** O número do job; o trabalho sem cobrança repete o do original. */
  numero: number | null
  /** Nulo no job comum; no trabalho sem cobrança, o job a que ele está ligado. */
  jobOriginalId: string | null
  /** cancelado_em preenchido. */
  cancelado: boolean
  /** Aprovação desfeita. */
  desfeita: boolean
}

/** Quem lê jobs (RLS): coordenação, comercial e financeiro. O executor não. */
export function perfilVeJobs(perfil: Perfil | null | undefined): boolean {
  return perfil === 'coordenacao' || perfil === 'comercial' || perfil === 'financeiro'
}

export function perfilCriaSemCobranca(perfil: Perfil | null | undefined): boolean {
  return !!perfil && PERFIS_QUE_CRIAM_SEM_COBRANCA.includes(perfil)
}

/**
 * `null` quando pode criar trabalho sem cobrança a partir deste job; senão, a mensagem de recusa (R3, R6).
 * Vale qualquer job ativo, entregue ou em andamento (provisório, pergunta 3 da spec); nunca cancelado nem com a
 * aprovação desfeita. Stand by não impede.
 */
export function podeCriarTrabalhoSemCobranca(
  job: JobParaSemCobranca,
  perfil: Perfil | null | undefined,
): string | null {
  if (!perfilCriaSemCobranca(perfil)) return MSG_SEM_PERMISSAO_SEM_COBRANCA
  if (job.cancelado) return MSG_JOB_CANCELADO_SEM_COBRANCA
  if (job.desfeita) return MSG_JOB_DESFEITO_SEM_COBRANCA
  if (job.numero === null) return MSG_JOB_SEM_NUMERO_SEM_COBRANCA
  return null
}

/**
 * Igual a `podeCriarTrabalhoSemCobranca`, mas olhando também a raiz da ligação (R6): se a janela aberta é um trabalho
 * sem cobrança cujo job original foi cancelado (ou teve a aprovação desfeita), não se cria outro, porque o novo se
 * ligaria à raiz. Quem cria usa esta (precisa da lista de jobs); a de cima só olha o job aberto.
 */
export function podeCriarAPartirDoJob<T extends JobParaSemCobranca>(
  job: T,
  jobs: readonly T[],
  perfil: Perfil | null | undefined,
): string | null {
  const recusa = podeCriarTrabalhoSemCobranca(job, perfil)
  if (recusa) return recusa
  if (!ehTrabalhoSemCobranca(job)) return null
  const raiz = jobRaiz(job, jobs)
  if (!raiz) return MSG_ORIGINAL_NAO_ENCONTRADO_SEM_COBRANCA
  if (raiz.cancelado) return MSG_ORIGINAL_CANCELADO_SEM_COBRANCA
  if (raiz.desfeita) return MSG_ORIGINAL_DESFEITO_SEM_COBRANCA
  return null
}

/** O job é um trabalho sem cobrança (está ligado a outro). */
export function ehTrabalhoSemCobranca(job: Pick<JobParaSemCobranca, 'jobOriginalId'>): boolean {
  return job.jobOriginalId !== null
}

/**
 * A raiz da ligação (R6): o job comum de onde tudo parte. Criar "a partir de" um trabalho sem cobrança aponta para a
 * raiz, nunca para uma cadeia: sempre "do job 21500". Job comum é a própria raiz. `null` se o original some da lista
 * ou se a ligação dá a volta (dado inconsistente: o banco não deixa).
 */
export function jobRaiz<T extends JobParaSemCobranca>(job: T, jobs: readonly T[]): T | null {
  const porId = new Map(jobs.map((j) => [j.id, j]))
  const vistos = new Set<string>()
  let atual: T = job
  while (atual.jobOriginalId !== null) {
    if (vistos.has(atual.id)) return null
    vistos.add(atual.id)
    const proximo = porId.get(atual.jobOriginalId)
    if (!proximo) return null
    atual = proximo
  }
  return atual
}

// ---------------------------------------------------------------------------
// Serviços que se copiam (R7)

/** Da cópia congelada na aprovação (`orcamento_copia` + `itens_aprovados`) só o que esta regra lê. */
export interface CopiaCongelada {
  itens_aprovados: readonly string[]
  opcoes: readonly {
    itens: readonly {
      id: string
      servico: string
      /** "+ idioma" de origem: id do item principal (`item_origem_de_id`). */
      item_origem_de_id: string | null
      /** Versão dupla: as duas etapas têm o mesmo grupo (`dupla_grupo`). */
      dupla_grupo: string | null
    }[]
  }[]
}

export interface ServicoCopiavel {
  id: string
  servico: string
  /**
   * Número do serviço como o orçamento mostra (`numeroDoBloco`): conta todos os itens do orçamento, aprovados ou
   * não, e não conta o "+ idioma" de origem. Nulo no "+ idioma" de origem, que não tem número próprio e vai junto
   * com o serviço principal.
   */
  posicao: number | null
  itemOrigemDeId: string | null
  duplaGrupo: string | null
}

/**
 * Os serviços que a coordenação pode marcar para refazer: os aprovados do job original (`itens_aprovados`), na
 * ordem da cópia congelada. O que o cliente não aprovou (outras opções) não aparece, mas conta na numeração.
 */
export function servicosCopiaveis(copia: CopiaCongelada): ServicoCopiavel[] {
  const aprovados = new Set(copia.itens_aprovados)
  const lista: ServicoCopiavel[] = []
  let visto = 0
  let numero = 0
  for (const opcao of copia.opcoes) {
    for (const item of opcao.itens) {
      // O primeiro item do orçamento nunca é "+ idioma" de origem (`ehOrigemExtra`).
      const origemExtra = visto > 0 && item.item_origem_de_id !== null
      visto++
      if (!origemExtra) numero++
      if (!aprovados.has(item.id)) continue
      lista.push({
        id: item.id,
        servico: item.servico,
        posicao: origemExtra ? null : numero,
        itemOrigemDeId: item.item_origem_de_id,
        duplaGrupo: item.dupla_grupo,
      })
    }
  }
  return lista
}

export type EscolhaDeServicos =
  | {
      ok: true
      /** Os marcados e os que vão junto, na ordem do job. */
      ids: string[]
      /** Os que não foram marcados e vão junto (a tela avisa: "este serviço vai junto com ..."). */
      acrescentados: string[]
    }
  | { ok: false; erro: string }

/**
 * Confere o que foi marcado: pelo menos um serviço, todos do job original. Como na aprovação normal
 * (`itensDaAprovacao`), o serviço leva os ligados a ele: o "+ idioma" de origem com o principal (nos dois sentidos) e
 * as duas etapas da versão dupla. Devolve os ids sem repetição, na ordem do job (não na ordem do clique). Nenhum
 * marcado desliga o botão "Criar".
 */
export function escolherServicos(
  copiaveis: readonly ServicoCopiavel[],
  marcados: readonly string[],
): EscolhaDeServicos {
  const quer = new Set(marcados)
  if (quer.size === 0) return { ok: false, erro: MSG_ESCOLHA_UM_SERVICO }
  const validos = new Set(copiaveis.map((s) => s.id))
  for (const id of quer) if (!validos.has(id)) return { ok: false, erro: MSG_SERVICO_FORA_DO_JOB }

  const levados = new Set(quer)
  let cresceu = true
  while (cresceu) {
    cresceu = false
    const origens = new Set<string>()
    const grupos = new Set<string>()
    for (const s of copiaveis) {
      if (!levados.has(s.id)) continue
      if (s.itemOrigemDeId) origens.add(s.itemOrigemDeId)
      if (s.duplaGrupo) grupos.add(s.duplaGrupo)
    }
    for (const s of copiaveis) {
      if (levados.has(s.id)) continue
      const junto =
        origens.has(s.id) ||
        (s.itemOrigemDeId !== null && levados.has(s.itemOrigemDeId)) ||
        (s.duplaGrupo !== null && grupos.has(s.duplaGrupo))
      if (junto) {
        levados.add(s.id)
        cresceu = true
      }
    }
  }
  const ids = copiaveis.filter((s) => levados.has(s.id)).map((s) => s.id)
  return { ok: true, ids, acrescentados: ids.filter((id) => !quer.has(id)) }
}

// ---------------------------------------------------------------------------
// Número compartilhado (R2, R10)

/**
 * O número do trabalho sem cobrança é o do original, sem alteração, e não gasta número novo. `null` se o original
 * ainda não tem número (não deveria acontecer: job ativo sempre tem).
 */
export function numeroDoTrabalhoSemCobranca(original: Pick<JobParaSemCobranca, 'numero'>): number | null {
  return original.numero
}

/** O número do ligado confere com o do original (o que o gatilho do banco exige). */
export function numeroConfereComOriginal(
  ligado: Pick<JobParaSemCobranca, 'numero'>,
  original: Pick<JobParaSemCobranca, 'numero'>,
): boolean {
  return ligado.numero !== null && ligado.numero === original.numero
}

/**
 * Desfazer a aprovação libera o número para reaproveitar? Só o job comum. No trabalho sem cobrança o número é do
 * original: o job fica sem número, mas o número não vai para "livres" (R10).
 */
export function desfazerLiberaONumero(job: Pick<JobParaSemCobranca, 'jobOriginalId'>): boolean {
  return job.jobOriginalId === null
}

/**
 * O que impede desfazer a aprovação do job **original** (R10): trabalho sem cobrança ativo ligado a ele (não
 * cancelado nem desfeito); senão o número seria reaproveitado por outro job. `null` = nada impede por este motivo.
 * Desfazer o próprio trabalho sem cobrança nunca é barrado por esta regra.
 */
export function bloqueioDeDesfazerOriginal(
  job: Pick<JobParaSemCobranca, 'id'>,
  jobs: readonly Pick<JobParaSemCobranca, 'jobOriginalId' | 'cancelado' | 'desfeita'>[],
): string | null {
  const temLigadoAtivo = jobs.some((j) => j.jobOriginalId === job.id && !j.cancelado && !j.desfeita)
  return temLigadoAtivo ? MSG_DESFAZER_COM_SEM_COBRANCA : null
}

/** Os trabalhos sem cobrança ativos ligados a este job (para "Trabalho sem cobrança: 2" na janela do original). */
export function ligadosAtivos<T extends Pick<JobParaSemCobranca, 'jobOriginalId' | 'cancelado' | 'desfeita'>>(
  job: Pick<JobParaSemCobranca, 'id'>,
  jobs: readonly T[],
): T[] {
  return jobs.filter((j) => j.jobOriginalId === job.id && !j.cancelado && !j.desfeita)
}

// ---------------------------------------------------------------------------
// Valor zero (R4, R5, R9)

/**
 * Moeda do trabalho sem cobrança: reais. Decisão do desenvolvedor (09/12/2026): não há moeda estrangeira aqui, nem
 * para job antigo em dólar. Contrato para o banco (PR B): o orçamento interno e o job nascem com `moeda = 'BRL'`.
 */
export const MOEDA_SEM_COBRANCA: Moeda = 'BRL'

/** O valor do trabalho sem cobrança: R$ 0,00, sempre, sem mínimo do cliente. */
export const VALOR_SEM_COBRANCA: Valor = {
  centavos: 0,
  moeda: MOEDA_SEM_COBRANCA,
}

export interface AprovacaoSemCobranca {
  envio: EnvioAprovacao
  /** Sempre R$ 0,00. */
  valor: Valor
}

export type ResultadoDaAprovacaoSemCobranca = ({ ok: true } & AprovacaoSemCobranca) | { ok: false; falta: 'prazo' }

/**
 * Monta a aprovação do orçamento interno do trabalho sem cobrança: o mesmo fluxo da aprovação comum (etapas, executor
 * da cotação, prazo em dias úteis) com o valor forçado a R$ 0,00 em reais. Ignora o valor total e o mínimo do
 * cliente. Quem aprova não informa valor. Como na aprovação comum, devolve `falta: 'prazo'` quando o prazo precisa ser
 * informado.
 */
export function aprovacaoSemCobranca(e: Omit<EntradaDaAprovacao, 'total'>): ResultadoDaAprovacaoSemCobranca {
  const r = montarAprovacao({ ...e, total: totalZerado(e.orc) })
  if (!r.ok) return r
  return {
    ok: true,
    envio: {
      ...r.envio,
      p_valor: paraNumericBanco(VALOR_SEM_COBRANCA.centavos, 2),
    },
    valor: VALOR_SEM_COBRANCA,
  }
}

/** Total de uma lista sem preço nenhum, em reais; só alimenta `montarAprovacao`, que o descarta. */
function totalZerado(orc: OrcamentoGravavel) {
  return totalDoOrcamento([], {
    moeda: MOEDA_SEM_COBRANCA,
    urgencia: { ativa: false, pct: null },
    minimo: null,
    dispensarMinimo: true,
    desconto: null,
    bv: null,
    totalManual: null,
    comOpcoes: orc.comOpcoes,
    valorPorArquivo: false,
  })
}

/** "R$ 0,00" (texto do valor na janela do trabalho sem cobrança). */
export function textoDoValorSemCobranca(): string {
  return formatarDinheiro(VALOR_SEM_COBRANCA.centavos, VALOR_SEM_COBRANCA.moeda)
}

// ---------------------------------------------------------------------------
// Etiquetas (pergunta 2 da spec: o número igual, com a marca ao lado)

/** "do job 21500". */
export function textoDoOriginal(numero: number | null): string {
  return numero === null ? 'do job original' : `do job ${numero}`
}

/**
 * Etiqueta do trabalho sem cobrança nas listas e na janela: "Sem cobrança, do job 21500". Job comum: `null` (sem
 * etiqueta). O número do ligado é o do original; com o original em mãos, usa-se o dele e, se ele foi cancelado ou
 * teve a aprovação desfeita, a etiqueta diz (o número pode voltar a ser livre e ir para outro job). Para ir ao
 * original a tela usa `jobOriginalId`, nunca o número.
 */
export function rotuloDoJob(
  job: Pick<JobParaSemCobranca, 'numero' | 'jobOriginalId'>,
  original?: Pick<JobParaSemCobranca, 'numero' | 'cancelado' | 'desfeita'> | null,
): string | null {
  if (!ehTrabalhoSemCobranca(job)) return null
  const base = `${ETIQUETA_SEM_COBRANCA}, ${textoDoOriginal(original?.numero ?? job.numero)}`
  if (original?.cancelado) return `${base} (cancelado)`
  if (original?.desfeita) return `${base} (aprovação desfeita)`
  return base
}

/** No job original: "Trabalho sem cobrança: 1". Sem ligados, `null`. */
export function textoDosLigados(quantidade: number): string | null {
  return quantidade > 0 ? `Trabalho sem cobrança: ${quantidade}` : null
}

// ---------------------------------------------------------------------------
// Telas (parte C)
//
// Regras PROVISÓRIAS (aguardam a Fernanda; todas valem só por estas funções e pelos textos acima):
//  1. Cria-se a partir de qualquer job ativo, entregue ou em andamento (`podeCriarAPartirDoJob`; pergunta 3 da spec).
//  2. O número aparece repetido nas listas, com "Sem cobrança" e "do job N" ao lado (`rotuloDoJob`; pergunta 2).
//  3. O orçamento interno é aprovado direto pelo botão "Aprovar sem cobrança", sem passar por "Enviado" (R9).
//  4. Job importado com número antigo ("U...") recusa: a mensagem vem do banco, como está.

export const ROTULO_CRIAR_SEM_COBRANCA = 'Criar trabalho sem cobrança'
export const ROTULO_APROVAR_SEM_COBRANCA = 'Aprovar sem cobrança'

/**
 * O orçamento interno do trabalho sem cobrança nunca é enviado nem vira documento (R9): não tem Word, PDF, e-mail,
 * "Enviado" nem edição. Vale para o orçamento comum quando não está ligado a um job original.
 */
export function orcamentoTemSaidasEEdicao(orc: { jobOriginalId?: string | null }): boolean {
  return !orc.jobOriginalId
}

/** Dos botões do orçamento, o interno só mantém "Descartar" (enquanto não aprovado; o domínio do status decide). */
export function acoesDoOrcamentoInterno<T extends string>(acoes: readonly T[]): T[] {
  return acoes.filter((a) => a === 'descartar')
}

/**
 * "Aprovar sem cobrança" aparece no orçamento interno ainda sem job e não arquivado, para quem aprova (coordenação e
 * comercial). O orçamento interno nunca passa por "Aguardando aprovação": a aprovação é direta (R4, R9).
 */
export function podeAprovarSemCobranca(e: {
  jobOriginalId: string | null | undefined
  temJob: boolean
  arquivado: boolean
  perfil: Perfil | null | undefined
}): boolean {
  return !!e.jobOriginalId && !e.temJob && !e.arquivado && perfilCriaSemCobranca(e.perfil)
}

/**
 * O número do JOB original, achado pelo id (nunca pelo número do orçamento: job e orçamento têm contadores diferentes,
 * ex.: job 21465 do orçamento 34395). `null` quando o original não está na lista (a etiqueta diz "do job original").
 */
export function numeroDoJobOriginal(
  jobOriginalId: string | null | undefined,
  jobs: Iterable<{ id: string; numero: number | null }>,
): number | null {
  if (!jobOriginalId) return null
  for (const j of jobs) if (j.id === jobOriginalId) return j.numero
  return null
}

/** Item como o orçamento aprovado o tem hoje (usado quando o job não tem cópia congelada, como o importado). */
export interface ItemDaOpcaoAprovada {
  id: string
  servico: string
  origemExtraDe: string | null
  duplaGrupo: string | null
}

/**
 * Os serviços que a coordenação pode marcar para refazer (R7): os aprovados da cópia congelada na aprovação; sem ela
 * (job importado) ou com a cópia fora do formato, os itens da opção aprovada. Os campos que faltam na cópia contam como
 * "sem ligação" (`null`), nunca como ligados.
 */
export function servicosParaRefazer(copia: unknown, itensDaOpcao: readonly ItemDaOpcaoAprovada[]): ServicoCopiavel[] {
  const c = copia as Partial<CopiaCongelada> | null | undefined
  if (c && Array.isArray(c.itens_aprovados) && Array.isArray(c.opcoes)) {
    return servicosCopiaveis({
      itens_aprovados: c.itens_aprovados,
      opcoes: c.opcoes.map((o) => ({
        itens: (o?.itens ?? []).map((i: CopiaCongelada['opcoes'][number]['itens'][number]) => ({
          id: i.id,
          servico: i.servico,
          item_origem_de_id: i.item_origem_de_id ?? null,
          dupla_grupo: i.dupla_grupo ?? null,
        })),
      })),
    })
  }
  return servicosCopiaveis({
    itens_aprovados: itensDaOpcao.map((i) => i.id),
    opcoes: [
      {
        itens: itensDaOpcao.map((i) => ({
          id: i.id,
          servico: i.servico,
          item_origem_de_id: i.origemExtraDe,
          dupla_grupo: i.duplaGrupo,
        })),
      },
    ],
  })
}

export interface BlocoDoJobSemCobranca {
  /** "Sem cobrança, do job 21500" (job ligado); `null` no job comum. */
  rotulo: string | null
  /** Trabalhos sem cobrança ativos ligados a este job, na ordem recebida. */
  ligados: JobParaSemCobranca[]
  /** "Trabalho sem cobrança: 2"; `null` sem ligados. */
  textoLigados: string | null
  /** Mostra o botão "Criar trabalho sem cobrança". */
  podeCriar: boolean
}

/**
 * O que o bloco da janela do job (e do resumo) mostra. `jobs`: a raiz e os ligados lidos do banco; enquanto não chegam
 * (`undefined`) vale só o próprio job. `orcamentoSemNumero`: o orçamento do job é antigo e não tem número; o banco recusaria
 * depois de marcar o serviço, então o botão nem aparece.
 */
export function blocoDoJobSemCobranca(e: {
  job: JobParaSemCobranca
  jobs: readonly JobParaSemCobranca[] | undefined
  perfil: Perfil | null | undefined
  orcamentoSemNumero: boolean
}): BlocoDoJobSemCobranca {
  const lista = e.jobs ?? [e.job]
  const original = e.job.jobOriginalId ? (lista.find((j) => j.id === e.job.jobOriginalId) ?? null) : null
  const ligados = ligadosAtivos(e.job, lista)
  return {
    rotulo: rotuloDoJob(e.job, original),
    ligados,
    textoLigados: textoDosLigados(ligados.length),
    podeCriar: !e.orcamentoSemNumero && podeCriarAPartirDoJob(e.job, lista, e.perfil) === null,
  }
}

/** "Trabalho sem cobrança 1", "2"… quando há mais de um ligado; um só, o texto simples. */
export function rotuloDoLigado(posicao: number, total: number): string {
  return total <= 1 ? 'Ver trabalho sem cobrança' : `Ver o ${posicao}º trabalho sem cobrança`
}

/** Texto do aviso quando o job é sem cobrança: o mesmo número, com "(sem cobrança)". */
export function numeroParaAviso(job: Pick<JobParaSemCobranca, 'numero' | 'jobOriginalId'>): string {
  const n = job.numero === null ? '' : String(job.numero)
  return ehTrabalhoSemCobranca(job) ? `${n} (sem cobrança)` : n
}
