/**
 * Auditoria de alterações (T-15, docs/14 §14): transforma um registro da tabela `auditoria`
 * em linhas em português para o bloco "Histórico de alterações".
 *
 * Só leitura e apresentação: nenhuma conta com valor. Números chegam do `jsonb` como número JS
 * e são escritos por manipulação de texto (vírgula decimal), sem aritmética. Formatar dinheiro
 * com moeda fica com a tela que conhece a coluna.
 */

import { formatarData } from './formato'

export type AcaoAuditoria = 'insert' | 'update' | 'delete'

/** Espelho de uma linha da tabela `auditoria`, já com o nome de quem alterou. */
export interface RegistroAuditoria {
  id: number
  acao: AcaoAuditoria
  /** update: colunas que mudaram; insert: colunas não nulas; delete: todas. */
  camposAlterados: string[] | null
  /** Só as colunas alteradas; nulo em insert e nas tabelas sensíveis (modo sem valores). */
  antes: Record<string, unknown> | null
  /** Só as colunas alteradas; nulo em delete e nas tabelas sensíveis (modo sem valores). */
  depois: Record<string, unknown> | null
  /** Instante (ISO) da alteração. */
  em: string
  /** Papel da requisição: `authenticated`, chave de serviço (script) ou o usuário do banco (migração). */
  papel: string
  /** Texto do script (ex.: 'importacao T-23'); nulo quando foi alguém usando o sistema. */
  contexto: string | null
  /** Nome de quem alterou; nulo em script ou migração. */
  porNome: string | null
}

/** Nomes que o chamador dá às colunas e aos valores de enum da tabela exibida. */
export interface Rotulos {
  /** Ex.: { nome: 'Nome', tipo: 'Tipo' }. Coluna sem rótulo aparece com o nome técnico. */
  campos: Record<string, string>
  /** Ex.: { tipo: { INT: 'Interno', EXT: 'Externo' } }. */
  valores?: Record<string, Record<string, string>>
  /** Assunto do modo sem valores, ex.: 'Dados bancários' → "Dados bancários alterados: Pix". */
  assunto?: string
}

const DATA = /^\d{4}-\d{2}-\d{2}$/
const INSTANTE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/

const formatoInstante = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Sao_Paulo',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

/** Instante ISO → "dd/mm/aaaa hh:mm" no fuso de São Paulo. */
function formatarInstante(iso: string): string {
  const t = new Date(iso)
  if (Number.isNaN(t.getTime())) return iso
  const p = Object.fromEntries(formatoInstante.formatToParts(t).map((x) => [x.type, x.value]))
  return `${p.day}/${p.month}/${p.year} ${p.hour}:${p.minute}`
}

/** Valor gravado na auditoria → texto para a tela. */
export function formatarValorAuditado(valor: unknown, campo?: string, rotulos?: Rotulos): string {
  if (valor === null || valor === undefined) return 'vazio'
  if (typeof valor === 'boolean') return valor ? 'Sim' : 'Não'
  if (typeof valor === 'number') return String(valor).replace('.', ',')
  if (typeof valor === 'string') {
    const rotulo = campo ? rotulos?.valores?.[campo]?.[valor] : undefined
    if (rotulo) return rotulo
    if (DATA.test(valor)) return formatarData(valor)
    if (INSTANTE.test(valor)) return formatarInstante(valor)
    return valor
  }
  if (Array.isArray(valor)) return valor.map((v) => formatarValorAuditado(v, campo, rotulos)).join(', ')
  return '(alterado)'
}

function rotuloDoCampo(campo: string, rotulos: Rotulos): string {
  return rotulos.campos[campo] ?? campo
}

/** Linhas em português que descrevem a alteração, na ordem de `camposAlterados`. */
export function descreverAlteracao(
  registro: Pick<RegistroAuditoria, 'acao' | 'camposAlterados' | 'antes' | 'depois'>,
  rotulos: Rotulos,
): string[] {
  if (registro.acao === 'insert') return ['Criado']
  if (registro.acao === 'delete') return ['Excluído']

  const campos = registro.camposAlterados ?? []
  if (registro.antes === null && registro.depois === null) {
    const nomes = campos.map((c) => rotuloDoCampo(c, rotulos)).join(', ')
    return [`${rotulos.assunto ?? 'Campos'} alterados: ${nomes}`]
  }
  return campos.map((c) => {
    const de = formatarValorAuditado(registro.antes?.[c], c, rotulos)
    const para = formatarValorAuditado(registro.depois?.[c], c, rotulos)
    return `${rotuloDoCampo(c, rotulos)}: ${de} → ${para}`
  })
}
