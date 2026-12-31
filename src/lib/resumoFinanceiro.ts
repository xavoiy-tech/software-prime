import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useMemo } from 'react'
import { baixaEmVigor, type LinhaBaixaSemNota } from '@/domain/baixaSemNota'
import type { MesISO } from '@/domain/calendario'
import { type Centavos, deNumericBanco, type Moeda, moedaDoBanco, paraNumericBanco } from '@/domain/dinheiro'
import type { LinhaOrcamento } from '@/domain/orcamento/gravacao'
import { deLinhas, paraValidar } from '@/domain/orcamento/gravacao'
import { totalDaLinha, valoresDaLista, valoresParaStatus } from '@/domain/orcamento/lista'
import { statusDoOrcamento } from '@/domain/orcamento/status'
import type { JobDoAnoParaResumo, OrcamentoParaResumo } from '@/domain/resumoFinanceiro'
import { ehTempoEsgotado, MENSAGEM_TEMPO_ESGOTADO } from '@/domain/tempoMaximo'
import { ehBloqueioDoVerComo, MENSAGEM_VER_COMO } from '@/domain/verComo'
import { useClientes } from './clientes'
import { useCatalogoDeIdiomas, useJobsDosOrcamentos, useParametrosDaLista } from './listaOrcamentos'
import { SELECAO_ARVORE } from './orcamentos'
import { supabase } from './supabase'

// Leitura e gravação do "Resumo e projeção" da aba Financeiro (T-90, parte B). Só coordenação e financeiro (a RLS de
// `metas_mensais` nega o resto; a tela só liga estas consultas para esses perfis). Nenhuma regra aqui: as contas estão em
// src/domain/resumoFinanceiro.ts. Tudo em reais (T-140).
//
// A meta do mês é gravada direto por *upsert* (T-83 D1): coordenação e financeiro gravam, sem função no banco.
//
// A margem de cada job precisa dos custos com fornecedores, que vêm da leitura em lote das contas a pagar (T-89 C). Esta
// parte entrega os jobs sem a margem (`JobDoAnoParaResumo`); a tela, que tem os custos, chama `jobsParaOResumo` (domínio).

const TAMANHO_PAGINA = 300
// Sem uso fora daqui, de propósito: as consultas ficam sob `['orcamentos', …]` e `['jobs', …]`, e é qualquer gravação em
// `jobs` ou `orcamentos` (aprovar, cancelar, desfazer, salvar) que as relê. `['financeiro', 'resumo']` não é prefixo de
// nenhuma delas: não use esta constante para invalidar.
const CHAVE_DO_RESUMO = ['financeiro', 'resumo'] as const
const CHAVE_DAS_METAS = ['financeiro', 'metas'] as const

// ---------------------------------------------------------------------------
// Meta do mês

/** Dia 1 do mês, como `metas_mensais.mes` (date com `check (extract(day from mes) = 1)`). */
export const diaDaMeta = (mes: MesISO) => `${mes}-01`

/** A meta gravada para o mês, em centavos; nulo = nunca informada (o campo abre vazio). */
export function useMetaDoMes(mes: MesISO, habilitado = true) {
  return useQuery({
    enabled: habilitado,
    queryKey: [...CHAVE_DAS_METAS, mes],
    queryFn: async (): Promise<Centavos | null> => {
      const { data, error } = await supabase
        .from('metas_mensais')
        .select('valor')
        .eq('mes', diaDaMeta(mes))
        .maybeSingle()
      if (error) throw error
      return data ? deNumericBanco(data.valor, 2) : null
    },
  })
}

/** Mensagem para a tela quando a meta não grava. */
export function mensagemDeErroDaMeta(erro: unknown): string {
  if (ehBloqueioDoVerComo(erro)) return MENSAGEM_VER_COMO
  if (ehTempoEsgotado(erro)) return MENSAGEM_TEMPO_ESGOTADO
  const e = erro as { code?: string } | null
  if (e?.code === '42501') return 'Só a coordenação e o financeiro podem informar a meta.'
  return 'Não foi possível salvar a meta. Tente de novo.'
}

/**
 * Grava a meta do mês (*upsert* por mês; `metaParaGravar` já devolve 0 para o campo apagado, porque a tabela não aceita
 * nulo e nenhuma linha é apagada). O banco confere o perfil (RLS) e audita.
 */
export function useSalvarMeta() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ mes, centavos }: { mes: MesISO; centavos: Centavos }) => {
      const { error } = await supabase
        .from('metas_mensais')
        .upsert({ mes: diaDaMeta(mes), valor: Number(paraNumericBanco(centavos, 2)) }, { onConflict: 'mes' })
      if (error) throw error
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: CHAVE_DAS_METAS }),
  })
}

// ---------------------------------------------------------------------------
// Orçamentos e jobs do ano

/** Os instantes do ano em São Paulo (UTC−3, sem horário de verão), para filtrar colunas `timestamptz`. */
function limitesDoAno(ano: number) {
  return {
    inicio: `${ano}-01-01`,
    fim: `${ano + 1}-01-01`,
    inicioInstante: `${ano}-01-01T03:00:00Z`,
    fimInstante: `${ano + 1}-01-01T03:00:00Z`,
  }
}

/**
 * Orçamentos do ano, também os arquivados (T-90 D2): pelo dia em que foram recebidos e, na falta, o de criação (a mesma
 * regra de `orcamentosContados`, que o domínio aplica de novo). Inteiros: o status vem de `statusDoOrcamento`.
 */
function useOrcamentosDoAno(ano: number, habilitado: boolean) {
  return useQuery({
    enabled: habilitado,
    queryKey: ['orcamentos', ...CHAVE_DO_RESUMO, ano],
    queryFn: async (): Promise<{ linha: LinhaOrcamento; criadoEm: string }[]> => {
      const { inicio, fim, inicioInstante, fimInstante } = limitesDoAno(ano)
      const todos: { linha: LinhaOrcamento; criadoEm: string }[] = []
      for (let de = 0; ; de += TAMANHO_PAGINA) {
        const { data, error } = await supabase
          .from('orcamentos')
          .select(SELECAO_ARVORE)
          .or(
            `and(recebido_em.gte.${inicio},recebido_em.lt.${fim}),` +
              `and(recebido_em.is.null,criado_em.gte.${inicioInstante},criado_em.lt.${fimInstante})`,
          )
          .order('id')
          .range(de, de + TAMANHO_PAGINA - 1)
        if (error) throw error
        for (const l of data as unknown as (LinhaOrcamento & { criado_em: string })[]) {
          todos.push({ linha: l, criadoEm: l.criado_em })
        }
        if (data.length < TAMANHO_PAGINA) break
      }
      return todos
    },
  })
}

export interface LinhaDoJobDoAno {
  id: string
  aprovado_em: string
  aprovacao_desfeita_em: string | null
  cancelado_em: string | null
  /** `orcamento_aprovado->orcamento->>documento_fiscal` (invoice não tem imposto; T-168). */
  documento_fiscal: string | null
  /** `baixas_sem_nota` do job (T-168): com a em vigor, o job não tem imposto. */
  baixas_sem_nota: LinhaBaixaSemNota[]
  opcao_id: string | null
  valor: string | null
  moeda: string | null
  orcamentos: {
    moeda: string
    total_manual: string | number | null
    orcamento_opcoes: { id: string; total_sistema: string | number | null }[]
  }
}

const SELECAO_DO_JOB_DO_ANO =
  'id, aprovado_em, aprovacao_desfeita_em, cancelado_em, opcao_id, ' +
  'valor:orcamento_aprovado->>valor, moeda:orcamento_aprovado->>moeda, ' +
  'documento_fiscal:orcamento_aprovado->orcamento->>documento_fiscal, baixas_sem_nota(estornado_em), ' +
  'orcamentos!jobs_orcamento_id_fkey(moeda, total_manual, orcamento_opcoes(id, total_sistema))'

/**
 * Valor do job: o da cópia congelada na aprovação. O job importado não tem cópia: vale o total gravado da opção aprovada
 * (ou o total digitado, num orçamento sem opções). Sem nenhum dos dois, zero.
 */
function valorDoJob(l: LinhaDoJobDoAno): Centavos {
  const congelado = deNumericBanco(l.valor, 2)
  if (congelado !== null) return congelado
  const o = l.orcamentos
  const digitado = o.orcamento_opcoes.length <= 1 ? deNumericBanco(o.total_manual, 2) : null
  const daOpcao = o.orcamento_opcoes.find((x) => x.id === l.opcao_id)
  return digitado ?? deNumericBanco(daOpcao?.total_sistema ?? null, 2) ?? 0
}

export function jobDoAnoDe(l: LinhaDoJobDoAno): JobDoAnoParaResumo {
  const moeda: Moeda = moedaDoBanco(l.moeda ?? l.orcamentos.moeda)
  return {
    id: l.id,
    moeda,
    valor: valorDoJob(l),
    documentoFiscal: l.documento_fiscal === 'sem' || l.documento_fiscal === 'invoice' ? l.documento_fiscal : 'nf',
    baixaSemNota: baixaEmVigor(l.baixas_sem_nota),
    aprovadoEm: l.aprovado_em,
    aprovacaoDesfeita: l.aprovacao_desfeita_em !== null,
    cancelado: l.cancelado_em !== null,
  }
}

/** Jobs aprovados no ano (o dia da aprovação em São Paulo), sem a margem. Os desfeitos e cancelados vêm marcados. */
function useJobsDoAno(ano: number, habilitado: boolean) {
  return useQuery({
    enabled: habilitado,
    queryKey: ['jobs', ...CHAVE_DO_RESUMO, ano],
    queryFn: async (): Promise<JobDoAnoParaResumo[]> => {
      const { inicioInstante, fimInstante } = limitesDoAno(ano)
      const jobs: JobDoAnoParaResumo[] = []
      for (let de = 0; ; de += TAMANHO_PAGINA) {
        const { data, error } = await supabase
          .from('jobs')
          .select(SELECAO_DO_JOB_DO_ANO)
          .gte('aprovado_em', inicioInstante)
          .lt('aprovado_em', fimInstante)
          .order('id')
          .range(de, de + TAMANHO_PAGINA - 1)
        if (error) throw error
        for (const l of data as unknown as LinhaDoJobDoAno[]) jobs.push(jobDoAnoDe(l))
        if (data.length < TAMANHO_PAGINA) break
      }
      return jobs
    },
  })
}

export interface ResumoDoAnoLido {
  orcamentos: OrcamentoParaResumo[]
  /** Sem a margem: `jobsParaOResumo` (domínio) a junta com os custos. */
  jobs: JobDoAnoParaResumo[]
}

/**
 * O que o resumo lê do ano: orçamentos (total, status, dia, cancelamento do job) e jobs aprovados. O orçamento interno do
 * trabalho sem cobrança (T-120) não é orçamento de cliente: fica fora do "orçado" (o job dele continua contando).
 */
export function useResumoDoAno(ano: number, habilitado = true) {
  const orcamentos = useOrcamentosDoAno(ano, habilitado)
  const jobs = useJobsDoAno(ano, habilitado)
  const clientes = useClientes()
  const idiomas = useCatalogoDeIdiomas()
  const parametros = useParametrosDaLista()
  const jobsDosOrcamentos = useJobsDosOrcamentos()

  const dados = useMemo((): ResumoDoAnoLido | null => {
    if (
      !orcamentos.data ||
      !jobs.data ||
      !clientes.data ||
      !idiomas.data ||
      !parametros.data ||
      !jobsDosOrcamentos.data
    )
      return null
    const cliente = new Map(clientes.data.map((c) => [c.id, c]))
    const lidos: OrcamentoParaResumo[] = []
    for (const { linha, criadoEm } of orcamentos.data) {
      const o = deLinhas(linha)
      if (o.id === null || o.jobOriginalId) continue
      const c = o.clienteId ? cliente.get(o.clienteId) : undefined
      const job = jobsDosOrcamentos.data.get(o.id)
      const validar = paraValidar(o, {
        cliente: c ? { nome: c.nome, tipo: c.tipo } : null,
        nomeDoSolicitante: c?.solicitantes.find((s) => s.id === o.solicitanteId)?.nome ?? null,
        temJob: job !== undefined,
      })
      const totaisPorOpcao = [...(linha.orcamento_opcoes ?? [])]
        .sort((a, b) => a.numero - b.numero)
        .map((x) => deNumericBanco(x.total_sistema, 2))
      const valores = valoresDaLista(
        validar.itens,
        validar.comOpcoes,
        validar.valorPorArquivo,
        validar.totalManual,
        totaisPorOpcao,
        validar.opcoesPorServico,
      )
      lidos.push({
        moeda: o.moeda,
        total: totalDaLinha(valores),
        status: statusDoOrcamento(validar, {
          catalogo: idiomas.data,
          padroesCartorio: parametros.data.padroesCartorio,
          valores: valoresParaStatus(validar, valores, idiomas.data),
        }),
        criadoEm,
        recebidoEm: o.recebidoEm,
        cancelado: job?.canceladoEm != null,
      })
    }
    return { orcamentos: lidos, jobs: jobs.data }
  }, [orcamentos.data, jobs.data, clientes.data, idiomas.data, parametros.data, jobsDosOrcamentos.data])

  return {
    dados,
    carregando: habilitado && dados === null && !(orcamentos.isError || jobs.isError),
    falhou:
      orcamentos.isError ||
      jobs.isError ||
      clientes.isError ||
      idiomas.isError ||
      parametros.isError ||
      jobsDosOrcamentos.isError,
    recarregar: () => {
      void orcamentos.refetch()
      void jobs.refetch()
    },
  }
}

/**
 * Os dados dos anos que a tela mostra de uma vez (hoje, o mês da projeção e a tabela mensal): no máximo três, sem repetir
 * leitura quando coincidem. Os orçamentos e jobs vêm juntos; o domínio separa por dia.
 */
export function useResumoDosAnos(anos: readonly [number, number, number], habilitado = true) {
  const a = useResumoDoAno(anos[0], habilitado)
  const b = useResumoDoAno(anos[1], habilitado)
  const c = useResumoDoAno(anos[2], habilitado)
  const usarB = anos[1] !== anos[0]
  const usarC = anos[2] !== anos[0] && anos[2] !== anos[1]
  const lidos = [a, ...(usarB ? [b] : []), ...(usarC ? [c] : [])]
  const dados = useMemo((): ResumoDoAnoLido | null => {
    const doAno = [a.dados, ...(usarB ? [b.dados] : []), ...(usarC ? [c.dados] : [])]
    if (doAno.some((d) => d === null)) return null
    return {
      orcamentos: doAno.flatMap((d) => d?.orcamentos ?? []),
      jobs: doAno.flatMap((d) => d?.jobs ?? []),
    }
  }, [a.dados, b.dados, c.dados, usarB, usarC])
  return {
    dados,
    carregando: lidos.some((x) => x.carregando),
    falhou: lidos.some((x) => x.falhou),
    recarregar: () => {
      for (const x of lidos) x.recarregar()
    },
  }
}
