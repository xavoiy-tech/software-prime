import { type Coluna, Tabela } from '@/app/ui'
import { type CelulaDeCarga, type LinhaDoResumoDaEquipe, VAZIO_DO_RESUMO } from '@/domain/job/equipeNaExecucao'

// Resumo da equipe interna (T-82 R4): os números vêm prontos de equipeNaExecucao.ts. Linha clicável.

function Celula({ carga }: { carga: CelulaDeCarga }) {
  return (
    <>
      {carga.valor}
      {carga.nota && <span className="nota-celula linha-celula">{carga.nota}</span>}
    </>
  )
}

const COLUNAS: Coluna<LinhaDoResumoDaEquipe>[] = [
  { id: 'nome', titulo: 'Executor', celula: (l) => <b>{l.nome}</b> },
  { id: 'funcao', titulo: 'Função', celula: (l) => <span className="nota-celula">{l.funcao}</span> },
  { id: 'hoje', titulo: 'Hoje', numerica: true, celula: (l) => <Celula carga={l.hoje} /> },
  { id: 'amanha', titulo: 'Amanhã', numerica: true, celula: (l) => <Celula carga={l.amanha} /> },
  { id: 'semana', titulo: 'Esta semana', numerica: true, celula: (l) => <Celula carga={l.semana} /> },
  { id: 'abertos', titulo: 'Abertos', numerica: true, celula: (l) => l.abertos },
]

export function ResumoDaEquipe({
  linhas,
  aoEscolher,
}: {
  linhas: LinhaDoResumoDaEquipe[]
  aoEscolher: (pessoaId: string) => void
}) {
  return (
    <section className="card bloco">
      <h3>Resumo da equipe interna</h3>
      <Tabela
        colunas={COLUNAS}
        linhas={linhas}
        chave={(l) => l.id}
        aoClicarLinha={(l) => aoEscolher(l.id)}
        vazio={VAZIO_DO_RESUMO}
      />
    </section>
  )
}
