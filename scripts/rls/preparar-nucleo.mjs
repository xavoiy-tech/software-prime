// Núcleo sem rede do `npm run rls:preparar` (T-04): senha, linha do .env e linhas de `pessoas`. Testável.

import { randomInt } from 'node:crypto'
import { SENHA_MINIMA } from './ambiente.mjs'
import { PESSOAS_RLS } from './perfis.mjs'

/** Sem aspas, `$`, `#`, espaço nem barra: a senha passa por .env e por shell sem precisar de escape. */
export const ALFABETO_SENHA = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789-_'
export const TAMANHO_SENHA = 24

/** Senha aleatória (crypto), 24 caracteres. */
export function gerarSenha(tamanho = TAMANHO_SENHA) {
  let s = ''
  for (let i = 0; i < tamanho; i++) s += ALFABETO_SENHA[randomInt(ALFABETO_SENHA.length)]
  return s
}

/** Troca (ou acrescenta) a linha RLS_SENHA_TESTE=... no texto de um .env, sem mexer nas outras linhas. */
export function aplicarSenhaNoTexto(texto, senha) {
  const linha = `RLS_SENHA_TESTE=${senha}`
  const linhas = texto.split(/\r?\n/)
  const i = linhas.findIndex((l) => /^\s*RLS_SENHA_TESTE\s*=/.test(l))
  if (i >= 0) {
    linhas[i] = linha
    return linhas.join('\n')
  }
  const base = texto.endsWith('\n') || texto === '' ? texto : `${texto}\n`
  return `${base}# Senha dos logins rls.* (teste de permissões, T-04). Vale só na homologação.\n${linha}\n`
}

/** A senha já gravada serve? (existe e tem o tamanho mínimo) */
export const senhaServe = (senha) => typeof senha === 'string' && senha.length >= SENHA_MINIMA

/** Linha de `pessoas` para um perfil de teste. `userId` é o id do login no Auth. */
export function linhaPessoaRls(perfil, userId) {
  const p = PESSOAS_RLS.find((x) => x.chave === perfil)
  if (!p) throw new Error(`perfil de teste desconhecido: ${perfil}`)
  return {
    id_legado: p.idLegado,
    origem: 'sistema',
    num: p.num,
    nome: p.nome,
    tipo: 'INT',
    funcao: p.funcao,
    perfil: p.perfil,
    usuario: p.usuario,
    user_id: userId,
    ativo: p.ativo,
    pendente: false,
    obs: 'Cadastro do teste automático de permissões (dados inventados). Não mexer.',
  }
}

/** Logins ativos que recebem um aviso de teste (o desativado não: a política já o esconde de tudo). */
export const PERFIS_COM_AVISO = PESSOAS_RLS.filter((p) => p.ativo).map((p) => p.chave)

/** Linha de `avisos` para um perfil de teste (T-61): dado inventado, sem job, sem valor. `pessoaId` é o id em `pessoas`. */
export function linhaAvisoRls(perfil, pessoaId) {
  if (!PERFIS_COM_AVISO.includes(perfil)) throw new Error(`perfil de teste sem aviso: ${perfil}`)
  return {
    id_legado: `rls:aviso:${perfil}`,
    origem: 'sistema',
    pessoa_id: pessoaId,
    tipo: 'nota',
    texto: 'Aviso do teste automático de permissões (dado inventado). Não mexer.',
    lido_em: new Date().toISOString(),
  }
}
