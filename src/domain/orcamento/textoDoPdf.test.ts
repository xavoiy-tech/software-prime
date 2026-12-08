import { describe, expect, it } from 'vitest'
import { textoParaOPdf } from './textoDoPdf'

describe('textoParaOPdf', () => {
  it('troca as setas tracejadas do modelo pela seta simples', () => {
    expect(textoParaOPdf('Inglês ⇢ Português')).toBe('Inglês → Português')
    expect(textoParaOPdf('a ➔ b ⟶ c')).toBe('a → b → c')
  })

  it('preserva acentos, "ç", "ª", "º", "€", "US$" e "R$"', () => {
    const texto = 'Ação, coração, 1ª via, nº 3, € 10,00, US$ 1.000,00, R$ 900,00 → ok'
    expect(textoParaOPdf(texto)).toBe(texto)
  })

  it('telefone não se parte no fim da linha: espaço inseparável entre algarismos', () => {
    expect(textoParaOPdf('WhatsApp: 55 11 97323 2246.')).toBe('WhatsApp: 55 11 97323 2246.')
    expect(textoParaOPdf('2-3 dias úteis')).toBe('2-3 dias úteis')
  })

  it('acento escrito como letra + sinal vira a letra acentuada', () => {
    const decomposto = 'certidão.pdf'
    expect(textoParaOPdf(decomposto)).toBe('certidão.pdf')
    expect(textoParaOPdf(decomposto)).not.toContain('?')
  })
})
