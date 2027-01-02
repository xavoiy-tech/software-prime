import { useMemo } from 'react'
import { dataDeInstante, hoje } from '@/domain/diasUteis'
import { type LinhaDeCusto, linhasDeCusto } from '@/domain/financeiroDoJob'
import { itensParaCusto } from '@/domain/job/custosDoJob'
import { trabalhosDoJob } from '@/domain/job/trabalhosComCusto'
import { nomeDoIdioma } from '@/domain/orcamento/item'
import { filaParaCustos, usePartesParaCustos } from '@/lib/custosDosJobs'
import { usePessoas } from '@/lib/equipe'
import { useCalendario } from '@/lib/feriados'
import { useCustosParaOFinanceiro } from '@/lib/financeiroDoJob'
import { useJobResumido } from '@/lib/jobs'
import { useCatalogoDeIdiomas } from '@/lib/listaOrcamentos'

export type CustosDaJanela =
  | { estado: 'carregando' }
  | { estado: 'erro' }
  | { estado: 'ok'; linhas: LinhaDeCusto[]; nomes: ReadonlyMap<string, string> }

/**
 * Os custos com fornecedores do job para a janela do financeiro (T-88 R8): uma linha por parte de executor externo
 * (concluída ou ainda em produção) e por serviço sem etapa (intérprete, apostilamento) depois do "Realizado".
 * Só coordenação e financeiro: quem chama só monta este componente para esses perfis (a RLS também nega).
 */
export function useCustosDoFinanceiro(jobId: string): CustosDaJanela {
  const job = useJobResumido(jobId, true)
  // As partes dos externos vêm da função do banco (financeiro não lê as etapas direto, T-125).
  const partes = usePartesParaCustos([jobId], !!job.data)
  const pessoas = usePessoas()
  const idiomas = useCatalogoDeIdiomas()
  const feriados = useCalendario()

  const fila = useMemo(() => {
    if (!job.data || !partes.data) return null
    return filaParaCustos(job.data, partes.data)
  }, [job.data, partes.data])
  const itens = useMemo(() => (job.data ? itensParaCusto(job.data.orcamento.itens) : []), [job.data])

  const fornecedores = useMemo(() => {
    const ids = new Set<string>()
    for (const e of fila?.etapas ?? [])
      for (const p of e.partes) if (p.executorExterno && p.executorId) ids.add(p.executorId)
    for (const i of itens)
      for (const d of i.destinos) {
        if (d.fornecedorId) ids.add(d.fornecedorId)
        for (const x of d.interpretes) if (x.pessoaId) ids.add(x.pessoaId)
      }
    return [...ids]
  }, [fila, itens])
  const lidos = useCustosParaOFinanceiro(jobId, fornecedores, fila !== null)

  const nomes = useMemo(() => new Map((pessoas.data ?? []).map((p) => [p.id, p.nome])), [pessoas.data])
  const resultado = useMemo((): LinhaDeCusto[] | null => {
    if (!fila || !job.data || !lidos.data || !idiomas.data || !feriados.calendario) return null
    const externos = new Set((pessoas.data ?? []).flatMap((p) => (p.tipo === 'EXT' ? [p.id] : [])))
    const catalogo = idiomas.data
    const trabalhos = trabalhosDoJob({
      fila,
      itens,
      regras: lidos.data.regras,
      gravados: lidos.data.gravados,
      adiantados: lidos.data.adiantados,
      hoje: hoje(),
      externos,
      nomes,
      quandoPagar: lidos.data.quandoPagar,
      aprovacoes: lidos.data.aprovacoes,
      prontoEm: job.data.job.pronto_em ? dataDeInstante(job.data.job.pronto_em) : null,
      idioma: (codigo) => nomeDoIdioma(catalogo, codigo),
    })
    return linhasDeCusto(trabalhos, feriados.calendario)
  }, [fila, job.data, lidos.data, idiomas.data, feriados.calendario, pessoas.data, itens, nomes])

  const falhou =
    [job, partes, pessoas, idiomas, lidos].some((c) => c.isError && c.data === undefined) || !!feriados.erro
  if (falhou || job.data === null) return { estado: 'erro' }
  if (resultado === null) return { estado: 'carregando' }
  return { estado: 'ok', linhas: resultado, nomes }
}
