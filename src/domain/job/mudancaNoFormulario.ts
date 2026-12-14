/**
 * "Mudar o pedido" no formulário do orçamento aprovado (T-162, parte C1). Regras puras que a tela usa por cima das de
 * `./mudanca` (parte A): o formulário abre com a proposta guardada por cima do pedido, não tira nenhuma linha que já
 * existe (tirar é por "Tirar do job"), mantém o cabeçalho do pedido fora do preço e manda o arquivo a mais de serviço
 * já começado para um serviço à parte (M10). O banco confere tudo de novo (partes B3 e B5).
 */

import type { Centavos } from '../dinheiro'
import { type DadosSalvarOrcamento, deLinhas, linhasDoEnvio, type OrcamentoGravavel } from '../orcamento/gravacao'
import type { CatalogoIdiomas } from '../orcamento/item'
import type { TotalDoOrcamento } from '../orcamento/opcoes'
import { type ContextoDasRegras, type Falta, faltaAoSalvar, type OrcamentoParaValidar } from '../orcamento/validacao'
import {
  comValorMantido,
  conferirMudanca,
  type EstruturaDoJob,
  encaixarArquivosNovos,
  mudancaDeValorPermitida,
  valorNovoDoJob,
} from './mudanca'

/** A mesma frase de `salvar_orcamento` depois de aprovado (T-162 B2). */
export const MSG_TIRAR_PELO_JOB = "Para tirar um arquivo depois de aprovado, use 'Tirar do job' na janela do job."

/** Linha que avisa, na hora, que o arquivo a mais foi para um serviço à parte (M10). */
export const AVISO_ARQUIVO_EM_SERVICO_A_PARTE =
  'Este serviço já começou: o arquivo a mais entra como serviço à parte, no fim do pedido.'

export const MSG_SEM_CALCULO = 'Não foi possível calcular os valores. Feche e abra de novo.'

/**
 * Os campos de preço do cabeçalho, no formato do formulário: os mesmos de `CAMPOS_DE_PRECO_DO_PEDIDO` (o mínimo do
 * cliente, `valor_minimo`, fica nos marcos e não é editável). Os demais campos do cabeçalho ficam os do pedido.
 */
export const CAMPOS_DE_PRECO_DO_FORMULARIO = [
  'valorPorArquivo',
  'urgente',
  'urgenciaPct',
  'descontoTipo',
  'descontoPct',
  'descontoValor',
  'dispensaMinimo',
  'totalManual',
] as const satisfies readonly (keyof OrcamentoGravavel)[]

/** Ids das linhas do pedido que a mudança não pode tirar: serviços, idiomas, intérpretes, arquivos, dias e páginas. */
export function linhasDoPedido(orc: OrcamentoGravavel): Set<string> {
  const ids = new Set<string>()
  for (const it of orc.itens) {
    ids.add(it.id)
    for (const d of it.destinos) {
      ids.add(d.id)
      for (const p of d.cotacao?.interpretes ?? []) ids.add(p.id)
    }
    for (const a of it.arquivos) ids.add(a.id)
    for (const e of it.eventos) ids.add(e.id)
    for (const p of it.paginasPrevistas) ids.add(p.id)
  }
  return ids
}

/** A proposta tiraria alguma linha que o pedido aprovado tem? */
export function tiraLinhaDoPedido(pedidoAtual: OrcamentoGravavel, orc: OrcamentoGravavel): boolean {
  const ficam = linhasDoPedido(orc)
  return [...linhasDoPedido(pedidoAtual)].some((id) => !ficam.has(id))
}

/**
 * "Todos os arquivos terão o mesmo serviço e o mesmo par de idiomas?" na mudança (revisão C1, item 1): de "Sim" (ou
 * sem resposta) pode ir para "Não", para entrar um serviço a mais (no "Sim", escolher outro serviço troca o do
 * pedido); de "Não" não volta. A resposta "Sim" de novo, antes de guardar, volta à do pedido.
 */
export function mesmoServicoNaMudanca(aprovado: boolean | null, proposto: boolean | null): boolean | null {
  return aprovado === false || proposto === false ? false : aprovado
}

/**
 * O formulário com o cabeçalho do pedido aprovado, menos os campos de preço e o "Não" do mesmo serviço e par
 * (revisão B5, item 1: condição de pagamento, documento fiscal, prazos, observações e o resto ficam como aprovados).
 * Id, versão, marcos e parcelas também são os do pedido.
 */
export function comCabecalhoDoPedido(pedidoAtual: OrcamentoGravavel, orc: OrcamentoGravavel): OrcamentoGravavel {
  const preco: Partial<OrcamentoGravavel> = {}
  for (const campo of CAMPOS_DE_PRECO_DO_FORMULARIO) Object.assign(preco, { [campo]: orc[campo] })
  return {
    ...pedidoAtual,
    ...preco,
    mesmoServicoEPar: mesmoServicoNaMudanca(pedidoAtual.mesmoServicoEPar, orc.mesmoServicoEPar),
    idsDasOpcoes: orc.idsDasOpcoes,
    itens: orc.itens,
  }
}

/**
 * O formulário da mudança: a proposta guardada (envio de `salvar_orcamento`) por cima do pedido; sem proposta, o
 * próprio pedido. Formato estranho: erro (a tela não abre uma proposta que não sabe ler).
 */
export function pedidoComProposta(pedidoAtual: OrcamentoGravavel, proposta: unknown): OrcamentoGravavel {
  if (proposta === null || proposta === undefined) return pedidoAtual
  if (
    typeof proposta !== 'object' ||
    Array.isArray(proposta) ||
    !Array.isArray((proposta as { opcoes?: unknown }).opcoes)
  )
    throw new Error('Dados inválidos (proposta).')
  const lido = deLinhas(
    linhasDoEnvio(proposta as DadosSalvarOrcamento, {
      id: pedidoAtual.id ?? '',
      numero: pedidoAtual.numero,
      atualizadoEm: pedidoAtual.atualizadoEm ?? '',
    }),
  )
  return comCabecalhoDoPedido(pedidoAtual, lido)
}

export type ResultadoNaMudanca =
  | { ok: true; orc: OrcamentoGravavel; servicoAParte: boolean }
  | { ok: false; mensagem: string }

/**
 * Cada alteração do formulário na mudança: recusa a que tira linha do pedido (fica como estava), mantém o cabeçalho
 * do pedido e manda o arquivo a mais de serviço já começado (ou dividido por arquivo, ou que muda as etapas) para um
 * serviço à parte no fim (M10, `encaixarArquivosNovos`). `servicoAParte` diz se isso acabou de acontecer.
 */
export function aplicarNaMudanca({
  pedidoAtual,
  orc,
  estrutura,
  novoId,
}: {
  pedidoAtual: OrcamentoGravavel
  orc: OrcamentoGravavel
  estrutura: EstruturaDoJob
  novoId: () => string
}): ResultadoNaMudanca {
  if (tiraLinhaDoPedido(pedidoAtual, orc)) return { ok: false, mensagem: MSG_TIRAR_PELO_JOB }
  const r = encaixarArquivosNovos({
    pedidoAtual,
    proposta: comCabecalhoDoPedido(pedidoAtual, orc),
    estrutura,
    novoId,
  })
  if (!r.ok) return r
  return { ok: true, orc: r.pedido, servicoAParte: r.pedido.itens.length > orc.itens.length }
}

/** O que o job precisa para conferir o valor da mudança (cópia congelada e financeiro). */
export interface JobNaMudanca {
  /** Valor em vigor do job (a cópia congelada). */
  valor: Centavos
  /** Serviços do job (`itens_aprovados` da cópia). */
  itensDoJob: readonly string[]
  semCobranca: boolean
  /** Diferença mantida por "Manter o valor" (`valorMantidoNoJob`); ausente = zero. */
  valorMantido?: Centavos
}

/**
 * "Guardar mudança": a proposta não tira nada, muda alguma coisa e tem a cotação do que entra a mais
 * (`conferirMudanca`); o valor novo é a conta da aprovação (`valorNovoDoJob`; sem cobrança, zero) e, se muda, o job não
 * pode ter nota, recebimento nem baixa sem nota (M13). Devolve o valor que vai como `p_valor_para`.
 */
export function conferirParaGuardar({
  pedidoAtual,
  proposta,
  total,
  catalogo,
  job,
  estrutura,
}: {
  pedidoAtual: OrcamentoGravavel
  proposta: OrcamentoGravavel
  total: TotalDoOrcamento | null
  catalogo: CatalogoIdiomas
  job: JobNaMudanca
  estrutura: Pick<EstruturaDoJob, 'notaEmVigor' | 'recebidoEmVigor' | 'pagoSemNota'>
}): { ok: true; valorPara: Centavos } | { ok: false; mensagem: string } {
  if (tiraLinhaDoPedido(pedidoAtual, proposta)) return { ok: false, mensagem: MSG_TIRAR_PELO_JOB }
  const c = conferirMudanca({ pedidoAtual, proposta, catalogo })
  if (!c.ok) return c
  if (!total && !job.semCobranca) return { ok: false, mensagem: MSG_SEM_CALCULO }
  // Depois de um "Manter o valor", a diferença mantida vai junto (revisão B5 (2), detalhe 2).
  const valorPara =
    job.semCobranca || !total
      ? 0
      : comValorMantido(
          valorNovoDoJob({ pedido: proposta, total, itensDoJob: job.itensDoJob, semCobranca: false }),
          job.valorMantido ?? 0,
        )
  const permitida = mudancaDeValorPermitida({
    valorDe: job.valor,
    valorPara,
    notaEmVigor: estrutura.notaEmVigor,
    recebidoEmVigor: estrutura.recebidoEmVigor,
    pagoSemNota: estrutura.pagoSemNota,
  })
  if (!permitida.ok) return permitida
  return { ok: true, valorPara }
}

/** Revisão C1, item 2 (T-167, registro b): o primeiro "Guardar mudança" com arquivo a mais e o valor igual avisa. */
export const MSG_REVER_O_VALOR =
  'O valor não mudou com o arquivo a mais: confira as palavras do serviço, a cotação ou o valor fechado.'

/**
 * Arquivo a mais que não muda o valor do job (palavras digitadas para o serviço inteiro, cotação de tradutor de fora,
 * valor fechado): pede para rever o valor antes de guardar. O sistema não inventa preço; quem orça confere.
 * Sem cobrança, o valor é sempre zero e não há o que rever.
 */
export function pedeRevisaoDoValor({
  pedidoAtual,
  proposta,
  valorPara,
  job,
}: {
  pedidoAtual: OrcamentoGravavel
  proposta: OrcamentoGravavel
  valorPara: Centavos
  job: Pick<JobNaMudanca, 'valor' | 'semCobranca'>
}): boolean {
  if (job.semCobranca || valorPara !== job.valor) return false
  const doPedido = new Set(pedidoAtual.itens.flatMap((it) => it.arquivos.map((a) => a.id)))
  return proposta.itens.some((it) => it.arquivos.some((a) => !doPedido.has(a.id)))
}

/**
 * "Descartar mudança": o valor do job pelo pedido como está gravado (já sem o que foi tirado), que vai como
 * `p_valor_para` (o banco só usa quando a mudança tem retirada; `situacaoDepoisDeDescartar`).
 */
export function valorDoPedidoAtual({
  pedidoAtual,
  total,
  job,
}: {
  pedidoAtual: OrcamentoGravavel
  total: TotalDoOrcamento | null
  job: JobNaMudanca
}): Centavos | null {
  if (job.semCobranca) return 0
  if (!total) return null
  const noPedido = new Set(pedidoAtual.itens.map((i) => i.id))
  const itensDoJob = job.itensDoJob.filter((id) => noPedido.has(id))
  if (!itensDoJob.length) return null
  return comValorMantido(
    valorNovoDoJob({ pedido: pedidoAtual, total, itensDoJob, semCobranca: false }),
    job.valorMantido ?? 0,
  )
}

/**
 * A falta que impede "Guardar mudança": só a dos serviços (arquivos, idiomas, valores, formatação). O cabeçalho é o do
 * pedido aprovado e não muda na mudança: cliente, solicitante, consultor e prazos que faltem nele não contam.
 */
export function faltaNaMudanca(validar: OrcamentoParaValidar, regras: ContextoDasRegras): Falta | null {
  const PEDIDO = 'pedido aprovado'
  return faltaAoSalvar(
    {
      ...validar,
      cliente: {
        id: validar.cliente.id ?? PEDIDO,
        nome: validar.cliente.nome.trim() ? validar.cliente.nome : PEDIDO,
        tipo: validar.cliente.tipo,
      },
      solicitante: validar.solicitante?.trim() ? validar.solicitante : PEDIDO,
      consultorId: validar.consultorId ?? PEDIDO,
      prazo: {
        tipo: validar.prazo.tipo ?? 'data',
        data: validar.prazo.data ?? '2000-01-01',
        dataCliente: validar.prazo.dataCliente ?? '2000-01-01',
      },
    },
    regras,
  )
}
