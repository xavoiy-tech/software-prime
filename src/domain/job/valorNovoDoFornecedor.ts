/**
 * O valor novo do fornecedor ao tirar arquivo de etapa ou idioma de preço fechado (T-196, entrega C; D7 e D8, resposta 3
 * da Fernanda de 30/12/2026). A janela "Tirar do job" pede o valor novo ou aceita "Ainda não tenho o valor novo": aí o
 * arquivo sai, o valor antigo fica provisório e a pendência aparece até alguém confirmar ou atualizar o valor.
 *
 * "Preço fechado" é o idioma em cotação: o valor do fornecedor ou, sem fornecedor, o que a equipe digitou (T-167).
 * O preço ao cliente sai do valor do fornecedor pela conta de sempre (acréscimo da cotação). A pendência é só um aviso:
 * nunca impede "Cliente aprovou" nem liberar. Quem informa e confirma: `PERFIS_DA_MUDANCA`; o financeiro só vê.
 */

import type { Centavos } from '../dinheiro'
import { formatarDinheiro, lerCampoValor } from '../formato'
import type { OrcamentoGravavel } from '../orcamento/gravacao'

export interface EtapaDePrecoFechado {
  itemId: string
  destinoId: string
  /** "2. Etapa 2 · Versão Simples · Português → Alemão". */
  rotulo: string
  /** O valor que vale hoje (do fornecedor ou da equipe), sempre maior que zero. */
  valorHoje: Centavos
  /** Fornecedor da cotação; nulo = cotação sem nome ou valor da equipe. */
  fornecedorId: string | null
  /** O valor é o que a equipe digitou, sem fornecedor (T-167). */
  daEquipe: boolean
}

/** O que a pessoa disse de cada idioma: o valor novo (em centavos) ou que ainda não o tem. */
export type ValorNovoInformado = Centavos | 'pendente'

export const CAIXA_SEM_VALOR_NOVO = 'Ainda não tenho o valor novo'
export const MSG_VALOR_NOVO_VAZIO = `Informe o valor novo ou marque "${CAIXA_SEM_VALOR_NOVO}".`
export const MSG_VALOR_NOVO_ZERO = 'O valor novo precisa ser maior que zero.'
export const MSG_VALOR_NOVO_INVALIDO = 'Valor inválido.'

/** O rótulo do campo: "Valor novo de Ana Souza", "Valor novo do fornecedor" ou "Valor novo da equipe". */
export function rotuloDoValorNovo(
  etapa: Pick<EtapaDePrecoFechado, 'daEquipe' | 'rotulo'>,
  fornecedor: string | null,
  unica: boolean,
): string {
  const quem = etapa.daEquipe ? 'da equipe' : fornecedor ? `de ${fornecedor}` : 'do fornecedor'
  return `Valor novo ${quem}${unica ? '' : `: ${etapa.rotulo}`}`
}

/** Lê o valor digitado ("300" ou "R$ 1.234,50"): maior que zero, até 2 casas. A mesma regra do banco (`retirar_do_job`). */
export function lerValorNovo(texto: string): { ok: true; valor: Centavos } | { ok: false; mensagem: string } {
  const lido = lerCampoValor(texto)
  if (!lido.valido) return { ok: false, mensagem: MSG_VALOR_NOVO_INVALIDO }
  if (lido.centavos === null) return { ok: false, mensagem: MSG_VALOR_NOVO_VAZIO }
  return lido.centavos > 0 ? { ok: true, valor: lido.centavos } : { ok: false, mensagem: MSG_VALOR_NOVO_ZERO }
}

/** O que está na janela, por idioma: a caixa marcada vale mais que o campo; campo vazio ou recusado fica fora do mapa. */
export function valoresNovosDigitados(
  etapas: readonly EtapaDePrecoFechado[],
  textos: Readonly<Record<string, string>>,
  semValor: ReadonlySet<string>,
): Map<string, ValorNovoInformado> {
  const novos = new Map<string, ValorNovoInformado>()
  for (const { destinoId } of etapas) {
    if (semValor.has(destinoId)) {
      novos.set(destinoId, 'pendente')
      continue
    }
    const lido = lerValorNovo(textos[destinoId] ?? '')
    if (lido.ok) novos.set(destinoId, lido.valor)
  }
  return novos
}

export type ConferenciaDosValoresNovos =
  | { ok: true; valores: Map<string, ValorNovoInformado> }
  | { ok: false; mensagem: string }

/** Cada idioma de preço fechado com o valor novo ou "pendente"; faltando um, recusa (o sistema não chuta). */
export function conferirValoresNovos(
  etapas: readonly EtapaDePrecoFechado[],
  informados: ReadonlyMap<string, ValorNovoInformado> | undefined,
): ConferenciaDosValoresNovos {
  const valores = new Map<string, ValorNovoInformado>()
  for (const e of etapas) {
    const v = informados?.get(e.destinoId)
    if (v === undefined) return { ok: false, mensagem: `${MSG_VALOR_NOVO_VAZIO} (${e.rotulo})` }
    if (v !== 'pendente') {
      if (!Number.isSafeInteger(v)) return { ok: false, mensagem: MSG_VALOR_NOVO_INVALIDO }
      if (v <= 0) return { ok: false, mensagem: MSG_VALOR_NOVO_ZERO }
    }
    valores.set(e.destinoId, v)
  }
  return { ok: true, valores }
}

/** O pedido com os valores novos: no fornecedor ou, sem ele, no valor da equipe. "Pendente" mantém o de hoje. */
export function comValoresNovos(
  pedido: OrcamentoGravavel,
  etapas: readonly EtapaDePrecoFechado[],
  valores: ReadonlyMap<string, ValorNovoInformado>,
): OrcamentoGravavel {
  const porDestino = new Map(etapas.map((e) => [e.destinoId, e]))
  return {
    ...pedido,
    itens: pedido.itens.map((it) => ({
      ...it,
      destinos: it.destinos.map((d) => {
        const etapa = porDestino.get(d.id)
        const valor = valores.get(d.id)
        if (!etapa || !d.cotacao || valor === undefined || valor === 'pendente') return d
        return {
          ...d,
          cotacao: etapa.daEquipe
            ? { ...d.cotacao, valorClienteManual: valor }
            : { ...d.cotacao, fornecedorValor: valor },
        }
      }),
    })),
  }
}

// ---------------------------------------------------------------------------
// A pendência (`job_valores_pendentes`)

export type ResolucaoDoValor = 'confirmado' | 'atualizado' | 'saiu'

export interface ValorPendente {
  id: string
  jobId: string
  destinoId: string
  /** O valor antigo, que segue valendo até alguém confirmar ou atualizar. */
  valorMantido: Centavos
  daEquipe: boolean
  /** Nula enquanto em aberto. */
  resolucao: ResolucaoDoValor | null
}

export type SituacaoDoValorPendente =
  | { tipo: 'a-confirmar' }
  /** A mudança guardada já traz outro valor: a pendência fecha no "Cliente aprovou". */
  | { tipo: 'aguardando-cliente'; valorNovo: Centavos }
  | { tipo: 'resolvida' }

/** O valor em cotação do idioma num pedido (o do fornecedor ou o da equipe); nulo sem valor ou sem o idioma. */
function valorNoPedido(pedido: OrcamentoGravavel, destinoId: string): Centavos | null {
  const c = pedido.itens.flatMap((i) => i.destinos).find((d) => d.id === destinoId)?.cotacao
  if (!c) return null
  return c.fornecedorValor ?? (c.fornecedorId ? null : c.valorClienteManual)
}

/** `proposta`: o pedido da mudança guardada em "Mudar o pedido"; nula sem ela. */
export function situacaoDoValorPendente(
  pendencia: Pick<ValorPendente, 'destinoId' | 'valorMantido' | 'resolucao'>,
  proposta: OrcamentoGravavel | null,
): SituacaoDoValorPendente {
  if (pendencia.resolucao !== null) return { tipo: 'resolvida' }
  const valorNovo = proposta ? valorNoPedido(proposta, pendencia.destinoId) : null
  return valorNovo !== null && valorNovo !== pendencia.valorMantido
    ? { tipo: 'aguardando-cliente', valorNovo }
    : { tipo: 'a-confirmar' }
}

/** O aviso de um job com valor em aberto: "Valor do fornecedor a confirmar" (ou "da equipe", se só houver dela). */
export function textoDoValorAConfirmar(pendencias: readonly Pick<ValorPendente, 'daEquipe'>[]): string | null {
  if (!pendencias.length) return null
  return `Valor ${pendencias.every((p) => p.daEquipe) ? 'da equipe' : 'do fornecedor'} a confirmar`
}

/** O aviso de cada job com valor em aberto (`textoDoValorAConfirmar`), para as listas. */
export function avisosPorJob(pendencias: readonly Pick<ValorPendente, 'jobId' | 'daEquipe'>[]): Map<string, string> {
  const porJob = new Map<string, Pick<ValorPendente, 'daEquipe'>[]>()
  for (const p of pendencias) porJob.set(p.jobId, [...(porJob.get(p.jobId) ?? []), p])
  return new Map([...porJob].map(([id, lista]) => [id, textoDoValorAConfirmar(lista) ?? '']))
}

/** A linha de cada pendência no bloco "Mudança no pedido". */
export function textoDaPendencia(
  pendencia: Pick<ValorPendente, 'valorMantido' | 'daEquipe'>,
  situacao: SituacaoDoValorPendente,
  onde: { fornecedor: string | null; rotulo: string | null },
): string {
  const quem = [onde.fornecedor, onde.rotulo].filter(Boolean).join(' · ')
  const sufixo = quem ? ` · ${quem}` : ''
  const hoje = formatarDinheiro(pendencia.valorMantido, 'BRL')
  if (situacao.tipo === 'aguardando-cliente') {
    return `Valor novo guardado, aguardando o cliente: de ${hoje} para ${formatarDinheiro(situacao.valorNovo, 'BRL')}${sufixo}`
  }
  return `${textoDoValorAConfirmar([pendencia])}: por enquanto ${hoje}${sufixo}`
}

/** Ao liberar: o aviso e o pedido do segundo clique (a pendência não impede); nulo sem pendência. */
export function avisoAoLiberar(pendencias: readonly Pick<ValorPendente, 'daEquipe'>[]): string | null {
  const valor = textoDoValorAConfirmar(pendencias)
  return valor && `${valor} neste job. Depois de liberado, o valor do job não muda mais.`
}
export const ROTULO_LIBERAR_MESMO_ASSIM = 'Confirmar: liberar mesmo assim'

/** O segundo clique do "Cliente aprovou", com o aviso do que continua a confirmar depois dele. */
export function rotuloDoClienteAprovou(pendencias: readonly Pick<ValorPendente, 'daEquipe'>[]): string {
  const valor = textoDoValorAConfirmar(pendencias)
  return valor ? `Confirmar: cliente aprovou, com ${valor.replace('Valor', 'valor')}` : 'Confirmar: cliente aprovou'
}
