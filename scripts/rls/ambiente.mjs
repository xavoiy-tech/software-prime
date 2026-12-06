// Ambiente do teste de permissões (T-04). Só variáveis do processo (CI) ou do .env.homologacao
// (carregado pelo `node --env-file-if-exists` do npm run teste:rls). Nunca a chave de serviço.
// A trava dos dados de teste (T-107) roda antes de qualquer conexão: só a homologação passa.

import { URL_HOMOLOGACAO, validarAlvo } from '../dados-teste/trava.mjs'

export const SENHA_MINIMA = 16
export const NOMES = ['VITE_SUPABASE_URL', 'VITE_SUPABASE_ANON_KEY', 'VITE_LOGIN_DOMAIN', 'RLS_SENHA_TESTE']

/**
 * Confere o ambiente e devolve { ok: true, valores } ou { ok: false, motivo } (português simples).
 * Função pura: recebe o objeto de variáveis (process.env) e não toca em rede nem em arquivo.
 */
export function conferirAmbiente(env) {
  const valores = {}
  for (const nome of NOMES) {
    const v = env?.[nome]
    if (v !== undefined && v !== null && String(v).trim() !== '') valores[nome] = String(v).trim()
  }

  // 1. Produção nunca, em nenhum valor (a senha também é conferida).
  const alvo = validarAlvo({ ...valores, SUPABASE_SERVICE_ROLE_KEY: undefined }, { servico: false })
  if (!alvo.ok) return { ok: false, motivo: `RECUSADO: ${alvo.motivo} Nenhuma conexão foi aberta.` }

  // 2. A senha dos logins de teste (valores já conferidos acima: endereço e chave existem).
  if (!valores.RLS_SENHA_TESTE) {
    return {
      ok: false,
      motivo:
        'Falta a senha dos logins de teste de permissão (RLS_SENHA_TESTE). No GitHub, cadastre o segredo ' +
        'HML_SENHA_TESTE_RLS; na sua máquina, rode "npm run rls:preparar" (grava no .env.homologacao).',
    }
  }
  if (valores.RLS_SENHA_TESTE.length < SENHA_MINIMA) {
    return {
      ok: false,
      motivo: `RLS_SENHA_TESTE tem menos de ${SENHA_MINIMA} caracteres. Rode "npm run rls:preparar -- --rotacionar".`,
    }
  }
  return { ok: true, valores: { ...valores, VITE_LOGIN_DOMAIN: valores.VITE_LOGIN_DOMAIN ?? 'usuarios.prime.interno' } }
}

export { URL_HOMOLOGACAO }
