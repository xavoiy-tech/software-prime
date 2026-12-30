// Teste de concorrência da aprovação (T-63, plano §8) contra o BANCO DESCARTÁVEL do CI (T-187): npm run teste:concorrencia-aprovacao
// Sessões de verdade (logins de teste rls.*; rode antes `npm run rls:preparar` se faltarem). GRAVA no banco descartável:
// gasta números de orçamento e de job, cria um cliente "T63 ..." e avisos "aprovado" para o financeiro de teste.
// No fim desfaz as aprovações (os números de job voltam à fila de livres), descarta os orçamentos e DESATIVA o
// cliente (nunca apaga). Fora do CI de PR; é passo obrigatório de quem mexer nas funções da aprovação (docs/13 §3).
// C6 segura a trava do orçamento por uma sessão do dono (`psql`, em transação desfeita no fim).
// Só mostra falhas: em sucesso, uma linha com as contagens.

import { spawn, spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { conferirAmbiente } from '../rls/ambiente.mjs'
import { criarFabrica } from '../rls/clientes.mjs'
import { comandoPsql, ultimoNumero } from './banco-local.mjs'

const amb = conferirAmbiente(process.env)
if (!amb.ok) {
  console.error(amb.motivo)
  process.exit(1)
}
const fabrica = criarFabrica(amb.valores)
const [com, coord] = await Promise.all([fabrica.entrar('comercial'), fabrica.entrar('coordenacao')])
if (com.erro || coord.erro) {
  console.error('Os logins de teste não entraram. Rode "npm run rls:preparar".')
  process.exit(1)
}
const comercial = com.cliente
const coordenacao = coord.cliente

const falhas = []
const confere = (condicao, mensagem) => {
  if (!condicao) falhas.push(mensagem)
}
const msgs = (rs) => JSON.stringify(rs.map((r) => r.error?.message ?? 'ok'))
const espera = (ms) => new Promise((r) => setTimeout(r, ms))

const sufixo = Date.now()
const nomeCliente = `T63 Concorrencia ${sufixo}`
let clienteId = null
const orcamentos = [] // { id, opcaoId, itemId, destinoId, dados, atualizado_em }

/** Comando fixo contra o banco local; o SQL vai num arquivo temporário (só ids e números gerados aqui). */
const pastaTemp = mkdtempSync(join(tmpdir(), 't63-'))
let nArquivos = 0
function comandoDono(sql, leitura) {
  const arquivo = join(pastaTemp, `q${++nArquivos}.sql`)
  writeFileSync(arquivo, sql)
  // Banco local do CI pelo psql (T-187; banco-local.mjs).
  return comandoPsql(arquivo, { leitura })
}
const sqlDono = (sql, { leitura = false } = {}) =>
  spawnSync(comandoDono(sql, leitura), { encoding: 'utf8', shell: true })

async function novoOrcamento(consultorId) {
  const r = await comercial.rpc('reservar_numero_orcamento', {
    p_dados: clienteId
      ? { cliente_id: clienteId, consultor_id: consultorId }
      : {
          cliente_nome: nomeCliente,
          cliente_tipo: 'pj',
          consultor_id: consultorId,
        },
  })
  if (r.error) throw new Error(`reservar: ${r.error.message}`)
  clienteId = r.data.cliente_id
  const o = {
    id: r.data.id,
    opcaoId: randomUUID(),
    itemId: randomUUID(),
    destinoId: randomUUID(),
  }
  o.dados = {
    id: o.id,
    cliente_id: clienteId,
    consultor_id: consultorId,
    prazo_tipo: 'ideal',
    prazo: '2026-12-21',
    opcoes: [
      {
        id: o.opcaoId,
        numero: 1,
        itens: [
          {
            id: o.itemId,
            ordem: 0,
            servico: 'simples',
            idioma_origem: 'pt',
            palavras: 100,
            destinos: [
              {
                id: o.destinoId,
                ordem: 0,
                idioma_destino: 'en',
                preco_unitario: 0.1,
              },
            ],
          },
        ],
      },
    ],
  }
  const s = await comercial.rpc('salvar_orcamento', {
    dados: o.dados,
    atualizado_em_esperado: r.data.atualizado_em,
  })
  if (s.error) throw new Error(`salvar: ${s.error.message}`)
  o.atualizado_em = s.data.atualizado_em
  orcamentos.push(o)
  return o
}

const aprovar = (cliente, o, versao = null) =>
  cliente.rpc('aprovar_orcamento', {
    p_orcamento_id: o.id,
    p_opcao_id: o.opcaoId,
    p_etapas: [
      {
        item_id: o.itemId,
        destino_id: o.destinoId,
        cadeia: 1,
        ordem: 1,
        etapa_cod: 'TRD',
      },
    ],
    p_prazo: { prazo: '2026-12-21', prazo_hora: null, prazo_cliente: null },
    p_valor: 10,
    p_atualizado_em_esperado: versao,
  })
const jobsAtivos = async (o) =>
  (await coordenacao.from('jobs').select('id, numero').eq('orcamento_id', o.id).is('aprovacao_desfeita_em', null))
    .data ?? []

const resumo = {}
try {
  const pessoa = await coordenacao.from('pessoas').select('id').eq('tipo', 'INT').eq('ativo', true).limit(1)
  const consultorId = pessoa.data?.[0]?.id
  if (!consultorId) throw new Error('nenhuma pessoa interna ativa para consultor')
  for (let i = 0; i < 5; i++) await novoOrcamento(consultorId)
  const [a1, a2, a3, a4, a5] = orcamentos

  // C3. Duas aprovações de orçamentos diferentes ao mesmo tempo: números diferentes
  const c3 = await Promise.all([aprovar(comercial, a1), aprovar(coordenacao, a2)])
  confere(
    c3.every((r) => !r.error),
    `C3 aprovações com erro: ${msgs(c3)}`,
  )
  const n3 = c3.map((r) => r.data?.numero)
  confere(n3[0] && n3[1] && n3[0] !== n3[1], `C3 números repetidos: ${n3}`)
  resumo.C3 = `números ${n3.join(' e ')}`

  // C1. Duas aprovações do mesmo orçamento: uma vence, a outra recebe "já foi aprovado"; 1 job
  const c1 = await Promise.all([aprovar(comercial, a3), aprovar(coordenacao, a3)])
  confere(
    c1.filter((r) => !r.error).length === 1 && c1.some((r) => r.error?.message === 'Este orçamento já foi aprovado.'),
    `C1 esperava um sucesso e "já foi aprovado": ${msgs(c1)}`,
  )
  confere((await jobsAtivos(a3)).length === 1, 'C1 mais de um job (ou nenhum) para o mesmo orçamento')
  const n1 = c1.find((r) => r.data)?.data?.numero
  confere(n1 && !n3.includes(n1), `C1 número repetido: ${n1}`)
  resumo.C1 = `1 job (${n1})`

  // C2. Aprovação × salvar com a versão de antes: salvar recebe PT409 (se chegou depois) ou grava antes
  const [ap2, sv2] = await Promise.all([
    aprovar(coordenacao, a4),
    comercial.rpc('salvar_orcamento', {
      dados: a4.dados,
      atualizado_em_esperado: a4.atualizado_em,
    }),
  ])
  confere(!ap2.error, `C2 aprovação: ${ap2.error?.message}`)
  confere(!sv2.error || sv2.error.code === 'PT409', `C2 salvar: esperava ok ou PT409 (${sv2.error?.code})`)
  const versao4 = (await comercial.from('orcamentos').select('atualizado_em').eq('id', a4.id)).data?.[0]?.atualizado_em
  const sv2b = await comercial.rpc('salvar_orcamento', {
    dados: a4.dados,
    atualizado_em_esperado: versao4,
  })
  confere(
    sv2b.error?.code === '42501',
    `C2 comercial salvando depois da aprovação: esperava 42501 (${sv2b.error?.code})`,
  )
  resumo.C2 = `salvar ${sv2.error ? 'PT409' : 'antes'}, depois 42501`

  // C4. Desfazer × confirmar no mesmo job: serializados
  const job1 = c3[0].data?.job_id
  const [df4, cf4] = await Promise.all([
    coordenacao.rpc('desfazer_aprovacao', { p_job_id: job1 }),
    comercial.rpc('confirmar_job_criado', { p_job_id: job1 }),
  ])
  confere(!df4.error, `C4 desfazer: ${df4.error?.message}`)
  // O aviso ao financeiro já saiu na aprovação (T-194): confirmar não cria nenhum.
  confere(
    (!cf4.error && cf4.data?.avisos_criados === 0) || cf4.error?.message === 'A aprovação deste job foi desfeita.',
    `C4 confirmar: esperava 0 avisos (veio antes) ou "foi desfeita" (${cf4.error?.message ?? JSON.stringify(cf4.data)})`,
  )
  resumo.C4 = cf4.error ? 'desfazer venceu, confirmar recusado' : 'confirmar venceu, 0 aviso novo'

  // C5. Duplo clique em "Fechar" (coordenação; o segundo clique do comercial recebe 42501 por D11): os avisos da
  // aprovação continuam um por pessoa. Duplo clique em desfazer: o segundo recebe "já foi desfeita"; o número entra
  // uma vez nos livres.
  const job2 = c3[1].data?.job_id
  const cf5 = await Promise.all([1, 2].map(() => coordenacao.rpc('confirmar_job_criado', { p_job_id: job2 })))
  confere(
    cf5.every((r) => !r.error),
    `C5 confirmar: ${msgs(cf5)}`,
  )
  const avisos5 = cf5.map((r) => r.data?.avisos_criados)
  confere(
    avisos5.every((n) => n === 0),
    `C5 avisos criados nas duas confirmações: ${avisos5}`,
  )
  // Repetidos = avisos menos pessoas distintas (0); e pelo menos um aviso saiu na aprovação.
  const doJob2 = `from public.avisos where job_id = '${job2}' and tipo = 'aprovado'`
  const contar = (sql) => ultimoNumero(sqlDono(sql, { leitura: true }).stdout)
  const total5 = contar(`select count(*)::int as n ${doJob2}`)
  const pessoas5 = contar(`select count(distinct pessoa_id)::int as n ${doJob2}`)
  confere(total5 > 0 && total5 === pessoas5, `C5 avisos ao financeiro: ${total5} para ${pessoas5} pessoa(s)`)
  const job3 = c1.find((r) => r.data)?.data?.job_id
  const df5 = await Promise.all([1, 2].map(() => coordenacao.rpc('desfazer_aprovacao', { p_job_id: job3 })))
  confere(
    df5.filter((r) => !r.error).length === 1 &&
      df5.some((r) => r.error?.message === 'A aprovação deste job já foi desfeita.'),
    `C5 desfazer duplo: ${msgs(df5)}`,
  )
  const liberado = df5.find((r) => r.data)?.data?.numero_liberado
  confere(liberado === n1, `C5 número liberado ${liberado}, esperava ${n1}`)
  const livres = sqlDono(
    `select count(*)::int as n from public.numeros_livres where tipo = 'job' and numero = ${Number(liberado)} and usado_em is null`,
    { leitura: true },
  )
  const nLivres = String(ultimoNumero(livres.stdout))
  confere(nLivres === '1', `C5 o número ${liberado} aparece ${nLivres} vez(es) entre os livres`)
  resumo.C5 = `${total5} aviso(s) para ${pessoas5} pessoa(s), número livre 1 vez`

  // C6. Trava segura por mais de 5 s: 55P03 com a mensagem do orçamento
  const marca = `t63c6_${sufixo}`
  const dono = spawn(
    comandoDono(
      `begin;\nselect id from public.orcamentos where id = '${a5.id}' for update;\nselect pg_sleep(20), '${marca}';\nrollback;\n`,
      false,
    ),
    { shell: true, stdio: 'ignore' },
  )
  const fimDono = new Promise((r) => dono.on('exit', r))
  let travado = false
  for (let i = 0; i < 15 && !travado; i++) {
    const r = sqlDono(
      `select count(*)::int as n from pg_stat_activity where query like '%${marca}%' and wait_event = 'PgSleep'`,
      { leitura: true },
    )
    travado = ultimoNumero(r.stdout) > 0
    if (!travado) await espera(1000)
  }
  confere(travado, 'C6 a sessão do dono não segurou a trava a tempo')
  if (travado) {
    const inicio = Date.now()
    const c6 = await aprovar(comercial, a5)
    const segundos = Math.round((Date.now() - inicio) / 1000)
    confere(
      c6.error?.code === '55P03' &&
        c6.error.message === 'O orçamento está sendo gravado por outra pessoa. Tente de novo.',
      `C6 esperava 55P03 com a mensagem do orçamento (${c6.error?.code}: ${c6.error?.message})`,
    )
    resumo.C6 = `55P03 depois de ~${segundos} s`
  }
  await fimDono
  confere((await jobsAtivos(a5)).length === 0, 'C6 criou job com a trava ocupada')
} catch (e) {
  falhas.push(`erro inesperado: ${e.message}`)
} finally {
  // Limpeza: desfaz as aprovações ativas, descarta os orçamentos e desativa o cliente (nunca apaga).
  for (const o of orcamentos) {
    for (const j of await jobsAtivos(o)) await coordenacao.rpc('desfazer_aprovacao', { p_job_id: j.id })
    await comercial.rpc('descartar_orcamento', { p_orcamento_id: o.id })
  }
  if (clienteId) await comercial.from('clientes').update({ ativo: false }).eq('id', clienteId)
  rmSync(pastaTemp, { recursive: true, force: true })
}

if (falhas.length) {
  console.error(`teste:concorrencia-aprovacao falhou:\n- ${falhas.join('\n- ')}`)
  process.exit(1)
}
console.log(
  `teste:concorrencia-aprovacao ok (banco descartável; aprovações desfeitas, orçamentos descartados): ${Object.entries(
    resumo,
  )
    .map(([k, v]) => `${k} ${v}`)
    .join('; ')}`,
)
