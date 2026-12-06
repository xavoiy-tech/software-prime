// Trava de segurança dos dados de teste (T-107).
// Função pura: recebe os valores do arquivo .env.homologacao e diz se o alvo é a homologação.
// Roda ANTES de qualquer conexão. Só a homologação passa; a produção nunca.

export const REF_HOMOLOGACAO = 'bmxhkptivwrtmfisieyi'
export const REF_PRODUCAO = 'vuufhfsmxezfysqrhbiw'
export const URL_HOMOLOGACAO = `https://${REF_HOMOLOGACAO}.supabase.co`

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

/**
 * Confere se os valores do .env.homologacao apontam só para a homologação.
 * @param {Record<string, string | undefined>} valores
 * @param {{ servico?: boolean }} opcoes servico: false = não exige a chave de serviço (abrir o sistema, sem gravar dados)
 * @returns {{ ok: true } | { ok: false, motivo: string }}
 */
export function validarAlvo(valores, { servico: exigeServico = true } = {}) {
  const recusa = (motivo) => ({ ok: false, motivo })
  const v = valores ?? {}

  // 1. A produção nunca pode aparecer, em nenhum valor, nem escondida dentro de uma chave.
  for (const [nome, valor] of Object.entries(v)) {
    if (valor === undefined || valor === null) continue
    const texto = String(valor).toLowerCase()
    const jwt = lerJwt(valor)
    if (texto.includes(REF_PRODUCAO) || jwt?.texto.toLowerCase().includes(REF_PRODUCAO)) {
      return recusa(
        `O valor de ${nome} é do sistema de produção (a Prime de verdade). Este comando só roda na homologação.`,
      )
    }
  }

  // 2. Os três valores precisam existir.
  const url = v.VITE_SUPABASE_URL?.trim()
  const anon = v.VITE_SUPABASE_ANON_KEY?.trim()
  const servico = v.SUPABASE_SERVICE_ROLE_KEY?.trim()
  if (!url) return recusa('Falta VITE_SUPABASE_URL no arquivo .env.homologacao.')
  if (!anon) return recusa('Falta VITE_SUPABASE_ANON_KEY (chave pública) no arquivo .env.homologacao.')
  if (exigeServico && !servico)
    return recusa('Falta SUPABASE_SERVICE_ROLE_KEY (chave de serviço) no arquivo .env.homologacao.')

  // 3. O endereço é exatamente o da homologação.
  if (!enderecoEhHomologacao(url)) {
    return recusa(`VITE_SUPABASE_URL não é o endereço da homologação (${URL_HOMOLOGACAO}).`)
  }

  // 4. As chaves: se forem JWT, o projeto e o papel dentro delas precisam bater; as chaves novas
  // (sb_publishable_ / sb_secret_) não trazem o projeto, então valem só pelo endereço acima.
  const conferirChave = (nome, chave, prefixoNovo, papel) => {
    const jwt = lerJwt(chave)
    if (jwt) {
      if (jwt.dados.ref !== REF_HOMOLOGACAO) return `${nome} não é do projeto de homologação.`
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
