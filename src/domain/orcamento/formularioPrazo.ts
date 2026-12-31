/**
 * Prazo no formulário do orçamento (T-57, N-25). Liga as regras da T-37 (`prazo-orcamento.ts`) ao estado do
 * formulário: o que a tela mostra (`situacaoDoPrazo`), a manutenção dos dias e datas (`sincronizarPrazo`) e as
 * ações da seção de prazo. Protótipo: `pzExige` l. 1715–1717, `pzUiUpd` l. 482–496, `pzOpcUpd` l. 504–509,
 * `sugPzHtml` l. 217, `updFer` l. 219–222, `cotPz` l. 249, `cotPrazo` l. 1778, `sync0` l. 996. Os números
 * R1…R19 dos comentários são os de gestao/tarefas/T-57.md.
 *
 * Tudo é puro: "hoje", o calendário, os parâmetros da configuração e o catálogo de idiomas entram por argumento
 * (`ContextoDoPrazo`). Nenhuma conta de dias úteis é refeita aqui: tudo passa por `prazo-orcamento.ts`.
 *
 * `sincronizarPrazo` devolve o **mesmo objeto** quando nada muda: a tela o chama num efeito e só grava quando
 * o resultado é outro objeto, então não há laço nem escrita em só leitura.
 */

import { baseDeContagem, type Calendario, type DataISO, dataEhValida, somarDiasUteis } from '../diasUteis'
import { formatarData } from '../formato'
import {
  acompanharSugestao,
  alertaPrazoAntesDaSugestao,
  avisoFeriados,
  datasDoPrazo,
  decomposicaoSugestao,
  diasDoPrazo,
  diasPrazoLegado,
  ehSoInterpretacao,
  horaAoDefinirHorario,
  type ItemParaPrazo,
  infoFornecedor,
  type ParametrosPrazo,
  type PrazoTipo,
  prazosDasOpcoes,
  rotuloDiasUteis,
  type SugestaoPrazo,
  sugerirPrazo,
  textoInfoFornecedor,
  textoPrazoCliente,
  textoSugestao,
  validarParametros,
} from '../prazo-orcamento'
import type { EstadoDoFormulario, ResultadoDaAcao } from './formulario'
import {
  type ItemGravavel,
  itemDoDominio,
  itemParaPrazo,
  type OrcamentoGravavel,
  PRAZO_DA_OPCAO_VAZIO,
  type PrazoDaOpcao,
} from './gravacao'
import { alvosDoItem, type CatalogoIdiomas, gruposDasOpcoes, opcoesAtivas, rotuloDaOpcao, vaiParaCotacao } from './item'

export interface ContextoDoPrazo {
  catalogo: CatalogoIdiomas
  parametros: ParametrosPrazo
  /** Dia de hoje (a tela passa o dia em que a janela abriu). */
  hoje: DataISO
  calendario: Calendario
}

const HORA = /^([01]\d|2[0-3]):[0-5]\d$/

/** Dias úteis digitados válidos (inteiro maior que zero) ou nulo: 0, negativo e fração nunca entram. */
function diasValidos(n: number | null | undefined): number | null {
  return typeof n === 'number' && Number.isSafeInteger(n) && n > 0 ? n : null
}

const ehIdealOuFatal = (tipo: PrazoTipo | null): tipo is 'ideal' | 'fatal' => tipo === 'ideal' || tipo === 'fatal'

/**
 * R21 (T-37): orçamento antigo (ideal ou fatal sem os dias gravados) conta os dias úteis do recebimento ao prazo do
 * cliente. A tela, o e-mail e o Word usam esta mesma contagem. Nulo quando não se aplica ou não dá para contar.
 */
export function diasLegadoDoOrcamento(
  orc: Pick<OrcamentoGravavel, 'prazoTipo' | 'prazoDias' | 'recebidoEm' | 'prazoCliente'>,
  calendario: Calendario,
): number | null {
  return ehIdealOuFatal(orc.prazoTipo) && orc.prazoDias === null && orc.recebidoEm
    ? diasPrazoLegado(orc.recebidoEm, orc.prazoCliente, calendario)
    : null
}

// ---------------------------------------------------------------------------
// Itens e sugestão

/** Os itens no formato da sugestão de prazo (o mesmo que a janela usa para o prazo manual). */
export function itensParaPrazo(orc: Pick<OrcamentoGravavel, 'itens'>, catalogo: CatalogoIdiomas): ItemParaPrazo[] {
  return orc.itens.map((it) => itemParaPrazo(it, catalogo))
}

/**
 * Algum item que não é Interpretação tem destino que vai para cotação (R3a). É o que põe o "Tipo de prazo" depois
 * dos "Valores" (T-135). Olha só os idiomas: digitar o valor da equipe (T-167) tira o prazo manual, mas não troca a
 * ordem das seções.
 */
export function prazoManualPorFornecedor(orc: Pick<OrcamentoGravavel, 'itens'>, ctx: ContextoDoPrazo): boolean {
  return orc.itens.some((it) => {
    if (it.servico === 'interpretacao') return false
    const dominio = itemDoDominio(it)
    return alvosDoItem(dominio).some(({ indice }) => vaiParaCotacao(dominio, indice, ctx.catalogo))
  })
}

/** Conta que falha (número impossível) não derruba a tela: vira "sem dados". */
function sugerirComSeguranca(itens: ReadonlyArray<ItemParaPrazo>, ctx: ContextoDoPrazo): SugestaoPrazo {
  try {
    return sugerirPrazo(itens, ctx.parametros, ctx.hoje, ctx.calendario)
  } catch (erro) {
    if (erro instanceof RangeError) return { tipo: 'sem_dados' }
    throw erro
  }
}

// ---------------------------------------------------------------------------
// O que a tela mostra

export interface LinhaDaOpcao {
  /** Posição da opção (`gruposDasOpcoes`). */
  indice: number
  /** "Opção 2 · Tradução Juramentada". */
  rotulo: string
  sugestao: SugestaoPrazo
  /** "sugestão: 2 dias úteis"; nulo quando a sugestão não tem número. */
  textoSugestao: string | null
  /** A conta da sugestão (para a dica do mouse). */
  decomposicao: string
  dias: number | null
  /** Os dias foram digitados (a opção deixou de acompanhar a sugestão). */
  manual: boolean
  data: DataISO | null
  clienteDias: number | null
  /** "2-3 dias úteis após a aprovação". */
  textoCliente: string | null
}

export interface LinhaDoFornecedor {
  idiomaOrigem: string | null
  idiomaDestino: string | null
  texto: string
  aviso: string | null
}

export interface SituacaoDoPrazo {
  soInterpretacao: boolean
  comOpcoes: boolean
  sugestao: SugestaoPrazo
  /** Nulo com tradutor externo: o prazo é digitado e a tela não explica. */
  textoSugestao: string | null
  decomposicao: string
  dataSugerida: DataISO | null
  /** "Usar 2 dias úteis" / "Usar 15/12/2026" (R4); nulo quando não cabe. */
  botaoUsar: { rotulo: string; tipo: 'dias' | 'data' } | null
  /** "Para o cliente: …" (R7); nulo sem tipo, só Interpretação ou com opções ideal/fatal (cada opção tem o seu). */
  textoCliente: string | null
  /** "Prazo interno: DD/MM/AAAA" (ideal e fatal). */
  dataInterna: DataISO | null
  porOpcao: LinhaDaOpcao[]
  avisoFeriado: string | null
  alertaAntesDaSugestao: string | null
  fornecedores: LinhaDoFornecedor[]
  /** Tradutor externo e dias que ainda são os de uma sugestão anterior, não digitados (R8). */
  confirmarComFornecedor: boolean
}

function linhasDosFornecedores(orc: OrcamentoGravavel, ctx: ContextoDoPrazo, comOpcoes: boolean): LinhaDoFornecedor[] {
  const linhas: LinhaDoFornecedor[] = []
  for (const it of orc.itens) {
    if (it.servico === 'interpretacao') continue
    const alvos = alvosDoItem(itemDoDominio(it))
    const destinos = itemParaPrazo(it, ctx.catalogo).destinos
    const prazoDoOrcamento = comOpcoes ? it.prazoDaOpcao.data : orc.prazo
    destinos.forEach((d, k) => {
      if (!d.externo) return
      const info = infoFornecedor(d.fornecedorPrazoDu, prazoDoOrcamento, ctx.hoje, ctx.calendario)
      if (!info) return
      const { texto, aviso } = textoInfoFornecedor(info)
      linhas.push({
        idiomaOrigem: it.idiomaOrigem,
        idiomaDestino: alvos[k]?.idioma ?? null,
        texto,
        aviso,
      })
    })
  }
  return linhas
}

/** O prazo de cada opção: um só para as etapas e os idiomas dela (T-196 T4). Todos os itens guardam o mesmo. */
function gruposComPrazo(orc: OrcamentoGravavel): { itens: number[]; prazo: PrazoDaOpcao }[] {
  return gruposDasOpcoes(orc.itens, orc.opcoesPorServico).map((itens) => ({
    itens,
    prazo: orc.itens[itens[0]].prazoDaOpcao,
  }))
}

function linhasDasOpcoes(
  orc: OrcamentoGravavel,
  tipo: PrazoTipo | null,
  ctx: ContextoDoPrazo,
  diasLegado: number | null,
): LinhaDaOpcao[] {
  if (!ehIdealOuFatal(tipo)) return []
  const dominio = orc.itens.map(itemDoDominio)
  return gruposComPrazo(orc).map(({ itens, prazo: p }, indice) => {
    const sugestao = sugerirComSeguranca(
      itens.map((n) => itemParaPrazo(orc.itens[n], ctx.catalogo)),
      ctx,
    )
    return {
      indice,
      rotulo: rotuloDaOpcao(dominio, itens, indice),
      sugestao,
      textoSugestao: sugestao.tipo === 'calculada' ? `sugestão: ${rotuloDiasUteis(sugestao.total)}` : null,
      decomposicao: decomposicaoSugestao(sugestao),
      dias: p.dias,
      manual: p.manual,
      data: p.data,
      clienteDias: p.clienteDias,
      textoCliente: textoPrazoCliente(
        { tipo, prazoDias: p.dias, prazo: p.data, prazoHora: null, soInterpretacao: false, diasLegado },
        ctx.parametros,
      ),
    }
  })
}

/**
 * Tudo que a seção de prazo mostra, a partir do que está guardado no estado (R1–R15). Não recalcula o prazo
 * guardado: quem o mantém em dia é `sincronizarPrazo`. Lança `RangeError` se a configuração do prazo for inválida.
 */
export function situacaoDoPrazo(orc: OrcamentoGravavel, ctx: ContextoDoPrazo): SituacaoDoPrazo {
  validarParametros(ctx.parametros)
  const itens = itensParaPrazo(orc, ctx.catalogo)
  const soInterpretacao = ehSoInterpretacao(itens)
  const comOpcoes = opcoesAtivas(orc.comOpcoes, orc.itens, orc.opcoesPorServico)
  const sugestao = sugerirComSeguranca(itens, ctx)
  const dataSugerida = sugestao.tipo === 'calculada' ? sugestao.data : null
  const tipo = orc.prazoTipo

  let botaoUsar: SituacaoDoPrazo['botaoUsar'] = null
  if (!comOpcoes && sugestao.tipo === 'calculada') {
    if (ehIdealOuFatal(tipo) && orc.prazoDias !== sugestao.total)
      botaoUsar = { rotulo: `Usar ${rotuloDiasUteis(sugestao.total)}`, tipo: 'dias' }
    if (tipo === 'data' && orc.prazo !== sugestao.data)
      botaoUsar = { rotulo: `Usar ${formatarData(sugestao.data)}`, tipo: 'data' }
  }

  const diasLegado = diasLegadoDoOrcamento(orc, ctx.calendario)
  let textoCliente: string | null = null
  if (!soInterpretacao && tipo && !(comOpcoes && ehIdealOuFatal(tipo)))
    textoCliente = textoPrazoCliente(
      { tipo, prazoDias: orc.prazoDias, prazo: orc.prazo, prazoHora: orc.prazoHora, soInterpretacao, diasLegado },
      ctx.parametros,
    )

  const sugeridaOuPrazo = orc.prazo ?? dataSugerida
  const fornecedores = soInterpretacao ? [] : linhasDosFornecedores(orc, ctx, comOpcoes)
  // Com opções, só conta a opção cuja própria sugestão é "tradutor externo".
  const stale = comOpcoes
    ? gruposComPrazo(orc).some(
        ({ itens: doGrupo, prazo }) =>
          !prazo.manual &&
          prazo.dias !== null &&
          sugerirComSeguranca(
            doGrupo.map((n) => itens[n]),
            ctx,
          ).tipo === 'manual_fornecedor',
      )
    : !orc.prazoManual && orc.prazoDias !== null

  return {
    soInterpretacao,
    comOpcoes,
    sugestao,
    textoSugestao: textoSugestao(sugestao),
    decomposicao: decomposicaoSugestao(sugestao),
    dataSugerida,
    botaoUsar,
    textoCliente,
    dataInterna: ehIdealOuFatal(tipo) ? orc.prazo : null,
    porOpcao: comOpcoes && !soInterpretacao ? linhasDasOpcoes(orc, tipo, ctx, diasLegado) : [],
    avisoFeriado: avisoFeriados(ctx.hoje, sugeridaOuPrazo, ctx.calendario),
    alertaAntesDaSugestao: alertaPrazoAntesDaSugestao(orc.prazo, dataSugerida, comOpcoes),
    fornecedores,
    confirmarComFornecedor: sugestao.tipo === 'manual_fornecedor' && ehIdealOuFatal(tipo) && stale,
  }
}

// ---------------------------------------------------------------------------
// Manter o prazo guardado em dia

function mesmoPrazoDaOpcao(a: PrazoDaOpcao, b: PrazoDaOpcao): boolean {
  return a.dias === b.dias && a.data === b.data && a.clienteDias === b.clienteDias && a.manual === b.manual
}

/** Troca só o `prazoDaOpcao` dos itens que mudaram; os outros continuam o mesmo objeto. */
function comPrazosDasOpcoes(itens: ItemGravavel[], novos: readonly PrazoDaOpcao[]): ItemGravavel[] {
  return itens.map((it, i) => (mesmoPrazoDaOpcao(it.prazoDaOpcao, novos[i]) ? it : { ...it, prazoDaOpcao: novos[i] }))
}

/** Aplica a mudança do orçamento e dos itens; devolve o próprio estado se nada mudou de verdade. */
function comMudanca(
  estado: EstadoDoFormulario,
  mudanca: Partial<OrcamentoGravavel>,
  itens?: ItemGravavel[],
): EstadoDoFormulario {
  const { orc } = estado
  const chaves = Object.keys(mudanca) as (keyof OrcamentoGravavel)[]
  const orcMudou = chaves.some((k) => orc[k] !== mudanca[k])
  const itensMudaram = !!itens && itens.some((it, i) => it !== orc.itens[i])
  if (!orcMudou && !itensMudaram) return estado
  return { ...estado, orc: { ...orc, ...mudanca, ...(itensMudaram && itens ? { itens } : {}) } }
}

function prazoDaOpcaoVazio(): PrazoDaOpcao {
  return { ...PRAZO_DA_OPCAO_VAZIO }
}

/**
 * Mantém os dias e as datas coerentes com o resto do orçamento (R6, R11, R16). Devolve o mesmo objeto quando
 * nada muda.
 * - Só Interpretação: zera dias, prazo do cliente e "digitado" (o tipo, a data e a hora são de `prepararParaSalvar`).
 * - Sem tipo: nada.
 * - Ideal e fatal sem opções: os dias acompanham a sugestão até serem digitados; a data é contada de hoje.
 * - Ideal e fatal com opções: cada opção segue a sugestão dela; o prazo geral é a maior data.
 * - Data: prazo e prazo do cliente são a data; sem dias e sem prazo de opção.
 */
export function sincronizarPrazo(estado: EstadoDoFormulario, ctx: ContextoDoPrazo): EstadoDoFormulario {
  try {
    return sincronizar(estado, ctx)
  } catch (erro) {
    // Configuração do prazo inválida: não mexe no prazo guardado (a tela avisa).
    if (erro instanceof RangeError) return estado
    throw erro
  }
}

function sincronizar(estado: EstadoDoFormulario, ctx: ContextoDoPrazo): EstadoDoFormulario {
  const { orc } = estado
  const itens = itensParaPrazo(orc, ctx.catalogo)
  if (ehSoInterpretacao(itens)) {
    return comMudanca(
      estado,
      { prazoDias: null, prazoCliente: null, prazoClienteDias: null, prazoManual: false },
      comPrazosDasOpcoes(
        orc.itens,
        orc.itens.map(() => prazoDaOpcaoVazio()),
      ),
    )
  }
  const tipo = orc.prazoTipo
  if (!tipo) return estado

  if (tipo === 'data') {
    const data = orc.prazo && dataEhValida(orc.prazo) ? orc.prazo : null
    const hora = orc.prazoHora && HORA.test(orc.prazoHora) ? orc.prazoHora : null
    return comMudanca(
      estado,
      {
        prazo: data,
        prazoHora: hora,
        prazoDias: null,
        prazoCliente: data,
        prazoClienteDias: null,
        prazoManual: false,
      },
      comPrazosDasOpcoes(
        orc.itens,
        orc.itens.map(() => prazoDaOpcaoVazio()),
      ),
    )
  }

  if (opcoesAtivas(orc.comOpcoes, orc.itens, orc.opcoesPorServico)) {
    const base = baseDeContagem(ctx.hoje, ctx.calendario)
    const grupos = gruposComPrazo(orc)
    const r = prazosDasOpcoes(
      grupos.map((g) => ({
        itens: g.itens.map((n) => itens[n]),
        manual: g.prazo.manual,
        diasInformados: g.prazo.dias,
      })),
      tipo,
      ctx.parametros,
      ctx.hoje,
      ctx.calendario,
    )
    const novos = grupos.map((g, i): PrazoDaOpcao => {
      const o = r.opcoes[i]
      return {
        dias: o.dias,
        data: o.prazo,
        clienteDias: o.clienteDias,
        manual: g.prazo.manual && diasValidos(g.prazo.dias) !== null,
      }
    })
    let prazoCliente: DataISO | null = null
    for (const p of novos) {
      if (p.clienteDias === null) continue
      const d = somarDiasUteis(base, p.clienteDias, ctx.calendario)
      if (!prazoCliente || d > prazoCliente) prazoCliente = d
    }
    return comMudanca(
      estado,
      {
        prazo: r.prazoGeral,
        prazoHora: null,
        prazoDias: null,
        prazoCliente,
        prazoClienteDias: null,
        prazoManual: false,
      },
      comPrazosDasOpcoes(
        orc.itens,
        orc.itens.map((_, n) => novos[grupos.findIndex((g) => g.itens.includes(n))]),
      ),
    )
  }

  const sugestao = sugerirComSeguranca(itens, ctx)
  const manual = orc.prazoManual && diasValidos(orc.prazoDias) !== null
  const dias = diasDoPrazo({ manual, diasInformados: orc.prazoDias }, sugestao)
  const datas = datasDoPrazo({ tipo, dias, data: null, hora: null }, ctx.parametros, ctx.hoje, ctx.calendario)
  return comMudanca(estado, { ...datas, prazoManual: manual })
}

// ---------------------------------------------------------------------------
// Ações da seção (cada uma termina em `sincronizarPrazo`)

const semAviso = (estado: EstadoDoFormulario): ResultadoDaAcao => ({ estado, aviso: null })

/**
 * R1, R2: escolher o tipo. Ideal e fatal voltam a acompanhar a sugestão (zera o "digitado à mão", inclusive nas
 * opções); "Data" abre o campo com a última data digitada nesta janela (`dataLembrada`) ou vazio.
 */
export function escolherTipoDePrazo(
  estado: EstadoDoFormulario,
  tipo: PrazoTipo,
  ctx: ContextoDoPrazo,
  dataLembrada: DataISO | null,
): ResultadoDaAcao {
  const { orc } = estado
  if (tipo === 'data') {
    if (orc.prazoTipo === 'data') return semAviso(estado)
    const prontoParaData = comMudanca(estado, {
      prazoTipo: 'data',
      prazo: dataLembrada,
      prazoCliente: dataLembrada,
      prazoDias: null,
      prazoClienteDias: null,
      prazoManual: false,
    })
    return semAviso(sincronizarPrazo(prontoParaData, ctx))
  }
  const zerado = comMudanca(
    estado,
    {
      prazoTipo: tipo,
      prazo: null,
      prazoHora: null,
      prazoDias: null,
      prazoCliente: null,
      prazoClienteDias: null,
      prazoManual: false,
    },
    comPrazosDasOpcoes(
      orc.itens,
      orc.itens.map(() => prazoDaOpcaoVazio()),
    ),
  )
  return semAviso(sincronizarPrazo(zerado, ctx))
}

/** R6: dias digitados (ideal e fatal, sem opções). Vazio, 0, negativo ou fração = volta a acompanhar a sugestão. */
export function digitarDiasDoPrazo(
  estado: EstadoDoFormulario,
  dias: number | null,
  ctx: ContextoDoPrazo,
): ResultadoDaAcao {
  const { orc } = estado
  if (!ehIdealOuFatal(orc.prazoTipo) || opcoesAtivas(orc.comOpcoes, orc.itens, orc.opcoesPorServico))
    return semAviso(estado)
  const valido = diasValidos(dias)
  const novo = comMudanca(estado, { prazoManual: valido !== null, prazoDias: valido })
  return semAviso(sincronizarPrazo(novo, ctx))
}

/** R11: dias digitados da opção `n`; vazio ou inválido = a opção volta a acompanhar a sugestão dela. */
export function digitarDiasDaOpcao(
  estado: EstadoDoFormulario,
  n: number,
  dias: number | null,
  ctx: ContextoDoPrazo,
): ResultadoDaAcao {
  const { orc } = estado
  const grupo = gruposComPrazo(orc)[n]
  if (!grupo || !ehIdealOuFatal(orc.prazoTipo) || !opcoesAtivas(orc.comOpcoes, orc.itens, orc.opcoesPorServico))
    return semAviso(estado)
  const valido = diasValidos(dias)
  const prazoDaOpcao: PrazoDaOpcao = { ...grupo.prazo, dias: valido, manual: valido !== null }
  const novo = comMudanca(
    estado,
    {},
    orc.itens.map((x, i) => (grupo.itens.includes(i) ? { ...x, prazoDaOpcao } : x)),
  )
  return semAviso(sincronizarPrazo(novo, ctx))
}

/** Ano mínimo de uma data digitada: antes disso é o ano ainda sendo digitado. */
const ANO_MINIMO_DIGITADO = '2000'

/**
 * T-190: a data do campo digitável. Enquanto o ano é digitado, o navegador informa uma data a cada tecla
 * ('0002-12-28', '0020-12-28', '0202-12-28'): só vale a data que existe e com ano a partir de 2000.
 */
export function dataDigitadaCompleta(texto: string): DataISO | null {
  return dataEhValida(texto) && texto >= ANO_MINIMO_DIGITADO ? texto : null
}

/** R9: data exigida pelo cliente. Prazo e prazo do cliente são a mesma data. */
export function digitarDataDoPrazo(
  estado: EstadoDoFormulario,
  data: DataISO | null,
  ctx: ContextoDoPrazo,
): ResultadoDaAcao {
  if (estado.orc.prazoTipo !== 'data') return semAviso(estado)
  const valida = data ? dataDigitadaCompleta(data) : null
  return semAviso(sincronizarPrazo(comMudanca(estado, { prazo: valida, prazoCliente: valida }), ctx))
}

/** R9: horário do prazo (só no tipo data). Hora inválida vira "sem horário". */
export function definirHoraDoPrazo(estado: EstadoDoFormulario, hora: string | null): ResultadoDaAcao {
  if (estado.orc.prazoTipo !== 'data') return semAviso(estado)
  return semAviso(comMudanca(estado, { prazoHora: hora && HORA.test(hora) ? hora : null }))
}

/** R9: "Sem horário definido". Marcar tira a hora; desmarcar mantém a hora digitada ou põe a hora padrão. */
export function alternarSemHorario(
  estado: EstadoDoFormulario,
  sem: boolean,
  parametros: ParametrosPrazo,
): ResultadoDaAcao {
  if (estado.orc.prazoTipo !== 'data') return semAviso(estado)
  const hora = sem ? null : horaAoDefinirHorario(estado.orc.prazoHora, parametros)
  return semAviso(comMudanca(estado, { prazoHora: hora }))
}

/**
 * R4: "Usar N dias úteis" (ideal e fatal: volta a acompanhar) ou "Usar DD/MM/AAAA" (data: aplica a data sugerida;
 * `dataAutomatica` é a data aplicada, para a seção lembrar e acompanhá-la depois, R10). Sem sugestão com número
 * ou com opções, nada muda.
 */
export function usarSugestaoDoPrazo(
  estado: EstadoDoFormulario,
  ctx: ContextoDoPrazo,
): { resultado: ResultadoDaAcao; dataAutomatica: DataISO | null } {
  const { orc } = estado
  const nada = { resultado: semAviso(estado), dataAutomatica: null }
  if (opcoesAtivas(orc.comOpcoes, orc.itens, orc.opcoesPorServico)) return nada
  const sugestao = sugerirComSeguranca(itensParaPrazo(orc, ctx.catalogo), ctx)
  if (sugestao.tipo !== 'calculada') return nada
  if (ehIdealOuFatal(orc.prazoTipo)) {
    const novo = comMudanca(estado, { prazoManual: false, prazoDias: null })
    return { resultado: semAviso(sincronizarPrazo(novo, ctx)), dataAutomatica: null }
  }
  if (orc.prazoTipo === 'data') {
    const novo = comMudanca(estado, { prazo: sugestao.data, prazoCliente: sugestao.data })
    return { resultado: semAviso(sincronizarPrazo(novo, ctx)), dataAutomatica: sugestao.data }
  }
  return nada
}

/**
 * R10: no tipo data, a data acompanha a sugestão enquanto for igual à última sugestão aplicada. Se a pessoa
 * digitou outra data, nada muda. `aviso` é a frase do aviso rápido quando a data mudou.
 */
export function acompanharDataDaSugestao(
  estado: EstadoDoFormulario,
  ultimaAutomatica: DataISO | null,
  ctx: ContextoDoPrazo,
): { estado: EstadoDoFormulario; ultimaAutomatica: DataISO | null; aviso: string | null } {
  const { orc } = estado
  const parado = { estado, ultimaAutomatica, aviso: null }
  if (orc.prazoTipo !== 'data' || opcoesAtivas(orc.comOpcoes, orc.itens, orc.opcoesPorServico)) return parado
  const sugestao = sugerirComSeguranca(itensParaPrazo(orc, ctx.catalogo), ctx)
  if (sugestao.tipo !== 'calculada') return parado
  const a = acompanharSugestao(orc.prazo, ultimaAutomatica, sugestao.data)
  if (!a.atualizado) return parado
  return {
    estado: sincronizarPrazo(comMudanca(estado, { prazo: a.data, prazoCliente: a.data }), ctx),
    ultimaAutomatica: a.ultimoAutomatico,
    aviso: a.mensagem,
  }
}

/**
 * Texto do campo de dias úteis: enquanto a pessoa edita, o que ela digitou (inclusive vazio, sem voltar na hora
 * para a sugestão); fora da edição, o valor guardado (R6).
 */
export function textoDoCampoDeDias(editando: string | null, valor: number | null): string {
  return editando ?? (valor === null ? '' : String(valor))
}
