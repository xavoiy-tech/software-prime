// Teste do fluxo completo (T-107) contra um banco FALSO em memória: semear, semear de novo, limpar, semear.
// Prova a lógica de idempotência e de "limpar = desativar" (sem rede). NÃO prova as regras do Postgres
// (gatilhos, RLS, grants): isso só se confere na homologação de verdade (ver o PR).
import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { BLOCOS as TODOS_OS_BLOCOS } from './blocos/index.mjs'
import { CLIENTES } from './fixtures/clientes.mjs'
import { CONFIGURACAO_TESTE } from './fixtures/configuracoes.mjs'
import { PESSOAS_EQUIPE } from './fixtures/equipe.mjs'
import { EXTERNOS } from './fixtures/externos.mjs'
import { FERIADOS_TESTE } from './fixtures/feriados.mjs'
import { criarRelatorio, executarBlocos } from './sincronia.mjs'

// O bloco "orcamentos" grava por função do banco (salvar_orcamento), que o banco falso não tem: as partes
// puras dele são testadas em orcamentos.test.mjs e a gravação, na homologação. O bloco "jobs" grava por SQL na
// homologação (CLI do Supabase): as partes puras estão em jobs.test.mjs. O bloco "modelos" envia ao Storage e
// grava por função (registrar_documento_orcamento): as partes puras estão em modelos.test.mjs. O bloco "financeiro"
// grava por SQL na homologação, como o "jobs": as partes puras estão em financeiro.test.mjs.
const BLOCOS = TODOS_OS_BLOCOS.filter((b) => !['orcamentos', 'jobs', 'modelos', 'financeiro'].includes(b.nome))

function bancoFalso(inicial = {}) {
  const dados = structuredClone(inicial)
  const gravacoes = { insert: 0, update: 0 }
  /** Funções do banco chamadas (só `salvar_imposto_padrao` mexe nos dados, como no banco). */
  const chamadas = []
  const tabela = (nome) => {
    dados[nome] ??= []
    return dados[nome]
  }
  const regex = (padrao) => new RegExp(`^${padrao.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/%/g, '.*')}$`)

  function consulta(nome) {
    const filtros = []
    const q = {
      in: (col, valores) => {
        filtros.push((r) => valores.includes(r[col]))
        return q
      },
      like: (col, padrao) => {
        filtros.push((r) => typeof r[col] === 'string' && regex(padrao).test(r[col]))
        return q
      },
      eq: (col, valor) => {
        filtros.push((r) => r[col] === valor)
        return q
      },
      limit: () => q,
      maybeSingle: () => Promise.resolve({ data: executar()[0] ?? null, error: null }),
      // biome-ignore lint/suspicious/noThenProperty: o cliente do Supabase também pode ser aguardado (await)
      then: (ok, erro) => Promise.resolve({ data: executar(), error: null }).then(ok, erro),
    }
    const executar = () =>
      tabela(nome)
        .filter((r) => filtros.every((f) => f(r)))
        .map((r) => ({ ...r }))
    return q
  }

  return {
    dados,
    gravacoes,
    chamadas,
    rpc: (nome, args) => {
      chamadas.push({ nome, args })
      if (nome === 'salvar_imposto_padrao') tabela('configuracao_empresa')[0].imposto_padrao_pct = args.p_pct
      return Promise.resolve({ data: null, error: null })
    },
    from: (nome) => ({
      select: () => consulta(nome),
      insert: (novas) => {
        gravacoes.insert++
        for (const n of novas) tabela(nome).push({ ...(nome === 'pessoas' ? { id: randomUUID() } : {}), ...n })
        return Promise.resolve({ error: null })
      },
      update: (mudanca) => {
        const aplicar = (cond) => {
          gravacoes.update++
          for (const r of tabela(nome))
            if (Object.entries(cond).every(([k, v]) => r[k] === v)) Object.assign(r, mudanca)
          return Promise.resolve({ error: null })
        }
        return { match: aplicar, eq: (col, valor) => aplicar({ [col]: valor }) }
      },
    }),
  }
}

function montar(banco) {
  const relatorio = criarRelatorio()
  const loginsBloqueados = new Set()
  const ctx = {
    admin: banco,
    relatorio,
    coord: async () => banco,
    garantirLogin: async (usuario) => {
      loginsBloqueados.delete(usuario)
      return `login-${usuario}`
    },
    bloquearLogin: async (id) => loginsBloqueados.add(id),
    tabelaExiste: async () => true,
    paraBloco: (nome) => ({ ...ctx, somar: (n) => relatorio.somar(nome, n), aviso: (t) => relatorio.aviso(nome, t) }),
  }
  return { ctx, relatorio, loginsBloqueados }
}

const bancoInicial = () => ({
  // Coisas que o desenvolvedor cadastrou e que NUNCA podem ser tocadas.
  pessoas: [{ id: 'dev-1', nome: 'Pessoa Real Fictícia', tipo: 'INT', ativo: true, id_legado: null, num: '1' }],
  feriados_extras: [
    { id: 'f-dev', data: '2026-12-24', nome: 'Feriado do desenvolvedor', ativo: true },
    // Mesmo dia de um feriado de teste, mas cadastrado pelo desenvolvedor: tem de ficar como está.
    { id: 'f-dev-2', data: '2026-12-16', nome: 'Dia que é meu', ativo: true },
  ],
  configuracao_empresa: [{ id: true, cnpj: null, razao_social: 'Razão do desenvolvedor', chave_pix: null }],
})

const contagens = (banco) => Object.fromEntries(Object.entries(banco.dados).map(([t, linhas]) => [t, linhas.length]))
const ativos = (banco, t) => banco.dados[t].filter((r) => r.ativo)

describe('fluxo completo com banco falso', () => {
  it('semear cria tudo; semear de novo não grava nada (idempotente)', async () => {
    const banco = bancoFalso(bancoInicial())
    const { ctx, relatorio } = montar(banco)
    await executarBlocos(ctx, BLOCOS, { modo: 'semear' })
    expect(relatorio.temFalha(), JSON.stringify([...relatorio.blocos])).toBe(false)

    const depois1 = contagens(banco)
    expect(depois1.pessoas).toBe(1 + PESSOAS_EQUIPE.length + EXTERNOS.length)
    expect(depois1.pessoa_pares).toBe(EXTERNOS.reduce((n, e) => n + e.pares.length, 0))
    expect(depois1.regras_cobranca).toBe(EXTERNOS.reduce((n, e) => n + e.regras.length, 0))
    expect(depois1.pessoas_dados_sensiveis).toBe(EXTERNOS.filter((e) => e.sensiveis).length)
    expect(depois1.assinaturas_consultores).toBe(PESSOAS_EQUIPE.filter((p) => p.assinatura).length)
    expect(depois1.consultores_pix).toBe(PESSOAS_EQUIPE.filter((p) => p.pix).length)
    expect(depois1.clientes).toBe(CLIENTES.length)
    expect(depois1.cliente_solicitantes).toBe(CLIENTES.reduce((n, c) => n + c.solicitantes.length, 0))
    expect(depois1.cliente_precos).toBe(CLIENTES.reduce((n, c) => n + c.precos.length, 0))
    expect(depois1.cliente_dados_fiscais).toBe(CLIENTES.filter((c) => c.documento).length)
    // feriados: 2 do dev + os 3 de teste, menos o de teste que cai no dia do desenvolvedor
    expect(depois1.feriados_extras).toBe(2 + FERIADOS_TESTE.length - 1)
    expect(relatorio.pegar('feriados').avisos.join(' ')).toMatch(/2026-12-16/)
    // configuração: só os campos vazios foram preenchidos; o do desenvolvedor ficou
    const config = banco.dados.configuracao_empresa[0]
    expect(config.razao_social).toBe('Razão do desenvolvedor')
    expect(config.cnpj).toBe(CONFIGURACAO_TESTE.cnpj)
    expect(config.chave_pix).toBe(CONFIGURACAO_TESTE.chave_pix)

    const gravacoesAntes = { ...banco.gravacoes }
    const segunda = montar(banco)
    await executarBlocos(segunda.ctx, BLOCOS, { modo: 'semear' })
    expect(segunda.relatorio.temFalha()).toBe(false)
    expect(banco.gravacoes).toEqual(gravacoesAntes) // nenhuma gravação => auditoria sem linhas novas
    expect(contagens(banco)).toEqual(depois1)
    for (const [nome, b] of segunda.relatorio.blocos) {
      if (b.pulado) continue
      expect(b.criados, nome).toBe(0)
      expect(b.atualizados, nome).toBe(0)
    }
  })

  it('limpar só desativa o que é de teste; semear de novo reativa, sem duplicar', async () => {
    const banco = bancoFalso(bancoInicial())
    await executarBlocos(montar(banco).ctx, BLOCOS, { modo: 'semear' })
    const totais = contagens(banco)

    const limpeza = montar(banco)
    await executarBlocos(limpeza.ctx, BLOCOS, { modo: 'limpar' })
    expect(limpeza.relatorio.temFalha()).toBe(false)
    expect(contagens(banco)).toEqual(totais) // nunca apaga

    // Nada de teste ficou ativo; o do desenvolvedor continua exatamente como estava.
    const deTeste = (r) => String(r.id_legado ?? '').startsWith('teste:')
    expect(banco.dados.pessoas.filter(deTeste).some((p) => p.ativo)).toBe(false)
    expect(banco.dados.pessoas.find((p) => p.id === 'dev-1')).toEqual(bancoInicial().pessoas[0])
    expect(banco.dados.feriados_extras.find((f) => f.id === 'f-dev')?.ativo).toBe(true)
    expect(banco.dados.feriados_extras.find((f) => f.id === 'f-dev-2')?.ativo).toBe(true)
    expect(banco.dados.feriados_extras.filter((f) => f.nome.startsWith('[TESTE] ')).some((f) => f.ativo)).toBe(false)
    for (const t of ['pessoa_capacidades', 'pessoa_pares', 'regras_cobranca', 'clientes', 'cliente_solicitantes'])
      expect(ativos(banco, t)).toEqual([])
    expect(ativos(banco, 'cliente_precos')).toEqual([])
    // Configuração: só voltou a vazio o que ainda era o valor de teste.
    expect(banco.dados.configuracao_empresa[0].razao_social).toBe('Razão do desenvolvedor')
    expect(banco.dados.configuracao_empresa[0].cnpj).toBeNull()
    // Chave Pix: a inventada de teste volta a vazio (tipo e chave juntos, como o banco exige).
    expect(banco.dados.consultores_pix.every((l) => l.chave_pix === null && l.tipo_chave_pix === null)).toBe(true)
    // Logins de teste bloqueados
    expect(limpeza.loginsBloqueados.size).toBe(4)

    // Limpar de novo não muda nada.
    const gravacoes = { ...banco.gravacoes }
    await executarBlocos(montar(banco).ctx, BLOCOS, { modo: 'limpar' })
    expect(banco.gravacoes).toEqual(gravacoes)

    // Semear reativa as mesmas linhas.
    const nova = montar(banco)
    await executarBlocos(nova.ctx, BLOCOS, { modo: 'semear' })
    expect(nova.relatorio.temFalha()).toBe(false)
    expect(contagens(banco)).toEqual(totais)
    expect(banco.dados.pessoas.filter(deTeste).filter((p) => p.ativo)).toHaveLength(
      PESSOAS_EQUIPE.filter((p) => p.ativo).length + EXTERNOS.filter((e) => e.pessoa.ativo).length,
    )
  })

  it('imposto padrão (T-168): só o 6% antigo dos dados de teste vira 18%, pela função; a limpeza não mexe', async () => {
    const comImposto = (pct) => {
      const inicial = bancoInicial()
      inicial.configuracao_empresa[0].imposto_padrao_pct = pct
      return bancoFalso(inicial)
    }
    const antigo = comImposto(6)
    await executarBlocos(montar(antigo).ctx, BLOCOS, { modo: 'semear' })
    expect(antigo.chamadas).toEqual([{ nome: 'salvar_imposto_padrao', args: { p_pct: 18, p_pct_anterior: 6 } }])
    expect(antigo.dados.configuracao_empresa[0].imposto_padrao_pct).toBe(18)
    await executarBlocos(montar(antigo).ctx, BLOCOS, { modo: 'semear' })
    await executarBlocos(montar(antigo).ctx, BLOCOS, { modo: 'limpar' })
    expect(antigo.chamadas).toHaveLength(1)
    expect(antigo.dados.configuracao_empresa[0].imposto_padrao_pct).toBe(18)

    const escolhido = comImposto(16)
    await executarBlocos(montar(escolhido).ctx, BLOCOS, { modo: 'semear' })
    expect(escolhido.chamadas).toEqual([])
    expect(escolhido.dados.configuracao_empresa[0].imposto_padrao_pct).toBe(16)
  })

  it('a limpeza deixa a equipe (com os logins) por último', async () => {
    const banco = bancoFalso(bancoInicial())
    await executarBlocos(montar(banco).ctx, BLOCOS, { modo: 'semear' })
    const ordem = []
    const { ctx } = montar(banco)
    const original = ctx.paraBloco
    ctx.paraBloco = (nome) => {
      ordem.push(nome)
      return original(nome)
    }
    await executarBlocos(ctx, BLOCOS, { modo: 'limpar' })
    expect(ordem.at(-1)).toBe('equipe')
    expect(ordem.indexOf('feriados')).toBeLessThan(ordem.indexOf('equipe'))
  })

  it('bloco sem tabela na homologação é pulado e os outros seguem', async () => {
    const banco = bancoFalso(bancoInicial())
    const { ctx, relatorio } = montar(banco)
    ctx.tabelaExiste = async (t) => t !== 'externos'
    await executarBlocos(ctx, BLOCOS, { modo: 'semear' })
    expect(relatorio.pegar('externos').pulado).toMatch(/externos/)
    expect(relatorio.temFalha()).toBe(false)
    expect(banco.dados.pessoas.filter((p) => String(p.id_legado).startsWith('teste:ext-'))).toHaveLength(0)
    expect(banco.dados.pessoas.filter((p) => String(p.id_legado).startsWith('teste:eq-'))).toHaveLength(
      PESSOAS_EQUIPE.length,
    )
  })
})
