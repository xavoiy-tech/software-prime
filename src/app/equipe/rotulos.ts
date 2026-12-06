import type { Perfil } from '@/domain/equipe'

/** Nível de acesso como aparece na tela (docs/03). */
export const ROTULO_PERFIL: Record<Perfil, string> = {
  coordenacao: 'Coordenação',
  comercial: 'Comercial',
  financeiro: 'Financeiro',
  executor: 'Executor',
}

export const SEM_ACESSO = 'Sem acesso'

export const OPCOES_ACESSO = [
  { valor: '', rotulo: SEM_ACESSO },
  ...(Object.keys(ROTULO_PERFIL) as Perfil[]).map((p) => ({ valor: p, rotulo: ROTULO_PERFIL[p] })),
]
