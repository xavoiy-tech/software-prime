/**
 * O custo do fornecedor na janela do job (T-85, parte C). Só monta as entradas de `custos.ts` a partir do job lido e
 * devolve o que a tela escreve; nenhuma regra de custo nasce aqui. Sem banco e sem tela.
 *
 * - Só parte concluída de executor externo mostra custo (revisão da parte B: a parte em produção não recebe valor).
 * - Interpretação e apostilamento não têm etapas: depois do "Realizado", o custo é do intérprete ou do serviço (R7).
 * - Etapa removida ou desfeita não conta (revisão da parte A: tradução removida não isenta a assinatura).
 * - A cotação é do destino inteiro: duas etapas do mesmo serviço e destino, ou várias partes, dividem a cotação e o
 *   valor é informado à mão (revisão da parte A, "importante"). Correção e rodada não entram na conta.
 * - Dia da conclusão em São Paulo; palavras previstas são as da parte, como na fila.
 * - O valor digitado é sempre em reais (decisão de 09/12: nenhuma moeda estrangeira).
 */

import {
  type Custo,
  type CustoGravado,
  custoDaParte,
  custoDoRealizado,
  type OrigemDoCusto,
  type ParteParaCusto,
  textoDoAdiantado,
} from '../custos'
import { type DataISO, dataDeInstante } from '../diasUteis'
import { type Centavos, formatarDecimalBR, type Moeda, type Valor } from '../dinheiro'
import type { ServicoItem } from '../etapas'
import { type EtapaDaFila, type JobParaFila, type ParteDaFila, palavrasDaParte } from '../fila'
import { formatarDinheiro } from '../formato'
import type { ItemGravavel } from '../orcamento/gravacao'
import { type ArquivoParaDivisao, intervaloDaParte, type ParcialDoItem } from '../partes'
import type { RegraCobranca } from '../regrasCobranca'
import type { OrigemEtapa } from './leitura'

/** Moeda do custo informado à mão. */
export const MOEDA_DO_CUSTO_INFORMADO: Moeda = 'BRL'

export interface InterpreteParaCusto {
  id: string
  pessoaId: string | null
  valor: Valor | null
}

export interface DestinoParaCusto {
  id: string
  idioma: string | null
  /** Fornecedor da cotação do destino; nulo = sem cotação. */
  fornecedorId: string | null
  /** Valor da cotação; nulo = sem valor (na interpretação, vale a soma dos intérpretes). */
  valor: Valor | null
  interpretes: readonly InterpreteParaCusto[]
}

export interface ItemParaCusto {
  id: string
  servico: ServicoItem
  idiomaOrigem: string | null
  /** Entrega física (só a regra por página usa). */
  fisico: boolean
  destinos: readonly DestinoParaCusto[]
}

/** Uma linha de `custos`, no formato do domínio. */
export interface LinhaDeCusto {
  parteId: string | null
  destinoId: string | null
  profissionalId: string | null
  fornecedorId: string
  valorManual: Valor | null
  valorFinal: Valor
  /** Pagamento em vigor (o estornado não conta). */
  pago: boolean
  /** Quando o pagamento em vigor foi registrado (T-198: só o registrado depois de concluir impede desfazer). */
  pagoRegistradoEm?: string
}

export interface EntradaDosCustos {
  fila: JobParaFila
  itens: readonly ItemParaCusto[]
  /** Regras de cobrança ativas, por fornecedor. */
  regras: ReadonlyMap<string, readonly RegraCobranca[]>
  gravados: readonly LinhaDeCusto[]
  /**
   * Soma dos adiantamentos em vigor de cada parte, em reais (T-198); ausente = nenhum. Vem à parte dos `gravados`: o
   * adiantamento não cria linha de custo.
   */
  adiantados?: ReadonlyMap<string, Centavos>
  /** Dia de hoje em São Paulo. */
  hoje: DataISO
  /** Pessoas com `tipo = 'EXT'` (para os serviços sem etapa). */
  externos: ReadonlySet<string>
  /** Nome de cada pessoa, para as linhas dos serviços sem etapa. */
  nomes: ReadonlyMap<string, string>
  /**
   * Inclui também a parte ainda aberta de executor externo, com o custo previsto (a tela de contas a pagar, T-89 C, soma
   * o "previsto em produção" e o custo do job). Sem isto, só a parte concluída mostra custo (T-85 C).
   */
  incluirEmProducao?: boolean
}

/** De onde vem o custo; é o que as funções do banco recebem. */
export type OrigemDaGravacao =
  | { parteId: string; destinoId?: undefined; profissionalId?: undefined }
  | { parteId?: undefined; destinoId: string; profissionalId?: undefined }
  | { parteId?: undefined; destinoId?: undefined; profissionalId: string }

export interface CustoNaTela {
  origem: OrigemDaGravacao
  custo: Custo
  /** "R$ 120,00 · pela regra"; vazio quando o valor ainda precisa ser informado. */
  texto: string
  aInformar: boolean
  pago: boolean
  /** Quanto do serviço já foi adiantado (T-198), em reais. */
  adiantado: Centavos
  /** "Adiantado R$ 500,00 · falta R$ 500,00" ou "Adiantado a mais: R$ 100,00"; vazio sem adiantamento ou pago. */
  textoAdiantado: string
  /** O valor no campo ao abrir, com vírgula ("120,00"); vazio quando não há. */
  valorDoCampo: string
  /** "Voltar ao calculado": só com valor informado e valor calculado pela regra ou pela cotação. */
  voltar: { centavos: number; regraId: string | null } | null
}

export interface CustoDeServico extends CustoNaTela {
  /** "Intérprete · Nome" ou "Apostilamento · Nome". */
  rotulo: string
  /** "Intérprete", "Apostilamento" ou "Serviço": o que a lista de contas a pagar escreve na coluna do processo. */
  processo: string
  /** Fornecedor do serviço ou o intérprete. */
  fornecedorId: string
}

export interface CustosDoJob {
  /** Por id da parte: as concluídas de executor externo e as que já têm dinheiro pago. */
  partes: ReadonlyMap<string, CustoNaTela>
  /** Intérpretes e serviços sem etapa, depois do "Realizado". */
  servicos: readonly CustoDeServico[]
}

/**
 * A leitura dos custos falhou (rede, permissão, releitura depois de gravar): a tela não pode esconder o campo em
 * silêncio, a janela avisa que o que aparece pode estar atrasado. Quem não lê custos nunca falha aqui.
 */
export function leituraDosCustosFalhou({ habilitado, erro }: { habilitado: boolean; erro: boolean }): boolean {
  return habilitado && erro
}

/** Os itens da opção aprovada com o que o custo lê: idiomas, cotação de cada destino e valor dos intérpretes. */
export function itensParaCusto(itens: readonly ItemGravavel[]): ItemParaCusto[] {
  return itens.map((it) => ({
    id: it.id,
    servico: it.servico,
    idiomaOrigem: it.idiomaOrigem,
    fisico: it.entrega === 'fisico',
    destinos: it.destinos.map((d) => {
      const moeda = d.cotacao?.fornecedorMoeda ?? 'BRL'
      const valor = (centavos: number | null): Valor | null => (centavos === null ? null : { centavos, moeda })
      return {
        id: d.id,
        idioma: d.idioma,
        fornecedorId: d.cotacao?.fornecedorId ?? null,
        valor: valor(d.cotacao?.fornecedorValor ?? null),
        interpretes: (d.cotacao?.interpretes ?? []).map((i) => ({
          id: i.id,
          pessoaId: i.pessoaId,
          valor: valor(i.valor),
        })),
      }
    }),
  }))
}

const ROTULO_DA_ORIGEM: Record<OrigemDoCusto, string> = {
  pago: 'pago',
  manual: 'informado',
  cotacao: 'pela cotação',
  regra: 'pela regra',
  correcao: 'sem custo (correção)',
  assinatura: 'sem custo (assinatura do próprio tradutor)',
}

/** "R$ 120,00 · pela regra"; vazio quando não há valor. */
export function textoDoCusto(custo: Custo): string {
  if (custo.tipo !== 'valor') return ''
  return `${formatarDinheiro(custo.valor.centavos, custo.valor.moeda)} · ${ROTULO_DA_ORIGEM[custo.origem]}`
}

const removida = (e: Pick<EtapaDaFila, 'removida'>) => e.removida === true

function origemDaEtapa(e: Pick<EtapaDaFila, 'correcao' | 'rodada'>): OrigemEtapa {
  if (e.correcao) return 'correcao'
  return e.rodada > 1 ? 'rodada' : 'gerada'
}

/** Páginas de cada documento da parte (só a regra por página usa): a parcial, os arquivos da parte ou todos. */
function documentosDaParte(
  parte: ParteDaFila,
  arquivos: readonly ArquivoParaDivisao[],
  parciais: readonly ParcialDoItem[],
): number[] {
  if (parte.parcialNumero !== null) {
    const pc = intervaloDaParte(parte, parciais)
    return pc ? [Math.max(0, pc.paginaAte - pc.paginaDe + 1)] : []
  }
  const ids = parte.arquivoIds.length > 0 ? parte.arquivoIds : arquivos.map((a) => a.id)
  return ids.map((id) => arquivos.find((a) => a.id === id)?.paginas || 0)
}

function paraGravado(linha: LinhaDeCusto | undefined): CustoGravado | null {
  if (!linha) return null
  return {
    fornecedorId: linha.fornecedorId,
    valorManual: linha.valorManual,
    pago: linha.pago,
    valorFinal: linha.valorFinal,
  }
}

/** O campo abre com o valor que vale agora, ou vazio se não há. */
function valorDoCampo(custo: Custo): string {
  return custo.tipo === 'valor' ? formatarDecimalBR(custo.valor.centavos, 2) : ''
}

function paraTela(
  origem: OrigemDaGravacao,
  custo: Custo,
  calculado: Custo,
  adiantado: Centavos = 0,
  nadaMaisDevido = false,
): CustoNaTela {
  const pago = custo.tipo === 'valor' && custo.origem === 'pago'
  const volta =
    custo.tipo === 'valor' &&
    custo.origem === 'manual' &&
    calculado.tipo === 'valor' &&
    (calculado.origem === 'regra' || calculado.origem === 'cotacao')
      ? { centavos: calculado.valor.centavos, regraId: calculado.regraId ?? null }
      : null
  return {
    origem,
    custo,
    texto: textoDoCusto(custo),
    aInformar: custo.tipo === 'sem_valor',
    pago,
    adiantado,
    textoAdiantado: textoDoAdiantado(custo, adiantado, nadaMaisDevido),
    valorDoCampo: valorDoCampo(custo),
    voltar: volta,
  }
}

/** O custo de cada parte concluída de executor externo e dos serviços realizados que não têm etapas. */
export function custosDoJob(e: EntradaDosCustos): CustosDoJob {
  const itemPorId = new Map(e.itens.map((i) => [i.id, i]))
  const etapas = e.fila.etapas.filter((x) => !removida(x))
  const itemDaFila = new Map(e.fila.itens.map((i) => [i.id, i]))

  const todas = etapas.flatMap((et) => et.partes.map((p) => ({ et, p })))
  const partesDoJob = todas.map(({ et, p }) => ({
    parteId: p.id,
    etapaCod: et.etapaCod,
    itemId: et.itemId,
    executorId: p.executorId,
  }))

  const gravadaDaParte = new Map(e.gravados.flatMap((g) => (g.parteId ? [[g.parteId, g] as const] : [])))

  const partes = new Map<string, CustoNaTela>()
  for (const { et, p } of todas) {
    const gravada = gravadaDaParte.get(p.id)
    const concluida = p.concluida
    const pagaEmVigor = gravada?.pago === true
    const adiantado = e.adiantados?.get(p.id) ?? 0
    // Provisório (T-85 C): a parte em produção não mostra custo; só a concluída (revisão da parte B) e a que já teve
    // dinheiro pago, inteira ou em parte (T-198).
    if (!concluida && !pagaEmVigor && adiantado === 0 && !e.incluirEmProducao) continue
    if (!pagaEmVigor && !p.executorExterno) continue

    const item = itemPorId.get(et.itemId)
    const destino = item?.destinos.find((d) => d.id === et.destinoId) ?? null
    const idiomaOrigem = item?.idiomaOrigem ?? null
    const par = idiomaOrigem && destino?.idioma ? { origem: idiomaOrigem, destino: destino.idioma } : null
    const doItem = itemDaFila.get(et.itemId)

    const parte: ParteParaCusto = {
      parteId: p.id,
      etapaCod: et.etapaCod,
      itemId: et.itemId,
      servico: item?.servico ?? 'simples',
      destinoId: et.destinoId,
      origemEtapa: origemDaEtapa(et),
      executorId: p.executorId,
      executorExterno: p.executorExterno,
      concluidaEm: p.concluidaEm ? dataDeInstante(p.concluidaEm) : null,
      palavrasContadas: p.palavrasContadas,
      palavrasPrevistas: palavrasDaParte(et, p),
      documentos: documentosDaParte(p, doItem?.arquivos ?? [], doItem?.parciais ?? []),
      fisico: item?.fisico ?? false,
      par,
    }

    const cotacaoDoDestino =
      destino?.fornecedorId && destino.valor
        ? { destinoId: destino.id, fornecedorId: destino.fornecedorId, valor: destino.valor }
        : null
    // Provisório (T-85 C, D1 ampliada): a cotação é do destino inteiro; toda parte do mesmo serviço e destino, em
    // qualquer etapa (fora correção e rodada), divide a cotação, e o valor é informado à mão.
    const partesDaEtapa = todas
      .filter(
        (o) =>
          o.et.etapaCod === et.etapaCod &&
          o.et.destinoId === et.destinoId &&
          o.et.itemId === et.itemId &&
          !o.et.correcao &&
          o.et.rodada <= 1,
      )
      .map((o) => ({ parteId: o.p.id }))

    const ctx = {
      regrasDoFornecedor: (p.executorId ? e.regras.get(p.executorId) : undefined) ?? [],
      cotacao: cotacaoDoDestino,
      partesDaEtapa,
      partesDoJob,
      hoje: e.hoje,
    }
    const custo = custoDaParte(parte, { ...ctx, gravado: paraGravado(gravada) })
    if (custo.tipo === 'nao_se_aplica') continue
    const calculado = custoDaParte(parte, { ...ctx, gravado: null })
    // Job cancelado antes de a parte começar: o resto não é devido (T-177; o banco também recusa pagá-lo).
    const nadaMaisDevido = e.fila.cancelado && !p.iniciada && !concluida
    partes.set(p.id, paraTela({ parteId: p.id }, custo, calculado, adiantado, nadaMaisDevido))
  }

  return { partes, servicos: custosDosServicos(e, etapas) }
}

/**
 * Provisório (T-85 C): serviço sem etapa (intérprete, apostilamento) só mostra custo depois do "Realizado", com o valor
 * do orçamento (cotação do destino ou do intérprete) como custo calculado.
 */
function custosDosServicos(e: EntradaDosCustos, etapas: readonly EtapaDaFila[]): CustoDeServico[] {
  const prontoMarcado = e.fila.prontoMarcado === true
  const comEtapas = new Set(etapas.flatMap((x) => (x.destinoId ? [x.destinoId] : [])))
  const gravadoDe = (chave: 'destinoId' | 'profissionalId', id: string) => e.gravados.find((g) => g[chave] === id)
  const nome = (id: string) => e.nomes.get(id) ?? 'Fornecedor'

  const linhas: CustoDeServico[] = []
  for (const item of e.itens) {
    for (const d of item.destinos) {
      if (comEtapas.has(d.id)) continue
      const ehInterpretacao = item.servico === 'interpretacao'
      const alvos = ehInterpretacao
        ? d.interpretes.flatMap((i) =>
            i.pessoaId
              ? [
                  {
                    origem: { profissionalId: i.id } as OrigemDaGravacao,
                    fornecedorId: i.pessoaId,
                    valor: i.valor,
                    gravada: gravadoDe('profissionalId', i.id),
                    rotulo: `Intérprete · ${nome(i.pessoaId)}`,
                    processo: 'Intérprete',
                  },
                ]
              : [],
          )
        : d.fornecedorId
          ? [
              {
                origem: { destinoId: d.id } as OrigemDaGravacao,
                fornecedorId: d.fornecedorId,
                valor: d.valor,
                gravada: gravadoDe('destinoId', d.id),
                rotulo: `${item.servico === 'apostilamento' ? 'Apostilamento' : 'Serviço'} · ${nome(d.fornecedorId)}`,
                processo: item.servico === 'apostilamento' ? 'Apostilamento' : 'Serviço',
              },
            ]
          : []
      for (const a of alvos) {
        const externo = e.externos.has(a.fornecedorId)
        const gravado = paraGravado(a.gravada)
        const entrada = { prontoMarcado, valor: a.valor, fornecedorId: externo ? a.fornecedorId : null }
        const custo = custoDoRealizado({ ...entrada, gravado })
        if (custo.tipo === 'nao_se_aplica') continue
        const calculado = custoDoRealizado({ ...entrada, gravado: null })
        linhas.push({
          ...paraTela(a.origem, custo, calculado),
          rotulo: a.rotulo,
          processo: a.processo,
          fornecedorId: a.fornecedorId,
        })
      }
    }
  }
  return linhas
}
