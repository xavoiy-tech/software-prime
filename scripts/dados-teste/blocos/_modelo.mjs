// MODELO de bloco de dados de teste. Copie este arquivo para blocos/<nome>.mjs, ajuste e acrescente
// UMA linha em blocos/index.mjs. Não mexa no núcleo (sincronia.mjs, contexto.mjs, dados-teste.mjs).
//
// Regras para quem escreve um bloco:
//  1. Dados 100% inventados, em fixtures/<nome>.mjs: nomes "… Exemplo", CNPJ/CPF só com zeros, e-mail em
//     @exemplo.invalid, telefone (00) 00000-0000, dados bancários óbvios (banco 000). Nunca CNPJ conhecido.
//  2. Marcador de teste: pessoas pelo id_legado `teste:<chave>`; feriados pelo nome "[TESTE] ..."; tabelas
//     filhas seguem o pai (pessoa_id, cliente_id) e usam id fixo: uuidV5('<tabela>:<chave>').
//  3. Qual cliente usar:
//       ctx.coord()  -> login de teste da coordenação, com as permissões do app. PREFERIR este
//                       (clientes, orçamentos, jobs: use as funções oficiais, como salvar_cliente, nunca
//                       insert direto, para o estado ser sempre legítimo).
//       ctx.admin    -> chave de serviço, só para o que precisa dela (id_legado, logins). Não apaga.
//  4. Nunca apagar: limpar = desativar (ativo = false) só o que tem marcador de teste. Semear de novo reativa.
//  5. Idempotente: use `sincronizar` (grava só o que mudou). Rodar duas vezes não pode criar nada novo.
//  6. `depende`: tabelas que o bloco usa. Se alguma não existir na homologação, o bloco é pulado com aviso.
//  7. Cubra os casos de borda da tabela (valor zero, moeda USD, desativado, pendente, stand by...).

import { desativar, lancar, sincronizar } from '../sincronia.mjs'
import { uuidV5 } from '../uuid.mjs'

// No bloco de verdade isto vem de fixtures/<nome>.mjs (import { ... } from '../fixtures/<nome>.mjs').
const FIXTURE_DE_EXEMPLO = [{ chave: 'item-01', nome: '[TESTE] Item de exemplo' }]

export default {
  nome: 'modelo',
  depende: ['tabela_do_bloco'],
  // limpaPorUltimo: true,  // só para blocos que a limpeza dos outros ainda usa (ex.: logins de teste)

  async semear(ctx) {
    const coord = await ctx.coord()
    const linhas = FIXTURE_DE_EXEMPLO.map((f) => ({
      id: uuidV5(`tabela_do_bloco:${f.chave}`),
      nome: f.nome,
      ativo: true,
    }))
    await sincronizar(ctx, {
      cliente: coord,
      tabela: 'tabela_do_bloco',
      chave: ['id'],
      filtro: { coluna: 'id', valores: linhas.map((l) => l.id) },
      linhas,
    })
  },

  async limpar(ctx) {
    const coord = await ctx.coord()
    const { data, error } = await coord.from('tabela_do_bloco').select('id, ativo').like('nome', '[TESTE] %')
    if (error) lancar(error, 'Ler tabela_do_bloco')
    await desativar(ctx, { cliente: coord, tabela: 'tabela_do_bloco', chave: ['id'], linhas: data })
  },
}
