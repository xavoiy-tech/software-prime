import { useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { useAviso } from '@/app/ui'
import type { ClienteCadastro, CondicaoPagamento } from '@/domain/clientes'
import { type CalculoDoOrcamento, type ContextoDoCalculo, calcularOrcamento } from '@/domain/orcamento/calculo'
import type { EstadoDoFormulario } from '@/domain/orcamento/formulario'
import {
  clienteDoEstado,
  faltaParaReservar,
  oQueSaiAoSalvar,
  tipoDoCliente,
} from '@/domain/orcamento/formularioCabecalho'
import {
  aplicarGravacao,
  aplicarReserva,
  cadastrarExternosPendentes,
  comClienteCadastrado,
  comSolicitanteCadastrado,
  envioDoFormulario,
  type FaltaMostrada,
  formaQueViraDoCliente,
  prepararParaSalvar,
  traduzirErroDaGravacao,
} from '@/domain/orcamento/formularioGravacao'
import { comParcelasParaSalvar, faltaDasParcelas } from '@/domain/orcamento/formularioParcelas'
import { desfechoDoDocumentoFinal, montarEnvioDocumentoFinal } from '@/domain/orcamento/formularioPrevia'
import type { DadosSalvarOrcamento } from '@/domain/orcamento/gravacao'
import { nomeDaPasta } from '@/domain/orcamento/transicoes'
import type { CampoDaFalta } from '@/domain/orcamento/validacao'
import { CHAVE_CLIENTES } from '@/lib/clientes'
import {
  acrescentarSolicitante,
  criarClientePendente,
  criarExternoPendente,
  receberDocumentoFinal,
  reservarNumeroOrcamento,
} from '@/lib/orcamentoFuncoes'
import { useSalvarOrcamento } from '@/lib/orcamentos'
import { salvarFormaDoCliente } from '@/lib/valoresDoOrcamento'
import { apagarRascunho } from './useRascunho'

interface Parametros {
  /** O estado mais recente (lido na hora do clique, não o da última renderização). */
  lerEstado: () => EstadoDoFormulario
  /** O que está gravado no banco (ou como foi aberto): diz o que o "Salvar" deixaria de ter (T-190). */
  lerGravado: () => EstadoDoFormulario
  definirEstado: (estado: EstadoDoFormulario) => void
  contextoDoCalculo: (estado: EstadoDoFormulario) => ContextoDoCalculo
  clientes: readonly ClienteCadastro[]
  /** Condições de pagamento: dizem se o orçamento pode ter parcelas combinadas (T-83 B5). */
  condicoes: readonly Pick<CondicaoPagamento, 'codigo' | 'modo' | 'parcelasDias'>[]
  pessoaId: string | null
  novoId: () => string
  /** Mostra a falta e leva o foco ao campo. */
  mostrarFalta: (falta: FaltaMostrada, campo: CampoDaFalta | null) => void
  aoSalvar: () => void
  /** Número reservado: a janela passa a conhecer o id do orçamento (não reabre como "novo" vazio). */
  aoReservar: (id: string) => void
  /** Orçamento salvo: o estado gravado no banco (o rascunho deixa de ter o que guardar até a próxima mudança). */
  aoGravarNoBanco: (estado: EstadoDoFormulario) => void
}

/** Copia o nome da pasta; devolve se conseguiu (sem permissão, a tela mostra o nome para copiar à mão). */
export async function copiarTexto(texto: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(texto)
    return true
  } catch {
    return false
  }
}

/**
 * Depois do "Recebi o documento final" (T-59, R7), o "Salvar" grava o orçamento e os marcos numa chamada só.
 * Devolve o que foi gravado e a frase para a tela ("Valor mudou de…" ou "o valor não mudou").
 */
async function gravarDocumentoFinal(e: EstadoDoFormulario, calculo: CalculoDoOrcamento) {
  const pedido = montarEnvioDocumentoFinal(e, calculo)
  const g = await receberDocumentoFinal(pedido)
  const { aviso } = desfechoDoDocumentoFinal({
    antes: e.documentoFinal?.valorAntes ?? null,
    depois: calculo.valores.total,
    enviado: g.reenviar,
    moeda: e.orc.moeda,
  })
  return { g, dados: pedido.p_dados, aviso }
}

/**
 * R27–R30: "Salvar" e "Reservar número". A trava vale já no clique (`useRef`), além do botão desabilitado; os ids
 * das opções são preparados uma vez e guardados no estado antes do envio; a primeira gravação que dá certo vence.
 */
export function useGravarOrcamento(p: Parametros) {
  const { avisar, avisarErro } = useAviso()
  const qc = useQueryClient()
  const salvarOrcamento = useSalvarOrcamento()
  const ocupado = useRef(false)
  /** Os clientes lidos depois de criar cliente ou solicitante nesta gravação (a tela só os vê na próxima desenhada). */
  const clientesGravados = useRef<readonly ClienteCadastro[] | null>(null)
  const [gravando, setGravando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const [alteradoPorOutraPessoa, setAlteradoPorOutraPessoa] = useState(false)
  const [pastaParaCopiar, setPastaParaCopiar] = useState<string | null>(null)
  /** T-190: o "Salvar" parou porque algo sairia do orçamento e espera a pessoa confirmar ou cancelar. */
  const [saidaPendente, setSaidaPendente] = useState<{ manterAberta: boolean } | null>(null)

  function comecar(): boolean {
    if (ocupado.current) return false
    ocupado.current = true
    clientesGravados.current = null
    setSaidaPendente(null)
    setGravando(true)
    setErro(null)
    setAlteradoPorOutraPessoa(false)
    return true
  }
  function terminar() {
    ocupado.current = false
    setGravando(false)
  }
  function falhou(e: unknown) {
    const t = traduzirErroDaGravacao(e, false)
    if (t.mensagem) setErro(t.mensagem)
    if (t.alteradoPorOutraPessoa) setAlteradoPorOutraPessoa(true)
  }

  /**
   * Grava o orçamento. Devolve se gravou. Com `manterAberta` (T-136: os botões Word, PDF e e-mail salvam antes de
   * gerar) a janela não fecha: só passa a conhecer o id do orçamento novo, como na reserva do número.
   */
  async function salvar({
    manterAberta = false,
    confirmado = false,
  }: {
    manterAberta?: boolean
    /** A pessoa já viu o que sai do orçamento e mandou salvar (T-190). */
    confirmado?: boolean
  } = {}): Promise<boolean> {
    if (!comecar()) return false
    try {
      // As parcelas só vão se o bloco está à vista e casa com a condição de agora; senão vai lista vazia (T-83 B5).
      const atual = comParcelasParaSalvar(p.lerEstado(), { condicoes: p.condicoes, clientes: p.clientes })
      const eraNovo = atual.orc.id === null
      const preparo = prepararParaSalvar(atual, calcularOrcamento(atual, p.contextoDoCalculo(atual)), p)
      if (preparo.falta) {
        p.mostrarFalta({ mensagem: preparo.falta.mensagem, origem: 'salvar' }, preparo.falta.campo)
        return false
      }
      const faltaParcelas = faltaDasParcelas(preparo.estado.orc.parcelas)
      if (faltaParcelas) {
        p.mostrarFalta({ mensagem: faltaParcelas, origem: 'salvar' }, { nome: 'condicaoPagamento' })
        return false
      }
      // T-190: nada do que já existe sai sem a pessoa ver. Antes de qualquer gravação; cancelar mantém tudo.
      if (!confirmado && oQueSaiAoSalvar([p.lerEstado(), p.lerGravado()], preparo.estado, p.clientes)) {
        setSaidaPendente({ manterAberta })
        return false
      }
      let e = preparo.estado
      p.definirEstado(e)
      if (!e.orc.clienteId) {
        const c = await criarClientePendente(e.clienteTexto.trim(), e.clienteTipoNovo)
        e = comClienteCadastrado(e, c.id)
        p.definirEstado(e)
      }
      if (e.orc.clienteId && e.orc.solicitanteNome && tipoDoCliente(atual, p.clientes) !== 'pf') {
        const id = await acrescentarSolicitante(e.orc.clienteId, e.orc.solicitanteNome)
        e = comSolicitanteCadastrado(e, id)
        p.definirEstado(e)
      }
      // O cliente ou o solicitante acabou de ser criado: a lista de clientes da tela ainda não o conhece e o cálculo (tipo
      // do cliente, nome do solicitante, Pix) precisa dele. Espera a lista nova antes de seguir (T-136).
      const cadastrado = clienteDoEstado(e, p.clientes)
      const solicitanteId = e.orc.solicitanteId
      if (
        e.orc.clienteId &&
        (!cadastrado || (solicitanteId && !cadastrado.solicitantes.some((s) => s.id === solicitanteId)))
      ) {
        await qc.refetchQueries({ queryKey: CHAVE_CLIENTES })
        clientesGravados.current = qc.getQueryData<ClienteCadastro[]>(CHAVE_CLIENTES) ?? null
      }
      // V13: fornecedor e intérprete digitados sem cadastro viram externos pendentes, um de cada vez; cada id fica no
      // estado na hora, então uma nova tentativa (clique duplo, falha no meio) não cria o mesmo externo outra vez.
      const externos = await cadastrarExternosPendentes(
        e,
        (x) => criarExternoPendente(x.nome, x.categoria, x.par ?? undefined),
        p.definirEstado,
      )
      e = externos.estado
      if (externos.cadastrados) {
        void qc.invalidateQueries({ queryKey: ['externos'] })
        void qc.invalidateQueries({ queryKey: ['pessoas'] })
      }
      const calculo = calcularOrcamento(e, p.contextoDoCalculo(e))
      let aviso: string | null = null
      let dados: DadosSalvarOrcamento
      let g: { id: string; numero: number | null; atualizadoEm: string }
      if (e.documentoFinal) {
        try {
          ;({ g, dados, aviso } = await gravarDocumentoFinal(e, calculo))
        } finally {
          void qc.invalidateQueries({ queryKey: ['orcamentos'] })
        }
      } else {
        dados = envioDoFormulario(e, calculo)
        g = await salvarOrcamento.mutateAsync({
          dados,
          atualizadoEmLido: e.orc.atualizadoEm,
          parcelas: e.orc.parcelas,
        })
      }
      const salvo = { ...aplicarGravacao(e, g, dados), documentoFinal: null }
      p.definirEstado(salvo)
      p.aoGravarNoBanco(salvo)
      apagarRascunho(p.pessoaId, g.id)
      apagarRascunho(p.pessoaId, null)
      const numero = g.numero ?? e.orc.numeroLegado
      avisar(aviso ?? (numero ? `Orçamento ${numero} salvo` : 'Orçamento salvo'))
      // V24: a forma de pagamento escolhida vira a do cliente. O orçamento já está salvo: se isto falhar, só avisa.
      const cliente = clienteDoEstado(e, p.clientes)
      const forma = formaQueViraDoCliente(e, cliente)
      if (cliente && forma) {
        try {
          await salvarFormaDoCliente(cliente.id, forma)
          void qc.invalidateQueries({ queryKey: ['clientes'] })
        } catch {
          avisarErro('Não foi possível atualizar a forma de pagamento do cliente.')
        }
      }
      if (manterAberta) {
        if (eraNovo) p.aoReservar(g.id)
      } else p.aoSalvar()
      return true
    } catch (e) {
      falhou(e)
      return false
    } finally {
      terminar()
    }
  }

  async function reservar() {
    if (!comecar()) return
    try {
      const atual = p.lerEstado()
      const falta = faltaParaReservar(atual, p.clientes)
      if (falta) {
        p.mostrarFalta(
          { mensagem: falta, origem: 'reservar' },
          { nome: atual.clienteTexto.trim() ? 'clienteTipo' : 'cliente' },
        )
        return
      }
      const tipo = tipoDoCliente(atual, p.clientes)
      const r = await reservarNumeroOrcamento({
        clienteId: atual.orc.clienteId,
        clienteNome: atual.orc.clienteId ? undefined : atual.clienteTexto.trim(),
        clienteTipo: atual.orc.clienteId ? null : atual.clienteTipoNovo,
        solicitanteNome: tipo !== 'pf' ? atual.solicitanteTexto.trim() || undefined : undefined,
        consultorId: atual.orc.consultorId,
        recebidoEm: atual.orc.recebidoEm ?? undefined,
      })
      // A reserva grava só o cabeçalho: o resto do que foi digitado continua no rascunho, agora com o id.
      p.definirEstado(aplicarReserva(p.lerEstado(), r))
      p.aoReservar(r.id)
      apagarRascunho(p.pessoaId, null)
      void qc.invalidateQueries({ queryKey: ['orcamentos'] })
      void qc.invalidateQueries({ queryKey: ['numeracao'] })
      if (r.clienteCriado || r.solicitanteId) void qc.invalidateQueries({ queryKey: ['clientes'] })
      const pasta = nomeDaPasta({ numero: r.numero, clienteNome: r.clienteNome })
      if (await copiarTexto(pasta)) {
        avisar(`Orçamento nº ${r.numero} reservado · nome da pasta copiado`)
      } else {
        avisar(`Orçamento nº ${r.numero} reservado`)
        setPastaParaCopiar(pasta)
      }
    } catch (e) {
      falhou(e)
    } finally {
      terminar()
    }
  }

  return {
    salvar,
    reservar,
    saidaPendente,
    cancelarSaida: () => setSaidaPendente(null),
    /** Os clientes de agora: depois de gravar um cliente ou solicitante novo, já com ele. */
    clientesDeAgora: (): readonly ClienteCadastro[] => clientesGravados.current ?? p.clientes,
    gravando,
    erro,
    limparErro: () => setErro(null),
    mostrarErro: setErro,
    alteradoPorOutraPessoa,
    pastaParaCopiar,
    setPastaParaCopiar,
  }
}
