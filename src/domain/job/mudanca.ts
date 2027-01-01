/**
 * Arquivo a mais ou a menos depois de aprovado (T-162, parte A): as regras puras que as funções do banco (partes B3 a
 * B5) conferem e que as telas (C1 e C2) usam. Sem banco, sem tela e sem relógio (o dia entra por argumento).
 *
 * Regras (gestao/tarefas/T-162.md, M1 a M20):
 * - M1/M2/M3. Corrige-se no próprio job; o valor só muda no "Cliente aprovou", e o arquivo a mais só entra em
 *   produção depois dele. Até lá a mudança fica guardada à parte (M7).
 * - M4/M5. Coordenação e comercial mudam o pedido e marcam "Cliente aprovou"; o comercial só tira o que ninguém
 *   começou; a coordenação tira o começado, com motivo. Nada é pago sozinho (nada aqui cria custo).
 * - M8. Tirar é imediato na produção; o valor espera o cliente.
 * - M10. Arquivo a mais entra no mesmo serviço se ninguém começou e não há divisão por arquivo; senão vira serviço
 *   novo (cópia do serviço com o arquivo).
 * - M11. Etapas novas: serviço novo com cadeia nova no fim; idioma novo com as etapas que não são de preparação.
 *   Nunca por cima do que existe (bug 7). O prazo do job não muda.
 * - M12. Classificação do que sai: livre, começado ou bloqueado (com a frase).
 * - M13. Provisório (pergunta 1): mudar o valor de job com nota ou recebimento em vigor é recusado.
 * - M14. Parcelas: a última absorve a diferença; sem sobrar R$ 0,01, recusa.
 * - M16. Liberar com mudança aguardando é recusado (provisório, pergunta 6).
 * - M17. Trabalho sem cobrança: valor sempre zero.
 * - M18. Dinheiro em centavos inteiros, só reais (T-140).
 */

import { paginasConsideradas, palavrasEstimadas } from '../arquivos'
import type { Calendario, DataISO } from '../diasUteis'
import { type Centavos, type Moeda, moedaDoBanco } from '../dinheiro'
import type { Perfil } from '../equipe'
import { type Estornavel, emVigor } from '../estorno'
import {
  type EtapaGerada,
  etapasDoItem,
  gerarEtapas,
  type IdiomaParaEtapas,
  servicoTemPar,
  soAudioVideo,
  type TipoEtapaParaGeracao,
  temAudioVideo,
} from '../etapas'
import { formatarDinheiro } from '../formato'
import { palavrasDoBlocoPorArquivo, somaDasPalavrasPorArquivo } from '../orcamento/arquivosDoItem'
import { type ArquivoGravavel, type ItemGravavel, itemDoDominio, type OrcamentoGravavel } from '../orcamento/gravacao'
import {
  alvosDoItem,
  type CatalogoIdiomas,
  cobrancaDaFormatacao,
  gruposDasOpcoes,
  nomeDoIdioma,
  opcaoDoItem,
  opcoesAtivas,
  precisaDeFornecedor,
  rotuloDoServico,
  vaiParaCotacao,
  valorDaEquipe,
} from '../orcamento/item'
import type { TotalDoOrcamento } from '../orcamento/opcoes'
import { minutosDaDuracao, segundosDeAudioVideo } from '../orcamento/preenchimentoDosArquivos'
import { aguardaFornecedor } from '../orcamento/status'
import type { Parcela } from '../parcelas'
import { itemParaEtapas, preencherPelaCotacao, valorAprovado } from './aprovacao'
import { recusaDoEstadoNoCancelamento } from './cancelamento'
import {
  comValoresNovos,
  conferirValoresNovos,
  type EtapaDePrecoFechado,
  type ValorNovoInformado,
} from './valorNovoDoFornecedor'

// ---------------------------------------------------------------------------
// Quem pode (M4, M5) e em que estado (M16)

/** Guardar e descartar a mudança, tirar o que ninguém começou e marcar "Cliente aprovou". Ponto único. */
export const PERFIS_DA_MUDANCA: readonly Perfil[] = ['coordenacao', 'comercial']

/** Tirar do job o que já foi começado (com motivo). Ponto único. */
export const PERFIS_DA_RETIRADA_COMECADA: readonly Perfil[] = ['coordenacao']

export const MSG_PERFIL_DA_MUDANCA = 'Só a coordenação e o comercial mudam o pedido do job.'

export function perfilPodeMudar(perfil: Perfil | null): boolean {
  return perfil !== null && PERFIS_DA_MUDANCA.includes(perfil)
}

export interface EstadoDoJobParaMudanca {
  desfeito: boolean
  cancelado: boolean
  liberado: boolean
  /** Stand by não impede a mudança nem o "Cliente aprovou" (M16). */
  emStandBy: boolean
}

/** Por que o estado do job não deixa mudar o pedido; nulo = pode. Mesmas frases do cancelamento. */
export function recusaDoEstadoNaMudanca(e: EstadoDoJobParaMudanca): string | null {
  return recusaDoEstadoNoCancelamento(e)
}

/** Os botões "Mudar o pedido", "Tirar do job" e "Cliente aprovou" aparecem. A garantia é o banco. */
export function podeMudarOPedido(e: EstadoDoJobParaMudanca & { perfil: Perfil | null }): boolean {
  return perfilPodeMudar(e.perfil) && recusaDoEstadoNaMudanca(e) === null
}

/** Provisório (pergunta 6): liberar com mudança aguardando o cliente é recusado. */
export const MSG_LIBERAR_COM_MUDANCA =
  "Há uma mudança no pedido aguardando o cliente: marque 'Cliente aprovou' ou descarte a mudança antes de liberar."

/**
 * Retirada parada por pagamento, nota ou baixa sem nota (revisão C2, item 2): "Cliente aprovou" é recusado e a retirada
 * não se descarta; quem destrava é a coordenação, com "Manter o valor". Igual no banco (`jobs_mudanca_pendente`).
 */
export const MSG_LIBERAR_COM_RETIRADA_PARADA =
  'Há uma mudança no pedido que tirou algo do job e o valor novo não pode valer (pagamento ou nota): peça à coordenação para manter o valor antes de liberar.'

/** Para quem não é coordenação, junto da frase da M13, na retirada parada (revisão C2, item 2). */
export const MSG_COORDENACAO_MANTEM_O_VALOR = 'A coordenação pode fechar a mudança mantendo o valor.'

/**
 * Por que liberar é recusado pela mudança aguardando; nula sem ela. `valorRecusado`: o valor novo não pode valer agora
 * (`mudancaDeValorPermitida`).
 */
export function recusaDaLiberacaoPorMudanca(
  mudanca: { temProposta: boolean; valorRecusado: boolean } | null,
): string | null {
  if (!mudanca) return null
  return !mudanca.temProposta && mudanca.valorRecusado ? MSG_LIBERAR_COM_RETIRADA_PARADA : MSG_LIBERAR_COM_MUDANCA
}

// ---------------------------------------------------------------------------
// Comparação exata (sem depender da ordem das chaves)

function igual(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return false
  if (Array.isArray(a) !== Array.isArray(b)) return false
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => igual(x, b[i]))
  const ra = a as Record<string, unknown>
  const rb = b as Record<string, unknown>
  const chaves = (r: Record<string, unknown>) => Object.keys(r).filter((k) => r[k] !== undefined)
  const ka = chaves(ra)
  const kb = chaves(rb)
  return ka.length === kb.length && ka.every((k) => Object.hasOwn(rb, k) && igual(ra[k], rb[k]))
}

// ---------------------------------------------------------------------------
// O que a proposta muda (M7)

export const MSG_PROPOSTA_TIRA = "Para tirar um arquivo, use 'Tirar do job'."
/** Provisório (pergunta 7 do PR A): com opções, o serviço a mais viraria uma opção, não parte do job. */
export const MSG_OPCOES_SERVICO_A_MAIS =
  'Pedido aprovado com opções: por enquanto, serviço a mais não entra pelo sistema.'

/** A mesma conferência do banco: pedido marcado "com opções" e com mais de um serviço, mesmo que formem uma opção só. */
const naoAceitaServicoAMais = (pedido: Pick<OrcamentoGravavel, 'comOpcoes' | 'itens'>): boolean =>
  pedido.comOpcoes && pedido.itens.length > 1

/**
 * Provisório (pergunta 7 do PR A): no pedido com opções, o serviço à parte do arquivo a mais (serviço já começado, ou
 * arquivo de mídia que muda as etapas) ficaria fora do job.
 */
export const MSG_OPCOES_ARQUIVO_EM_SERVICO_NOVO =
  'Pedido aprovado com opções: por enquanto, arquivo a mais que precisa de serviço à parte não entra pelo sistema.'
export const MSG_PROPOSTA_SEM_MUDANCA = 'Nada mudou no pedido.'

export interface LinhaDoItem {
  itemId: string
  id: string
}

export interface DiferencaDoPedido {
  /** Itens (serviços) que não existiam, na ordem da proposta. */
  itensNovos: string[]
  /** Destinos (idiomas) novos em serviços que já existiam. */
  destinosNovos: LinhaDoItem[]
  /** Arquivos novos em serviços que já existiam. */
  arquivosNovos: LinhaDoItem[]
  /** Quantos arquivos entram ao todo (os dos serviços que já existiam e os dos serviços novos). */
  arquivosAMais: number
  /** Algo além das linhas novas mudou (preço, palavras, cabeçalho). */
  outrasMudancas: boolean
  /** Nada mudou. */
  vazia: boolean
}

export type ResultadoDaDiferenca =
  | ({ ok: true } & DiferencaDoPedido)
  | {
      ok: false
      mensagem: string
      itensQueSaem: string[]
      destinosQueSaem: LinhaDoItem[]
      arquivosQueSaem: LinhaDoItem[]
    }

/** O pedido sem os campos que a proposta não muda (versão, marcos e parcelas). */
function semMarcas(orc: OrcamentoGravavel): Partial<OrcamentoGravavel> {
  const { atualizadoEm: _a, marcos: _m, parcelas: _p, ...resto } = orc
  return resto
}

/**
 * Compara a proposta guardada com o pedido aprovado, por id. A proposta nunca tira nada (tirar é por
 * `retiradaDoPedido`): se tirar, a resposta lista o que sairia e a frase. Com opções ativas, serviço a mais é recusado.
 */
export function diferencaDoPedido({
  pedidoAtual,
  proposta,
}: {
  pedidoAtual: OrcamentoGravavel
  proposta: OrcamentoGravavel
}): ResultadoDaDiferenca {
  const atuais = new Map(pedidoAtual.itens.map((i) => [i.id, i]))
  const propostos = new Map(proposta.itens.map((i) => [i.id, i]))

  const itensQueSaem = pedidoAtual.itens.filter((i) => !propostos.has(i.id)).map((i) => i.id)
  const destinosQueSaem: LinhaDoItem[] = []
  const arquivosQueSaem: LinhaDoItem[] = []
  for (const atual of pedidoAtual.itens) {
    const novo = propostos.get(atual.id)
    if (!novo) continue
    const destinos = new Set(novo.destinos.map((d) => d.id))
    const arquivos = new Set(novo.arquivos.map((a) => a.id))
    for (const d of atual.destinos) if (!destinos.has(d.id)) destinosQueSaem.push({ itemId: atual.id, id: d.id })
    for (const a of atual.arquivos) if (!arquivos.has(a.id)) arquivosQueSaem.push({ itemId: atual.id, id: a.id })
  }
  if (itensQueSaem.length || destinosQueSaem.length || arquivosQueSaem.length) {
    return { ok: false, mensagem: MSG_PROPOSTA_TIRA, itensQueSaem, destinosQueSaem, arquivosQueSaem }
  }

  const itensNovos = proposta.itens.filter((i) => !atuais.has(i.id)).map((i) => i.id)
  if (itensNovos.length && naoAceitaServicoAMais(pedidoAtual)) {
    return { ok: false, mensagem: MSG_OPCOES_SERVICO_A_MAIS, itensQueSaem, destinosQueSaem, arquivosQueSaem }
  }

  const destinosNovos: LinhaDoItem[] = []
  const arquivosNovos: LinhaDoItem[] = []
  let arquivosAMais = 0
  for (const novo of proposta.itens) {
    const atual = atuais.get(novo.id)
    if (!atual) {
      arquivosAMais += novo.arquivos.length
      continue
    }
    const destinos = new Set(atual.destinos.map((d) => d.id))
    const arquivos = new Set(atual.arquivos.map((a) => a.id))
    for (const d of novo.destinos) if (!destinos.has(d.id)) destinosNovos.push({ itemId: novo.id, id: d.id })
    for (const a of novo.arquivos) if (!arquivos.has(a.id)) arquivosNovos.push({ itemId: novo.id, id: a.id })
  }
  arquivosAMais += arquivosNovos.length

  // A proposta sem as linhas novas, comparada com o pedido: sobra o que mudou além delas.
  const novosDestinos = new Set(destinosNovos.map((d) => d.id))
  const novosArquivos = new Set(arquivosNovos.map((a) => a.id))
  const novosItens = new Set(itensNovos)
  const semLinhasNovas: OrcamentoGravavel = {
    ...proposta,
    itens: proposta.itens
      .filter((i) => !novosItens.has(i.id))
      .map((i) => ({
        ...i,
        destinos: i.destinos.filter((d) => !novosDestinos.has(d.id)),
        arquivos: i.arquivos.filter((a) => !novosArquivos.has(a.id)),
      })),
  }
  const outrasMudancas = !igual(semMarcas(semLinhasNovas), semMarcas(pedidoAtual))
  const vazia = !outrasMudancas && !itensNovos.length && !destinosNovos.length && !arquivosNovos.length
  return { ok: true, itensNovos, destinosNovos, arquivosNovos, arquivosAMais, outrasMudancas, vazia }
}

export const MSG_FALTA_COTACAO = 'Informe a cotação do fornecedor para o que entra a mais no pedido.'

/**
 * O que entra a mais e vai para fornecedor de fora (cotação) está sem o valor do fornecedor: serviço novo (inclusive o
 * serviço à parte do arquivo a mais, que nasce com a cotação vazia) ou idioma novo. Sem esse valor, o arquivo a mais
 * entraria em produção de graça e sem custo previsto. Serviço novo de juramentada que precisa de envio também pede o
 * valor do envio (`aguardaFornecedor`).
 */
export function faltaCotacaoNaMudanca({
  pedidoAtual,
  proposta,
  catalogo,
}: {
  pedidoAtual: OrcamentoGravavel
  proposta: OrcamentoGravavel
  catalogo: CatalogoIdiomas
}): boolean {
  const atuais = new Map(pedidoAtual.itens.map((i) => [i.id, i]))
  const novos = proposta.itens.filter((i) => !atuais.has(i.id))
  if (novos.length && aguardaFornecedor(novos.map(itemDoDominio), catalogo)) return true
  return proposta.itens.some((it) => {
    const atual = atuais.get(it.id)
    if (!atual) return false
    const antigos = new Set(atual.destinos.map((d) => d.id))
    const dominio = itemDoDominio(it)
    return alvosDoItem(dominio).some(
      ({ indice }) =>
        !antigos.has(it.destinos[indice]?.id ?? '') &&
        precisaDeFornecedor(dominio, indice, catalogo) &&
        (dominio.destinos[indice]?.cotacao?.fornecedorValor ?? null) === null,
    )
  })
}

/**
 * A conferência de "Guardar mudança" e do "Cliente aprovou" (a tela confere de novo antes de aprovar; o banco, nas
 * partes B3 e B5, repete): a proposta não tira nada (`diferencaDoPedido`), muda alguma coisa e não deixa cotação de
 * fornecedor sem valor no que entra a mais (`faltaCotacaoNaMudanca`).
 */
export function conferirMudanca(e: {
  pedidoAtual: OrcamentoGravavel
  proposta: OrcamentoGravavel
  catalogo: CatalogoIdiomas
}): ({ ok: true } & DiferencaDoPedido) | { ok: false; mensagem: string } {
  const d = diferencaDoPedido(e)
  if (!d.ok) return { ok: false, mensagem: d.mensagem }
  if (d.vazia) return { ok: false, mensagem: MSG_PROPOSTA_SEM_MUDANCA }
  if (faltaCotacaoNaMudanca(e)) return { ok: false, mensagem: MSG_FALTA_COTACAO }
  return d
}

// ---------------------------------------------------------------------------
// A estrutura do job (o que o banco devolve em `estrutura_do_job_para_mudanca`, parte B3)

/** Fatos do trabalho, sem nomes nem valores (o comercial também lê). */
export interface FatosDoTrabalho {
  /** Alguma parte iniciada, concluída, com palavras contadas, palavras por arquivo, evento ou parcial. */
  comecado: boolean
  /** Alguma parte concluída. */
  concluido: boolean
  /** Alguma parte com custo pago em vigor. */
  temCustoPago: boolean
  /** Custo registrado do destino ou de um intérprete dele (`on delete restrict` no banco). */
  temCustoRegistrado: boolean
  temTjAtivo: boolean
}

export interface EstruturaDoArquivo extends FatosDoTrabalho {
  id: string
  /** É o único arquivo de alguma parte de etapa viva dividida por arquivo. */
  unicoDaParte: boolean
  /**
   * Alguma parte de etapa viva usa uma entrega parcial deste arquivo (revisão B1, item 1): a parte ficaria com páginas
   * de um arquivo que não existe mais, e o banco recusa tirar.
   */
  temParcialViva: boolean
}

export interface EstruturaDoDestino extends FatosDoTrabalho {
  id: string
  temEtapaViva: boolean
}

export interface EstruturaDoItem extends FatosDoTrabalho {
  id: string
  temEtapaViva: boolean
  /** Cadeia das etapas vivas do serviço; nulo sem etapa viva. */
  cadeia: number | null
  /** Alguma etapa viva do serviço tem parte com arquivos marcados. */
  divididoPorArquivo: boolean
  destinos: EstruturaDoDestino[]
  arquivos: EstruturaDoArquivo[]
}

export interface EstruturaDoJob {
  /** Maior cadeia do job, contando etapas removidas e desfeitas (a cadeia nova é a seguinte). */
  maiorCadeia: number
  notaEmVigor: boolean
  recebidoEmVigor: boolean
  /** Baixa sem nota em vigor (T-168; desde a T-162 B5): mudar o valor tem a frase própria. */
  pagoSemNota: boolean
  /** Só os serviços que estão no job (os das outras opções do pedido ficam de fora). */
  itens: EstruturaDoItem[]
}

export interface ParteParaMudanca {
  /** Arquivos da parte (`parte_arquivos`); vazio = a parte cobre todos os arquivos do serviço. */
  arquivoIds: readonly string[]
  iniciada: boolean
  concluida: boolean
  /** Palavras contadas, palavras por arquivo, evento de trabalho ou parcial registrados. */
  comRegistro: boolean
  /** Custo pago em vigor. */
  custoPago: boolean
  /** O arquivo da entrega parcial da parte (`parcial_id`); nulo ou ausente = a parte não é de uma parcial. */
  parcialArquivoId?: string | null
}

export interface EtapaParaMudanca {
  itemId: string | null
  destinoId: string | null
  cadeia: number
  removida: boolean
  desfeita: boolean
  /** Etapa de correção (`origem = 'correcao'`). */
  correcao: boolean
  rodada: number
  partes: readonly ParteParaMudanca[]
}

export interface EntradaDaEstrutura {
  pedido: OrcamentoGravavel
  /** `itens_aprovados` da cópia do job (e os que a mudança já acrescentou). */
  itensDoJob: readonly string[]
  etapas: readonly EtapaParaMudanca[]
  /** TJ ativo: serviço e idioma (a posição do TJ é a do arquivo). */
  tjsAtivos: readonly { itemId: string; destinoId: string | null }[]
  /** Destinos com custo registrado do destino ou de um intérprete dele. */
  destinosComCusto: readonly string[]
  notaEmVigor: boolean
  recebidoEmVigor: boolean
  /** Baixa sem nota em vigor (T-168). Ausente = não. */
  pagoSemNota?: boolean
  /** Job marcado "Realizado" (`jobs.pronto_em`, T-84): tudo conta como concluído (revisão B4, item 2). */
  realizado: boolean
  /** Serviços com evento já acontecido (data até hoje): contam como concluídos, mesmo sem etapa. */
  itensComEventoRealizado: readonly string[]
}

const viva = (e: EtapaParaMudanca) => !e.removida && !e.desfeita
/** Correção e rodada seguinte não contam como trabalho do arquivo (M12). */
const contaComoTrabalho = (e: EtapaParaMudanca) => !e.correcao && e.rodada <= 1
const parteComecou = (p: ParteParaMudanca) => p.iniciada || p.concluida || p.comRegistro
const cobre = (p: ParteParaMudanca, arquivoId: string) => p.arquivoIds.length === 0 || p.arquivoIds.includes(arquivoId)

function fatosDasEtapas(etapas: readonly EtapaParaMudanca[], filtroDaParte: (p: ParteParaMudanca) => boolean) {
  const trabalho = etapas.filter(contaComoTrabalho).flatMap((e) => e.partes.filter(filtroDaParte))
  return {
    comecado: trabalho.some(parteComecou),
    concluido: trabalho.some((p) => p.concluida),
    temCustoPago: etapas.some((e) => e.partes.some((p) => filtroDaParte(p) && p.custoPago)),
  }
}

/**
 * Os serviços que usam os arquivos de `itemId`: ele, a outra etapa da versão dupla, os "+ idioma" de origem e os
 * seguintes marcados "mesmo arquivo", em corrente (T-196). Só o primeiro guarda os arquivos; os outros trabalham sobre
 * eles. A mesma conta do banco (`mudanca_bloco_do_item`).
 */
export function itensQueUsamOsArquivos(itens: readonly ItemGravavel[], itemId: string): string[] {
  if (!itens.some((i) => i.id === itemId)) return []
  const ids = new Set([itemId])
  let antes = 0
  while (antes < ids.size) {
    antes = ids.size
    itens.forEach((it, n) => {
      const usa =
        (it.dupla !== null && itens.some((x) => ids.has(x.id) && x.dupla?.grupo === it.dupla?.grupo)) ||
        (it.origemExtraDe !== null && ids.has(it.origemExtraDe)) ||
        (n > 0 && it.mesmoArquivoAnterior && ids.has(itens[n - 1].id))
      if (usa) ids.add(it.id)
    })
  }
  return itens.filter((i) => ids.has(i.id)).map((i) => i.id)
}

/** Monta a estrutura a partir das etapas e partes do job (a mesma conta que o banco faz na parte B3). */
export function estruturaDoJob(e: EntradaDaEstrutura): EstruturaDoJob {
  const vivas = e.etapas.filter(viva)
  const custo = new Set(e.destinosComCusto)
  const doJob = new Set(e.itensDoJob)
  const itens = e.pedido.itens.filter((i) => doJob.has(i.id))
  const tjDoItem = (ids: readonly string[]) => e.tjsAtivos.some((t) => ids.includes(t.itemId))
  // Interpretação e apostilamento não têm etapa: a conta a pagar nasce do "Realizado" (ou o evento já aconteceu).
  const feito = (itemId: string) => e.realizado || e.itensComEventoRealizado.includes(itemId)

  return {
    maiorCadeia: e.etapas.reduce((m, x) => Math.max(m, x.cadeia), 0),
    notaEmVigor: e.notaEmVigor,
    recebidoEmVigor: e.recebidoEmVigor,
    pagoSemNota: e.pagoSemNota ?? false,
    itens: itens.map((item): EstruturaDoItem => {
      const doItem = vivas.filter((x) => x.itemId === item.id)
      const doBloco = new Set(itensQueUsamOsArquivos(e.pedido.itens, item.id))
      const etapasDoBloco = vivas.filter((x) => x.itemId !== null && doBloco.has(x.itemId))
      const cadeia = (doItem.find(contaComoTrabalho) ?? doItem[0])?.cadeia ?? null
      const concluido = (fatos: ReturnType<typeof fatosDasEtapas>) => ({
        ...fatos,
        concluido: fatos.concluido || feito(item.id),
      })
      return {
        id: item.id,
        temEtapaViva: doItem.length > 0,
        cadeia,
        divididoPorArquivo: doItem.some((x) => x.partes.some((p) => p.arquivoIds.length > 0)),
        ...concluido(fatosDasEtapas(doItem, () => true)),
        temCustoRegistrado: item.destinos.some((d) => custo.has(d.id)),
        temTjAtivo: tjDoItem([item.id]),
        destinos: item.destinos.map((d): EstruturaDoDestino => {
          const doDestino = doItem.filter((x) => x.destinoId === d.id)
          return {
            id: d.id,
            temEtapaViva: doDestino.length > 0,
            ...concluido(fatosDasEtapas(doDestino, () => true)),
            temCustoRegistrado: custo.has(d.id),
            temTjAtivo: e.tjsAtivos.some((t) => t.itemId === item.id && t.destinoId === d.id),
          }
        }),
        arquivos: item.arquivos.map(
          (a): EstruturaDoArquivo => ({
            id: a.id,
            ...concluido(fatosDasEtapas(etapasDoBloco, (p) => cobre(p, a.id))),
            temCustoRegistrado: false,
            // Tirar um arquivo mudaria a posição dos TJs seguintes: qualquer TJ ativo no serviço bloqueia.
            temTjAtivo: tjDoItem([...doBloco]),
            unicoDaParte: etapasDoBloco.some((x) =>
              x.partes.some((p) => p.arquivoIds.length === 1 && p.arquivoIds[0] === a.id),
            ),
            temParcialViva: vivas.some((x) => x.partes.some((p) => (p.parcialArquivoId ?? null) === a.id)),
          }),
        ),
      }
    }),
  }
}

export const MSG_ESTRUTURA_INVALIDA = 'Dados inválidos (estrutura do job).'

function objeto(x: unknown): Record<string, unknown> {
  if (x === null || typeof x !== 'object' || Array.isArray(x)) throw new Error(MSG_ESTRUTURA_INVALIDA)
  return x as Record<string, unknown>
}
function lista(x: unknown): unknown[] {
  if (!Array.isArray(x)) throw new Error(MSG_ESTRUTURA_INVALIDA)
  return x
}
function sim(r: Record<string, unknown>, chave: string): boolean {
  const v = r[chave]
  if (typeof v !== 'boolean') throw new Error(MSG_ESTRUTURA_INVALIDA)
  return v
}
function texto(r: Record<string, unknown>, chave: string): string {
  const v = r[chave]
  if (typeof v !== 'string' || !v) throw new Error(MSG_ESTRUTURA_INVALIDA)
  return v
}
function inteiro(v: unknown): number {
  if (typeof v !== 'number' || !Number.isSafeInteger(v) || v < 0) throw new Error(MSG_ESTRUTURA_INVALIDA)
  return v
}
function fatosDoBanco(r: Record<string, unknown>): FatosDoTrabalho {
  return {
    comecado: sim(r, 'comecado'),
    concluido: sim(r, 'concluido'),
    temCustoPago: sim(r, 'tem_custo_pago'),
    temCustoRegistrado: sim(r, 'tem_custo_registrado'),
    temTjAtivo: sim(r, 'tem_tj_ativo'),
  }
}

/**
 * Lê o que `estrutura_do_job_para_mudanca` (T-162 B3) devolve, em `snake_case`, para a forma do domínio. Formato
 * diferente: erro (nunca adivinha um fato que falta, porque um fato a menos liberaria uma retirada).
 */
export function estruturaDoBanco(bruto: unknown): EstruturaDoJob {
  const r = objeto(bruto)
  return {
    maiorCadeia: inteiro(r.maior_cadeia),
    notaEmVigor: sim(r, 'nota_em_vigor'),
    recebidoEmVigor: sim(r, 'recebido_em_vigor'),
    pagoSemNota: sim(r, 'pago_sem_nota'),
    itens: lista(r.itens).map((x): EstruturaDoItem => {
      const i = objeto(x)
      return {
        id: texto(i, 'id'),
        temEtapaViva: sim(i, 'tem_etapa_viva'),
        cadeia: i.cadeia === null ? null : inteiro(i.cadeia),
        divididoPorArquivo: sim(i, 'dividido_por_arquivo'),
        ...fatosDoBanco(i),
        destinos: lista(i.destinos).map((y): EstruturaDoDestino => {
          const d = objeto(y)
          return { id: texto(d, 'id'), temEtapaViva: sim(d, 'tem_etapa_viva'), ...fatosDoBanco(d) }
        }),
        arquivos: lista(i.arquivos).map((y): EstruturaDoArquivo => {
          const a = objeto(y)
          return {
            id: texto(a, 'id'),
            ...fatosDoBanco(a),
            unicoDaParte: sim(a, 'unico_da_parte'),
            temParcialViva: sim(a, 'tem_parcial_viva'),
          }
        }),
      }
    }),
  }
}

// ---------------------------------------------------------------------------
// Onde entra o arquivo a mais (M10)

export type OndeEntra = 'no_servico' | 'servico_novo'

/**
 * O arquivo novo muda as etapas do serviço: áudio ou vídeo num serviço que não tinha (falta a TRN), ou o primeiro
 * arquivo que não é de mídia num serviço só de mídia (muda a preparação). As etapas existentes não se regeneram (bug
 * 7), então o arquivo tem de ir para um serviço novo, com as etapas certas.
 */
function arquivoMudaAsEtapas(item: ItemGravavel, arquivosNovos: readonly ArquivoGravavel[]): boolean {
  if (!arquivosNovos.length) return false
  const antes = itemParaEtapas(item)
  const depois = itemParaEtapas({ ...item, arquivos: [...item.arquivos, ...arquivosNovos] })
  return temAudioVideo(antes) !== temAudioVideo(depois) || soAudioVideo(antes) !== soAudioVideo(depois)
}

/**
 * No mesmo serviço quando nenhuma etapa viva do serviço (nem dos que usam os mesmos arquivos) começou, nenhuma está
 * dividida por arquivo e o arquivo novo não muda as etapas do serviço (ex.: vídeo num serviço só de PDF); senão, como
 * serviço novo. Serviço sem estrutura (novo, ainda sem etapas) recebe no próprio.
 */
export function ondeEntraOArquivoNovo({
  pedido,
  itemId,
  estrutura,
  arquivosNovos = [],
}: {
  pedido: OrcamentoGravavel
  itemId: string
  estrutura: EstruturaDoJob
  /** Os arquivos que entram (para saber se mudam as etapas do serviço). */
  arquivosNovos?: readonly ArquivoGravavel[]
}): OndeEntra {
  const bloco = new Set(itensQueUsamOsArquivos(pedido.itens, itemId))
  const doJob = estrutura.itens.filter((i) => bloco.has(i.id))
  const ocupado = doJob.some((i) => i.comecado || i.concluido || i.divididoPorArquivo || i.temCustoPago)
  const item = pedido.itens.find((i) => i.id === itemId)
  const mudaEtapas = doJob.length > 0 && item !== undefined && arquivoMudaAsEtapas(item, arquivosNovos)
  return ocupado || mudaEtapas ? 'servico_novo' : 'no_servico'
}

/**
 * O serviço novo do arquivo a mais (como o "duplicar item" do protótipo, l. 1745): cópia do serviço de origem (e da
 * outra etapa da versão dupla, dos "+ idioma" e dos seguintes "mesmo arquivo") só com os arquivos novos. O "+ idioma" que
 * tinha contagem própria fica sem palavras, para ser informada. Preço, entrega e extras
 * copiados; da cotação, só fornecedor, moeda, prazo e acréscimo (os valores ficam vazios: ver abaixo); ids novos (serviço, destinos, intérpretes, grupo da dupla); `mesmoArquivoAnterior` falso no
 * primeiro; quantidades que vinham dos arquivos antigos limpas. Os ids dos arquivos ficam (são os da proposta).
 */
export function servicoNovoDoArquivo(
  pedido: OrcamentoGravavel,
  itemId: string,
  arquivos: readonly ArquivoGravavel[],
  novoId: () => string,
): ItemGravavel[] {
  const bloco = new Set(itensQueUsamOsArquivos(pedido.itens, itemId))
  if (!bloco.size) throw new Error(`Serviço ${itemId} não está no pedido.`)
  const origem = pedido.itens.filter((i) => bloco.has(i.id))
  const grupo = origem.some((i) => i.dupla) ? novoId() : null
  const palavras = somaDasPalavrasPorArquivo(arquivos)
  const ids = new Map(origem.map((it) => [it.id, novoId()]))
  return origem.map((it, k): ItemGravavel => {
    const comArquivos = it.id === itemId
    const principal = it.origemExtraDe ? origem.find((x) => x.id === it.origemExtraDe) : undefined
    return {
      ...it,
      id: ids.get(it.id) as string,
      origemExtraDe: principal ? (ids.get(principal.id) as string) : null,
      mesmoArquivoAnterior: k === 0 ? false : it.mesmoArquivoAnterior,
      dupla: it.dupla && grupo ? { grupo, etapa: it.dupla.etapa } : null,
      destinos: it.destinos.map((d) => ({
        ...d,
        id: novoId(),
        // A cotação de origem é o valor do fornecedor para o idioma inteiro (todos os arquivos): copiá-la cobraria do
        // cliente e preveria o custo do tradutor de fora duas vezes (M20). Fornecedor, moeda, prazo e acréscimo
        // ficam; os valores ficam vazios, para a cotação do arquivo novo ser informada em "Mudar o pedido".
        cotacao: d.cotacao
          ? {
              ...d.cotacao,
              fornecedorValor: null,
              valorClienteManual: null,
              interpretes: d.cotacao.interpretes.map((p) => ({ ...p, id: novoId(), valor: null })),
            }
          : null,
      })),
      arquivos: comArquivos ? arquivos.map((a) => ({ ...a })) : [],
      videos: comArquivos && it.servico === 'video' ? arquivos.map((a) => ({ duracaoSeg: a.duracaoSegundos })) : [],
      palavras: principal && principal.palavras !== it.palavras ? null : palavras,
      quantidadeArquivos: null,
      quantidadeManual: null,
      paginas: null,
      imagens: null,
      minutosLegenda: null,
      eventos: [],
      paginasPrevistas: [],
    }
  })
}

/**
 * Tira os arquivos de um serviço e refaz o que depende deles com a mesma conta do formulário ("×" e `normalizar`;
 * revisão B4, item 1), para o valor novo deixar de cobrar o que saiu:
 * - quantidade de arquivos = os que ficam (taxa por arquivo, apostila, reconhecimento, cobrança por documento);
 * - vídeo: a duração de cada um que fica, na ordem, e as palavras = a estimativa da duração que fica (vazio sem
 *   duração); os demais: com valor por arquivo, palavras = a soma das palavras dos arquivos que ficam;
 * - minutos a legendar (Simples): quando eram os da duração dos arquivos de áudio e vídeo, acompanham a duração que fica
 *   (vazio sem nenhuma); digitados à mão, ficam;
 * - páginas da formatação por página: quando eram as consideradas dos arquivos, passam às dos que ficam; digitadas à
 *   mão, ficam. Nunca aumentam (o banco confere: a retirada só tira).
 */
function semArquivos(orc: OrcamentoGravavel, itemId: string, saem: ReadonlySet<string>): OrcamentoGravavel {
  const itens = orc.itens.map((it): ItemGravavel => {
    if (it.id !== itemId) return it
    const ficam = it.arquivos.map((a, k) => ({ a, k })).filter(({ a }) => !saem.has(a.id))
    const arquivos = ficam.map(({ a }) => a)
    let novo: ItemGravavel = { ...it, arquivos, quantidadeArquivos: arquivos.length ? arquivos.length : null }
    if (it.servico === 'video') {
      const videos = ficam.map(({ k }) => it.videos[k] ?? { duracaoSeg: null })
      const segundos = videos.reduce((s, v) => s + (v.duracaoSeg ?? 0), 0)
      novo = { ...novo, videos, palavras: segundos > 0 ? palavrasEstimadas(segundos) : null }
    }
    return { ...novo, minutosLegenda: minutosQueFicam(it, novo), paginas: paginasQueFicam(it, novo) }
  })
  const depois = { ...orc, itens }
  const n = itens.findIndex((i) => i.id === itemId)
  if (n < 0 || itens[n].servico === 'video' || !palavrasDoBlocoPorArquivo(depois, n)) return depois
  const soma = somaDasPalavrasPorArquivo(itens[n].arquivos)
  return { ...depois, itens: itens.map((it, k) => (k === n ? { ...it, palavras: soma } : it)) }
}

/** Minutos a legendar depois de tirar arquivos: só acompanham a duração quando eram os da duração (`completarMinutos`). */
function minutosQueFicam(antes: ItemGravavel, depois: ItemGravavel): number | null {
  const segundosAntes = segundosDeAudioVideo(antes)
  const eraDaDuracao =
    antes.servico === 'simples' &&
    antes.minutosLegenda !== null &&
    segundosAntes > 0 &&
    antes.minutosLegenda === minutosDaDuracao(segundosAntes)
  if (!eraDaDuracao) return antes.minutosLegenda
  const segundos = segundosDeAudioVideo(depois)
  if (segundos <= 0) return null
  return antes.legenda ? minutosDaDuracao(segundos) : antes.minutosLegenda
}

/** Páginas da formatação depois de tirar arquivos: só acompanham os arquivos quando eram as consideradas deles. */
function paginasQueFicam(antes: ItemGravavel, depois: ItemGravavel): number | null {
  const consideradas = (it: ItemGravavel) =>
    paginasConsideradas(
      it.arquivos,
      it.arquivos.map((a) => a.nome),
    )
  if (antes.origemExtraDe || cobrancaDaFormatacao(antes) !== 'pagina') return antes.paginas
  if (antes.paginas === null || antes.paginas <= 0 || antes.paginas !== consideradas(antes)) return antes.paginas
  const total = consideradas(depois)
  return total > 0 && total < antes.paginas ? total : antes.paginas
}

/**
 * Aplica M10 na proposta: os arquivos novos de serviço já começado (ou dividido por arquivo) saem dele e vão para um
 * serviço novo no fim do pedido (um por serviço de origem, com todos os arquivos novos dele).
 *
 * Pedido aprovado com opções (provisório, pergunta 7 do PR A): o serviço
 * novo viraria outra opção, fora do valor do job (o arquivo a mais sairia de graça). Nesse caso a mudança é recusada;
 * arquivo que entra no mesmo serviço (ninguém começou) continua aceito.
 */
export function encaixarArquivosNovos({
  pedidoAtual,
  proposta,
  estrutura,
  novoId,
}: {
  pedidoAtual: OrcamentoGravavel
  proposta: OrcamentoGravavel
  estrutura: EstruturaDoJob
  novoId: () => string
}): { ok: true; pedido: OrcamentoGravavel } | { ok: false; mensagem: string } {
  const atuais = new Map(pedidoAtual.itens.map((i) => [i.id, i]))
  const noJob = new Set(estrutura.itens.map((i) => i.id))
  const comOpcoes = naoAceitaServicoAMais(pedidoAtual)
  let saida = proposta
  for (const item of proposta.itens) {
    const atual = atuais.get(item.id)
    if (!atual || !noJob.has(item.id)) continue
    const antigos = new Set(atual.arquivos.map((a) => a.id))
    const novos = item.arquivos.filter((a) => !antigos.has(a.id))
    if (!novos.length) continue
    const onde = ondeEntraOArquivoNovo({ pedido: pedidoAtual, itemId: item.id, estrutura, arquivosNovos: novos })
    if (onde === 'no_servico') continue
    if (comOpcoes) return { ok: false, mensagem: MSG_OPCOES_ARQUIVO_EM_SERVICO_NOVO }
    const copia = servicoNovoDoArquivo(saida, item.id, novos, novoId)
    saida = semArquivos(saida, item.id, new Set(novos.map((a) => a.id)))
    saida = { ...saida, itens: [...saida.itens, ...copia] }
  }
  return { ok: true, pedido: saida }
}

// ---------------------------------------------------------------------------
// Etapas novas no "Cliente aprovou" (M11)

export interface EtapaDaMudanca {
  item_id: string
  destino_id: string | null
  etapa_cod: string
  cadeia: number
  /** Idioma novo num serviço com etapas: entra logo depois da última etapa deste serviço; nulo = no fim do job. */
  depois_do_item_id: string | null
  executor_id: string | null
  prazo: DataISO | null
}

export interface EntradaDasEtapasDaMudanca {
  pedidoAtual: OrcamentoGravavel
  /** O pedido depois da mudança (`encaixarArquivosNovos` já aplicado). */
  pedidoNovo: OrcamentoGravavel
  estrutura: EstruturaDoJob
  idiomas: readonly IdiomaParaEtapas[]
  tiposEtapa: readonly TipoEtapaParaGeracao[]
  catalogo: CatalogoIdiomas
  /** Ids das pessoas ativas (o fornecedor desativado não vira executor). */
  fornecedoresAtivos: ReadonlySet<string>
  /** Dia do "Cliente aprovou" (São Paulo): conta o prazo da cotação. */
  dataAprovacao: DataISO
  cal: Calendario
}

/**
 * As etapas que o "Cliente aprovou" cria, na ordem: primeiro os idiomas novos dos serviços que já têm etapas (só as
 * que não são de preparação, na cadeia do serviço), depois os serviços novos (todas as etapas, cadeia nova, no fim).
 * Nunca gera etapa para serviço ou idioma que já tem etapa viva (bug 7). Interpretação e apostilamento: nenhuma.
 * Executor e prazo só pela cotação, como na aprovação; o resto fica "A alocar". O prazo do job não muda.
 */
export function etapasDaMudanca(e: EntradaDasEtapasDaMudanca): EtapaDaMudanca[] {
  const tipos = new Map(e.tiposEtapa.map((t) => [t.codigo, t]))
  const ehPreparacao = (cod: string) => {
    const tipo = tipos.get(cod)
    if (!tipo) throw new Error(`Tipo de etapa "${cod}" não está na lista de tipos de etapa.`)
    return tipo.preparacao
  }
  const atuais = new Set(e.pedidoAtual.itens.map((i) => i.id))
  const estrutura = new Map(e.estrutura.itens.map((i) => [i.id, i]))
  const itens = e.pedidoNovo.itens
  let proximaCadeia = e.estrutura.maiorCadeia

  const geradas: (EtapaGerada & { depois: string | null })[] = []
  const incluir = (itemId: string, destinoId: string | null, etapaCod: string, cadeia: number, depois: string | null) =>
    geradas.push({ itemId, destinoId, etapaCod, cadeia, ordem: geradas.length + 1, depois })

  // Idiomas novos em serviços do job (só nos serviços com par: nos outros, só o primeiro idioma tem etapas).
  const destinosAtuais = new Set(e.pedidoAtual.itens.flatMap((i) => i.destinos.map((d) => d.id)))
  itens.forEach((item, n) => {
    const doJob = estrutura.get(item.id)
    if (!doJob || !servicoTemPar(item.servico)) return
    const conhecidos = new Map(doJob.destinos.map((d) => [d.id, d]))
    const novos = item.destinos.filter((d) => !destinosAtuais.has(d.id) && !conhecidos.get(d.id)?.temEtapaViva)
    if (!novos.length) return
    const seguinte = itens[n + 1]
    const siglas = etapasDoItem(itemParaEtapas(item), e.idiomas, seguinte ? itemParaEtapas(seguinte) : undefined)
    const demais = siglas.filter((cod) => !ehPreparacao(cod))
    if (!demais.length) return
    const ancorado = doJob.temEtapaViva && doJob.cadeia !== null
    const cadeia = ancorado ? (doJob.cadeia as number) : ++proximaCadeia
    for (const d of novos) for (const cod of demais) incluir(item.id, d.id, cod, cadeia, ancorado ? item.id : null)
  })

  // Serviços novos: as etapas de sempre, com cadeia depois da maior do job.
  const novos = itens.filter((i) => !atuais.has(i.id) && !estrutura.has(i.id))
  const deServicosNovos = gerarEtapas(novos.map(itemParaEtapas), e.idiomas, e.tiposEtapa)
  const base = proximaCadeia
  for (const g of deServicosNovos) incluir(g.itemId, g.destinoId, g.etapaCod, base + g.cadeia, null)

  const preenchidas = preencherPelaCotacao(geradas, itens, e.catalogo, e.fornecedoresAtivos, e.dataAprovacao, e.cal)
  return preenchidas.map((x, k) => ({
    item_id: x.itemId,
    destino_id: x.destinoId,
    etapa_cod: x.etapaCod,
    cadeia: x.cadeia,
    depois_do_item_id: geradas[k].depois,
    executor_id: x.executorId,
    prazo: x.prazo,
  }))
}

// ---------------------------------------------------------------------------
// Tirar do job (M5, M8, M12)

export type AlvoRetirada = 'arquivo' | 'destino' | 'item'
export type ClasseRetirada = 'livre' | 'comecada' | 'bloqueada'

export interface Alvo {
  alvo: AlvoRetirada
  id: string
}

export const MSG_RETIRADA = {
  concluido: 'Este trabalho já foi concluído: por enquanto, não sai pelo sistema.',
  custoPago: 'Este trabalho já foi pago ao fornecedor: não sai pelo sistema.',
  custoRegistrado: 'Este serviço já tem custo registrado: não sai pelo sistema.',
  tj: 'Este serviço já tem TJ preenchido: não sai pelo sistema.',
  unicoDaParte: 'Este arquivo é o único de uma parte da divisão por arquivo: mude a divisão antes de tirá-lo.',
  /** A mesma frase do banco (`job_parciais_valida`, T-162 B1). */
  parcial: 'Este arquivo tem entrega parcial numa etapa em andamento: não pode sair do pedido.',
  ultimo: 'Para tirar tudo, cancele o job.',
  comercialComecado: 'Este trabalho já foi começado: peça à coordenação.',
  motivo: 'Informe o motivo: este trabalho já foi começado.',
  arquivoJaSaiu: 'Este arquivo já saiu do pedido.',
  idiomaJaSaiu: 'Este idioma já saiu do pedido.',
  servicoJaSaiu: 'Este serviço já saiu do pedido.',
  foraDoJob: 'Este serviço não faz parte do job.',
} as const

/** O que de fato sai do pedido: serviços inteiros, idiomas e arquivos. */
export interface OQueSai {
  itens: string[]
  destinos: LinhaDoItem[]
  arquivos: LinhaDoItem[]
}

type ResultadoDoQueSai = { ok: true; sai: OQueSai } | { ok: false; mensagem: string }

/**
 * Os serviços que saem junto: a outra etapa da versão dupla, os "+ idioma" de origem e os seguintes "mesmo arquivo"
 * (que ficariam sem os arquivos). Só os do job.
 */
function itensQueSaemJunto(itens: readonly ItemGravavel[], doJob: ReadonlySet<string>, ids: readonly string[]) {
  const saem = new Set(ids)
  let mudou = true
  while (mudou) {
    mudou = false
    itens.forEach((it, n) => {
      if (saem.has(it.id) || !doJob.has(it.id)) return
      const anterior = itens[n - 1]
      const junto =
        (it.dupla !== null && itens.some((x) => saem.has(x.id) && x.dupla?.grupo === it.dupla?.grupo)) ||
        (it.origemExtraDe !== null && saem.has(it.origemExtraDe)) ||
        (it.mesmoArquivoAnterior && anterior !== undefined && saem.has(anterior.id))
      if (junto) {
        saem.add(it.id)
        mudou = true
      }
    })
  }
  return itens.filter((i) => saem.has(i.id)).map((i) => i.id)
}

function oQueSai(pedido: OrcamentoGravavel, doJob: ReadonlySet<string>, alvo: Alvo): ResultadoDoQueSai {
  const itens = pedido.itens
  const servicoInteiro = (id: string): ResultadoDoQueSai => ({
    ok: true,
    sai: { itens: itensQueSaemJunto(itens, doJob, [id]), destinos: [], arquivos: [] },
  })

  if (alvo.alvo === 'item') {
    const item = itens.find((i) => i.id === alvo.id)
    if (!item) return { ok: false, mensagem: MSG_RETIRADA.servicoJaSaiu }
    if (!doJob.has(item.id)) return { ok: false, mensagem: MSG_RETIRADA.foraDoJob }
    return servicoInteiro(item.id)
  }

  if (alvo.alvo === 'arquivo') {
    const item = itens.find((i) => i.arquivos.some((a) => a.id === alvo.id))
    if (!item) return { ok: false, mensagem: MSG_RETIRADA.arquivoJaSaiu }
    if (!doJob.has(item.id)) return { ok: false, mensagem: MSG_RETIRADA.foraDoJob }
    // Arquivo único do serviço = tirar o serviço.
    if (item.arquivos.length === 1) return servicoInteiro(item.id)
    return { ok: true, sai: { itens: [], destinos: [], arquivos: [{ itemId: item.id, id: alvo.id }] } }
  }

  const item = itens.find((i) => i.destinos.some((d) => d.id === alvo.id))
  if (!item) return { ok: false, mensagem: MSG_RETIRADA.idiomaJaSaiu }
  if (!doJob.has(item.id)) return { ok: false, mensagem: MSG_RETIRADA.foraDoJob }
  if (item.destinos.length === 1) return servicoInteiro(item.id)
  const destino = item.destinos.find((d) => d.id === alvo.id)
  const destinos: LinhaDoItem[] = [{ itemId: item.id, id: alvo.id }]
  const inteiros: string[] = []
  // Os "+ idioma" de origem copiam os idiomas do principal: o mesmo idioma sai deles também.
  for (const filho of itens.filter((i) => i.origemExtraDe === item.id && doJob.has(i.id))) {
    const igual = destino?.idioma ? filho.destinos.find((d) => d.idioma === destino.idioma) : undefined
    if (!igual) continue
    if (filho.destinos.length === 1) inteiros.push(filho.id)
    else destinos.push({ itemId: filho.id, id: igual.id })
  }
  return {
    ok: true,
    sai: { itens: inteiros.length ? itensQueSaemJunto(itens, doJob, inteiros) : [], destinos, arquivos: [] },
  }
}

/**
 * Junta o que sai de vários alvos (sem repetir), vira "serviço inteiro" o serviço que ficaria sem nenhum arquivo ou
 * sem nenhum idioma (cada alvo sozinho não percebe isso), e só então confere se sobra algum serviço no job, contando
 * só os serviços do job que ainda estão no pedido atual.
 */
function juntarOQueSai(pedido: OrcamentoGravavel, doJobNaCopia: ReadonlySet<string>, alvos: readonly Alvo[]) {
  // A cópia do job só muda no "Cliente aprovou": com uma retirada ainda aguardando o cliente, ela lista serviço que
  // já saiu do pedido. Esse serviço não pode contar como "sobra serviço": vale sempre o pedido atual.
  const doJob = new Set(pedido.itens.filter((i) => doJobNaCopia.has(i.id)).map((i) => i.id))
  const itens = new Set<string>()
  const destinos = new Map<string, LinhaDoItem>()
  const arquivos = new Map<string, LinhaDoItem>()
  for (const alvo of alvos) {
    const r = oQueSai(pedido, doJob, alvo)
    if (!r.ok) return r
    for (const i of r.sai.itens) itens.add(i)
    for (const d of r.sai.destinos) destinos.set(d.id, d)
    for (const a of r.sai.arquivos) arquivos.set(a.id, a)
  }
  let mudou = true
  while (mudou) {
    mudou = false
    for (const it of pedido.itens) {
      if (itens.has(it.id) || !doJob.has(it.id)) continue
      const semArquivo = it.arquivos.length > 0 && it.arquivos.every((a) => arquivos.has(a.id))
      const semIdioma = it.destinos.length > 0 && it.destinos.every((d) => destinos.has(d.id))
      if (!semArquivo && !semIdioma) continue
      for (const id of itensQueSaemJunto(pedido.itens, doJob, [it.id])) itens.add(id)
      mudou = true
    }
  }
  if (![...doJob].some((id) => !itens.has(id))) return { ok: false as const, mensagem: MSG_RETIRADA.ultimo }
  const sai: OQueSai = {
    itens: [...itens],
    destinos: [...destinos.values()].filter((d) => !itens.has(d.itemId)),
    arquivos: [...arquivos.values()].filter((a) => !itens.has(a.itemId)),
  }
  return { ok: true as const, sai }
}

export interface ClassificacaoDaRetirada {
  classe: ClasseRetirada
  /** A frase do bloqueio; nula em livre e começado. */
  motivo: string | null
  /** O que sai de fato (nulo quando o alvo não pode ser tirado). */
  sai: OQueSai | null
}

/**
 * Livre (nenhuma parte que o cobre começou), começado (alguma começou, nenhuma concluída) ou bloqueado: parte
 * concluída (provisório, pergunta 4), custo pago, custo registrado do destino ou do intérprete, TJ ativo no serviço,
 * arquivo único de uma parte dividida, arquivo com entrega parcial numa etapa viva, ou o último serviço do job. Etapas removidas, desfeitas, de correção ou de
 * rodada seguinte não contam como trabalho. Vale para vários alvos de uma vez (a pior classe vence).
 */
export function classificarRetirada({
  alvos,
  pedido,
  estrutura,
}: {
  alvos: readonly Alvo[]
  pedido: OrcamentoGravavel
  estrutura: EstruturaDoJob
}): ClassificacaoDaRetirada {
  const doJob = new Set(estrutura.itens.map((i) => i.id))
  const r = juntarOQueSai(pedido, doJob, alvos)
  if (!r.ok) return { classe: 'bloqueada', motivo: r.mensagem, sai: null }
  const { sai } = r

  const porItem = new Map(estrutura.itens.map((i) => [i.id, i]))
  const fatos: (FatosDoTrabalho & { unicoDaParte?: boolean; temParcialViva?: boolean })[] = []
  for (const id of sai.itens) {
    const i = porItem.get(id)
    if (i) fatos.push(i)
  }
  for (const d of sai.destinos) {
    const x = porItem.get(d.itemId)?.destinos.find((y) => y.id === d.id)
    if (x) fatos.push(x)
  }
  for (const a of sai.arquivos) {
    const x = porItem.get(a.itemId)?.arquivos.find((y) => y.id === a.id)
    if (x) fatos.push(x)
  }

  const bloqueio = (motivo: string): ClassificacaoDaRetirada => ({ classe: 'bloqueada', motivo, sai })
  if (fatos.some((f) => f.concluido)) return bloqueio(MSG_RETIRADA.concluido)
  if (fatos.some((f) => f.temCustoPago)) return bloqueio(MSG_RETIRADA.custoPago)
  if (fatos.some((f) => f.temCustoRegistrado)) return bloqueio(MSG_RETIRADA.custoRegistrado)
  if (fatos.some((f) => f.temTjAtivo)) return bloqueio(MSG_RETIRADA.tj)
  if (fatos.some((f) => f.unicoDaParte)) return bloqueio(MSG_RETIRADA.unicoDaParte)
  if (fatos.some((f) => f.temParcialViva)) return bloqueio(MSG_RETIRADA.parcial)
  return { classe: fatos.some((f) => f.comecado) ? 'comecada' : 'livre', motivo: null, sai }
}

export type DecisaoDaRetirada = { ok: true; motivo: string | null } | { ok: false; mensagem: string }

/**
 * Quem tira o quê: livre, coordenação e comercial; começado, só a coordenação e com motivo; bloqueado, ninguém.
 * O motivo volta sem espaços nas pontas (vazio = nulo).
 */
export function podeRetirar({
  perfil,
  classificacao,
  motivo,
}: {
  perfil: Perfil | null
  classificacao: Pick<ClassificacaoDaRetirada, 'classe' | 'motivo'>
  motivo: string | null | undefined
}): DecisaoDaRetirada {
  if (!perfilPodeMudar(perfil)) return { ok: false, mensagem: MSG_PERFIL_DA_MUDANCA }
  if (classificacao.classe === 'bloqueada') return { ok: false, mensagem: classificacao.motivo ?? MSG_RETIRADA.ultimo }
  const limpo = (motivo ?? '').trim() || null
  if (classificacao.classe === 'livre') return { ok: true, motivo: limpo }
  if (perfil === null || !PERFIS_DA_RETIRADA_COMECADA.includes(perfil)) {
    return { ok: false, mensagem: MSG_RETIRADA.comercialComecado }
  }
  return limpo ? { ok: true, motivo: limpo } : { ok: false, mensagem: MSG_RETIRADA.motivo }
}

// ---------------------------------------------------------------------------
// Palavras que ficam ao tirar arquivo (T-176, R1: resposta 24 da Fernanda; fecha a pergunta 8 da T-162)

/** O serviço como a janela do job o chama: "2. Tradução Simples · Inglês → Espanhol" (número só com 2 serviços ou mais). */
export function tituloDoServicoDoJob({
  item,
  posicao,
  total,
  catalogo,
}: {
  item: ItemGravavel
  /** Posição do serviço entre os do job, de 0. */
  posicao: number
  /** Quantos serviços o job tem no pedido. */
  total: number
  catalogo: CatalogoIdiomas
}): string {
  const servico = rotuloDoServico(itemDoDominio(item))
  const origem = item.idiomaOrigem ? nomeDoIdioma(catalogo, item.idiomaOrigem) : '—'
  const idiomas = item.destinos
    .filter((d) => d.idioma)
    .map((d) => `${origem} → ${nomeDoIdioma(catalogo, d.idioma as string)}`)
    .join(', ')
  return `${total > 1 ? `${posicao + 1}. ` : ''}${servico}${idiomas ? ` · ${idiomas}` : ''}`
}

export interface ItemQuePedePalavras {
  itemId: string
  rotulo: string
  /** As palavras do serviço hoje: o teto do que se pode informar. */
  palavrasHoje: number
  /** Algum idioma que fica é cobrado pelas palavras (falso: só preço fechado, o valor dele não muda com as palavras). */
  cobraPorPalavra: boolean
}

/** As etapas e os idiomas que usam os arquivos de um serviço que perdeu arquivo e pedem as palavras que ficam. */
export interface GrupoDePalavras {
  /** O serviço dono dos arquivos. */
  principalId: string
  itens: ItemQuePedePalavras[]
  /** Todos têm as mesmas palavras hoje: um campo só serve para todos. */
  mesmasPalavras: boolean
}

/** Um serviço do job que usa os arquivos do que perdeu arquivo, sem ser ele. */
interface ItemLigadoAoArquivo {
  item: ItemGravavel
  principal: ItemGravavel
}

/** Os serviços que perdem arquivo mas ficam no job, e os que usam os mesmos arquivos (T-196, D4), na ordem do pedido. */
function quemUsaOsArquivosQueSaem(pedido: OrcamentoGravavel, sai: OQueSai, itensDoJob: readonly string[]) {
  const itensQueSaem = new Set(sai.itens)
  const ficamNoJob = pedido.itens.filter((i) => itensDoJob.includes(i.id) && !itensQueSaem.has(i.id))
  const principais = ficamNoJob.filter((i) => sai.arquivos.some((a) => a.itemId === i.id))
  const vistos = new Set(principais.map((i) => i.id))
  const ligados: ItemLigadoAoArquivo[] = []
  for (const principal of principais) {
    const bloco = new Set(itensQueUsamOsArquivos(pedido.itens, principal.id))
    for (const item of ficamNoJob) {
      if (!bloco.has(item.id) || vistos.has(item.id)) continue
      vistos.add(item.id)
      ligados.push({ item, principal })
    }
  }
  return { principais, ligados }
}

/** O serviço dono dos arquivos soma as palavras deles ("valor por arquivo"): as palavras que ficam saem da soma. */
const somaPorArquivo = (pedido: OrcamentoGravavel, item: ItemGravavel): boolean =>
  palavrasDoBlocoPorArquivo(pedido, pedido.itens.indexOf(item))

/** Com "valor por arquivo", quem tinha as mesmas palavras do serviço dono dos arquivos acompanha a soma nova. */
const acompanhaASoma = (pedido: OrcamentoGravavel, { item, principal }: ItemLigadoAoArquivo): boolean =>
  item.servico !== 'video' && somaPorArquivo(pedido, principal) && item.palavras === principal.palavras

/**
 * As palavras que a retirada de arquivo precisa perguntar, por serviço que perde arquivo e continua no job: ele, a outra
 * etapa da versão dupla, os "+ idioma" e os seguintes "mesmo arquivo" que fazem parte do job (T-196, D4 e D5). Entra
 * quem guarda palavras e cobra por palavra ou lauda; não entra vídeo (usa a duração), quem soma as palavras dos arquivos
 * ou acompanha essa soma, documento, página e quem não tem palavras. Se ninguém do grupo tem idioma que fica cobrado por
 * palavra (tudo em cotação), nada a perguntar. É o ponto único de "a janela pergunta as palavras" (P-176-04).
 */
export function itensQuePedemPalavras({
  pedido,
  sai,
  itensDoJob,
  catalogo,
}: {
  pedido: OrcamentoGravavel
  sai: OQueSai
  itensDoJob: readonly string[]
  catalogo: CatalogoIdiomas
}): GrupoDePalavras[] {
  const doJob = pedido.itens.filter((i) => itensDoJob.includes(i.id))
  const destinosQueSaem = new Set(sai.destinos.map((d) => d.id))
  const { principais, ligados } = quemUsaOsArquivosQueSaem(pedido, sai, itensDoJob)
  const saida: GrupoDePalavras[] = []
  for (const principal of principais) {
    const doGrupo = [
      ...(somaPorArquivo(pedido, principal) ? [] : [principal]),
      ...ligados.filter((l) => l.principal === principal && !acompanhaASoma(pedido, l)).map((l) => l.item),
    ]
    const itens: ItemQuePedePalavras[] = []
    for (const item of doGrupo) {
      if (item.servico === 'video' || (item.unidade !== 'palavra' && item.unidade !== 'lauda')) continue
      if (item.palavras === null || item.palavras <= 0) continue
      const dominio = itemDoDominio(item)
      itens.push({
        itemId: item.id,
        rotulo: tituloDoServicoDoJob({ item, posicao: doJob.indexOf(item), total: doJob.length, catalogo }),
        palavrasHoje: item.palavras,
        cobraPorPalavra: alvosDoItem(dominio).some(
          ({ indice }) =>
            !destinosQueSaem.has(item.destinos[indice]?.id ?? '') && !vaiParaCotacao(dominio, indice, catalogo),
        ),
      })
    }
    if (!itens.some((i) => i.cobraPorPalavra)) continue
    saida.push({
      principalId: principal.id,
      itens,
      mesmasPalavras: itens.every((i) => i.palavrasHoje === itens[0].palavrasHoje),
    })
  }
  return saida
}

/**
 * Os idiomas que ficam, usam os arquivos que saem e têm preço fechado (`vaiParaCotacao`: cotação de fornecedor ou valor
 * da equipe): o valor deles não baixa com o arquivo, e a janela pede o novo (T-196, D7 e D8). Não entra quem não tem
 * valor maior que zero hoje (não há o que baixar) nem interpretação (não tem arquivo).
 */
export function etapasDePrecoFechado({
  pedido,
  sai,
  itensDoJob,
  catalogo,
}: {
  pedido: OrcamentoGravavel
  sai: OQueSai
  itensDoJob: readonly string[]
  catalogo: CatalogoIdiomas
}): EtapaDePrecoFechado[] {
  const doJob = pedido.itens.filter((i) => itensDoJob.includes(i.id))
  const destinosQueSaem = new Set(sai.destinos.map((d) => d.id))
  const { principais, ligados } = quemUsaOsArquivosQueSaem(pedido, sai, itensDoJob)
  const usam = new Set([...principais, ...ligados.map((l) => l.item)])
  return doJob
    .filter((i) => usam.has(i) && i.servico !== 'interpretacao')
    .flatMap((item) => {
      const dominio = itemDoDominio(item)
      return alvosDoItem(dominio).flatMap(({ indice }) => {
        const destino = item.destinos[indice]
        if (!destino || destinosQueSaem.has(destino.id) || !vaiParaCotacao(dominio, indice, catalogo)) return []
        const equipe = valorDaEquipe(dominio, indice, catalogo)
        const valorHoje = equipe ?? destino.cotacao?.fornecedorValor ?? null
        if (valorHoje === null || valorHoje <= 0) return []
        const rotulo = tituloDoServicoDoJob({
          item: { ...item, destinos: [destino] },
          posicao: doJob.indexOf(item),
          total: doJob.length,
          catalogo,
        })
        return [
          {
            itemId: item.id,
            destinoId: destino.id,
            rotulo,
            valorHoje,
            fornecedorId: destino.cotacao?.fornecedorId ?? null,
            daEquipe: equipe !== null,
          },
        ]
      })
    })
}

export const MSG_PALAVRAS_QUE_FICAM_VAZIAS = 'Informe as palavras que ficam no serviço.'
export const MSG_PALAVRAS_QUE_FICAM_INTEIRAS = 'Use só números inteiros.'
export const MSG_PALAVRAS_QUE_FICAM_PASSAM = (palavrasHoje: number) =>
  `As palavras que ficam não passam das de hoje (${palavrasHoje.toLocaleString('pt-BR')}).`
export const MSG_PALAVRAS_QUE_FICAM_SEM_MINIMO = 'As palavras que ficam são no mínimo 1.'
/** Aviso, não bloqueio: as palavras iguais às de hoje deixam o valor como está (P-176-04). */
export const AVISO_PALAVRAS_IGUAIS = 'As palavras continuam iguais: o valor do job não vai baixar.'

/**
 * Lê as palavras que ficam: inteiro de 1 até as de hoje ("600" ou "1.200"). A mesma regra do banco (`retirar_do_job`).
 */
export function lerPalavrasQueFicam(
  texto: string,
  palavrasHoje: number,
): { ok: true; valor: number } | { ok: false; mensagem: string } {
  const t = String(texto ?? '').trim()
  if (t === '') return { ok: false, mensagem: MSG_PALAVRAS_QUE_FICAM_VAZIAS }
  const inteiro = /^\d+$/.test(t) ? t : /^\d{1,3}(\.\d{3})+$/.test(t) ? t.replace(/\./g, '') : null
  if (inteiro === null) return { ok: false, mensagem: MSG_PALAVRAS_QUE_FICAM_INTEIRAS }
  const valor = Number(inteiro)
  if (valor < 1) return { ok: false, mensagem: MSG_PALAVRAS_QUE_FICAM_SEM_MINIMO }
  if (valor > palavrasHoje) return { ok: false, mensagem: MSG_PALAVRAS_QUE_FICAM_PASSAM(palavrasHoje) }
  return { ok: true, valor }
}

/**
 * O que está digitado na janela, por serviço. Um campo só quando as palavras de hoje são iguais e a caixa "As palavras que
 * ficam são diferentes" está desligada (`separados` não tem o grupo): o número vale para todos. Senão, um campo por
 * etapa ou idioma. `textos` guarda cada campo por `chaveDasPalavras`. Campo vazio ou recusado fica fora do mapa.
 */
export function palavrasDigitadas(
  grupos: readonly GrupoDePalavras[],
  textos: Readonly<Record<string, string>>,
  separados: ReadonlySet<string>,
): Map<string, number> {
  const novas = new Map<string, number>()
  for (const g of grupos) {
    const juntas = umCampoSo(g, separados)
    for (const item of g.itens) {
      const lida = lerPalavrasQueFicam(
        textos[chaveDasPalavras(g, juntas ? null : item.itemId)] ?? '',
        item.palavrasHoje,
      )
      if (lida.ok) novas.set(item.itemId, lida.valor)
    }
  }
  return novas
}

/** A janela mostra um campo só para o grupo. */
export function umCampoSo(g: GrupoDePalavras, separados: ReadonlySet<string>): boolean {
  return g.itens.length === 1 || (g.mesmasPalavras && !separados.has(g.principalId))
}

/** A chave do campo de palavras: o do grupo inteiro (`itemId` nulo) ou o de uma etapa ou idioma. */
export function chaveDasPalavras(g: GrupoDePalavras, itemId: string | null): string {
  return `${g.principalId}:${itemId ?? 'todas'}`
}

/**
 * Aviso, não bloqueio: quem cobra por palavras e fica com as mesmas de hoje não baixa o valor. Com todos iguais, a frase
 * do job inteiro; com alguns, diz quais. Nulo sem nenhum.
 */
export function avisoDasPalavrasIguais(
  grupos: readonly GrupoDePalavras[],
  novas: ReadonlyMap<string, number>,
): string | null {
  const cobram = grupos.flatMap((g) => g.itens).filter((i) => i.cobraPorPalavra)
  const iguais = cobram.filter((i) => novas.get(i.itemId) === i.palavrasHoje)
  if (!iguais.length) return null
  if (iguais.length === cobram.length) return AVISO_PALAVRAS_IGUAIS
  return `As palavras continuam iguais e o valor não vai baixar: ${iguais.map((i) => i.rotulo).join('; ')}.`
}

/**
 * O que os serviços ligados mudam junto com o serviço que perdeu arquivo (T-196, D4): com "valor por arquivo", as
 * palavras de quem tinha as mesmas dele passam à soma nova; as páginas da formatação da etapa 2 e do "mesmo arquivo"
 * passam às dele quando eram iguais ("+ idioma" não cobra formatação).
 */
function comLigados(
  novo: OrcamentoGravavel,
  pedido: OrcamentoGravavel,
  ligados: readonly ItemLigadoAoArquivo[],
): OrcamentoGravavel {
  if (!ligados.length) return novo
  const porId = new Map(ligados.map((l) => [l.item.id, l]))
  const depois = new Map(novo.itens.map((i) => [i.id, i]))
  return {
    ...novo,
    itens: novo.itens.map((it) => {
      const l = porId.get(it.id)
      const principal = l && depois.get(l.principal.id)
      if (!l || !principal) return it
      const paginasJuntas =
        !it.origemExtraDe &&
        cobrancaDaFormatacao(it) === 'pagina' &&
        l.principal.paginas !== null &&
        l.principal.paginas > 0 &&
        it.paginas === l.principal.paginas
      return {
        ...it,
        palavras: acompanhaASoma(pedido, l) ? principal.palavras : it.palavras,
        paginas: paginasJuntas ? principal.paginas : it.paginas,
      }
    }),
  }
}

export type ResultadoDaRetirada =
  | {
      ok: true
      /** O pedido sem as linhas que saem (vai a `retirar_do_job` como `p_pedido`, por `paraEnvio`). */
      pedido: OrcamentoGravavel
      total: TotalDoOrcamento
      /** Total calculado de cada opção, para `paraEnvio`. */
      totaisPorOpcao: Centavos[]
      /** O valor do job depois que o cliente aprovar (`p_valor_para` de `retirar_do_job`). */
      valorPara: Centavos
      sai: OQueSai
      /** O valor novo (ou "pendente") de cada idioma de preço fechado, por destino (`p_cotacoes`). */
      valoresNovos: Map<string, ValorNovoInformado>
    }
  | { ok: false; mensagem: string }

/** O que a retirada precisa saber do dinheiro do job (cópia congelada e financeiro). */
export interface DinheiroDoJobNaRetirada {
  /** O valor em vigor do job (a cópia congelada). */
  valorDoJob: Centavos
  semCobranca: boolean
  notaEmVigor: boolean
  recebidoEmVigor: boolean
  /** Baixa sem nota em vigor (T-168). */
  pagoSemNota?: boolean
  /** O que o job vale a mais que a conta do pedido, por "Manter o valor" (`valorMantidoNoJob`). Ausente = zero. */
  valorMantido?: Centavos
}

/**
 * O pedido sem o que sai (serviço com a versão dupla, os "+ idioma", os seguintes "mesmo arquivo", intérpretes,
 * extras, eventos e páginas previstas; idioma; arquivo com a duração do vídeo e a soma das palavras por arquivo), os
 * totais recalculados por `calcularTotal`, que é a mesma conta do formulário (injetada para manter isto puro), e o
 * valor novo do job.
 *
 * M13 antes de tirar: se o valor novo for diferente e o job já tem nota ou recebimento em vigor, a retirada é recusada
 * aqui (com a frase de `mudancaDeValorPermitida`). Senão a etapa sairia na hora, o "Cliente aprovou" seria recusado,
 * o descarte manteria a mudança e a liberação ficaria travada: o job só sairia cancelando.
 */
export function retiradaDoPedido({
  pedido,
  alvos,
  itensDoJob,
  catalogo,
  palavrasNovas,
  valoresNovos,
  calcularTotal,
  dinheiro,
}: {
  pedido: OrcamentoGravavel
  alvos: readonly Alvo[]
  itensDoJob: readonly string[]
  catalogo: CatalogoIdiomas
  /**
   * As palavras que ficam em cada etapa ou idioma que usa o arquivo que sai e cobra por palavras (`itemId` → palavras;
   * `itensQuePedemPalavras`). Faltando uma, a retirada é recusada: o sistema não chuta (T-176, R1).
   */
  palavrasNovas?: ReadonlyMap<string, number>
  /**
   * O valor novo de cada idioma de preço fechado que usa o arquivo que sai, ou "pendente" (`destinoId` → valor;
   * `etapasDePrecoFechado`). Faltando um, a retirada é recusada (T-196, D7 e D8).
   */
  valoresNovos?: ReadonlyMap<string, ValorNovoInformado>
  calcularTotal: (orc: OrcamentoGravavel) => TotalDoOrcamento
  dinheiro: DinheiroDoJobNaRetirada
}): ResultadoDaRetirada {
  if (!alvos.length) throw new Error('Escolha o que tirar do job.')
  const r = juntarOQueSai(pedido, new Set(itensDoJob), alvos)
  if (!r.ok) return r
  const { sai } = r
  const itensQueSaem = new Set(sai.itens)
  const destinosQueSaem = new Set(sai.destinos.map((d) => d.id))
  const grupos = gruposDasOpcoes(pedido.itens, pedido.opcoesPorServico)
  const ativas = pedido.comOpcoes && grupos.length > 1

  const ficam = pedido.itens.filter((it) => !itensQueSaem.has(it.id))
  let novo: OrcamentoGravavel = {
    ...pedido,
    idsDasOpcoes: ativas
      ? // A opção que fica sem nenhum serviço sai; as outras continuam com o id delas.
        pedido.idsDasOpcoes.filter((_, k) => grupos[k]?.some((n) => !itensQueSaem.has(pedido.itens[n].id)))
      : pedido.idsDasOpcoes,
    itens: ficam.map((it) => ({ ...it, destinos: it.destinos.filter((d) => !destinosQueSaem.has(d.id)) })),
  }
  const arquivosPorItem = new Map<string, Set<string>>()
  for (const a of sai.arquivos) arquivosPorItem.set(a.itemId, (arquivosPorItem.get(a.itemId) ?? new Set()).add(a.id))
  for (const [itemId, ids] of arquivosPorItem) novo = semArquivos(novo, itemId, ids)
  novo = comLigados(novo, pedido, quemUsaOsArquivosQueSaem(pedido, sai, itensDoJob).ligados)

  // T-176 (R1) e T-196 (D4, D5): nos serviços cobrados por palavras, quem tira o arquivo diz quantas palavras ficam.
  const pedem = itensQuePedemPalavras({ pedido, sai, itensDoJob, catalogo }).flatMap((g) => g.itens)
  const novas = new Map<string, number>()
  for (const item of pedem) {
    const palavras = palavrasNovas?.get(item.itemId)
    if (palavras === undefined) return { ok: false, mensagem: `${MSG_PALAVRAS_QUE_FICAM_VAZIAS} (${item.rotulo})` }
    const lida = lerPalavrasQueFicam(String(palavras), item.palavrasHoje)
    if (!lida.ok) return lida
    novas.set(item.itemId, lida.valor)
  }
  if (novas.size)
    novo = {
      ...novo,
      itens: novo.itens.map((it) => (novas.has(it.id) ? { ...it, palavras: novas.get(it.id) ?? null } : it)),
    }

  // T-196 (D7, D8): no preço fechado, quem tira informa o valor novo ou diz que ainda não o tem (fica o de hoje).
  const fechadas = etapasDePrecoFechado({ pedido, sai, itensDoJob, catalogo })
  const conferidos = conferirValoresNovos(fechadas, valoresNovos)
  if (!conferidos.ok) return conferidos
  novo = comValoresNovos(novo, fechadas, conferidos.valores)

  const total = calcularTotal(novo)
  moedaDoBanco(total.moeda)
  const ficamNoJob = itensDoJob.filter((id) => !itensQueSaem.has(id))
  const valorPara = comValorMantido(
    valorNovoDoJob({ pedido: novo, total, itensDoJob: ficamNoJob, semCobranca: dinheiro.semCobranca }),
    dinheiro.semCobranca ? 0 : (dinheiro.valorMantido ?? 0),
  )
  const permitida = mudancaDeValorPermitida({
    valorDe: dinheiro.valorDoJob,
    valorPara,
    notaEmVigor: dinheiro.notaEmVigor,
    recebidoEmVigor: dinheiro.recebidoEmVigor,
    pagoSemNota: dinheiro.pagoSemNota,
  })
  if (!permitida.ok) return permitida
  return {
    ok: true,
    pedido: novo,
    total,
    totaisPorOpcao: total.blocos.map((b) => b.calculado),
    valorPara,
    sai,
    valoresNovos: conferidos.valores,
  }
}

// ---------------------------------------------------------------------------
// Valor (M13, M17, M18)

/**
 * O valor do job depois da mudança: a mesma conta da aprovação (`valorAprovado`). Com opções, o da opção do job.
 * Trabalho sem cobrança é sempre zero. Só reais (T-140).
 */
export function valorNovoDoJob({
  pedido,
  total,
  itensDoJob,
  semCobranca,
}: {
  pedido: OrcamentoGravavel
  total: TotalDoOrcamento
  itensDoJob: readonly string[]
  semCobranca: boolean
}): Centavos {
  moedaDoBanco(total.moeda)
  if (semCobranca) return 0
  if (!opcoesAtivas(pedido.comOpcoes, pedido.itens, pedido.opcoesPorServico)) return valorAprovado(total, null)
  const indice = pedido.itens.findIndex((i) => itensDoJob.includes(i.id))
  if (indice < 0) throw new Error('O serviço do job não está no pedido.')
  return valorAprovado(total, opcaoDoItem(pedido.itens, indice, pedido.opcoesPorServico))
}

export const MSG_VALOR_COM_NOTA_OU_PAGAMENTO =
  'Este job já tem nota emitida ou pagamento registrado. Por enquanto, a mudança de valor desse job não é feita pelo sistema: fale com o financeiro.'

/**
 * Provisório (decisão do gerente de 14/12, T-162 B5; T-168): job "Pago sem nota" (baixa sem nota em vigor) não muda de
 * valor. A baixa quitou o valor de antes; com outro valor, o job ficaria pago sem nota com saldo ou a mais. A frase não
 * manda desfazer a baixa: a baixa tem sempre um recebimento em vigor, então desfazê-la não destrava (revisão B5, item 2).
 */
export const MSG_VALOR_PAGO_SEM_NOTA =
  'Este job foi pago sem nota. Por enquanto, a mudança de valor desse job não é feita pelo sistema: fale com o financeiro.'

/** Nota, recebimento e baixa sem nota que valem (o estornado não conta). */
export function fatosFinanceirosDoJob({
  notas,
  recebimentos,
  baixasSemNota = [],
}: {
  notas: readonly Estornavel[]
  recebimentos: readonly Estornavel[]
  baixasSemNota?: readonly Estornavel[]
}): { notaEmVigor: boolean; recebidoEmVigor: boolean; pagoSemNota: boolean } {
  return {
    notaEmVigor: notas.some(emVigor),
    recebidoEmVigor: recebimentos.some(emVigor),
    pagoSemNota: baixasSemNota.some(emVigor),
  }
}

function exigirValor(v: Centavos, nome: string): void {
  if (!Number.isSafeInteger(v) || v < 0) throw new RangeError(`${nome} inválido: ${v}`)
}

/**
 * Provisório M13 (pergunta 1, ponto único para trocar quando a Fernanda responder): o "Cliente aprovou" que muda o
 * valor é recusado em job com nota ou recebimento em vigor. Sem mudar o valor, sempre passa. O job pago sem nota
 * (T-168) recebe a frase própria, antes (o banco segue a mesma ordem: `mudanca_recusa_do_valor`, T-162 B5).
 */
export function mudancaDeValorPermitida({
  valorDe,
  valorPara,
  notaEmVigor,
  recebidoEmVigor,
  pagoSemNota = false,
}: {
  valorDe: Centavos
  valorPara: Centavos
  notaEmVigor: boolean
  recebidoEmVigor: boolean
  /** Baixa sem nota em vigor (T-168). */
  pagoSemNota?: boolean
}): { ok: true } | { ok: false; mensagem: string } {
  exigirValor(valorDe, 'Valor de antes')
  exigirValor(valorPara, 'Valor novo')
  if (valorDe === valorPara) return { ok: true }
  if (pagoSemNota) return { ok: false, mensagem: MSG_VALOR_PAGO_SEM_NOTA }
  return notaEmVigor || recebidoEmVigor ? { ok: false, mensagem: MSG_VALOR_COM_NOTA_OU_PAGAMENTO } : { ok: true }
}

// ---------------------------------------------------------------------------
// Cabeçalho do pedido na mudança (revisão B5, item 1)

export const MSG_SO_ARQUIVO_IDIOMA_SERVICO_PRECO = 'Na mudança do pedido só entram arquivo, idioma, serviço e preço.'

/**
 * Os únicos campos do cabeçalho do pedido que a mudança pode trocar: os que entram no valor (valor por arquivo,
 * urgência, desconto, mínimo e total digitado). Condição de pagamento, documento fiscal, forma de pagamento, BV,
 * solicitante, canal, prévia, prazos e o resto ficam como foram aprovados: a cobrança do job lê da cópia congelada.
 * O banco usa a mesma lista (`mudanca_cabecalho_fora_do_preco`).
 */
export const CAMPOS_DE_PRECO_DO_PEDIDO = [
  'valor_por_arquivo',
  'urgente',
  'urgencia_pct',
  'desconto_tipo',
  'desconto_pct',
  'desconto_valor',
  'valor_minimo',
  'dispensa_minimo',
  'total_manual',
] as const

/**
 * Os campos do cabeçalho (fora os de preço e a versão) que mudam entre o pedido aprovado e a proposta. A resposta
 * "mesmo serviço e par" pode ir para "Não" (serviço a mais em pedido de um serviço; revisão C1, item 1), nunca voltar.
 */
export function cabecalhoForaDoPreco(
  antes: Readonly<Record<string, unknown>>,
  depois: Readonly<Record<string, unknown>>,
): string[] {
  const livres = new Set<string>([...CAMPOS_DE_PRECO_DO_PEDIDO, 'atualizado_em'])
  const chaves = new Set([...Object.keys(antes), ...Object.keys(depois)])
  return [...chaves]
    .filter((k) => !livres.has(k) && JSON.stringify(antes[k] ?? null) !== JSON.stringify(depois[k] ?? null))
    .filter((k) => !(k === 'mesmo_servico_e_par' && depois[k] === false))
    .sort()
}

export const MSG_PARCELAS_PASSAM =
  'As parcelas combinadas passam do valor novo: corrija as parcelas no Financeiro do job.'

/**
 * M14: as parcelas combinadas do job (as vigentes, sem nota) depois do valor novo. As anteriores ficam; a última vira
 * valor novo − soma das anteriores (no banco, substituída, nunca editada). Precisa sobrar ao menos R$ 0,01. Sem
 * parcelas gravadas, nada a fazer. `trocada` nula = a última já tinha esse valor.
 */
export function parcelasDepoisDaMudanca({
  vigentes,
  valorNovo,
}: {
  vigentes: readonly Parcela[]
  valorNovo: Centavos
}): { ok: true; parcelas: Parcela[]; trocada: Parcela | null } | { ok: false; mensagem: string } {
  exigirValor(valorNovo, 'Valor novo')
  if (!vigentes.length) return { ok: true, parcelas: [], trocada: null }
  const ordem = [...vigentes].sort((a, b) => a.numero - b.numero)
  const ultima = ordem[ordem.length - 1]
  const anteriores = ordem.slice(0, -1)
  const valor = valorNovo - anteriores.reduce((s, p) => s + p.valor, 0)
  if (valor < 1) return { ok: false, mensagem: MSG_PARCELAS_PASSAM }
  if (valor === ultima.valor) return { ok: true, parcelas: ordem, trocada: null }
  const trocada = { ...ultima, valor }
  return { ok: true, parcelas: [...anteriores, trocada], trocada }
}

// ---------------------------------------------------------------------------
// Manter o valor (decisão provisória do gerente de 14/12 para a pergunta 1; revisão B5, item 4)

/** Só a coordenação fecha a mudança mantendo o valor de antes. */
export const PERFIS_QUE_MANTEM_O_VALOR: readonly Perfil[] = ['coordenacao']
export const MSG_PERFIL_MANTER_VALOR = 'Só a coordenação mantém o valor do job.'
export const MSG_MANTER_SEM_MOTIVO = 'Informe o motivo para manter o valor.'
export const MSG_MANTER_COM_PROPOSTA =
  'Esta mudança tem arquivo a mais aguardando o cliente: descarte o arquivo a mais antes de manter o valor.'
export const MSG_MANTER_SEM_IMPEDIMENTO = "Nada impede o valor novo: marque 'Cliente aprovou'."
export const TEXTO_DO_AVISO_VALOR_MANTIDO =
  'A coordenação fechou a mudança no pedido mantendo o valor do job (havia pagamento ou nota).'

/**
 * Retirada aguardando o cliente e, depois, nota, pagamento ou baixa sem nota: o valor novo é recusado (M13) e o job
 * ficaria sem saída (não libera com mudança aguardando). A coordenação fecha a mudança mantendo o valor de antes, com
 * motivo; nada financeiro muda (parcelas, notas e recebimentos ficam). Só sem arquivo a mais aguardando e só quando o
 * valor novo é mesmo recusado. O que fazer com a diferença continua a pergunta 1, resolvida por fora.
 */
export function manterValorPermitido({
  temProposta,
  motivo,
  ...dinheiro
}: {
  temProposta: boolean
  motivo: string | null
  valorDe: Centavos
  valorPara: Centavos
  notaEmVigor: boolean
  recebidoEmVigor: boolean
  pagoSemNota?: boolean
}): { ok: true } | { ok: false; mensagem: string } {
  if (!motivo?.trim()) return { ok: false, mensagem: MSG_MANTER_SEM_MOTIVO }
  if (temProposta) return { ok: false, mensagem: MSG_MANTER_COM_PROPOSTA }
  if (mudancaDeValorPermitida(dinheiro).ok) return { ok: false, mensagem: MSG_MANTER_SEM_IMPEDIMENTO }
  return { ok: true }
}

/**
 * O que o job vale a mais (ou a menos) que a conta do pedido por causa de um "Manter o valor" (revisão B5 (2), detalhe
 * 2): depois dele, o job fica com o valor de antes e o pedido soma menos. A mudança seguinte parte da conta do pedido e
 * soma essa diferença (`comValorMantido`), senão a diferença mantida some sem ninguém notar.
 *
 * A diferença é a do último valor combinado com o cliente contra a conta do pedido que o produziu: com mudança
 * aguardando, o valor que ela guardou (já com a diferença) contra a conta da proposta (ou do pedido, quando a mudança só
 * tem retirada); sem mudança aguardando, o valor do job contra a conta do pedido gravado. Sem nenhum "Manter o valor" no
 * job, é sempre zero (o valor sai da conta, como na aprovação). Trabalho sem cobrança: zero. Nulo = a conta que falta
 * não pôde ser feita (a tela não guarda nada sem ela).
 */
export function valorMantidoNoJob({
  temValorMantido,
  semCobranca,
  valorDoJob,
  mudanca,
  peloPedidoAtual,
  pelaProposta,
}: {
  /** Alguma mudança do job foi fechada com "Manter o valor" (`job_mudancas.valor_mantido_motivo`). */
  temValorMantido: boolean
  semCobranca: boolean
  /** O valor em vigor do job (a cópia congelada). */
  valorDoJob: Centavos
  /** A mudança que aguarda o cliente; nula sem ela. */
  mudanca: { valorPara: Centavos; temProposta: boolean } | null
  /** `valorNovoDoJob` do pedido gravado. */
  peloPedidoAtual: Centavos | null
  /** `valorNovoDoJob` da proposta guardada; nulo sem proposta. */
  pelaProposta: Centavos | null
}): Centavos | null {
  if (!temValorMantido || semCobranca) return 0
  const base = mudanca ? mudanca.valorPara : valorDoJob
  const conta = mudanca?.temProposta ? pelaProposta : peloPedidoAtual
  if (conta === null) return null
  exigirValor(base, 'Valor do job')
  exigirValor(conta, 'Valor do pedido')
  return base - conta
}

/** A conta do pedido mais a diferença mantida (`valorMantidoNoJob`); nunca abaixo de zero. */
export function comValorMantido(valor: Centavos, mantido: Centavos): Centavos {
  exigirValor(valor, 'Valor')
  if (!Number.isSafeInteger(mantido)) throw new RangeError(`Valor mantido inválido: ${mantido}`)
  return Math.max(0, valor + mantido)
}

/**
 * Revisão B3, item 5: a mudança que só tem o que foi tirado do job não se descarta (o que saiu já saiu; falta só o
 * cliente aprovar o valor). A tela não oferece "Descartar mudança" nesse caso; se chegar a pedir, esta é a frase.
 */
export const MSG_DESCARTAR_SO_RETIRADA =
  "Esta mudança só tem o que foi tirado do job: não há arquivo a mais para descartar. Marque 'Cliente aprovou' quando o cliente aprovar o novo valor."

// ---------------------------------------------------------------------------
// Situação da mudança (o que a janela do job e o orçamento mostram)

export type SituacaoDaMudancaNoBanco = 'aguardando' | 'aprovada' | 'descartada'

export interface MudancaParaSituacao {
  situacao: SituacaoDaMudancaNoBanco
  valorPara: Centavos
  /** A proposta guardada (arquivo, idioma ou serviço a mais); nula quando a mudança é só de retirada. */
  proposta: OrcamentoGravavel | null
  /** O que já saiu nesta mudança (`job_retiradas`). */
  retiradas: readonly { alvo: AlvoRetirada }[]
}

export interface SituacaoDaMudanca {
  aguardandoCliente: boolean
  valorDe: Centavos
  valorPara: Centavos
  /** valorPara − valorDe, em centavos (negativo quando cai). */
  diferenca: Centavos
  arquivosAMais: number
  arquivosAMenos: number
  /** Idiomas e serviços inteiros tirados. */
  outrosAMenos: number
}

/** A situação da mudança do job; sem mudança aguardando, nada aguarda e os valores são os do job. */
export function situacaoDaMudanca({
  copia,
  mudanca,
  pedidoAtual,
}: {
  /** O valor e a moeda da cópia congelada do job (o valor em vigor). */
  copia: { valor: Centavos; moeda: Moeda }
  mudanca: MudancaParaSituacao | null
  pedidoAtual: OrcamentoGravavel
}): SituacaoDaMudanca {
  moedaDoBanco(copia.moeda)
  exigirValor(copia.valor, 'Valor do job')
  const valorDe = copia.valor
  const nada: SituacaoDaMudanca = {
    aguardandoCliente: false,
    valorDe,
    valorPara: valorDe,
    diferenca: 0,
    arquivosAMais: 0,
    arquivosAMenos: 0,
    outrosAMenos: 0,
  }
  if (mudanca?.situacao !== 'aguardando') return nada
  exigirValor(mudanca.valorPara, 'Valor novo')
  const aguardando = mudanca.proposta !== null || mudanca.valorPara !== valorDe
  if (!aguardando) return nada
  const dif = mudanca.proposta ? diferencaDoPedido({ pedidoAtual, proposta: mudanca.proposta }) : null
  return {
    aguardandoCliente: true,
    valorDe,
    valorPara: mudanca.valorPara,
    diferenca: mudanca.valorPara - valorDe,
    arquivosAMais: dif?.ok ? dif.arquivosAMais : 0,
    arquivosAMenos: mudanca.retiradas.filter((r) => r.alvo === 'arquivo').length,
    outrosAMenos: mudanca.retiradas.filter((r) => r.alvo !== 'arquivo').length,
  }
}

/** "Aguardando o cliente aprovar o novo valor (de R$ X para R$ Y)"; nulo quando nada aguarda. */
export function textoDaSituacao(s: SituacaoDaMudanca, moeda: Moeda = 'BRL'): string | null {
  if (!s.aguardandoCliente) return null
  if (s.valorPara === s.valorDe) {
    return `Aguardando o cliente aprovar a mudança (o valor continua ${formatarDinheiro(s.valorDe, moeda)})`
  }
  return `Aguardando o cliente aprovar o novo valor (de ${formatarDinheiro(s.valorDe, moeda)} para ${formatarDinheiro(s.valorPara, moeda)})`
}

/**
 * "Descartar mudança" limpa a proposta. Sem retirada, a mudança fica descartada. Com retirada, o valor que aguarda o
 * cliente é recalculado pelo pedido atual (já sem as linhas tiradas e sem a proposta descartada): o valor guardado
 * com a proposta incluía os arquivos descartados. Se esse valor for igual ao do job, não há o que o cliente aprovar e
 * a mudança fica aprovada (como em M8); senão continua aguardando com o valor recalculado.
 */
export function situacaoDepoisDeDescartar({
  temRetirada,
  valorDe,
  valorDoPedidoAtual,
}: {
  temRetirada: boolean
  /** O valor em vigor do job. */
  valorDe: Centavos
  /** `valorNovoDoJob` do pedido atual (sem a proposta). */
  valorDoPedidoAtual: Centavos
}): { situacao: SituacaoDaMudancaNoBanco; valorPara: Centavos } {
  exigirValor(valorDe, 'Valor do job')
  exigirValor(valorDoPedidoAtual, 'Valor do pedido')
  if (!temRetirada) return { situacao: 'descartada', valorPara: valorDe }
  // Com retirada e o mesmo valor, não há o que o cliente aprovar: como a retirada que já nasce com o valor igual (M8),
  // a mudança fica aprovada (sem etapas novas), e a retirada não aparece no histórico como descartada.
  if (valorDoPedidoAtual === valorDe) return { situacao: 'aprovada', valorPara: valorDe }
  return { situacao: 'aguardando', valorPara: valorDoPedidoAtual }
}

// ---------------------------------------------------------------------------
// Avisos (sem dinheiro no texto: o valor vai no campo `valor` do aviso, nunca a executor)

export const TEXTO_DO_AVISO_VALOR_MUDOU = 'O cliente aprovou a mudança no pedido: o valor do job mudou.'
export const TEXTO_DO_AVISO_VALOR_MUDOU_COM_ETAPAS =
  'O cliente aprovou a mudança no pedido: o valor do job mudou e há etapas novas a alocar.'
export const TEXTO_DO_AVISO_ETAPAS_NOVAS = 'Arquivo a mais no job: etapas novas a alocar.'
export const TEXTO_DO_AVISO_SERVICO_RETIRADO = 'Serviço retirado do job.'

/**
 * O texto do aviso do "Cliente aprovou" (`job_valor_mudou`, a financeiro, coordenação e comercial) ou da retirada
 * (`servico_retirado`). Sem mudar o valor e sem etapas novas, não há aviso (nulo). Com etapas novas e o mesmo
 * valor, o aviso vai só à coordenação (quem chama escolhe os destinatários).
 */
export function textoDoAvisoDaMudanca(
  e: { tipo: 'aprovada'; mudouValor: boolean; etapasNovas: number } | { tipo: 'retirada' },
): string | null {
  if (e.tipo === 'retirada') return TEXTO_DO_AVISO_SERVICO_RETIRADO
  if (e.mudouValor) return e.etapasNovas > 0 ? TEXTO_DO_AVISO_VALOR_MUDOU_COM_ETAPAS : TEXTO_DO_AVISO_VALOR_MUDOU
  return e.etapasNovas > 0 ? TEXTO_DO_AVISO_ETAPAS_NOVAS : null
}
