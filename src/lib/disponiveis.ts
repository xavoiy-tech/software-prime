import type { JobParaFila } from '@/domain/fila'
import {
  blocosParaRegistrar,
  novosDisponiveis,
  type ServicoDisponivel,
  servicosDisponiveis,
} from '@/domain/job/disponiveis'
import { jobsDasMinhasTarefas, type RespostaMinhasTarefas } from '@/domain/job/minhasTarefas'
import { supabase } from './supabase'
import { verComoLigado } from './verComo'

// Aviso "disponível para você" (T-80): lê o estado do job logo antes e logo depois de uma ação e pede ao banco
// (`registrar_disponiveis`) o aviso do que ficou liberado. A conta está em src/domain/job/disponiveis.ts. Falha ao
// avisar nunca desfaz nem atrapalha a ação (R8): nada aqui lança erro.

/** Lê o job como ele está no banco agora; nulo = não foi possível ler. */
export type LeitorDoJob = () => Promise<JobParaFila | null>

/**
 * Leitor pela lista de serviços da pessoa (`minhas_tarefas`; se o job saiu da lista porque a última parte dela foi
 * concluída, `meu_historico`). Só traz o que a própria lista já mostra: nenhum valor e nenhum nome além do que a tela
 * da pessoa já recebe.
 */
export function leitorPelaListaDaPessoa(jobId: string, pessoaId: string): LeitorDoJob {
  const doJob = (r: RespostaMinhasTarefas) =>
    jobsDasMinhasTarefas({ ...r, jobs: r.jobs.filter((j) => j.id === jobId) })[0] ?? null
  return async () => {
    const lista = await supabase.rpc('minhas_tarefas', { p_pessoa_id: pessoaId })
    if (lista.error) return null
    const achado = doJob(lista.data as unknown as RespostaMinhasTarefas)
    if (achado) return achado
    const historico = await supabase.rpc('meu_historico', { p_pessoa_id: pessoaId })
    if (historico.error) return null
    return doJob(historico.data as unknown as RespostaMinhasTarefas)
  }
}

/** O que está disponível agora no job; nulo = não deu para ler (a ação segue, sem aviso). */
export async function lerDisponiveis(ler: LeitorDoJob): Promise<ServicoDisponivel[] | null> {
  try {
    const job = await ler()
    return job ? servicosDisponiveis(job) : null
  } catch {
    return null
  }
}

/**
 * Relê o job, compara com o `antes` e pede o aviso do que é novo (sem o que é de quem agiu). Sem `antes` não há o que
 * comparar: não avisa. Com o modo "Ver como" ligado nada é gravado, então nada é pedido.
 */
export async function registrarDisponiveis(args: {
  jobId: string
  antes: readonly ServicoDisponivel[] | null
  ler: LeitorDoJob
  quemAgiu: string | null
}): Promise<void> {
  try {
    if (!args.antes || verComoLigado()) return
    const depois = await lerDisponiveis(args.ler)
    if (!depois) return
    const blocos = blocosParaRegistrar(novosDisponiveis(args.antes, depois, args.quemAgiu))
    // Um bloco por vez, em ordem: o banco não duplica o que já avisou.
    for (const itens of blocos) {
      const { error } = await supabase.rpc('registrar_disponiveis', {
        p_job_id: args.jobId,
        p_itens: itens.map((i) => ({ ...i })),
      })
      if (error) return
    }
  } catch {
    // Aviso não trava a ação (R8).
  }
}
