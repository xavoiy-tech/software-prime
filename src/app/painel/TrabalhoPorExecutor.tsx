import { useNavigate } from 'react-router'
import { type Coluna, Tabela } from '@/app/ui'
import type { PessoaEquipe } from '@/domain/equipe'
import type { CargaDoExecutor, FaixaDeCarga } from '@/domain/fila'
import { pessoasDaExecucao, VAZIO_DO_RESUMO } from '@/domain/job/equipeNaExecucao'
import { type JobParaPainel, textoDaCarga, trabalhoPorExecutor } from '@/domain/painel'
import { useFuncoes } from '@/lib/equipe'
import { guardarEscolha } from '@/lib/escolhaDeExecutor'

function Celula({ faixa }: { faixa: FaixaDeCarga }) {
  const { principal, complemento } = textoDaCarga(faixa)
  return (
    <>
      {principal}
      {complemento && <span className="nota-celula linha-celula">{complemento}</span>}
    </>
  )
}

interface Props {
  jobs: readonly JobParaPainel[]
  pessoas: readonly PessoaEquipe[]
  hoje: string
}

/** "Trabalho por executor" (T-97 R8), só da coordenação. Clicar abre a aba Executores com a pessoa escolhida. */
export function TrabalhoPorExecutor({ jobs, pessoas, hoje }: Props) {
  const funcoes = useFuncoes()
  const navegar = useNavigate()
  const execucao = funcoes.data ? pessoasDaExecucao(pessoas, funcoes.data) : null
  const nomeDe = new Map(pessoas.map((p) => [p.id, p.nome]))

  const colunas: Coluna<CargaDoExecutor>[] = [
    { id: 'nome', titulo: 'Executor', celula: (c) => <b>{nomeDe.get(c.executorId)}</b> },
    { id: 'hoje', titulo: 'Hoje', numerica: true, celula: (c) => <Celula faixa={c.hoje} /> },
    { id: 'amanha', titulo: 'Amanhã', numerica: true, celula: (c) => <Celula faixa={c.amanha} /> },
    { id: 'semana', titulo: 'Semana', numerica: true, celula: (c) => <Celula faixa={c.semana} /> },
    { id: 'abertos', titulo: 'Abertos', numerica: true, celula: (c) => c.abertos },
  ]

  return (
    <section className="card bloco">
      <h3>Trabalho por executor</h3>
      {funcoes.isError && (
        <p className="erro" role="alert">
          Não foi possível carregar o trabalho da equipe.
        </p>
      )}
      {execucao ? (
        <Tabela
          colunas={colunas}
          linhas={trabalhoPorExecutor(
            jobs,
            execucao.map((p) => p.id),
            hoje,
          )}
          chave={(c) => c.executorId}
          aoClicarLinha={(c) => {
            guardarEscolha(c.executorId)
            navegar('/executores')
          }}
          vazio={VAZIO_DO_RESUMO}
        />
      ) : (
        !funcoes.isError && <p className="nota">Carregando…</p>
      )}
    </section>
  )
}
