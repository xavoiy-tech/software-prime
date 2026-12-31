/**
 * Gravação do orçamento (T-51, Plano §4): conversão pura entre o formato que as regras e a tela usam
 * (`OrcamentoGravavel`) e o que o banco guarda (envio de `salvar_orcamento` e leitura aninhada).
 *
 * - Dinheiro sempre como texto decimal exato no envio ("0.0850", "1234.56"), por `paraNumericBanco`;
 *   na leitura, `deNumericBanco` (aceita o número JSON do PostgREST). Nunca `float` em valor.
 * - Percentual em escala 2 (100% = 10000); preço unitário em escala 4 (`Dezmilesimos`); quantidade
 *   digitada em centésimos (`Centesimos`).
 * - Opções (R24): com opções ativas (`opcoesAtivas`), cada item é uma opção, com o prazo do item;
 *   sem, uma opção só com todos os itens e prazos da opção vazios.
 * - Cotação existe ⇔ moeda do fornecedor preenchida (D6). Na interpretação o valor do fornecedor é a
 *   soma dos intérpretes (D7): o destino não guarda fornecedor nem valor próprios.
 * - Apostilamento avulso ↔ extras `apostila` (quantidade, valor do cartório, acréscimo) + `taxa_servico`.
 *
 * Sem Supabase e sem tela: as formas das linhas lidas são declaradas aqui (compatíveis com os tipos
 * gerados em src/lib/database.types.ts, que o domínio não importa).
 */

import { type ArquivoDoItem, paginasUsadas, riscoDeFormatacao, tipoDeArquivo } from '../arquivos'
import { type DataISO, dataDeInstante } from '../diasUteis'
import {
  type Centavos,
  type Dezmilesimos,
  deNumericBanco,
  type Moeda,
  moedaDoBanco,
  paraNumericBanco,
} from '../dinheiro'
import type { ExtraDoItem, ItemParaPrazo, PrazoTipo } from '../prazo-orcamento'
import { type CotacaoDeValor, totalDosInterpretes } from './cotacao'
import {
  alvosDoItem,
  type CatalogoIdiomas,
  type DestinoItem,
  type DiaDoEvento,
  type Formatacao,
  gruposDasOpcoes,
  type ItemLigado,
  type ItemOrcamento,
  NOME_DA_FORMATACAO,
  opcoesAtivas,
  precisaDeFornecedor,
  type Servico,
  temFormatacao,
  temLigadosSeparados,
} from './item'
import { type ParcelaCombinada, parcelasDeLinhas } from './parcelasDoOrcamento'
import type { Unidade } from './precoSugerido'
import { palavrasPrevistasDoItem } from './previa'
import { type Centesimos, centesimosDeDecimal, segundosDosVideos } from './quantidade'
import type { ComplementoDeValor } from './subtotais'
import type { OrcamentoParaValidar, TipoCliente } from './validacao'

// ---------------------------------------------------------------------------
// Formato do domínio (o estado do formulário, T-54)

/** Enum `tipo_valor`. */
export type TipoValor = 'pct' | 'valor'
/** Enum `documento_fiscal`. */
export type DocumentoFiscal = 'nf' | 'invoice' | 'sem'
/** Enum `meio_envio` ("Sedex" antigo vira Correios). */
export type MeioEnvio = 'correios' | 'motoboy'
/** Enum `motivo_arquivamento`. */
export type MotivoArquivamento = 'recusado' | 'sem_resposta' | 'descartado'
/** Enum `extra_tipo`. */
export type TipoExtra = 'cdt' | 'apostila' | 'reconhecimento_firma' | 'etiqueta' | 'taxa_servico' | 'envio'

export interface InterpreteGravavel {
  id: string
  /** Nulo até escolher (nome novo vira cadastro pendente pela T-52 antes de gravar). */
  pessoaId: string | null
  /** Nome digitado sem cadastro (T-56): vira externo pendente ao salvar. O envio ao banco o ignora. */
  pessoaNome?: string | null
  valor: Centavos | null
}

/** Cotação completa de um destino, na moeda do fornecedor. */
export interface CotacaoGravavel {
  fornecedorId: string | null
  /** Nome digitado sem cadastro (T-56): vira externo pendente ao salvar. O envio ao banco o ignora. */
  fornecedorNome?: string | null
  /** Valor do fornecedor, na moeda dele. Na interpretação fica nulo: vale a soma dos intérpretes. */
  fornecedorValor: Centavos | null
  fornecedorMoeda: Moeda
  fornecedorPrazoDu: number | null
  /** Escala 2; nulo = padrão da configuração. */
  acrescimoPct: number | null
  /** Valor final do serviço digitado para a equipe fazer (T-167); com fornecedor, fica nulo. */
  valorClienteManual: Centavos | null
  estimada: boolean
  /** Só na interpretação. */
  interpretes: InterpreteGravavel[]
}

export interface DestinoGravavel extends Omit<DestinoItem, 'cotacao'> {
  id: string
  cotacao: CotacaoGravavel | null
}

export interface ArquivoGravavel extends ArquivoDoItem {
  id: string
  /** Palavras digitadas pela pessoa (as contadas no Word ficam em `palavrasWord`). */
  palavras: number | null
}

export interface EventoGravavel extends DiaDoEvento {
  id: string
}

/** Página prevista da prévia (ainda não recebida); entra no valor. */
export interface PaginaPrevista {
  id: string
  descricao: string
  paginas: number | null
  palavras: number | null
}

/** Extras da juramentada com o que o banco guarda além de `ExtrasJuramentada` (acréscimo e dias úteis). */
export interface ExtrasGravaveis {
  cdt: { valorTotal: Centavos | null; diasUteis: number | null } | null
  apostila: { valorUnitario: Centavos | null; acrescimoPct: number | null; diasUteis: number | null } | null
  reconhecimento: { valorUnitario: Centavos | null; acrescimoPct: number | null; diasUteis: number | null } | null
  etiqueta: boolean
  taxaServico: Centavos | null
  envio: { meio: MeioEnvio | null; valor: Centavos | null; diasUteis: number | null } | null
}

export const EXTRAS_GRAVAVEIS_VAZIOS: ExtrasGravaveis = {
  cdt: null,
  apostila: null,
  reconhecimento: null,
  etiqueta: false,
  taxaServico: null,
  envio: null,
}

export interface ApostilamentoGravavel {
  quantidade: number | null
  /** Nulo = padrão do cartório. */
  valorCartorio: Centavos | null
  acrescimoPct: number | null
  taxaServico: Centavos | null
}

/** Prazo de uma opção; só vale com opções ativas (cada item é uma opção). */
export interface PrazoDaOpcao {
  dias: number | null
  data: DataISO | null
  clienteDias: number | null
  manual: boolean
}

export const PRAZO_DA_OPCAO_VAZIO: PrazoDaOpcao = { dias: null, data: null, clienteDias: null, manual: false }

/** O item como a tela guarda: `ItemOrcamento` (T-36) + complemento de valor (T-43) + arquivos (T-38). */
export interface ItemGravavel
  extends Omit<
    ItemOrcamento,
    'destinos' | 'nomesArquivos' | 'formatacaoEmRisco' | 'temArquivoDeMidia' | 'extras' | 'eventos' | 'apostilamento'
  > {
  destinos: DestinoGravavel[]
  arquivos: ArquivoGravavel[]
  extras: ExtrasGravaveis
  eventos: EventoGravavel[]
  apostilamento: ApostilamentoGravavel | null
  paginasPrevistas: PaginaPrevista[]
  unidade: Unidade
  quantidadeManual: Centesimos | null
  /** Última sugestão de preço, para saber se o consultor alterou. */
  precoSugerido: Dezmilesimos | null
  /**
   * Mínimo copiado da tabela padrão quando o preço foi sugerido por ela (T-123); nulo = sem mínimo. T-174: vale sobre os
   * destinos marcados com `sujeitoAoMinimo`, mesmo que o preço mude depois.
   */
  minimoPadrao: Centavos | null
  unidadeVideo: 'lauda' | 'palavra'
  /** "Só parte das páginas": vale a seleção de páginas de cada arquivo. */
  paginasParciais: boolean
  semTaxaArquivo: boolean
  legendaAntes: boolean
  prazoDaOpcao: PrazoDaOpcao
}

export interface MarcosDoOrcamento {
  /** Instantes ISO (timestamptz). Só as funções da T-52, N-27 e N-31 gravam. */
  enviadoEm: string | null
  arquivadoEm: string | null
  motivoArquivamento: MotivoArquivamento | null
  documentoFinalEm: string | null
  valorRevisto: { de: Centavos; para: Centavos; em: string } | null
  /** Mínimo congelado na aprovação (N-31); nulo enquanto é orçamento. */
  valorMinimo: Centavos | null
}

export const MARCOS_VAZIOS: MarcosDoOrcamento = {
  enviadoEm: null,
  arquivadoEm: null,
  motivoArquivamento: null,
  documentoFinalEm: null,
  valorRevisto: null,
  valorMinimo: null,
}

export interface OrcamentoGravavel {
  /** Nulo = orçamento novo (o id e o número vêm do banco). */
  id: string | null
  numero: number | null
  numeroLegado: string | null
  /** Trabalho sem cobrança (T-120): o job de onde ele parte; nulo no orçamento comum. */
  jobOriginalId?: string | null
  /** Para a trava de edição simultânea: o `atualizado_em` lido ou devolvido pela última gravação. */
  atualizadoEm: string | null
  clienteId: string | null
  solicitanteId: string | null
  solicitanteNome: string | null
  consultorId: string | null
  coordenadorId: string | null
  canal: string | null
  recebidoEm: DataISO | null
  moeda: Moeda
  mesmoServicoEPar: boolean | null
  comOpcoes: boolean
  /**
   * Só no orçamento lido do formato antigo (T-196 T3): etapas ou idiomas do mesmo arquivo gravados em opções
   * separadas. Com a marca, cada item continua sendo uma opção; só `juntarOpcoes` a tira.
   */
  opcoesPorServico?: true
  opcoesMesmosArquivos: boolean
  valorPorArquivo: boolean
  urgente: boolean
  /** Escala 2. */
  urgenciaPct: number
  descontoTipo: TipoValor
  /** Escala 2 (0 a 100%). */
  descontoPct: number | null
  descontoValor: Centavos | null
  bvTipo: TipoValor
  /** Escala 2: percentual (pct) ou centavos (valor). Nulo = sem B.V. */
  bvValor: number | null
  dispensaMinimo: boolean
  totalManual: Centavos | null
  condicaoPagamento: string | null
  condicaoDias: number | null
  condicaoTexto: string | null
  documentoFiscal: DocumentoFiscal
  formaPagamento: string | null
  prazoTipo: PrazoTipo | null
  prazo: DataISO | null
  /** "HH:MM"; nulo = sem horário definido. */
  prazoHora: string | null
  prazoDias: number | null
  prazoCliente: DataISO | null
  prazoClienteDias: number | null
  prazoManual: boolean
  previa: boolean
  obs: string | null
  obsFaturamento: string | null
  marcos: MarcosDoOrcamento
  /**
   * Ids das opções lidas, na ordem do número. A opção k reaproveita o k-ésimo; as que faltam recebem id novo
   * na gravação (depois de salvar, guarde `dados.opcoes.map(o => o.id)` aqui).
   */
  idsDasOpcoes: string[]
  /**
   * Parcelas combinadas (T-83 B5, P-48): vazia = sem combinar, vale o padrão da condição. Com valores, uma por
   * parcela da condição; a última sem valor ("o que sobrar"). Nas anteriores, `null` é "ainda sem valor" (a caixa
   * foi marcada e o campo está vazio): o salvar recusa. Vai por `salvar_orcamento_e_parcelas`, não pelo `paraEnvio`.
   */
  parcelas: ParcelaCombinada[]
  itens: ItemGravavel[]
}

/** Orçamento vazio (novo), em reais. */
export function novoOrcamento(): OrcamentoGravavel {
  return {
    id: null,
    numero: null,
    numeroLegado: null,
    atualizadoEm: null,
    clienteId: null,
    solicitanteId: null,
    solicitanteNome: null,
    consultorId: null,
    coordenadorId: null,
    canal: null,
    recebidoEm: null,
    moeda: 'BRL',
    mesmoServicoEPar: null,
    comOpcoes: false,
    opcoesMesmosArquivos: true,
    valorPorArquivo: false,
    urgente: false,
    urgenciaPct: 0,
    descontoTipo: 'pct',
    descontoPct: null,
    descontoValor: null,
    bvTipo: 'pct',
    bvValor: null,
    dispensaMinimo: false,
    totalManual: null,
    condicaoPagamento: null,
    condicaoDias: null,
    condicaoTexto: null,
    documentoFiscal: 'nf',
    formaPagamento: null,
    prazoTipo: null,
    prazo: null,
    prazoHora: null,
    prazoDias: null,
    prazoCliente: null,
    prazoClienteDias: null,
    prazoManual: false,
    previa: false,
    obs: null,
    obsFaturamento: null,
    marcos: { ...MARCOS_VAZIOS },
    idsDasOpcoes: [],
    parcelas: [],
    itens: [],
  }
}

/** Item vazio de um serviço, com um destino (ids vindos da tela, ex.: `crypto.randomUUID()`). */
export function novoItemGravavel(id: string, servico: Servico, idDoDestino: string): ItemGravavel {
  return {
    id,
    servico,
    idiomaOrigem: null,
    origemExtraDe: null,
    destinos: [
      {
        id: idDoDestino,
        idioma: null,
        preco: null,
        precoVideo: null,
        precoLegendaMinuto: null,
        sujeitoAoMinimo: false,
        cotacao: null,
      },
    ],
    dupla: null,
    duplaDireta: false,
    mesmoArquivoAnterior: false,
    palavras: null,
    quantidadeArquivos: null,
    formatacao: null,
    formatacaoConferida: false,
    formatacaoTodosArquivos: true,
    formatacaoQtdArquivos: null,
    paginas: null,
    imagens: null,
    precoFormatacao: null,
    entrega: null,
    extras: { ...EXTRAS_GRAVAVEIS_VAZIOS },
    legenda: false,
    legendaTipo: null,
    minutosLegenda: null,
    videos: [],
    eventos: [],
    apostilamento: null,
    arquivos: [],
    paginasPrevistas: [],
    unidade: 'palavra',
    quantidadeManual: null,
    precoSugerido: null,
    minimoPadrao: null,
    unidadeVideo: 'lauda',
    paginasParciais: false,
    semTaxaArquivo: false,
    legendaAntes: false,
    prazoDaOpcao: { ...PRAZO_DA_OPCAO_VAZIO },
  }
}

// ---------------------------------------------------------------------------
// Formato do banco: envio de salvar_orcamento (Plano §3)

/** Valor `numeric` em texto decimal exato ("0.0850"). */
export type NumericTexto = string

export interface InterpreteEnvio {
  id: string
  ordem: number
  pessoa_id: string | null
  valor: NumericTexto | null
}

export interface CotacaoEnvio {
  fornecedor_id: string | null
  fornecedor_valor: NumericTexto | null
  fornecedor_moeda: Moeda
  fornecedor_prazo_du: number | null
  acrescimo_pct: NumericTexto | null
  valor_cliente_manual: NumericTexto | null
  estimada: boolean
  interpretes: InterpreteEnvio[]
}

export interface DestinoEnvio {
  id: string
  ordem: number
  idioma_destino: string | null
  preco_unitario: NumericTexto | null
  preco_video: NumericTexto | null
  preco_legenda_minuto: NumericTexto | null
  sujeito_ao_minimo: boolean
  cotacao: CotacaoEnvio | null
}

export interface ArquivoEnvio {
  id: string
  ordem: number
  nome: string | null
  paginas: number | null
  imagens: number | null
  palavras: number | null
  palavras_word: number | null
  duracao_seg: number | null
  digitalizado: boolean | null
  selecao_paginas: string | null
}

export interface ExtraEnvio {
  tipo: TipoExtra
  quantidade: number | null
  valor: NumericTexto | null
  acrescimo_pct: NumericTexto | null
  dias_uteis: number | null
  meio_envio: MeioEnvio | null
}

export interface EventoEnvio {
  id: string
  ordem: number
  data: DataISO | null
  inicio: string | null
  fim: string | null
}

export interface PrevistaEnvio {
  id: string
  ordem: number
  descricao: string | null
  paginas: number | null
  palavras: number | null
}

export interface ItemEnvio {
  id: string
  ordem: number
  servico: Servico
  idioma_origem: string | null
  item_origem_de_id: string | null
  dupla_grupo: string | null
  dupla_etapa: 1 | 2 | null
  dupla_direta: boolean
  mesmo_arquivo_anterior: boolean
  palavras: number | null
  quantidade_arquivos: number | null
  unidade: Unidade
  quantidade_manual: NumericTexto | null
  preco_sugerido: NumericTexto | null
  minimo_padrao: NumericTexto | null
  unidade_video: 'lauda' | 'palavra'
  videos_duracao_seg: (number | null)[]
  formatacao: Formatacao | null
  formatacao_preco_unitario: NumericTexto | null
  formatacao_todos_arquivos: boolean
  formatacao_qtd_arquivos: number | null
  formatacao_conferida: boolean
  paginas: number | null
  imagens: number | null
  paginas_parciais: boolean
  entrega: 'digital' | 'fisico' | null
  sem_taxa_arquivo: boolean
  legenda: boolean
  legendagem: 'srt' | 'queimada' | null
  legenda_antes: boolean
  minutos_legenda: NumericTexto | null
  destinos: DestinoEnvio[]
  arquivos: ArquivoEnvio[]
  extras: ExtraEnvio[]
  eventos: EventoEnvio[]
  paginas_previstas: PrevistaEnvio[]
}

export interface OpcaoEnvio {
  id: string
  numero: number
  total_sistema: NumericTexto | null
  prazo_dias: number | null
  prazo: DataISO | null
  prazo_cliente_dias: number | null
  prazo_manual: boolean
  itens: ItemEnvio[]
}

export interface DadosSalvarOrcamento {
  id?: string
  cliente_id: string | null
  solicitante_id: string | null
  solicitante_nome: string | null
  consultor_id: string | null
  coordenador_id: string | null
  canal: string | null
  recebido_em: DataISO | null
  moeda: Moeda
  mesmo_servico_e_par: boolean | null
  com_opcoes: boolean
  opcoes_mesmos_arquivos: boolean
  valor_por_arquivo: boolean
  urgente: boolean
  urgencia_pct: NumericTexto
  desconto_tipo: TipoValor
  desconto_pct: NumericTexto | null
  desconto_valor: NumericTexto | null
  bv_tipo: TipoValor
  bv_valor: NumericTexto | null
  dispensa_minimo: boolean
  total_manual: NumericTexto | null
  condicao_pagamento: string | null
  condicao_dias: number | null
  condicao_texto: string | null
  documento_fiscal: DocumentoFiscal
  forma_pagamento: string | null
  prazo_tipo: PrazoTipo | null
  prazo: DataISO | null
  prazo_hora: string | null
  prazo_dias: number | null
  prazo_cliente: DataISO | null
  prazo_cliente_dias: number | null
  prazo_manual: boolean
  previa: boolean
  obs: string | null
  obs_faturamento: string | null
  opcoes: OpcaoEnvio[]
}

// ---------------------------------------------------------------------------
// Formato do banco: leitura aninhada (PostgREST devolve numeric como número JSON ou texto)

export type NumericLido = string | number | null

export interface LinhaInterprete {
  id: string
  ordem: number
  pessoa_id: string | null
  valor: NumericLido
}

export interface LinhaDestino {
  id: string
  ordem: number
  idioma_destino: string | null
  preco_unitario: NumericLido
  preco_video: NumericLido
  preco_legenda_minuto: NumericLido
  fornecedor_id: string | null
  fornecedor_valor: NumericLido
  fornecedor_moeda: string | null
  fornecedor_prazo_du: number | null
  acrescimo_pct: NumericLido
  valor_cliente_manual: NumericLido
  estimada: boolean
  sujeito_ao_minimo: boolean
  orcamento_destino_profissionais: LinhaInterprete[]
}

export interface LinhaArquivo {
  id: string
  ordem: number
  nome: string | null
  paginas: number | null
  imagens: number | null
  palavras: number | null
  palavras_word: number | null
  duracao_seg: number | null
  digitalizado: boolean | null
  selecao_paginas: string | null
}

export interface LinhaExtra {
  tipo: TipoExtra
  quantidade: number | null
  valor: NumericLido
  acrescimo_pct: NumericLido
  dias_uteis: number | null
  meio_envio: MeioEnvio | null
}

export interface LinhaEvento {
  id: string
  ordem: number
  data: string | null
  inicio: string | null
  fim: string | null
}

export interface LinhaPrevista {
  id: string
  ordem: number
  descricao: string | null
  paginas: number | null
  palavras: number | null
}

export interface LinhaItem {
  id: string
  ordem: number
  servico: Servico
  idioma_origem: string | null
  item_origem_de_id: string | null
  dupla_grupo: string | null
  dupla_etapa: number | null
  dupla_direta: boolean
  mesmo_arquivo_anterior: boolean
  palavras: number | null
  quantidade_arquivos: number | null
  unidade: Unidade
  quantidade_manual: NumericLido
  preco_sugerido: NumericLido
  minimo_padrao: NumericLido
  unidade_video: string
  videos_duracao_seg: (number | null)[] | null
  formatacao: Formatacao | null
  formatacao_preco_unitario: NumericLido
  formatacao_todos_arquivos: boolean
  formatacao_qtd_arquivos: number | null
  formatacao_conferida: boolean
  paginas: number | null
  imagens: number | null
  paginas_parciais: boolean
  entrega: 'digital' | 'fisico' | null
  sem_taxa_arquivo: boolean
  legenda: boolean
  legendagem: 'srt' | 'queimada' | null
  legenda_antes: boolean
  minutos_legenda: NumericLido
  orcamento_item_destinos: LinhaDestino[]
  orcamento_item_arquivos: LinhaArquivo[]
  orcamento_item_extras: LinhaExtra[]
  orcamento_item_eventos: LinhaEvento[]
  orcamento_item_paginas_previstas: LinhaPrevista[]
}

export interface LinhaOpcao {
  id: string
  numero: number
  total_sistema: NumericLido
  prazo_dias: number | null
  prazo: string | null
  prazo_cliente_dias: number | null
  prazo_manual: boolean
  orcamento_itens: LinhaItem[]
}

export interface LinhaOrcamento {
  id: string
  numero: number | null
  numero_legado: string | null
  job_original_id?: string | null
  atualizado_em: string
  cliente_id: string
  solicitante_id: string | null
  solicitante_nome: string | null
  consultor_id: string | null
  coordenador_id: string | null
  canal: string | null
  recebido_em: string | null
  moeda: string
  mesmo_servico_e_par: boolean | null
  com_opcoes: boolean
  opcoes_mesmos_arquivos: boolean
  valor_por_arquivo: boolean
  urgente: boolean
  urgencia_pct: NumericLido
  desconto_tipo: TipoValor
  desconto_pct: NumericLido
  desconto_valor: NumericLido
  bv_tipo: TipoValor
  bv_valor: NumericLido
  valor_minimo: NumericLido
  dispensa_minimo: boolean
  total_manual: NumericLido
  condicao_pagamento: string | null
  condicao_dias: number | null
  condicao_texto: string | null
  documento_fiscal: DocumentoFiscal
  forma_pagamento: string | null
  prazo_tipo: PrazoTipo | null
  prazo: string | null
  prazo_hora: string | null
  prazo_dias: number | null
  prazo_cliente: string | null
  prazo_cliente_dias: number | null
  prazo_manual: boolean
  previa: boolean
  documento_final_em: string | null
  valor_revisto_de: NumericLido
  valor_revisto_para: NumericLido
  valor_revisto_em: string | null
  obs: string | null
  obs_faturamento: string | null
  enviado_em: string | null
  arquivado_em: string | null
  motivo_arquivamento: MotivoArquivamento | null
  orcamento_opcoes: LinhaOpcao[]
  /** `orcamento_parcelas` (T-83 B5); ausente nas leituras antigas. */
  orcamento_parcelas?: { numero: number; valor: NumericLido }[] | null
}

// ---------------------------------------------------------------------------
// Auxiliares de conversão

const n2 = (v: number | null): NumericTexto | null => (v === null ? null : paraNumericBanco(v, 2))
const n4 = (v: number | null): NumericTexto | null => (v === null ? null : paraNumericBanco(v, 4))
const de2 = (v: NumericLido | undefined): number | null => deNumericBanco(v, 2)
const de4 = (v: NumericLido | undefined): number | null => deNumericBanco(v, 4)
const textoOuNulo = (s: string | null | undefined): string | null => {
  const t = (s ?? '').trim()
  return t ? t : null
}
/** "18:00:00" (time do banco) → "18:00". */
const hora = (s: string | null | undefined): string | null => (s ? s.slice(0, 5) : null)
const porOrdem = <T extends { ordem: number }>(xs: readonly T[] | null | undefined): T[] =>
  [...(xs ?? [])].sort((a, b) => a.ordem - b.ordem)

function minutosParaEnvio(x: number | null): NumericTexto | null {
  return x === null ? null : paraNumericBanco(centesimosDeDecimal(x), 2)
}

function minutosLidos(v: NumericLido): number | null {
  const c = de2(v)
  return c === null ? null : c / 100
}

// ---------------------------------------------------------------------------
// Domínio → banco

function extrasParaEnvio(it: ItemGravavel): ExtraEnvio[] {
  const linha = (tipo: TipoExtra, p: Partial<Omit<ExtraEnvio, 'tipo'>> = {}): ExtraEnvio => ({
    tipo,
    quantidade: p.quantidade ?? null,
    valor: p.valor ?? null,
    acrescimo_pct: p.acrescimo_pct ?? null,
    dias_uteis: p.dias_uteis ?? null,
    meio_envio: p.meio_envio ?? null,
  })
  if (it.servico === 'apostilamento') {
    const a = it.apostilamento
    if (!a) return []
    const linhas = [
      linha('apostila', { quantidade: a.quantidade, valor: n2(a.valorCartorio), acrescimo_pct: n2(a.acrescimoPct) }),
    ]
    if (a.taxaServico !== null) linhas.push(linha('taxa_servico', { valor: n2(a.taxaServico) }))
    return linhas
  }
  const x = it.extras
  const linhas: ExtraEnvio[] = []
  if (x.cdt) linhas.push(linha('cdt', { valor: n2(x.cdt.valorTotal), dias_uteis: x.cdt.diasUteis }))
  if (x.apostila)
    linhas.push(
      linha('apostila', {
        valor: n2(x.apostila.valorUnitario),
        acrescimo_pct: n2(x.apostila.acrescimoPct),
        dias_uteis: x.apostila.diasUteis,
      }),
    )
  if (x.reconhecimento)
    linhas.push(
      linha('reconhecimento_firma', {
        valor: n2(x.reconhecimento.valorUnitario),
        acrescimo_pct: n2(x.reconhecimento.acrescimoPct),
        dias_uteis: x.reconhecimento.diasUteis,
      }),
    )
  if (x.etiqueta) linhas.push(linha('etiqueta'))
  if (x.taxaServico !== null) linhas.push(linha('taxa_servico', { valor: n2(x.taxaServico) }))
  if (x.envio)
    linhas.push(linha('envio', { valor: n2(x.envio.valor), dias_uteis: x.envio.diasUteis, meio_envio: x.envio.meio }))
  return linhas
}

function cotacaoParaEnvio(c: CotacaoGravavel, servico: Servico): CotacaoEnvio {
  const interpretacao = servico === 'interpretacao'
  return {
    fornecedor_id: interpretacao ? null : c.fornecedorId,
    fornecedor_valor: interpretacao ? null : n2(c.fornecedorValor),
    fornecedor_moeda: c.fornecedorMoeda,
    fornecedor_prazo_du: c.fornecedorPrazoDu,
    acrescimo_pct: n2(c.acrescimoPct),
    valor_cliente_manual: n2(c.valorClienteManual),
    estimada: c.estimada,
    interpretes: interpretacao
      ? c.interpretes.map((p, ordem) => ({ id: p.id, ordem, pessoa_id: p.pessoaId, valor: n2(p.valor) }))
      : [],
  }
}

function itemParaEnvio(it: ItemGravavel, ordem: number): ItemEnvio {
  return {
    id: it.id,
    ordem,
    servico: it.servico,
    idioma_origem: it.idiomaOrigem,
    item_origem_de_id: it.origemExtraDe,
    dupla_grupo: it.dupla?.grupo ?? null,
    dupla_etapa: it.dupla?.etapa ?? null,
    dupla_direta: it.duplaDireta,
    mesmo_arquivo_anterior: it.mesmoArquivoAnterior,
    palavras: it.palavras,
    quantidade_arquivos: it.quantidadeArquivos,
    unidade: it.unidade,
    quantidade_manual: n2(it.quantidadeManual),
    preco_sugerido: n4(it.precoSugerido),
    minimo_padrao: n2(it.minimoPadrao),
    unidade_video: it.unidadeVideo,
    videos_duracao_seg: it.videos.map((v) => v.duracaoSeg),
    formatacao: it.formatacao,
    formatacao_preco_unitario: n4(it.precoFormatacao),
    formatacao_todos_arquivos: it.formatacaoTodosArquivos,
    formatacao_qtd_arquivos: it.formatacaoQtdArquivos,
    formatacao_conferida: it.formatacaoConferida,
    paginas: it.paginas,
    imagens: it.imagens,
    paginas_parciais: it.paginasParciais,
    entrega: it.entrega,
    sem_taxa_arquivo: it.semTaxaArquivo,
    legenda: it.legenda,
    legendagem: it.legendaTipo,
    legenda_antes: it.legendaAntes,
    minutos_legenda: minutosParaEnvio(it.minutosLegenda),
    destinos: it.destinos.map((d, k) => ({
      id: d.id,
      ordem: k,
      idioma_destino: d.idioma,
      preco_unitario: n4(d.preco),
      preco_video: n4(d.precoVideo),
      preco_legenda_minuto: n4(d.precoLegendaMinuto),
      sujeito_ao_minimo: d.sujeitoAoMinimo,
      cotacao: d.cotacao ? cotacaoParaEnvio(d.cotacao, it.servico) : null,
    })),
    arquivos: it.arquivos.map((a, k) => ({
      id: a.id,
      ordem: k,
      nome: textoOuNulo(a.nome),
      paginas: a.paginas,
      imagens: a.imagens,
      palavras: a.palavras,
      palavras_word: a.palavrasWord,
      duracao_seg: a.duracaoSegundos,
      digitalizado: a.digitalizado,
      selecao_paginas: textoOuNulo(a.selecaoPaginas),
    })),
    extras: extrasParaEnvio(it),
    eventos: it.eventos.map((e, k) => ({ id: e.id, ordem: k, data: e.data, inicio: e.inicio, fim: e.fim })),
    paginas_previstas: it.paginasPrevistas.map((p, k) => ({
      id: p.id,
      ordem: k,
      descricao: textoOuNulo(p.descricao),
      paginas: p.paginas,
      palavras: p.palavras,
    })),
  }
}

/**
 * Monta o envio de `salvar_orcamento` (Plano §3). `totaisPorOpcao[k]` é o total calculado da opção k
 * (T-44, `totalDoOrcamento(...).blocos[k].calculado`); nulo = sem total. `novoId` dá o id das opções que
 * ainda não existem (vem da tela, ex.: `() => crypto.randomUUID()`; nunca aleatório aqui).
 */
export function paraEnvio(
  orc: OrcamentoGravavel,
  totaisPorOpcao: readonly (Centavos | null)[],
  novoId: () => string,
): DadosSalvarOrcamento {
  const ativas = opcoesAtivas(orc.comOpcoes, orc.itens, orc.opcoesPorServico)
  const grupos: { itens: { item: ItemGravavel; ordem: number }[]; prazo: PrazoDaOpcao }[] = ativas
    ? gruposDasOpcoes(orc.itens, orc.opcoesPorServico).map((g) => ({
        itens: g.map((ordem) => ({ item: orc.itens[ordem], ordem })),
        prazo: orc.itens[g[0]].prazoDaOpcao,
      }))
    : [{ itens: orc.itens.map((item, ordem) => ({ item, ordem })), prazo: PRAZO_DA_OPCAO_VAZIO }]

  const opcoes: OpcaoEnvio[] = grupos.map((g, k) => ({
    id: orc.idsDasOpcoes[k] ?? novoId(),
    numero: k + 1,
    total_sistema: n2(totaisPorOpcao[k] ?? null),
    prazo_dias: g.prazo.dias,
    prazo: g.prazo.data,
    prazo_cliente_dias: g.prazo.clienteDias,
    prazo_manual: g.prazo.manual,
    itens: g.itens.map(({ item, ordem }) => itemParaEnvio(item, ordem)),
  }))

  return {
    ...(orc.id ? { id: orc.id } : {}),
    cliente_id: orc.clienteId,
    solicitante_id: orc.solicitanteId,
    solicitante_nome: textoOuNulo(orc.solicitanteNome),
    consultor_id: orc.consultorId,
    coordenador_id: orc.coordenadorId,
    canal: textoOuNulo(orc.canal),
    recebido_em: orc.recebidoEm,
    moeda: orc.moeda,
    mesmo_servico_e_par: orc.mesmoServicoEPar,
    com_opcoes: orc.comOpcoes,
    opcoes_mesmos_arquivos: orc.opcoesMesmosArquivos,
    valor_por_arquivo: orc.valorPorArquivo,
    urgente: orc.urgente,
    urgencia_pct: paraNumericBanco(orc.urgenciaPct, 2),
    desconto_tipo: orc.descontoTipo,
    desconto_pct: n2(orc.descontoPct),
    desconto_valor: n2(orc.descontoValor),
    bv_tipo: orc.bvTipo,
    bv_valor: n2(orc.bvValor),
    dispensa_minimo: orc.dispensaMinimo,
    total_manual: n2(orc.totalManual),
    condicao_pagamento: orc.condicaoPagamento,
    condicao_dias: orc.condicaoDias,
    condicao_texto: textoOuNulo(orc.condicaoTexto),
    documento_fiscal: orc.documentoFiscal,
    forma_pagamento: orc.formaPagamento,
    prazo_tipo: orc.prazoTipo,
    prazo: orc.prazo,
    prazo_hora: orc.prazoHora,
    prazo_dias: orc.prazoDias,
    prazo_cliente: orc.prazoCliente,
    prazo_cliente_dias: orc.prazoClienteDias,
    prazo_manual: orc.prazoManual,
    previa: orc.previa,
    obs: textoOuNulo(orc.obs),
    obs_faturamento: textoOuNulo(orc.obsFaturamento),
    opcoes,
  }
}

// ---------------------------------------------------------------------------
// Banco → domínio

function extrasLidos(linhas: readonly LinhaExtra[], servico: Servico) {
  const por = new Map(linhas.map((x) => [x.tipo, x]))
  const ex = (t: TipoExtra) => por.get(t) ?? null
  if (servico === 'apostilamento') {
    const ap = ex('apostila')
    const taxa = ex('taxa_servico')
    return {
      extras: { ...EXTRAS_GRAVAVEIS_VAZIOS },
      apostilamento: ap
        ? {
            quantidade: ap.quantidade,
            valorCartorio: de2(ap.valor),
            acrescimoPct: de2(ap.acrescimo_pct),
            taxaServico: taxa ? de2(taxa.valor) : null,
          }
        : null,
    }
  }
  const cdt = ex('cdt')
  const apostila = ex('apostila')
  const rec = ex('reconhecimento_firma')
  const taxa = ex('taxa_servico')
  const envio = ex('envio')
  const extras: ExtrasGravaveis = {
    cdt: cdt ? { valorTotal: de2(cdt.valor), diasUteis: cdt.dias_uteis } : null,
    apostila: apostila
      ? {
          valorUnitario: de2(apostila.valor),
          acrescimoPct: de2(apostila.acrescimo_pct),
          diasUteis: apostila.dias_uteis,
        }
      : null,
    reconhecimento: rec
      ? { valorUnitario: de2(rec.valor), acrescimoPct: de2(rec.acrescimo_pct), diasUteis: rec.dias_uteis }
      : null,
    etiqueta: !!ex('etiqueta'),
    taxaServico: taxa ? de2(taxa.valor) : null,
    envio: envio ? { meio: envio.meio_envio, valor: de2(envio.valor), diasUteis: envio.dias_uteis } : null,
  }
  return { extras, apostilamento: null }
}

function destinoLido(d: LinhaDestino): DestinoGravavel {
  const temCotacao = d.fornecedor_moeda !== null
  return {
    id: d.id,
    idioma: d.idioma_destino,
    preco: de4(d.preco_unitario),
    precoVideo: de4(d.preco_video),
    precoLegendaMinuto: de4(d.preco_legenda_minuto),
    sujeitoAoMinimo: d.sujeito_ao_minimo,
    cotacao: temCotacao
      ? {
          fornecedorId: d.fornecedor_id,
          fornecedorValor: de2(d.fornecedor_valor),
          fornecedorMoeda: moedaDoBanco(d.fornecedor_moeda),
          fornecedorPrazoDu: d.fornecedor_prazo_du,
          acrescimoPct: de2(d.acrescimo_pct),
          valorClienteManual: de2(d.valor_cliente_manual),
          estimada: d.estimada,
          interpretes: porOrdem(d.orcamento_destino_profissionais).map((p) => ({
            id: p.id,
            pessoaId: p.pessoa_id,
            valor: de2(p.valor),
          })),
        }
      : null,
  }
}

function itemLido(l: LinhaItem, prazoDaOpcao: PrazoDaOpcao): ItemGravavel {
  const { extras, apostilamento } = extrasLidos(l.orcamento_item_extras ?? [], l.servico)
  return {
    ...ligacoesDaLinha(l),
    servico: l.servico,
    idiomaOrigem: l.idioma_origem,
    destinos: porOrdem(l.orcamento_item_destinos).map(destinoLido),
    duplaDireta: l.dupla_direta,
    mesmoArquivoAnterior: l.mesmo_arquivo_anterior,
    palavras: l.palavras,
    quantidadeArquivos: l.quantidade_arquivos,
    formatacao: l.formatacao,
    formatacaoConferida: l.formatacao_conferida,
    formatacaoTodosArquivos: l.formatacao_todos_arquivos,
    formatacaoQtdArquivos: l.formatacao_qtd_arquivos,
    paginas: l.paginas,
    imagens: l.imagens,
    precoFormatacao: de4(l.formatacao_preco_unitario),
    entrega: l.entrega,
    extras,
    legenda: l.legenda,
    legendaTipo: l.legendagem,
    minutosLegenda: minutosLidos(l.minutos_legenda),
    videos: (l.videos_duracao_seg ?? []).map((duracaoSeg) => ({ duracaoSeg })),
    eventos: porOrdem(l.orcamento_item_eventos).map((e) => ({
      id: e.id,
      data: e.data,
      inicio: hora(e.inicio),
      fim: hora(e.fim),
    })),
    apostilamento,
    arquivos: porOrdem(l.orcamento_item_arquivos).map((a) => ({
      id: a.id,
      nome: a.nome ?? '',
      paginas: a.paginas,
      imagens: a.imagens,
      digitalizado: a.digitalizado,
      palavrasWord: a.palavras_word,
      duracaoSegundos: a.duracao_seg,
      selecaoPaginas: a.selecao_paginas ?? '',
      palavras: a.palavras,
    })),
    paginasPrevistas: porOrdem(l.orcamento_item_paginas_previstas).map((p) => ({
      id: p.id,
      descricao: p.descricao ?? '',
      paginas: p.paginas,
      palavras: p.palavras,
    })),
    unidade: l.unidade,
    quantidadeManual: de2(l.quantidade_manual),
    precoSugerido: de4(l.preco_sugerido),
    minimoPadrao: de2(l.minimo_padrao),
    unidadeVideo: l.unidade_video === 'palavra' ? 'palavra' : 'lauda',
    paginasParciais: l.paginas_parciais,
    semTaxaArquivo: l.sem_taxa_arquivo,
    legendaAntes: l.legenda_antes,
    prazoDaOpcao,
  }
}

/** O que liga a linha gravada a outra: o "+ idioma" de origem e a etapa da versão dupla. */
function ligacoesDaLinha(l: LinhaItem): ItemLigado {
  const etapa = l.dupla_etapa
  return {
    id: l.id,
    origemExtraDe: l.item_origem_de_id,
    dupla: l.dupla_grupo && (etapa === 1 || etapa === 2) ? { grupo: l.dupla_grupo, etapa } : null,
  }
}

/**
 * As linhas dos itens na ordem da tela. A `ordem` gravada é a posição na lista inteira: uma opção pode ter os itens
 * intercalados com os de outra (T-196). Em orçamento com a ordem contada por opção, ou que poria as opções fora do
 * número delas, vale a ordem das opções.
 */
function linhasNaOrdem(opcoes: readonly LinhaOpcao[]): { item: LinhaItem; opcao: LinhaOpcao }[] {
  const linhas = opcoes.flatMap((opcao) => porOrdem(opcao.orcamento_itens).map((item) => ({ item, opcao })))
  if (new Set(linhas.map((l) => l.item.ordem)).size !== linhas.length) return linhas
  const geral = [...linhas].sort((a, b) => a.item.ordem - b.item.ordem)
  const numeros = [...new Set(geral.map((l) => l.opcao))].map((o) => o.numero)
  return numeros.every((n, k) => k === 0 || numeros[k - 1] < n) ? geral : linhas
}

/**
 * O inverso de `paraEnvio`, a partir da leitura aninhada (`orcamentos` → `orcamento_opcoes` →
 * `orcamento_itens` → filhas). Ordena por número/ordem. Orçamento sem opção (reservado pela T-52) volta
 * como uma opção vazia: sem itens.
 */
export function deLinhas(l: LinhaOrcamento): OrcamentoGravavel {
  const opcoes = [...(l.orcamento_opcoes ?? [])].sort((a, b) => a.numero - b.numero)
  const linhasDosItens = linhasNaOrdem(opcoes)
  const ligacoes = linhasDosItens.map(({ item }) => ligacoesDaLinha(item))
  const porServico =
    l.com_opcoes &&
    temLigadosSeparados(
      ligacoes,
      linhasDosItens.map((x) => x.opcao),
    )
  const ativas = opcoesAtivas(l.com_opcoes, ligacoes, porServico)
  const itens = linhasDosItens.map(({ item, opcao }) =>
    itemLido(
      item,
      ativas
        ? {
            dias: opcao.prazo_dias,
            data: opcao.prazo,
            clienteDias: opcao.prazo_cliente_dias,
            manual: opcao.prazo_manual,
          }
        : { ...PRAZO_DA_OPCAO_VAZIO },
    ),
  )
  const de = de2(l.valor_revisto_de)
  const para = de2(l.valor_revisto_para)
  return {
    id: l.id,
    numero: l.numero,
    numeroLegado: l.numero_legado,
    // Só o orçamento interno do trabalho sem cobrança (T-120) leva a ligação; o comum fica como sempre foi.
    ...(l.job_original_id ? { jobOriginalId: l.job_original_id } : {}),
    atualizadoEm: l.atualizado_em,
    clienteId: l.cliente_id,
    solicitanteId: l.solicitante_id,
    solicitanteNome: l.solicitante_nome,
    consultorId: l.consultor_id,
    coordenadorId: l.coordenador_id,
    canal: l.canal,
    recebidoEm: l.recebido_em,
    moeda: moedaDoBanco(l.moeda),
    mesmoServicoEPar: l.mesmo_servico_e_par,
    comOpcoes: l.com_opcoes,
    ...(porServico ? { opcoesPorServico: true as const } : {}),
    opcoesMesmosArquivos: l.opcoes_mesmos_arquivos,
    valorPorArquivo: l.valor_por_arquivo,
    urgente: l.urgente,
    urgenciaPct: de2(l.urgencia_pct) ?? 0,
    descontoTipo: l.desconto_tipo,
    descontoPct: de2(l.desconto_pct),
    descontoValor: de2(l.desconto_valor),
    bvTipo: l.bv_tipo,
    bvValor: de2(l.bv_valor),
    dispensaMinimo: l.dispensa_minimo,
    totalManual: de2(l.total_manual),
    condicaoPagamento: l.condicao_pagamento,
    condicaoDias: l.condicao_dias,
    condicaoTexto: l.condicao_texto,
    documentoFiscal: l.documento_fiscal,
    formaPagamento: l.forma_pagamento,
    prazoTipo: l.prazo_tipo,
    prazo: l.prazo,
    prazoHora: hora(l.prazo_hora),
    prazoDias: l.prazo_dias,
    prazoCliente: l.prazo_cliente,
    prazoClienteDias: l.prazo_cliente_dias,
    prazoManual: l.prazo_manual,
    previa: l.previa,
    obs: l.obs,
    obsFaturamento: l.obs_faturamento,
    marcos: {
      enviadoEm: l.enviado_em,
      arquivadoEm: l.arquivado_em,
      motivoArquivamento: l.motivo_arquivamento,
      documentoFinalEm: l.documento_final_em,
      valorRevisto: de !== null && para !== null && l.valor_revisto_em ? { de, para, em: l.valor_revisto_em } : null,
      valorMinimo: de2(l.valor_minimo),
    },
    idsDasOpcoes: opcoes.map((o) => o.id),
    parcelas: parcelasDeLinhas(l.orcamento_parcelas),
    itens,
  }
}

/** O aviso de quem abre para editar um orçamento do formato antigo. */
export const AVISO_OPCOES_JUNTAS =
  'As etapas e os idiomas do mesmo arquivo agora formam uma opção só. Confira o valor antes de salvar.'

/**
 * T-196 T3 e T4: passa o orçamento do formato antigo (cada etapa e cada idioma numa opção) para o novo, ao abrir para
 * editar: as partes ligadas ficam numa opção só, com o id da opção do serviço principal e o maior prazo entre elas. O
 * preço, o fornecedor e o custo de cada parte não mudam. Orçamento que já está no formato novo volta o mesmo.
 */
export function juntarOpcoes(orc: OrcamentoGravavel): OrcamentoGravavel {
  if (!orc.opcoesPorServico) return orc
  const { opcoesPorServico: _, ...resto } = orc
  const grupos = gruposDasOpcoes(orc.itens)
  const itens = [...orc.itens]
  for (const g of grupos) {
    const prazo = g
      .map((n) => orc.itens[n].prazoDaOpcao)
      .reduce((maior, p) => ((p.dias ?? -1) > (maior.dias ?? -1) ? p : maior))
    for (const n of g) itens[n] = { ...orc.itens[n], prazoDaOpcao: prazo }
  }
  return { ...resto, itens, idsDasOpcoes: grupos.flatMap(([n]) => orc.idsDasOpcoes[n] ?? []) }
}

// ---------------------------------------------------------------------------
// Adaptadores para as regras já escritas (T-36, T-37, T-38, T-43)

/** A cotação tem fornecedor: escolhido do cadastro ou com o nome digitado. */
export function temFornecedor(c: Pick<CotacaoGravavel, 'fornecedorId' | 'fornecedorNome'> | null | undefined): boolean {
  return !!c && (!!c.fornecedorId || !!c.fornecedorNome?.trim())
}

/** O item no formato das regras (T-36): nomes dos arquivos, risco de formatação, mídia, cotação resumida. */
export function itemDoDominio(it: ItemGravavel): ItemOrcamento {
  const nomes = it.arquivos.map((a) => a.nome.trim()).filter(Boolean)
  const risco = riscoDeFormatacao({
    servicoAceitaFormatacao: temFormatacao(it.servico),
    formatacao: it.formatacao ? NOME_DA_FORMATACAO[it.formatacao] : null,
    arquivos: it.arquivos,
  })
  const x = it.extras
  return {
    id: it.id,
    servico: it.servico,
    idiomaOrigem: it.idiomaOrigem,
    origemExtraDe: it.origemExtraDe,
    destinos: it.destinos.map((d) => ({
      idioma: d.idioma,
      preco: d.preco,
      precoVideo: d.precoVideo,
      precoLegendaMinuto: d.precoLegendaMinuto,
      sujeitoAoMinimo: d.sujeitoAoMinimo,
      cotacao: d.cotacao
        ? {
            fornecedorValor:
              it.servico === 'interpretacao' ? totalDosInterpretes(d.cotacao.interpretes) : d.cotacao.fornecedorValor,
            estimada: d.cotacao.estimada,
            valorFechado: d.cotacao.valorClienteManual,
            comFornecedor: temFornecedor(d.cotacao),
          }
        : null,
    })),
    dupla: it.dupla,
    duplaDireta: it.duplaDireta,
    mesmoArquivoAnterior: it.mesmoArquivoAnterior,
    palavras: it.palavras,
    quantidadeArquivos: it.quantidadeArquivos,
    nomesArquivos: nomes,
    formatacao: it.formatacao,
    formatacaoEmRisco: risco !== null,
    formatacaoConferida: it.formatacaoConferida,
    formatacaoTodosArquivos: it.formatacaoTodosArquivos,
    formatacaoQtdArquivos: it.formatacaoQtdArquivos,
    paginas: it.paginas,
    imagens: it.imagens,
    precoFormatacao: it.precoFormatacao,
    entrega: it.entrega,
    extras: {
      cdt: x.cdt ? { valorTotal: x.cdt.valorTotal } : null,
      apostila: x.apostila ? { valorUnitario: x.apostila.valorUnitario } : null,
      reconhecimento: x.reconhecimento ? { valorUnitario: x.reconhecimento.valorUnitario } : null,
      etiqueta: x.etiqueta,
      taxaServico: x.taxaServico,
      envio: x.envio ? { meio: x.envio.meio, valor: x.envio.valor } : null,
    },
    legenda: it.legenda,
    legendaTipo: it.legendaTipo,
    temArquivoDeMidia: it.arquivos.some((a) => tipoDeArquivo(a.nome).audioOuVideo),
    minutosLegenda: it.minutosLegenda,
    videos: it.videos.map((v) => ({ duracaoSeg: v.duracaoSeg })),
    eventos: it.eventos.map((e) => ({ data: e.data, inicio: e.inicio, fim: e.fim })),
    apostilamento: it.apostilamento
      ? {
          quantidade: it.apostilamento.quantidade,
          valorCartorio: it.apostilamento.valorCartorio,
          taxaServico: it.apostilamento.taxaServico,
        }
      : null,
  }
}

/**
 * O complemento de valor do item (T-43), montado do que está gravado. Nunca o vazio: a unidade vem do
 * item. Tudo em reais (T-140).
 */
export function complementoDoItem(it: ItemGravavel, previa = true): ComplementoDeValor {
  const paginasDosDocumentos = it.arquivos
    .map((a) => (it.paginasParciais ? paginasUsadas(a) : (a.paginas ?? 0)))
    .filter((n) => n > 0)
  const segundosAudioVideo = it.arquivos
    .filter((a) => tipoDeArquivo(a.nome).audioOuVideo)
    .reduce((soma, a) => soma + (a.duracaoSegundos ?? 0), 0)
  const cotacoes = it.destinos.map((d): CotacaoDeValor | null => {
    if (!d.cotacao) return null
    const c: CotacaoDeValor = {
      acrescimoPct: d.cotacao.acrescimoPct,
    }
    if (it.servico === 'interpretacao') c.interpretes = d.cotacao.interpretes.map((p) => ({ valor: p.valor }))
    return c
  })
  return {
    unidade: it.unidade,
    // As páginas previstas só valem no orçamento prévio (T-59 R3).
    palavrasPrevistas: palavrasPrevistasDoItem(it, previa),
    quantidadeManual: it.quantidadeManual,
    paginasDosDocumentos,
    unidadeVideo: it.unidadeVideo,
    semTaxaArquivo: it.semTaxaArquivo,
    segundosAudioVideo,
    cotacoes,
    acrescimoApostilaPct: it.extras.apostila?.acrescimoPct ?? null,
    acrescimoReconhecimentoPct: it.extras.reconhecimento?.acrescimoPct ?? null,
    acrescimoApostilamentoPct: it.apostilamento?.acrescimoPct ?? null,
  }
}

/** O que `paraValidar` lê de fora do orçamento (cadastros e o job). */
export interface ContextoParaValidar {
  /** Nome e tipo do cliente escolhido (nulo = ainda sem cliente). */
  cliente: { nome: string; tipo: TipoCliente | null } | null
  /** Nome do solicitante cadastrado (quando há `solicitanteId`). */
  nomeDoSolicitante: string | null
  temJob: boolean
}

/** O orçamento no formato da validação (T-36): o que falta preencher. */
export function paraValidar(orc: OrcamentoGravavel, ctx: ContextoParaValidar): OrcamentoParaValidar {
  const data = (instante: string | null) => (instante ? dataDeInstante(instante) : null)
  return {
    cliente: { id: orc.clienteId, nome: ctx.cliente?.nome ?? '', tipo: ctx.cliente?.tipo ?? null },
    solicitante: textoOuNulo(orc.solicitanteNome) ?? textoOuNulo(ctx.nomeDoSolicitante),
    consultorId: orc.consultorId,
    itens: orc.itens.map(itemDoDominio),
    comOpcoes: orc.comOpcoes,
    ...(orc.opcoesPorServico ? { opcoesPorServico: true } : {}),
    prazo: { tipo: orc.prazoTipo, data: orc.prazo, dataCliente: orc.prazoCliente },
    condicaoPagamento: orc.condicaoPagamento,
    formaPagamento: orc.formaPagamento,
    valorPorArquivo: orc.valorPorArquivo,
    totalManual: orc.totalManual,
    enviadoEm: data(orc.marcos.enviadoEm),
    arquivadoEm: data(orc.marcos.arquivadoEm),
    temJob: ctx.temJob,
  }
}

const NOME_DO_MEIO: Readonly<Record<MeioEnvio, string>> = { correios: 'Correios', motoboy: 'Motoboy' }

/** O item no formato da sugestão de prazo (T-37). Envio pelos Correios conta no prazo; por motoboy, não. */
export function itemParaPrazo(it: ItemGravavel, catalogo: CatalogoIdiomas): ItemParaPrazo {
  const dominio = itemDoDominio(it)
  const extras: ExtraDoItem[] = []
  if (it.servico === 'juramentada') {
    const x = it.extras
    if (x.cdt) extras.push({ tipo: 'cdt', diasUteis: x.cdt.diasUteis })
    if (x.apostila) extras.push({ tipo: 'apostila', diasUteis: x.apostila.diasUteis })
    if (x.reconhecimento) extras.push({ tipo: 'reconhecimento_firma', diasUteis: x.reconhecimento.diasUteis })
    if (x.etiqueta) extras.push({ tipo: 'etiqueta', diasUteis: null })
    if (x.taxaServico !== null) extras.push({ tipo: 'taxa_servico', diasUteis: null })
    if (x.envio)
      extras.push({
        tipo: 'envio',
        diasUteis: x.envio.diasUteis,
        descricao: x.envio.meio ? NOME_DO_MEIO[x.envio.meio] : null,
      })
  }
  return {
    servico: it.servico,
    palavras: it.palavras,
    formatacao: it.formatacao,
    paginas: it.paginas,
    segundosVideo: it.servico === 'video' ? segundosDosVideos(dominio) : 0,
    destinos: alvosDoItem(dominio).map(({ indice }) => ({
      externo: precisaDeFornecedor(dominio, indice, catalogo),
      fornecedorPrazoDu: it.destinos[indice]?.cotacao?.fornecedorPrazoDu ?? null,
    })),
    extras,
  }
}

// ---------------------------------------------------------------------------
// O que a leitura devolve depois de gravar (atualização otimista da tela e testes de ida e volta)

/**
 * As linhas que a leitura aninhada devolve para um envio gravado, sem ir ao banco: os campos que só o
 * banco preenche (número, `atualizado_em`) vêm de `gravado`; os marcos ficam vazios; o resto é o envio.
 */
export function linhasDoEnvio(
  dados: DadosSalvarOrcamento,
  gravado: { id: string; numero: number | null; atualizadoEm: string },
): LinhaOrcamento {
  const { opcoes, ...cab } = dados
  return {
    ...cab,
    id: gravado.id,
    numero: gravado.numero,
    numero_legado: null,
    atualizado_em: gravado.atualizadoEm,
    cliente_id: dados.cliente_id ?? '',
    valor_minimo: null,
    documento_final_em: null,
    valor_revisto_de: null,
    valor_revisto_para: null,
    valor_revisto_em: null,
    enviado_em: null,
    arquivado_em: null,
    motivo_arquivamento: null,
    orcamento_opcoes: opcoes.map(({ itens, ...o }) => ({
      ...o,
      orcamento_itens: itens.map(({ destinos, arquivos, extras, eventos, paginas_previstas, ...it }) => ({
        ...it,
        orcamento_item_destinos: destinos.map(({ cotacao, ...d }) => ({
          ...d,
          fornecedor_id: cotacao?.fornecedor_id ?? null,
          fornecedor_valor: cotacao?.fornecedor_valor ?? null,
          fornecedor_moeda: cotacao?.fornecedor_moeda ?? null,
          fornecedor_prazo_du: cotacao?.fornecedor_prazo_du ?? null,
          acrescimo_pct: cotacao?.acrescimo_pct ?? null,
          valor_cliente_manual: cotacao?.valor_cliente_manual ?? null,
          estimada: cotacao?.estimada ?? false,
          orcamento_destino_profissionais: (cotacao?.interpretes ?? []).map((p) => ({ ...p })),
        })),
        orcamento_item_arquivos: arquivos.map((a) => ({ ...a })),
        orcamento_item_extras: extras.map((x) => ({ ...x })),
        orcamento_item_eventos: eventos.map((e) => ({ ...e })),
        orcamento_item_paginas_previstas: paginas_previstas.map((p) => ({ ...p })),
      })),
    })),
  }
}
