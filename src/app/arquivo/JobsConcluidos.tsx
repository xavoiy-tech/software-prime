import { type Coluna, Tabela } from '@/app/ui'
import { type JobConcluido, LIMITE_DO_ARQUIVO } from '@/domain/arquivo'
import { formatarData, formatarDinheiro } from '@/domain/formato'

const COLUNAS: Coluna<JobConcluido>[] = [
  { id: 'job', titulo: 'Job', celula: (j) => <b>{j.numero}</b> },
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

/** Jobs liberados ao cliente e fora de "A faturar" (T-100). A linha abre o resumo do job. */
export function JobsConcluidos({ jobs, aoAbrir }: { jobs: JobConcluido[]; aoAbrir: (jobId: string) => void }) {
  return (
    <>
      {jobs.length > 0 && (
        <p className="nota">Jobs liberados ao cliente e já faturados ou sem emissão (pessoa física).</p>
      )}
      <section className="card bloco">
        <Tabela
          colunas={COLUNAS}
          linhas={jobs.slice(0, LIMITE_DO_ARQUIVO)}
          chave={(j) => j.id}
          aoClicarLinha={(j) => aoAbrir(j.id)}
          vazio="Nenhum job concluído ainda."
        />
      </section>
    </>
  )
}
