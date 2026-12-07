import { useMemo, useState } from 'react'
import { CadastroEquipe } from '@/app/equipe/CadastroEquipe'
import { JanelaDoJob } from '@/app/jobs/JanelaDoJob'
import { CampoSelecao } from '@/app/ui'
import { dataDeInstante, hoje } from '@/domain/diasUteis'
import {
  abertosPorPessoa,
  type DadosDoJob,
  linhasSemExecutor,
  OPCAO_RESUMO_DA_EQUIPE,
  pessoaEscolhida,
  pessoasDaExecucao,
  resumoDaEquipe,
} from '@/domain/job/equipeNaExecucao'
import { jobParaFila } from '@/domain/job/leitura'
import { jobDaLista } from '@/domain/job/lista'
import type { PessoaLogada } from '@/lib/auth'
import { useClientes } from '@/lib/clientes'
import { useFuncoes, usePessoas } from '@/lib/equipe'
import { useReleituraDaEquipe, useRelerJobs } from '@/lib/executores'
import { useJobsDaLista, useTiposDeEtapa } from '@/lib/jobs'
import { useCatalogoDeIdiomas } from '@/lib/listaOrcamentos'
import { useReler } from '@/lib/meusServicos'
import { FilaDaPessoa } from './FilaDaPessoa'
import { ProcessosSemExecutor } from './ProcessosSemExecutor'
import { ResumoDaEquipe } from './ResumoDaEquipe'

/** A escolha de "Ver trabalho de", lembrada no navegador (mesmo nome do protótipo). */
const CHAVE_ESCOLHA = 'gt_me'

function lerEscolha(): string {
  try {
    return localStorage.getItem(CHAVE_ESCOLHA) ?? ''
  } catch {
    return ''
  }
}

function guardarEscolha(id: string): void {
  try {
    localStorage.setItem(CHAVE_ESCOLHA, id)
  } catch {
    // Sem armazenamento no navegador a escolha só não é lembrada.
  }
}

/**
 * Aba Executores da coordenação (T-82, N-50). Sem pessoa escolhida: resumo da equipe, processos sem executor e o
 * cadastro; com pessoa: a lista de serviços e o histórico dela. Quem entra, os números e a ordem vêm de
 * src/domain/job/equipeNaExecucao.ts.
 */
export function ExecutoresDaCoordenacao({ eu }: { eu: PessoaLogada }) {
  const pessoas = usePessoas()
  const funcoes = useFuncoes()
  const [lembrada, setLembrada] = useState(lerEscolha)
  const [jobAberto, setJobAberto] = useState<string | null>(null)

  const execucao = pessoas.data && funcoes.data ? pessoasDaExecucao(pessoas.data, funcoes.data) : null
  const escolhida = execucao ? pessoaEscolhida(lembrada, execucao) : null
  const noResumo = escolhida === ''

  const tipos = useTiposDeEtapa()
  const clientes = useClientes()
  const idiomas = useCatalogoDeIdiomas()
  const jobs = useJobsDaLista(false, noResumo)
  useReleituraDaEquipe(noResumo)
  const relerJobs = useRelerJobs()
  const relerFila = useReler()
  const diaDeHoje = hoje()

  const equipe = useMemo(() => {
    if (!jobs.data || !tipos.data || !pessoas.data || !funcoes.data || !clientes.data || !idiomas.data) return null
    const cliente = new Map(clientes.data.map((c) => [c.id, c.nome]))
    const tipoDoExecutor = new Map(
      pessoas.data.map((p) => [p.id, p.tipo === 'EXT' ? ('EXT' as const) : ('INT' as const)]),
    )
    const dados = new Map<string, DadosDoJob>()
    const filas = jobs.data.map((j) => {
      const fila = jobParaFila({ ...j.leitura, tiposEtapa: tipos.data, tipoDoExecutor })
      dados.set(
        fila.id,
        jobDaLista(
          {
            job: fila,
            numero: j.numero,
            clienteNome: (j.clienteId && cliente.get(j.clienteId)) || '—',
            itens: j.itensDoOrcamento,
            prazoTipo: j.prazoTipo === 'data' ? null : j.prazoTipo,
            liberadoEm: j.job.liberado_em,
          },
          idiomas.data,
          dataDeInstante,
        ),
      )
      return fila
    })
    const resumo = resumoDaEquipe(filas, pessoas.data, funcoes.data, diaDeHoje)
    return { resumo, abertos: abertosPorPessoa(resumo), semExecutor: linhasSemExecutor(filas, dados) }
  }, [jobs.data, tipos.data, pessoas.data, funcoes.data, clientes.data, idiomas.data, diaDeHoje])

  const falhou = [jobs, tipos, clientes, idiomas].some((c) => c.isError && c.data === undefined)

  function escolher(id: string) {
    guardarEscolha(id)
    setLembrada(id)
  }

  return (
    <CadastroEquipe semBlocos={!noResumo} processosAbertos={equipe?.abertos}>
      {execucao && escolhida !== null && (
        <div className="filtros">
          <CampoSelecao
            rotulo="Ver trabalho de"
            value={escolhida}
            onChange={(e) => escolher(e.target.value)}
            opcoes={[
              { valor: '', rotulo: OPCAO_RESUMO_DA_EQUIPE },
              ...execucao.map((p) => ({ valor: p.id, rotulo: p.nome })),
            ]}
          />
        </div>
      )}

      {escolhida ? (
        <FilaDaPessoa
          key={escolhida}
          pessoaId={escolhida}
          quemOlha={{ id: eu.id, perfil: eu.perfil }}
          aoMudar={relerJobs}
          abrirJob={(jobId, aoFechar) => (
            <JanelaDoJob
              jobId={jobId}
              aoFechar={() => {
                aoFechar()
                void relerFila()
              }}
            />
          )}
        />
      ) : falhou ? (
        <p className="erro" role="alert">
          Não foi possível carregar o trabalho da equipe.
        </p>
      ) : !equipe ? (
        <p className="nota">Carregando…</p>
      ) : (
        <>
          <ResumoDaEquipe linhas={equipe.resumo} aoEscolher={escolher} />
          <ProcessosSemExecutor linhas={equipe.semExecutor} hoje={diaDeHoje} aoAbrir={setJobAberto} />
        </>
      )}

      {/* Ao salvar, a própria janela manda reler os jobs. */}
      {jobAberto && <JanelaDoJob jobId={jobAberto} aoFechar={() => setJobAberto(null)} />}
    </CadastroEquipe>
  )
}
