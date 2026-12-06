// Bloco "equipe" (T-16): equipe interna de teste, com capacidades e os 4 logins de teste (um por perfil).
// Grava com a chave de serviço (só ela grava `id_legado` e liga o login). Na limpeza desativa, nunca apaga.

import { PESSOAS_EQUIPE } from '../fixtures/equipe.mjs'
import { garantirPessoas, PREFIXO_MARCADOR } from '../pessoas.mjs'
import { desativar, lancar, sincronizar } from '../sincronia.mjs'
import { uuidV5 } from '../uuid.mjs'

/** Linhas de pessoa_capacidades da equipe (ids fixos a partir da chave). */
export function linhasCapacidades(ids) {
  return PESSOAS_EQUIPE.flatMap((f) =>
    f.capacidades.map((c) => ({
      id: uuidV5(`cap:${f.chave}:${c.etapa_cod}`),
      pessoa_id: ids.get(f.chave),
      etapa_cod: c.etapa_cod,
      prioridade: c.prioridade,
      par_raro: c.par_raro,
      ativo: true,
    })),
  )
}

export default {
  nome: 'equipe',
  depende: ['pessoas', 'funcoes', 'tipos_etapa', 'pessoa_capacidades'],
  // A equipe tem o login da coordenação de teste, que os outros blocos usam: sai por último na limpeza.
  limpaPorUltimo: true,

  async semear(ctx) {
    const ids = await garantirPessoas(ctx, PESSOAS_EQUIPE)
    await sincronizar(ctx, {
      cliente: ctx.admin,
      tabela: 'pessoa_capacidades',
      chave: ['pessoa_id', 'etapa_cod'],
      filtro: { coluna: 'pessoa_id', valores: [...ids.values()] },
      linhas: linhasCapacidades(ids),
    })
  },

  async limpar(ctx) {
    const { data: pessoas, error } = await ctx.admin
      .from('pessoas')
      .select('id, ativo, user_id')
      .eq('tipo', 'INT')
      .like('id_legado', `${PREFIXO_MARCADOR}%`)
    if (error) lancar(error, 'Ler a equipe de teste')

    const { data: caps, error: erroCaps } = await ctx.admin
      .from('pessoa_capacidades')
      .select('id, ativo')
      .in(
        'pessoa_id',
        pessoas.map((p) => p.id),
      )
    if (erroCaps) lancar(erroCaps, 'Ler as capacidades de teste')

    await desativar(ctx, { cliente: ctx.admin, tabela: 'pessoa_capacidades', chave: ['id'], linhas: caps })
    await desativar(ctx, { cliente: ctx.admin, tabela: 'pessoas', chave: ['id'], linhas: pessoas })
    for (const p of pessoas) if (p.user_id) await ctx.bloquearLogin(p.user_id)
  },
}
