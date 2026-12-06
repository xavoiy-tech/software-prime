import { strToU8, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { lerArquivo, lerArquivos } from './index'
import { arvore, objStm, pdfCom } from './pdfFicticio'

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'
const docx = (nome: string) =>
  new File(
    [
      zipSync({
        'docProps/app.xml': strToU8('<Properties><Pages>3</Pages></Properties>'),
        'word/document.xml': strToU8(
          `<w:document ${W}><w:body><w:p><w:r><w:t>duas palavras</w:t></w:r></w:p></w:body></w:document>`,
        ),
      }),
    ],
    nome,
  )
const pdf = (nome: string) => new File(['%PDF-1.4\n1 0 obj << /Type /Pages /Count 5 >> endobj\n%%EOF'], nome)
const qualquer = (nome: string) => new File(['x'], nome)
const semDuracao = async () => null

describe('lerArquivo', () => {
  it('imagem = 1 página, sem ler o conteúdo', async () => {
    expect((await lerArquivo(qualquer('foto.JPG'), { soDuracao: false })).paginas).toBe(1)
  })

  it('PDF com a árvore de páginas compactada: lê as páginas (T-106)', async () => {
    const arquivo = new File([pdfCom([objStm(arvore(8))])], 'moderno.pdf')
    expect(await lerArquivo(arquivo, { soDuracao: false })).toMatchObject({ paginas: 8 })
  })

  it('PDF: páginas e digitalizado', async () => {
    expect(await lerArquivo(pdf('a.pdf'), { soDuracao: false })).toMatchObject({ paginas: 5, digitalizado: true })
  })

  it('.doc antigo: páginas desconhecidas', async () => {
    expect((await lerArquivo(qualquer('a.doc'), { soDuracao: false })).paginas).toBeNull()
  })

  it('áudio/vídeo: só a duração, arredondada', async () => {
    const r = await lerArquivo(qualquer('a.mp3'), { soDuracao: false, lerDuracao: async () => 89.6 })
    expect(r).toEqual({
      nome: 'a.mp3',
      paginas: null,
      imagens: null,
      digitalizado: null,
      palavrasWord: null,
      duracaoSegundos: 90,
    })
  })

  it('Tradução de Vídeo: só a duração, mesmo de outros tipos', async () => {
    const r = await lerArquivo(pdf('a.pdf'), { soDuracao: true, lerDuracao: semDuracao })
    expect(r.paginas).toBeNull()
    expect(r.duracaoSegundos).toBeNull()
  })

  it('erro na leitura da duração não interrompe', async () => {
    const r = await lerArquivo(qualquer('a.mp4'), {
      soDuracao: false,
      lerDuracao: () => Promise.reject(new Error('formato não suportado')),
    })
    expect(r.duracaoSegundos).toBeNull()
  })

  it('sem navegador, a duração fica desconhecida', async () => {
    expect((await lerArquivo(qualquer('a.mp4'), { soDuracao: false })).duracaoSegundos).toBeNull()
  })
})

describe('lerArquivos', () => {
  it('ignora arquivos de sistema, preserva a ordem e um arquivo corrompido não impede os demais', async () => {
    const r = await lerArquivos(
      [
        pdf('a.pdf'),
        qualquer('desktop.ini'),
        qualquer('quebrado.docx'),
        qualquer('~$temp.docx'),
        docx('b.docx'),
        qualquer('foto.png'),
        qualquer('antigo.doc'),
      ],
      { soDuracao: false, lerDuracao: semDuracao },
    )
    expect(r.map((x) => [x.nome, x.paginas, x.palavrasWord])).toEqual([
      ['a.pdf', 5, null],
      ['quebrado.docx', null, null],
      ['b.docx', 3, 2],
      ['foto.png', 1, null],
      ['antigo.doc', null, null],
    ])
  })

  it('PDF compactado, PDF corrompido e arquivo vazio: os demais continuam lidos, na mesma ordem', async () => {
    const bom = (nome: string, n: number) => new File([pdfCom([objStm(arvore(n))])], nome)
    const corrompido = new File([pdfCom([objStm('xx', { length: 3 }).slice(0, 30)])], 'quebrado.pdf')
    const r = await lerArquivos([bom('a.pdf', 4), corrompido, new File([], 'vazio.pdf'), bom('b.pdf', 9)], {
      soDuracao: false,
    })
    expect(r.map((x) => [x.nome, x.paginas])).toEqual([
      ['a.pdf', 4],
      ['quebrado.pdf', null],
      ['vazio.pdf', null],
      ['b.pdf', 9],
    ])
  })

  it('lê no máximo 4 ao mesmo tempo', async () => {
    let lendo = 0
    let maximo = 0
    const lerDuracao = async () => {
      lendo++
      maximo = Math.max(maximo, lendo)
      await new Promise((r) => setTimeout(r, 5))
      lendo--
      return 60
    }
    const arquivos = Array.from({ length: 10 }, (_, i) => qualquer(`v${i}.mp4`))
    const r = await lerArquivos(arquivos, { soDuracao: true, lerDuracao })
    expect(maximo).toBe(4)
    expect(r.map((x) => x.nome)).toEqual(arquivos.map((f) => f.name))
    expect(r.every((x) => x.duracaoSegundos === 60)).toBe(true)
  })

  it('arquivo com ";" no nome é lido com o nome inteiro', async () => {
    const r = await lerArquivos([pdf('Certidão; João.pdf')], { soDuracao: false })
    expect(r.map((x) => [x.nome, x.paginas])).toEqual([['Certidão; João.pdf', 5]])
  })

  it('lista vazia', async () => {
    expect(await lerArquivos([], { soDuracao: false })).toEqual([])
  })
})
