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
import { bytesDoBucket, entregarArquivo } from './bucket'
import { ErroDoWord, FALHA_AO_GERAR } from './erros'
import { dimensoesDaImagem } from './imagem'
import { abrirPacote } from './pacote'
import { preencherModeloWord } from './preencherModelo'

const TIPO_DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'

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
  entregarArquivo(bytes, p.nomeArquivo, TIPO_DOCX)
  return avisos
}
