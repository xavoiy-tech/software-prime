// Testes da cobertura do teste de permissões (T-04). Sem rede: leem as migrações e os casos do repositório.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { BUCKETS, FUNCOES, FUNCOES_ISENTAS, TABELAS, TABELAS_ISENTAS } from './casos/index.mjs'
import {
  bucketsDasMigracoes,
  checksDaTabela,
  colunasDaTabela,
  conferirAdminPrevisto,
  conferirCobertura,
  conferirEscritasSeguras,
  conferirFuncoesSemDecisao,
  funcoesCriadas,
  funcoesExecutaveis,
  funcoesVigentes,
  tabelasDasMigracoes,
  tabelasRemovidas,
} from './cobertura.mjs'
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
      buckets: bucketsDasMigracoes(sqlTodo),
      casosBuckets: BUCKETS.map((c) => c.bucket),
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

  it('bucket criado em migração sem caso falha; caso sem bucket também', () => {
    const sql =
      "insert into storage.buckets (id, name, public) values ('notas', 'notas', false) on conflict (id) do nothing;"
    expect(bucketsDasMigracoes(sql)).toEqual(['notas'])
    expect(bucketsDasMigracoes("-- insert into storage.buckets (id) values ('x');")).toEqual([])
    const p = conferirCobertura({
      tabelas: [],
      funcoes: [],
      casosTabelas: [],
      casosFuncoes: [],
      buckets: ['notas'],
      casosBuckets: ['modelos'],
    })
    expect(p).toHaveLength(2)
    expect(p[0]).toMatch(/bucket "notas"/)
    expect(p[1]).toMatch(/caso de bucket "modelos"/)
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

describe('funções sem decisão de permissão', () => {
  it('funcoesCriadas ignora gatilho e pega create or replace com argumentos em várias linhas', () => {
    const sql = `
      create function public.g() returns trigger language plpgsql as $ begin return new; end $;
      create or replace function public.f1(a int,
        b text default 'x') returns boolean language sql as $ select true $;`
    expect(funcoesCriadas(sql)).toEqual(['f1'])
  })

  it('função sem nenhum revoke/grant é um problema (nasce executável por anon e authenticated)', () => {
    const p = conferirFuncoesSemDecisao('create function public.nova() returns int language sql as $ select 1 $;')
    expect(p).toHaveLength(1)
    expect(p[0]).toMatch(/nova/)
  })

  it('revoke de public e anon sozinho não basta: authenticated continua executando', () => {
    const sql = `create function public.f() returns int language sql as $ select 1 $;
      revoke execute on function public.f() from public, anon;`
    expect(conferirFuncoesSemDecisao(sql)).toHaveLength(1)
  })

  it('revoke de anon e authenticated deixa a função só do banco: ok', () => {
    const sql = `create function public.f() returns int language sql as $ select 1 $;
      revoke all on function public.f() from public, anon, authenticated;`
    expect(conferirFuncoesSemDecisao(sql)).toEqual([])
  })

  it('grant para authenticated sem revoke de anon é um problema; com revoke, ok', () => {
    const base = 'create function public.f() returns int language sql as $ select 1 $;'
    expect(conferirFuncoesSemDecisao(`${base} grant execute on function public.f() to authenticated;`)).toHaveLength(1)
    expect(
      conferirFuncoesSemDecisao(
        `${base} revoke execute on function public.f() from public, anon; grant execute on function public.f() to authenticated;`,
      ),
    ).toEqual([])
  })

  it('as migrações do repositório não têm função sem decisão de permissão', () => {
    const p = conferirFuncoesSemDecisao(sqlTodo)
    expect(p, `\n${p.join('\n')}\n`).toEqual([])
  })
})

describe('o admin pode tudo: nenhuma função deixa a coordenação de fora sem prever o admin (T-199)', () => {
  // Função em vigor que pode deixar a coordenação de fora, com o motivo.
  const EXCECOES = {
    registrar_emissao:
      'não é trava: a lista só decide se o financeiro é avisado da nota (quem emite e não é do financeiro avisa)',
  }
  const fn = (corpo, nome = 'f', args = 'p uuid') =>
    `create or replace function public.${nome}(${args}) returns void language plpgsql as $$ begin ${corpo} end $$;\n`

  it('as migrações do repositório', () => {
    const p = conferirAdminPrevisto(sqlTodo, EXCECOES)
    expect(p, `\n${p.join('\n')}\n`).toEqual([])
  })

  it('lê a versão em vigor de todas as funções do repositório', () => {
    const nomes = new Set(funcoesVigentes(sqlTodo).map((f) => f.nome))
    for (const nome of funcoesExecutaveis(sqlTodo)) expect(nomes, nome).toContain(nome)
    for (const f of funcoesVigentes(sqlTodo)) expect(f.corpo.trim(), f.nome).not.toBe('')
  })

  it('as seis ações liberadas ao admin continuam prevendo o admin na versão em vigor', () => {
    const corpoDe = (nome) => {
      const achadas = funcoesVigentes(sqlTodo).filter((f) => f.nome === nome)
      expect(achadas, nome).toHaveLength(1)
      return achadas[0].corpo
    }
    for (const nome of [
      'cancelar_job',
      'alterar_prazo_cliente',
      'alterar_prazo_entrega',
      'responder_prazo_cliente',
      'dar_baixa_sem_nota',
    ])
      expect(corpoDe(nome), nome).toMatch(/not public\.tem_perfil_ou_admin\(/)
    expect(corpoDe('liberar_job')).toMatch(/eh_coordenacao\(\) and not public\.eh_admin\(\)/)
  })

  it('recusa lista sem a coordenação, nas duas formas de escrever, e lista que não dá para ler', () => {
    for (const lista of ["'{financeiro}'", "array['comercial', 'financeiro']::public.perfil[]", 'v_perfis']) {
      const p = conferirAdminPrevisto(fn(`if not public.tem_perfil(${lista}) then raise exception 'x'; end if;`))
      expect(p, lista).toHaveLength(1)
      expect(p[0]).toMatch(/função "f"/)
    }
    expect(conferirAdminPrevisto(fn("if public.perfil_atual() <> 'financeiro' then return; end if;"))).toHaveLength(1)
    expect(
      conferirAdminPrevisto(fn("if public.perfil_atual() not in ('comercial', 'financeiro') then return; end if;")),
    ).toHaveLength(1)
    expect(
      conferirAdminPrevisto(fn('if public.eh_coordenacao() and not public.e_dela(p) then return; end if;')),
    ).toHaveLength(1)
  })

  it('aceita a coordenação na lista e o admin previsto', () => {
    const sql =
      fn("if not public.tem_perfil('{coordenacao,financeiro}') then return; end if;", 'a') +
      fn("if not public.tem_perfil_ou_admin('{financeiro}') then return; end if;", 'b') +
      fn("if coalesce(public.perfil_atual() not in ('coordenacao', 'financeiro'), true) then return; end if;", 'c') +
      fn('if public.eh_coordenacao() and not public.eh_admin() and not public.e_dela(p) then return; end if;', 'd') +
      fn('if not public.eh_coordenacao() and not public.e_dele(p) then return; end if;', 'e')
    expect(conferirAdminPrevisto(sql)).toEqual([])
  })

  it('vale a última versão; a retirada não conta; assinatura diferente é outra função', () => {
    const ruim = "if not public.tem_perfil('{financeiro}') then return; end if;"
    const boa = "if not public.tem_perfil_ou_admin('{financeiro}') then return; end if;"
    expect(conferirAdminPrevisto(fn(ruim) + fn(boa))).toEqual([])
    expect(conferirAdminPrevisto(fn(boa) + fn(ruim))).toHaveLength(1)
    expect(conferirAdminPrevisto(`${fn(ruim)}drop function public.f(uuid);`)).toEqual([])
    expect(conferirAdminPrevisto(fn(ruim) + fn(boa, 'f', 'p uuid, v numeric(14,2) default 0'))).toHaveLength(1)
  })

  it('exceção precisa de motivo e de uso', () => {
    const sql = fn("if not public.tem_perfil('{financeiro}') then return; end if;")
    expect(conferirAdminPrevisto(sql, { f: 'só decide o aviso' })).toEqual([])
    expect(conferirAdminPrevisto(sql, { f: ' ' }).length).toBeGreaterThan(0)
    expect(conferirAdminPrevisto(fn('return;'), { f: 'sobrou' })).toHaveLength(1)
  })
})

describe('escritas de teste nunca gravam', () => {
  const sql = `create table public.t (
    id uuid primary key default gen_random_uuid(),
    nome text not null,
    opcional text,
    gerada boolean generated always as (nome <> '') stored,
    criado_em timestamptz not null default now(),
    constraint c check (nome <> '')
  );
  create table public.so_padrao (id uuid primary key default gen_random_uuid(), nota text);`

  it('lê as colunas do create table (obrigatória, padrão, gerada), ignorando constraints', () => {
    const c = colunasDaTabela(sql, 't')
    expect([...c.keys()]).toEqual(['id', 'nome', 'opcional', 'gerada', 'criado_em'])
    expect(c.get('nome')).toEqual({ naoNula: true, padrao: false, gerada: false })
    expect(c.get('opcional').naoNula).toBe(false)
    expect(c.get('gerada').gerada).toBe(true)
    expect(c.get('criado_em').padrao).toBe(true)
  })

  it('aceita coluna obrigatória; recusa coluna que aceita nulo, gerada ou inexistente', () => {
    expect(conferirEscritasSeguras(sql, { tabela: 't', colunaNula: 'nome' })).toEqual([])
    expect(conferirEscritasSeguras(sql, { tabela: 't', colunaNula: 'opcional' })[0]).toMatch(/GRAVARIA/)
    expect(conferirEscritasSeguras(sql, { tabela: 't', colunaNula: 'gerada' })[0]).toMatch(/gerada/)
    expect(conferirEscritasSeguras(sql, { tabela: 't', colunaNula: 'zzz' })[0]).toMatch(/não existe/)
  })

  it('recusa inserção vazia numa tabela sem coluna obrigatória sem padrão, salvo insercao ou insercaoSegura', () => {
    const caso = { tabela: 'so_padrao', colunaNula: 'id' }
    expect(conferirEscritasSeguras(sql, caso).join(' ')).toMatch(/inserção vazia/)
    expect(conferirEscritasSeguras(sql, { ...caso, insercao: () => ({ id: 'x' }) })).toEqual([])
    expect(conferirEscritasSeguras(sql, { ...caso, insercaoSegura: 'chave repetida barra' })).toEqual([])
    expect(conferirEscritasSeguras(sql, { ...caso, insercaoSegura: ' ' }).join(' ')).toMatch(/inserção vazia/)
  })

  it('alteração com valor que fere restrição exige o motivo escrito e colunas que existem', () => {
    const caso = { tabela: 't', colunaNula: 'nome', alteracao: { zzz: 'x' } }
    expect(conferirEscritasSeguras(sql, caso).join(' ')).toMatch(/alteracaoSegura/)
    expect(conferirEscritasSeguras(sql, { ...caso, alteracaoSegura: 'o check barra' }).join(' ')).toMatch(
      /"zzz" da alteração não existe/,
    )
  })

  describe('alteração de teste precisa de um check em vigor que recuse o valor', () => {
    const comCheck = `create table public.m (
      id uuid primary key,
      caminho text,
      nota text,
      constraint m_caminho check (caminho is null or caminho like 'word/%')
    );`
    const caso = { tabela: 'm', colunaNula: 'id', alteracaoSegura: 'o check barra', alteracao: { caminho: 'fora/x' } }

    it('aceita valor que o check recusa (e não confere a colunaNula)', () => {
      expect(checksDaTabela(comCheck, 'm')).toEqual(["caminho is null or caminho like 'word/%'"])
      expect(conferirEscritasSeguras(comCheck, { ...caso, colunaNula: 'nota' })).toEqual([])
    })

    it('recusa coluna sem check (o teste aprovava qualquer coluna antes)', () => {
      const p = conferirEscritasSeguras(comCheck, { ...caso, alteracao: { nota: 'x' } })
      expect(p.join(' ')).toMatch(/nenhum check em vigor nas migrações cita "nota"/)
      expect(
        conferirEscritasSeguras(sql, {
          tabela: 't',
          colunaNula: 'nome',
          alteracaoSegura: 'x',
          alteracao: { opcional: 'fora' },
        }).join(' '),
      ).toMatch(/GRAVARIA/)
    })

    it('recusa valor que passa no like do check', () => {
      const p = conferirEscritasSeguras(comCheck, { ...caso, alteracao: { caminho: 'word/x.docx' } })
      expect(p.join(' ')).toMatch(/passa no check/)
    })

    it('check retirado depois (drop constraint) não conta; check novo por alter table conta', () => {
      const retirado = `${comCheck}\nalter table public.m drop constraint m_caminho;`
      expect(conferirEscritasSeguras(retirado, caso).join(' ')).toMatch(/nenhum check em vigor/)
      const afrouxado = `${retirado}\nalter table public.m add constraint m_caminho check (caminho is null or caminho like '%');`
      expect(conferirEscritasSeguras(afrouxado, caso).join(' ')).toMatch(/passa no check/)
      const outro = `${retirado}\nalter table m add constraint m_c2 check (caminho like 'word/%');`
      expect(conferirEscritasSeguras(outro, caso)).toEqual([])
    })
  })

  it('tabela que não está nas migrações é problema', () => {
    expect(conferirEscritasSeguras(sql, { tabela: 'fantasma', colunaNula: 'x' })[0]).toMatch(/não achei/)
  })

  it('todos os casos de tabela do repositório escrevem só em colunas obrigatórias', () => {
    const problemas = TABELAS.flatMap((c) => conferirEscritasSeguras(sqlTodo, c))
    expect(problemas, `\n${problemas.join('\n')}\n`).toEqual([])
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
