import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { REF_HOMOLOGACAO, REF_PRODUCAO, URL_DESCARTAVEL, URL_HOMOLOGACAO } from '../dados-teste/trava.mjs'
import { desfazTudo, recusaDoAlvo } from './rodar.mjs'

const codificar = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url')
const jwt = (ref, role) => `x.${codificar({ ref, role })}.assinatura-de-teste`

describe('teste:banco só roda no banco descartável do CI (T-187)', () => {
  const local = { VITE_SUPABASE_URL: URL_DESCARTAVEL, VITE_SUPABASE_ANON_KEY: jwt(undefined, 'anon') }
  it('aceita o banco local no CI', () => {
    expect(recusaDoAlvo({ valores: local }, true)).toBeNull()
  })
  it('recusa fora do CI, sem o arquivo, na homologação e na produção', () => {
    expect(recusaDoAlvo({ valores: local }, false)).toMatch(/só roda no CI/)
    expect(recusaDoAlvo({ erro: 'Não encontrei o arquivo .env.homologacao' }, true)).toMatch(/env\.homologacao/)
    const hml = { VITE_SUPABASE_URL: URL_HOMOLOGACAO, VITE_SUPABASE_ANON_KEY: jwt(REF_HOMOLOGACAO, 'anon') }
    expect(recusaDoAlvo({ valores: hml }, true)).toMatch(/homologação, que guarda dados reais/)
    const prod = {
      VITE_SUPABASE_URL: `https://${REF_PRODUCAO}.supabase.co`,
      VITE_SUPABASE_ANON_KEY: jwt(REF_PRODUCAO, 'anon'),
    }
    expect(recusaDoAlvo({ valores: prod }, true)).toMatch(/produção/)
  })
  it('o comando não aponta para nenhum projeto remoto', () => {
    const codigo = readFileSync(new URL('./rodar.mjs', import.meta.url), 'utf8')
    expect(codigo).not.toMatch(/--remote|--linked/)
  })
})

describe('teste:banco só roda SQL que se desfaz', () => {
  it('aceita begin ... rollback', () => {
    expect(desfazTudo('-- x\nbegin;\nselect 1;\nrollback;\n')).toBe(true)
  })
  it('recusa sem rollback, com commit ou sem begin', () => {
    expect(desfazTudo('begin;\nselect 1;\ncommit;\n')).toBe(false)
    expect(desfazTudo('begin;\nselect 1;\n')).toBe(false)
    expect(desfazTudo('select 1;\nrollback;\n')).toBe(false)
    expect(desfazTudo('begin;\nrollback;\ncommit;\n')).toBe(false)
  })
  it('o teste das funções do orçamento se desfaz', () => {
    expect(desfazTudo(readFileSync(new URL('./orcamento-funcoes.sql', import.meta.url), 'utf8'))).toBe(true)
  })
  it('o teste dos avisos se desfaz', () => {
    expect(desfazTudo(readFileSync(new URL('./avisos.sql', import.meta.url), 'utf8'))).toBe(true)
  })
  it('o teste da aprovação se desfaz', () => {
    expect(desfazTudo(readFileSync(new URL('./aprovacao.sql', import.meta.url), 'utf8'))).toBe(true)
  })
  it('o teste dos avisos ao financeiro se desfaz', () => {
    expect(desfazTudo(readFileSync(new URL('./avisos-ao-financeiro.sql', import.meta.url), 'utf8'))).toBe(true)
  })

  it('o teste do aviso dos já aprovados se desfaz, e a migração que ele inclui não confirma nada', () => {
    const ler = (caminho) => readFileSync(new URL(caminho, import.meta.url), 'utf8')
    expect(desfazTudo(ler('./aviso-dos-aprovados.sql'))).toBe(true)
    const migracao = ler('../../supabase/migrations/20261230130000_aviso_dos_ja_aprovados.sql')
    expect(migracao.replace(/--[^\n]*/g, '')).not.toMatch(/\bcommit\b|\brollback\b|\bupdate\s+public|\bdelete\s+from/i)
  })
  it('o teste do imposto padrão se desfaz', () => {
    expect(desfazTudo(readFileSync(new URL('./imposto-padrao.sql', import.meta.url), 'utf8'))).toBe(true)
  })
  it('o teste do executor que não troca depois de começar se desfaz', () => {
    expect(desfazTudo(readFileSync(new URL('./executor-travado.sql', import.meta.url), 'utf8'))).toBe(true)
  })
  it('o teste da mudança no pedido se desfaz', () => {
    expect(desfazTudo(readFileSync(new URL('./mudanca-do-job.sql', import.meta.url), 'utf8'))).toBe(true)
  })
})
