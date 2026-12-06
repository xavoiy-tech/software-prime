import { useFormularioOrcamento } from './ProvedorDoFormulario'

/**
 * Prazo do orçamento (T-57, N-25): tipo, data, hora, prazo para o cliente, sugestão em dias úteis e prazo de cada
 * opção. Aparece depois dos serviços completos (R26). Lê e altera o estado só por `useFormularioOrcamento()` e
 * registra os campos `prazo`, `prazoTipo` e `prazoCliente` com `registrarCampo`.
 */
export function SecaoPrazo() {
  useFormularioOrcamento()
  return null
}
