/**
 * A mudança no pedido vista da janela e do resumo do job (T-162, parte C2): "Tirar do job" por serviço, idioma e
 * arquivo (com a classe de cada um), os botões que valem em cada situação ("Cliente aprovou", "Descartar mudança",
 * "Manter o valor") e o histórico (o que saiu, quem, quando e o motivo). Regras de `./mudanca` (parte A); o banco
 * confere tudo de novo (partes B3 a B5).
 */

import { dataDeInstante } from '../diasUteis'
import { type Centavos, type Moeda, moedaDoBanco } from '../dinheiro'
import type { Perfil } from '../equipe'
import { formatarData, formatarDinheiro } from '../formato'
import { itemDoDominio, type OrcamentoGravavel } from '../orcamento/gravacao'
import { type CatalogoIdiomas, nomeDoIdioma, rotuloDoServico } from '../orcamento/item'
import {
  type Alvo,
  type AlvoRetirada,
  type ClasseRetirada,
  classificarRetirada,
  type EstruturaDoJob,
  MSG_COORDENACAO_MANTEM_O_VALOR,
  MSG_RETIRADA,
  mudancaDeValorPermitida,
  type OQueSai,
  PERFIS_DA_RETIRADA_COMECADA,
  PERFIS_QUE_MANTEM_O_VALOR,
  perfilPodeMudar,
  type SituacaoDaMudancaNoBanco,
  textoDaSituacao,
} from './mudanca'

// ---------------------------------------------------------------------------
// O que se pode tirar (M5, M12)

/** A coordenação vê, no que já foi começado, que precisa do motivo. */
export const AVISO_COMECADO_COORDENACAO = 'Já começado: informe o motivo.'

export interface LinhaParaRetirar {
  alvo: Alvo
  rotulo: string
  classe: ClasseRetirada
  /** A frase ao lado da linha: o bloqueio, ou o aviso do começado; nula no livre. */
  frase: string | null
  /** A caixa de marcar fica ligada (livre; começado só para a coordenação). */
  podeMarcar: boolean
}

export interface ServicoParaRetirar extends LinhaParaRetirar {
  /** Só quando o serviço tem 2 ou mais idiomas (o idioma único sai com o serviço). */
  idiomas: LinhaParaRetirar[]
  /** Só quando o serviço tem 2 ou mais arquivos (o arquivo único sai com o serviço). */
  arquivos: LinhaParaRetirar[]
}

function linha({
  alvo,
  rotulo,
  pedido,
  estrutura,
  perfil,
}: {
  alvo: Alvo
  rotulo: string
  pedido: OrcamentoGravavel
  estrutura: EstruturaDoJob
  perfil: Perfil | null
}): LinhaParaRetirar {
  const c = classificarRetirada({ alvos: [alvo], pedido, estrutura })
  if (c.classe === 'bloqueada') return { alvo, rotulo, classe: c.classe, frase: c.motivo, podeMarcar: false }
  if (c.classe === 'livre') return { alvo, rotulo, classe: c.classe, frase: null, podeMarcar: perfilPodeMudar(perfil) }
  const coordenacao = perfil !== null && PERFIS_DA_RETIRADA_COMECADA.includes(perfil)
  return {
    alvo,
    rotulo,
    classe: c.classe,
    frase: coordenacao ? AVISO_COMECADO_COORDENACAO : MSG_RETIRADA.comercialComecado,
    podeMarcar: coordenacao,
  }
}

/**
 * Os serviços do job (os do pedido atual que estão no job, na ordem do pedido), cada um com os idiomas e os arquivos
 * que se podem tirar sozinhos e a classe de cada linha (`classificarRetirada`, alvo a alvo). Idioma único e arquivo
 * único não aparecem: tirá-los é tirar o serviço.
 */
export function opcoesDaRetirada({
  pedido,
  estrutura,
  catalogo,
  perfil,
}: {
  pedido: OrcamentoGravavel
  estrutura: EstruturaDoJob
  catalogo: CatalogoIdiomas
  perfil: Perfil | null
}): ServicoParaRetirar[] {
  const doJob = new Set(estrutura.itens.map((i) => i.id))
  const itens = pedido.itens.filter((i) => doJob.has(i.id))
  const base = { pedido, estrutura, perfil }
  return itens.map((item, n) => {
    const servico = rotuloDoServico(itemDoDominio(item))
    const origem = item.idiomaOrigem ? nomeDoIdioma(catalogo, item.idiomaOrigem) : '—'
    const destinos = item.destinos.filter((d) => d.idioma)
    const idiomas = destinos.map((d) => `${origem} → ${nomeDoIdioma(catalogo, d.idioma as string)}`).join(', ')
    const titulo = `${itens.length > 1 ? `${n + 1}. ` : ''}${servico}${idiomas ? ` · ${idiomas}` : ''}`
    return {
      ...linha({ ...base, alvo: { alvo: 'item', id: item.id }, rotulo: titulo }),
      idiomas:
        item.destinos.length > 1
          ? item.destinos.map((d) =>
              linha({
                ...base,
                alvo: { alvo: 'destino', id: d.id },
                rotulo: d.idioma ? `${origem} → ${nomeDoIdioma(catalogo, d.idioma)}` : '—',
              }),
            )
          : [],
      arquivos:
        item.arquivos.length > 1
          ? item.arquivos.map((a) => linha({ ...base, alvo: { alvo: 'arquivo', id: a.id }, rotulo: a.nome || '—' }))
          : [],
    }
  })
}

const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`

/** "Sai do job: 1 serviço, 2 arquivos" (o que sai de fato, com a versão dupla e os "+ idioma" juntos). */
export function textoDoQueSai(sai: OQueSai): string {
  const partes = [
    sai.itens.length ? plural(sai.itens.length, 'serviço', 'serviços') : null,
    sai.destinos.length ? plural(sai.destinos.length, 'idioma', 'idiomas') : null,
    sai.arquivos.length ? plural(sai.arquivos.length, 'arquivo', 'arquivos') : null,
  ].filter((x): x is string => x !== null)
  return partes.length ? `Sai do job: ${partes.join(', ')}` : ''
}

/** O aviso depois de tirar: com o valor igual, a mudança já fechou (M8); senão aguarda o cliente. */
export function textoDepoisDeTirar(
  r: { situacao: SituacaoDaMudancaNoBanco; valorPara: Centavos },
  valorDoJob: Centavos,
  moeda: Moeda = 'BRL',
): string {
  moedaDoBanco(moeda)
  if (r.situacao === 'aprovada' || r.valorPara === valorDoJob) {
    return `Tirado do job: o valor do job continua ${formatarDinheiro(valorDoJob, moeda)}`
  }
  return `Tirado do job: aguardando o cliente aprovar o novo valor (de ${formatarDinheiro(valorDoJob, moeda)} para ${formatarDinheiro(r.valorPara, moeda)})`
}

// ---------------------------------------------------------------------------
// A situação e os botões do bloco da mudança

/**
 * "Aguardando o cliente aprovar o novo valor (de R$ X para R$ Y)" a partir só do valor do job e da mudança guardada
 * (o resumo do job não lê o pedido inteiro). Nulo sem mudança aguardando (`textoDaSituacao`).
 */
export function textoDaMudancaAguardando({
  valorDoJob,
  mudanca,
  moeda = 'BRL',
}: {
  valorDoJob: Centavos
  mudanca: { valorPara: Centavos; temProposta: boolean } | null
  moeda?: Moeda
}): string | null {
  if (!mudanca || (!mudanca.temProposta && mudanca.valorPara === valorDoJob)) return null
  return textoDaSituacao(
    {
      aguardandoCliente: true,
      valorDe: valorDoJob,
      valorPara: mudanca.valorPara,
      diferenca: mudanca.valorPara - valorDoJob,
      arquivosAMais: 0,
      arquivosAMenos: 0,
      outrosAMenos: 0,
    },
    moeda,
  )
}

export interface AcoesDaMudanca {
  tirar: boolean
  clienteAprovou: boolean
  /** Só com arquivo, idioma ou serviço a mais guardado (a retirada não se descarta; revisão B3, item 5). */
  descartar: boolean
  /** Coordenação, mudança só de retirada e o valor novo recusado por nota, pagamento ou baixa sem nota. */
  manterValor: boolean
  /** Por que o valor novo não pode valer agora (M13); nula quando pode. Mostrada no bloco. */
  recusaDoValor: string | null
  /** Retirada parada e quem vê não é a coordenação: quem destrava (revisão C2, item 2). */
  orientacao: string | null
}

/**
 * O que o bloco oferece. `podeMudar`: perfil da mudança e job ativo (`podeMudarOPedido`). `financeiro`: os fatos do
 * job (`estrutura_do_job_para_mudanca`), nulos enquanto não lidos (aí nada de "Manter o valor").
 */
export function acoesDaMudanca({
  perfil,
  podeMudar,
  mudanca,
  valorDoJob,
  financeiro,
}: {
  perfil: Perfil | null
  podeMudar: boolean
  /** A mudança aguardando o cliente; nula sem ela. */
  mudanca: { temProposta: boolean; valorPara: Centavos } | null
  valorDoJob: Centavos
  financeiro: { notaEmVigor: boolean; recebidoEmVigor: boolean; pagoSemNota: boolean } | null
}): AcoesDaMudanca {
  const permitida =
    mudanca && financeiro
      ? mudancaDeValorPermitida({ valorDe: valorDoJob, valorPara: mudanca.valorPara, ...financeiro })
      : null
  const recusaDoValor = permitida && !permitida.ok ? permitida.mensagem : null
  const aguardando = podeMudar && mudanca !== null
  const retiradaParada = aguardando && !mudanca.temProposta && recusaDoValor !== null
  const coordenacao = perfil !== null && PERFIS_QUE_MANTEM_O_VALOR.includes(perfil)
  return {
    tirar: podeMudar,
    clienteAprovou: aguardando,
    descartar: aguardando && mudanca.temProposta,
    manterValor: retiradaParada && coordenacao,
    recusaDoValor,
    orientacao: retiradaParada && !coordenacao ? MSG_COORDENACAO_MANTEM_O_VALOR : null,
  }
}

// ---------------------------------------------------------------------------
// Histórico (job_mudancas e job_retiradas)

export interface RetiradaNoHistorico {
  alvo: AlvoRetirada
  descricao: string
  motivo: string | null
  feitaPor: string | null
  feitaEm: string
}

export interface MudancaNoHistorico {
  situacao: SituacaoDaMudancaNoBanco
  valorDe: Centavos
  valorPara: Centavos
  etapasCriadas: number
  valorMantidoMotivo: string | null
  aprovadaPor: string | null
  aprovadaEm: string | null
  descartadaPor: string | null
  descartadaEm: string | null
  motivoDescarte: string | null
  retiradas: readonly RetiradaNoHistorico[]
}

export interface LinhaDoHistorico {
  /** Instante, para ordenar. */
  em: string
  texto: string
}

/**
 * O histórico das mudanças do job, do mais antigo para o mais novo: cada coisa tirada (quem, quando, o motivo) e o
 * fechamento de cada mudança ("Cliente aprovou" com os valores, valor mantido com o motivo, descartada). A mudança que
 * fechou sozinha (retirada que não mudou o valor, M8) aparece só com o valor que continua.
 */
export function linhasDoHistorico(
  mudancas: readonly MudancaNoHistorico[],
  nomeDe: (pessoaId: string | null) => string,
  moeda: Moeda = 'BRL',
): LinhaDoHistorico[] {
  moedaDoBanco(moeda)
  const dia = (instante: string) => formatarData(dataDeInstante(instante))
  const reais = (v: Centavos) => formatarDinheiro(v, moeda)
  const quem = (id: string | null) => {
    const nome = nomeDe(id)
    return nome ? ` · ${nome}` : ''
  }
  const linhas: LinhaDoHistorico[] = []
  for (const m of mudancas) {
    for (const r of m.retiradas) {
      linhas.push({
        em: r.feitaEm,
        texto: `${dia(r.feitaEm)}${quem(r.feitaPor)} · Tirado do job: ${r.descricao}${r.motivo ? ` · Motivo: ${r.motivo}` : ''}`,
      })
    }
    if (m.situacao === 'aprovada' && m.aprovadaEm) {
      const etapas = m.etapasCriadas > 0 ? ` · ${plural(m.etapasCriadas, 'etapa nova', 'etapas novas')}` : ''
      let texto: string
      if (m.valorMantidoMotivo) {
        texto = `Valor mantido em ${reais(m.valorPara)} · Motivo: ${m.valorMantidoMotivo}`
      } else if (m.valorPara !== m.valorDe) {
        texto = `Cliente aprovou: de ${reais(m.valorDe)} para ${reais(m.valorPara)}${etapas}`
      } else {
        texto = `Mudança aplicada: o valor do job continua ${reais(m.valorPara)}${etapas}`
      }
      linhas.push({ em: m.aprovadaEm, texto: `${dia(m.aprovadaEm)}${quem(m.aprovadaPor)} · ${texto}` })
    }
    if (m.situacao === 'descartada' && m.descartadaEm) {
      linhas.push({
        em: m.descartadaEm,
        texto: `${dia(m.descartadaEm)}${quem(m.descartadaPor)} · Mudança descartada${m.motivoDescarte ? ` · ${m.motivoDescarte}` : ''}`,
      })
    }
  }
  return linhas.sort((a, b) => a.em.localeCompare(b.em))
}
