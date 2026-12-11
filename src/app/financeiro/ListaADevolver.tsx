import { type Coluna, Etiqueta, Tabela } from '@/app/ui'
import { dataDeInstante } from '@/domain/diasUteis'
import { formatarData, formatarDinheiro } from '@/domain/formato'
import type { JobADevolverLido, JobCanceladoComErro } from '@/lib/financeiro'

/** A frase que abre a lista "A devolver" (T-77 C2; a devolução se registra estornando o pagamento no job). */
export const FRASE_A_DEVOLVER =
  'Jobs cancelados que já receberam: o valor recebido fica aqui até ser devolvido ao cliente. Para registrar a devolução, abra o job e estorne o pagamento.'

interface Props {
  jobs: JobADevolverLido[]
  comErro: JobCanceladoComErro[]
  nomeDoCliente: (clienteId: string | null) => string
  /** Clique no job abre a janela "Financeiro do job" (de onde se estorna o pagamento). */
  aoAbrirJob: (jobId: string) => void
}

/**
 * Financeiro › Clientes › A devolver (T-77 C2, muda o P-27 da T-83): o job cancelado que já recebeu dinheiro, com o valor.
 * Fica fora de "A receber", "A faturar", margem e previsão; a soma e a ordem vêm de `listaADevolver`.
 */
export function ListaADevolver({ jobs, comErro, nomeDoCliente, aoAbrirJob }: Props) {
  const colunas: Coluna<JobADevolverLido>[] = [
    { id: 'job', titulo: 'Job', celula: (j) => <b>{j.rotulo}</b> },
    { id: 'cliente', titulo: 'Cliente', celula: (j) => nomeDoCliente(j.clienteId) },
    { id: 'cancelado', titulo: 'Cancelado em', celula: (j) => formatarData(dataDeInstante(j.canceladoEm)) },
    { id: 'situacao', titulo: '', celula: () => <Etiqueta tom="alerta">A devolver</Etiqueta> },
    { id: 'valor', titulo: 'Valor', numerica: true, celula: (j) => formatarDinheiro(j.aDevolver, 'BRL') },
  ]
  return (
    <>
      <p className="nota">{FRASE_A_DEVOLVER}</p>
      <section className="card bloco">
        <Tabela
          colunas={colunas}
          linhas={jobs}
          chave={(j) => j.id}
          aoClicarLinha={(j) => aoAbrirJob(j.id)}
          vazio="Nenhum job cancelado com valor a devolver."
        />
      </section>
      {comErro.length > 0 && (
        <section className="card bloco" role="alert">
          <h2>Jobs cancelados com problema nos dados</h2>
          <Tabela
            colunas={[
              { id: 'job', titulo: 'Job', celula: (j) => <b>{j.rotulo}</b> },
              { id: 'erro', titulo: 'Problema', celula: (j) => <span className="erro">{j.erro}</span> },
            ]}
            linhas={comErro}
            chave={(j) => j.id}
            vazio=""
          />
        </section>
      )}
    </>
  )
}
