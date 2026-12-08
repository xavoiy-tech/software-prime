// Guarda do "Ver como" (T-102): toda função do banco chamada pelo sistema (`.rpc('...')`) precisa estar classificada
// como leitura ou gravação em src/domain/verComo.ts. Função nova sem classificação faz este teste falhar, para que
// ninguém esqueça de decidir se ela pode rodar com o modo ligado.
import { describe, expect, it } from 'vitest'
import { FUNCOES_DE_GRAVACAO, FUNCOES_DE_LEITURA } from './verComo'

/** Texto de todos os .ts/.tsx de src/, fora testes e os tipos gerados do banco. */
const CODIGO = import.meta.glob<string>(['../**/*.{ts,tsx}', '!../**/*.test.{ts,tsx}', '!../lib/database.types.ts'], {
  eager: true,
  query: '?raw',
  import: 'default',
})

/** Nomes das funções chamadas com `.rpc(...)`; chamada sem nome escrito no texto vira `?<trecho>`. */
function funcoesChamadas(texto: string): string[] {
  const nomes: string[] = []
  for (const m of texto.matchAll(/\.rpc\s*(?:<[^>]*>)?\s*\(\s*([^,)\s]*)/g)) {
    const literal = /^(['"`])([A-Za-z0-9_]+)\1$/.exec(m[1])
    nomes.push(literal ? literal[2] : `?${m[1]}`)
  }
  return nomes
}

describe('extrator das funções chamadas', () => {
  it('acha o nome em aspas simples, duplas, crase, com tipo e quebra de linha', () => {
    const exemplo = [
      "await supabase.rpc('salvar_x', { a: 1 })",
      'supabase.rpc("ler_y")',
      'supabase.rpc(`z_w`, args)',
      "supabase.rpc<Tipo>(\n  'com_quebra',\n  {})",
      "supabase.rpc( 'com_espaco' )",
    ].join('\n')
    expect(funcoesChamadas(exemplo)).toEqual(['salvar_x', 'ler_y', 'z_w', 'com_quebra', 'com_espaco'])
  })

  it('chamada com nome em variável não passa despercebida', () => {
    expect(funcoesChamadas('supabase.rpc(nome, args)')).toEqual(['?nome'])
  })

  it('uma função nova sem classificação é apontada', () => {
    const classificadas = new Set<string>([...FUNCOES_DE_LEITURA, ...FUNCOES_DE_GRAVACAO])
    const novas = funcoesChamadas("supabase.rpc('funcao_nova_sem_classificar')").filter((n) => !classificadas.has(n))
    expect(novas).toEqual(['funcao_nova_sem_classificar'])
  })
})

describe('toda função do banco chamada está classificada para o Ver como', () => {
  const chamadas = new Map<string, string[]>()
  for (const [arquivo, texto] of Object.entries(CODIGO)) {
    for (const nome of funcoesChamadas(texto)) {
      chamadas.set(nome, [...(chamadas.get(nome) ?? []), arquivo.replace(/^\.\.\//, 'src/')])
    }
  }

  it('encontra as chamadas (o extrator funciona no código real)', () => {
    expect(chamadas.size).toBeGreaterThan(10)
  })

  it('cada função chamada está em exatamente uma lista', () => {
    const leitura = new Set<string>(FUNCOES_DE_LEITURA)
    const gravacao = new Set<string>(FUNCOES_DE_GRAVACAO)
    const semClassificar = [...chamadas.entries()]
      .filter(([nome]) => leitura.has(nome) === gravacao.has(nome))
      .map(([nome, onde]) => `${nome} (${onde.join(', ')})`)
    expect(semClassificar, 'classifique em src/domain/verComo.ts').toEqual([])
  })

  it('as listas não têm função que o sistema não chama mais', () => {
    const sobrando = [...FUNCOES_DE_LEITURA, ...FUNCOES_DE_GRAVACAO].filter((n) => !chamadas.has(n))
    expect(sobrando, 'tire de src/domain/verComo.ts').toEqual([])
  })
})
