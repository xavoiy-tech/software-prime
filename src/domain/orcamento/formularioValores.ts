/**
 * Ações sobre os valores do formulário do orçamento (T-56, N-24): preços, unidade, taxa por arquivo, cotação do
 * fornecedor e dos intérpretes, extras da juramentada, apostilamento avulso, moeda, urgência, desconto, B.V., total
 * digitado, mínimo, condição e forma de pagamento.
 * Protótipo: `cotHtml` l. 237–243, `cotNovo` l. 246, `cotPct` l. 1777, `addInt` l. 1775, `xRows` l. 437–444,
 * `apoHtml` l. 450–453, `arred` l. 1773, `cpgAplica` l. 1423, `defaultsCli` l. 275.
 *
 * Toda ação é uma função pura `(estado, ..., ctx) => ResultadoDaAcao`, como as de `formulario.ts`; a tela aplica a
 * ação e depois `normalizar`. Nenhuma conta de valor acontece aqui (os subtotais e o total vêm do cálculo, T-43 e
 * T-44): só se guarda o que a pessoa digitou. Dinheiro em centavos, preço unitário em dezmilésimos e percentual em
 * escala 2 (100% = 10000), sempre inteiros.
 */

import {
  type CondicaoDoCliente,
  type CondicaoPagamento,
  normalizarCondicao,
  type PrecoCliente,
  type TipoCliente,
} from '../clientes'
import type { Centavos, Dezmilesimos, Moeda } from '../dinheiro'
import { acrescimoPeloValorFinal, totalDosInterpretes } from './cotacao'
import type { ContextoDoFormulario, EstadoDoFormulario, ResultadoDaAcao } from './formulario'
import {
  type CotacaoGravavel,
  type DestinoGravavel,
  type InterpreteGravavel,
  type ItemGravavel,
  itemDoDominio,
  type OrcamentoGravavel,
  type TipoValor,
} from './gravacao'
import { alvosDoItem, type CatalogoIdiomas, cobrancaDaFormatacao, temExtraDeCartorio, vaiParaCotacao } from './item'
import { type PrecoPadrao, precoSugeridoComPadrao } from './precoPadrao'
import { aplicarSugestao, type PrecoDoCliente, precoSugeridoFormatacao, type Unidade } from './precoSugerido'
import { arredondarParaCima5, podeDigitarTotal } from './total'
import { chaveDeNome } from './transicoes'

// ---------------------------------------------------------------------------
// Textos

export const AVISO_MOEDA_TROCADA = 'Moeda trocada. Os valores digitados não foram convertidos: confira.'
export const AVISO_SEM_VALOR_DO_FORNECEDOR = 'Informe o valor do fornecedor antes do valor ao cliente.'
export const AVISO_VALOR_MENOR_QUE_O_DO_FORNECEDOR = 'O valor ao cliente não pode ser menor que o do fornecedor.'
export const AVISO_ACRESCIMO_ALTO = 'O acréscimo não pode passar de 999,99%.'

/** Atalhos de acréscimo da cotação (`cotPct` l. 1777): +50%, +80%, +100%, +200% e +300%. */
export const ATALHOS_DE_ACRESCIMO: readonly number[] = [5000, 8000, 10000, 20000, 30000]

/** Teto do percentual da coluna `numeric(6,2)`: 999,99% na escala 2. */
const LIMITE_PERCENTUAL = 99_999

// ---------------------------------------------------------------------------
// Auxiliares

const resultado = (estado: EstadoDoFormulario, aviso: string | null = null): ResultadoDaAcao => ({ estado, aviso })

function comOrc(estado: EstadoDoFormulario, mudanca: Partial<OrcamentoGravavel>): EstadoDoFormulario {
  return { ...estado, orc: { ...estado.orc, ...mudanca } }
}

function trocarItem(estado: EstadoDoFormulario, n: number, f: (it: ItemGravavel) => ItemGravavel): EstadoDoFormulario {
  const it = estado.orc.itens[n]
  if (!it) return estado
  const novo = f(it)
  if (novo === it) return estado
  return comOrc(estado, { itens: estado.orc.itens.map((x, i) => (i === n ? novo : x)) })
}

function trocarDestino(
  estado: EstadoDoFormulario,
  n: number,
  k: number,
  f: (d: DestinoGravavel, it: ItemGravavel) => DestinoGravavel,
): EstadoDoFormulario {
  return trocarItem(estado, n, (it) => {
    const d = it.destinos[k]
    if (!d) return it
    const novo = f(d, it)
    return novo === d ? it : { ...it, destinos: it.destinos.map((x, j) => (j === k ? novo : x)) }
  })
}

// ---------------------------------------------------------------------------
// Preços, unidade e taxa por arquivo (V4–V7)

export type CampoDePreco = 'preco' | 'precoVideo' | 'precoLegendaMinuto'

/** O preço unitário (até 4 casas) de um destino: do serviço, da tradução do vídeo ou da legendagem por minuto. */
export function mudarPrecoDoDestino(
  estado: EstadoDoFormulario,
  n: number,
  k: number,
  campo: CampoDePreco,
  valor: Dezmilesimos | null,
): ResultadoDaAcao {
  return resultado(trocarDestino(estado, n, k, (d) => (d[campo] === valor ? d : { ...d, [campo]: valor })))
}

/** O preço unitário da formatação (por página ou por imagem). */
export function mudarPrecoDaFormatacao(
  estado: EstadoDoFormulario,
  n: number,
  valor: Dezmilesimos | null,
): ResultadoDaAcao {
  return resultado(
    trocarItem(estado, n, (it) => (it.precoFormatacao === valor ? it : { ...it, precoFormatacao: valor })),
  )
}

/** Palavra ou lauda: muda a quantidade da linha, não o preço (V4). */
export function mudarUnidade(estado: EstadoDoFormulario, n: number, unidade: 'palavra' | 'lauda'): ResultadoDaAcao {
  return resultado(trocarItem(estado, n, (it) => (it.unidade === unidade ? it : { ...it, unidade })))
}

/** Unidade da tradução do vídeo: lauda ou palavra. */
export function mudarUnidadeDoVideo(
  estado: EstadoDoFormulario,
  n: number,
  unidade: 'palavra' | 'lauda',
): ResultadoDaAcao {
  return resultado(trocarItem(estado, n, (it) => (it.unidadeVideo === unidade ? it : { ...it, unidadeVideo: unidade })))
}

/** "×" da taxa mínima por arquivo: tira a taxa do serviço inteiro (provisório, F-6 da T-26). */
export function tirarTaxaPorArquivo(estado: EstadoDoFormulario, n: number): ResultadoDaAcao {
  return resultado(trocarItem(estado, n, (it) => (it.semTaxaArquivo ? it : { ...it, semTaxaArquivo: true })))
}

export function recolocarTaxaPorArquivo(estado: EstadoDoFormulario, n: number): ResultadoDaAcao {
  return resultado(trocarItem(estado, n, (it) => (it.semTaxaArquivo ? { ...it, semTaxaArquivo: false } : it)))
}

// ---------------------------------------------------------------------------
// Cotação do fornecedor e dos intérpretes (V8–V13)

/** A cotação nasce na moeda do orçamento; em Interpretação, já com um intérprete vazio. */
export function cotacaoNova(moeda: Moeda, novoId: () => string, interpretacao = false): CotacaoGravavel {
  return {
    fornecedorId: null,
    fornecedorNome: null,
    fornecedorValor: null,
    fornecedorMoeda: moeda,
    fornecedorPrazoDu: null,
    acrescimoPct: null,
    valorClienteManual: null,
    estimada: false,
    interpretes: interpretacao ? [{ id: novoId(), pessoaId: null, pessoaNome: null, valor: null }] : [],
  }
}

/** Quem a cotação conhece do cadastro (só o que a conferência do nome digitado precisa). */
export interface ExternoParaNome {
  id: string
  nome: string
  ativo: boolean
}

/** O que a pessoa escolheu ou digitou no campo de fornecedor ou de intérprete. */
export type EscolhaDeExterno = { id: string } | { nome: string }

/**
 * O id do cadastro ativo com o mesmo nome (sem diferença de maiúscula e espaços; acento diferente é outro nome). Nome
 * de cadastro desativado não vira id: o banco recusa e a tela avisa (F7).
 */
export function idDoNomeCadastrado(nome: string, externos: readonly ExternoParaNome[]): string | null {
  const chave = chaveDeNome(nome)
  if (!chave) return null
  return externos.find((e) => e.ativo && chaveDeNome(e.nome) === chave)?.id ?? null
}

/** Traduz a escolha em `{ id, nome }`: nome igual a um cadastro ativo vira o id; vazio limpa. */
function resolverEscolha(
  escolha: EscolhaDeExterno,
  externos: readonly ExternoParaNome[],
): { id: string | null; nome: string | null } {
  if ('id' in escolha) return { id: escolha.id, nome: null }
  const nome = escolha.nome.replace(/\s+/g, ' ').trim()
  if (!nome) return { id: null, nome: null }
  const id = idDoNomeCadastrado(nome, externos)
  // O nome digitado fica como está (sem aparar no meio da digitação); a gravação apara.
  return id ? { id, nome: null } : { id: null, nome: escolha.nome }
}

/** Muda a cotação do destino; a primeira alteração cria a cotação (moeda do fornecedor = a do orçamento). */
function mudarCotacao(
  estado: EstadoDoFormulario,
  n: number,
  k: number,
  ctx: Pick<ContextoDoFormulario, 'novoId'>,
  f: (c: CotacaoGravavel, it: ItemGravavel) => CotacaoGravavel,
): EstadoDoFormulario {
  return trocarDestino(estado, n, k, (d, it) => {
    const base = d.cotacao ?? cotacaoNova(estado.orc.moeda, ctx.novoId, it.servico === 'interpretacao')
    const nova = f(base, it)
    return nova === d.cotacao ? d : { ...d, cotacao: nova }
  })
}

/** O fornecedor da cotação: escolhido da lista (id) ou digitado (nome; vira externo pendente ao salvar, V13). */
export function escolherFornecedor(
  estado: EstadoDoFormulario,
  n: number,
  k: number,
  escolha: EscolhaDeExterno,
  externos: readonly ExternoParaNome[],
  ctx: Pick<ContextoDoFormulario, 'novoId'>,
): ResultadoDaAcao {
  const { id, nome } = resolverEscolha(escolha, externos)
  return resultado(
    mudarCotacao(estado, n, k, ctx, (c) =>
      c.fornecedorId === id && (c.fornecedorNome ?? null) === nome
        ? c
        : { ...c, fornecedorId: id, fornecedorNome: nome },
    ),
  )
}

export function mudarValorDoFornecedor(
  estado: EstadoDoFormulario,
  n: number,
  k: number,
  centavos: Centavos | null,
  ctx: Pick<ContextoDoFormulario, 'novoId'>,
): ResultadoDaAcao {
  return resultado(
    mudarCotacao(estado, n, k, ctx, (c) => (c.fornecedorValor === centavos ? c : { ...c, fornecedorValor: centavos })),
  )
}

export function mudarPrazoDoFornecedor(
  estado: EstadoDoFormulario,
  n: number,
  k: number,
  dias: number | null,
  ctx: Pick<ContextoDoFormulario, 'novoId'>,
): ResultadoDaAcao {
  return resultado(
    mudarCotacao(estado, n, k, ctx, (c) => (c.fornecedorPrazoDu === dias ? c : { ...c, fornecedorPrazoDu: dias })),
  )
}

/** "Acréscimo (%)" digitado; vazio volta ao padrão da configuração. Acima de 999,99% é recusado. */
export function mudarAcrescimo(
  estado: EstadoDoFormulario,
  n: number,
  k: number,
  pct: number | null,
  ctx: Pick<ContextoDoFormulario, 'novoId'>,
): ResultadoDaAcao {
  if (pct !== null && (!Number.isSafeInteger(pct) || pct < 0 || pct > LIMITE_PERCENTUAL))
    return resultado(estado, AVISO_ACRESCIMO_ALTO)
  return resultado(mudarCotacao(estado, n, k, ctx, (c) => (c.acrescimoPct === pct ? c : { ...c, acrescimoPct: pct })))
}

/** "+50%", "+80%", "+100%", "+200%" e "+300%". */
export function usarAtalhoDeAcrescimo(
  estado: EstadoDoFormulario,
  n: number,
  k: number,
  pct: number,
  ctx: Pick<ContextoDoFormulario, 'novoId'>,
): ResultadoDaAcao {
  return mudarAcrescimo(estado, n, k, pct, ctx)
}

/** O valor do fornecedor na cotação: o digitado, ou a soma dos intérpretes em Interpretação (D7). */
export function valorDoFornecedor(c: CotacaoGravavel, it: Pick<ItemGravavel, 'servico'>): Centavos | null {
  return it.servico === 'interpretacao' ? totalDosInterpretes(c.interpretes) : c.fornecedorValor
}

/**
 * "Valor ao cliente" digitado. Mesma moeda: o acréscimo é recalculado (R$ 300 e final R$ 600 = 100%); recusa, com
 * aviso e o estado intacto, o final menor que o do fornecedor, o acréscimo acima de 999,99% e a falta do valor do
 * fornecedor. Moedas diferentes: o valor é guardado como está (o sistema não converte, F-1 da T-26).
 */
export function definirValorAoCliente(
  estado: EstadoDoFormulario,
  n: number,
  k: number,
  centavos: Centavos | null,
  ctx: Pick<ContextoDoFormulario, 'novoId'>,
): ResultadoDaAcao {
  const it = estado.orc.itens[n]
  const c = it?.destinos[k]?.cotacao
  if (!it || !c) {
    // Sem cotação ainda: só o valor digitado à mão faz sentido quando a moeda for outra; sem cotação, nada.
    return centavos === null ? resultado(estado) : resultado(estado, AVISO_SEM_VALOR_DO_FORNECEDOR)
  }
  if (c.fornecedorMoeda !== estado.orc.moeda) {
    return resultado(
      mudarCotacao(estado, n, k, ctx, (x) =>
        x.valorClienteManual === centavos ? x : { ...x, valorClienteManual: centavos },
      ),
    )
  }
  if (centavos === null) {
    return resultado(
      mudarCotacao(estado, n, k, ctx, (x) => (x.acrescimoPct === null ? x : { ...x, acrescimoPct: null })),
    )
  }
  const fornecedor = valorDoFornecedor(c, it)
  if (fornecedor === null || fornecedor === 0) return resultado(estado, AVISO_SEM_VALOR_DO_FORNECEDOR)
  if (centavos < fornecedor) return resultado(estado, AVISO_VALOR_MENOR_QUE_O_DO_FORNECEDOR)
  let pct: number | null
  try {
    pct = acrescimoPeloValorFinal(fornecedor, centavos)
  } catch {
    return resultado(estado, AVISO_ACRESCIMO_ALTO)
  }
  return resultado(mudarCotacao(estado, n, k, ctx, (x) => (x.acrescimoPct === pct ? x : { ...x, acrescimoPct: pct })))
}

/** Moeda do fornecedor (qualquer das `MOEDAS`): trocar zera o valor ao cliente digitado (era na do orçamento). */
export function mudarMoedaDoFornecedor(
  estado: EstadoDoFormulario,
  n: number,
  k: number,
  moeda: Moeda,
  ctx: Pick<ContextoDoFormulario, 'novoId'>,
): ResultadoDaAcao {
  return resultado(
    mudarCotacao(estado, n, k, ctx, (c) =>
      c.fornecedorMoeda === moeda && c.valorClienteManual === null
        ? c
        : { ...c, fornecedorMoeda: moeda, valorClienteManual: null },
    ),
  )
}

/** "Valor estimado: o fornecedor confirma o valor final depois". */
export function marcarEstimada(
  estado: EstadoDoFormulario,
  n: number,
  k: number,
  estimada: boolean,
  ctx: Pick<ContextoDoFormulario, 'novoId'>,
): ResultadoDaAcao {
  return resultado(mudarCotacao(estado, n, k, ctx, (c) => (c.estimada === estimada ? c : { ...c, estimada })))
}

/** "+ intérprete": um intérprete vazio no fim da lista. */
export function adicionarInterprete(
  estado: EstadoDoFormulario,
  n: number,
  k: number,
  ctx: Pick<ContextoDoFormulario, 'novoId'>,
): ResultadoDaAcao {
  return resultado(
    mudarCotacao(estado, n, k, ctx, (c) => ({
      ...c,
      interpretes: [...c.interpretes, { id: ctx.novoId(), pessoaId: null, pessoaNome: null, valor: null }],
    })),
  )
}

/** "×" do intérprete; o primeiro nunca sai (V12). */
export function removerInterprete(
  estado: EstadoDoFormulario,
  n: number,
  k: number,
  j: number,
  ctx: Pick<ContextoDoFormulario, 'novoId'>,
): ResultadoDaAcao {
  if (j <= 0) return resultado(estado)
  return resultado(
    mudarCotacao(estado, n, k, ctx, (c) =>
      c.interpretes[j] ? { ...c, interpretes: c.interpretes.filter((_, i) => i !== j) } : c,
    ),
  )
}

/** O intérprete `j`: a pessoa (escolhida ou digitada) e/ou o valor. */
export function mudarInterprete(
  estado: EstadoDoFormulario,
  n: number,
  k: number,
  j: number,
  mudanca: { pessoa?: EscolhaDeExterno; valor?: Centavos | null },
  externos: readonly ExternoParaNome[],
  ctx: Pick<ContextoDoFormulario, 'novoId'>,
): ResultadoDaAcao {
  return resultado(
    mudarCotacao(estado, n, k, ctx, (c) => {
      const base: InterpreteGravavel[] = c.interpretes.length
        ? c.interpretes
        : [{ id: ctx.novoId(), pessoaId: null, pessoaNome: null, valor: null }]
      if (!base[j] && j !== base.length) return c
      const lista = base[j] ? base : [...base, { id: ctx.novoId(), pessoaId: null, pessoaNome: null, valor: null }]
      return {
        ...c,
        interpretes: lista.map((p, i) => {
          if (i !== j) return p
          let novo = p
          if (mudanca.pessoa) {
            const { id, nome } = resolverEscolha(mudanca.pessoa, externos)
            novo = { ...novo, pessoaId: id, pessoaNome: nome }
          }
          if (mudanca.valor !== undefined) novo = { ...novo, valor: mudanca.valor }
          return novo
        }),
      }
    }),
  )
}

// ---------------------------------------------------------------------------
// Extras da juramentada e apostilamento avulso (V14–V16)

export type ExtraComValor = 'cdt' | 'apostila' | 'reconhecimento' | 'taxa_servico' | 'envio'

/**
 * O valor de um extra (`campo = 'valor'`: o do CDT, o por arquivo da apostila e do reconhecimento, a taxa de serviço
 * e o envio) ou o acréscimo % do cartório (`campo = 'acrescimo'`, só apostila e reconhecimento). O extra que não está
 * marcado na entrega não muda.
 */
export function mudarExtra(
  estado: EstadoDoFormulario,
  n: number,
  tipo: ExtraComValor,
  campo: 'valor' | 'acrescimo',
  valor: number | null,
): ResultadoDaAcao {
  return resultado(
    trocarItem(estado, n, (it) => {
      const x = it.extras
      if (tipo === 'cdt' && campo === 'valor' && x.cdt)
        return x.cdt.valorTotal === valor ? it : { ...it, extras: { ...x, cdt: { ...x.cdt, valorTotal: valor } } }
      if ((tipo === 'apostila' || tipo === 'reconhecimento') && x[tipo]) {
        const atual = x[tipo]
        if (!atual) return it
        const campoDoBanco = campo === 'valor' ? 'valorUnitario' : 'acrescimoPct'
        if (atual[campoDoBanco] === valor) return it
        return { ...it, extras: { ...x, [tipo]: { ...atual, [campoDoBanco]: valor } } }
      }
      if (tipo === 'taxa_servico' && campo === 'valor')
        return x.taxaServico === valor ? it : { ...it, extras: { ...x, taxaServico: valor } }
      if (tipo === 'envio' && campo === 'valor') {
        const envio = x.envio ?? { meio: null, valor: null, diasUteis: null }
        return envio.valor === valor && x.envio ? it : { ...it, extras: { ...x, envio: { ...envio, valor } } }
      }
      return it
    }),
  )
}

/** O apostilamento avulso: valor do cartório por apostila, acréscimo % e taxa de serviço. */
export function mudarApostilamento(
  estado: EstadoDoFormulario,
  n: number,
  campo: 'valorCartorio' | 'acrescimoPct' | 'taxaServico',
  valor: number | null,
): ResultadoDaAcao {
  return resultado(
    trocarItem(estado, n, (it) => {
      if (it.servico !== 'apostilamento') return it
      const a = it.apostilamento ?? {
        quantidade: it.quantidadeArquivos,
        valorCartorio: null,
        acrescimoPct: null,
        taxaServico: null,
      }
      return a[campo] === valor && it.apostilamento ? it : { ...it, apostilamento: { ...a, [campo]: valor } }
    }),
  )
}

// ---------------------------------------------------------------------------
// Orçamento: moeda, urgência, desconto, B.V., total, mínimo, pagamento (V17–V24)

export const AVISO_MOEDA_NO_DOCUMENTO_FINAL = 'Salve o documento final antes de trocar a moeda'

/**
 * V22: trocar a moeda não converte nada. A cotação cuja moeda era a do orçamento acompanha a nova; o valor ao
 * cliente digitado (era na moeda antiga) é zerado; o aviso lembra de conferir.
 */
export function mudarMoeda(estado: EstadoDoFormulario, moeda: Moeda): ResultadoDaAcao {
  const antiga = estado.orc.moeda
  if (antiga === moeda) return resultado(estado)
  // T-59: o valor de antes do documento final está na moeda gravada; comparar com outra gravaria valor errado.
  if (estado.documentoFinal) return resultado(estado, AVISO_MOEDA_NO_DOCUMENTO_FINAL)
  const itens = estado.orc.itens.map((it) => ({
    ...it,
    destinos: it.destinos.map((d) =>
      d.cotacao
        ? {
            ...d,
            cotacao: {
              ...d.cotacao,
              fornecedorMoeda: d.cotacao.fornecedorMoeda === antiga ? moeda : d.cotacao.fornecedorMoeda,
              valorClienteManual: null,
            },
          }
        : d,
    ),
  }))
  return resultado(comOrc(estado, { moeda, itens }), AVISO_MOEDA_TROCADA)
}

/** "Taxa de urgência?": ligar ou desligar e o percentual. Desligar limpa o valor. */
export function mudarUrgencia(
  estado: EstadoDoFormulario,
  { ativa, pct }: { ativa: boolean; pct?: number | null },
): ResultadoDaAcao {
  const valor = ativa ? (pct ?? estado.orc.urgenciaPct) : 0
  if (estado.orc.urgente === ativa && estado.orc.urgenciaPct === valor) return resultado(estado)
  return resultado(comOrc(estado, { urgente: ativa, urgenciaPct: valor }))
}

/** "Desconto?": o tipo e o valor (percentual em escala 2 ou centavos). Valor vazio desliga. */
export function mudarDesconto(
  estado: EstadoDoFormulario,
  d: { tipo: TipoValor; pct: number | null; valor: Centavos | null },
): ResultadoDaAcao {
  const pct = d.tipo === 'pct' ? d.pct : null
  const valor = d.tipo === 'valor' ? d.valor : null
  const o = estado.orc
  if (o.descontoTipo === d.tipo && o.descontoPct === pct && o.descontoValor === valor) return resultado(estado)
  return resultado(comOrc(estado, { descontoTipo: d.tipo, descontoPct: pct, descontoValor: valor }))
}

/** "B.V.?": o tipo e o valor (percentual em escala 2 ou centavos). Desligar limpa o valor. */
export function mudarBV(
  estado: EstadoDoFormulario,
  b: { ativo: boolean; tipo: TipoValor; valor: number | null },
): ResultadoDaAcao {
  const valor = b.ativo ? b.valor : null
  const o = estado.orc
  if (o.bvTipo === b.tipo && o.bvValor === valor) return resultado(estado)
  return resultado(comOrc(estado, { bvTipo: b.tipo, bvValor: valor }))
}

/** "Ajustar o valor final?": o valor digitado (vazio = vale o calculado). */
export function definirTotalManual(estado: EstadoDoFormulario, centavos: Centavos | null): ResultadoDaAcao {
  if (estado.orc.totalManual === centavos) return resultado(estado)
  return resultado(comOrc(estado, { totalManual: centavos }))
}

/** "Arredondar": o próximo múltiplo de 5 acima do total CALCULADO (nunca do digitado), nas duas moedas. */
export function arredondarTotal(estado: EstadoDoFormulario, calculado: Centavos): ResultadoDaAcao {
  return definirTotalManual(estado, arredondarParaCima5(calculado))
}

/** "Não aplicar o mínimo". */
export function dispensarMinimo(estado: EstadoDoFormulario, dispensa: boolean): ResultadoDaAcao {
  if (estado.orc.dispensaMinimo === dispensa) return resultado(estado)
  return resultado(comOrc(estado, { dispensaMinimo: dispensa }))
}

/**
 * V23: a condição de pagamento (código, dias e texto) pela regra da T-18: "Outro prazo" pega os dias do primeiro
 * número do texto; "Faturamento mensal", do campo de prazo. Código desconhecido ou vazio = sem condição.
 */
export function mudarCondicao(
  estado: EstadoDoFormulario,
  entrada: CondicaoDoCliente,
  condicoes: readonly CondicaoPagamento[],
): ResultadoDaAcao {
  const c = normalizarCondicao(entrada, condicoes)
  const o = estado.orc
  if (o.condicaoPagamento === c.codigo && o.condicaoDias === c.dias && o.condicaoTexto === c.texto)
    return resultado(estado)
  return resultado(comOrc(estado, { condicaoPagamento: c.codigo, condicaoDias: c.dias, condicaoTexto: c.texto }))
}

/** V24: a forma de pagamento (vazio = nenhuma). */
export function mudarFormaPagamento(estado: EstadoDoFormulario, forma: string | null): ResultadoDaAcao {
  const f = forma || null
  if (estado.orc.formaPagamento === f) return resultado(estado)
  return resultado(comOrc(estado, { formaPagamento: f }))
}

/** V24: preenche com a forma do cliente quando a do orçamento está vazia. */
export function preencherFormaDoCliente(estado: EstadoDoFormulario, formaDoCliente: string | null): ResultadoDaAcao {
  if (estado.orc.formaPagamento || !formaDoCliente) return resultado(estado)
  return resultado(comOrc(estado, { formaPagamento: formaDoCliente }))
}

// ---------------------------------------------------------------------------
// Preço sugerido pela tabela do cliente (V3)

/** A tabela do cliente no formato da regra de sugestão (T-36): a moeda é a do cliente e todas as linhas valem. */
export function precosDoCliente(cliente: { precos: readonly PrecoCliente[]; moeda: Moeda }): PrecoDoCliente[] {
  return cliente.precos.map((p) => ({
    servico: p.servico,
    direcao: p.direcao,
    idiomaOrigem: p.idiomaOrigem,
    idiomaDestino: p.idiomaDestino,
    unidade: p.unidade as Unidade,
    valor: p.valor,
    moeda: cliente.moeda,
    ativo: true,
  }))
}

const unidadeDeTexto = (u: Unidade): 'palavra' | 'lauda' => (u === 'lauda' ? 'lauda' : 'palavra')

/**
 * Quando a sugestão deve ser conferida de novo (V3): muda o cliente, o tipo do cliente novo (T-123: pessoa física ou
 * jurídica troca o preço padrão), o serviço, o idioma, a formatação ou a moeda. Digitar um preço, uma quantidade ou
 * um extra não muda a chave.
 */
export function chaveDaSugestao(estado: EstadoDoFormulario): string {
  const { orc } = estado
  return JSON.stringify([
    orc.clienteId,
    orc.clienteId ? null : estado.clienteTipoNovo,
    orc.moeda,
    orc.itens.map((it) => [
      it.servico,
      it.idiomaOrigem,
      it.destinos.map((d) => d.idioma),
      it.formatacao,
      it.origemExtraDe !== null,
    ]),
  ])
}

type TabelaDoCliente = { precos: readonly PrecoCliente[]; moeda: Moeda }

/** O estado e o cliente da última vez em que a sugestão foi conferida (para saber o que a tabela anterior sugeria). */
export interface SugestaoAnterior {
  estado: EstadoDoFormulario
  cliente: TabelaDoCliente | null
  /** Tabela padrão e tipo do cliente da conferência anterior (T-123). Ausentes = sem padrão. */
  padrao?: readonly PrecoPadrao[]
  tipoCliente?: TipoCliente | null
}

/** O que a regra do padrão precisa: a tabela, o tipo do cliente e a moeda do cliente cadastrado. */
function contextoDoPadrao(
  cliente: TabelaDoCliente | null,
  padrao: readonly PrecoPadrao[] | undefined,
  tipoCliente: TipoCliente | null | undefined,
) {
  return { padrao: padrao ?? [], tipoCliente: tipoCliente ?? null, moedaDoCliente: cliente?.moeda ?? null }
}

/**
 * O preço que a tabela anterior sugeria para este destino (o mesmo item e destino, por id), ou nulo. É isto que
 * diz se o preço atual ainda é "sugestão" (intocado) ou foi digitado: cada destino tem a sua, não uma só por item.
 */
function sugestaoAnteriorDoDestino(
  anterior: SugestaoAnterior,
  itemId: string,
  destinoId: string,
  catalogo: CatalogoIdiomas,
): Dezmilesimos | null {
  const { estado, cliente, padrao, tipoCliente } = anterior
  if (!cliente?.precos.length && !padrao?.length) return null
  const it = estado.orc.itens.find((x) => x.id === itemId)
  const k = it?.destinos.findIndex((d) => d.id === destinoId) ?? -1
  if (!it || k < 0 || it.servico === 'apostilamento' || it.servico === 'interpretacao') return null
  const dominio = itemDoDominio(it)
  if (!alvosDoItem(dominio).some((a) => a.indice === k) || vaiParaCotacao(dominio, k, catalogo)) return null
  const tabela = cliente ? precosDoCliente(cliente) : []
  return (
    precoSugeridoComPadrao(dominio, tabela, contextoDoPadrao(cliente, padrao, tipoCliente), estado.orc.moeda, k)
      ?.valor ?? null
  )
}

/** O preço da formatação que a tabela anterior sugeria para o item, ou nulo. */
function sugestaoAnteriorDaFormatacao(anterior: SugestaoAnterior, itemId: string): Dezmilesimos | null {
  const { estado, cliente } = anterior
  const it = estado.orc.itens.find((x) => x.id === itemId)
  if (!cliente?.precos.length || !it || it.origemExtraDe || !cobrancaDaFormatacao(it)) return null
  return precoSugeridoFormatacao(itemDoDominio(it), precosDoCliente(cliente), estado.orc.moeda)?.valor ?? null
}

/**
 * V3 (T-36 R19–R23): preenche o preço, a unidade e o preço da formatação com o da tabela do cliente, para cada
 * destino que não vai para cotação. Só substitui o preço vazio ou o que ainda é igual ao que a tabela ANTERIOR
 * sugeria para aquele mesmo destino (cada destino tem a sua sugestão; com a troca de cliente, a tabela do novo
 * cliente entra onde o preço ainda era sugestão): o que a pessoa digitou nunca é sobrescrito. Sem `anterior` (a
 * tela acabou de abrir), vale a última sugestão guardada no item. Se o novo cliente não tem preço para o destino, a
 * sugestão antiga que sobrou é tirada (o campo volta a vazio). Tabela em outra moeda não sugere (R23).
 * Sem nada para mudar devolve o mesmo estado.
 *
 * O preço da formatação segue a mesma regra: entra quando vazio ou ainda igual ao que a tabela anterior sugeria.
 */
export function aplicarPrecosDoCliente(
  estado: EstadoDoFormulario,
  {
    cliente,
    catalogo,
    anterior = null,
    padrao,
    tipoCliente,
  }: {
    cliente: TabelaDoCliente | null
    catalogo: CatalogoIdiomas
    anterior?: SugestaoAnterior | null
    /** Tabela padrão da Prime (T-123): vale onde o cliente não tem preço do serviço. */
    padrao?: readonly PrecoPadrao[]
    /** Tipo do cliente cadastrado ou escolhido para o cliente novo; nulo = sem sugestão do padrão. */
    tipoCliente?: TipoCliente | null
  },
): ResultadoDaAcao {
  if (
    !cliente?.precos.length &&
    !anterior?.cliente?.precos.length &&
    !(padrao?.length && tipoCliente) &&
    !(anterior?.padrao?.length && anterior.tipoCliente)
  )
    return resultado(estado)
  const tabela = cliente ? precosDoCliente(cliente) : []
  const contextoPadrao = contextoDoPadrao(cliente, padrao, tipoCliente)
  const moeda = estado.orc.moeda
  let mudou = false
  const itens = estado.orc.itens.map((it) => {
    if (it.servico === 'apostilamento' || it.servico === 'interpretacao') return it
    const dominio = itemDoDominio(it)
    const campo: CampoDePreco = it.servico === 'video' ? 'precoVideo' : 'preco'
    const guardada = it.precoSugerido
    let sugestaoDoItem = guardada
    let unidade: 'palavra' | 'lauda' | null = null
    let primeira = true
    const destinos = it.destinos.map((d, k) => {
      if (!alvosDoItem(dominio).some((a) => a.indice === k) || vaiParaCotacao(dominio, k, catalogo)) return d
      const s = precoSugeridoComPadrao(dominio, tabela, contextoPadrao, moeda, k)
      const antes = anterior ? sugestaoAnteriorDoDestino(anterior, it.id, d.id, catalogo) : guardada
      let preco: Dezmilesimos | null
      if (s) {
        const r = aplicarSugestao(d[campo], antes, s.valor)
        preco = r.preco
        if (primeira) {
          primeira = false
          sugestaoDoItem = r.sugestao
          if (r.preco === s.valor && (d[campo] === null || d[campo] === antes)) unidade = unidadeDeTexto(s.unidade)
        }
      } else {
        // Sem sugestão nova: a sugestão antiga que sobrou sai; o que foi digitado fica.
        preco = anterior && antes !== null && d[campo] === antes ? null : d[campo]
      }
      return preco === d[campo] ? d : { ...d, [campo]: preco }
    })
    let novo: ItemGravavel = it
    if (destinos.some((d, k) => d !== it.destinos[k])) novo = { ...novo, destinos }
    if (sugestaoDoItem !== it.precoSugerido) novo = { ...novo, precoSugerido: sugestaoDoItem }
    if (unidade) {
      if (it.servico === 'video' && it.unidadeVideo !== unidade) novo = { ...novo, unidadeVideo: unidade }
      else if (it.servico !== 'video' && it.unidade !== unidade) novo = { ...novo, unidade }
    }
    if (!it.origemExtraDe && cobrancaDaFormatacao(it)) {
      const f = precoSugeridoFormatacao(dominio, tabela, moeda)
      const fAntes = anterior ? sugestaoAnteriorDaFormatacao(anterior, it.id) : null
      if (f && (it.precoFormatacao === null || it.precoFormatacao === fAntes))
        novo = { ...novo, precoFormatacao: f.valor }
      else if (!f && fAntes !== null && it.precoFormatacao === fAntes) novo = { ...novo, precoFormatacao: null }
    }
    if (novo !== it) mudou = true
    return novo
  })
  return resultado(mudou ? comOrc(estado, { itens }) : estado)
}

// ---------------------------------------------------------------------------
// Normalizar os valores (passos do fim de `normalizar`)

/**
 * Mantém as regras de valores que dependem do conjunto: (a) a cotação só existe onde o destino vai para cotação
 * externa (quem deixa de ir perde a cotação); (b) a taxa de serviço só existe com CDT, apostilamento ou
 * reconhecimento de firma na juramentada; (c) o valor final digitado só vale sem opções e sem valor por arquivo.
 * Devolve o mesmo estado quando nada muda.
 */
export function normalizarValores(estado: EstadoDoFormulario, catalogo: CatalogoIdiomas): EstadoDoFormulario {
  let mudou = false
  const itens = estado.orc.itens.map((it) => {
    let novo = it
    if (it.destinos.some((d) => d.cotacao)) {
      const dominio = itemDoDominio(it)
      const destinos = it.destinos.map((d, k) =>
        d.cotacao && !vaiParaCotacao(dominio, k, catalogo) ? { ...d, cotacao: null } : d,
      )
      if (destinos.some((d, k) => d !== it.destinos[k])) novo = { ...novo, destinos }
    }
    if (it.servico === 'juramentada' && it.extras.taxaServico !== null && !temExtraDeCartorio(it))
      novo = { ...novo, extras: { ...novo.extras, taxaServico: null } }
    if (novo !== it) mudou = true
    return novo
  })
  const { orc } = estado
  const semTotal = orc.totalManual !== null && !podeDigitarTotal(orc.comOpcoes, orc.itens, orc.valorPorArquivo)
  if (!mudou && !semTotal) return estado
  return comOrc(estado, { ...(mudou ? { itens } : {}), ...(semTotal ? { totalManual: null } : {}) })
}
