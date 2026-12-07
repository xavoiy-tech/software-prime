import { resumoDoExecutor, TITULO_MEUS_SERVICOS } from '@/domain/job/meusServicos'
import type { PessoaLogada } from '@/lib/auth'
import { FilaDaPessoa } from './FilaDaPessoa'
import { ResumoDoExecutor } from './ResumoDoExecutor'

/**
 * "Meus serviços" (T-79, N-47): a fila do executor, com Iniciar, Retomar e Concluir, o resumo do job sem valores e
 * o histórico.
 */
export function MeusServicos({ pessoa }: { pessoa: PessoaLogada }) {
  return (
    <>
      <div className="cabecalho-tela">
        <h1>{TITULO_MEUS_SERVICOS}</h1>
      </div>
      <FilaDaPessoa
        key={pessoa.id}
        pessoaId={pessoa.id}
        quemOlha={{ id: pessoa.id, perfil: pessoa.perfil }}
        abrirJob={(jobId, aoFechar, { resposta, hoje, catalogo }) => (
          <ResumoDoExecutor
            resumo={resumoDoExecutor(resposta, jobId, pessoa.id, hoje, catalogo)}
            hoje={hoje}
            aoFechar={aoFechar}
          />
        )}
      />
    </>
  )
}
