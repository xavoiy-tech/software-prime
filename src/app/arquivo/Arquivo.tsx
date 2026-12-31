import { useMemo, useState } from 'react'
import { Navigate } from 'react-router'
import { JanelaDoJob } from '@/app/jobs/JanelaDoJob'
import { ResumoDoJob } from '@/app/jobs/ResumoDoJob'
import { falhouAoCarregar } from '@/app/orcamentos/formulario/carregamento'
import { JanelaOrcamento } from '@/app/orcamentos/JanelaOrcamento'
import { Botao, CampoTexto, Carregando, FalhaAoCarregar } from '@/app/ui'
import {
  filtrarArquivo,
  inicioDoPeriodoDoArquivo,
  jobConcluidoDaLista,
  orcamentoArquivadoDaLista,
  ordenarJobsConcluidos,
  ordenarOrcamentosArquivados,
  PERIODO_INICIAL_DO_ARQUIVO,
  PERIODOS_DO_ARQUIVO,
  type PeriodoDoArquivo,
  podeVerArquivo,
} from '@/domain/arquivo'
import type { Perfil } from '@/domain/equipe'
import { formatarData } from '@/domain/formato'
import { itemDoDominio } from '@/domain/orcamento/gravacao'
import { useJobsLiberados, useOrcamentosArquivados } from '@/lib/arquivo'
import { useAuth } from '@/lib/auth'
import { useHoje } from '@/lib/calendario'
import { useClientes, useCondicoesPagamento } from '@/lib/clientes'
import { usePessoas } from '@/lib/equipe'
import { useCalendario } from '@/lib/feriados'
import { useCatalogoDeIdiomas, useParametrosDaLista } from '@/lib/listaOrcamentos'
import { JobsConcluidos } from './JobsConcluidos'
import { OrcamentosArquivados } from './OrcamentosArquivados'

type Lista = 'jobs' | 'orcamentos'

const LISTAS: { lista: Lista; rotulo: string }[] = [
  { lista: 'jobs', rotulo: 'Jobs concluídos' },
  { lista: 'orcamentos', rotulo: 'Orçamentos arquivados' },
]

/**
 * Aba Arquivo (T-100, N-68): jobs concluídos e orçamentos arquivados, com busca. Coordenação, comercial e financeiro
 * (a RLS garante no banco). Quem entra em cada lista e o que se mostra vêm de src/domain/arquivo.ts.
 */
export function Arquivo() {
  const { pessoa } = useAuth()
  if (!pessoa || !podeVerArquivo(pessoa.perfil)) return <Navigate to="/" replace />
  return <Tela perfil={pessoa.perfil} />
}

function Tela({ perfil }: { perfil: Perfil }) {
  const diaDeHoje = useHoje()
  const [periodo, setPeriodo] = useState<PeriodoDoArquivo>(PERIODO_INICIAL_DO_ARQUIVO)
  const desde = inicioDoPeriodoDoArquivo(periodo, diaDeHoje)
  const orcamentos = useOrcamentosArquivados(desde)
  const jobs = useJobsLiberados(desde)
  const clientes = useClientes()
  const pessoas = usePessoas()
  const idiomas = useCatalogoDeIdiomas()
  const parametros = useParametrosDaLista()
  const condicoes = useCondicoesPagamento()
  const calendario = useCalendario()
  const [lista, setLista] = useState<Lista>('jobs')
  const [busca, setBusca] = useState('')
  const [orcamentoAberto, setOrcamentoAberto] = useState<string | null>(null)
  const [resumoDoJob, setResumoDoJob] = useState<string | null>(null)
  /** Job recém-criado aberto pelo "Alocar agora" da ficha (um orçamento reaberto pode ser aprovado dali). */
  const [jobParaAlocar, setJobParaAlocar] = useState<string | null>(null)

  const nomeDoCliente = useMemo(() => new Map((clientes.data ?? []).map((c) => [c.id, c.nome])), [clientes.data])

  const arquivados = useMemo(() => {
    if (!orcamentos.data || !clientes.data || !pessoas.data || !idiomas.data) return null
    const catalogo = idiomas.data
    const consultor = new Map(pessoas.data.map((p) => [p.id, p.nome]))
    return ordenarOrcamentosArquivados(
      orcamentos.data.flatMap(({ orcamento: o, totaisPorOpcao }) => {
        if (o.id === null) return []
        const linha = orcamentoArquivadoDaLista(
          {
            id: o.id,
            numero: o.numero,
            numeroLegado: o.numeroLegado,
            atualizadoEm: o.atualizadoEm,
            clienteNome: (o.clienteId && nomeDoCliente.get(o.clienteId)) || '—',
            consultorNome: o.consultorId ? (consultor.get(o.consultorId) ?? null) : null,
            itens: o.itens.map(itemDoDominio),
            comOpcoes: o.comOpcoes,
            opcoesPorServico: o.opcoesPorServico,
            valorPorArquivo: o.valorPorArquivo,
            totalManual: o.totalManual,
            totaisPorOpcao,
            moeda: o.moeda,
            enviadoEm: o.marcos.enviadoEm,
            arquivadoEm: o.marcos.arquivadoEm,
            motivo: o.marcos.motivoArquivamento,
          },
          catalogo,
        )
        return linha ? [linha] : []
      }),
    )
  }, [orcamentos.data, clientes.data, pessoas.data, idiomas.data, nomeDoCliente])

  const concluidos = useMemo(() => {
    if (!jobs.data || !clientes.data || !idiomas.data || !condicoes.data || !calendario.calendario) return null
    const ctx = {
      condicoes: new Map(condicoes.data.map((c) => [c.codigo, c])),
      catalogo: idiomas.data,
      calendario: calendario.calendario,
      hoje: diaDeHoje,
    }
    return ordenarJobsConcluidos(
      jobs.data.flatMap(({ clienteId, jobOriginalId: _, ...j }) => {
        const linha = jobConcluidoDaLista(
          { ...j, clienteNome: (clienteId && nomeDoCliente.get(clienteId)) || '—' },
          ctx,
        )
        return linha ? [linha] : []
      }),
    )
  }, [jobs.data, clientes.data, idiomas.data, condicoes.data, calendario.calendario, diaDeHoje, nomeDoCliente])

  /** Trabalhos sem cobrança (T-120): levam a marca ao lado do número, que repete o do job original. */
  const semCobranca = useMemo(
    () => new Set((jobs.data ?? []).filter((j) => j.jobOriginalId !== null).map((j) => j.id)),
    [jobs.data],
  )

  const consultas = [orcamentos, jobs, clientes, pessoas, idiomas, parametros, condicoes]
  // Só a falta do dado tira a tela; releitura que falha vira aviso (T-130).
  if (falhouAoCarregar(consultas) || (calendario.erro && !calendario.calendario))
    return <FalhaAoCarregar mensagem="Não foi possível carregar o arquivo." />
  // Só a primeira abertura leva a tela inteira; ao trocar o período o resto fica e só a lista carrega.
  if (!parametros.data || !clientes.data || !pessoas.data || !idiomas.data || !condicoes.data) return <Carregando />

  const jobsDaBusca = concluidos && filtrarArquivo(concluidos, busca)
  const orcamentosDaBusca = arquivados && filtrarArquivo(arquivados, busca)
  const contagem: Record<Lista, number | null> = {
    jobs: jobsDaBusca?.length ?? null,
    orcamentos: orcamentosDaBusca?.length ?? null,
  }

  return (
    <>
      <div className="cabecalho-tela">
        <h1>Arquivo</h1>
      </div>
      {consultas.some((c) => c.isError) && (
        <p className="erro" role="alert">
          Não foi possível atualizar o arquivo.
        </p>
      )}

      <div className="filtros">
        <CampoTexto
          rotulo="Buscar job, orçamento, cliente ou serviço"
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
        />
        <fieldset className="filtros-etiquetas">
          <legend className="so-leitor">Mostrar</legend>
          {LISTAS.map((l) => (
            <Botao
              key={l.lista}
              tamanho="pequeno"
              variante={lista === l.lista ? 'primario' : 'neutro'}
              aria-pressed={lista === l.lista}
              onClick={() => setLista(l.lista)}
            >
              {contagem[l.lista] ? `${l.rotulo} (${contagem[l.lista]})` : l.rotulo}
            </Botao>
          ))}
        </fieldset>
        <fieldset className="filtros-etiquetas">
          <legend className="so-leitor">Período</legend>
          {PERIODOS_DO_ARQUIVO.map((p) => (
            <Botao
              key={p.valor}
              tamanho="pequeno"
              variante={periodo === p.valor ? 'primario' : 'neutro'}
              aria-pressed={periodo === p.valor}
              onClick={() => setPeriodo(p.valor)}
            >
              {p.rotulo}
            </Botao>
          ))}
        </fieldset>
      </div>
      {desde && (
        <p className="nota">
          Jobs liberados e orçamentos arquivados desde {formatarData(desde)}.
          {busca.trim() && ' A busca vale só para este período.'}
        </p>
      )}

      {!jobsDaBusca || !orcamentosDaBusca ? (
        <Carregando />
      ) : lista === 'jobs' ? (
        <JobsConcluidos
          jobs={jobsDaBusca}
          semCobranca={semCobranca}
          periodoLimitado={desde !== null}
          aoAbrir={setResumoDoJob}
        />
      ) : (
        <OrcamentosArquivados
          orcamentos={orcamentosDaBusca}
          perfil={perfil}
          periodoLimitado={desde !== null}
          aoAbrir={setOrcamentoAberto}
        />
      )}

      <JanelaOrcamento
        orcamentoId={orcamentoAberto}
        aberta={orcamentoAberto !== null}
        aoFechar={() => setOrcamentoAberto(null)}
        aoAlocarAgora={(jobId) => {
          setOrcamentoAberto(null)
          setJobParaAlocar(jobId)
        }}
      />
      {resumoDoJob && <ResumoDoJob jobId={resumoDoJob} aoFechar={() => setResumoDoJob(null)} />}
      {jobParaAlocar && <JanelaDoJob jobId={jobParaAlocar} aoFechar={() => setJobParaAlocar(null)} />}
    </>
  )
}
