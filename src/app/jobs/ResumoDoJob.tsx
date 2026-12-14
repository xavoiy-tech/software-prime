import { type ReactNode, useState } from 'react'
import { BotaoFinanceiroDoJob } from '@/app/financeiro/BotaoFinanceiroDoJob'
import { JanelaOrcamento } from '@/app/orcamentos/JanelaOrcamento'
import { Etiqueta, EtiquetaStatus, Janela, Prazo } from '@/app/ui'
import { dataDeInstante, hoje } from '@/domain/diasUteis'
import { formatarData, formatarDinheiro } from '@/domain/formato'
import { type JobDaListaSimples, jobDaListaSimples } from '@/domain/job/listaSimples'
import { podeMudarOPedido } from '@/domain/job/mudanca'
import { pedidoPendente, perfilMexeNosPrazos, prazoClienteVisivel } from '@/domain/job/prazos'
import { type BlocoDoResumo, blocosDoResumo } from '@/domain/job/resumo'
import { blocosDeTj, type CatalogoDoTj, textoDoTjNoResumo } from '@/domain/job/tj'
import { identificacaoPedido } from '@/domain/numeracao'
import type { CatalogoIdiomas } from '@/domain/orcamento/item'
import { useAuth } from '@/lib/auth'
import { useClientes } from '@/lib/clientes'
import { type JobDoResumoSimples, useJobResumido } from '@/lib/jobs'
import { useCatalogoDeIdiomas } from '@/lib/listaOrcamentos'
import { useCatalogoDoTj } from '@/lib/tj'
import { BlocoPrazos } from './BlocoPrazos'
import { RegistroDePrazo } from './BlocoStandBy'
import { BotaoMudarPedido } from './BotaoMudarPedido'
import { useFaixasDoJob } from './useFaixasDoJob'
import { useMudancaNoJob } from './useMudancaNoJob'
import { useSemCobranca } from './useSemCobranca'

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
  // O trabalho sem cobrança (T-120): daqui se vai ao job original e aos ligados, e se aprova o orçamento interno criado.
  const [daProp, setDaProp] = useState(jobId)
  const [atual, setAtual] = useState(jobId)
  const [orcamentoInterno, setOrcamentoInterno] = useState<string | null>(null)
  // "Mudar o pedido" (T-162 C1): o orçamento do job abre já na mudança.
  const [mudarPedido, setMudarPedido] = useState(false)
  if (daProp !== jobId) {
    setDaProp(jobId)
    setAtual(jobId)
  }
  return (
    <>
      <ResumoLido
        key={atual}
        jobId={atual}
        aoFechar={aoFechar}
        aoAbrirJob={setAtual}
        aoCriado={(id, mudar) => {
          setOrcamentoInterno(id)
          setMudarPedido(mudar === true)
        }}
      />
      {orcamentoInterno && (
        <JanelaOrcamento
          orcamentoId={orcamentoInterno}
          mudarPedido={mudarPedido}
          aberta
          aoFechar={() => setOrcamentoInterno(null)}
          aoAlocarAgora={(novo) => {
            setOrcamentoInterno(null)
            setAtual(novo)
          }}
        />
      )}
    </>
  )
}

interface PropsLido extends Props {
  aoAbrirJob: (jobId: string) => void
  /** Abre o orçamento: o interno criado (trabalho sem cobrança) ou, com `mudarPedido`, o do job em "Mudar o pedido". */
  aoCriado: (orcamentoId: string, mudarPedido?: boolean) => void
}

function ResumoLido({ jobId, aoFechar, aoAbrirJob, aoCriado }: PropsLido) {
  // O resumo lê o job sem etapas, para todo perfil (T-125): a situação sai das colunas do job e do stand by.
  const job = useJobResumido(jobId)
  const clientes = useClientes()
  const idiomas = useCatalogoDeIdiomas()
  const idiomasDoTj = useCatalogoDoTj()

  const consultas = [job, clientes, idiomas, idiomasDoTj]
  // Falha numa atualização não apaga o que já está na tela.
  const falhou = consultas.some((c) => c.isError && c.data === undefined)

  if (falhou || !clientes.data || !idiomas.data || !idiomasDoTj.data || !job.data) {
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
  // A mesma montagem da aba Jobs para comercial e financeiro: a situação vem das regras, não é recalculada aqui.
  const situacao = jobDaListaSimples(
    {
      job: j.semEtapas,
      numero: j.numero,
      clienteNome,
      itens: j.itensDoOrcamento,
      prazoTipo: j.prazoTipo === 'data' ? null : j.prazoTipo,
      liberadoEm: j.job.liberado_em,
      paraLiberar: j.paraLiberar,
    },
    idiomas.data,
    dataDeInstante,
  )

  return (
    <Conteudo
      job={j}
      situacao={situacao}
      catalogo={idiomas.data}
      idiomasDoTj={idiomasDoTj.data}
      aoFechar={aoFechar}
      aoAbrirJob={aoAbrirJob}
      aoCriado={aoCriado}
    />
  )
}

function Conteudo({
  job,
  situacao,
  catalogo,
  idiomasDoTj,
  aoFechar,
  aoAbrirJob,
  aoCriado,
}: {
  job: JobDoResumoSimples
  situacao: JobDaListaSimples
  catalogo: CatalogoIdiomas
  idiomasDoTj: CatalogoDoTj
  aoFechar: () => void
  aoAbrirJob: (jobId: string) => void
  aoCriado: (orcamentoId: string, mudarPedido?: boolean) => void
}) {
  const { pessoa } = useAuth()
  const perfil = pessoa?.perfil ?? null
  const { faixas, janelaConferir, botaoCancelar, janelaCancelar } = useFaixasDoJob({
    job,
    perfil,
    clienteNome: situacao.clienteNome,
    liberacao: situacao.liberacao,
    aoDesfazer: aoFechar,
  })

  const orc = job.orcamento
  const liberado = job.job.liberado_em !== null
  const cancelado = job.job.cancelado_em !== null
  const prazoCliente = prazoClienteVisivel({
    prazo: job.job.prazo,
    prazoCliente: job.prazoCliente,
    podeMexer: perfilMexeNosPrazos(perfil),
    haPedido: pedidoPendente(job.historicoDePrazo) !== null,
    perfil,
  })
  const revisto = orc.marcos.valorRevisto
  const blocos = blocosDoResumo(orc.itens, job.numero, catalogo)
  const status = situacao.situacao
  // R11: o texto do TJ de cada serviço, sem campos (comercial e financeiro não mudam o TJ).
  const blocosDoTj = blocosDeTj(job.itensParaTj, idiomasDoTj)
  const semCobranca = useSemCobranca({ job, perfil, blocos, aoAbrirJob, aoCriado })
  const podeMudar = podeMudarOPedido({ perfil, desfeito: false, cancelado, liberado, emStandBy: false })
  // Mudança no pedido (T-162 C2): coordenação e comercial agem; financeiro só lê.
  const mudancaNoPedido = useMudancaNoJob({
    jobId: job.job.id,
    orcamentoId: orc.id,
    perfil,
    cancelado,
    liberado,
    emStandBy: situacao.emStandBy,
    semCobranca: job.jobOriginalId !== null,
  })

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
            {situacao.motivoStandBy && <Campo rotulo="Motivo do stand by">{situacao.motivoStandBy}</Campo>}
            {job.pedidoCompra && <Campo rotulo="Pedido de compra">{job.pedidoCompra}</Campo>}
          </div>

          <BlocoPrazos job={job} />

          <RegistroDePrazo linhas={job.historicoDePrazo} />

          {faixas}

          {semCobranca.bloco}

          {mudancaNoPedido.bloco}

          {revisto && (
            <span className="nota-celula">
              Valor revisto com o documento final em {formatarData(dataDeInstante(revisto.em))}: de{' '}
              {formatarDinheiro(revisto.de, orc.moeda)} para {formatarDinheiro(revisto.para, orc.moeda)}.
            </span>
          )}

          {blocos.map((b) => (
            <Bloco
              key={b.id}
              bloco={b}
              tj={textoDoTjNoResumo(
                blocosDoTj.filter((x) => x.itemId === b.id),
                job.tjs,
              )}
            />
          ))}

          {orc.obs && (
            <Campo rotulo="Observações para a execução">
              <span style={{ whiteSpace: 'pre-line' }}>{orc.obs}</span>
            </Campo>
          )}

          <BotaoFinanceiroDoJob jobId={job.job.id} />

          {(botaoCancelar || podeMudar || mudancaNoPedido.botaoTirar) && (
            <div className="ficha-acoes">
              <span className="espaco" />
              {botaoCancelar}
              {mudancaNoPedido.botaoTirar}
              {podeMudar && orc.id && <BotaoMudarPedido aoClicar={() => aoCriado(orc.id as string, true)} />}
            </div>
          )}
        </div>
      </Janela>

      {janelaConferir}
      {janelaCancelar}
      {semCobranca.janela}
      {mudancaNoPedido.janela}
    </>
  )
}

export function Campo({ rotulo, children }: { rotulo: string; children: ReactNode }) {
  return (
    <div>
      <span className="nota-celula linha-celula">{rotulo}</span>
      {children}
    </div>
  )
}

/** `tj`: o texto do TJ do serviço (só leitura); nulo quando o serviço não pede TJ ou a tela tem os campos. */
export function Bloco({ bloco, tj = null }: { bloco: BlocoDoResumo; tj?: string | null }) {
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
          {tj && <Campo rotulo="TJ">{tj}</Campo>}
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
