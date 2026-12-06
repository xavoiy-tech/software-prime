import { readFileSync } from 'node:fs'

const msg = readFileSync(process.argv[2], 'utf8').trim()
const ok = /^(T-\d{2,}: \S|painel: \S|Merge |Revert )/.test(msg)
if (!ok) {
  console.error(
    'commit recusado: a mensagem precisa começar com o ID da tarefa, ex.: "T-12: adiciona cálculo de prazo".\n' +
      'Sem tarefa? Crie uma: npm run tarefa -- nova "Título". Atualização só do painel: "painel: ...".',
  )
  process.exit(1)
}
