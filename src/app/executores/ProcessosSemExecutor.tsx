import { type Coluna, EtiquetaEtapa, Prazo, Tabela } from '@/app/ui'
import { type LinhaSemExecutor, VAZIO_SEM_EXECUTOR } from '@/domain/job/equipeNaExecucao'

// Processos sem executor (T-82 R10): as linhas vêm prontas de equipeNaExecucao.ts. Clicar abre a janela do job.

export function ProcessosSemExecutor({
  linhas,
  hoje,
  aoAbrir,
}: {
  linhas: LinhaSemExecutor[]
  hoje: string
  aoAbrir: (jobId: string) => void
}) {
  const colunas: Coluna<LinhaSemExecutor>[] = [
    {
      id: 'job',
      titulo: 'Job e cliente',
      celula: (l) => (
        <>
          <b>{l.numero}</b> {l.cliente}
          <span className="nota-celula linha-celula">{[l.servico, l.idiomas].filter(Boolean).join(' · ')}</span>
        </>
      ),
    },
    {
      id: 'processo',
      titulo: 'Processo',
      celula: (l) => (
        <>
          <EtiquetaEtapa sigla={l.sigla} />
          {l.rodada}
          {l.rotulo && (
            <>
              {' · '}
              <b>{l.rotulo}</b>
            </>
          )}
        </>
      ),
    },
    { id: 'palavras', titulo: 'Palavras', numerica: true, celula: (l) => l.palavras },
    {
      id: 'prazo',
      titulo: 'Prazo',
      celula: (l) => (
        <Prazo
          data={l.prazo.data}
          hora={l.prazo.hora}
          tipo={l.prazo.tipo ?? undefined}
          standBy={l.prazo.standBy}
          motivoStandBy={l.prazo.motivoStandBy ?? undefined}
          hoje={hoje}
        />
      ),
    },
  ]

  return (
    <section className="card bloco">
      <h3>Processos sem executor ({linhas.length})</h3>
      <Tabela
        colunas={colunas}
        linhas={linhas}
        chave={(l) => l.chave}
        aoClicarLinha={(l) => aoAbrir(l.jobId)}
        vazio={VAZIO_SEM_EXECUTOR}
      />
    </section>
  )
}
