import { describe, expect, it } from 'vitest'
import type { AcaoDeConclusao } from './conclusao'
import {
  avisoDaParada,
  MSG_STANDBY_NAO_APLICADO,
  mensagemDoSalvo,
  type PassoDoSalvar,
  parada,
  pararPeloStandBy,
  passosDoSalvar,
} from './salvarDaJanela'
import {
  acaoDoStandBy,
  type SituacaoDoStandBy,
  STANDBY_ENCERRADO,
  type StandByNaJanela,
  standByAoAbrir,
  standByDepoisDaLeitura,
} from './standby'

const acao = (tipo: AcaoDeConclusao['acao'], parteId: string): AcaoDeConclusao => ({
  parteId,
  acao: tipo,
  atualizadoEm: '2026-12-01T12:00:00Z',
  palavras: null,
  palavrasArquivos: null,
})

const TODAS = [acao('reabrir', 'a'), acao('palavras', 'b'), acao('concluir', 'c')]

const nomes = (passos: PassoDoSalvar[]) =>
  passos.map((p) => (p.tipo === 'conclusoes' ? p.acoes.map((a) => a.acao).join('+') : p.tipo))

describe('ordem do Salvar', () => {
  it('tirando o stand by: desmarca antes, corrige e conclui depois', () => {
    expect(nomes(passosDoSalvar(true, 'sair', TODAS))).toEqual(['alocacao', 'reabrir', 'sair', 'palavras+concluir'])
    expect(nomes(passosDoSalvar(false, 'sair', [acao('concluir', 'c')]))).toEqual(['sair', 'concluir'])
    expect(nomes(passosDoSalvar(false, 'sair', [acao('reabrir', 'a')]))).toEqual(['reabrir', 'sair'])
    expect(nomes(passosDoSalvar(false, 'sair', []))).toEqual(['sair'])
  })

  it('entrando ou mudando o motivo: conclui antes, num lote só', () => {
    expect(nomes(passosDoSalvar(true, 'entrar', TODAS))).toEqual(['alocacao', 'reabrir+palavras+concluir', 'entrar'])
    expect(nomes(passosDoSalvar(false, 'mudar_motivo', [acao('reabrir', 'a')]))).toEqual(['reabrir', 'mudar_motivo'])
  })

  it('sem mexer no stand by, nenhum passo de stand by; sem nada, nenhum passo', () => {
    expect(nomes(passosDoSalvar(true, 'nada', TODAS))).toEqual(['alocacao', 'reabrir+palavras+concluir'])
    expect(passosDoSalvar(false, 'nada', [])).toEqual([])
  })

  it('TJ (T-75): logo depois da alocação e antes das conclusões e do stand by; sozinho em job liberado', () => {
    expect(nomes(passosDoSalvar(true, 'entrar', TODAS, true))).toEqual([
      'alocacao',
      'tj',
      'reabrir+palavras+concluir',
      'entrar',
    ])
    expect(nomes(passosDoSalvar(true, 'sair', TODAS, true))).toEqual([
      'alocacao',
      'tj',
      'reabrir',
      'sair',
      'palavras+concluir',
    ])
    expect(nomes(passosDoSalvar(false, 'nada', [], true))).toEqual(['tj'])
    expect(nomes(passosDoSalvar(false, 'nada', [], false))).toEqual([])
  })

  it('o aviso do fim: só TJ = "TJ salvo."; com alocação ou conclusão, "Alocação salva."', () => {
    expect(mensagemDoSalvo(passosDoSalvar(false, 'nada', [], true))).toBe('TJ salvo.')
    expect(mensagemDoSalvo(passosDoSalvar(true, 'nada', [], true))).toBe('Alocação salva.')
    expect(mensagemDoSalvo(passosDoSalvar(false, 'nada', [acao('concluir', 'c')], true))).toBe('Alocação salva.')
  })
})

const LIVRE: SituacaoDoStandBy = { emStandBy: false, motivoStandBy: null, desde: null, periodoId: null }
const parado = (motivo = 'Aguardando cliente', periodoId = 's1'): SituacaoDoStandBy => ({
  emStandBy: true,
  motivoStandBy: motivo,
  desde: '2026-12-01',
  periodoId,
})

const pedidoDe = (j: StandByNaJanela) => acaoDoStandBy(j.visto, j.marcado, j.motivo)

describe('duas pessoas no mesmo job', () => {
  it('outra pessoa parou o job: quem não mexeu na caixa não tira o stand by no Salvar seguinte', () => {
    const r = standByDepoisDaLeitura(standByAoAbrir(LIVRE), parado())
    expect(r.janela).toEqual(standByAoAbrir(parado()))
    expect(pedidoDe(r.janela)).toBe('nada')
    expect(r).toMatchObject({ aviso: 'Outra pessoa deixou o job em stand by.', descartou: false, passouAParar: true })
  })

  it('o inverso: outra pessoa tirou, e o Salvar seguinte não recoloca', () => {
    const r = standByDepoisDaLeitura(standByAoAbrir(parado()), LIVRE)
    expect(pedidoDe(r.janela)).toBe('nada')
    expect(r).toMatchObject({ aviso: 'Outra pessoa tirou o job do stand by.', descartou: false, passouAParar: false })
  })

  it('outra pessoa mudou o motivo: o antigo não volta', () => {
    const r = standByDepoisDaLeitura(standByAoAbrir(parado()), parado('Outro motivo'))
    expect(r.janela.motivo).toBe('Outro motivo')
    expect(pedidoDe(r.janela)).toBe('nada')
  })

  it('a pessoa mexeu e nada mudou no banco: o pedido continua', () => {
    const minha = { ...standByAoAbrir(LIVRE), marcado: true, motivo: 'Falta o original' }
    const r = standByDepoisDaLeitura(minha, LIVRE)
    expect(r.janela).toEqual(minha)
    expect(pedidoDe(r.janela)).toBe('entrar')
    expect(r.aviso).toBeNull()
  })

  it('a pessoa mexeu e outra mudou o gravado: avisa, descarta e nada de stand by no próximo Salvar', () => {
    const minha = { ...standByAoAbrir(LIVRE), marcado: true, motivo: 'Falta o original' }
    const r = standByDepoisDaLeitura(minha, parado())
    expect(r.descartou).toBe(true)
    expect(r.aviso).toContain('O que você mudou no stand by não foi aplicado')
    expect(r.aviso).toContain('"Falta o original"')
    expect(pedidoDe(r.janela)).toBe('nada')
  })

  it('pediu para sair e outra pessoa tirou e parou de novo: não encerra o período novo', () => {
    const minha = { ...standByAoAbrir(parado()), marcado: false }
    const r = standByDepoisDaLeitura(minha, parado('Novo problema', 's2'))
    expect(r.descartou).toBe(true)
    expect(pedidoDe(r.janela)).toBe('nada')
  })

  it('o gravado já é o que a caixa pede (o próprio Salvar): adota sem aviso', () => {
    const sai = standByDepoisDaLeitura({ ...standByAoAbrir(parado()), marcado: false }, LIVRE)
    const entra = standByDepoisDaLeitura({ ...standByAoAbrir(LIVRE), marcado: true, motivo: ' x ' }, parado('x'))
    for (const r of [sai, entra]) {
      expect(r.aviso).toBeNull()
      expect(pedidoDe(r.janela)).toBe('nada')
    }
  })
})

describe('quando o Salvar para no meio', () => {
  const passos = (a: 'sair' | 'entrar' | 'nada') => passosDoSalvar(false, a, [acao('concluir', 'c')])
  const outraParou = standByDepoisDaLeitura(standByAoAbrir(LIVRE), parado())

  it('job parado por outra pessoa só interrompe se ainda faltava concluir', () => {
    expect(pararPeloStandBy(outraParou, passos('nada'))).toContain('não dá para concluir')
    expect(pararPeloStandBy(outraParou, passosDoSalvar(false, 'nada', [acao('reabrir', 'a')]))).toBeNull()
    expect(pararPeloStandBy(standByDepoisDaLeitura(standByAoAbrir(parado()), LIVRE), passos('nada'))).toBeNull()
  })

  it('stand by descartado com marcações pendentes: diz que elas também não foram', () => {
    const minha = { ...standByAoAbrir(LIVRE), marcado: true, motivo: 'x' }
    const r = standByDepoisDaLeitura(minha, parado())
    expect(pararPeloStandBy(r, passos('entrar'))).toContain('As marcações de "concluído" não foram gravadas.')
    expect(pararPeloStandBy(r, passosDoSalvar(false, 'entrar', []))).toBe(r.aviso)
  })

  it('depois de o próprio Salvar encerrar, outra pessoa que pare de novo é só um aviso', () => {
    const r = standByDepoisDaLeitura(STANDBY_ENCERRADO, parado('De novo', 's2'))
    expect(r).toMatchObject({ aviso: 'Outra pessoa deixou o job em stand by.', descartou: false, passouAParar: true })
  })

  it('diz que o stand by pedido ficou por aplicar', () => {
    const p = { aviso: 'Já concluído. O restante foi gravado.', standByDescartado: false }
    expect(avisoDaParada(p, null, passos('entrar'))).toBe(`${p.aviso} ${MSG_STANDBY_NAO_APLICADO}`)
    expect(avisoDaParada(p, null, passos('nada'))).toBe(p.aviso)
    expect(avisoDaParada({ ...p, standByDescartado: true }, null, passos('entrar'))).toBe(p.aviso)
  })

  it('diz que o stand by já tinha sido encerrado', () => {
    const resto = passos('sair').slice(1)
    expect(avisoDaParada({ aviso: 'Falhou.', standByDescartado: false }, 'Stand by encerrado.', resto)).toBe(
      'Stand by encerrado. Falhou.',
    )
  })

  it('junta o que outra pessoa fez no stand by ao aviso da parada', () => {
    expect(parada('Serviço alterado.', { standBy: outraParou })).toEqual({
      aviso: 'Outra pessoa deixou o job em stand by. Serviço alterado.',
      standByDescartado: false,
    })
  })
})
