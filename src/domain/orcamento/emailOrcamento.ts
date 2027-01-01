/**
 * Texto do e-mail do orçamento (T-50, R2–R4, R6). docs/04 "Saídas do orçamento > E-mail";
 * protótipo `orcEmail` l. 1043-1050, `aprovMail` l. 1042, `pixDe` l. 303.
 *
 * Sem saudação e sem assinatura: o texto termina em "Atenciosamente,". Todo o texto é em
 * português, também para cliente do exterior (tudo em reais, T-140). A chave Pix e o CNPJ
 * chegam por argumento (`configuracao_empresa`, T-14); nunca ficam no código.
 * O orçamento já chega completo: quem chama só oferece o botão com `orcamentoCompleto` (R7).
 */

import type { ModoCobranca } from '../clientes'
import { formatarCnpj, type TipoChavePix } from '../configuracao'
import { formatarDecimalBR } from '../dinheiro'
import { formatarDinheiro } from '../formato'
import { normalizarBusca } from '../sugestoes'
import { type LinhaDasSaidas, type ModeloDasSaidas, ROTULO_DO_MINIMO, rotuloDaUrgencia } from './saidas'

export type AvisoDoEmail =
  /** Pessoa física ou empresa à vista e nenhuma chave Pix configurada: o e-mail sai sem a linha do Pix. */
  | 'pix_nao_configurado'
  /** Orçamento com opções, mas a lista de opções não tem uma por linha: o texto não é montado. */
  | 'opcoes_nao_batem'

export interface ConfiguracaoDoPix {
  chave: string | null
  /** A chave é sempre a da empresa (T-175, R3), que nunca é CPF. */
  tipo: TipoChavePix | null
}

export interface ContextoDoEmail {
  /** O cliente é pessoa física (`tipo = 'pf'`). Estrangeiro e agência não são. */
  clientePessoaFisica: boolean
  /** Veja `ehAVista`. */
  aVista: boolean
  /** Resultado de `textoOrcamentoPrevio`; vazio se não é prévio. */
  previa: string
  pix: ConfiguracaoDoPix
}

export const FRASE_DE_ESTIMADOS =
  'Os valores marcados como estimados serão confirmados após o recebimento da tradução intermediária.'

// ---------------------------------------------------------------------------
// R3, R4

/**
 * "À vista" (`avista` l. 1040): a cobrança é antecipada ou o texto da condição traz a expressão "à vista"
 * ("a vista", "avista"), com ou sem acento. Só a expressão inteira: "data prevista", "revista" e "em vista"
 * não contam (T-197; o protótipo aceitava qualquer texto com "vista").
 * Padrão provisório (pergunta 5 da T-50). Diferença conhecida: no protótipo o texto da condição
 * escrito à mão tem prioridade sobre o modo; aqui `antecipado` sempre vale (caso raro).
 */
export function ehAVista(modo: ModoCobranca | null, textoDaCondicao: string | null): boolean {
  return modo === 'antecipado' || /\ba\s*vista\b/.test(normalizarBusca(textoDaCondicao ?? ''))
}

/** R3 (`aprovMail`): pessoa física ou à vista pede o comprovante; os demais, a aprovação. */
export function fechamentoDeAprovacao(clientePessoaFisica: boolean, aVista: boolean, comOpcoes: boolean): string {
  if (clientePessoaFisica || aVista)
    return 'Se estiver de acordo com a proposta, basta nos enviar o comprovante de pagamento para iniciarmos o serviço.'
  return comOpcoes
    ? 'Aguardo sua aprovação, com a opção escolhida, para iniciarmos o serviço e, desde já, te agradeço.'
    : 'Aguardo sua aprovação para iniciarmos o serviço e, desde já, te agradeço.'
}

/**
 * R4 (`pixDe`): a linha da chave Pix da Prime. Quem chama decide se o documento mostra o Pix: no e-mail,
 * pessoa física ou empresa à vista (T-197, resposta 8 de 30/12/2026). Sem chave configurada, sem linha e
 * com o aviso `pix_nao_configurado` (a tela mostra; não é decidido aqui).
 */
export function linhaDoPix(
  config: ConfiguracaoDoPix,
  mostraPix: boolean,
): { linha: string | null; aviso: AvisoDoEmail | null } {
  if (!mostraPix) return { linha: null, aviso: null }
  const chave = config.chave?.trim()
  if (!chave) return { linha: null, aviso: 'pix_nao_configurado' }
  return {
    linha: config.tipo === 'cnpj' ? `Chave pix (CNPJ): ${formatarCnpj(chave)}` : `Chave pix: ${chave}`,
    aviso: null,
  }
}

// ---------------------------------------------------------------------------
// Pedaços do texto

function dinheiro(modelo: ModeloDasSaidas, centavos: number): string {
  return formatarDinheiro(centavos, modelo.moeda)
}

/** Nomes dos arquivos (com valor, se a linha traz) recuados com 3 espaços. */
function linhasDosArquivos(modelo: ModeloDasSaidas, linha: LinhaDasSaidas): string[] {
  return linha.arquivos.map((a) =>
    a.valor !== null && linha.arquivosComValor ? `   • ${a.nome}: ${dinheiro(modelo, a.valor)}` : `   • ${a.nome}`,
  )
}

function tituloDaLinha(linha: LinhaDasSaidas): string {
  return `${linha.titulo}${linha.par ? ` – ${linha.par}` : ''}`
}

/** Um extra do serviço em linha própria ("   Envio por Correios: R$ 30,00"); só com "valor por arquivo" (T-175, R1). */
function linhasDosExtras(modelo: ModeloDasSaidas, linha: LinhaDasSaidas): string[] {
  return linha.extras.map((x) => `   ${x.rotulo}: ${dinheiro(modelo, x.valor)}`)
}

function textoDaUrgencia(modelo: ModeloDasSaidas): string {
  // Com "valor por arquivo" a urgência sai em linha própria, antes do total (T-175, R1).
  if (!modelo.urgenciaValor || modelo.valorPorArquivo) return ''
  const pct = modelo.urgenciaPct ? ` de ${formatarDecimalBR(modelo.urgenciaPct, 2, { minimoCasas: 0 })}%` : ''
  return ` (inclui taxa de urgência${pct})`
}

function juntar(linhas: string[]): string {
  return linhas
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

function abertura(modelo: ModeloDasSaidas, resto: string): string {
  return `Segue o orçamento${modelo.numero ? ` nº ${modelo.numero}` : ''} ${resto}`
}

// ---------------------------------------------------------------------------
// R2 (sem opções)

function emailSemOpcoes(modelo: ModeloDasSaidas, ctx: ContextoDoEmail, pix: string | null): string {
  const L: string[] = [abertura(modelo, 'para o serviço solicitado:'), '']
  const { linhas } = modelo

  // Detalhes e arquivos aparecem depois do último item de um grupo "mesmo arquivo".
  let pendentes: LinhaDasSaidas[] = []
  linhas.forEach((linha, i) => {
    L.push(`${linhas.length > 1 ? `${i + 1}. ` : ''}${tituloDaLinha(linha)}`)
    pendentes.push(linha)
    if (linhas[i + 1]?.mesmoArquivo) return
    for (const p of pendentes) {
      if (p.detalhe) L.push(`   ${p.detalhe}`)
      L.push(...linhasDosArquivos(modelo, p))
      // Sem o valor de cada arquivo (ou com mais de um idioma), "valor por arquivo" mostra o valor do serviço.
      if (modelo.valorPorArquivo && !p.arquivosComValor)
        L.push(`   Valor: ${dinheiro(modelo, p.valorSemExtras)}${p.estimado ? ' (estimado)' : ''}`)
      L.push(...linhasDosExtras(modelo, p))
    }
    pendentes = []
  })

  L.push('')
  const urgencia = textoDaUrgencia(modelo)
  if (modelo.valorPorArquivo && modelo.minimoValor)
    L.push(`${ROTULO_DO_MINIMO}: ${dinheiro(modelo, modelo.minimoValor)}`)
  if (modelo.valorPorArquivo && modelo.urgenciaValor)
    L.push(`${rotuloDaUrgencia(modelo.urgenciaPct)}: ${dinheiro(modelo, modelo.urgenciaValor)}`)
  if (modelo.descontoValor) {
    L.push(`Valor total: ${dinheiro(modelo, modelo.total + modelo.descontoValor)}${urgencia}`)
    L.push(`Valor total com desconto: ${dinheiro(modelo, modelo.total)}`)
  } else {
    L.push(`Valor total: ${dinheiro(modelo, modelo.total)}${urgencia}`)
  }
  if (modelo.prazoTexto) L.push(`Prazo de entrega: ${modelo.prazoTexto}`)
  if (pix) L.push(pix)
  if (modelo.estimado) L.push('', FRASE_DE_ESTIMADOS)
  if (ctx.previa) L.push('', ctx.previa)
  L.push('', fechamentoDeAprovacao(ctx.clientePessoaFisica, ctx.aVista, false), '', 'Atenciosamente,')
  return juntar(L)
}

// ---------------------------------------------------------------------------
// R2b (com opções)

function emailComOpcoes(modelo: ModeloDasSaidas, ctx: ContextoDoEmail, pix: string | null): string {
  const L: string[] = [abertura(modelo, 'com as opções solicitadas:'), '']

  modelo.linhas.forEach((linha, i) => {
    const opcao = modelo.opcoes[i]
    L.push(`Opção ${i + 1} – ${tituloDaLinha(linha)}`)
    if (linha.detalhe) L.push(`   ${linha.detalhe}`)
    L.push(...linhasDosArquivos(modelo, linha))
    L.push(...linhasDosExtras(modelo, linha))
    if (opcao) {
      const estimado = linha.estimado ? ' (estimado)' : ''
      if (opcao.prazoTexto) L.push(`   Prazo de entrega: ${opcao.prazoTexto}`)
      if (modelo.valorPorArquivo && opcao.minimo > 0)
        L.push(`   ${ROTULO_DO_MINIMO}: ${dinheiro(modelo, opcao.minimo)}`)
      if (modelo.valorPorArquivo && opcao.urgencia > 0)
        L.push(`   ${rotuloDaUrgencia(modelo.urgenciaPct)}: ${dinheiro(modelo, opcao.urgencia)}`)
      if (opcao.desconto > 0) {
        L.push(`   Valor: ${dinheiro(modelo, opcao.bruto)}`)
        L.push(`   Valor com desconto: ${dinheiro(modelo, opcao.total)}${estimado}`)
      } else {
        const urgencia = modelo.urgente && !modelo.valorPorArquivo ? ' (inclui taxa de urgência)' : ''
        L.push(`   Valor: ${dinheiro(modelo, opcao.total)}${urgencia}${estimado}`)
      }
    }
    L.push('')
  })

  if (pix) L.push(pix)
  if (modelo.estimado) L.push('', FRASE_DE_ESTIMADOS)
  if (ctx.previa) L.push('', ctx.previa)
  L.push('', fechamentoDeAprovacao(ctx.clientePessoaFisica, ctx.aVista, true), '', 'Atenciosamente,')
  return juntar(L)
}

// ---------------------------------------------------------------------------
// O e-mail

/**
 * Monta o texto do e-mail e os avisos para a tela (por exemplo, Pix não configurado).
 * Com opções e uma opção por linha faltando, não monta texto (texto vazio e aviso
 * `opcoes_nao_batem`): melhor do que mandar "Opção 2" sem preço ao cliente.
 */
export function montarEmailDoOrcamento(
  modelo: ModeloDasSaidas,
  ctx: ContextoDoEmail,
): { texto: string; avisos: AvisoDoEmail[] } {
  if (modelo.comOpcoes && modelo.opcoes.length !== modelo.linhas.length)
    return { texto: '', avisos: ['opcoes_nao_batem'] }
  const { linha: pix, aviso } = linhaDoPix(ctx.pix, ctx.clientePessoaFisica || ctx.aVista)
  const texto = modelo.comOpcoes ? emailComOpcoes(modelo, ctx, pix) : emailSemOpcoes(modelo, ctx, pix)
  return { texto, avisos: aviso ? [aviso] : [] }
}
