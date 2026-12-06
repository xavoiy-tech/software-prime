// Toda escrita do teste de permissões passa por aqui (T-04, regra R4): não existe caminho de escrita sem `.rollback()`.
// O banco executa a operação (RLS, gatilhos e restrições valem) e desfaz no fim (`Prefer: tx=rollback`).
// Ninguém tem `delete` e `auditoria` é imutável: o que gravasse de verdade NÃO teria como ser limpo.
// Por isso, antes de qualquer escrita, o canário prova que a homologação realmente desfaz.

import { randomBytes } from 'node:crypto'

/** Operações de escrita. Cada uma já devolve a consulta com o desfazer aplicado. */
export const escrever = {
  insert: (cliente, tabela, linha, coluna) => cliente.from(tabela).insert(linha).select(coluna).rollback(),
  update: (cliente, tabela, patch, filtro, coluna) =>
    cliente.from(tabela).update(patch).match(filtro).select(coluna).rollback(),
  delete: (cliente, tabela, filtro, coluna) => cliente.from(tabela).delete().match(filtro).select(coluna).rollback(),
  rpc: (cliente, funcao, args) => cliente.rpc(funcao, args).rollback(),
}

/**
 * Canário: como a coordenação de teste, muda `pessoas.obs` da própria pessoa de teste COM desfazer e lê de novo.
 * Se o valor mudou, o desfazer NÃO funciona: a rodada inteira deve abortar as escritas.
 * O pior efeito, se a homologação não honrar o desfazer, é um texto de `obs` numa pessoa de teste.
 * @returns {Promise<{ ok: boolean, motivo?: string }>}
 */
export async function desfezDeVerdade(cliente, pessoaId) {
  const leitura = () => cliente.from('pessoas').select('obs').eq('id', pessoaId).maybeSingle()
  const antes = await leitura()
  if (antes.error || !antes.data) {
    return { ok: false, motivo: `o canário não conseguiu ler a pessoa de teste (${antes.error?.code ?? 'sem linha'})` }
  }
  const marca = `canario-${randomBytes(6).toString('hex')}`
  const gravacao = await escrever.update(cliente, 'pessoas', { obs: marca }, { id: pessoaId }, 'id')
  if (gravacao.error) return { ok: false, motivo: `o canário não conseguiu simular a escrita (${gravacao.error.code})` }
  if ((gravacao.data ?? []).length !== 1) return { ok: false, motivo: 'o canário não encontrou a pessoa para alterar' }

  const depois = await leitura()
  if (depois.error || !depois.data) return { ok: false, motivo: 'o canário não conseguiu reler a pessoa de teste' }
  if (depois.data.obs === marca) {
    // A escrita valeu de verdade. Não se tenta consertar aqui (não há escrita sem desfazer); `npm run rls:preparar`
    // devolve o texto de `obs` ao normal na próxima vez.
    return {
      ok: false,
      motivo:
        'a homologação NÃO desfez a escrita de teste (Prefer: tx=rollback ignorado). Nenhuma outra escrita será feita; ' +
        'o teste de permissão precisa de outro caminho (veja a spec T-04, passo 4).',
    }
  }
  return { ok: true }
}
