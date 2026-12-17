import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useMemo, useRef, useState } from 'react'
import { BotaoFinanceiroDoJob } from '@/app/financeiro/BotaoFinanceiroDoJob'
import { JanelaOrcamento } from '@/app/orcamentos/JanelaOrcamento'
import { Botao, Etiqueta, EtiquetaEtapa, Janela, Prazo, useAviso } from '@/app/ui'
import { type StatusJob, statusDoJob } from '@/domain/andamento'
import { type Calendario, hoje } from '@/domain/diasUteis'
import type { Perfil } from '@/domain/equipe'
import { type DadosExecutores, type ListaExecutores, msgSemFornecedor } from '@/domain/executores'
import type { JobParaFila } from '@/domain/fila'
import { formatarData } from '@/domain/formato'
import {
  abaInicial,
  abasDoJob,
  aplicarRevisorFinaliza,
  avisoMesmaPessoa,
  consultaDoExecutor,
  criarParciaisDaEtapa,
  definirArquivosDaParte,
  definirExecutor,
  definirHora,
  definirPalavrasDaParte,
  definirPrazo,
  desfazerDivisaoDaEtapa,
  dividirEtapa,
  type EstadoDaAlocacao,
  estadoInicial,
  estadoParaAndamento,
  etapaNaAba,
  etiquetasDeStatus,
  type ItemDaAlocacao,
  type LinhaDaAlocacao,
  linhasDaAlocacao,
  marcarRevisaoParalela,
  marcarRevisorFinaliza,
  moverEtapa,
  moverParteDaEtapa,
  mudancasDaAlocacao,
  podeEditarAlocacao,
  removerParteDaEtapa,
  semMudancas,
  siglaEmDestaque,
  validarAlocacao,
} from '@/domain/job/alocacao'
import { externosComTrabalho } from '@/domain/job/cancelamento'
import {
  type AcaoDeConclusao,
  acoesDeConclusao,
  andamentoComMarcas,
  avisoDeJaConcluidas,
  type ContextoDaConclusao,
  caixaDaEtapaDividida,
  caixaDaParte,
  camposDaConclusao,
  comMarca,
  conferirAntesDeEnviar,
  continuaParado,
  digitadoDasAcoes,
  linhasComMarcas,
  type Marcas,
  MSG_PARTE_ALTERADA,
  marcasDepoisDaEdicao,
  marcasDepoisDaLeitura,
} from '@/domain/job/conclusao'
import {
  botoesDeCorrecao,
  MSG_CORRECAO_CRIADA,
  MSG_CORRECAO_DESFEITA,
  MSG_SALVE_ANTES_DA_CORRECAO,
} from '@/domain/job/correcao'
import { type DesfazerDaParte, desfazerDaParte } from '@/domain/job/desfazerConclusao'
import {
  dadosDosExecutores,
  jobDaAlocacao,
  listaDaParte,
  ordemPadraoDe,
  situacaoDaLeitura,
} from '@/domain/job/janelaDoJob'
import { nomeDaPasta } from '@/domain/job/jobCriado'
import { jobParaFila } from '@/domain/job/leitura'
import type { JobParaLiberacao } from '@/domain/job/liberacao'
import { liberacaoDoJob } from '@/domain/job/lista'
import type { PalavrasDigitadas } from '@/domain/job/meusServicos'
import { podeMudarOPedido } from '@/domain/job/mudanca'
import { pedidoPendente, perfilMexeNosPrazos, prazoClienteVisivel } from '@/domain/job/prazos'
import { blocosDoResumo } from '@/domain/job/resumo'
import {
  avisoDaParada,
  mensagemDoSalvo,
  type Parada,
  parada,
  pararPeloStandBy,
  passosDoSalvar,
} from '@/domain/job/salvarDaJanela'
import {
  acaoDoStandBy,
  erroDoStandBy,
  informacoesDoStandBy,
  mensagemDaSaida,
  planoDeSaida,
  podeMexerNoStandBy,
  STANDBY_ENCERRADO,
  type StandByNaJanela,
  type StandByRelido,
  situacaoDoStandBy,
  standByAoAbrir,
  standByDepoisDaLeitura,
} from '@/domain/job/standby'
import type { CatalogoDoTj, TjUsado } from '@/domain/job/tj'
import { type CatalogoIdiomas, nomeDoIdioma } from '@/domain/orcamento/item'
import { etapaDividida } from '@/domain/trabalho'
import { useAuth } from '@/lib/auth'
import { useClientes } from '@/lib/clientes'
import { type LeitorDoJob, lerDisponiveis, registrarDisponiveis } from '@/lib/disponiveis'
import { useCapacidades, useFuncoes, usePessoas, useTiposEtapa } from '@/lib/equipe'
import { useExternos } from '@/lib/externos'
import { useCalendario } from '@/lib/feriados'
import { useNotaEmVigorDoJob } from '@/lib/financeiro'
import {
  chaveDoJob,
  desfazerCorrecao,
  entrarStandBy,
  type JobDoResumo,
  lerJob,
  pedirCorrecaoAoTradutor,
  sairStandBy,
  salvarAlocacao,
  salvarConclusoes,
  useEtapasQueExigemPalavras,
  useIdiomasRaros,
  useJob,
  useTiposDeEtapa,
} from '@/lib/jobs'
import { useCatalogoDeIdiomas } from '@/lib/listaOrcamentos'
import { useDesfazerConclusao, useReler } from '@/lib/meusServicos'
import { ErroDoOrcamento } from '@/lib/orcamentoFuncoes'
import { salvarTj, useCatalogoDoTj, useTjsUsados } from '@/lib/tj'
import { BlocoPrazos } from './BlocoPrazos'
import { BlocoStandBy } from './BlocoStandBy'
import { BotaoMudarPedido } from './BotaoMudarPedido'
import { JanelaDesfazerConclusao } from './JanelaDesfazerConclusao'
import { LinhaDaEtapa } from './LinhaDaEtapa'
import { PainelDeParciais, type PedidoDeParciais } from './PainelDeParciais'
import { Bloco, Campo } from './ResumoDoJob'
import { useAprovacaoDoCliente } from './useAprovacaoDoCliente'
import { useCustosDaJanela } from './useCustosDaJanela'
import { useFaixasDoJob } from './useFaixasDoJob'
import { useMudancaNoJob } from './useMudancaNoJob'
import { useSemCobranca } from './useSemCobranca'
import { useTjDaJanela } from './useTjDaJanela'

interface Props {
  jobId: string
  aoFechar: () => void
}

/**
 * Janela do job (T-70, N-38): a coordenação escolhe executor, prazo e hora de cada etapa, muda a ordem, marca "o
 * revisor também finaliza" e "revisão em paralelo", e salva só o que mudou (`salvar_alocacao` confere a versão de
 * cada linha: nada de "o último a salvar vence"). Divide etapas por arquivo, cria parciais, ajusta, reordena, remove
 * e desfaz partes (T-71), tudo gravado no mesmo "Salvar". Também deixa o job em stand by e o tira (T-73) e marca,
 * desmarca e corrige as etapas concluídas, com as palavras obrigatórias (T-72). Job liberado ou cancelado abre só
 * para ver. As regras ficam em `alocacao.ts`, `conclusao.ts` e `standby.ts`; aqui só se desenha e se chama.
 */
export function JanelaDoJob({ jobId, aoFechar }: Props) {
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
      <JanelaDoJobLido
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
  aoCriado: (orcamentoId: string, mudarPedido?: boolean) => void
}

function JanelaDoJobLido({ jobId, aoFechar, aoAbrirJob, aoCriado }: PropsLido) {
  const job = useJob(jobId, true)
  const marcas = useTiposDeEtapa()
  const tipos = useTiposEtapa()
  const exigem = useEtapasQueExigemPalavras()
  const clientes = useClientes()
  const pessoas = usePessoas()
  const externos = useExternos(false)
  const capacidades = useCapacidades(true)
  const funcoes = useFuncoes()
  const idiomas = useIdiomasRaros()
  const catalogo = useCatalogoDeIdiomas()
  const idiomasDoTj = useCatalogoDoTj()
  const usadosDoTj = useTjsUsados()

  const outras = [
    marcas,
    tipos,
    exigem,
    clientes,
    pessoas,
    externos,
    capacidades,
    funcoes,
    idiomas,
    catalogo,
    idiomasDoTj,
    usadosDoTj,
  ]
  // O job só vale lido nesta abertura (nunca a cópia guardada no navegador); as listas de apoio podem vir da cópia.
  // Guarda de qual job já houve leitura boa: dali em diante, falha de releitura não desmonta o formulário.
  const [carregado, setCarregado] = useState<string | null>(null)
  const leitura = situacaoDaLeitura({
    dados: job.data,
    lidaNestaAbertura: job.isFetchedAfterMount,
    erro: job.isError,
    jaCarregado: carregado === jobId,
  })
  if (leitura === 'pronta' && carregado !== jobId) setCarregado(jobId)
  const falhou = leitura === 'erro' || outras.some((c) => c.isError && c.data === undefined)

  if (
    falhou ||
    leitura !== 'pronta' ||
    !job.data ||
    !marcas.data ||
    !tipos.data ||
    !exigem.data ||
    !clientes.data ||
    !pessoas.data ||
    !externos.data ||
    !capacidades.data ||
    !funcoes.data ||
    !idiomas.data ||
    !catalogo.data ||
    !idiomasDoTj.data ||
    !usadosDoTj.data
  ) {
    return (
      <Janela aberta aoFechar={aoFechar} titulo="Job">
        {falhou ? (
          <p className="erro">Não foi possível carregar o job.</p>
        ) : leitura === 'nao_encontrado' ? (
          <p className="erro">Job não encontrado.</p>
        ) : (
          <p className="nota">Carregando…</p>
        )}
      </Janela>
    )
  }

  const j = job.data
  const tipoDoExecutor = new Map(
    pessoas.data.map((p) => [p.id, p.tipo === 'EXT' ? ('EXT' as const) : ('INT' as const)]),
  )
  const tiposEtapa = marcas.data
  const exigemPalavras = exigem.data
  const filaDe = (lido: JobDoResumo) => jobParaFila({ ...lido.leitura, tiposEtapa, tipoDoExecutor })
  const fila = filaDe(j)
  const blocos = blocosDoResumo(j.orcamento.itens, j.numero, catalogo.data)
  const cliente = clientes.data.find((c) => c.id === j.clienteId) ?? null

  return (
    <Conteudo
      job={j}
      fila={fila}
      desatualizado={job.isError || outras.some((c) => c.isError)}
      lerFila={filaDe}
      lerAlocacao={(lido) =>
        jobDaAlocacao({
          fila: filaDe(lido),
          versoes: lido.versoes,
          exigemPalavras,
          arquivosContados: lido.arquivosContados,
          palavrasPorParte: lido.palavrasPorParte,
          partesComHistorico: lido.partesComHistorico,
          itens: lido.itensDaAlocacao,
          blocos,
        })
      }
      blocos={blocos}
      clienteNome={cliente?.nome ?? ''}
      liberacao={liberacaoDoJob(fila, j.paraLiberar)}
      solicitante={
        cliente?.solicitantes.find((s) => s.id === j.orcamento.solicitanteId)?.nome ?? j.orcamento.solicitanteNome
      }
      prazo={{ data: fila.prazo, hora: fila.prazoHora, tipo: j.prazoTipo === 'data' ? null : j.prazoTipo }}
      dados={dadosDosExecutores({
        pessoas: pessoas.data,
        externos: externos.data,
        tiposEtapa: tipos.data,
        capacidades: capacidades.data,
        funcoes: funcoes.data,
        idiomas: idiomas.data,
      })}
      ordemPadrao={ordemPadraoDe(tipos.data)}
      catalogo={catalogo.data}
      idiomasDoTj={idiomasDoTj.data}
      usadosDoTj={usadosDoTj.data}
      aoFechar={aoFechar}
      aoAbrirJob={aoAbrirJob}
      aoCriado={aoCriado}
    />
  )
}

interface ConteudoProps {
  job: JobDoResumo
  /** O job lido, no formato da fila (o custo do fornecedor lê daqui). */
  fila: JobParaFila
  /** A última atualização automática falhou: o que está na tela pode estar atrasado. */
  desatualizado: boolean
  /** Lido ao abrir e depois de gravar: atualizações do banco não apagam o que está sendo digitado. */
  lerAlocacao: (lido: JobDoResumo) => ReturnType<typeof jobDaAlocacao>
  /** O job no formato da fila, para o aviso "disponível para você" (T-80). */
  lerFila: (lido: JobDoResumo) => JobParaFila
  blocos: ReturnType<typeof blocosDoResumo>
  clienteNome: string
  /** O job como está gravado agora: decide os botões da liberação. */
  liberacao: JobParaLiberacao
  solicitante: string | null
  prazo: { data: string | null; hora: string | null; tipo: 'ideal' | 'fatal' | null }
  dados: DadosExecutores
  ordemPadrao: (etapaCod: string) => number
  catalogo: CatalogoIdiomas
  /** Idiomas que pedem TJ e os que só pedem perto da assinatura (T-75). */
  idiomasDoTj: CatalogoDoTj
  /** TJs usados em todos os jobs, para sugerir e avisar repetido. */
  usadosDoTj: readonly TjUsado[]
  aoFechar: () => void
  aoAbrirJob: (jobId: string) => void
  aoCriado: (orcamentoId: string, mudarPedido?: boolean) => void
}

/** O que a janela leu do job. Só muda quando a própria janela grava e relê. */
interface Foto {
  inicial: EstadoDaAlocacao
  /** A FIN do revisor já aparece com quem vai ser gravado (revisão do PR #62, detalhe 2). */
  aberto: EstadoDaAlocacao
  periodos: JobDoResumo['periodosDeStandBy']
  /** Prazo de entrega, para o botão "Prorrogar". */
  prazo: string | null
  /** Quando e por quem cada parte foi concluída, por id da parte. */
  concluidasEm: JobDoResumo['concluidasEm']
  concluidasPor: JobDoResumo['concluidasPor']
}

/** O job lido de novo e o que a janela passa a editar. */
interface Releitura {
  lido: JobDoResumo
  foto: Foto
  standBy: StandByRelido
}

/** Dica do botão "Desfazer conclusão" enquanto a janela tem alteração que ainda não foi salva (T-181). */
const MSG_SALVE_ANTES_DE_DESFAZER = 'Salve ou descarte as alterações antes'
const MSG_RELEITURA = 'A gravação foi feita, mas não foi possível reler o job. Feche e abra de novo.'
const MSG_FERIADOS_CARREGANDO = 'Os feriados ainda estão carregando. Tente de novo.'

function Conteudo({
  job,
  fila,
  desatualizado,
  lerAlocacao,
  lerFila,
  blocos,
  clienteNome,
  liberacao,
  solicitante,
  prazo,
  dados,
  ordemPadrao,
  catalogo,
  idiomasDoTj,
  usadosDoTj,
  aoFechar,
  aoAbrirJob,
  aoCriado,
}: ConteudoProps) {
  const { pessoa } = useAuth()
  const perfil: Perfil | null = pessoa?.perfil ?? null
  const { avisar } = useAviso()
  const qc = useQueryClient()
  const nomeDaPessoa = new Map(dados.pessoas.map((p) => [p.id, p.nome]))
  const { faixas, janelaConferir, botaoPronto, botaoCancelar, janelaCancelar } = useFaixasDoJob({
    job,
    perfil,
    clienteNome,
    liberacao,
    aoDesfazer: aoFechar,
    externosComTrabalho: externosComTrabalho(
      fila.etapas.flatMap((e) =>
        e.partes.map((p) => ({
          executorId: p.executorId,
          executorNome: (p.executorId && nomeDaPessoa.get(p.executorId)) || '—',
          executorExterno: p.executorExterno,
          iniciadaEm: p.iniciadaEm,
          concluidaEm: p.concluidaEm,
          etapaRemovida: e.removida === true,
        })),
      ),
    ),
    aoCancelado: aoFechar,
  })

  function fotografar(lido: JobDoResumo): Foto {
    const inicial = estadoInicial(lerAlocacao(lido))
    return {
      inicial,
      aberto: aplicarRevisorFinaliza(inicial),
      periodos: lido.periodosDeStandBy,
      prazo: lido.job.prazo,
      concluidasEm: lido.concluidasEm,
      concluidasPor: lido.concluidasPor,
    }
  }

  // O lido fica parado enquanto a janela está aberta: é a versão que vai junto ao salvar (R14).
  const [foto, setFoto] = useState<Foto>(() => fotografar(job))
  const { inicial, aberto } = foto
  const [atual, setAtual] = useState<EstadoDaAlocacao>(aberto)
  const lidos = useMemo(
    () => new Map(inicial.etapas.flatMap((e) => e.partes.map((p) => [p.id, p.executorId] as const))),
    [inicial],
  )
  const base = inicial.base
  const abas = useMemo(() => abasDoJob(base.etapas, base.itens), [base])
  const [aba, setAba] = useState<string | null>(() => abaInicial(abas))
  const ocupado = useRef(false)
  const [gravando, setGravando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)

  const calendario = useCalendario()
  const cal: Calendario | undefined = calendario.pronto ? calendario.calendario : undefined
  const standBy = situacaoDoStandBy(foto.periodos)
  // Caixa e motivo com o que a pessoa viu gravado; a cópia em `standByRef` vale no meio de um Salvar.
  const [naJanela, setNaJanela] = useState(() => standByAoAbrir(standBy))
  const standByRef = useRef(naJanela)
  const { marcado, motivo } = naJanela
  function mudarStandBy(novo: StandByNaJanela) {
    standByRef.current = novo
    setNaJanela(novo)
  }
  const [erroMotivo, setErroMotivo] = useState<string | null>(null)
  const blocoDoStandBy = useRef<HTMLElement>(null)
  const acao = acaoDoStandBy(naJanela.visto, marcado, motivo)

  const editavel = podeEditarAlocacao(perfil, base)
  const mexeNoStandBy = podeMexerNoStandBy(perfil, base)
  const pessoasPorId = new Map(dados.pessoas.map((p) => [p.id, p]))
  const custos = useCustosDaJanela({
    job,
    fila,
    pessoas: dados.pessoas,
    perfil,
    executoresNaTela: new Map(atual.etapas.flatMap((e) => e.partes.map((p) => [p.id, p.executorId] as const))),
  })
  const aprovacaoDoCliente = useAprovacaoDoCliente({ fila, pessoas: dados.pessoas, perfil, pagas: custos.pagas })

  // Marcas e palavras ficam fora do estado da alocação: sobrevivem à releitura e a um erro ao salvar.
  const [marcas, setMarcas] = useState<Marcas>(() => new Map())
  const [digitado, setDigitado] = useState<PalavrasDigitadas>({})
  const [campoComErro, setCampoComErro] = useState<string | null>(null)
  const [focar, setFocar] = useState<{ chave: string } | null>(null)
  // Painéis "Parciais" abertos, por etapa (T-71 R7): abrir outro não apaga o que foi digitado. E o aviso das etapas
  // seguintes que ficaram sem as parciais (R8).
  const [pedidosDeParciais, setPedidosDeParciais] = useState<ReadonlyMap<string, PedidoDeParciais>>(() => new Map())
  const [avisoDasParciais, setAvisoDasParciais] = useState<string | null>(null)
  const raiz = useRef<HTMLDivElement>(null)
  const relerServicos = useReler()
  const desfazerNoBanco = useDesfazerConclusao()
  const notaEmVigor = useNotaEmVigorDoJob(job.job.id, perfil === 'coordenacao')
  // Conclusão a desfazer (T-181): a parte escolhida e a recusa do banco, mostrada na própria janela de confirmação.
  const [desfazendo, setDesfazendo] = useState<{ parteId: string; erro: string | null } | null>(null)
  useEffect(() => {
    if (focar) raiz.current?.querySelector<HTMLInputElement>(`[data-chave="${focar.chave}"]`)?.focus()
  }, [focar])

  function contextoDe(f: Foto, caixaMarcada: boolean): ContextoDaConclusao {
    return {
      perfil,
      pessoaId: pessoa?.id ?? null,
      pessoas: pessoasPorId,
      parado: continuaParado(situacaoDoStandBy(f.periodos).emStandBy, caixaMarcada),
      concluidasEm: f.concluidasEm,
    }
  }
  const contexto = contextoDe(foto, marcado)
  const pedido = acoesDeConclusao(inicial, atual, marcas, digitado, contexto)

  // R5: o status e a caixa da etapa já mostram o que o "Salvar" vai deixar.
  const vista = andamentoComMarcas(inicial, atual, marcas, contexto)
  const status = statusDoJob(vista)
  const etiquetas = etiquetasDeStatus(vista.etapas, ordemPadrao, base.itens.length)
  // Etapa com "concluído" marcado ou desmarcado e não salvo não oferece Dividir nem Parciais (T-72 §6).
  const linhas = linhasComMarcas(linhasDaAlocacao(atual), atual, marcas)
  const aviso = avisoMesmaPessoa(atual)
  const erros = new Map(validarAlocacao(atual).map((e) => [e.parteId, e.mensagem]))
  // TJ (T-75): as etapas como ficam depois do Salvar decidem se já é hora; o executor escolhido agora decide o livro.
  const tj = useTjDaJanela({
    job,
    perfil,
    idiomasDoTj,
    catalogo,
    usados: usadosDoTj,
    etapasDaVista: vista.etapas,
    etapasDaTela: estadoParaAndamento(atual).etapas,
    aba,
  })
  // Mudança só por botão (↑↓) também conta: o Esc avisa antes de perder o que não foi salvo.
  const alterado =
    tj.alterado ||
    !semMudancas(mudancasDaAlocacao(aberto, atual)) ||
    acao !== 'nada' ||
    !pedido.ok ||
    pedido.valor.length > 0 ||
    [...pedidosDeParciais.values()].some((p) => p.texto.trim() !== '')
  const pasta = nomeDaPasta(job.numero, job.orcamento.numero ?? job.orcamento.numeroLegado ?? '', clienteNome || null)
  const semCobranca = useSemCobranca({
    job,
    perfil,
    blocos,
    aoCriado,
    // Sair para outro job perderia o que ainda não foi salvo aqui.
    aoAbrirJob: (id) => {
      if (alterado) avisar('Salve ou descarte as alterações antes de abrir outro job.')
      else aoAbrirJob(id)
    },
  })

  const podeMudarPedido = podeMudarOPedido({
    perfil,
    desfeito: false,
    cancelado: base.cancelado,
    liberado: base.liberado,
    emStandBy: base.emStandBy,
  })

  // Mudança no pedido (T-162 C2): grava na hora, fora do "Salvar"; com alteração não salva os botões ficam desligados.
  const mudancaNoPedido = useMudancaNoJob({
    jobId: job.job.id,
    orcamentoId: job.orcamento.id ?? null,
    perfil,
    cancelado: base.cancelado,
    liberado: base.liberado,
    emStandBy: base.emStandBy,
    semCobranca: job.jobOriginalId !== null,
    desligado: alterado || gravando,
    aoMudar: () => {
      // As etapas do que saiu (ou as novas do "Cliente aprovou") vêm do banco.
      void reler()
        .then(() => atualizarTelas())
        .catch(() => setErro(MSG_RELEITURA))
    },
  })

  // Os botões de correção valem sobre o que está gravado; com alteração não salva ficam desligados.
  const correcoes = botoesDeCorrecao(base.etapas, dados.pessoas, {
    perfil,
    jobLiberado: base.liberado,
    jobCancelado: base.cancelado,
    emStandBy: base.emStandBy,
  })

  // "Desfazer conclusão" (T-181): só a coordenação, sobre o que está gravado. Com alteração não salva, desligado.
  const desfazeres = new Map<string, DesfazerDaParte>(
    linhas.flatMap((l) =>
      l.partes.map((p) => {
        const executorId = lidos.get(p.id) ?? null
        const executor = executorId ? pessoasPorId.get(executorId) : undefined
        return [
          p.id,
          desfazerDaParte({
            fila,
            notaEmVigor,
            concluidasPor: foto.concluidasPor,
            parteId: p.id,
            perfil,
            quemDesfazId: pessoa?.id ?? null,
            pagas: custos.pagas,
            aprovadas: aprovacaoDoCliente.aprovadas,
            executor:
              executor && executorId ? { id: executorId, nome: executor.nome, interno: executor.tipo === 'INT' } : null,
            rotuloDaParte: l.dividida && p.rotulo ? p.rotulo : null,
          }),
        ] as const
      }),
    ),
  )
  const desfazendoAgora = desfazendo ? desfazeres.get(desfazendo.parteId) : undefined
  const podeDesfazerAgora = desfazendoAgora?.oferece === true && desfazendoAgora.motivos.length === 0
  // O job mudou por baixo (a parte já foi reaberta, ou algo passou a impedir): a janela de confirmação fecha, e o botão
  // mostra o motivo. Sem isso ela reabriria sozinha quando o motivo sumisse.
  useEffect(() => {
    if (desfazendo && !podeDesfazerAgora && !gravando) setDesfazendo(null)
  }, [desfazendo, podeDesfazerAgora, gravando])

  function limparErro() {
    setErro(null)
    setCampoComErro(null)
  }

  function mudar(f: (e: EstadoDaAlocacao) => EstadoDaAlocacao) {
    limparErro()
    setAvisoDasParciais(null)
    const novo = f(atual)
    setAtual(novo)
    // Trocar o executor descarta a marca ainda não salva.
    setMarcas((m) => marcasDepoisDaEdicao(m, atual, novo))
  }

  /** Abre o painel "Parciais" da etapa, com o primeiro arquivo do item e "usar nas etapas seguintes" marcado. */
  function abrirParciais(etapaId: string) {
    limparErro()
    if (pedidosDeParciais.has(etapaId)) return
    const etapa = base.etapas.find((e) => e.id === etapaId)
    const arquivos = base.itens.find((i) => i.id === etapa?.itemId)?.arquivos ?? []
    guardarPedido({ etapaId, arquivoId: arquivos[0]?.id ?? '', texto: '', replicar: true, erro: null })
  }

  function guardarPedido(p: PedidoDeParciais) {
    setPedidosDeParciais((m) => new Map(m).set(p.etapaId, p))
  }

  function fecharParciais(etapaIds: readonly string[]) {
    setPedidosDeParciais((m) => new Map([...m].filter(([id]) => !etapaIds.includes(id))))
  }

  /** "Criar parciais" (R7, R8): troca as partes na tela; nada vai ao banco antes do "Salvar". */
  function criarParciais(p: PedidoDeParciais) {
    const { etapaId, arquivoId, texto, replicar } = p
    const r = criarParciaisDaEtapa(atual, etapaId, arquivoId, texto.split('\n'), replicar, marcas)
    if (!r.ok) {
      guardarPedido({ ...p, erro: r.erro })
      return
    }
    mudar(() => r.valor.estado)
    // A etapa que recebeu as parciais não tem mais o que preencher no painel dela.
    fecharParciais(linhasDaAlocacao(r.valor.estado).flatMap((l) => (l.dividida ? [l.id] : [])))
    setAvisoDasParciais(r.valor.avisoDeFora)
    avisar(r.valor.mensagem)
  }

  function marcarConclusao(parteId: string, valor: boolean) {
    limparErro()
    setMarcas((m) => comMarca(m, inicial, parteId, valor))
  }

  function digitar(chave: string, texto: string) {
    limparErro()
    setDigitado((d) => ({ ...d, [chave]: texto }))
  }

  /** Palavras faltando ou inválidas: mostra a aba da etapa e leva ao campo. Nada é gravado (R6). */
  function apontarCampo(falha: { erro: string; parteId: string; chave: string }) {
    setErro(falha.erro)
    setCampoComErro(falha.chave)
    const etapa = base.etapas.find((e) => e.partes.some((p) => p.id === falha.parteId))
    if (etapa && !etapaNaAba(etapa.itemId, aba)) setAba(etapa.itemId)
    setFocar({ chave: falha.chave })
  }

  /** Antes de gravar qualquer coisa: os horários da alocação e o motivo do stand by. */
  function podeGravar(): boolean {
    if (erros.size > 0) {
      setErro([...new Set(erros.values())].join(' '))
      return false
    }
    const falhaTj = tj.conferir()
    if (falhaTj) {
      setErro(falhaTj.erro)
      if (!etapaNaAba(falhaTj.itemId, aba)) setAba(falhaTj.itemId)
      return false
    }
    const falta = mexeNoStandBy ? erroDoStandBy(marcado, motivo) : null
    if (falta) {
      setErroMotivo(falta)
      blocoDoStandBy.current?.querySelector<HTMLInputElement>('input[type="text"]')?.focus()
      return false
    }
    return true
  }

  function atualizarTelas() {
    void qc.invalidateQueries({ queryKey: ['jobs'] })
    void qc.invalidateQueries({ queryKey: ['orcamentos', 'indicadores'] })
    // O que foi concluído ou desmarcado sai de "Meus serviços" ou volta para lá.
    void relerServicos()
  }

  async function gravar(passos: () => Promise<void>) {
    ocupado.current = true
    setGravando(true)
    limparErro()
    try {
      await passos()
    } catch (e) {
      // O que foi digitado fica na tela; a mensagem do banco já vem em português.
      setErro(e instanceof Error ? e.message : 'Não foi possível concluir. Tente de novo.')
      // Um primeiro passo pode já ter sido gravado: as telas de trás releem.
      atualizarTelas()
    }
    ocupado.current = false
    setGravando(false)
  }

  /** Relê o job depois de gravar e passa a editar sobre o que está no banco (versões novas). */
  async function reler(): Promise<Releitura> {
    const lido = await lerJob(job.job.id).catch(() => null)
    if (!lido) throw new Error(MSG_RELEITURA)
    qc.setQueryData(chaveDoJob(job.job.id), lido)
    const nova = fotografar(lido)
    setFoto(nova)
    setAtual(nova.aberto)
    setMarcas((m) => marcasDepoisDaLeitura(m, nova.inicial))
    tj.aposLer(lido)
    const relido = standByDepoisDaLeitura(standByRef.current, situacaoDoStandBy(nova.periodos))
    mudarStandBy(relido.janela)
    return { lido, foto: nova, standBy: relido }
  }

  /**
   * Pedir correção e desfazer (T-76) gravam na hora, fora do "Salvar", e só com a janela sem alteração (os botões ficam
   * desligados). Depois do pedido relê o job (o status e as etapas vêm do banco); com a versão velha também relê, para
   * mostrar o que está gravado. Um único ponto depois do sucesso: telas de trás e aviso "disponível" (T-80).
   */
  async function corrigir(passo: () => Promise<string>) {
    if (ocupado.current || alterado) return
    const jobId = job.job.id
    const ler: LeitorDoJob = async () => {
      const lido = await lerJob(jobId)
      return lido ? lerFila(lido) : null
    }
    await gravar(async () => {
      const antes = await lerDisponiveis(ler)
      let gravou = false
      try {
        let mensagem: string
        try {
          mensagem = await passo()
        } catch (e) {
          if (e instanceof ErroDoOrcamento && e.alteradoPorOutraPessoa) await reler().catch(() => null)
          throw e
        }
        gravou = true
        await reler()
        atualizarTelas()
        avisar(mensagem)
      } finally {
        if (gravou) void registrarDisponiveis({ jobId, antes, ler, quemAgiu: pessoa?.id ?? null })
      }
    })
  }

  /**
   * "Desfazer conclusão" (T-181): grava na hora, fora do "Salvar", depois da confirmação. O banco confere tudo de novo
   * (quem, pagamento, etapa seguinte, job liberado); a recusa aparece na própria janela de confirmação. Não pede o aviso
   * "disponível para você": o banco já avisa o executor que a conclusão foi desfeita.
   */
  async function confirmarDesfazer() {
    if (!desfazendo || ocupado.current || alterado) return
    const { parteId } = desfazendo
    ocupado.current = true
    setGravando(true)
    setDesfazendo({ parteId, erro: null })
    try {
      await desfazerNoBanco(parteId)
      await reler()
      atualizarTelas()
      setDesfazendo(null)
      avisar('Conclusão desfeita.')
    } catch (e) {
      setDesfazendo({ parteId, erro: e instanceof Error ? e.message : 'Não foi possível desfazer. Tente de novo.' })
      // Recusa costuma ser a tela atrasada: relê para mostrar o que está gravado.
      await reler().catch(() => null)
      atualizarTelas()
    }
    ocupado.current = false
    setGravando(false)
  }

  /** As versões lidas: a parte da revisão para pedir, a etapa de correção para desfazer. */
  const pedirCorrecao = (etapaId: string) =>
    corrigir(async () => {
      const etapa = base.etapas.find((e) => e.id === etapaId)
      const parte = etapa?.partes[0]
      if (!etapa || !parte) throw new Error('Etapa não encontrada.')
      // Revisão dividida por documento: o pedido vale para o serviço inteiro e leva a versão de todas as partes.
      await pedirCorrecaoAoTradutor(
        parte.id,
        parte.atualizadoEm,
        etapaDividida(etapa) ? etapa.partes.map((p) => ({ id: p.id, atualizadoEm: p.atualizadoEm })) : undefined,
      )
      return MSG_CORRECAO_CRIADA
    })

  const desfazerRodada = (etapaId: string) =>
    corrigir(async () => {
      const etapa = base.etapas.find((e) => e.id === etapaId)
      if (!etapa) throw new Error('Etapa não encontrada.')
      await desfazerCorrecao(etapa.id, etapa.atualizadoEm)
      return MSG_CORRECAO_DESFEITA
    })

  const quemConcluiu = (f: Foto) => ({
    concluidasPor: f.concluidasPor,
    contexto: contextoDe(f, standByRef.current.marcado),
  })

  /**
   * Confere se outra pessoa mexeu nas partes entre o que estava na tela e o lido (`f`). Se mexeu, os números que iam
   * ser gravados ficam nos campos e o aviso volta para quem chamou.
   */
  function conferirEnvio(naTela: EstadoDaAlocacao, f: Foto, acoes: readonly AcaoDeConclusao[]) {
    const r = conferirAntesDeEnviar(naTela, f.inicial.base, acoes, quemConcluiu(f))
    if (!r.ok) setDigitado((d) => ({ ...d, ...digitadoDasAcoes(acoes) }))
    return r
  }

  /** Grava um lote de conclusões (tudo ou nada). Com aviso = outra pessoa mexeu, e o Salvar para aqui. */
  async function enviarConclusoes(
    naTela: EstadoDaAlocacao,
    f: Foto,
    acoes: readonly AcaoDeConclusao[],
  ): Promise<Parada | null> {
    const conferido = conferirEnvio(naTela, f, acoes)
    if (!conferido.ok) return { aviso: conferido.aviso, standByDescartado: false }
    let gravadas: { concluidas: number }
    try {
      gravadas = await salvarConclusoes(job.job.id, conferido.acoes)
    } catch (e) {
      if (!(e instanceof ErroDoOrcamento && e.alteradoPorOutraPessoa)) throw e
      // Relê para mostrar o que está gravado; o próximo Salvar leva a versão nova.
      const nova = await reler().catch(() => null)
      if (!nova) throw e
      const r = conferirEnvio(naTela, nova.foto, acoes)
      return parada(r.ok ? MSG_PARTE_ALTERADA : r.aviso, nova)
    }
    if (gravadas.concluidas >= acoes.filter((a) => a.acao === 'concluir').length) return null
    // O banco ignorou o que outra pessoa acabou de concluir: o número daqui não foi gravado.
    const nova = await reler()
    setDigitado((d) => ({ ...d, ...digitadoDasAcoes(acoes) }))
    const aviso = avisoDeJaConcluidas(acoes, gravadas.concluidas, nova.foto.inicial.base, quemConcluiu(nova.foto))
    return aviso ? parada(aviso, nova) : null
  }

  async function salvar() {
    // Job liberado não muda a alocação, mas aceita o TJ (T-75 R12).
    if (ocupado.current || (!editavel && !tj.temCampos) || !podeGravar()) return
    if (!pedido.ok) {
      apontarCampo(pedido)
      return
    }
    // Sem os feriados não se calcula a saída: nada é gravado.
    if (acao === 'sair' && !cal) {
      setErro(calendario.erro ? `${calendario.erro} Nada foi salvo.` : MSG_FERIADOS_CARREGANDO)
      return
    }
    const mudancas = mudancasDaAlocacao(inicial, atual)
    // O stand by só entra na lista se a pessoa mexeu nele, a partir do que ela viu. A ordem vem do domínio.
    const mudancasDoTj = tj.mudancas()
    const passos = passosDoSalvar(!semMudancas(mudancas), acao, pedido.valor, mudancasDoTj.length > 0)
    if (passos.length === 0) {
      aoFechar()
      return
    }
    const { periodoId } = standBy
    const naTela = atual
    await gravar(async () => {
      let releitura: Releitura | null = null
      let gravou = false
      let saida: string | null = null
      // Aviso "disponível para você" (T-80): o "antes" é lido do banco agora, e o aviso sai mesmo que o Salvar pare
      // no meio (o que foi gravado conta). Entrar em stand by não libera nada. Falha ao avisar não atrapalha (R8).
      const jobId = job.job.id
      const ler: LeitorDoJob = async () => {
        const lido = await lerJob(jobId)
        return lido ? lerFila(lido) : null
      }
      const libera = passos.some((p) => p.tipo === 'alocacao' || p.tipo === 'conclusoes' || p.tipo === 'sair')
      const antes = libera ? await lerDisponiveis(ler) : null
      try {
        for (const [i, passo] of passos.entries()) {
          const restantes = passos.slice(i)
          const parar = (p: Parada) => {
            setErro(avisoDaParada(p, saida, restantes))
            atualizarTelas()
          }
          try {
            // Relê o que este Salvar acabou de gravar; a saída do stand by sempre calcula sobre o gravado agora.
            if (gravou || (passo.tipo === 'sair' && !releitura)) {
              releitura = await reler()
              gravou = false
              const aviso = pararPeloStandBy(releitura.standBy, restantes)
              if (aviso) return parar({ aviso, standByDescartado: true })
            }
            if (passo.tipo === 'alocacao') await salvarAlocacao(job.job.id, mudancas)
            if (passo.tipo === 'tj') {
              try {
                await salvarTj(job.job.id, mudancasDoTj)
              } catch (e) {
                // A alocação já foi gravada: relê para o próximo Salvar levar as versões novas, qualquer que seja a recusa.
                // O que foi digitado continua na tela.
                await reler().catch(() => null)
                throw e
              }
            }
            if (passo.tipo === 'conclusoes') {
              const p = await enviarConclusoes(naTela, releitura?.foto ?? foto, passo.acoes)
              if (p) return parar(p)
            }
            if (passo.tipo === 'sair' && releitura && cal && periodoId) {
              const { lido } = releitura
              const periodo = lido.periodosDeStandBy.find((p) => p.id === periodoId)
              if (!periodo) throw new Error(MSG_RELEITURA)
              const dia = hoje()
              const plano = planoDeSaida({
                inicio: periodo.inicio,
                prorrogados: periodo.diasUteisProrrogados,
                hoje: dia,
                cal,
                prazo: lido.job.prazo,
                prazoCliente: lido.prazoCliente,
                partes: lido.partesParaStandBy,
              })
              saida = mensagemDaSaida(await sairStandBy(periodoId, dia, plano))
              mudarStandBy(STANDBY_ENCERRADO)
            }
            if (passo.tipo === 'entrar') await entrarStandBy(job.job.id, motivo, null)
            if (passo.tipo === 'mudar_motivo') await entrarStandBy(job.job.id, motivo, periodoId)
            gravou = true
          } catch (e) {
            // Com o stand by já encerrado, o erro sozinho esconderia isso.
            if (!saida || !(e instanceof Error)) throw e
            throw new Error(avisoDaParada({ aviso: e.message, standByDescartado: false }, saida, restantes))
          }
        }
      } finally {
        if (libera) void registrarDisponiveis({ jobId, antes, ler, quemAgiu: pessoa?.id ?? null })
      }
      atualizarTelas()
      avisar(saida ?? mensagemDoSalvo(passos))
      aoFechar()
    })
  }

  const diaDeHoje = hoje()
  // Os prazos e o registro vêm do job lido agora: mudar o prazo não depende do "Salvar" nem apaga o que foi digitado.
  const prazoCliente = prazoClienteVisivel({
    prazo: job.job.prazo,
    prazoCliente: job.prazoCliente,
    podeMexer: perfilMexeNosPrazos(perfil),
    haPedido: pedidoPendente(job.historicoDePrazo) !== null,
    perfil,
  })

  return (
    <>
      <Janela
        aberta
        aoFechar={aoFechar}
        alterado={alterado}
        titulo={
          <span className="orc-titulo">
            {pasta}
            <EtiquetaDoStatus codigo={status.codigo} tipo={status.tipo} />
          </span>
        }
      >
        <div className="ficha-campos" ref={raiz}>
          {(prazo.data || solicitante || prazoCliente) && (
            <div className="grade-form">
              {prazo.data && (
                <Campo rotulo="Prazo de entrega">
                  <Prazo
                    data={prazo.data}
                    hora={prazo.hora}
                    tipo={prazo.tipo ?? undefined}
                    concluido={base.liberado || base.cancelado}
                    standBy={base.emStandBy}
                    motivoStandBy={base.motivoStandBy ?? undefined}
                    hoje={hoje()}
                  />
                </Campo>
              )}
              {prazoCliente && <Campo rotulo="Prazo para o cliente">{formatarData(prazoCliente)}</Campo>}
              {solicitante && <Campo rotulo="Solicitante">{solicitante}</Campo>}
            </div>
          )}

          {faixas}

          {semCobranca.bloco}

          {mudancaNoPedido.bloco}

          {blocos.map((b) => (
            <Bloco key={b.id} bloco={b} />
          ))}

          {job.orcamento.obs && (
            <Campo rotulo="Observações para a execução">
              <span style={{ whiteSpace: 'pre-line' }}>{job.orcamento.obs}</span>
            </Campo>
          )}

          <section className="aloc-status" aria-label="Status">
            <span className="processos">
              {etiquetas.map((s) => (
                <span key={s} className={siglaEmDestaque(s, status) ? 'proc atual' : 'proc'}>
                  <EtiquetaEtapa sigla={s} title={s === 'ALC' ? 'A alocar' : undefined} />
                </span>
              ))}
            </span>
          </section>

          <BlocoStandBy
            ref={blocoDoStandBy}
            editavel={mexeNoStandBy}
            marcado={marcado}
            motivo={motivo}
            erroMotivo={erroMotivo}
            motivoGravado={standBy.motivoStandBy}
            informacoes={cal ? informacoesDoStandBy(foto.periodos, diaDeHoje, cal) : []}
            erroDoCalendario={foto.periodos.length > 0 ? calendario.erro : null}
            // Com a caixa desmarcada o job está para sair: o Salvar já adia tudo, sem "Prorrogar".
            historico={job.historicoDePrazo}
            gravando={gravando}
            aoMarcar={(v) => {
              limparErro()
              setErroMotivo(null)
              mudarStandBy({ ...naJanela, marcado: v })
            }}
            aoMotivo={(v) => {
              setErro(null)
              setErroMotivo(null)
              mudarStandBy({ ...naJanela, motivo: v })
            }}
          />

          <BlocoPrazos job={job} />

          {abas.length > 0 && (
            <fieldset className="filtros-etiquetas">
              <legend className="so-leitor">Serviço</legend>
              {abas.map((a) => (
                <Botao
                  key={a.itemId ?? 'todos'}
                  tamanho="pequeno"
                  variante={aba === a.itemId ? 'primario' : 'neutro'}
                  aria-pressed={aba === a.itemId}
                  onClick={() => setAba(a.itemId)}
                >
                  {a.rotulo}
                  {a.abertas ? <b> · {a.abertas}</b> : null}
                </Botao>
              ))}
            </fieldset>
          )}

          {tj.conteudo}

          {linhas.length === 0 ? (
            <p className="nota-celula">Este job não tem etapas.</p>
          ) : (
            <ul className="aloc-linhas">
              {linhas
                .filter((l) => etapaNaAba(l.itemId, aba))
                .map((l) => {
                  const item = base.itens.find((i) => i.id === l.itemId)
                  const { listas, semFornecedor } = listasDaLinha(l, item, pessoasPorId, dados, lidos)
                  const caixas = l.partes.flatMap((p) => {
                    const caixa = caixaDaParte(inicial, atual, marcas, contexto, p.id)
                    return caixa ? [[p.id, caixa] as const] : []
                  })
                  const campos = l.partes.map(
                    (p) => [p.id, camposDaConclusao(inicial, atual, marcas, contexto, p.id)] as const,
                  )
                  const pedidoDaEtapa = pedidosDeParciais.get(l.id)
                  const painel =
                    editavel && l.podeParciais && pedidoDaEtapa ? (
                      <PainelDeParciais
                        sigla={l.etapaCod}
                        arquivos={item?.arquivos ?? []}
                        pedido={pedidoDaEtapa}
                        aoMudar={guardarPedido}
                        aoCriar={() => criarParciais(pedidoDaEtapa)}
                        aoCancelar={() => fecharParciais([l.id])}
                      />
                    ) : null
                  return (
                    <LinhaDaEtapa
                      key={l.id}
                      linha={l}
                      destino={l.destinoIdioma ? nomeDoIdioma(catalogo, l.destinoIdioma) : null}
                      listas={listas}
                      semFornecedor={semFornecedor}
                      erros={erros}
                      editavel={editavel}
                      conclusao={{
                        caixas: new Map(caixas),
                        daEtapa: l.dividida ? caixaDaEtapaDividida(inicial, atual, marcas, contexto, l.id) : null,
                        campos: new Map(campos),
                        digitado,
                        comErro: campoComErro,
                        gravando,
                        aoMarcar: marcarConclusao,
                        aoDigitar: digitar,
                      }}
                      custos={custos.naLinha}
                      correcao={
                        correcoes.has(l.id)
                          ? {
                              botoes: correcoes.get(l.id) ?? { pedir: false, desfazer: false },
                              desligado: gravando || alterado,
                              motivoDesligado: alterado ? MSG_SALVE_ANTES_DA_CORRECAO : null,
                              aoPedir: () => void pedirCorrecao(l.id),
                              aoDesfazer: () => void desfazerRodada(l.id),
                            }
                          : undefined
                      }
                      desfazer={
                        perfil === 'coordenacao'
                          ? {
                              daParte: desfazeres,
                              desligado: gravando || alterado,
                              motivoDesligado: alterado ? MSG_SALVE_ANTES_DE_DESFAZER : null,
                              aoPedir: (parteId) => setDesfazendo({ parteId, erro: null }),
                            }
                          : undefined
                      }
                      painel={painel}
                      // R2: escolher o executor de etapa com 2 ou mais arquivos já divide por documento.
                      aoExecutor={(parteId, id) => mudar((e) => definirExecutor(e, parteId, id, { dividir: true }))}
                      aoPrazo={(parteId, v) => mudar((e) => definirPrazo(e, parteId, v))}
                      aoHora={(parteId, v) => mudar((e) => definirHora(e, parteId, v))}
                      aoMover={(etapaId, d) => mudar((e) => moverEtapa(e, etapaId, d))}
                      aoRevisorFinaliza={(etapaId, v) => mudar((e) => marcarRevisorFinaliza(e, etapaId, v))}
                      aoParalela={(etapaId, v) => mudar((e) => marcarRevisaoParalela(e, etapaId, v))}
                      aoDividir={(etapaId) => mudar((e) => dividirEtapa(e, etapaId))}
                      aoParciais={abrirParciais}
                      aoDesfazer={(etapaId) => mudar((e) => desfazerDivisaoDaEtapa(e, etapaId))}
                      aoMoverParte={(parteId, d) => mudar((e) => moverParteDaEtapa(e, parteId, d))}
                      aoRemoverParte={(parteId) => mudar((e) => removerParteDaEtapa(e, parteId))}
                      aoArquivos={(parteId, t) => mudar((e) => definirArquivosDaParte(e, parteId, t))}
                      aoPalavras={(parteId, t) => mudar((e) => definirPalavrasDaParte(e, parteId, t))}
                    />
                  )
                })}
            </ul>
          )}

          {custos.dosServicos}

          {aprovacaoDoCliente.bloco}

          <BotaoFinanceiroDoJob jobId={job.job.id} />

          {avisoDasParciais && <p className="aviso-texto">{avisoDasParciais}</p>}

          {aviso && <p className="aviso-texto">{aviso}</p>}

          {(desatualizado || custos.falhou) && (
            <p className="aviso-texto" role="status">
              Não foi possível atualizar o job. O que você preencheu continua aqui.
            </p>
          )}

          {erro && (
            <p className="erro" role="alert">
              {erro}
            </p>
          )}

          {(editavel || tj.temCampos || botaoPronto || botaoCancelar || podeMudarPedido) && (
            <div className="ficha-acoes">
              {botaoPronto}
              {botaoCancelar}
              {podeMudarPedido && job.orcamento.id && (
                <BotaoMudarPedido aoClicar={() => aoCriado(job.orcamento.id as string, true)} />
              )}
              {mudancaNoPedido.botaoTirar}
              <span className="espaco" />
              {(editavel || tj.temCampos) && (
                <Botao variante="primario" disabled={gravando} onClick={() => void salvar()}>
                  Salvar
                </Botao>
              )}
            </div>
          )}
        </div>
      </Janela>

      {desfazendo && desfazendoAgora?.oferece && podeDesfazerAgora && (
        <JanelaDesfazerConclusao
          servico={desfazendoAgora.servico}
          confirmacao={desfazendoAgora.confirmacao}
          enviando={gravando}
          erro={desfazendo.erro}
          aoConfirmar={() => void confirmarDesfazer()}
          aoFechar={() => setDesfazendo(null)}
        />
      )}
      {janelaConferir}
      {janelaCancelar}
      {semCobranca.janela}
      {mudancaNoPedido.janela}
    </>
  )
}

/** Etiqueta do status no título, com a cor da etapa (mesmas cores da lista de jobs). */
export function EtiquetaDoStatus({ codigo, tipo }: Pick<StatusJob, 'codigo' | 'tipo'>) {
  if (tipo === 'cancelado') return <Etiqueta tom="mudo">Cancelado</Etiqueta>
  if (tipo === 'sem_etapas') return null
  const dica =
    tipo === 'a_alocar'
      ? 'A alocar'
      : tipo === 'stand_by'
        ? 'Stand by'
        : tipo === 'liberado'
          ? 'Liberado'
          : tipo === 'pronto'
            ? 'Disponível para liberar'
            : undefined
  return <EtiquetaEtapa sigla={codigo} title={dica} />
}

/** Lista de executores de cada parte da linha (R8) e a frase de tradução sem fornecedor no par. */
function listasDaLinha(
  linha: LinhaDaAlocacao,
  item: ItemDaAlocacao | undefined,
  pessoasPorId: ReadonlyMap<string, { tipo: 'INT' | 'EXT' }>,
  dados: DadosExecutores,
  lidos: ReadonlyMap<string, string | null>,
): { listas: Map<string, ListaExecutores>; semFornecedor: string | null } {
  const { atualId: _, ...consulta } = consultaDoExecutor(linha, item, pessoasPorId, null)
  // O escolhido agora e o que estava gravado ao abrir: quem saiu da lista continua nela enquanto a janela está aberta.
  const listas = new Map(
    linha.partes.map((p) => [p.id, listaDaParte(consulta, dados, [p.executorId, lidos.get(p.id) ?? null])] as const),
  )
  const semFornecedor =
    consulta.par && [...listas.values()].some((l) => l.semFornecedorDoPar)
      ? msgSemFornecedor(consulta.par, dados.idiomas)
      : null
  return { listas, semFornecedor }
}
