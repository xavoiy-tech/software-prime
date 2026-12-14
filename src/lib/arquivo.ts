import { useQuery } from '@tanstack/react-query'
import type { EntradaJobDoArquivo } from '@/domain/arquivo'
import { baixaEmVigor, type LinhaBaixaSemNota } from '@/domain/baixaSemNota'
import type { DataISO } from '@/domain/diasUteis'
import { deNumericBanco, moedaDoBanco } from '@/domain/dinheiro'
import { pagamentosDoJob } from '@/domain/financeiro-leitura'
import { deLinhas, itemDoDominio, type LinhaOrcamento } from '@/domain/orcamento/gravacao'
import { type BaseVencimento, baseDoVencimento } from '@/domain/parcelas'
import { type FinanceiroDoJob, lerFinanceiroDosJobs, notasEmVigor } from './financeiro'
import type { OrcamentoDaConsulta } from './listaOrcamentos'
import { SELECAO_ARVORE } from './orcamentos'
import { supabase } from './supabase'

// Leituras da aba Arquivo (T-100). Só leitura, em páginas; a permissão é a RLS. Não lê etapas nem executores (R15)
// e nenhuma regra fica aqui: elas estão em src/domain/arquivo.ts.

const PAGINA_DE_ORCAMENTOS = 300
const PAGINA_DE_JOBS = 100

/**
 * Orçamentos arquivados, inteiros, a partir de `desde` (arquivados nesse dia em diante; nulo = todo o histórico, T-151).
 * Sob a chave `orcamentos`: arquivar ou reabrir em qualquer tela relê.
 */
export function useOrcamentosArquivados(desde: DataISO | null) {
  return useQuery({
    queryKey: ['orcamentos', 'arquivados', desde ?? 'tudo'],
    queryFn: async (): Promise<OrcamentoDaConsulta[]> => {
      const todos: LinhaOrcamento[] = []
      for (let de = 0; ; de += PAGINA_DE_ORCAMENTOS) {
        const base = supabase.from('orcamentos').select(SELECAO_ARVORE).not('arquivado_em', 'is', null)
        const { data, error } = await (desde ? base.gte('arquivado_em', desde) : base)
          .order('id')
          .range(de, de + PAGINA_DE_ORCAMENTOS - 1)
        if (error) throw error
        todos.push(...(data as unknown as LinhaOrcamento[]))
        if (data.length < PAGINA_DE_ORCAMENTOS) break
      }
      return todos.map((l) => ({
        orcamento: deLinhas(l),
        totaisPorOpcao: [...(l.orcamento_opcoes ?? [])]
          .sort((a, b) => a.numero - b.numero)
          .map((o) => deNumericBanco(o.total_sistema, 2)),
      }))
    },
  })
}

// Valor, moeda, condição, documento fiscal e tipo do cliente vêm da cópia congelada na aprovação. A base do vencimento
// é a do job e, sem ela, a marca atual do cadastro do cliente (P-02). As baixas sem nota (T-168) vêm embutidas.
const SELECAO_JOB =
  'id, numero, job_original_id, opcao_id, aprovado_em, prazo, prazo_cliente, liberado_em, cancelado_em, aprovacao_desfeita_em, ' +
  'vencimento_base, ' +
  'valor:orcamento_aprovado->>valor, moeda:orcamento_aprovado->>moeda, ' +
  'condicao_pagamento:orcamento_aprovado->orcamento->>condicao_pagamento, ' +
  'condicao_dias:orcamento_aprovado->orcamento->>condicao_dias, ' +
  'documento_fiscal:orcamento_aprovado->orcamento->>documento_fiscal, ' +
  'cliente_tipo:orcamento_aprovado->cliente->>tipo, standby_periodos(id), baixas_sem_nota(estornado_em), ' +
  `orcamentos!jobs_orcamento_id_fkey(${SELECAO_ARVORE}, clientes(vencimento_base))`

interface LinhaDoJob {
  id: string
  numero: number | null
  job_original_id: string | null
  opcao_id: string | null
  aprovado_em: string
  prazo: string | null
  prazo_cliente: string | null
  liberado_em: string | null
  cancelado_em: string | null
  aprovacao_desfeita_em: string | null
  vencimento_base: BaseVencimento | null
  valor: string | null
  moeda: string | null
  condicao_pagamento: string | null
  condicao_dias: string | null
  documento_fiscal: string | null
  cliente_tipo: string | null
  standby_periodos: { id: string }[]
  baixas_sem_nota: LinhaBaixaSemNota[]
  orcamentos: LinhaOrcamento & { clientes: { vencimento_base: BaseVencimento } | null }
}

/** Sem o nome do cliente, que a tela busca no cadastro. */
export type JobLidoDoArquivo = Omit<EntradaJobDoArquivo, 'clienteNome'> & {
  clienteId: string | null
  /** Trabalho sem cobrança (T-120): o job de onde ele parte; nulo no job comum. */
  jobOriginalId: string | null
}

function converter(l: LinhaDoJob, financeiro: FinanceiroDoJob): JobLidoDoArquivo {
  // Só os itens da opção aprovada: o job não mistura as opções que o cliente não escolheu.
  const aprovadas = (l.orcamentos.orcamento_opcoes ?? []).filter((o) => o.id === l.opcao_id)
  const orc = deLinhas({ ...l.orcamentos, com_opcoes: false, orcamento_opcoes: aprovadas })
  return {
    id: l.id,
    numero: l.numero,
    jobOriginalId: l.job_original_id,
    orcamentoNumero: orc.numero,
    numeroLegado: orc.numeroLegado,
    clienteId: orc.clienteId,
    itens: orc.itens.map(itemDoDominio),
    aprovadoEm: l.aprovado_em,
    liberadoEm: l.liberado_em,
    canceladoEm: l.cancelado_em,
    aprovacaoDesfeitaEm: l.aprovacao_desfeita_em,
    prazo: l.prazo,
    prazoCliente: l.prazo_cliente,
    valor: deNumericBanco(l.valor, 2),
    moeda: moedaDoBanco(l.moeda ?? orc.moeda),
    condicaoCodigo: l.condicao_pagamento,
    condicaoDias: l.condicao_dias === null ? null : Number(l.condicao_dias),
    documentoFiscal: l.documento_fiscal === 'sem' || l.documento_fiscal === 'invoice' ? l.documento_fiscal : 'nf',
    clientePessoaFisica: l.cliente_tipo === 'pf',
    houveStandBy: l.standby_periodos.length > 0,
    // Recebimentos em vigor do job (não da nota) e a nota em vigor (T-87 R9).
    recebimentos: pagamentosDoJob(financeiro.recebimentos),
    nota: financeiro.nota ? { vencimento: financeiro.nota.vencimento as DataISO | null } : null,
    notas: notasEmVigor(financeiro),
    parcelas: financeiro.parcelas,
    baseVencimento: baseDoVencimento(l.vencimento_base, l.orcamentos.clientes?.vencimento_base ?? null),
    baixaSemNota: baixaEmVigor(l.baixas_sem_nota),
  }
}

/**
 * Jobs liberados com a aprovação em vigor, a partir de `desde` (liberados nesse dia em diante; nulo = todo o histórico,
 * T-151); quais são do Arquivo, o domínio decide.
 */
export function useJobsLiberados(desde: DataISO | null) {
  return useQuery({
    queryKey: ['jobs', 'arquivo', desde ?? 'tudo'],
    queryFn: async (): Promise<JobLidoDoArquivo[]> => {
      const todos: LinhaDoJob[] = []
      for (let de = 0; ; de += PAGINA_DE_JOBS) {
        const base = supabase
          .from('jobs')
          .select(SELECAO_JOB)
          .not('liberado_em', 'is', null)
          .is('aprovacao_desfeita_em', null)
        const { data, error } = await (desde ? base.gte('liberado_em', desde) : base)
          .order('id')
          .range(de, de + PAGINA_DE_JOBS - 1)
        if (error) throw error
        todos.push(...(data as unknown as LinhaDoJob[]))
        if (data.length < PAGINA_DE_JOBS) break
      }
      const financeiro = await lerFinanceiroDosJobs(todos.map((l) => l.id))
      return todos.map((l) => converter(l, financeiro.get(l.id) as FinanceiroDoJob))
    },
  })
}
