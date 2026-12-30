/**
 * Botão "Orçamento Word" da janela do orçamento (T-66, R14): quando aparece e o que falta no clique.
 * docs/04 "o orçamento só é gerado se estiver completo"; protótipo `f_outs` e ação `orcDocx` l. 1756,
 * `orcBloq` l. 306-309.
 *
 * Esconder o botão é só conveniência: o registro no banco (`registrar_documento_orcamento`) confere o perfil.
 */

import type { ModeloWord } from '../configuracao'
import type { Perfil } from '../equipe'
import { temOpcaoPelaMetade } from './item'
import { aguardaFornecedor, fraseDaPendencia, pendenciaDoOrcamento } from './status'
import {
  type CampoDaFalta,
  type ContextoDoOrcamento,
  FALTA_OPCAO_PELA_METADE,
  type Falta,
  faltaParaEnvio,
  type OrcamentoParaValidar,
  orcamentoCompleto,
} from './validacao'

/** Quem gera o Word (decisão do gerente na T-66): coordenação e comercial; o financeiro não. */
export const PERFIS_QUE_GERAM_WORD: readonly Perfil[] = ['coordenacao', 'comercial']

export interface EntradaDoBotaoWord {
  perfil: Perfil | null
  /** O orçamento já virou job (aprovado). */
  temJob: boolean
  orcamento: OrcamentoParaValidar
  contexto: ContextoDoOrcamento
  /** Modelo do consultor do orçamento (`modeloDoConsultor`). */
  modelo: ModeloWord
}

export type EstadoDoBotaoWord =
  | { tipo: 'oculto' }
  /** O botão aparece; no clique, mostra o que falta e não gera. */
  | { tipo: 'falta'; falta: Falta }
  | { tipo: 'pode-gerar' }

export const PREFIXO_DA_FALTA_DO_WORD = 'Orçamento incompleto, não foi gerado. Falta: '

/**
 * Oculto para quem não gera, para orçamento aprovado (com job), incompleto (cliente, consultor e prazo) ou
 * aguardando o fornecedor. Visível em pendente e arquivado. A falta usa `faltaParaEnvio`, pedindo a forma de
 * pagamento no modelo padrão para cliente que não é pessoa física (R14).
 */
export function estadoDoBotaoWord(e: EntradaDoBotaoWord): EstadoDoBotaoWord {
  if (e.perfil === null || !PERFIS_QUE_GERAM_WORD.includes(e.perfil)) return { tipo: 'oculto' }
  if (e.temJob || e.orcamento.temJob) return { tipo: 'oculto' }
  if (!orcamentoCompleto(e.orcamento)) return { tipo: 'oculto' }
  if (aguardaFornecedor(e.orcamento.itens, e.contexto.catalogo)) return { tipo: 'oculto' }
  const exigeFormaPagamento = e.modelo === 'padrao' && e.orcamento.cliente.tipo !== 'pf'
  const falta = faltaParaEnvio(e.orcamento, e.contexto, { exigeFormaPagamento })
  return falta ? { tipo: 'falta', falta } : { tipo: 'pode-gerar' }
}

export interface AvisoDoQueFalta {
  texto: string
  /** Para onde o clique leva. */
  campo: CampoDaFalta
}

/**
 * T-193: a linha "Falta: ..." da janela do orçamento. Primeiro o que impede o "Pronto para envio"; com o orçamento
 * pronto, o que impede só o Word e o PDF (a forma de pagamento, no modelo padrão). `comDocumentos`: a janela oferece
 * Word e PDF neste momento (e o modelo do consultor já é conhecido). No enviado ou arquivado, só explica por que os
 * documentos não aparecem quando a opção sairia pela metade (T-196).
 */
export function avisoDoQueFalta(e: EntradaDoBotaoWord, comDocumentos: boolean): AvisoDoQueFalta | null {
  const falta = pendenciaDoOrcamento(e.orcamento, e.contexto)
  if (falta) return { texto: fraseDaPendencia(falta), campo: falta.campo }
  if (!comDocumentos) return null
  const documento = estadoDoBotaoWord(e)
  if (e.orcamento.enviadoEm || e.orcamento.arquivadoEm) {
    if (documento.tipo === 'oculto' || !temOpcaoPelaMetade(e.orcamento.comOpcoes, e.orcamento.itens)) return null
    const { mensagem, campo } = FALTA_OPCAO_PELA_METADE
    return { texto: `Para gerar e-mail, Word e PDF, falta: ${mensagem}`, campo }
  }
  if (documento.tipo !== 'falta') return null
  return { texto: `Para gerar Word e PDF, falta: ${documento.falta.mensagem}`, campo: documento.falta.campo }
}

export interface SaidasDoOrcamento {
  word: boolean
  pdf: boolean
  email: boolean
}

/**
 * T-136: quais saídas ("Orçamento Word", "Orçamento PDF", "Orçamento e-mail") aparecem para o orçamento como está na
 * tela, salvo ou não (também orçamento novo). Só aparecem quando não falta nada para enviar (`faltaParaEnvio`); o que
 * falta aparece na linha de `avisoDoQueFalta` (T-193). Perfil, aprovado e aguardando o fornecedor ocultam como antes. A forma de
 * pagamento de empresa só é exigida no Word e no PDF do modelo padrão; o e-mail não a usa.
 */
export function saidasDoOrcamento(e: EntradaDoBotaoWord): SaidasDoOrcamento {
  const documento = estadoDoBotaoWord(e).tipo === 'pode-gerar'
  const email = estadoDoBotaoWord({ ...e, modelo: 'coordenacao' }).tipo === 'pode-gerar'
  return { word: documento, pdf: documento, email }
}
