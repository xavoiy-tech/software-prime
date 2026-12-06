import { useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { useAviso } from '@/app/ui'
import type { ClienteCadastro } from '@/domain/clientes'
import { type ContextoDoCalculo, calcularOrcamento } from '@/domain/orcamento/calculo'
import type { EstadoDoFormulario } from '@/domain/orcamento/formulario'
import { faltaParaReservar, tipoDoCliente } from '@/domain/orcamento/formularioCabecalho'
import {
  aplicarGravacao,
  aplicarReserva,
  comClienteCadastrado,
  comSolicitanteCadastrado,
  envioDoFormulario,
  prepararParaSalvar,
  traduzirErroDaGravacao,
} from '@/domain/orcamento/formularioGravacao'
import { nomeDaPasta } from '@/domain/orcamento/transicoes'
import type { CampoDaFalta } from '@/domain/orcamento/validacao'
import { acrescentarSolicitante, criarClientePendente, reservarNumeroOrcamento } from '@/lib/orcamentoFuncoes'
import { useSalvarOrcamento } from '@/lib/orcamentos'
import { apagarRascunho } from './useRascunho'

interface Parametros {
  /** O estado mais recente (lido na hora do clique, não o da última renderização). */
  lerEstado: () => EstadoDoFormulario
  definirEstado: (estado: EstadoDoFormulario) => void
  contextoDoCalculo: (estado: EstadoDoFormulario) => ContextoDoCalculo
  clientes: readonly ClienteCadastro[]
  pessoaId: string | null
  novoId: () => string
  /** Mostra a falta e leva o foco ao campo. */
  mostrarFalta: (mensagem: string, campo: CampoDaFalta | null) => void
  aoSalvar: () => void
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
 * R27–R30: "Salvar" e "Reservar número". A trava vale já no clique (`useRef`), além do botão desabilitado; os ids
 * das opções são preparados uma vez e guardados no estado antes do envio; a primeira gravação que dá certo vence.
 */
export function useGravarOrcamento(p: Parametros) {
  const { avisar } = useAviso()
  const qc = useQueryClient()
  const salvarOrcamento = useSalvarOrcamento()
  const ocupado = useRef(false)
  const gravado = useRef(false)
  const [gravando, setGravando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const [alteradoPorOutraPessoa, setAlteradoPorOutraPessoa] = useState(false)
  const [pastaParaCopiar, setPastaParaCopiar] = useState<string | null>(null)

  function comecar(): boolean {
    if (ocupado.current) return false
    ocupado.current = true
    setGravando(true)
    setErro(null)
    return true
  }
  function terminar() {
    ocupado.current = false
    setGravando(false)
  }
  function falhou(e: unknown) {
    const t = traduzirErroDaGravacao(e, gravado.current)
    if (t.mensagem) setErro(t.mensagem)
    if (t.alteradoPorOutraPessoa) setAlteradoPorOutraPessoa(true)
  }

  async function salvar() {
    if (!comecar()) return
    try {
      const atual = p.lerEstado()
      const preparo = prepararParaSalvar(atual, calcularOrcamento(atual, p.contextoDoCalculo(atual)), p)
      if (preparo.falta) {
        p.mostrarFalta(preparo.falta.mensagem, preparo.falta.campo)
        return
      }
      let e = preparo.estado
      p.definirEstado(e)
      if (!e.orc.clienteId) {
        const c = await criarClientePendente(e.clienteTexto.trim(), e.clienteTipoNovo)
        e = comClienteCadastrado(e, c.id)
        p.definirEstado(e)
        void qc.invalidateQueries({ queryKey: ['clientes'] })
      }
      if (e.orc.clienteId && e.orc.solicitanteNome && tipoDoCliente(atual, p.clientes) !== 'pf') {
        const id = await acrescentarSolicitante(e.orc.clienteId, e.orc.solicitanteNome)
        e = comSolicitanteCadastrado(e, id)
        p.definirEstado(e)
        void qc.invalidateQueries({ queryKey: ['clientes'] })
      }
      const dados = envioDoFormulario(e, calcularOrcamento(e, p.contextoDoCalculo(e)))
      const g = await salvarOrcamento.mutateAsync({ dados, atualizadoEmLido: e.orc.atualizadoEm })
      gravado.current = true
      p.definirEstado(aplicarGravacao(e, g, dados))
      apagarRascunho(p.pessoaId, g.id)
      apagarRascunho(p.pessoaId, null)
      const numero = g.numero ?? e.orc.numeroLegado
      avisar(numero ? `Orçamento ${numero} salvo` : 'Orçamento salvo')
      p.aoSalvar()
    } catch (e) {
      falhou(e)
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
        p.mostrarFalta(falta, { nome: atual.clienteTexto.trim() ? 'clienteTipo' : 'cliente' })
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
      p.definirEstado(aplicarReserva(p.lerEstado(), r))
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
    gravando,
    erro,
    limparErro: () => setErro(null),
    mostrarErro: setErro,
    alteradoPorOutraPessoa,
    pastaParaCopiar,
    setPastaParaCopiar,
  }
}
