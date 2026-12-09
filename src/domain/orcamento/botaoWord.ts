/**
 * Botão "Orçamento Word" da janela do orçamento (T-66, R14): quando aparece e o que falta no clique.
 * docs/04 "o orçamento só é gerado se estiver completo"; protótipo `f_outs` e ação `orcDocx` l. 1756,
 * `orcBloq` l. 306-309.
 *
 * Esconder o botão é só conveniência: o registro no banco (`registrar_documento_orcamento`) confere o perfil.
 */

import type { ModeloWord } from '../configuracao'
import type { Perfil } from '../equipe'
import { aguardaFornecedor } from './status'
import {
  type ContextoDoOrcamento,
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

export interface SaidasDoOrcamento {
  word: boolean
  pdf: boolean
  email: boolean
}

/**
 * T-136: quais saídas ("Orçamento Word", "Orçamento PDF", "Orçamento e-mail") aparecem para o orçamento como está na
 * tela, salvo ou não (também orçamento novo). Só aparecem quando não falta nada para enviar (`faltaParaEnvio`): quem
 * quer saber o que falta usa "Salvar". Perfil, aprovado e aguardando o fornecedor ocultam como antes. A forma de
 * pagamento de empresa só é exigida no Word e no PDF do modelo padrão; o e-mail não a usa.
 */
export function saidasDoOrcamento(e: EntradaDoBotaoWord): SaidasDoOrcamento {
  const documento = estadoDoBotaoWord(e).tipo === 'pode-gerar'
  const email = estadoDoBotaoWord({ ...e, modelo: 'coordenacao' }).tipo === 'pode-gerar'
  return { word: documento, pdf: documento, email }
}
