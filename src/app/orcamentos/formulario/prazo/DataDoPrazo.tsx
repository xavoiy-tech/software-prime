import { useEffect, useId, useState } from 'react'
import { CaixaMarcar, CampoData } from '@/app/ui'
import { Rotulado } from '@/app/ui/Campos'
import type { DataISO } from '@/domain/diasUteis'
import {
  alternarSemHorario,
  type ContextoDoPrazo,
  dataDigitadaCompleta,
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
  // T-190: o texto do campo fica à parte. Ligado direto ao prazo, a data pela metade apagava o que se digitava.
  const [texto, setTexto] = useState(orc.prazo ?? '')
  const [incompleta, setIncompleta] = useState(false)

  // Prazo alterado por fora ("Usar DD/MM/AAAA", rascunho): o campo acompanha.
  useEffect(() => {
    setTexto((atual) => (dataDigitadaCompleta(atual) === orc.prazo ? atual : (orc.prazo ?? '')))
  }, [orc.prazo])

  return (
    <div className="orc-prazo-bloco" {...registrarCampo({ nome: 'prazoCliente' })}>
      <div className="orc-prazo-linha">
        <CampoData
          rotulo="Prazo exigido pelo cliente *"
          erro={incompleta && !orc.prazo ? 'Data inválida' : null}
          value={texto}
          onChange={(ev) => {
            setTexto(ev.target.value)
            setIncompleta(false)
            const data = dataDigitadaCompleta(ev.target.value)
            if (data) aoDigitarData(data)
            alterar((e) => digitarDataDoPrazo(e, data, ctx))
          }}
          onBlur={(ev) => {
            // `badInput`: dia e mês digitados sem o ano (o navegador informa o campo como vazio).
            const { value, validity } = ev.target
            setIncompleta(validity.badInput || (value !== '' && !dataDigitadaCompleta(value)))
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
