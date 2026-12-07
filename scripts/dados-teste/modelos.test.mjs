// Partes puras do bloco "modelos" (T-66). O envio ao Storage e o registro por função só se conferem na homologação.
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { caminhoDoModeloDeTeste, MODELOS_DE_TESTE, modelosParaEnviar } from './blocos/modelos.mjs'

describe('bloco modelos', () => {
  it('os dois layouts, cada um com o seu arquivo no Git (nunca o exemplo gerado pelo protótipo)', () => {
    expect(MODELOS_DE_TESTE.map((m) => m.codigo)).toEqual(['padrao', 'coordenacao'])
    for (const m of MODELOS_DE_TESTE) {
      expect(m.arquivo).not.toMatch(/Exemplo/i)
      const caminho = fileURLToPath(new URL(`../../referencias/modelos-word/${m.arquivo}`, import.meta.url))
      expect(existsSync(caminho), m.arquivo).toBe(true)
    }
  })

  it('caminho fixo por layout, dentro de word/ (o que a política e o check aceitam)', () => {
    const a = caminhoDoModeloDeTeste('padrao')
    expect(a).toBe(caminhoDoModeloDeTeste('padrao'))
    expect(a).not.toBe(caminhoDoModeloDeTeste('coordenacao'))
    expect(a).toMatch(/^word\/padrao\/[0-9a-f-]{36}\.docx$/)
  })

  it('só envia modelo sem arquivo; um modelo já enviado fica como está', () => {
    expect(
      modelosParaEnviar([
        { codigo: 'padrao', arquivo_path: null },
        { codigo: 'coordenacao', arquivo_path: null },
      ]),
    ).toHaveLength(2)
    expect(
      modelosParaEnviar([
        { codigo: 'padrao', arquivo_path: 'word/padrao/x.docx' },
        { codigo: 'coordenacao', arquivo_path: null },
      ]).map((m) => m.codigo),
    ).toEqual(['coordenacao'])
    expect(modelosParaEnviar([])).toEqual([])
  })
})
