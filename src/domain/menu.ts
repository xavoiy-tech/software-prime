// Menu e página inicial por perfil (T-101). Regras: docs/03 (quem vê o quê), docs/09 (cada perfil vê só o que
// interessa); protótipo `tabOk` e `view` (ordem e nomes das abas). Funções puras, sem React nem Supabase.
// Esconder aba não é permissão: a permissão é a RLS.

import { PERFIS_DO_ARQUIVO } from './arquivo'
import { PERFIS_DO_CALENDARIO } from './calendario'
import type { Perfil } from './equipe'
import { PERFIS_DA_EXPORTACAO } from './exportacao'
import { TITULO_MEUS_SERVICOS, temMeusServicos } from './job/meusServicos'

export interface Aba {
  rota: string
  nome: string
}

const ESCRITORIO: readonly Perfil[] = ['coordenacao', 'comercial', 'financeiro']

/** A aba Financeiro é só da coordenação e do financeiro (T-87 R5; o comercial vê pagamentos na janela do job). */
const PERFIS_DO_FINANCEIRO: readonly Perfil[] = ['coordenacao', 'financeiro']

export function podeVerFinanceiro(perfil: Perfil | null | undefined): boolean {
  return !!perfil && PERFIS_DO_FINANCEIRO.includes(perfil)
}

const ABAS: ReadonlyArray<Aba & { perfis: readonly Perfil[] }> = [
  { rota: '/', nome: 'Visão Geral', perfis: ESCRITORIO },
  { rota: '/orcamentos', nome: 'Orçamentos', perfis: ESCRITORIO },
  { rota: '/jobs', nome: 'Jobs', perfis: ESCRITORIO },
  { rota: '/calendario', nome: 'Calendário', perfis: PERFIS_DO_CALENDARIO },
  { rota: '/executores', nome: 'Executores Internos', perfis: ['coordenacao', 'executor'] },
  { rota: '/externos', nome: 'Executores Externos', perfis: ['coordenacao', 'financeiro'] },
  { rota: '/financeiro', nome: 'Financeiro', perfis: PERFIS_DO_FINANCEIRO },
  { rota: '/arquivo', nome: 'Arquivo', perfis: PERFIS_DO_ARQUIVO },
  { rota: '/clientes', nome: 'Clientes', perfis: ESCRITORIO },
  { rota: '/exportar', nome: 'Exportar dados', perfis: PERFIS_DA_EXPORTACAO },
  { rota: '/configuracoes', nome: 'Configurações', perfis: ['coordenacao'] },
]

/** Abas do perfil, na ordem do menu. Sem perfil, nenhuma. */
export function abasDoPerfil(perfil: Perfil | null | undefined): Aba[] {
  if (!perfil) return []
  // Para quem tem "Meus serviços", a aba de executores leva esse nome (T-79).
  const meus = temMeusServicos({ perfil })
  return ABAS.filter((a) => a.perfis.includes(perfil)).map(({ rota, nome }) => ({
    rota,
    nome: meus && rota === '/executores' ? TITULO_MEUS_SERVICOS : nome,
  }))
}

/** Onde o perfil entra no sistema: Visão Geral, ou "Meus serviços" para o executor. */
export function paginaInicial(perfil: Perfil): '/' | '/executores' {
  return temMeusServicos({ perfil }) ? '/executores' : '/'
}
