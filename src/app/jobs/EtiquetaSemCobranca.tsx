import { Etiqueta } from '@/app/ui'
import { ETIQUETA_SEM_COBRANCA, textoDoOriginal } from '@/domain/job/semCobranca'

/**
 * "Sem cobrança" e "do job 21500" na célula do número, nas listas (T-120). O trabalho sem cobrança repete o número do
 * original; as duas linhas se distinguem por esta marca. Fica sob o número, como as notas das outras colunas.
 */
export function EtiquetaSemCobranca({ numero }: { numero: number | null }) {
  return (
    <span className="nota-celula">
      <span className="linha-celula">
        <Etiqueta tom="mudo">{ETIQUETA_SEM_COBRANCA}</Etiqueta> {textoDoOriginal(numero)}
      </span>
    </span>
  )
}
