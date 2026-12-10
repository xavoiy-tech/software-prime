// Bloco "assinaturas" (T-14): cargo e modelo de Word dos consultores de teste, gravados como a coordenação.
// A tabela não tem coluna "ativo": na limpeza só esvazia o cargo que ainda é o de teste.
// T-121: também a chave Pix inventada de um consultor (consultores_pix); na limpeza só esvazia a que ainda é a de teste.

import { PESSOAS_EQUIPE } from '../fixtures/equipe.mjs'
import { idsDasPessoas } from '../pessoas.mjs'
import { igual, lancar, sincronizar } from '../sincronia.mjs'

const COM_ASSINATURA = PESSOAS_EQUIPE.filter((p) => p.assinatura)
const COM_PIX = PESSOAS_EQUIPE.filter((p) => p.pix)

export function linhasAssinaturas(ids) {
  return COM_ASSINATURA.map((p) => ({
    pessoa_id: ids.get(p.chave),
    cargo: p.assinatura.cargo,
    modelo_word: p.assinatura.modelo_word,
  }))
}

export function linhasPix(ids) {
  return COM_PIX.map((p) => ({
    pessoa_id: ids.get(p.chave),
    tipo_chave_pix: p.pix.tipo,
    chave_pix: p.pix.chave,
  }))
}

export default {
  nome: 'assinaturas',
  depende: ['assinaturas_consultores', 'consultores_pix'],

  async semear(ctx) {
    const ids = await idsDasPessoas(
      ctx,
      COM_ASSINATURA.map((p) => p.chave),
    )
    if (ids.size < COM_ASSINATURA.length) {
      throw new Error('A equipe de teste ainda não existe: rode o bloco "equipe" antes deste.')
    }
    const coord = await ctx.coord()
    await sincronizar(ctx, {
      cliente: coord,
      tabela: 'assinaturas_consultores',
      chave: ['pessoa_id'],
      filtro: { coluna: 'pessoa_id', valores: [...ids.values()] },
      linhas: linhasAssinaturas(ids),
      naoAtualizar: [],
    })
    await sincronizar(ctx, {
      cliente: coord,
      tabela: 'consultores_pix',
      chave: ['pessoa_id'],
      filtro: { coluna: 'pessoa_id', valores: [...ids.values()] },
      linhas: linhasPix(ids),
      naoAtualizar: [],
    })
  },

  async limpar(ctx) {
    const ids = await idsDasPessoas(
      ctx,
      COM_ASSINATURA.map((p) => p.chave),
    )
    if (ids.size === 0) return
    const coord = await ctx.coord()
    const { data, error } = await coord
      .from('assinaturas_consultores')
      .select('pessoa_id, cargo')
      .in('pessoa_id', [...ids.values()])
    if (error) lancar(error, 'Ler as assinaturas de teste')
    const cargoDe = new Map(COM_ASSINATURA.map((p) => [ids.get(p.chave), p.assinatura.cargo]))
    for (const linha of data) {
      if (linha.cargo !== null && igual(linha.cargo, cargoDe.get(linha.pessoa_id))) {
        const { error: erroUpdate } = await coord
          .from('assinaturas_consultores')
          .update({ cargo: null })
          .eq('pessoa_id', linha.pessoa_id)
        if (erroUpdate) lancar(erroUpdate, 'Esvaziar o cargo de teste')
        ctx.somar({ atualizados: 1 })
      } else {
        ctx.somar({ semMudanca: 1 })
      }
    }
    await limparPix(ctx, coord, ids)
  },
}

/** Esvazia (tipo e chave juntos) só a chave Pix que ainda é a inventada de teste; a que a coordenação digitou fica. */
async function limparPix(ctx, coord, ids) {
  const { data, error } = await coord
    .from('consultores_pix')
    .select('pessoa_id, chave_pix')
    .in('pessoa_id', [...ids.values()])
  if (error) lancar(error, 'Ler as chaves Pix de teste')
  const chaveDe = new Map(COM_PIX.map((p) => [ids.get(p.chave), p.pix.chave]))
  for (const linha of data) {
    if (linha.chave_pix !== null && igual(linha.chave_pix, chaveDe.get(linha.pessoa_id))) {
      const { error: erroUpdate } = await coord
        .from('consultores_pix')
        .update({ chave_pix: null, tipo_chave_pix: null })
        .eq('pessoa_id', linha.pessoa_id)
      if (erroUpdate) lancar(erroUpdate, 'Esvaziar a chave Pix de teste')
      ctx.somar({ atualizados: 1 })
    } else {
      ctx.somar({ semMudanca: 1 })
    }
  }
}
