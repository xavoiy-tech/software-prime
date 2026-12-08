/**
 * Comum ao Word (T-66) e ao PDF (T-67) do orçamento: baixar do bucket privado `modelos` (Storage do próprio
 * Supabase) e entregar o arquivo gerado no navegador.
 */
import type { QueryClient } from '@tanstack/react-query'
import { supabase } from '../supabase'

const BUCKET = 'modelos'

/** Bytes de um objeto do bucket; guardados na sessão (cada envio é um objeto novo, então nunca ficam velhos). */
export function bytesDoBucket(qc: QueryClient, caminho: string): Promise<Uint8Array> {
  return qc.fetchQuery({
    queryKey: ['bucket-modelos', caminho],
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: 30 * 60 * 1000,
    queryFn: async () => {
      const { data, error } = await supabase.storage.from(BUCKET).download(caminho)
      if (error) throw error
      return new Uint8Array(await data.arrayBuffer())
    },
  })
}

/** Baixa o arquivo no navegador de quem clicou (nada é guardado: `docs/11` item 20). */
export function entregarArquivo(bytes: Uint8Array, nomeArquivo: string, tipo: string): void {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: tipo }))
  const link = document.createElement('a')
  link.href = url
  link.download = nomeArquivo
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
