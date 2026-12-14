/**
 * Baixa sem nota (T-168; respostas da Fernanda na 4ª rodada, esclarecimentos de 11/12): o cliente pagou e não precisa de
 * nota. O financeiro dá a baixa, o job sai de "A faturar" e ganha a marca "Pago sem nota", que tem filtro em "Pagos".
 * Funções puras, sem banco e sem tela.
 *
 * Espelho das funções do banco da parte 3 (`dar_baixa_sem_nota`, `estornar_baixa_sem_nota`): mesmas regras e mesmas
 * frases. Mudar um lado exige mudar o outro.
 *
 * Regras provisórias (rodada 5 com a Fernanda; cada uma num ponto só):
 * - P-168-04: a baixa QUITA o job: grava um recebimento com o saldo (se houver) e a marca; job já pago só recebe a marca.
 *   Não há baixa parcial sem nota (`validarBaixaSemNota`: o valor é sempre o saldo).
 * - P-168-05: vale para job ativo, com valor, de empresa com nota ou invoice, sem nota em vigor, já liberado ou de
 *   cliente que paga antes (`baixaSemNotaCabe`).
 * - P-168-06 (pergunta e): estornar a baixa: coordenação e financeiro, como os demais estornos.
 * - P-168-08: o filtro "Só pagos sem nota" age sobre a lista "Pagos"; "Pago sem nota" é texto, não é clicável.
 */

import type { DataISO } from './diasUteis'
import { dataEhValida } from './diasUteis'
import type { Centavos } from './dinheiro'
import type { Perfil } from './equipe'
import { podeEstornar } from './estorno'
import { type JobFinanceiro, notasEmVigorDoJob, type SituacaoFinanceira } from './financeiro'
import {
  DATA_MAIS_ANTIGA_DO_PAGAMENTO,
  MSG_DATA_MUITO_ANTIGA,
  MSG_DATA_NO_FUTURO,
  MSG_ESCOLHA_A_FORMA,
  MSG_INFORME_A_DATA,
} from './recebimentos'

// ---------------------------------------------------------------------------
// Quem pode

/** Só o financeiro dá baixa sem nota (resposta 3 da 4ª rodada: "só o Vieira"). */
export const PERFIS_DA_BAIXA_SEM_NOTA: readonly Perfil[] = ['financeiro']

/** Provisório P-168-06: estornar a baixa é como os demais estornos (docs/07 "Decisões"). */
export const PERFIS_DO_ESTORNO_DA_BAIXA: readonly Perfil[] = ['coordenacao', 'financeiro']

export function podeDarBaixaSemNota(perfil: Perfil | null | undefined): boolean {
  return !!perfil && PERFIS_DA_BAIXA_SEM_NOTA.includes(perfil)
}

export function podeEstornarBaixa(perfil: Perfil | null | undefined): boolean {
  return !!perfil && PERFIS_DO_ESTORNO_DA_BAIXA.includes(perfil)
}

/**
 * Estornar um pagamento do job: quem estorna recebimentos, e só sem baixa sem nota em vigor. Com a baixa, o banco recusa
 * o estorno de qualquer pagamento do job (regra provisória de 14/12, gatilho `recebimentos_da_baixa`): a tela não mostra
 * o botão; estorna-se a baixa antes.
 */
export function podeEstornarPagamento(perfil: Perfil | null | undefined, baixaSemNota: boolean | undefined): boolean {
  return podeEstornar(perfil ?? null) && baixaSemNota !== true
}

// ---------------------------------------------------------------------------
// Quando pode

/** Frases da recusa, as mesmas do banco (`dar_baixa_sem_nota`, parte 3). */
export const MSG_BAIXA = {
  inativo: 'Este job não está mais ativo.',
  semCobranca: 'Trabalho sem cobrança não tem baixa.',
  pessoaFisica: 'Pessoa física não recebe nota: registre o pagamento.',
  semEmissao: 'Cliente sem emissão de nota: registre o pagamento.',
  comNota: 'Este job já tem nota emitida: estorne a nota antes.',
  jaPagoSemNota: 'Este job já foi pago sem nota.',
  naoLiberado: 'A baixa sem nota é para job já liberado ou de cliente que paga antes.',
} as const

export type CabeBaixaSemNota = { ok: true } | { ok: false; mensagem: string }

/**
 * Provisório P-168-05. O job aceita a baixa sem nota? A primeira recusa que servir vale, na ordem do banco:
 * 1) job cancelado ou com aprovação desfeita (`ativo` falso);
 * 2) valor zero (trabalho sem cobrança);
 * 3) cliente pessoa física; 4) cliente "sem emissão" (os dois não pedem nota: o pagamento entra pelo registro comum);
 * 5) alguma nota ou invoice em vigor, mesmo que só de uma parcela (estorne a nota antes);
 * 6) baixa sem nota já em vigor;
 * 7) ainda não liberado, salvo cliente que paga antes (os casos em que o job está ou vai estar em "A faturar").
 * Invoice de empresa de fora aceita.
 * As notas em vigor saem do próprio job (`notasEmVigorDoJob`: a lista `notas`, senão a `nota`), não de uma contagem
 * à parte: a leitura precisa preencher `nota`/`notas` com as notas e invoices NÃO estornadas.
 * Esta função só decide se o botão aparece. EXIGÊNCIA PARA A PARTE 3 (banco): `dar_baixa_sem_nota` refaz todas estas
 * conferências por conta própria, sob a trava do job (`job_travar`), contando as notas em vigor direto em
 * `documento_fiscal_jobs` (não confia em nada que venha da tela), e o gatilho de `documento_fiscal_jobs` recusa nota
 * nova enquanto houver baixa em vigor (P-168-07).
 */
export function baixaSemNotaCabe(job: JobFinanceiro): CabeBaixaSemNota {
  if (!job.ativo) return { ok: false, mensagem: MSG_BAIXA.inativo }
  if (job.total.centavos <= 0) return { ok: false, mensagem: MSG_BAIXA.semCobranca }
  if (job.clientePessoaFisica) return { ok: false, mensagem: MSG_BAIXA.pessoaFisica }
  if (job.documentoFiscal === 'sem') return { ok: false, mensagem: MSG_BAIXA.semEmissao }
  if (notasEmVigorDoJob(job).length > 0) return { ok: false, mensagem: MSG_BAIXA.comNota }
  if (job.baixaSemNota === true) return { ok: false, mensagem: MSG_BAIXA.jaPagoSemNota }
  if (job.liberadoEm === null && job.condicao.modo !== 'antecipado')
    return { ok: false, mensagem: MSG_BAIXA.naoLiberado }
  return { ok: true }
}

// ---------------------------------------------------------------------------
// O que se digita

/** Tamanho máximo da observação (motivo) da baixa; a coluna do banco tem o mesmo limite. */
export const MOTIVO_DA_BAIXA_MAXIMO = 500

export const MSG_MOTIVO_LONGO = `A observação pode ter até ${MOTIVO_DA_BAIXA_MAXIMO} caracteres.`

export interface EntradaBaixaSemNota {
  /** Data do pagamento ('YYYY-MM-DD'), como digitada; só conta quando há saldo. */
  data: string
  /** Código de `formas_pagamento` (sugerida `formaPagamentoPadrao()`, P-23); só conta quando há saldo. */
  forma: string
  /** Observação opcional (a Fernanda: motivo não obrigatório). */
  motivo: string
  /** Saldo do job (`saldoDoJob`): é o valor da baixa. Zero = o job já estava pago e só recebe a marca. */
  saldo: Centavos
  hoje: DataISO
}

export interface DadosDaBaixaSemNota {
  /** Data do recebimento; nula quando o saldo é zero (não há recebimento a gravar, a data nem é pedida). */
  data: DataISO | null
  /** Nulo quando o saldo é zero (não há recebimento a gravar). */
  forma: string | null
  /** Nulo quando vazio. */
  motivo: string | null
  /** O saldo inteiro (P-168-04: sem baixa parcial). */
  valor: Centavos
}

export type LeituraBaixaSemNota = { ok: true; dados: DadosDaBaixaSemNota } | { ok: false; mensagens: string[] }

/**
 * Confere a janela "Baixa sem nota". As mensagens vêm todas de uma vez, na ordem da janela: data, forma, observação.
 * - Com saldo (a baixa grava um recebimento): data obrigatória, real, não depois de hoje e não antes de 2020 (as mesmas
 *   frases do registro de pagamento), e forma obrigatória.
 * - Sem saldo (o job já estava pago e só recebe a marca): data e forma não são pedidas nem conferidas e voltam nulas;
 *   o banco não tem onde gravá-las (parte 3), então a janela (parte 4) esconde os dois campos.
 * - Observação opcional: vazia vira nula; até 500 caracteres.
 * - Valor = saldo, sem digitar (P-168-04).
 */
export function validarBaixaSemNota(e: EntradaBaixaSemNota): LeituraBaixaSemNota {
  if (!Number.isSafeInteger(e.saldo) || e.saldo < 0) throw new RangeError(`Saldo inválido: ${e.saldo}`)
  const mensagens: string[] = []

  const comRecebimento = e.saldo > 0
  if (comRecebimento) {
    if (!dataEhValida(e.data)) mensagens.push(MSG_INFORME_A_DATA)
    else if (e.data > e.hoje) mensagens.push(MSG_DATA_NO_FUTURO)
    else if (e.data < DATA_MAIS_ANTIGA_DO_PAGAMENTO) mensagens.push(MSG_DATA_MUITO_ANTIGA)
  }

  const forma = e.forma.trim()
  if (comRecebimento && forma === '') mensagens.push(MSG_ESCOLHA_A_FORMA)

  const motivo = e.motivo.trim()
  if (motivo.length > MOTIVO_DA_BAIXA_MAXIMO) mensagens.push(MSG_MOTIVO_LONGO)

  if (mensagens.length > 0) return { ok: false, mensagens }
  return {
    ok: true,
    dados: {
      data: comRecebimento ? (e.data as DataISO) : null,
      forma: comRecebimento ? forma : null,
      motivo: motivo === '' ? null : motivo,
      valor: e.saldo,
    },
  }
}

// ---------------------------------------------------------------------------
// O que se lê do banco (parte 3)

/** Linha de `baixas_sem_nota` como as leituras das listas a embutem no job (só o que decide se está em vigor). */
export interface LinhaBaixaSemNota {
  estornado_em: string | null
}

/**
 * O job tem baixa sem nota em vigor? Verdadeiro com ao menos uma linha não estornada (o banco garante no máximo uma).
 * Lista ausente (perfil que não lê a tabela, leitura sem a baixa) = falso.
 */
export function baixaEmVigor(linhas: readonly LinhaBaixaSemNota[] | null | undefined): boolean {
  return (linhas ?? []).some((b) => b.estornado_em === null)
}

// ---------------------------------------------------------------------------
// Como aparece

export const ROTULO_PAGO_SEM_NOTA = 'Pago sem nota'

/** "Pago" de job com baixa sem nota em vigor vira "Pago sem nota"; as demais situações ficam iguais. */
export function rotuloDaSituacao(
  situacao: SituacaoFinanceira | null,
  baixaSemNota: boolean | undefined,
): SituacaoFinanceira | typeof ROTULO_PAGO_SEM_NOTA | null {
  return situacao === 'Pago' && baixaSemNota === true ? ROTULO_PAGO_SEM_NOTA : situacao
}

/** Provisório P-168-08: o filtro "Só pagos sem nota" da lista "Pagos"; mantém a ordem. */
export function soPagosSemNota<J extends { baixaSemNota?: boolean }>(jobs: readonly J[]): J[] {
  return jobs.filter((j) => j.baixaSemNota === true)
}
