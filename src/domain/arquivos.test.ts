import { describe, expect, it } from 'vitest'
import {
  type ArquivoDoItem,
  aplicarLeitura,
  colarNomes,
  duracaoEmMinSeg,
  type ItemParaLeitura,
  type LeituraArquivo,
  naoEditavel,
  nomeDeArquivoValido,
  nomesDeArquivos,
  paginasConsideradas,
  paginasSelecionadas,
  paginasUsadas,
  riscoDeFormatacao,
  tipoDeArquivo,
} from './arquivos'

describe('nomesDeArquivos', () => {
  it('fica só com o nome final de caminhos Windows e Unix', () => {
    expect(nomesDeArquivos('C:\\Users\\ana\\Desktop\\Certidão.pdf')).toEqual(['Certidão.pdf'])
    expect(nomesDeArquivos('/home/x/a.docx')).toEqual(['a.docx'])
  })

  it('tira aspas e espaços das pontas', () => {
    expect(nomesDeArquivos('  "C:\\pasta\\b.pdf"  ')).toEqual(['b.pdf'])
  })

  it('separa por ";" e por linhas, inclusive \\r\\n, e descarta vazios', () => {
    expect(nomesDeArquivos('a.pdf; b.pdf\r\nc.pdf\n\n;')).toEqual(['a.pdf', 'b.pdf', 'c.pdf'])
  })

  it('descarta arquivos de sistema e temporários do Office', () => {
    expect(nomesDeArquivos('Desktop.ini\nTHUMBS.DB\n.DS_Store\n~$contrato.docx\ncontrato.docx')).toEqual([
      'contrato.docx',
    ])
  })

  it('nome repetido vira um, mantendo a ordem da primeira ocorrência', () => {
    expect(nomesDeArquivos('b.pdf\na.pdf\nb.pdf\n/x/a.pdf')).toEqual(['b.pdf', 'a.pdf'])
  })

  it('texto vazio dá lista vazia', () => {
    expect(nomesDeArquivos('')).toEqual([])
    expect(nomesDeArquivos('   ')).toEqual([])
  })
})

describe('nomeDeArquivoValido', () => {
  it('mantém o nome inteiro, mesmo com ";" (nome real de arquivo)', () => {
    expect(nomeDeArquivoValido('Certidão; João Silva.pdf')).toBe('Certidão; João Silva.pdf')
    expect(nomeDeArquivoValido('  a;b.pdf ')).toBe('a;b.pdf')
  })

  it('descarta arquivos de sistema e temporários', () => {
    expect(nomeDeArquivoValido('Thumbs.db')).toBeNull()
    expect(nomeDeArquivoValido('~$contrato.docx')).toBeNull()
    expect(nomeDeArquivoValido('  ')).toBeNull()
  })
})

describe('colarNomes', () => {
  it('não divide nomes que já estão na lista', () => {
    expect(colarNomes(['Certidão; João.pdf'], 'b.pdf')).toEqual(['Certidão; João.pdf', 'b.pdf'])
  })

  it('acrescenta ao fim sem repetir o que já existe', () => {
    expect(colarNomes(['a.pdf', 'b.pdf'], 'C:\\x\\b.pdf\nc.pdf')).toEqual(['a.pdf', 'b.pdf', 'c.pdf'])
    expect(colarNomes([], 'c.pdf')).toEqual(['c.pdf'])
  })
})

describe('tipoDeArquivo', () => {
  const r = (nome: string) => {
    const t = tipoDeArquivo(nome)
    return [t.rotulo, t.editavel, t.audioOuVideo]
  }

  it('reconhece pela extensão, sem diferenciar maiúsculas', () => {
    expect(r('X.PDF')).toEqual(['PDF', false, false])
    expect(r('a.docx')).toEqual(['Word', true, false])
    expect(r('a.doc')).toEqual(['Word', true, false])
    expect(r('a.odt')).toEqual(['Word', true, false])
    expect(r('a.rtf')).toEqual(['Word', true, false])
    expect(r('a.pptx')).toEqual(['PPT', true, false])
    expect(r('a.xlsx')).toEqual(['Excel', true, false])
    expect(r('a.csv')).toEqual(['Excel', true, false])
    expect(r('a.jpeg')).toEqual(['Imagem', false, false])
    expect(r('a.HEIC')).toEqual(['Imagem', false, false])
    expect(r('a.mp4')).toEqual(['Vídeo', null, true])
    expect(r('a.mpeg')).toEqual(['Vídeo', null, true])
    expect(r('a.m4a')).toEqual(['Áudio', null, true])
    expect(r('legenda.srt')).toEqual(['SRT', true, false])
    expect(r('a.indd')).toEqual(['INDD', true, false])
  })

  it('extensão desconhecida vira o rótulo em maiúsculas; sem extensão vira "?"', () => {
    expect(r('arquivo.tar.gz')).toEqual(['GZ', null, false])
    expect(r('LEIAME')).toEqual(['?', null, false])
    expect(r('arquivo.')).toEqual(['?', null, false])
  })

  it('não editável = PDF e imagem', () => {
    expect(naoEditavel('a.pdf')).toBe(true)
    expect(naoEditavel('a.png')).toBe(true)
    expect(naoEditavel('a.docx')).toBe(false)
    expect(naoEditavel('a.mp4')).toBe(false)
    expect(naoEditavel('a.zip')).toBe(false)
  })
})

describe('paginasSelecionadas', () => {
  it('números e intervalos', () => {
    expect(paginasSelecionadas('1-3, 6', 10)).toBe(4)
    expect(paginasSelecionadas('3-1', 10)).toBe(3)
    expect(paginasSelecionadas('1 a 3 e 5', 10)).toBe(4)
    expect(paginasSelecionadas('1 até 3', 10)).toBe(3)
    expect(paginasSelecionadas('1–3', 10)).toBe(3)
    expect(paginasSelecionadas('1;2;2', 10)).toBe(2)
  })

  it('ignora "pág", "págs." e "páginas" (no protótipo "páginas 1-3" era inválido)', () => {
    expect(paginasSelecionadas('págs. 1-2', 10)).toBe(2)
    expect(paginasSelecionadas('pág 4', 10)).toBe(1)
    expect(paginasSelecionadas('páginas 1-3', 10)).toBe(3)
    expect(paginasSelecionadas('paginas 1-3', 10)).toBe(3)
    expect(paginasSelecionadas('página 2', 10)).toBe(1)
  })

  it('vazio ou "todas" = total do arquivo; sem total = desconhecido', () => {
    expect(paginasSelecionadas('', 10)).toBe(10)
    expect(paginasSelecionadas('todas', 10)).toBe(10)
    expect(paginasSelecionadas('Todas as páginas', 10)).toBe(10)
    expect(paginasSelecionadas('', null)).toBeNull()
    expect(paginasSelecionadas('todas', null)).toBeNull()
  })

  it('texto inválido dá null', () => {
    expect(paginasSelecionadas('abc', 10)).toBeNull()
    expect(paginasSelecionadas('1-3, x', 10)).toBeNull()
  })

  it('conta só páginas entre 1 e o total', () => {
    expect(paginasSelecionadas('5-12', 10)).toBe(6)
    expect(paginasSelecionadas('50', 10)).toBe(0)
    expect(paginasSelecionadas('0', 10)).toBe(0)
    expect(paginasSelecionadas('0', null)).toBe(0)
  })

  it('intervalos sobrepostos contam páginas distintas', () => {
    expect(paginasSelecionadas('1-5, 3-8, 4', 20)).toBe(8)
    expect(paginasSelecionadas('2-4, 1-10', null)).toBe(10)
  })

  it('intervalo enorme sem total não trava', () => {
    expect(paginasSelecionadas('1-999999', null)).toBe(999999)
  })
})

describe('paginasUsadas e paginasConsideradas', () => {
  const arq = (nome: string, paginas: number | null, selecaoPaginas = ''): ArquivoDoItem => ({
    nome,
    paginas,
    selecaoPaginas,
    imagens: null,
    digitalizado: null,
    palavrasWord: null,
    duracaoSegundos: null,
  })

  it('seleção vazia usa o total; desconhecido conta 0; inválida conta 0', () => {
    expect(paginasUsadas(arq('a.pdf', 7))).toBe(7)
    expect(paginasUsadas(arq('a.pdf', null))).toBe(0)
    expect(paginasUsadas(arq('a.pdf', 7, '1-3'))).toBe(3)
    expect(paginasUsadas(arq('a.pdf', 7, 'xyz'))).toBe(0)
    expect(paginasUsadas(arq('a.pdf', null, 'todas'))).toBe(0)
  })

  it('soma só os arquivos que estão na lista', () => {
    const arquivos = [arq('a.pdf', 7), arq('b.pdf', 3, '1'), arq('c.pdf', 100)]
    expect(paginasConsideradas(arquivos, ['a.pdf', 'b.pdf'])).toBe(8)
    expect(paginasConsideradas(arquivos, [])).toBe(0)
  })
})

describe('riscoDeFormatacao', () => {
  const a = (nome: string, imagens: number | null = null) => ({ nome, imagens })

  it('serviço sem formatação ou formatação escolhida: sem aviso', () => {
    expect(riscoDeFormatacao({ servicoAceitaFormatacao: false, formatacao: '', arquivos: [a('x.pdf')] })).toBeNull()
    expect(
      riscoDeFormatacao({ servicoAceitaFormatacao: true, formatacao: 'Diagramação', arquivos: [a('x.pdf')] }),
    ).toBeNull()
  })

  it('"Não aplicável" ou vazio com PDF e imagem avisa os não editáveis', () => {
    expect(
      riscoDeFormatacao({
        servicoAceitaFormatacao: true,
        formatacao: 'Não aplicável',
        arquivos: [a('x.pdf'), a('y.png'), a('z.docx', 0)],
      }),
    ).toEqual({ naoEditaveis: ['x.pdf', 'y.png'], comImagens: [] })
    expect(riscoDeFormatacao({ servicoAceitaFormatacao: true, formatacao: null, arquivos: [a('x.pdf')] })).toEqual({
      naoEditaveis: ['x.pdf'],
      comImagens: [],
    })
  })

  it('Word com imagens entra em "com imagens"; sem imagens, sem aviso', () => {
    expect(riscoDeFormatacao({ servicoAceitaFormatacao: true, formatacao: '', arquivos: [a('z.docx', 2)] })).toEqual({
      naoEditaveis: [],
      comImagens: ['z.docx'],
    })
    expect(riscoDeFormatacao({ servicoAceitaFormatacao: true, formatacao: '', arquivos: [a('z.docx', 0)] })).toBeNull()
    expect(riscoDeFormatacao({ servicoAceitaFormatacao: true, formatacao: '', arquivos: [] })).toBeNull()
  })
})

describe('duracaoEmMinSeg', () => {
  it('converte segundos em minutos e segundos', () => {
    expect(duracaoEmMinSeg(125)).toEqual({ min: 2, seg: 5 })
    expect(duracaoEmMinSeg(59)).toEqual({ min: 0, seg: 59 })
    expect(duracaoEmMinSeg(3600)).toEqual({ min: 60, seg: 0 })
    expect(duracaoEmMinSeg(125.6)).toEqual({ min: 2, seg: 6 })
  })
})

describe('aplicarLeitura', () => {
  const item = (mais: Partial<ItemParaLeitura> = {}): ItemParaLeitura => ({
    servico: 'outro',
    formatacao: null,
    palavras: null,
    paginasFormatacao: null,
    arquivos: [],
    palavrasPorArquivo: [],
    videos: [],
    formatacaoConferida: true,
    ...mais,
  })
  const lido = (nome: string, mais: Partial<LeituraArquivo> = {}): LeituraArquivo => ({
    nome,
    paginas: null,
    imagens: null,
    digitalizado: null,
    palavrasWord: null,
    duracaoSegundos: null,
    ...mais,
  })
  const doItem = (nome: string, mais: Partial<ArquivoDoItem> = {}): ArquivoDoItem => ({
    ...lido(nome),
    selecaoPaginas: '',
    ...mais,
  })

  it('todos Word e palavras vazias: recebe a soma', () => {
    const r = aplicarLeitura(item(), [lido('a.docx', { palavrasWord: 100 }), lido('b.docx', { palavrasWord: 50 })])
    expect(r.item.palavras).toBe(150)
    expect(r.item.palavrasPorArquivo).toEqual([
      { nome: 'a.docx', palavras: 100 },
      { nome: 'b.docx', palavras: 50 },
    ])
    expect(r.resumo.palavrasWord).toEqual({ total: 150, arquivos: 2, todos: true })
  })

  it('palavras já preenchidas ficam', () => {
    const r = aplicarLeitura(item({ palavras: 999 }), [lido('a.docx', { palavrasWord: 100 })])
    expect(r.item.palavras).toBe(999)
  })

  it('Word em 2 de 3 arquivos: não soma no item; por arquivo atualiza os 2 e mantém o 3º', () => {
    const r = aplicarLeitura(item({ palavrasPorArquivo: [{ nome: 'c.pdf', palavras: 300 }] }), [
      lido('a.docx', { palavrasWord: 100 }),
      lido('b.docx', { palavrasWord: 50 }),
      lido('c.pdf', { paginas: 4 }),
    ])
    expect(r.item.palavras).toBeNull()
    expect(r.item.palavrasPorArquivo).toEqual([
      { nome: 'a.docx', palavras: 100 },
      { nome: 'b.docx', palavras: 50 },
      { nome: 'c.pdf', palavras: 300 },
    ])
    expect(r.resumo.palavrasWord).toEqual({ total: 150, arquivos: 2, todos: false })
  })

  it('áudio de 90 s estima 240 palavras e preenche o item', () => {
    const r = aplicarLeitura(item(), [lido('a.mp3', { duracaoSegundos: 90 })])
    expect(r.item.palavras).toBe(240)
    expect(r.item.palavrasPorArquivo).toEqual([{ nome: 'a.mp3', palavras: 240 }])
    expect(r.item.arquivos[0].duracaoSegundos).toBe(90)
    expect(r.resumo.estimativaAudioVideo).toEqual({ total: 240, arquivos: 1, todos: true })
  })

  it('palavras digitadas antes num áudio são mantidas', () => {
    const r = aplicarLeitura(item({ palavrasPorArquivo: [{ nome: 'a.mp3', palavras: 500 }] }), [
      lido('a.mp3', { duracaoSegundos: 90 }),
    ])
    expect(r.item.palavrasPorArquivo).toEqual([{ nome: 'a.mp3', palavras: 500 }])
  })

  it('estimativa preenche as palavras do item mesmo com só parte em áudio (protótipo)', () => {
    const r = aplicarLeitura(item(), [lido('a.mp4', { duracaoSegundos: 60 }), lido('b.pdf', { paginas: 3 })])
    expect(r.item.palavras).toBe(160)
    expect(r.item.palavrasPorArquivo).toEqual([
      { nome: 'a.mp4', palavras: 160 },
      { nome: 'b.pdf', palavras: null },
    ])
    expect(r.resumo.estimativaAudioVideo).toEqual({ total: 160, arquivos: 1, todos: false })
  })

  it('áudio e vídeo nunca têm páginas', () => {
    const r = aplicarLeitura(item({ arquivos: [doItem('a.mp4', { paginas: 3 })] }), [lido('a.mp4', { paginas: 9 })])
    expect(r.item.arquivos[0].paginas).toBeNull()
  })

  it('ao reler: lido vence, não lido fica o anterior, seleção mantida, quem saiu é descartado', () => {
    const r = aplicarLeitura(
      item({
        arquivos: [
          doItem('a.pdf', { paginas: 5, selecaoPaginas: '1-2', digitalizado: true }),
          doItem('b.pdf', { paginas: 8 }),
          doItem('velho.pdf', { paginas: 1 }),
        ],
      }),
      [lido('a.pdf', { paginas: 6 }), lido('b.pdf')],
    )
    expect(r.item.arquivos).toEqual([
      doItem('a.pdf', { paginas: 6, selecaoPaginas: '1-2', digitalizado: true }),
      doItem('b.pdf', { paginas: 8 }),
    ])
  })

  it('nome lido duas vezes vira um arquivo só', () => {
    const r = aplicarLeitura(item(), [lido('a.pdf', { paginas: 2 }), lido('a.pdf', { paginas: 3 })])
    expect(r.item.arquivos.map((a) => a.nome)).toEqual(['a.pdf'])
  })

  it('Diagramação/Editoração com páginas vazias recebe as páginas consideradas', () => {
    const leituras = [lido('a.pdf', { paginas: 5 }), lido('b.png', { paginas: 1 })]
    expect(aplicarLeitura(item({ formatacao: 'Diagramação' }), leituras).item.paginasFormatacao).toBe(6)
    expect(aplicarLeitura(item({ formatacao: 'Editoração simples' }), leituras).item.paginasFormatacao).toBe(6)
    expect(
      aplicarLeitura(item({ formatacao: 'Diagramação', paginasFormatacao: 2 }), leituras).item.paginasFormatacao,
    ).toBe(2)
    expect(aplicarLeitura(item({ formatacao: 'Não aplicável' }), leituras).item.paginasFormatacao).toBeNull()
    expect(aplicarLeitura(item({ formatacao: 'Diagramação' }), [lido('a.pdf')]).item.paginasFormatacao).toBeNull()
  })

  it('usa a seleção de páginas na soma da formatação', () => {
    const r = aplicarLeitura(
      item({ formatacao: 'Diagramação', arquivos: [doItem('a.pdf', { selecaoPaginas: '1-3, 6' })] }),
      [lido('a.pdf', { paginas: 10 })],
    )
    expect(r.item.paginasFormatacao).toBe(4)
  })

  it('"Conferi" volta a desmarcado', () => {
    expect(aplicarLeitura(item(), [lido('a.pdf', { paginas: 1 })]).item.formatacaoConferida).toBe(false)
  })

  it('Tradução de Vídeo: só a duração, em minutos e segundos; sem duração mantém o anterior', () => {
    const r = aplicarLeitura(
      item({
        servico: 'video',
        palavras: null,
        formatacao: 'Diagramação',
        videos: [{ nome: 'b.wmv', min: 3, seg: 10 }],
      }),
      [lido('a.mp4', { duracaoSegundos: 125.6 }), lido('b.wmv')],
    )
    expect(r.item.videos).toEqual([
      { nome: 'a.mp4', min: 2, seg: 6 },
      { nome: 'b.wmv', min: 3, seg: 10 },
    ])
    expect(r.item.palavras).toBeNull()
    expect(r.item.palavrasPorArquivo).toEqual([])
    expect(r.item.paginasFormatacao).toBeNull()
    expect(r.resumo.videos).toEqual({ comDuracao: 1, semDuracao: ['b.wmv'] })
  })

  it('Tradução de Vídeo: linha sem nome na mesma posição é aproveitada', () => {
    const r = aplicarLeitura(item({ servico: 'video', videos: [{ nome: '', min: 1, seg: 0 }] }), [lido('a.mp4')])
    expect(r.item.videos).toEqual([{ nome: 'a.mp4', min: 1, seg: 0 }])
  })

  it('arquivo com ";" no nome continua um arquivo só, com o que foi lido', () => {
    const r = aplicarLeitura(item({ formatacao: 'Não aplicável' }), [
      lido('Certidão; João Silva.pdf', { paginas: 3 }),
      lido('desktop.ini'),
    ])
    expect(r.item.arquivos).toEqual([doItem('Certidão; João Silva.pdf', { paginas: 3 })])
    expect(r.resumo.nomes).toEqual(['Certidão; João Silva.pdf'])
  })

  it('páginas da formatação com 0 contam como vazias', () => {
    const r = aplicarLeitura(item({ formatacao: 'Diagramação', paginasFormatacao: 0 }), [lido('a.pdf', { paginas: 4 })])
    expect(r.item.paginasFormatacao).toBe(4)
  })

  it('nenhum arquivo válido: item fica como estava', () => {
    const antes = item({ arquivos: [doItem('a.pdf', { paginas: 2 })] })
    expect(aplicarLeitura(antes, []).item).toBe(antes)
  })
})
