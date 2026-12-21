// Ambiente do teste de permissões (T-04). Só variáveis do processo ou do .env.homologacao (carregado pelo
// `node --env-file-if-exists` do npm run teste:rls). Nunca a chave de serviço.
// A trava dos dados de teste (T-107) roda antes de qualquer conexão. Desde a T-187 o destino padrão é o banco
// descartável do CI (http://127.0.0.1:54321, só com CI=true): os testes entram com os logins rls.* e gravam (ou tentam
// gravar) dado inventado, então nunca rodam na homologação, que guarda dados reais, nem na produção.

import { URL_DESCARTAVEL, validarAlvo } from '../dados-teste/trava.mjs'

export const SENHA_MINIMA = 16
export const NOMES = ['VITE_SUPABASE_URL', 'VITE_SUPABASE_ANON_KEY', 'VITE_LOGIN_DOMAIN', 'RLS_SENHA_TESTE']

/**
 * Confere o ambiente e devolve { ok: true, valores } ou { ok: false, motivo } (português simples).
 * Função pura: recebe o objeto de variáveis (process.env) e não toca em rede nem em arquivo. O CI=true é lido desse
 * mesmo objeto.
 * @param {Record<string, string | undefined>} env
 * Destino fixo: o banco descartável do CI. Não há opção para mirar a homologação (T-187): quem não grava e precisa
 * dela (dev:homologacao, suporte:hml) usa validarAlvo direto, sem os logins de teste.
 */
export function conferirAmbiente(env) {
  const valores = {}
  for (const nome of NOMES) {
    const v = env?.[nome]
    if (v !== undefined && v !== null && String(v).trim() !== '') valores[nome] = String(v).trim()
  }

  // 1. Produção e homologação nunca, em nenhum valor (a senha também é conferida).
  const alvo = validarAlvo(valores, { servico: false, destino: 'descartavel', ci: env?.CI === 'true' })
  if (!alvo.ok) return { ok: false, motivo: `RECUSADO: ${alvo.motivo} Nenhuma conexão foi aberta.` }

  // 2. A senha dos logins de teste (valores já conferidos acima: endereço e chave existem).
  if (!valores.RLS_SENHA_TESTE) {
    return {
      ok: false,
      motivo:
        'Falta a senha dos logins de teste de permissão (RLS_SENHA_TESTE). No CI, o passo do banco descartável ' +
        '(scripts/ci/banco-descartavel.mjs) roda "npm run rls:preparar", que a gera e a grava no .env.homologacao temporário.',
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

export { URL_DESCARTAVEL }
