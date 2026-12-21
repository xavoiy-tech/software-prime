// Prova da carga da planilha de clientes (T-126) no BANCO DESCARTÁVEL do CI (T-187): node scripts/clientes-planilha/prova-no-banco.mjs
// Usa uma planilha INVENTADA (xlsx-ficticio.mjs) e o mesmo fluxo do carregador (leitor, domínio pelo Vite, SQL), só
// trocando o executor do SQL: psql na porta local do `supabase start`, nunca a homologação nem a produção.
// Sequência: simular (nada fica) → gravar → simular de novo (tudo "já carregado", nada novo) → contagens no banco.
// Grava clientes inventados com origem 'planilha' no banco descartável: roda no fim do job `banco`, depois dos demais.
// Recusa fora do CI e com o .env.homologacao apontando para outro lugar (mesma trava do teste:banco).

import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { estaNoCi } from '../ci/no-ci.mjs'
import { lerAmbiente } from '../dados-teste/ambiente.mjs'
import { comandoPsql, linhasDaSaida, primeiroErro } from '../testes-banco/banco-local.mjs'
import { recusaDoAlvo } from '../testes-banco/rodar.mjs'
import { executar, RAIZ } from './carregar.mjs'
import { lerContagens } from './sql.mjs'
import { linhaFicticia, xlsxFicticio } from './xlsx-ficticio.mjs'

/** Planilha inventada: 4 clientes que entram e 1 linha sem nome (recusada). */
export const PLANILHA = [
  linhaFicticia({
    empresa: 'Prova Planilha Alfa Ltda',
    follow: 45000,
    clienteDesde: 43000,
    contato: 'Contato Alfa',
    endereco: 'Rua Inventada, 1',
    email: 'alfa@exemplo.invalid',
    telefone: { n: '11900000001' },
    prazo: '15 dias',
    forma: 'Depósito',
    simplesVersao: { n: '30' },
    simplesTraducao: { n: '25.5' },
    juramentadaVersao: { n: '0.5' },
    juramentadaTraducao: { n: '0.45' },
    revisao: { n: '12' },
    obs: 'Observação inventada',
  }),
  linhaFicticia({ empresa: 'Prova Planilha Beta', prazo: 'mensal', ramo: 'Ramo inventado', revisao: 'a combinar' }),
  linhaFicticia({ empresa: 'Prova Planilha Gama', prazo: '45 dias', forma: 'Boleto', contato: 'Contato Gama' }),
  linhaFicticia({ empresa: 'Prova Planilha Delta', prazo: 'Pagamento antecipado', simplesVersao: { n: '0.08' } }),
  linhaFicticia({ ramo: 'linha sem nome' }),
]
const ENTRAM = 4
/** Preços esperados: Alfa 5 (simples 2 lauda, juramentada 2 palavra, revisão 1), Delta 1. */
const PRECOS = 6
const SOLICITANTES = 2
const ENDERECOS = 1

function rodarPsql(sql) {
  const pasta = mkdtempSync(join(tmpdir(), 'prova-planilha-'))
  const arquivo = join(pasta, 'carga.sql')
  try {
    writeFileSync(arquivo, sql)
    const r = spawnSync(comandoPsql(arquivo), { cwd: RAIZ, encoding: 'utf8', shell: true })
    return { status: r.status, saida: `${r.stdout ?? ''}${r.stderr ?? ''}` }
  } finally {
    rmSync(pasta, { recursive: true, force: true })
  }
}

async function rodada(argv, rodarSql) {
  let ultima = null
  const textos = []
  const codigo = await executar([join(tmpdir(), 'planilha-inventada.xlsx'), ...argv], {
    escrever: (t) => textos.push(t),
    escreverErro: (t) => textos.push(t),
    lerArquivo: () => xlsxFicticio(PLANILHA),
    existe: () => true,
    alvo: 'Banco descartável',
    rodar: async (sql) => {
      ultima = await rodarSql(sql)
      return ultima
    },
  })
  const contagens = ultima ? lerContagens(ultima.saida) : null
  const erro = ultima && ultima.status !== 0 ? primeiroErro(ultima.saida) : null
  return { codigo, contagens, textos, erro }
}

function conferir(problemas, rotulo, obtido, esperado) {
  for (const [k, v] of Object.entries(esperado))
    if (obtido?.[k] !== v) problemas.push(`${rotulo}: ${k} = ${obtido?.[k]} (esperado ${v})`)
}

/** `rodarSql(sql)` → { status, saida } (no CI, o psql local; aceita função assíncrona). */
export async function provar(rodarSql = rodarPsql) {
  const problemas = []
  const s1 = await rodada(['--simular'], rodarSql)
  if (s1.codigo !== 0 || !s1.contagens) return [`simular: falhou (${s1.erro ?? s1.textos.at(-1) ?? 'sem saída'})`]
  conferir(problemas, 'simular', s1.contagens, { na_planilha: ENTRAM, inseridos: ENTRAM, ja_carregados: 0 })

  const outros = String(s1.contagens.clientes_de_outra_origem)
  const recusado = await rodada(
    ['--gravar', '--confirmo', 'homologacao', '--aceito-outros-clientes', `${Number(outros) + 1}`],
    rodarSql,
  )
  // A mensagem do raise é fixa ("outros clientes"); o psql não mostra o SQLSTATE sem o modo detalhado.
  if (recusado.codigo === 0 || !/outros clientes/.test(recusado.erro ?? ''))
    problemas.push('gravar com o número errado de outros clientes deveria parar (PTH02)')

  const g = await rodada(['--gravar', '--confirmo', 'homologacao', '--aceito-outros-clientes', outros], rodarSql)
  if (g.codigo !== 0 || !g.contagens)
    return [...problemas, `gravar: falhou (${g.erro ?? g.textos.at(-1) ?? 'sem saída'})`]
  conferir(problemas, 'gravar', g.contagens, {
    inseridos: ENTRAM,
    ja_carregados: 0,
    solicitantes: SOLICITANTES,
    precos: PRECOS,
    enderecos: ENDERECOS,
    clientes_da_planilha_no_banco: ENTRAM,
  })

  const s2 = await rodada(['--simular'], rodarSql)
  if (s2.codigo !== 0 || !s2.contagens) return [...problemas, `simular de novo: falhou (${s2.erro ?? 'sem saída'})`]
  conferir(problemas, 'simular de novo', s2.contagens, {
    inseridos: 0,
    ja_carregados: ENTRAM,
    solicitantes: 0,
    precos: 0,
    enderecos: 0,
    clientes_da_planilha_no_banco: ENTRAM,
  })

  // O que ficou gravado (só contagens): sem tipo, ativos, não pendentes, em reais, condições e unidades certas.
  const r = await rodarSql(`select concat_ws(' ',
  (select count(*) from public.clientes where origem = 'planilha' and tipo is null and ativo and not pendente and moeda = 'BRL'
     and id_legado like 'planilha:clientes:%'),
  (select count(*) from public.clientes where origem = 'planilha' and condicao_pagamento = 'd15' and condicao_dias = 15),
  (select count(*) from public.clientes where origem = 'planilha' and condicao_pagamento = 'outro' and condicao_texto = '45 dias'),
  (select count(*) from public.clientes where origem = 'planilha' and condicao_pagamento = 'avista'),
  (select count(*) from public.cliente_precos p join public.clientes c on c.id = p.cliente_id
     where c.origem = 'planilha' and p.unidade = 'palavra'),
  (select count(*) from public.cliente_precos p join public.clientes c on c.id = p.cliente_id
     where c.origem = 'planilha' and p.servico = 'simples' and p.direcao = 'traducao' and p.valor = 25.5000),
  (select count(*) from public.clientes where origem = 'planilha' and obs like '%Preço Revisão na planilha: a combinar%'));`)
  const ultima = linhasDaSaida(r.saida).at(-1)
  if (r.status !== 0 || ultima !== `${ENTRAM} 1 1 1 3 1 1`)
    problemas.push(`banco depois da carga: "${ultima ?? primeiroErro(r.saida)}" (esperado "${ENTRAM} 1 1 1 3 1 1")`)
  return problemas
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const recusa = recusaDoAlvo(lerAmbiente(), estaNoCi())
  if (recusa) {
    console.error(recusa)
    process.exit(1)
  }
  const problemas = await provar()
  if (problemas.length) {
    console.error(`prova da carga da planilha falhou:\n${problemas.join('\n')}`)
    process.exit(1)
  }
  console.log(
    `prova da carga da planilha ok (banco descartável: simular, gravar ${ENTRAM}, simular de novo sem duplicar)`,
  )
}
