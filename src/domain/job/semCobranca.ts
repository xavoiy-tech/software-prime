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
export const BOTAO_CRIAR_SEM_COBRANCA = 'Criar trabalho sem cobrança'

export const MSG_SEM_PERMISSAO_SEM_COBRANCA = 'Só a coordenação e o comercial criam trabalho sem cobrança.'
export const MSG_JOB_CANCELADO_SEM_COBRANCA = 'Este job foi cancelado: não dá para criar trabalho sem cobrança.'
export const MSG_JOB_DESFEITO_SEM_COBRANCA =
  'A aprovação deste job foi desfeita: não dá para criar trabalho sem cobrança.'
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
  opcoes: readonly { itens: readonly { id: string; servico: string }[] }[]
}

export interface ServicoCopiavel {
  id: string
  servico: string
  /** Posição na lista (1, 2, 3...), a mesma que a pessoa vê no orçamento. */
  posicao: number
}

/**
 * Os serviços que a coordenação pode marcar para refazer: os aprovados do job original (`itens_aprovados`), na
 * ordem da cópia congelada. O que o cliente não aprovou (outras opções) não aparece.
 */
export function servicosCopiaveis(copia: CopiaCongelada): ServicoCopiavel[] {
  const aprovados = new Set(copia.itens_aprovados)
  const lista: ServicoCopiavel[] = []
  for (const opcao of copia.opcoes) {
    for (const item of opcao.itens) {
      if (aprovados.has(item.id))
        lista.push({
          id: item.id,
          servico: item.servico,
          posicao: lista.length + 1,
        })
    }
  }
  return lista
}

export type EscolhaDeServicos = { ok: true; ids: string[] } | { ok: false; erro: string }

/**
 * Confere o que foi marcado: pelo menos um serviço, todos do job original. Devolve os ids sem repetição, na ordem
 * do job (não na ordem do clique). Nenhum marcado desliga o botão "Criar".
 */
export function escolherServicos(
  copiaveis: readonly ServicoCopiavel[],
  marcados: readonly string[],
): EscolhaDeServicos {
  const quer = new Set(marcados)
  if (quer.size === 0) return { ok: false, erro: MSG_ESCOLHA_UM_SERVICO }
  const validos = new Set(copiaveis.map((s) => s.id))
  for (const id of quer) if (!validos.has(id)) return { ok: false, erro: MSG_SERVICO_FORA_DO_JOB }
  return {
    ok: true,
    ids: copiaveis.filter((s) => quer.has(s.id)).map((s) => s.id),
  }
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

/** Moeda do trabalho sem cobrança: reais. */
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
 * etiqueta). O número do ligado é o do original, então ele mesmo dá o texto.
 */
export function rotuloDoJob(job: Pick<JobParaSemCobranca, 'numero' | 'jobOriginalId'>): string | null {
  if (!ehTrabalhoSemCobranca(job)) return null
  return `${ETIQUETA_SEM_COBRANCA}, ${textoDoOriginal(job.numero)}`
}

/** No job original: "Trabalho sem cobrança: 1". Sem ligados, `null`. */
export function textoDosLigados(quantidade: number): string | null {
  return quantidade > 0 ? `Trabalho sem cobrança: ${quantidade}` : null
}

/** Texto do aviso quando o job é sem cobrança: o mesmo número, com "(sem cobrança)". */
export function numeroParaAviso(job: Pick<JobParaSemCobranca, 'numero' | 'jobOriginalId'>): string {
  const n = job.numero === null ? '' : String(job.numero)
  return ehTrabalhoSemCobranca(job) ? `${n} (sem cobrança)` : n
}
