// Cores combinadas com a Fernanda (docs/09). Única fonte das cores de etapa e de status:
// telas nunca escrevem hex direto. Aqui ficam só cores e rótulos; qual status cada coisa
// tem é calculado nos módulos.

export interface ParDeCores {
  fundo: string
  texto: string
}

/** Cores por etapa, iguais às planilhas (docs/09 "Cores por etapa"). Texto sempre preto. */
export const CORES_ETAPA: Readonly<Record<string, string>> = {
  'PR JUR': '#FF9999',
  'PR SIM': '#FF9999',
  DGR: '#FF9999',
  TRN: '#FF9999',
  MM: '#FF9999',
  TRD: '#FCE4D6',
  'TRD/REV': '#FCE4D6',
  REV: '#BDD7EE',
  'REV ORG': '#BDD7EE',
  FIN: '#9BC2E6',
  'CONF EDT': '#9BC2E6',
  ASS: '#3F89CD',
  LEG: '#B889DB',
  EDT: '#B889DB',
  CERT: '#FFFF99',
  ALC: '#FFFF99',
  RF: '#D9EAD3',
  APOST: '#D9EAD3',
  CDT: '#D9EAD3',
  LIB: '#CCFFCC',
  PRONTO: '#CCFFCC',
  STBY: '#D9D9D9',
  ORÇ: '#FFF2CC',
}

const limparSigla = (s: string) =>
  s
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/\s*\/\s*/g, '/')
    .toUpperCase()

/**
 * Cor de fundo da etapa. Sigla composta sem entrada própria usa a primeira parte
 * ("REV/FIN" → REV). Sigla desconhecida → null (a tela usa o fundo neutro).
 */
export function corDaEtapa(sigla: string | null | undefined): string | null {
  const s = limparSigla(sigla ?? '')
  if (!s) return null
  return CORES_ETAPA[s] ?? CORES_ETAPA[s.split('/')[0]] ?? null
}

export type StatusConsultor = 'Em andamento' | 'Disponível para liberar' | 'Stand by' | 'Liberado'

/** Os 4 status que o consultor vê (docs/09; protótipo comPill). */
export const CORES_STATUS_CONSULTOR: Readonly<Record<StatusConsultor, ParDeCores>> = {
  'Em andamento': { fundo: '#FEF3C7', texto: '#92400E' },
  'Disponível para liberar': { fundo: '#DCFCE7', texto: '#166534' },
  'Stand by': { fundo: '#E5E7EB', texto: '#374151' },
  Liberado: { fundo: '#CCFBF1', texto: '#0F766E' },
}

export type StatusOrcamento =
  | 'A completar'
  | 'Aguardando informação do fornecedor'
  | 'Aguardando informação do cliente'
  | 'Pronto para envio'
  | 'Aguardando aprovação'
  | 'Arquivado'

/** Status do orçamento (protótipo ORC_ST e stPill). */
export const CORES_STATUS_ORCAMENTO: Readonly<Record<StatusOrcamento, ParDeCores>> = {
  'A completar': { fundo: '#FEF3C7', texto: '#92400E' },
  'Aguardando informação do fornecedor': { fundo: '#FFE4C7', texto: '#9A4A00' },
  'Aguardando informação do cliente': { fundo: '#EDE4FF', texto: '#5B3BA8' },
  'Pronto para envio': { fundo: '#D9F7E3', texto: '#14653A' },
  'Aguardando aprovação': { fundo: '#DCEBFF', texto: '#1E4E8C' },
  Arquivado: { fundo: '#F1F1F1', texto: '#666666' },
}

export type SituacaoExecutor = 'concluído' | 'alocar' | 'na fila' | 'em andamento' | 'pausado'

/** Texto da coluna do executor na tabela de jobs (docs/09 "Cores de texto"). */
export const CORES_EXECUTOR: Readonly<Record<SituacaoExecutor, { cor: string; negrito: boolean }>> = {
  concluído: { cor: '#15803D', negrito: true },
  alocar: { cor: '#B3261E', negrito: true },
  'na fila': { cor: '#D97706', negrito: true },
  'em andamento': { cor: '#15803D', negrito: false },
  pausado: { cor: '#92400E', negrito: false },
}

/** Situação do serviço em "Meus serviços" (protótipo `SIT` l. 736). */
export const CORES_SITUACAO_DA_PARTE: Readonly<Record<'em_andamento' | 'disponivel' | 'pausado', ParDeCores>> = {
  em_andamento: { fundo: '#DCFCE7', texto: '#15803D' },
  disponivel: { fundo: '#DBEAFE', texto: '#1D4ED8' },
  pausado: { fundo: '#FEF3C7', texto: '#92400E' },
}

/** Etiqueta "Prioridade" (protótipo `lrow` l. 737). */
export const COR_PRIORIDADE: ParDeCores = { fundo: '#FEE2E2', texto: '#B91C1C' }

export type Tom = 'neutro' | 'ok' | 'alerta' | 'atraso' | 'mudo'

export type StatusFinanceiro = 'Pago' | 'Aguardando pagamento' | 'A faturar' | 'A receber' | 'Vencido' | 'Em produção'

/** Tom da etiqueta financeira (protótipo finPill). */
export const TOM_FINANCEIRO: Readonly<Record<StatusFinanceiro, Tom>> = {
  Pago: 'ok',
  'Aguardando pagamento': 'alerta',
  'A faturar': 'alerta',
  'A receber': 'neutro',
  Vencido: 'atraso',
  'Em produção': 'mudo',
}

/**
 * Etiqueta do tipo de arquivo na lista de arquivos do item (T-55; protótipo `tipoArq` l. 1352). Fundo e texto
 * vêm sempre juntos, por isso leem bem nos modos claro e escuro.
 */
export const CORES_TIPO_DE_ARQUIVO: Readonly<Record<string, ParDeCores>> = {
  PDF: { fundo: '#FEE4E2', texto: '#B42318' },
  Word: { fundo: '#DBEAFE', texto: '#1D4ED8' },
  PPT: { fundo: '#FFEDD5', texto: '#C2410C' },
  Excel: { fundo: '#DCFCE7', texto: '#15803D' },
  Imagem: { fundo: '#F3E8FF', texto: '#7E22CE' },
  Vídeo: { fundo: '#CFFAFE', texto: '#0E7490' },
  Áudio: { fundo: '#CFFAFE', texto: '#0E7490' },
}

const COR_OUTRO_TIPO: ParDeCores = { fundo: '#E2E8F0', texto: '#334155' }

/** Cores da etiqueta do tipo ("PDF", "Word"...); extensão sem cor própria usa o cinza. */
export function corDoTipoDeArquivo(tipo: string): ParDeCores {
  return CORES_TIPO_DE_ARQUIVO[tipo] ?? COR_OUTRO_TIPO
}
