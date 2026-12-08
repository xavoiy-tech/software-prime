/**
 * Gera o PDF do orçamento no navegador (T-67, caminho A, Plano 3.4): baixa o modelo de Word do consultor e a imagem
 * da assinatura do bucket privado `modelos` (Storage do próprio Supabase), desenha o PDF com o mesmo conteúdo do
 * Word, registra em `orcamento_documentos` e só então entrega o arquivo. Nenhum dado do orçamento sai do navegador
 * além do registro (R8); o arquivo não é guardado (R7).
 *
 * Carregado só no clique (`import()`): o pdfmake e as letras não pesam na abertura do sistema.
 */
import type { QueryClient } from '@tanstack/react-query'
import type { ModeloWord } from '@/domain/configuracao'
import type { AvisoDoDocumento, ConteudoDoWord } from '@/domain/orcamento/conteudoWord'
import { ehBloqueioDoVerComo, MENSAGEM_VER_COMO } from '@/domain/verComo'
import { supabase } from '../supabase'
import { bytesDoBucket, entregarArquivo } from '../word/bucket'
import { abrirPacote } from '../word/pacote'
import { paraBase64 } from './cabecalhoDoModelo'
import { ErroDoPdf, FALHA_AO_GERAR_PDF } from './erros'
import { bytesDoPdf, type PdfMake, prepararPdfMake } from './gerador'
import { montarPdf } from './montarPdf'

/** Endereços das letras (arquivos do próprio sistema, baixados só no primeiro PDF da sessão). */
const LETRAS = import.meta.glob<string>('./fontes/*.ttf', { query: '?url', import: 'default', eager: true })

async function letraDoSistema(arquivo: string): Promise<string> {
  const url = LETRAS[`./fontes/${arquivo}`]
  if (!url) throw new Error(`letra ${arquivo} não encontrada`)
  const resposta = await fetch(url)
  if (!resposta.ok) throw new Error(`letra ${arquivo}: ${resposta.status}`)
  return paraBase64(new Uint8Array(await resposta.arrayBuffer()))
}

let pdfmake: Promise<PdfMake> | null = null

/** O pdfmake pronto, uma vez por sessão (se falhar, tenta de novo no próximo clique). */
function pdfmakePronto(): Promise<PdfMake> {
  pdfmake ??= prepararPdfMake(letraDoSistema).catch((e) => {
    pdfmake = null
    throw e
  })
  return pdfmake
}

export interface PedidoDoPdf {
  orcamentoId: string
  conteudo: ConteudoDoWord
  modelo: ModeloWord
  /** Caminho do modelo de Word no bucket (`modelos_documento.arquivo_path`): o cabeçalho vem dele. */
  modeloPath: string
  /** Imagem da assinatura do consultor (`assinaturas_consultores.imagem_assinatura_path`). */
  imagemPath: string | null
  nomeArquivo: string
}

/**
 * Baixa, desenha, registra e entrega. Devolve os avisos que só se sabem ao gerar (imagem ou cabeçalho ilegível).
 * Falha no registro (número diferente do orçamento, sem permissão) = o arquivo não é entregue (R6).
 */
export async function gerarPdf(qc: QueryClient, p: PedidoDoPdf): Promise<AvisoDoDocumento[]> {
  let bytes: Uint8Array
  let avisos: AvisoDoDocumento[]
  try {
    const partes = abrirPacote(await bytesDoBucket(qc, p.modeloPath))
    if (!partes) throw new ErroDoPdf('O modelo de Word enviado não abre. A coordenação deve trocá-lo em Configurações.')
    const imagem = p.imagemPath && p.conteudo.assinatura.temImagem ? await bytesDoBucket(qc, p.imagemPath) : null
    const montado = montarPdf(partes, p.conteudo, imagem)
    avisos = montado.avisos
    bytes = await bytesDoPdf(await pdfmakePronto(), montado.definicao)
  } catch (e) {
    if (e instanceof ErroDoPdf) throw e
    throw new ErroDoPdf(FALHA_AO_GERAR_PDF, { cause: e })
  }

  const { error } = await supabase.rpc('registrar_documento_orcamento', {
    p_orcamento_id: p.orcamentoId,
    p_tipo: 'pdf',
    p_modelo: p.modelo,
    p_numero_impresso: p.conteudo.numero,
    p_nome_arquivo: p.nomeArquivo,
  })
  // No "Ver como" o registro é bloqueado: o arquivo não é entregue (nada é gravado).
  if (error) throw new ErroDoPdf(ehBloqueioDoVerComo(error) ? MENSAGEM_VER_COMO : FALHA_AO_GERAR_PDF, { cause: error })
  entregarArquivo(bytes, p.nomeArquivo, 'application/pdf')
  return avisos
}
