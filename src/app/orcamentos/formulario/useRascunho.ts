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
 * R31: guarda o formulário no navegador cerca de 0,7 s depois de cada mudança (só em edição e com cliente ou
 * serviço) e, ao abrir, oferece o rascunho mais novo que o orçamento gravado. Mexer no formulário com a oferta
 * aberta descarta a oferta (o novo rascunho passa a valer).
 */
export function useRascunho(pessoaId: string | null, estado: EstadoDoFormulario, emEdicao: boolean) {
  const id = estado.orc.id
  const [oferta, setOferta] = useState<Rascunho | null>(() => {
    if (!pessoaId) return null
    const r = ler(chaveDoRascunho(pessoaId, id))
    return r && deveOferecerRascunho(r, estado.orc.atualizadoEm) ? r : null
  })
  const [inicial] = useState(estado)

  useEffect(() => {
    if (!pessoaId || !deveGuardarRascunho(estado, emEdicao)) return
    // A oferta continua guardada até a pessoa mexer no formulário.
    if (oferta && estado === inicial) return
    const chave = chaveDoRascunho(pessoaId, id)
    const t = setTimeout(() => gravar(chave, criarRascunho(estado, new Date())), ESPERA_MS)
    return () => clearTimeout(t)
  }, [pessoaId, id, estado, emEdicao, oferta, inicial])

  useEffect(() => {
    if (oferta && estado !== inicial) setOferta(null)
  }, [oferta, estado, inicial])

  const descartar = useCallback(() => {
    apagarRascunho(pessoaId, id)
    setOferta(null)
  }, [pessoaId, id])

  return { oferta, descartar, fecharOferta: () => setOferta(null) }
}
