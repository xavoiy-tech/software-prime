import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ehModeloWord, type ModeloWord } from '@/domain/configuracao'
import { CODIGO_RECUSA } from '@/domain/erros'
import {
  caminhoDaAssinatura,
  caminhoDoModelo,
  conferirImagemAssinatura,
  conferirTamanhoDoModelo,
  mensagemModeloRecusado,
  TIPO_DOCX,
} from '@/domain/modelosWord'
import { ehTempoEsgotado, MENSAGEM_TEMPO_ESGOTADO } from '@/domain/tempoMaximo'
import { ehBloqueioDoVerComo, MENSAGEM_VER_COMO } from '@/domain/verComo'
import { supabase } from './supabase'
import { conferirModelo } from './word/conferirModelo'
import { abrirPacote } from './word/pacote'

// Modelos de Word e imagens de assinatura no bucket privado `modelos` (T-66, parte A). Só a coordenação envia
// (política de storage.objects e de modelos_documento); cada envio é um objeto novo e o antigo fica guardado.

const BUCKET = 'modelos'
const CHAVE_MODELOS = ['modelos_documento'] as const
const CHAVE_ASSINATURAS = ['assinaturas_consultores'] as const

export interface ModeloDocumento {
  codigo: ModeloWord
  nome: string
  arquivoPath: string | null
  nomeArquivo: string | null
  enviadoEm: string | null
}

/** Erro com texto pronto para a tela (arquivo recusado antes de enviar). */
export class ArquivoRecusado extends Error {
  /** Recusa esperada: não vai para o registro de falhas (T-10). */
  readonly code = CODIGO_RECUSA
}

/** Mensagem para a tela: recusa do arquivo, falta de permissão ou genérica. */
export function mensagemDeErroDoEnvio(erro: unknown): string {
  if (erro instanceof ArquivoRecusado) return erro.message
  if (ehBloqueioDoVerComo(erro)) return MENSAGEM_VER_COMO
  if (ehTempoEsgotado(erro)) return MENSAGEM_TEMPO_ESGOTADO
  const e = erro as { code?: string; message?: string; statusCode?: string } | null
  if (e?.code === '42501' || e?.statusCode === '403' || /row-level security/i.test(e?.message ?? ''))
    return 'Só a coordenação pode enviar modelos e assinaturas.'
  return 'Não foi possível enviar. Tente de novo.'
}

export function useModelosWord(habilitada = true) {
  return useQuery({
    enabled: habilitada,
    queryKey: CHAVE_MODELOS,
    queryFn: async (): Promise<ModeloDocumento[]> => {
      const { data, error } = await supabase
        .from('modelos_documento')
        .select('codigo, nome, arquivo_path, nome_arquivo, enviado_em')
        .eq('ativo', true)
        .order('codigo', { ascending: false })
      if (error) throw error
      return data
        .filter((m) => ehModeloWord(m.codigo))
        .map((m) => ({
          codigo: m.codigo as ModeloWord,
          nome: m.nome,
          arquivoPath: m.arquivo_path,
          nomeArquivo: m.nome_arquivo,
          enviadoEm: m.enviado_em,
        }))
    },
  })
}

const bytesDe = async (arquivo: File) => new Uint8Array(await arquivo.arrayBuffer())

/** Confere o .docx (tamanho e âncoras do layout) e só então envia; depois aponta o modelo para o arquivo novo. */
export function useEnviarModelo() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ codigo, arquivo }: { codigo: ModeloWord; arquivo: File }) => {
      const tamanho = conferirTamanhoDoModelo(arquivo.size)
      if (tamanho) throw new ArquivoRecusado(tamanho)
      const partes = abrirPacote(await bytesDe(arquivo))
      if (!partes) throw new ArquivoRecusado('Este arquivo não é um documento Word (.docx).')
      const faltas = conferirModelo(partes, codigo)
      if (faltas.length) throw new ArquivoRecusado(mensagemModeloRecusado(faltas))

      const caminho = caminhoDoModelo(codigo, crypto.randomUUID())
      const envio = await supabase.storage
        .from(BUCKET)
        .upload(caminho, arquivo, { contentType: TIPO_DOCX, upsert: false })
      if (envio.error) throw envio.error
      const { data, error } = await supabase
        .from('modelos_documento')
        .update({ arquivo_path: caminho, nome_arquivo: arquivo.name })
        .eq('codigo', codigo)
        .select('codigo')
      if (error) throw error
      // RLS sem permissão devolve 0 linhas em vez de erro
      if (!data.length) throw Object.assign(new Error('sem permissão'), { code: '42501' })
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: CHAVE_MODELOS }),
  })
}

/** Baixa um arquivo do bucket e entrega ao navegador com o nome dado. Nada passa por serviço externo. */
export async function baixarDoBucket(caminho: string, nomeArquivo: string): Promise<void> {
  const { data, error } = await supabase.storage.from(BUCKET).download(caminho)
  if (error) throw error
  const url = URL.createObjectURL(data)
  const link = document.createElement('a')
  link.href = url
  link.download = nomeArquivo
  document.body.appendChild(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
}

/** Envia a imagem da assinatura (PNG ou JPEG até 1 MB) e a liga ao consultor. */
export function useEnviarAssinatura() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ pessoaId, arquivo }: { pessoaId: string; arquivo: File }) => {
      const conferencia = conferirImagemAssinatura(await bytesDe(arquivo))
      if (!conferencia.ok) throw new ArquivoRecusado(conferencia.mensagem)
      const caminho = caminhoDaAssinatura(pessoaId, crypto.randomUUID(), conferencia.extensao)
      const envio = await supabase.storage
        .from(BUCKET)
        .upload(caminho, arquivo, { contentType: conferencia.tipo, upsert: false })
      if (envio.error) throw envio.error
      // Cria a linha do consultor se ainda não existir; cargo e modelo ficam como estão.
      const { error } = await supabase
        .from('assinaturas_consultores')
        .upsert({ pessoa_id: pessoaId, imagem_assinatura_path: caminho }, { onConflict: 'pessoa_id' })
      if (error) throw error
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: CHAVE_ASSINATURAS }),
  })
}

/** Tira a imagem da assinatura do consultor (o arquivo fica no bucket). */
export function useRemoverAssinatura() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (pessoaId: string) => {
      const { data, error } = await supabase
        .from('assinaturas_consultores')
        .update({ imagem_assinatura_path: null })
        .eq('pessoa_id', pessoaId)
        .select('pessoa_id')
      if (error) throw error
      if (!data.length) throw Object.assign(new Error('sem permissão'), { code: '42501' })
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: CHAVE_ASSINATURAS }),
  })
}
