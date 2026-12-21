// Teste de duas sessões da gravação da alocação (T-70, Plano §3; T-71 parte B: A5 e A6) contra o BANCO DESCARTÁVEL do CI (T-187):
// npm run teste:concorrencia-alocacao
// Sessões de verdade (logins de teste rls.*; rode antes `npm run rls:preparar` se faltarem). GRAVA no banco descartável:
// gasta um número de orçamento e um de job, cria um cliente "T70 ..." com dois documentos, até dois eventos
// "iniciar" e divide a REV ou a FIN do job. No fim as partes do executor de teste passam para rls.coordenacao
// (rls.executor não pode ficar com parte: scripts/rls/casos/tabelas.mjs),
// o job é CANCELADO com o motivo "[TESTE] limpeza" e o cliente é DESATIVADO (nunca apaga). Fora do CI de PR; é passo
// obrigatório de quem mexer em salvar_alocacao (docs/13 §3). O executor da parte e a trava do job (A1) usam uma
// sessão do dono (`supabase db query`, comando fixo contra o banco local).
// Só mostra falhas: em sucesso, uma linha com as contagens.

import { spawn, spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { conferirAmbiente } from '../rls/ambiente.mjs'
import { criarFabrica } from '../rls/clientes.mjs'

const amb = conferirAmbiente(process.env)
if (!amb.ok) {
  console.error(amb.motivo)
  process.exit(1)
}
const fabrica = criarFabrica(amb.valores)
const sessoes = await Promise.all(['comercial', 'coordenacao', 'executor'].map((p) => fabrica.entrar(p)))
if (sessoes.some((s) => s.erro)) {
  console.error('Os logins de teste não entraram. Rode "npm run rls:preparar".')
  process.exit(1)
}
const [comercial, coordenacao, executor] = sessoes.map((s) => s.cliente)
// Segunda sessão da coordenação (outra aba da Fernanda): outro login do mesmo usuário.
const outraAba = await fabrica.entrar('coordenacao')
if (outraAba.erro) {
  console.error('O segundo login da coordenação de teste não entrou.')
  process.exit(1)
}
const coordenacao2 = outraAba.cliente

const falhas = []
const confere = (condicao, mensagem) => {
  if (!condicao) falhas.push(mensagem)
}
const msgs = (rs) => JSON.stringify(rs.map((r) => r.error?.message ?? 'ok'))
const espera = (ms) => new Promise((r) => setTimeout(r, ms))
const uuid = (x) => {
  if (!/^[0-9a-f-]{36}$/i.test(`${x}`)) throw new Error(`id inválido: ${x}`)
  return x
}
const CONFLITO = 'A alocação deste job foi alterada por outra pessoa. Feche e abra de novo.'

const sufixo = Date.now()
const nomeCliente = `T70 Concorrencia ${sufixo}`
let clienteId = null
let jobId = null
const arquivos = [randomUUID(), randomUUID()]

/** Comando fixo contra o banco local; o SQL vai num arquivo temporário (só ids gerados aqui e conferidos). */
const pastaTemp = mkdtempSync(join(tmpdir(), 't70-'))
let nArquivos = 0
function comandoDono(sql, leitura) {
  const arquivo = join(pastaTemp, `q${++nArquivos}.sql`)
  writeFileSync(arquivo, sql)
  // Banco local do CI (o padrão da CLI, sem --remote; T-187). Saída em JSON também fora de um agente.
  return `npx supabase db query --output-format json ${leitura ? '--read-only ' : ''}-f "${arquivo}"`
}
const sqlDono = (sql, { leitura = false } = {}) => {
  const r = spawnSync(comandoDono(sql, leitura), { encoding: 'utf8', shell: true })
  if (r.status !== 0) throw new Error(`sessão do dono: ${`${r.stdout}${r.stderr}`.trim().slice(-300)}`)
  return `${r.stdout}`
}
const contar = (sql) => Number(/"n":\s*(\d+)/.exec(sqlDono(`select (${sql})::int as n`, { leitura: true }))?.[1])

/** Orçamento simples aprovado pela coordenação: um job com TRD, REV e FIN (uma parte cada). */
async function novoJob(consultorId) {
  const r = await comercial.rpc('reservar_numero_orcamento', {
    p_dados: { cliente_nome: nomeCliente, cliente_tipo: 'pj', consultor_id: consultorId },
  })
  if (r.error) throw new Error(`reservar: ${r.error.message}`)
  clienteId = r.data.cliente_id
  const opcaoId = randomUUID()
  const itemId = randomUUID()
  const destinoId = randomUUID()
  const s = await comercial.rpc('salvar_orcamento', {
    dados: {
      id: r.data.id,
      cliente_id: clienteId,
      consultor_id: consultorId,
      prazo_tipo: 'ideal',
      prazo: '2026-12-21',
      opcoes: [
        {
          id: opcaoId,
          numero: 1,
          itens: [
            {
              id: itemId,
              ordem: 0,
              servico: 'simples',
              idioma_origem: 'pt',
              palavras: 100,
              // T-71: dois documentos, para dividir "um por arquivo" (A5, A6)
              arquivos: arquivos.map((id, ordem) => ({ id, ordem, nome: `Doc ${ordem + 1}`, paginas: 2 })),
              destinos: [{ id: destinoId, ordem: 0, idioma_destino: 'en', preco_unitario: 0.1 }],
            },
          ],
        },
      ],
    },
    atualizado_em_esperado: r.data.atualizado_em,
  })
  if (s.error) throw new Error(`salvar: ${s.error.message}`)
  const a = await coordenacao.rpc('aprovar_orcamento', {
    p_orcamento_id: r.data.id,
    p_opcao_id: opcaoId,
    p_etapas: ['TRD', 'REV', 'FIN'].map((etapa_cod, i) => ({
      item_id: itemId,
      destino_id: destinoId,
      cadeia: 1,
      ordem: i + 1,
      etapa_cod,
    })),
    p_prazo: { prazo: '2026-12-21', prazo_hora: null, prazo_cliente: null },
    p_valor: 10,
    p_atualizado_em_esperado: null,
  })
  if (a.error) throw new Error(`aprovar: ${a.error.message}`)
  return uuid(a.data.job_id)
}

/** Partes do job por sigla: { TRD: {id, versao}, REV: ..., FIN: ... } */
async function partesDoJob(id) {
  const e = await coordenacao.from('job_etapas').select('id, etapa_cod').eq('job_id', id)
  const p = await coordenacao
    .from('job_etapa_partes')
    .select('id, etapa_id, atualizado_em')
    .in(
      'etapa_id',
      (e.data ?? []).map((x) => x.id),
    )
  const porEtapa = Object.fromEntries((e.data ?? []).map((x) => [x.id, x.etapa_cod]))
  return Object.fromEntries(
    (p.data ?? []).map((x) => [porEtapa[x.etapa_id], { id: uuid(x.id), versao: x.atualizado_em }]),
  )
}
const versaoDe = async (parteId) =>
  (await coordenacao.from('job_etapa_partes').select('atualizado_em').eq('id', parteId)).data?.[0]?.atualizado_em
const prazoDe = async (parteId) =>
  (await coordenacao.from('job_etapa_partes').select('prazo').eq('id', parteId)).data?.[0]?.prazo

/** Chamada da janela: só o prazo de uma parte muda (executor continua vazio). */
const salvarPrazo = (cliente, parte, versao, prazo) =>
  cliente.rpc('salvar_alocacao', {
    p_job_id: jobId,
    p_etapas: [],
    p_partes: [{ id: parte.id, atualizado_em: versao, executor_id: null, prazo, prazo_hora: null }],
  })

/** T-71: "Dividir" e salvar (um documento por parte; a parte lida fica com o 1º), com a versão lida da parte. */
const salvarDivisao = (cliente, etapaId, parte, versao, executorId) =>
  cliente.rpc('salvar_alocacao', {
    p_job_id: jobId,
    p_divisoes: {
      parciais: [],
      etapas: [
        {
          etapa_id: etapaId,
          lidas: [{ id: parte.id, atualizado_em: versao }],
          partes: arquivos.map((arquivo, k) => ({
            id: k === 0 ? parte.id : null,
            executor_id: executorId,
            prazo: null,
            prazo_hora: null,
            palavras: null,
            arquivo_ids: [arquivo],
            parcial_id: null,
            parcial_chave: null,
          })),
        },
      ],
    },
  })
const etapaDe = async (parteId) =>
  (await coordenacao.from('job_etapa_partes').select('etapa_id').eq('id', parteId)).data?.[0]?.etapa_id
const partesDaEtapa = async (etapaId) =>
  (await coordenacao.from('job_etapa_partes').select('id').eq('etapa_id', etapaId)).data?.length ?? -1

const resumo = {}
try {
  const pessoa = await coordenacao.from('pessoas').select('id').eq('tipo', 'INT').eq('ativo', true).limit(1)
  const consultorId = pessoa.data?.[0]?.id
  if (!consultorId) throw new Error('nenhuma pessoa interna ativa para consultor')
  const eu = await executor.rpc('minhas_tarefas', {})
  const executorId = eu.data?.pessoa_id
  if (!executorId) throw new Error(`o executor de teste não leu a própria fila: ${eu.error?.message}`)
  jobId = await novoJob(consultorId)
  // A parte TRD vai para o executor de teste pela sessão do dono (ele não tem capacidade cadastrada).
  sqlDono(
    `update public.job_etapa_partes p set executor_id = '${uuid(executorId)}' from public.job_etapas e ` +
      `where e.id = p.etapa_id and e.job_id = '${jobId}' and e.etapa_cod = 'TRD';`,
  )
  const partes = await partesDoJob(jobId)
  if (!partes.TRD || !partes.REV || !partes.FIN) throw new Error('etapas do job não encontradas')
  const versaoFinLida = partes.FIN.versao // a "outra aba" leu a FIN no começo e não recarrega

  // A1. Trava do job segura por outra sessão (dono, ~4 s): a coordenação espera e grava depois (sem 55P03)
  const marca = `t70a1_${sufixo}`
  const dono = spawn(
    comandoDono(
      `begin;\nselect id from public.jobs where id = '${jobId}' for update;\nselect pg_sleep(4), '${marca}';\nrollback;\n`,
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
    travado = /"n":\s*[1-9]/.test(r)
    if (!travado) await espera(300)
  }
  const inicio = Date.now()
  const a1 = await salvarPrazo(coordenacao, partes.REV, await versaoDe(partes.REV.id), '2026-12-10')
  const segA1 = (Date.now() - inicio) / 1000
  confere(!a1.error, `A1 a gravação depois da trava falhou: ${a1.error?.code} ${a1.error?.message}`)
  await fimDono
  confere((await prazoDe(partes.REV.id)) === '2026-12-10', 'A1 o prazo da REV não ficou gravado')
  resumo.A1 = travado
    ? `esperou ${segA1.toFixed(1)} s e gravou`
    : `trava não vista a tempo; gravou em ${segA1.toFixed(1)} s`

  // A2. Duas abas gravam o prazo da MESMA parte com a mesma versão: uma grava, a outra recebe PT409
  const vRev = await versaoDe(partes.REV.id)
  const a2 = await Promise.all([
    salvarPrazo(coordenacao, partes.REV, vRev, '2026-12-11'),
    salvarPrazo(coordenacao2, partes.REV, vRev, '2026-12-12'),
  ])
  const ok2 = a2.filter((r) => !r.error)
  const perdeu = a2.find((r) => r.error)?.error
  confere(
    ok2.length === 1 && perdeu?.code === 'PT409' && perdeu.message === CONFLITO,
    `A2 esperava uma gravação e um PT409: ${msgs(a2)}`,
  )
  const venceu = a2[0].error ? '2026-12-12' : '2026-12-11'
  confere((await prazoDe(partes.REV.id)) === venceu, 'A2 o prazo gravado não é o de quem venceu')
  resumo.A2 = `1 gravou, 1 ${perdeu?.code}`

  // A3. A aba que perdeu grava OUTRA parte (FIN) com a versão que leu no começo: passa (versão por linha)
  const a3 = await salvarPrazo(coordenacao2, partes.FIN, versaoFinLida, '2026-12-13')
  confere(!a3.error, `A3 a outra parte com a versão dela foi recusada: ${a3.error?.code} ${a3.error?.message}`)
  resumo.A3 = a3.error ? 'recusou' : 'gravou'

  // A4. Executor inicia a própria parte (TRD) enquanto a coordenação salva outra parte (REV): as duas gravam
  const vRev4 = await versaoDe(partes.REV.id)
  const vTrd4 = await versaoDe(partes.TRD.id)
  const a4 = await Promise.all([
    executor.rpc('iniciar_parte', { p_parte_id: partes.TRD.id, p_atualizado_em: vTrd4 }),
    salvarPrazo(coordenacao, partes.REV, vRev4, '2026-12-14'),
  ])
  confere(
    a4.every((r) => !r.error),
    `A4 iniciar × salvar alocação: ${msgs(a4)}`,
  )
  const iniciou = contar(
    `select count(*) from public.trabalho_eventos where parte_id = '${partes.TRD.id}' and tipo = 'iniciar'`,
  )
  confere(iniciou === 1, `A4 eventos "iniciar": ${iniciou}, esperava 1`)
  confere((await prazoDe(partes.REV.id)) === '2026-12-14', 'A4 o prazo da REV não ficou gravado')
  resumo.A4 = `${a4.filter((r) => !r.error).length} de 2 gravaram`

  // A5 (T-71): o executor inicia a REV dele enquanto a coordenação divide a mesma REV. Um dos dois é recusado com
  // PT409 e nunca os dois gravam: ou a REV segue inteira e iniciada, ou fica dividida e sem início.
  sqlDono(`update public.job_etapa_partes set executor_id = '${uuid(executorId)}' where id = '${uuid(partes.REV.id)}';`)
  const etapaRev = uuid(await etapaDe(partes.REV.id))
  const vRev5 = await versaoDe(partes.REV.id)
  const a5 = await Promise.all([
    executor.rpc('iniciar_parte', { p_parte_id: partes.REV.id, p_atualizado_em: vRev5 }),
    salvarDivisao(coordenacao, etapaRev, partes.REV, vRev5, executorId),
  ])
  const perdeu5 = a5.find((r) => r.error)?.error
  confere(
    a5.filter((r) => !r.error).length === 1 && perdeu5?.code === 'PT409',
    `A5 esperava uma gravação e um PT409: ${msgs(a5)}`,
  )
  const qtd5 = await partesDaEtapa(etapaRev)
  const inicios5 = contar(
    `select count(*) from public.trabalho_eventos where parte_id = '${partes.REV.id}' and tipo = 'iniciar'`,
  )
  confere(
    a5[0].error ? qtd5 === 2 && inicios5 === 0 : qtd5 === 1 && inicios5 === 1,
    `A5 estado misturado: ${qtd5} parte(s), ${inicios5} início(s)`,
  )
  resumo.A5 = `${a5[0].error ? 'a divisão' : 'o início'} gravou, o outro ${perdeu5?.code}`

  // A6 (T-71): duas abas dividem a mesma FIN com a mesma leitura: uma grava, a outra recebe PT409.
  const etapaFin = uuid(await etapaDe(partes.FIN.id))
  const vFin6 = await versaoDe(partes.FIN.id)
  const a6 = await Promise.all([
    salvarDivisao(coordenacao, etapaFin, partes.FIN, vFin6, null),
    salvarDivisao(coordenacao2, etapaFin, partes.FIN, vFin6, null),
  ])
  const perdeu6 = a6.find((r) => r.error)?.error
  confere(
    a6.filter((r) => !r.error).length === 1 && perdeu6?.code === 'PT409' && perdeu6.message === CONFLITO,
    `A6 esperava uma gravação e um PT409: ${msgs(a6)}`,
  )
  const qtd6 = await partesDaEtapa(etapaFin)
  confere(qtd6 === 2, `A6 a FIN ficou com ${qtd6} parte(s), esperava 2`)
  resumo.A6 = `1 dividiu, 1 ${perdeu6?.code}`
} catch (e) {
  falhas.push(`erro inesperado: ${e.message}`)
} finally {
  // Limpeza: a parte do executor de teste passa para a coordenação de teste, o job é cancelado e o cliente
  // desativado (nunca apaga).
  try {
    if (jobId) {
      sqlDono(
        `begin;\n` +
          // T-176: o gatilho que recusa a troca de executor de parte começada fica desligado só aqui, dentro desta
          // transação (o desligamento trava a tabela até o commit, ninguém escreve nela no meio).
          `alter table public.job_etapa_partes disable trigger job_etapa_partes_executor_travado;\n` +
          `update public.job_etapa_partes p set executor_id = (select id from public.pessoas where usuario = 'rls.coordenacao') ` +
          `from public.job_etapas e where e.id = p.etapa_id and e.job_id = '${uuid(jobId)}' ` +
          `and p.executor_id = (select id from public.pessoas where usuario = 'rls.executor');\n` +
          `alter table public.job_etapa_partes enable trigger job_etapa_partes_executor_travado;\n` +
          `update public.jobs set cancelado_em = now(), motivo_cancelamento = '[TESTE] limpeza' ` +
          `where id = '${uuid(jobId)}' and cancelado_em is null;\n` +
          `commit;\n`,
      )
    }
    if (clienteId) await comercial.from('clientes').update({ ativo: false }).eq('id', clienteId)
    const restantes = contar(
      `select count(*) from public.job_etapa_partes p join public.pessoas x on x.id = p.executor_id ` +
        `where x.usuario = 'rls.executor'`,
    )
    if (restantes !== 0) falhas.push(`limpeza: o executor de teste ainda tem ${restantes} parte(s)`)
  } catch (e) {
    falhas.push(`limpeza: ${e.message}`)
  }
  rmSync(pastaTemp, { recursive: true, force: true })
}

if (falhas.length) {
  console.error(`teste:concorrencia-alocacao falhou:\n- ${falhas.join('\n- ')}`)
  process.exit(1)
}
console.log(
  `teste:concorrencia-alocacao ok (banco descartável; job cancelado "[TESTE] limpeza", cliente desativado): ${Object.entries(
    resumo,
  )
    .map(([k, v]) => `${k} ${v}`)
    .join('; ')}`,
)
