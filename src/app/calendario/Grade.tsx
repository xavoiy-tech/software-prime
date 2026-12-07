import { type CSSProperties, Fragment } from 'react'
import { Botao } from '@/app/ui'
import {
  type DiaCalendario,
  dicaDoItem,
  horaCurta,
  type ItemCalendario,
  type VisaoMes,
  type VisaoSemana,
} from '@/domain/calendario'
import { formatarDataCurta } from '@/domain/formato'

// Desenho das visões já calculadas em src/domain/calendario.ts (T-99 R9 a R12 e R14). Nenhuma conta aqui.

const DIAS_DA_SEMANA = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb']

const numero = (n: number) => n.toLocaleString('pt-BR')

export function GradeDoMes({
  visao,
  aoAbrir,
  aoVerSemana,
}: {
  visao: VisaoMes
  aoAbrir: (jobId: string) => void
  aoVerSemana: (segunda: string) => void
}) {
  return (
    <div className="cal cal-mes">
      {[...DIAS_DA_SEMANA, 'Semana'].map((titulo) => (
        <div key={titulo} className="cal-cab">
          {titulo}
        </div>
      ))}
      {visao.semanas.map((semana) => (
        <Fragment key={semana.segunda}>
          {semana.dias.map((dia) => (
            <CelulaDoDia key={dia.data} dia={dia} aoAbrir={aoAbrir} />
          ))}
          <div className="cal-semana">
            <span className="cal-semana-nota">Semana</span>
            <b>{numero(semana.palavras)}</b>
            <span className="cal-semana-nota">{semana.jobs} job(s)</span>
            <Botao tamanho="pequeno" onClick={() => aoVerSemana(semana.segunda)}>
              Ver semana
            </Botao>
          </div>
        </Fragment>
      ))}
    </div>
  )
}

export function GradeDaSemana({ visao, aoAbrir }: { visao: VisaoSemana; aoAbrir: (jobId: string) => void }) {
  return (
    <div className="cal cal-da-semana" style={{ '--cal-colunas': visao.dias.length } as CSSProperties}>
      {visao.dias.map((dia) => (
        <div key={dia.data} className="cal-cab">
          {DIAS_DA_SEMANA[dia.diaDaSemana]} {formatarDataCurta(dia.data)}
        </div>
      ))}
      {visao.dias.map((dia) => (
        <CelulaDoDia key={dia.data} dia={dia} comHora aoAbrir={aoAbrir} />
      ))}
    </div>
  )
}

function CelulaDoDia({
  dia,
  comHora = false,
  aoAbrir,
}: {
  dia: DiaCalendario
  /** A hora aparece só na semana. */
  comHora?: boolean
  aoAbrir: (jobId: string) => void
}) {
  const classes = [
    'cal-dia',
    dia.foraDoMes && 'fora',
    dia.ehHoje && 'hoje',
    dia.feriado && 'feriado',
    dia.fimDeSemana && 'fim-de-semana',
    dia.itens.length === 0 && 'sem-job',
  ]
  return (
    <div className={classes.filter(Boolean).join(' ')}>
      <div className="cal-numero">
        {dia.diaDoMes}
        {dia.foraDoMes && <span className="cal-outro-mes">/{dia.data.slice(5, 7)}</span>}
        <span className="cal-nome-do-dia"> {DIAS_DA_SEMANA[dia.diaDaSemana]?.toLowerCase()}</span>
      </div>
      {dia.feriado && (
        <div className="cal-feriado" title="Feriado: não conta como dia útil">
          Feriado · {dia.feriado}
        </div>
      )}
      {dia.itens.map((item) => (
        <JobDoDia key={item.chave} item={item} comHora={comHora} aoAbrir={aoAbrir} />
      ))}
      {dia.itens.length > 0 && (
        <div className="cal-total">
          <span>Total</span>
          <span>{numero(dia.totalPalavras)}</span>
        </div>
      )}
    </div>
  )
}

function JobDoDia({
  item,
  comHora,
  aoAbrir,
}: {
  item: ItemCalendario
  comHora: boolean
  aoAbrir: (jobId: string) => void
}) {
  const situacao = item.liberado ? ' liberado' : item.standBy ? ' stby' : ''
  return (
    <button type="button" className={`cal-job${situacao}`} title={dicaDoItem(item)} onClick={() => aoAbrir(item.chave)}>
      <span className="cal-job-texto">
        {item.tipoPrazo && (
          <i className={item.tipoPrazo === 'ideal' ? 'ft id' : 'ft'}>{item.tipoPrazo === 'ideal' ? 'I' : 'F'}</i>
        )}
        {comHora && item.hora && <small className="cal-hora">{horaCurta(item.hora)} </small>}
        {item.rotulo} – {item.cliente}
      </span>
      <em className="cal-job-palavras">{item.palavras ? numero(item.palavras) : '—'}</em>
    </button>
  )
}
