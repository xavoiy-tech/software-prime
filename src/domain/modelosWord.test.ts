import { describe, expect, it } from 'vitest'
import {
  caminhoDaAssinatura,
  caminhoDoModelo,
  conferirImagemAssinatura,
  conferirTamanhoDoModelo,
  mensagemModeloRecusado,
  situacaoDoModelo,
  TAMANHO_MAXIMO_ASSINATURA,
  TAMANHO_MAXIMO_MODELO,
  tipoDaImagem,
} from './modelosWord'

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0])
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0])

const comTamanho = (inicio: Uint8Array, tamanho: number) => {
  const b = new Uint8Array(tamanho)
  b.set(inicio)
  return b
}

describe('tipoDaImagem', () => {
  it('reconhece PNG e JPEG pelos primeiros bytes', () => {
    expect(tipoDaImagem(PNG)).toBe('png')
    expect(tipoDaImagem(JPEG)).toBe('jpeg')
  })

  it('recusa outro conteúdo, mesmo curto ou vazio', () => {
    expect(tipoDaImagem(new Uint8Array([0x47, 0x49, 0x46, 0x38]))).toBeNull() // GIF
    expect(tipoDaImagem(new Uint8Array([0x50, 0x4b, 0x03, 0x04]))).toBeNull() // zip (.docx)
    expect(tipoDaImagem(new Uint8Array([0x89, 0x50]))).toBeNull()
    expect(tipoDaImagem(new Uint8Array())).toBeNull()
  })
})

describe('conferirImagemAssinatura', () => {
  it('PNG e JPEG até 1 MB passam, com extensão e tipo do arquivo', () => {
    expect(conferirImagemAssinatura(PNG)).toEqual({ ok: true, extensao: 'png', tipo: 'image/png' })
    expect(conferirImagemAssinatura(comTamanho(JPEG, TAMANHO_MAXIMO_ASSINATURA))).toEqual({
      ok: true,
      extensao: 'jpg',
      tipo: 'image/jpeg',
    })
  })

  it('recusa imagem acima de 1 MB e o que não é imagem', () => {
    expect(conferirImagemAssinatura(comTamanho(PNG, TAMANHO_MAXIMO_ASSINATURA + 1))).toEqual({
      ok: false,
      mensagem: 'A imagem passa de 1 MB.',
    })
    expect(conferirImagemAssinatura(new Uint8Array([1, 2, 3]))).toEqual({
      ok: false,
      mensagem: 'Envie uma imagem PNG ou JPEG.',
    })
  })
})

describe('conferirTamanhoDoModelo', () => {
  it('até 5 MB cabe; acima, recusa', () => {
    expect(conferirTamanhoDoModelo(TAMANHO_MAXIMO_MODELO)).toBeNull()
    expect(conferirTamanhoDoModelo(TAMANHO_MAXIMO_MODELO + 1)).toBe('O arquivo passa de 5 MB.')
  })
})

describe('mensagemModeloRecusado', () => {
  it('lista o que falta', () => {
    expect(mensagemModeloRecusado(['"SERVIÇO"', '"IDIOMA 1"'])).toBe(
      'Este arquivo não é o modelo de orçamento. Falta: "SERVIÇO", "IDIOMA 1".',
    )
  })
})

describe('caminhos no bucket', () => {
  it('modelo em word/<codigo>/ e assinatura em assinaturas/<pessoa>/, cada envio com id novo', () => {
    expect(caminhoDoModelo('padrao', 'abc')).toBe('word/padrao/abc.docx')
    expect(caminhoDaAssinatura('p1', 'abc', 'jpg')).toBe('assinaturas/p1/abc.jpg')
  })
})

describe('situacaoDoModelo', () => {
  it('sem envio: "Não enviado"', () => {
    expect(situacaoDoModelo(null)).toBe('Não enviado')
  })

  it('data do envio no fuso de São Paulo', () => {
    expect(situacaoDoModelo('2026-12-07T13:00:00Z')).toBe('Enviado em 07/12/2026')
    // 01:30 em UTC ainda é o dia anterior em São Paulo
    expect(situacaoDoModelo('2026-12-08T01:30:00Z')).toBe('Enviado em 07/12/2026')
  })
})
