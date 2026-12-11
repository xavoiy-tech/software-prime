import { EtiquetaDoStatus } from '@/app/jobs/JanelaDoJob'
import { type Coluna, EtiquetaEtapa, EtiquetaStatus, Prazo, Tabela } from '@/app/ui'
import type { JobDaLista } from '@/domain/job/lista'
import { type JobParaPainel, type LinhaDeProximoPrazo, proximosPrazos } from '@/domain/painel'

export interface DetalheDoJob {
  servico: string
  numero: number
  clienteNome: string
  prazoTipo: 'fatal' | 'ideal' | null
  /** A lista completa, com etapas e executores: só na coordenação (T-125); nula para comercial e financeiro. */
  lista: JobDaLista | null
}

const TITULO_DO_ESTADO = { concluida: 'Concluída', atual: 'Etapa atual', aguardando: 'Aguardando' } as const

interface Props {
  jobs: readonly JobParaPainel[]
  detalhes: ReadonlyMap<string, DetalheDoJob>
  pessoas: readonly { id: string; nome: string }[]
  /** Coordenação: etapas e nomes. Sem isso (comercial e financeiro), só a situação. */
  comEtapas: boolean
  hoje: string
  aoAbrir: (jobId: string) => void
}

/** "Próximos prazos" (T-97 R5 a R7). A seleção e a ordem vêm de `proximosPrazos`. */
export function ProximosPrazos({ jobs, detalhes, pessoas, comEtapas, hoje, aoAbrir }: Props) {
  const nomeDe = new Map(pessoas.map((p) => [p.id, p.nome]))

  /** Quem está com a etapa atual, como na aba Jobs. */
  const quemEsta = (lista: JobDaLista) =>
    [...new Set(lista.linhas.flatMap((l) => l.executores.map((x) => x.executorId)))]
      .map((id) => nomeDe.get(id) ?? 'Executor')
      .join(', ')

  const colunas: Coluna<LinhaDeProximoPrazo>[] = [
    {
      id: 'job',
      titulo: 'Job',
      celula: ({ job }) => {
        const d = detalhes.get(job.id)
        if (!d) return null
        return (
          <>
            <b>{d.numero}</b> · {d.clienteNome}
            <span className="nota-celula linha-celula">{d.servico}</span>
            {comEtapas && d.lista && (
              <span className="processos">
                {d.lista.linhas
                  .flatMap((l) => l.etapas)
                  .map((e) => (
                    <span key={e.id} className={`proc ${e.estado}`}>
                      <EtiquetaEtapa sigla={e.sigla} title={TITULO_DO_ESTADO[e.estado]} />
                    </span>
                  ))}
              </span>
            )}
          </>
        )
      },
    },
    {
      id: 'situacao',
      titulo: 'Situação',
      celula: ({ job, status, statusParaConsultor }) => {
        if (comEtapas) {
          const d = detalhes.get(job.id)
          return (
            <>
              <EtiquetaDoStatus codigo={status.codigo} tipo={status.tipo} />
              {d?.lista && <span className="nota-celula linha-celula">{quemEsta(d.lista)}</span>}
            </>
          )
        }
        // Cancelado não entra na lista; o tipo ainda o prevê.
        const { rotulo } = statusParaConsultor
        return rotulo === 'Cancelado' ? null : <EtiquetaStatus status={rotulo} />
      },
    },
    {
      id: 'prazo',
      titulo: 'Prazo',
      celula: ({ job }) => (
        <Prazo data={job.prazo} hora={job.prazoHora} tipo={detalhes.get(job.id)?.prazoTipo ?? undefined} hoje={hoje} />
      ),
    },
  ]

  return (
    <section className="card bloco">
      <h3>Próximos prazos</h3>
      <Tabela
        colunas={colunas}
        linhas={proximosPrazos(jobs, hoje)}
        chave={(l) => l.job.id}
        aoClicarLinha={(l) => aoAbrir(l.job.id)}
        vazio="Nenhum job em andamento."
      />
    </section>
  )
}
