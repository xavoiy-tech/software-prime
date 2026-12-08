import { describe, expect, it } from 'vitest'
import {
  agruparHistorico,
  cargaDaEquipe,
  cargaDoExecutor,
  type EtapaDaFila,
  filaDoExecutor,
  finalizacaoOculta,
  historicoDoExecutor,
  horaCurta,
  type ItemDaFila,
  type JobParaFila,
  motivoDeEspera,
  type ParteDaFila,
  partesSemExecutor,
  rotuloDoDia,
  semanaDe,
  situacaoDaParte,
  textoDaRodada,
  textoDoMotivo,
} from './fila'

// ---------------------------------------------------------------------------
// Construtores

let seq = 0
const parte = (o: Partial<ParteDaFila> = {}): ParteDaFila => ({
  id: `p${++seq}`,
  executorId: null,
  executorExterno: false,
  iniciada: false,
  pausada: false,
  concluida: false,
  numero: 1,
  arquivoIds: [],
  parcialNumero: null,
  prazo: null,
  hora: null,
  palavras: null,
  priorizadaEm: null,
  iniciadaEm: null,
  concluidaEm: null,
  palavrasContadas: null,
  ...o,
})

const etapa = (o: Partial<EtapaDaFila> & { executor?: string | null } = {}): EtapaDaFila => {
  const { executor, ...resto } = o
  return {
    id: `e${++seq}`,
    etapaCod: 'TRD',
    itemId: 'i1',
    destinoId: 'd1',
    cadeia: Number((resto.itemId ?? 'i1').replace(/\D/g, '')) || 1,
    ordem: 1,
    revisaoParalela: false,
    partes: [parte({ executorId: executor === undefined ? null : executor })],
    revisorFinaliza: false,
    rodada: 1,
    correcao: false,
    contaEmTarefas: false,
    mostraImagens: false,
    palavrasPadrao: null,
    ...resto,
  }
}

const item = (o: Partial<ItemDaFila> = {}): ItemDaFila => ({
  id: 'i1',
  arquivos: [],
  parciais: [],
  imagens: null,
  ...o,
})
const arq = (id: string, nome = `${id}.docx`, paginas = 0, palavras: number | null = null) => ({
  id,
  nome,
  paginas,
  palavras,
})
const tresArquivos = [
  arq('a1', 'um.docx', 10, 1000),
  arq('a2', 'dois.docx', 20, 2000),
  arq('a3', 'tres.docx', 30, 3000),
]

const job = (o: Partial<JobParaFila> = {}): JobParaFila => ({
  id: `j${++seq}`,
  etapas: [],
  liberado: false,
  cancelado: false,
  emStandBy: false,
  motivoStandBy: null,
  prontoMarcado: false,
  prazo: null,
  prazoHora: null,
  itens: [item()],
  ...o,
})

const ANA = 'ana'
const BRUNA = 'bruna'
const ANDRE = 'andre'

const nomes = {
  nomeDaEtapa: (c: string) => (c === 'TRD' ? 'Tradução' : c === 'REV' ? 'Revisão' : c === 'FIN' ? 'Finalização' : c),
  nomeDaPessoa: (id: string) => ({ ana: 'Ana', bruna: 'Bruna', andre: 'André' })[id] ?? id,
}

const textos = (linhas: ReturnType<typeof filaDoExecutor>) =>
  linhas.map((l) => (l.motivo ? textoDoMotivo(l.motivo, nomes) : l.situacao))

// ---------------------------------------------------------------------------

describe('situacaoDaParte (R1)', () => {
  it('lê o início primeiro', () => {
    expect(situacaoDaParte({ iniciada: true, pausada: false })).toBe('em_andamento')
    expect(situacaoDaParte({ iniciada: true, pausada: true })).toBe('pausado')
    expect(situacaoDaParte({ iniciada: false, pausada: false })).toBe('disponivel')
  })
  it('pausada sem iniciada é dado inválido e vale como disponível', () => {
    expect(situacaoDaParte({ iniciada: false, pausada: true })).toBe('disponivel')
  })
})

describe('textoDaRodada (R8)', () => {
  it('escreve correção e rodada', () => {
    expect(textoDaRodada(1, false)).toBe('')
    expect(textoDaRodada(2, false)).toBe(' · 2ª')
    expect(textoDaRodada(1, true)).toBe(' · correção')
    expect(textoDaRodada(2, true)).toBe(' · correção · 2ª')
  })
})

describe('filtro das linhas (R2)', () => {
  it('traz uma linha para a parte aberta da pessoa', () => {
    const l = filaDoExecutor([job({ etapas: [etapa({ executor: ANA })] })], ANA)
    expect(l).toHaveLength(1)
    expect(l[0].situacao).toBe('disponivel')
    expect(l[0].etapaAtual).toBe(true)
    expect(l[0].executorId).toBe(ANA)
  })
  it('job liberado ou cancelado não gera linha', () => {
    const e = [etapa({ executor: ANA })]
    expect(filaDoExecutor([job({ etapas: e, liberado: true })], ANA)).toEqual([])
    expect(filaDoExecutor([job({ etapas: e, cancelado: true })], ANA)).toEqual([])
  })
  it('etapa concluída, parte concluída, parte de outra pessoa e etapa removida ficam fora', () => {
    const concluida = etapa({ partes: [parte({ executorId: ANA, concluida: true })], ordem: 1 })
    const mista = etapa({
      ordem: 2,
      partes: [parte({ executorId: ANA, concluida: true }), parte({ executorId: BRUNA, numero: 2 })],
    })
    const removida = etapa({ ordem: 3, executor: ANA, removida: true })
    expect(filaDoExecutor([job({ etapas: [concluida, mista, removida] })], ANA)).toEqual([])
  })
  it('job em stand by: todas aguardando, com o motivo do job (inclusive a etapa atual)', () => {
    const j = job({
      emStandBy: true,
      motivoStandBy: 'cliente pediu pausa',
      etapas: [etapa({ executor: ANA, ordem: 1 }), etapa({ executor: ANA, ordem: 2, etapaCod: 'REV' })],
    })
    const l = filaDoExecutor([j], ANA)
    expect(l.map((x) => x.situacao)).toEqual(['aguardando', 'aguardando'])
    expect(l.every((x) => !x.etapaAtual)).toBe(true)
    expect(textos(l)).toEqual(['Job em stand by: cliente pediu pausa', 'Job em stand by: cliente pediu pausa'])
  })
  it('stand by sem motivo preenchido: motivo nulo, sem erro', () => {
    const j = job({ emStandBy: true, motivoStandBy: undefined, etapas: [etapa({ executor: ANA })] })
    const l = filaDoExecutor([j], ANA)
    expect(l[0].motivo).toEqual({ tipo: 'stand_by', motivo: null })
    expect(textoDoMotivo(l[0].motivo!, nomes)).toBe('Job em stand by')
  })
  it('etapa iniciada aparece como em andamento e pausada como pausado', () => {
    const j = job({
      etapas: [
        etapa({ executor: ANA, ordem: 1, partes: [parte({ executorId: ANA, iniciada: true })] }),
        etapa({
          executor: ANA,
          ordem: 1,
          itemId: 'i2',
          partes: [parte({ executorId: ANA, iniciada: true, pausada: true })],
        }),
      ],
      itens: [item(), item({ id: 'i2' })],
    })
    expect(filaDoExecutor([j], ANA).map((x) => x.situacao)).toEqual(['em_andamento', 'pausado'])
  })
})

describe('aguardando na mesa (R3, R10)', () => {
  const trdDividida = (p1: Partial<ParteDaFila>, p2: Partial<ParteDaFila>) =>
    etapa({
      ordem: 1,
      partes: [
        parte({ numero: 1, arquivoIds: ['a1'], executorId: ANDRE, ...p1 }),
        parte({ numero: 2, arquivoIds: ['a2'], executorId: ANDRE, ...p2 }),
      ],
    })
  const revDividida = () =>
    etapa({
      ordem: 2,
      etapaCod: 'REV',
      partes: [
        parte({ numero: 1, arquivoIds: ['a1'], executorId: BRUNA }),
        parte({ numero: 2, arquivoIds: ['a2'], executorId: BRUNA }),
      ],
    })
  const itemDois = item({ arquivos: [arq('a1', 'um.docx'), arq('a2', 'dois.docx')] })

  it('REV do Doc. 02 espera a TRD do Doc. 02; a do Doc. 01 está livre', () => {
    const j = job({
      etapas: [trdDividida({ concluida: true }, {}), revDividida()],
      itens: [itemDois],
    })
    const l = filaDoExecutor([j], BRUNA)
    expect(l.map((x) => [x.rotulo, x.situacao])).toEqual([
      ['Doc. 01', 'disponivel'],
      ['Doc. 02', 'aguardando'],
    ])
    expect(l[1].etapaAtual).toBe(true)
    expect(textoDoMotivo(l[1].motivo!, nomes)).toBe('Aguardando tradução do Doc. 02 (André)')
  })
  it('parcial: a REV da PC1 espera a TRD da PC1', () => {
    const trd = etapa({
      ordem: 1,
      partes: [
        parte({ numero: 1, arquivoIds: ['a1'], parcialNumero: 1, executorId: ANDRE }),
        parte({ numero: 2, arquivoIds: ['a1'], parcialNumero: 2, executorId: ANDRE, concluida: true }),
      ],
    })
    const rev = etapa({
      ordem: 2,
      etapaCod: 'REV',
      partes: [
        parte({ numero: 1, arquivoIds: ['a1'], parcialNumero: 1, executorId: BRUNA }),
        parte({ numero: 2, arquivoIds: ['a1'], parcialNumero: 2, executorId: BRUNA }),
      ],
    })
    const it1 = item({
      arquivos: [arq('a1')],
      parciais: [
        { numero: 1, arquivoId: 'a1', paginaDe: 1, paginaAte: 69 },
        { numero: 2, arquivoId: 'a1', paginaDe: 70, paginaAte: 100 },
      ],
    })
    const l = filaDoExecutor([job({ etapas: [trd, rev], itens: [it1] })], BRUNA)
    expect(l.map((x) => [x.rotulo, x.situacao])).toEqual([
      ['PC2', 'disponivel'],
      ['PC1', 'aguardando'],
    ])
    expect(textoDoMotivo(l[1].motivo!, nomes)).toBe('Aguardando tradução da PC1 (André)')
  })
  it('anterior concluída → livre; anterior inteira aberta → aguardando com o executor principal', () => {
    const concluida = etapa({ ordem: 1, partes: [parte({ executorId: ANDRE, concluida: true })] })
    const rev = etapa({ ordem: 2, etapaCod: 'REV', executor: BRUNA })
    expect(filaDoExecutor([job({ etapas: [concluida, rev] })], BRUNA)[0].situacao).toBe('disponivel')

    const aberta = etapa({ ordem: 1, executor: ANDRE })
    const rev2 = etapa({ ordem: 2, etapaCod: 'REV', executor: BRUNA, revisaoParalela: true })
    const l = filaDoExecutor([job({ etapas: [aberta, rev2] })], BRUNA)
    expect(textos(l)).toEqual(['Aguardando tradução (André)'])
  })
  it('anterior sem executor: sem parênteses', () => {
    const aberta = etapa({ ordem: 1, executor: null })
    const rev = etapa({ ordem: 2, etapaCod: 'REV', executor: BRUNA, revisaoParalela: true })
    expect(textos(filaDoExecutor([job({ etapas: [aberta, rev] })], BRUNA))).toEqual(['Aguardando tradução'])
  })
  it('preparação anterior (destino vazio): a TRD espera a preparação do mesmo item; outro item ou destino não conta', () => {
    const prep = etapa({ ordem: 1, etapaCod: 'PREP', destinoId: null, executor: ANDRE })
    const trd = etapa({ ordem: 2, executor: BRUNA, destinoId: 'd1', revisaoParalela: true })
    expect(textos(filaDoExecutor([job({ etapas: [prep, trd] })], BRUNA))).toEqual(['Aguardando prep (André)'])

    const outroItem = etapa({ ordem: 1, itemId: 'i2', destinoId: null, executor: ANDRE })
    const outroDestino = etapa({ ordem: 1, destinoId: 'd2', executor: ANDRE })
    const j = job({ etapas: [outroItem, outroDestino, trd], itens: [item(), item({ id: 'i2' })] })
    expect(filaDoExecutor([j], BRUNA)[0].situacao).toBe('disponivel')
  })
})

describe('aguardando na espera (R4)', () => {
  it('etapa futura espera a etapa aberta anterior mais próxima, com os executores das partes abertas', () => {
    const trd = etapa({ ordem: 1, executor: ANDRE })
    const rev = etapa({
      ordem: 2,
      etapaCod: 'REV',
      partes: [
        parte({ executorId: BRUNA, concluida: true, numero: 1 }),
        parte({ executorId: ANDRE, numero: 2 }),
        parte({ executorId: BRUNA, numero: 3 }),
      ],
    })
    const fin = etapa({ ordem: 3, etapaCod: 'FIN', executor: ANA })
    const l = filaDoExecutor([job({ etapas: [trd, rev, fin] })], ANA)
    expect(l).toHaveLength(1)
    expect(l[0].etapaAtual).toBe(false)
    expect(textos(l)).toEqual(['Aguardando revisão (André, Bruna)'])
  })
  it('ignora etapa removida entre as duas', () => {
    const trd = etapa({ ordem: 1, executor: ANDRE })
    const removida = etapa({ ordem: 2, etapaCod: 'REV', executor: BRUNA, removida: true })
    const fin = etapa({ ordem: 3, etapaCod: 'FIN', executor: ANA })
    expect(textos(filaDoExecutor([job({ etapas: [trd, removida, fin] })], ANA))).toEqual([
      'Aguardando tradução (André)',
    ])
  })
  it('sem etapa aberta anterior compatível: aguarda as etapas atuais do job', () => {
    // A (item i2) e B (item i1) estão na mesma cadeia e no mesmo destino: só A é atual; B não tem anterior do seu item
    const a = etapa({ ordem: 1, itemId: 'i2', cadeia: 1, executor: ANDRE })
    const b = etapa({ ordem: 2, itemId: 'i1', cadeia: 1, etapaCod: 'FIN', executor: ANA })
    const rev = etapa({
      ordem: 1,
      etapaCod: 'REV',
      itemId: 'i3',
      partes: [parte({ executorId: BRUNA, numero: 1, arquivoIds: ['x'] }), parte({ executorId: ANDRE, numero: 2 })],
    })
    const j = job({ etapas: [a, b, rev], itens: [item(), item({ id: 'i2' }), item({ id: 'i3' })] })
    const l = filaDoExecutor([j], ANA)
    expect(l).toHaveLength(1)
    expect(l[0].etapaAtual).toBe(false)
    expect(l[0].motivo).toEqual({
      tipo: 'etapas_atuais',
      etapas: [
        { etapaCod: 'TRD', executorIds: [ANDRE] },
        { etapaCod: 'REV', executorIds: [] },
      ],
    })
    expect(textoDoMotivo(l[0].motivo!, nomes)).toBe('Aguardando tradução (André), revisão')
  })
  it('motivoDeEspera devolve nulo para linha livre', () => {
    const e = etapa({ executor: ANA })
    const j = job({ etapas: [e] })
    expect(motivoDeEspera(j, e, { posicaoDoArquivo: null, parcialNumero: null, arquivoId: null }, true)).toBeNull()
  })
})

describe('textoDoMotivo (R10)', () => {
  it('escreve os quatro formatos e aceita "você"', () => {
    const voce = { ...nomes, nomeDaPessoa: () => 'você' }
    expect(textoDoMotivo({ tipo: 'stand_by', motivo: 'faltam dados' }, voce)).toBe('Job em stand by: faltam dados')
    expect(
      textoDoMotivo(
        { tipo: 'etapa', etapaCod: 'REV', executorIds: [ANA], posicaoDoArquivo: null, parcialNumero: null },
        voce,
      ),
    ).toBe('Aguardando revisão (você)')
    expect(
      textoDoMotivo(
        { tipo: 'etapa', etapaCod: 'TRD', executorIds: [ANDRE], posicaoDoArquivo: '02', parcialNumero: null },
        nomes,
      ),
    ).toBe('Aguardando tradução do Doc. 02 (André)')
    expect(
      textoDoMotivo(
        { tipo: 'etapa', etapaCod: 'TRD', executorIds: [], posicaoDoArquivo: null, parcialNumero: 1 },
        nomes,
      ),
    ).toBe('Aguardando tradução da PC1')
    expect(
      textoDoMotivo(
        {
          tipo: 'etapas_atuais',
          etapas: [
            { etapaCod: 'TRD', executorIds: [] },
            { etapaCod: 'REV', executorIds: [BRUNA] },
          ],
        },
        nomes,
      ),
    ).toBe('Aguardando tradução, revisão (Bruna)')
  })
})

describe('finalização escondida (R5)', () => {
  const cadeia = (opcoes: { revFin?: boolean; finExecutor?: string | null; entre?: boolean; finItem?: string }) => {
    const rev = etapa({
      ordem: 2,
      etapaCod: 'REV',
      revisorFinaliza: opcoes.revFin ?? true,
      partes: [parte({ executorId: BRUNA, numero: 1 }), parte({ executorId: ANA, numero: 2 })],
    })
    const trd = etapa({ ordem: 1, executor: ANDRE })
    const trdEntre = etapa({ ordem: 3, executor: ANDRE })
    const fin = etapa({
      ordem: 4,
      etapaCod: 'FIN',
      executor: opcoes.finExecutor === undefined ? BRUNA : opcoes.finExecutor,
      itemId: opcoes.finItem ?? 'i1',
    })
    const etapas = opcoes.entre ? [trd, rev, trdEntre, fin] : [trd, rev, fin]
    return { etapas, fin, rev }
  }

  it('REV com revisorFinaliza e a mesma pessoa na FIN: a FIN some e a REV vem marcada', () => {
    const { etapas, fin } = cadeia({})
    const j = job({ etapas, itens: [item(), item({ id: 'i2' })] })
    expect(finalizacaoOculta(etapas, fin, BRUNA)).toBe(true)
    const l = filaDoExecutor([j], BRUNA)
    expect(l.map((x) => x.etapaCod)).toEqual(['REV'])
    expect(l[0].revisaoComFinalizacao).toBe(true)
  })
  it('FIN de outra pessoa aparece (e a REV continua marcada)', () => {
    const { etapas, fin, rev } = cadeia({ finExecutor: ANDRE })
    expect(finalizacaoOculta(etapas, fin, ANDRE)).toBe(false)
    const l = filaDoExecutor([job({ etapas })], ANDRE)
    expect(l.some((x) => x.etapaCod === 'FIN')).toBe(true)
    const rb = filaDoExecutor([job({ etapas })], BRUNA)
    expect(rb.find((x) => x.etapaCod === 'REV')?.revisaoComFinalizacao).toBe(true)
    expect(rev.revisorFinaliza).toBe(true)
  })
  it('FIN sem executor some', () => {
    const { etapas, fin } = cadeia({ finExecutor: null })
    expect(finalizacaoOculta(etapas, fin, null)).toBe(true)
    expect(finalizacaoOculta(etapas, fin, ANDRE)).toBe(true)
  })
  it('TRD entre a REV e a FIN: a FIN aparece', () => {
    const { etapas, fin } = cadeia({ entre: true })
    expect(finalizacaoOculta(etapas, fin, BRUNA)).toBe(false)
  })
  it('REV sem revisorFinaliza: a FIN aparece; sem REV nenhuma: aparece', () => {
    const { etapas, fin } = cadeia({ revFin: false })
    expect(finalizacaoOculta(etapas, fin, BRUNA)).toBe(false)
    const soTrd = [etapa({ ordem: 1, executor: ANDRE }), fin]
    expect(finalizacaoOculta(soTrd, fin, BRUNA)).toBe(false)
  })
  it('FIN de outro item ou destino não é afetada', () => {
    const { etapas, fin } = cadeia({ finItem: 'i2' })
    expect(finalizacaoOculta(etapas, fin, BRUNA)).toBe(false)
    const { etapas: e2 } = cadeia({})
    const finOutroDestino = { ...e2[2], destinoId: 'd9' }
    expect(finalizacaoOculta([e2[0], e2[1], finOutroDestino], finOutroDestino, BRUNA)).toBe(false)
  })
  it('a pessoa só em parte da REV dividida também esconde', () => {
    const { etapas } = cadeia({ finExecutor: ANA })
    expect(finalizacaoOculta(etapas, etapas[2], ANA)).toBe(true)
  })
  it('só vale para etapa FIN', () => {
    const { etapas } = cadeia({})
    expect(finalizacaoOculta(etapas, etapas[0], ANDRE)).toBe(false)
  })
  it('REV movida acima da tradução com a caixa marcada: a FIN não é do revisor e a REV não diz "+ finalização"', () => {
    // Ordem trd(1), rev(2), fin(4) → a REV sobe acima da TRD: rev(1), trd(2), fin(4).
    const rev = etapa({ ordem: 1, etapaCod: 'REV', revisorFinaliza: true, executor: BRUNA, revisaoParalela: true })
    const trd = etapa({ ordem: 2, executor: ANDRE })
    const fin = etapa({ ordem: 4, etapaCod: 'FIN', executor: BRUNA })
    const l = filaDoExecutor([job({ etapas: [rev, trd, fin] })], BRUNA)
    expect(l.map((x) => [x.etapaCod, x.revisaoComFinalizacao])).toEqual([
      ['REV', false],
      ['FIN', false],
    ])
  })
  it('REV com a caixa marcada mas sem FIN no grupo: não diz "+ finalização"', () => {
    const rev = etapa({ ordem: 1, etapaCod: 'REV', revisorFinaliza: true, executor: BRUNA })
    const l = filaDoExecutor([job({ etapas: [rev] })], BRUNA)
    expect(l[0].revisaoComFinalizacao).toBe(false)
  })
})

describe('linhas por arquivo (R6, R8)', () => {
  it('etapa inteira com 1 arquivo: uma linha com a posição e o nome, sem rótulo', () => {
    const j = job({ etapas: [etapa({ executor: ANA })], itens: [item({ arquivos: [arq('a1', 'um.docx', 7)] })] })
    const [l] = filaDoExecutor([j], ANA)
    expect(l.posicaoDoArquivo).toBe('01')
    expect(l.arquivoNome).toBe('um.docx')
    expect(l.rotulo).toBe('')
    expect(l.linhaPorArquivo).toBe(false)
    expect(l.paginas).toBe(7)
  })
  it('etapa inteira com 3 arquivos: três linhas, mesma parte, com os dados do arquivo', () => {
    const e = etapa({ executor: ANA })
    const l = filaDoExecutor([job({ etapas: [e], itens: [item({ arquivos: tresArquivos })] })], ANA)
    expect(l.map((x) => x.rotulo)).toEqual(['Doc. 01', 'Doc. 02', 'Doc. 03'])
    expect(new Set(l.map((x) => x.parteId))).toEqual(new Set([e.partes[0].id]))
    expect(l.every((x) => x.linhaPorArquivo && x.situacao === 'disponivel')).toBe(true)
    expect(l.map((x) => x.arquivoId)).toEqual(['a1', 'a2', 'a3'])
    expect(l.map((x) => x.paginas)).toEqual([10, 20, 30])
    expect(l.map((x) => x.palavras)).toEqual([1000, 2000, 3000])
    expect(l.map((x) => x.palavrasSugeridas)).toEqual([1000, 2000, 3000])
    expect(l.map((x) => x.arquivoNome)).toEqual(['um.docx', 'dois.docx', 'tres.docx'])
  })
  it('linhas por arquivo aguardando também são "aguardando", nunca em andamento', () => {
    const trd = etapa({ ordem: 1, executor: ANDRE })
    const rev = etapa({ ordem: 2, etapaCod: 'REV', executor: BRUNA, revisaoParalela: true })
    const l = filaDoExecutor([job({ etapas: [trd, rev], itens: [item({ arquivos: tresArquivos })] })], BRUNA)
    expect(l).toHaveLength(3)
    expect(l.every((x) => x.situacao === 'aguardando')).toBe(true)
  })
  it('etapa inteira com 0 arquivos: uma linha; com 3 arquivos mas já iniciada: uma linha em andamento', () => {
    const sem = filaDoExecutor([job({ etapas: [etapa({ executor: ANA })] })], ANA)
    expect(sem).toHaveLength(1)
    const iniciada = etapa({ partes: [parte({ executorId: ANA, iniciada: true })] })
    const l = filaDoExecutor([job({ etapas: [iniciada], itens: [item({ arquivos: tresArquivos })] })], ANA)
    expect(l).toHaveLength(1)
    expect(l[0].situacao).toBe('em_andamento')
    expect(l[0].linhaPorArquivo).toBe(false)
    expect(l[0].posicaoDoArquivo).toBeNull()
    expect(l[0].paginas).toBe(60)
  })
  it('parte com vários arquivos, com 1 arquivo, sem arquivos e parcial', () => {
    const e = etapa({
      partes: [
        parte({ numero: 1, executorId: ANA, arquivoIds: ['a1', 'a2', 'a3'], prazo: '2026-12-01' }),
        parte({ numero: 2, executorId: ANA, arquivoIds: ['a2'], prazo: '2026-12-02' }),
        parte({ numero: 3, executorId: ANA, prazo: '2026-12-03' }),
        parte({ numero: 4, executorId: ANA, arquivoIds: ['a3'], parcialNumero: 1, prazo: '2026-12-04' }),
      ],
    })
    const it1 = item({
      arquivos: tresArquivos,
      parciais: [{ numero: 1, arquivoId: 'a3', paginaDe: 1, paginaAte: 69 }],
    })
    const l = filaDoExecutor([job({ etapas: [e], itens: [it1] })], ANA)
    expect(l.map((x) => x.rotulo)).toEqual(['Doc. 01-03', 'Doc. 02', 'Parte 3', 'PC1'])
    expect(l.map((x) => x.posicaoDoArquivo)).toEqual([null, '02', null, null])
    expect(l.map((x) => x.arquivoNome)).toEqual([null, 'dois.docx', null, 'tres.docx'])
    expect(l.map((x) => x.paginas)).toEqual([60, 20, 60, 69])
    expect(l[3].intervaloDePaginas).toEqual({ de: 1, ate: 69 })
    expect(l[0].intervaloDePaginas).toBeNull()
    expect(l.every((x) => !x.linhaPorArquivo)).toBe(true)
  })
  it('duas parciais "PC1" do mesmo arquivo em etapas diferentes: cada parte usa o próprio intervalo (T-71 R11)', () => {
    const trd = etapa({
      ordem: 1,
      partes: [
        parte({ numero: 1, executorId: ANA, arquivoIds: ['a1'], parcialNumero: 1, parcialId: 'x1' }),
        parte({ numero: 2, executorId: ANA, arquivoIds: ['a1'], parcialNumero: 2, parcialId: 'x2' }),
      ].map((p, k) => ({
        ...p,
        parcial: { arquivoId: 'a1', paginaDe: k === 0 ? 1 : 6, paginaAte: k === 0 ? 5 : 10 },
      })),
    })
    const rev = etapa({
      ordem: 2,
      etapaCod: 'REV',
      revisaoParalela: true,
      partes: [
        parte({
          numero: 1,
          executorId: ANA,
          arquivoIds: ['a1'],
          parcialNumero: 1,
          parcialId: 'y1',
          parcial: { arquivoId: 'a1', paginaDe: 1, paginaAte: 8 },
        }),
      ],
    })
    const it1 = item({
      arquivos: tresArquivos,
      // As duas PC1 do mesmo arquivo; a busca por número acharia sempre a primeira.
      parciais: [
        { numero: 1, arquivoId: 'a1', paginaDe: 1, paginaAte: 5 },
        { numero: 2, arquivoId: 'a1', paginaDe: 6, paginaAte: 10 },
        { numero: 1, arquivoId: 'a1', paginaDe: 1, paginaAte: 8 },
      ],
    })
    const l = filaDoExecutor([job({ etapas: [trd, rev], itens: [it1] })], ANA)
    const daRev = l.find((x) => x.etapaCod === 'REV')
    expect(daRev?.intervaloDePaginas).toEqual({ de: 1, ate: 8 })
    expect(daRev?.paginas).toBe(8)
    const daTrd = l.filter((x) => x.etapaCod === 'TRD')
    expect(daTrd.map((x) => x.intervaloDePaginas)).toEqual([
      { de: 1, ate: 5 },
      { de: 6, ate: 10 },
    ])
    expect(daTrd.map((x) => x.paginas)).toEqual([5, 5])
  })
  it('páginas: arquivo sem páginas conhecidas vale 0', () => {
    const e = etapa({ partes: [parte({ executorId: ANA, arquivoIds: ['a1'], numero: 1 }), parte({ numero: 2 })] })
    const l = filaDoExecutor([job({ etapas: [e], itens: [item({ arquivos: [arq('a1')] })] })], ANA)
    expect(l[0].paginas).toBe(0)
  })

  describe('palavras', () => {
    const uma = (
      partes: Partial<ParteDaFila>,
      etapaOpcoes: Partial<EtapaDaFila> = {},
      itemOpcoes: Partial<ItemDaFila> = {},
    ) =>
      filaDoExecutor(
        [
          job({
            etapas: [etapa({ partes: [parte({ executorId: ANA, ...partes })], ...etapaOpcoes })],
            itens: [item(itemOpcoes)],
          }),
        ],
        ANA,
      )[0]
    it('etapa inteira: da parte, depois palavrasPadrao, depois 0', () => {
      expect(uma({ palavras: 500 }, { palavrasPadrao: 900 }).palavras).toBe(500)
      expect(uma({ palavras: null }, { palavrasPadrao: 900 }).palavras).toBe(900)
      expect(uma({ palavras: 0 }, { palavrasPadrao: 900 }).palavras).toBe(900)
      expect(uma({ palavras: null }, { palavrasPadrao: null }).palavras).toBe(0)
    })
    it('parte de etapa dividida sem palavras: nulo', () => {
      const l = filaDoExecutor(
        [
          job({
            etapas: [
              etapa({
                palavrasPadrao: 900,
                partes: [parte({ executorId: ANA, numero: 1 }), parte({ executorId: ANA, numero: 2, palavras: 300 })],
              }),
            ],
          }),
        ],
        ANA,
      )
      expect(l.map((x) => x.palavras)).toEqual([null, 300])
    })
    it('linha por arquivo: as do arquivo (nulo se não tem)', () => {
      const l = filaDoExecutor(
        [job({ etapas: [etapa({ executor: ANA })], itens: [item({ arquivos: [arq('a1', 'a', 0, 800), arq('a2')] })] })],
        ANA,
      )
      expect(l.map((x) => x.palavras)).toEqual([800, null])
      expect(l.map((x) => x.palavrasSugeridas)).toEqual([800, null])
    })
    it('palavrasSugeridas: na parte de 1 arquivo, as da parte; zero ou negativo vira nulo', () => {
      const item1 = { arquivos: [arq('a1'), arq('a2')] }
      const parteDe = (pal: number | null) =>
        filaDoExecutor(
          [
            job({
              etapas: [
                etapa({
                  partes: [
                    parte({ executorId: ANA, arquivoIds: ['a1'], palavras: pal }),
                    parte({ numero: 2, arquivoIds: ['a2'] }),
                  ],
                }),
              ],
              itens: [item(item1)],
            }),
          ],
          ANA,
        )[0]
      expect(parteDe(450).palavrasSugeridas).toBe(450)
      expect(parteDe(0).palavrasSugeridas).toBeNull()
      expect(parteDe(-5).palavrasSugeridas).toBeNull()
      expect(parteDe(null).palavrasSugeridas).toBeNull()
    })
  })

  it('rodada e imagens', () => {
    const base = { executor: ANA, mostraImagens: true }
    const com = filaDoExecutor(
      [job({ etapas: [etapa({ ...base, rodada: 2, correcao: true })], itens: [item({ imagens: 12 })] })],
      ANA,
    )[0]
    expect(com.imagens).toBe(12)
    expect(com.rodada).toBe(2)
    expect(com.correcao).toBe(true)
    expect(textoDaRodada(com.rodada, com.correcao)).toBe(' · correção · 2ª')
    const semMarca = filaDoExecutor(
      [job({ etapas: [etapa({ executor: ANA })], itens: [item({ imagens: 12 })] })],
      ANA,
    )[0]
    expect(semMarca.imagens).toBeNull()
    const semImagens = filaDoExecutor(
      [job({ etapas: [etapa(base)].map((e) => ({ ...e, partes: [parte({ executorId: ANA })] })) })],
      ANA,
    )[0]
    expect(semImagens.imagens).toBeNull()
  })

  it('prazo e hora são da parte, sem cair no job', () => {
    const j = job({
      prazo: '2026-12-10',
      prazoHora: '18:00',
      etapas: [
        etapa({ ordem: 1, itemId: 'i1', partes: [parte({ executorId: ANA, prazo: null, hora: '09:00' })] }),
        etapa({ ordem: 1, itemId: 'i2', partes: [parte({ executorId: ANA, prazo: '2026-12-08', hora: '09:30' })] }),
      ],
      itens: [item(), item({ id: 'i2' })],
    })
    const l = filaDoExecutor([j], ANA)
    const semPrazo = l.find((x) => x.itemId === 'i1')!
    expect(semPrazo.prazo).toBeNull()
    expect(semPrazo.hora).toBeNull()
    const comPrazo = l.find((x) => x.itemId === 'i2')!
    expect([comPrazo.prazo, comPrazo.hora]).toEqual(['2026-12-08', '09:30'])
    // a ordem usa o prazo do job como reserva: i2 (08/12) vem antes de i1 (reserva 10/12)
    expect(l.map((x) => x.itemId)).toEqual(['i2', 'i1'])
  })

  it('prioridade e instante saem na linha (R9)', () => {
    const j = job({ etapas: [etapa({ partes: [parte({ executorId: ANA, priorizadaEm: '2026-12-05T10:00:00Z' })] })] })
    const [l] = filaDoExecutor([j], ANA)
    expect(l.prioridade).toBe(true)
    expect(l.priorizadaEm).toBe('2026-12-05T10:00:00Z')
  })
})

describe('ordem da lista (R7, R9)', () => {
  // Uma linha de cada grupo, em itens diferentes para não depender de cadeia.
  const linhaDe = (n: number, p: Partial<ParteDaFila>, e: Partial<EtapaDaFila> = {}): { etapa: EtapaDaFila } => ({
    etapa: etapa({ itemId: `i${n}`, ordem: 1, partes: [parte({ executorId: ANA, ...p })], ...e }),
  })
  const itensN = (n: number) => Array.from({ length: n }, (_, k) => item({ id: `i${k + 1}` }))
  const itemNo = (l: { itemId: string }) => l.itemId

  it('seis grupos, com a entrada embaralhada', () => {
    const emAnd = linhaDe(1, { iniciada: true })
    const dispPrio = linhaDe(2, { priorizadaEm: '2026-12-01T00:00:00Z' })
    const pausado = linhaDe(3, { iniciada: true, pausada: true })
    const dispSem = linhaDe(4, {})
    // grupo 5: REV aguardando a TRD do mesmo item (mesa)
    const trd5 = etapa({
      itemId: 'i5',
      ordem: 1,
      executor: ANDRE,
      partes: [parte({ executorId: ANDRE, concluida: false })],
    })
    const rev5 = etapa({
      itemId: 'i5',
      ordem: 2,
      etapaCod: 'REV',
      revisaoParalela: true,
      partes: [parte({ executorId: ANA, prazo: '2026-12-31' })],
    })
    // grupo 6: etapa futura (FIN depois de uma REV aberta) em outro item
    const rev6 = etapa({ itemId: 'i6', ordem: 1, etapaCod: 'REV', executor: BRUNA })
    const fin6 = etapa({
      itemId: 'i6',
      ordem: 2,
      etapaCod: 'FIN',
      partes: [parte({ executorId: ANA, prazo: '2026-01-01' })],
    })

    const etapas = [fin6, rev6, rev5, trd5, dispSem.etapa, pausado.etapa, dispPrio.etapa, emAnd.etapa]
    const l = filaDoExecutor([job({ etapas, itens: itensN(6) })], ANA)
    expect(l.map(itemNo)).toEqual(['i1', 'i2', 'i3', 'i4', 'i5', 'i6'])
    expect(l.map((x) => x.situacao)).toEqual([
      'em_andamento',
      'disponivel',
      'pausado',
      'disponivel',
      'aguardando',
      'aguardando',
    ])
    // grupo 5 antes do 6 mesmo com o prazo da espera mais cedo
    expect(l[4].etapaAtual).toBe(true)
    expect(l[5].etapaAtual).toBe(false)
  })
  it('prioridade mais recente primeiro; sem prioridade depois; pausado com prioridade não sobe', () => {
    const e = [
      linhaDe(1, { iniciada: true, prazo: '2026-12-01' }).etapa,
      linhaDe(2, { iniciada: true, prazo: '2026-12-09', priorizadaEm: '2026-12-02T10:00:00Z' }).etapa,
      linhaDe(3, { iniciada: true, prazo: '2026-12-09', priorizadaEm: '2026-12-04T10:00:00Z' }).etapa,
      linhaDe(4, { iniciada: true, pausada: true, prazo: '2026-12-20', priorizadaEm: '2026-12-04T10:00:00Z' }).etapa,
      linhaDe(5, { iniciada: true, pausada: true, prazo: '2026-12-10' }).etapa,
      linhaDe(6, { prazo: '2026-12-15' }).etapa,
      linhaDe(7, { prazo: '2026-12-30', priorizadaEm: '2026-12-01T10:00:00Z' }).etapa,
    ]
    const l = filaDoExecutor([job({ etapas: e, itens: itensN(7) })], ANA)
    // andamento: i3 (prio mais nova), i2, i1; depois disponível com prio i7; pausados por prazo i5, i4; depois i6
    expect(l.map(itemNo)).toEqual(['i3', 'i2', 'i1', 'i7', 'i5', 'i4', 'i6'])
  })
  it('desempate: prazo do job, depois ordem de chegada; prazo vazio usa o do job; sem prazo por último; hora vazia primeiro', () => {
    const jA = job({
      prazo: '2026-12-20',
      etapas: [etapa({ itemId: 'i1', partes: [parte({ executorId: ANA, prazo: '2026-12-10', hora: '10:00' })] })],
      itens: [item()],
    })
    const jB = job({
      prazo: '2026-12-15',
      etapas: [etapa({ itemId: 'i1', partes: [parte({ executorId: ANA, prazo: '2026-12-10', hora: '10:00' })] })],
      itens: [item()],
    })
    const jC = job({
      prazo: '2026-12-15',
      etapas: [etapa({ itemId: 'i1', partes: [parte({ executorId: ANA, prazo: '2026-12-10', hora: '10:00' })] })],
      itens: [item()],
    })
    const jSemPrazoDaParte = job({
      prazo: '2026-12-09',
      etapas: [etapa({ itemId: 'i1', partes: [parte({ executorId: ANA })] })],
      itens: [item()],
    })
    const jSemNada = job({ etapas: [etapa({ itemId: 'i1', executor: ANA })], itens: [item()] })
    const jHora = job({
      prazo: '2026-12-30',
      etapas: [etapa({ itemId: 'i1', partes: [parte({ executorId: ANA, prazo: '2026-12-10', hora: null })] })],
      itens: [item()],
    })
    const l = filaDoExecutor([jSemNada, jA, jB, jC, jSemPrazoDaParte, jHora], ANA)
    expect(l.map((x) => x.jobId)).toEqual([
      jSemPrazoDaParte.id, // 09/12 (reserva do job)
      jHora.id, // 10/12 sem hora vem antes de 10/12 10:00
      jB.id, // 10/12 10:00, prazo do job 15/12
      jC.id, // empate total com B: ordem de chegada
      jA.id, // prazo do job 20/12
      jSemNada.id, // sem nenhum prazo, por último
    ])
  })
  it('a lista de entrada não é alterada', () => {
    const e = [etapa({ ordem: 2, executor: ANA }), etapa({ ordem: 1, itemId: 'i2', executor: ANA })]
    const j = job({ etapas: e, itens: [item(), item({ id: 'i2' })] })
    const antes = JSON.stringify(j)
    filaDoExecutor([j], ANA)
    expect(JSON.stringify(j)).toBe(antes)
  })
})

describe('semanaDe (R12)', () => {
  it('domingo a sábado', () => {
    // 2026-12-06 é domingo; 2026-12-09 é quarta; 2026-12-12 é sábado
    expect(semanaDe('2026-12-06')).toEqual({ inicio: '2026-12-06', fim: '2026-12-12' })
    expect(semanaDe('2026-12-09')).toEqual({ inicio: '2026-12-06', fim: '2026-12-12' })
    expect(semanaDe('2026-12-12')).toEqual({ inicio: '2026-12-06', fim: '2026-12-12' })
  })
  it('virada de mês e de ano', () => {
    expect(semanaDe('2026-12-30')).toEqual({ inicio: '2026-12-27', fim: '2027-01-02' })
    expect(semanaDe('2026-03-01')).toEqual({ inicio: '2026-03-01', fim: '2026-03-07' })
  })
})

describe('carga (R11, R12)', () => {
  const comPrazo = (prazo: string | null, o: Partial<ParteDaFila> = {}, e: Partial<EtapaDaFila> = {}) =>
    etapa({ partes: [parte({ executorId: ANA, prazo, palavras: 100, ...o })], ...e })

  it('soma hoje, amanhã e semana (quarta)', () => {
    const j = job({
      etapas: [
        comPrazo('2026-12-09'), // hoje
        comPrazo('2026-12-10', { palavras: 200 }), // amanhã
        comPrazo('2026-12-06', { palavras: 300 }), // domingo da semana
        comPrazo('2026-12-12', { palavras: 400 }), // sábado da semana
        comPrazo('2026-12-13', { palavras: 500 }), // fora
        comPrazo('2026-12-05', { palavras: 600 }), // fora (sábado anterior)
      ],
    })
    const c = cargaDoExecutor([j], ANA, '2026-12-09')
    expect(c.hoje).toEqual({ palavras: 100, tarefas: 0 })
    expect(c.amanha).toEqual({ palavras: 200, tarefas: 0 })
    expect(c.semana).toEqual({ palavras: 100 + 200 + 300 + 400, tarefas: 0 })
    expect(c.abertos).toBe(6)
  })
  it('sexta: amanhã é sábado, na mesma semana; sábado: amanhã é domingo, na semana seguinte', () => {
    const j = job({ etapas: [comPrazo('2026-12-12'), comPrazo('2026-12-13')] })
    const sexta = cargaDoExecutor([j], ANA, '2026-12-11')
    expect(sexta.amanha.palavras).toBe(100)
    expect(sexta.semana.palavras).toBe(100)
    const sabado = cargaDoExecutor([j], ANA, '2026-12-12')
    expect(sabado.hoje.palavras).toBe(100)
    expect(sabado.amanha.palavras).toBe(100) // domingo 13
    expect(sabado.semana.palavras).toBe(100) // só o sábado: o domingo é da semana seguinte
  })
  it('virada de mês e de ano', () => {
    const j = job({ etapas: [comPrazo('2027-01-01'), comPrazo('2027-01-02')] })
    const c = cargaDoExecutor([j], ANA, '2026-12-31')
    expect(c.amanha.palavras).toBe(100)
    expect(c.semana.palavras).toBe(200)
  })
  it('feriado nacional não muda nada: dia corrido', () => {
    // 25/12/2026 é feriado (Natal) e sexta; "amanhã" de 24/12 continua sendo 25/12
    const j = job({ etapas: [comPrazo('2026-12-25')] })
    expect(cargaDoExecutor([j], ANA, '2026-12-24').amanha.palavras).toBe(100)
    expect(cargaDoExecutor([j], ANA, '2026-12-25').hoje.palavras).toBe(100)
  })
  it('etapa de contagem por tarefa soma 1 tarefa e 0 palavras; palavras 0 ou nulas somam 0', () => {
    const j = job({
      etapas: [
        comPrazo('2026-12-09', {}, { contaEmTarefas: true }),
        comPrazo('2026-12-09', { palavras: 0 }),
        comPrazo('2026-12-09', { palavras: null }),
      ],
    })
    const c = cargaDoExecutor([j], ANA, '2026-12-09')
    expect(c.hoje).toEqual({ palavras: 0, tarefas: 1 })
    expect(c.abertos).toBe(3)
  })
  it('etapa inteira sem palavras na parte usa as palavras padrão', () => {
    const j = job({ etapas: [comPrazo('2026-12-09', { palavras: null }, { palavrasPadrao: 700 })] })
    expect(cargaDoExecutor([j], ANA, '2026-12-09').hoje.palavras).toBe(700)
  })
  it('parte concluída, de outra pessoa, job liberado ou cancelado não contam; stand by e etapa futura contam', () => {
    const etapas = [
      comPrazo('2026-12-09', { concluida: true }, {}),
      etapa({ partes: [parte({ executorId: BRUNA, prazo: '2026-12-09', palavras: 50 })] }),
    ]
    expect(cargaDoExecutor([job({ etapas })], ANA, '2026-12-09').abertos).toBe(0)
    const aberta = [comPrazo('2026-12-09')]
    expect(cargaDoExecutor([job({ etapas: aberta, liberado: true })], ANA, '2026-12-09').abertos).toBe(0)
    expect(cargaDoExecutor([job({ etapas: aberta, cancelado: true })], ANA, '2026-12-09').abertos).toBe(0)
    expect(cargaDoExecutor([job({ etapas: aberta, emStandBy: true })], ANA, '2026-12-09').hoje.palavras).toBe(100)
    const futura = [etapa({ ordem: 1, executor: BRUNA }), comPrazo('2026-12-09', {}, { ordem: 2, etapaCod: 'REV' })]
    expect(cargaDoExecutor([job({ etapas: futura })], ANA, '2026-12-09').hoje.palavras).toBe(100)
  })
  it('etapa removida não conta', () => {
    const j = job({ etapas: [comPrazo('2026-12-09', {}, { removida: true })] })
    expect(cargaDoExecutor([j], ANA, '2026-12-09').abertos).toBe(0)
  })
  it('parte sem prazo usa o do job; sem nenhum prazo só entra em abertos', () => {
    const j = job({ prazo: '2026-12-09', etapas: [comPrazo(null)] })
    expect(cargaDoExecutor([j], ANA, '2026-12-09').hoje.palavras).toBe(100)
    const semNada = job({ etapas: [comPrazo(null)] })
    const c = cargaDoExecutor([semNada], ANA, '2026-12-09')
    expect(c.abertos).toBe(1)
    expect(c.hoje).toEqual({ palavras: 0, tarefas: 0 })
    expect(c.semana).toEqual({ palavras: 0, tarefas: 0 })
  })
  it('etapa dividida soma as palavras por parte, sem repetir a etapa', () => {
    const e = etapa({
      palavrasPadrao: 9999,
      partes: [
        parte({ numero: 1, executorId: ANA, prazo: '2026-12-09', palavras: 100 }),
        parte({ numero: 2, executorId: ANA, prazo: '2026-12-09', palavras: 250 }),
        parte({ numero: 3, executorId: BRUNA, prazo: '2026-12-09', palavras: 999 }),
        parte({ numero: 4, executorId: ANA, prazo: '2026-12-09', palavras: null }),
      ],
    })
    const c = cargaDoExecutor([job({ etapas: [e] })], ANA, '2026-12-09')
    expect(c.hoje.palavras).toBe(350)
    expect(c.abertos).toBe(3)
  })
  it('cargaDaEquipe mantém a ordem recebida e devolve zeros para quem não tem nada', () => {
    const j = job({ etapas: [comPrazo('2026-12-09')] })
    const r = cargaDaEquipe([j], [BRUNA, ANA], '2026-12-09')
    expect(r.map((x) => x.executorId)).toEqual([BRUNA, ANA])
    expect(r[0]).toEqual({
      executorId: BRUNA,
      hoje: { palavras: 0, tarefas: 0 },
      amanha: { palavras: 0, tarefas: 0 },
      semana: { palavras: 0, tarefas: 0 },
      abertos: 0,
    })
    expect(r[1].hoje.palavras).toBe(100)
  })
})

describe('partes sem executor (R13)', () => {
  it('lista parte aberta sem executor de job ativo (inclusive stand by) com o rótulo', () => {
    const e = etapa({
      partes: [
        parte({ numero: 1, executorId: null, arquivoIds: ['a1'] }),
        parte({ numero: 2, executorId: ANA }),
        parte({ numero: 3, executorId: null }),
      ],
    })
    const j = job({ emStandBy: true, etapas: [e], itens: [item({ arquivos: tresArquivos })] })
    const r = partesSemExecutor([j])
    expect(r.map((x) => x.rotulo)).toEqual(['Doc. 01', 'Parte 3'])
    expect(r[0]).toMatchObject({ jobId: j.id, etapaId: e.id, etapaCod: 'TRD' })
  })
  it('parte concluída, etapa removida ou job liberado ou cancelado não entram', () => {
    const concluida = etapa({ partes: [parte({ executorId: null, concluida: true })] })
    const removida = etapa({ removida: true })
    expect(partesSemExecutor([job({ etapas: [concluida, removida] })])).toEqual([])
    expect(partesSemExecutor([job({ etapas: [etapa()], liberado: true })])).toEqual([])
    expect(partesSemExecutor([job({ etapas: [etapa()], cancelado: true })])).toEqual([])
  })
  it('etapa inteira sem executor tem rótulo vazio', () => {
    expect(partesSemExecutor([job({ etapas: [etapa()] })])[0].rotulo).toBe('')
  })
})

describe('histórico (R14)', () => {
  const feita = (concluidaEm: string, o: Partial<ParteDaFila> = {}) =>
    parte({ executorId: ANA, concluida: true, concluidaEm, ...o })
  const historico = (partes: ParteDaFila[], jOpcoes: Partial<JobParaFila> = {}, e: Partial<EtapaDaFila> = {}) =>
    historicoDoExecutor([job({ etapas: [etapa({ partes, ...e })], ...jOpcoes })], ANA)

  it('conclusão sem hora de início: início nulo', () => {
    const [r] = historico([feita('2026-12-05T17:30:00Z')])
    expect(r.iniciadaEm).toBeNull()
    expect(r.dia).toBe('2026-12-05')
  })
  it('virada de mês: 2026-12-01T02:30Z é 30/11 23:30 em São Paulo', () => {
    const [r] = historico([feita('2026-12-01T02:30:00Z')])
    expect(r.dia).toBe('2026-11-30')
    expect(agruparHistorico([r]).mes).toBe('2026-11')
  })
  it('23:50 e 00:10 de São Paulo caem em dias diferentes', () => {
    const r = historico([
      feita('2026-12-06T02:50:00Z', { numero: 1 }), // 05/12 23:50
      feita('2026-12-06T03:10:00Z', { numero: 2 }), // 06/12 00:10
    ])
    expect(r.map((x) => x.dia)).toEqual(['2026-12-06', '2026-12-05'])
  })
  it('da conclusão mais recente para a mais antiga', () => {
    const r = historico([
      feita('2026-12-01T12:00:00Z', { numero: 1 }),
      feita('2026-12-03T12:00:00Z', { numero: 2 }),
      feita('2026-12-02T12:00:00Z', { numero: 3 }),
    ])
    expect(r.map((x) => x.concluidaEm.slice(0, 10))).toEqual(['2026-12-03', '2026-12-02', '2026-12-01'])
  })
  it('job liberado e cancelado ainda aparecem; parte de outra pessoa e parte aberta não', () => {
    const e = [
      etapa({
        partes: [
          feita('2026-12-02T12:00:00Z'),
          parte({ executorId: BRUNA, concluida: true, concluidaEm: '2026-12-02T12:00:00Z' }),
          parte({ executorId: ANA }),
        ],
      }),
    ]
    expect(historicoDoExecutor([job({ etapas: e, liberado: true })], ANA)).toHaveLength(1)
    expect(historicoDoExecutor([job({ etapas: e, cancelado: true })], ANA)).toHaveLength(1)
  })
  it('rótulos "PC1" e "Doc. 01", rodada e correção', () => {
    const e = etapa({
      rodada: 2,
      correcao: true,
      partes: [
        feita('2026-12-02T12:00:00Z', { numero: 1, arquivoIds: ['a1'], parcialNumero: 1 }),
        feita('2026-12-02T13:00:00Z', { numero: 2, arquivoIds: ['a1'] }),
      ],
    })
    const r = historicoDoExecutor([job({ etapas: [e], itens: [item({ arquivos: [arq('a1')] })] })], ANA)
    expect(r.map((x) => x.rotulo)).toEqual(['Doc. 01', 'PC1'])
    expect(r[0]).toMatchObject({ rodada: 2, correcao: true, etapaCod: 'TRD' })
  })

  describe('agruparHistorico', () => {
    const reg = (concluidaEm: string, palavrasContadas: number | null) =>
      historico([feita(concluidaEm, { palavrasContadas })])[0]
    const regs = [
      reg('2026-12-05T15:00:00Z', 1000),
      reg('2026-12-05T13:00:00Z', null),
      reg('2026-12-03T13:00:00Z', 500),
      reg('2026-11-20T13:00:00Z', 300),
      reg('2026-10-02T13:00:00Z', 100),
    ]
    it('meses do mais novo ao mais antigo; mês escolhido existente', () => {
      const g = agruparHistorico(regs, '2026-11')
      expect(g.meses).toEqual(['2026-12', '2026-11', '2026-10'])
      expect(g.mes).toBe('2026-11')
      expect(g.dias.map((d) => d.dia)).toEqual(['2026-11-20'])
    })
    it('mês inexistente ou nulo cai no mais novo', () => {
      expect(agruparHistorico(regs, '2020-01').mes).toBe('2026-12')
      expect(agruparHistorico(regs, null).mes).toBe('2026-12')
      expect(agruparHistorico(regs).mes).toBe('2026-12')
    })
    it('dias do mais recente ao mais antigo, com tarefas e total de palavras (nulo soma 0)', () => {
      const g = agruparHistorico(regs)
      expect(g.dias.map((d) => d.dia)).toEqual(['2026-12-05', '2026-12-03'])
      expect(g.dias[0].tarefas).toHaveLength(2)
      expect(g.dias[0].palavras).toBe(1000)
      expect(g.dias[1]).toMatchObject({ palavras: 500 })
    })
    it('sem registros: meses vazios e mês nulo', () => {
      expect(agruparHistorico([])).toEqual({ meses: [], mes: null, dias: [] })
    })
  })

  it('rotuloDoDia e horaCurta', () => {
    expect(rotuloDoDia('2026-12-05', '2026-12-05')).toBe('05/12 · sábado · hoje')
    expect(rotuloDoDia('2026-12-04', '2026-12-05')).toBe('04/12 · sexta')
    expect(rotuloDoDia('2026-12-03', '2026-12-05')).toBe('03/12 · quinta')
    expect(horaCurta('2026-12-05T17:30:00Z')).toBe('05/12 · 14:30')
    expect(horaCurta('2026-12-06T02:50:00Z')).toBe('05/12 · 23:50')
    expect(horaCurta('2026-12-06T03:00:00Z')).toBe('06/12 · 00:00')
    expect(horaCurta('lixo')).toBe('—')
  })
})

describe('correção sem palavras (T-76 R6)', () => {
  const hoje = '2026-12-08'
  const comZero = (o: Partial<EtapaDaFila>) =>
    etapa({ partes: [parte({ executorId: ANA, palavras: 0, prazo: hoje })], palavrasPadrao: 5000, ...o })
  const carga = (e: EtapaDaFila) => cargaDoExecutor([job({ etapas: [e] })], ANA, hoje).hoje.palavras

  it('a correção e a rodada 2 com 0 não somam as palavras do documento', () => {
    expect(carga(comZero({ correcao: true }))).toBe(0)
    expect(carga(comZero({ etapaCod: 'REV', rodada: 2 }))).toBe(0)
    expect(filaDoExecutor([job({ etapas: [comZero({ correcao: true })] })], ANA)[0].palavras).toBe(0)
  })

  it('etapa normal com 0 continua caindo no documento', () => {
    expect(carga(comZero({}))).toBe(5000)
  })

  it('rodada de EDT em branco continua caindo no documento', () => {
    const edt = comZero({ etapaCod: 'EDT', rodada: 2, partes: [parte({ executorId: ANA, prazo: hoje })] })
    expect(carga(edt)).toBe(5000)
  })

  it('item com vários documentos: cada linha da correção mostra 0', () => {
    const linhas = filaDoExecutor(
      [job({ etapas: [comZero({ correcao: true })], itens: [item({ arquivos: tresArquivos })] })],
      ANA,
    )
    expect(linhas.map((l) => l.palavras)).toEqual([0, 0, 0])
  })

  it('no histórico, a correção concluída não soma palavras', () => {
    const concluida = parte({ executorId: ANA, palavras: 0, concluida: true, concluidaEm: '2026-12-08T15:00:00Z' })
    const registros = historicoDoExecutor([job({ etapas: [comZero({ correcao: true, partes: [concluida] })] })], ANA)
    expect(agruparHistorico(registros).dias[0].palavras).toBe(0)
  })
})
