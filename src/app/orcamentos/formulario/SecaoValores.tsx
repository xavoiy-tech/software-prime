import { frasesDeCobranca } from '@/domain/orcamento/valoresDaTela'
import { useFormularioOrcamento } from './ProvedorDoFormulario'
import { AjustesDoTotal } from './valores/AjustesDoTotal'
import { LinhasDoItem } from './valores/LinhasDoItem'
import { PagamentoDoOrcamento } from './valores/PagamentoDoOrcamento'
import { TabelaPorArquivo } from './valores/TabelaPorArquivo'
import { TotalDoOrcamento } from './valores/TotalDoOrcamento'
import { useSugestaoDePrecos } from './valores/useSugestaoDePrecos'

/**
 * Valores do orçamento (T-56, N-24): preços, cotação, extras, urgência, desconto, B.V., mínimo, total, condição e
 * forma de pagamento. Aparece depois do prazo (R26). Lê e altera o estado só por `useFormularioOrcamento()`
 * (`calculo` já traz subtotais, total e o total de cada opção) e registra os campos com `registrarCampo`.
 */
export function SecaoValores() {
  const { estado, calculo, cadastros } = useFormularioOrcamento()
  useSugestaoDePrecos()
  const frases = frasesDeCobranca(estado, calculo, cadastros.cliente, cadastros.catalogo)

  return (
    <section className="orc-valores">
      <h3 className="orc-valores-titulo">Valores</h3>
      {calculo.erro && <p className="erro">{calculo.erro}</p>}
      {frases.map((f) => (
        <p key={f} className="nota">
          {f}
        </p>
      ))}
      {estado.orc.itens.map((it, n) => (
        <LinhasDoItem key={it.id} n={n} />
      ))}
      <TabelaPorArquivo />
      <AjustesDoTotal />
      <PagamentoDoOrcamento />
      <TotalDoOrcamento />
    </section>
  )
}
