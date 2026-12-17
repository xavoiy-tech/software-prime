// Leitura paginada dos conjuntos da exportação (T-103). Sem importar o cliente do Supabase: recebe o cliente de fora,
// assim o teste usa um cliente simulado e o teste de permissões lê os mesmos conjuntos com o login de cada perfil.
// O banco devolve no máximo 1000 linhas por consulta (`max_rows`, supabase/config.jsonc): sem paginar, o arquivo
// sairia incompleto e sem aviso.

import { type Conjunto, conjuntoSeguro, desdobrar, type Linha, montarCsv } from '../domain/exportacao'
import { ehTempoEsgotado, MENSAGEM_TEMPO_ESGOTADO } from '../domain/tempoMaximo'
import { ehBloqueioDoVerComo, MENSAGEM_VER_COMO } from '../domain/verComo'

/** Linhas por consulta: o limite do banco (`max_rows`). */
export const TAMANHO_DA_PAGINA = 1000

export interface ErroDoBanco {
  code?: string
  message?: string
}

interface Resposta {
  data: unknown[] | null
  error: ErroDoBanco | null
}

/** O pedaço do cliente do Supabase que a leitura usa (a consulta é "esperável", como no supabase-js). */
export interface Consulta extends PromiseLike<Resposta> {
  eq(coluna: string, valor: string): Consulta
  order(coluna: string): Consulta
  range(de: number, ate: number): Consulta
}

export interface ClienteDeLeitura {
  from(tabela: string): { select(colunas: string): Consulta }
}

/** Erro com a mensagem pronta para a tela, em português. */
export class ErroDeExportacao extends Error {
  constructor(mensagem: string, causa?: unknown) {
    super(mensagem, { cause: causa })
    this.name = 'ErroDeExportacao'
  }
}

export const MENSAGEM_SEM_PERMISSAO = 'Você não tem permissão para exportar este conjunto.'
export const MENSAGEM_FALHA_AO_LER = 'Não foi possível ler os dados agora. Nenhum arquivo foi baixado; tente de novo.'

/** Qualquer falha da exportação vira uma mensagem em português; nada de código técnico para quem usa. */
export function mensagemDaExportacao(erro: unknown): string {
  if (erro instanceof ErroDeExportacao) return erro.message
  if (ehBloqueioDoVerComo(erro)) return MENSAGEM_VER_COMO
  if (ehTempoEsgotado(erro)) return MENSAGEM_TEMPO_ESGOTADO
  const codigo = typeof erro === 'object' && erro !== null ? (erro as ErroDoBanco).code : undefined
  if (codigo === '42501') return MENSAGEM_SEM_PERMISSAO
  return MENSAGEM_FALHA_AO_LER
}

/** Lê todas as páginas, de `tamanho` em `tamanho`, até uma vir incompleta. Qualquer falha aborta tudo. */
export async function lerTodasAsLinhas(
  buscarPagina: (de: number, ate: number) => PromiseLike<Resposta>,
  tamanho: number = TAMANHO_DA_PAGINA,
): Promise<Linha[]> {
  const todas: Linha[] = []
  for (let de = 0; ; de += tamanho) {
    const { data, error } = await buscarPagina(de, de + tamanho - 1)
    if (error) throw new ErroDeExportacao(mensagemDaExportacao(error), error)
    const pagina = (data ?? []) as Linha[]
    todas.push(...pagina)
    if (pagina.length < tamanho) break
  }
  return todas
}

/** O arquivo CSV do conjunto e quantas linhas de dados ele tem. Falha no meio = nenhum arquivo. */
export async function gerarCsvDoConjunto(
  cliente: ClienteDeLeitura,
  conjunto: Conjunto,
  tamanho: number = TAMANHO_DA_PAGINA,
): Promise<{ csv: string; linhas: number }> {
  conjuntoSeguro(conjunto)
  const pagina = conjunto.pagina ?? tamanho
  const lidas = await lerTodasAsLinhas((de, ate) => {
    let consulta = cliente.from(conjunto.tabela).select(conjunto.selecao)
    if (conjunto.filtro) consulta = consulta.eq(conjunto.filtro.coluna, conjunto.filtro.valor)
    return consulta.order(conjunto.ordem).range(de, ate)
  }, pagina)
  // O orçamento ganha a situação pela mesma conta da tela (src/lib/exportacaoOrcamentos.ts)
  const comSituacao =
    conjunto.enriquecer === 'situacao-do-orcamento' ? await acrescentarSituacaoDosOrcamentos(cliente, lidas) : lidas
  const linhas = conjunto.desdobrar
    ? desdobrar(comSituacao, conjunto.desdobrar.campo, conjunto.desdobrar.como)
    : comSituacao
  try {
    return { csv: montarCsv(conjunto.colunas, linhas), linhas: linhas.length }
  } catch (causa) {
    // Valor do banco que não é decimal exato (ou outra falha de formatação): melhor nada do que um número errado.
    throw new ErroDeExportacao(
      'Um valor do banco não pôde ser convertido. Nenhum arquivo foi baixado; avise o suporte.',
      causa,
    )
  }
}

async function acrescentarSituacaoDosOrcamentos(cliente: ClienteDeLeitura, lidas: Linha[]): Promise<Linha[]> {
  // Import tardio: o arquivo das situações importa este (lerTodasAsLinhas); assim os dois não se importam em círculo.
  const { situacoesDosOrcamentos, SITUACAO_A_CONFERIR } = await import('./exportacaoOrcamentos')
  const situacoes = await situacoesDosOrcamentos(cliente)
  return lidas.map((l) => ({ ...l, situacao_calculada: situacoes.get(String(l.id)) ?? SITUACAO_A_CONFERIR }))
}
