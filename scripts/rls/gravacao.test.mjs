import { describe, expect, it } from 'vitest'
import { FUNCOES } from './casos/funcoes.mjs'
import { conferirNadaGravado } from './gravacao.mjs'

/** Auditoria de mentira: `porRodada[i]` = linhas que aparecem durante a i-ésima rodada (a 0 já aconteceu). */
function cenario(porRodada, { gravaNaRepeticao = false, problemas = [] } = {}) {
  let total = 100 + (porRodada[0] ?? 0)
  let rodadas = 0
  let gravou = false
  const avisos = []
  return {
    rodadas: () => rodadas,
    avisos,
    opcoes: {
      antes: 100,
      contar: async () => ({ total }),
      repetir: async () => {
        rodadas++
        total += porRodada[rodadas] ?? 0
        if (gravaNaRepeticao) gravou = true
        return problemas
      },
      gravou: () => gravou,
      avisar: async (linhas) => {
        avisos.push(linhas)
      },
      esperar: async () => {},
      tentativas: 3,
    },
  }
}

describe('conferirNadaGravado', () => {
  it('sem linha nova, passa sem repetir nem avisar', async () => {
    const c = cenario([0])
    expect(await conferirNadaGravado(c.opcoes)).toBeNull()
    expect(c.rodadas()).toBe(0)
    expect(c.avisos).toEqual([])
  })

  it('gravação de fora (só na primeira janela): avisa, repete e passa', async () => {
    const c = cenario([2, 0])
    expect(await conferirNadaGravado(c.opcoes)).toBeNull()
    expect(c.rodadas()).toBe(1)
    expect(c.avisos).toEqual([2])
  })

  it('problema na repetição falha, mesmo com a auditoria parada', async () => {
    const c = cenario([1, 0], { problemas: ['pessoas: sem resposta'] })
    expect(await conferirNadaGravado(c.opcoes)).toMatch(/repetição dos casos falhou[\s\S]*pessoas: sem resposta/)
  })

  it('o teste grava a cada rodada: falha', async () => {
    const c = cenario([1, 1, 1])
    expect(await conferirNadaGravado(c.opcoes)).toMatch(/subiram em 3 rodadas/)
    expect(c.rodadas()).toBe(2)
  })

  it('operação que gravou falha na hora, sem repetir', async () => {
    const c = cenario([0])
    expect(await conferirNadaGravado({ ...c.opcoes, gravou: () => true })).toMatch(/GRAVADA/)
    expect(c.rodadas()).toBe(0)
  })

  it('gravação durante a repetição também falha', async () => {
    const c = cenario([1, 0], { gravaNaRepeticao: true })
    expect(await conferirNadaGravado(c.opcoes)).toMatch(/GRAVADA/)
  })

  it('erro ao contar é problema', async () => {
    const c = cenario([0])
    expect(await conferirNadaGravado({ ...c.opcoes, contar: async () => ({ erro: 'sem contagem' }) })).toBe(
      'sem contagem',
    )
  })
})

// Lista FECHADA (T-114): função sem `semSucesso` pode terminar com sucesso sem o teste parar, e a repetição não pega
// gravação que só acontece na primeira chamada. Só acrescente aqui função que NÃO grava com os argumentos do caso
// (leitura, ou lista vazia). Se ela grava, o caso precisa de dado inválido e `semSucesso: true`.
const SEM_MARCA_QUE_NAO_GRAVAM = [
  'destinos_com_etapas_dos_jobs', // leitura
  'chave_de_nome',
  'eh_admin', // leitura (T-182): só verdadeiro/falso
  'eh_consultor_do_job',
  'eh_coordenacao',
  'eh_executor_da_parte',
  'faixas_validas',
  'fila_do_executor', // leitura
  'historico_do_executor', // leitura
  'job_do_executor', // leitura
  'marcar_avisos_lidos', // vai com lista vazia: não marca nada
  'meu_historico',
  'meus_avisos',
  'minhas_tarefas',
  'orcamento_tem_job',
  'partes_externas_dos_jobs', // leitura
  'perfil_atual',
  'pessoa_atual_id',
  'segundos_para_desfazer_conclusao', // leitura (T-181): só o número
  'tem_perfil',
]

describe('funções que podem terminar com sucesso', () => {
  it('são só as da lista fechada', () => {
    const semMarca = FUNCOES.filter((f) => !f.semSucesso).map((f) => f.funcao)
    expect(semMarca.sort()).toEqual([...SEM_MARCA_QUE_NAO_GRAVAM].sort())
  })

  it('marcar_avisos_lidos continua com a lista vazia', () => {
    expect(FUNCOES.find((f) => f.funcao === 'marcar_avisos_lidos').args).toEqual({ p_ids: [] })
  })
})
