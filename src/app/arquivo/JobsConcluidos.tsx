import { EtiquetaSemCobranca } from '@/app/jobs/EtiquetaSemCobranca'
import { type Coluna, Tabela } from '@/app/ui'
import { type JobConcluido, LIMITE_DO_ARQUIVO } from '@/domain/arquivo'
import { formatarData, formatarDinheiro } from '@/domain/formato'

function colunas(semCobranca: ReadonlySet<string>): Coluna<JobConcluido>[] {
  return [
    {
      id: 'job',
      titulo: 'Job',
      celula: (j) => (
        <>
          <b>{j.numero}</b>
          {semCobranca.has(j.id) && <EtiquetaSemCobranca numero={j.numeroOrdem} />}
        </>
      ),
    },
    { id: 'cliente', titulo: 'Cliente', celula: (j) => j.clienteNome },
    { id: 'servico', titulo: 'Serviço', celula: (j) => j.servico || '—' },
    { id: 'aprovado', titulo: 'Aprovado em', celula: (j) => formatarData(j.aprovadoEm) },
    { id: 'prazo', titulo: 'Prazo', celula: (j) => formatarData(j.prazo) },
    {
      id: 'liberado',
      titulo: 'Liberado em',
      celula: (j) => (
        <>
          {formatarData(j.liberadoEm)}
          {j.antesDoPrazo && <span className="nota-celula linha-celula exec-ok">{j.antesDoPrazo}</span>}
        </>
      ),
    },
    { id: 'valor', titulo: 'Valor', numerica: true, celula: (j) => formatarDinheiro(j.valor, j.moeda) },
  ]
}

/**
 * Jobs liberados ao cliente e fora de "A faturar" (T-100). A linha abre o resumo do job. `semCobranca`: os jobs que são
 * trabalho sem cobrança (T-120), com a marca ao lado do número.
 */
export function JobsConcluidos({
  jobs,
  semCobranca,
  aoAbrir,
}: {
  jobs: JobConcluido[]
  semCobranca: ReadonlySet<string>
  aoAbrir: (jobId: string) => void
}) {
  return (
    <>
      <section className="card bloco">
        <Tabela
          colunas={colunas(semCobranca)}
          linhas={jobs.slice(0, LIMITE_DO_ARQUIVO)}
          chave={(j) => j.id}
          aoClicarLinha={(j) => aoAbrir(j.id)}
          vazio="Nenhum job concluído ainda."
        />
      </section>
    </>
  )
}
