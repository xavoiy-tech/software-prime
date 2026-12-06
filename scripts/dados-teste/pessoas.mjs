// Pessoas de teste (equipe e externos): linha do banco, marcador e gravação com a chave de serviço.
// O marcador é `pessoas.id_legado = 'teste:<chave>'` e `origem = 'sistema'` (T-107, regra R5).

import { lancar, sincronizar } from './sincronia.mjs'

export const PREFIXO_MARCADOR = 'teste:'
export const marcador = (chave) => `${PREFIXO_MARCADOR}${chave}`

/** Pessoa que não é real: dos dados de teste (`teste:`, T-107) ou dos logins do teste de permissões (`rls:`, T-04). */
export const ehMarcadorDeTeste = (idLegado) => /^(teste|rls):/.test(idLegado ?? '')

/** Linha de `pessoas` a partir da fixture. `userId` só para quem tem login de teste. */
export function linhaPessoa(f, userId) {
  const p = f.pessoa ?? f
  return {
    id_legado: marcador(f.chave),
    origem: 'sistema',
    num: p.num,
    nome: p.nome,
    tipo: p.tipo ?? 'EXT',
    funcao: p.funcao ?? null,
    perfil: p.perfil ?? null,
    usuario: p.usuario ?? null,
    user_id: userId ?? null,
    email: p.email ?? null,
    telefone: p.telefone ?? null,
    ativo: p.ativo,
    pendente: p.pendente ?? false,
    nome_assinatura: p.nome_assinatura ?? null,
    obs: p.obs ?? null,
  }
}

/**
 * Grava as pessoas (criando os logins de teste de quem tem `usuario`) e devolve Map chave -> id.
 * Usa a chave de serviço: só ela grava `id_legado` e liga o login.
 */
export async function garantirPessoas(ctx, fixtures) {
  const logins = new Map()
  for (const f of fixtures) {
    const usuario = (f.pessoa ?? f).usuario
    if (usuario) logins.set(f.chave, await ctx.garantirLogin(usuario))
  }
  const linhas = fixtures.map((f) => linhaPessoa(f, logins.get(f.chave)))
  await sincronizar(ctx, {
    cliente: ctx.admin,
    tabela: 'pessoas',
    chave: ['id_legado'],
    filtro: { coluna: 'id_legado', valores: linhas.map((l) => l.id_legado) },
    linhas,
  })
  return idsDasPessoas(
    ctx,
    fixtures.map((f) => f.chave),
  )
}

/** Map chave -> id das pessoas de teste que já existem no banco. */
export async function idsDasPessoas(ctx, chaves) {
  const { data, error } = await ctx.admin
    .from('pessoas')
    .select('id, id_legado')
    .in(
      'id_legado',
      chaves.map((c) => marcador(c)),
    )
  if (error) lancar(error, 'Ler pessoas de teste')
  return new Map(data.map((p) => [p.id_legado.slice(PREFIXO_MARCADOR.length), p.id]))
}
