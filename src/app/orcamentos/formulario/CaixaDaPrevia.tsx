import { CaixaMarcar } from '@/app/ui'
import { marcarPrevia, mostraCaixaDaPrevia } from '@/domain/orcamento/formularioPrevia'
import { useFormularioOrcamento } from './ProvedorDoFormulario'

/** "Orçamento prévio" no cabeçalho (T-59, R1). Quando aparece vem do domínio (`mostraCaixaDaPrevia`). */
export function CaixaDaPrevia() {
  const { estado, alterar } = useFormularioOrcamento()
  if (!mostraCaixaDaPrevia(estado)) return null
  return (
    <div className="orc-previa">
      <CaixaMarcar
        rotulo="Orçamento prévio"
        checked={estado.orc.previa}
        onChange={(e) => {
          const marcada = e.target.checked
          alterar((x) => marcarPrevia(x, marcada))
        }}
      />
      <span className="nota">documento ainda não definitivo: faltam páginas, assinaturas etc.</span>
    </div>
  )
}
