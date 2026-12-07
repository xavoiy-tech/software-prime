import { useCallback, useEffect, useRef, useState } from 'react'
import { aplicarLeituraAoBloco, type ResultadoDaLeitura } from '@/domain/orcamento/arquivosDoItem'
import { lerArquivos } from '@/lib/leitura-arquivos'
import { useFormularioOrcamento } from './ProvedorDoFormulario'

const NENHUMA: string[] = []

/** Os nomes da lista do bloco juntos: muda quando a lista muda. */
const chaveDaLista = (bloco: { arquivos: { nome: string }[] } | undefined) =>
  JSON.stringify((bloco?.arquivos ?? []).map((a) => a.nome))

/**
 * Leitura dos arquivos escolhidos para um bloco (T-55, R20). A leitura roda só no navegador; o resultado é
 * aplicado ao bloco **pelo id** e sobre o estado de depois da leitura. Janela fechada ou orçamento só leitura:
 * o resultado é descartado.
 */
export function useLeituraDeArquivos(idDoBloco: string, soDuracao: boolean) {
  const { estado, alterar, somenteLeitura } = useFormularioOrcamento()
  const [lendo, setLendo] = useState(0)
  // As frases valem para a lista que acabou de ser lida: mexer na lista (×, editar, colar) as faz sumir.
  const [lida, setLida] = useState<{ mensagens: string[]; lista: string }>({ mensagens: [], lista: '' })
  const listaAtual = chaveDaLista(estado.orc.itens.find((x) => x.id === idDoBloco))
  const mensagens = lida.lista === listaAtual ? lida.mensagens : NENHUMA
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
      setLida({ mensagens: [], lista: '' })
      try {
        const leituras = await lerArquivos(arquivos, { soDuracao })
        if (!vivo.current || !leituraLiberada.current) return false
        let resultado: ResultadoDaLeitura | null = null
        alterar((estado, ctx) => {
          resultado = aplicarLeituraAoBloco(estado, idDoBloco, leituras, ctx)
          return resultado
        })
        const r = resultado as ResultadoDaLeitura | null
        const depois = r?.estado.orc.itens.find((x) => x.id === idDoBloco)
        setLida({ mensagens: r?.mensagens ?? [], lista: chaveDaLista(depois) })
        return true
      } finally {
        if (vivo.current) setLendo(0)
      }
    },
    [alterar, idDoBloco, soDuracao],
  )

  return { lendo, mensagens, ler }
}
