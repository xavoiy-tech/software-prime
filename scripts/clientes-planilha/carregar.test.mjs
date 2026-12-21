import { existsSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import * as dominio from '../../src/domain/importacao/clientesDaPlanilha.ts'
import { REF_HOMOLOGACAO, REF_PRODUCAO } from '../dados-teste/trava.mjs'
import {
  conferirLocal,
  executar,
  lerArgumentos,
  montarComando,
  pastasDoProjeto,
  RAIZ,
  Recusa,
  rodarSql,
} from './carregar.mjs'
import { CHAVES_DAS_CONTAGENS } from './sql.mjs'
import { linhaFicticia, xlsxFicticio } from './xlsx-ficticio.mjs'

// Planilha inventada; os textos "secretos" provam que nenhum valor de célula aparece na saída.
const SEGREDOS = ['Empresa Secreta', 'Contato Secreto', 'Rua Secreta', 'obs-secreta', '11999998888', 'segredo@x.com']
const planilha = xlsxFicticio([
  linhaFicticia({
    empresa: 'Empresa Secreta',
    contato: 'Contato Secreto',
    endereco: 'Rua Secreta',
    email: 'segredo@x.com',
    telefone: { n: '11999998888' },
    prazo: '15 dias',
    forma: 'Depósito',
    simplesVersao: { n: '30' },
    simplesTraducao: { n: '25' },
    obs: 'obs-secreta',
  }),
  linhaFicticia({ empresa: 'Outra Empresa Secreta', prazo: 'mensal', revisao: { n: '0.05' } }),
  linhaFicticia({ ramo: 'linha sem nome' }),
])
const ARQUIVO = join(tmpdir(), 'planilha-ficticia.xlsx')
const contagens = `CONTAGENS ${CHAVES_DAS_CONTAGENS.map((k) => `${k}=2`).join(' ')}`

async function rodarCarregador(argv, extra = {}) {
  const saida = []
  const chamadas = []
  const codigo = await executar(argv, {
    escrever: (t) => saida.push(t),
    escreverErro: (t) => saida.push(t),
    lerArquivo: () => planilha,
    existe: () => true,
    dominio,
    hoje: '2026-12-21',
    rodar: (sql) => {
      chamadas.push(sql)
      return { status: 0, saida: `[{"resultado":"${contagens}"}]` }
    },
    ...extra,
  })
  return { codigo, texto: saida.join('\n'), chamadas }
}

function semSegredo(texto) {
  for (const s of SEGREDOS) expect(texto).not.toContain(s)
}

describe('argumentos e travas (antes de qualquer conexão)', () => {
  it('modos', () => {
    expect(lerArgumentos(['a.xlsx'])).toMatchObject({ arquivo: 'a.xlsx', modo: 'conferir' })
    expect(lerArgumentos(['a.xlsx', '--simular'])).toMatchObject({ modo: 'simular' })
    expect(lerArgumentos(['a.xlsx', '--gravar', '--confirmo', 'homologacao', '--aceito-outros-clientes', '4'])).toEqual(
      { arquivo: 'a.xlsx', modo: 'gravar', outrosAceitos: 4, confirmo: 'homologacao' },
    )
  })
  it('recusa produção, --linked, --remote e outros alvos', () => {
    for (const argv of [
      ['a.xlsx', '--linked'],
      ['a.xlsx', '--remote'],
      [`a.xlsx`, `--remote=${REF_PRODUCAO}`],
      ['a.xlsx', '--producao'],
      ['a.xlsx', '--db-url', 'postgres://x'],
      [REF_PRODUCAO],
    ])
      expect(() => lerArgumentos(argv)).toThrow(Recusa)
  })
  it('gravar exige a confirmação; confirmação sem gravar é recusada', () => {
    expect(() => lerArgumentos(['a.xlsx', '--gravar'])).toThrow('--confirmo homologacao')
    expect(() => lerArgumentos(['a.xlsx', '--gravar', '--confirmo', 'producao'])).toThrow(Recusa)
    expect(() => lerArgumentos(['a.xlsx', '--simular', '--confirmo', 'homologacao'])).toThrow(Recusa)
    expect(() => lerArgumentos(['a.xlsx', '--simular', '--gravar'])).toThrow(Recusa)
    expect(() =>
      lerArgumentos(['a.xlsx', '--gravar', '--confirmo', 'homologacao', '--aceito-outros-clientes', 'x']),
    ).toThrow(Recusa)
    expect(() => lerArgumentos([])).toThrow(Recusa)
  })
  it('comando montado: só a ref da homologação, nunca --linked nem a produção', () => {
    const c = montarComando('C:/tmp/prime-carga-abc.sql')
    expect(c).toBe(`npx supabase db query --remote=${REF_HOMOLOGACAO} --yes -f "C:/tmp/prime-carga-abc.sql"`)
    expect(c).not.toContain('--linked')
    expect(c).not.toContain(REF_PRODUCAO)
    expect(() => montarComando('x.sql', REF_PRODUCAO)).toThrow(Recusa)
    expect(() => montarComando('x".sql')).toThrow(Recusa)
  })
  it('planilha dentro do projeto só em dados/', () => {
    expect(() => conferirLocal(join(RAIZ, 'planilha.xlsx'))).toThrow('fora de dados/')
    expect(() => conferirLocal(join(RAIZ, 'referencias', 'planilhas', 'c.xlsx'))).toThrow(Recusa)
    expect(() => conferirLocal(join(RAIZ, 'dados', 'clientes.xlsx'))).not.toThrow()
    expect(() => conferirLocal(join(tmpdir(), 'anexo.xlsx'))).not.toThrow()
    expect(() => conferirLocal(join(tmpdir(), 'anexo.csv'))).toThrow('.xlsx')
  })
  it('numa worktree, a pasta principal do projeto também conta', () => {
    // Caminhos absolutos da própria máquina (Windows ou Linux do CI): nada de letra de unidade fixa.
    const proj = join(tmpdir(), 'proj-ficticio')
    const raiz = join(proj, '.claude', 'worktrees', 'agente-1')
    expect(pastasDoProjeto(raiz)).toEqual([resolve(raiz), resolve(proj)])
    expect(() => conferirLocal(join(proj, 'referencias', 'c.xlsx'), { raiz })).toThrow(Recusa)
    expect(() => conferirLocal(join(proj, 'dados', 'c.xlsx'), { raiz })).not.toThrow()
    expect(() => conferirLocal(join(raiz, 'dados', 'c.xlsx'), { raiz })).not.toThrow()
    expect(() => conferirLocal(join(raiz, 'c.xlsx'), { raiz })).toThrow(Recusa)
    expect(() => conferirLocal(join(proj, 'c.xlsx').toUpperCase(), { raiz, windows: true })).toThrow(Recusa)
  })
  it('não usa verificarSemDadoReal (a carga grava origem planilha de propósito)', () => {
    for (const f of ['carregar.mjs', 'sql.mjs', 'ler-xlsx.mjs'])
      expect(readFileSync(join(RAIZ, 'scripts', 'clientes-planilha', f), 'utf8')).not.toContain('verificarSemDadoReal')
  })
})

describe('fluxo do carregador (planilha inventada, banco falso)', () => {
  it('conferir: só contagens, sem conectar', async () => {
    const r = await rodarCarregador([ARQUIVO])
    expect(r.codigo).toBe(0)
    expect(r.chamadas).toHaveLength(0)
    expect(r.texto).toContain('Linhas com dado: 3 · entrariam: 2 · recusadas: 1')
    expect(r.texto).toContain('recusas por motivo: sem-nome 1')
    expect(r.texto).toContain('Condição: d15 1 · mensal 1')
    expect(r.texto).toContain('simples/versao/lauda 1')
    expect(r.texto).toContain('revisao/-/palavra 1')
    semSegredo(r.texto)
  })
  it('simular: SQL com rollback; saída só com as contagens', async () => {
    const r = await rodarCarregador([ARQUIVO, '--simular'])
    expect(r.codigo).toBe(0)
    expect(r.chamadas).toHaveLength(1)
    expect(r.chamadas[0].replace(/--[^\n]*/g, '')).toMatch(/rollback;\s*$/)
    expect(r.chamadas[0]).toContain('Empresa Secreta') // o SQL leva o dado (só para o arquivo temporário)
    expect(r.texto).toContain('simulação, tudo desfeito no fim')
    expect(r.texto).toContain('inseridos agora: 2')
    semSegredo(r.texto)
  })
  it('gravar: SQL com commit e o número aceito', async () => {
    const r = await rodarCarregador([ARQUIVO, '--gravar', '--confirmo', 'homologacao', '--aceito-outros-clientes', '0'])
    expect(r.codigo).toBe(0)
    expect(r.chamadas[0].replace(/--[^\n]*/g, '')).toMatch(/commit;\s*$/)
    expect(r.texto).toContain('Homologação (gravado):')
  })
  it('erro do banco com valor na mensagem: mostra só código e restrição', async () => {
    const r = await rodarCarregador([ARQUIVO, '--simular'], {
      rodar: () => ({
        status: 1,
        saida: 'ERROR: value too long: Empresa Secreta / 11999998888 violates constraint "clientes_x" (SQLSTATE 22001)',
      }),
    })
    expect(r.codigo).toBe(1)
    expect(r.texto).toContain('erro do banco 22001 (restrição clientes_x)')
    semSegredo(r.texto)
  })
  it('gravar sem erro e sem a linha de contagens: não diz que nada foi gravado', async () => {
    const r = await rodarCarregador([ARQUIVO, '--gravar', '--confirmo', 'homologacao'], {
      rodar: () => ({ status: 0, saida: 'saída inesperada com Empresa Secreta' }),
    })
    expect(r.codigo).toBe(1)
    expect(r.texto).toContain('não dá para saber se a carga foi gravada')
    expect(r.texto).not.toMatch(/nada foi gravado/)
    semSegredo(r.texto)
  })
  it('gravar que falha sem código do banco: manda conferir em vez de afirmar que nada foi gravado', async () => {
    const r = await rodarCarregador([ARQUIVO, '--gravar', '--confirmo', 'homologacao'], {
      rodar: () => ({ status: 1, saida: 'conexão caiu' }),
    })
    expect(r.texto).toContain('não dá para saber se a carga foi gravada')
    expect(r.texto).not.toMatch(/nada foi gravado/)
  })
  it('simular sem a linha de contagens: nada gravado (é sempre desfeita)', async () => {
    const r = await rodarCarregador([ARQUIVO, '--simular'], { rodar: () => ({ status: 0, saida: '' }) })
    expect(r.codigo).toBe(1)
    expect(r.texto).toContain('nada foi gravado (a simulação é sempre desfeita)')
  })
  it('erro inesperado com valor na mensagem: mostra só o tipo', async () => {
    const r = await rodarCarregador([ARQUIVO], {
      dominio: {
        ...dominio,
        mapearPlanilha: () => {
          throw new TypeError('falhou em Empresa Secreta, Rua Secreta')
        },
      },
    })
    expect(r.codigo).toBe(1)
    expect(r.texto).toContain('Falha inesperada (TypeError)')
    semSegredo(r.texto)
  })
  it('arquivo dentro do projeto fora de dados/ é recusado antes de ler', async () => {
    let leu = false
    const r = await rodarCarregador([join(RAIZ, 'clientes.xlsx'), '--simular'], {
      lerArquivo: () => {
        leu = true
        return planilha
      },
    })
    expect(r.codigo).toBe(1)
    expect(leu).toBe(false)
    expect(r.texto).toContain('fora de dados/')
  })
})

describe('rodarSql', () => {
  it('grava o SQL num arquivo temporário, roda o comando fixo e apaga o arquivo (também em erro)', () => {
    let arquivo = null
    let comando = null
    const r = rodarSql('select 1;', {
      executar: (c) => {
        comando = c
        arquivo = /-f "([^"]+)"/.exec(c)[1]
        expect(readFileSync(arquivo, 'utf8')).toBe('select 1;')
        return { status: 0, stdout: 'ok', stderr: '' }
      },
    })
    expect(r).toEqual({ status: 0, saida: 'ok' })
    expect(comando).toContain(`--remote=${REF_HOMOLOGACAO}`)
    expect(existsSync(arquivo)).toBe(false)

    expect(() =>
      rodarSql('select 2;', {
        executar: (c) => {
          arquivo = /-f "([^"]+)"/.exec(c)[1]
          throw new Error('falhou')
        },
      }),
    ).toThrow('falhou')
    expect(existsSync(arquivo)).toBe(false)
  })
})
