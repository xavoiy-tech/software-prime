import { useMemo, useState } from 'react'
import { CampoSelecao } from '@/app/ui'
import { historicoDaTela } from '@/domain/job/meusServicos'
import type { CatalogoIdiomas } from '@/domain/orcamento/item'
import { useMeuHistorico } from '@/lib/meusServicos'

// Histórico do que a pessoa concluiu, por dia (T-79 R14). As linhas não são clicáveis.

export function HistoricoDoExecutor({
  pessoaId,
  hoje,
  catalogo,
}: {
  pessoaId: string
  hoje: string
  catalogo: CatalogoIdiomas
}) {
  const [mes, setMes] = useState<string | null>(null)
  const consulta = useMeuHistorico(pessoaId, mes)
  const historico = useMemo(
    () => (consulta.data ? historicoDaTela(consulta.data, pessoaId, hoje, catalogo) : null),
    [consulta.data, pessoaId, hoje, catalogo],
  )
  // A leitura do mês escolhido falhou e o que há na mão é de outro mês: não mostrar como se fosse o escolhido.
  const deOutroMes = consulta.isError && mes !== null && historico?.mes !== mes

  return (
    <section className="card bloco">
      <div className="historico-topo">
        <h2>Histórico</h2>
        <span className="nota-celula">tarefas concluídas, com início e conclusão</span>
        {historico && historico.meses.length > 0 && (
          <CampoSelecao
            rotulo="Mês"
            value={mes ?? historico.mes ?? ''}
            onChange={(e) => setMes(e.target.value)}
            opcoes={historico.meses}
          />
        )}
      </div>

      {consulta.isError && (
        <p className="erro" role="alert">
          Não foi possível carregar o histórico.
        </p>
      )}
      {!historico ? (
        !consulta.isError && <p className="nota">Carregando…</p>
      ) : deOutroMes ? null : historico.meses.length === 0 ? (
        <p className="vazio">Ainda não há tarefas concluídas registradas.</p>
      ) : (
        historico.dias.map((d) => (
          <div key={d.dia}>
            <p className="historico-dia">
              <b>{d.titulo}</b> <span className="nota-celula">{d.resumo}</span>
            </p>
            <div className="rolagem">
              <table className="tabela historico">
                <tbody>
                  {d.linhas.map((l) => (
                    <tr key={l.chave}>
                      <td>
                        <b>{l.numero}</b> <span className="nota-celula">{l.cliente}</span>
                      </td>
                      <td>{l.processo}</td>
                      <td>
                        <span className="nota-celula">início</span> {l.inicio}
                      </td>
                      <td>
                        <span className="nota-celula">conclusão</span> {l.conclusao}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ))
      )}
    </section>
  )
}
