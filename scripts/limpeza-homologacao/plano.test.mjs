import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { RAIZ } from '../dados-teste/ambiente.mjs'
import { REF_HOMOLOGACAO, REF_PRODUCAO } from '../dados-teste/trava.mjs'
import { desfazTudo } from '../testes-banco/rodar.mjs'
import { ensaiosDaLimpeza } from './ensaio.mjs'
import { apagarDeVez, comandoCli, REF_ALVO } from './limpar.mjs'
import {
  arquivosParaApagar,
  CONTADORES_PADRAO,
  conferirDominio,
  criadosPorPessoas,
  LOGINS,
  lerOpcoes,
  lerResultado,
  MARCA,
  paradasDaConferencia,
  primeiraLinhaDeErro,
  problemasDoResultado,
  relatorioConferencia,
  sqlConferencia,
  sqlExecucao,
  sqlGuarda,
  TABELAS_DE_PESSOA,
  TABELAS_ESVAZIAR,
  TABELAS_MANTER,
  TODAS,
} from './plano.mjs'

const DOMINIO = 'usuarios.prime.interno'

/** Tabelas de public criadas nas migrações (menos as que alguma migração apaga). */
function tabelasDasMigracoes() {
  const pasta = join(RAIZ, 'supabase', 'migrations')
  const criadas = new Set()
  for (const arquivo of readdirSync(pasta)
    .filter((a) => a.endsWith('.sql'))
    .sort()) {
    const sql = readFileSync(join(pasta, arquivo), 'utf8').replace(/--[^\n]*/g, '')
    for (const m of sql.matchAll(/create\s+table\s+(?:if\s+not\s+exists\s+)?(?:public\.)?"?([a-z_0-9]+)"?/gi)) {
      criadas.add(m[1].toLowerCase())
    }
    for (const m of sql.matchAll(/drop\s+table\s+(?:if\s+exists\s+)?(?:public\.)?"?([a-z_0-9]+)"?/gi)) {
      criadas.delete(m[1].toLowerCase())
    }
  }
  return [...criadas].sort()
}

const semComentarios = (sql) => sql.replace(/--[^\n]*/g, '')

describe('listas do limpador', () => {
  it('toda tabela criada nas migrações está em exatamente uma lista', () => {
    const migracoes = tabelasDasMigracoes()
    for (const t of migracoes) {
      const listas = [TABELAS_ESVAZIAR, TABELAS_DE_PESSOA, TABELAS_MANTER].filter((l) => l.includes(t))
      expect(listas.length, `tabela ${t}`).toBe(1)
    }
    expect([...TODAS].sort()).toEqual(migracoes)
    expect(new Set(TODAS).size).toBe(TODAS.length)
  })

  it('os 12 logins que ficam', () => {
    expect(LOGINS).toEqual([
      'fernanda',
      'vieira',
      'leonardo',
      'teste.coordenacao',
      'teste.comercial',
      'teste.financeiro',
      'teste.executor',
      'rls.coordenacao',
      'rls.comercial',
      'rls.financeiro',
      'rls.executor',
      'rls.inativo',
    ])
  })

  it('a auditoria é esvaziada e as configurações ficam', () => {
    expect(TABELAS_ESVAZIAR).toContain('auditoria')
    expect(TABELAS_MANTER).toEqual(expect.arrayContaining(['configuracao_empresa', 'contadores', 'feriados_extras']))
  })
})

describe('SQL da limpeza', () => {
  const simular = sqlExecucao({ modo: 'simular', dominio: DOMINIO })
  const apagar = sqlExecucao({
    modo: 'apagar',
    dominio: DOMINIO,
    aceito: 2,
    contadores: { orcamento: 40000, job: 22000 },
  })

  it('começa pela guarda e termina em rollback no modo simular, em commit no modo apagar', () => {
    expect(semComentarios(simular)).toMatch(/^\s*begin;\s*do \$guarda\$/)
    expect(semComentarios(apagar)).toMatch(/^\s*begin;\s*do \$guarda\$/)
    expect(simular.trim().endsWith('rollback;')).toBe(true)
    expect(desfazTudo(simular)).toBe(true)
    expect(apagar.trim().endsWith('commit;')).toBe(true)
    expect(desfazTudo(apagar)).toBe(false)
  })

  it('não usa cascade nem cita a produção', () => {
    for (const sql of [simular, apagar, sqlConferencia({ dominio: DOMINIO })]) {
      expect(sql).not.toMatch(/cascade/i)
      expect(sql).not.toContain(REF_PRODUCAO)
    }
  })

  it('esvazia o movimento num truncate só e a auditoria por último, depois de apagar as pessoas', () => {
    const truncates = [...simular.matchAll(/^truncate table ([^;]+);/gm)].map((m) => m[1])
    expect(truncates).toHaveLength(2)
    expect(truncates[0].split(', ')).toHaveLength(TABELAS_ESVAZIAR.length - 1)
    expect(truncates[0]).not.toContain('auditoria')
    expect(truncates[1]).toBe('public.auditoria')
    const posicao = (trecho) => simular.indexOf(trecho)
    expect(posicao('delete from public.pessoas where')).toBeLessThan(posicao('truncate table public.auditoria'))
    expect(posicao('truncate table public.auditoria')).toBeLessThan(posicao("set origem = 'prototipo'"))
    expect(posicao("set origem = 'prototipo'")).toBeLessThan(posicao('enable trigger user'))
  })

  it('usa os contadores pedidos (ou os combinados) e o número aceito', () => {
    expect(simular).toContain(`set ultimo = ${CONTADORES_PADRAO.orcamento} where tipo = 'orcamento'`)
    expect(simular).toContain(`set ultimo = ${CONTADORES_PADRAO.job} where tipo = 'job'`)
    expect(apagar).toContain("set ultimo = 40000 where tipo = 'orcamento'")
    expect(apagar).toContain("set ultimo = 22000 where tipo = 'job'")
    expect(apagar).toContain('if v_n <> 2 then')
  })

  it('a conferência só lê', () => {
    const sql = semComentarios(sqlConferencia({ dominio: DOMINIO })).replace(/'[^']*'/g, "''")
    expect(sql).not.toMatch(/\b(insert|update|delete|truncate|alter|drop|create)\b/i)
    expect(
      sql
        .trim()
        .split(';')
        .filter((s) => s.trim()),
    ).toHaveLength(1)
  })

  it('recusa domínio que não seja domínio', () => {
    expect(conferirDominio('Usuarios.Prime.Interno ')).toBe('usuarios.prime.interno')
    expect(conferirDominio("x'; drop table pessoas; --")).toBeNull()
    expect(conferirDominio('sem-ponto')).toBeNull()
    expect(() => sqlConferencia({ dominio: "a'b.c" })).toThrow()
  })

  it('a guarda confere o login de prova da homologação', () => {
    expect(sqlGuarda({ dominio: DOMINIO })).toContain(`'rls.coordenacao@${DOMINIO}'`)
  })
})

describe('linha de comando', () => {
  it('sem opção confere; --simular; --apagar exige --confirmo homologacao', () => {
    expect(lerOpcoes([])).toEqual({ modo: 'conferir', aceito: null, contadores: CONTADORES_PADRAO })
    expect(lerOpcoes(['--simular']).modo).toBe('simular')
    expect(lerOpcoes(['--apagar']).erro).toMatch(/--confirmo homologacao/)
    expect(lerOpcoes(['--apagar', '--confirmo', 'producao']).erro).toBeTruthy()
    expect(lerOpcoes(['--apagar', '--confirmo', 'homologacao']).modo).toBe('apagar')
    expect(lerOpcoes(['--simular', '--apagar', '--confirmo', 'homologacao']).erro).toBeTruthy()
    expect(lerOpcoes(['--confirmo', 'homologacao']).erro).toBeTruthy()
    expect(lerOpcoes(['--yes']).erro).toMatch(/desconhecida/)
  })

  it('números: aceito exato e contadores', () => {
    const o = lerOpcoes(['--simular', '--aceito-criados-por-pessoas', '3', '--orcamento', '35000', '--job', '22000'])
    expect(o).toEqual({ modo: 'simular', aceito: 3, contadores: { orcamento: 35000, job: 22000 } })
    expect(lerOpcoes(['--orcamento', '0']).erro).toBeTruthy()
    expect(lerOpcoes(['--job', '12a']).erro).toBeTruthy()
    expect(lerOpcoes(['--aceito-criados-por-pessoas']).erro).toBeTruthy()
  })

  it('a CLI aponta só para a ref da homologação', () => {
    expect(REF_ALVO).toBe(REF_HOMOLOGACAO)
    const leitura = comandoCli('/tmp/x.sql', { leitura: true })
    expect(leitura).toContain(`--remote=${REF_HOMOLOGACAO}`)
    expect(leitura).toContain('--read-only')
    expect(leitura).not.toContain('--yes')
    expect(comandoCli('/tmp/x.sql', { leitura: false })).toContain('--yes')
    expect(leitura).not.toMatch(/--linked|vuufhfsmxezfysqrhbiw/)
  })

  it('apagar: senhas e sessões dos rls.* antes de qualquer exclusão; com falha nelas, nada é apagado', async () => {
    const ordem = []
    const passos = {
      trocarSenhas: async () => {
        ordem.push('senhas')
        return 5
      },
      apagarArquivos: async () => {
        ordem.push('arquivos')
        return ['notas 0']
      },
      gravarLimpeza: async () => {
        ordem.push('transacao')
        return { tabelas: {}, pessoas: 12, logins: 12 }
      },
      escrever: () => {},
    }
    await apagarDeVez(passos)
    expect(ordem).toEqual(['senhas', 'arquivos', 'transacao'])

    ordem.length = 0
    const falha = new Error('não encerrou')
    await expect(apagarDeVez({ ...passos, trocarSenhas: async () => Promise.reject(falha) })).rejects.toBe(falha)
    expect(ordem).toEqual([])
  })

  it('o --apagar passa pela sequência com a ordem garantida', () => {
    const codigo = readFileSync(join(RAIZ, 'scripts', 'limpeza-homologacao', 'limpar.mjs'), 'utf8')
    const corpo = codigo.slice(codigo.indexOf('async function principal'))
    expect(corpo).toContain('await apagarDeVez(')
    expect(corpo.match(/sqlExecucao\(\{ modo: 'apagar'/g)).toHaveLength(1)
    expect(corpo.indexOf("sqlExecucao({ modo: 'apagar'")).toBeGreaterThan(corpo.indexOf('apagarDeVez('))
  })

  it('o limpador lê só o .env.homologacao e confere o alvo antes de conectar', () => {
    const codigo = readFileSync(join(RAIZ, 'scripts', 'limpeza-homologacao', 'limpar.mjs'), 'utf8').replace(
      /^\s*(\/\/|\*|\/\*\*).*$/gm,
      '',
    )
    expect(codigo).not.toMatch(/process\.env|\.env\.local|--linked/)
    const corpo = codigo.slice(codigo.indexOf('async function principal'))
    expect(corpo.indexOf('validarAlvo(')).toBeGreaterThan(0)
    expect(corpo.indexOf('validarAlvo(')).toBeLessThan(corpo.indexOf('rodarSql('))
    expect(corpo.indexOf('validarAlvo(')).toBeLessThan(corpo.indexOf('createClient('))
  })
})

describe('respostas', () => {
  const embrulhado = (obj) => `${MARCA}${Buffer.from(JSON.stringify(obj)).toString('base64url')}`

  it('lê o valor marcado em qualquer formato de saída', () => {
    const v = { tabelas: { jobs: 3 }, nome: 'ção' }
    expect(lerResultado(`[{"resultado":"${embrulhado(v)}"}]`)).toEqual(v)
    expect(lerResultado(`<dados>\n| ${embrulhado(v)} |\n</dados>`)).toEqual(v)
    expect(lerResultado("select 'LIMPEZA_HML::' || translate(...)")).toBeNull()
    expect(lerResultado('')).toBeNull()
  })

  it('mostra só a primeira linha do erro', () => {
    expect(primeiraLinhaDeErro('{"message":"ERROR: P0001: PARADA: faltam 3 dos 12 logins.\\nCONTEXT: x"}')).toBe(
      'PARADA: faltam 3 dos 12 logins.',
    )
    expect(primeiraLinhaDeErro('ERROR: 23503: update or delete\nDETAIL: Key (id)=(abc)')).toBe(
      'ERROR: 23503: update or delete',
    )
    expect(primeiraLinhaDeErro('\n  falhou a conexão\nresto')).toBe('falhou a conexão')
  })

  it('arquivos: notas e comprovantes saem todos; em modelos, só o que nenhum modelo usa', () => {
    expect(arquivosParaApagar('notas', ['a.pdf', 'b/c.pdf'])).toEqual(['a.pdf', 'b/c.pdf'])
    expect(arquivosParaApagar('comprovantes-recebimento', ['x.pdf'])).toEqual(['x.pdf'])
    expect(arquivosParaApagar('modelos', ['word/a.docx', 'word/b.docx'], ['word/a.docx'])).toEqual(['word/b.docx'])
    expect(arquivosParaApagar('outro', ['z'])).toEqual([])
  })
})

describe('conferência', () => {
  const tabelas = Object.fromEntries(TODAS.map((t) => [t, 1]))
  const limpa = () => ({
    tabelas: { ...tabelas },
    buckets: { notas: 2, 'comprovantes-recebimento': 1, modelos: 3 },
    modelos_em_uso: ['word/segredo.docx'],
    modelos_sem_uso: 1,
    logins_na_lista: 12,
    logins_sobrando: [],
    logins_fora_do_padrao: 0,
    logins_faltando: [],
    tem_login_prova: true,
    pessoas_da_lista: 12,
    pessoas_a_remover: 20,
    pessoas_sem_marca: 0,
    origem_real: { pessoas: 0, clientes: 0, orcamentos: 0, jobs: 0 },
    criados: [
      { fonte: 'auditoria', onde: 'clientes', classe: 'programa', n: 5, primeiro: '2026-12-06', ultimo: '2026-12-20' },
      { fonte: 'auditoria', onde: 'clientes', classe: 'teste', n: 2, primeiro: '2026-12-10', ultimo: '2026-12-10' },
    ],
    contadores: { orcamento: 34500, job: 21600 },
    configuracao: { cnpj: true, razao_social: true, chave_pix: true, titular_pix: false, apostila: true, firma: true },
    feriados_teste: 3,
    feriados_outros: 1,
  })

  it('sem paradas quando tudo bate', () => {
    expect(paradasDaConferencia(limpa())).toEqual([])
  })

  it('para com origem do protótipo, tabela desconhecida, bucket desconhecido e sem o login de prova', () => {
    const c = limpa()
    c.origem_real.pessoas = 3
    c.tabelas.tabela_nova = 4
    delete c.tabelas.jobs
    c.buckets.outro = 1
    c.tem_login_prova = false
    const p = paradasDaConferencia(c).join('\n')
    expect(p).toMatch(/protótipo/)
    expect(p).toMatch(/fora das listas do limpador: tabela_nova/)
    expect(p).toMatch(/não existe no banco: jobs/)
    expect(p).toMatch(/Bucket fora das listas/)
    expect(p).toMatch(/rls\.coordenacao/)
  })

  it('para com login a mais ou a menos e com pessoas dos logins diferente de 12', () => {
    const mais = limpa()
    mais.logins_sobrando = ['joao']
    expect(paradasDaConferencia(mais).join('\n')).toMatch(/exatamente os 12/)
    const menos = limpa()
    menos.logins_faltando = ['vieira']
    expect(paradasDaConferencia(menos).join('\n')).toMatch(/exatamente os 12/)
    const fora = limpa()
    fora.logins_fora_do_padrao = 1
    expect(paradasDaConferencia(fora).join('\n')).toMatch(/exatamente os 12/)
    const pessoas = limpa()
    pessoas.pessoas_da_lista = 11
    expect(paradasDaConferencia(pessoas).join('\n')).toMatch(/são 11/)
  })

  it('registro criado por login de pessoa: só segue com o número exato', () => {
    const c = limpa()
    c.criados.push({ fonte: 'arquivos', onde: 'notas', classe: 'pessoa', n: 2, primeiro: 'a', ultimo: 'b' })
    c.criados.push({ fonte: 'auditoria', onde: 'jobs', classe: 'pessoa', n: 1, primeiro: 'a', ultimo: 'a' })
    expect(criadosPorPessoas(c)).toBe(3)
    expect(paradasDaConferencia(c).join('\n')).toMatch(/--aceito-criados-por-pessoas 3/)
    expect(paradasDaConferencia(c, { aceito: 2 }).join('\n')).toMatch(/não bate/)
    expect(paradasDaConferencia(c, { aceito: 3 })).toEqual([])
    expect(paradasDaConferencia(limpa(), { aceito: 1 }).join('\n')).toMatch(/não bate/)
  })

  it('o relatório mostra só nomes de tabela, nomes de login e números (nunca os caminhos dos modelos)', () => {
    const c = limpa()
    c.logins_sobrando = ['joao']
    const texto = relatorioConferencia(c).join('\n')
    expect(texto).not.toContain('segredo')
    expect(texto).toContain('a mais: joao')
    expect(texto).toContain('orçamento 34500 e job 21600 hoje; passam a 34395 e 21465')
    expect(texto).toContain('auditoria clientes: programa 5 (2026-12-06 a 2026-12-20); login de teste 2 (2026-12-10)')
  })

  it('resultado: movimento zerado e só as 12 pessoas', () => {
    const zeradas = Object.fromEntries(TABELAS_ESVAZIAR.map((t) => [t, 0]))
    expect(problemasDoResultado({ tabelas: zeradas, pessoas: 12, logins: 12 })).toEqual([])
    expect(problemasDoResultado({ tabelas: { ...zeradas, jobs: 1 }, pessoas: 13, logins: 12 })).toHaveLength(2)
  })
})

describe('ensaio no banco descartável do CI', () => {
  it('todos os ensaios desfazem tudo e cobrem as recusas', () => {
    const ensaios = ensaiosDaLimpeza({ dominio: DOMINIO })
    expect(ensaios.length).toBeGreaterThanOrEqual(4)
    for (const e of ensaios) expect(desfazTudo(e.sql), e.nome).toBe(true)
    expect(ensaios.filter((e) => e.espera instanceof RegExp)).toHaveLength(2)
  })
})
