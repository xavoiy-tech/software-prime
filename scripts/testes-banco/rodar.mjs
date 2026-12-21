// Roda o teste de comportamento do banco (T-52) contra a HOMOLOGAÇÃO: npm run teste:banco
// O SQL roda numa transação que termina em ROLLBACK (nada fica gravado). O alvo é fixo (a homologação) e o
// comando só confirma por conta própria porque o SQL é desfeito no fim; produção nunca.
// Só mostra falhas: em sucesso, uma linha.

import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { REF_HOMOLOGACAO } from '../dados-teste/trava.mjs'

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
  const r = spawnSync(`npx supabase db query --remote=${REF_HOMOLOGACAO} --yes -f ${arquivo}`, {
    cwd: RAIZ,
    encoding: 'utf8',
    shell: true,
  })
  const saida = `${r.stdout ?? ''}${r.stderr ?? ''}`
  if (r.status === 0 && /"resultado":\s*"tudo certo"/.test(saida)) return null
  const falhou = /FALHOU:[^"\\]*/.exec(saida)
  return `${arquivo}: ${falhou ? falhou[0].trim() : saida.trim().slice(-600) || 'sem resposta'}`
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const problemas = ARQUIVOS.map(rodar).filter(Boolean)
  if (problemas.length) {
    console.error(`teste:banco falhou:\n${problemas.join('\n')}`)
    process.exit(1)
  }
  console.log('teste:banco ok (homologação, tudo desfeito no fim)')
}
