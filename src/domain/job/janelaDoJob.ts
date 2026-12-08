/**
 * Leitura da janela do job (T-70, N-38, PR C). Só converte o que a tela lê do banco para as entradas das regras:
 * `JobDaAlocacao` (alocacao.ts) e `DadosExecutores` (executores.ts). Nenhuma regra nova: quem decide o que aparece e o
 * que pode ser mexido continua em alocacao.ts, executores.ts e andamento.ts.
 *
 * Sem dinheiro (o fornecedor cotado entra só pelo id) e sem conta de prazo. As funções não alteram a entrada.
 */

import type { Capacidade, Funcao, PessoaEquipe, TipoEtapa } from '../equipe'
import {
  type ConsultaExecutores,
  type DadosExecutores,
  type IdiomaRaro,
  type ListaExecutores,
  listaExecutores,
  type PessoaDaLista,
} from '../executores'
import type { CategoriaExterno, Par } from '../externos'
import type { JobParaFila } from '../fila'
import type { PalavrasPorParte } from '../trabalho'
import { type DestinoDaAlocacao, type JobDaAlocacao, rotuloDaAba } from './alocacao'

// ---------------------------------------------------------------------------
// Leitura ao abrir

export type SituacaoDaLeitura = 'carregando' | 'erro' | 'nao_encontrado' | 'pronta'

/**
 * A janela só monta o que se edita com uma leitura do banco feita NESTA abertura. A cópia guardada no navegador (de
 * uma abertura anterior) pode trazer versões antigas, e o primeiro Salvar daria conflito, ou valores já trocados por
 * outra pessoa, que a tela mostraria como atuais. Falha da leitura também não usa a cópia guardada.
 *
 * Depois que o job chegou a ser lido nesta abertura (`jaCarregado`), uma releitura que falha (voltar à aba,
 * reconexão, intervalo) não desmonta o que está sendo preenchido (T-130). Salvar continua conferindo a versão.
 */
export function situacaoDaLeitura<T>(l: {
  dados: T | null | undefined
  lidaNestaAbertura: boolean
  erro: boolean
  jaCarregado: boolean
}): SituacaoDaLeitura {
  if (l.jaCarregado && l.erro && l.dados) return 'pronta'
  if (l.erro) return 'erro'
  if (!l.lidaNestaAbertura || l.dados === undefined) return 'carregando'
  return l.dados === null ? 'nao_encontrado' : 'pronta'
}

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
  /** Palavras informadas ao concluir, por arquivo, por parte (`palavrasPorParte`); dividir usa as da preparação (T-71). */
  palavrasPorParte?: PalavrasPorParte
  /**
   * Partes com evento de trabalho (`trabalho_eventos`) ou prazo registrado (`prazo_historico.parte_id`): junto com
   * início, conclusão e palavras contadas, viram `temHistorico` (o banco não apaga a parte; T-71 D4).
   */
  partesComHistorico?: ReadonlySet<string>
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

/**
 * As mesmas condições com que `salvar_alocacao` recusa apagar uma parte (D4): início, conclusão, palavras contadas,
 * contagem por arquivo, evento de trabalho ou prazo da parte registrado.
 */
function temHistorico(
  p: { id: string; iniciada: boolean; concluida: boolean; palavrasContadas: number | null },
  e: Pick<EntradaDaAlocacao, 'arquivosContados' | 'partesComHistorico'>,
): boolean {
  return (
    p.iniciada ||
    p.concluida ||
    p.palavrasContadas !== null ||
    (e.arquivosContados.get(p.id) ?? 0) > 0 ||
    (e.partesComHistorico?.has(p.id) ?? false)
  )
}

/** O job no formato da janela do job (`JobDaAlocacao`). */
export function jobDaAlocacao(e: EntradaDaAlocacao): JobDaAlocacao {
  return {
    liberado: e.fila.liberado,
    cancelado: e.fila.cancelado,
    emStandBy: e.fila.emStandBy,
    motivoStandBy: e.fila.motivoStandBy ?? null,
    prontoMarcado: e.fila.prontoMarcado,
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
      correcaoDeId: et.correcaoDeId ?? null,
      comErros: et.comErros ?? false,
      exigePalavras: e.exigemPalavras.has(et.etapaCod),
      replicaParcial: et.replicaParcial ?? false,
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
        parcialId: p.parcialId ?? null,
        parcial: p.parcial ?? null,
        prazo: p.prazo,
        hora: p.hora,
        palavras: p.palavras,
        palavrasContadas: p.palavrasContadas,
        arquivosContados: e.arquivosContados.get(p.id) ?? 0,
        ...(e.palavrasPorParte?.has(p.id) ? { palavrasPorArquivo: e.palavrasPorParte.get(p.id) } : {}),
        temHistorico: temHistorico(p, e),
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

/**
 * Lista de executores de uma parte com mais de um "atual": o escolhido agora e o que estava gravado ao abrir. Assim
 * quem saiu da lista (desativado, importado) continua lá enquanto a janela está aberta, e dá para voltar atrás; e a
 * FIN travada pelo revisor mostra o revisor mesmo que ele não esteja na lista da FIN. Quem já está num grupo não repete.
 */
export function listaDaParte(
  consulta: Omit<ConsultaExecutores, 'atualId'>,
  dados: DadosExecutores,
  atuais: readonly (string | null)[],
): ListaExecutores {
  const ids = [...new Set(atuais.filter((x): x is string => x !== null))]
  const lista = listaExecutores({ ...consulta, atualId: ids[0] ?? null }, dados)
  const grupos = lista.grupos.map((g) => ({ ...g, pessoas: [...g.pessoas] }))
  let atualDesconhecido = lista.atualDesconhecido
  for (const id of ids.slice(1)) {
    if (grupos.some((g) => g.pessoas.some((p) => p.id === id)) || id === atualDesconhecido) continue
    const pessoa = dados.pessoas.find((p) => p.id === id)
    if (!pessoa) {
      atualDesconhecido ??= id
      continue
    }
    const atual = grupos.find((g) => g.tipo === 'atual')
    if (atual) atual.pessoas.push(pessoa)
    else grupos.push({ tipo: 'atual', rotulo: 'Atual', pessoas: [pessoa] })
  }
  return { grupos, semFornecedorDoPar: lista.semFornecedorDoPar, atualDesconhecido }
}
