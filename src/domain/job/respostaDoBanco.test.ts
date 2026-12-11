import { describe, expect, it } from 'vitest'
import { filaDoExecutor } from '../fila'
import type { CatalogoIdiomas } from '../orcamento/item'
import { servicosDisponiveis } from './disponiveis'
import { resumoDoExecutor, telaDaFila } from './meusServicos'
import {
  chavesDeValor,
  jobsDasMinhasTarefas,
  type RespostaMinhasTarefas,
  vazamentosParaExecutor,
} from './minhasTarefas'

// Resposta no formato EXATO que `fila_do_executor`, `historico_do_executor` e `job_do_executor` devolvem (T-124 B:
// supabase/migrations/20261211120000_job_do_executor.sql, 20261211130000_job_do_executor_totais.sql e
// 20261211140000_job_do_executor_imagens.sql, o mesmo
// cenário de scripts/testes-banco/job-do-executor.sql). Nada real: nomes e números inventados.
//
// Quem olha é a Ana (executora). Bruno e Carla são "outro-1" e "outro-2" para ela.
//  - Serviço A (2 arquivos): a Ana tem só o contrato.pdf (TRD e REV); o anexo.pdf é do Bruno. Totais do serviço nulos.
//  - Serviço B (1 arquivo em 2 parciais): TRD PC1 do Bruno e PC2 da Carla; REV PC1 da Ana e PC2 do Bruno. A parcial
//    PC2 não é dela: vem SEM `pagina_de` e `pagina_ate` (as chaves nem existem).
//  - Serviço C: só do Bruno, vem como esqueleto.

const ANA = '6f1c2f6e-0b0a-4c59-9d83-0f4b5d7c9a11'
const HOJE = '2026-12-04'

const CATALOGO: CatalogoIdiomas = new Map([
  ['pt', { nome: 'Português', orcaInterno: true, contaPalavras: true }],
  ['en', { nome: 'Inglês', orcaInterno: true, contaPalavras: true }],
  ['es', { nome: 'Espanhol', orcaInterno: true, contaPalavras: true }],
])

const arquivoDela = (
  id: string,
  ordem: number,
  nome: string,
  nomeChave: number,
  paginas: number,
  palavras: number,
) => ({
  id,
  ordem,
  nome,
  nome_chave: nomeChave,
  paginas,
  imagens: null,
  palavras,
  palavras_word: null,
  duracao_seg: null,
  selecao_paginas: null,
})
const arquivoDeOutro = (id: string, ordem: number, nomeChave: number) => ({
  id,
  ordem,
  nome: null,
  nome_chave: nomeChave,
  paginas: null,
  imagens: null,
  palavras: null,
  palavras_word: null,
  duracao_seg: null,
  selecao_paginas: null,
})
const etapa = (id: string, itemId: string, destinoId: string, cod: string, ordem: number) => ({
  id,
  job_id: 'job-1',
  item_id: itemId,
  destino_id: destinoId,
  etapa_cod: cod,
  cadeia: 1,
  ordem,
  revisao_paralela: false,
  revisor_finaliza: false,
  com_erros: false,
  rodada: 1,
  origem: 'gerada' as const,
  correcao_de_id: null,
  removida_em: null,
  desfeita_em: null,
})
/** Parte da Ana: inteira. */
const parteDela = (id: string, etapaId: string, numero: number, x: Record<string, unknown> = {}) => ({
  id,
  etapa_id: etapaId,
  numero,
  parcial_id: null,
  executor_id: ANA,
  prazo: null,
  prazo_hora: null,
  palavras: null,
  palavras_contadas: null,
  documentos: null,
  priorizada_em: null,
  iniciada_em: null,
  pausada: false,
  concluida_em: null,
  concluida_por: null,
  atualizado_em: '2026-12-01T12:00:00+00:00',
  ...x,
})
/** Parte de outra pessoa: só o apelido e as marcas. */
const parteDeOutro = (
  id: string,
  etapaId: string,
  numero: number,
  executor: string | null,
  marcas: { iniciada?: boolean; pausada?: boolean; concluida?: boolean } = {},
  parcialId: string | null = null,
) => ({
  id,
  etapa_id: etapaId,
  numero,
  parcial_id: parcialId,
  executor_id: executor,
  iniciada: marcas.iniciada ?? false,
  pausada: marcas.pausada ?? false,
  concluida: marcas.concluida ?? false,
})
const destino = (id: string, ordem: number, idioma: string | null) => ({ id, ordem, idioma_destino: idioma })
const tipo = (codigo: string) => ({
  codigo,
  nome: codigo,
  cor: '#000000',
  exige_palavras: false,
  preparacao: false,
  recebe_palavras: false,
  conta_como_tarefa: false,
  mostra_imagens: false,
  replica_parcial: true,
})

const RESPOSTA_REAL: RespostaMinhasTarefas = {
  pessoa_id: ANA,
  jobs: [
    {
      id: 'job-1',
      numero: 998241,
      orcamento_numero: null,
      orcamento_numero_legado: 'T124-modelo',
      cliente_nome: 'Cliente Exemplo',
      aprovado_em: '2026-12-01T12:00:00+00:00',
      prazo_tipo: 'fatal',
      prazo: '2026-12-28',
      prazo_hora: '18:00:00',
      previa: false,
      documento_final_recebido_em: null,
      obs: null,
      liberado_em: null,
      cancelado_em: null,
      aprovacao_desfeita_em: null,
      em_standby: false,
      motivo_standby: null,
      atualizado_em: '2026-12-01T12:00:00+00:00',
      itens: [
        {
          id: 'iA',
          ordem: 0,
          servico: 'simples',
          idioma_origem: 'pt',
          destinos: [destino('dA', 0, 'en')],
          palavras: null,
          formatacao: null,
          imagens: null,
          paginas: null,
          entrega: null,
          legenda: false,
          legendagem: null,
          legenda_antes: false,
          mesmo_arquivo_anterior: false,
          dupla_grupo: null,
          dupla_etapa: null,
          item_origem_de_id: null,
          arquivos: [arquivoDela('a1', 0, 'contrato.pdf', 1, 10, 1000), arquivoDeOutro('a2', 1, 2)],
        },
        {
          id: 'iB',
          ordem: 1,
          servico: 'simples',
          idioma_origem: 'pt',
          destinos: [destino('dB', 0, 'es')],
          palavras: 400,
          formatacao: null,
          imagens: null,
          paginas: 4,
          entrega: null,
          legenda: false,
          legendagem: null,
          legenda_antes: false,
          mesmo_arquivo_anterior: false,
          dupla_grupo: null,
          dupla_etapa: null,
          item_origem_de_id: null,
          arquivos: [arquivoDela('a3', 0, 'laudo.pdf', 3, 4, 400)],
        },
        {
          id: 'iC',
          ordem: 2,
          servico: null,
          idioma_origem: null,
          destinos: [destino('dC', 0, null)],
          palavras: null,
          formatacao: null,
          imagens: null,
          paginas: null,
          entrega: null,
          legenda: null,
          legendagem: null,
          legenda_antes: false,
          mesmo_arquivo_anterior: false,
          dupla_grupo: null,
          dupla_etapa: null,
          item_origem_de_id: null,
          arquivos: [arquivoDeOutro('a4', 0, 4)],
        },
      ],
      etapas: [
        etapa('e1', 'iA', 'dA', 'TRD', 1),
        etapa('e2', 'iA', 'dA', 'REV', 2),
        etapa('e3', 'iB', 'dB', 'TRD', 3),
        etapa('e4', 'iB', 'dB', 'REV', 4),
        etapa('e5', 'iC', 'dC', 'TRD', 5),
      ],
      partes: [
        parteDela('p1', 'e1', 1, { prazo: '2026-12-18', iniciada_em: '2026-12-02T12:00:00+00:00' }),
        parteDeOutro('p2', 'e1', 2, 'outro-1', { iniciada: true, concluida: true }),
        parteDela('p3', 'e2', 1, { prazo: '2026-12-21' }),
        parteDeOutro('p4', 'e2', 2, 'outro-1', { iniciada: true, pausada: true }),
        parteDeOutro('p5', 'e3', 1, 'outro-1', {}, 'pc1'),
        parteDeOutro('p6', 'e3', 2, 'outro-2', { iniciada: true }, 'pc2'),
        parteDela('p7', 'e4', 1, { parcial_id: 'pc1', prazo: '2026-12-22' }),
        parteDeOutro('p8', 'e4', 2, 'outro-1', {}, 'pc2'),
        parteDeOutro('p9', 'e5', 1, 'outro-1'),
      ],
      parte_arquivos: [
        { parte_id: 'p1', arquivo_id: 'a1' },
        { parte_id: 'p2', arquivo_id: 'a2' },
        { parte_id: 'p3', arquivo_id: 'a1' },
        { parte_id: 'p4', arquivo_id: 'a2' },
      ],
      parte_arquivo_palavras: [{ parte_id: 'p1', arquivo_id: 'a1', palavras: 900 }],
      parciais: [
        // Da Ana: com as páginas.
        { id: 'pc1', job_id: 'job-1', item_id: 'iB', arquivo_id: 'a3', numero: 1, pagina_de: 1, pagina_ate: 2 },
        // De outras pessoas: as chaves de páginas nem existem.
        { id: 'pc2', job_id: 'job-1', item_id: 'iB', arquivo_id: 'a3', numero: 2 },
      ],
    },
  ],
  pessoas: [{ id: ANA, nome: 'Ana Executora', tipo: 'INT' }],
  tipos_etapa: [tipo('TRD'), tipo('REV')],
}

/** Cópia profunda, para um teste mexer sem afetar os outros. */
const copia = (): RespostaMinhasTarefas => JSON.parse(JSON.stringify(RESPOSTA_REAL))

function numerosEstranhos(x: unknown, caminho = ''): string[] {
  if (typeof x === 'number') return Number.isFinite(x) ? [] : [caminho]
  if (Array.isArray(x)) return x.flatMap((v, k) => numerosEstranhos(v, `${caminho}[${k}]`))
  if (x && typeof x === 'object') {
    return Object.entries(x).flatMap(([k, v]) => numerosEstranhos(v, `${caminho}.${k}`))
  }
  return []
}

describe('resposta do banco (job cortado) na conversão e na tela', () => {
  it('a resposta modelo é limpa: nada que não seja da pessoa e nenhuma chave de valor', () => {
    expect(vazamentosParaExecutor(RESPOSTA_REAL, ANA)).toEqual([])
    expect(chavesDeValor(RESPOSTA_REAL)).toEqual([])
  })

  it('converte sem inventar página: parcial de outra pessoa não vira intervalo nem número estranho', () => {
    const [job] = jobsDasMinhasTarefas(RESPOSTA_REAL)
    const itemB = job.itens.find((i) => i.id === 'iB')
    // Só a parcial dela entra na conta de páginas.
    expect(itemB?.parciais).toEqual([{ numero: 1, arquivoId: 'a3', paginaDe: 1, paginaAte: 2 }])
    // As partes dos outros continuam sabendo o número e o arquivo da parcial.
    const trd = job.etapas.find((e) => e.id === 'e3')
    expect(trd?.partes.map((p) => [p.executorId, p.parcialNumero, p.arquivoIds])).toEqual([
      ['outro-1', 1, ['a3']],
      ['outro-2', 2, ['a3']],
    ])
    expect(numerosEstranhos(job)).toEqual([])
  })

  it('a fila de cada pessoa do job sai sem NaN, inclusive a de quem tem a parcial sem páginas', () => {
    const jobs = jobsDasMinhasTarefas(RESPOSTA_REAL)
    for (const id of [ANA, 'outro-1', 'outro-2']) {
      const linhas = filaDoExecutor(jobs, id)
      expect(linhas.length).toBeGreaterThan(0)
      expect(numerosEstranhos(linhas), id).toEqual([])
    }
    const doOutro2 = filaDoExecutor(jobs, 'outro-2')[0]
    expect(doOutro2.paginas).toBe(0)
    expect(doOutro2.intervaloDePaginas).toBeNull()
  })

  it('REV PC1 da Ana espera a TRD PC1 de outra pessoa: com as páginas dela e sem nome de ninguém', () => {
    const tela = telaDaFila(RESPOSTA_REAL, ANA, 'executor', HOJE, CATALOGO)
    const linhas = tela.grupos.flatMap((g) => g.linhas)
    const rev = linhas.find((l) => l.sigla === 'REV' && l.rotulo === 'PC1')
    expect(rev).toBeDefined()
    expect(rev?.situacao).toBe('aguardando')
    expect(rev?.paginas).toBe('2')
    expect(rev?.espera).toMatch(/^Aguardando/)
    const texto = JSON.stringify(tela)
    expect(texto).not.toMatch(/outro-\d|Bruno|Carla|NaN|undefined/)
  })

  it('o resumo do job mostra só o que é dela: totais vazios viram a soma dos arquivos dela', () => {
    const resumo = resumoDoExecutor(RESPOSTA_REAL, 'job-1', ANA, HOJE, CATALOGO)
    expect(resumo).not.toBeNull()
    const blocos = resumo?.blocos ?? []
    // O serviço C é só de outra pessoa e não aparece; o A mostra só o contrato.pdf (1.000 palavras, 10 págs.).
    expect(blocos).toHaveLength(2)
    // A soma é dos arquivos dela: A = contrato.pdf (1 arquivo, 10 págs., 1.000 palavras); B = laudo.pdf inteiro (4 págs.,
    // 400 palavras, o total do serviço que o banco manda).
    expect(blocos[0]).toMatchObject({ arquivos: 1, paginas: 10, palavras: 1000 })
    expect(blocos[1]).toMatchObject({ arquivos: 1, paginas: 4, palavras: 400 })
    const texto = JSON.stringify(resumo)
    expect(texto).toContain('contrato.pdf')
    expect(texto).not.toMatch(/anexo|NaN|undefined|null\b.*prazo_cliente/)
    expect(JSON.stringify(resumo)).not.toContain('pedido')
  })

  it('imagens a formatar: o serviço dividido por arquivo mostra a quantidade na fila e no resumo (T-153)', () => {
    const r = copia()
    // Diagramação (mostra imagens) do serviço A, 12 imagens digitadas no serviço; a Ana tem só o contrato.pdf.
    Object.assign(r.jobs[0].itens[0], { formatacao: 'imagens_diagramadas', imagens: 12 })
    r.tipos_etapa = [{ ...tipo('TRD'), mostra_imagens: true }, tipo('REV')]
    expect(vazamentosParaExecutor(r, ANA)).toEqual([])
    const tela = telaDaFila(r, ANA, 'executor', HOJE, CATALOGO)
    const trd = tela.grupos.flatMap((g) => g.linhas).find((l) => l.sigla === 'TRD' && l.imagens !== null)
    expect(trd?.imagens?.texto).toBe('12 imagens')
    const resumo = resumoDoExecutor(r, 'job-1', ANA, HOJE, CATALOGO)
    expect(JSON.stringify(resumo)).toContain('12 imagens')
    // Páginas e palavras continuam só as do arquivo dela.
    expect(resumo?.blocos[0]).toMatchObject({ arquivos: 1, paginas: 10, palavras: 1000 })
  })

  it('o aviso "disponível" continua sabendo o que ficou liberado, com o job cortado (R6)', () => {
    const r = copia()
    // O Bruno conclui a TRD PC1 do serviço B: a REV PC1 da Ana fica disponível.
    const trd = r.jobs[0].partes.find((p) => p.id === 'p5')
    if (trd) Object.assign(trd, { iniciada: true, concluida: true })
    const [job] = jobsDasMinhasTarefas(r)
    const liberados = servicosDisponiveis(job).map((s) => `${s.executorId}|${s.etapaCod}|${s.documento}`)
    expect(liberados).toContain(`${ANA}|REV|PC1`)
  })

  it('parcial sem páginas e totais vazios não quebram uma resposta ainda mais cortada', () => {
    const r = copia()
    r.jobs[0].parciais = r.jobs[0].parciais.map((p) => ({
      id: p.id,
      job_id: p.job_id,
      item_id: p.item_id,
      arquivo_id: p.arquivo_id,
      numero: p.numero,
    }))
    const [job] = jobsDasMinhasTarefas(r)
    expect(job.itens.find((i) => i.id === 'iB')?.parciais).toEqual([])
    expect(numerosEstranhos(filaDoExecutor([job], ANA))).toEqual([])
  })

  it('vazamentosParaExecutor acusa o total do serviço quando ela tem só alguns dos arquivos (revisão do PR 173)', () => {
    const r = copia()
    Object.assign(r.jobs[0].itens[0], { palavras: 1400, paginas: 14, imagens: 2 })
    expect(vazamentosParaExecutor(r, ANA)).toEqual([
      'job 998241: serviço com só parte dos arquivos da pessoa com palavras',
      'job 998241: serviço com só parte dos arquivos da pessoa com paginas',
    ])
    // Serviço em que ela tem todos os arquivos (B) mantém os totais.
    expect(RESPOSTA_REAL.jobs[0].itens[1].palavras).toBe(400)
  })

  it('a quantidade de imagens do serviço não é vazamento, mesmo com só parte dos arquivos (T-153)', () => {
    const r = copia()
    Object.assign(r.jobs[0].itens[0], { formatacao: 'imagens_diagramadas', imagens: 12 })
    expect(vazamentosParaExecutor(r, ANA)).toEqual([])
  })

  it('vazamentosParaExecutor acusa as páginas da parcial de outra pessoa', () => {
    const r = copia()
    Object.assign(r.jobs[0].parciais[1], { pagina_de: 3, pagina_ate: 4 })
    expect(vazamentosParaExecutor(r, ANA)).toEqual([
      'job 998241: parcial de outra pessoa com pagina_de',
      'job 998241: parcial de outra pessoa com pagina_ate',
    ])
  })

  it('parte dos arquivos num serviço e o bloco inteiro no serviço seguinte que herda dele: totais completos não são vazamento', () => {
    // O banco (`item_completo`) manda os totais do serviço A porque os dois arquivos são dela em algum serviço: o D,
    // "mesmo arquivo do bloco anterior", usa os arquivos de A e ela tem o serviço inteiro.
    const r = copia()
    const [j] = r.jobs
    const [a] = j.itens
    a.palavras = 1400
    a.paginas = 14
    a.arquivos = [arquivoDela('a1', 0, 'contrato.pdf', 1, 10, 1000), arquivoDela('a2', 1, 'anexo.pdf', 2, 4, 400)]
    j.itens = [
      a,
      {
        ...a,
        id: 'iD',
        ordem: 1,
        mesmo_arquivo_anterior: true,
        palavras: 1400,
        paginas: 14,
        destinos: [destino('dD', 0, 'es')],
        arquivos: [],
      },
    ]
    j.etapas = [etapa('e1', 'iA', 'dA', 'TRD', 1), etapa('e6', 'iD', 'dD', 'TRD', 2)]
    j.partes = [parteDela('p1', 'e1', 1), parteDeOutro('p2', 'e1', 2, 'outro-1'), parteDela('p10', 'e6', 1)]
    j.parte_arquivos = [
      { parte_id: 'p1', arquivo_id: 'a1' },
      { parte_id: 'p2', arquivo_id: 'a2' },
    ]
    j.parte_arquivo_palavras = []
    j.parciais = []
    expect(vazamentosParaExecutor(r, ANA)).toEqual([])
    // Sem o serviço D, ela tem só o contrato.pdf: o total de A seria vazamento.
    j.itens = [a]
    j.etapas = [j.etapas[0]]
    j.partes = j.partes.slice(0, 2)
    expect(vazamentosParaExecutor(r, ANA)).toEqual([
      'job 998241: serviço com só parte dos arquivos da pessoa com palavras',
      'job 998241: serviço com só parte dos arquivos da pessoa com paginas',
      'job 998241: arquivo que não é da pessoa com nome',
      'job 998241: arquivo que não é da pessoa com paginas',
      'job 998241: arquivo que não é da pessoa com palavras',
    ])
  })
})
