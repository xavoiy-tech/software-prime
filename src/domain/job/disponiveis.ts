// Aviso "disponível para você" (T-80; docs/05 "Avanço das etapas", docs/14 §7; protótipo `dispList` l.1399-1401 e
// `avisaDisp` l.1402). Regras puras, sem banco e sem tela: o que está liberado em um job, o que ficou liberado
// depois de uma ação e o que mandar para o banco avisar.
//
// "Disponível" é o mesmo cálculo de "Meus serviços" (`filaDoExecutor`, com etapa atual, motivo de espera e
// finalização escondida do revisor): o aviso não tem regra própria de liberação.
//
// Quem recebe (só interno com acesso) é conferido pelo banco. Nenhum prazo nem valor entra na regra.

import { filaDoExecutor, type JobParaFila, type LinhaDaFila } from '../fila'

export interface ServicoDisponivel {
  /** Executor + etapa + documento (sem documento: número da parte). Não usa o id da parte. */
  chave: string
  executorId: string
  etapaId: string
  etapaCod: string
  parteId: string
  /** "02" (arquivo), "PC1" (parcial) ou nulo. */
  documento: string | null
}

export interface ItemParaRegistrar {
  parte_id: string
  documento: string | null
}

/**
 * Sem as marcas de início e pausa, a fila abre a etapa sem divisão em um item por arquivo também quando a parte já
 * foi começada, e o mesmo documento mantém a mesma chave. Serve só para a chave: quem libera é a fila real.
 */
function semInicio(job: JobParaFila): JobParaFila {
  return {
    ...job,
    etapas: job.etapas.map((e) => ({
      ...e,
      partes: e.partes.map((p) => ({ ...p, iniciada: false, pausada: false })),
    })),
  }
}

/**
 * O que está liberado agora, para cada executor do job, na ordem das etapas, das partes e dos documentos. Job em
 * stand by, cancelado ou liberado não tem nada. A entrada não é alterada.
 */
export function servicosDisponiveis(job: JobParaFila): ServicoDisponivel[] {
  const partes = new Map(job.etapas.flatMap((e) => e.partes.map((parte) => [parte.id, { parte, ordem: e.ordem }])))
  const executores = new Set(job.etapas.flatMap((e) => e.partes.flatMap((p) => p.executorId ?? [])))
  const base = semInicio(job)
  // Parte já começada que "Meus serviços" mostra como "Aguardando": nenhum documento dela é avisado.
  const aguardando = new Set(
    [...executores]
      .flatMap((id) => filaDoExecutor([job], id))
      .filter((l) => l.situacao === 'aguardando' && partes.get(l.parteId)?.parte.iniciada)
      .map((l) => l.parteId),
  )

  const posicao = (l: LinhaDaFila) => Number(l.posicaoDoArquivo ?? 0)
  const linhas = [...executores]
    .flatMap((id) => filaDoExecutor([base], id))
    .filter((l) => l.situacao !== 'aguardando' && !aguardando.has(l.parteId))
    .map((l) => ({ l, ...(partes.get(l.parteId) as NonNullable<ReturnType<typeof partes.get>>) }))
    .sort((a, b) => a.ordem - b.ordem || a.parte.numero - b.parte.numero || posicao(a.l) - posicao(b.l))

  return linhas.map(({ l, parte }) => {
    let documento: string | null = null
    if (parte.parcialNumero !== null) documento = `PC${parte.parcialNumero}`
    else if (l.linhaPorArquivo || parte.arquivoIds.length === 1) documento = l.posicaoDoArquivo
    return {
      chave: `${l.executorId}|${l.etapaId}|${documento ?? `parte ${parte.numero}`}`,
      executorId: l.executorId,
      etapaId: l.etapaId,
      etapaCod: l.etapaCod,
      parteId: l.parteId,
      documento,
    }
  })
}

/** O que está disponível depois da ação e não estava antes, sem o que é de quem fez a ação. */
export function novosDisponiveis(
  antes: readonly ServicoDisponivel[],
  depois: readonly ServicoDisponivel[],
  quemAgiu: string | null,
): ServicoDisponivel[] {
  const jaEstavam = new Set(antes.map((s) => s.chave))
  return depois.filter((s) => !jaEstavam.has(s.chave) && s.executorId !== quemAgiu)
}

/** O que vai para o banco, sem repetidos. Lista vazia = não há o que avisar. */
export function itensParaRegistrar(novos: readonly ServicoDisponivel[]): ItemParaRegistrar[] {
  const itens = new Map(
    novos.map((s) => [`${s.parteId}|${s.documento ?? ''}`, { parte_id: s.parteId, documento: s.documento }]),
  )
  return [...itens.values()]
}

/** Quantos itens o banco aceita por chamada (`registrar_disponiveis`). */
export const ITENS_POR_CHAMADA = 200

/**
 * Os itens em blocos de até 200, um bloco por chamada. Ordena por executor para o mesmo executor ficar junto: só
 * quem passa de um bloco para outro recebe mais de um aviso (job com mais de 200 documentos liberados de uma vez).
 * Lista vazia = nenhuma chamada.
 */
export function blocosParaRegistrar(
  novos: readonly ServicoDisponivel[],
  tamanho: number = ITENS_POR_CHAMADA,
): ItemParaRegistrar[][] {
  const porExecutor = novos
    .map((s, i) => ({ s, i }))
    .sort((a, b) => (a.s.executorId < b.s.executorId ? -1 : a.s.executorId > b.s.executorId ? 1 : a.i - b.i))
    .map(({ s }) => s)
  const itens = itensParaRegistrar(porExecutor)
  const blocos: ItemParaRegistrar[][] = []
  for (let i = 0; i < itens.length; i += tamanho) blocos.push(itens.slice(i, i + tamanho))
  return blocos
}
