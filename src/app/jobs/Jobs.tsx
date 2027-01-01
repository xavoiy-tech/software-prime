import { useMemo, useState } from 'react'
import { Navigate } from 'react-router'
import { falhouAoCarregar } from '@/app/orcamentos/formulario/carregamento'
import {
  Botao,
  CampoSelecao,
  CampoTexto,
  Carregando,
  type Coluna,
  Etiqueta,
  EtiquetaEtapa,
  FalhaAoCarregar,
  Prazo,
  Tabela,
} from '@/app/ui'
import { dataDeInstante, hoje } from '@/domain/diasUteis'
import { formatarDataCurta } from '@/domain/formato'
import { jobParaFila } from '@/domain/job/leitura'
import { acoesDaLiberacao } from '@/domain/job/liberacao'
import {
  FILTROS_DE_JOBS,
  type FiltroDeJobs,
  type JobDaLista,
  jobDaLista,
  type LinhaDeJob,
  listarJobs,
  ORDENS_DE_JOBS,
  type OrdemDeJobs,
} from '@/domain/job/lista'
import { dicaDoStandBy } from '@/domain/job/standby'
import type { CelulaDoTj } from '@/domain/job/tj'
import { avisosPorJob } from '@/domain/job/valorNovoDoFornecedor'
import { useAuth } from '@/lib/auth'
import { useClientes } from '@/lib/clientes'
import { usePessoas } from '@/lib/equipe'
import { useJobsDaLista, useTiposDeEtapa } from '@/lib/jobs'
import { useCatalogoDeIdiomas } from '@/lib/listaOrcamentos'
import { useJobsComMudancaAguardando, useValoresAConfirmar } from '@/lib/mudancaDoJob'
import { useCatalogoDoTj } from '@/lib/tj'
import { EtiquetaSemCobranca } from './EtiquetaSemCobranca'
import { JanelaDoJob } from './JanelaDoJob'
import { JobsSimples } from './JobsSimples'
import { useLiberacao } from './useLiberacao'

interface LinhaDaTabela {
  job: JobDaLista
  linha: LinhaDeJob
}

/**
 * Aba Jobs (T-68, N-36): lista dos jobs, uma linha por item. Coordenação vê processos e executores; comercial e
 * financeiro veem o status simplificado (docs/03), lido sem etapas (T-125, `JobsSimples`). O executor não lê jobs (RLS) e
 * volta ao início. Sem valores. Clicar na linha abre, para a coordenação, a janela do job para alocar (T-70); para os
 * demais, o resumo só de leitura (T-69).
 */
export function Jobs() {
  const { pessoa } = useAuth()
  const perfil = pessoa?.perfil
  if (pessoa && perfil !== 'coordenacao' && perfil !== 'comercial' && perfil !== 'financeiro')
    return <Navigate to="/" replace />
  if (!pessoa) return <Carregando />
  return perfil === 'coordenacao' ? <JobsDaCoordenacao /> : <JobsSimples />
}

/** A lista completa, com etapas e executores: só da coordenação. */
function JobsDaCoordenacao() {
  const { pessoa } = useAuth()
  const liberacao = useLiberacao()
  const tipos = useTiposDeEtapa()
  const clientes = useClientes()
  const pessoas = usePessoas()
  const idiomas = useCatalogoDeIdiomas()
  const idiomasDoTj = useCatalogoDoTj()
  const [filtro, setFiltro] = useState<FiltroDeJobs>('andamento')
  const [busca, setBusca] = useState('')
  const [ordem, setOrdem] = useState<OrdemDeJobs | null>(null)
  const [aberto, setAberto] = useState<string | null>(null)
  const abertos = useJobsDaLista(false)
  // Marca "aguardando cliente" (T-162 C2): falha na leitura só tira a marca.
  const comMudanca = useJobsComMudancaAguardando().data
  const aConfirmar = avisosPorJob(useValoresAConfirmar().data ?? [])
  // O histórico de liberados só é buscado em "Liberados" e "Todos".
  const liberados = useJobsDaLista(true, filtro === 'liberados' || filtro === 'todos')
  const jobs = useMemo(
    () => (abertos.data ? [...abertos.data, ...(liberados.data ?? [])] : undefined),
    [abertos.data, liberados.data],
  )
  const carregandoLiberados = liberados.isEnabled === false ? false : liberados.isPending

  const diaDeHoje = hoje()

  const todos = useMemo(() => {
    if (!jobs || !tipos.data || !pessoas.data || !idiomas.data || !clientes.data || !idiomasDoTj.data) return null
    const cliente = new Map(clientes.data.map((c) => [c.id, c.nome]))
    const catalogo = idiomas.data
    const tipoDoExecutor = new Map(
      pessoas.data.map((p) => [p.id, p.tipo === 'EXT' ? ('EXT' as const) : ('INT' as const)]),
    )
    const resultado: JobDaLista[] = []
    for (const j of jobs) {
      const clienteNome = (j.clienteId && cliente.get(j.clienteId)) || '—'
      const fila = jobParaFila({ ...j.leitura, tiposEtapa: tipos.data, tipoDoExecutor })
      resultado.push(
        jobDaLista(
          {
            job: fila,
            numero: j.numero,
            clienteNome,
            itens: j.itensDoOrcamento,
            prazoTipo: j.prazoTipo === 'data' ? null : j.prazoTipo,
            liberadoEm: j.job.liberado_em,
            paraLiberar: j.paraLiberar,
            tj: { itens: j.itensParaTj, registros: j.tjs, idiomas: idiomasDoTj.data },
          },
          catalogo,
          dataDeInstante,
        ),
      )
    }
    return resultado
  }, [jobs, tipos.data, pessoas.data, idiomas.data, clientes.data, idiomasDoTj.data])

  const consultas = [abertos, liberados, tipos, pessoas, idiomas, clientes, idiomasDoTj]
  // Só a falta do dado tira a tela (e a janela do job junto); releitura que falha vira aviso (T-130).
  if (falhouAoCarregar(consultas)) return <FalhaAoCarregar mensagem="Não foi possível carregar os jobs." />
  if (!todos || !pessoas.data) return <Carregando />

  const nomeDe = new Map(pessoas.data.map((p) => [p.id, p.nome]))
  const standByDesde = new Map((jobs ?? []).map((j) => [j.job.id, j.standByDesde]))
  /** Trabalhos sem cobrança (T-120): levam a marca ao lado do número, que repete o do job original. */
  const ligados = new Set((jobs ?? []).filter((j) => j.jobOriginalId !== null).map((j) => j.job.id))
  const filtros = FILTROS_DE_JOBS
  const naLista = listarJobs(todos, filtro, busca, ordem)
  const linhas: LinhaDaTabela[] = naLista.flatMap((job) => job.linhas.map((linha) => ({ job, linha })))
  const emLiberados = filtro === 'liberados'
  /** "Disponível para liberar" / "Realizado": só a coordenação, só no job que pode ser marcado. */
  const botaoDe = (job: JobDaLista): BotaoPronto | null => {
    const rotulo = acoesDaLiberacao({ perfil: 'coordenacao', pessoaId: pessoa?.id ?? null, job: job.liberacao }).marcar
    return rotulo
      ? { rotulo, gravando: liberacao.gravando, aoClicar: () => void liberacao.marcarDisponivel(job.id, rotulo) }
      : null
  }

  const colunas: Coluna<LinhaDaTabela>[] = [
    {
      id: 'job',
      titulo: 'Job',
      celula: ({ job, linha }) =>
        linha.primeira ? (
          <>
            <b>{job.numero}</b>
            {ligados.has(job.id) && <EtiquetaSemCobranca numero={job.numero} />}
            {comMudanca?.has(job.id) && <span className="nota-celula linha-celula">aguardando cliente</span>}
            {aConfirmar.has(job.id) && <span className="nota-celula linha-celula">{aConfirmar.get(job.id)}</span>}
          </>
        ) : null,
    },
    {
      id: 'cliente',
      titulo: 'Cliente',
      celula: ({ job, linha }) => (linha.primeira ? job.clienteNome : null),
    },
    { id: 'servico', titulo: 'Serviço', celula: ({ linha }) => linha.servico || '—' },
    {
      id: 'idiomas',
      titulo: 'Idiomas · palavras',
      celula: ({ linha }) => (
        <>
          {linha.idiomas || '—'}
          {linha.palavras !== null && linha.palavras > 0 && (
            <span className="nota-celula"> · {linha.palavras.toLocaleString('pt-BR')}</span>
          )}
        </>
      ),
    },
    {
      id: 'tj',
      titulo: 'TJ',
      celula: ({ linha }) => <CelulaDoTjNaLista tj={linha.tj} />,
    },
    {
      id: 'processos',
      titulo: 'Processos',
      celula: ({ job, linha }) => (
        <>
          <span className="processos">
            {linha.etapas.map((e) => (
              <span key={e.id} className={`proc ${e.estado}`}>
                <EtiquetaEtapa
                  sigla={e.sigla}
                  title={e.estado === 'concluida' ? 'Concluída' : e.estado === 'atual' ? 'Etapa atual' : 'Aguardando'}
                />
              </span>
            ))}
          </span>
          {linha.primeira && job.status.tipo === 'stand_by' && (
            <span className="linha-celula">
              <Etiqueta tom="mudo" title={dicaDoStandBy(job.motivoStandBy, standByDesde.get(job.id) ?? null)}>
                Stand by
              </Etiqueta>
            </span>
          )}
          {linha.primeira && job.status.tipo === 'cancelado' && (
            <span className="linha-celula">
              <Etiqueta tom="mudo">Cancelado</Etiqueta>
            </span>
          )}
        </>
      ),
    },
    {
      id: 'executor',
      titulo: emLiberados ? 'Liberado' : 'Executor · prazo exec.',
      celula: ({ job, linha }) => (
        <>
          {celulaDoExecutor(job, linha, nomeDe, botaoDe(job))}
          {job.status.tipo !== 'liberado' && linha.prazoDaEtapa && (
            <>
              {' · '}
              <Prazo
                data={linha.prazoDaEtapa.data}
                hora={linha.prazoDaEtapa.hora}
                standBy={job.emStandBy}
                hoje={diaDeHoje}
              />
            </>
          )}
        </>
      ),
    },
    {
      id: 'entrega',
      titulo: 'Prazo de entrega',
      celula: ({ job, linha }) =>
        linha.primeira ? (
          <Prazo
            data={job.prazo}
            hora={job.prazoHora}
            tipo={job.prazoTipo ?? undefined}
            concluido={job.status.tipo === 'liberado' || job.status.tipo === 'cancelado'}
            standBy={job.emStandBy}
            motivoStandBy={job.motivoStandBy ?? undefined}
            hoje={diaDeHoje}
          />
        ) : null,
    },
  ]

  return (
    <>
      <div className="cabecalho-tela">
        <h1>Jobs</h1>
      </div>

      {consultas.some((c) => c.isError) && (
        <p className="erro" role="alert">
          Não foi possível atualizar os jobs.
        </p>
      )}
      {liberacao.erro && (
        <p className="erro" role="alert">
          {liberacao.erro}
        </p>
      )}

      <div className="filtros">
        <fieldset className="filtros-etiquetas">
          <legend className="so-leitor">Mostrar</legend>
          {filtros.map((f) => (
            <Botao
              key={f.filtro}
              tamanho="pequeno"
              variante={filtro === f.filtro ? 'primario' : 'neutro'}
              aria-pressed={filtro === f.filtro}
              onClick={() => setFiltro(f.filtro)}
            >
              {f.rotulo}
            </Botao>
          ))}
        </fieldset>
        <CampoTexto rotulo="Buscar job ou cliente" value={busca} onChange={(e) => setBusca(e.target.value)} />
        <CampoSelecao
          rotulo="Ordenar por"
          value={ordem ?? 'prazo'}
          onChange={(e) => setOrdem(e.target.value as OrdemDeJobs)}
          opcoes={ORDENS_DE_JOBS.map((o) => ({ valor: o.ordem, rotulo: o.rotulo }))}
        />
      </div>

      <section className="card bloco">
        <Tabela
          colunas={colunas}
          linhas={linhas}
          chave={(l) => l.linha.chave}
          aoClicarLinha={(l) => setAberto(l.job.id)}
          vazio={
            carregandoLiberados
              ? 'Carregando os jobs liberados...'
              : 'Nenhum job neste filtro. Os jobs aparecem aqui quando um orçamento é aprovado.'
          }
        />
      </section>
      {aberto && <JanelaDoJob jobId={aberto} aoFechar={() => setAberto(null)} />}
    </>
  )
}

/** R10: o texto do TJ; "pendente" em destaque quando falta e já é hora; "na assinatura" quando ainda não é; "—" sem TJ. */
function CelulaDoTjNaLista({ tj }: { tj: CelulaDoTj }) {
  if (!tj.exige) return '—'
  return (
    <>
      {tj.numeros}
      {tj.falta && tj.numeros && ' | '}
      {tj.falta === 'pendente' && <b className="exec-alocar">pendente</b>}
      {tj.falta === 'na_assinatura' && <span className="nota-celula">na assinatura</span>}
    </>
  )
}

interface BotaoPronto {
  rotulo: 'Disponível para liberar' | 'Realizado'
  gravando: boolean
  aoClicar: () => void
}

/**
 * Coluna do executor (docs/05): quem está com a etapa atual, "alocar", o botão "Disponível para liberar" (ou "Realizado"),
 * a etiqueta "Disponível para liberar" depois do clique, ou "liberado em DD/MM".
 */
function celulaDoExecutor(
  job: JobDaLista,
  linha: LinhaDeJob,
  nomeDe: ReadonlyMap<string, string>,
  botao: BotaoPronto | null,
) {
  if (job.status.tipo === 'liberado') {
    return <b className="exec-ok">{job.liberadoEm ? `liberado em ${formatarDataCurta(job.liberadoEm)}` : 'liberado'}</b>
  }
  if (job.status.tipo === 'cancelado') return <span className="nota-celula">cancelado</span>
  // Depois do clique da coordenação (tudo concluído e marcado): só na primeira linha do job.
  if (job.liberacao.prontoMarcado && job.liberacao.todasConcluidas) {
    return linha.primeira ? (
      <>
        <Etiqueta tom="ok">Disponível para liberar</Etiqueta>
        {job.liberacao.aguardandoDocumentoFinal && (
          <span className="nota-celula linha-celula">aguardando documento final</span>
        )}
      </>
    ) : null
  }
  if (linha.situacao === 'em_etapa') {
    return (
      <>
        {linha.executores.map((x, i) => (
          <span key={`${x.executorId}-${x.situacao}`}>
            {i > 0 && ', '}
            <span
              className={
                x.situacao === 'em andamento'
                  ? 'exec-andamento'
                  : x.situacao === 'pausado'
                    ? 'exec-pausado'
                    : 'exec-fila'
              }
            >
              {nomeDe.get(x.executorId) ?? 'Executor'} ({x.situacao})
            </span>
          </span>
        ))}
        {linha.faltaAlocar && (
          <>
            {linha.executores.length > 0 && ', '}
            <b className="exec-alocar">alocar</b>
          </>
        )}
      </>
    )
  }
  if (linha.situacao === 'aguardando') return <span className="nota-celula">aguardando a etapa anterior</span>
  if (botao && linha.primeira) {
    return (
      <Botao tamanho="linha" variante="ok" disabled={botao.gravando} onClick={botao.aoClicar}>
        {botao.rotulo}
      </Botao>
    )
  }
  if (linha.situacao === 'concluido') return <b className="exec-ok">concluído</b>
  return '—'
}
