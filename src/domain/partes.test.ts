import { describe, expect, it } from 'vitest'
import {
  type ArquivoParaDivisao,
  acrescentarParte,
  arquivoIdsDoRotulo,
  criarParciais,
  desfazerDivisao,
  deveDividirAoEscolherExecutor,
  dividirEmMetades,
  dividirUmPorArquivo,
  type EtapaParaReplicar,
  escreverRotuloDeArquivos,
  executorPrincipal,
  intervaloDaParte,
  lerIntervaloDePaginas,
  lerRotuloDeArquivos,
  moverParte,
  type ParcialDoItem,
  type ParteDaEtapa,
  paginasDaParte,
  prazoDaEtapa,
  removerParte,
  replicarParciais,
  rotuloDaParte,
  validarPartes,
} from './partes'

function arquivos(n: number, paginas = 0): ArquivoParaDivisao[] {
  return Array.from({ length: n }, (_, i) => ({ id: `a${i + 1}`, nome: `doc${i + 1}.pdf`, palavras: null, paginas }))
}
function parte(o: Partial<ParteDaEtapa> = {}): ParteDaEtapa {
  return {
    arquivoIds: [],
    parcialNumero: null,
    executorId: null,
    prazo: null,
    hora: null,
    palavras: null,
    iniciada: false,
    pausada: false,
    concluida: false,
    ...o,
  }
}
const base = (o: Partial<ParteDaEtapa> = {}) => [parte({ executorId: 'ex1', prazo: '2026-12-10', hora: '14:00', ...o })]
function valor<T>(r: { ok: true; valor: T } | { ok: false; erro: string }): T {
  if (!r.ok) throw new Error(r.erro)
  return r.valor
}
function erroDe(r: { ok: boolean; erro?: string }): string {
  if (r.ok) throw new Error('era para recusar')
  return r.erro ?? ''
}
const rot = (t: string, n = 10) => valor(lerRotuloDeArquivos(t, n))

describe('lerRotuloDeArquivos (R1)', () => {
  it('lê intervalos e números soltos', () => {
    expect(rot('01-03')).toEqual([1, 2, 3])
    expect(rot('1 a 3')).toEqual([1, 2, 3])
    expect(rot('1 até 3')).toEqual([1, 2, 3])
    expect(rot('1, 3; 5')).toEqual([1, 3, 5])
    expect(rot('3')).toEqual([3])
  })
  it('não repete e mantém a ordem digitada', () => {
    expect(rot('01-03, 02')).toEqual([1, 2, 3])
    expect(rot('5, 1')).toEqual([5, 1])
  })
  it('texto vazio é nenhum arquivo, sem erro', () => {
    expect(rot('')).toEqual([])
    expect(rot('  ')).toEqual([])
  })
  it('recusa o que não dá para entender, em português', () => {
    for (const t of ['3-1', 'texto', '1-', '0', '1-300']) {
      const r = lerRotuloDeArquivos(t, 500)
      expect(r.ok).toBe(false)
    }
    expect(erroDe(lerRotuloDeArquivos('texto', 10))).toMatch(/inválidos/)
    expect(erroDe(lerRotuloDeArquivos('08', 7))).toMatch(/7 arquivos/)
  })
  it('1-300 passa de 200 mesmo com muitos arquivos', () => {
    expect(erroDe(lerRotuloDeArquivos('1-300', 1000))).toMatch(/200/)
  })
})

describe('escreverRotuloDeArquivos (R2)', () => {
  it('escreve com 2 dígitos e junta sequências', () => {
    expect(escreverRotuloDeArquivos([1, 2, 3])).toBe('01-03')
    expect(escreverRotuloDeArquivos([1, 2])).toBe('01-02')
    expect(escreverRotuloDeArquivos([1, 3, 4])).toBe('01, 03-04')
    expect(escreverRotuloDeArquivos([5])).toBe('05')
    expect(escreverRotuloDeArquivos([])).toBe('')
  })
  it('rótulo da parte: PC na parcial, posições nos demais', () => {
    const arqs = arquivos(4)
    expect(rotuloDaParte({ arquivoIds: ['a1'], parcialNumero: 1 }, arqs)).toBe('PC1')
    expect(rotuloDaParte({ arquivoIds: ['a1', 'a2', 'a3'], parcialNumero: null }, arqs)).toBe('01-03')
  })
  it('converte o rótulo em ids', () => {
    expect(valor(arquivoIdsDoRotulo('02-03', arquivos(4)))).toEqual(['a2', 'a3'])
    expect(arquivoIdsDoRotulo('9', arquivos(4)).ok).toBe(false)
  })
})

describe('executorPrincipal e prazoDaEtapa (R7)', () => {
  const ex = (...ids: (string | null)[]) => ids.map((id) => parte({ executorId: id }))
  it('o que aparece em mais partes; empate: o primeiro', () => {
    expect(executorPrincipal(ex('A', 'B', 'A'))).toBe('A')
    expect(executorPrincipal(ex('A', 'B'))).toBe('A')
    expect(executorPrincipal(ex('B', 'A', 'A', 'B'))).toBe('B')
    expect(executorPrincipal(ex(null, null))).toBeNull()
  })
  it('partes concluídas contam', () => {
    const ps = [
      parte({ executorId: 'A', concluida: true }),
      parte({ executorId: 'B' }),
      parte({ executorId: 'A', concluida: true }),
    ]
    expect(executorPrincipal(ps)).toBe('A')
  })
  it('maior prazo entre as partes', () => {
    const r = prazoDaEtapa([parte({ prazo: '2026-12-10' }), parte({ prazo: '2026-12-08' })])
    expect(r?.prazo).toBe('2026-12-10')
    expect(prazoDaEtapa([parte(), parte()])).toBeNull()
  })
  it('a hora acompanha o maior prazo; empate de data: a maior hora; sem hora perde', () => {
    expect(
      prazoDaEtapa([parte({ prazo: '2026-12-10', hora: '10:00' }), parte({ prazo: '2026-12-10', hora: '15:00' })]),
    ).toEqual({ prazo: '2026-12-10', hora: '15:00' })
    expect(
      prazoDaEtapa([parte({ prazo: '2026-12-10', hora: null }), parte({ prazo: '2026-12-10', hora: '09:00' })]),
    ).toEqual({ prazo: '2026-12-10', hora: '09:00' })
    expect(
      prazoDaEtapa([parte({ prazo: '2026-12-10', hora: '08:00' }), parte({ prazo: '2026-12-11', hora: '07:00' })]),
    ).toEqual({ prazo: '2026-12-11', hora: '07:00' })
    expect(prazoDaEtapa([parte({ prazo: '2026-12-10' })])).toEqual({ prazo: '2026-12-10', hora: null })
  })
})

describe('dividirUmPorArquivo (R3, R13)', () => {
  it('7 arquivos: 7 partes na ordem, com executor, prazo e hora da etapa', () => {
    const ps = valor(dividirUmPorArquivo(base(), arquivos(7)))
    expect(ps).toHaveLength(7)
    expect(ps.map((p) => p.arquivoIds)).toEqual(arquivos(7).map((a) => [a.id]))
    for (const p of ps) {
      expect(p.executorId).toBe('ex1')
      expect(p.prazo).toBe('2026-12-10')
      expect(p.hora).toBe('14:00')
      expect(p.parcialNumero).toBeNull()
      expect(p.concluida).toBe(false)
    }
  })
  it('0 ou 1 arquivo continua com 1 parte', () => {
    expect(valor(dividirUmPorArquivo(base(), arquivos(1)))).toHaveLength(1)
    expect(valor(dividirUmPorArquivo(base(), []))).toHaveLength(1)
  })
  it('palavras: da preparação, senão do arquivo, senão nulo', () => {
    const arqs = arquivos(3).map((a, i) => ({ ...a, palavras: i === 0 ? 100 : null }))
    const sem = valor(dividirUmPorArquivo(base(), arqs))
    expect(sem.map((p) => p.palavras)).toEqual([100, null, null])
    const prep = new Map([
      ['a1', 500],
      ['a2', 300],
      ['a3', 200],
    ])
    expect(valor(dividirUmPorArquivo(base(), arqs, prep)).map((p) => p.palavras)).toEqual([500, 300, 200])
  })
  it('preparação com só alguns arquivos: só esses viram parte', () => {
    const prep = new Map([
      ['a2', 10],
      ['a4', 20],
    ])
    const ps = valor(dividirUmPorArquivo(base(), arquivos(4), prep))
    expect(ps.map((p) => p.arquivoIds)).toEqual([['a2'], ['a4']])
    expect(ps.map((p) => p.palavras)).toEqual([10, 20])
  })
  it('etapa já dividida: divide de novo com o primeiro executor encontrado; com parte iniciada ou concluída, recusa', () => {
    const dividida = [
      parte({ executorId: 'B', prazo: '2026-12-08' }),
      parte({ executorId: 'A' }),
      parte({ executorId: 'A', prazo: '2026-12-09' }),
    ]
    const r = valor(dividirUmPorArquivo(dividida, arquivos(2)))
    expect(r.map((p) => p.executorId)).toEqual(['B', 'B'])
    expect(r[0].prazo).toBe('2026-12-09')
    expect(dividirUmPorArquivo([...dividida, parte({ iniciada: true })], arquivos(2)).ok).toBe(false)
    expect(dividirUmPorArquivo([...dividida, parte({ concluida: true })], arquivos(2)).ok).toBe(false)
  })
  it('não altera a entrada', () => {
    const entrada = base()
    const copia = JSON.parse(JSON.stringify(entrada))
    dividirUmPorArquivo(entrada, arquivos(3))
    expect(entrada).toEqual(copia)
  })
})

describe('dividirEmMetades (R4, R13)', () => {
  const rotulos = (ps: ParteDaEtapa[], n: number) => ps.map((p) => rotuloDaParte(p, arquivos(n)))
  it('7 arquivos: 01-04 e 05-07, a 2ª sem executor', () => {
    const ps = valor(dividirEmMetades(base(), arquivos(7)))
    expect(rotulos(ps, 7)).toEqual(['01-04', '05-07'])
    expect(ps.map((p) => p.executorId)).toEqual(['ex1', null])
    expect(ps.map((p) => p.prazo)).toEqual(['2026-12-10', '2026-12-10'])
  })
  it('6 arquivos e 3 arquivos', () => {
    expect(rotulos(valor(dividirEmMetades(base(), arquivos(6))), 6)).toEqual(['01-03', '04-06'])
    expect(rotulos(valor(dividirEmMetades(base(), arquivos(3))), 3)).toEqual(['01-02', '03'])
  })
  it('menos de 2 arquivos: duas partes sem arquivos, a 1ª com executor', () => {
    for (const n of [0, 1]) {
      const ps = valor(dividirEmMetades(base(), arquivos(n)))
      expect(ps).toHaveLength(2)
      expect(ps.every((p) => p.arquivoIds.length === 0)).toBe(true)
      expect(ps.map((p) => p.executorId)).toEqual(['ex1', null])
    }
  })
  it('recusa com parte iniciada', () => {
    expect(dividirEmMetades(base({ iniciada: true }), arquivos(4)).ok).toBe(false)
  })
})

describe('desfazerDivisao (R5, R13)', () => {
  it('volta a 1 parte com o primeiro executor, maior prazo e palavras somadas', () => {
    const ps = [
      parte({ executorId: null, prazo: '2026-12-08', palavras: 10, arquivoIds: ['a1'] }),
      parte({ executorId: 'B', prazo: '2026-12-10', hora: '11:00', palavras: 20, arquivoIds: ['a2'] }),
      parte({ executorId: 'A', prazo: '2026-12-09', palavras: 5, arquivoIds: ['a3'] }),
    ]
    const r = valor(desfazerDivisao(ps))
    expect(r).toHaveLength(1)
    expect(r[0]).toMatchObject({
      executorId: 'B',
      prazo: '2026-12-10',
      hora: '11:00',
      palavras: 35,
      arquivoIds: [],
      parcialNumero: null,
    })
  })
  it('palavras só somam se todas existem', () => {
    const r = valor(desfazerDivisao([parte({ palavras: 10 }), parte({ palavras: null })]))
    expect(r[0].palavras).toBeNull()
  })
  it('parte iniciada ou concluída: recusa', () => {
    expect(desfazerDivisao([parte(), parte({ iniciada: true })]).ok).toBe(false)
    expect(desfazerDivisao([parte(), parte({ concluida: true })]).ok).toBe(false)
  })
  it('etapa de 1 parte continua igual', () => {
    const um = base({ iniciada: true })
    expect(valor(desfazerDivisao(um))).toEqual(um)
  })
})

describe('removerParte, moverParte, acrescentarParte (R6)', () => {
  const tres = [parte({ id: 'p1' }), parte({ id: 'p2' }), parte({ id: 'p3' })]
  it('remove; com 1 parte só, recusa; parte iniciada ou concluída, recusa', () => {
    expect(valor(removerParte([parte({ id: 'p1' }), parte({ id: 'p2' })], 0)).map((p) => p.id)).toEqual(['p2'])
    expect(removerParte([parte()], 0).ok).toBe(false)
    expect(removerParte([parte({ concluida: true }), parte()], 0).ok).toBe(false)
    expect(removerParte([parte({ iniciada: true }), parte()], 0).ok).toBe(false)
    expect(removerParte([parte({ concluida: true }), parte()], 1).ok).toBe(true)
    expect(removerParte(tres, 7).ok).toBe(false)
  })
  it('o arquivo solto depois de remover vira aviso', () => {
    const dividida = valor(dividirUmPorArquivo(base(), arquivos(3)))
    const menos = valor(removerParte(dividida, 1))
    expect(validarPartes(menos, arquivos(3), []).avisos.join(' ')).toMatch(/doc2\.pdf não está em nenhuma parte/)
  })
  it('mover troca com a vizinha; nas pontas não muda; a entrada não é alterada', () => {
    expect(moverParte(tres, 0, -1).map((p) => p.id)).toEqual(['p1', 'p2', 'p3'])
    expect(moverParte(tres, 2, 1).map((p) => p.id)).toEqual(['p1', 'p2', 'p3'])
    expect(moverParte(tres, 1, -1).map((p) => p.id)).toEqual(['p2', 'p1', 'p3'])
    expect(moverParte(tres, 1, 1).map((p) => p.id)).toEqual(['p1', 'p3', 'p2'])
    expect(tres.map((p) => p.id)).toEqual(['p1', 'p2', 'p3'])
  })
  it('acrescentar: parte vazia com o prazo da etapa', () => {
    const r = acrescentarParte([parte({ prazo: '2026-12-08' }), parte({ prazo: '2026-12-10', hora: '09:00' })])
    expect(r).toHaveLength(3)
    expect(r[2]).toMatchObject({ arquivoIds: [], executorId: null, prazo: '2026-12-10', hora: '09:00' })
  })
})

describe('lerIntervaloDePaginas (R8)', () => {
  it('aceita "1-69", "70", "1 a 69", "1 até 69"', () => {
    expect(valor(lerIntervaloDePaginas('1-69'))).toEqual({ de: 1, ate: 69 })
    expect(valor(lerIntervaloDePaginas('7'))).toEqual({ de: 7, ate: 7 })
    expect(valor(lerIntervaloDePaginas('1 a 69'))).toEqual({ de: 1, ate: 69 })
    expect(valor(lerIntervaloDePaginas('1 até 69'))).toEqual({ de: 1, ate: 69 })
  })
  it('recusa fim antes do início, texto, página solta composta e zero', () => {
    for (const t of ['5-3', 'abc', '1-5, abc', '1-5, 8-10', '0', '']) {
      expect(erroDe(lerIntervaloDePaginas(t))).toMatch(/^Intervalo inválido/)
    }
  })
})

describe('criarParciais (R8, R13)', () => {
  const origem = { id: 'e1', itemId: 'i1', destinoId: 'd1', ordem: 1 }
  const entrada = (o: Partial<Parameters<typeof criarParciais>[0]> = {}) => ({
    origem,
    partes: base(),
    arquivoId: 'a1',
    linhas: ['1-69', '70-160'],
    arquivos: arquivos(1, 160),
    etapasSeguintes: [] as EtapaParaReplicar[],
    replicar: false,
    ...o,
  })
  it('PC1 e PC2, com executor e prazo da etapa; substitui as partes', () => {
    const r = valor(criarParciais(entrada()))
    expect(r.parciais).toEqual([
      { numero: 1, arquivoId: 'a1', paginaDe: 1, paginaAte: 69 },
      { numero: 2, arquivoId: 'a1', paginaDe: 70, paginaAte: 160 },
    ])
    expect(r.partesDaEtapa.map((p) => p.parcialNumero)).toEqual([1, 2])
    expect(r.partesDaEtapa.every((p) => p.executorId === 'ex1' && p.prazo === '2026-12-10' && p.hora === '14:00')).toBe(
      true,
    )
    expect(r.partesDaEtapa.map((p) => paginasDaParte(p, arquivos(1, 160), r.parciais))).toEqual([69, 91])
    expect(r.avisos).toEqual([])
  })
  it('recusa com a mensagem do protótipo', () => {
    expect(erroDe(criarParciais(entrada({ linhas: [] })))).toBe('Informe as páginas de cada parcial')
    expect(erroDe(criarParciais(entrada({ linhas: ['  ', ''] })))).toBe('Informe as páginas de cada parcial')
    expect(erroDe(criarParciais(entrada({ linhas: ['1-69'] })))).toBe('Informe pelo menos duas parciais')
    expect(erroDe(criarParciais(entrada({ linhas: ['1-69', '5-3'] })))).toBe('Intervalo inválido: 5-3')
    expect(erroDe(criarParciais(entrada({ linhas: ['abc', '1-3'] })))).toBe('Intervalo inválido: abc')
    expect(erroDe(criarParciais(entrada({ linhas: ['1-5, abc', '6-9'] })))).toMatch(/^Intervalo inválido/)
    expect(erroDe(criarParciais(entrada({ linhas: ['1-5, 8-10', '11-12'] })))).toMatch(/^Intervalo inválido/)
  })
  it('1 página e "1 a 69"', () => {
    const r = valor(criarParciais(entrada({ linhas: ['7', '1 a 69'] })))
    expect(r.parciais.map((p) => p.paginaAte - p.paginaDe + 1)).toEqual([1, 69])
  })
  it('sobreposição e página acima do total criam, com aviso', () => {
    const sobre = valor(criarParciais(entrada({ linhas: ['1-69', '60-100'] })))
    expect(sobre.parciais).toHaveLength(2)
    expect(sobre.avisos.join(' ')).toMatch(/PC1 e PC2 se sobrepõem/)
    const alto = valor(criarParciais(entrada({ linhas: ['1-69', '70-200'] })))
    expect(alto.avisos.join(' ')).toMatch(/PC2 vai até a página 200/)
    const um = valor(criarParciais(entrada({ linhas: ['1-10', '200'] })))
    expect(um.avisos).toHaveLength(1)
  })
  it('cada parte guarda o intervalo da sua parcial (T-71 R11)', () => {
    const r = valor(criarParciais(entrada()))
    expect(r.partesDaEtapa.map((p) => p.parcial)).toEqual([
      { arquivoId: 'a1', paginaDe: 1, paginaAte: 69 },
      { arquivoId: 'a1', paginaDe: 70, paginaAte: 160 },
    ])
  })
  it('página acima do total compara com o total do arquivo, não com a seleção de páginas (T-71 R12)', () => {
    // Arquivo de 160 páginas com a seleção "1-100": paginas = 100, paginasTotais = 160.
    const selecionado: ArquivoParaDivisao[] = [
      { id: 'a1', nome: 'um.pdf', palavras: null, paginas: 100, paginasTotais: 160 },
    ]
    expect(valor(criarParciais(entrada({ arquivos: selecionado }))).avisos).toEqual([])
    const alto = valor(criarParciais(entrada({ arquivos: selecionado, linhas: ['1-69', '70-170'] })))
    expect(alto.avisos).toEqual(['PC2 vai até a página 170, mas o arquivo um.pdf tem 160 páginas.'])
  })
  it('recusa com parte iniciada ou concluída e com arquivo desconhecido', () => {
    expect(erroDe(criarParciais(entrada({ partes: base({ iniciada: true }) })))).toBe(
      'Esta etapa já tem parte iniciada ou concluída: não dá para criar parciais sem perder o andamento.',
    )
    expect(criarParciais(entrada({ partes: base({ concluida: true }) })).ok).toBe(false)
    expect(criarParciais(entrada({ arquivoId: 'zzz' })).ok).toBe(false)
  })
  it('replicar ligado copia para as etapas seguintes; desligado, não', () => {
    const seg: EtapaParaReplicar = {
      id: 'e2',
      itemId: 'i1',
      destinoId: 'd1',
      ordem: 2,
      replicaParcial: true,
      partes: base({ executorId: 'ex2', prazo: '2026-12-12' }),
    }
    const lig = valor(criarParciais(entrada({ replicar: true, etapasSeguintes: [seg] })))
    expect(lig.replicadas).toHaveLength(1)
    expect(lig.replicadas[0].partes[0]).toMatchObject({ parcialNumero: 1, executorId: 'ex2', prazo: '2026-12-12' })
    const desl = valor(criarParciais(entrada({ replicar: false, etapasSeguintes: [seg] })))
    expect(desl.replicadas).toEqual([])
    expect(desl.puladas).toEqual([])
  })
})

describe('replicarParciais (R9)', () => {
  const origem = { id: 'e1', itemId: 'i1', destinoId: 'd1', ordem: 2 }
  const parciais: ParcialDoItem[] = [
    { numero: 1, arquivoId: 'a1', paginaDe: 1, paginaAte: 69 },
    { numero: 2, arquivoId: 'a1', paginaDe: 70, paginaAte: 160 },
  ]
  const et = (id: string, ordem: number, o: Partial<EtapaParaReplicar> = {}): EtapaParaReplicar => ({
    id,
    itemId: 'i1',
    destinoId: 'd1',
    ordem,
    replicaParcial: true,
    partes: [parte({ executorId: `ex-${id}`, prazo: `2026-12-1${ordem}` })],
    ...o,
  })
  it('REV e FIN recebem, com o seu executor e prazo; ASS e CERT são puladas por não replicar', () => {
    const r = replicarParciais(origem, parciais, [
      et('rev', 3),
      et('fin', 4),
      et('ass', 5, { replicaParcial: false }),
      et('cert', 6, { replicaParcial: false }),
    ])
    expect(r.replicadas.map((x) => x.etapaId)).toEqual(['rev', 'fin'])
    expect(r.replicadas[0].partes).toHaveLength(2)
    expect(r.replicadas[0].partes[0]).toMatchObject({
      parcialNumero: 1,
      arquivoIds: ['a1'],
      executorId: 'ex-rev',
      prazo: '2026-12-13',
    })
    expect(r.replicadas[1].partes[1]).toMatchObject({ parcialNumero: 2, executorId: 'ex-fin', prazo: '2026-12-14' })
    expect(r.puladas).toEqual([
      { etapaId: 'ass', motivo: 'nao_replica' },
      { etapaId: 'cert', motivo: 'nao_replica' },
    ])
  })
  it('concluída e já começou são puladas', () => {
    const r = replicarParciais(origem, parciais, [
      et('c', 3, { partes: [parte({ concluida: true })] }),
      et('i', 4, { partes: [parte({ iniciada: true })] }),
      et('m', 5, { partes: [parte({ concluida: true }), parte()] }),
    ])
    expect(r.replicadas).toEqual([])
    expect(r.puladas).toEqual([
      { etapaId: 'c', motivo: 'concluida' },
      { etapaId: 'i', motivo: 'ja_comecou' },
      { etapaId: 'm', motivo: 'ja_comecou' },
    ])
  })
  it('removida, anterior, outro item e outro destino não entram nem aparecem', () => {
    const r = replicarParciais(origem, parciais, [
      et('rem', 3, { removida: true }),
      et('ant', 1),
      et('outroItem', 3, { itemId: 'i2' }),
      et('outroDestino', 3, { destinoId: 'd2' }),
      et('prep', 3, { destinoId: null }),
    ])
    expect(r.replicadas).toEqual([])
    expect(r.puladas).toEqual([])
  })
  it('destino único: preparação posterior conta como o mesmo grupo; anterior nunca recebe', () => {
    const etapas = [et('prepAnt', 1, { destinoId: null }), et('prepPos', 3, { destinoId: null }), et('trd', 4)]
    const r = replicarParciais(origem, parciais, etapas, { destinoUnico: true })
    expect(r.replicadas.map((x) => x.etapaId)).toEqual(['prepPos', 'trd'])
    const varios = replicarParciais(origem, parciais, etapas)
    expect(varios.replicadas.map((x) => x.etapaId)).toEqual(['trd'])
  })
  it('não altera a entrada', () => {
    const etapas = [et('rev', 3)]
    const copia = JSON.parse(JSON.stringify(etapas))
    replicarParciais(origem, parciais, etapas)
    expect(etapas).toEqual(copia)
  })
})

describe('paginasDaParte (R10)', () => {
  const arqs: ArquivoParaDivisao[] = [
    { id: 'a1', nome: 'um.pdf', palavras: null, paginas: 10 },
    { id: 'a2', nome: 'dois.pdf', palavras: null, paginas: 20 },
    { id: 'a3', nome: 'tres.pdf', palavras: null, paginas: 0 },
  ]
  it('parcial: as páginas do intervalo', () => {
    const pc: ParcialDoItem[] = [{ numero: 1, arquivoId: 'a1', paginaDe: 1, paginaAte: 69 }]
    expect(paginasDaParte({ arquivoIds: ['a1'], parcialNumero: 1 }, arqs, pc)).toBe(69)
    expect(paginasDaParte({ arquivoIds: ['a1'], parcialNumero: 9 }, arqs, pc)).toBe(0)
  })
  it('parcial: o intervalo da própria parte vence a busca por número (T-71 R11)', () => {
    // Duas "PC1" do mesmo arquivo (etapas diferentes, sem replicar): a busca por número acharia a primeira.
    const pc: ParcialDoItem[] = [
      { numero: 1, arquivoId: 'a1', paginaDe: 1, paginaAte: 5 },
      { numero: 1, arquivoId: 'a1', paginaDe: 1, paginaAte: 8 },
    ]
    const daRev = { arquivoIds: ['a1'], parcialNumero: 1, parcial: { arquivoId: 'a1', paginaDe: 1, paginaAte: 8 } }
    expect(paginasDaParte(daRev, arqs, pc)).toBe(8)
    expect(intervaloDaParte(daRev, pc)).toEqual({ arquivoId: 'a1', paginaDe: 1, paginaAte: 8 })
    // Sem o intervalo na parte: reserva pelo número e arquivo.
    expect(intervaloDaParte({ arquivoIds: ['a1'], parcialNumero: 1 }, pc)).toEqual({
      arquivoId: 'a1',
      paginaDe: 1,
      paginaAte: 5,
    })
    expect(intervaloDaParte({ arquivoIds: ['a1'], parcialNumero: null }, pc)).toBeNull()
  })
  it('com arquivos: soma; arquivo sem página vale 0', () => {
    expect(paginasDaParte({ arquivoIds: ['a1', 'a2'], parcialNumero: null }, arqs, [])).toBe(30)
    expect(paginasDaParte({ arquivoIds: ['a3'], parcialNumero: null }, arqs, [])).toBe(0)
  })
  it('sem arquivos: total do item', () => {
    expect(paginasDaParte({ arquivoIds: [], parcialNumero: null }, arqs, [])).toBe(30)
  })
})

describe('deveDividirAoEscolherExecutor (R11)', () => {
  it('1 parte, nada começou, 3 arquivos: sim', () => {
    expect(deveDividirAoEscolherExecutor([parte()], arquivos(3))).toBe(true)
  })
  it('1 arquivo, já dividida, parte iniciada ou concluída: não', () => {
    expect(deveDividirAoEscolherExecutor([parte()], arquivos(1))).toBe(false)
    expect(deveDividirAoEscolherExecutor([parte(), parte()], arquivos(3))).toBe(false)
    expect(deveDividirAoEscolherExecutor([parte({ iniciada: true })], arquivos(3))).toBe(false)
    expect(deveDividirAoEscolherExecutor([parte({ concluida: true })], arquivos(3))).toBe(false)
  })
})

describe('validarPartes (R12)', () => {
  const arqs = arquivos(3, 100)
  it('arquivo em duas partes: aviso', () => {
    const v = validarPartes([parte({ arquivoIds: ['a1', 'a2'] }), parte({ arquivoIds: ['a2', 'a3'] })], arqs, [])
    expect(v.erros).toEqual([])
    expect(v.avisos).toEqual(['O arquivo doc2.pdf está em mais de uma parte.'])
  })
  it('arquivo do item sem parte: aviso', () => {
    const v = validarPartes([parte({ arquivoIds: ['a1'] }), parte({ arquivoIds: ['a2'] })], arqs, [])
    expect(v.avisos).toEqual(['O arquivo doc3.pdf não está em nenhuma parte.'])
  })
  it('etapa de 1 parte sem arquivos cobre o item todo: sem aviso', () => {
    expect(validarPartes([parte()], arqs, [])).toEqual({ erros: [], avisos: [] })
  })
  it('arquivo inexistente e parcial inexistente: erro', () => {
    const v = validarPartes([parte({ arquivoIds: ['zzz'] }), parte({ arquivoIds: ['a1'], parcialNumero: 4 })], arqs, [])
    expect(v.erros).toHaveLength(2)
  })
  it('partes de parcial no mesmo arquivo: sem aviso de repetição', () => {
    const pc: ParcialDoItem[] = [
      { numero: 1, arquivoId: 'a1', paginaDe: 1, paginaAte: 50 },
      { numero: 2, arquivoId: 'a1', paginaDe: 51, paginaAte: 100 },
    ]
    const ps = [parte({ arquivoIds: ['a1'], parcialNumero: 1 }), parte({ arquivoIds: ['a1'], parcialNumero: 2 })]
    const v = validarPartes(ps, arquivos(1, 100), pc)
    expect(v).toEqual({ erros: [], avisos: [] })
  })
  it('parciais sobrepostas e página acima do total: aviso', () => {
    const pc: ParcialDoItem[] = [
      { numero: 1, arquivoId: 'a1', paginaDe: 1, paginaAte: 60 },
      { numero: 2, arquivoId: 'a1', paginaDe: 50, paginaAte: 120 },
    ]
    const ps = [parte({ arquivoIds: ['a1'], parcialNumero: 1 }), parte({ arquivoIds: ['a1'], parcialNumero: 2 })]
    const v = validarPartes(ps, arquivos(1, 100), pc)
    expect(v.avisos).toHaveLength(2)
  })
  it('sobreposição pelo intervalo de cada parte: duas "PC1" de etapas diferentes no item não geram aviso falso', () => {
    // O item tem PC1 1-5 (outra etapa) e PC1 1-8 + PC2 9-10 (esta etapa).
    const pc: ParcialDoItem[] = [
      { numero: 1, arquivoId: 'a1', paginaDe: 1, paginaAte: 5 },
      { numero: 1, arquivoId: 'a1', paginaDe: 1, paginaAte: 8 },
      { numero: 2, arquivoId: 'a1', paginaDe: 9, paginaAte: 10 },
    ]
    const ps = [
      parte({ arquivoIds: ['a1'], parcialNumero: 1, parcial: { arquivoId: 'a1', paginaDe: 1, paginaAte: 8 } }),
      parte({ arquivoIds: ['a1'], parcialNumero: 2, parcial: { arquivoId: 'a1', paginaDe: 9, paginaAte: 10 } }),
    ]
    expect(validarPartes(ps, arquivos(1, 10), pc)).toEqual({ erros: [], avisos: [] })
    // Parte com o intervalo dispensa a parcial na lista do item.
    expect(validarPartes(ps, arquivos(1, 10), []).erros).toEqual([])
  })
  it('arquivo com seleção de páginas não gera aviso falso de página acima do total', () => {
    const sel: ArquivoParaDivisao[] = [{ id: 'a1', nome: 'um.pdf', palavras: null, paginas: 4, paginasTotais: 10 }]
    const ps = [
      parte({ arquivoIds: ['a1'], parcialNumero: 1, parcial: { arquivoId: 'a1', paginaDe: 1, paginaAte: 5 } }),
      parte({ arquivoIds: ['a1'], parcialNumero: 2, parcial: { arquivoId: 'a1', paginaDe: 6, paginaAte: 10 } }),
    ]
    expect(validarPartes(ps, sel, []).avisos).toEqual([])
  })
})
