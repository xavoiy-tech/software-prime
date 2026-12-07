import { useQueryClient } from '@tanstack/react-query'
import { useMemo, useRef, useState } from 'react'
import { Botao, Etiqueta, EtiquetaEtapa, Janela, Prazo, useAviso } from '@/app/ui'
import { type StatusJob, statusDoJob } from '@/domain/andamento'
import { type Calendario, hoje } from '@/domain/diasUteis'
import type { Perfil } from '@/domain/equipe'
import { type DadosExecutores, type ListaExecutores, msgSemFornecedor } from '@/domain/executores'
import { formatarDataCurta } from '@/domain/formato'
import {
  abaInicial,
  abasDoJob,
  aplicarRevisorFinaliza,
  avisoMesmaPessoa,
  consultaDoExecutor,
  definirExecutor,
  definirHora,
  definirPrazo,
  type EstadoDaAlocacao,
  estadoInicial,
  estadoParaAndamento,
  etapaNaAba,
  etiquetasDeStatus,
  FRASE_STATUS_AUTOMATICO,
  type ItemDaAlocacao,
  type LinhaDaAlocacao,
  linhasDaAlocacao,
  MSG_ALOCACAO_SALVA,
  marcarRevisaoParalela,
  marcarRevisorFinaliza,
  moverEtapa,
  mudancasDaAlocacao,
  notaDoStatus,
  podeEditarAlocacao,
  semMudancas,
  siglaEmDestaque,
  validarAlocacao,
} from '@/domain/job/alocacao'
import {
  dadosDosExecutores,
  jobDaAlocacao,
  listaDaParte,
  ordemPadraoDe,
  situacaoDaLeitura,
} from '@/domain/job/janelaDoJob'
import { nomeDaPasta } from '@/domain/job/jobCriado'
import { jobParaFila } from '@/domain/job/leitura'
import { blocosDoResumo } from '@/domain/job/resumo'
import {
  acaoDoStandBy,
  erroDoStandBy,
  informacoesDoStandBy,
  mensagemDaSaida,
  planoDeSaida,
  podeMexerNoStandBy,
  prorrogacaoDisponivel,
  situacaoDoStandBy,
} from '@/domain/job/standby'
import { type CatalogoIdiomas, nomeDoIdioma } from '@/domain/orcamento/item'
import { useAuth } from '@/lib/auth'
import { useClientes } from '@/lib/clientes'
import { useCapacidades, useFuncoes, usePessoas, useTiposEtapa } from '@/lib/equipe'
import { useExternos } from '@/lib/externos'
import { useCalendario } from '@/lib/feriados'
import {
  chaveDoJob,
  entrarStandBy,
  type JobDoResumo,
  lerJob,
  prorrogarStandBy,
  sairStandBy,
  salvarAlocacao,
  useEtapasQueExigemPalavras,
  useIdiomasRaros,
  useJob,
  useTiposDeEtapa,
} from '@/lib/jobs'
import { useCatalogoDeIdiomas } from '@/lib/listaOrcamentos'
import { BlocoStandBy } from './BlocoStandBy'
import { LinhaDaEtapa } from './LinhaDaEtapa'
import { Bloco, Campo } from './ResumoDoJob'
import { useFaixasDoJob } from './useFaixasDoJob'

interface Props {
  jobId: string
  aoFechar: () => void
}

/**
 * Janela do job (T-70, N-38): a coordenação escolhe executor, prazo e hora de cada etapa, muda a ordem, marca "o
 * revisor também finaliza" e "revisão em paralelo", e salva só o que mudou (`salvar_alocacao` confere a versão de
 * cada linha: nada de "o último a salvar vence"). Também deixa o job em stand by e o tira (T-73). Job liberado ou
 * cancelado abre só para ver. As regras ficam em `alocacao.ts` e `standby.ts`; aqui só se desenha e se chama.
 */
export function JanelaDoJob({ jobId, aoFechar }: Props) {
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

  const outras = [marcas, tipos, exigem, clientes, pessoas, externos, capacidades, funcoes, idiomas, catalogo]
  // O job só vale lido nesta abertura (nunca a cópia guardada no navegador); as listas de apoio podem vir da cópia.
  const leitura = situacaoDaLeitura({
    dados: job.data,
    lidaNestaAbertura: job.isFetchedAfterMount,
    erro: job.isError,
  })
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
    !catalogo.data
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
      lerAlocacao={(lido) =>
        jobDaAlocacao({
          fila: filaDe(lido),
          versoes: lido.versoes,
          exigemPalavras,
          arquivosContados: lido.arquivosContados,
          itens: lido.itensDaAlocacao,
          blocos,
        })
      }
      blocos={blocos}
      clienteNome={cliente?.nome ?? ''}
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
      aoFechar={aoFechar}
    />
  )
}

interface ConteudoProps {
  job: JobDoResumo
  /** Lido ao abrir e depois de gravar: atualizações do banco não apagam o que está sendo digitado. */
  lerAlocacao: (lido: JobDoResumo) => ReturnType<typeof jobDaAlocacao>
  blocos: ReturnType<typeof blocosDoResumo>
  clienteNome: string
  solicitante: string | null
  prazo: { data: string | null; hora: string | null; tipo: 'ideal' | 'fatal' | null }
  dados: DadosExecutores
  ordemPadrao: (etapaCod: string) => number
  catalogo: CatalogoIdiomas
  aoFechar: () => void
}

/** O que a janela leu do job. Só muda quando a própria janela grava e relê. */
interface Foto {
  inicial: EstadoDaAlocacao
  /** A FIN do revisor já aparece com quem vai ser gravado (revisão do PR #62, detalhe 2). */
  aberto: EstadoDaAlocacao
  periodos: JobDoResumo['periodosDeStandBy']
  historico: JobDoResumo['historicoDePrazo']
  /** Prazo de entrega, para o botão "Prorrogar". */
  prazo: string | null
}

const MSG_RELEITURA = 'A gravação foi feita, mas não foi possível reler o job. Feche e abra de novo.'
const MSG_FERIADOS_CARREGANDO = 'Os feriados ainda estão carregando. Tente de novo.'

function Conteudo({
  job,
  lerAlocacao,
  blocos,
  clienteNome,
  solicitante,
  prazo,
  dados,
  ordemPadrao,
  catalogo,
  aoFechar,
}: ConteudoProps) {
  const { pessoa } = useAuth()
  const perfil: Perfil | null = pessoa?.perfil ?? null
  const { avisar } = useAviso()
  const qc = useQueryClient()
  const { faixas, janelaConferir } = useFaixasDoJob({ job, perfil, clienteNome, aoDesfazer: aoFechar })

  function fotografar(lido: JobDoResumo): Foto {
    const inicial = estadoInicial(lerAlocacao(lido))
    return {
      inicial,
      aberto: aplicarRevisorFinaliza(inicial),
      periodos: lido.periodosDeStandBy,
      historico: lido.historicoDePrazo,
      prazo: lido.job.prazo,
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
  const periodoAberto = foto.periodos.find((p) => p.id === standBy.periodoId)
  const [marcado, setMarcado] = useState(standBy.emStandBy)
  const [motivo, setMotivo] = useState(standBy.motivoStandBy ?? '')
  const [erroMotivo, setErroMotivo] = useState<string | null>(null)
  const blocoDoStandBy = useRef<HTMLElement>(null)
  const acao = acaoDoStandBy(standBy, marcado, motivo)

  const editavel = podeEditarAlocacao(perfil, base)
  const mexeNoStandBy = podeMexerNoStandBy(perfil, base)
  const vista = estadoParaAndamento(atual)
  const status = statusDoJob(vista)
  const etiquetas = etiquetasDeStatus(vista.etapas, ordemPadrao, base.itens.length)
  const notaStatus = notaDoStatus(status)
  const linhas = linhasDaAlocacao(atual)
  const aviso = avisoMesmaPessoa(atual)
  const erros = new Map(validarAlocacao(atual).map((e) => [e.parteId, e.mensagem]))
  // Mudança só por botão (↑↓) também conta: o Esc avisa antes de perder o que não foi salvo.
  const alterado = !semMudancas(mudancasDaAlocacao(aberto, atual)) || acao !== 'nada'
  const pessoasPorId = new Map(dados.pessoas.map((p) => [p.id, p]))
  const pasta = nomeDaPasta(job.numero, job.orcamento.numero ?? job.orcamento.numeroLegado ?? '', clienteNome || null)

  /** O que o botão "Prorrogar" faria no dia; nulo = sem botão. */
  function prorrogacaoNoDia(dia: string) {
    if (!cal || !periodoAberto) return null
    const { inicio, diasUteisProrrogados: prorrogados } = periodoAberto
    return prorrogacaoDisponivel({ inicio, prorrogados, hoje: dia, cal, prazo: foto.prazo })
  }

  function mudar(f: (e: EstadoDaAlocacao) => EstadoDaAlocacao) {
    setErro(null)
    setAtual((e) => f(e))
  }

  /** Antes de gravar qualquer coisa: os horários da alocação e o motivo do stand by. */
  function podeGravar(): boolean {
    if (erros.size > 0) {
      setErro([...new Set(erros.values())].join(' '))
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
  }

  async function gravar(passos: () => Promise<void>) {
    ocupado.current = true
    setGravando(true)
    setErro(null)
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
  async function reler(): Promise<JobDoResumo> {
    const lido = await lerJob(job.job.id).catch(() => null)
    if (!lido) throw new Error(MSG_RELEITURA)
    qc.setQueryData(chaveDoJob(job.job.id), lido)
    const nova = fotografar(lido)
    setFoto(nova)
    setAtual(nova.aberto)
    return lido
  }

  async function salvar() {
    if (ocupado.current || !editavel || !podeGravar()) return
    // Sem os feriados não se calcula a saída: nada é gravado.
    if (acao === 'sair' && !cal) {
      setErro(calendario.erro ? `${calendario.erro} Nada foi salvo.` : MSG_FERIADOS_CARREGANDO)
      return
    }
    const mudancas = mudancasDaAlocacao(inicial, atual)
    if (semMudancas(mudancas) && acao === 'nada') {
      aoFechar()
      return
    }
    const { periodoId } = standBy
    await gravar(async () => {
      // Primeiro a alocação, depois o stand by (T-73 D4). Se o segundo passo falhar, basta salvar de novo.
      let lido: JobDoResumo | null = null
      if (!semMudancas(mudancas)) {
        await salvarAlocacao(job.job.id, mudancas)
        if (acao !== 'nada') lido = await reler()
      }
      let mensagem = MSG_ALOCACAO_SALVA
      if (acao === 'entrar') await entrarStandBy(job.job.id, motivo, null)
      if (acao === 'mudar_motivo') await entrarStandBy(job.job.id, motivo, periodoId)
      if (acao === 'sair' && cal && periodoId) {
        // A conta é sobre o que está gravado agora, inclusive os prazos desta mesma gravação.
        lido ??= await reler()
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
        mensagem = mensagemDaSaida(await sairStandBy(periodoId, dia, plano))
      }
      atualizarTelas()
      avisar(mensagem)
      aoFechar()
    })
  }

  /** Adia só o prazo de entrega, na hora; antes grava o que estiver pendente na janela. */
  async function prorrogar() {
    const dia = hoje()
    const oferta = prorrogacaoNoDia(dia)
    const { periodoId } = standBy
    if (ocupado.current || !mexeNoStandBy || !oferta || !periodoId || !podeGravar()) return
    const mudancas = mudancasDaAlocacao(inicial, atual)
    await gravar(async () => {
      if (!semMudancas(mudancas)) {
        await salvarAlocacao(job.job.id, mudancas)
        await reler()
      }
      if (acao === 'mudar_motivo') await entrarStandBy(job.job.id, motivo, periodoId)
      await prorrogarStandBy(periodoId, dia, oferta)
      const lido = await reler()
      setMotivo(situacaoDoStandBy(lido.periodosDeStandBy).motivoStandBy ?? '')
      atualizarTelas()
      avisar(`Prazo prorrogado para ${formatarDataCurta(oferta.para)}.`)
    })
  }

  const diaDeHoje = hoje()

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
        <div className="ficha-campos">
          {(prazo.data || solicitante) && (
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
              {solicitante && <Campo rotulo="Solicitante">{solicitante}</Campo>}
            </div>
          )}

          {faixas}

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
            <p className="nota-celula">{FRASE_STATUS_AUTOMATICO}</p>
            {notaStatus && <p className="nota-celula">{notaStatus}</p>}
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
            prorrogacao={mexeNoStandBy && marcado ? prorrogacaoNoDia(diaDeHoje) : null}
            historico={foto.historico}
            gravando={gravando}
            aoMarcar={(v) => {
              setErro(null)
              setErroMotivo(null)
              setMarcado(v)
            }}
            aoMotivo={(v) => {
              setErro(null)
              setErroMotivo(null)
              setMotivo(v)
            }}
            aoProrrogar={() => void prorrogar()}
          />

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

          {linhas.length === 0 ? (
            <p className="nota-celula">Este job não tem etapas.</p>
          ) : (
            <ul className="aloc-linhas">
              {linhas
                .filter((l) => etapaNaAba(l.itemId, aba))
                .map((l) => {
                  const item = base.itens.find((i) => i.id === l.itemId)
                  const { listas, semFornecedor } = listasDaLinha(l, item, pessoasPorId, dados, lidos)
                  return (
                    <LinhaDaEtapa
                      key={l.id}
                      linha={l}
                      destino={l.destinoIdioma ? nomeDoIdioma(catalogo, l.destinoIdioma) : null}
                      listas={listas}
                      semFornecedor={semFornecedor}
                      erros={erros}
                      editavel={editavel}
                      aoExecutor={(parteId, id) => mudar((e) => definirExecutor(e, parteId, id))}
                      aoPrazo={(parteId, v) => mudar((e) => definirPrazo(e, parteId, v))}
                      aoHora={(parteId, v) => mudar((e) => definirHora(e, parteId, v))}
                      aoMover={(etapaId, d) => mudar((e) => moverEtapa(e, etapaId, d))}
                      aoRevisorFinaliza={(etapaId, v) => mudar((e) => marcarRevisorFinaliza(e, etapaId, v))}
                      aoParalela={(etapaId, v) => mudar((e) => marcarRevisaoParalela(e, etapaId, v))}
                    />
                  )
                })}
            </ul>
          )}

          {aviso && <p className="aviso-texto">{aviso}</p>}

          {erro && (
            <p className="erro" role="alert">
              {erro}
            </p>
          )}

          {editavel && (
            <div className="ficha-acoes">
              <span className="espaco" />
              <Botao variante="primario" disabled={gravando} onClick={() => void salvar()}>
                Salvar
              </Botao>
            </div>
          )}
        </div>
      </Janela>

      {janelaConferir}
    </>
  )
}

/** Etiqueta do status no título, com a cor da etapa (mesmas cores da lista de jobs). */
function EtiquetaDoStatus({ codigo, tipo }: Pick<StatusJob, 'codigo' | 'tipo'>) {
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
