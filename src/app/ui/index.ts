// Peças de interface comuns a todas as telas (T-22). Telas importam daqui: `@/app/ui`.
export type { Opcao } from '@/domain/sugestoes'
export { Autocompletar, type AutocompletarProps } from './Autocompletar'
export { AvisoProvider, useAviso } from './Aviso'
export { Botao, type BotaoProps } from './Botao'
export {
  CaixaMarcar,
  CampoAreaTexto,
  CampoData,
  CampoSelecao,
  CampoTexto,
  CampoValor,
  GradeFormulario,
  type Largura,
} from './Campos'
export { Carregando, FalhaAoCarregar } from './EstadoDaTela'
export { Etiqueta, EtiquetaEtapa, EtiquetaStatus } from './Etiqueta'
export { Janela } from './Janela'
export { Prazo } from './Prazo'
export { SeletorTema } from './SeletorTema'
export { type Coluna, Tabela } from './Tabela'
