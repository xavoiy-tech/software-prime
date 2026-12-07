import type { ReactNode } from 'react'
import { EtiquetaEtapa, Janela, Prazo } from '@/app/ui'
import type { ResumoDoExecutor as Resumo } from '@/domain/job/meusServicos'
import type { BlocoDoResumo } from '@/domain/job/resumo'

// Resumo do job para o executor (T-79 R13): só leitura e sem nenhum valor em dinheiro. Sem campos: clique fora
// fecha.

interface Props {
  /** Nulo = o job saiu da lista da pessoa. */
  resumo: Resumo | null
  hoje: string
  aoFechar: () => void
}

export function ResumoDoExecutor({ resumo, hoje, aoFechar }: Props) {
  if (!resumo) {
    return (
      <Janela aberta aoFechar={aoFechar} titulo="Job">
        <p className="nota">Este job não está mais na sua lista.</p>
      </Janela>
    )
  }

  return (
    <Janela
      aberta
      aoFechar={aoFechar}
      titulo={
        <span className="orc-titulo">
          {resumo.titulo}
          <EtiquetaEtapa sigla={resumo.situacao.sigla} title={resumo.situacao.dica || undefined} />
        </span>
      }
    >
      <div className="ficha-campos">
        <div className="grade-form">
          {resumo.cliente && <Campo rotulo="Cliente">{resumo.cliente}</Campo>}
          <Campo rotulo="Aprovado em">{resumo.aprovadoEm}</Campo>
          {resumo.prazo && (
            <Campo rotulo="Prazo de entrega">
              <Prazo
                data={resumo.prazo}
                hora={resumo.prazoHora}
                tipo={resumo.prazoTipo ?? undefined}
                standBy={resumo.emStandBy}
                motivoStandBy={resumo.motivoStandBy ?? undefined}
                hoje={hoje}
              />
            </Campo>
          )}
          {resumo.prazoCliente && <Campo rotulo="Prazo para o cliente">{resumo.prazoCliente}</Campo>}
          {resumo.emStandBy && <Campo rotulo="Stand by">{resumo.motivoStandBy || 'sim'}</Campo>}
          {resumo.pedidoCompra && <Campo rotulo="Pedido de compra">{resumo.pedidoCompra}</Campo>}
        </div>

        {resumo.aguardandoDocumentoFinal && (
          <div className="orc-faixa">
            <span>
              Aprovado com base em orçamento prévio · <b>aguardando o documento final</b>
            </span>
          </div>
        )}

        {resumo.blocos.map((b) => (
          <Bloco key={b.id} bloco={b} />
        ))}

        {resumo.obs && (
          <Campo rotulo="Observações para a execução">
            <span style={{ whiteSpace: 'pre-line' }}>{resumo.obs}</span>
          </Campo>
        )}
      </div>
    </Janela>
  )
}

function Campo({ rotulo, children }: { rotulo: string; children: ReactNode }) {
  return (
    <div>
      <span className="nota-celula linha-celula">{rotulo}</span>
      {children}
    </div>
  )
}

function Bloco({ bloco }: { bloco: BlocoDoResumo }) {
  return (
    <section className="card">
      <div className="ficha-campos">
        <b>{bloco.idiomas ? `${bloco.titulo} · ${bloco.idiomas}` : bloco.titulo}</b>
        <div className="grade-form">
          {bloco.arquivos !== null && <Campo rotulo="Arquivos">{bloco.arquivos}</Campo>}
          {bloco.paginas !== null && <Campo rotulo="Páginas">{bloco.paginas.toLocaleString('pt-BR')}</Campo>}
          {bloco.palavras !== null && <Campo rotulo="Palavras">{bloco.palavras.toLocaleString('pt-BR')}</Campo>}
          {bloco.laudas !== null && <Campo rotulo="Laudas">{bloco.laudas.toLocaleString('pt-BR')}</Campo>}
          <Campo rotulo="Formatação">{bloco.formatacao}</Campo>
          {bloco.entrega && <Campo rotulo="Entrega">{bloco.entrega}</Campo>}
        </div>
        {bloco.nomesOrg.length > 0 && (
          <div className="nota-celula">
            {bloco.nomesOrg.map((n) => (
              <span key={n} className="linha-celula">
                {n}
              </span>
            ))}
          </div>
        )}
      </div>
    </section>
  )
}
