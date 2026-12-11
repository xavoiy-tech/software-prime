import { useMemo, useState } from 'react'
import { Link } from 'react-router'
import { JanelaDoJob } from '@/app/jobs/JanelaDoJob'
import { ResumoDoJob } from '@/app/jobs/ResumoDoJob'
import { JanelaOrcamento } from '@/app/orcamentos/JanelaOrcamento'
import { EmConstrucao } from '@/app/Shell'
import { Botao, Carregando } from '@/app/ui'
import { dataDeInstante } from '@/domain/diasUteis'
import { jobParaFila } from '@/domain/job/leitura'
import { jobDaLista } from '@/domain/job/lista'
import { jobDaListaSimples, jobSemEtapasParaFila } from '@/domain/job/listaSimples'
import { resumoDoOrcamento } from '@/domain/orcamento/resumo'
import {
  blocosDaVisaoGeral,
  type IndicadoresDaVisaoGeral,
  indicadoresDaVisaoGeral,
  juntarJobsDoPainel,
  textoDaSoma,
  textoDosJobsLiberados,
} from '@/domain/painel'
import { useAuth } from '@/lib/auth'
import { useClientes } from '@/lib/clientes'
import { usePessoas } from '@/lib/equipe'
import {
  useJobsParaIndicadores,
  useOrcamentosFeitosParaVisaoGeral,
  useReleituraDaVisaoGeral,
} from '@/lib/indicadoresOrcamentos'
import { useJobsDaLista, useJobsResumidos, useTiposDeEtapa } from '@/lib/jobs'
import { useCatalogoDeIdiomas } from '@/lib/listaOrcamentos'
import { type DetalheDoJob, ProximosPrazos } from './ProximosPrazos'
import { TrabalhoPorExecutor } from './TrabalhoPorExecutor'

type PerfilDaVisaoGeral = 'coordenacao' | 'comercial' | 'financeiro'

/**
 * Visão Geral (T-97, N-65): os quatro números do dia, os próximos prazos e, para a coordenação, o trabalho por
 * executor. Quem vê o quê e todas as contas vêm de src/domain/painel.ts. Só leitura; a permissão é a RLS.
 */
export function VisaoGeral() {
  const { pessoa } = useAuth()
  const perfil = pessoa?.perfil
  if (perfil !== 'coordenacao' && perfil !== 'comercial' && perfil !== 'financeiro')
    return <EmConstrucao titulo="Visão Geral" />
  return <Painel perfil={perfil} />
}

function Painel({ perfil }: { perfil: PerfilDaVisaoGeral }) {
  const blocos = blocosDaVisaoGeral(perfil)
  const { dia, reler } = useReleituraDaVisaoGeral()
  const feitos = useOrcamentosFeitosParaVisaoGeral()
  const jobsDoDia = useJobsParaIndicadores()
  // Só a coordenação lê etapas e executores (T-125); comercial e financeiro leem os jobs sem etapas.
  const comEtapas = blocos.etapasEExecutores
  const abertos = useJobsDaLista(false, comEtapas)
  const abertosSemEtapas = useJobsResumidos(false, !comEtapas)
  const tipos = useTiposDeEtapa()
  const pessoas = usePessoas()
  const clientes = useClientes()
  const idiomas = useCatalogoDeIdiomas()
  const [novo, setNovo] = useState(false)
  const [jobAberto, setJobAberto] = useState<string | null>(null)
  /** Job recém-criado aberto pelo "Alocar agora" (só a coordenação vê o botão). */
  const [jobParaAlocar, setJobParaAlocar] = useState<string | null>(null)

  const indicadores = useMemo(
    () =>
      feitos.data && jobsDoDia.data
        ? indicadoresDaVisaoGeral({ orcamentos: feitos.data, jobs: jobsDoDia.data, hoje: dia })
        : null,
    [feitos.data, jobsDoDia.data, dia],
  )

  const jobs = useMemo(() => {
    if (!jobsDoDia.data || !clientes.data || !idiomas.data) return null
    const cliente = new Map(clientes.data.map((c) => [c.id, c.nome]))
    const detalhes = new Map<string, DetalheDoJob>()
    if (!comEtapas) {
      // Comercial e financeiro: o job sem etapas dá a mesma situação (`situacaoSimplesDoJob`) e nenhum executor.
      if (!abertosSemEtapas.data) return null
      const filas = abertosSemEtapas.data.map((j) => {
        const fila = jobSemEtapasParaFila(j.semEtapas)
        const lista = jobDaListaSimples(
          {
            job: j.semEtapas,
            numero: j.numero,
            clienteNome: (j.clienteId && cliente.get(j.clienteId)) || '—',
            itens: j.itensDoOrcamento,
            prazoTipo: j.prazoTipo === 'data' ? null : j.prazoTipo,
            liberadoEm: j.job.liberado_em,
            paraLiberar: j.paraLiberar,
          },
          idiomas.data,
          dataDeInstante,
        )
        detalhes.set(fila.id, {
          servico: resumoDoOrcamento(j.itensDoOrcamento, false, idiomas.data).servico,
          numero: lista.numero,
          clienteNome: lista.clienteNome,
          prazoTipo: lista.prazoTipo,
          lista: null,
        })
        return fila
      })
      return { painel: juntarJobsDoPainel(jobsDoDia.data, filas), detalhes, pessoas: [] }
    }
    if (!abertos.data || !tipos.data || !pessoas.data) return null
    const tipoDoExecutor = new Map(
      pessoas.data.map((p) => [p.id, p.tipo === 'EXT' ? ('EXT' as const) : ('INT' as const)]),
    )
    const filas = abertos.data.map((j) => {
      const fila = jobParaFila({ ...j.leitura, tiposEtapa: tipos.data, tipoDoExecutor })
      const lista = jobDaLista(
        {
          job: fila,
          numero: j.numero,
          clienteNome: (j.clienteId && cliente.get(j.clienteId)) || '—',
          itens: j.itensDoOrcamento,
          prazoTipo: j.prazoTipo === 'data' ? null : j.prazoTipo,
          liberadoEm: j.job.liberado_em,
          paraLiberar: j.paraLiberar,
        },
        idiomas.data,
        dataDeInstante,
      )
      detalhes.set(fila.id, {
        servico: resumoDoOrcamento(j.itensDoOrcamento, false, idiomas.data).servico,
        numero: lista.numero,
        clienteNome: lista.clienteNome,
        prazoTipo: lista.prazoTipo,
        lista,
      })
      return fila
    })
    return { painel: juntarJobsDoPainel(jobsDoDia.data, filas), detalhes, pessoas: pessoas.data }
  }, [
    comEtapas,
    abertos.data,
    abertosSemEtapas.data,
    jobsDoDia.data,
    tipos.data,
    pessoas.data,
    clientes.data,
    idiomas.data,
  ])

  const falhaNosNumeros = [feitos, jobsDoDia].some((c) => c.isError)
  // Etapas e nomes de executor só importam à coordenação: uma falha neles não pesa para comercial e financeiro.
  const consultasDosJobs = [
    abertos,
    abertosSemEtapas,
    jobsDoDia,
    clientes,
    idiomas,
    ...(comEtapas ? [tipos, pessoas] : []),
  ]
  const falhaNosJobs = consultasDosJobs.some((c) => c.isError)

  return (
    <>
      <div className="cabecalho-tela">
        <h1>Visão Geral</h1>
        {blocos.novoOrcamento && (
          <Botao variante="primario" onClick={() => setNovo(true)}>
            + Novo orçamento
          </Botao>
        )}
      </div>

      {falhaNosNumeros && (
        <p className="erro" role="alert">
          {indicadores
            ? 'Não foi possível atualizar os números do dia.'
            : 'Não foi possível carregar os números do dia.'}
        </p>
      )}
      {/* Um "Carregando…" só: enquanto os jobs também não chegaram, vale o de baixo. */}
      {indicadores ? (
        <Numeros indicadores={indicadores} />
      ) : (
        !falhaNosNumeros && (jobs || falhaNosJobs) && <Carregando />
      )}

      {falhaNosJobs && (
        <p className="erro" role="alert">
          {jobs ? 'Não foi possível atualizar os jobs.' : 'Não foi possível carregar os jobs.'}
        </p>
      )}
      {jobs ? (
        <div className="painel-blocos">
          <ProximosPrazos
            jobs={jobs.painel}
            detalhes={jobs.detalhes}
            pessoas={jobs.pessoas}
            comEtapas={blocos.etapasEExecutores}
            hoje={dia}
            aoAbrir={setJobAberto}
          />
          {blocos.trabalhoPorExecutor && <TrabalhoPorExecutor jobs={jobs.painel} pessoas={jobs.pessoas} hoje={dia} />}
        </div>
      ) : (
        !falhaNosJobs && <Carregando />
      )}

      {blocos.novoOrcamento && (
        <JanelaOrcamento
          orcamentoId={null}
          aberta={novo}
          aoFechar={() => {
            setNovo(false)
            reler()
          }}
          aoAlocarAgora={(jobId) => {
            setNovo(false)
            setJobParaAlocar(jobId)
          }}
        />
      )}
      {jobAberto &&
        (blocos.etapasEExecutores ? (
          <JanelaDoJob
            jobId={jobAberto}
            aoFechar={() => {
              setJobAberto(null)
              reler()
            }}
          />
        ) : (
          <ResumoDoJob
            jobId={jobAberto}
            aoFechar={() => {
              setJobAberto(null)
              reler()
            }}
          />
        ))}
      {jobParaAlocar && (
        <JanelaDoJob
          jobId={jobParaAlocar}
          aoFechar={() => {
            setJobParaAlocar(null)
            reler()
          }}
        />
      )}
    </>
  )
}

function Indicador({ titulo, valor, nota, para }: { titulo: string; valor: number; nota: string; para: string }) {
  return (
    <Link className="indicador" to={para}>
      <span className="indicador-titulo">{titulo}</span>
      <b className="indicador-valor">{valor}</b>
      <small className="indicador-nota">{nota}</small>
    </Link>
  )
}

function Numeros({ indicadores }: { indicadores: IndicadoresDaVisaoGeral }) {
  const { orcamentosFeitos, jobsAprovados, jobsLiberados, jobsEmAndamento } = indicadores
  return (
    <section className="indicadores" aria-label="Indicadores do dia">
      <Indicador
        titulo="Orçamentos feitos hoje"
        valor={orcamentosFeitos.quantidade}
        nota={textoDaSoma(orcamentosFeitos.quantidade, orcamentosFeitos.total)}
        para="/orcamentos"
      />
      <Indicador
        titulo="Jobs aprovados hoje"
        valor={jobsAprovados.quantidade}
        nota={textoDaSoma(jobsAprovados.quantidade, jobsAprovados.total)}
        para="/jobs"
      />
      <Indicador
        titulo="Jobs liberados hoje"
        valor={jobsLiberados.quantidade}
        nota={textoDosJobsLiberados(jobsLiberados.numeros, jobsLiberados.temMais)}
        para="/jobs"
      />
      <Indicador
        titulo="Jobs em andamento"
        valor={jobsEmAndamento.quantidade}
        nota={`${jobsEmAndamento.emStandBy} em stand by`}
        para="/jobs"
      />
    </section>
  )
}
