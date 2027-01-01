import { useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { useAviso } from '@/app/ui'
import type { Perfil } from '@/domain/equipe'
import { formatarDinheiro } from '@/domain/formato'
import {
  type EstruturaDoJob,
  MSG_DESCARTAR_SO_RETIRADA,
  MSG_PERFIL_MANTER_VALOR,
  manterValorPermitido,
  PERFIS_QUE_MANTEM_O_VALOR,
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
import { rotuloDoClienteAprovou, situacaoDoValorPendente } from '@/domain/job/valorNovoDoFornecedor'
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
  CHAVE_MUDANCA_DO_PEDIDO,
  descartarMudanca,
  guardarMudanca,
  lerEstruturaDoJob,
  manterValorDaMudanca,
  useMudancaDoPedido as useLeituraDaMudanca,
  useValoresAConfirmar,
} from '@/lib/mudancaDoJob'
import { criarExternoPendente, ErroDoOrcamento } from '@/lib/orcamentoFuncoes'
import type { CadastrosDoFormulario } from './formulario/ProvedorDoFormulario'
import { aprovarMudancaGuardada, contaDoPedido, diferencaMantida, textoDoClienteAprovou } from './mudancaGuardada'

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

  const valores = useValoresAConfirmar(job !== null && mudanca !== null)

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

  const valoresAConfirmar = (valores.data ?? []).filter(
    (v) => v.jobId === job?.id && situacaoDoValorPendente(v, propostaNoPedido).tipo === 'a-confirmar',
  )

  /** A diferença mantida por "Manter o valor", que vai junto na mudança (revisão B5 (2), detalhe 2). */
  function comDiferencaMantida(j: JobNaMudanca): JobNaMudanca {
    if (!leitura.data || !pedido) return j
    const conta = contaDoPedido(p.cad, p.contextoDoCalculo)
    return {
      ...j,
      valorMantido: diferencaMantida({ leitura: leitura.data, pedido, semCobranca: p.semCobranca, conta }),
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
      const jobComDiferenca = comDiferencaMantida(jobNaMudanca)
      const conferida = conferirParaGuardar({
        pedidoAtual: pedido,
        proposta: atual.orc,
        total: calculo.total,
        catalogo: p.cad.catalogo,
        job: jobComDiferenca,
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
          job: jobComDiferenca,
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
    // A retirada não se descarta (revisão B3, item 5): o botão nem aparece; a frase cobre o clique que chegar.
    if (mudanca.proposta === null) {
      setErro(MSG_DESCARTAR_SO_RETIRADA)
      return
    }
    void executar(async () => {
      const e = estadoInicial(pedido, p.cad)
      const total = calcularOrcamento(e, p.contextoDoCalculo(e)).total
      await descartarMudanca({
        mudancaId: mudanca.id,
        atualizadoEm: mudanca.atualizadoEm,
        valorDoPedido: valorDoPedidoAtual({ pedidoAtual: pedido, total, job: comDiferencaMantida(jobNaMudanca) }),
      })
      depoisDeGravar()
      avisar('Mudança descartada')
    })
  }

  function clienteAprovou() {
    if (!mudanca || !pedido || !leitura.data) return
    const lido = leitura.data
    void executar(async () => {
      const r = await aprovarMudancaGuardada({ pedido, leitura: lido, cad: p.cad, dados: dados.data })
      depoisDeGravar()
      void qc.invalidateQueries({ queryKey: ['orcamentos'] })
      void qc.invalidateQueries({ queryKey: ['avisos'] })
      void qc.invalidateQueries({ queryKey: ['meus-servicos'] })
      avisar(textoDoClienteAprovou(r))
      p.aoRecarregar()
    })
  }

  /**
   * "Manter o valor" (pergunta 1, provisório): a coordenação fecha a mudança só de retirada com o valor de antes, com
   * motivo, quando nota, pagamento ou baixa sem nota impedem o valor novo. Nada financeiro muda.
   */
  function manterValor(motivo: string) {
    if (!mudanca || !job) return
    void executar(async () => {
      if (p.perfil === null || !PERFIS_QUE_MANTEM_O_VALOR.includes(p.perfil)) throw new Error(MSG_PERFIL_MANTER_VALOR)
      const estrutura = await lerEstruturaDoJob(job.id)
      const permitido = manterValorPermitido({
        temProposta: mudanca.proposta !== null,
        motivo,
        valorDe: job.valor,
        valorPara: mudanca.valorPara,
        notaEmVigor: estrutura.notaEmVigor,
        recebidoEmVigor: estrutura.recebidoEmVigor,
        pagoSemNota: estrutura.pagoSemNota,
      })
      if (!permitido.ok) throw new Error(permitido.mensagem)
      await manterValorDaMudanca({ mudancaId: mudanca.id, motivo: motivo.trim(), mudancaVersao: mudanca.atualizadoEm })
      depoisDeGravar()
      void qc.invalidateQueries({ queryKey: ['orcamentos'] })
      void qc.invalidateQueries({ queryKey: ['avisos'] })
      avisar(`Valor mantido: ${formatarDinheiro(job.valor, 'BRL')}`)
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
    /** O segundo clique do "Cliente aprovou": diz se continua havendo valor a confirmar depois dele (T-196). */
    rotuloClienteAprovou: rotuloDoClienteAprovou(valoresAConfirmar),
    emMudanca,
    gravando,
    erro,
    abrir,
    fechar,
    guardar,
    descartar,
    clienteAprovou,
    manterValor,
    /** O job e a mudança lidos (nulos enquanto não chegam). */
    leitura: leitura.data ?? null,
  }
}
