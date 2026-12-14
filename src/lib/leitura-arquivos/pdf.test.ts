import { strToU8 } from 'fflate'
import { describe, expect, it } from 'vitest'
import {
  abrirObjetosCompactados,
  abrirObjetosCompactadosComAviso,
  LIMITE_POR_FLUXO,
  LIMITE_TOTAL,
  lerPdf,
  MAX_FLUXOS,
  paginasDoPdf,
  paginasPelaLinearizacao,
  pdfDigitalizado,
  textoDoPdf,
} from './pdf'
import { arvore, bomba, compactar, juntar, objetoComFluxo, objStm, pdfCom } from './pdfFicticio'

const pdf = (...objetos: string[]) =>
  `%PDF-1.7\n${objetos.map((o, i) => `${i + 1} 0 obj\n${o}\nendobj`).join('\n')}\ntrailer\n<< /Root 1 0 R >>\n%%EOF`

describe('paginasDoPdf', () => {
  it('lê /Count do nó /Type /Pages, nas duas ordens', () => {
    expect(paginasDoPdf(pdf('<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 7 >>'))).toBe(7)
    expect(paginasDoPdf(pdf('<< /Count 7 /Kids [3 0 R] /Type /Pages >>'))).toBe(7)
    expect(paginasDoPdf(pdf('<</Type/Pages/Count 7>>'))).toBe(7)
  })

  it('com vários nós Pages fica o maior', () => {
    expect(paginasDoPdf(pdf('<< /Type /Pages /Count 3 /Parent 2 0 R >>', '<< /Type /Pages /Count 10 >>'))).toBe(10)
  })

  it('/Count de outro dicionário não vale', () => {
    expect(paginasDoPdf(pdf('<< /Type /Outlines /Count 40 >>', '<< /Type /Page >>'))).toBe(1)
  })

  it('sem /Count, conta os /Type /Page (sem contar /Pages)', () => {
    expect(
      paginasDoPdf(pdf('<< /Type /Pages /Kids [] >>', '<< /Type /Page >>', '<< /Type/Page >>', '<< /Type /Page\n>>')),
    ).toBe(3)
  })

  it('nada encontrado: desconhecido', () => {
    expect(paginasDoPdf(pdf('<< /Type /ObjStm /N 5 >>'))).toBeNull()
    expect(paginasDoPdf('')).toBeNull()
  })
})

describe('pdfDigitalizado', () => {
  it('sem fonte e sem objetos compactados: digitalizado', () => {
    expect(pdfDigitalizado(pdf('<< /Type /Page >>', '<< /Type /XObject /Subtype /Image >>'))).toBe(true)
  })

  it('com fonte ou ToUnicode: não informado', () => {
    expect(pdfDigitalizado(pdf('<< /Type /Page /Resources << /Font << /F1 5 0 R >> >> >>'))).toBeNull()
    expect(pdfDigitalizado(pdf('<< /ToUnicode 9 0 R >>'))).toBeNull()
  })

  it('com objetos compactados: digitalizado só se houver imagem', () => {
    expect(pdfDigitalizado(pdf('<< /Type /ObjStm >>', '<< /Subtype /Image >>'))).toBe(true)
    expect(pdfDigitalizado(pdf('<< /Type /ObjStm >>'))).toBeNull()
  })
})

describe('textoDoPdf', () => {
  it('decodifica byte a byte, inclusive bytes binários', () => {
    const bytes = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0xe2, 0xe3, 0x0a, 0x2f, 0x43])
    const t = textoDoPdf(bytes)
    expect(t.length).toBe(bytes.length)
    expect(t.startsWith('%PDF')).toBe(true)
    expect(t.endsWith('/C')).toBe(true)
  })
})

const IMAGEM = '6 0 obj\n<< /Type /XObject /Subtype /Image /Width 10 >>\nendobj\n'
const lerBytes = (b: Uint8Array) => lerPdf(b)
/**
 * Teto de tempo dos testes de travamento. Uma busca linear leva dezenas de ms; um regex com
 * backtracking catastrófico leva minutos. 5 s separa os dois sem depender de a máquina estar
 * ocupada (antes: 1 a 2,5 s, que falhava sob carga).
 */
const LIMITE_MS = 5000
/** Roda a função e devolve o tempo gasto em milissegundos. */
const tempo = (f: () => unknown) => {
  const t = performance.now()
  f()
  return performance.now() - t
}

describe('PDF com a árvore de páginas compactada (T-106)', () => {
  it('o PDF fictício reproduz o defeito: sem /Count em claro', () => {
    const bytes = pdfCom([objStm(arvore(12))])
    const texto = textoDoPdf(bytes)
    expect(texto).toContain('%PDF-1.7')
    expect(texto).toContain('/Type /ObjStm')
    expect(texto).not.toContain('/Count')
    expect(paginasDoPdf(texto)).toBeNull()
    expect(lerBytes(bytes).paginas).toBe(12)
  })

  it('/Count antes de /Type e dicionário em outra ordem', () => {
    const fluxo = objStm('2 0\n<< /Count 4 /Kids [] /Type /Pages >>', {
      dicionario: '/Filter /FlateDecode /First 4 /N 1 /Type /ObjStm',
    })
    expect(lerBytes(pdfCom([fluxo])).paginas).toBe(4)
  })

  it('dois nós Pages no mesmo fluxo: o maior', () => {
    const fluxo = objStm('2 0 3 0\n<< /Type /Pages /Count 3 /Parent 2 0 R >> << /Type /Pages /Count 10 >>')
    expect(lerBytes(pdfCom([fluxo])).paginas).toBe(10)
  })

  it('sem /Count, conta os /Type /Page de dentro do fluxo', () => {
    const fluxo = objStm('2 0 3 0 4 0\n<< /Type /Page >> << /Type /Page >> << /Type/Page >>')
    expect(lerBytes(pdfCom([fluxo])).paginas).toBe(3)
  })

  it('dois fluxos: um com /Pages, outro sem', () => {
    const outro = objStm('7 0\n<< /Type /Outlines /Count 40 >>', { numero: 6 })
    expect(lerBytes(pdfCom([outro, objStm(arvore(5))])).paginas).toBe(5)
  })

  it('/Length direto, indireto e errado: o fim é achado por endstream', () => {
    for (const length of ['direto', 'indireto', 3, 99999] as const)
      expect(lerBytes(pdfCom([objStm(arvore(6), { length })])).paginas, String(length)).toBe(6)
  })

  it('fim de linha CRLF ou CR depois de stream', () => {
    for (const eol of ['\r\n', '\n', '\r']) expect(lerBytes(pdfCom([objStm(arvore(8), { eol })])).paginas).toBe(8)
  })

  it('PDF misto: contagem em claro e compactada, vale a maior', () => {
    const emClaro = '7 0 obj\n<< /Type /Pages /Count 3 >>\nendobj\n'
    expect(lerBytes(pdfCom([emClaro, objStm(arvore(9))])).paginas).toBe(9)
    expect(lerBytes(pdfCom([objStm(arvore(2)), emClaro])).paginas).toBe(3)
  })

  it('fluxo corrompido: ignora, sem erro, e o fluxo bom ao lado continua lido', () => {
    const lixo = objetoComFluxo(juntar('isto não é zlib'), { numero: 7 })
    const cortado = objetoComFluxo(compactar(arvore(50)).subarray(0, 8), { numero: 8 })
    const vazio = objetoComFluxo(new Uint8Array(0), { numero: 9 })
    expect(lerBytes(pdfCom([lixo, cortado, vazio])).paginas).toBeNull()
    expect(lerBytes(pdfCom([lixo, cortado, vazio, objStm(arvore(5))])).paginas).toBe(5)
  })

  it('filtro diferente de Flate é ignorado', () => {
    for (const filtro of ['/ASCII85Decode', '/LZWDecode', '/DCTDecode']) {
      const f = objStm(arvore(5), { dicionario: `/Type /ObjStm /N 2 /First 10 /Filter ${filtro}` })
      expect(abrirObjetosCompactados(pdfCom([f]))).toBe('')
    }
    const outroTipo = objStm(arvore(5), { dicionario: '/Type /XObject /Filter /FlateDecode' })
    expect(abrirObjetosCompactados(pdfCom([outroTipo]))).toBe('')
  })

  it('PDF protegido por senha: não abre nada e fica desconhecido', () => {
    for (const trailer of ['<< /Root 1 0 R /Encrypt 12 0 R >>', '<< /Root 1 0 R /Encrypt << /Filter /Standard >> >>']) {
      const r = lerBytes(pdfCom([objStm(arvore(5))], trailer))
      expect(r.paginas).toBeNull()
    }
  })

  it('sem fluxo de objetos: nada a abrir', () => {
    expect(abrirObjetosCompactados(pdfEm())).toBe('')
  })
})

const pdfEm = () => strToU8('%PDF-1.4\n1 0 obj\n<< /Type /Pages /Count 3 >>\nendobj\n%%EOF')

describe('PDF linearizado (T-106, R6)', () => {
  const lin = (n: string) =>
    `%PDF-1.7\n1 0 obj\n<< /Linearized 1 /L 1000 /H [ 488 100 ] /O 5 /E 900 ${n} /T 800 >>\nendobj\n`

  it('usa /N quando nada mais é achado', () => {
    expect(paginasPelaLinearizacao(lin('/N 5'))).toBe(5)
    expect(lerBytes(juntar(lin('/N 5'), objStm('2 0\n<< /Type /Outlines >>'))).paginas).toBe(5)
  })

  it('a contagem em claro ou compactada tem prioridade', () => {
    expect(lerBytes(juntar(lin('/N 5'), objStm(arvore(7)))).paginas).toBe(7)
  })

  it('/N zero, negativo, ausente ou sem /Linearized: desconhecido', () => {
    expect(paginasPelaLinearizacao(lin('/N 0'))).toBeNull()
    expect(paginasPelaLinearizacao(lin('/N -3'))).toBeNull()
    expect(paginasPelaLinearizacao(lin(''))).toBeNull()
    expect(paginasPelaLinearizacao('%PDF-1.7\n<< /N 5 >>')).toBeNull()
  })

  it('/N de outro dicionário não vale', () => {
    expect(paginasPelaLinearizacao('%PDF-1.7\n<< /Linearized 1 /L 10 >> << /N 5 >>')).toBeNull()
  })
})

describe('digitalizado com fluxos compactados (T-106, R7)', () => {
  it('fonte dentro do fluxo + imagem: não informado', () => {
    const f = objStm('4 0\n<< /Type /Page /Resources << /Font << /F1 9 0 R >> >> >>')
    expect(lerBytes(pdfCom([f, IMAGEM])).digitalizado).toBeNull()
  })

  it('fluxo sem fonte + imagem: provavelmente digitalizado', () => {
    expect(lerBytes(pdfCom([objStm(arvore(3)), IMAGEM])).digitalizado).toBe(true)
  })

  it('sem fluxo compactado e sem fonte: provavelmente digitalizado; com fonte em claro: não informado', () => {
    expect(lerBytes(juntar(pdfEm())).digitalizado).toBe(true)
    expect(lerBytes(juntar('%PDF-1.4\n<< /Font << /F1 1 0 R >> >>')).digitalizado).toBeNull()
  })

  it('PDF protegido por senha com logotipo: nunca afirma que é digitalizado', () => {
    const r = lerBytes(pdfCom([objStm(arvore(3)), IMAGEM], '<< /Root 1 0 R /Encrypt 12 0 R >>'))
    expect(r.digitalizado).toBeNull()
    expect(pdfDigitalizado('%PDF-1.7 /Encrypt 5 0 R /Subtype /Image')).toBeNull()
  })
})

describe('limites contra arquivo malicioso (T-106, R5)', () => {
  it('bomba de ~256 MB: aborta cedo, devolve desconhecido e em tempo curto', () => {
    const bytes = pdfCom([objetoComFluxo(bomba())])
    expect(bomba().length).toBeLessThan(1024 * 1024)
    let r: ReturnType<typeof lerPdf> | undefined
    const ms = tempo(() => {
      r = lerBytes(bytes)
    })
    expect(r?.paginas).toBeNull()
    expect(ms).toBeLessThan(LIMITE_MS)
  })

  it('muitas bombas no mesmo arquivo: o limite total vale, tempo curto', () => {
    const partes = Array.from({ length: 300 }, (_, i) => objetoComFluxo(bomba(), { numero: 10 + i }))
    const bytes = pdfCom([...partes, objStm(arvore(5), { numero: 5 })])
    let r: ReturnType<typeof lerPdf> | undefined
    const ms = tempo(() => {
      r = lerBytes(bytes)
    })
    expect(r?.paginas).toBeNull()
    expect(ms).toBeLessThan(LIMITE_MS)
  })

  it('o que a bomba gastou conta no limite total: para de abrir fluxos', () => {
    const partes = Array.from({ length: 10 }, (_, i) => objetoComFluxo(bomba(), { numero: 10 + i }))
    expect(abrirObjetosCompactados(pdfCom([...partes, objStm(arvore(5))]))).toBe('')
  })

  it('fluxo grande, mas dentro do limite, é lido; acima do limite do fluxo, descartado', () => {
    const margem = 'x'.repeat(LIMITE_POR_FLUXO - 200)
    const bom = objStm(`${arvore(7)}\n${margem}`)
    expect(lerBytes(pdfCom([bom])).paginas).toBe(7)
    const grande = objStm(`${arvore(7)}\n${'x'.repeat(LIMITE_POR_FLUXO + 10)}`)
    expect(lerBytes(pdfCom([grande])).paginas).toBeNull()
  })

  it('limite total esgotado antes do bloco com o total: páginas desconhecidas, nunca número parcial', () => {
    // Os primeiros blocos trazem só páginas soltas (/Type /Page); o total (12) vem num bloco que nunca é aberto.
    const paginasSoltas = '<< /Type /Page >> '.repeat(Math.floor((LIMITE_POR_FLUXO - 100) / 18))
    const cheio = (n: number) => objStm(`2 0\n${paginasSoltas}`, { numero: 20 + n })
    const quantos = Math.ceil(LIMITE_TOTAL / (LIMITE_POR_FLUXO - 100)) + 3
    const fluxos = Array.from({ length: quantos }, (_, i) => cheio(i))
    const depois = objStm(arvore(12), { numero: 90 })
    const cortado = pdfCom([...fluxos, depois])
    expect(abrirObjetosCompactadosComAviso(cortado).cortado).toBe(true)
    expect(lerBytes(cortado)).toEqual({ paginas: null, digitalizado: null })
    // Sem o corte (poucos blocos), as mesmas páginas soltas são contadas normalmente.
    const inteiro = pdfCom([cheio(0), depois])
    expect(abrirObjetosCompactadosComAviso(inteiro).cortado).toBe(false)
    expect(lerBytes(inteiro).paginas).toBe(12)
  })

  it('bloco que passa do limite por fluxo: desconhecido, mesmo com contagem em claro', () => {
    const emClaro = '7 0 obj\n<< /Type /Pages /Count 3 >>\nendobj\n'
    expect(lerBytes(pdfCom([emClaro, objetoComFluxo(bomba())])).paginas).toBeNull()
    expect(lerBytes(pdfCom([emClaro, objStm(arvore(4))])).paginas).toBe(4)
  })

  it('mais blocos do que o máximo: desconhecido; dentro do máximo, lido', () => {
    const bloco = (n: number) => objStm(n === 0 ? arvore(12) : '2 0\n<< /Type /Outlines >>', { numero: 100 + n })
    const quantos = (n: number) => pdfCom(Array.from({ length: n }, (_, i) => bloco(i)))
    expect(lerBytes(quantos(MAX_FLUXOS)).paginas).toBe(12)
    expect(lerBytes(quantos(MAX_FLUXOS + 5))).toEqual({ paginas: null, digitalizado: null })
  })

  it('bloco corrompido (sem estourar limite) não deixa a leitura desconhecida', () => {
    const lixo = objetoComFluxo(juntar('isto não é zlib'), { numero: 7 })
    expect(lerBytes(pdfCom([lixo, objStm(arvore(5))])).paginas).toBe(5)
  })

  it('texto aberto enorme com /Type /Pages repetido: busca linear, tempo limitado', () => {
    const texto = '/Type /Pages '.repeat(Math.ceil((4 * 1024 * 1024) / 13))
    expect(tempo(() => paginasDoPdf(texto))).toBeLessThan(LIMITE_MS)
    expect(paginasDoPdf(texto)).toBeNull()
  })

  it('outros textos patológicos de 4 MB: tempo limitado', () => {
    const quatroMb = 4 * 1024 * 1024
    const casos = [
      '/Count '.repeat(quatroMb / 7),
      '/Type /Pages /Count 1 '.repeat(quatroMb / 22),
      '>'.repeat(quatroMb),
      '/Type   '.repeat(quatroMb / 8),
      ' '.repeat(quatroMb),
    ]
    for (const t of casos) expect(tempo(() => paginasDoPdf(t))).toBeLessThan(LIMITE_MS)
  })

  it('muitos "stream" e /ObjStm falsos: tempo curto', () => {
    const lixo = juntar('/ObjStm stream\n'.repeat(60000))
    expect(tempo(() => lerBytes(lixo))).toBeLessThan(LIMITE_MS)
    const semObj = juntar('stream\n'.repeat(200000))
    expect(tempo(() => lerBytes(semObj))).toBeLessThan(LIMITE_MS)
  })

  it('limites coerentes', () => {
    expect(LIMITE_POR_FLUXO).toBeLessThan(LIMITE_TOTAL)
  })
})
