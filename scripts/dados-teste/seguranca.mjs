// Segunda trava (T-107): depois de conectar e antes de gravar, olha se o banco alvo parece ter dado real.
// A primeira trava (trava.mjs) olha só o endereço e as chaves; esta olha o conteúdo.

import { tabelaAusente } from './sincronia.mjs'

/** Tabelas com a coluna `origem` (rastro de importação). Tabela que ainda não existe é ignorada. */
export const TABELAS_COM_ORIGEM = ['pessoas', 'clientes', 'orcamentos', 'jobs']
export const ORIGENS_REAIS = ['prototipo', 'planilha']

/** @returns {Promise<{ ok: true } | { ok: false, motivo: string }>} */
export async function verificarSemDadoReal(admin) {
  for (const tabela of TABELAS_COM_ORIGEM) {
    const { count, error } = await admin
      .from(tabela)
      .select('id', { count: 'exact', head: true })
      .in('origem', ORIGENS_REAIS)
    if (error) {
      if (tabelaAusente(error) || error.code === '42703') continue // tabela (ou coluna) ainda não existe
      return { ok: false, motivo: `Não consegui conferir a tabela ${tabela} (${error.message}); por segurança, parei.` }
    }
    if ((count ?? 0) > 0) {
      return {
        ok: false,
        motivo: `A base parece ter dado real: ${count} registro(s) de ${tabela} vieram do protótipo ou das planilhas. Parei sem gravar nada.`,
      }
    }
  }
  return { ok: true }
}
