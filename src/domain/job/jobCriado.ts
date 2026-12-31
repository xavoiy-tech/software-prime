/**
 * Janela "Job criado" (T-65, N-33): o que a coordenação ou o comercial confere logo depois de aprovar.
 * Fontes: docs/04 "Fluxo e botões"; protótipo `pastaAviso` l. 1603, `orgNovo` l. 1579, `pasta` l. 413, ações `paQ`,
 * `paCancel` e `paFim` l. 1764 a 1771. O banco (`confirmar_job_criado`, `desfazer_aprovacao`) confere de novo.
 */

import type { Perfil } from '../equipe'
import { gruposDasOpcoes, type ItemLigado } from '../orcamento/item'

export interface OrcamentoDoJobCriado {
  numero: number | null
  numeroLegado: string | null
  obs: string | null
  obsFaturamento: string | null
  comOpcoes: boolean
  opcoesPorServico?: boolean
  itens: ReadonlyArray<ItemLigado & { arquivos: ReadonlyArray<{ nome: string }> }>
}

/** O que a janela mostra; montado na hora da aprovação. */
export interface DadosDoJobCriado {
  numeroDoJob: number
  /** Nome da pasta para "Jobs em andamento". */
  pasta: string
  /** Nomes novos dos arquivos do cliente ("ORG_01_21465_nome.pdf"). */
  nomesOrg: string[]
  obs: string
  obsFaturamento: string
}

/** "21465_34395 - Cliente" (sem cliente: só "21465_34395"). */
export function nomeDaPasta(numeroDoJob: number, numeroDoOrcamento: number | string, cliente: string | null): string {
  const base = `${numeroDoJob}_${numeroDoOrcamento}`
  const nome = (cliente ?? '').trim()
  return nome ? `${base} - ${nome}` : base
}

/** "ORG_01_21465_nome.pdf": posição com dois dígitos, o número do job e o nome original. */
export function nomeOrg(numeroDoJob: number, posicao: number, nome: string): string {
  return `ORG_${String(posicao + 1).padStart(2, '0')}_${numeroDoJob}_${nome}`
}

/** Nomes dos arquivos do cliente destes serviços, sem repetir, na ordem deles. */
export function nomesDosArquivos(itens: ReadonlyArray<{ arquivos: ReadonlyArray<{ nome: string }> }>): string[] {
  const nomes: string[] = []
  for (const it of itens) for (const a of it.arquivos) if (a.nome && !nomes.includes(a.nome)) nomes.push(a.nome)
  return nomes
}

/** Os serviços do que foi aprovado: os da opção escolhida (posição da opção); sem opções, todos. */
function itensAprovados(
  o: Pick<OrcamentoDoJobCriado, 'comOpcoes' | 'opcoesPorServico' | 'itens'>,
  indiceDaOpcao: number | null,
): OrcamentoDoJobCriado['itens'] {
  const grupos = gruposDasOpcoes(o.itens, o.opcoesPorServico)
  if (!o.comOpcoes || grupos.length < 2 || indiceDaOpcao === null) return o.itens
  return (grupos[indiceDaOpcao] ?? []).map((n) => o.itens[n])
}

export function dadosDoJobCriado(
  numeroDoJob: number,
  o: OrcamentoDoJobCriado,
  cliente: string | null,
  indiceDaOpcao: number | null,
): DadosDoJobCriado {
  return {
    numeroDoJob,
    pasta: nomeDaPasta(numeroDoJob, o.numero ?? o.numeroLegado ?? '', cliente),
    nomesOrg: nomesDosArquivos(itensAprovados(o, indiceDaOpcao)).map((n, i) => nomeOrg(numeroDoJob, i, n)),
    obs: o.obs ?? '',
    obsFaturamento: o.obsFaturamento ?? '',
  }
}

export type Resposta = 'sim' | 'nao' | null

/** "Fechar" e "Alocar agora" só depois das duas respostas "Sim" (protótipo `paOk`). */
export function podeConfirmar(arquivosRenomeados: Resposta, pastaTransferida: Resposta): boolean {
  return arquivosRenomeados === 'sim' && pastaTransferida === 'sim'
}

/** Texto em branco vira nulo: o banco mantém o que já está gravado (T-63). */
export function observacaoParaEnviar(texto: string): string | null {
  const t = texto.trim()
  return t === '' ? null : t
}

/** Só a coordenação aloca (protótipo `ehDonaJobs`); o comercial só confere e fecha. */
export function podeAlocarAgora(perfil: Perfil | null): boolean {
  return perfil === 'coordenacao'
}
