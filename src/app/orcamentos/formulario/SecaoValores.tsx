import { useFormularioOrcamento } from './ProvedorDoFormulario'

/**
 * Valores do orçamento (T-56, N-24): preços, cotação, extras, urgência, desconto, B.V., mínimo, total, condição e
 * forma de pagamento. Aparece depois do prazo (R26). Lê e altera o estado só por `useFormularioOrcamento()`
 * (`calculo` já traz subtotais, total e o total de cada opção) e registra os campos com `registrarCampo`.
 */
export function SecaoValores() {
  const { calculo } = useFormularioOrcamento()
  if (calculo.erro) return <p className="erro">{calculo.erro}</p>
  return null
}
