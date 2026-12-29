import { useEffect, useRef } from 'react'
import { tipoParaPrecoPadrao } from '@/domain/orcamento/formularioCabecalho'
import { aplicarPrecosDoCliente, chaveDaSugestao, type SugestaoAnterior } from '@/domain/orcamento/formularioValores'
import { useFormularioOrcamento } from '../ProvedorDoFormulario'

/**
 * Preenche o preço e a unidade com a tabela do cliente e, onde o cliente não tem preço do serviço, com a tabela
 * padrão da Prime pelo tipo do cliente (V3, T-123). Só em edição. Dispara na primeira vez em que a seção aparece e
 * depois só quando mudam cliente, tipo do cliente novo, serviço, idioma, formatação ou moeda. Orçamento já salvo
 * não recebe sugestão ao abrir: só reage a uma dessas mudanças. O que a pessoa digitou nunca é sobrescrito (regra do
 * domínio): o hook guarda o estado, o cliente, a tabela padrão e o tipo da conferência anterior para o domínio
 * saber o que a tabela anterior sugeria em cada destino (e trocar de cliente reaplicar a tabela do novo onde o
 * preço ainda era sugestão).
 */
export function useSugestaoDePrecos() {
  const { estado, alterar, cadastros, somenteLeitura } = useFormularioOrcamento()
  const { cliente, catalogo, clientes, precosPadrao } = cadastros
  // Cliente cadastrado sem tipo usa a tabela padrão de empresa (T-126).
  const tipoCliente = tipoParaPrecoPadrao(estado, clientes)
  const chave = chaveDaSugestao(estado, tipoCliente)
  const salvo = estado.orc.idsDasOpcoes.length > 0
  // `null` = ainda não conferiu; orçamento salvo começa já conferido (a chave de quando abriu).
  const conferida = useRef<string | null>(salvo ? chave : null)
  const anterior = useRef<SugestaoAnterior | null>(
    salvo ? { estado, cliente, padrao: precosPadrao, tipoCliente } : null,
  )

  useEffect(() => {
    if (somenteLeitura || conferida.current === chave) return
    conferida.current = chave
    const antes = anterior.current
    anterior.current = { estado, cliente, padrao: precosPadrao, tipoCliente }
    alterar((e) => aplicarPrecosDoCliente(e, { cliente, catalogo, anterior: antes, padrao: precosPadrao, tipoCliente }))
  }, [somenteLeitura, chave, alterar, estado, cliente, catalogo, precosPadrao, tipoCliente])
}
