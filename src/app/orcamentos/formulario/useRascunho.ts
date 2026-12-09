import { useCallback, useEffect, useState } from 'react'
import type { EstadoDoFormulario } from '@/domain/orcamento/formulario'
import {
  chaveDoRascunho,
  criarRascunho,
  deveGuardarRascunho,
  deveOferecerRascunho,
  lerRascunho,
  type Rascunho,
} from '@/domain/orcamento/rascunho'
import { criarAgendaDoRascunho } from './agendaDoRascunho'

const ESPERA_MS = 700

function ler(chave: string): Rascunho | null {
  try {
    return lerRascunho(localStorage.getItem(chave))
  } catch {
    return null
  }
}

function gravar(chave: string, r: Rascunho) {
  try {
    localStorage.setItem(chave, JSON.stringify(r))
  } catch {
    // navegador sem espaço ou sem permissão: o rascunho é só uma ajuda
  }
}

export function apagarRascunho(pessoaId: string | null, orcamentoId: string | null) {
  if (!pessoaId) return
  try {
    localStorage.removeItem(chaveDoRascunho(pessoaId, orcamentoId))
  } catch {
    // idem
  }
}

/**
 * R31: guarda o formulário no navegador cerca de 0,7 s depois de cada mudança (só em edição, com cliente ou
 * serviço, e só se algo mudou desde a abertura ou a última gravação) e grava na hora ao fechar a janela com uma
 * gravação pendente. Ao abrir, oferece o rascunho mais novo que o orçamento gravado; mexer no formulário com a
 * oferta aberta descarta a oferta (o novo rascunho passa a valer, a oferta continua guardada até lá).
 */
export function useRascunho(pessoaId: string | null, estado: EstadoDoFormulario, emEdicao: boolean) {
  const id = estado.orc.id
  const [oferta, setOferta] = useState<Rascunho | null>(() => {
    if (!pessoaId) return null
    const r = ler(chaveDoRascunho(pessoaId, id))
    return r && deveOferecerRascunho(r, estado.orc.atualizadoEm) ? r : null
  })
  const [inicial] = useState(estado)
  // O que está gravado (no banco ou como aberto): igual a ele, não há o que guardar.
  const [base, setBase] = useState(estado)
  const [agenda] = useState(() => criarAgendaDoRascunho<Rascunho>(gravar, ESPERA_MS))

  useEffect(() => {
    if (!pessoaId || !deveGuardarRascunho(estado, emEdicao, base)) return
    agenda.agendar(chaveDoRascunho(pessoaId, id), criarRascunho(estado, new Date()))
  }, [pessoaId, id, estado, emEdicao, base, agenda])

  // Fechar a janela até 0,7 s depois da última tecla: grava já.
  useEffect(() => () => agenda.descarregar(), [agenda])

  useEffect(() => {
    if (oferta && estado !== inicial) setOferta(null)
  }, [oferta, estado, inicial])

  const descartar = useCallback(() => {
    apagarRascunho(pessoaId, id)
    setOferta(null)
  }, [pessoaId, id])

  /** Salvo ou reservado: esquece a gravação pendente e passa a comparar com o estado gravado. */
  const marcarGravado = useCallback(
    (gravado: EstadoDoFormulario) => {
      agenda.cancelar()
      setBase(gravado)
    },
    [agenda],
  )

  /** O que está gravado no banco (ou como foi aberto): a tela diferente dele tem alteração não gravada (T-136). */
  return { oferta, descartar, fecharOferta: () => setOferta(null), marcarGravado, gravado: base }
}
