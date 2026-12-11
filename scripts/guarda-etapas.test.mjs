// Testes da guarda de leitura de etapas (T-125): comercial e financeiro não leem etapas nem executores.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { problemasDeLeituraDeEtapas } from './guarda-etapas.mjs'

const BLOCO = (conteudo) => `// [leitura-completa:inicio]\n${conteudo}\n// [leitura-completa:fim]`

describe('guarda de leitura de etapas', () => {
  it('tela com job_etapas embutido falha', () => {
    const p = problemasDeLeituraDeEtapas({
      'src/app/financeiro/Tela.tsx': "supabase.from('jobs').select('*, job_etapas(*)')",
    })
    expect(p).toHaveLength(1)
    expect(p[0]).toContain('src/app/financeiro/Tela.tsx lê job_etapas')
  })

  it('cada tabela de etapas e partes é apontada, em tela e em lib', () => {
    for (const t of ['job_etapa_partes', 'parte_arquivos', 'parte_arquivo_palavras', 'trabalho_eventos']) {
      expect(problemasDeLeituraDeEtapas({ 'src/lib/financeiro.ts': `.from('${t}')` })).toHaveLength(1)
    }
  })

  it('comentário não conta, nem domínio, teste e tipos gerados', () => {
    expect(
      problemasDeLeituraDeEtapas({
        'src/app/Tela.tsx': '// lê job_etapas\n/* job_etapa_partes */\nconst a = 1',
        'src/domain/fila.ts': '/** job_etapas.revisor_finaliza */',
        'src/app/Tela.test.tsx': "from('job_etapas')",
        'src/lib/database.types.ts': 'job_etapas: {}',
      }),
    ).toEqual([])
  })

  it('o executor lê a própria parte em meusServicos', () => {
    expect(problemasDeLeituraDeEtapas({ 'src/lib/meusServicos.ts': "table: 'job_etapa_partes'" })).toEqual([])
  })

  it('em src/lib/jobs.ts só vale dentro do bloco da leitura completa', () => {
    const ok = `const a = 1\n${BLOCO("const S = 'job_etapas(*)'")}\nconst b = 2`
    expect(problemasDeLeituraDeEtapas({ 'src/lib/jobs.ts': ok })).toEqual([])
    const fora = `${BLOCO("const S = 'job_etapas(*)'")}\nconst R = 'job_etapa_partes(*)'`
    expect(problemasDeLeituraDeEtapas({ 'src/lib/jobs.ts': fora })).toHaveLength(1)
  })

  it('bloco sem fim ou fim sem início é erro', () => {
    expect(problemasDeLeituraDeEtapas({ 'src/lib/jobs.ts': '// [leitura-completa:inicio]\nconst a = 1' })).toHaveLength(
      1,
    )
    expect(problemasDeLeituraDeEtapas({ 'src/lib/jobs.ts': '// [leitura-completa:fim]\nconst a = 1' })).toHaveLength(1)
  })

  it('leituraParaCustos só em custosDosJobs', () => {
    expect(
      problemasDeLeituraDeEtapas({
        'src/lib/custosDosJobs.ts': "import { leituraParaCustos } from '@/domain/job/leituraParaCustos'",
      }),
    ).toEqual([])
    const p = problemasDeLeituraDeEtapas({ 'src/app/jobs/Jobs.tsx': 'const fila = leituraParaCustos(x)' })
    expect(p).toHaveLength(1)
    expect(p[0]).toContain('src/app/jobs/Jobs.tsx usa leituraParaCustos')
    // Só importar os tipos é permitido.
    expect(
      problemasDeLeituraDeEtapas({
        'src/lib/jobs.ts': "import type { EntradaLeituraParaCustos } from '@/domain/job/leituraParaCustos'",
      }),
    ).toEqual([])
  })

  it('leitura completa (useJobsDaLista, useJob, lerJob, chaveDoJob) só nas telas da coordenação', () => {
    for (const nome of ['useJobsDaLista', 'useJob', 'lerJob', 'chaveDoJob']) {
      const p = problemasDeLeituraDeEtapas({ 'src/app/financeiro/Tela.tsx': `const j = ${nome}(id)` })
      expect(p, nome).toHaveLength(1)
      expect(p[0]).toContain(`usa ${nome}`)
    }
    for (const caminho of [
      'src/app/jobs/Jobs.tsx',
      'src/app/jobs/JanelaDoJob.tsx',
      'src/app/painel/VisaoGeral.tsx',
      'src/app/executores/ExecutoresDaCoordenacao.tsx',
      'src/lib/jobs.ts',
    ]) {
      expect(problemasDeLeituraDeEtapas({ [caminho]: 'const j = useJobsDaLista(false)' })).toEqual([])
    }
  })

  it('as leituras resumidas e o comentário não contam como leitura completa', () => {
    expect(
      problemasDeLeituraDeEtapas({
        'src/app/financeiro/Tela.tsx':
          '// useJob e lerJob\nconst a = useJobResumido(id)\nconst b = useJobsResumidos(false)\nconst c = chaveDoJobResumido(id)',
      }),
    ).toEqual([])
  })

  it('o código de hoje passa', () => {
    const arquivos = {}
    const percorrer = (dir) => {
      for (const nome of readdirSync(dir)) {
        const caminho = join(dir, nome)
        if (statSync(caminho).isDirectory()) percorrer(caminho)
        else if (/\.(ts|tsx)$/.test(nome)) arquivos[caminho.replaceAll('\\', '/')] = readFileSync(caminho, 'utf8')
      }
    }
    percorrer('src')
    expect(problemasDeLeituraDeEtapas(arquivos)).toEqual([])
  })
})
