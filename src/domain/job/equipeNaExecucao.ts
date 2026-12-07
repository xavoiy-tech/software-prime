/**
 * Aba Executores da coordenação (T-82, N-50): quem aparece, o resumo da equipe interna e os processos sem executor.
 * docs/05 "Aba Executores", docs/03, docs/06 (equipe administrativa fora da execução), docs/11 (stand by sem
 * atraso) e docs/12 §5 bug 11. Protótipo: `executores` l. 550, `cargaHoje` l. 645, `cel` l. 646, `vExec`
 * l. 721-743.
 *
 * As contas vêm de fila.ts (`cargaDaEquipe`, `partesSemExecutor`) e de equipe.ts; número, cliente, serviço e
 * idiomas vêm de `jobDaLista`. Nenhum valor em dinheiro entra ou sai. Puro: a data de hoje vem por parâmetro.
 */

import type { DataISO } from '../diasUteis'
import { type Funcao, type PessoaEquipe, separarEquipe } from '../equipe'
import {
  cargaDaEquipe,
  type EtapaDaFila,
  type FaixaDeCarga,
  type JobParaFila,
  type ParteDaFila,
  partesSemExecutor,
  textoDaRodada,
} from '../fila'
import type { JobDaLista } from './lista'

export const OPCAO_RESUMO_DA_EQUIPE = 'Resumo da equipe'
export const VAZIO_DO_RESUMO = 'Cadastre a equipe em Executores Internos.'
export const VAZIO_SEM_EXECUTOR = 'Todos os processos em aberto têm executor.'

const numero = (n: number): string => n.toLocaleString('pt-BR')
const positivo = (n: number | null): number | null => (n !== null && n > 0 ? n : null)

/** Quem entra no seletor e no resumo: internos ativos que participam da execução, na ordem do cadastro. */
export function pessoasDaExecucao<T extends PessoaEquipe>(pessoas: readonly T[], funcoes: readonly Funcao[]): T[] {
  return separarEquipe(pessoas, funcoes).execucao
}

/** A escolha lembrada vale enquanto a pessoa estiver na lista; senão, vazio = resumo da equipe. */
export function pessoaEscolhida(lembrada: string | null, execucao: readonly { id: string }[]): string {
  return execucao.some((p) => p.id === lembrada) ? (lembrada as string) : ''
}

export interface CelulaDeCarga {
  valor: string
  /** "+ 2 tarefa(s) sem palavras", embaixo do número. */
  nota: string | null
}

/** `cel` (l. 646): "1.200" (e as tarefas embaixo); só tarefas: "2 tarefa(s)"; nada: "0". */
export function textoDaCelula({ palavras, tarefas }: FaixaDeCarga): CelulaDeCarga {
  if (palavras === 0 && tarefas > 0) return { valor: `${numero(tarefas)} tarefa(s)`, nota: null }
  return { valor: numero(palavras), nota: tarefas > 0 ? `+ ${numero(tarefas)} tarefa(s) sem palavras` : null }
}

export interface LinhaDoResumoDaEquipe {
  id: string
  nome: string
  funcao: string
  hoje: CelulaDeCarga
  amanha: CelulaDeCarga
  semana: CelulaDeCarga
  abertos: number
}

export function resumoDaEquipe(
  jobs: readonly JobParaFila[],
  pessoas: readonly PessoaEquipe[],
  funcoes: readonly Funcao[],
  hoje: DataISO,
): LinhaDoResumoDaEquipe[] {
  const execucao = pessoasDaExecucao(pessoas, funcoes)
  const cargas = cargaDaEquipe(
    jobs,
    execucao.map((p) => p.id),
    hoje,
  )
  return execucao.map((p, i) => ({
    id: p.id,
    nome: p.nome,
    funcao: p.funcao ?? '',
    hoje: textoDaCelula(cargas[i].hoje),
    amanha: textoDaCelula(cargas[i].amanha),
    semana: textoDaCelula(cargas[i].semana),
    abertos: cargas[i].abertos,
  }))
}

/** "Processos abertos" do cadastro: o mesmo número da coluna "Abertos" do resumo. */
export function abertosPorPessoa(resumo: readonly LinhaDoResumoDaEquipe[]): ReadonlyMap<string, number> {
  return new Map(resumo.map((l) => [l.id, l.abertos]))
}

export type DadosDoJob = Pick<JobDaLista, 'numero' | 'clienteNome' | 'prazoTipo' | 'linhas'>

export interface LinhaSemExecutor {
  /** A parte. */
  chave: string
  jobId: string
  numero: number
  cliente: string
  servico: string
  idiomas: string
  sigla: string
  /** " · correção · 2ª" ou vazio. */
  rodada: string
  /** '', 'Doc. 02', 'PC1', 'Parte 2'. */
  rotulo: string
  /** "1.200" ou "—". */
  palavras: string
  prazo: {
    data: string | null
    hora: string | null
    tipo: 'fatal' | 'ideal' | null
    standBy: boolean
    motivoStandBy: string | null
  }
}

/**
 * Palavras da parte como a fila conta (`palavrasDaParte` de fila.ts, R8): etapa dividida usa as da parte; etapa
 * inteira, as da parte e depois as do item.
 */
function palavrasDa(etapa: EtapaDaFila, parte: ParteDaFila): number | null {
  const inteira = etapa.partes.length === 1 && parte.arquivoIds.length === 0 && parte.parcialNumero === null
  if (!inteira) return positivo(parte.palavras)
  return positivo(parte.palavras) ?? positivo(etapa.palavrasPadrao)
}

/** Texto nulo por último. */
const cmpPrazo = (a: string | null, b: string | null): number =>
  a === b ? 0 : a === null ? 1 : b === null ? -1 : a < b ? -1 : 1

/**
 * `vExec` l. 727, com o bug 11 corrigido: uma linha por parte aberta sem executor, de job não liberado nem cancelado,
 * inclusive em stand by. Ordem: prazo de entrega do job (vazio por último), número, ordem da etapa e da parte.
 */
export function linhasSemExecutor(
  jobs: readonly JobParaFila[],
  dados: ReadonlyMap<string, DadosDoJob>,
): LinhaSemExecutor[] {
  const porId = new Map(jobs.map((j) => [j.id, j]))
  return partesSemExecutor(jobs)
    .flatMap((s) => {
      const job = porId.get(s.jobId)
      const etapa = job?.etapas.find((e) => e.id === s.etapaId)
      const parte = etapa?.partes.find((p) => p.id === s.parteId)
      const doJob = dados.get(s.jobId)
      if (!job || !etapa || !parte || !doJob) return []
      const item = doJob.linhas.find((l) => l.itemId === etapa.itemId)
      const palavras = palavrasDa(etapa, parte)
      const linha: LinhaSemExecutor = {
        chave: parte.id,
        jobId: job.id,
        numero: doJob.numero,
        cliente: doJob.clienteNome,
        servico: item?.servico ?? '',
        idiomas: item?.idiomas ?? '',
        sigla: s.etapaCod,
        rodada: textoDaRodada(etapa.rodada, etapa.correcao),
        rotulo: s.rotulo,
        palavras: palavras === null ? '—' : numero(palavras),
        // `row` l. 725: o prazo da parte; sem ele, o de entrega do job; a marca F/I é a do job.
        prazo: {
          data: parte.prazo || job.prazo,
          hora: parte.prazo ? parte.hora : job.prazoHora,
          tipo: doJob.prazoTipo,
          standBy: job.emStandBy,
          motivoStandBy: job.motivoStandBy ?? null,
        },
      }
      return [{ linha, prazoDoJob: job.prazo, etapa: etapa.ordem, parte: parte.numero }]
    })
    .sort(
      (a, b) =>
        cmpPrazo(a.prazoDoJob, b.prazoDoJob) ||
        a.linha.numero - b.linha.numero ||
        a.etapa - b.etapa ||
        a.parte - b.parte,
    )
    .map((x) => x.linha)
}
