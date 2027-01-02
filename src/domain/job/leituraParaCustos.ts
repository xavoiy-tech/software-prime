/**
 * Leitura do job só com o que o custo do fornecedor precisa (T-125, parte A; docs/03 linhas 8, 9 e 26).
 *
 * Depois do corte (parte D), o financeiro deixa de ler `job_etapas` e `job_etapa_partes`. Contas a pagar e a janela
 * "Financeiro do job" passam a ler as partes dos executores **externos** pela função de banco
 * `partes_externas_dos_jobs` (parte B) e a montar o job pela forma que `custosDoJob`, `trabalhosDoJob` e
 * `montarContasAPagar` já esperam (`JobParaFila`). Este arquivo faz essa montagem; nenhuma regra de custo nasce aqui:
 * ele só reconstrói a entrada, e o teste garante que o custo sai idêntico ao de hoje.
 *
 * O que a função de banco precisa devolver (inventário da A1, conferido por teste que espia os campos lidos):
 * - por parte de executor externo: parte, etapa, código da etapa, item, destino, ordem, se a etapa foi removida,
 *   origem (correção, rodada) e rodada da etapa, número da parte, executor, conclusão, prazo, palavras previstas e
 *   contadas, parcial e arquivos da parte (a hora do prazo, que o custo não lê, fica de fora). Nada de andamento (iniciada, pausada, prioridade, fila), de quem concluiu,
 *   de eventos nem de palavras por arquivo (o custo não lê).
 * - o custo depende também de partes de quem não é externo, sem identificá-las: quantas partes a etapa tem
 *   (`partesNaEtapa`, para o "parte N" e para saber se a etapa é dividida) e quantas partes tem o conjunto da cotação
 *   (`partesNoGrupoDaCotacao`: mesma sigla, item e destino, fora correção e rodada acima da primeira; a cotação é do
 *   destino inteiro e qualquer outra parte, de interno ou de outro externo, a divide).
 * - quais destinos têm etapa viva (`destinosComEtapas`): destino com etapa, ainda que toda de executor interno, não gera
 *   linha de "serviço sem etapa" (interpretação e apostilamento só aparecem sem etapa).
 * - parte já paga continua com o valor pago mesmo que o executor tenha passado a ser interno: a função precisa devolvê-la
 *   também (`executorExterno: false`). Ponto aberto para a parte B: com qual identificação do fornecedor.
 *
 * As partes que o banco não entrega voltam como partes "ocultas" sem executor: não têm custo e não aparecem em lugar
 * nenhum, mas entram nas contagens acima. O `JobParaFila` devolvido NÃO serve para a fila nem para a lista de jobs
 * (faltam etapas e executores internos): só para o custo.
 */

import type { JobParaFila } from '../fila'
import {
  type EntradaLeituraJob,
  type ItemDoJob,
  jobParaFila,
  type LinhaEtapa,
  type LinhaJob,
  type LinhaParcialLida,
  type LinhaParte,
  type LinhaParteArquivo,
  type LinhaTipoEtapa,
  type OrigemEtapa,
} from './leitura'

/** Uma parte, como a função `partes_externas_dos_jobs` a devolve. */
export interface ParteExternaLida {
  parteId: string
  jobId: string
  etapaId: string
  /** `job_etapas.etapa_cod`. */
  etapaCod: string
  itemId: string | null
  destinoId: string | null
  etapaOrdem: number
  /** Etapa removida ou desfeita: o custo a ignora. */
  etapaRemovida: boolean
  etapaOrigem: OrigemEtapa
  etapaRodada: number
  /** `job_etapa_partes.numero`. */
  numero: number
  /** Total de partes da etapa, de qualquer executor. */
  partesNaEtapa: number
  /** Total de partes do conjunto da cotação (etapa viva, não correção, rodada 1, mesma sigla, item e destino). */
  partesNoGrupoDaCotacao: number
  executorId: string | null
  /** `pessoas.tipo = 'EXT'`. Falso só na parte já paga cujo executor passou a ser interno. */
  executorExterno: boolean
  /** Instante ISO. */
  concluidaEm: string | null
  /** 'AAAA-MM-DD'. */
  prazo: string | null
  palavras: number | null
  palavrasContadas: number | null
  parcialId: string | null
  /** `parte_arquivos.arquivo_id` da parte. */
  arquivoIds: readonly string[]
  /** Resumo do que faz o valor da parte (T-198): volta ao pagar, para o banco recusar se mudou. */
  versao: string
}

export interface EntradaLeituraParaCustos {
  job: LinhaJob
  /** Itens do orçamento aprovado (arquivos, páginas e palavras), como a leitura de hoje os traz. */
  itens: readonly ItemDoJob[]
  /** `job_parciais` do job (estrutura do job: comercial e financeiro leem). */
  parciais: readonly LinhaParcialLida[]
  partes: readonly ParteExternaLida[]
  /** Destinos que têm alguma etapa viva (de qualquer executor). */
  destinosComEtapas: readonly string[]
  emStandBy?: boolean
  motivoStandBy?: string | null
}

const SIGLA_OCULTA = 'OCULTA'
const ITEM_OCULTO = '__item_oculto__'
const ORDEM_DAS_OCULTAS = 1_000_000_000

/** Etapa que divide a cotação do destino: viva, não correção e na primeira rodada (a regra de `custosDoJob`). */
const dividiaACotacao = (l: Pick<ParteExternaLida, 'etapaRemovida' | 'etapaOrigem' | 'etapaRodada'>) =>
  !l.etapaRemovida && l.etapaOrigem !== 'correcao' && l.etapaRodada <= 1

const chaveDoGrupo = (l: Pick<ParteExternaLida, 'etapaCod' | 'itemId' | 'destinoId'>) =>
  JSON.stringify([l.etapaCod, l.itemId, l.destinoId])

/** Os números de parte que ainda não existem na etapa, em ordem. */
function numerosLivres(usados: ReadonlySet<number>, quantos: number): number[] {
  const livres: number[] = []
  for (let n = 1; livres.length < quantos; n++) if (!usados.has(n)) livres.push(n)
  return livres
}

/**
 * Monta o job no formato da fila só com as partes de externos e as partes ocultas que as contagens pedem. Lança o mesmo
 * erro de `jobParaFila` para job com aprovação desfeita.
 */
export function leituraParaCustos(e: EntradaLeituraParaCustos): JobParaFila {
  const linhas = e.partes.filter((l) => l.jobId === e.job.id)

  // Etapas na ordem em que aparecem (a função devolve por etapa e número).
  const etapasPorId = new Map<string, ParteExternaLida>()
  for (const l of linhas) if (!etapasPorId.has(l.etapaId)) etapasPorId.set(l.etapaId, l)

  const etapas: LinhaEtapa[] = []
  const partes: LinhaParte[] = []
  const parteArquivos: LinhaParteArquivo[] = []
  const tipoDoExecutor = new Map<string, 'INT' | 'EXT'>()

  const novaEtapa = (
    id: string,
    base: Pick<ParteExternaLida, 'etapaCod' | 'itemId' | 'destinoId' | 'etapaOrdem' | 'etapaOrigem' | 'etapaRodada'>,
    removida: boolean,
  ) =>
    etapas.push({
      id,
      job_id: e.job.id,
      item_id: base.itemId,
      destino_id: base.destinoId,
      etapa_cod: base.etapaCod,
      cadeia: 1,
      ordem: base.etapaOrdem,
      revisao_paralela: false,
      revisor_finaliza: false,
      rodada: base.etapaRodada,
      origem: base.etapaOrigem,
      removida_em: removida ? 'removida' : null,
      desfeita_em: null,
    })

  const parteOculta = (id: string, etapaId: string, numero: number): LinhaParte => ({
    id,
    etapa_id: etapaId,
    numero,
    parcial_id: null,
    executor_id: null,
    prazo: null,
    prazo_hora: null,
    palavras: null,
    palavras_contadas: null,
    priorizada_em: null,
    iniciada_em: null,
    pausada: false,
    concluida_em: null,
  })

  // 1. As etapas e partes que o banco entregou, mais as partes ocultas que completam cada etapa.
  for (const [etapaId, base] of etapasPorId) {
    novaEtapa(etapaId, base, base.etapaRemovida)
    const dela = linhas.filter((l) => l.etapaId === etapaId)
    for (const l of dela) {
      partes.push({
        id: l.parteId,
        etapa_id: etapaId,
        numero: l.numero,
        parcial_id: l.parcialId,
        executor_id: l.executorId,
        prazo: l.prazo,
        prazo_hora: null,
        palavras: l.palavras,
        palavras_contadas: l.palavrasContadas,
        priorizada_em: null,
        iniciada_em: null,
        pausada: false,
        concluida_em: l.concluidaEm,
      })
      for (const arquivoId of l.arquivoIds) parteArquivos.push({ parte_id: l.parteId, arquivo_id: arquivoId })
      if (l.executorId !== null) tipoDoExecutor.set(l.executorId, l.executorExterno ? 'EXT' : 'INT')
    }
    const faltam = base.partesNaEtapa - dela.length
    const livres = numerosLivres(new Set(dela.map((l) => l.numero)), Math.max(0, faltam))
    for (const n of livres) partes.push(parteOculta(`${etapaId}:oculta:${n}`, etapaId, n))
  }

  // 2. O conjunto da cotação: partes de etapas que o banco não entregou (todas de executor interno) também a dividem.
  const grupos = new Map<string, ParteExternaLida[]>()
  for (const l of linhas) {
    if (!dividiaACotacao(l)) continue
    grupos.set(chaveDoGrupo(l), [...(grupos.get(chaveDoGrupo(l)) ?? []), l])
  }
  for (const [chave, doGrupo] of grupos) {
    const total = Math.max(...doGrupo.map((l) => l.partesNoGrupoDaCotacao))
    const porEtapa = new Map(doGrupo.map((l) => [l.etapaId, l.partesNaEtapa]))
    const entregues = [...porEtapa.values()].reduce((s, n) => s + n, 0)
    const faltam = total - entregues
    if (faltam <= 0) continue
    const base = doGrupo[0]
    const id = `oculta:grupo:${chave}`
    novaEtapa(id, { ...base, etapaOrdem: ORDEM_DAS_OCULTAS, etapaOrigem: 'gerada', etapaRodada: 1 }, false)
    for (const n of numerosLivres(new Set(), faltam)) partes.push(parteOculta(`${id}:${n}`, id, n))
  }

  // 3. Destino com etapa só de executor interno: sem ela, o custo trataria o destino como "serviço sem etapa".
  const comEtapa = new Set(etapas.filter((x) => x.removida_em === null && x.destino_id).map((x) => x.destino_id))
  for (const destinoId of e.destinosComEtapas) {
    if (comEtapa.has(destinoId)) continue
    const id = `oculta:destino:${destinoId}`
    novaEtapa(
      id,
      {
        etapaCod: SIGLA_OCULTA,
        itemId: ITEM_OCULTO,
        destinoId,
        etapaOrdem: ORDEM_DAS_OCULTAS,
        etapaOrigem: 'gerada',
        etapaRodada: 1,
      },
      false,
    )
    partes.push(parteOculta(`${id}:1`, id, 1))
    comEtapa.add(destinoId)
  }

  const tiposEtapa: LinhaTipoEtapa[] = [...new Set(etapas.map((x) => x.etapa_cod))].map((codigo) => ({
    codigo,
    conta_como_tarefa: false,
    mostra_imagens: false,
    replica_parcial: false,
  }))

  const entrada: EntradaLeituraJob = {
    job: e.job,
    etapas,
    partes,
    parteArquivos,
    parciais: e.parciais,
    tiposEtapa,
    itens: e.itens,
    tipoDoExecutor,
    emStandBy: e.emStandBy,
    motivoStandBy: e.motivoStandBy,
  }
  return jobParaFila(entrada)
}
