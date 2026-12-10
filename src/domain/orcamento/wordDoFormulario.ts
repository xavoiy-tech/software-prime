/**
 * Liga o formulário do orçamento ao Word (T-66, R3, R4, R6, R11, R12, R15): reúne, a partir do estado da tela,
 * do cálculo (T-54) e dos cadastros, o contexto do conteúdo do Word, o modelo do consultor e o nome do arquivo.
 * Sem conta nova: valores e linhas vêm do modelo comum das saídas (T-50).
 */

import type { CondicaoPagamento } from '../clientes'
import type { ModeloWord } from '../configuracao'
import type { DataISO } from '../diasUteis'
import { type ConteudoDoWord, montarConteudoDoWord } from './conteudoWord'
import {
  type AssinaturaDoConsultor,
  assinaturaDoConsultor,
  modeloDoConsultor,
  nomeDoArquivoDoOrcamento,
  pixDoDocumento,
  textoCondicaoDoOrcamento,
} from './documento'
import type { ConfiguracaoDoPix } from './emailOrcamento'
import { entradaDasSaidas, type OrigemDasSaidas } from './entradaDasSaidas'
import { dadosDaPrevia, textoOrcamentoPrevio } from './previa'
import { montarModeloDasSaidas } from './saidas'
import type { ContextoDoOrcamento } from './validacao'

export interface CadastrosDoWord {
  condicoes: readonly CondicaoPagamento[]
  formas: readonly { codigo: string; nome: string }[]
  pessoas: readonly { id: string; nome: string; nomeAssinatura: string | null }[]
  assinaturas: readonly (AssinaturaDoConsultor & { pessoaId: string })[]
  /** Chave Pix da empresa (`configuracao_empresa`): vale quando o consultor do orçamento não tem a própria. */
  pix: ConfiguracaoDoPix
  /** Chave Pix própria de cada consultor (`consultores_pix`, T-121, R4); quem não tem linha usa a da empresa. */
  pixDosConsultores: readonly (ConfiguracaoDoPix & { pessoaId: string })[]
  /** Dia da geração em São Paulo (`hoje()`), lido no clique: é a data impressa (T-121, R1). */
  hoje: DataISO
}

export interface EntradaDoWordDoFormulario extends OrigemDasSaidas {
  cadastros: CadastrosDoWord
}

export interface PedidoDoWordDoFormulario {
  conteudo: ConteudoDoWord
  modelo: ModeloWord
  imagemPath: string | null
  nomeArquivo: string
}

export type ResultadoDoWordDoFormulario = { ok: true; pedido: PedidoDoWordDoFormulario } | { ok: false; motivo: string }

/** Formato do documento: o Word (T-66) ou o PDF (T-67), com o mesmo conteúdo. */
export type FormatoDoDocumento = 'docx' | 'pdf'

const NOME_DO_DOCUMENTO: Record<FormatoDoDocumento, string> = { docx: 'o Word', pdf: 'o PDF' }

const motivos = (formato: FormatoDoDocumento) => {
  const doc = NOME_DO_DOCUMENTO[formato]
  return {
    semNumero: `Reserve o número do orçamento para gerar ${doc}.`,
    opcoes: `Não foi possível montar ${doc}: confira se há uma opção de valor para cada serviço.`,
    semConsultor: `Escolha o consultor do orçamento para gerar ${doc}.`,
  }
}

export const MOTIVO_SEM_NUMERO = motivos('docx').semNumero
export const MOTIVO_OPCOES = motivos('docx').opcoes
export const MOTIVO_SEM_CONSULTOR = motivos('docx').semConsultor

/** Linha de assinatura do consultor do orçamento (nula se não há). */
function assinaturaDe(e: Pick<EntradaDoWordDoFormulario, 'estado' | 'cadastros'>) {
  const id = e.estado.orc.consultorId
  return e.cadastros.assinaturas.find((a) => a.pessoaId === id) ?? null
}

/** R3: o modelo do consultor do orçamento (sem linha de assinatura, o padrão). */
export function modeloDoFormulario(e: Pick<EntradaDoWordDoFormulario, 'estado' | 'cadastros'>): ModeloWord {
  return modeloDoConsultor(assinaturaDe(e))
}

/** O contexto do orçamento que `faltaParaEnvio` pede, a partir do cálculo da tela. */
export function contextoDoFormulario(
  calculo: OrigemDasSaidas['calculo'],
  catalogo: OrigemDasSaidas['catalogo'],
  padroes: { padraoApostila: number | null; padraoReconhecimento: number | null },
): ContextoDoOrcamento {
  return {
    catalogo,
    padroesCartorio: { apostila: padroes.padraoApostila, reconhecimento: padroes.padraoReconhecimento },
    valores: calculo.valores,
  }
}

/**
 * Monta o pedido do Word do orçamento aberto, ou o motivo (em português) de não ser possível. O PDF (T-67, R2 e R5)
 * usa o mesmo pedido: muda só a extensão do arquivo e o nome do documento nas mensagens.
 */
export function wordDoFormulario(
  e: EntradaDoWordDoFormulario,
  formato: FormatoDoDocumento = 'docx',
): ResultadoDoWordDoFormulario {
  const { estado, calculo, cadastros } = e
  const { orc } = estado
  const m = motivos(formato)
  const entrada = entradaDasSaidas(e)
  if (!entrada) return { ok: false, motivo: 'Este orçamento ainda não tem valor.' }
  const pessoa = cadastros.pessoas.find((p) => p.id === orc.consultorId)
  if (!pessoa) return { ok: false, motivo: m.semConsultor }

  const linha = assinaturaDe(e)
  const layout = modeloDoConsultor(linha)
  const cliente = calculo.paraValidar.cliente
  const r = montarConteudoDoWord(montarModeloDasSaidas(entrada), entrada, {
    layout,
    data: cadastros.hoje,
    cliente: { tipo: cliente.tipo, nome: cliente.nome, contato: calculo.paraValidar.solicitante },
    assinatura: assinaturaDoConsultor(pessoa, linha),
    pix: pixDoDocumento(cadastros.pixDosConsultores.find((p) => p.pessoaId === orc.consultorId) ?? null, cadastros.pix),
    condicao: textoCondicaoDoOrcamento(
      { codigo: orc.condicaoPagamento, dias: orc.condicaoDias, texto: orc.condicaoTexto },
      cadastros.condicoes,
      orc.documentoFiscal,
    ),
    formaPagamento: cadastros.formas.find((f) => f.codigo === orc.formaPagamento)?.nome ?? null,
    previa: textoOrcamentoPrevio(dadosDaPrevia(orc)),
  })
  if (!r.ok) return { ok: false, motivo: r.motivo === 'sem_numero' ? m.semNumero : m.opcoes }
  return {
    ok: true,
    pedido: {
      conteudo: r.conteudo,
      modelo: layout,
      imagemPath: linha?.imagemAssinaturaPath ?? null,
      nomeArquivo: nomeDoArquivoDoOrcamento(r.conteudo.numero, cliente.nome || null, formato),
    },
  }
}
