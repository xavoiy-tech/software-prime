import { useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { Campo } from '@/app/jobs/ResumoDoJob'
import { Botao, CampoTexto, Janela, useAviso } from '@/app/ui'
import type { PagamentoFeito } from '@/domain/contasAPagarDosJobs'
import { validarMotivoEstorno } from '@/domain/estorno'
import { formatarData, formatarDinheiro } from '@/domain/formato'
import { chaveDasContasAPagar, estornarPagamentoFornecedor } from '@/lib/contasAPagar'
import type { ServicoPago } from './useContasAPagar'

interface Props {
  pagamento: PagamentoFeito<ServicoPago>
  fornecedor: string
  aoFechar: () => void
}

/**
 * Estorno de um pagamento a fornecedor lançado com erro (T-89 C, R9; mesmo padrão de `EstornoDoRecebimento`): motivo
 * obrigatório; nada se apaga e os serviços voltam a "A pagar". O estorno é do pagamento inteiro, por isso a janela mostra
 * todos os serviços dele (revisão da T-89 A, D-b), mesmo os que a lista "Pagos" cortou.
 */
export function JanelaEstornoDoPagamento({ pagamento, fornecedor, aoFechar }: Props) {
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
      await estornarPagamentoFornecedor(pagamento.pagamentoId, motivo)
      await Promise.all([
        qc.invalidateQueries({ queryKey: chaveDasContasAPagar }),
        qc.invalidateQueries({ queryKey: ['jobs', 'custos'] }),
      ])
      avisar('Pagamento estornado')
      aoFechar()
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Não foi possível estornar o pagamento. Tente de novo.')
      await qc.invalidateQueries({ queryKey: chaveDasContasAPagar })
    } finally {
      ocupado.current = false
      setGravando(false)
    }
  }

  return (
    <Janela aberta aoFechar={aoFechar} titulo={`Estornar pagamento a ${fornecedor}`}>
      <fieldset disabled={gravando} className="ficha-campos">
        <p>
          <b>
            Estornar o pagamento de {formatarDinheiro(pagamento.total.centavos, 'BRL')} de{' '}
            {formatarData(pagamento.data)}
          </b>
        </p>
        <Campo
          rotulo={pagamento.custos.length === 1 ? 'Serviço que volta a "A pagar"' : 'Serviços que voltam a "A pagar"'}
        >
          {pagamento.custos.map((c) => (
            <span key={c.custoId} className="linha-celula">
              {c.jobRotulo} · {c.processo} · {formatarDinheiro(c.valor.centavos, 'BRL')}
            </span>
          ))}
        </Campo>
        <CampoTexto
          rotulo="Motivo do estorno"
          largura="linha"
          value={motivo}
          erro={erro}
          onChange={(e) => setMotivo(e.target.value)}
        />
        <div className="ficha-acoes">
          <span className="espaco" />
          <Botao onClick={aoFechar}>Cancelar</Botao>
          <Botao variante="perigo" disabled={gravando} onClick={() => void estornar()}>
            Estornar pagamento
          </Botao>
        </div>
      </fieldset>
    </Janela>
  )
}
