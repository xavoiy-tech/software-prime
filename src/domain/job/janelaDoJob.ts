/**
 * Leitura da janela do job (T-70, N-38, PR C). Só converte o que a tela lê do banco para as entradas das regras:
 * `JobDaAlocacao` (alocacao.ts) e `DadosExecutores` (executores.ts). Nenhuma regra nova: quem decide o que aparece e o
 * que pode ser mexido continua em alocacao.ts, executores.ts e andamento.ts.
 *
 * Sem dinheiro (o fornecedor cotado entra só pelo id) e sem conta de prazo. As funções não alteram a entrada.
 */

import type { Capacidade, Funcao, PessoaEquipe, TipoEtapa } from '../equipe'
import type { DadosExecutores, IdiomaRaro, PessoaDaLista } from '../executores'
import type { CategoriaExterno, Par } from '../externos'
import type { JobParaFila } from '../fila'
import { type DestinoDaAlocacao, type JobDaAlocacao, rotuloDaAba } from './alocacao'

// ---------------------------------------------------------------------------
// Job

/** Item da opção aprovada como vem do banco (só o que a alocação usa). */
export interface ItemParaAlocacao {
  id: string
  /** Enum `servico` do item. */
  servico: string
  idiomaOrigem: string | null
  destinos: readonly (DestinoDaAlocacao & { ordem: number })[]
}

export interface EntradaDaAlocacao {
  /** O job já convertido por `jobParaFila` (leitura.ts). */
  fila: JobParaFila
  /** `atualizado_em` de cada etapa e de cada parte, por id: a versão que a tela manda ao salvar. */
  versoes: ReadonlyMap<string, string>
  /** Códigos dos tipos de etapa que exigem palavras (`tipos_etapa.exige_palavras`). */
  exigemPalavras: ReadonlySet<string>
  /** Arquivos com palavras informadas ao concluir (linhas de `parte_arquivo_palavras`), por parte. */
  arquivosContados: ReadonlyMap<string, number>
  /** Itens da opção aprovada, na ordem do orçamento. */
  itens: readonly ItemParaAlocacao[]
  /** Blocos do resumo (`blocosDoResumo`), para o rótulo da aba de cada item. */
  blocos: readonly { id: string; titulo: string; idiomas: string }[]
}

function versaoDe(versoes: ReadonlyMap<string, string>, id: string): string {
  const v = versoes.get(id)
  if (!v) throw new Error('Versão da alocação não lida. Feche e abra de novo.')
  return v
}

/** O job no formato da janela do job (`JobDaAlocacao`). */
export function jobDaAlocacao(e: EntradaDaAlocacao): JobDaAlocacao {
  return {
    liberado: e.fila.liberado,
    cancelado: e.fila.cancelado,
    emStandBy: e.fila.emStandBy,
    motivoStandBy: e.fila.motivoStandBy ?? null,
    etapas: e.fila.etapas.map((et) => ({
      id: et.id,
      etapaCod: et.etapaCod,
      itemId: et.itemId,
      destinoId: et.destinoId,
      cadeia: et.cadeia,
      ordem: et.ordem,
      revisaoParalela: et.revisaoParalela,
      removida: et.removida ?? false,
      atualizadoEm: versaoDe(e.versoes, et.id),
      revisorFinaliza: et.revisorFinaliza,
      rodada: et.rodada,
      correcao: et.correcao,
      exigePalavras: e.exigemPalavras.has(et.etapaCod),
      partes: et.partes.map((p) => ({
        id: p.id,
        executorId: p.executorId,
        executorExterno: p.executorExterno,
        iniciada: p.iniciada,
        pausada: p.pausada,
        concluida: p.concluida,
        numero: p.numero,
        atualizadoEm: versaoDe(e.versoes, p.id),
        arquivoIds: p.arquivoIds,
        parcialNumero: p.parcialNumero,
        prazo: p.prazo,
        hora: p.hora,
        palavras: p.palavras,
        palavrasContadas: p.palavrasContadas,
        arquivosContados: e.arquivosContados.get(p.id) ?? 0,
      })),
    })),
    itens: e.itens.map((it) => {
      const bloco = e.blocos.find((b) => b.id === it.id)
      return {
        id: it.id,
        rotulo: bloco ? rotuloDaAba(bloco) : '',
        idiomaOrigem: it.idiomaOrigem,
        juramentada: it.servico === 'juramentada',
        destinos: [...it.destinos]
          .sort((a, b) => a.ordem - b.ordem)
          .map((d) => ({ id: d.id, idioma: d.idioma, fornecedorId: d.fornecedorId })),
        arquivos: e.fila.itens.find((f) => f.id === it.id)?.arquivos ?? [],
      }
    }),
  }
}

/** Ordem padrão do tipo de etapa (`tipos_etapa.ordem_padrao`); tipo desconhecido vai para o fim. */
export function ordemPadraoDe(
  tipos: readonly Pick<TipoEtapa, 'codigo' | 'ordemPadrao'>[],
): (etapaCod: string) => number {
  return (etapaCod) => tipos.find((t) => t.codigo === etapaCod)?.ordemPadrao ?? Number.MAX_SAFE_INTEGER
}

// ---------------------------------------------------------------------------
// Lista de executores

/** Dados de fornecedor de um externo (tabela `externos` e `pessoa_pares`), sem valores. */
export interface DadosDoExterno {
  id: string
  categorias: readonly CategoriaExterno[]
  pares: readonly Par[]
  variante: string | null
}

export interface EntradaDosExecutores {
  /** Todas as pessoas (internas e externas). */
  pessoas: readonly PessoaEquipe[]
  externos: readonly DadosDoExterno[]
  tiposEtapa: readonly TipoEtapa[]
  capacidades: readonly Capacidade[]
  funcoes: readonly Funcao[]
  idiomas: readonly IdiomaRaro[]
}

/**
 * O que `listaExecutores` precisa. O externo ganha categorias, pares e variante; externo ainda sem dados de
 * fornecedor fica como pessoa comum (não entra nos grupos de externos, só em "Atual").
 */
export function dadosDosExecutores(e: EntradaDosExecutores): DadosExecutores {
  const doExterno = new Map(e.externos.map((x) => [x.id, x]))
  const pessoas: PessoaDaLista[] = e.pessoas.map((p) => {
    const x = p.tipo === 'EXT' ? doExterno.get(p.id) : undefined
    return x ? { ...p, categorias: x.categorias, pares: x.pares, variante: x.variante } : p
  })
  return {
    pessoas,
    tiposEtapa: e.tiposEtapa,
    capacidades: e.capacidades,
    funcoes: e.funcoes,
    idiomas: e.idiomas,
  }
}
