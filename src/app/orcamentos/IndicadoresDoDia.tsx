import type { ReactNode } from 'react'
import { formatarDinheiro } from '@/domain/formato'
import { type IndicadoresDaAbaOrcamentos, notaDasOutrasMoedas, type ValorEmReais } from '@/domain/painel'

function Indicador({ titulo, valor, nota }: { titulo: string; valor: ReactNode; nota?: ReactNode }) {
  return (
    <div className="indicador">
      <span className="indicador-titulo">{titulo}</span>
      <b className="indicador-valor">{valor}</b>
      {nota && <small className="indicador-nota">{nota}</small>}
    </div>
  )
}

function Valor({ titulo, valor }: { titulo: string; valor: ValorEmReais }) {
  return (
    <Indicador
      titulo={titulo}
      valor={formatarDinheiro(valor.centavos, 'BRL')}
      nota={notaDasOutrasMoedas(valor.outrasMoedas)}
    />
  )
}

/** Faixa de 6 números do dia da aba Orçamentos (N-66). Só mostra o que o domínio calculou. */
export function IndicadoresDoDia({ indicadores }: { indicadores: IndicadoresDaAbaOrcamentos }) {
  const atrasados = indicadores.atrasados
  return (
    <section className="indicadores" aria-label="Indicadores do dia">
      <Indicador titulo="Orçamentos feitos hoje" valor={indicadores.feitos} />
      <Indicador titulo="Aprovados hoje" valor={indicadores.aprovados} />
      <Valor titulo="Valor orçado hoje" valor={indicadores.valorOrcado} />
      <Valor titulo="Valor aprovado hoje" valor={indicadores.valorAprovado} />
      <Indicador
        titulo="Jobs a liberar hoje"
        valor={indicadores.aLiberarHoje}
        nota={
          atrasados > 0 && (
            <span className="indicador-atraso">
              + {atrasados} {atrasados === 1 ? 'atrasado' : 'atrasados'}
            </span>
          )
        }
      />
      <Indicador titulo="Jobs liberados hoje" valor={indicadores.liberados} />
    </section>
  )
}
