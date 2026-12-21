// Roda o teste de comportamento do banco (T-52) contra o BANCO DESCARTÁVEL do CI (T-187): npm run teste:banco
// O SQL roda numa transação que termina em ROLLBACK (nada fica gravado). O alvo é o banco local do `supabase start`
// pelo psql (banco-local.mjs; o `supabase db query` local não aceita vários comandos num arquivo). Antes de rodar, a
// mesma trava dos dados de teste confere o .env.homologacao temporário do CI e o CI=true: na máquina do desenvolvedor
// (sem Docker) e contra a homologação ou a produção, recusa.
// Só mostra falhas: em sucesso, uma linha.

import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { estaNoCi } from '../ci/no-ci.mjs'
import { lerAmbiente } from '../dados-teste/ambiente.mjs'
import { validarAlvo } from '../dados-teste/trava.mjs'
import { ensaiosDaLimpeza } from '../limpeza-homologacao/ensaio.mjs'
import { lerResultado, opcoesDaCli, sqlConferencia } from '../limpeza-homologacao/plano.mjs'
import { comandoPsql, linhasDaSaida, primeiroErro } from './banco-local.mjs'

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const ARQUIVOS = [
  'scripts/testes-banco/orcamento-funcoes.sql',
  'scripts/testes-banco/jobs.sql',
  'scripts/testes-banco/avisos.sql',
  'scripts/testes-banco/aprovacao.sql',
  'scripts/testes-banco/trabalho.sql',
  'scripts/testes-banco/documentos.sql',
  'scripts/testes-banco/documento-final.sql',
  'scripts/testes-banco/alocacao.sql',
  'scripts/testes-banco/standby.sql',
  'scripts/testes-banco/prazos.sql',
  'scripts/testes-banco/conclusoes.sql',
  'scripts/testes-banco/tj.sql',
  'scripts/testes-banco/financeiro.sql',
  'scripts/testes-banco/correcoes.sql',
  'scripts/testes-banco/disponiveis.sql',
  'scripts/testes-banco/liberacao.sql',
  'scripts/testes-banco/cancelamento.sql',
  'scripts/testes-banco/custos.sql',
  'scripts/testes-banco/faturamento.sql',
  'scripts/testes-banco/recebimentos.sql',
  'scripts/testes-banco/pagamentos-fornecedores.sql',
  'scripts/testes-banco/erros.sql',
  'scripts/testes-banco/exportacoes.sql',
  'scripts/testes-banco/fila-ci.sql',
  'scripts/testes-banco/precos-padrao.sql',
  'scripts/testes-banco/somente-reais.sql',
  'scripts/testes-banco/cobranca.sql',
  'scripts/testes-banco/consultores-pix.sql',
  'scripts/testes-banco/financeiro-do-job.sql',
  'scripts/testes-banco/imposto-padrao.sql',
  'scripts/testes-banco/baixa-sem-nota.sql',
  'scripts/testes-banco/sem_cobranca.sql',
  'scripts/testes-banco/orcamento-parcelas.sql',
  'scripts/testes-banco/partes-dos-custos.sql',
  'scripts/testes-banco/job-do-executor.sql',
  'scripts/testes-banco/mudanca-do-job.sql',
  'scripts/testes-banco/executor-travado.sql',
  'scripts/testes-banco/pessoas-leitura.sql',
  'scripts/testes-banco/aprovacao-do-pagamento.sql',
  'scripts/testes-banco/desfazer-conclusao.sql',
  'scripts/testes-banco/senha-trocada.sql',
  'scripts/testes-banco/admin-e-email.sql',
  'scripts/testes-banco/cliente-sem-tipo.sql',
]

/** O arquivo precisa abrir uma transação e terminar em rollback, sem commit: senão o teste gravaria dados. */
export function desfazTudo(sql) {
  const limpo = sql.replace(/--[^\n]*/g, '')
  return /^\s*begin\s*;/i.test(limpo) && /rollback\s*;\s*$/i.test(limpo) && !/\bcommit\b/i.test(limpo)
}

function rodar(arquivo) {
  const sql = readFileSync(join(RAIZ, arquivo), 'utf8')
  if (!desfazTudo(sql)) return `${arquivo}: o arquivo não termina em rollback (recusado, nada foi executado).`
  // Comando fixo (o único dado variável é o nome do arquivo, uma constante deste script).
  const r = spawnSync(comandoPsql(arquivo), {
    cwd: RAIZ,
    encoding: 'utf8',
    shell: true,
  })
  const saida = `${r.stdout ?? ''}${r.stderr ?? ''}`
  if (r.status === 0 && linhasDaSaida(r.stdout).includes('tudo certo')) return null
  const falhou = /FALHOU:[^\n"\\]*/.exec(saida)
  return `${arquivo}: ${falhou ? falhou[0].trim() : saida.trim().slice(-600) || 'sem resposta'}`
}

/**
 * Ensaio do limpador da homologação (T-187, parte B; sai junto com ele na parte D): o SQL é gerado, gravado num
 * arquivo temporário e rodado como os demais. `espera` = 'tudo certo' ou a recusa (PARADA) que o SQL precisa dar.
 */
export function rodarEnsaio({ nome, sql, espera }) {
  const rotulo = `limpador da homologação (${nome})`
  if (!desfazTudo(sql)) return `${rotulo}: o ensaio não termina em rollback (recusado, nada foi executado).`
  const pasta = mkdtempSync(join(tmpdir(), 'ensaio-limpeza-'))
  const arquivo = join(pasta, 'ensaio.sql')
  try {
    writeFileSync(arquivo, sql)
    const r = spawnSync(comandoPsql(arquivo), { cwd: RAIZ, encoding: 'utf8', shell: true })
    const saida = `${r.stdout ?? ''}${r.stderr ?? ''}`
    if (espera === 'tudo certo') {
      if (r.status === 0 && linhasDaSaida(r.stdout).includes('tudo certo')) return null
      const falhou = /FALHOU:[^\n"\\]*/.exec(saida)
      return `${rotulo}: ${falhou ? falhou[0].trim() : (primeiroErro(saida) ?? 'sem resposta')}`
    }
    if (r.status !== 0 && espera.test(saida)) return null
    return `${rotulo}: esperava a recusa ${espera}; veio ${primeiroErro(saida) ?? 'sucesso'}`
  } finally {
    rmSync(pasta, { recursive: true, force: true })
  }
}

/**
 * As opções que o limpador passa ao `supabase db query` (opcoesDaCli) aceitas pela CLI instalada: roda a conferência
 * (uma instrução, só leitura) no banco descartável com cada conjunto de opções e lê a resposta como o limpador lê.
 * O alvo remoto da homologação nunca é usado aqui.
 */
export function rodarEnsaioDaCli(dominio) {
  const pasta = mkdtempSync(join(tmpdir(), 'ensaio-cli-'))
  const arquivo = join(pasta, 'conferencia.sql')
  try {
    writeFileSync(arquivo, sqlConferencia({ dominio }))
    for (const leitura of [true, false]) {
      const opcoes = opcoesDaCli({ leitura })
      const r = spawnSync(`npx supabase db query ${opcoes} -f "${arquivo}"`, {
        cwd: RAIZ,
        encoding: 'utf8',
        shell: true,
      })
      const c = r.status === 0 ? lerResultado(r.stdout) : null
      if (!c?.tabelas || c.tem_login_prova !== true) {
        const saida = `${r.stdout ?? ''}${r.stderr ?? ''}`
        return `limpador da homologação (CLI com ${opcoes}): ${primeiroErro(saida) ?? (saida.trim().slice(-300) || 'sem resposta')}`
      }
    }
    return null
  } finally {
    rmSync(pasta, { recursive: true, force: true })
  }
}

/**
 * Trava antes de rodar (T-187): só o banco descartável do CI. Devolve o motivo da recusa ou null.
 * @param {{ valores?: Record<string, string>, erro?: string }} ambiente o resultado de lerAmbiente()
 */
export function recusaDoAlvo(ambiente, ci) {
  if (ambiente.erro) return ambiente.erro
  const alvo = validarAlvo(ambiente.valores, { servico: false, destino: 'descartavel', ci })
  return alvo.ok ? null : `RECUSADO: ${alvo.motivo} Nada foi executado.`
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const ambiente = lerAmbiente()
  const recusa = recusaDoAlvo(ambiente, estaNoCi())
  if (recusa) {
    console.error(recusa)
    process.exit(1)
  }
  const dominio = ambiente.valores.VITE_LOGIN_DOMAIN ?? 'usuarios.prime.interno'
  const problemas = [
    ...ARQUIVOS.map(rodar),
    ...ensaiosDaLimpeza({ dominio }).map(rodarEnsaio),
    rodarEnsaioDaCli(dominio),
  ].filter(Boolean)
  if (problemas.length) {
    console.error(`teste:banco falhou:\n${problemas.join('\n')}`)
    process.exit(1)
  }
  console.log('teste:banco ok (banco descartável do CI, tudo desfeito no fim)')
}
