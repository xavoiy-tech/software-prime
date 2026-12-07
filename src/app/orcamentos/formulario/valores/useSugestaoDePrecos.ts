import { useEffect, useRef } from 'react'
import { aplicarPrecosDoCliente, chaveDaSugestao } from '@/domain/orcamento/formularioValores'
import { useFormularioOrcamento } from '../ProvedorDoFormulario'

/**
 * Preenche o preço e a unidade com a tabela do cliente (V3). Só em edição. Dispara na primeira vez em que a seção
 * aparece e depois só quando mudam cliente, serviço, idioma, formatação ou moeda. Orçamento já salvo não recebe
 * sugestão ao abrir: só reage a uma dessas mudanças. O que a pessoa digitou nunca é sobrescrito (regra do domínio).
 */
export function useSugestaoDePrecos() {
  const { estado, alterar, cadastros, somenteLeitura } = useFormularioOrcamento()
  const chave = chaveDaSugestao(estado)
  const salvo = estado.orc.idsDasOpcoes.length > 0
  // `null` = ainda não conferiu; orçamento salvo começa já conferido (a chave de quando abriu).
  const conferida = useRef<string | null>(salvo ? chave : null)
  const { cliente, catalogo } = cadastros

  useEffect(() => {
    if (somenteLeitura || conferida.current === chave) return
    conferida.current = chave
    alterar((e) => aplicarPrecosDoCliente(e, { cliente, catalogo }))
  }, [somenteLeitura, chave, alterar, cliente, catalogo])
}
