// Estrutura do menu da barra lateral (T-134). Funções puras, sem React: a lista de telas por perfil continua
// vindo de `abasDoPerfil` (T-101); aqui só se organiza em grupos e subitens e se lê a preferência de recolher.
// Esconder item não é permissão: a permissão é a RLS.

import type { Perfil } from './equipe'
import { type Aba, abasDoPerfil } from './menu'

/** Item do menu. Com `filhos`, vira um botão que abre e fecha a lista de subitens (sem rota própria). */
export interface ItemDeMenu {
  rota: string
  nome: string
  filhos?: ItemDeMenu[]
}

/** Grupo de itens. O título só é mostrado quando existe mais de um grupo (`titulosDosGrupos`). */
export interface GrupoDeMenu {
  titulo?: string
  itens: ItemDeMenu[]
}

/** Menu do perfil: hoje um único grupo, sem título, com as abas de `abasDoPerfil` na mesma ordem. */
export function menuLateral(perfil: Perfil | null | undefined, abas: Aba[] = abasDoPerfil(perfil)): GrupoDeMenu[] {
  if (abas.length === 0) return []
  return [{ itens: abas.map((a) => ({ rota: a.rota, nome: a.nome })) }]
}

/** Só um grupo: título nenhum. Com mais de um, cada grupo mantém o seu título. */
export function titulosDosGrupos(grupos: GrupoDeMenu[]): GrupoDeMenu[] {
  if (grupos.length > 1) return grupos
  return grupos.map(({ itens }) => ({ itens }))
}

/** Item com subitens. */
export function temFilhos(item: ItemDeMenu): boolean {
  return (item.filhos?.length ?? 0) > 0
}

/** Todas as rotas navegáveis, na ordem em que aparecem (itens com filhos não contam, só os filhos). */
export function rotasDoMenu(grupos: GrupoDeMenu[]): string[] {
  const rotas: string[] = []
  const visitar = (itens: ItemDeMenu[]) => {
    for (const i of itens) {
      if (temFilhos(i)) visitar(i.filhos ?? [])
      else rotas.push(i.rota)
    }
  }
  for (const g of grupos) visitar(g.itens)
  return rotas
}

export const CHAVE_MENU_RECOLHIDO = 'prime_menu_recolhido'

/** Chave da preferência por pessoa (no mesmo aparelho, quem entra depois vê a própria escolha). */
export function chaveMenuRecolhido(pessoaId: string): string {
  return `${CHAVE_MENU_RECOLHIDO}:${pessoaId}`
}

/** Valor guardado no navegador para recolhido: só `'1'` recolhe; ausente ou estranho começa expandida. */
export function lerMenuRecolhido(valor: string | null | undefined): boolean {
  return valor === '1'
}

export function valorMenuRecolhido(recolhido: boolean): '1' | '0' {
  return recolhido ? '1' : '0'
}

/** Iniciais para o círculo do nome na barra recolhida (até duas letras). */
export function iniciaisDoNome(nome: string | null | undefined): string {
  const partes = (nome ?? '').trim().split(/\s+/).filter(Boolean)
  if (partes.length === 0) return ''
  const primeira = partes[0]?.[0] ?? ''
  const ultima = partes.length > 1 ? (partes[partes.length - 1]?.[0] ?? '') : ''
  return (primeira + ultima).toLocaleUpperCase('pt-BR')
}
