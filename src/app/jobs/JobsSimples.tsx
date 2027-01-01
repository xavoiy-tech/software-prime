import { useMemo, useState } from 'react'
import { falhouAoCarregar } from '@/app/orcamentos/formulario/carregamento'
import {
  Botao,
  CampoSelecao,
  CampoTexto,
  Carregando,
  type Coluna,
  Etiqueta,
  EtiquetaStatus,
  FalhaAoCarregar,
  Prazo,
  Tabela,
} from '@/app/ui'
import { dataDeInstante, hoje } from '@/domain/diasUteis'
import {
  FILTROS_DE_JOBS_SIMPLES,
  type FiltroDeJobsSimples,
  type JobDaListaSimples,
  jobDaListaSimples,
  type LinhaSimplesDeJob,
  listarJobsSimples,
  ORDENS_DE_JOBS_SIMPLES,
  type OrdemDeJobsSimples,
} from '@/domain/job/listaSimples'
import { avisosPorJob } from '@/domain/job/valorNovoDoFornecedor'
import { useClientes } from '@/lib/clientes'
import { useJobsResumidos } from '@/lib/jobs'
import { useCatalogoDeIdiomas } from '@/lib/listaOrcamentos'
import { useJobsComMudancaAguardando, useValoresAConfirmar } from '@/lib/mudancaDoJob'
import { EtiquetaSemCobranca } from './EtiquetaSemCobranca'
import { ResumoDoJob } from './ResumoDoJob'

interface LinhaDaTabela {
  job: JobDaListaSimples
  linha: LinhaSimplesDeJob
}

/**
 * Aba Jobs de comercial e financeiro (T-125): cliente, serviço, idiomas, prazo e a situação do job (Em andamento,
 * Disponível para liberar, Stand by, Liberado), sem etapas nem quem executa (docs/03). Lê só o job, o orçamento aprovado e o
 * stand by: o banco deixa de entregar etapas e executores a esses perfis. Clicar na linha abre o resumo do job. Sem valores.
 */
export function JobsSimples() {
  const clientes = useClientes()
  const idiomas = useCatalogoDeIdiomas()
  const [filtro, setFiltro] = useState<FiltroDeJobsSimples>('andamento')
  const [busca, setBusca] = useState('')
  const [ordem, setOrdem] = useState<OrdemDeJobsSimples | null>(null)
  const [aberto, setAberto] = useState<string | null>(null)
  const abertos = useJobsResumidos(false)
  // Marca "aguardando cliente" (T-162 C2): falha na leitura só tira a marca.
  const comMudanca = useJobsComMudancaAguardando().data
  const aConfirmar = avisosPorJob(useValoresAConfirmar().data ?? [])
  // O histórico de liberados só é buscado em "Liberados" e "Todos".
  const liberados = useJobsResumidos(true, filtro === 'liberados' || filtro === 'todos')
  const jobs = useMemo(
    () => (abertos.data ? [...abertos.data, ...(liberados.data ?? [])] : undefined),
    [abertos.data, liberados.data],
  )
  const carregandoLiberados = liberados.isEnabled === false ? false : liberados.isPending

  const diaDeHoje = hoje()

  const todos = useMemo(() => {
    if (!jobs || !idiomas.data || !clientes.data) return null
    const cliente = new Map(clientes.data.map((c) => [c.id, c.nome]))
    const catalogo = idiomas.data
    return jobs.map((j) =>
      jobDaListaSimples(
        {
          job: j.semEtapas,
          numero: j.numero,
          clienteNome: (j.clienteId && cliente.get(j.clienteId)) || '—',
          itens: j.itensDoOrcamento,
          prazoTipo: j.prazoTipo === 'data' ? null : j.prazoTipo,
          liberadoEm: j.job.liberado_em,
          paraLiberar: j.paraLiberar,
        },
        catalogo,
        dataDeInstante,
      ),
    )
  }, [jobs, idiomas.data, clientes.data])

  const consultas = [abertos, liberados, idiomas, clientes]
  // Só a falta do dado tira a tela (e o resumo do job junto); releitura que falha vira aviso (T-130).
  if (falhouAoCarregar(consultas)) return <FalhaAoCarregar mensagem="Não foi possível carregar os jobs." />
  if (!todos) return <Carregando />

  /** Trabalhos sem cobrança (T-120): levam a marca ao lado do número, que repete o do job original. */
  const ligados = new Set((jobs ?? []).filter((j) => j.jobOriginalId !== null).map((j) => j.job.id))
  const linhas: LinhaDaTabela[] = listarJobsSimples(todos, filtro, busca, ordem).flatMap((job) =>
    job.linhas.map((linha) => ({ job, linha })),
  )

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
      id: 'status',
      titulo: 'Status',
      celula: ({ job, linha }) =>
        linha.primeira ? (
          job.situacao.rotulo === 'Cancelado' ? (
            <Etiqueta tom="mudo">Cancelado</Etiqueta>
          ) : (
            <EtiquetaStatus status={job.situacao.rotulo} title={job.situacao.dica || undefined} />
          )
        ) : null,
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
            concluido={job.situacao.rotulo === 'Liberado' || job.situacao.rotulo === 'Cancelado'}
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

      <div className="filtros">
        <fieldset className="filtros-etiquetas">
          <legend className="so-leitor">Mostrar</legend>
          {FILTROS_DE_JOBS_SIMPLES.map((f) => (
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
          onChange={(e) => setOrdem(e.target.value as OrdemDeJobsSimples)}
          opcoes={ORDENS_DE_JOBS_SIMPLES.map((o) => ({ valor: o.ordem, rotulo: o.rotulo }))}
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
      {aberto && <ResumoDoJob jobId={aberto} aoFechar={() => setAberto(null)} />}
    </>
  )
}
