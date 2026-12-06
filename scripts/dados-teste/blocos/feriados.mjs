// Bloco "feriados" (T-13): feriados extras de teste, gravados como a coordenação (o app).
// A chave de serviço não tem permissão nesta tabela; o login de teste da coordenação tem.

import { FERIADOS_TESTE, MARCADOR_FERIADO } from '../fixtures/feriados.mjs'
import { desativar, lancar, sincronizar } from '../sincronia.mjs'

export default {
  nome: 'feriados',
  depende: ['feriados_extras'],

  async semear(ctx) {
    const coord = await ctx.coord()
    const datas = FERIADOS_TESTE.map((f) => f.data)
    const { data, error } = await coord.from('feriados_extras').select('data, nome').in('data', datas)
    if (error) lancar(error, 'Ler feriados')
    const nomeDoDia = new Map(data.map((f) => [f.data, f.nome]))

    // A data é única: se o dia já tem um feriado cadastrado por você, ele fica como está.
    const linhas = []
    for (const f of FERIADOS_TESTE) {
      const existente = nomeDoDia.get(f.data)
      if (existente !== undefined && !existente.startsWith(MARCADOR_FERIADO)) {
        ctx.aviso(`o dia ${f.data} já tem o feriado "${existente}" (seu); mantido e sem o feriado de teste`)
        continue
      }
      linhas.push({ data: f.data, nome: f.nome, ativo: true })
    }
    await sincronizar(ctx, {
      cliente: coord,
      tabela: 'feriados_extras',
      chave: ['data'],
      filtro: { coluna: 'data', valores: datas },
      linhas,
    })
  },

  async limpar(ctx) {
    const coord = await ctx.coord()
    const { data, error } = await coord.from('feriados_extras').select('id, ativo').like('nome', `${MARCADOR_FERIADO}%`)
    if (error) lancar(error, 'Ler feriados')
    await desativar(ctx, { cliente: coord, tabela: 'feriados_extras', chave: ['id'], linhas: data })
  },
}
