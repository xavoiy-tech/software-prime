// Os comandos da cópia de segurança: fazer, status, lista, conferir e restaurar (T-10, parte C1).
// Tudo o que fala com o mundo de fora chega pelo contexto `ctx` (R2, executor de comandos, Storage, relógio,
// pasta temporária), para os testes rodarem só com falsos em memória.
//
// ctx = { config, r2, executar, pastasPostgres, storageOrigem(), storageDestino(), agora(), log(texto),
//         pastaTemporariaBase, raiz, versao, ambienteBase, confirmar(pergunta), scrypt? }

import { execFileSync } from 'node:child_process'
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { isAbsolute, join, relative } from 'node:path'
import { copiarArquivos, devolverArquivos } from './arquivos.mjs'
import {
  ambienteDoFilho,
  contarNoDestino,
  contarObjetosNoDestino,
  copiarBanco,
  localizarFerramentas,
  restaurarBanco,
} from './banco.mjs'
import { cifrarPasta, decifrarParaPasta, listarArquivos, resumoDoArquivo, tamanhoDaPasta } from './cifra.mjs'
import {
  assinaturaDoConteudo,
  checarDestino,
  compararContagens,
  copiasDaOrigem,
  DIAS_SEM_COPIA,
  dataDoNome,
  ErroDaCopia,
  escolherRemocao,
  formatarTamanho,
  LIMITE_ENVIO,
  LIMITE_GRATUITO,
  lerNome,
  NOME_DA_ORIGEM,
  nomeDaCopia,
  normalizarNome,
  ORIGENS,
  PROGRAMA,
  partesSP,
  resumirStatus,
} from './nucleo.mjs'

export const FORMATO_MANIFESTO = 1

// ---------------------------------------------------------------------------------------------
// Pasta temporária: sempre fora do repositório, só para o usuário, apagada no fim, e as que sobraram de
// uma execução interrompida (computador desligado, Ctrl+C, tarefa parada) são apagadas na execução seguinte.

/** Pastas temporárias desta execução, para o programa apagá-las se for interrompido (ver copia-seguranca.mjs). */
export const PASTAS_ATIVAS = new Set()
const ARQUIVO_DONO = 'dono.pid'
/** Pasta sem dono registrado só é considerada esquecida depois disso (evita apagar uma que acabou de nascer). */
const SEM_DONO_MS = 10 * 60 * 1000

const real = (p) => {
  try {
    return realpathSync.native(p)
  } catch {
    return p
  }
}

export function dentroDe(filho, pai) {
  const normal = (p) => (process.platform === 'win32' ? real(p).toLowerCase() : real(p))
  const rel = relative(normal(pai), normal(filho))
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel))
}

/** Só o usuário lê a pasta: 700 no Linux/Mac; no Windows, tira as permissões herdadas e deixa só o usuário. */
function restringirAoUsuario(pasta) {
  chmodSync(pasta, 0o700)
  if (process.platform !== 'win32' || !process.env.USERNAME) return
  try {
    execFileSync('icacls', [pasta, '/inheritance:r', '/grant:r', `${process.env.USERNAME}:(OI)(CI)F`], {
      stdio: 'ignore',
      windowsHide: true,
      env: { SystemRoot: process.env.SystemRoot ?? '', PATH: process.env.PATH ?? '' },
    })
  } catch {
    // a pasta Temp do usuário já é só dele; esta é uma segunda proteção
  }
}

export function criarPastaTemporaria(base, raiz) {
  if (dentroDe(base, raiz))
    throw new ErroDaCopia('RECUSADO: a pasta temporária ficaria dentro do projeto (e poderia ir para o Git).')
  const pasta = mkdtempSync(join(base, `${PROGRAMA}-`))
  PASTAS_ATIVAS.add(pasta)
  writeFileSync(join(pasta, ARQUIVO_DONO), String(process.pid))
  if (dentroDe(pasta, raiz)) {
    rmSync(pasta, { recursive: true, force: true })
    PASTAS_ATIVAS.delete(pasta)
    throw new ErroDaCopia('RECUSADO: a pasta temporária ficaria dentro do projeto (e poderia ir para o Git).')
  }
  restringirAoUsuario(pasta)
  return pasta
}

function apagar(ctx, pasta) {
  try {
    rmSync(pasta, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
    PASTAS_ATIVAS.delete(pasta)
  } catch {
    ctx.log(`ATENÇÃO: não consegui apagar a pasta temporária ${pasta}. Apague-a à mão.`)
  }
}

const processoVivo = (pid) => {
  try {
    process.kill(pid, 0)
    return true
  } catch (e) {
    return e?.code === 'EPERM'
  }
}

/**
 * Apaga as pastas temporárias do programa que sobraram de uma execução interrompida: as de um processo que já
 * não existe, ou sem dono registrado há mais de 10 minutos. Nunca toca na de outra execução em andamento.
 */
export function limparSobras(ctx) {
  const base = ctx.pastaTemporariaBase
  if (!existsSync(base) || dentroDe(base, ctx.raiz)) return 0
  let apagadas = 0
  for (const item of readdirSync(base, { withFileTypes: true })) {
    if (!item.isDirectory() || !item.name.startsWith(`${PROGRAMA}-`)) continue
    const pasta = join(base, item.name)
    if (PASTAS_ATIVAS.has(pasta)) continue
    let esquecida
    try {
      const pid = Number(readFileSync(join(pasta, ARQUIVO_DONO), 'utf8'))
      esquecida = !Number.isInteger(pid) || pid <= 0 || !processoVivo(pid)
    } catch {
      esquecida = Date.now() - statSync(pasta).mtimeMs > SEM_DONO_MS
    }
    if (!esquecida) continue
    try {
      rmSync(pasta, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
      apagadas += 1
    } catch {
      ctx.log(`ATENÇÃO: não consegui apagar a pasta temporária esquecida ${pasta}. Apague-a à mão.`)
    }
  }
  if (apagadas) ctx.log(`Apaguei ${apagadas} pasta(s) temporária(s) que sobraram de uma execução interrompida.`)
  return apagadas
}

// ---------------------------------------------------------------------------------------------
// Manifesto

function montarManifesto({ pasta, origem, ref, agora, versao, postgres, tabelas, realtime, buckets, arquivos }) {
  const conteudo = listarArquivos(pasta)
    .filter((n) => n !== 'manifesto.json')
    .map((nome) => ({ nome, ...resumoDoArquivo(join(pasta, ...nome.split('/'))) }))
  return {
    formato: FORMATO_MANIFESTO,
    programa: PROGRAMA,
    origem,
    ref,
    criadaEm: agora.toISOString(),
    versaoSistema: versao,
    postgres,
    tabelas,
    realtime,
    buckets,
    arquivos,
    conteudo,
    assinatura: assinaturaDoConteudo(conteudo),
  }
}

/** Confere o conteúdo extraído contra o manifesto (cada arquivo e a assinatura geral). Devolve o manifesto. */
export function conferirConteudo(pasta) {
  let manifesto
  try {
    manifesto = JSON.parse(readFileSync(join(pasta, 'manifesto.json'), 'utf8'))
  } catch {
    throw new ErroDaCopia('A cópia não tem um manifesto legível.')
  }
  if (manifesto.formato !== FORMATO_MANIFESTO || manifesto.programa !== PROGRAMA)
    throw new ErroDaCopia(`Manifesto em formato desconhecido (${manifesto.formato}). Atualize o programa.`)
  const presentes = listarArquivos(pasta).filter((n) => n !== 'manifesto.json')
  const esperados = manifesto.conteudo.map((c) => c.nome)
  if (presentes.length !== esperados.length || presentes.some((n) => !esperados.includes(n)))
    throw new ErroDaCopia('A cópia não confere com o manifesto: a lista de arquivos é diferente.')
  for (const c of manifesto.conteudo) {
    const r = resumoDoArquivo(join(pasta, ...c.nome.split('/')))
    if (r.bytes !== c.bytes || r.sha256 !== c.sha256)
      throw new ErroDaCopia(`A cópia não confere com o manifesto: ${c.nome} foi alterado.`)
  }
  if (assinaturaDoConteudo(manifesto.conteudo) !== manifesto.assinatura)
    throw new ErroDaCopia('A cópia não confere com o manifesto: assinatura do conteúdo diferente.')
  return manifesto
}

// ---------------------------------------------------------------------------------------------
// fazer

/**
 * Gera, tranca, confere, envia, confere o envio e só então faz a rotação. Qualquer falha antes do fim
 * apaga os temporários, remove do R2 o que tiver sido enviado e não roda a rotação.
 */
export async function fazer(ctx) {
  const { config, r2 } = ctx
  const origem = config.origem
  const agora = ctx.agora()
  const chave = nomeDaCopia(origem, agora)
  ctx.log(`Cópia de segurança da ${NOME_DA_ORIGEM[origem].toLowerCase()}`)
  limparSobras(ctx)
  const temp = criarPastaTemporaria(ctx.pastaTemporariaBase, ctx.raiz)
  let info
  try {
    const conteudo = join(temp, 'conteudo')
    mkdirSync(join(conteudo, 'banco'), { recursive: true })

    ctx.log('1/5 Copiando o banco...')
    const ferramentas = await localizarFerramentas({
      executar: ctx.executar,
      pastas: ctx.pastasPostgres,
      ambienteBase: ctx.ambienteBase,
    })
    const ambiente = ambienteDoFilho(ctx.ambienteBase, config.banco.ambiente)
    const { tabelas, realtime } = await copiarBanco({
      executar: ctx.executar,
      ferramentas,
      ambiente,
      pasta: join(conteudo, 'banco'),
    })

    ctx.log('2/5 Copiando os arquivos...')
    const { buckets, arquivos } = await copiarArquivos(ctx.storageOrigem(), conteudo)
    const manifesto = montarManifesto({
      pasta: conteudo,
      origem,
      ref: config.banco.ref,
      agora,
      versao: ctx.versao,
      postgres: ferramentas.versao,
      tabelas,
      realtime,
      buckets,
      arquivos,
    })
    writeFileSync(join(conteudo, 'manifesto.json'), JSON.stringify(manifesto, null, 2))
    if (tamanhoDaPasta(conteudo) > LIMITE_ENVIO)
      throw new ErroDaCopia('A cópia passou de 4 GB, o limite do envio único. É preciso adaptar o programa.')

    ctx.log('3/5 Trancando com a senha e conferindo...')
    const parcial = join(temp, 'copia.parcial')
    info = cifrarPasta(conteudo, parcial, config.senha, { scrypt: ctx.scrypt })
    apagar(ctx, conteudo) // o conteúdo aberto sai do disco assim que está trancado
    if (info.bytes > LIMITE_ENVIO)
      throw new ErroDaCopia('A cópia passou de 4 GB, o limite do envio único. É preciso adaptar o programa.')
    const prova = join(temp, 'prova')
    decifrarParaPasta(parcial, prova, config.senha)
    const reaberto = conferirConteudo(prova)
    if (reaberto.assinatura !== manifesto.assinatura)
      throw new ErroDaCopia('A cópia reaberta não confere com a original.')
    apagar(ctx, prova)

    ctx.log('4/5 Enviando para a Cloudflare e conferindo o envio...')
    try {
      await r2.enviar(chave, parcial, info)
      const guardado = await r2.consultar(chave)
      if (!guardado) throw new ErroDaCopia('O envio não aparece no R2: a cópia não foi guardada.')
      if (guardado.bytes !== info.bytes || guardado.sha256 !== info.sha256)
        throw new ErroDaCopia('O arquivo guardado no R2 é diferente do enviado (tamanho ou assinatura).')
    } catch (e) {
      // Nome já existente no R2: o envio foi recusado e o arquivo de lá não é desta execução; não remover.
      if (e?.codigo === 'PreconditionFailed') throw e
      try {
        await r2.remover(chave)
      } catch {
        ctx.log('ATENÇÃO: não consegui remover do R2 o envio com falha. Confira com "npm run copia -- lista".')
      }
      throw e
    }
  } finally {
    apagar(ctx, temp)
  }

  ctx.log('5/5 Limpando cópias antigas...')
  const removidas = await rotacionar(ctx, origem, chave, agora)
  ctx.log(
    `Pronto: cópia ${chave} (${formatarTamanho(info.bytes)}) enviada e conferida.` +
      (removidas ? ` ${removidas} cópia(s) antiga(s) removida(s).` : ''),
  )
  return { chave, bytes: info.bytes, removidas }
}

/** Rotação (D3). Falha aqui só avisa: a cópia nova já está guardada e conferida. */
export async function rotacionar(ctx, origem, protegida, agora) {
  let lista
  try {
    lista = await ctx.r2.listar(`${origem}/`)
  } catch {
    ctx.log('ATENÇÃO: não consegui listar as cópias para limpar as antigas; nada foi removido.')
    return 0
  }
  const remover = escolherRemocao(lista, origem, agora, { protegida })
  let removidas = 0
  let falhas = 0
  for (const chave of remover) {
    try {
      await ctx.r2.remover(chave)
      removidas += 1
    } catch {
      falhas += 1
    }
  }
  if (falhas) ctx.log(`ATENÇÃO: ${falhas} cópia(s) antiga(s) não foram removidas; tento de novo na próxima vez.`)
  return removidas
}

// ---------------------------------------------------------------------------------------------
// status e lista (só leitura; não precisam da senha)

export async function status(ctx) {
  limparSobras(ctx)
  const objetos = await ctx.r2.listar('')
  const resumo = resumirStatus(objetos, ctx.agora())
  ctx.log('Cópias de segurança na Cloudflare (R2)')
  for (const origem of Object.keys(ORIGENS)) {
    const o = resumo.origens[origem]
    const nome = NOME_DA_ORIGEM[origem]
    if (!o.ultima) ctx.log(`  ${nome}: nenhuma cópia.`)
    else
      ctx.log(
        `  ${nome}: ${o.quantidade} cópia(s), ${formatarTamanho(o.bytes)}. Última em ${dataDoNome(o.ultima.info)} ` +
          `(${formatarTamanho(o.ultima.bytes)}, ${o.ultima.idadeDias === 0 ? 'hoje' : `há ${o.ultima.idadeDias} dia(s)`}).`,
      )
  }
  ctx.log(`  Espaço ocupado: ${formatarTamanho(resumo.totalBytes)} de ${formatarTamanho(LIMITE_GRATUITO)} gratuitos.`)
  for (const aviso of resumo.avisos) ctx.log(`ATENÇÃO: ${aviso}`)
  if (!resumo.avisos.length) ctx.log(`Tudo certo: a última cópia da produção tem até ${DIAS_SEM_COPIA} dias.`)
  return resumo
}

export async function lista(ctx) {
  limparSobras(ctx)
  const objetos = await ctx.r2.listar('')
  let total = 0
  for (const origem of Object.keys(ORIGENS)) {
    const copias = copiasDaOrigem(objetos, origem)
    ctx.log(`${NOME_DA_ORIGEM[origem]}: ${copias.length} cópia(s)`)
    for (const c of copias) ctx.log(`  ${dataDoNome(c.info)}  ${formatarTamanho(c.bytes).padStart(9)}  ${c.chave}`)
    total += copias.length
  }
  return total
}

// ---------------------------------------------------------------------------------------------
// conferir e restaurar

async function escolherCopia(ctx, nome, origem) {
  if (nome) {
    const chave = normalizarNome(nome)
    if (!chave) throw new ErroDaCopia('Nome de cópia inválido. Veja os nomes com "npm run copia -- lista".')
    return chave
  }
  const copias = copiasDaOrigem(await ctx.r2.listar(`${origem}/`), origem)
  if (!copias.length) throw new ErroDaCopia(`Não há cópia da ${NOME_DA_ORIGEM[origem].toLowerCase()} no R2.`)
  return copias[0].chave
}

/** Baixa, confere a assinatura do arquivo, decifra e confere o conteúdo. Devolve { manifesto, pasta }. */
async function baixarEAbrir(ctx, chave, temp) {
  const arquivo = join(temp, 'copia.cifrado')
  const baixado = await ctx.r2.baixar(chave, arquivo)
  if (baixado.sha256Guardado && baixado.sha256Guardado !== baixado.sha256)
    throw new ErroDaCopia('O arquivo baixado é diferente do que foi guardado (assinatura). Tente de novo.')
  const pasta = join(temp, 'aberta')
  decifrarParaPasta(arquivo, pasta, ctx.config.senha)
  rmSync(arquivo, { force: true })
  return { manifesto: conferirConteudo(pasta), pasta }
}

function mostrarManifesto(ctx, chave, m) {
  const tabelas = Object.entries(m.tabelas)
  const p = partesSP(new Date(m.criadaEm))
  ctx.log(`Cópia ${chave}: aberta e conferida.`)
  ctx.log(
    `  Origem: ${NOME_DA_ORIGEM[m.origem] ?? m.origem}. Feita em ${p.dia}/${p.mes}/${p.ano} às ${p.hora}:${p.minuto}.`,
  )
  ctx.log(`  Versão do sistema: ${m.versaoSistema}. PostgreSQL ${m.postgres}.`)
  ctx.log(
    `  ${tabelas.length} tabelas, ${tabelas.reduce((s, [, n]) => s + n, 0)} linhas; ` +
      `${m.arquivos.length} arquivo(s) em ${m.buckets.length} bucket(s); ` +
      `${(m.realtime ?? []).length} tabela(s) com atualização automática (Realtime).`,
  )
  for (const [t, n] of tabelas) ctx.log(`    ${t}: ${n}`)
}

export async function conferir(ctx, nome) {
  limparSobras(ctx)
  const chave = await escolherCopia(ctx, nome, ctx.config.origem)
  const temp = criarPastaTemporaria(ctx.pastaTemporariaBase, ctx.raiz)
  try {
    const { manifesto } = await baixarEAbrir(ctx, chave, temp)
    mostrarManifesto(ctx, chave, manifesto)
    return manifesto
  } finally {
    apagar(ctx, temp)
  }
}

/**
 * Restaura uma cópia num projeto Supabase NOVO e vazio. Recusa produção sempre, e a homologação quando a
 * cópia é da produção (R7). O endereço do destino vem do .env.local (COPIA_DESTINO_BANCO_URL).
 */
export async function restaurar(ctx, nome, destino) {
  const { config } = ctx
  limparSobras(ctx)
  const chave = await escolherCopia(ctx, nome, config.origem)
  const origemDaCopia = lerNome(chave).origem
  const checagem = checarDestino({ origem: origemDaCopia, destino, refDoEndereco: config.destino.ref })
  if (!checagem.ok) throw new ErroDaCopia(checagem.motivo)

  const ferramentas = await localizarFerramentas({
    executar: ctx.executar,
    pastas: ctx.pastasPostgres,
    ambienteBase: ctx.ambienteBase,
  })
  const ambiente = ambienteDoFilho(ctx.ambienteBase, config.destino.ambiente)
  const ocupados = await contarObjetosNoDestino({ executar: ctx.executar, ferramentas, ambiente })
  if (ocupados > 0)
    throw new ErroDaCopia(
      'RECUSADO: o projeto de destino não está vazio. A restauração só é feita num projeto novo, sem tabelas, logins nem arquivos.',
    )
  const ok = await ctx.confirmar(
    `Vou restaurar ${chave} no projeto ${destino}. Para continuar, digite o código do projeto (${destino}): `,
    destino,
  )
  if (!ok) throw new ErroDaCopia('Cancelado. Nada foi feito.')

  const temp = criarPastaTemporaria(ctx.pastaTemporariaBase, ctx.raiz)
  try {
    ctx.log('1/4 Baixando e conferindo a cópia...')
    const { manifesto, pasta } = await baixarEAbrir(ctx, chave, temp)
    if (manifesto.origem !== origemDaCopia)
      throw new ErroDaCopia('RECUSADO: a origem dentro da cópia não confere com o nome do arquivo.')
    ctx.log('2/4 Restaurando o banco...')
    await restaurarBanco({ executar: ctx.executar, ferramentas, ambiente, pasta: join(pasta, 'banco') })
    ctx.log('3/4 Devolvendo os arquivos...')
    const enviados = await devolverArquivos(ctx.storageDestino(), pasta, manifesto)
    ctx.log('4/4 Comparando as contagens...')
    const obtido = await contarNoDestino({
      executar: ctx.executar,
      ferramentas,
      ambiente,
      tabelas: Object.keys(manifesto.tabelas),
    })
    const diferencas = compararContagens(manifesto.tabelas, obtido)
    if (diferencas.length)
      throw new ErroDaCopia(
        `Restaurado, mas as contagens não batem com a cópia: ${diferencas.slice(0, 10).join('; ')}.`,
      )
    ctx.log(
      `Pronto: ${Object.keys(manifesto.tabelas).length} tabelas com as mesmas contagens da cópia, ${enviados} arquivo(s) ` +
        `devolvido(s) e ${(manifesto.realtime ?? []).length} tabela(s) religadas ao Realtime. Antes de usar o projeto, ` +
        'feche o cadastro aberto (docs/13, seção 8).',
    )
    return { manifesto, enviados }
  } finally {
    apagar(ctx, temp)
  }
}
