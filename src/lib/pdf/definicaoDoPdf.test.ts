import { strFromU8, unzipSync } from 'fflate'
import type { Content, TDocumentDefinitions } from 'pdfmake/interfaces'
import { describe, expect, it } from 'vitest'
import type { ConteudoDoWord } from '@/domain/orcamento/conteudoWord'
import { textoParaOPdf } from '@/domain/orcamento/textoDoPdf'
import { MODELOS_WORD, pngDeTeste } from '@/testes/modelosWord'
import { item } from '@/testes/orcamento'
import { conteudoDoWord } from '@/testes/word'
import { dimensoesDaImagem } from '../word/imagem'
import { paragrafosDoDocumento, preencherModeloWord } from '../word/preencherModelo'
import { montarPdf } from './montarPdf'

// ---------------------------------------------------------------------------
// Leitura da definição (sem gerar o arquivo)

type No = Record<string, unknown>

/** Texto de um nó de texto do pdfmake (string, trecho ou lista de trechos). */
function textoDoNo(t: unknown): string {
  if (typeof t === 'string') return t
  if (Array.isArray(t)) return t.map(textoDoNo).join('')
  if (t && typeof t === 'object' && 'text' in t) return textoDoNo((t as No).text)
  return ''
}

/** Um parágrafo por nó de texto, em ordem (caixas, linhas e imagens ficam de fora). */
function paragrafos(c: unknown): string[] {
  if (!c) return []
  if (Array.isArray(c)) return c.flatMap(paragrafos)
  if (typeof c === 'string') return [c]
  const no = c as No
  if ('text' in no) return [textoDoNo(no.text)]
  if ('stack' in no) return paragrafos(no.stack)
  if ('columns' in no) return paragrafos(no.columns)
  return []
}

/** Caixas de seleção, em ordem: marcada = com o X (3 traços). */
function caixas(c: unknown): boolean[] {
  if (!c || typeof c !== 'object') return []
  if (Array.isArray(c)) return c.flatMap(caixas)
  const no = c as No
  const canvas = no.canvas as { type: string }[] | undefined
  if (canvas?.[0]?.type === 'rect') return [canvas.length === 3]
  return [...caixas(no.stack), ...caixas(no.columns)]
}

/** Trechos (com estilo) cujo texto é exatamente este. */
function trechos(c: unknown, texto: string): No[] {
  if (!c || typeof c !== 'object') return []
  if (Array.isArray(c)) return c.flatMap((x) => trechos(x, texto))
  const no = c as No
  const aqui = typeof no.text === 'string' && no.text === texto ? [no] : []
  return [...aqui, ...trechos(no.text, texto), ...trechos(no.stack, texto), ...trechos(no.columns, texto)]
}

const cabecalhoDe = (d: TDocumentDefinitions) =>
  typeof d.header === 'function' ? d.header(1, 1, { width: 0, height: 0, orientation: 'portrait' }) : d.header

const fundoDe = (d: TDocumentDefinitions, pagina: number) =>
  typeof d.background === 'function'
    ? (d.background(pagina, { width: 0, height: 0, orientation: 'portrait' }) as Content[])
    : []

// ---------------------------------------------------------------------------
// O Word do mesmo cenário, para comparar

function paragrafosDoWord(c: ConteudoDoWord, imagem: Uint8Array | null): string[] {
  const d = imagem ? dimensoesDaImagem(imagem) : null
  const bytes = preencherModeloWord(MODELOS_WORD[c.layout], c, imagem && d ? { bytes: imagem, dimensoes: d } : null)
  return paragrafosDoDocumento(strFromU8(unzipSync(bytes)['word/document.xml']))
}

/** Linhas de informação: sem vazias, sem as caixas do Word ("☒", "☐"), com a seta e os espaços do PDF. */
const informacao = (ps: readonly string[]) =>
  ps.map((p) => textoParaOPdf(p).trim()).filter((p) => p && p !== '☒' && p !== '☐')

/** Textos do modelo que nunca podem sobrar (critério de aceite). */
const SOBRAS = [
  /\[[^\]]*\]?/,
  /Especificar se é/,
  /SERVIÇO/,
  /IDIOMA 1/,
  /Número do [Oo]rçamento/,
  /rascunho/i,
  /Leonardo Peixoto/,
  /Fernanda Aiello/,
  /Consultor Comercial/,
  /Managing Partner/,
  /xavoiy/,
  /se aplicável/,
  /\betc\b/,
  /\?/,
  /⇢/,
]

interface Resultado {
  definicao: TDocumentDefinitions
  texto: string[]
  avisos: string[]
}

/** Gera a definição, confere a paridade com o Word e as sobras, e devolve o texto. */
function conferir(c: ConteudoDoWord, imagem: Uint8Array | null = null): Resultado {
  const { definicao, avisos } = montarPdf(MODELOS_WORD[c.layout], c, imagem)
  const texto = informacao(paragrafos(definicao.content))
  expect(texto).toEqual(informacao(paragrafosDoWord(c, imagem)))
  const tudo = [...texto, ...paragrafos(cabecalhoDe(definicao))].join('\n')
  for (const s of SOBRAS) expect(tudo, `sobrou ${s}`).not.toMatch(s)
  expect(texto.filter((p) => p.startsWith('Orçamento: '))).toEqual([`Orçamento: ${c.numero}`])
  return { definicao, texto, avisos }
}

const simples = (resto = {}) =>
  item('simples', 'en', ['pt'], { quantidadeArquivos: 2, nomesArquivos: ['contrato.pdf', 'certidão.pdf'], ...resto })

const opcoes = {
  comOpcoes: true,
  descontoAtivo: true,
  opcoes: [
    {
      bruto: 20000,
      total: 18000,
      prazo: { tipo: 'ideal' as const, prazoDias: 2, prazo: null, prazoHora: null, soInterpretacao: false },
    },
    {
      bruto: 30000,
      total: 30000,
      prazo: { tipo: 'ideal' as const, prazoDias: 4, prazo: null, prazoHora: null, soInterpretacao: false },
    },
  ],
}

/** Valor como o sistema escreve: espaço inseparável depois do símbolo da moeda ("R$ 1.000,00"). */
const din = (valor: string) => valor.replace(' ', ' ')

const pf = { cliente: { tipo: 'pf' as const, nome: 'João Teste', contato: null } }

// ---------------------------------------------------------------------------

describe('PDF = Word: mesmas linhas de informação, na mesma ordem (R2)', () => {
  for (const layout of ['padrao', 'coordenacao'] as const) {
    describe(layout, () => {
      const ctx = { layout }

      it('empresa com um serviço', () => {
        const { texto } = conferir(conteudoDoWord({ itens: [simples({ formatacao: 'texto_corrido' })] }, ctx))
        expect(texto).toEqual(expect.arrayContaining(['São Paulo, 5 de dezembro de 2026', '• certidão.pdf']))
      })

      it('pessoa física com a chave Pix', () => {
        const { texto } = conferir(conteudoDoWord({ itens: [simples()] }, { ...ctx, ...pf }))
        expect(texto.join('\n')).toContain('11.222.333/0001-81')
      })

      it('pessoa física sem chave Pix: a linha sai', () => {
        const { texto } = conferir(
          conteudoDoWord({ itens: [simples()] }, { ...ctx, ...pf, pix: { chave: null, tipo: null } }),
        )
        expect(texto.join('\n')).not.toMatch(/Chave pix/i)
      })

      it('empresa estrangeira: R$ em todos os valores, invoice, sem Pix', () => {
        const { texto } = conferir(
          conteudoDoWord(
            { itens: [simples()], moeda: 'BRL', numero: '34410' },
            {
              ...ctx,
              cliente: { tipo: 'estrangeira', nome: 'Fictional Corp', contato: 'John Doe' },
              condicao: 'À vista · emissão de invoice',
              formaPagamento: 'Transferência internacional',
            },
          ),
        )
        expect(texto).toContain(din('R$ 100,00'))
      })

      it('desconto: o valor cheio riscado e o com desconto, estimado no valor final', () => {
        const estimado = simples({
          destinos: [
            {
              idioma: 'pt',
              preco: null,
              unidade: null,
              cotacao: { fornecedor: null, fornecedorValor: 1, estimada: true },
            } as never,
          ],
        })
        const c = conteudoDoWord(
          { itens: [estimado], subtotais: [100000], bruto: 100000, total: 90000, desconto: 10000 },
          ctx,
        )
        const { definicao, texto } = conferir(c)
        expect(texto).toContain(`${din('R$ 900,00')} (valor estimado, a confirmar)`)
        expect(trechos(definicao.content, din('R$ 1.000,00'))).toEqual([
          expect.objectContaining({ decoration: 'lineThrough' }),
        ])
        expect(
          trechos(definicao.content, `${din('R$ 900,00')} (valor estimado, a confirmar)`)[0].decoration,
        ).toBeUndefined()
      })

      it('total digitado à mão: sem desconto nem risco', () => {
        const c = conteudoDoWord(
          { itens: [simples()], subtotais: [100000], bruto: 100000, total: 95000, desconto: 10000, totalManual: true },
          ctx,
        )
        const { definicao } = conferir(c)
        expect(trechos(definicao.content, din('R$ 950,00'))[0].decoration).toBeUndefined()
      })

      it('opções: valor e prazo de cada opção, um com desconto', () => {
        const { definicao, texto } = conferir(
          conteudoDoWord(
            { itens: [simples(), item('juramentada', 'en', ['pt'], { quantidadeArquivos: 1 })], ...opcoes },
            ctx,
          ),
        )
        expect(texto).toEqual(
          expect.arrayContaining(['Opção 1 – Tradução Simples', 'Valor com desconto:', din('R$ 180,00')]),
        )
        expect(trechos(definicao.content, din('R$ 200,00'))[0].decoration).toBe('lineThrough')
      })

      it('versão dupla e "+ idioma" numa linha só', () => {
        const etapa1 = item('simples', 'ja', ['pt'], { dupla: { grupo: 'g', etapa: 1 }, quantidadeArquivos: 1 })
        const etapa2 = item('simples', 'pt', ['zh'], { dupla: { grupo: 'g', etapa: 2 } })
        const principal = item('juramentada', 'en', ['pt', 'fr'], { quantidadeArquivos: 3 })
        const extra = item('juramentada', 'es', ['pt'], { origemExtraDe: principal.id })
        const { texto } = conferir(
          conteudoDoWord({ itens: [etapa1, etapa2, principal, extra], subtotais: [10000, 10000, 10000, 10000] }, ctx),
        )
        expect(texto).toEqual(expect.arrayContaining(['Português → Chinês', 'Inglês e Espanhol', 'Português, Francês']))
      })

      it('só interpretação: "Evento: a definir" e sem prazo', () => {
        const c = conteudoDoWord(
          { itens: [item('interpretacao', 'en', ['pt'], { eventos: [{ data: null, inicio: null, fim: null }] })] },
          ctx,
        )
        const { texto } = conferir(c)
        expect(texto).toContain('Evento: a definir')
        expect(texto.join('\n')).not.toContain('Prazo')
      })

      it('apostilamento: sem idiomas e sem seta', () => {
        const c = conteudoDoWord(
          {
            itens: [
              item('apostilamento', null, [], {
                apostilamento: { quantidade: 3, valorCartorio: null, taxaServico: null },
              }),
            ],
          },
          ctx,
        )
        const { texto } = conferir(c)
        expect(texto).not.toContain('→')
        expect(texto).toContain('Quantidade de apostilas: 3')
      })

      it('"mesmo arquivo": a quantidade da linha anterior', () => {
        const b = item('revisao', 'en', [], { mesmoArquivoAnterior: true, quantidadeArquivos: null })
        const { texto } = conferir(conteudoDoWord({ itens: [simples({ quantidadeArquivos: 4 }), b] }, ctx))
        expect(texto.filter((t) => t === 'Quantidade de arquivos: 4')).toHaveLength(2)
      })

      it('prévia: logo depois das condições, em itálico', () => {
        const previa = 'Orçamento prévio, considerando 3 páginas previstas.'
        const { definicao } = conferir(conteudoDoWord({ itens: [simples()] }, { ...ctx, previa }))
        expect(trechos(definicao.content, previa)[0]).toMatchObject({ italics: true, fontSize: 9.5 })
      })

      it('sem cargo: a linha sai', () => {
        const assinatura = {
          nome: 'Bruno Lima',
          cargo: null,
          temImagem: false,
          avisos: ['cargo_nao_configurado' as const],
        }
        const { texto } = conferir(conteudoDoWord({ itens: [simples()] }, { ...ctx, assinatura }))
        expect(texto).toContain('Bruno Lima')
        expect(texto.join('\n')).not.toContain('Consultora')
      })

      it('com e sem imagem da assinatura: a imagem logo acima do nome, 2,4 cm de altura', () => {
        const assinatura = { nome: 'Ana Souza', cargo: 'Consultora', temImagem: true, avisos: [] }
        const c = conteudoDoWord({ itens: [simples()] }, { ...ctx, assinatura })
        const com = conferir(c, pngDeTeste(200, 100))
        const imagem = JSON.stringify(com.definicao.content).match(
          /"image":"data:image\/png;base64,[^"]*","width":([\d.]+),"height":([\d.]+)/,
        )
        expect(imagem && Number(imagem[2])).toBeCloseTo(68.69, 1)
        expect(imagem && Number(imagem[1])).toBeCloseTo(137.37, 1)
        expect(com.avisos).toEqual([])
        const sem = conferir(c, null)
        expect(JSON.stringify(sem.definicao.content)).not.toContain('data:image/png')
      })

      it('imagem ilegível: o PDF sai sem ela e avisa', () => {
        const assinatura = { nome: 'Ana Souza', cargo: 'Consultora', temImagem: true, avisos: [] }
        const c = conteudoDoWord({ itens: [simples()] }, { ...ctx, assinatura })
        const { avisos, definicao } = montarPdf(MODELOS_WORD[layout], c, new Uint8Array([1, 2, 3]))
        expect(avisos).toEqual(['imagem_ilegivel'])
        expect(JSON.stringify(definicao.content)).not.toContain('"image"')
      })

      it('forma de entrega e valor por arquivo (T-121)', () => {
        const juramentada = item('juramentada', 'en', ['pt'], {
          quantidadeArquivos: 2,
          nomesArquivos: ['contrato.pdf', 'certidão.pdf'],
          entrega: 'fisico',
          extras: { apostila: true, envio: { meio: 'correios' } } as never,
        })
        const arquivosComValor = [
          [
            { nome: 'contrato.pdf', valor: 12000 },
            { nome: 'certidão.pdf', valor: 18000 },
          ],
        ]
        const { texto } = conferir(
          conteudoDoWord({ itens: [juramentada], valorPorArquivo: true, arquivosComValor }, ctx),
        )
        expect(texto).toEqual(
          expect.arrayContaining([
            `• contrato.pdf: ${din('R$ 120,00')}`,
            'Forma de entrega: Via física + apostilamento · envio por Correios',
          ]),
        )
      })

      it('extras em linha própria e urgência antes do total, iguais às do Word (T-175)', () => {
        const juramentada = item('juramentada', 'en', ['pt'], {
          quantidadeArquivos: 2,
          nomesArquivos: ['contrato.pdf', 'certidão.pdf'],
          entrega: 'fisico',
          extras: { apostila: true, envio: { meio: 'correios' } } as never,
        })
        const { texto } = conferir(
          conteudoDoWord(
            {
              itens: [juramentada],
              valorPorArquivo: true,
              arquivosComValor: [
                [
                  { nome: 'contrato.pdf', valor: 12000 },
                  { nome: 'certidão.pdf', valor: 18000 },
                ],
              ],
              linhasDosItens: [
                [
                  { tipo: 'servico', destino: null, centavos: 30000 },
                  { tipo: 'apostila', destino: null, centavos: 2000 },
                  { tipo: 'envio', destino: null, centavos: 3000 },
                ],
              ],
              subtotais: [35000],
              urgente: true,
              urgenciaPct: 2000,
              urgenciaValor: 6000,
              bruto: 41000,
              total: 41000,
            },
            ctx,
          ),
        )
        expect(texto).toEqual(
          expect.arrayContaining([
            `Apostilamento: ${din('R$ 20,00')}`,
            `Envio por Correios: ${din('R$ 30,00')}`,
            'Taxa de urgência (20%):',
            din('R$ 60,00'),
          ]),
        )
      })
    })
  }

  it('padrão: formatação e vídeo com as caixas marcadas como no Word', () => {
    const video = item('video', 'en', ['pt'], { videos: [{ duracaoSeg: 4800 }], legenda: true, legendaTipo: 'srt' })
    const { definicao, texto } = conferir(conteudoDoWord({ itens: [simples({ formatacao: 'diagramacao' }), video] }))
    expect(texto).toEqual(expect.arrayContaining(['Diagramação', 'Quantidade de vídeos: 1 (1h20 no total)', 'SRT']))
    // Serviços (2), formatação (Diagramação, Não aplicável), vídeo (transcrição, revisão, SRT, embutida, não aplicável).
    expect(caixas(definicao.content)).toEqual([true, true, true, false, false, false, true, false, false])
  })

  it('padrão sem formatação nem vídeo: os blocos saem', () => {
    const { texto } = conferir(
      conteudoDoWord({ itens: [item('juramentada', 'en', ['pt'], { quantidadeArquivos: 1 })] }),
    )
    expect(texto.join('\n')).not.toMatch(/Se tradução|Se vídeo/)
  })

  it('coordenação com opções: condições numa linha só', () => {
    const { texto } = conferir(
      conteudoDoWord(
        { itens: [simples(), item('juramentada', 'en', ['pt'], { quantidadeArquivos: 1 })], ...opcoes },
        { layout: 'coordenacao' },
      ),
    )
    expect(texto).toContain('Condições de pagamento: 15 dias após a emissão da nota fiscal')
  })
})

describe('cabeçalho, faixas e página do modelo (R3)', () => {
  it('cabeçalho do modelo em todas as páginas; margens do modelo', () => {
    const { definicao } = conferir(conteudoDoWord({ itens: [simples()] }))
    expect(paragrafos(cabecalhoDe(definicao)).filter(Boolean)).toEqual(
      expect.arrayContaining([expect.stringMatching(/^CNPJ: /), expect.stringMatching(/^Telefone: /)]),
    )
    expect(definicao.pageMargins).toEqual([54, 148.85, 54, 72])
    expect(definicao.pageSize).toEqual({ width: 595.3, height: 841.9 })
  })

  it('faixas do corpo (padrão) só na 1ª página; as do cabeçalho (coordenação) em todas', () => {
    const padrao = conferir(conteudoDoWord({ itens: [simples()] })).definicao
    expect(fundoDe(padrao, 1)).toHaveLength(2)
    expect(fundoDe(padrao, 2)).toHaveLength(0)
    const coordenacao = conferir(conteudoDoWord({ itens: [simples()] }, { layout: 'coordenacao' })).definicao
    expect(fundoDe(coordenacao, 2)).toHaveLength(2)
  })

  it('modelo sem cabeçalho legível: o PDF sai sem ele e avisa', () => {
    const { 'word/header2.xml': _, ...semCabecalho } = MODELOS_WORD.padrao
    const { definicao, avisos } = montarPdf(semCabecalho, conteudoDoWord({ itens: [simples()] }))
    expect(avisos).toEqual(['cabecalho_ilegivel'])
    expect(definicao.header).toBeUndefined()
  })

  it('serviço nunca cortado ao meio: cada um num bloco inquebrável', () => {
    const itens = Array.from({ length: 15 }, () => simples())
    const { definicao } = conferir(conteudoDoWord({ itens }))
    const blocos = (definicao.content as unknown as No[]).filter((b) => b.unbreakable)
    const comServico = blocos.filter((b) => paragrafos(b).includes('Tradução Simples'))
    expect(comServico).toHaveLength(15)
    for (const b of comServico) expect(paragrafos(b).filter((t) => t === 'Tradução Simples')).toHaveLength(1)
  })
})
