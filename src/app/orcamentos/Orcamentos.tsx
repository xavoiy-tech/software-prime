import { useDeferredValue, useMemo, useState } from 'react'
import { Navigate } from 'react-router'
import { FRASE_A_FATURAR, ListasAFaturar } from '@/app/financeiro/ListasAFaturar'
import { useAFaturar } from '@/app/financeiro/useAFaturar'
import { BotaoLiberar } from '@/app/jobs/BotaoLiberar'
import { EtiquetaSemCobranca } from '@/app/jobs/EtiquetaSemCobranca'
import { JanelaDoJob } from '@/app/jobs/JanelaDoJob'
import { ResumoDoJob } from '@/app/jobs/ResumoDoJob'
import { useLiberacao } from '@/app/jobs/useLiberacao'
import {
  Botao,
  CampoSelecao,
  CampoTexto,
  Carregando,
  type Coluna,
  Etiqueta,
  EtiquetaStatus,
  FalhaAoCarregar,
  Prazo,
  Tabela,
} from '@/app/ui'
import { dataDeInstante, hoje } from '@/domain/diasUteis'
import { formatarData, formatarDataCurta, formatarDinheiro } from '@/domain/formato'
import { comercialDoJobAusente, mapaDeAusencia, podeLiberarNoResumo } from '@/domain/job/liberacao'
import { numeroDoJobOriginal } from '@/domain/job/semCobranca'
import { avisosPorJob } from '@/domain/job/valorNovoDoFornecedor'
import { paraValidar } from '@/domain/orcamento/gravacao'
import {
  ABAS_DO_ORCAMENTO,
  type AbaDoOrcamento,
  buscarEOrdenarOrcamentos,
  contarPorAba,
  type EntradaDaLista,
  entregaDoOrcamento,
  type LinhaDaLista,
  linhaDaLista,
  ORDENS_DOS_ORCAMENTOS,
  type OrdemDosOrcamentos,
  ordenarPorNumero,
  totalDaLinha,
} from '@/domain/orcamento/lista'
import { indicadoresDaAbaOrcamentos, type OrcamentoParaPainel } from '@/domain/painel'
import { useAuth } from '@/lib/auth'
import { useClientes } from '@/lib/clientes'
import { usePessoas } from '@/lib/equipe'
import { useCriacaoRecenteDosOrcamentos, useJobsParaIndicadores } from '@/lib/indicadoresOrcamentos'
import {
  useCatalogoDeIdiomas,
  useJobsDosOrcamentos,
  useOrcamentosDaLista,
  useParametrosDaLista,
} from '@/lib/listaOrcamentos'
import { useJobsComMudancaAguardando, useValoresAConfirmar } from '@/lib/mudancaDoJob'
import { falhouAoCarregar } from './formulario/carregamento'
import { IndicadoresDoDia } from './IndicadoresDoDia'
import { JanelaOrcamento } from './JanelaOrcamento'
import { NumeracaoOrcamentos, ProximosNumeros } from './NumeracaoOrcamentos'

/** Os cinco filtros da lista mais "A faturar" (T-86 C), que mostra as duas listas de emissão no lugar da tabela. */
type FiltroDaTela = AbaDoOrcamento | 'a_faturar'

const VAZIO_POR_ABA: Record<AbaDoOrcamento, string> = {
  pendentes: 'Nenhum orçamento pendente.',
  aguardando: 'Nenhum orçamento aguardando aprovação.',
  aprovados: 'Nenhum orçamento aprovado.',
  disponiveis: 'Nenhum job disponível para liberar.',
  liberados: 'Nenhum job liberado.',
}

/**
 * Aba Orçamentos (T-53, N-21): lista em abas, com o status calculado, e o card da numeração. Coordenação, comercial
 * e financeiro leem (a RLS garante no banco); o ajuste da numeração é só da coordenação e do comercial. Os botões
 * de enviar, arquivar e reabrir são da N-26; o formulário, da N-22; os indicadores do dia, da N-66.
 */
export function Orcamentos() {
  const { pessoa } = useAuth()
  const perfil = pessoa?.perfil
  const permitido = perfil === 'coordenacao' || perfil === 'comercial' || perfil === 'financeiro'
  const orcamentos = useOrcamentosDaLista()
  const clientes = useClientes()
  const pessoas = usePessoas()
  const idiomas = useCatalogoDeIdiomas()
  const parametros = useParametrosDaLista()
  const jobs = useJobsDosOrcamentos()
  // Marca "aguardando cliente" (T-162 C2): falha na leitura só tira a marca, não a lista.
  const comMudanca = useJobsComMudancaAguardando(permitido).data
  const valoresAConfirmar = useValoresAConfirmar(permitido).data
  const liberacao = useLiberacao()
  const aFaturar = useAFaturar()
  const criacao = useCriacaoRecenteDosOrcamentos()
  const jobsDoDia = useJobsParaIndicadores()
  const [filtro, setFiltro] = useState<FiltroDaTela>('pendentes')
  const [busca, setBusca] = useState('')
  const [ordem, setOrdem] = useState<OrdemDosOrcamentos>('numero')
  /** Formulário aberto: `{ id: null }` = orçamento novo. */
  const [aberto, setAberto] = useState<{ id: string | null } | null>(null)
  /** Job cujo resumo está aberto (linha aprovada). */
  const [resumoDoJob, setResumoDoJob] = useState<string | null>(null)
  /** Job recém-criado aberto pelo "Alocar agora" (T-116; só a coordenação vê o botão). */
  const [jobParaAlocar, setJobParaAlocar] = useState<string | null>(null)

  const diaDeHoje = hoje()

  const linhas = useMemo(() => {
    if (!orcamentos.data || !clientes.data || !pessoas.data || !idiomas.data || !parametros.data || !jobs.data)
      return null
    const cliente = new Map(clientes.data.map((c) => [c.id, c]))
    const consultor = new Map(pessoas.data.map((p) => [p.id, p.nome]))
    const equipe = mapaDeAusencia(pessoas.data, diaDeHoje)
    const ctx = {
      catalogo: idiomas.data,
      padroesCartorio: parametros.data.padroesCartorio,
      hoje: diaDeHoje,
      semRespostaDias: parametros.data.semRespostaDias,
    }
    const aConfirmar = avisosPorJob(valoresAConfirmar ?? [])
    const resultado: LinhaDaLista[] = []
    for (const { orcamento: o, totaisPorOpcao } of orcamentos.data) {
      if (o.id === null) continue
      const c = o.clienteId ? cliente.get(o.clienteId) : undefined
      const jobDoOrcamento = jobs.data.get(o.id)
      const entrada: EntradaDaLista = {
        id: o.id,
        numero: o.numero,
        numeroLegado: o.numeroLegado,
        validar: paraValidar(o, {
          cliente: c ? { nome: c.nome, tipo: c.tipo } : null,
          nomeDoSolicitante: c?.solicitantes.find((s) => s.id === o.solicitanteId)?.nome ?? null,
          temJob: jobs.data.has(o.id),
        }),
        consultorNome: o.consultorId ? (consultor.get(o.consultorId) ?? null) : null,
        moeda: o.moeda,
        recebidoEm: o.recebidoEm,
        enviadoEm: o.marcos.enviadoEm,
        entrega: entregaDoOrcamento(o),
        totaisPorOpcao,
        previa: o.previa,
        documentoFinalEm: o.marcos.documentoFinalEm,
        documentoFinalNoJobEm: jobs.data.get(o.id)?.documentoFinalRecebidoEm ?? null,
        valorRevisto: o.marcos.valorRevisto !== null,
        consultorId: o.consultorId,
        atendenteDoClienteId: c?.atendenteId ?? null,
        comercialDoJobAusente: comercialDoJobAusente({ donos: [o.consultorId, c?.atendenteId ?? null], equipe }),
        job: jobDoOrcamento
          ? {
              id: jobDoOrcamento.id,
              prontoMarcado: jobDoOrcamento.prontoEm !== null,
              liberadoEm: jobDoOrcamento.liberadoEm,
              cancelado: jobDoOrcamento.canceladoEm !== null,
              standByDesde: jobDoOrcamento.standByDesde,
              motivoStandBy: jobDoOrcamento.motivoStandBy,
              valor: jobDoOrcamento.valor,
              opcaoNumero: jobDoOrcamento.opcaoNumero,
              mudancaAguardando: comMudanca?.has(jobDoOrcamento.id) ?? false,
              valorAConfirmar: aConfirmar.get(jobDoOrcamento.id) ?? null,
            }
          : null,
      }
      const linha = linhaDaLista(entrada, ctx)
      if (linha) resultado.push(linha)
    }
    return ordenarPorNumero(resultado)
  }, [
    orcamentos.data,
    clientes.data,
    pessoas.data,
    idiomas.data,
    parametros.data,
    jobs.data,
    comMudanca,
    valoresAConfirmar,
    diaDeHoje,
  ])

  /**
   * Orçamentos internos de trabalho sem cobrança (T-120), com o job de onde partem: levam a marca ao lado do número e
   * ficam fora dos números de orçamentos do dia (não são orçamento de cliente; o job ligado continua contando como job).
   */
  const semCobranca = useMemo(
    () =>
      new Map(
        (orcamentos.data ?? []).flatMap(({ orcamento: o }) =>
          o.jobOriginalId && o.id ? [[o.id, o.jobOriginalId]] : [],
        ),
      ),
    [orcamentos.data],
  )

  const criadoEmPorOrcamento = criacao.data
  const jobsParaIndicadores = jobsDoDia.data
  const indicadores = useMemo(() => {
    if (!linhas || !criadoEmPorOrcamento || !jobsParaIndicadores) return null
    const orcamentosDoPainel: OrcamentoParaPainel[] = linhas
      .filter((l) => !semCobranca.has(l.id))
      .map((l) => ({
        id: l.id,
        numero: l.numeroOrdem,
        moeda: l.moeda,
        // O orçado é a conta do pedido, como na Visão Geral e no Resumo do ano; a linha mostra o valor do job.
        total: totalDaLinha(l.valoresDoPedido),
        status: l.status,
        // Fora da janela de leitura o orçamento não é de hoje: um instante antigo qualquer.
        criadoEm: criadoEmPorOrcamento.get(l.id) ?? '2000-01-01T12:00:00Z',
        recebidoEm: l.recebidoEm,
        importado: false,
      }))
    return indicadoresDaAbaOrcamentos({ orcamentos: orcamentosDoPainel, jobs: jobsParaIndicadores, hoje: diaDeHoje })
  }, [linhas, criadoEmPorOrcamento, jobsParaIndicadores, diaDeHoje, semCobranca])

  const aba: AbaDoOrcamento = filtro === 'a_faturar' ? 'liberados' : filtro
  // A lista só é refeita quando muda a aba, a busca ou a ordem; a busca "atrasa" um pouco para a digitação não travar.
  const buscaAdiada = useDeferredValue(busca)
  const naAba = useMemo(
    () =>
      buscarEOrdenarOrcamentos(
        (linhas ?? []).filter((l) => l.abas.includes(aba)),
        buscaAdiada,
        ordem,
        aba === 'liberados',
      ),
    [linhas, aba, buscaAdiada, ordem],
  )

  if (pessoa && !permitido) return <Navigate to="/" replace />
  const consultas = [orcamentos, clientes, pessoas, idiomas, parametros, jobs]
  // Só a falta do dado tira a tela (e as janelas junto); releitura que falha vira aviso (T-130).
  if (falhouAoCarregar(consultas)) return <FalhaAoCarregar mensagem="Não foi possível carregar os orçamentos." />
  if (!linhas) return <Carregando />

  /** O número do JOB original (não o do orçamento: os contadores são diferentes), achado pelo id. */
  const numeroDoOriginal = (orcamentoId: string) =>
    numeroDoJobOriginal(semCobranca.get(orcamentoId), jobs.data?.values() ?? [])
  const contagem = contarPorAba(linhas)
  const mostraEntrega = aba === 'aprovados' || aba === 'disponiveis' || aba === 'liberados'
  const pessoaId = pessoa?.id ?? null

  async function marcarComoLiberado(l: LinhaDaLista) {
    // Liberado, a linha passa para a aba "Liberados".
    if (l.jobId && (await liberacao.liberar(l.jobId, l.standByDesde))) setFiltro('liberados')
  }

  const colunas: Coluna<LinhaDaLista>[] = [
    {
      id: 'numero',
      titulo: 'Nº',
      celula: (l) => (
        <>
          <b>{l.numero}</b>
          {semCobranca.has(l.id) && <EtiquetaSemCobranca numero={numeroDoOriginal(l.id)} />}
          {l.previa && l.aba === 'pendentes' && (
            <span className="nota-celula" title="Orçamento feito com documento ainda não definitivo">
              <span className="linha-celula">prévia</span>
            </span>
          )}
        </>
      ),
    },
    {
      id: 'cliente',
      titulo: 'Cliente',
      celula: (l) => (
        <>
          {l.clienteNome}
          {l.consultorNome && (
            <span className="nota-celula">
              <span className="linha-celula">{l.consultorNome}</span>
            </span>
          )}
        </>
      ),
    },
    {
      id: 'servico',
      titulo: 'Serviço',
      celula: (l) => (
        <>
          {l.servico || '—'}
          {l.idiomas && (
            <span className="nota-celula">
              <span className="linha-celula">{l.idiomas}</span>
            </span>
          )}
        </>
      ),
    },
    { id: 'criado', titulo: 'Criado em', celula: (l) => formatarData(l.recebidoEm) },
    ...(mostraEntrega
      ? [
          {
            id: 'entrega',
            titulo: 'Entrega',
            celula: (l: LinhaDaLista) => (
              <Prazo
                data={l.entrega.data}
                hora={l.entrega.hora}
                tipo={l.entrega.tipo === 'data' ? undefined : (l.entrega.tipo ?? undefined)}
                hoje={diaDeHoje}
              />
            ),
          },
        ]
      : []),
    {
      id: 'valor',
      titulo: 'Valor',
      numerica: true,
      celula: (l) => (
        <>
          {l.valores.map((v) => (
            <span key={v.opcao ?? 0} className="linha-celula">
              {v.opcao !== null && <span className="nota">Opção {v.opcao}: </span>}
              {/* Orçamento ainda sem valor não é "R$ 0,00"; no trabalho sem cobrança o zero é o valor mesmo. */}
              {v.valor === null || (v.valor === 0 && !l.jobId && !semCobranca.has(l.id))
                ? '—'
                : formatarDinheiro(v.valor, l.moeda)}
            </span>
          ))}
        </>
      ),
    },
    {
      id: 'status',
      titulo: 'Status',
      celula: (l) => (
        <span className="nota-celula">
          <span className="linha-celula">
            {/* O interno ainda não aprovado não tem status de orçamento (nada falta; só aprovar ou descartar). */}
            {(!semCobranca.has(l.id) || l.jobId !== null) && (
              <EtiquetaStatus status={l.statusNaLista} title={l.falta ?? undefined} />
            )}
            {l.valorEstimado && (
              <>
                {' '}
                <Etiqueta tom="alerta" title="O valor do fornecedor ainda é uma estimativa">
                  valor estimado
                </Etiqueta>
              </>
            )}
          </span>
          {l.liberadoEm && (
            <span className="linha-celula">liberado em {formatarDataCurta(dataDeInstante(l.liberadoEm))}</span>
          )}
          {l.aguardandoCliente && <span className="linha-celula">aguardando cliente</span>}
          {l.valorAConfirmar && <span className="linha-celula">{l.valorAConfirmar}</span>}
          {l.liberacao && podeLiberarNoResumo({ perfil: perfil ?? null, pessoaId, job: l.liberacao }) && (
            <span className="linha-celula">
              <BotaoLiberar
                jobId={l.jobId ?? ''}
                tamanho="linha"
                disabled={liberacao.gravando}
                aoLiberar={() => void marcarComoLiberado(l)}
              />
            </span>
          )}
          {l.valorRevisto && <span className="linha-celula">valor revisto com o documento final</span>}
          {l.aguardandoDocumentoFinal && (
            <span className="linha-celula">
              <Etiqueta>aguardando documento final</Etiqueta>
            </span>
          )}
          {l.semRespostaDias > 0 && (
            <span className="linha-celula">
              <Etiqueta tom="atraso">sem resposta há {l.semRespostaDias} dias</Etiqueta>
            </span>
          )}
        </span>
      ),
    },
  ]

  return (
    <>
      <div className="cabecalho-tela">
        <h1>Orçamentos</h1>
        {(perfil === 'coordenacao' || perfil === 'comercial') && (
          <Botao variante="primario" onClick={() => setAberto({ id: null })}>
            + Novo orçamento
          </Botao>
        )}
      </div>
      {consultas.some((c) => c.isError) && (
        <p className="erro" role="alert">
          Não foi possível atualizar os orçamentos.
        </p>
      )}
      {liberacao.erro && (
        <p className="erro" role="alert">
          {liberacao.erro}
        </p>
      )}
      <JanelaOrcamento
        orcamentoId={aberto?.id ?? null}
        aberta={aberto !== null}
        aoFechar={() => setAberto(null)}
        aoAlocarAgora={(jobId) => {
          setAberto(null)
          setJobParaAlocar(jobId)
        }}
      />

      {indicadores && <IndicadoresDoDia indicadores={indicadores} />}

      <div className="filtros">
        <fieldset className="filtros-etiquetas">
          <legend className="so-leitor">Mostrar</legend>
          {ABAS_DO_ORCAMENTO.map((a) => (
            <Botao
              key={a.aba}
              tamanho="pequeno"
              variante={filtro === a.aba ? 'primario' : 'neutro'}
              aria-pressed={filtro === a.aba}
              onClick={() => setFiltro(a.aba)}
            >
              {contagem[a.aba] > 0 ? `${a.rotulo} (${contagem[a.aba]})` : a.rotulo}
            </Botao>
          ))}
          <Botao
            tamanho="pequeno"
            variante={filtro === 'a_faturar' ? 'primario' : 'neutro'}
            aria-pressed={filtro === 'a_faturar'}
            onClick={() => setFiltro('a_faturar')}
          >
            {aFaturar.dados && aFaturar.dados.quantidade > 0 ? `A faturar (${aFaturar.dados.quantidade})` : 'A faturar'}
          </Botao>
        </fieldset>
        {filtro !== 'a_faturar' && (
          <>
            <CampoTexto
              rotulo="Buscar orçamento, cliente, serviço ou consultor"
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
            />
            <CampoSelecao
              rotulo="Ordenar por"
              value={ordem}
              onChange={(e) => setOrdem(e.target.value as OrdemDosOrcamentos)}
              opcoes={ORDENS_DOS_ORCAMENTOS.map((o) => ({ valor: o.ordem, rotulo: o.rotulo }))}
            />
          </>
        )}
        {(perfil === 'coordenacao' || perfil === 'comercial') && <ProximosNumeros />}
      </div>

      {filtro === 'a_faturar' && <ListasDeFaturar faturar={aFaturar} aoAbrirJob={setResumoDoJob} />}

      {filtro !== 'a_faturar' && (
        <section className="card bloco">
          <Tabela
            colunas={colunas}
            linhas={naAba}
            chave={(l) => l.id}
            aoClicarLinha={(l) => {
              // Orçamento aprovado abre o resumo do job (protótipo `vOrc`); os demais, a ficha do orçamento.
              const job = l.liberacao ? jobs.data?.get(l.id) : undefined
              if (job) setResumoDoJob(job.id)
              else setAberto({ id: l.id })
            }}
            vazio={busca.trim() ? 'Nenhum orçamento encontrado nesta aba para essa busca.' : VAZIO_POR_ABA[aba]}
          />
        </section>
      )}

      {(perfil === 'coordenacao' || perfil === 'comercial') && <NumeracaoOrcamentos />}
      {resumoDoJob && <ResumoDoJob jobId={resumoDoJob} aoFechar={() => setResumoDoJob(null)} />}
      {jobParaAlocar && <JanelaDoJob jobId={jobParaAlocar} aoFechar={() => setJobParaAlocar(null)} />}
    </>
  )
}

/** O filtro "A faturar": a frase, e as duas listas quando carregam. */
function ListasDeFaturar({
  faturar,
  aoAbrirJob,
}: {
  faturar: ReturnType<typeof useAFaturar>
  aoAbrirJob: (jobId: string) => void
}) {
  if (faturar.erro && !faturar.dados) return <FalhaAoCarregar mensagem="Não foi possível carregar os jobs a faturar." />
  if (!faturar.dados) return <Carregando />
  return (
    <>
      <p className="nota">{FRASE_A_FATURAR}</p>
      <ListasAFaturar dados={faturar.dados} aoAbrirJob={aoAbrirJob} />
    </>
  )
}
