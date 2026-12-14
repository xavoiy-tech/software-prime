// Bloco "configuracoes" (T-14): preenche só os campos VAZIOS da configuração da empresa, como a coordenação.
// Na limpeza, só esvazia o campo que ainda tem exatamente o valor de teste. O imposto padrão nunca é esvaziado: só o 6%
// que os dados de teste gravavam antes da T-168 passa a 18%, pela função do banco.

import { CONFIGURACAO_TESTE, IMPOSTO_TESTE } from '../fixtures/configuracoes.mjs'
import { igual, lancar } from '../sincronia.mjs'

async function lerConfiguracao(coord) {
  const { data, error } = await coord
    .from('configuracao_empresa')
    .select(`id, imposto_padrao_pct, ${Object.keys(CONFIGURACAO_TESTE).join(', ')}`)
    .eq('id', true)
    .maybeSingle()
  if (error) lancar(error, 'Ler a configuração da empresa')
  if (!data) throw new Error('A configuração da empresa não existe na homologação (linha única ausente).')
  return data
}

async function gravar(ctx, coord, mudanca) {
  if (Object.keys(mudanca).length === 0) return ctx.somar({ semMudanca: 1 })
  const { error } = await coord.from('configuracao_empresa').update(mudanca).eq('id', true)
  if (error) lancar(error, 'Gravar a configuração da empresa')
  ctx.somar({ atualizados: 1 })
}

/** O 6% antigo dos dados de teste vira 18% (T-168); qualquer outro valor fica. */
async function atualizarImposto(ctx, coord, atual) {
  if (!igual(atual.imposto_padrao_pct, IMPOSTO_TESTE.antigo)) return
  const { error } = await coord.rpc('salvar_imposto_padrao', {
    p_pct: IMPOSTO_TESTE.novo,
    p_pct_anterior: IMPOSTO_TESTE.antigo,
  })
  if (error) lancar(error, 'Atualizar o imposto padrão de teste')
  ctx.somar({ atualizados: 1 })
}

export default {
  nome: 'configuracoes',
  depende: ['configuracao_empresa'],

  async semear(ctx) {
    const coord = await ctx.coord()
    const atual = await lerConfiguracao(coord)
    const mudanca = {}
    for (const [campo, valor] of Object.entries(CONFIGURACAO_TESTE)) {
      if (atual[campo] === null || atual[campo] === undefined) mudanca[campo] = valor
    }
    await gravar(ctx, coord, mudanca)
    await atualizarImposto(ctx, coord, atual)
  },

  async limpar(ctx) {
    const coord = await ctx.coord()
    const atual = await lerConfiguracao(coord)
    const mudanca = {}
    for (const [campo, valor] of Object.entries(CONFIGURACAO_TESTE)) {
      if (atual[campo] !== null && igual(atual[campo], valor)) mudanca[campo] = null
    }
    await gravar(ctx, coord, mudanca)
  },
}
