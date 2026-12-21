// Limpador de uso único da HOMOLOGAÇÃO (T-187, parte B). Apaga de vez os dados inventados, mantendo os 12 acessos
// (fernanda, vieira, leonardo, teste.*, rls.*), as pessoas deles e as configurações. Quem roda é o gerente (parte C).
//
//   node scripts/limpeza-homologacao/limpar.mjs                     conferir (só leitura, só números)
//   node scripts/limpeza-homologacao/limpar.mjs --simular           tudo numa transação desfeita no fim
//   node scripts/limpeza-homologacao/limpar.mjs --apagar --confirmo homologacao
//   opções: --aceito-criados-por-pessoas <N exato>   --orcamento <N> --job <N>   (contadores; padrão 34395 e 21465)
//
// Lê só o .env.homologacao (sem imprimir valor) e recusa a produção antes de conectar. O SQL vai pela CLI do Supabase
// para a ref fixa da homologação (`db query --remote=<ref>`), por arquivo temporário. Só a primeira linha de erro é
// impressa. Depois de apagar, a marca origem = 'prototipo' em fernanda, vieira e leonardo faz este limpador, o
// `dados-teste` e o `rls:preparar` recusarem (inclusive cópias antigas do código).

import { spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { argv, exit } from 'node:process'
import { fileURLToPath } from 'node:url'
import { createClient } from '@supabase/supabase-js'
import { lerAmbiente, RAIZ } from '../dados-teste/ambiente.mjs'
import { REF_HOMOLOGACAO, REF_PRODUCAO, validarAlvo } from '../dados-teste/trava.mjs'
import { PESSOAS_RLS } from '../rls/perfis.mjs'
import {
  arquivosParaApagar,
  BUCKETS,
  conferirDominio,
  DOMINIO_PADRAO,
  lerOpcoes,
  lerResultado,
  paradasDaConferencia,
  primeiraLinhaDeErro,
  problemasDoResultado,
  relatorioConferencia,
  relatorioResultado,
  sqlConferencia,
  sqlExecucao,
} from './plano.mjs'

/** O alvo da CLI é sempre esta ref (nunca --linked, nunca a produção). */
export const REF_ALVO = REF_HOMOLOGACAO

/** Comando fixo da CLI: conferir vai em transação só de leitura; simular e apagar precisam de --yes. */
export function comandoCli(arquivo, { leitura }) {
  if (REF_ALVO === REF_PRODUCAO) throw new Error('A ref do limpador é a da produção.')
  const modo = leitura ? '--read-only' : '--yes'
  return `npx supabase db query --remote=${REF_ALVO} ${modo} --output-format json -f "${arquivo}"`
}

class Parada extends Error {}

/** Roda o SQL na homologação por arquivo temporário e devolve o valor marcado. */
function rodarSql(sql, { leitura }) {
  const pasta = mkdtempSync(join(tmpdir(), 'limpeza-hml-'))
  const arquivo = join(pasta, 'limpeza.sql')
  try {
    writeFileSync(arquivo, sql, { mode: 0o600 })
    const r = spawnSync(comandoCli(arquivo, { leitura }), {
      cwd: RAIZ,
      encoding: 'utf8',
      shell: true,
      maxBuffer: 16 * 1024 * 1024,
    })
    const saida = `${r.stdout ?? ''}\n${r.stderr ?? ''}`
    const resultado = r.status === 0 ? lerResultado(r.stdout) : null
    if (!resultado) throw new Parada(`O banco recusou ou não respondeu: ${primeiraLinhaDeErro(saida)}`)
    return resultado
  } finally {
    rmSync(pasta, { recursive: true, force: true })
  }
}

/** Todos os objetos de um bucket (as pastas do Storage são só prefixos). */
async function listarTudo(admin, bucket, prefixo = '') {
  const nomes = []
  for (let inicio = 0; ; inicio += 1000) {
    const { data, error } = await admin.storage
      .from(bucket)
      .list(prefixo, { limit: 1000, offset: inicio, sortBy: { column: 'name', order: 'asc' } })
    if (error) throw new Parada(`Não consegui listar os arquivos do bucket ${bucket}.`)
    for (const item of data ?? []) {
      const caminho = prefixo ? `${prefixo}/${item.name}` : item.name
      if (item.id === null) nomes.push(...(await listarTudo(admin, bucket, caminho)))
      else nomes.push(caminho)
    }
    if ((data ?? []).length < 1000) return nomes
  }
}

async function apagarArquivos(admin, modelosEmUso) {
  const linhas = []
  for (const bucket of BUCKETS) {
    const saem = arquivosParaApagar(bucket, await listarTudo(admin, bucket), modelosEmUso)
    for (let i = 0; i < saem.length; i += 100) {
      const { error } = await admin.storage.from(bucket).remove(saem.slice(i, i + 100))
      if (error) throw new Parada(`Não consegui apagar os arquivos do bucket ${bucket}.`)
    }
    linhas.push(`${bucket} ${saem.length}`)
  }
  return linhas
}

/** Senha nova sorteada nos rls.* (não é guardada nem mostrada): o acesso fica, o CI não usa mais. */
async function sortearSenhasRls(admin, dominio) {
  const { data, error } = await admin.auth.admin.listUsers({ perPage: 1000 })
  if (error) throw new Parada('Não consegui listar os logins para trocar a senha dos rls.*.')
  let trocadas = 0
  for (const p of PESSOAS_RLS) {
    const usuario = data.users.find((u) => u.email?.toLowerCase() === `${p.usuario}@${dominio}`)
    if (!usuario) throw new Parada(`Não achei o login ${p.usuario} para trocar a senha.`)
    const { error: erro } = await admin.auth.admin.updateUserById(usuario.id, {
      password: randomBytes(32).toString('base64url'),
    })
    if (erro) throw new Parada(`Não consegui trocar a senha de ${p.usuario}.`)
    trocadas++
  }
  return trocadas
}

async function principal(args) {
  const opcoes = lerOpcoes(args)
  if (opcoes.erro) throw new Parada(opcoes.erro)

  // 1. Antes de conectar: só o .env.homologacao, e só a homologação (a produção nunca passa).
  const ambiente = lerAmbiente()
  if (ambiente.erro) throw new Parada(ambiente.erro)
  const apagar = opcoes.modo === 'apagar'
  const alvo = validarAlvo(ambiente.valores, { destino: 'homologacao', servico: apagar })
  if (!alvo.ok) throw new Parada(`RECUSADO: ${alvo.motivo} Nada foi feito.`)
  const dominio = conferirDominio(ambiente.valores.VITE_LOGIN_DOMAIN ?? DOMINIO_PADRAO)
  if (!dominio) throw new Parada('VITE_LOGIN_DOMAIN do .env.homologacao não é um domínio válido.')

  // 2. Conferência (só leitura).
  const conferencia = rodarSql(sqlConferencia({ dominio }), { leitura: true })
  for (const linha of relatorioConferencia(conferencia, opcoes)) console.log(linha)
  const paradas = paradasDaConferencia(conferencia, { aceito: opcoes.aceito })
  if (paradas.length) {
    for (const p of paradas) console.error(`PARADA: ${p}`)
    throw new Parada('Nada foi apagado.')
  }
  if (opcoes.modo === 'conferir') {
    console.log('Conferência sem paradas. Próximo passo: --simular (nada é gravado).')
    return
  }

  const params = { dominio, aceito: opcoes.aceito ?? 0, contadores: opcoes.contadores }
  if (opcoes.modo === 'simular') {
    const r = rodarSql(sqlExecucao({ modo: 'simular', ...params }), { leitura: false })
    console.log('Simulação (tudo desfeito no fim; nada foi gravado). Depois da limpeza ficaria:')
    for (const linha of relatorioResultado(r)) console.log(linha)
    const problemas = problemasDoResultado(r)
    if (problemas.length) {
      for (const p of problemas) console.error(`PROBLEMA: ${p}`)
      throw new Parada('A simulação não chegou ao esperado.')
    }
    return
  }

  // 3. Apagar de vez: arquivos pela API (chave de serviço), depois uma transação só, depois as senhas dos rls.*.
  const admin = createClient(ambiente.valores.VITE_SUPABASE_URL, ambiente.valores.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const arquivos = await apagarArquivos(admin, conferencia.modelos_em_uso ?? [])
  console.log(`Arquivos apagados: ${arquivos.join(', ')}`)
  const r = rodarSql(sqlExecucao({ modo: 'apagar', ...params }), { leitura: false })
  console.log('Limpeza gravada. Depois:')
  for (const linha of relatorioResultado(r)) console.log(linha)
  const trocadas = await sortearSenhasRls(admin, dominio)
  console.log(`Senha nova sorteada (não guardada) em ${trocadas} logins rls.*.`)
  const problemas = problemasDoResultado(r)
  if (problemas.length) {
    for (const p of problemas) console.error(`PROBLEMA: ${p}`)
    throw new Parada('A limpeza gravou, mas o resultado não é o esperado.')
  }
}

if (argv[1] === fileURLToPath(import.meta.url)) {
  try {
    await principal(argv.slice(2))
  } catch (e) {
    console.error(e instanceof Parada ? e.message : `Erro inesperado: ${primeiraLinhaDeErro(e?.message)}`)
    exit(1)
  }
}
