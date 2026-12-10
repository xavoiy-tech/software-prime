import { useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { Botao, CampoTexto, useAviso } from '@/app/ui'
import { validarMotivoEstorno } from '@/domain/estorno'
import { formatarData } from '@/domain/formato'
import { estornarNota } from '@/lib/faturamento'

interface Props {
  nota: { id: string; tipo: 'nf' | 'invoice'; numero: string; emissao: string }
  aoCancelar: () => void
  /** Chamado depois de estornar (a nota já deixou de valer). */
  aoEstornar: () => void
}

/**
 * Estorno de uma nota ou invoice (T-86 R7, T-88 R9): motivo obrigatório; nada se apaga e o job volta a "A faturar".
 * Mesmo desenho do estorno do pagamento (`EstornoDoRecebimento`).
 */
export function EstornoDaNota({ nota, aoCancelar, aoEstornar }: Props) {
  const { avisar } = useAviso()
  const qc = useQueryClient()
  const [motivo, setMotivo] = useState('')
  const [erro, setErro] = useState<string | null>(null)
  const [gravando, setGravando] = useState(false)
  const ocupado = useRef(false)
  const rotulo = nota.tipo === 'invoice' ? 'invoice' : 'nota'

  async function estornar() {
    if (ocupado.current) return
    const falta = validarMotivoEstorno(motivo)
    setErro(falta)
    if (falta) return
    ocupado.current = true
    setGravando(true)
    try {
      await estornarNota(nota.id, motivo)
      await Promise.all([qc.invalidateQueries({ queryKey: ['jobs'] }), qc.invalidateQueries({ queryKey: ['avisos'] })])
      avisar(nota.tipo === 'invoice' ? 'Invoice estornada' : 'Nota estornada')
      aoEstornar()
    } catch (e) {
      setErro(e instanceof Error ? e.message : `Não foi possível estornar a ${rotulo}. Tente de novo.`)
      // A recusa quase sempre quer dizer que outra pessoa mexeu antes: as listas se atualizam.
      await qc.invalidateQueries({ queryKey: ['jobs'] })
    } finally {
      ocupado.current = false
      setGravando(false)
    }
  }

  return (
    <fieldset disabled={gravando} className="ficha-campos">
      <p>
        <b>
          Estornar a {rotulo} {nota.numero} de {formatarData(nota.emissao)}
        </b>
      </p>
      <CampoTexto
        rotulo="Motivo do estorno"
        largura="linha"
        value={motivo}
        erro={erro}
        onChange={(e) => setMotivo(e.target.value)}
      />
      <div className="ficha-acoes">
        <span className="espaco" />
        <Botao onClick={aoCancelar}>Cancelar</Botao>
        <Botao variante="perigo" disabled={gravando} onClick={() => void estornar()}>
          Estornar {rotulo}
        </Botao>
      </div>
    </fieldset>
  )
}
