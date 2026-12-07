import { useEffect, useRef } from 'react'
import { aplicarPrecosDoCliente, chaveDaSugestao, type SugestaoAnterior } from '@/domain/orcamento/formularioValores'
import { useFormularioOrcamento } from '../ProvedorDoFormulario'

/**
 * Preenche o preço e a unidade com a tabela do cliente (V3). Só em edição. Dispara na primeira vez em que a seção
 * aparece e depois só quando mudam cliente, serviço, idioma, formatação ou moeda. Orçamento já salvo não recebe
 * sugestão ao abrir: só reage a uma dessas mudanças. O que a pessoa digitou nunca é sobrescrito (regra do domínio):
 * o hook guarda o estado e o cliente da conferência anterior para o domínio saber o que a tabela anterior sugeria
 * em cada destino (e trocar de cliente reaplicar a tabela do novo onde o preço ainda era sugestão).
 */
export function useSugestaoDePrecos() {
  const { estado, alterar, cadastros, somenteLeitura } = useFormularioOrcamento()
  const chave = chaveDaSugestao(estado)
  const { cliente, catalogo } = cadastros
  const salvo = estado.orc.idsDasOpcoes.length > 0
  // `null` = ainda não conferiu; orçamento salvo começa já conferido (a chave de quando abriu).
  const conferida = useRef<string | null>(salvo ? chave : null)
  const anterior = useRef<SugestaoAnterior | null>(salvo ? { estado, cliente } : null)

  useEffect(() => {
    if (somenteLeitura || conferida.current === chave) return
    conferida.current = chave
    const antes = anterior.current
    anterior.current = { estado, cliente }
    alterar((e) => aplicarPrecosDoCliente(e, { cliente, catalogo, anterior: antes }))
  }, [somenteLeitura, chave, alterar, estado, cliente, catalogo])
}
