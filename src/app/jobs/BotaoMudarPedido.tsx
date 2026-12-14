import { Botao } from '@/app/ui'

/**
 * "Mudar o pedido" na janela e no resumo do job (T-162 C1): abre o orçamento do job já na mudança (arquivo, idioma
 * ou serviço a mais, guardados até o "Cliente aprovou"). Quem pode e em que estado: `podeMudarOPedido`.
 */
export function BotaoMudarPedido({ aoClicar }: { aoClicar: () => void }) {
  return <Botao onClick={aoClicar}>Mudar o pedido</Botao>
}
