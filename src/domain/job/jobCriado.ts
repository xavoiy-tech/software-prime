/**
 * Janela "Job criado" (T-65, N-33): o que a coordenação ou o comercial confere logo depois de aprovar.
 * Fontes: docs/04 "Fluxo e botões"; protótipo `pastaAviso` l. 1603, `orgNovo` l. 1579, `pasta` l. 413, ações `paQ`,
 * `paCancel` e `paFim` l. 1764 a 1771. O banco (`confirmar_job_criado`, `desfazer_aprovacao`) confere de novo.
 */

import type { Perfil } from '../equipe'
import { opcoesAtivas } from '../orcamento/item'
import { PERFIS_DA_APROVACAO } from './aprovacao'

export interface OrcamentoDoJobCriado {
  numero: number | null
  numeroLegado: string | null
  obs: string | null
  obsFaturamento: string | null
  comOpcoes: boolean
  itens: ReadonlyArray<{ arquivos: ReadonlyArray<{ nome: string }> }>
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

/** Nomes dos arquivos do cliente do que foi aprovado (só a opção escolhida), sem repetir, na ordem dos itens. */
export function nomesDosArquivos(
  o: Pick<OrcamentoDoJobCriado, 'comOpcoes' | 'itens'>,
  indiceDaOpcao: number | null,
): string[] {
  const escolhida = opcoesAtivas(o.comOpcoes, o.itens) && indiceDaOpcao !== null
  const itens = escolhida ? o.itens.filter((_, i) => i === indiceDaOpcao) : o.itens
  const nomes: string[] = []
  for (const it of itens) for (const a of it.arquivos) if (a.nome && !nomes.includes(a.nome)) nomes.push(a.nome)
  return nomes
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
    nomesOrg: nomesDosArquivos(o, indiceDaOpcao).map((n, i) => nomeOrg(numeroDoJob, i, n)),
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

export function podeUsarAJanelaJobCriado(perfil: Perfil | null): boolean {
  return perfil !== null && PERFIS_DA_APROVACAO.confirmar_job_criado.includes(perfil)
}

/** Só a coordenação aloca (protótipo `ehDonaJobs`); o comercial só confere e fecha. */
export function podeAlocarAgora(perfil: Perfil | null): boolean {
  return perfil === 'coordenacao'
}
