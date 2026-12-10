import { useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { Botao, CampoTexto, useAviso } from '@/app/ui'
import { validarMotivoEstorno } from '@/domain/estorno'
import { formatarData, formatarDinheiro } from '@/domain/formato'
import { estornarRecebimento } from '@/lib/recebimentos'

interface Props {
  recebimento: { id: string; data: string; valor: number }
  aoCancelar: () => void
  /** Chamado depois de estornar (o recebimento já deixou de valer). */
  aoEstornar: () => void
}

/**
 * Estorno de um recebimento lançado com erro (T-87 D3, T-83 R5): motivo obrigatório; nada se apaga e o saldo do job
 * volta. É usado na janela dos pagamentos do job (aba Financeiro) e, depois, na janela "Financeiro do job" (T-88 C).
 */
export function EstornoDoRecebimento({ recebimento, aoCancelar, aoEstornar }: Props) {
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
      await estornarRecebimento(recebimento.id, motivo)
      await Promise.all([qc.invalidateQueries({ queryKey: ['jobs'] }), qc.invalidateQueries({ queryKey: ['avisos'] })])
      avisar('Pagamento estornado')
      aoEstornar()
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Não foi possível estornar o pagamento. Tente de novo.')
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
          Estornar o pagamento de {formatarDinheiro(recebimento.valor, 'BRL')} de {formatarData(recebimento.data)}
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
          Estornar pagamento
        </Botao>
      </div>
    </fieldset>
  )
}
