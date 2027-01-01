import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Botao, CampoAreaTexto, Etiqueta, EtiquetaStatus, Janela, useAviso } from '@/app/ui'
import { hoje } from '@/domain/diasUteis'
import type { DadosDoJobCriado } from '@/domain/job/jobCriado'
import type { EstruturaDoJob } from '@/domain/job/mudanca'
import { AVISO_ARQUIVO_EM_SERVICO_A_PARTE, aplicarNaMudanca, linhasDoPedido } from '@/domain/job/mudancaNoFormulario'
import { ETIQUETA_SEM_COBRANCA, orcamentoTemSaidasEEdicao } from '@/domain/job/semCobranca'
import { proximoNumeroPrevisto } from '@/domain/numeracao'
import { avisoDoQueFalta, saidasDoOrcamento } from '@/domain/orcamento/botaoWord'
import { type ContextoDoCalculo, calcularOrcamento } from '@/domain/orcamento/calculo'
import { type EstadoDoFormulario, normalizar } from '@/domain/orcamento/formulario'
import {
  clienteDoEstado,
  estadoInicial,
  faltaParaReservar,
  oQueSaiAoSalvar,
  textoDoQueSai,
} from '@/domain/orcamento/formularioCabecalho'
import {
  chaveDoCampo,
  type FaltaMostrada,
  faltaAindaVale,
  temAlteracaoNaoGravada,
} from '@/domain/orcamento/formularioGravacao'
import { comParcelasParaSalvar, faltaDasParcelas } from '@/domain/orcamento/formularioParcelas'
import { prazoManualPorFornecedor } from '@/domain/orcamento/formularioPrazo'
import {
  ajustarRascunhoRecuperado,
  iniciarDocumentoFinal,
  instrucaoDoDocumentoFinal,
  podeReceberDocumentoFinal,
  valorAntesDoDocumentoFinal,
} from '@/domain/orcamento/formularioPrevia'
import {
  AVISO_OPCOES_JUNTAS,
  type ItemGravavel,
  juntarOpcoes,
  type OrcamentoGravavel,
} from '@/domain/orcamento/gravacao'
import { textoDoRascunho } from '@/domain/orcamento/rascunho'
import { etapasVisiveis, ORDEM_DOS_VALORES, ordemDoPrazo } from '@/domain/orcamento/revelacao'
import { nomeDaPasta, perfilPode } from '@/domain/orcamento/transicoes'
import type { CampoDaFalta } from '@/domain/orcamento/validacao'
import { contextoDoFormulario, modeloDoFormulario } from '@/domain/orcamento/wordDoFormulario'
import type { JobCriado } from '@/lib/aprovacao'
import { useAuth } from '@/lib/auth'
import { useAssinaturas, useConfiguracaoEmpresa } from '@/lib/configuracao'
import { useNumeracao } from '@/lib/listaOrcamentos'
import { useOrcamento, useTemJob } from '@/lib/orcamentos'
import { AcoesDoOrcamento } from './AcoesDoOrcamento'
import { BotaoAprovar } from './BotaoAprovar'
import { BotaoPdf, BotaoWord } from './BotaoWord'
import { EmailDoOrcamento } from './EmailDoOrcamento'
import { FaixaDaMudanca } from './FaixaDaMudanca'
import { BlocoDoItem } from './formulario/BlocoDoItem'
import { Cabecalho } from './formulario/Cabecalho'
import { falhouAoCarregar, lidaNestaAbertura, situacaoDaJanela } from './formulario/carregamento'
import { type Acao, type CadastrosDoFormulario, ProvedorDoFormulario } from './formulario/ProvedorDoFormulario'
import { SecaoPrazo } from './formulario/SecaoPrazo'
import { SecaoServicos } from './formulario/SecaoServicos'
import { SecaoValores } from './formulario/SecaoValores'
import { copiarTexto, useGravarOrcamento } from './formulario/useGravarOrcamento'
import { useRascunho } from './formulario/useRascunho'
import { JanelaJobCriado } from './JanelaJobCriado'
import { useCadastrosDoOrcamento } from './useCadastrosDoOrcamento'
import { useMudancaDoPedido } from './useMudancaDoPedido'

export interface JanelaOrcamentoProps {
  /** `null` = orçamento novo. */
  orcamentoId: string | null
  aberta: boolean
  aoFechar: () => void
  /** "Alocar agora" da janela "Job criado" (T-116): quem chamou fecha o orçamento e abre a janela do job. */
  aoAlocarAgora: (jobId: string) => void
  /** "Mudar o pedido" da janela ou do resumo do job (T-162 C1): o orçamento aprovado abre já na mudança. */
  mudarPedido?: boolean
}

const novoId = () => crypto.randomUUID()

/**
 * Formulário do orçamento em janela (T-54, N-22). Carrega os cadastros, abre em edição (novo) ou só leitura
 * (salvo, com "Editar orçamento"), e monta as seções pelo `useFormularioOrcamento`. Arquivos, valores e prazo
 * completos são das T-55, T-56 e T-57.
 */
export function JanelaOrcamento({ orcamentoId, aberta, aoFechar, aoAlocarAgora, mudarPedido }: JanelaOrcamentoProps) {
  if (!aberta) return null
  return (
    <Carregador
      orcamentoIdInicial={orcamentoId}
      aoFechar={aoFechar}
      aoAlocarAgora={aoAlocarAgora}
      mudarPedido={mudarPedido ?? false}
    />
  )
}

function Carregador({
  orcamentoIdInicial,
  aoFechar,
  aoAlocarAgora,
  mudarPedido,
}: {
  orcamentoIdInicial: string | null
  aoFechar: () => void
  aoAlocarAgora: (jobId: string) => void
  mudarPedido: boolean
}) {
  const { pessoa } = useAuth()
  const { avisarErro } = useAviso()
  const [id, setId] = useState(orcamentoIdInicial)
  // A chave do formulário só muda no "Recarregar" (alterado por outra pessoa); reservar o número guarda o id
  // sem recriar o formulário.
  const [chave, setChave] = useState(`${orcamentoIdInicial ?? 'novo'}-0`)
  const [jaAbriu, setJaAbriu] = useState(false)
  // A janela "Job criado" (T-65) fica aqui, fora do formulário: o formulário é recriado ao recarregar.
  const [jobCriado, setJobCriado] = useState<{ job: JobCriado; dados: DadosDoJobCriado } | null>(null)
  // "Mudar o pedido" pedido de fora vale só na primeira abertura (o formulário é recriado ao recarregar).
  const pedidoDeMudanca = useRef(mudarPedido)
  // Quem salva orçamento é quem reserva número (coordenação e comercial; o banco garante, T-51/T-52).
  const podeEditarPerfil = perfilPode('reservar_numero_orcamento', pessoa?.perfil ?? null)

  const orcamento = useOrcamento(id)
  const temJob = useTemJob(id)
  const cadastros = useCadastrosDoOrcamento()
  const numeracao = useNumeracao(podeEditarPerfil && id === null)

  // O orçamento (e se já virou job) só abre lido agora; os cadastros podem vir da cópia guardada (T-115).
  const orcamentoLido = lidaNestaAbertura(orcamento)
  const temJobLido = lidaNestaAbertura(temJob)
  // Recarga em segundo plano que falha mantém os dados: só é falha enquanto nada foi lido (R29).
  const falhou = cadastros.falhou || (id !== null && falhouAoCarregar([orcamentoLido, temJobLido]))
  const pronto =
    cadastros.pronto && (id === null || (orcamentoLido.data !== undefined && temJobLido.data !== undefined))

  const { refetch } = orcamento
  const recarregar = useCallback(
    async (novo: string) => {
      setId(novo)
      // Falhou: o formulário fica como está (recriá-lo usaria a cópia antiga e perderia o digitado).
      if ((await refetch()).isError) {
        avisarErro('Não foi possível recarregar o orçamento. Feche e abra de novo.')
        return
      }
      setChave(`${novo}-${Date.now()}`)
    },
    [refetch, avisarErro],
  )

  // Montado uma vez por leitura dos cadastros: o cálculo e as ações do formulário dependem dele.
  const cad = cadastros.cad

  const situacao = situacaoDaJanela({
    jaAbriu,
    falhou,
    pronto: pronto && cad !== null,
    naoEncontrado: id !== null && orcamentoLido.data === null,
  })
  useEffect(() => {
    if (situacao === 'formulario') setJaAbriu(true)
  }, [situacao])

  let conteudo: ReactNode
  if (situacao === 'erro') conteudo = <p className="erro">Não foi possível carregar o orçamento.</p>
  else if (situacao === 'carregando' || !cad) conteudo = <p className="nota">Carregando…</p>
  else if (situacao === 'nao-encontrado') conteudo = <p className="erro">Orçamento não encontrado.</p>
  else {
    return (
      <>
        <Formulario
          key={chave}
          orcamento={id === null ? null : (orcamento.data ?? null)}
          temJob={temJob.data ?? false}
          podeEditarPerfil={podeEditarPerfil}
          proximoNumero={
            numeracao.data
              ? proximoNumeroPrevisto(numeracao.data.ultimo.orcamento, numeracao.data.livres.orcamento)
              : null
          }
          cadastros={cad}
          aoFechar={aoFechar}
          aoRecarregar={recarregar}
          aoReservar={setId}
          aoAprovado={(job, dados) => setJobCriado({ job, dados })}
          pedidoDeMudanca={pedidoDeMudanca}
        />
        {jobCriado && (
          <JanelaJobCriado
            job={jobCriado.job}
            dados={jobCriado.dados}
            perfil={pessoa?.perfil ?? null}
            aoEncerrar={() => setJobCriado(null)}
            aoDesfazer={() => {
              setJobCriado(null)
              if (id) void recarregar(id)
            }}
            aoAlocarAgora={(job) => aoAlocarAgora(job.jobId)}
          />
        )}
      </>
    )
  }
  return (
    <Janela aberta aoFechar={aoFechar} titulo={id === null ? 'Novo orçamento' : 'Orçamento'}>
      {conteudo}
    </Janela>
  )
}

interface FormularioProps {
  orcamento: OrcamentoGravavel | null
  temJob: boolean
  podeEditarPerfil: boolean
  proximoNumero: number | null
  cadastros: Omit<CadastrosDoFormulario, 'cliente'>
  aoFechar: () => void
  aoRecarregar: (id: string) => Promise<void>
  aoReservar: (id: string) => void
  aoAprovado: (job: JobCriado, dados: DadosDoJobCriado) => void
  /** Abrir já em "Mudar o pedido" (só uma vez: quem consome põe `false`). */
  pedidoDeMudanca: { current: boolean }
}

function Formulario({
  orcamento,
  temJob,
  podeEditarPerfil,
  proximoNumero,
  cadastros: cad,
  aoFechar,
  aoRecarregar,
  aoReservar,
  aoAprovado,
  pedidoDeMudanca,
}: FormularioProps) {
  const { avisar, avisarErro } = useAviso()
  const raiz = useRef<HTMLDivElement>(null)
  const [estado, setEstado] = useState<EstadoDoFormulario>(() => estadoInicial(orcamento, cad))
  const atual = useRef(estado)
  // Aberto como novo: continua "Novo orçamento" depois de reservar o número (o `orcamento` lido depois não muda a tela).
  const [novo] = useState(orcamento === null)
  const [emEdicao, setEmEdicao] = useState(novo)
  /** O estado logo depois de juntar as opções do formato antigo ao abrir para editar (T-196); nulo = nada a juntar. */
  const [juntado, setJuntado] = useState<EstadoDoFormulario | null>(null)
  const [confirmarRecarga, setConfirmarRecarga] = useState(false)
  const [conflitoDaAcao, setConflitoDaAcao] = useState<string | null>(null)
  const { pessoa } = useAuth()
  // Só quem reserva número (coordenação e comercial) vê o e-mail; a chave Pix vem da configuração da empresa.
  const config = useConfiguracaoEmpresa(podeEditarPerfil)
  // O modelo do consultor diz se o Word e o PDF pedem a forma de pagamento (linha "Falta: ...", T-193).
  const assinaturas = useAssinaturas(podeEditarPerfil)

  // O orçamento interno do trabalho sem cobrança (T-120) só se aprova ou se descarta: sem edição, Word, PDF nem e-mail.
  const semCobranca = !orcamentoTemSaidasEEdicao(orcamento ?? {})
  const podeEditar = podeEditarPerfil && !temJob && !semCobranca
  /** Em "Mudar o pedido" (T-162 C1): os fatos do job para onde entra o arquivo a mais; nulo fora da mudança. */
  const estruturaDaMudanca = useRef<EstruturaDoJob | null>(null)

  const definirEstado = useCallback((e: EstadoDoFormulario) => {
    atual.current = e
    setEstado(e)
  }, [])

  /** Abre para editar; no orçamento do formato antigo, as etapas e os idiomas passam para a mesma opção (T-196). */
  const editar = (e: EstadoDoFormulario) => {
    setEmEdicao(true)
    const orc = juntarOpcoes(e.orc)
    if (orc === e.orc) {
      definirEstado(e)
      return
    }
    const junto = { ...e, orc }
    setJuntado(junto)
    definirEstado(junto)
  }

  const cliente = clienteDoEstado(estado, cad.clientes)
  const cadastros: CadastrosDoFormulario = useMemo(() => ({ ...cad, cliente }), [cad, cliente])

  const contextoDoCalculo = useCallback(
    (e: EstadoDoFormulario): ContextoDoCalculo => ({
      catalogo: cad.catalogo,
      parametros: cad.parametros.calculo,
      cliente: clienteDoEstado(e, cad.clientes),
      temJob,
    }),
    [cad, temJob],
  )
  const calculo = useMemo(() => calcularOrcamento(estado, contextoDoCalculo(estado)), [estado, contextoDoCalculo])

  const [falta, setFalta] = useState<FaltaMostrada | null>(null)
  /** Leva a tela (e o foco, se o campo está editável) ao campo da falta. */
  const levarAoCampo = useCallback((campo: CampoDaFalta) => {
    if (!raiz.current) return
    const chaves = [
      chaveDoCampo(campo),
      chaveDoCampo({ nome: campo.nome, item: campo.item }),
      ...(campo.item !== undefined ? [chaveDoCampo({ nome: 'origem', item: campo.item })] : []),
    ]
    for (const chave of chaves) {
      const alvo = raiz.current.querySelector<HTMLElement>(`[data-campo="${chave}"]`)
      if (!alvo) continue
      const foco = alvo.matches('input,select,textarea,button')
        ? alvo
        : alvo.querySelector<HTMLElement>('input,select,textarea,button')
      foco?.focus()
      foco?.scrollIntoView({ block: 'center' })
      return
    }
  }, [])
  const mostrarFalta = useCallback(
    (f: FaltaMostrada, campo: CampoDaFalta | null) => {
      setFalta(f)
      if (campo) levarAoCampo(campo)
    },
    [levarAoCampo],
  )

  const mud = useMudancaDoPedido({
    pedido: orcamento,
    temJob,
    semCobranca,
    perfil: pessoa?.perfil ?? null,
    cad,
    contextoDoCalculo,
    novoId,
    definirEstado,
    levarAoCampo,
    aoConflito: setConflitoDaAcao,
    aoRecarregar: () => {
      if (orcamento?.id) void aoRecarregar(orcamento.id)
    },
  })
  estruturaDaMudanca.current = mud.emMudanca
  const abrirMudanca = mud.abrir
  useEffect(() => {
    if (!pedidoDeMudanca.current || !mud.podeMudar) return
    pedidoDeMudanca.current = false
    abrirMudanca()
  }, [mud.podeMudar, abrirMudanca, pedidoDeMudanca])
  const somenteLeitura = (!podeEditar || !emEdicao) && !mud.emMudanca
  const travadas = useMemo(
    () => (mud.emMudanca && orcamento ? linhasDoPedido(orcamento) : null),
    [mud.emMudanca, orcamento],
  )
  const naMudanca = useMemo(
    () => (mud.emMudanca && orcamento ? { mesmoServicoEPar: orcamento.mesmoServicoEPar } : null),
    [mud.emMudanca, orcamento],
  )

  const sugestaoManual = useMemo(
    () =>
      prazoManualPorFornecedor(
        { itens: estado.orc.itens },
        {
          catalogo: cad.catalogo,
          parametros: cad.parametros.prazo,
          hoje: cad.hoje,
          calendario: cad.calendario,
        },
      ),
    [estado.orc.itens, cad],
  )

  const mostrarTudo = somenteLeitura && estado.orc.id !== null
  const etapas = etapasVisiveis(estado, calculo.itens, cad.catalogo, { sugestaoManual, mostrarTudo })

  const alterar = useCallback(
    (acao: Acao) => {
      const ctx = { catalogo: cad.catalogo, novoId }
      const antes = atual.current
      const r = acao(antes, ctx)
      if (r.estado === antes) {
        if (r.aviso) avisar(r.aviso)
        return
      }
      const n = normalizar(r.estado, ctx, antes)
      let final = n.estado
      let aviso = n.aviso ?? r.aviso
      // "Mudar o pedido": nada do pedido aprovado sai por aqui, o cabeçalho fica o do pedido e o arquivo a mais de
      // serviço já começado vai para um serviço à parte (T-162 M10).
      const estrutura = estruturaDaMudanca.current
      if (estrutura && orcamento) {
        const m = aplicarNaMudanca({ pedidoAtual: orcamento, orc: final.orc, estrutura, novoId })
        if (!m.ok) {
          avisarErro(m.mensagem)
          return
        }
        final = m.servicoAParte ? normalizar({ ...final, orc: m.orc }, ctx, final).estado : { ...final, orc: m.orc }
        if (m.servicoAParte) aviso = AVISO_ARQUIVO_EM_SERVICO_A_PARTE
      }
      definirEstado(final)
      if (aviso) avisar(aviso)
    },
    [cad.catalogo, avisar, avisarErro, definirEstado, orcamento],
  )
  const alterarItem = useCallback(
    (n: number, mudanca: Partial<ItemGravavel>) =>
      alterar((e) => ({
        estado: { ...e, orc: { ...e.orc, itens: e.orc.itens.map((it, i) => (i === n ? { ...it, ...mudanca } : it)) } },
        aviso: null,
      })),
    [alterar],
  )

  const registrarCampo = useCallback((campo: CampoDaFalta) => ({ 'data-campo': chaveDoCampo(campo) }), [])

  // Só abrir para editar (que pode juntar as opções) não deixa rascunho.
  const rascunho = useRascunho(cad.eu, estado, !somenteLeitura && !mud.emMudanca && estado !== juntado)

  const gravar = useGravarOrcamento({
    lerEstado: () => atual.current,
    lerGravado: () => rascunho.gravado,
    definirEstado,
    contextoDoCalculo,
    clientes: cad.clientes,
    condicoes: cad.condicoes,
    pessoaId: cad.eu,
    novoId,
    mostrarFalta,
    aoSalvar: aoFechar,
    aoReservar,
    aoGravarNoBanco: rascunho.marcarGravado,
  })

  const { orc } = estado
  const numero = orc.numero ?? orc.numeroLegado
  const pasta =
    numero !== null && estado.clienteTexto.trim()
      ? nomeDaPasta({ numero, clienteNome: estado.clienteTexto.trim() })
      : null
  const statusNaTela = calculo.status === 'Aprovado' ? 'Em andamento' : calculo.status

  const titulo = (
    <span className="orc-titulo">
      {novo ? 'Novo orçamento' : `Orçamento ${numero ?? ''}`.trim()}
      {novo && (orc.numero !== null || proximoNumero !== null) && (
        <Etiqueta title={orc.numero === null ? 'Próximo número previsto' : undefined}>
          nº {orc.numero ?? proximoNumero}
        </Etiqueta>
      )}
      {!novo && semCobranca && <Etiqueta tom="mudo">{ETIQUETA_SEM_COBRANCA}</Etiqueta>}
      {!novo && (!semCobranca || temJob) && <EtiquetaStatus status={statusNaTela} />}
      {!novo && orc.previa && !temJob && <Etiqueta>prévia</Etiqueta>}
      {novo && orc.id === null && podeEditar && (
        <Botao
          tamanho="pequeno"
          onClick={() => {
            setFalta(null)
            void gravar.reservar()
          }}
          disabled={gravar.gravando}
        >
          Reservar número
        </Botao>
      )}
    </span>
  )

  const valor = {
    estado,
    alterar,
    alterarItem,
    calculo,
    cadastros,
    somenteLeitura,
    novoId,
    registrarCampo,
    travadas,
    naMudanca,
  }

  // T-59 R6: o botão só em leitura, para o valor de antes ser o do orçamento gravado.
  const mostrarRecebiDocumento = podeReceberDocumentoFinal({
    salvo: orc.id !== null,
    previa: orc.previa,
    documentoFinalEm: orc.marcos.documentoFinalEm,
    arquivado: orc.marcos.arquivadoEm !== null,
    temJob,
    emEdicao: !somenteLeitura,
    perfil: pessoa?.perfil ?? null,
  })

  const blocos = orc.itens.flatMap((it, n) => (n > 0 && it.origemExtraDe ? [] : [n]))
  // A frase de falta some quando o problema é corrigido (ou o número foi reservado).
  const faltaVale =
    falta !== null &&
    faltaAindaVale(falta, {
      faltaAoSalvar: calculo.faltaAoSalvar,
      erro: calculo.erro,
      faltaParaReservar: orc.id === null ? faltaParaReservar(estado, cad.clientes) : null,
      faltaDasParcelas: faltaDasParcelas(comParcelasParaSalvar(estado, cad).orc.parcelas),
    })
  const erro = (faltaVale ? falta?.mensagem : null) ?? mud.erro ?? gravar.erro

  // T-190: o "Salvar" parou para mostrar o que sai do orçamento (cliente pessoa física).
  const sai =
    gravar.saidaPendente && !somenteLeitura
      ? oQueSaiAoSalvar([estado, rascunho.gravado], comParcelasParaSalvar(estado, cad), cad.clientes)
      : null

  // T-136: as saídas aparecem já no orçamento novo ou em edição, assim que não falta nada para enviar. O clique salva
  // antes (sem fechar a janela) quando o orçamento é novo ou tem alteração não gravada.
  const perfilDaPessoa = pessoa?.perfil ?? null
  const precisaSalvar = orc.id === null || temAlteracaoNaoGravada(estado, rascunho.gravado)
  const salvarAntes = () => {
    setFalta(null)
    return gravar.salvar({ manterAberta: true })
  }
  // Com "Recebi o documento final" em andamento, gerar arquivo não deve gravar os marcos do orçamento prévio.
  // Na mudança do pedido, Word, PDF e e-mail não mudam (o aviso ao cliente é por fora, T-162 M2).
  const saidasLiberadas = podeEditarPerfil && !estado.documentoFinal && !semCobranca && !mud.emMudanca
  const emailVisivel =
    saidasLiberadas &&
    saidasDoOrcamento({
      perfil: perfilDaPessoa,
      temJob,
      orcamento: calculo.paraValidar,
      contexto: contextoDoFormulario(calculo, cad.catalogo, cad.parametros.calculo),
      modelo: 'coordenacao',
    }).email

  // T-193: o que falta no orçamento já gravado, sem repetir a frase de erro do "Salvar". Com erro de cálculo os valores
  // vêm zerados: a tela já mostra o erro e a falta seria falsa.
  const oQueFalta =
    orc.id !== null && !semCobranca && !mud.emMudanca && !erro && !calculo.erro
      ? avisoDoQueFalta(
          {
            perfil: perfilDaPessoa,
            temJob,
            orcamento: calculo.paraValidar,
            contexto: contextoDoFormulario(calculo, cad.catalogo, cad.parametros.calculo),
            modelo: modeloDoFormulario({
              estado,
              cadastros: {
                condicoes: cad.condicoes,
                formas: cad.formas,
                hoje: cad.hoje,
                pessoas: [],
                assinaturas: assinaturas.data ?? [],
                pix: { chave: null, tipo: null },
              },
            }),
          },
          saidasLiberadas && assinaturas.data !== undefined,
        )
      : null

  /** Cálculo do estado de agora: depois de salvar, o `calculo` da última tela desenhada está velho. */
  const calculoDeAgora = (recalcular: boolean) => {
    if (!recalcular) return calculo
    const e = atual.current
    // O cliente e o solicitante criados ao salvar só entram na lista da tela na próxima desenhada: usa a lista de agora.
    const cliente = clienteDoEstado(e, gravar.clientesDeAgora())
    return calcularOrcamento(e, { ...contextoDoCalculo(e), cliente })
  }

  /** Word e PDF (T-66, T-67): o orçamento como está na hora do clique. */
  const entradaDoDocumento = (recalcular: boolean) => ({
    estado: atual.current,
    calculo: calculoDeAgora(recalcular),
    catalogo: cad.catalogo,
    parametrosPrazo: cad.parametros.prazo,
    calendario: cad.calendario,
    padroes: cad.parametros.calculo,
    // A data impressa é a do clique, não a da abertura da janela (T-121, R1).
    cadastros: { condicoes: cad.condicoes, formas: cad.formas, hoje: hoje() },
  })

  return (
    <Janela aberta aoFechar={aoFechar} titulo={titulo}>
      <ProvedorDoFormulario valor={valor}>
        <div className="ficha orc" ref={raiz}>
          {pasta && (
            <p className="orc-pasta">
              Pasta: <b>{pasta}</b> · com a subpasta ORG para os arquivos do cliente{' '}
              <Botao
                tamanho="pequeno"
                onClick={async () => {
                  if (await copiarTexto(pasta)) avisar('Nome da pasta copiado')
                  else gravar.setPastaParaCopiar(pasta)
                }}
              >
                Copiar nome da pasta
              </Botao>
            </p>
          )}
          {gravar.pastaParaCopiar && (
            <p className="orc-pasta">
              Copie o nome da pasta:{' '}
              <input
                readOnly
                aria-label="Nome da pasta"
                value={gravar.pastaParaCopiar}
                onFocus={(e) => e.currentTarget.select()}
              />
            </p>
          )}

          {rascunho.oferta && podeEditar && (
            <div className="orc-faixa" role="status">
              <span>{textoDoRascunho(rascunho.oferta, novo)}</span>
              <span className="espaco" />
              <Botao tamanho="pequeno" onClick={rascunho.descartar}>
                Descartar
              </Botao>
              <Botao
                tamanho="pequeno"
                variante="primario"
                onClick={() => {
                  const r = rascunho.oferta
                  if (!r) return
                  // O rascunho volta sobre o orçamento atual: id, número e a versão lida continuam os de agora.
                  editar(
                    ajustarRascunhoRecuperado({
                      ...r.estado,
                      orc: {
                        ...r.estado.orc,
                        id: atual.current.orc.id,
                        numero: atual.current.orc.numero,
                        atualizadoEm: atual.current.orc.atualizadoEm,
                        marcos: atual.current.orc.marcos,
                      },
                    }),
                  )
                }}
              >
                Recuperar
              </Botao>
            </div>
          )}

          {gravar.alteradoPorOutraPessoa && orc.id && (
            <div className="orc-faixa" role="alert">
              <span>{gravar.erro}</span>
              <span className="espaco" />
              <Botao
                tamanho="pequeno"
                variante={confirmarRecarga ? 'perigo' : 'neutro'}
                onClick={() => {
                  if (!confirmarRecarga) {
                    setConfirmarRecarga(true)
                    return
                  }
                  void aoRecarregar(orc.id as string)
                }}
              >
                {confirmarRecarga ? 'Confirmar: descartar minhas alterações' : 'Recarregar'}
              </Botao>
            </div>
          )}

          {conflitoDaAcao && orc.id && (
            <div className="orc-faixa" role="alert">
              <span>{conflitoDaAcao}</span>
              <span className="espaco" />
              <Botao tamanho="pequeno" onClick={() => void aoRecarregar(orc.id as string)}>
                Recarregar
              </Botao>
            </div>
          )}

          {mud.texto && !mud.emMudanca && (
            <FaixaDaMudanca
              texto={mud.texto}
              podeAgir={mud.podeMudar}
              temProposta={mud.temProposta}
              rotuloClienteAprovou={mud.rotuloClienteAprovou}
              ocupado={mud.gravando}
              aoDescartar={mud.descartar}
              aoClienteAprovou={mud.clienteAprovou}
            />
          )}

          {mud.emMudanca && (
            <div className="orc-faixa" role="status">
              <span>
                <b>Mudança no pedido</b> · para tirar arquivo, idioma ou serviço, use "Tirar do job" na janela do job
              </span>
            </div>
          )}

          {mostrarRecebiDocumento && (
            <div className="orc-faixa">
              <span>Orçamento prévio · aguardando o documento final do cliente</span>
              <span className="espaco" />
              <Botao
                tamanho="pequeno"
                variante="primario"
                onClick={() => {
                  const valorAntes = valorAntesDoDocumentoFinal(calculo)
                  editar(atual.current)
                  alterar((e) => ({ estado: iniciarDocumentoFinal(e, valorAntes), aviso: null }))
                }}
              >
                Recebi o documento final
              </Botao>
            </div>
          )}

          {estado.documentoFinal && !somenteLeitura && (
            <div className="orc-faixa" role="status">
              <span>
                <b>Documento final:</b> {instrucaoDoDocumentoFinal(estado.documentoFinal.valorAntes, orc.moeda)}
              </span>
            </div>
          )}

          {juntado && !somenteLeitura && precisaSalvar && (
            <div className="orc-faixa" role="status">
              <span>{AVISO_OPCOES_JUNTAS}</span>
            </div>
          )}

          {/* Enquanto grava, o formulário não aceita digitação: o que fosse digitado agora seria apagado pelo retorno
              da gravação. */}
          <fieldset className="ficha-campos" disabled={somenteLeitura || gravar.gravando || mud.gravando}>
            {mud.emMudanca ? (
              // Na mudança, o cabeçalho fica o do pedido aprovado (só arquivo, idioma, serviço e preço mudam).
              <fieldset disabled className="orc-sem-moldura">
                <Cabecalho antesDaAprovacao={false} />
              </fieldset>
            ) : (
              <Cabecalho antesDaAprovacao={!temJob} />
            )}
            {etapas.servicos && <SecaoServicos />}
            {etapas.blocos && blocos.map((n) => <BlocoDoItem key={orc.itens[n].id} n={n} />)}
            {/* Com idioma de tradutor externo, os valores vêm antes do tipo de prazo (T-135). As duas seções ficam
                sempre na mesma posição da árvore e só a ordem visual muda: assim o prazo não é desmontado ao
                trocar o idioma (perderia a última data automática, R10). */}
            {etapas.prazo && (
              <div className="orc-secoes">
                <div style={{ order: ordemDoPrazo(etapas.prazoDepoisDosValores) }}>
                  {/* Na mudança do pedido, o prazo fica o aprovado (revisão C1, item 3). */}
                  <fieldset className="orc-sem-moldura" disabled={!!mud.emMudanca}>
                    <SecaoPrazo />
                  </fieldset>
                </div>
                <div style={{ order: ORDEM_DOS_VALORES }}>{etapas.valores && <SecaoValores />}</div>
              </div>
            )}
            {etapas.espera && (
              <p className="nota orc-espera">
                {etapas.espera.antes}
                <b>{etapas.espera.destaque}</b>
                {etapas.espera.depois}
              </p>
            )}
            <CampoAreaTexto
              rotulo="Observações para a execução"
              rows={3}
              disabled={!!mud.emMudanca}
              value={orc.obs ?? ''}
              onChange={(e) => {
                const obs = e.target.value
                alterar((x) => ({ estado: { ...x, orc: { ...x.orc, obs } }, aviso: null }))
              }}
            />
            <CampoAreaTexto
              rotulo="Informações para o financeiro"
              rows={2}
              disabled={!!mud.emMudanca}
              value={orc.obsFaturamento ?? ''}
              onChange={(e) => {
                const obsFaturamento = e.target.value
                alterar((x) => ({ estado: { ...x, orc: { ...x.orc, obsFaturamento } }, aviso: null }))
              }}
            />
          </fieldset>

          {sai && (
            <fieldset className="orc-faixa" disabled={gravar.gravando}>
              <legend className="so-leitor">Confirmar o que sai do orçamento</legend>
              <p role="alert" style={{ margin: 0 }}>
                Este cliente é pessoa física. Ao salvar, sai deste orçamento: <b>{textoDoQueSai(sai)}</b>. Nada foi
                gravado ainda.
              </p>
              <span className="espaco" />
              <Botao tamanho="pequeno" onClick={gravar.cancelarSaida}>
                Cancelar
              </Botao>
              <Botao
                tamanho="pequeno"
                variante="primario"
                onClick={() => {
                  setFalta(null)
                  void gravar.salvar({ manterAberta: gravar.saidaPendente?.manterAberta, confirmado: true })
                }}
              >
                Salvar mesmo assim
              </Botao>
            </fieldset>
          )}

          {erro && !gravar.alteradoPorOutraPessoa && (
            <p className="erro" role="alert">
              {erro}
            </p>
          )}

          {oQueFalta && (
            <p role="status" style={{ margin: 0 }}>
              <button type="button" className="orc-falta" onClick={() => levarAoCampo(oQueFalta.campo)}>
                {oQueFalta.texto}
              </button>
            </p>
          )}

          <div className="ficha-acoes">
            {saidasLiberadas && (
              <BotaoWord
                perfil={perfilDaPessoa}
                temJob={temJob}
                aoFaltar={levarAoCampo}
                entrada={entradaDoDocumento}
                precisaSalvar={precisaSalvar}
                salvarAntes={salvarAntes}
                gravando={gravar.gravando}
              />
            )}
            {/* O PDF (N-35, T-67) aparece nas mesmas situações do Word, com o mesmo conteúdo. */}
            {saidasLiberadas && (
              <BotaoPdf
                perfil={perfilDaPessoa}
                temJob={temJob}
                aoFaltar={levarAoCampo}
                entrada={entradaDoDocumento}
                precisaSalvar={precisaSalvar}
                salvarAntes={salvarAntes}
                gravando={gravar.gravando}
              />
            )}
            {saidasLiberadas && (
              <EmailDoOrcamento
                visivel={emailVisivel}
                pronto={config.data !== undefined}
                precisaSalvar={precisaSalvar}
                salvarAntes={salvarAntes}
                gravando={gravar.gravando}
                entrada={(recalcular) => ({
                  estado: atual.current,
                  calculo: calculoDeAgora(recalcular),
                  catalogo: cad.catalogo,
                  parametrosPrazo: cad.parametros.prazo,
                  calendario: cad.calendario,
                  condicoes: cad.condicoes,
                  pix: { chave: config.data?.chavePix ?? null, tipo: config.data?.tipoChavePix ?? null },
                })}
              />
            )}
            {orc.id && somenteLeitura && !temJob && (
              <BotaoAprovar
                orcamento={orc}
                calculo={calculo}
                cadastros={cad}
                perfil={pessoa?.perfil ?? null}
                aoConcluir={() => aoRecarregar(orc.id as string)}
                aoConflito={setConflitoDaAcao}
                aoAprovado={aoAprovado}
                semCobranca={semCobranca}
              />
            )}
            {orc.id && somenteLeitura && !temJob && (
              <AcoesDoOrcamento
                orcamentoId={orc.id}
                atualizadoEm={orc.atualizadoEm}
                status={calculo.status}
                soDescartar={semCobranca}
                perfil={pessoa?.perfil ?? null}
                aoConcluir={() => void aoRecarregar(orc.id as string)}
                aoConflito={setConflitoDaAcao}
              />
            )}
            <span className="espaco" />
            <Botao onClick={aoFechar}>Fechar</Botao>
            {mud.podeMudar && somenteLeitura && (
              <Botao variante="primario" disabled={mud.gravando} onClick={mud.abrir}>
                Mudar o pedido
              </Botao>
            )}
            {mud.emMudanca && (
              <Botao disabled={mud.gravando} onClick={mud.fechar}>
                Cancelar
              </Botao>
            )}
            {mud.emMudanca && (
              <Botao
                variante="primario"
                disabled={mud.gravando}
                onClick={() => {
                  setFalta(null)
                  mud.guardar(atual.current)
                }}
              >
                Guardar mudança
              </Botao>
            )}
            {podeEditar && somenteLeitura && (
              <Botao variante="primario" onClick={() => editar(atual.current)}>
                Editar orçamento
              </Botao>
            )}
            {podeEditar && !somenteLeitura && (
              <Botao
                variante="primario"
                disabled={gravar.gravando}
                onClick={() => {
                  setFalta(null)
                  void gravar.salvar()
                }}
              >
                Salvar
              </Botao>
            )}
          </div>
        </div>
      </ProvedorDoFormulario>
    </Janela>
  )
}
