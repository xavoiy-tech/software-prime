import { formatarData } from '@/domain/formato'
import { type ContextoDoPrazo, digitarDiasDoPrazo, type SituacaoDoPrazo } from '@/domain/orcamento/formularioPrazo'
import { useFormularioOrcamento } from '../ProvedorDoFormulario'
import { CampoDias } from './CampoDias'

export const FRASE_CONFERIR_FORNECEDOR = 'Há tradutor externo: confira o prazo com o fornecedor.'

/** "Para o cliente: …" e a data interna (R7). */
export function ParaOCliente({ situacao }: { situacao: SituacaoDoPrazo }) {
  const { estado } = useFormularioOrcamento()
  const { orc } = estado
  const pronto = orc.prazoTipo === 'data' ? orc.prazo !== null : orc.prazoDias !== null || orc.prazoCliente !== null
  if (!situacao.textoCliente || !pronto) return null
  return (
    <p className="orc-prazo-cliente">
      Para o cliente: <b>{situacao.textoCliente}</b>
      {situacao.dataInterna && <> · Prazo interno: {formatarData(situacao.dataInterna)}</>}
    </p>
  )
}

/** Prazo ideal ou fatal em dias úteis, sem opções (R6, R7, R8). */
export function DiasDoPrazo({ ctx, situacao }: { ctx: ContextoDoPrazo; situacao: SituacaoDoPrazo }) {
  const { estado, alterar, registrarCampo } = useFormularioOrcamento()
  const { orc } = estado
  return (
    <div className="orc-prazo-bloco" {...registrarCampo({ nome: 'prazoCliente' })}>
      <div className={`orc-prazo-linha${situacao.confirmarComFornecedor ? ' orc-prazo-confirmar' : ''}`}>
        <CampoDias
          rotulo={`${orc.prazoTipo === 'fatal' ? 'Prazo fatal' : 'Prazo ideal'} *`}
          valor={orc.prazoDias}
          aoMudar={(dias) => alterar((e) => digitarDiasDoPrazo(e, dias, ctx))}
          {...registrarCampo({ nome: 'prazo' })}
        />
        <span className="orc-prazo-unidade">dias úteis</span>
      </div>
      {situacao.confirmarComFornecedor && <p className="orc-prazo-aviso">{FRASE_CONFERIR_FORNECEDOR}</p>}
      <ParaOCliente situacao={situacao} />
    </div>
  )
}
