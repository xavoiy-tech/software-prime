// "Cliente aprovou" na janela do job (T-169, parte C; resposta 30 da Fernanda, rodada 5). Funções puras, sem tela e sem
// banco. No tradutor "mediante aprovação" o pagamento só vence depois que o consultor (coordenação ou comercial) marca
// que o cliente aprovou o trabalho dele; vence do dia da marcação (`dataBaseDoPagamento`, pagamentoFornecedor.ts). A
// marcação vale por parte (cada parte concluída de tradutor de fora é a unidade do custo). O banco confere tudo de novo
// (`marcar_aprovacao_pagamento`); aqui só se decide o que a janela mostra.

import type { DataISO } from './diasUteis'
import type { Perfil } from './equipe'
import { aprovadoEmDaParte, type ModoPagamento } from './pagamentoFornecedor'

/** A parte do job como a janela a conhece (um subconjunto de `ParteDaFila` e da etapa dela). */
export interface ParteParaAprovacao {
  parteId: string
  executorId: string | null
  /** Executor externo (tradutor de fora). Interno nunca tem pagamento por aprovação do cliente. */
  executorExterno: boolean
  etapaCod: string
  etapaRemovida: boolean
  /** Instante da conclusão; nulo = ainda não concluída. */
  concluidaEm: string | null
}

/** O que o consultor marcou, como o banco guarda. */
export interface MarcacaoDaAprovacao {
  /** Instante da marcação. */
  aprovadaEm: string
  aprovadaPor: string | null
}

export type EstadoDaAprovacao = 'aguardando' | 'aprovada'

export interface LinhaDaAprovacao {
  parteId: string
  fornecedorId: string
  /** Nome do tradutor. */
  fornecedorNome: string
  /** "TRD · Fulano de Tal". */
  rotulo: string
  estado: EstadoDaAprovacao
  /** Dia (de São Paulo) da marcação; nulo enquanto aguarda. */
  aprovadaEm: DataISO | null
  /** Nome de quem marcou. */
  aprovadaPor: string | null
  /** Falso quando já se sabe que o pagamento foi feito: aí só estornando o pagamento. */
  podeDesfazer: boolean
}

/**
 * As partes do job que dependem da aprovação do cliente: concluídas, de tradutor de fora, com a forma "mediante
 * aprovação" no cadastro e em etapa que continua no job. Job cancelado não tem aprovação a esperar (as partes já
 * iniciadas contam da data do cancelamento, T-177). Marcação anterior à conclusão não vale: a parte volta a aguardar.
 * `pagas` = partes cujo pagamento está em vigor (só a coordenação sabe: o comercial não lê pagamentos e o banco recusa
 * desfazer o que já foi pago).
 */
export function linhasDaAprovacao({
  partes,
  modoDoFornecedor,
  marcacoes,
  pagas,
  nomeDe,
  jobCancelado,
}: {
  partes: readonly ParteParaAprovacao[]
  modoDoFornecedor: ReadonlyMap<string, ModoPagamento>
  marcacoes: ReadonlyMap<string, MarcacaoDaAprovacao>
  pagas: ReadonlySet<string>
  nomeDe: (pessoaId: string) => string
  jobCancelado: boolean
}): LinhaDaAprovacao[] {
  if (jobCancelado) return []
  return partes.flatMap((p): LinhaDaAprovacao[] => {
    if (p.etapaRemovida || p.concluidaEm === null || !p.executorExterno || p.executorId === null) return []
    if (modoDoFornecedor.get(p.executorId) !== 'aprovacao') return []
    const marcacao = marcacoes.get(p.parteId)
    const aprovadaEm = aprovadoEmDaParte({
      marcadaEm: marcacao?.aprovadaEm ?? null,
      concluidaEm: p.concluidaEm,
      jobCancelado: false,
    })
    return [
      {
        parteId: p.parteId,
        fornecedorId: p.executorId,
        fornecedorNome: nomeDe(p.executorId),
        rotulo: `${p.etapaCod} · ${nomeDe(p.executorId)}`,
        estado: aprovadaEm === null ? 'aguardando' : 'aprovada',
        aprovadaEm,
        aprovadaPor: aprovadaEm === null ? null : (marcacao?.aprovadaPor ?? null),
        podeDesfazer: aprovadaEm !== null && !pagas.has(p.parteId),
      },
    ]
  })
}

/** As partes que ainda aguardam: o botão "Cliente aprovou em todas" as marca de uma vez. */
export function partesAguardando(linhas: readonly LinhaDaAprovacao[]): string[] {
  return linhas.filter((l) => l.estado === 'aguardando').map((l) => l.parteId)
}

/** Coordenação e comercial marcam; o financeiro só vê (o banco confere de novo). */
export function podeMarcarAprovacao(perfil: Perfil | null): boolean {
  return perfil === 'coordenacao' || perfil === 'comercial'
}

/** Coordenação, comercial e financeiro veem o estado; o executor não vê nada disto (a RLS também nega a leitura). */
export function veAprovacaoDoPagamento(perfil: Perfil | null): boolean {
  return perfil === 'coordenacao' || perfil === 'comercial' || perfil === 'financeiro'
}

/** "Aprovado em 17/12/2026 por Fulano" (a data vem formatada por quem chama). */
export function textoDaAprovacao(dataFormatada: string, por: string | null): string {
  return por ? `Aprovado em ${dataFormatada} por ${por}` : `Aprovado em ${dataFormatada}`
}

/** A pergunta antes de marcar (um tradutor ou vários). */
export function perguntaDaAprovacao(linhas: readonly Pick<LinhaDaAprovacao, 'fornecedorNome'>[]): string {
  const nomes = [...new Set(linhas.map((l) => l.fornecedorNome))]
  const quem = linhas.length === 1 ? `o trabalho de ${nomes[0]}` : `o trabalho de ${nomes.join(', ')}`
  return `Marcar que o cliente aprovou ${quem}? O pagamento vence a partir de hoje.`
}
