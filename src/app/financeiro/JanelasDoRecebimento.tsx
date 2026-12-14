import { useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { Campo } from '@/app/jobs/ResumoDoJob'
import { Botao, CampoAreaTexto, CampoData, CampoSelecao, CampoValor, Janela, useAviso } from '@/app/ui'
import { MOTIVO_DA_BAIXA_MAXIMO, validarBaixaSemNota } from '@/domain/baixaSemNota'
import { type DataISO, hoje } from '@/domain/diasUteis'
import { saldoDoJob } from '@/domain/financeiro'
import type { GrupoAReceber } from '@/domain/financeiro-nota'
import { formaPagamentoPadrao } from '@/domain/financeiro-nota'
import { formatarData, formatarDinheiro, formatarValor } from '@/domain/formato'
import {
  baixaIntegral,
  baixaQuitaPrimeiroOVencido,
  type FiltroAReceber,
  type JobDoGrupo,
  validarRecebimento,
} from '@/domain/recebimentos'
import { darBaixaSemNota } from '@/lib/baixaSemNota'
import { useFormasPagamento } from '@/lib/clientes'
import { useCalendario } from '@/lib/feriados'
import { registrarRecebimentos } from '@/lib/recebimentos'
import type { JobDaLista } from './useJobsDoReceber'

// As janelas de recebimento (T-87 R3): "Registrar pagamento" (um job, valor sugerido = saldo, pode ser parcial),
// "Dar baixa" (um grupo de A receber ou Vencidos, pagamento integral de cada job) e "Baixa sem nota" (T-168: quita o
// job e o marca como pago sem nota). Só mostram e chamam: valor, data e conferências saem de `recebimentos.ts` e
// `baixaSemNota.ts`; o banco confere tudo de novo e a frase dele aparece aqui quando recusa.

const MENSAGEM_PADRAO = 'Não foi possível registrar o pagamento. Tente de novo.'

/** Recarrega o que depende de recebimento: listas do financeiro, Arquivo, Clientes e o aviso ao comercial. */
function useAposRegistrar() {
  const qc = useQueryClient()
  return () =>
    Promise.all([qc.invalidateQueries({ queryKey: ['jobs'] }), qc.invalidateQueries({ queryKey: ['avisos'] })])
}

function textoDoAviso(avisosCriados: number): string {
  return avisosCriados > 0 ? '. O comercial foi avisado para emitir a nota.' : ''
}

/** Data (hoje) e forma de pagamento (padrão Transferência/Pix, P-23): os campos que "Registrar pagamento" e "Dar baixa" dividem. */
function useDataEForma() {
  const formas = useFormasPagamento()
  const [data, setData] = useState<string>(() => hoje())
  const [escolhida, setEscolhida] = useState<string | null>(null)
  const ativas = (formas.data ?? []).filter((f) => f.ativo)
  const padrao = ativas.find((f) => f.codigo === formaPagamentoPadrao())?.codigo ?? ativas[0]?.codigo ?? ''
  const forma = escolhida ?? padrao
  const campos = (
    <>
      <CampoData rotulo="Data" value={data} max={hoje()} onChange={(e) => setData(e.target.value)} />
      <CampoSelecao
        rotulo="Forma de pagamento"
        value={forma}
        onChange={(e) => setEscolhida(e.target.value)}
        opcoes={ativas.map((f) => ({ valor: f.codigo, rotulo: f.nome }))}
      />
    </>
  )
  return { data, forma, campos, carregando: formas.isLoading, falhou: formas.isError && !formas.data }
}

function Erros({ mensagens }: { mensagens: string[] }) {
  if (mensagens.length === 0) return null
  return (
    <div role="alert">
      {mensagens.map((m) => (
        <p key={m} className="erro">
          {m}
        </p>
      ))}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Registrar pagamento (um job)

export function JanelaRegistrarPagamento({
  job,
  valorSugerido,
  aoFechar,
}: {
  job: JobDaLista
  /** Valor que já vem digitado: o da linha de parcela ou de nota (sem ele, o saldo do job). O pagamento é sempre do job. */
  valorSugerido?: number
  aoFechar: () => void
}) {
  const { avisar } = useAviso()
  const depois = useAposRegistrar()
  const saldo = saldoDoJob(job)
  const sugerido = valorSugerido !== undefined && valorSugerido > 0 ? Math.min(valorSugerido, saldo) : saldo
  const { data, forma, campos, carregando, falhou } = useDataEForma()
  const [valor, setValor] = useState<{ centavos: number | null; valido: boolean }>({ centavos: sugerido, valido: true })
  const [erros, setErros] = useState<string[]>([])
  const [gravando, setGravando] = useState(false)
  const ocupado = useRef(false)

  async function registrar() {
    if (ocupado.current) return
    if (!valor.valido) return setErros(['Valor inválido.'])
    const leitura = validarRecebimento({
      valor: { texto: valor.centavos === null ? '' : formatarValor(valor.centavos) },
      data,
      forma,
      hoje: hoje(),
    })
    if (!leitura.ok) return setErros(leitura.mensagens)
    setErros([])
    ocupado.current = true
    setGravando(true)
    try {
      const r = await registrarRecebimentos({
        itens: [{ jobId: job.id, valor: leitura.valor.centavos }],
        data: leitura.data,
        forma: leitura.forma,
      })
      await depois()
      avisar(`Pagamento registrado${textoDoAviso(r.avisosCriados)}`)
      aoFechar()
    } catch (e) {
      setErros([e instanceof Error ? e.message : MENSAGEM_PADRAO])
      await depois()
    } finally {
      ocupado.current = false
      setGravando(false)
    }
  }

  return (
    <Janela aberta aoFechar={aoFechar} titulo="Registrar pagamento">
      {carregando ? (
        <p className="nota">Carregando…</p>
      ) : falhou ? (
        <p className="erro" role="alert">
          Não foi possível carregar as formas de pagamento.
        </p>
      ) : (
        <fieldset disabled={gravando} className="ficha-campos">
          <p className="nota">
            {job.rotulo} · {job.clienteNome}
          </p>
          <Campo rotulo={sugerido === saldo ? 'Saldo' : 'Saldo do job'}>{formatarDinheiro(saldo, 'BRL')}</Campo>
          <div className="grade-form">
            {campos}
            <CampoValor
              rotulo="Valor"
              centavos={valor.centavos}
              aoMudar={(centavos, valido) => setValor({ centavos, valido })}
            />
          </div>
          <Erros mensagens={erros} />
          <div className="ficha-acoes">
            <span className="espaco" />
            <Botao variante="primario" disabled={gravando} onClick={() => void registrar()}>
              Registrar pagamento
            </Botao>
          </div>
        </fieldset>
      )}
    </Janela>
  )
}

// ---------------------------------------------------------------------------
// Dar baixa (um grupo)

interface PropsDaBaixa {
  filtro: FiltroAReceber
  grupo: GrupoAReceber<JobDoGrupo<JobDaLista>>
  /** Nota ou fatura do grupo, escrita ("Nota 1234"); nulo = sem nota. */
  nota: string | null
  /** Os jobs do grupo como as listas os leem (para saber se há parcela vencida junto da que está a vencer). */
  jobs: JobDaLista[]
  aoFechar: () => void
}

/** "Dar baixa": o pagamento integral do que falta no grupo (P-14: numa nota de parcela, só o que falta dela). */
export function JanelaDarBaixa({ filtro, grupo, nota, jobs, aoFechar }: PropsDaBaixa) {
  const { avisar } = useAviso()
  const depois = useAposRegistrar()
  const { calendario } = useCalendario()
  const { data, forma, campos, carregando, falhou } = useDataEForma()
  const [erros, setErros] = useState<string[]>([])
  const [gravando, setGravando] = useState(false)
  const ocupado = useRef(false)
  const diaDeHoje: DataISO = hoje()

  const quitaOVencido = !!calendario && baixaQuitaPrimeiroOVencido(jobs, filtro, diaDeHoje, calendario)

  async function dar() {
    if (ocupado.current) return
    const baixa = baixaIntegral(
      grupo.jobs.map((j) => ({ id: j.id, saldo: j.saldo })),
      { data, forma, hoje: diaDeHoje },
    )
    if (!baixa.ok) return setErros(baixa.mensagens)
    setErros([])
    ocupado.current = true
    setGravando(true)
    try {
      const r = await registrarRecebimentos({
        itens: baixa.recebimentos.map((x) => ({ jobId: x.jobId, valor: x.valor.centavos })),
        data: baixa.recebimentos[0].data,
        forma: baixa.recebimentos[0].forma,
      })
      await depois()
      avisar(`Baixa registrada${textoDoAviso(r.avisosCriados)}`)
      aoFechar()
    } catch (e) {
      setErros([e instanceof Error ? e.message : MENSAGEM_PADRAO])
      await depois()
    } finally {
      ocupado.current = false
      setGravando(false)
    }
  }

  return (
    <Janela aberta aoFechar={aoFechar} titulo="Dar baixa">
      {carregando ? (
        <p className="nota">Carregando…</p>
      ) : falhou ? (
        <p className="erro" role="alert">
          Não foi possível carregar as formas de pagamento.
        </p>
      ) : (
        <fieldset disabled={gravando} className="ficha-campos">
          <p className="nota">
            {grupo.jobs[0].clienteNome}
            {nota ? ` · ${nota}` : ''}
          </p>
          <Campo rotulo={grupo.jobs.length === 1 ? 'Job' : 'Jobs'}>
            {grupo.jobs.map((j) => (
              <span key={j.id} className="linha-celula">
                {j.rotulo} · {formatarDinheiro(j.saldo.centavos, j.saldo.moeda)}
                {j.vencimento ? ` · vence ${formatarData(j.vencimento)}` : ''}
              </span>
            ))}
          </Campo>
          <p>
            <b>Será registrado o pagamento integral: {formatarDinheiro(grupo.saldoTotal, 'BRL')}</b>
          </p>
          {quitaOVencido && (
            <p className="aviso-texto">
              Este pagamento quita primeiro a parcela vencida do mesmo job; a parcela a vencer fica com o saldo.
            </p>
          )}
          <div className="grade-form">{campos}</div>
          <Erros mensagens={erros} />
          <div className="ficha-acoes">
            <span className="espaco" />
            <Botao variante="primario" disabled={gravando} onClick={() => void dar()}>
              Dar baixa
            </Botao>
          </div>
        </fieldset>
      )}
    </Janela>
  )
}

// ---------------------------------------------------------------------------
// Baixa sem nota (um job; só o financeiro)

/** "Baixa sem nota": o valor é o saldo inteiro; job já pago só recebe a marca (sem data nem forma). */
export function JanelaBaixaSemNota({ job, aoFechar }: { job: JobDaLista; aoFechar: () => void }) {
  const { avisar } = useAviso()
  const depois = useAposRegistrar()
  const saldo = saldoDoJob(job)
  const comPagamento = saldo > 0
  const { data, forma, campos, carregando, falhou } = useDataEForma()
  const [motivo, setMotivo] = useState('')
  const [erros, setErros] = useState<string[]>([])
  const [gravando, setGravando] = useState(false)
  const ocupado = useRef(false)

  async function confirmar() {
    if (ocupado.current) return
    const leitura = validarBaixaSemNota({ data, forma, motivo, saldo, hoje: hoje() })
    if (!leitura.ok) return setErros(leitura.mensagens)
    setErros([])
    ocupado.current = true
    setGravando(true)
    try {
      await darBaixaSemNota(job.id, leitura.dados)
      await depois()
      avisar('Baixa sem nota registrada')
      aoFechar()
    } catch (e) {
      setErros([e instanceof Error ? e.message : 'Não foi possível dar a baixa sem nota. Tente de novo.'])
      await depois()
    } finally {
      ocupado.current = false
      setGravando(false)
    }
  }

  return (
    <Janela aberta aoFechar={aoFechar} titulo={`Baixa sem nota · ${job.rotulo}`}>
      {comPagamento && carregando ? (
        <p className="nota">Carregando…</p>
      ) : comPagamento && falhou ? (
        <p className="erro" role="alert">
          Não foi possível carregar as formas de pagamento.
        </p>
      ) : (
        <fieldset disabled={gravando} className="ficha-campos">
          <p className="nota">{job.clienteNome}</p>
          {comPagamento ? (
            <>
              <Campo rotulo="Valor">{formatarDinheiro(saldo, 'BRL')}</Campo>
              <div className="grade-form">{campos}</div>
            </>
          ) : (
            <p>Já pago; o job fica marcado como pago sem nota.</p>
          )}
          <CampoAreaTexto
            rotulo="Observação"
            rows={2}
            maxLength={MOTIVO_DA_BAIXA_MAXIMO}
            value={motivo}
            onChange={(e) => setMotivo(e.target.value)}
          />
          <Erros mensagens={erros} />
          <div className="ficha-acoes">
            <span className="espaco" />
            <Botao variante="primario" disabled={gravando} onClick={() => void confirmar()}>
              Confirmar
            </Botao>
          </div>
        </fieldset>
      )}
    </Janela>
  )
}
