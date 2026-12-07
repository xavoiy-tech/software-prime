import { CaixaMarcar } from '@/app/ui'
import { marcarPrevia } from '@/domain/orcamento/formularioPrevia'
import { useFormularioOrcamento } from './ProvedorDoFormulario'

/**
 * "Orçamento prévio" no cabeçalho (T-59, R1). Some entre o "Recebi o documento final" e a gravação, quando a
 * prévia já foi retirada.
 */
export function CaixaDaPrevia() {
  const { estado, alterar } = useFormularioOrcamento()
  if (estado.documentoFinal) return null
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
