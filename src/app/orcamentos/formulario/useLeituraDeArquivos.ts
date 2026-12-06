import { useCallback, useEffect, useRef, useState } from 'react'
import { aplicarLeituraAoBloco, type ResultadoDaLeitura } from '@/domain/orcamento/arquivosDoItem'
import { lerArquivos } from '@/lib/leitura-arquivos'
import { useFormularioOrcamento } from './ProvedorDoFormulario'

/**
 * Leitura dos arquivos escolhidos para um bloco (T-55, R20). A leitura roda só no navegador; o resultado é
 * aplicado ao bloco **pelo id** e sobre o estado de depois da leitura. Janela fechada ou orçamento só leitura:
 * o resultado é descartado.
 */
export function useLeituraDeArquivos(idDoBloco: string, soDuracao: boolean) {
  const { alterar, somenteLeitura } = useFormularioOrcamento()
  const [lendo, setLendo] = useState(0)
  const [mensagens, setMensagens] = useState<string[]>([])
  const vivo = useRef(true)
  const leituraLiberada = useRef(!somenteLeitura)
  leituraLiberada.current = !somenteLeitura

  useEffect(() => {
    vivo.current = true
    return () => {
      vivo.current = false
    }
  }, [])

  /** Lê os arquivos e substitui a lista do bloco; devolve true se aplicou. */
  const ler = useCallback(
    async (arquivos: readonly File[]): Promise<boolean> => {
      if (!arquivos.length || !leituraLiberada.current) return false
      setLendo(arquivos.length)
      setMensagens([])
      try {
        const leituras = await lerArquivos(arquivos, { soDuracao })
        if (!vivo.current || !leituraLiberada.current) return false
        let resultado: ResultadoDaLeitura | null = null
        alterar((estado, ctx) => {
          resultado = aplicarLeituraAoBloco(estado, idDoBloco, leituras, ctx)
          return resultado
        })
        setMensagens((resultado as ResultadoDaLeitura | null)?.mensagens ?? [])
        return true
      } finally {
        if (vivo.current) setLendo(0)
      }
    },
    [alterar, idDoBloco, soDuracao],
  )

  return { lendo, mensagens, ler, limparMensagens: useCallback(() => setMensagens([]), []) }
}
