import { type ReactNode, useMemo, useState } from 'react'
import { Botao, CaixaMarcar, Carregando, type Coluna, Etiqueta, FalhaAoCarregar, Prazo, Tabela } from '@/app/ui'
import { baixaSemNotaCabe, podeDarBaixaSemNota, ROTULO_PAGO_SEM_NOTA, soPagosSemNota } from '@/domain/baixaSemNota'
import { TOM_FINANCEIRO } from '@/domain/cores'
import { avisoPagoAMais, saldoDoJob } from '@/domain/financeiro'
import { type GrupoAReceber, rotuloDocumento } from '@/domain/financeiro-nota'
import { formatarData, formatarDinheiro } from '@/domain/formato'
import {
  FILTROS_DO_RECEBER,
  type FiltroAReceber,
  type FiltroDoReceber,
  filtrarFinanceiroCliente,
  gruposDoReceber,
  indicadoresDoReceber,
  type JobDoGrupo,
  podeRegistrarRecebimento,
  textoDaParcelaDaLinha,
} from '@/domain/recebimentos'
import { useAuth } from '@/lib/auth'
import { useClientes } from '@/lib/clientes'
import { useJobsADevolver } from '@/lib/financeiro'
import { JanelaFinanceiroDoJob } from './JanelaFinanceiroDoJob'
import { JanelaBaixaSemNota, JanelaDarBaixa, JanelaRegistrarPagamento } from './JanelasDoRecebimento'
import { ListaADevolver } from './ListaADevolver'
import { FRASE_A_FATURAR, ListasAFaturar } from './ListasAFaturar'
import { aFaturarDosJobs } from './useAFaturar'
import { type JobDaLista, useJobsDoReceber } from './useJobsDoReceber'

/** O quinto botão depois dos cinco filtros do domínio: o cancelado que já recebeu (T-77 C2). */
type FiltroDaTela = FiltroDoReceber | 'a-devolver'

const FRASE_DOS_ANTECIPADOS = 'Clientes com pagamento antecipado: o ideal é iniciar a produção só depois do pagamento.'

const VAZIO = {
  antecipados: 'Nenhum pagamento antecipado pendente.',
  'a-receber': 'Nada a receber no momento.',
  vencidos: 'Nenhum pagamento vencido.',
  pagos: 'Nenhum job quitado ainda.',
} as const

type GrupoDaLista = GrupoAReceber<JobDoGrupo<JobDaLista>>

function Indicador({ titulo, valor, destaque }: { titulo: string; valor: string; destaque?: boolean }) {
  return (
    <div className={destaque ? 'indicador alerta' : 'indicador'}>
      <span className="indicador-titulo">{titulo}</span>
      <b className="indicador-valor">{valor}</b>
    </div>
  )
}

/**
 * Financeiro › Clientes (a receber) (T-87 R2): quatro indicadores, cinco filtros e a lista de cada um. Cada lista vem
 * pronta de `recebimentos.ts`; aqui só se desenha e se abrem as janelas. Os indicadores são independentes: nenhuma
 * soma entre eles (um adiantado pago em parte conta em "Antecipado pendente" pelo saldo e em "A faturar" pelo valor).
 */
export function ClientesAReceber() {
  const { pessoa } = useAuth()
  const pode = podeRegistrarRecebimento(pessoa?.perfil)
  const podeSemNota = podeDarBaixaSemNota(pessoa?.perfil)
  const { dados, carregando, erro } = useJobsDoReceber()
  const aDevolver = useJobsADevolver()
  const clientes = useClientes()
  const [filtro, setFiltro] = useState<FiltroDaTela>('antecipados')
  const [registrando, setRegistrando] = useState<{ jobId: string; valorSugerido?: number } | null>(null)
  const [baixando, setBaixando] = useState<{ filtro: FiltroAReceber; chave: string } | null>(null)
  /** Job na janela "Baixa sem nota" (T-168). */
  const [semNotaDe, setSemNotaDe] = useState<string | null>(null)
  const [soSemNota, setSoSemNota] = useState(false)
  /** Job aberto na janela "Financeiro do job" (pagamentos, nota, valores e custos; T-88 C). */
  const [financeiroDe, setFinanceiroDe] = useState<string | null>(null)

  const indicadores = useMemo(
    () => (dados ? indicadoresDoReceber(dados.jobs, dados.hoje, dados.calendario) : null),
    [dados],
  )
  const porId = useMemo(() => new Map((dados?.jobs ?? []).map((j) => [j.id, j])), [dados])
  /** Nota ou fatura pelo código, de todos os jobs lidos. */
  const notaPorId = useMemo(() => {
    const mapa = new Map<string, { numero: string; emissao: string; tipo: 'nf' | 'invoice' }>()
    for (const l of dados?.leitura.values() ?? []) for (const n of l.notas) mapa.set(n.id, n)
    return mapa
  }, [dados])

  if (erro && !dados) return <FalhaAoCarregar mensagem="Não foi possível carregar o financeiro dos clientes." />
  if (carregando || !dados || !indicadores) return <Carregando />

  const { hoje, calendario } = dados
  const aberto = (id: string | null) => (id ? (porId.get(id) ?? null) : null)
  const daBaixa = baixando
    ? ((): { grupo: GrupoDaLista; filtro: FiltroAReceber } | null => {
        const grupo = gruposDoReceber(dados.jobs, baixando.filtro, hoje, calendario).find(
          (g) => chaveDoGrupo(g) === baixando.chave,
        )
        return grupo ? { grupo, filtro: baixando.filtro } : null
      })()
    : null

  /** O botão "Baixa sem nota" do job: só o financeiro, e só onde a baixa cabe (T-168). */
  const botaoSemNota = (id: string): ReactNode => {
    const job = porId.get(id)
    if (!podeSemNota || !job || !baixaSemNotaCabe(job).ok) return null
    return (
      <Botao tamanho="linha" onClick={() => setSemNotaDe(id)}>
        Baixa sem nota
      </Botao>
    )
  }

  const colunasDosJobs = (): Coluna<JobDaLista>[] => [
    { id: 'job', titulo: 'Job', celula: (j) => <b>{j.rotulo}</b> },
    { id: 'cliente', titulo: 'Cliente', celula: (j) => j.clienteNome },
    { id: 'saldo', titulo: 'Saldo', numerica: true, celula: (j) => formatarDinheiro(saldoDoJob(j), 'BRL') },
    ...(pode || podeSemNota
      ? [
          {
            id: 'acao',
            titulo: '',
            celula: (j: JobDaLista) => (
              <span className="acoes-linha">
                {pode && (
                  <Botao tamanho="linha" variante="primario" onClick={() => setRegistrando({ jobId: j.id })}>
                    Registrar pagamento
                  </Botao>
                )}
                {botaoSemNota(j.id)}
              </span>
            ),
          },
        ]
      : []),
  ]

  const colunasPagos: Coluna<JobDaLista>[] = [
    { id: 'job', titulo: 'Job', celula: (j) => <b>{j.rotulo}</b> },
    { id: 'cliente', titulo: 'Cliente', celula: (j) => j.clienteNome },
    {
      id: 'nota',
      titulo: 'Nota/fatura',
      celula: (j) =>
        j.baixaSemNota ? (
          <Etiqueta tom={TOM_FINANCEIRO.Pago}>{ROTULO_PAGO_SEM_NOTA}</Etiqueta>
        ) : (
          (dados.leitura.get(j.id)?.nota?.numero ?? '—')
        ),
    },
    { id: 'pago', titulo: 'Pago em', celula: (j) => formatarData(j.ultimoRecebimentoEm) },
    {
      id: 'valor',
      titulo: 'Valor',
      numerica: true,
      celula: (j) => {
        const aviso = j.ativo ? avisoPagoAMais(j) : null
        return (
          <>
            {formatarDinheiro(j.total.centavos, 'BRL')}
            {aviso && <span className="nota-celula linha-celula">{aviso}</span>}
          </>
        )
      },
    },
  ]

  const colunasDosGrupos = (f: FiltroAReceber): Coluna<GrupoDaLista>[] => [
    { id: 'cliente', titulo: 'Cliente', celula: (g) => g.jobs[0].clienteNome },
    {
      id: 'nota',
      titulo: 'Nota/fatura',
      celula: (g) => {
        const nota = g.notaId ? notaPorId.get(g.notaId) : undefined
        if (nota)
          return (
            <>
              <b>{nota.numero}</b>
              <span className="nota-celula linha-celula">emitida {formatarData(nota.emissao)}</span>
            </>
          )
        return (
          <span className="nota-celula">
            {rotuloDocumento(g.jobs[0].documentoFiscal, null) === 'invoice' ? 'sem invoice' : 'sem nota fiscal'}
          </span>
        )
      },
    },
    {
      id: 'jobs',
      titulo: 'Jobs',
      celula: (g) =>
        g.jobs.map((j) => {
          const parcela = textoDaParcelaDaLinha(
            porId.get(j.id) ?? j,
            { filtro: f, parcelaNumero: j.parcelaNumero },
            hoje,
            calendario,
          )
          // Nota com vários jobs: a linha não diz de qual job é o pagamento, então cada job abre os seus.
          return (
            <span key={j.id} className="linha-celula">
              {g.jobs.length > 1 ? (
                <Botao tamanho="linha" variante="neutro" onClick={() => setFinanceiroDe(j.id)}>
                  {j.rotulo}
                </Botao>
              ) : (
                j.rotulo
              )}
              {parcela && <span className="nota-celula"> · {parcela}</span>}
            </span>
          )
        }),
    },
    { id: 'vencimento', titulo: 'Vencimento', celula: (g) => <Prazo data={g.vencimento} hoje={hoje} /> },
    { id: 'saldo', titulo: 'Saldo', numerica: true, celula: (g) => formatarDinheiro(g.saldoTotal, 'BRL') },
    ...(pode
      ? [
          {
            id: 'acao',
            titulo: '',
            celula: (g: GrupoDaLista) => (
              <span className="acoes-linha">
                {/* Pagamento parcial só quando a linha é de um job; nota com vários jobs: "Dar baixa" (T-88 C tem o resto). */}
                {g.jobs.length === 1 && (
                  <Botao
                    tamanho="linha"
                    onClick={() => setRegistrando({ jobId: g.jobs[0].id, valorSugerido: g.saldoTotal })}
                  >
                    Registrar pagamento
                  </Botao>
                )}
                <Botao
                  tamanho="linha"
                  variante="primario"
                  onClick={() => setBaixando({ filtro: f, chave: chaveDoGrupo(g) })}
                >
                  Dar baixa
                </Botao>
              </span>
            ),
          },
        ]
      : []),
  ]

  const nomeDoCliente = (id: string | null) => clientes.data?.find((c) => c.id === id)?.nome ?? ''

  function lista(): ReactNode {
    if (!dados) return null
    switch (filtro) {
      case 'a-devolver':
        return aDevolver.data ? (
          <ListaADevolver
            jobs={aDevolver.data.jobs}
            comErro={aDevolver.data.comErro}
            nomeDoCliente={nomeDoCliente}
            aoAbrirJob={setFinanceiroDe}
          />
        ) : aDevolver.isError ? (
          <FalhaAoCarregar mensagem="Não foi possível carregar os jobs a devolver." />
        ) : (
          <Carregando />
        )
      case 'antecipados':
        return (
          <>
            <p className="nota">{FRASE_DOS_ANTECIPADOS}</p>
            <section className="card bloco">
              <Tabela
                colunas={colunasDosJobs()}
                linhas={filtrarFinanceiroCliente(dados.jobs, 'antecipados', hoje, calendario)}
                chave={(j) => j.id}
                aoClicarLinha={(j) => setFinanceiroDe(j.id)}
                vazio={VAZIO.antecipados}
              />
            </section>
          </>
        )
      case 'a-faturar':
        return (
          <>
            <p className="nota">{FRASE_A_FATURAR}</p>
            <ListasAFaturar
              dados={{ ...aFaturarDosJobs(dados), comErro: 0 }}
              aoAbrirJob={setFinanceiroDe}
              acaoDoJob={botaoSemNota}
            />
          </>
        )
      case 'a-receber':
      case 'vencidos':
        return (
          <section className="card bloco">
            <Tabela
              colunas={colunasDosGrupos(filtro)}
              linhas={gruposDoReceber(dados.jobs, filtro, hoje, calendario)}
              chave={chaveDoGrupo}
              aoClicarLinha={(g) => {
                if (g.jobs.length === 1) setFinanceiroDe(g.jobs[0].id)
              }}
              vazio={VAZIO[filtro]}
            />
          </section>
        )
      case 'pagos': {
        const pagos = filtrarFinanceiroCliente(dados.jobs, 'pagos', hoje, calendario)
        return (
          <>
            <div className="filtros">
              <CaixaMarcar
                rotulo="Só pagos sem nota"
                checked={soSemNota}
                onChange={(e) => setSoSemNota(e.target.checked)}
              />
            </div>
            <section className="card bloco">
              <Tabela
                colunas={colunasPagos}
                linhas={soSemNota ? soPagosSemNota(pagos) : pagos}
                chave={(j) => j.id}
                aoClicarLinha={(j) => setFinanceiroDe(j.id)}
                vazio={soSemNota ? 'Nenhum job pago sem nota.' : VAZIO.pagos}
              />
            </section>
          </>
        )
      }
    }
  }

  const jobParaRegistrar = aberto(registrando?.jobId ?? null)
  const jobSemNota = aberto(semNotaDe)
  return (
    <>
      <section className="indicadores" aria-label="Indicadores do financeiro dos clientes">
        <Indicador titulo="Antecipado pendente" valor={formatarDinheiro(indicadores.antecipadoPendente, 'BRL')} />
        <Indicador titulo="A faturar" valor={formatarDinheiro(indicadores.aFaturar, 'BRL')} />
        <Indicador titulo="A receber" valor={formatarDinheiro(indicadores.aReceber, 'BRL')} />
        <Indicador
          titulo="Vencido"
          valor={formatarDinheiro(indicadores.vencido, 'BRL')}
          destaque={indicadores.haVencido}
        />
        {(aDevolver.data || aDevolver.isError) && (
          <Indicador
            titulo="A devolver"
            valor={aDevolver.data ? formatarDinheiro(aDevolver.data.total, 'BRL') : '—'}
            destaque={(aDevolver.data?.total ?? 0) > 0}
          />
        )}
      </section>
      {aDevolver.isError && !aDevolver.data && (
        <p className="erro" role="alert">
          Não foi possível carregar o valor a devolver.
        </p>
      )}

      {dados.comErro.length > 0 && (
        <section className="card bloco" role="alert">
          <h2>Jobs com problema nos dados (fora das listas e dos totais)</h2>
          <Tabela
            colunas={[
              { id: 'job', titulo: 'Job', celula: (j) => <b>{j.rotulo}</b> },
              { id: 'cliente', titulo: 'Cliente', celula: (j) => j.clienteNome },
              { id: 'erro', titulo: 'Problema', celula: (j) => <span className="erro">{j.erro}</span> },
            ]}
            linhas={dados.comErro}
            chave={(j) => j.id}
            vazio=""
          />
        </section>
      )}

      <div className="filtros">
        <fieldset className="filtros-etiquetas">
          <legend className="so-leitor">Mostrar</legend>
          {FILTROS_DO_RECEBER.map((f) => (
            <Botao
              key={f.codigo}
              tamanho="pequeno"
              variante={filtro === f.codigo ? 'primario' : 'neutro'}
              aria-pressed={filtro === f.codigo}
              onClick={() => setFiltro(f.codigo)}
            >
              {f.rotulo}
            </Botao>
          ))}
          <Botao
            tamanho="pequeno"
            variante={filtro === 'a-devolver' ? 'primario' : 'neutro'}
            aria-pressed={filtro === 'a-devolver'}
            onClick={() => setFiltro('a-devolver')}
          >
            A devolver
          </Botao>
        </fieldset>
      </div>

      {lista()}

      {jobParaRegistrar && (
        <JanelaRegistrarPagamento
          job={jobParaRegistrar}
          valorSugerido={registrando?.valorSugerido}
          aoFechar={() => setRegistrando(null)}
        />
      )}
      {jobSemNota && <JanelaBaixaSemNota job={jobSemNota} aoFechar={() => setSemNotaDe(null)} />}
      {daBaixa && (
        <JanelaDarBaixa
          filtro={daBaixa.filtro}
          grupo={daBaixa.grupo}
          nota={textoDaNota(daBaixa.grupo, notaPorId)}
          jobs={daBaixa.grupo.jobs.map((j) => porId.get(j.id) ?? j)}
          aoFechar={() => setBaixando(null)}
        />
      )}
      {financeiroDe && <JanelaFinanceiroDoJob jobId={financeiroDe} aoFechar={() => setFinanceiroDe(null)} />}
    </>
  )
}

/** Cliente + nota (ou, sem nota, o job): a mesma chave que agrupa as linhas. */
function chaveDoGrupo(g: GrupoDaLista): string {
  return `${g.clienteId}|${g.notaId ?? g.jobs[0].id}`
}

function textoDaNota(
  g: GrupoDaLista,
  notas: ReadonlyMap<string, { numero: string; tipo: 'nf' | 'invoice' }>,
): string | null {
  const nota = g.notaId ? notas.get(g.notaId) : undefined
  if (!nota) return null
  return `${nota.tipo === 'invoice' ? 'Invoice' : 'Nota'} ${nota.numero}`
}
