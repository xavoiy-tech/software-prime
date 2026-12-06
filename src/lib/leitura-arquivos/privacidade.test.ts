// Guarda de privacidade (spec T-38, R1): a leitura dos arquivos do cliente acontece só no navegador.
// Nenhum destes arquivos pode enviar dados para fora nem registrar nomes de arquivo no console.
import { describe, expect, it } from 'vitest'

const leitura = import.meta.glob(['./**/*.ts', '!./privacidade.test.ts'], {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>
const dominio = import.meta.glob(['../../domain/arquivos*.ts', '../../domain/palavrasWord*.ts'], {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>

// T-55: a tela dos arquivos do item e as regras que usam o resultado da leitura também não enviam nada para fora.
const tela = import.meta.glob(
  [
    '../../domain/orcamento/arquivosDoItem.ts',
    '../../domain/orcamento/preenchimentoDosArquivos.ts',
    '../../app/orcamentos/formulario/{SecaoArquivos,CaixaDeArquivos,ListaDeArquivos,AvisoDeFormatacao}.tsx',
    '../../app/orcamentos/formulario/useLeituraDeArquivos.ts',
  ],
  { query: '?raw', import: 'default', eager: true },
) as Record<string, string>

const PROIBIDOS: [RegExp, string][] = [
  [/\bfetch\s*\(/, 'fetch('],
  [/XMLHttpRequest/, 'XMLHttpRequest'],
  [/sendBeacon/, 'sendBeacon'],
  [/WebSocket/, 'WebSocket'],
  [/supabase/i, 'supabase'],
  [/\bconsole\./, 'console.'],
]

describe('privacidade da leitura de arquivos', () => {
  const arquivos = { ...leitura, ...dominio, ...tela }

  it('encontra os arquivos vigiados', () => {
    const nomes = Object.keys(arquivos).join('\n')
    for (const esperado of [
      'index.ts',
      'office.ts',
      'pdf.ts',
      'midia.ts',
      'arquivos.ts',
      'palavrasWord.ts',
      'arquivosDoItem.ts',
      'preenchimentoDosArquivos.ts',
      'useLeituraDeArquivos.ts',
      'SecaoArquivos.tsx',
      'CaixaDeArquivos.tsx',
      'ListaDeArquivos.tsx',
      'AvisoDeFormatacao.tsx',
    ])
      expect(nomes).toContain(esperado)
  })

  it.each(Object.keys(arquivos))('%s não envia nada para fora', (caminho) => {
    const fonte = arquivos[caminho]
    const achados = PROIBIDOS.filter(([r]) => r.test(fonte)).map(([, nome]) => nome)
    expect(achados).toEqual([])
  })
})
