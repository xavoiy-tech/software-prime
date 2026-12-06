import { Botao } from '@/app/ui'
import type { DataISO } from '@/domain/diasUteis'
import { type ContextoDoPrazo, escolherTipoDePrazo } from '@/domain/orcamento/formularioPrazo'
import { type PrazoTipo, rotuloDiasUteis } from '@/domain/prazo-orcamento'
import { useFormularioOrcamento } from '../ProvedorDoFormulario'

function dicaDoTipo(tipo: PrazoTipo, folga: number): string {
  if (tipo === 'ideal')
    return folga > 0
      ? `Prazo interno; o cliente recebe ${rotuloDiasUteis(folga)} a mais`
      : 'Prazo interno; o cliente recebe o mesmo prazo'
  if (tipo === 'fatal') return 'O menor prazo possível; o cliente recebe o mesmo prazo'
  return 'O cliente pediu uma data específica'
}

const TIPOS: ReadonlyArray<{ tipo: PrazoTipo; rotulo: string }> = [
  { tipo: 'ideal', rotulo: 'Prazo ideal' },
  { tipo: 'fatal', rotulo: 'Prazo fatal' },
  { tipo: 'data', rotulo: 'Data exigida pelo cliente' },
]

/** Os três botões do tipo de prazo, cada um com a sua dica (R1, R2). */
export function TipoDePrazo({
  ctx,
  dataLembrada,
  aoEscolher,
}: {
  ctx: ContextoDoPrazo
  /** Última data digitada nesta janela (R2). */
  dataLembrada: DataISO | null
  /** A seção zera o que lembra da data automática. */
  aoEscolher: () => void
}) {
  const { estado, alterar, registrarCampo } = useFormularioOrcamento()
  const atual = estado.orc.prazoTipo
  const folga = ctx.parametros.folgaPrazoClienteDu
  const grupo = (
    <fieldset className="orc-pergunta" {...registrarCampo({ nome: 'prazoTipo' })}>
      <legend>Tipo de prazo *</legend>
      <span className="orc-prazo-tipos">
        {TIPOS.map(({ tipo, rotulo }) => (
          <span key={tipo} className="orc-prazo-tipo">
            <Botao
              tamanho="pequeno"
              variante={atual === tipo ? 'primario' : 'neutro'}
              aria-pressed={atual === tipo}
              onClick={() => {
                aoEscolher()
                alterar((e) => escolherTipoDePrazo(e, tipo, ctx, dataLembrada))
              }}
            >
              {rotulo}
            </Botao>
            <span className="nota-celula">{dicaDoTipo(tipo, folga)}</span>
          </span>
        ))}
      </span>
    </fieldset>
  )
  // Sem tipo, a falta "Informe o prazo" leva o foco ao primeiro botão.
  return atual === null ? <div {...registrarCampo({ nome: 'prazo' })}>{grupo}</div> : grupo
}
