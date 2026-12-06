/**
 * Leitura dos arquivos do cliente, inteiramente no navegador (spec T-38).
 * Nenhum conteúdo, nome ou trecho de arquivo sai daqui: só o nome e os números lidos
 * voltam para a tela, que decide o que gravar.
 */
import { type LeituraArquivo, nomeDeArquivoValido, tipoDeArquivo } from '@/domain/arquivos'
import { duracaoDe } from './midia'
import { lerOffice } from './office'
import { paginasDoPdf, pdfDigitalizado, textoExpandidoDoPdf } from './pdf'

export interface OpcoesLeitura {
  /** Serviço Tradução de Vídeo: lê só a duração. */
  soDuracao: boolean
  /** Para testes: substitui a leitura de duração pelo navegador. */
  lerDuracao?: (arquivo: File) => Promise<number | null>
}

/** Arquivos lidos ao mesmo tempo, no máximo (memória com muitos PDFs grandes). */
export const LEITURAS_SIMULTANEAS = 4

const vazia = (nome: string): LeituraArquivo => ({
  nome,
  paginas: null,
  imagens: null,
  digitalizado: null,
  palavrasWord: null,
  duracaoSegundos: null,
})

const bytesDe = async (arquivo: File) => new Uint8Array(await arquivo.arrayBuffer())

/** Lê um arquivo. Nunca lança erro: o que não deu para ler fica null (desconhecido). */
export async function lerArquivo(arquivo: File, opcoes: OpcoesLeitura): Promise<LeituraArquivo> {
  const nome = arquivo.name
  const r = vazia(nome)
  const tipo = tipoDeArquivo(nome)
  try {
    if (opcoes.soDuracao || tipo.audioOuVideo) {
      const d = await (opcoes.lerDuracao ?? duracaoDe)(arquivo)
      r.duracaoSegundos = d !== null && Number.isFinite(d) && d > 0 ? Math.round(d) : null
      return r
    }
    if (tipo.rotulo === 'Imagem') {
      r.paginas = 1
      return r
    }
    if (tipo.rotulo === 'PDF') {
      const texto = textoExpandidoDoPdf(await bytesDe(arquivo))
      r.paginas = paginasDoPdf(texto)
      r.digitalizado = pdfDigitalizado(texto)
      return r
    }
    if (/\.(docx|pptx|xlsx)$/i.test(nome)) {
      const o = lerOffice(await bytesDe(arquivo), nome)
      r.paginas = o.paginas
      r.imagens = o.imagens
      r.palavrasWord = o.palavrasWord
    }
    return r
  } catch {
    return vazia(nome)
  }
}

/**
 * Lê vários arquivos, no máximo 4 por vez, e devolve na mesma ordem.
 * Ignora arquivos de sistema e temporários (desktop.ini, thumbs.db, ~$...).
 */
export async function lerArquivos(arquivos: readonly File[], opcoes: OpcoesLeitura): Promise<LeituraArquivo[]> {
  const validos = arquivos.filter((f) => nomeDeArquivoValido(f.name) !== null)
  const resultado: LeituraArquivo[] = new Array(validos.length)
  let proximo = 0
  const trabalhador = async () => {
    while (proximo < validos.length) {
      const i = proximo++
      resultado[i] = await lerArquivo(validos[i], opcoes)
    }
  }
  await Promise.all(Array.from({ length: Math.min(LEITURAS_SIMULTANEAS, validos.length) }, trabalhador))
  return resultado
}
