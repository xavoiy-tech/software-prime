// Configuração da cópia de segurança (R11): só do .env.local (produção e R2) e, com --origem homologacao,
// do .env.homologacao (endereço do banco e chave de serviço da homologação). Nunca por argumento.
// Faltando algo, a mensagem diz o NOME da variável, nunca o valor.

import { ErroDaCopia, lerEnderecoDoBanco, NOME_DA_ORIGEM, ORIGENS, SENHA_MINIMA } from './nucleo.mjs'

export const VARIAVEIS = {
  banco: 'COPIA_BANCO_URL',
  senha: 'COPIA_SENHA',
  conta: 'R2_CONTA',
  chaveId: 'R2_CHAVE_ID',
  chaveSecreta: 'R2_CHAVE_SECRETA',
  pasta: 'R2_PASTA',
  chaveServico: 'SUPABASE_SERVICE_ROLE_KEY',
  destinoBanco: 'COPIA_DESTINO_BANCO_URL',
  destinoChave: 'COPIA_DESTINO_CHAVE_SERVICO',
}

/** O que cada comando precisa. */
const PRECISA = {
  fazer: { r2: true, senha: true, origem: true },
  status: { r2: true },
  lista: { r2: true },
  conferir: { r2: true, senha: true },
  restaurar: { r2: true, senha: true, destino: true },
}

const valor = (fonte, nome) => (typeof fonte?.[nome] === 'string' ? fonte[nome].trim() : '')

/** Todos os valores secretos conhecidos (para apagar de qualquer mensagem), inclusive partes do endereço. */
export function segredosConhecidos(...fontes) {
  const segredos = []
  for (const fonte of fontes)
    for (const nome of Object.values(VARIAVEIS)) {
      const v = valor(fonte, nome)
      if (!v) continue
      segredos.push(v)
      if (/^postgres(ql)?:\/\//i.test(v)) {
        try {
          const u = new URL(v)
          segredos.push(decodeURIComponent(u.password), u.password, u.hostname, u.host)
        } catch {
          // endereço inválido: o valor inteiro já está na lista
        }
      }
    }
  return segredos.filter((s) => s && s.length >= 4)
}

/**
 * @param {{ comando: string, origem?: string, env: Record<string,string|undefined>, envHomologacao?: Record<string,string> | null }} p
 */
export function lerConfiguracao({ comando, origem = 'producao', env, envHomologacao = null }) {
  const precisa = PRECISA[comando]
  if (!precisa) throw new ErroDaCopia(`Comando desconhecido: ${comando}.`)
  if (!ORIGENS[origem]) throw new ErroDaCopia('A origem deve ser producao ou homologacao.')
  const faltam = { '.env.local': [], '.env.homologacao': [] }
  const pegar = (fonte, arquivo, nome) => {
    const v = valor(fonte, nome)
    if (!v) faltam[arquivo].push(nome)
    return v
  }

  const config = { origem, segredos: segredosConhecidos(env, envHomologacao ?? {}) }
  if (precisa.r2)
    config.r2 = {
      conta: pegar(env, '.env.local', VARIAVEIS.conta),
      chaveId: pegar(env, '.env.local', VARIAVEIS.chaveId),
      chaveSecreta: pegar(env, '.env.local', VARIAVEIS.chaveSecreta),
      pasta: pegar(env, '.env.local', VARIAVEIS.pasta),
    }
  if (precisa.senha) config.senha = pegar(env, '.env.local', VARIAVEIS.senha)
  let bancoOrigem = ''
  let chaveOrigem = ''
  if (precisa.origem) {
    if (origem === 'homologacao' && !envHomologacao)
      throw new ErroDaCopia(
        'Para copiar a homologação, crie o arquivo .env.homologacao com COPIA_BANCO_URL e SUPABASE_SERVICE_ROLE_KEY da homologação.',
      )
    const [fonte, arquivo] = origem === 'homologacao' ? [envHomologacao, '.env.homologacao'] : [env, '.env.local']
    bancoOrigem = pegar(fonte, arquivo, VARIAVEIS.banco)
    chaveOrigem = pegar(fonte, arquivo, VARIAVEIS.chaveServico)
  }
  let bancoDestino = ''
  let chaveDestino = ''
  if (precisa.destino) {
    bancoDestino = pegar(env, '.env.local', VARIAVEIS.destinoBanco)
    chaveDestino = pegar(env, '.env.local', VARIAVEIS.destinoChave)
  }

  const listas = Object.entries(faltam).filter(([, nomes]) => nomes.length)
  if (listas.length)
    throw new ErroDaCopia(
      `Falta configurar ${listas.map(([arquivo, nomes]) => `no ${arquivo}: ${nomes.join(', ')}`).join('; ')}. ` +
        'Os nomes estão no .env.example; os valores ficam só nesses arquivos.',
    )

  if (config.r2) {
    if (!/^[0-9a-f]{32}$/i.test(config.r2.conta))
      throw new ErroDaCopia('R2_CONTA não parece o identificador de conta da Cloudflare (32 letras e números).')
    if (!/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(config.r2.pasta))
      throw new ErroDaCopia('R2_PASTA não parece um nome de pasta do R2 (letras minúsculas, números e hífen).')
  }
  if (precisa.senha && config.senha.length < SENHA_MINIMA)
    throw new ErroDaCopia(`A senha da cópia (COPIA_SENHA) precisa ter ${SENHA_MINIMA} caracteres ou mais.`)

  if (precisa.origem) {
    const lido = lerEnderecoDoBanco(bancoOrigem, VARIAVEIS.banco)
    if (lido.ref !== ORIGENS[origem])
      throw new ErroDaCopia(
        `RECUSADO: o endereço em COPIA_BANCO_URL ${origem === 'homologacao' ? '(.env.homologacao) ' : ''}não é do projeto de ${NOME_DA_ORIGEM[origem].toLowerCase()}.`,
      )
    config.banco = { ref: lido.ref, ambiente: lido.ambiente }
    config.storage = { url: `https://${lido.ref}.supabase.co`, chave: chaveOrigem }
  }
  if (precisa.destino) {
    const lido = lerEnderecoDoBanco(bancoDestino, VARIAVEIS.destinoBanco)
    config.destino = {
      ref: lido.ref,
      ambiente: lido.ambiente,
      storage: { url: `https://${lido.ref}.supabase.co`, chave: chaveDestino },
    }
  }
  return config
}
