// Exportar os dados (T-103): planilhas CSV que abrem direto no Excel em português. Funções puras, sem React nem
// Supabase. O que cada conjunto traz, a formatação das células e a proteção contra fórmula ficam aqui; a leitura
// paginada fica em src/lib/exportacaoLeitura.ts e a tela em src/app/exportar.
//
// Regras (spec T-103): quem exporta é a coordenação e o financeiro; nada de CPF/CNPJ, dado bancário, Pix de pessoa nem
// auditoria; dinheiro em decimal exato (nunca float) com a moeda na coluna ao lado; datas dd/mm/aaaa; excluídos e
// cancelados saem com a coluna "Situação"; texto que começa com = + - @ sai protegido contra fórmula do Excel.

import { deNumericBanco, formatarDecimalBR } from './dinheiro'
import type { Perfil } from './equipe'
import { faixasDeJson, faixasParaTexto } from './faixas'
import { NOME_CURTO_DO_SERVICO } from './orcamento/item'

/** Quem exporta (T-35, rodada 5, resposta 38). Exportar não dá acesso novo: o que sai é o que o perfil já lê. */
export const PERFIS_DA_EXPORTACAO: readonly Perfil[] = ['coordenacao', 'financeiro']

export function podeExportar(perfil: Perfil | null | undefined): boolean {
  return !!perfil && PERFIS_DA_EXPORTACAO.includes(perfil)
}

// ---------------------------------------------------------------------------------------------------------------
// Células e arquivo

export type TipoDeColuna =
  | 'texto'
  | 'inteiro'
  | 'valor' // dinheiro, 2 casas (numeric(14,2))
  | 'preco' // preço unitário, 4 casas (numeric(14,4))
  | 'percentual' // numeric(6,2)
  | 'data' // coluna `date` (ou o início de um texto ISO): sem passar por fuso
  | 'dataHora' // instante (timestamptz), no horário de Brasília
  | 'hora' // coluna `time`: "18:00:00" sai "18:00"
  | 'simNao'
  | 'rotulo' // código do banco → texto da tela (`rotulos`)
  | 'lista' // vetor de textos

/** Uma linha lida do banco (com os dados das tabelas ligadas dentro). */
export type Linha = Record<string, unknown>

export interface Coluna {
  /** Cabeçalho, em português. */
  titulo: string
  tipo: TipoDeColuna
  /**
   * Caminho do valor na linha lida ("nome" ou "clientes.nome"). Também é o que a conferência de colunas proibidas
   * (`conjuntoSeguro`) examina, mesmo quando a coluna é calculada por `derivar`.
   */
  campo: string
  /** Só para `rotulo`. */
  rotulos?: Readonly<Record<string, string>>
  /** Valor calculado da linha (ex.: a "Situação"); no lugar de `campo`. O resultado passa pela formatação do `tipo`. */
  derivar?: (linha: Linha) => unknown
}

const COMECA_FORMULA = /^[=+\-@\t\r]/
const PRECISA_ASPAS = /[;"\r\n]/

/**
 * Uma célula de TEXTO pronta para o arquivo: texto que começa com `=`, `+`, `-`, `@` (ou tab/retorno) ganha uma aspa
 * simples na frente, para o Excel não executar como fórmula; aspas dobram, e `;` ou quebra de linha põem a célula
 * entre aspas (a linha não se desmonta). `proteger: false` é para números de verdade ("-10,00"), que vêm de coluna
 * numérica e não são texto malicioso.
 */
export function escaparCelula(texto: string, proteger = true): string {
  const seguro = proteger && COMECA_FORMULA.test(texto) ? `'${texto}` : texto
  return PRECISA_ASPAS.test(seguro) ? `"${seguro.replaceAll('"', '""')}"` : seguro
}

/** Valor fora do padrão: sai como está, com a marca "conferir", para a planilha inteira não travar por uma linha. */
export function marcaConferir(valor: unknown): string {
  const texto = typeof valor === 'object' ? JSON.stringify(valor) : String(valor)
  return `conferir: ${texto.slice(0, 100)}`
}

/** Decimal inteiro na escala (já exato) → "1234,50": sem separador de milhar, para o Excel ler como número. */
function decimalSemMilhar(valor: unknown, casas: 2 | 4): string {
  try {
    const inteiro = deNumericBanco(valor as string | number | null | undefined, casas)
    return inteiro === null ? '' : formatarDecimalBR(inteiro, casas).replaceAll('.', '')
  } catch {
    return marcaConferir(valor)
  }
}

const DATA_ISO = /^(\d{4})-(\d{2})-(\d{2})/

/** "2026-12-05" (ou com hora) → "05/12/2026", lendo o texto (um `Date` deslocaria o dia pelo fuso). Vazio → "". */
export function dataParaCelula(valor: unknown): string {
  if (typeof valor !== 'string') return ''
  const m = DATA_ISO.exec(valor)
  return m ? `${m[3]}/${m[2]}/${m[1]}` : ''
}

const FORMATO_DATA_HORA = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

/** Instante do banco → "05/12/2026 14:30" no horário de Brasília. Vazio ou inválido → "". */
export function dataHoraParaCelula(valor: unknown): string {
  if (typeof valor !== 'string' || valor === '') return ''
  const instante = new Date(valor)
  if (Number.isNaN(instante.getTime())) return ''
  const p = Object.fromEntries(FORMATO_DATA_HORA.formatToParts(instante).map((x) => [x.type, x.value]))
  return `${p.day}/${p.month}/${p.year} ${p.hour}:${p.minute}`
}

/** Texto de uma célula de acordo com o tipo da coluna; nulo e vazio saem vazios (nunca "0"). */
export function formatarCelula(coluna: Pick<Coluna, 'tipo' | 'rotulos'>, valor: unknown): string {
  if (valor === null || valor === undefined) return ''
  switch (coluna.tipo) {
    case 'texto':
      return String(valor)
    case 'inteiro':
      if (valor === '') return ''
      return Number.isFinite(Number(valor)) ? String(Math.trunc(Number(valor))) : marcaConferir(valor)
    case 'valor':
    case 'percentual':
      return decimalSemMilhar(valor, 2)
    case 'preco':
      return decimalSemMilhar(valor, 4)
    case 'data':
      return valor === '' ? '' : dataParaCelula(valor) || marcaConferir(valor)
    case 'dataHora':
      return valor === '' ? '' : dataHoraParaCelula(valor) || marcaConferir(valor)
    case 'hora':
      return valor === '' ? '' : /^\d{2}:\d{2}/.test(String(valor)) ? String(valor).slice(0, 5) : marcaConferir(valor)
    case 'simNao':
      return valor === true ? 'Sim' : valor === false ? 'Não' : ''
    case 'rotulo':
      return coluna.rotulos?.[String(valor)] ?? String(valor)
    case 'lista':
      return Array.isArray(valor) ? valor.map(String).join(', ') : String(valor)
  }
}

/** Colunas cujo texto o Excel poderia ler como fórmula: só as de texto (números e datas saem como número). */
function ehTexto(tipo: TipoDeColuna): boolean {
  return tipo === 'texto' || tipo === 'rotulo' || tipo === 'lista'
}

/** O valor da coluna na linha: caminho ("clientes.nome") ou o cálculo de `derivar`. Lista no meio do caminho: o 1º. */
export function valorDaLinha(coluna: Pick<Coluna, 'campo' | 'derivar'>, linha: Linha): unknown {
  if (coluna.derivar) return coluna.derivar(linha)
  let atual: unknown = linha
  for (const parte of coluna.campo.split('.')) {
    if (Array.isArray(atual)) atual = atual[0]
    if (atual === null || atual === undefined || typeof atual !== 'object') return null
    atual = (atual as Record<string, unknown>)[parte] ?? null
  }
  return Array.isArray(atual) && atual.length > 0 && typeof atual[0] === 'object' ? atual[0] : atual
}

/** Uma linha para cada elemento da lista `campo` (a linha se repete; sem elementos, sai uma vez, com o vazio). */
export function desdobrar(linhas: readonly Linha[], campo: string, como: string): Linha[] {
  return linhas.flatMap((linha) => {
    const filhos = linha[campo]
    if (!Array.isArray(filhos) || filhos.length === 0) return [{ ...linha, [como]: null }]
    return filhos.map((filho) => ({ ...linha, [como]: filho }))
  })
}

const BOM = '﻿'
const SEPARADOR = ';'
const FIM_DE_LINHA = '\r\n'

/**
 * O arquivo CSV: UTF-8 com BOM, separador `;` e fim de linha CRLF (é o que o Excel em português abre sem assistente),
 * cabeçalho em português e uma linha por registro. Sem registros, só o cabeçalho.
 */
export function montarCsv(colunas: readonly Coluna[], linhas: readonly Linha[]): string {
  const cabecalho = colunas.map((c) => escaparCelula(c.titulo)).join(SEPARADOR)
  const corpo = linhas.map((linha) =>
    colunas.map((c) => escaparCelula(formatarCelula(c, valorDaLinha(c, linha)), ehTexto(c.tipo))).join(SEPARADOR),
  )
  return BOM + [cabecalho, ...corpo].join(FIM_DE_LINHA) + FIM_DE_LINHA
}

/** "prime-clientes-2026-12-16.csv". */
export function nomeDoArquivo(conjunto: string, dia: string): string {
  return `prime-${conjunto}-${dia}.csv`
}

// ---------------------------------------------------------------------------------------------------------------
// Conjuntos

export type GrupoDeExportacao = 'clientes' | 'orcamentos' | 'jobs' | 'financeiro' | 'equipe' | 'referencias'

export const TITULO_DO_GRUPO: Readonly<Record<GrupoDeExportacao, string>> = {
  clientes: 'Clientes',
  orcamentos: 'Orçamentos',
  jobs: 'Jobs',
  financeiro: 'Financeiro',
  equipe: 'Equipe e executores externos',
  referencias: 'Cadastros de apoio',
}

export interface Conjunto {
  /** Vai no nome do arquivo e no registro do banco (lista fechada em `exportacoes_conjunto`). */
  id: string
  nome: string
  descricao: string
  grupo: GrupoDeExportacao
  perfis: readonly Perfil[]
  /** Tabela lida, com as MESMAS colunas das telas (nada de consulta mais ampla). */
  tabela: string
  /** Colunas e tabelas ligadas da consulta (sintaxe do PostgREST), sem `*`. */
  selecao: string
  /** Ordem estável da leitura paginada. */
  ordem: string
  /** Só linhas com este valor na coluna (igualdade). */
  filtro?: { coluna: string; valor: string }
  /**
   * Antes de montar o arquivo, o orçamento ganha o campo `situacao_calculada` (a mesma conta da tela) e o custo ganha
   * `adiantado_em_vigor` (T-198).
   */
  enriquecer?: 'situacao-do-orcamento' | 'adiantado-dos-custos'
  /** Linhas por consulta quando cada linha é pesada (padrão: o limite do banco, 1000). */
  pagina?: number
  /** Uma linha por elemento da lista ligada (`campo`), que passa a se chamar `como` nas colunas. */
  desdobrar?: { campo: string; como: string }
  colunas: readonly Coluna[]
}

const texto = (titulo: string, campo: string): Coluna => ({ titulo, tipo: 'texto', campo })
const inteiro = (titulo: string, campo: string): Coluna => ({ titulo, tipo: 'inteiro', campo })
const valor = (titulo: string, campo: string): Coluna => ({ titulo, tipo: 'valor', campo })
const preco = (titulo: string, campo: string): Coluna => ({ titulo, tipo: 'preco', campo })
const percentual = (titulo: string, campo: string): Coluna => ({ titulo, tipo: 'percentual', campo })
const data = (titulo: string, campo: string): Coluna => ({ titulo, tipo: 'data', campo })
const dataHora = (titulo: string, campo: string): Coluna => ({ titulo, tipo: 'dataHora', campo })
const hora = (titulo: string, campo: string): Coluna => ({ titulo, tipo: 'hora', campo })
const simNao = (titulo: string, campo: string): Coluna => ({ titulo, tipo: 'simNao', campo })
const rotulo = (titulo: string, campo: string, rotulos: Readonly<Record<string, string>>): Coluna => ({
  titulo,
  tipo: 'rotulo',
  campo,
  rotulos,
})
const moeda = (campo = 'moeda'): Coluna => texto('Moeda', campo)
const calculada = (titulo: string, tipo: TipoDeColuna, campo: string, derivar: (l: Linha) => unknown): Coluna => ({
  titulo,
  tipo,
  campo,
  derivar,
})

const em = (linha: Linha, caminho: string): unknown => valorDaLinha({ campo: caminho }, linha)

/** "Situação" de quem tem `ativo`: o inativo NÃO some do arquivo (AGENTS.md regra 7). */
const situacaoAtiva = (): Coluna =>
  calculada('Situação', 'texto', 'ativo', (l) => (em(l, 'ativo') === false ? 'Inativo' : 'Ativo'))

const IDIOMA = (alias: string) => `${alias}(nome)`

const TIPO_DE_CLIENTE: Readonly<Record<string, string>> = {
  pf: 'Pessoa física',
  pj: 'Pessoa jurídica',
  agencia: 'Agência',
  estrangeira: 'Empresa estrangeira',
}
const DIRECAO: Readonly<Record<string, string>> = { traducao: 'Tradução', versao: 'Versão' }
const UNIDADE: Readonly<Record<string, string>> = {
  palavra: 'Palavra',
  lauda: 'Lauda',
  pagina: 'Página',
  documento: 'Documento',
  imagem: 'Imagem',
  minuto: 'Minuto',
  hora: 'Hora',
}
const UNIDADE_DA_REGRA: Readonly<Record<string, string>> = {
  lauda: 'Por lauda',
  palavra: 'Por palavra',
  pagina: 'Por página/folha do documento',
  fixo: 'Valor fixo por job',
  manual: 'Informado pelo tradutor',
}
const SERVICO_DO_PRECO: Readonly<Record<string, string>> = {
  simples: 'Simples',
  juramentada: 'Juramentada',
  revisao: 'Revisão',
  diagramacao_pagina: 'Diagramação (por página)',
  imagem: 'Imagem',
}
const ENTREGA: Readonly<Record<string, string>> = { digital: 'Digital', fisico: 'Físico' }
const PRAZO_TIPO: Readonly<Record<string, string>> = { ideal: 'Ideal', fatal: 'Fatal', data: 'Data' }
const MOTIVO_DO_ARQUIVAMENTO: Readonly<Record<string, string>> = {
  recusado: 'O cliente recusou',
  sem_resposta: 'O cliente não respondeu',
  descartado: 'Descartado',
}
const BASE_DO_VENCIMENTO: Readonly<Record<string, string>> = { entrega: 'Entrega', nota: 'Nota' }
const TIPO_DA_NOTA: Readonly<Record<string, string>> = { nf: 'Nota fiscal', invoice: 'Invoice' }
const CATEGORIA_DO_EXTERNO: Readonly<Record<string, string>> = {
  simples: 'Simples',
  juramentada: 'Juramentado',
  interpretacao: 'Intérprete',
}
const QUANDO_PAGAR: Readonly<Record<string, string>> = {
  aprovacao: 'Mediante aprovação',
  dias: 'Dias depois da conclusão',
  mes20: 'Dia 20 do mês seguinte',
  outro: 'Outro',
  antecipado: 'Adiantado, antes do trabalho',
  combinado: 'Combinado caso a caso',
}
const PERFIL: Readonly<Record<string, string>> = {
  coordenacao: 'Coordenação',
  comercial: 'Comercial',
  financeiro: 'Financeiro',
  executor: 'Executor',
}
const MODO_DA_CONDICAO: Readonly<Record<string, string>> = {
  antecipado: 'Antecipado',
  nota: 'Na nota',
  mensal: 'Mensal',
}
const ORIGEM_DA_ETAPA: Readonly<Record<string, string>> = {
  gerada: 'Gerada pelo serviço',
  manual: 'Manual',
  correcao: 'Correção',
  rodada: 'Nova rodada',
}

/**
 * Situação do orçamento: os mesmos rótulos da tela (A completar, Pronto para envio, Aguardando aprovação, Aprovado,
 * Arquivado...). O cálculo é o `statusDoOrcamento` da tela, feito na leitura (src/lib/exportacaoOrcamentos.ts), que
 * põe o resultado na linha; sem ele a célula avisa "Conferir" em vez de chutar um rótulo.
 */
function situacaoDoOrcamento(l: Linha): string {
  const situacao = em(l, 'situacao_calculada')
  return typeof situacao === 'string' && situacao !== '' ? situacao : 'Conferir'
}

/** Pago: o pagamento que quita está em vigor, ou o adiantado já cobre o valor (T-198: não falta nada). */
function situacaoDoCustoExportado(l: Linha): string {
  if (em(l, 'pagamento_id') && !em(l, 'pagamentos_fornecedores.estornado_em')) return 'Pago'
  const numero = (campo: string) => deNumericBanco((em(l, campo) ?? null) as string | number | null, 2) ?? 0
  const adiantado = numero('adiantado_em_vigor')
  return adiantado > 0 && adiantado >= numero('valor_final') ? 'Pago' : 'A pagar'
}

/** Situação do job, na ordem de força: cancelado, aprovação desfeita, liberado, realizado, em andamento. */
function situacaoDoJob(l: Linha): string {
  if (em(l, 'cancelado_em')) return 'Cancelado'
  if (em(l, 'aprovacao_desfeita_em')) return 'Aprovação desfeita'
  if (em(l, 'liberado_em')) return 'Liberado'
  if (em(l, 'pronto_em')) return 'Realizado'
  return 'Em andamento'
}

/** "Estornado" quando há estorno; senão o texto dado. */
const situacaoComEstorno = (campo: string, vigente: string): Coluna =>
  calculada('Situação', 'texto', campo, (l) => (em(l, campo) ? 'Estornado' : vigente))

const REFERENCIAS_DE_LEITURA: readonly Perfil[] = PERFIS_DA_EXPORTACAO
const SO_COORDENACAO: readonly Perfil[] = ['coordenacao']

export const CONJUNTOS: readonly Conjunto[] = [
  // ---- Clientes -----------------------------------------------------------------------------------------------
  {
    id: 'clientes',
    nome: 'Clientes',
    descricao: 'Cadastro de todos os clientes, inclusive os inativos, sem o CPF ou CNPJ.',
    grupo: 'clientes',
    perfis: PERFIS_DA_EXPORTACAO,
    tabela: 'clientes',
    selecao:
      'id, nome, tipo, email, telefone, cliente_desde, moeda, valor_minimo, urgencia_pct, bv_tipo, bv_valor, ' +
      'follow_up_dias, follow_up_ultimo, vencimento_base, obs, particularidades_trabalho, ' +
      'particularidades_financeiro, pendente, ativo, desativado_em, criado_em, ' +
      'atendente:pessoas!clientes_atendente_id_fkey(nome), forma:formas_pagamento(nome), ' +
      'condicao:condicoes_pagamento(nome)',
    ordem: 'id',
    colunas: [
      texto('Nome', 'nome'),
      rotulo('Tipo', 'tipo', TIPO_DE_CLIENTE),
      texto('E-mail', 'email'),
      texto('Telefone', 'telefone'),
      texto('Atendente', 'atendente.nome'),
      data('Cliente desde', 'cliente_desde'),
      texto('Forma de pagamento', 'forma.nome'),
      texto('Condição de pagamento', 'condicao.nome'),
      rotulo('Base do vencimento', 'vencimento_base', BASE_DO_VENCIMENTO),
      percentual('Urgência (%)', 'urgencia_pct'),
      calculada('BV (%)', 'percentual', 'bv_valor', (l) => (em(l, 'bv_tipo') === 'pct' ? em(l, 'bv_valor') : null)),
      valor('Valor mínimo', 'valor_minimo'),
      calculada('BV (valor)', 'valor', 'bv_valor', (l) => (em(l, 'bv_tipo') === 'valor' ? em(l, 'bv_valor') : null)),
      moeda(),
      inteiro('Dias para o follow-up', 'follow_up_dias'),
      data('Último follow-up', 'follow_up_ultimo'),
      texto('Observações', 'obs'),
      texto('Particularidades do trabalho', 'particularidades_trabalho'),
      texto('Particularidades do financeiro', 'particularidades_financeiro'),
      simNao('Cadastro pendente', 'pendente'),
      situacaoAtiva(),
      data('Desativado em', 'desativado_em'),
      dataHora('Cadastrado em', 'criado_em'),
    ],
  },
  {
    id: 'solicitantes',
    nome: 'Solicitantes dos clientes',
    descricao: 'As pessoas de cada cliente que pedem orçamentos.',
    grupo: 'clientes',
    perfis: PERFIS_DA_EXPORTACAO,
    tabela: 'cliente_solicitantes',
    selecao: 'id, nome, email, telefone, ativo, clientes(nome)',
    ordem: 'id',
    colunas: [
      texto('Cliente', 'clientes.nome'),
      texto('Nome', 'nome'),
      texto('E-mail', 'email'),
      texto('Telefone', 'telefone'),
      situacaoAtiva(),
    ],
  },
  {
    id: 'precos-clientes',
    nome: 'Preços dos clientes',
    descricao: 'A tabela de preços combinada com cada cliente.',
    grupo: 'clientes',
    perfis: PERFIS_DA_EXPORTACAO,
    tabela: 'cliente_precos',
    selecao:
      'id, servico, direcao, unidade, valor, moeda, ativo, clientes(nome), ' +
      `origem:${IDIOMA('idiomas!cliente_precos_idioma_origem_fkey')}, ` +
      `destino:${IDIOMA('idiomas!cliente_precos_idioma_destino_fkey')}`,
    ordem: 'id',
    colunas: [
      texto('Cliente', 'clientes.nome'),
      rotulo('Serviço', 'servico', SERVICO_DO_PRECO),
      rotulo('Direção', 'direcao', DIRECAO),
      texto('Idioma de origem', 'origem.nome'),
      texto('Idioma de destino', 'destino.nome'),
      rotulo('Unidade', 'unidade', UNIDADE),
      preco('Preço', 'valor'),
      moeda(),
      situacaoAtiva(),
    ],
  },
  {
    id: 'precos-padrao',
    nome: 'Preços padrão',
    descricao: 'A tabela de preços usada quando o cliente não tem preço próprio.',
    grupo: 'clientes',
    perfis: PERFIS_DA_EXPORTACAO,
    tabela: 'precos_padrao',
    selecao:
      'id, tipo_cliente, servico, direcao, unidade, valor, valor_minimo, moeda, ativo, ' +
      `origem:${IDIOMA('idiomas!precos_padrao_idioma_origem_fkey')}, ` +
      `destino:${IDIOMA('idiomas!precos_padrao_idioma_destino_fkey')}`,
    ordem: 'id',
    colunas: [
      rotulo('Tipo de cliente', 'tipo_cliente', TIPO_DE_CLIENTE),
      rotulo('Serviço', 'servico', SERVICO_DO_PRECO),
      rotulo('Direção', 'direcao', DIRECAO),
      texto('Idioma de origem', 'origem.nome'),
      texto('Idioma de destino', 'destino.nome'),
      rotulo('Unidade', 'unidade', UNIDADE),
      preco('Preço', 'valor'),
      valor('Valor mínimo', 'valor_minimo'),
      moeda(),
      situacaoAtiva(),
    ],
  },
  // ---- Orçamentos ---------------------------------------------------------------------------------------------
  {
    id: 'orcamentos',
    nome: 'Orçamentos',
    descricao: 'Cabeçalho de cada orçamento, uma linha por opção, com o total e a situação.',
    grupo: 'orcamentos',
    perfis: PERFIS_DA_EXPORTACAO,
    tabela: 'orcamentos',
    selecao:
      'id, numero, recebido_em, enviado_em, prazo, prazo_hora, prazo_tipo, prazo_dias, canal, urgente, ' +
      'previa, solicitante_nome, moeda, arquivado_em, motivo_arquivamento, obs, criado_em, ' +
      'clientes(nome), consultor:pessoas!orcamentos_consultor_id_fkey(nome), ' +
      'coordenador:pessoas!orcamentos_coordenador_id_fkey(nome), ' +
      'jobs!jobs_orcamento_id_fkey(numero, aprovacao_desfeita_em), ' +
      'orcamento_opcoes(numero, total_sistema, moeda, prazo, prazo_dias)',
    ordem: 'id',
    desdobrar: { campo: 'orcamento_opcoes', como: 'opcao' },
    enriquecer: 'situacao-do-orcamento',
    colunas: [
      inteiro('Orçamento', 'numero'),
      texto('Cliente', 'clientes.nome'),
      texto('Solicitante', 'solicitante_nome'),
      texto('Consultor', 'consultor.nome'),
      texto('Coordenador', 'coordenador.nome'),
      calculada('Situação', 'texto', 'situacao_calculada', situacaoDoOrcamento),
      rotulo('Motivo do arquivamento', 'motivo_arquivamento', MOTIVO_DO_ARQUIVAMENTO),
      inteiro('Opção', 'opcao.numero'),
      valor('Total da opção', 'opcao.total_sistema'),
      texto('Moeda', 'opcao.moeda'),
      data('Recebido em', 'recebido_em'),
      data('Enviado em', 'enviado_em'),
      data('Prazo da opção', 'opcao.prazo'),
      inteiro('Prazo da opção (dias úteis)', 'opcao.prazo_dias'),
      data('Prazo do orçamento', 'prazo'),
      hora('Hora do prazo', 'prazo_hora'),
      rotulo('Tipo do prazo', 'prazo_tipo', PRAZO_TIPO),
      texto('Canal', 'canal'),
      simNao('Urgente', 'urgente'),
      simNao('Prévia', 'previa'),
      calculada('Job', 'inteiro', 'jobs.numero', (l) => {
        const vigente = (Array.isArray(l.jobs) ? (l.jobs as Linha[]) : []).find((j) => !j.aprovacao_desfeita_em)
        return vigente ? vigente.numero : null
      }),
      texto('Observações', 'obs'),
      dataHora('Criado em', 'criado_em'),
    ],
  },
  {
    id: 'orcamento-itens',
    nome: 'Itens dos orçamentos',
    descricao: 'Cada serviço dentro das opções dos orçamentos.',
    grupo: 'orcamentos',
    perfis: PERFIS_DA_EXPORTACAO,
    tabela: 'orcamento_itens',
    selecao:
      'id, ordem, servico, unidade, entrega, palavras, paginas, quantidade_arquivos, imagens, preco_sugerido, ' +
      'moeda, origem:idiomas!orcamento_itens_idioma_origem_fkey(nome), ' +
      'orcamento_opcoes(numero, orcamentos(numero, clientes(nome)))',
    ordem: 'id',
    colunas: [
      inteiro('Orçamento', 'orcamento_opcoes.orcamentos.numero'),
      texto('Cliente', 'orcamento_opcoes.orcamentos.clientes.nome'),
      inteiro('Opção', 'orcamento_opcoes.numero'),
      inteiro('Ordem do item', 'ordem'),
      rotulo('Serviço', 'servico', NOME_CURTO_DO_SERVICO),
      texto('Idioma de origem', 'origem.nome'),
      rotulo('Entrega', 'entrega', ENTREGA),
      inteiro('Palavras', 'palavras'),
      inteiro('Páginas', 'paginas'),
      inteiro('Quantidade de arquivos', 'quantidade_arquivos'),
      inteiro('Imagens', 'imagens'),
      rotulo('Unidade', 'unidade', UNIDADE),
      preco('Preço sugerido', 'preco_sugerido'),
      moeda(),
    ],
  },
  // ---- Jobs ---------------------------------------------------------------------------------------------------
  {
    id: 'jobs',
    nome: 'Jobs',
    descricao: 'Cada job com cliente, prazos, valor aprovado e situação (inclusive os cancelados).',
    grupo: 'jobs',
    perfis: PERFIS_DA_EXPORTACAO,
    tabela: 'jobs',
    selecao:
      'id, numero, aprovado_em, prazo, prazo_hora, prazo_tipo, prazo_cliente, previsao_recebimento, pronto_em, ' +
      'liberado_em, cancelado_em, motivo_cancelamento, aprovacao_desfeita_em, pedido_compra, imposto_pct, ' +
      'faturamento_mensal, vencimento_base, orcamento_aprovado, ' +
      'orcamentos!jobs_orcamento_id_fkey(numero, clientes(nome))',
    ordem: 'id',
    colunas: [
      inteiro('Job', 'numero'),
      inteiro('Orçamento', 'orcamentos.numero'),
      texto('Cliente', 'orcamentos.clientes.nome'),
      calculada('Situação', 'texto', 'cancelado_em', situacaoDoJob),
      texto('Motivo do cancelamento', 'motivo_cancelamento'),
      valor('Valor aprovado', 'orcamento_aprovado.valor'),
      texto('Moeda', 'orcamento_aprovado.moeda'),
      data('Aprovado em', 'aprovado_em'),
      data('Prazo de entrega', 'prazo'),
      hora('Hora do prazo', 'prazo_hora'),
      rotulo('Tipo do prazo', 'prazo_tipo', PRAZO_TIPO),
      data('Prazo ao cliente', 'prazo_cliente'),
      data('Realizado em', 'pronto_em'),
      data('Liberado em', 'liberado_em'),
      data('Cancelado em', 'cancelado_em'),
      data('Aprovação desfeita em', 'aprovacao_desfeita_em'),
      data('Previsão de recebimento', 'previsao_recebimento'),
      texto('Pedido de compra', 'pedido_compra'),
      percentual('Imposto (%)', 'imposto_pct'),
      simNao('Faturamento mensal', 'faturamento_mensal'),
      rotulo('Base do vencimento', 'vencimento_base', BASE_DO_VENCIMENTO),
    ],
  },
  {
    // Só a coordenação: o financeiro não lê etapas nem executores (T-125, docs/14 §3.1).
    id: 'etapas-e-partes',
    nome: 'Etapas e partes dos jobs',
    descricao: 'Cada etapa do job e as partes de cada executor, com palavras e prazos.',
    grupo: 'jobs',
    perfis: SO_COORDENACAO,
    tabela: 'job_etapas',
    selecao:
      'id, etapa_cod, ordem, rodada, origem, com_erros, removida_em, desfeita_em, jobs(numero), ' +
      'job_etapa_partes(numero, palavras, palavras_contadas, prazo, prazo_hora, iniciada_em, concluida_em, ' +
      'documentos, pausada, executor:pessoas!job_etapa_partes_executor_id_fkey(nome))',
    ordem: 'id',
    desdobrar: { campo: 'job_etapa_partes', como: 'parte' },
    colunas: [
      inteiro('Job', 'jobs.numero'),
      texto('Etapa', 'etapa_cod'),
      inteiro('Ordem da etapa', 'ordem'),
      inteiro('Rodada', 'rodada'),
      rotulo('Origem da etapa', 'origem', ORIGEM_DA_ETAPA),
      simNao('Com erros', 'com_erros'),
      calculada('Situação da etapa', 'texto', 'removida_em', (l) =>
        em(l, 'removida_em') ? 'Removida' : em(l, 'desfeita_em') ? 'Desfeita' : 'Em vigor',
      ),
      inteiro('Parte', 'parte.numero'),
      texto('Executor', 'parte.executor.nome'),
      inteiro('Palavras', 'parte.palavras'),
      inteiro('Palavras contadas', 'parte.palavras_contadas'),
      inteiro('Documentos', 'parte.documentos'),
      data('Prazo da parte', 'parte.prazo'),
      hora('Hora do prazo', 'parte.prazo_hora'),
      dataHora('Iniciada em', 'parte.iniciada_em'),
      dataHora('Concluída em', 'parte.concluida_em'),
      simNao('Pausada', 'parte.pausada'),
    ],
  },
  // ---- Financeiro ---------------------------------------------------------------------------------------------
  {
    id: 'a-receber',
    nome: 'A receber (parcelas dos jobs)',
    descricao: 'As parcelas combinadas de cada job: valor e prazo em dias.',
    grupo: 'financeiro',
    perfis: PERFIS_DA_EXPORTACAO,
    tabela: 'job_parcelas',
    selecao:
      'id, numero, dias, valor, moeda, substituida_em, jobs(numero, orcamentos!jobs_orcamento_id_fkey(clientes(nome)))',
    ordem: 'id',
    colunas: [
      inteiro('Job', 'jobs.numero'),
      texto('Cliente', 'jobs.orcamentos.clientes.nome'),
      inteiro('Parcela', 'numero'),
      inteiro('Dias', 'dias'),
      valor('Valor', 'valor'),
      moeda(),
      calculada('Situação', 'texto', 'substituida_em', (l) => (em(l, 'substituida_em') ? 'Substituída' : 'Em vigor')),
    ],
  },
  {
    id: 'recebimentos',
    nome: 'Recebimentos',
    descricao: 'O que os clientes já pagaram, inclusive os estornados.',
    grupo: 'financeiro',
    perfis: PERFIS_DA_EXPORTACAO,
    tabela: 'recebimentos',
    selecao:
      'id, data, valor, moeda, estornado_em, motivo_estorno, forma:formas_pagamento(nome), ' +
      'jobs(numero, orcamentos!jobs_orcamento_id_fkey(clientes(nome))), documentos_fiscais(numero)',
    ordem: 'id',
    colunas: [
      inteiro('Job', 'jobs.numero'),
      texto('Cliente', 'jobs.orcamentos.clientes.nome'),
      texto('Nota ou invoice', 'documentos_fiscais.numero'),
      data('Data do recebimento', 'data'),
      valor('Valor', 'valor'),
      moeda(),
      texto('Forma de pagamento', 'forma.nome'),
      situacaoComEstorno('estornado_em', 'Em vigor'),
      texto('Motivo do estorno', 'motivo_estorno'),
    ],
  },
  {
    id: 'notas',
    nome: 'Notas e invoices',
    descricao: 'Notas fiscais e invoices emitidas, inclusive as estornadas.',
    grupo: 'financeiro',
    perfis: PERFIS_DA_EXPORTACAO,
    tabela: 'documentos_fiscais',
    selecao:
      'id, tipo, numero, emissao, vencimento, valor, moeda, descricao, estornado_em, motivo_estorno, clientes(nome)',
    ordem: 'id',
    colunas: [
      rotulo('Tipo', 'tipo', TIPO_DA_NOTA),
      texto('Número', 'numero'),
      texto('Cliente', 'clientes.nome'),
      data('Emissão', 'emissao'),
      data('Vencimento', 'vencimento'),
      valor('Valor', 'valor'),
      moeda(),
      texto('Descrição', 'descricao'),
      situacaoComEstorno('estornado_em', 'Em vigor'),
      texto('Motivo do estorno', 'motivo_estorno'),
    ],
  },
  {
    id: 'jobs-das-notas',
    nome: 'Jobs de cada nota',
    descricao: 'Quanto de cada nota ou invoice é de cada job.',
    grupo: 'financeiro',
    perfis: PERFIS_DA_EXPORTACAO,
    tabela: 'documento_fiscal_jobs',
    selecao: 'id, valor, moeda, jobs(numero), documentos_fiscais(tipo, numero, estornado_em, clientes(nome))',
    ordem: 'id',
    colunas: [
      rotulo('Tipo', 'documentos_fiscais.tipo', TIPO_DA_NOTA),
      texto('Número da nota', 'documentos_fiscais.numero'),
      texto('Cliente', 'documentos_fiscais.clientes.nome'),
      inteiro('Job', 'jobs.numero'),
      valor('Valor do job na nota', 'valor'),
      moeda(),
      situacaoComEstorno('documentos_fiscais.estornado_em', 'Em vigor'),
    ],
  },
  {
    id: 'a-pagar',
    nome: 'A pagar aos fornecedores',
    descricao: 'O custo de cada trabalho com fornecedor, com vencimento e se já foi pago.',
    grupo: 'financeiro',
    perfis: PERFIS_DA_EXPORTACAO,
    tabela: 'custos',
    enriquecer: 'adiantado-dos-custos',
    selecao:
      'id, parte_id, valor_final, moeda, vencimento, pagamento_id, ' +
      'jobs(numero, orcamentos!jobs_orcamento_id_fkey(clientes(nome))), ' +
      'fornecedor:pessoas!custos_fornecedor_id_fkey(nome), pagamentos_fornecedores(data, estornado_em)',
    ordem: 'id',
    colunas: [
      inteiro('Job', 'jobs.numero'),
      texto('Cliente', 'jobs.orcamentos.clientes.nome'),
      texto('Fornecedor', 'fornecedor.nome'),
      valor('Valor', 'valor_final'),
      valor('Adiantado', 'adiantado_em_vigor'),
      moeda(),
      data('Vencimento', 'vencimento'),
      calculada('Situação', 'texto', 'pagamento_id', situacaoDoCustoExportado),
      data('Data do pagamento', 'pagamentos_fornecedores.data'),
    ],
  },
  {
    id: 'pagamentos-fornecedores',
    nome: 'Pagamentos a fornecedores',
    descricao: 'Cada pagamento feito a tradutores e outros fornecedores, inclusive os estornados.',
    grupo: 'financeiro',
    perfis: PERFIS_DA_EXPORTACAO,
    tabela: 'pagamentos_fornecedores',
    selecao:
      'id, data, valor, moeda, estornado_em, motivo_estorno, forma:formas_pagamento(nome), ' +
      'fornecedor:pessoas!pagamentos_fornecedores_fornecedor_id_fkey(nome)',
    ordem: 'id',
    colunas: [
      texto('Fornecedor', 'fornecedor.nome'),
      data('Data do pagamento', 'data'),
      valor('Valor', 'valor'),
      moeda(),
      texto('Forma de pagamento', 'forma.nome'),
      situacaoComEstorno('estornado_em', 'Em vigor'),
      texto('Motivo do estorno', 'motivo_estorno'),
    ],
  },
  // ---- Equipe e externos --------------------------------------------------------------------------------------
  {
    id: 'equipe',
    nome: 'Equipe interna',
    descricao: 'Nome, função, contato e situação de cada pessoa da equipe (sem CPF ou dados de banco).',
    grupo: 'equipe',
    perfis: PERFIS_DA_EXPORTACAO,
    tabela: 'pessoas',
    selecao: 'id, num, nome, funcao, perfil, email, telefone, ativo, ausente_de, ausente_ate, desativado_em',
    ordem: 'id',
    filtro: { coluna: 'tipo', valor: 'INT' },
    colunas: [
      texto('Nº', 'num'),
      texto('Nome', 'nome'),
      texto('Função', 'funcao'),
      rotulo('Perfil de acesso', 'perfil', PERFIL),
      texto('E-mail', 'email'),
      texto('Telefone', 'telefone'),
      situacaoAtiva(),
      data('Ausente de', 'ausente_de'),
      data('Ausente até', 'ausente_ate'),
      data('Desativado em', 'desativado_em'),
    ],
  },
  {
    id: 'externos',
    nome: 'Executores externos',
    descricao: 'Tradutores e intérpretes externos: contato, categoria e prazo de pagamento (sem CPF, CNPJ ou banco).',
    grupo: 'equipe',
    perfis: PERFIS_DA_EXPORTACAO,
    tabela: 'externos',
    selecao:
      'pessoa_id, categorias, juramentado, variante, forma_pagamento, pagamento_modo, pagamento_dias, ' +
      'pessoas!externos_pessoa_id_fkey(num, nome, email, telefone, ativo, desativado_em)',
    ordem: 'pessoa_id',
    colunas: [
      texto('Nº', 'pessoas.num'),
      texto('Nome', 'pessoas.nome'),
      texto('E-mail', 'pessoas.email'),
      texto('Telefone', 'pessoas.telefone'),
      calculada('Categorias', 'texto', 'categorias', (l) =>
        (Array.isArray(l.categorias) ? (l.categorias as string[]) : [])
          .map((c) => CATEGORIA_DO_EXTERNO[c] ?? c)
          .join(', '),
      ),
      simNao('Juramentado', 'juramentado'),
      texto('Variante', 'variante'),
      rotulo('Quando se paga', 'pagamento_modo', QUANDO_PAGAR),
      inteiro('Dias para pagar', 'pagamento_dias'),
      calculada('Situação', 'texto', 'pessoas.ativo', (l) => (em(l, 'pessoas.ativo') === false ? 'Inativo' : 'Ativo')),
      data('Desativado em', 'pessoas.desativado_em'),
    ],
  },
  {
    id: 'pares-dos-externos',
    nome: 'Idiomas dos executores externos',
    descricao: 'Os pares de idiomas que cada executor externo faz.',
    grupo: 'equipe',
    perfis: PERFIS_DA_EXPORTACAO,
    tabela: 'pessoa_pares',
    selecao:
      'id, ativo, pessoas!pessoa_pares_pessoa_id_fkey(nome), ' +
      'origem:idiomas!pessoa_pares_idioma_origem_fkey(nome), destino:idiomas!pessoa_pares_idioma_destino_fkey(nome)',
    ordem: 'id',
    colunas: [
      texto('Executor', 'pessoas.nome'),
      texto('Idioma de origem', 'origem.nome'),
      texto('Idioma de destino', 'destino.nome'),
      situacaoAtiva(),
    ],
  },
  {
    id: 'regras-de-cobranca',
    nome: 'Regras de cobrança dos externos',
    descricao: 'O quanto cada executor externo cobra, por etapa e unidade.',
    grupo: 'equipe',
    perfis: PERFIS_DA_EXPORTACAO,
    tabela: 'regras_cobranca',
    selecao:
      'id, etapa_cod, direcao, unidade, valor, moeda, palavras_por_lauda, faixas_digital, faixas_fisico, ' +
      'vigente_desde, vigente_ate, ativo, pessoas!regras_cobranca_pessoa_id_fkey(nome)',
    ordem: 'id',
    colunas: [
      texto('Executor', 'pessoas.nome'),
      texto('Etapa', 'etapa_cod'),
      rotulo('Direção', 'direcao', DIRECAO),
      rotulo('Unidade', 'unidade', UNIDADE_DA_REGRA),
      preco('Valor', 'valor'),
      moeda(),
      inteiro('Palavras por lauda', 'palavras_por_lauda'),
      calculada('Faixas (arquivo digital)', 'texto', 'faixas_digital', (l) => textoDasFaixas(em(l, 'faixas_digital'))),
      calculada('Faixas (arquivo físico)', 'texto', 'faixas_fisico', (l) => textoDasFaixas(em(l, 'faixas_fisico'))),
      data('Vale desde', 'vigente_desde'),
      data('Vale até', 'vigente_ate'),
      situacaoAtiva(),
    ],
  },
  // ---- Cadastros de apoio -------------------------------------------------------------------------------------
  {
    id: 'idiomas',
    nome: 'Idiomas',
    descricao: 'A lista de idiomas e como cada um é tratado nos orçamentos.',
    grupo: 'referencias',
    perfis: REFERENCIAS_DE_LEITURA,
    tabela: 'idiomas',
    selecao:
      'codigo, nome, sigla, ordem, mais_comum, conta_palavras, orca_interno, valor_fechado, exige_tj, ' +
      'raro_juramentada, raro_simples, ativo',
    ordem: 'codigo',
    colunas: [
      texto('Código', 'codigo'),
      texto('Nome', 'nome'),
      texto('Sigla', 'sigla'),
      inteiro('Ordem', 'ordem'),
      simNao('Mais comum', 'mais_comum'),
      simNao('Orçado por palavras', 'conta_palavras'),
      simNao('Orçado pela equipe interna', 'orca_interno'),
      simNao('Valor fechado', 'valor_fechado'),
      simNao('Exige tradutor juramentado', 'exige_tj'),
      simNao('Raro em juramentada', 'raro_juramentada'),
      simNao('Raro em tradução simples', 'raro_simples'),
      situacaoAtiva(),
    ],
  },
  {
    id: 'funcoes',
    nome: 'Funções da equipe',
    descricao: 'As funções que uma pessoa da equipe pode ter.',
    grupo: 'referencias',
    perfis: REFERENCIAS_DE_LEITURA,
    tabela: 'funcoes',
    selecao: 'nome, ordem, administrativa, consultor, ve_indicadores_de_carga, ativo',
    ordem: 'nome',
    colunas: [
      texto('Nome', 'nome'),
      inteiro('Ordem', 'ordem'),
      simNao('Administrativa', 'administrativa'),
      simNao('Consultora', 'consultor'),
      simNao('Vê os indicadores de carga', 've_indicadores_de_carga'),
      situacaoAtiva(),
    ],
  },
  {
    id: 'condicoes-de-pagamento',
    nome: 'Condições de pagamento',
    descricao: 'As condições de pagamento oferecidas aos clientes.',
    grupo: 'referencias',
    perfis: REFERENCIAS_DE_LEITURA,
    tabela: 'condicoes_pagamento',
    selecao: 'codigo, nome, modo, dias, fora_o_mes, parcelas_dias, ordem, ativo',
    ordem: 'codigo',
    colunas: [
      texto('Código', 'codigo'),
      texto('Nome', 'nome'),
      rotulo('Cobrança', 'modo', MODO_DA_CONDICAO),
      inteiro('Dias', 'dias'),
      simNao('Fora o mês', 'fora_o_mes'),
      calculada('Dias de cada parcela', 'texto', 'parcelas_dias', (l) =>
        Array.isArray(l.parcelas_dias) ? (l.parcelas_dias as number[]).join(' / ') : null,
      ),
      inteiro('Ordem', 'ordem'),
      situacaoAtiva(),
    ],
  },
  {
    id: 'formas-de-pagamento',
    nome: 'Formas de pagamento',
    descricao: 'As formas de pagamento de clientes e de fornecedores.',
    grupo: 'referencias',
    perfis: REFERENCIAS_DE_LEITURA,
    tabela: 'formas_pagamento',
    selecao: 'codigo, nome, uso_cliente, uso_fornecedor, ordem, ativo',
    ordem: 'codigo',
    colunas: [
      texto('Código', 'codigo'),
      texto('Nome', 'nome'),
      simNao('Usada com clientes', 'uso_cliente'),
      simNao('Usada com fornecedores', 'uso_fornecedor'),
      inteiro('Ordem', 'ordem'),
      situacaoAtiva(),
    ],
  },
  {
    id: 'feriados-extras',
    nome: 'Feriados extras',
    descricao: 'Dias em que a Prime não conta prazo, além dos feriados nacionais.',
    grupo: 'referencias',
    perfis: REFERENCIAS_DE_LEITURA,
    tabela: 'feriados_extras',
    selecao: 'id, data, nome, ativo',
    ordem: 'id',
    colunas: [data('Data', 'data'), texto('Nome', 'nome'), situacaoAtiva()],
  },
]

function textoDasFaixas(json: unknown): string | null {
  if (json === null || json === undefined) return null
  const faixas = faixasDeJson(json)
  return faixas ? faixasParaTexto(faixas) : null
}

/** Os conjuntos que o perfil pode baixar, na ordem da tela. Comercial, executor e sem perfil: nenhum. */
export function conjuntosDoPerfil(perfil: Perfil | null | undefined): Conjunto[] {
  if (!perfil) return []
  return CONJUNTOS.filter((c) => c.perfis.includes(perfil))
}

export function conjuntoPorId(id: string): Conjunto | undefined {
  return CONJUNTOS.find((c) => c.id === id)
}

// ---------------------------------------------------------------------------------------------------------------
// O que nunca sai

/** Colunas (último pedaço do caminho) que nunca entram: CPF/CNPJ, banco, Pix, login e a auditoria (AGENTS.md regra 6). */
export const COLUNAS_PROIBIDAS: readonly string[] = [
  'cpf',
  'cnpj',
  'cpf_cnpj',
  'tax_id',
  'documento',
  'documento_fiscal',
  'conta',
  'contas',
  'agencia',
  'banco',
  'pix',
  'chave_pix',
  'tipo_chave_pix',
  'titular',
  'dados_pagamento',
  'pagamento_texto', // texto livre do cadastro do externo: pode trazer conta ou Pix
  'usuario',
  'user_id',
  'antes',
  'depois',
  'campos_alterados',
]

/** Tabelas que nunca são lidas: dados sensíveis, auditoria, falhas do sistema e infraestrutura. */
export const TABELAS_PROIBIDAS: readonly string[] = [
  'pessoas_dados_sensiveis',
  'cliente_dados_fiscais',
  'consultores_pix',
  'auditoria',
  'erros_sistema',
  'ci_fila',
  'exportacoes',
]

/** Problemas de segurança da definição (vazio = segura). */
export function problemasDoConjunto(c: Pick<Conjunto, 'id' | 'tabela' | 'selecao' | 'colunas' | 'ordem'>): string[] {
  const problemas: string[] = []
  const palavras = (texto: string) =>
    texto
      .toLowerCase()
      .split(/[^a-z0-9_]+/)
      .filter(Boolean)
  for (const tabela of TABELAS_PROIBIDAS) {
    if (c.tabela === tabela || palavras(c.selecao).includes(tabela)) problemas.push(`tabela proibida: ${tabela}`)
  }
  for (const coluna of c.colunas) {
    const ultimo = coluna.campo.toLowerCase().split('.').pop() ?? ''
    if (COLUNAS_PROIBIDAS.includes(ultimo)) problemas.push(`coluna proibida: ${coluna.campo}`)
  }
  for (const palavra of palavras(c.selecao)) {
    if (COLUNAS_PROIBIDAS.includes(palavra)) problemas.push(`coluna proibida na consulta: ${palavra}`)
  }
  // `obs` de PESSOAS (equipe e externos) é texto livre e pode trazer conta, Pix ou documento; o `obs` de cliente e de
  // orçamento é dado de negócio e sai.
  const doCadastroDePessoas = /^(pessoas|fornecedor|atendente|consultor|coordenador|executor)\./i
  for (const coluna of c.colunas) {
    const ultimo = coluna.campo.toLowerCase().split('.').pop() ?? ''
    if (ultimo === 'obs' && (c.tabela === 'pessoas' || doCadastroDePessoas.test(coluna.campo)))
      problemas.push(`coluna proibida: ${coluna.campo} (observação de pessoa)`)
  }
  if (/pessoas[^(]*\([^)]*\bobs\b/i.test(c.selecao)) problemas.push('coluna proibida na consulta: obs de pessoas')
  return problemas
}

/** Falha (com o motivo) se a definição puder trazer dado que nunca sai; devolve a própria definição se estiver segura. */
export function conjuntoSeguro<T extends Pick<Conjunto, 'id' | 'tabela' | 'selecao' | 'colunas' | 'ordem'>>(def: T): T {
  const problemas = problemasDoConjunto(def)
  if (problemas.length > 0) throw new Error(`Conjunto "${def.id}" não pode ser exportado: ${problemas.join('; ')}`)
  return def
}
