import { createContext, type ReactNode, useContext } from 'react'
import type { ClienteCadastro, CondicaoPagamento } from '@/domain/clientes'
import type { Calendario, DataISO } from '@/domain/diasUteis'
import type { PessoaEquipe } from '@/domain/equipe'
import type { CalculoDoOrcamento } from '@/domain/orcamento/calculo'
import type { ContextoDoFormulario, EstadoDoFormulario, ResultadoDaAcao } from '@/domain/orcamento/formulario'
import type { ItemGravavel } from '@/domain/orcamento/gravacao'
import type { CatalogoIdiomas } from '@/domain/orcamento/item'
import type { PrecoPadrao } from '@/domain/orcamento/precoPadrao'
import type { CampoDaFalta } from '@/domain/orcamento/validacao'
import type { FormaPagamentoCliente } from '@/lib/clientes'
import type { IdiomaDaLista, ParametrosDoOrcamento } from '@/lib/orcamentos'

/** Cadastros que o formulário lê (todos já carregados quando o formulário aparece). */
export interface CadastrosDoFormulario {
  clientes: ClienteCadastro[]
  /** O cliente cadastrado do orçamento (nulo = sem cliente ou cliente novo). */
  cliente: ClienteCadastro | null
  catalogo: CatalogoIdiomas
  /** Tabela padrão de preços da Prime (T-123): vale onde o cliente não tem preço do serviço. */
  precosPadrao: PrecoPadrao[]
  idiomas: IdiomaDaLista[]
  parametros: ParametrosDoOrcamento
  calendario: Calendario
  condicoes: Array<CondicaoPagamento & { ativo: boolean }>
  formas: FormaPagamentoCliente[]
  consultores: PessoaEquipe[]
  pessoas: PessoaEquipe[]
  /** Id da pessoa logada. */
  eu: string | null
  hoje: DataISO
}

export type Acao = (estado: EstadoDoFormulario, ctx: ContextoDoFormulario) => ResultadoDaAcao

/**
 * Contrato das seções do formulário (T-54; T-55 arquivos, T-56 valores, T-57 prazo): cada seção lê e altera o
 * estado **só** por aqui. `alterar` aplica a ação, depois `normalizar`, mostra o aviso e agenda o rascunho.
 */
export interface ValorDoFormulario {
  estado: EstadoDoFormulario
  alterar: (acao: Acao) => void
  /** Atalho para mudar campos de um item (sem regra própria). */
  alterarItem: (n: number, mudanca: Partial<ItemGravavel>) => void
  calculo: CalculoDoOrcamento
  cadastros: CadastrosDoFormulario
  somenteLeitura: boolean
  novoId: () => string
  /**
   * Liga um campo ao foco das faltas ao salvar: `<CampoTexto {...registrarCampo({ nome: 'palavras', item: n })} />`
   * (marca o campo com `data-campo`, que passa pelos componentes de `@/app/ui` até o `<input>`).
   */
  registrarCampo: (campo: CampoDaFalta) => { 'data-campo': string }
  /**
   * "Mudar o pedido" (T-162 C1): ids das linhas do pedido aprovado (serviços, idiomas, arquivos), que não saem por
   * aqui; o "×" delas fica desabilitado. Nulo fora da mudança.
   */
  travadas?: ReadonlySet<string> | null
  /**
   * "Mudar o pedido": a resposta do pedido aprovado a "mesmo serviço e par" (só pode ir para "Não"). Na mudança, os
   * campos que não mudam (pagamento, B.V., prazo, opções) ficam desligados. Nulo fora da mudança.
   */
  naMudanca?: { mesmoServicoEPar: boolean | null } | null
}

const Contexto = createContext<ValorDoFormulario | null>(null)

export function ProvedorDoFormulario({ valor, children }: { valor: ValorDoFormulario; children: ReactNode }) {
  return <Contexto.Provider value={valor}>{children}</Contexto.Provider>
}

export function useFormularioOrcamento(): ValorDoFormulario {
  const valor = useContext(Contexto)
  if (!valor) throw new Error('useFormularioOrcamento precisa estar dentro de <ProvedorDoFormulario>')
  return valor
}
