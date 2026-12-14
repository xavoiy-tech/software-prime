import { useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { Botao, CampoTexto, useAviso } from '@/app/ui'
import { validarMotivoEstorno } from '@/domain/estorno'
import { formatarData, formatarDinheiro } from '@/domain/formato'
import { estornarBaixaSemNota } from '@/lib/baixaSemNota'

interface Props {
  baixaId: string
  /** O pagamento que a baixa gravou e que é estornado junto; nulo = a baixa só pôs a marca. */
  pagamento: { data: string; valor: number } | null
  aoCancelar: () => void
  /** Chamado depois de estornar (a baixa já deixou de valer). */
  aoEstornar: () => void
}

/**
 * Estorno de uma baixa sem nota (T-168): motivo obrigatório; nada se apaga, e o job volta a pedir nota. Mesmo desenho do
 * estorno do pagamento (`EstornoDoRecebimento`).
 */
export function EstornoDaBaixa({ baixaId, pagamento, aoCancelar, aoEstornar }: Props) {
  const { avisar } = useAviso()
  const qc = useQueryClient()
  const [motivo, setMotivo] = useState('')
  const [erro, setErro] = useState<string | null>(null)
  const [gravando, setGravando] = useState(false)
  const ocupado = useRef(false)

  async function estornar() {
    if (ocupado.current) return
    const falta = validarMotivoEstorno(motivo)
    setErro(falta)
    if (falta) return
    ocupado.current = true
    setGravando(true)
    try {
      await estornarBaixaSemNota(baixaId, motivo)
      await Promise.all([qc.invalidateQueries({ queryKey: ['jobs'] }), qc.invalidateQueries({ queryKey: ['avisos'] })])
      avisar('Baixa sem nota estornada')
      aoEstornar()
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Não foi possível estornar a baixa. Tente de novo.')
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
          Estornar a baixa sem nota
          {pagamento &&
            ` e o pagamento de ${formatarDinheiro(pagamento.valor, 'BRL')} de ${formatarData(pagamento.data)}`}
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
          Estornar baixa
        </Botao>
      </div>
    </fieldset>
  )
}
