import { useQueryClient } from '@tanstack/react-query'
import { type ReactNode, useRef, useState } from 'react'
import { JanelaJobCriado } from '@/app/orcamentos/JanelaJobCriado'
import { Botao, Etiqueta, EtiquetaStatus, Janela, Prazo, useAviso } from '@/app/ui'
import { dataDeInstante, hoje } from '@/domain/diasUteis'
import { formatarData, formatarDinheiro } from '@/domain/formato'
import { type DadosDoJobCriado, dadosDoJobCriado, podeUsarAJanelaJobCriado } from '@/domain/job/jobCriado'
import { jobParaFila } from '@/domain/job/leitura'
import { type JobDaLista, jobDaLista } from '@/domain/job/lista'
import {
  type BlocoDoResumo,
  blocosDoResumo,
  faltaConferirJobCriado,
  mostraFaixaDoDocumentoFinal,
  podeConfirmarDocumentoFinal,
  prazoParaCliente,
} from '@/domain/job/resumo'
import { identificacaoPedido } from '@/domain/numeracao'
import type { CatalogoIdiomas } from '@/domain/orcamento/item'
import { type JobCriado, marcarDocumentoFinalRecebido } from '@/lib/aprovacao'
import { useAuth } from '@/lib/auth'
import { useClientes } from '@/lib/clientes'
import { usePessoas } from '@/lib/equipe'
import { type JobDoResumo, useJob, useTiposDeEtapa } from '@/lib/jobs'
import { useCatalogoDeIdiomas } from '@/lib/listaOrcamentos'

interface Props {
  jobId: string
  aoFechar: () => void
}

/**
 * Resumo do job (T-69, N-37): só leitura de prazos, serviços, arquivos e observações. Coordenação e comercial
 * confirmam aqui o "Documento final recebido" e retomam a conferência "Job criado". O único valor em dinheiro é o
 * do "valor revisto". Sem campos: clique fora fecha.
 */
export function ResumoDoJob({ jobId, aoFechar }: Props) {
  const job = useJob(jobId)
  const tipos = useTiposDeEtapa()
  const clientes = useClientes()
  const pessoas = usePessoas()
  const idiomas = useCatalogoDeIdiomas()

  const consultas = [job, tipos, clientes, pessoas, idiomas]
  // Falha numa atualização não apaga o que já está na tela.
  const falhou = consultas.some((c) => c.isError && c.data === undefined)

  if (falhou || !tipos.data || !clientes.data || !pessoas.data || !idiomas.data || !job.data) {
    return (
      <Janela aberta aoFechar={aoFechar} titulo="Job">
        {falhou ? (
          <p className="erro">Não foi possível carregar o job.</p>
        ) : job.data === null ? (
          <p className="erro">Job não encontrado.</p>
        ) : (
          <p className="nota">Carregando…</p>
        )}
      </Janela>
    )
  }

  const j = job.data
  const clienteNome = clientes.data.find((c) => c.id === j.clienteId)?.nome ?? ''
  const tipoDoExecutor = new Map(
    pessoas.data.map((p) => [p.id, p.tipo === 'EXT' ? ('EXT' as const) : ('INT' as const)]),
  )
  // Mesma montagem da aba Jobs: o status e o stand by vêm das regras, não são recalculados aqui.
  const situacao = jobDaLista(
    {
      job: jobParaFila({ ...j.leitura, tiposEtapa: tipos.data, tipoDoExecutor }),
      numero: j.numero,
      clienteNome,
      itens: j.itensDoOrcamento,
      prazoTipo: j.prazoTipo === 'data' ? null : j.prazoTipo,
      liberadoEm: j.job.liberado_em,
    },
    idiomas.data,
    dataDeInstante,
  )

  return <Conteudo job={j} situacao={situacao} catalogo={idiomas.data} aoFechar={aoFechar} />
}

function Conteudo({
  job,
  situacao,
  catalogo,
  aoFechar,
}: {
  job: JobDoResumo
  situacao: JobDaLista
  catalogo: CatalogoIdiomas
  aoFechar: () => void
}) {
  const { pessoa } = useAuth()
  const perfil = pessoa?.perfil ?? null
  const { avisar } = useAviso()
  const qc = useQueryClient()
  const ocupado = useRef(false)
  const [gravando, setGravando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const [conferindo, setConferindo] = useState<{ job: JobCriado; dados: DadosDoJobCriado } | null>(null)

  const orc = job.orcamento
  const liberado = job.job.liberado_em !== null
  const cancelado = job.job.cancelado_em !== null
  const faixaDoDocumento = mostraFaixaDoDocumentoFinal({
    previa: orc.previa,
    recebidoNoJobEm: job.documentoFinalRecebidoEm,
    recebidoNoOrcamentoEm: orc.marcos.documentoFinalEm,
    liberado,
    cancelado,
  })
  const faixaDeConferencia =
    podeUsarAJanelaJobCriado(perfil) &&
    faltaConferirJobCriado({
      arquivosRenomeados: job.arquivosRenomeados,
      pastaTransferida: job.pastaTransferida,
      liberado,
      cancelado,
    })
  const prazoCliente = prazoParaCliente(job.job.prazo, job.prazoCliente)
  const revisto = orc.marcos.valorRevisto
  const blocos = blocosDoResumo(orc.itens, job.numero, catalogo)
  const status = situacao.statusSimples

  async function confirmarDocumentoFinal() {
    if (ocupado.current) return
    ocupado.current = true
    setGravando(true)
    setErro(null)
    // Deu certo ou não, recarrega: um erro como "já foi registrado" mostra que a tela estava atrasada.
    const recarregar = () =>
      Promise.all([qc.invalidateQueries({ queryKey: ['jobs'] }), qc.invalidateQueries({ queryKey: ['orcamentos'] })])
    try {
      await marcarDocumentoFinalRecebido(job.job.id)
      avisar('Documento final confirmado')
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Não foi possível concluir. Tente de novo.')
    }
    try {
      await recarregar()
    } finally {
      ocupado.current = false
      setGravando(false)
    }
  }

  function conferir() {
    setConferindo({
      job: {
        jobId: job.job.id,
        numero: job.numero,
        aprovadoEm: job.aprovadoEm,
        orcamentoAtualizadoEm: orc.atualizadoEm ?? '',
      },
      dados: dadosDoJobCriado(job.numero, orc, situacao.clienteNome || null, null),
    })
  }

  return (
    <>
      <Janela
        aberta
        aoFechar={aoFechar}
        titulo={
          <span className="orc-titulo">
            {identificacaoPedido(orc.numero ?? orc.numeroLegado ?? '', job.numero)}
            {status.rotulo === 'Cancelado' ? (
              <Etiqueta tom="mudo">Cancelado</Etiqueta>
            ) : (
              <EtiquetaStatus status={status.rotulo} title={status.dica || undefined} />
            )}
          </span>
        }
      >
        <div className="ficha-campos">
          <div className="grade-form">
            {situacao.clienteNome && <Campo rotulo="Cliente">{situacao.clienteNome}</Campo>}
            <Campo rotulo="Aprovado em">{formatarData(dataDeInstante(job.aprovadoEm))}</Campo>
            {situacao.prazo && (
              <Campo rotulo="Prazo de entrega">
                <Prazo
                  data={situacao.prazo}
                  hora={situacao.prazoHora}
                  tipo={situacao.prazoTipo ?? undefined}
                  concluido={liberado || cancelado}
                  standBy={situacao.emStandBy}
                  motivoStandBy={situacao.motivoStandBy ?? undefined}
                  hoje={hoje()}
                />
              </Campo>
            )}
            {prazoCliente && <Campo rotulo="Prazo para o cliente">{formatarData(prazoCliente)}</Campo>}
            {situacao.emStandBy && <Campo rotulo="Stand by">{situacao.motivoStandBy || 'sim'}</Campo>}
            {job.pedidoCompra && <Campo rotulo="Pedido de compra">{job.pedidoCompra}</Campo>}
          </div>

          {faixaDoDocumento && (
            <div className="orc-faixa">
              <span>
                Aprovado com base em orçamento prévio · <b>aguardando o documento final</b>. A liberação ao cliente só
                aparece depois de confirmar.
              </span>
              {podeConfirmarDocumentoFinal(perfil) && (
                <>
                  <span className="espaco" />
                  <Botao tamanho="pequeno" disabled={gravando} onClick={() => void confirmarDocumentoFinal()}>
                    Documento final recebido
                  </Botao>
                </>
              )}
            </div>
          )}

          {faixaDeConferencia && (
            <div className="orc-faixa">
              <span>Falta conferir os arquivos e a pasta deste job.</span>
              <span className="espaco" />
              <Botao tamanho="pequeno" onClick={conferir}>
                Conferir
              </Botao>
            </div>
          )}

          {erro && (
            <p className="erro" role="alert">
              {erro}
            </p>
          )}

          {revisto && (
            <span className="nota-celula">
              Valor revisto com o documento final em {formatarData(dataDeInstante(revisto.em))}: de{' '}
              {formatarDinheiro(revisto.de, orc.moeda)} para {formatarDinheiro(revisto.para, orc.moeda)}.
            </span>
          )}

          {blocos.map((b) => (
            <Bloco key={b.id} bloco={b} />
          ))}

          {orc.obs && (
            <Campo rotulo="Observações para a execução">
              <span style={{ whiteSpace: 'pre-line' }}>{orc.obs}</span>
            </Campo>
          )}
        </div>
      </Janela>

      {conferindo && (
        <JanelaJobCriado
          job={conferindo.job}
          dados={conferindo.dados}
          perfil={perfil}
          aoEncerrar={() => setConferindo(null)}
          aoAdiar={() => setConferindo(null)}
          // Sem aprovação não há job: o resumo fecha junto.
          aoDesfazer={aoFechar}
        />
      )}
    </>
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
