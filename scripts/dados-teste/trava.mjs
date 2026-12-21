// Trava de segurança dos dados de teste (T-107; destino descartável na T-187).
// Função pura: recebe os valores do arquivo .env.homologacao e diz se o alvo é o destino pedido.
// Roda ANTES de qualquer conexão. A produção nunca passa.
//
// Dois destinos:
//   homologacao  o projeto de homologação (abrir o sistema, suporte de acessos). Desde a T-187 ele guarda clientes
//                reais: ninguém grava dado inventado nele.
//   descartavel  o banco criado do zero a cada rodada do CI (`supabase start` no executor do GitHub) e jogado fora no
//                fim. Só ele aceita quem grava dado inventado (dados-teste, rls:preparar, teste:rls, teste:e2e,
//                teste:banco, teste:concorrencia*). Exige o endereço local exato e CI=true, recebido por parâmetro.

export const REF_HOMOLOGACAO = 'yunoqldzhsbqcoqgvmji'
export const REF_PRODUCAO = 'vuufhfsmxezfysqrhbiw'
export const URL_HOMOLOGACAO = `https://${REF_HOMOLOGACAO}.supabase.co`
/** Endereço da API do banco descartável do CI (porta de `api.port` em supabase/config.jsonc). */
export const URL_DESCARTAVEL = 'http://127.0.0.1:54321'
export const DESTINOS = ['homologacao', 'descartavel']

/** Decodifica o conteúdo de uma chave no formato JWT (chaves antigas do Supabase). Nulo se não for JWT. */
export function lerJwt(chave) {
  const partes = String(chave).split('.')
  if (partes.length !== 3) return null
  try {
    const texto = Buffer.from(partes[1], 'base64url').toString('utf8')
    const dados = JSON.parse(texto)
    return dados && typeof dados === 'object' ? { dados, texto } : null
  } catch {
    return null
  }
}

/** Endereço aceito: exatamente https://<ref da homologação>.supabase.co (maiúsculas e barra final toleradas). */
function enderecoEhHomologacao(valor) {
  let u
  try {
    u = new URL(String(valor).trim())
  } catch {
    return false
  }
  return (
    u.protocol === 'https:' &&
    u.hostname === `${REF_HOMOLOGACAO}.supabase.co` &&
    u.port === '' &&
    u.username === '' &&
    u.password === '' &&
    (u.pathname === '/' || u.pathname === '') &&
    u.search === '' &&
    u.hash === ''
  )
}

/** Endereço aceito no destino descartável: exatamente http://127.0.0.1:54321 (barra final tolerada). */
function enderecoEhDescartavel(valor) {
  let u
  try {
    u = new URL(String(valor).trim())
  } catch {
    return false
  }
  return (
    u.protocol === 'http:' &&
    u.hostname === '127.0.0.1' &&
    u.port === '54321' &&
    u.username === '' &&
    u.password === '' &&
    (u.pathname === '/' || u.pathname === '') &&
    u.search === '' &&
    u.hash === ''
  )
}

/** O valor (ou o conteúdo da chave JWT) cita o projeto `ref`? */
function citaProjeto(valor, ref) {
  const texto = String(valor).toLowerCase()
  const jwt = lerJwt(valor)
  return texto.includes(ref) || Boolean(jwt?.texto.toLowerCase().includes(ref))
}

/**
 * Confere se os valores do .env.homologacao apontam só para o destino pedido.
 * @param {Record<string, string | undefined>} valores
 * @param {{ servico?: boolean, destino?: 'homologacao' | 'descartavel', ci?: boolean }} opcoes
 *   servico: false = não exige a chave de serviço (abrir o sistema, sem gravar dados)
 *   destino: 'descartavel' (padrão) para quem grava dado inventado; 'homologacao' só para quem não grava
 *   ci: true só quando o processo roda no CI (a marca CI=true do processo, lida por quem chama)
 * @returns {{ ok: true } | { ok: false, motivo: string }}
 */
export function validarAlvo(valores, { servico: exigeServico = true, destino = 'descartavel', ci = false } = {}) {
  const recusa = (motivo) => ({ ok: false, motivo })
  const v = valores ?? {}
  if (!DESTINOS.includes(destino)) return recusa(`Destino desconhecido: ${destino}.`)
  const descartavel = destino === 'descartavel'

  // 1. A produção nunca pode aparecer, em nenhum valor, nem escondida dentro de uma chave.
  for (const [nome, valor] of Object.entries(v)) {
    if (valor === undefined || valor === null) continue
    if (citaProjeto(valor, REF_PRODUCAO)) {
      return recusa(
        `O valor de ${nome} é do sistema de produção (a Prime de verdade). Este comando nunca roda na produção.`,
      )
    }
  }

  // 2. Quem grava dado inventado: nunca a homologação (ela guarda clientes reais) e só dentro do CI.
  if (descartavel) {
    for (const [nome, valor] of Object.entries(v)) {
      if (valor === undefined || valor === null) continue
      if (citaProjeto(valor, REF_HOMOLOGACAO)) {
        return recusa(
          `O valor de ${nome} é da homologação, que guarda dados reais. Este comando grava dado inventado e só roda ` +
            'no banco descartável do CI.',
        )
      }
    }
    if (ci !== true) {
      return recusa(
        'Este comando grava dado inventado e só roda no CI do GitHub (CI=true), no banco descartável criado a cada rodada.',
      )
    }
  }

  // 3. Os três valores precisam existir.
  const url = v.VITE_SUPABASE_URL?.trim()
  const anon = v.VITE_SUPABASE_ANON_KEY?.trim()
  const servico = v.SUPABASE_SERVICE_ROLE_KEY?.trim()
  if (!url) return recusa('Falta VITE_SUPABASE_URL no arquivo .env.homologacao.')
  if (!anon) return recusa('Falta VITE_SUPABASE_ANON_KEY (chave pública) no arquivo .env.homologacao.')
  if (exigeServico && !servico)
    return recusa('Falta SUPABASE_SERVICE_ROLE_KEY (chave de serviço) no arquivo .env.homologacao.')

  // 4. O endereço é exatamente o do destino.
  if (descartavel && !enderecoEhDescartavel(url)) {
    return recusa(`VITE_SUPABASE_URL não é o endereço do banco descartável do CI (${URL_DESCARTAVEL}).`)
  }
  if (!descartavel && !enderecoEhHomologacao(url)) {
    return recusa(`VITE_SUPABASE_URL não é o endereço da homologação (${URL_HOMOLOGACAO}).`)
  }

  // 5. As chaves: se forem JWT, o projeto e o papel dentro delas precisam bater; as chaves novas
  // (sb_publishable_ / sb_secret_) não trazem o projeto, então valem só pelo endereço acima. As chaves do banco
  // descartável são as do `supabase start` (sem projeto dentro; a homologação e a produção já foram recusadas acima).
  const conferirChave = (nome, chave, prefixoNovo, papel) => {
    const jwt = lerJwt(chave)
    if (jwt) {
      if (!descartavel && jwt.dados.ref !== REF_HOMOLOGACAO) return `${nome} não é do projeto de homologação.`
      if (jwt.dados.role !== papel) return `${nome} não é a chave "${papel}" (as chaves podem estar trocadas).`
      return null
    }
    if (chave.startsWith(prefixoNovo)) return null
    return `${nome} está num formato que não reconheço.`
  }
  const erroAnon = conferirChave('VITE_SUPABASE_ANON_KEY', anon, 'sb_publishable_', 'anon')
  if (erroAnon) return recusa(erroAnon)
  if (servico) {
    const erroServico = conferirChave('SUPABASE_SERVICE_ROLE_KEY', servico, 'sb_secret_', 'service_role')
    if (erroServico) return recusa(erroServico)
  }

  return { ok: true }
}
