// Sino e lista de avisos (T-62 / N-30; docs/05, docs/14 §7, protótipo `meusAvisos` l.625, `updBell` l.626,
// `quando` l.627 e `avisosForm` l.628). Regras puras: contar, ordenar, escrever a frase e o "há quanto tempo".
// Sem banco e sem tela. Quem entra aqui já veio de `meus_avisos`, que devolve só os avisos da própria pessoa
// e sem valor para quem tem perfil de executor.
//
// Valor em dinheiro: só os tipos "aprovado", "job_valor_mudou" (T-162 B5) e "custo_informado" (T-195) têm, e só chegam
// a quem não é executor. Por segurança a frase também ignora o valor quando `ocultarValor` é verdadeiro (executor).

import type { Perfil } from './equipe'
import { formatarDinheiro, type Moeda } from './formato'

export type TipoAviso =
  | 'disp'
  | 'prio'
  | 'pausa'
  | 'pronto'
  | 'faturar'
  | 'aprovado'
  | 'prazo_pedido'
  | 'prazo_resposta'
  | 'concluido'
  | 'nota'
  | 'job_cancelado'
  | 'servico_retirado'
  | 'job_valor_mudou'
  | 'conclusao_desfeita'
  | 'senha_redefinida'
  | 'email_login_alterado'
  | 'custo_informado'
  | 'cobranca_mudou'

export interface AvisoLista {
  id: string
  tipo: TipoAviso
  texto: string | null
  /**
   * Chaves de `dados` por tipo: `documentos`, `etapa`, `palavras`, `prox`, `precisaAlocar`, `parte`;
   * `fornecedor_nome` e `mudou` ("custo_informado"); `parcelas`, `vencimento` e `faturamento` ("cobranca_mudou").
   */
  dados: Record<string, unknown>
  valor: number | null
  moeda: Moeda | null
  criadoEm: string
  lidoEm: string | null
  jobId: string | null
  jobNumero: number | null
  clienteNome: string | null
  etapaCod: string | null
  criadoPorNome: string | null
}

export interface FraseAviso {
  /** Parte em destaque, no começo ("Job 1234 – Cliente"). Vazio quando o aviso não tem job. */
  titulo: string
  /** Resto da frase. */
  corpo: string
  /** Segunda linha de apoio (próximo passo, quem fez). Vazio quando não há. */
  apoio: string
  /** Tom do corpo: urgência ("prio"), atenção ("pausa") ou normal. */
  tom: 'normal' | 'urgente' | 'atencao'
  /** Quando verdadeiro, a tela mostra a etiqueta "alocar próximo". */
  precisaAlocar: boolean
}

/** Limite de avisos mostrados na lista (docs/14 §7: "a lista mostra só os 80 mais recentes"). */
export const LIMITE_AVISOS = 80

/** "Abrir job" no aviso: o executor nunca abre o job inteiro (T-124 R3); só vê o que há em "Meus serviços". */
export function podeAbrirJobDoAviso(perfil: Perfil | null | undefined): boolean {
  return perfil !== 'executor'
}

/** Quantos avisos ainda não foram lidos. */
export function contarNaoLidos(avisos: readonly { lidoEm: string | null }[]): number {
  return avisos.reduce((n, a) => (a.lidoEm ? n : n + 1), 0)
}

/** Texto do sino: vazio sem avisos novos; "99+" acima de 99. */
export function rotuloContador(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return ''
  return n > 99 ? '99+' : String(Math.floor(n))
}

/** Mais novo primeiro; empate pelo id, para a ordem não mudar sozinha. */
export function ordenarAvisos<T extends { criadoEm: string; id: string }>(avisos: readonly T[]): T[] {
  return [...avisos].sort((a, b) => {
    const d = Date.parse(b.criadoEm) - Date.parse(a.criadoEm)
    if (d !== 0 && !Number.isNaN(d)) return d
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
  })
}

/** Ids dos avisos ainda não lidos (o que "Marcar todos como lidos" envia). */
export function idsNaoLidos(avisos: readonly { id: string; lidoEm: string | null }[]): string[] {
  return avisos.filter((a) => !a.lidoEm).map((a) => a.id)
}

/**
 * Junta um aviso que chegou em tempo real à lista: troca o que já existe (mesmo id), ordena e corta no limite.
 * Não altera a lista recebida.
 */
export function mesclarAviso<T extends { criadoEm: string; id: string }>(
  lista: readonly T[],
  novo: T,
  limite: number = LIMITE_AVISOS,
): T[] {
  return ordenarAvisos([novo, ...lista.filter((a) => a.id !== novo.id)]).slice(0, limite)
}

/** Marca localmente como lidos os ids dados (ou todos, sem ids), sem alterar quem já tem data de leitura. */
export function marcarComoLidos<T extends { id: string; lidoEm: string | null }>(
  lista: readonly T[],
  agoraIso: string,
  ids?: readonly string[],
): T[] {
  const alvo = ids ? new Set(ids) : null
  return lista.map((a) => (!a.lidoEm && (!alvo || alvo.has(a.id)) ? { ...a, lidoEm: agoraIso } : a))
}

/** "agora", "há 5 min", "há 3 h" ou a data e a hora (protótipo `quando`). `agora` vem por parâmetro. */
export function haQuantoTempo(iso: string, agora: Date): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const min = Math.round((agora.getTime() - d.getTime()) / 60000)
  if (min < 1) return 'agora'
  if (min < 60) return `há ${min} min`
  const h = Math.round(min / 60)
  if (h < 24) return `há ${h} h`
  const data = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo' }).format(d)
  const hora = new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    hour: '2-digit',
    minute: '2-digit',
  }).format(d)
  return `${data} ${hora}`
}

/** "16/12/2026 às 14:30", no fuso de São Paulo; vazio se a data não abrir. */
function dataEHora(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const fuso = { timeZone: 'America/Sao_Paulo' } as const
  const data = new Intl.DateTimeFormat('pt-BR', fuso).format(d)
  const hora = new Intl.DateTimeFormat('pt-BR', { ...fuso, hour: '2-digit', minute: '2-digit' }).format(d)
  return `${data} às ${hora}`
}

function texto(v: unknown): string {
  return typeof v === 'string' ? v.trim() : ''
}

function lista(v: unknown): string[] {
  return Array.isArray(v) ? v.map((x) => texto(typeof x === 'number' ? String(x) : x)).filter(Boolean) : []
}

/** 12345 → "12.345" (agrupamento de milhar em português). */
function milhar(n: number): string {
  return new Intl.NumberFormat('pt-BR').format(n)
}

/** [30, 60, 90] → "30, 60 e 90". */
function enumerar(itens: readonly number[]): string {
  return itens.length < 2 ? itens.join('') : `${itens.slice(0, -1).join(', ')} e ${itens[itens.length - 1]}`
}

/** "as parcelas mudaram: agora 2 parcelas (30 e 60 dias)". `v` = os dias de cada parcela; vazio se não vierem. */
function fraseDasParcelas(v: unknown): { frase: string; quantas: number } {
  const dias = Array.isArray(v) && v.every((d): d is number => Number.isInteger(d) && d >= 0) ? v : []
  const quantas = dias.length
  if (quantas === 0) return { frase: '', quantas }
  const parcelas = `${quantas} ${quantas === 1 ? 'parcela' : 'parcelas'}`
  const prazo = `${enumerar(dias)} ${quantas === 1 && dias[0] === 1 ? 'dia' : 'dias'}`
  return { frase: `as parcelas mudaram: agora ${parcelas} (${prazo})`, quantas }
}

const VENCIMENTO_PASSOU: Readonly<Record<string, string>> = {
  nota: 'o vencimento passou a contar da nota',
  entrega: 'o vencimento passou a contar da entrega',
}

const FATURAMENTO_PASSOU: Readonly<Record<string, string>> = {
  mensal: 'passou para cliente mensal (entra na nota do mês)',
  nota: 'passou a ter nota individual',
}

/**
 * Escreve a frase do aviso (protótipo `avisosForm` l.628). Tipos com `texto` pronto usam esse texto; os demais
 * montam a frase com `dados`. `ocultarValor`: nunca mostra dinheiro (executor). `aguardandoDocumentoFinal`: o aviso
 * "pronto" de um job de orçamento prévio que ainda espera o documento final não diz que já pode ser entregue.
 */
export function frasePorAviso(
  a: AvisoLista,
  opcoes: { ocultarValor?: boolean; aguardandoDocumentoFinal?: boolean; liberado?: boolean } = {},
): FraseAviso {
  const job = a.jobNumero != null ? `Job ${a.jobNumero}` : ''
  const titulo = [job, a.clienteNome ?? ''].filter(Boolean).join(' – ')
  const por = a.criadoPorNome ?? ''
  const base = { precisaAlocar: false, tom: 'normal' as const }
  const dados = a.dados ?? {}
  // T-194: job sem número = a aprovação foi desfeita (docs/14 §7).
  const cancelada = a.jobId != null && a.jobNumero == null
  const comCancelamento = (f: FraseAviso): FraseAviso =>
    cancelada ? { ...f, corpo: `${f.corpo} (a aprovação foi cancelada depois)`, tom: 'atencao' } : f

  switch (a.tipo) {
    case 'aprovado': {
      // O aviso fica, sem valor; quem consta nele é quem aprovou, não quem cancelou, por isso sai sem o "por".
      if (cancelada) {
        return { ...base, titulo, corpo: 'teve a aprovação cancelada', apoio: '', tom: 'atencao' }
      }
      let valor = ''
      if (!opcoes.ocultarValor && a.valor != null && a.moeda && a.valor > 0) {
        valor = ` · ${formatarDinheiro(Math.round(a.valor * 100), a.moeda)}`
      }
      return { ...base, titulo, corpo: `foi aprovado${valor}`, apoio: por ? `por ${por}` : '' }
    }
    case 'pronto':
      // `aguardandoDocumentoFinal` vem do estado de agora do job: o aviso guarda só a foto do clique (T-84 R6).
      return {
        ...base,
        titulo,
        corpo: opcoes.liberado
          ? 'foi liberado ao cliente'
          : opcoes.aguardandoDocumentoFinal
            ? 'está marcado como disponível, mas aguarda o documento final'
            : 'está disponível para liberar ao cliente',
        apoio: por ? `avisado por ${por}` : '',
      }
    case 'disp': {
      // O mesmo documento de dois serviços ou etapas aparece uma vez só.
      const docs = [...new Set(lista(dados.documentos))]
      const etapa = a.etapaCod ?? texto(dados.etapa)
      // Parcial se escreve "PC1", sem "Doc." (T-80; T-78 R17-e).
      const parciais = docs.filter((d) => /^PC\d+$/.test(d))
      const arquivos = docs.filter((d) => !parciais.includes(d))
      const partes = [etapa, arquivos.length ? `Doc. ${arquivos.join(', ')}` : '', parciais.join(', ')]
        .filter(Boolean)
        .join(' · ')
      return { ...base, titulo, corpo: `${partes ? `${partes} ` : ''}disponível para você`, apoio: '' }
    }
    case 'prio':
      return { ...base, titulo, corpo: texto(a.texto), apoio: por, tom: 'urgente' }
    case 'pausa':
      return { ...base, titulo, corpo: texto(a.texto), apoio: por, tom: 'atencao' }
    case 'prazo_pedido':
      return {
        ...base,
        titulo,
        corpo: `pedido de alteração de prazo${a.texto ? `: ${texto(a.texto)}` : ''}`,
        apoio: por ? `pedido por ${por}` : '',
      }
    case 'prazo_resposta':
    case 'faturar':
    case 'nota':
    case 'job_cancelado':
    case 'servico_retirado':
      return { ...base, titulo, corpo: texto(a.texto), apoio: por }
    case 'job_valor_mudou': {
      // T-162 B5: o valor novo vem no campo `valor` (nunca para o executor, que nem recebe este aviso). Sem valor =
      // o valor não mudou (só etapas novas a alocar).
      const valor =
        !opcoes.ocultarValor && a.valor != null && a.moeda ? formatarDinheiro(Math.round(a.valor * 100), a.moeda) : ''
      return {
        ...base,
        titulo,
        corpo: [texto(a.texto), valor ? `Valor novo: ${valor}` : ''].filter(Boolean).join(' · '),
        apoio: por,
      }
    }
    case 'conclusao_desfeita': {
      // T-181 R8: sem dinheiro. `dados.parte` é o rótulo da parte; `dados.jobPronto`, o job estava disponível para liberar.
      const parte = texto(dados.parte)
      const cod = [a.etapaCod ?? texto(dados.etapa), parte ? `(${parte})` : ''].filter(Boolean).join(' ')
      return {
        ...base,
        titulo: `${por || 'Alguém'} desfez a conclusão${cod ? ` de ${cod}` : ''}`,
        corpo: titulo ? `· ${titulo}` : '',
        apoio: dados.jobPronto === true ? 'O job deixou de estar disponível para liberar.' : '',
        tom: 'atencao',
      }
    }
    case 'senha_redefinida': {
      // T-152 C1: a coordenação trocou a senha da pessoa. `dados` = `autor_nome` e `em` (nunca a senha).
      const autor = texto(dados.autor_nome) || por
      const quando = dataEHora(texto(dados.em) || a.criadoEm)
      return {
        ...base,
        titulo: '',
        corpo: `Sua senha foi trocada pela coordenação${autor ? ` (${autor})` : ''}${quando ? ` em ${quando}` : ''}.`,
        apoio: '',
        tom: 'atencao',
      }
    }
    case 'email_login_alterado': {
      // T-182: um admin mudou o e-mail de recuperação da senha. `dados` = `autor_nome`, `em` e `email_mascarado`
      // ("a***@gmail.com"; nunca o e-mail inteiro).
      const autor = texto(dados.autor_nome) || por
      const quando = dataEHora(texto(dados.em) || a.criadoEm)
      const email = texto(dados.email_mascarado)
      const para = email ? ` para ${email}` : ''
      const em = quando ? ` em ${quando}` : ''
      return {
        ...base,
        titulo: '',
        corpo: autor
          ? `${autor} mudou o e-mail de recuperação da sua senha${para}${em}.`
          : `O e-mail de recuperação da sua senha foi mudado${para}${em}.`,
        apoio: 'Se você não pediu, fale com a coordenação.',
        tom: 'atencao',
      }
    }
    case 'concluido': {
      const parte = texto(dados.parte)
      const cod = [a.etapaCod ?? '', parte ? `(${parte})` : ''].filter(Boolean).join(' ')
      const palavras =
        typeof dados.palavras === 'number' && dados.palavras > 0 ? ` · ${milhar(dados.palavras)} palavras` : ''
      return {
        ...base,
        titulo: `${por || 'Alguém'} concluiu${cod ? ` ${cod}` : ''}`,
        corpo: `${titulo ? `· ${titulo}` : ''}${palavras}`.trim(),
        apoio: texto(dados.prox),
        precisaAlocar: dados.precisaAlocar === true,
      }
    }
    case 'custo_informado': {
      // T-195: `dados` = `fornecedor_nome` e `mudou`; o dinheiro vem só em `valor`. Zero também é mostrado.
      const fornecedor = texto(dados.fornecedor_nome)
      const oQue = ['valor a pagar', fornecedor ? `a ${fornecedor}` : '', a.etapaCod ? `(${a.etapaCod})` : '']
        .filter(Boolean)
        .join(' ')
      const mudou = dados.mudou === true
      const valor =
        !cancelada && !opcoes.ocultarValor && a.valor != null && a.moeda
          ? formatarDinheiro(Math.round(a.valor * 100), a.moeda)
          : ''
      const semValor = `${oQue} ${mudou ? 'mudou' : 'informado'}`
      const comValor = mudou ? `${oQue} mudou para ${valor}` : `${oQue}: ${valor}`
      return comCancelamento({ ...base, titulo, corpo: valor ? comValor : semValor, apoio: por ? `por ${por}` : '' })
    }
    case 'cobranca_mudou': {
      // T-195: sem dinheiro. `dados` traz só a chave do que mudou: `parcelas` (dias), `vencimento`, `faturamento`.
      const parcelas = fraseDasParcelas(dados.parcelas)
      const mudancas = [
        parcelas.frase,
        VENCIMENTO_PASSOU[texto(dados.vencimento)],
        FATURAMENTO_PASSOU[texto(dados.faturamento)],
      ]
        .filter(Boolean)
        .join('; ')
      const corpo = mudancas || texto(a.texto) || 'a forma de pagamento do job mudou'
      // Com a aprovação cancelada não há o que conferir no job.
      const conferir = !cancelada && parcelas.quantas > 1 ? '. Confira os valores no Financeiro do job' : ''
      return comCancelamento({ ...base, titulo, corpo: `${corpo}${conferir}`, apoio: por ? `por ${por}` : '' })
    }
    default:
      // Tipo que esta versão da tela não conhece (o banco foi atualizado e a página ainda não foi recarregada).
      // O `satisfies` mantém o erro de compilação quando um tipo novo fica sem frase.
      a.tipo satisfies never
      return { ...base, titulo, corpo: texto(a.texto), apoio: por ? `por ${por}` : '' }
  }
}
