// Bloco "modelos" (T-66, parte A): envia os dois modelos de Word que já estão no Git (referencias/modelos-word/,
// sem dado de cliente: só os dados da Prime que o próprio modelo traz) ao bucket `modelos` da homologação e liga
// cada um em modelos_documento, como a coordenação faria em Configurações. Só preenche modelo SEM arquivo: um modelo
// trocado à mão na homologação não é sobrescrito. O cargo e o modelo de cada consultor de teste vêm do bloco
// "assinaturas".
// Também registra um "Word gerado" (registrar_documento_orcamento) para um orçamento de teste com número, para a
// tabela orcamento_documentos ter a linha que o teste de permissões lê. Esse registro não se apaga (histórico).
// Limpar não mexe em nada: modelos e registros de documentos não se apagam nem se desativam.

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { PREFIXO_MARCADOR } from '../pessoas.mjs'
import { lancar } from '../sincronia.mjs'
import { uuidV5 } from '../uuid.mjs'

const TIPO_DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'

export const MODELOS_DE_TESTE = [
  { codigo: 'padrao', arquivo: 'Orcamento_padrao.docx' },
  { codigo: 'coordenacao', arquivo: 'Modelo_de_Orcamento_Fernanda.docx' },
]

/** Caminho fixo no bucket (o mesmo a cada rodada): enviar de novo não cria outro objeto. */
export const caminhoDoModeloDeTeste = (codigo) => `word/${codigo}/${uuidV5(`modelos_documento:${codigo}`)}.docx`

/** Modelos que ainda não têm arquivo (os outros ficam como estão). `linhas`: [{ codigo, arquivo_path }]. */
export function modelosParaEnviar(linhas) {
  const semArquivo = new Set(linhas.filter((l) => !l.arquivo_path).map((l) => l.codigo))
  return MODELOS_DE_TESTE.filter((m) => semArquivo.has(m.codigo))
}

/** Objeto que já está no bucket (rodada anterior interrompida entre o envio e a gravação). */
const jaExiste = (erro) =>
  String(erro?.statusCode ?? '') === '409' || /already exists|duplicate/i.test(String(erro?.message ?? ''))

async function enviarModelos(ctx, coord) {
  const { data, error } = await coord.from('modelos_documento').select('codigo, arquivo_path')
  if (error) lancar(error, 'Ler modelos_documento')
  const pendentes = modelosParaEnviar(data)
  ctx.somar({ semMudanca: MODELOS_DE_TESTE.length - pendentes.length })
  for (const m of pendentes) {
    const caminho = caminhoDoModeloDeTeste(m.codigo)
    const bytes = readFileSync(
      fileURLToPath(new URL(`../../../referencias/modelos-word/${m.arquivo}`, import.meta.url)),
    )
    const envio = await coord.storage.from('modelos').upload(caminho, bytes, { contentType: TIPO_DOCX, upsert: false })
    if (envio.error && !jaExiste(envio.error)) lancar(envio.error, `Enviar o modelo ${m.codigo}`)
    const { error: erroGravar } = await coord
      .from('modelos_documento')
      .update({ arquivo_path: caminho, nome_arquivo: m.arquivo })
      .eq('codigo', m.codigo)
    if (erroGravar) lancar(erroGravar, `Ligar o modelo ${m.codigo}`)
    ctx.somar({ atualizados: 1 })
  }
}

async function registrarDocumento(ctx, coord) {
  const { data: orcamentos, error } = await coord
    .from('orcamentos')
    .select('id, numero')
    .like('id_legado', `${PREFIXO_MARCADOR}%`)
    .not('numero', 'is', null)
    .order('numero')
    .limit(1)
  if (error) lancar(error, 'Ler os orçamentos de teste')
  const orcamento = orcamentos[0]
  if (!orcamento) {
    ctx.aviso('nenhum orçamento de teste com número: rode o bloco "orcamentos" antes deste')
    return
  }
  const { data: existentes, error: erroLer } = await coord
    .from('orcamento_documentos')
    .select('id')
    .eq('orcamento_id', orcamento.id)
    .limit(1)
  if (erroLer) lancar(erroLer, 'Ler orcamento_documentos')
  if (existentes.length) return ctx.somar({ semMudanca: 1 })
  const numero = String(orcamento.numero)
  const { error: erroRegistro } = await coord.rpc('registrar_documento_orcamento', {
    p_orcamento_id: orcamento.id,
    p_tipo: 'docx',
    p_modelo: 'padrao',
    p_numero_impresso: numero,
    p_nome_arquivo: `${numero}.docx`,
  })
  if (erroRegistro) lancar(erroRegistro, 'Registrar o documento de teste')
  ctx.somar({ criados: 1 })
}

export default {
  nome: 'modelos',
  depende: ['modelos_documento', 'orcamento_documentos', 'orcamentos'],

  async semear(ctx) {
    const coord = await ctx.coord()
    await enviarModelos(ctx, coord)
    await registrarDocumento(ctx, coord)
  },

  async limpar(ctx) {
    ctx.somar({ semMudanca: 1 })
  },
}
