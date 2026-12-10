// Numeração de orçamentos e jobs (T-42, N-10).
// Regras: docs/04 "Numeração", docs/02 "Job", docs/14 §4.19 e §12; protótipo novoNumero l. 879,
// proxOrc l. 883, lbl l. 412, salvaNum l. 1833.
// O número de verdade é sempre o que o banco entrega (proximo_numero). Estas funções só servem à
// tela: mostrar o próximo número previsto, ler o ajuste do último número e montar a identificação.

import { ehTempoEsgotado, MENSAGEM_TEMPO_ESGOTADO } from './tempoMaximo'
import { ehBloqueioDoVerComo, MENSAGEM_VER_COMO } from './verComo'

/** Maior valor aceito para o último número: o banco usa integer e o próximo (último + 1) tem de caber. */
export const ULTIMO_NUMERO_MAXIMO = 2_147_483_646

/**
 * Próximo número que o banco entregaria: o menor número livre entre 1 e o último usado; sem livre,
 * último + 1. Livres acima do último, zero, negativos e repetidos não contam (protótipo l. 879).
 */
export function proximoNumeroPrevisto(ultimo: number, livres: readonly number[]): number {
  let menor: number | null = null
  for (const n of livres) {
    if (!Number.isInteger(n) || n <= 0 || n > ultimo) continue
    if (menor === null || n < menor) menor = n
  }
  return menor ?? ultimo + 1
}

export type LeituraUltimoNumero = { ok: true; valor: number } | { ok: false; erro: string }

const SO_DIGITOS = /^\d+$/
const COM_MILHAR = /^\d{1,3}(\.\d{3})+$/

/**
 * Lê o último número digitado no ajuste: inteiro ≥ 0, com ou sem ponto de milhar ("34.395").
 * Recusa vazio, negativo, decimal, letras e valor grande demais para o banco.
 */
export function lerUltimoNumero(texto: string): LeituraUltimoNumero {
  const t = texto.trim()
  if (t === '') return { ok: false, erro: 'Informe o último número usado.' }
  if (t.startsWith('-')) return { ok: false, erro: 'O número não pode ser negativo.' }
  if (!SO_DIGITOS.test(t) && !COM_MILHAR.test(t)) return { ok: false, erro: 'Informe um número inteiro.' }
  const digitos = t.replaceAll('.', '')
  // Compara pelo tamanho antes de converter, para não perder precisão em números enormes.
  const semZeros = digitos.replace(/^0+(?=\d)/, '')
  if (semZeros.length > String(ULTIMO_NUMERO_MAXIMO).length || Number(semZeros) > ULTIMO_NUMERO_MAXIMO)
    return { ok: false, erro: 'Número grande demais.' }
  return { ok: true, valor: Number(semZeros) }
}

export type TipoDeNumero = 'orcamento' | 'job'

const NOME_DO_TIPO: Readonly<Record<TipoDeNumero, string>> = { orcamento: 'orçamento', job: 'job' }

/**
 * Confere o último número digitado no ajuste antes de gravar (T-42, detalhe 6; N-21): o texto precisa ser um
 * número inteiro válido (`lerUltimoNumero`) e não pode ficar abaixo do maior número já usado. `maiorEmUso` é o
 * maior número que a tela conhece (nulo = nenhum); o banco confere de novo e é a garantia, esta checagem só
 * evita a mensagem em inglês e a ida ao servidor.
 */
export function conferirAjusteDoUltimo(
  texto: string,
  tipo: TipoDeNumero,
  maiorEmUso: number | null,
): LeituraUltimoNumero {
  const lido = lerUltimoNumero(texto)
  if (!lido.ok) return lido
  if (maiorEmUso !== null && lido.valor < maiorEmUso)
    return {
      ok: false,
      erro: `Não dá para voltar o último número de ${NOME_DO_TIPO[tipo]} para ${lido.valor}: o número ${maiorEmUso} já está em uso.`,
    }
  return lido
}

/**
 * Quando o ajuste de dois números grava o primeiro e falha no segundo: diz em português o que ficou salvo e o
 * que não ficou, seguido do motivo da falha.
 */
export function mensagemDeSalvoEmParte(salvo: TipoDeNumero, falhou: TipoDeNumero, motivo: string): string {
  const nome = (t: TipoDeNumero) => (t === 'orcamento' ? 'orçamento' : 'job')
  return `O último número de ${nome(salvo)} foi salvo; o de ${nome(falhou)} não foi. ${motivo} Tente de novo.`
}

/**
 * Texto para a tela a partir do erro do ajuste da numeração. A mensagem do banco que já vem em português
 * (`raise exception`, `P0001`) passa como está; permissão e qualquer outra falha viram frase padrão.
 */
export function mensagemDeErroNumeracao(erro: unknown): string {
  if (ehBloqueioDoVerComo(erro)) return MENSAGEM_VER_COMO
  if (ehTempoEsgotado(erro)) return MENSAGEM_TEMPO_ESGOTADO
  const e = erro as { code?: string; message?: string } | null
  const mensagem = e?.message ?? ''
  if (e?.code === 'SALVO_EM_PARTE' && mensagem) return mensagem
  if (e?.code === 'P0001' && mensagem) return mensagem
  if (e?.code === '42501') return 'Você não tem permissão para ajustar a numeração.'
  if (e?.code === '23502') return 'Informe o último número usado.'
  return 'Não foi possível salvar a numeração. Tente de novo.'
}

/**
 * Identificação do pedido (docs/02 "Job"): "job_orçamento" (ex.: "21465_34395") quando há job;
 * sem job, só o número do orçamento. O orçamento pode ser o número antigo com "U" (texto).
 */
export function identificacaoPedido(numeroOrcamento: number | string, numeroJob: number | null): string {
  return numeroJob === null ? String(numeroOrcamento) : `${numeroJob}_${numeroOrcamento}`
}
