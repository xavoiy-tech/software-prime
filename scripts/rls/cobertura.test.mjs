// Testes da cobertura do teste de permissões (T-04). Sem rede: leem as migrações e os casos do repositório.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { FUNCOES, FUNCOES_ISENTAS, TABELAS, TABELAS_ISENTAS } from './casos/index.mjs'
import { conferirCobertura, funcoesExecutaveis, tabelasDasMigracoes, tabelasRemovidas } from './cobertura.mjs'
import { PERFIS } from './perfis.mjs'

const RAIZ = join(fileURLToPath(new URL('.', import.meta.url)), '..', '..')
const PASTA_MIGRACOES = join(RAIZ, 'supabase', 'migrations')
const sqlTodo = readdirSync(PASTA_MIGRACOES)
  .filter((f) => f.endsWith('.sql'))
  .sort()
  .map((f) => readFileSync(join(PASTA_MIGRACOES, f), 'utf8'))
  .join('\n')

describe('tabelasDasMigracoes', () => {
  it('acha create table public.x, sem schema e com if not exists', () => {
    const sql = `
      create table public.a (id int);
      CREATE TABLE IF NOT EXISTS public.b (id int);
      create table c (id int);`
    expect(tabelasDasMigracoes(sql)).toEqual(['a', 'b', 'c'])
  })

  it('ignora comentário com a frase e tabela de outro schema', () => {
    const sql = `
      -- create table public.fantasma (id int);
      /* create table public.outra (id int); */
      create table auth.usuarios (id int);
      create table public.real (id int);`
    expect(tabelasDasMigracoes(sql)).toEqual(['real'])
  })

  it('tabela removida depois (drop table) é reconhecida', () => {
    expect([...tabelasRemovidas('drop table if exists public.velha;')]).toEqual(['velha'])
  })
})

describe('funcoesExecutaveis', () => {
  it('pega grant execute para authenticated ou service_role (inclusive em várias linhas)', () => {
    const sql = `
      grant execute on function public.f1() to authenticated;
      grant execute on function public.f2(jsonb, jsonb) to authenticated, service_role;
      grant execute on function public.f3(uuid, uuid)
        to service_role;
      grant execute on function public.f4() to postgres;
      revoke execute on function public.f5() from public, anon, authenticated;
      -- grant execute on function public.f6() to authenticated;`
    expect(funcoesExecutaveis(sql)).toEqual(['f1', 'f2', 'f3'])
  })
})

describe('cobertura das migrações do repositório', () => {
  const removidas = tabelasRemovidas(sqlTodo)
  const tabelas = tabelasDasMigracoes(sqlTodo).filter((t) => !removidas.has(t))
  const funcoes = funcoesExecutaveis(sqlTodo)

  it('toda tabela e toda função executável tem caso (ou isenção com motivo)', () => {
    const problemas = conferirCobertura({
      tabelas,
      funcoes,
      casosTabelas: TABELAS.map((c) => c.tabela),
      casosFuncoes: FUNCOES.map((c) => c.funcao),
      isentasTabelas: TABELAS_ISENTAS,
      isentasFuncoes: FUNCOES_ISENTAS,
    })
    expect(problemas, `\n${problemas.join('\n')}\n`).toEqual([])
  })

  it('a regra de fato falha quando falta caso', () => {
    const p = conferirCobertura({
      tabelas: ['nova'],
      funcoes: ['nova_fn'],
      casosTabelas: [],
      casosFuncoes: [],
    })
    expect(p).toHaveLength(2)
    expect(p[0]).toMatch(/nova/)
  })

  it('isenção sem motivo escrito falha', () => {
    const p = conferirCobertura({
      tabelas: ['x'],
      funcoes: [],
      casosTabelas: [],
      casosFuncoes: [],
      isentasTabelas: { x: ' ' },
    })
    expect(p.some((t) => /sem motivo/.test(t))).toBe(true)
  })
})

describe('matriz dos casos', () => {
  const COM_ACESSO = ['coordenacao', 'comercial', 'financeiro', 'executor']

  it('cada tabela define quem lê, insere e altera, só com perfis que existem e nunca o desativado nem o visitante', () => {
    for (const c of TABELAS) {
      for (const campo of ['leitura', 'permiteInserir', 'permiteAlterar']) {
        expect(Array.isArray(c[campo]), `${c.tabela}.${campo}`).toBe(true)
        for (const p of c[campo]) {
          expect(COM_ACESSO, `${c.tabela}.${campo}: perfil "${p}" não pode ter acesso`).toContain(p)
        }
      }
      expect(c.migracao, `${c.tabela}: falta a migração`).toMatch(/^\d{14}_[a-z0-9_]+\.sql$/)
      expect(typeof c.colunaNula, `${c.tabela}.colunaNula`).toBe('string')
    }
  })

  it('quem grava também lê (inserir ou alterar sem ler não existe nesta matriz)', () => {
    for (const c of TABELAS) {
      for (const p of [...c.permiteInserir, ...c.permiteAlterar]) {
        expect(c.leitura, `${c.tabela}: ${p} grava mas não lê`).toContain(p)
      }
    }
  })

  it('a coordenação lê todas as tabelas (é a testemunha do teste)', () => {
    for (const c of TABELAS) expect(c.leitura, c.tabela).toContain('coordenacao')
  })

  it('o teste cobre os seis perfis (4 com acesso, desativado e visitante)', () => {
    expect(PERFIS).toEqual(['coordenacao', 'comercial', 'financeiro', 'executor', 'inativo', 'anonimo'])
  })

  it('não há exclusão na matriz: ninguém apaga (nenhum caso permite)', () => {
    for (const c of TABELAS) expect('permiteExcluir' in c, c.tabela).toBe(false)
  })

  it('cada função diz quem executa e só usa perfis que existem', () => {
    for (const f of FUNCOES) {
      expect(Array.isArray(f.executam), f.funcao).toBe(true)
      for (const p of f.executam) expect([...COM_ACESSO, 'inativo'], `${f.funcao}: ${p}`).toContain(p)
      expect(f.executam, `${f.funcao}: o visitante nunca executa`).not.toContain('anonimo')
    }
  })

  it('escritas de teste nunca podem gravar: payloads são ids ou vazios (privacidade e segurança)', () => {
    for (const c of TABELAS) {
      if (!c.insercao) continue
      const linha = c.insercao({ pessoa_id: 'x', id: 'x' })
      for (const [coluna, valor] of Object.entries(linha)) {
        expect(coluna, `${c.tabela}: inserção só repete a chave`).toBe(c.chave)
        expect(valor).toBe('x')
      }
    }
  })
})

describe('regras do teste (arquivos de scripts/rls)', () => {
  const arquivos = readdirSync(join(RAIZ, 'scripts', 'rls'), { recursive: true })
    .map(String)
    .filter((f) => f.endsWith('.mjs') && !f.endsWith('.test.mjs'))

  it('nenhum arquivo usa rollback (a homologação não desfaz; a escrita nunca pode gravar)', () => {
    for (const f of arquivos) {
      const texto = readFileSync(join(RAIZ, 'scripts', 'rls', f), 'utf8')
      expect(/\.rollback\(/.test(texto), f).toBe(false)
    }
  })

  it('nenhum arquivo usa chave de serviço, exceto o preparar (que cria os logins)', () => {
    for (const f of arquivos) {
      if (/preparar/.test(f)) continue
      const texto = readFileSync(join(RAIZ, 'scripts', 'rls', f), 'utf8')
      expect(/SERVICE_ROLE_KEY|auth\.admin/i.test(texto.replace(/\/\/.*$/gm, '')), f).toBe(false)
    }
  })
})
