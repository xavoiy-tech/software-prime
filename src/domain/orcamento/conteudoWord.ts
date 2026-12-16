/**
 * Conteúdo do Word do orçamento (T-66, R5 a R13): tudo o que entra no modelo, já em texto. O preenchimento do
 * .docx (`src/lib/word/preencherModelo.ts`) só troca textos e tira linhas; nenhuma regra fica lá.
 *
 * Lê o modelo comum das saídas (T-50): uma linha por serviço (a etapa 2 da versão dupla e os "+ idioma" entram na
 * linha do principal). Protótipo `orcDocXml` l. 1107-1162, `orcDocXmlF` l. 1168-1199, `opcDocRows` l. 1163-1167.
 * Nenhum nome de pessoa, CNPJ, chave Pix ou cargo aqui: tudo chega por argumento (docs/12 §5, bug 16).
 */

import type { ModeloWord } from '../configuracao'
import type { DataISO } from '../diasUteis'
import { formatarData, formatarDinheiro } from '../formato'
import type { AssinaturaNoDocumento, AvisoDaAssinatura } from './documento'
import { dataPorExtenso, duracaoEmHoras } from './documento'
import { type ConfiguracaoDoPix, linhaDoPix } from './emailOrcamento'
import { aplicarHeranca, type ItemOrcamento, NOME_DA_FORMATACAO, temFormatacao } from './item'
import {
  type EntradaDoModelo,
  type LinhaDasSaidas,
  type ModeloDasSaidas,
  numeroComMilhar,
  ROTULO_DO_MINIMO,
  rotuloDaUrgencia,
} from './saidas'
import type { TipoCliente } from './validacao'

// ---------------------------------------------------------------------------
// Tipos

export interface ContextoDoWord {
  layout: ModeloWord
  /** Dia em que o Word é gerado (T-121, R1). */
  data: DataISO
  cliente: { tipo: TipoCliente | null; nome: string; contato: string | null }
  assinatura: AssinaturaNoDocumento
  pix: ConfiguracaoDoPix
  /** Texto pronto da condição (`textoCondicaoDoOrcamento`). */
  condicao: string
  /** Nome da forma de pagamento do orçamento (`formas_pagamento.nome`); nulo se não há. */
  formaPagamento: string | null
  /** `textoOrcamentoPrevio`; vazio se não é prévio. */
  previa: string
}

/** Uma linha de valor: rótulo, valor em texto e se sai riscado (o valor antes do desconto). */
export interface LinhaDeValor {
  rotulo: string
  valor: string
  riscado: boolean
}

export interface ServicoDoWord {
  /** "Opção 2 – Tradução Simples" (com opções) ou "Tradução Simples". */
  titulo: string
  origem: string
  /** Vazio = a seta some. */
  destino: string
  rotuloQuantidade: string
  quantidade: string
  /** Um texto por arquivo: o nome, ou "nome: R$ 120,00" com "valor por arquivo" (T-121, R3). */
  arquivos: string[]
  /**
   * "R$ 300,00" do parágrafo "Valor:", no "valor por arquivo" sem o valor de cada arquivo (ou com mais de um idioma, que
   * nunca mostra o valor de cada arquivo); é o valor do serviço, sem os extras. Nulo = sem parágrafo.
   */
  valorDoServico: string | null
  /** "Envio por Correios: R$ 30,00" etc.: uma linha por extra, só com "valor por arquivo" (T-175, R1). */
  extras: { rotulo: string; valor: string }[]
  /** Texto do parágrafo "Forma de entrega:" (T-121, R2); nulo = sem parágrafo. */
  formaDeEntrega: string | null
  /** Com opções: valores e prazo desta opção. */
  opcao: { valores: LinhaDeValor[]; prazo: string | null } | null
}

/** `imagem_ilegivel`: a imagem da assinatura não pôde ser lida ao gerar (só se sabe depois de baixá-la). */
export type AvisoDoWord = 'pix_nao_configurado' | 'imagem_ilegivel' | AvisoDaAssinatura

export interface ConteudoDoWord {
  layout: ModeloWord
  numero: string
  data: { extenso: string; iso: DataISO }
  cliente: {
    /** Layout padrão: "Nome do Solicitante". */
    solicitante: string
    /** Layout padrão: "Nome da Empresa"; nulo = a linha sai (pessoa física). */
    empresa: string | null
    /** Layout da coordenação: "Nome do Cliente". */
    nomeDoCliente: string
    pessoaFisica: boolean
  }
  servicos: ServicoDoWord[]
  /** Só no padrão. Nulo = sem Simples nem Certificada (as linhas saem). `editoracao` nulo = "Não aplicável". */
  formatacao: { editoracao: string | null } | null
  /** Só no padrão. Nulo = sem vídeo (as linhas saem). */
  video: { srt: boolean; embutida: boolean } | null
  comOpcoes: boolean
  /** Valores gerais (vazio com opções): a primeira linha vai para "Valor total:", a segunda para a do desconto. */
  valores: LinhaDeValor[]
  /** Linhas que vêm antes do "Valor total": a taxa de urgência em linha própria, só com "valor por arquivo" (T-175). */
  ajustes: LinhaDeValor[]
  /** Nulo = a linha do prazo sai (só interpretação, com opções ou sem texto). */
  prazo: string | null
  condicao: string
  /** Padrão: rótulo e valor da linha "Forma de pagamento:"; coordenação: a linha do Pix. Nulo = a linha sai. */
  pagamento: { rotulo: string; valor: string } | null
  previa: string
  assinatura: { nome: string; cargo: string | null; temImagem: boolean }
  avisos: AvisoDoWord[]
}

export type ResultadoDoConteudoDoWord =
  | { ok: true; conteudo: ConteudoDoWord }
  /** Sem número, ou com opções sem uma por linha: o Word não é gerado. */
  | { ok: false; motivo: 'sem_numero' | 'opcoes_nao_batem' }

export const ESTIMADO = ' (valor estimado, a confirmar)'

/**
 * Avisos do PDF (T-67, R9): os do Word e, só no PDF, `cabecalho_ilegivel` (o cabeçalho do modelo de Word não pôde
 * ser lido; o PDF sai sem ele).
 */
export type AvisoDoDocumento = AvisoDoWord | 'cabecalho_ilegivel'

/** Texto do aviso para a tela (o documento é gerado mesmo assim). O PDF usa os mesmos avisos do Word (T-67, R9). */
export function textoDoAvisoDoWord(
  aviso: AvisoDoDocumento,
  conteudo: Pick<ConteudoDoWord, 'assinatura'>,
  formato: 'docx' | 'pdf' = 'docx',
): string {
  const documento = formato === 'pdf' ? 'o PDF' : 'o Word'
  if (aviso === 'pix_nao_configurado') return `Chave Pix não configurada: ${documento} saiu sem a linha do Pix.`
  if (aviso === 'imagem_ilegivel')
    return `Imagem da assinatura de ${conteudo.assinatura.nome} não pôde ser lida: ${documento} saiu sem ela. Troque a imagem em Configurações.`
  if (aviso === 'cabecalho_ilegivel')
    return 'Cabeçalho do modelo de Word não pôde ser lido: o PDF saiu sem ele. Troque o modelo em Configurações.'
  return `Cargo de ${conteudo.assinatura.nome} não configurado em Configurações.`
}

// ---------------------------------------------------------------------------
// Pedaços

const ROTULOS: Record<ModeloWord, { valor: string; desconto: string }> = {
  padrao: { valor: 'Valor total:', desconto: 'Valor total com desconto:' },
  coordenacao: { valor: 'Valor:', desconto: 'Valor com desconto:' },
}

/** R6: quem aparece no cabeçalho. */
function clienteDoWord(c: ContextoDoWord['cliente']): ConteudoDoWord['cliente'] {
  const nome = c.nome.trim()
  const contato = c.contato?.trim() ?? ''
  const pessoaFisica = c.tipo === 'pf'
  if (pessoaFisica) return { solicitante: nome || contato, empresa: null, nomeDoCliente: nome || contato, pessoaFisica }
  return {
    solicitante: contato,
    empresa: nome,
    nomeDoCliente: contato && nome ? `${contato} – ${nome}` : nome || contato,
    pessoaFisica,
  }
}

function textoDosDias(item: ItemOrcamento): string {
  const dias = item.eventos.filter((e) => !!e.data)
  return dias
    .map((e) => `${formatarData(e.data)}${e.inicio ? ` das ${e.inicio}` : ''}${e.fim ? ` às ${e.fim}` : ''}`)
    .join('; ')
}

/** R7: rótulo e texto da quantidade. */
function quantidadeDoServico(
  itens: readonly ItemOrcamento[],
  linha: LinhaDasSaidas,
  layout: ModeloWord,
): { rotuloQuantidade: string; quantidade: string } {
  const item = itens[linha.indiceDoItem]
  if (item.servico === 'interpretacao')
    return { rotuloQuantidade: 'Evento:', quantidade: textoDosDias(item) || 'a definir' }
  if (item.servico === 'apostilamento')
    return {
      rotuloQuantidade: 'Quantidade de apostilas:',
      quantidade: numeroComMilhar(item.apostilamento?.quantidade ?? item.quantidadeArquivos ?? 0),
    }
  if (item.servico === 'video') {
    const videos = item.quantidadeArquivos || item.videos.length || 0
    const segundos = item.videos.reduce((s, v) => s + (v.duracaoSeg ?? 0), 0)
    const duracao =
      layout === 'padrao' && segundos > 0 ? ` (${duracaoEmHoras(Math.round(segundos / 60))} no total)` : ''
    return { rotuloQuantidade: 'Quantidade de vídeos:', quantidade: `${numeroComMilhar(videos)}${duracao}` }
  }
  const arquivos = linha.mesmoArquivo
    ? (itens[linha.indiceDoItem - 1]?.quantidadeArquivos ?? null)
    : item.quantidadeArquivos
  return { rotuloQuantidade: 'Quantidade de arquivos:', quantidade: arquivos ? numeroComMilhar(arquivos) : '' }
}

/** R8: formatação dos itens Simples e Certificada, sem repetir e sem "Não aplicável". */
function formatacaoDoWord(itens: readonly ItemOrcamento[]): ConteudoDoWord['formatacao'] {
  const comFormatacao = itens.filter((it) => temFormatacao(it.servico))
  if (!comFormatacao.length) return null
  const nomes = [
    ...new Set(
      comFormatacao.flatMap((it) =>
        it.formatacao && it.formatacao !== 'nao_aplicavel' ? [NOME_DA_FORMATACAO[it.formatacao]] : [],
      ),
    ),
  ]
  return { editoracao: nomes.length ? nomes.join(' / ') : null }
}

/** R8: legenda dos itens de vídeo. */
function videoDoWord(itens: readonly ItemOrcamento[]): ConteudoDoWord['video'] {
  const videos = itens.filter((it) => it.servico === 'video')
  if (!videos.length) return null
  return {
    srt: videos.some((it) => it.legenda && it.legendaTipo === 'srt'),
    embutida: videos.some((it) => it.legenda && it.legendaTipo === 'queimada'),
  }
}

/** R12: a linha de pagamento de cada layout. */
function pagamentoDoWord(
  ctx: ContextoDoWord,
  pessoaFisica: boolean,
): { pagamento: ConteudoDoWord['pagamento']; aviso: AvisoDoWord | null } {
  if (pessoaFisica) {
    const { linha } = linhaDoPix(ctx.pix, true)
    if (!linha) return { pagamento: null, aviso: 'pix_nao_configurado' }
    // "Chave pix (CNPJ): 11.222.333/0001-81" → rótulo e valor (o rótulo termina no primeiro ": ").
    const i = linha.indexOf(': ')
    return { pagamento: { rotulo: linha.slice(0, i + 1), valor: linha.slice(i + 2) }, aviso: null }
  }
  if (ctx.layout === 'coordenacao') return { pagamento: null, aviso: null }
  const forma = ctx.formaPagamento?.trim()
  return { pagamento: forma ? { rotulo: 'Forma de pagamento:', valor: forma } : null, aviso: null }
}

/**
 * T-121, R3 e T-175, R1 e R2: textos dos arquivos, o "Valor:" do serviço e os extras, com os mesmos valores do
 * e-mail. Linha com mais de um idioma (`tabelaParcial`) sai só com os nomes e o valor do serviço, nunca o valor de
 * cada arquivo. Se algum arquivo da tabela não tem nome, também não sai o valor de cada um (nada de "• : R$"): vale
 * o valor do serviço. O valor do serviço não leva os extras, que saem em linhas próprias. Com opções, o valor do
 * serviço já é o da opção e não se repete.
 */
function arquivosDoServico(
  modelo: ModeloDasSaidas,
  linha: LinhaDasSaidas,
): Pick<ServicoDoWord, 'arquivos' | 'valorDoServico' | 'extras'> {
  const nomes = linha.arquivos.map((a) => a.nome.trim()).filter(Boolean)
  if (!modelo.valorPorArquivo) return { arquivos: nomes, valorDoServico: null, extras: [] }
  const extras = linha.extras.map((x) => ({ rotulo: x.rotulo, valor: formatarDinheiro(x.valor, modelo.moeda) }))
  if (linha.arquivosComValor && nomes.length === linha.arquivos.length)
    return {
      arquivos: linha.arquivos.map((a, k) => `${nomes[k]}: ${formatarDinheiro(a.valor ?? 0, modelo.moeda)}`),
      valorDoServico: null,
      extras,
    }
  const estimado = linha.estimado ? ' (estimado)' : ''
  return {
    arquivos: nomes,
    valorDoServico: modelo.comOpcoes ? null : `${formatarDinheiro(linha.valorSemExtras, modelo.moeda)}${estimado}`,
    extras,
  }
}

// ---------------------------------------------------------------------------
// O conteúdo

/**
 * Monta o conteúdo do Word a partir do modelo das saídas e da entrada que o gerou (para ler os itens).
 * Sem número ou com opções que não batem com as linhas, não monta (o Word não é gerado).
 */
export function montarConteudoDoWord(
  modelo: ModeloDasSaidas,
  entrada: Pick<EntradaDoModelo, 'itens'>,
  ctx: ContextoDoWord,
): ResultadoDoConteudoDoWord {
  if (!modelo.numero) return { ok: false, motivo: 'sem_numero' }
  if (modelo.comOpcoes && modelo.opcoes.length !== modelo.linhas.length)
    return { ok: false, motivo: 'opcoes_nao_batem' }

  const itens = aplicarHeranca(entrada.itens)
  const dinheiro = (centavos: number) => formatarDinheiro(centavos, modelo.moeda)
  const rotulos = ROTULOS[ctx.layout]

  const servicos: ServicoDoWord[] = modelo.linhas.map((linha, i) => {
    const opcao = modelo.comOpcoes ? modelo.opcoes[i] : null
    // T-175, R4: a opção com cotação estimada leva o aviso depois do valor final.
    const estimadoDaOpcao = linha.estimado ? ESTIMADO : ''
    const urgenciaDaOpcao: LinhaDeValor[] = [
      ...(opcao && modelo.valorPorArquivo && opcao.minimo > 0
        ? [{ rotulo: `${ROTULO_DO_MINIMO}:`, valor: dinheiro(opcao.minimo), riscado: false }]
        : []),
      ...(opcao && modelo.valorPorArquivo && opcao.urgencia > 0
        ? [{ rotulo: `${rotuloDaUrgencia(modelo.urgenciaPct)}:`, valor: dinheiro(opcao.urgencia), riscado: false }]
        : []),
    ]
    return {
      titulo: `${modelo.comOpcoes ? `Opção ${i + 1} – ` : ''}${linha.titulo}`,
      origem: linha.origem,
      destino: linha.destino,
      ...quantidadeDoServico(itens, linha, ctx.layout),
      ...arquivosDoServico(modelo, linha),
      formaDeEntrega: linha.entrega,
      opcao: opcao
        ? {
            valores: [
              ...urgenciaDaOpcao,
              ...(opcao.desconto > 0
                ? [
                    { rotulo: 'Valor:', valor: dinheiro(opcao.bruto), riscado: true },
                    {
                      rotulo: 'Valor com desconto:',
                      valor: `${dinheiro(opcao.total)}${estimadoDaOpcao}`,
                      riscado: false,
                    },
                  ]
                : [{ rotulo: 'Valor:', valor: `${dinheiro(opcao.total)}${estimadoDaOpcao}`, riscado: false }]),
            ],
            prazo: opcao.prazoTexto,
          }
        : null,
    }
  })

  const estimado = modelo.estimado ? ESTIMADO : ''
  let valores: LinhaDeValor[] = []
  if (!modelo.comOpcoes)
    valores =
      modelo.descontoValor > 0
        ? [
            { rotulo: rotulos.valor, valor: dinheiro(modelo.total + modelo.descontoValor), riscado: true },
            { rotulo: rotulos.desconto, valor: `${dinheiro(modelo.total)}${estimado}`, riscado: false },
          ]
        : [{ rotulo: rotulos.valor, valor: `${dinheiro(modelo.total)}${estimado}`, riscado: false }]

  // T-175, R1: com "valor por arquivo" a urgência sai em linha própria, antes do "Valor total" (e as opções a trazem).
  // T-180: o complemento do valor mínimo sai antes dela, para a soma fechar com o total.
  const ajustes: LinhaDeValor[] =
    modelo.valorPorArquivo && !modelo.comOpcoes
      ? [
          ...(modelo.minimoValor > 0
            ? [{ rotulo: `${ROTULO_DO_MINIMO}:`, valor: dinheiro(modelo.minimoValor), riscado: false }]
            : []),
          ...(modelo.urgenciaValor > 0
            ? [
                {
                  rotulo: `${rotuloDaUrgencia(modelo.urgenciaPct)}:`,
                  valor: dinheiro(modelo.urgenciaValor),
                  riscado: false,
                },
              ]
            : []),
        ]
      : []

  const cliente = clienteDoWord(ctx.cliente)
  const { pagamento, aviso } = pagamentoDoWord(ctx, cliente.pessoaFisica)
  const avisos: AvisoDoWord[] = [...(aviso ? [aviso] : []), ...ctx.assinatura.avisos]

  return {
    ok: true,
    conteudo: {
      layout: ctx.layout,
      numero: modelo.numero,
      data: { extenso: dataPorExtenso(ctx.data), iso: ctx.data },
      cliente,
      servicos,
      formatacao: ctx.layout === 'padrao' ? formatacaoDoWord(itens) : null,
      video: ctx.layout === 'padrao' ? videoDoWord(itens) : null,
      comOpcoes: modelo.comOpcoes,
      valores,
      ajustes,
      prazo: modelo.comOpcoes ? null : modelo.prazoTexto,
      condicao: ctx.condicao,
      pagamento,
      previa: ctx.previa,
      assinatura: { nome: ctx.assinatura.nome, cargo: ctx.assinatura.cargo, temImagem: ctx.assinatura.temImagem },
      avisos,
    },
  }
}
