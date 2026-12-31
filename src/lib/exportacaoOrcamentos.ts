// Situação de cada orçamento na exportação (T-103): a MESMA conta da lista de Orçamentos (`statusDoOrcamento`, com os
// totais gravados de cada opção), para a planilha usar os rótulos da tela (A completar, Pronto para envio, Aguardando
// aprovação, Aprovado, Arquivado...). Lê o orçamento inteiro (a leitura da lista, em páginas de 300) e os cadastros que
// a conta usa. Sem importar o cliente do Supabase: recebe o cliente de fora, como o resto da exportação.

import { deNumericBanco } from '../domain/dinheiro'
import type { Linha } from '../domain/exportacao'
import { deLinhas, type LinhaOrcamento, paraValidar } from '../domain/orcamento/gravacao'
import type { CatalogoIdiomas } from '../domain/orcamento/item'
import { valoresDaLista, valoresParaStatus } from '../domain/orcamento/lista'
import { statusDoOrcamento } from '../domain/orcamento/status'
import type { PadroesDoCartorio } from '../domain/orcamento/validacao'
import { type ClienteDeLeitura, lerTodasAsLinhas } from './exportacaoLeitura'
import { SELECAO_ARVORE } from './selecaoDoOrcamento'

/** Orçamentos por consulta: cada um vem com a árvore inteira (itens, destinos, arquivos...), como na lista. */
export const ORCAMENTOS_POR_PAGINA = 300

/** Marca da célula quando a situação de um orçamento não pôde ser calculada (dado fora do padrão). */
export const SITUACAO_A_CONFERIR = 'Conferir'

const SELECAO_COMPLETA = `${SELECAO_ARVORE}, clientes(nome, tipo, cliente_solicitantes(id, nome)), jobs!jobs_orcamento_id_fkey(aprovacao_desfeita_em)`

type LinhaDoCliente = { nome: string; tipo: string; cliente_solicitantes?: { id: string; nome: string }[] } | null

async function lerTudo(cliente: ClienteDeLeitura, tabela: string, colunas: string, ordem: string, tamanho: number) {
  return lerTodasAsLinhas((de, ate) => cliente.from(tabela).select(colunas).order(ordem).range(de, ate), tamanho)
}

/** Situação calculada de cada orçamento, pelo `id`. O que não for possível calcular numa linha vira "Conferir". */
export async function situacoesDosOrcamentos(cliente: ClienteDeLeitura): Promise<Map<string, string>> {
  const idiomas = await lerTudo(
    cliente,
    'idiomas',
    'codigo, nome, orca_interno, conta_palavras, valor_fechado, caso_a_caso_sem_pt',
    'codigo',
    1000,
  )
  const catalogo: CatalogoIdiomas = new Map(
    idiomas.map((i) => [
      String(i.codigo),
      {
        nome: String(i.nome),
        orcaInterno: i.orca_interno as boolean,
        contaPalavras: i.conta_palavras as boolean,
        valorFechado: i.valor_fechado as boolean,
        casoACasoSemPt: i.caso_a_caso_sem_pt as boolean,
      },
    ]),
  )
  const [config] = await lerTudo(cliente, 'configuracao_empresa', 'preco_apostila, preco_reconhecimento_firma', 'id', 1)
  const padroesCartorio: PadroesDoCartorio = {
    apostila: deNumericBanco(config?.preco_apostila as string | null | undefined, 2),
    reconhecimento: deNumericBanco(config?.preco_reconhecimento_firma as string | null | undefined, 2),
  }

  const orcamentos = await lerTudo(cliente, 'orcamentos', SELECAO_COMPLETA, 'id', ORCAMENTOS_POR_PAGINA)
  const situacoes = new Map<string, string>()
  for (const l of orcamentos) {
    const id = String(l.id)
    try {
      situacoes.set(id, situacaoDeUm(l, catalogo, padroesCartorio))
    } catch {
      situacoes.set(id, SITUACAO_A_CONFERIR)
    }
  }
  return situacoes
}

function situacaoDeUm(l: Linha, catalogo: CatalogoIdiomas, padroesCartorio: PadroesDoCartorio): string {
  const orcamento = deLinhas(l as unknown as LinhaOrcamento)
  const dono = l.clientes as LinhaDoCliente
  const opcoes = [...((l.orcamento_opcoes as { numero: number; total_sistema: string | null }[] | undefined) ?? [])]
  const totaisPorOpcao = opcoes.sort((a, b) => a.numero - b.numero).map((o) => deNumericBanco(o.total_sistema, 2))
  const jobs = (l.jobs as { aprovacao_desfeita_em: string | null }[] | undefined) ?? []
  const validar = paraValidar(orcamento, {
    cliente: dono ? { nome: dono.nome, tipo: dono.tipo as 'pf' | 'pj' | 'agencia' | 'estrangeira' } : null,
    nomeDoSolicitante: dono?.cliente_solicitantes?.find((s) => s.id === orcamento.solicitanteId)?.nome ?? null,
    temJob: jobs.some((j) => j.aprovacao_desfeita_em === null),
  })
  const valores = valoresDaLista(
    validar.itens,
    validar.comOpcoes,
    validar.valorPorArquivo,
    validar.totalManual,
    totaisPorOpcao,
    validar.opcoesPorServico,
  )
  return statusDoOrcamento(validar, {
    catalogo,
    padroesCartorio,
    valores: valoresParaStatus(validar, valores, catalogo),
  })
}
