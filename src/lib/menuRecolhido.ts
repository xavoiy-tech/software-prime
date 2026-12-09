// Preferência "barra lateral recolhida", por pessoa, neste navegador (T-134). Mesmo padrão do tema Dia/Noite:
// não vai para o banco. A regra de leitura está em `src/domain/menuLateral.ts`.

import { chaveMenuRecolhido, lerMenuRecolhido, valorMenuRecolhido } from '@/domain/menuLateral'

export function menuEstaRecolhido(pessoaId: string): boolean {
  try {
    return lerMenuRecolhido(localStorage.getItem(chaveMenuRecolhido(pessoaId)))
  } catch {
    return false
  }
}

export function guardarMenuRecolhido(pessoaId: string, recolhido: boolean): void {
  try {
    localStorage.setItem(chaveMenuRecolhido(pessoaId), valorMenuRecolhido(recolhido))
  } catch {
    // navegador sem armazenamento: vale só nesta aba
  }
}
