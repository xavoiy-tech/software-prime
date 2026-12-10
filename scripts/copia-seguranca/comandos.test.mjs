// Comandos da cópia (T-10, C1) só com falsos: executor de comandos, R2 e Storage em memória.
// Nenhum teste acessa banco, R2 ou Supabase reais, nem lê arquivo .env.
import { spawnSync } from 'node:child_process'
import { mkdirSync, readdirSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { conferir, criarPastaTemporaria, fazer, limparSobras, restaurar, status } from './comandos.mjs'
import { lerConfiguracao, segredosConhecidos } from './config.mjs'
import {
  CONTAGENS_FALSAS,
  criarExecutorFalso,
  criarR2Falso,
  criarStorageFalso,
  pastaDeTeste,
  segredosDeTeste,
} from './falsos.mjs'
import { lerNome, limparMensagem, REF_HOMOLOGACAO, REF_PRODUCAO, somarDias } from './nucleo.mjs'

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const SCRYPT = { logN: 14, r: 8, p: 1 }
const AGORA = new Date('2026-12-09T06:00:00Z') // 03:00 em São Paulo
const NOVA = 'producao/prime-copia-producao-2026-12-09-030000.cifrado'
const DESTINO = 'abcdefghijklmnopqrst'

let base
beforeEach(() => {
  base = pastaDeTeste()
})
afterEach(() => rmSync(base, { recursive: true, force: true }))

function montar({
  comando = 'fazer',
  origem = 'producao',
  r2 = criarR2Falso(),
  exec = criarExecutorFalso(),
  storage = criarStorageFalso({ modelos: { 'word/orcamento.docx': 'modelo', 'logo.png': 'png' }, vazio: {} }),
  storageDestino = criarStorageFalso({}),
  confirmar = async () => true,
  pastaTemporariaBase,
} = {}) {
  const segredos = segredosDeTeste()
  const config = lerConfiguracao({ comando, origem, env: segredos.env, envHomologacao: segredos.envHomologacao })
  const logs = []
  const ctx = {
    config,
    r2,
    executar: exec.executar,
    pastasPostgres: [],
    storageOrigem: () => storage,
    storageDestino: () => storageDestino,
    agora: () => AGORA,
    log: (t) => logs.push(t),
    pastaTemporariaBase: pastaTemporariaBase ?? base,
    raiz: RAIZ,
    versao: 'abc1234',
    ambienteBase: { PATH: 'caminho', ...segredos.env, ...segredos.envHomologacao },
    confirmar,
    scrypt: SCRYPT,
  }
  return { ctx, logs, r2, exec, storage, storageDestino, segredos }
}

/** Cópias antigas diárias (anteriores a hoje) para a rotação ter o que fazer. */
const semearAntigas = (r2, origem, n) => {
  for (let i = 1; i <= n; i++) r2.semear(`${origem}/prime-copia-${origem}-${somarDias('2026-12-09', -i)}-0300.cifrado`)
}
const sobrouAlgo = () => readdirSync(base)
const valoresSecretos = (s) =>
  [...Object.values(s.env), ...Object.values(s.envHomologacao), s.senhaBanco, s.hostProd].filter(
    (v) => v.length >= 4 && v !== 'prime-copias',
  )

describe('fazer', () => {
  it('gera, tranca, confere, envia, confere o envio e só então roda a rotação', async () => {
    const m = montar()
    semearAntigas(m.r2, 'producao', 40)
    const r = await fazer(m.ctx)
    expect(r.chave).toBe(NOVA)
    expect(m.logs.filter((l) => /^\d\/5/.test(l)).map((l) => l.slice(0, 3))).toEqual([
      '1/5',
      '2/5',
      '3/5',
      '4/5',
      '5/5',
    ])
    const ops = m.r2.chamadas.map((c) => c[0])
    expect(ops.slice(0, 3)).toEqual(['enviar', 'consultar', 'listar'])
    expect(ops.slice(3).every((o) => o === 'remover')).toBe(true)
    expect(r.removidas).toBe(10) // 40 antigas + a nova: ficam 30 dias (29 antigas + a nova) e a de outubro
    expect(m.r2.objetos.has(NOVA)).toBe(true)
    expect(sobrouAlgo()).toEqual([]) // nada fica no computador
    // o pg_dump recebeu o endereço só pelo ambiente, nunca em argumento
    const pgDump = m.exec.chamadas.filter((c) => /pg_dump/.test(c.programa) && !c.args.includes('--version'))
    expect(pgDump).toHaveLength(5)
    for (const c of pgDump) expect(c.ambiente.PGPASSWORD).toBe(m.segredos.senhaBanco)
    // todo programa auxiliar (inclusive a busca da versão) só recebe o necessário: nada da cópia nem do R2
    for (const c of m.exec.chamadas) {
      expect(c.ambiente.PATH).toBe('caminho')
      for (const chave of Object.keys(c.ambiente)) expect(chave).toMatch(/^(PATH|PG[A-Z_]+)$/)
    }
  })

  it('a ligação do Realtime vai na cópia (manifesto e realtime.sql)', async () => {
    const m = montar()
    await fazer(m.ctx)
    const c = montar({ comando: 'conferir', r2: m.r2 })
    c.ctx.config.senha = m.ctx.config.senha
    const manifesto = await conferir(c.ctx)
    expect(manifesto.realtime).toEqual(['public.avisos', 'public.jobs'])
    expect(manifesto.conteudo.map((x) => x.nome)).toContain('banco/realtime.sql')
    expect(c.logs.join(' ')).toMatch(/2 tabela\(s\) com atualização automática/)
  })

  it('nome já existente no R2: recusa sem apagar a cópia que já estava lá e sem rotação', async () => {
    const r2 = criarR2Falso()
    r2.semear(NOVA, 77)
    semearAntigas(r2, 'producao', 40)
    const m = montar({ r2 })
    await expect(fazer(m.ctx)).rejects.toThrow(/já existe/)
    expect(r2.objetos.get(NOVA).conteudo.length).toBe(77)
    expect(r2.chamadas.some((c) => c[0] === 'remover' || c[0] === 'listar')).toBe(false)
    expect(sobrouAlgo()).toEqual([])
  })

  it('a cópia enviada reabre com a senha e mostra as contagens e os arquivos (conferir)', async () => {
    const m = montar()
    await fazer(m.ctx)
    const c = montar({ comando: 'conferir', r2: m.r2 })
    c.ctx.config.senha = m.ctx.config.senha
    const manifesto = await conferir(c.ctx)
    expect(manifesto.tabelas).toEqual(CONTAGENS_FALSAS)
    expect(manifesto.arquivos.map((a) => `${a.bucket}/${a.caminho}`)).toEqual([
      'modelos/logo.png',
      'modelos/word/orcamento.docx',
    ])
    expect(manifesto.buckets.map((b) => b.id)).toEqual(['modelos', 'vazio'])
    expect(manifesto).toMatchObject({
      origem: 'producao',
      ref: REF_PRODUCAO,
      versaoSistema: 'abc1234',
      postgres: '17.4',
    })
    expect(c.logs.join('\n')).toMatch(/public\.pessoas: 3/)
    expect(sobrouAlgo()).toEqual([])
  })

  const falhas = [
    ['pg_dump falha nos dados', { exec: criarExecutorFalso({ falharEm: 'dados' }) }],
    ['pg_dumpall falha (papéis)', { exec: criarExecutorFalso({ falharEm: 'papeis' }) }],
    ['pg_dump falha na estrutura', { exec: criarExecutorFalso({ falharEm: 'estrutura' }) }],
    ['pg_dump falha nas regras do Storage', { exec: criarExecutorFalso({ falharEm: 'sistema' }) }],
    ['falha ao ler o Realtime', { exec: criarExecutorFalso({ falharEm: 'realtime' }) }],
    [
      'falha ao baixar do Storage',
      { storage: criarStorageFalso({ modelos: { 'a.pdf': 'x' } }, { falharAoBaixar: true }) },
    ],
    ['cifra falha', { quebrarSenha: true }],
    ['erro do R2 no envio', { r2: criarR2Falso({ falhas: { enviar: true } }) }],
    ['envio que some', { r2: criarR2Falso({ sumir: true }) }],
    ['tamanho diferente no R2', { r2: criarR2Falso({ adulterar: 'tamanho' }) }],
    ['assinatura diferente no R2', { r2: criarR2Falso({ adulterar: 'assinatura' }) }],
    ['falha ao conferir o envio', { r2: criarR2Falso({ falhas: { consultar: true } }) }],
    ['programa do PostgreSQL ausente', { exec: criarExecutorFalso({ semPrograma: true }) }],
    ['PostgreSQL antigo', { exec: criarExecutorFalso({ versao: '15.8' }) }],
  ]
  for (const [nome, opcoes] of falhas)
    it(`${nome}: não deixa arquivo local nem no R2 e não roda a rotação`, async () => {
      const m = montar(opcoes)
      if (opcoes.quebrarSenha) m.ctx.config.senha = 'curta'
      semearAntigas(m.r2, 'producao', 40)
      await expect(fazer(m.ctx)).rejects.toThrow()
      expect(m.r2.objetos.has(NOVA)).toBe(false)
      expect(m.r2.objetos.size).toBe(40)
      expect(m.r2.chamadas.some((c) => c[0] === 'listar')).toBe(false)
      expect(m.r2.chamadas.filter((c) => c[0] === 'remover').every((c) => c[1] === NOVA)).toBe(true)
      expect(sobrouAlgo()).toEqual([])
    })

  it('pasta esquecida de uma execução interrompida é apagada no início; a de execução em andamento, não', async () => {
    const morta = join(base, 'prime-copia-morta')
    mkdirSync(join(morta, 'conteudo'), { recursive: true })
    writeFileSync(join(morta, 'conteudo', 'dados.sql'), 'banco aberto')
    writeFileSync(join(morta, 'dono.pid'), '999999999')
    const semDonoVelha = join(base, 'prime-copia-velha')
    mkdirSync(semDonoVelha)
    const umaHoraAtras = new Date(Date.now() - 60 * 60 * 1000)
    utimesSync(semDonoVelha, umaHoraAtras, umaHoraAtras)
    const semDonoNova = join(base, 'prime-copia-nova')
    mkdirSync(semDonoNova)
    const viva = join(base, 'prime-copia-viva')
    mkdirSync(viva)
    writeFileSync(join(viva, 'dono.pid'), String(process.pid))
    const outra = join(base, 'outra-pasta')
    mkdirSync(outra)
    const m = montar()
    expect(limparSobras(m.ctx)).toBe(2)
    expect(readdirSync(base).sort()).toEqual(['outra-pasta', 'prime-copia-nova', 'prime-copia-viva'])
    expect(m.logs.join(' ')).toMatch(/Apaguei 2 pasta/)
    // e todo comando faz essa limpeza no início
    rmSync(viva, { recursive: true })
    rmSync(semDonoNova, { recursive: true })
    mkdirSync(morta)
    writeFileSync(join(morta, 'dono.pid'), '999999999')
    const s = montar({ comando: 'status' })
    await status(s.ctx)
    expect(readdirSync(base)).toEqual(['outra-pasta'])
  })

  it('a pasta temporária registra o dono e só o usuário tem acesso', () => {
    const pasta = criarPastaTemporaria(base, RAIZ)
    expect(readdirSync(pasta)).toEqual(['dono.pid'])
    if (process.platform !== 'win32') expect((statSync(pasta).mode & 0o777).toString(8)).toBe('700')
    rmSync(pasta, { recursive: true })
  })

  it('temporário dentro do repositório é recusado antes de qualquer conexão', async () => {
    const m = montar({ pastaTemporariaBase: join(RAIZ, 'scripts') })
    await expect(fazer(m.ctx)).rejects.toThrow(/dentro do projeto/)
    expect(m.exec.chamadas).toEqual([])
    expect(m.r2.chamadas).toEqual([])
  })

  it('rotação: arquivos de outro nome e da outra origem ficam; falha ao remover uma não impede as demais', async () => {
    const r2 = criarR2Falso({ falhas: { remover: (k) => k.includes('2026-10-15') } })
    const m = montar({ r2 })
    semearAntigas(r2, 'producao', 60)
    semearAntigas(r2, 'homologacao', 60)
    r2.semear('producao/anotacoes.txt')
    r2.semear('producao/prime-copia-producao-2020-01-01-0300.cifrado.bak')
    const r = await fazer(m.ctx)
    expect(r.removidas).toBe(29) // 30 escolhidas, 1 falhou
    expect(m.logs.join('\n')).toMatch(/1 cópia\(s\) antiga\(s\) não foram removidas/)
    const chaves = [...r2.objetos.keys()]
    expect(chaves.filter((k) => k.startsWith('homologacao/'))).toHaveLength(60)
    expect(chaves).toContain('producao/anotacoes.txt')
    expect(chaves).toContain('producao/prime-copia-producao-2020-01-01-0300.cifrado.bak')
    expect(chaves).toContain(NOVA)
    expect(chaves.filter((k) => lerNome(k)?.origem === 'producao')).toHaveLength(32) // 30 dias + a mais recente de outubro + a que falhou
  })

  it('rotação: falha ao listar não remove nada e a cópia nova vale', async () => {
    const r2 = criarR2Falso({ falhas: { listar: true } })
    const m = montar({ r2 })
    semearAntigas(r2, 'producao', 60)
    const r = await fazer(m.ctx)
    expect(r.removidas).toBe(0)
    expect(r2.objetos.size).toBe(61)
    expect(m.logs.join('\n')).toMatch(/nada foi removido/)
  })

  it('origem homologação usa só o banco da homologação', async () => {
    const m = montar({ origem: 'homologacao' })
    const r = await fazer(m.ctx)
    expect(r.chave).toBe('homologacao/prime-copia-homologacao-2026-12-09-030000.cifrado')
    const pg = m.exec.chamadas.find((c) => c.args.includes('--data-only'))
    expect(pg.ambiente.PGUSER).toBe(`postgres.${REF_HOMOLOGACAO}`)
  })
})

describe('sigilo (R11)', () => {
  it('nenhuma saída, erro ou argumento de processo contém senha, chave, segredo ou endereço', async () => {
    const m = montar()
    // o executor falso "vaza" o endereço inteiro, a senha e o servidor na mensagem de erro do pg_dump
    const { PGPASSWORD, PGHOST } = m.ctx.config.banco.ambiente
    const falso = criarExecutorFalso({
      falharEm: 'dados',
      segredoNoErro: `${m.segredos.env.COPIA_BANCO_URL} ${PGPASSWORD} "${PGHOST}" https://x.supabase.co/a`,
    })
    m.ctx.executar = falso.executar
    const erro = await fazer(m.ctx).catch((e) => e)
    expect(erro.message).toMatch(/Falha ao copiar os dados do banco/)
    const tudo = [erro.message, ...m.logs, ...falso.chamadas.flatMap((c) => [c.programa, ...c.args])].join('\n')
    for (const v of valoresSecretos(m.segredos)) expect(tudo).not.toContain(v)
    expect(tudo).not.toContain('supabase.co')

    // fazer com sucesso também não mostra nada sensível
    const ok = montar()
    await fazer(ok.ctx)
    const tudoOk = [...ok.logs, ...ok.exec.chamadas.flatMap((c) => [c.programa, ...c.args])].join('\n')
    for (const v of valoresSecretos(ok.segredos)) expect(tudoOk).not.toContain(v)
  })

  it('a limpeza final apaga a senha do endereço mesmo quando ela aparece sozinha', () => {
    const s = segredosDeTeste()
    const texto = `erro em ${s.env.COPIA_BANCO_URL}; senha usada ${s.senhaBanco}; chave ${s.env.R2_CHAVE_SECRETA}`
    const limpo = limparMensagem(texto, segredosConhecidos(s.env))
    for (const v of [s.senhaBanco, s.hostProd, s.env.R2_CHAVE_SECRETA]) expect(limpo).not.toContain(v)
  })

  it('o programa, com configuração faltando, diz o nome que falta e nunca o valor', () => {
    const { env } = segredosDeTeste()
    const parcial = { R2_CONTA: env.R2_CONTA, R2_CHAVE_SECRETA: env.R2_CHAVE_SECRETA, COPIA_SENHA: env.COPIA_SENHA }
    const r = spawnSync(process.execPath, [join(RAIZ, 'scripts', 'copia-seguranca.mjs'), 'status'], {
      env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot ?? '', ...parcial },
      encoding: 'utf8',
    })
    expect(r.status).toBe(1)
    expect(r.stderr).toMatch(/Falta configurar no \.env\.local: R2_CHAVE_ID, R2_PASTA/)
    for (const v of Object.values(parcial)) {
      expect(r.stderr).not.toContain(v)
      expect(r.stdout).not.toContain(v)
    }
  })

  it('comando desconhecido mostra o uso', () => {
    const r = spawnSync(process.execPath, [join(RAIZ, 'scripts', 'copia-seguranca.mjs'), 'apagar-tudo'], {
      env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot ?? '' },
      encoding: 'utf8',
    })
    expect(r.status).toBe(1)
    expect(r.stderr).toMatch(/Use: npm run copia -- fazer/)
  })
})

describe('status', () => {
  it('mostra última cópia, quantidade e espaço; avisa sem cópia recente', async () => {
    const r2 = criarR2Falso()
    r2.semear('producao/prime-copia-producao-2026-12-05-0300.cifrado', 2_000_000)
    r2.semear('homologacao/prime-copia-homologacao-2026-12-09-030000.cifrado', 1_000)
    const m = montar({ comando: 'status', r2 })
    const r = await status(m.ctx)
    const texto = m.logs.join('\n')
    expect(texto).toMatch(/Produção: 1 cópia\(s\), 2 MB\. Última em 05\/12\/2026 às 03:00/)
    expect(texto).toMatch(/há 4 dia\(s\)/)
    expect(texto).toMatch(/Homologação: 1 cópia\(s\)/)
    expect(texto).toMatch(/ATENÇÃO: A última cópia da produção tem 4 dias/)
    expect(r.avisos).toHaveLength(1)
    expect(m.r2.chamadas.every((c) => c[0] === 'listar')).toBe(true) // só leitura
  })
})

describe('restaurar', () => {
  async function comCopia(opcoes = {}) {
    const feito = montar()
    await fazer(feito.ctx)
    const m = montar({ comando: 'restaurar', r2: feito.r2, ...opcoes })
    m.ctx.config.senha = feito.ctx.config.senha
    return m
  }

  it('baixa, confere, restaura num projeto novo e vazio, devolve os arquivos e compara as contagens', async () => {
    const m = await comCopia()
    const r = await restaurar(m.ctx, null, DESTINO)
    expect(r.enviados).toBe(2)
    expect(m.storageDestino.criados).toEqual(['modelos', 'vazio'])
    expect(m.storageDestino.enviados.map((e) => `${e.bucket}/${e.caminho}`)).toEqual([
      'modelos/logo.png',
      'modelos/word/orcamento.docx',
    ])
    const carga = m.exec.chamadas.find((c) => c.args.includes('--single-transaction'))
    const ordem = carga.args.filter((a) => a.endsWith('.sql') || a.startsWith('SET')).map((a) => a.split(/[\\/]/).pop())
    expect(ordem).toEqual([
      'papeis.sql',
      'estrutura.sql',
      'extras.sql',
      'realtime.sql',
      'historico.sql',
      'SET session_replication_role = replica',
      'dados.sql',
    ])
    expect(carga.ambiente.PGUSER).toBe(`postgres.${DESTINO}`)
    expect(m.logs.at(-1)).toMatch(/4 tabelas com as mesmas contagens/)
    expect(sobrouAlgo()).toEqual([])
  })

  it('recusa a produção como destino e a homologação para cópia da produção, sem baixar nada', async () => {
    for (const ref of [REF_PRODUCAO, REF_HOMOLOGACAO]) {
      const m = await comCopia()
      m.ctx.config.destino.ref = ref
      await expect(restaurar(m.ctx, null, ref)).rejects.toThrow(/RECUSADO/)
      expect(m.r2.chamadas.some((c) => c[0] === 'baixar')).toBe(false)
      expect(m.exec.chamadas).toEqual([])
    }
  })

  it('recusa --destino diferente do projeto do endereço configurado', async () => {
    const m = await comCopia()
    await expect(restaurar(m.ctx, null, 'zzzzzzzzzzzzzzzzzzzz')).rejects.toThrow(/não é do projeto informado/)
  })

  it('recusa projeto que não está vazio', async () => {
    const m = await comCopia({ exec: criarExecutorFalso({ ocupados: 7 }) })
    await expect(restaurar(m.ctx, null, DESTINO)).rejects.toThrow(/não está vazio/)
    expect(m.r2.chamadas.some((c) => c[0] === 'baixar')).toBe(false)
  })

  it('sem confirmação, nada é feito', async () => {
    const m = await comCopia({ confirmar: async () => false })
    await expect(restaurar(m.ctx, null, DESTINO)).rejects.toThrow(/Cancelado/)
    expect(m.r2.chamadas.some((c) => c[0] === 'baixar')).toBe(false)
  })

  it('contagens diferentes no destino são apontadas; o temporário é apagado mesmo com erro', async () => {
    const m = await comCopia({
      exec: criarExecutorFalso({ contagensDestino: { ...CONTAGENS_FALSAS, 'public.pessoas': 2 } }),
    })
    await expect(restaurar(m.ctx, null, DESTINO)).rejects.toThrow(/public\.pessoas: 3 na cópia, 2 no destino/)
    expect(sobrouAlgo()).toEqual([])
  })

  it('falha no download ou senha errada: apaga o temporário', async () => {
    const m = await comCopia()
    m.ctx.config.senha = 'outra-senha-bem-comprida'
    await expect(restaurar(m.ctx, null, DESTINO)).rejects.toThrow(/senha está errada/)
    expect(sobrouAlgo()).toEqual([])
    const m2 = await comCopia()
    m2.ctx.r2 = { ...m2.r2, baixar: async () => Promise.reject(new Error('caiu')) }
    await expect(restaurar(m2.ctx, NOVA, DESTINO)).rejects.toThrow(/caiu/)
    expect(sobrouAlgo()).toEqual([])
  })

  it('nome inválido é recusado', async () => {
    const m = await comCopia()
    await expect(restaurar(m.ctx, '../../etc/passwd', DESTINO)).rejects.toThrow(/Nome de cópia inválido/)
  })
})
