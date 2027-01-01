// Teste de concorrência do trabalho da parte (T-78, plano §8) contra o BANCO DESCARTÁVEL do CI (T-187): npm run teste:concorrencia-trabalho
// Sessões de verdade (logins de teste rls.*; rode antes `npm run rls:preparar` se faltarem). GRAVA no banco descartável:
// gasta números de orçamento e de job, cria um cliente "T78 ...", eventos de trabalho, avisos "concluído" para a
// coordenação de teste e um aviso "disponível" para o executor de teste (K6, T-80). Os jobs ficam com etapa concluída (não dá para desfazer a aprovação): no fim as partes passam
// para rls.coordenacao (rls.executor não pode ficar com parte: scripts/rls/casos/tabelas.mjs), os jobs são CANCELADOS
// com o motivo "[TESTE] limpeza" e o cliente é DESATIVADO (nunca apaga). Fora do CI de PR; é passo obrigatório de
// quem mexer nas funções do trabalho (docs/13 §3). O executor das partes e a trava do job (K4) usam uma sessão do
// dono (`psql`, comando fixo contra o banco local).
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
const sessoes = await Promise.all(['comercial', 'coordenacao', 'executor'].map((p) => fabrica.entrar(p)))
if (sessoes.some((s) => s.erro)) {
  console.error('Os logins de teste não entraram. Rode "npm run rls:preparar".')
  process.exit(1)
}
const [comercial, coordenacao, executor] = sessoes.map((s) => s.cliente)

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

const sufixo = Date.now()
const nomeCliente = `T78 Concorrencia ${sufixo}`
let clienteId = null
let tradutorId = null // tradutor externo do K7
const jobs = [] // ids dos jobs criados (para o cancelamento no fim)

/** Comando fixo contra o banco local; o SQL vai num arquivo temporário (só ids gerados aqui e conferidos). */
const pastaTemp = mkdtempSync(join(tmpdir(), 't78-'))
let nArquivos = 0
function comandoDono(sql, leitura) {
  const arquivo = join(pastaTemp, `q${++nArquivos}.sql`)
  writeFileSync(arquivo, sql)
  // Banco local do CI pelo psql (T-187; banco-local.mjs).
  return comandoPsql(arquivo, { leitura })
}
const sqlDono = (sql, { leitura = false } = {}) => {
  const r = spawnSync(comandoDono(sql, leitura), { encoding: 'utf8', shell: true })
  if (r.status !== 0) throw new Error(`sessão do dono: ${`${r.stdout}${r.stderr}`.trim().slice(-300)}`)
  return `${r.stdout}`
}
const contar = (sql) => ultimoNumero(sqlDono(`select (${sql})::int as n`, { leitura: true }))

/** Orçamento simples aprovado pela coordenação: um job com uma etapa TRD de uma parte, dada ao executor de teste. */
async function novoJob(consultorId, executorId) {
  const r = await comercial.rpc('reservar_numero_orcamento', {
    p_dados: clienteId
      ? { cliente_id: clienteId, consultor_id: consultorId }
      : { cliente_nome: nomeCliente, cliente_tipo: 'pj', consultor_id: consultorId },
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
    p_etapas: [{ item_id: itemId, destino_id: destinoId, cadeia: 1, ordem: 1, etapa_cod: 'TRD' }],
    p_prazo: { prazo: '2026-12-21', prazo_hora: null, prazo_cliente: null },
    p_valor: 10,
    p_atualizado_em_esperado: null,
  })
  if (a.error) throw new Error(`aprovar: ${a.error.message}`)
  const jobId = uuid(a.data.job_id)
  jobs.push(jobId)
  // A aprovação não aloca (só fornecedor da cotação): o executor de teste entra pela sessão do dono.
  sqlDono(
    `update public.job_etapa_partes p set executor_id = '${uuid(executorId)}' from public.job_etapas e ` +
      `where e.id = p.etapa_id and e.job_id = '${jobId}';`,
  )
  const e = await coordenacao.from('job_etapas').select('id').eq('job_id', jobId)
  const p = await coordenacao
    .from('job_etapa_partes')
    .select('id, atualizado_em')
    .eq('etapa_id', e.data?.[0]?.id ?? '')
  if (!p.data?.[0]) throw new Error('parte do job não encontrada')
  return { jobId, parteId: uuid(p.data[0].id), versao: p.data[0].atualizado_em }
}

const versaoDe = async (parteId) =>
  (await coordenacao.from('job_etapa_partes').select('atualizado_em').eq('id', parteId)).data?.[0]?.atualizado_em
const eventos = (parteId, tipo) =>
  contar(`select count(*) from public.trabalho_eventos where parte_id = '${parteId}' and tipo = '${tipo}'`)

const resumo = {}
try {
  const pessoa = await coordenacao.from('pessoas').select('id').eq('tipo', 'INT').eq('ativo', true).limit(1)
  const consultorId = pessoa.data?.[0]?.id
  if (!consultorId) throw new Error('nenhuma pessoa interna ativa para consultor')
  const eu = await executor.rpc('minhas_tarefas', {})
  const executorId = eu.data?.pessoa_id
  if (!executorId) throw new Error(`o executor de teste não leu a própria fila: ${eu.error?.message}`)
  const a = await novoJob(consultorId, executorId)
  const b = await novoJob(consultorId, executorId)

  // K1. Duplo clique em Iniciar (mesma versão): os dois respondem ok (o segundo é idempotente, D7); 1 evento
  const k1 = await Promise.all(
    [1, 2].map(() => executor.rpc('iniciar_parte', { p_parte_id: a.parteId, p_atualizado_em: a.versao })),
  )
  confere(
    k1.every((r) => !r.error),
    `K1 iniciar duplo: ${msgs(k1)}`,
  )
  const n1 = eventos(a.parteId, 'iniciar')
  confere(n1 === 1, `K1 eventos "iniciar": ${n1}, esperava 1`)
  resumo.K1 = `${n1} evento`

  // K4. Trava do job A segura por uma sessão do dono: ação no job B não espera; ação no job A recebe 55P03 (~5 s)
  const marca = `t78k4_${sufixo}`
  const dono = spawn(
    comandoDono(
      `begin;\nselect id from public.jobs where id = '${a.jobId}' for update;\nselect pg_sleep(20), '${marca}';\nrollback;\n`,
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
    travado = ultimoNumero(r) > 0
    if (!travado) await espera(1000)
  }
  confere(travado, 'K4 a sessão do dono não segurou a trava a tempo')
  if (travado) {
    let inicio = Date.now()
    const outro = await executor.rpc('iniciar_parte', { p_parte_id: b.parteId, p_atualizado_em: b.versao })
    const segOutro = (Date.now() - inicio) / 1000
    confere(!outro.error, `K4 iniciar no outro job: ${outro.error?.message}`)
    confere(segOutro < 4, `K4 o outro job esperou ${segOutro.toFixed(1)} s pela trava do job A`)
    inicio = Date.now()
    const mesmo = await coordenacao.rpc('priorizar_parte', { p_parte_id: a.parteId })
    const segMesmo = Math.round((Date.now() - inicio) / 1000)
    confere(
      mesmo.error?.code === '55P03' &&
        mesmo.error.message === 'O job está sendo gravado por outra pessoa. Tente de novo.',
      `K4 esperava 55P03 com a mensagem do job (${mesmo.error?.code}: ${mesmo.error?.message})`,
    )
    resumo.K4 = `outro job em ${segOutro.toFixed(1)} s, mesmo job 55P03 depois de ~${segMesmo} s`
  }
  await fimDono
  confere(eventos(a.parteId, 'pausar') === 0, 'K4 gravou algo no job travado')

  // K2. Coordenação pausa × executor conclui a mesma parte com a mesma versão: serializados, um vence
  const vA = await versaoDe(a.parteId)
  const [pausa, conclusao] = await Promise.all([
    coordenacao.rpc('pausar_parte', { p_parte_id: a.parteId, p_atualizado_em: vA }),
    executor.rpc('concluir_parte', { p_parte_id: a.parteId, p_atualizado_em: vA }),
  ])
  const perdedor = pausa.error ?? conclusao.error
  confere(
    [pausa, conclusao].filter((r) => !r.error).length === 1 &&
      (perdedor?.code === 'PT409' ||
        ['Esta parte já foi concluída.', 'Retome a parte antes de concluir.'].includes(perdedor?.message)),
    `K2 esperava um sucesso e uma recusa de versão ou de estado: ${msgs([pausa, conclusao])}`,
  )
  const n2 = eventos(a.parteId, 'pausar') + eventos(a.parteId, 'concluir')
  confere(n2 === 1, `K2 eventos "pausar" + "concluir": ${n2}, esperava 1`)
  resumo.K2 = `${pausa.error ? 'concluir' : 'pausar'} venceu (${perdedor?.code === 'PT409' ? 'PT409' : perdedor?.message})`

  // K3. Duplo clique em Concluir (mesma versão): os dois ok; 1 evento e o aviso "concluído" uma vez por pessoa
  const vB = await versaoDe(b.parteId)
  const k3 = await Promise.all(
    [1, 2].map(() => executor.rpc('concluir_parte', { p_parte_id: b.parteId, p_atualizado_em: vB })),
  )
  confere(
    k3.every((r) => !r.error),
    `K3 concluir duplo: ${msgs(k3)}`,
  )
  const n3 = eventos(b.parteId, 'concluir')
  confere(n3 === 1, `K3 eventos "concluir": ${n3}, esperava 1`)
  const avisos = contar(`select count(*) from public.avisos where tipo = 'concluido' and parte_id = '${b.parteId}'`)
  const pessoas = contar(
    `select count(distinct pessoa_id) from public.avisos where tipo = 'concluido' and parte_id = '${b.parteId}'`,
  )
  confere(avisos > 0 && avisos === pessoas, `K3 avisos "concluído": ${avisos} para ${pessoas} pessoa(s)`)
  resumo.K3 = `${n3} evento, ${avisos} aviso(s) para ${pessoas} pessoa(s)`

  // K5 (T-73). Executor conclui × coordenação marca stand by: os dois travam o job. Ou a conclusão vem antes (e o job
  // pronto fica parado) ou o stand by vem antes (e a conclusão é recusada sem gravar nada). Nunca as duas misturadas.
  const c = await novoJob(consultorId, executorId)
  const inicioC = await executor.rpc('iniciar_parte', { p_parte_id: c.parteId, p_atualizado_em: c.versao })
  confere(!inicioC.error, `K5 iniciar: ${inicioC.error?.message}`)
  const vC = await versaoDe(c.parteId)
  const [parada, fim] = await Promise.all([
    coordenacao.rpc('entrar_standby', { p_job_id: c.jobId, p_motivo: '[TESTE] concorrência' }),
    executor.rpc('concluir_parte', { p_parte_id: c.parteId, p_atualizado_em: vC }),
  ])
  confere(!parada.error, `K5 entrar_standby: ${parada.error?.message}`)
  confere(
    !fim.error || fim.error.message === 'Job em stand by: não dá para concluir.',
    `K5 concluir: ${fim.error?.message}`,
  )
  const n5 = eventos(c.parteId, 'concluir')
  const concluidas = contar(
    `select count(*) from public.job_etapa_partes where id = '${c.parteId}' and concluida_em is not null`,
  )
  const esperado = fim.error ? 0 : 1
  confere(n5 === esperado && concluidas === esperado, `K5 misturado: ${n5} evento(s), ${concluidas} concluída(s)`)
  resumo.K5 = fim.error ? 'stand by venceu (conclusão recusada)' : 'conclusão veio antes do stand by'

  // K6 (T-80). Duas chamadas de registrar_disponiveis ao mesmo tempo para o mesmo serviço: a trava do job as põe em
  // fila e o executor recebe um aviso só.
  const d = await novoJob(consultorId, executorId)
  const k6 = await Promise.all(
    [1, 2].map(() =>
      coordenacao.rpc('registrar_disponiveis', {
        p_job_id: d.jobId,
        p_itens: [{ parte_id: d.parteId, documento: null }],
      }),
    ),
  )
  confere(
    k6.every((r) => !r.error) && k6.reduce((n, r) => n + r.data, 0) === 1,
    `K6 avisar ao mesmo tempo: ${msgs(k6)} ${JSON.stringify(k6.map((r) => r.data))}`,
  )
  const n6 = contar(`select count(*) from public.avisos where tipo = 'disp' and job_id = '${d.jobId}'`)
  confere(n6 === 1, `K6 avisos "disponível": ${n6}, esperava 1`)
  resumo.K6 = `${n6} aviso`

  // K7 (T-198). Duas pessoas registram a mesma parte adiantada ao mesmo tempo: a trava do job as põe em fila, a segunda
  // encontra outro valor adiantado e é recusada. Nunca sai dinheiro em dobro.
  tradutorId = randomUUID()
  sqlDono(
    `begin;\ninsert into public.pessoas (id, nome, tipo, funcao) values ('${tradutorId}', 'T198 Tradutor ${sufixo}', 'EXT', 'Tradutor externo');\n` +
      `insert into public.externos (pessoa_id, categorias, pagamento_modo, pagamento_dias) ` +
      `values ('${tradutorId}', array['simples']::public.categoria_externo[], 'antecipado', null);\ncommit;\n`,
  )
  const e = await novoJob(consultorId, tradutorId)
  const custo = await coordenacao.rpc('informar_custo', { p_parte_id: e.parteId, p_valor: 1000, p_moeda: 'BRL' })
  confere(!custo.error, `K7 informar o custo: ${custo.error?.message}`)
  const lida = await coordenacao.rpc('partes_externas_dos_jobs', { p_job_ids: [e.jobId] })
  const hoje = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date())
  const k7 = await Promise.all(
    [1, 2].map(() =>
      coordenacao.rpc('registrar_adiantamento_fornecedor', {
        p_parte_id: e.parteId,
        p_data: hoje,
        p_valor: 400,
        p_ja_adiantado: 0,
        p_versao: lida.data?.[0]?.versao ?? '',
      }),
    ),
  )
  const recusada = k7.find((r) => r.error)?.error
  confere(
    k7.filter((r) => !r.error).length === 1 && /alterado por outra pessoa/.test(recusada?.message ?? ''),
    `K7 esperava um sucesso e uma recusa: ${msgs(k7)}`,
  )
  const n7 = contar(`select count(*) from public.pagamentos_fornecedores where fornecedor_id = '${tradutorId}'`)
  confere(n7 === 1, `K7 pagamentos ao tradutor: ${n7}, esperava 1`)
  resumo.K7 = `${n7} adiantamento`
} catch (e) {
  falhas.push(`erro inesperado: ${e.message}`)
} finally {
  // Limpeza: passa as partes do executor de teste para a coordenação de teste (o teste de permissões parte do
  // princípio de que rls.executor não tem parte nenhuma, nem de job cancelado: scripts/rls/casos/tabelas.mjs),
  // cancela os jobs (etapa concluída não volta para orçamento) e desativa o cliente (nunca apaga).
  try {
    if (jobs.length) {
      const ids = jobs.map((j) => `'${uuid(j)}'`).join(', ')
      sqlDono(
        `begin;\n` +
          // T-176: o gatilho que recusa a troca de executor de parte começada fica desligado só aqui, dentro desta
          // transação (o desligamento trava a tabela até o commit, ninguém escreve nela no meio).
          `alter table public.job_etapa_partes disable trigger job_etapa_partes_executor_travado;\n` +
          `update public.job_etapa_partes p set executor_id = (select id from public.pessoas where usuario = 'rls.coordenacao') ` +
          `from public.job_etapas e where e.id = p.etapa_id and e.job_id in (${ids}) ` +
          `and p.executor_id = (select id from public.pessoas where usuario = 'rls.executor');\n` +
          `alter table public.job_etapa_partes enable trigger job_etapa_partes_executor_travado;\n` +
          // stand by aberto pelo K5: encerra sem dias parados (nunca apaga)
          `update public.standby_periodos set fim = greatest(inicio, (now() at time zone 'America/Sao_Paulo')::date), ` +
          `dias_uteis_parados = 0 where job_id in (${ids}) and fim is null;\n` +
          `update public.jobs set cancelado_em = now(), motivo_cancelamento = '[TESTE] limpeza' ` +
          `where id in (${ids}) and cancelado_em is null;\n` +
          `commit;\n`,
      )
    }
    if (tradutorId) {
      sqlDono(
        `begin;\nupdate public.pagamentos_fornecedores set estornado_em = now(), motivo_estorno = '[TESTE] limpeza', ` +
          `estornado_por = (select id from public.pessoas where usuario = 'rls.coordenacao') ` +
          `where fornecedor_id = '${uuid(tradutorId)}' and estornado_em is null;\n` +
          `update public.pessoas set ativo = false where id = '${uuid(tradutorId)}';\ncommit;\n`,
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
  console.error(`teste:concorrencia-trabalho falhou:\n- ${falhas.join('\n- ')}`)
  process.exit(1)
}
console.log(
  `teste:concorrencia-trabalho ok (banco descartável; jobs cancelados "[TESTE] limpeza", cliente desativado): ${Object.entries(
    resumo,
  )
    .map(([k, v]) => `${k} ${v}`)
    .join('; ')}`,
)
