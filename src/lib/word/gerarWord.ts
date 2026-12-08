/**
 * Gera o Word do orçamento no navegador (T-66, Plano 3.5): baixa o modelo e a imagem da assinatura do bucket
 * privado `modelos` (Storage do próprio Supabase), preenche, registra em `orcamento_documentos` e só então entrega
 * o arquivo. Nenhum dado do orçamento sai para serviço externo.
 *
 * Carregado só no clique (`import()`), para o código do Word não pesar na abertura do sistema.
 */
import type { QueryClient } from '@tanstack/react-query'
import type { ModeloWord } from '@/domain/configuracao'
import type { AvisoDoWord, ConteudoDoWord } from '@/domain/orcamento/conteudoWord'
import { ehBloqueioDoVerComo, MENSAGEM_VER_COMO } from '@/domain/verComo'
import { supabase } from '../supabase'
import { ErroDoWord, FALHA_AO_GERAR } from './erros'
import { dimensoesDaImagem } from './imagem'
import { abrirPacote } from './pacote'
import { preencherModeloWord } from './preencherModelo'

const BUCKET = 'modelos'
const TIPO_DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'

/** Bytes de um objeto do bucket; guardados na sessão (cada envio é um objeto novo, então nunca ficam velhos). */
function bytesDoBucket(qc: QueryClient, caminho: string): Promise<Uint8Array> {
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

function entregar(bytes: Uint8Array, nomeArquivo: string): void {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: TIPO_DOCX }))
  const link = document.createElement('a')
  link.href = url
  link.download = nomeArquivo
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export interface PedidoDoWord {
  orcamentoId: string
  conteudo: ConteudoDoWord
  modelo: ModeloWord
  /** Caminho do modelo no bucket (`modelos_documento.arquivo_path`). */
  modeloPath: string
  /** Imagem da assinatura do consultor (`assinaturas_consultores.imagem_assinatura_path`). */
  imagemPath: string | null
  nomeArquivo: string
}

/**
 * Baixa, preenche, registra e entrega. Devolve os avisos que só se sabem ao gerar (imagem ilegível). Falha no registro (por exemplo, número diferente do orçamento ou sem
 * permissão) = o arquivo não é entregue.
 */
export async function gerarWord(qc: QueryClient, p: PedidoDoWord): Promise<AvisoDoWord[]> {
  let bytes: Uint8Array
  const avisos: AvisoDoWord[] = []
  try {
    const partes = abrirPacote(await bytesDoBucket(qc, p.modeloPath))
    if (!partes)
      throw new ErroDoWord('O modelo de Word enviado não abre. A coordenação deve trocá-lo em Configurações.')
    let imagem = null
    if (p.imagemPath && p.conteudo.assinatura.temImagem) {
      const b = await bytesDoBucket(qc, p.imagemPath)
      const dimensoes = dimensoesDaImagem(b)
      imagem = dimensoes ? { bytes: b, dimensoes } : null
      if (!dimensoes) avisos.push('imagem_ilegivel')
    }
    bytes = preencherModeloWord(partes, p.conteudo, imagem)
  } catch (e) {
    if (e instanceof ErroDoWord) throw e
    throw new ErroDoWord(FALHA_AO_GERAR, { cause: e })
  }

  const { error } = await supabase.rpc('registrar_documento_orcamento', {
    p_orcamento_id: p.orcamentoId,
    p_tipo: 'docx',
    p_modelo: p.modelo,
    p_numero_impresso: p.conteudo.numero,
    p_nome_arquivo: p.nomeArquivo,
  })
  // No "Ver como" o registro é bloqueado: o arquivo não é entregue (nada é gravado).
  if (error) throw new ErroDoWord(ehBloqueioDoVerComo(error) ? MENSAGEM_VER_COMO : FALHA_AO_GERAR, { cause: error })
  entregar(bytes, p.nomeArquivo)
  return avisos
}
