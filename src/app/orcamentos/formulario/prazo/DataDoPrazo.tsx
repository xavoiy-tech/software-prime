import { useId } from 'react'
import { CaixaMarcar, CampoData } from '@/app/ui'
import { Rotulado } from '@/app/ui/Campos'
import type { DataISO } from '@/domain/diasUteis'
import {
  alternarSemHorario,
  type ContextoDoPrazo,
  definirHoraDoPrazo,
  digitarDataDoPrazo,
  type SituacaoDoPrazo,
} from '@/domain/orcamento/formularioPrazo'
import { useFormularioOrcamento } from '../ProvedorDoFormulario'
import { ParaOCliente } from './DiasDoPrazo'

/** Data exigida pelo cliente, horário e "Sem horário definido" (R9, R12). */
export function DataDoPrazo({
  ctx,
  situacao,
  aoDigitarData,
}: {
  ctx: ContextoDoPrazo
  situacao: SituacaoDoPrazo
  /** A seção guarda a última data digitada (R2). */
  aoDigitarData: (data: DataISO) => void
}) {
  const { estado, alterar, registrarCampo } = useFormularioOrcamento()
  const { orc } = estado
  const idHora = useId()
  const semHorario = orc.prazoHora === null
  return (
    <div className="orc-prazo-bloco" {...registrarCampo({ nome: 'prazoCliente' })}>
      <div className="orc-prazo-linha">
        <CampoData
          rotulo="Prazo exigido pelo cliente *"
          value={orc.prazo ?? ''}
          onChange={(ev) => {
            const data = ev.target.value || null
            if (data) aoDigitarData(data)
            alterar((e) => digitarDataDoPrazo(e, data, ctx))
          }}
          {...registrarCampo({ nome: 'prazo' })}
        />
        <Rotulado rotulo="Horário" id={idHora}>
          <input
            id={idHora}
            type="time"
            value={orc.prazoHora ?? ''}
            disabled={semHorario}
            onChange={(ev) => alterar((e) => definirHoraDoPrazo(e, ev.target.value || null))}
          />
        </Rotulado>
        <CaixaMarcar
          rotulo="Sem horário definido"
          checked={semHorario}
          onChange={(ev) => {
            const sem = ev.target.checked
            alterar((e) => alternarSemHorario(e, sem, ctx.parametros))
          }}
        />
      </div>
      <ParaOCliente situacao={situacao} />
    </div>
  )
}
