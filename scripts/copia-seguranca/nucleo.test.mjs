// Regras puras da cópia de segurança (T-10, C1): nomes, rotação, status, destino, sigilo e leitura do dump.
import { describe, expect, it } from 'vitest'
import { SQL_FALSO } from './falsos.mjs'
import {
  ajustarEstrutura,
  ajustarLinhaDeDados,
  checarDestino,
  compararContagens,
  contarLinhasDoDump,
  diaSP,
  escolherRemocao,
  extrairExtrasDoSistema,
  filtrarPapeis,
  GB,
  lerEnderecoDoBanco,
  lerNome,
  limparMensagem,
  nomeDaCopia,
  nomeSeguroNoPacote,
  normalizarNome,
  REF_HOMOLOGACAO,
  REF_PRODUCAO,
  resumirStatus,
  somarDias,
  sqlDeContagem,
  sqlDoRealtime,
} from './nucleo.mjs'

/** Meio-dia em São Paulo (15h UTC) do dia informado. */
const sp = (dia, hora = '12:00') => new Date(`${dia}T${hora}:00-03:00`)
const chave = (origem, dia, hhmm = '0300') => `${origem}/prime-copia-${origem}-${dia}-${hhmm}.cifrado`
const diarias = (origem, ultimoDia, n) =>
  Array.from({ length: n }, (_, i) => ({ chave: chave(origem, somarDias(ultimoDia, -i)), bytes: 100 }))

describe('nomes (R10)', () => {
  it('segue o padrão com hora de São Paulo e não leva dado nenhum', () => {
    const n = nomeDaCopia('producao', new Date('2026-12-10T02:30:07Z')) // 23:30:07 do dia 9 em São Paulo
    expect(n).toBe('producao/prime-copia-producao-2026-12-09-233007.cifrado')
    expect(n).toMatch(/^(producao|homologacao)\/prime-copia-(producao|homologacao)-\d{4}-\d{2}-\d{2}-\d{6}\.cifrado$/)
  })

  it('duas execuções no mesmo minuto têm nomes diferentes; o formato antigo (sem segundos) continua valendo', () => {
    const a = nomeDaCopia('producao', new Date('2026-12-09T06:00:01Z'))
    const b = nomeDaCopia('producao', new Date('2026-12-09T06:00:59Z'))
    expect(a).not.toBe(b)
    expect(lerNome(a).carimbo < lerNome(b).carimbo).toBe(true)
    expect(lerNome('producao/prime-copia-producao-2026-12-09-0300.cifrado')).toMatchObject({
      carimbo: '2026-12-09-030000',
    })
    expect(lerNome('producao/prime-copia-producao-2026-12-09-030075.cifrado')).toBeNull()
  })

  it('lê só nomes do programa e da mesma origem na pasta e no nome', () => {
    expect(lerNome(chave('producao', '2026-12-09'))).toMatchObject({
      origem: 'producao',
      dia: '2026-12-09',
      mes: '2026-12',
    })
    expect(lerNome('producao/prime-copia-homologacao-2026-12-09-0300.cifrado')).toBeNull()
    expect(lerNome('producao/outro-arquivo.cifrado')).toBeNull()
    expect(lerNome('producao/prime-copia-producao-2026-13-09-0300.cifrado')).toBeNull()
    expect(lerNome('producao/prime-copia-producao-2026-12-09-0300.cifrado.parcial')).toBeNull()
  })

  it('aceita o nome com ou sem a pasta', () => {
    const c = chave('homologacao', '2026-12-09')
    expect(normalizarNome(c)).toBe(c)
    expect(normalizarNome(c.split('/')[1])).toBe(c)
    expect(normalizarNome('../segredo.txt')).toBeNull()
  })

  it('não aceita origem desconhecida', () => {
    expect(() => nomeDaCopia('teste', new Date())).toThrow(/Origem desconhecida/)
  })
})

describe('rotação (D3)', () => {
  const hoje = sp('2026-12-09')

  it('60 cópias diárias: mantém as 30 mais recentes e a mais recente de cada mês', () => {
    const lista = diarias('producao', '2026-12-09', 60) // 11/10 a 09/12
    const remover = escolherRemocao(lista, 'producao', hoje, { protegida: lista[0].chave })
    const mantidas = lista.filter((o) => !remover.includes(o.chave)).map((o) => lerNome(o.chave).dia)
    expect(mantidas).toHaveLength(31)
    expect(mantidas).toContain('2026-11-10') // 30º dia
    expect(mantidas).not.toContain('2026-11-09')
    expect(mantidas).toContain('2026-10-31') // a mais recente de outubro
    expect(mantidas).not.toContain('2026-10-30')
    expect(remover).toHaveLength(29)
  })

  it('virada de ano (31/12 → 01/01): dezembro e novembro do ano anterior contam como meses recentes', () => {
    const lista = diarias('producao', '2027-01-05', 80) // 18/10/2026 a 05/01/2027
    const remover = escolherRemocao(lista, 'producao', sp('2027-01-05'))
    const mantidas = new Set(lista.filter((o) => !remover.includes(o.chave)).map((o) => lerNome(o.chave).dia))
    expect(mantidas.has('2026-12-07')).toBe(true) // dentro dos 30 dias
    expect(mantidas.has('2026-12-06')).toBe(false)
    expect(mantidas.has('2026-11-30')).toBe(true)
    expect(mantidas.has('2026-10-31')).toBe(true)
    expect(mantidas.size).toBe(32)
  })

  it('guarda uma por mês por 12 meses e remove a do 13º mês', () => {
    const mensais = Array.from({ length: 14 }, (_, i) => {
      const d = new Date(Date.UTC(2026, 11 - i, 15))
      return { chave: chave('producao', d.toISOString().slice(0, 10)), bytes: 1 }
    })
    const remover = escolherRemocao(mensais, 'producao', sp('2026-12-20'))
    expect(remover.map((c) => lerNome(c).mes).sort()).toEqual(['2025-11', '2025-12'])
  })

  it('dia sem cópia e duas cópias no mesmo dia', () => {
    const lista = [
      { chave: chave('producao', '2026-12-09', '0300') },
      { chave: chave('producao', '2026-12-09', '1500') },
      { chave: chave('producao', '2026-12-07') }, // 08 sem cópia
      { chave: chave('producao', '2026-09-10', '0100') },
      { chave: chave('producao', '2026-09-10', '0200') },
    ]
    const remover = escolherRemocao(lista, 'producao', hoje)
    expect(remover).toEqual([chave('producao', '2026-09-10', '0100')])
  })

  it('com uma só cópia, lista vazia ou lista sem a cópia nova: não remove nada', () => {
    const velha = { chave: chave('producao', '2024-01-01') }
    expect(escolherRemocao([velha], 'producao', hoje)).toEqual([])
    expect(escolherRemocao([], 'producao', hoje)).toEqual([])
    expect(escolherRemocao(null, 'producao', hoje)).toEqual([])
    const lista = [velha, { chave: chave('producao', '2024-02-01') }]
    expect(escolherRemocao(lista, 'producao', hoje, { protegida: chave('producao', '2026-12-09') })).toEqual([])
  })

  it('nunca remove a mais recente, mesmo velha', () => {
    const lista = [{ chave: chave('producao', '2024-01-01') }, { chave: chave('producao', '2023-01-01') }]
    expect(escolherRemocao(lista, 'producao', hoje)).toEqual([chave('producao', '2023-01-01')])
  })

  it('arquivo com outro nome e cópias da outra origem nunca são tocados', () => {
    const lista = [
      ...diarias('producao', '2026-12-09', 3),
      { chave: chave('homologacao', '2020-01-01') },
      { chave: 'producao/prime-copia-producao-2020-01-01-0300.cifrado.bak' },
      { chave: 'producao/anotacoes.txt' },
      { chave: chave('producao', '2020-01-01') },
    ]
    expect(escolherRemocao(lista, 'producao', hoje)).toEqual([chave('producao', '2020-01-01')])
  })
})

describe('status', () => {
  const lista = (dia) => [{ chave: chave('producao', dia), bytes: 2_000_000 }]

  it('última cópia com 1 e 2 dias não avisa; com 3 dias avisa (fuso de São Paulo)', () => {
    expect(resumirStatus(lista('2026-12-08'), sp('2026-12-09')).avisos).toEqual([])
    expect(resumirStatus(lista('2026-12-07'), sp('2026-12-09')).avisos).toEqual([])
    const r = resumirStatus(lista('2026-12-06'), sp('2026-12-09'))
    expect(r.origens.producao.ultima.idadeDias).toBe(3)
    expect(r.avisos.join()).toMatch(/3 dias/)
  })

  it('conta o dia pelo relógio de São Paulo, não pelo UTC', () => {
    // 01:00 UTC do dia 10 ainda é dia 9 em São Paulo
    const agora = new Date('2026-12-10T01:00:00Z')
    expect(diaSP(agora)).toBe('2026-12-09')
    expect(resumirStatus(lista('2026-12-09'), agora).origens.producao.ultima.idadeDias).toBe(0)
  })

  it('sem cópia da produção avisa', () => {
    const r = resumirStatus([{ chave: chave('homologacao', '2026-12-09'), bytes: 1 }], sp('2026-12-09'))
    expect(r.origens.producao.ultima).toBeNull()
    expect(r.avisos.join()).toMatch(/nenhuma cópia da produção/)
  })

  it('avisa a partir de 8 GB ocupados e soma quantidade e espaço por origem', () => {
    const muitas = diarias('producao', '2026-12-09', 4).map((o) => ({ ...o, bytes: 2 * GB }))
    const r = resumirStatus(muitas, sp('2026-12-09'))
    expect(r.origens.producao).toMatchObject({ quantidade: 4, bytes: 8 * GB })
    expect(r.avisos.join()).toMatch(/limite gratuito de 10 GB/)
    const abaixo = muitas.map((o) => ({ ...o, bytes: 1.99 * GB }))
    expect(resumirStatus(abaixo, sp('2026-12-09')).avisos).toEqual([])
  })
})

describe('destino da restauração (R7)', () => {
  const ref = 'abcdefghijklmnopqrst'

  it('recusa produção como destino, de qualquer origem', () => {
    for (const origem of ['producao', 'homologacao'])
      expect(checarDestino({ origem, destino: REF_PRODUCAO, refDoEndereco: REF_PRODUCAO }).ok).toBe(false)
  })

  it('recusa a homologação para cópia da produção', () => {
    const r = checarDestino({ origem: 'producao', destino: REF_HOMOLOGACAO, refDoEndereco: REF_HOMOLOGACAO })
    expect(r).toMatchObject({ ok: false })
    expect(r.motivo).toMatch(/dado real/)
  })

  it('aceita projeto novo, só se o endereço for do mesmo projeto', () => {
    expect(checarDestino({ origem: 'producao', destino: ref, refDoEndereco: ref })).toEqual({ ok: true })
    expect(checarDestino({ origem: 'producao', destino: ref, refDoEndereco: REF_PRODUCAO }).ok).toBe(false)
    expect(checarDestino({ origem: 'producao', destino: 'curto', refDoEndereco: 'curto' }).ok).toBe(false)
  })
})

describe('endereço do banco', () => {
  it('lê o endereço direto e o do pooler, sem pôr nada em argumento', () => {
    const senha = 'x%40y'
    const direto = lerEnderecoDoBanco(
      `postgresql://postgres:${senha}@db.${REF_PRODUCAO}.supabase.co:5432/postgres`,
      'V',
    )
    expect(direto.ref).toBe(REF_PRODUCAO)
    expect(direto.ambiente).toMatchObject({ PGUSER: 'postgres', PGPASSWORD: 'x@y', PGSSLMODE: 'require' })
    const pooler = lerEnderecoDoBanco(
      `postgres://postgres.${REF_HOMOLOGACAO}:abc@aws-0-us-east-1.pooler.supabase.com:6543/postgres`,
      'V',
    )
    expect(pooler.ref).toBe(REF_HOMOLOGACAO)
    expect(pooler.ambiente.PGPORT).toBe('6543')
  })

  it('mensagens de endereço inválido citam o nome da variável, nunca o valor', () => {
    const valor = 'postgresql://postgres:segredo123@servidor-qualquer.com/postgres'
    for (const v of [valor, 'lixo-segredo123', 'postgresql://servidor-sem-usuario.com/x']) {
      try {
        lerEnderecoDoBanco(v, 'COPIA_BANCO_URL')
        throw new Error('deveria falhar')
      } catch (e) {
        expect(e.message).toMatch(/COPIA_BANCO_URL/)
        expect(e.message).not.toMatch(/segredo123|servidor-/)
      }
    }
  })
})

describe('limparMensagem (R11)', () => {
  it('apaga segredos, endereços, servidores, IPs e assinaturas', () => {
    const segredo = 'Senha-Muito-Secreta-1'
    const texto =
      `falhou com ${segredo} e ${encodeURIComponent('a b/c+d')} ` +
      'connection to server at "aws-0-sa-east-1.pooler.supabase.com" (54.94.1.2), port 5432 ' +
      'https://conta.r2.cloudflarestorage.com/pasta/x?X-Amz-Signature=abc123 ' +
      'Authorization: AWS4-HMAC-SHA256 Credential=CHAVE/20261209/auto/s3/aws4_request ' +
      'password=outra'
    const limpo = limparMensagem(texto, [segredo, 'a b/c+d'])
    for (const proibido of [
      segredo,
      'a%20b',
      'pooler.supabase.com',
      '54.94.1.2',
      'X-Amz',
      'CHAVE/2026',
      'outra',
      'https://',
    ])
      expect(limpo).not.toContain(proibido)
    expect(limpo).toContain('falhou com ***')
  })

  it('corta mensagens longas', () => {
    expect(limparMensagem('a'.repeat(2000)).length).toBeLessThanOrEqual(601)
  })
})

describe('conteúdo do banco', () => {
  it('tira papéis reservados do Supabase e mantém os nossos', () => {
    const r = filtrarPapeis(SQL_FALSO.papeis)
    expect(r).toContain('CREATE ROLE "relatorios";')
    expect(r).toContain('ALTER ROLE "relatorios" WITH NOLOGIN;')
    expect(r).not.toMatch(/"postgres"|"authenticated"|supabase_admin/)
  })

  it('esquema pode já existir no projeto novo', () => {
    expect(ajustarEstrutura('CREATE SCHEMA "public";\nCREATE SCHEMA IF NOT EXISTS "x";')).toBe(
      'CREATE SCHEMA IF NOT EXISTS "public";\nCREATE SCHEMA IF NOT EXISTS "x";',
    )
  })

  it('comenta o que o usuário postgres não pode rodar num projeto novo (privilégios do supabase_admin etc.)', () => {
    const linhas = ajustarEstrutura(SQL_FALSO.estrutura).split('\n')
    const ativa = (trecho) => linhas.find((l) => l.includes(trecho))
    expect(ativa('FOR ROLE "supabase_admin"')).toMatch(/^-- ALTER DEFAULT PRIVILEGES/)
    expect(ativa('FOR ROLE "postgres"')).toMatch(/^ALTER DEFAULT PRIVILEGES/) // o próprio postgres pode
    expect(ativa('transaction_timeout')).toMatch(/^-- /)
    expect(ativa('ALTER PUBLICATION')).toMatch(/^-- /) // as tabelas do Realtime entram por realtime.sql
    expect(ativa('COMMENT ON SCHEMA')).toMatch(/^-- /)
    expect(ativa('CREATE TABLE')).toMatch(/^CREATE TABLE/)
    expect(ajustarLinhaDeDados('SET transaction_timeout = 0;')).toBe('-- SET transaction_timeout = 0;')
    expect(ajustarLinhaDeDados('p1\tFernanda')).toBe('p1\tFernanda')
  })

  it('do Storage guarda as políticas (sem colidir) e só os gatilhos nossos, nunca os nativos do Supabase', () => {
    const r = extrairExtrasDoSistema(SQL_FALSO.sistema)
    expect(r).toContain('DROP POLICY IF EXISTS "modelos_leitura" ON "storage"."objects";')
    expect(r).toContain('CREATE POLICY "modelos_leitura"')
    expect(r).not.toContain('CREATE TABLE')
    expect(r).not.toContain('update_objects_updated_at')
    expect(r).toContain('CREATE OR REPLACE TRIGGER "objetos_marcam"')
    expect(extrairExtrasDoSistema(SQL_FALSO.sistema.replace(/\n/g, '\r\n'))).toContain('"objetos_marcam"')
  })

  it('religa as tabelas ao Realtime sem erro se já estiverem lá', () => {
    const sql = sqlDoRealtime(['public.avisos', 'public.jobs'])
    expect(sql).toContain('create publication supabase_realtime')
    expect(sql).toContain('alter publication supabase_realtime add table "public"."avisos"')
    expect(sql).toContain("schemaname = 'public' and tablename = 'jobs'")
    expect(sqlDoRealtime([])).not.toContain('add table')
  })

  it('conta as linhas de cada tabela no formato COPY', () => {
    expect(contarLinhasDoDump(SQL_FALSO.dados.split('\n'))).toEqual({
      'auth.users': 2,
      'public.pessoas': 3,
      'public.vazia': 0,
    })
    expect(() => contarLinhasDoDump(['COPY "public"."x" ("a") FROM stdin;', 'linha'])).toThrow(/incompleto/)
  })

  it('consulta de contagem com nomes entre aspas e compara', () => {
    expect(sqlDeContagem(['public.pessoas', 'auth.users'])).toBe(
      `select 'public.pessoas', count(*) from "public"."pessoas"\nunion all\nselect 'auth.users', count(*) from "auth"."users";`,
    )
    expect(compararContagens({ 'public.a': 1, 'public.b': 2 }, { 'public.a': 1, 'public.b': 3 })).toEqual([
      'public.b: 2 na cópia, 3 no destino',
    ])
    expect(compararContagens({ 'public.a': 1 }, {})).toEqual(['public.a: não encontrada no destino'])
  })

  it('só nomes conhecidos dentro do pacote', () => {
    expect(nomeSeguroNoPacote('banco/dados.sql')).toBe(true)
    expect(nomeSeguroNoPacote('arquivos/000001')).toBe(true)
    for (const n of ['../x', '/etc/passwd', 'banco/../../x.sql', 'C:\\x', 'arquivos/1', 'outro.txt'])
      expect(nomeSeguroNoPacote(n)).toBe(false)
  })
})
