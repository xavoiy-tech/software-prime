import { useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { useAviso } from '@/app/ui'
import { hoje } from '@/domain/diasUteis'
import type { Perfil } from '@/domain/equipe'
import { formatarDinheiro } from '@/domain/formato'
import {
  conferirMudanca,
  type EstruturaDoJob,
  etapasDaMudanca,
  mudancaDeValorPermitida,
  podeMudarOPedido,
  situacaoDaMudanca,
  textoDaSituacao,
} from '@/domain/job/mudanca'
import {
  comCabecalhoDoPedido,
  conferirParaGuardar,
  faltaNaMudanca,
  type JobNaMudanca,
  MSG_REVER_O_VALOR,
  pedeRevisaoDoValor,
  pedidoComProposta,
  valorDoPedidoAtual,
} from '@/domain/job/mudancaNoFormulario'
import { type ContextoDoCalculo, calcularOrcamento } from '@/domain/orcamento/calculo'
import type { EstadoDoFormulario } from '@/domain/orcamento/formulario'
import { estadoInicial } from '@/domain/orcamento/formularioCabecalho'
import {
  cadastrarExternosPendentes,
  envioDoFormulario,
  prepararParaSalvar,
} from '@/domain/orcamento/formularioGravacao'
import type { OrcamentoGravavel } from '@/domain/orcamento/gravacao'
import type { CampoDaFalta } from '@/domain/orcamento/validacao'
import { useDadosParaEtapas } from '@/lib/aprovacao'
import {
  aprovarMudanca,
  CHAVE_MUDANCA_DO_PEDIDO,
  descartarMudanca,
  guardarMudanca,
  lerEstruturaDoJob,
  useMudancaDoPedido as useLeituraDaMudanca,
} from '@/lib/mudancaDoJob'
import { criarExternoPendente, ErroDoOrcamento } from '@/lib/orcamentoFuncoes'
import type { CadastrosDoFormulario } from './formulario/ProvedorDoFormulario'

/** Quem lê a mudança do job (as mesmas políticas de `job_mudancas`). */
const PERFIS_QUE_LEEM: readonly Perfil[] = ['coordenacao', 'comercial', 'financeiro']

interface Parametros {
  /** O pedido aprovado como está gravado (nulo no orçamento novo). */
  pedido: OrcamentoGravavel | null
  temJob: boolean
  semCobranca: boolean
  perfil: Perfil | null
  cad: Omit<CadastrosDoFormulario, 'cliente'>
  contextoDoCalculo: (e: EstadoDoFormulario) => ContextoDoCalculo
  novoId: () => string
  definirEstado: (e: EstadoDoFormulario) => void
  /** Leva a tela (e o foco) ao campo da falta. */
  levarAoCampo: (campo: CampoDaFalta) => void
  /** Outra pessoa mexeu antes: a janela oferece recarregar. */
  aoConflito: (mensagem: string) => void
  /** O pedido mudou ("Cliente aprovou"): a janela relê o orçamento. */
  aoRecarregar: () => void
}

/**
 * "Mudar o pedido", "Guardar mudança", "Descartar mudança" e "Cliente aprovou" do orçamento aprovado (T-162, parte
 * C1). As regras estão em `src/domain/job/mudanca*.ts`; o banco confere tudo de novo.
 */
export function useMudancaDoPedido(p: Parametros) {
  const { avisar } = useAviso()
  const qc = useQueryClient()
  const ocupado = useRef(false)
  const [gravando, setGravando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  /** Em "Mudar o pedido": os fatos do job lidos ao abrir (onde entra o arquivo a mais). */
  const [emMudanca, setEmMudanca] = useState<EstruturaDoJob | null>(null)
  /** A proposta cujo valor igual já foi avisado (revisão C1, item 2): o clique seguinte, com ela igual, guarda. */
  const valorAvisado = useRef<string | null>(null)

  const pedido = p.pedido
  const leitura = useLeituraDaMudanca(
    pedido?.id ?? null,
    p.temJob && p.perfil !== null && PERFIS_QUE_LEEM.includes(p.perfil),
  )
  const job = leitura.data?.job ?? null
  const mudanca = leitura.data?.mudanca ?? null
  const podeMudar =
    job !== null &&
    podeMudarOPedido({
      perfil: p.perfil,
      desfeito: false,
      cancelado: job.cancelado,
      liberado: job.liberado,
      emStandBy: false,
    })
  const dados = useDadosParaEtapas(podeMudar)

  const jobNaMudanca: JobNaMudanca | null = job
    ? { valor: job.valor, itensDoJob: job.itensDoJob, semCobranca: p.semCobranca }
    : null

  let texto: string | null = null
  let propostaNoPedido: OrcamentoGravavel | null = null
  if (job && pedido && mudanca) {
    try {
      propostaNoPedido = mudanca.proposta === null ? null : pedidoComProposta(pedido, mudanca.proposta)
      texto = textoDaSituacao(
        situacaoDaMudanca({
          copia: { valor: job.valor, moeda: 'BRL' },
          mudanca: {
            situacao: mudanca.situacao,
            valorPara: mudanca.valorPara,
            proposta: propostaNoPedido,
            retiradas: mudanca.retiradas,
          },
          pedidoAtual: pedido,
        }),
      )
    } catch {
      texto = null
    }
  }

  async function executar(acao: () => Promise<void>) {
    if (ocupado.current) return
    ocupado.current = true
    setGravando(true)
    setErro(null)
    try {
      await acao()
    } catch (e) {
      const mensagem = e instanceof Error ? e.message : 'Não foi possível gravar. Tente de novo.'
      if (e instanceof ErroDoOrcamento && e.alteradoPorOutraPessoa) p.aoConflito(mensagem)
      else setErro(mensagem)
    } finally {
      ocupado.current = false
      setGravando(false)
    }
  }

  function depoisDeGravar() {
    void qc.invalidateQueries({ queryKey: CHAVE_MUDANCA_DO_PEDIDO })
    void qc.invalidateQueries({ queryKey: ['jobs'] })
  }

  /** Abre o formulário editável com a proposta guardada por cima do pedido. */
  function abrir() {
    if (!job || !pedido) return
    void executar(async () => {
      const estrutura = await lerEstruturaDoJob(job.id)
      const base = mudanca?.proposta ? pedidoComProposta(pedido, mudanca.proposta) : pedido
      p.definirEstado(estadoInicial(base, p.cad))
      valorAvisado.current = null
      setEmMudanca(estrutura)
    })
  }

  /** Sai sem guardar: o formulário volta ao pedido aprovado. */
  function fechar() {
    setEmMudanca(null)
    setErro(null)
    if (pedido) p.definirEstado(estadoInicial(pedido, p.cad))
  }

  function guardar(e: EstadoDoFormulario) {
    if (!job || !pedido || !jobNaMudanca || !emMudanca) return
    const estrutura = emMudanca
    void executar(async () => {
      const antes = calcularOrcamento(e, p.contextoDoCalculo(e))
      const regras = {
        catalogo: p.cad.catalogo,
        padroesCartorio: {
          apostila: p.cad.parametros.calculo.padraoApostila,
          reconhecimento: p.cad.parametros.calculo.padraoReconhecimento,
        },
      }
      // Só as faltas dos serviços: o cabeçalho é o do pedido aprovado e não muda aqui.
      const falta = faltaNaMudanca(antes.paraValidar, regras)
      const preparo = prepararParaSalvar(e, { ...antes, faltaAoSalvar: falta }, { novoId: p.novoId })
      if (preparo.falta) {
        // A falta fica com a mudança (a do formulário compara com a falta do pedido inteiro, cabeçalho incluído).
        setErro(preparo.falta.mensagem)
        if (preparo.falta.campo) p.levarAoCampo(preparo.falta.campo)
        return
      }
      let atual: EstadoDoFormulario = { ...preparo.estado, orc: comCabecalhoDoPedido(pedido, preparo.estado.orc) }
      const calculo = calcularOrcamento(atual, p.contextoDoCalculo(atual))
      const conferida = conferirParaGuardar({
        pedidoAtual: pedido,
        proposta: atual.orc,
        total: calculo.total,
        catalogo: p.cad.catalogo,
        job: jobNaMudanca,
        estrutura,
      })
      if (!conferida.ok) {
        setErro(conferida.mensagem)
        return
      }
      // Arquivo a mais sem mudar o valor: o primeiro clique pede para rever; o seguinte, sem outra alteração, guarda.
      const assinatura = JSON.stringify(atual.orc)
      if (
        valorAvisado.current !== assinatura &&
        pedeRevisaoDoValor({
          pedidoAtual: pedido,
          proposta: atual.orc,
          valorPara: conferida.valorPara,
          job: jobNaMudanca,
        })
      ) {
        valorAvisado.current = assinatura
        setErro(MSG_REVER_O_VALOR)
        return
      }
      // Fornecedor ou intérprete digitado sem cadastro vira externo pendente, como no "Salvar".
      const externos = await cadastrarExternosPendentes(
        atual,
        (x) => criarExternoPendente(x.nome, x.categoria, x.par ?? undefined),
        p.definirEstado,
      )
      atual = externos.estado
      if (externos.cadastrados) {
        void qc.invalidateQueries({ queryKey: ['externos'] })
        void qc.invalidateQueries({ queryKey: ['pessoas'] })
      }
      await guardarMudanca({
        jobId: job.id,
        proposta: envioDoFormulario(atual, calcularOrcamento(atual, p.contextoDoCalculo(atual))),
        valorPara: conferida.valorPara,
        orcamentoVersao: pedido.atualizadoEm ?? '',
        mudancaVersao: mudanca?.atualizadoEm ?? null,
      })
      depoisDeGravar()
      setEmMudanca(null)
      p.definirEstado(estadoInicial(pedido, p.cad))
      avisar('Mudança guardada: aguardando o cliente')
    })
  }

  function descartar() {
    if (!mudanca || !pedido || !jobNaMudanca) return
    void executar(async () => {
      const e = estadoInicial(pedido, p.cad)
      const total = calcularOrcamento(e, p.contextoDoCalculo(e)).total
      await descartarMudanca({
        mudancaId: mudanca.id,
        atualizadoEm: mudanca.atualizadoEm,
        valorDoPedido: valorDoPedidoAtual({ pedidoAtual: pedido, total, job: jobNaMudanca }),
      })
      depoisDeGravar()
      avisar('Mudança descartada')
    })
  }

  function clienteAprovou() {
    if (!mudanca || !pedido || !job) return
    void executar(async () => {
      if (!dados.data) throw new Error('Ainda carregando. Tente de novo em instantes.')
      const estrutura = await lerEstruturaDoJob(job.id)
      const permitida = mudancaDeValorPermitida({
        valorDe: job.valor,
        valorPara: mudanca.valorPara,
        notaEmVigor: estrutura.notaEmVigor,
        recebidoEmVigor: estrutura.recebidoEmVigor,
        pagoSemNota: estrutura.pagoSemNota,
      })
      if (!permitida.ok) throw new Error(permitida.mensagem)
      let etapas: ReturnType<typeof etapasDaMudanca> = []
      if (mudanca.proposta !== null) {
        const proposta = pedidoComProposta(pedido, mudanca.proposta)
        const conferida = conferirMudanca({ pedidoAtual: pedido, proposta, catalogo: p.cad.catalogo })
        if (!conferida.ok) throw new Error(conferida.mensagem)
        etapas = etapasDaMudanca({
          pedidoAtual: pedido,
          pedidoNovo: proposta,
          estrutura,
          idiomas: dados.data.idiomas,
          tiposEtapa: dados.data.tiposEtapa,
          catalogo: p.cad.catalogo,
          fornecedoresAtivos: new Set(p.cad.pessoas.filter((x) => x.ativo).map((x) => x.id)),
          dataAprovacao: hoje(),
          cal: p.cad.calendario,
        })
      }
      const r = await aprovarMudanca({
        mudancaId: mudanca.id,
        etapas,
        valorNovo: mudanca.valorPara,
        mudancaVersao: mudanca.atualizadoEm,
      })
      depoisDeGravar()
      void qc.invalidateQueries({ queryKey: ['orcamentos'] })
      void qc.invalidateQueries({ queryKey: ['avisos'] })
      void qc.invalidateQueries({ queryKey: ['meus-servicos'] })
      const valor = `valor do job ${formatarDinheiro(r.valor, 'BRL')}`
      avisar(
        r.etapasCriadas > 0
          ? `Cliente aprovou: ${valor} · ${r.etapasCriadas === 1 ? '1 etapa nova' : `${r.etapasCriadas} etapas novas`} a alocar`
          : `Cliente aprovou: ${valor}`,
      )
      p.aoRecarregar()
    })
  }

  return {
    /** Pode abrir "Mudar o pedido" e marcar "Cliente aprovou" (coordenação e comercial, job ativo). */
    podeMudar,
    /** "Aguardando o cliente aprovar o novo valor (de R$ X para R$ Y)"; nulo sem mudança aguardando. */
    texto,
    /** Há proposta guardada (arquivo, idioma ou serviço a mais): só então se descarta. */
    temProposta: mudanca !== null && mudanca.proposta !== null,
    temMudanca: texto !== null,
    emMudanca,
    gravando,
    erro,
    abrir,
    fechar,
    guardar,
    descartar,
    clienteAprovou,
  }
}
