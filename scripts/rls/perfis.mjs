// Os "perfis" do teste de permissões (T-04): quatro logins ativos, um desativado e o visitante sem login.
// Tudo aqui é dado inventado e só existe na homologação (id_legado `rls:<perfil>`, nº 9901 a 9905).

export const PERFIS = ['coordenacao', 'comercial', 'financeiro', 'executor', 'inativo', 'anonimo']

/** Quem tem login (todos menos o visitante). */
export const COM_LOGIN = ['coordenacao', 'comercial', 'financeiro', 'executor', 'inativo']

export const NOME_PERFIL = {
  coordenacao: 'Coordenação',
  comercial: 'Comercial',
  financeiro: 'Financeiro',
  executor: 'Executor',
  inativo: 'Coordenação desativada',
  anonimo: 'Sem login',
}

/** Pessoas de teste de permissão. `perfil` é o nível de acesso gravado em `pessoas`; `inativo` perde tudo por ativo = false. */
export const PESSOAS_RLS = [
  { chave: 'coordenacao', num: '9901', funcao: 'Coordenação', perfil: 'coordenacao', ativo: true },
  { chave: 'comercial', num: '9902', funcao: 'Comercial', perfil: 'comercial', ativo: true },
  { chave: 'financeiro', num: '9903', funcao: 'Financeiro', perfil: 'financeiro', ativo: true },
  { chave: 'executor', num: '9904', funcao: 'Preparador', perfil: 'executor', ativo: true },
  { chave: 'inativo', num: '9905', funcao: 'Coordenação', perfil: 'coordenacao', ativo: false },
].map((p) => ({
  ...p,
  idLegado: `rls:${p.chave}`,
  usuario: `rls.${p.chave}`,
  nome: `Teste automático (não mexer): ${NOME_PERFIL[p.chave]}`,
}))

export const usuarioDe = (perfil) => `rls.${perfil}`
export const emailDe = (perfil, dominio) => `${usuarioDe(perfil)}@${dominio}`
