// Painel de tarefas (gestao/PAINEL.md). Única forma de criar/alterar tarefas: este script.
// Uso: npm run tarefa -- <comando> [...]
//   nova "<título>" [--tipo feat|fix|infra|doc|decisao|pesquisa] [--fase N] [--faixa facil|media|dificil|muito-complexa] [--status S] [--spec]
//   status T-07 <status> [--pr 12] [--nota "texto"]
//   editar T-07 [--titulo "..."] [--tipo ...] [--fase N] [--faixa ...] [--pr N]
//   lista [--todas] [--status S] [--fase N]
//   ver T-07
//   checar
//   publicar ["mensagem"]   (só na main: commita e envia gestao/)

import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { argv, exit } from 'node:process'
import { fileURLToPath } from 'node:url'

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..')
const PAINEL = join(RAIZ, 'gestao', 'PAINEL.md')
const PASTA_SPECS = join(RAIZ, 'gestao', 'tarefas')
const MODELO = join(PASTA_SPECS, '_modelo.md')

export const STATUS = [
  'backlog',
  'planejada',
  'em-andamento',
  'em-revisao',
  'aguardando-fernanda',
  'concluida',
  'bloqueada',
  'cancelada',
]
const FECHADOS = ['concluida', 'cancelada']
const TIPOS = ['feat', 'fix', 'infra', 'doc', 'decisao', 'pesquisa']
const FAIXAS = ['facil', 'media', 'dificil', 'muito-complexa']
const COLUNAS = ['id', 'titulo', 'tipo', 'fase', 'faixa', 'status', 'spec', 'pr', 'atualizado']
const INICIO = '<!-- tabela:inicio -->'
const FIM = '<!-- tabela:fim -->'

const hoje = () => new Date().toLocaleDateString('sv-SE') // AAAA-MM-DD, fuso local
const specPath = (id) => join(PASTA_SPECS, `${id}.md`)
const specRel = (id) => `tarefas/${id}.md`
const limpa = (s) =>
  String(s ?? '')
    .replaceAll('|', '/')
    .replaceAll('\n', ' ')
    .trim()

function falha(msg) {
  console.error(`tarefa: ${msg}`)
  exit(1)
}

export function lerPainel() {
  const texto = readFileSync(PAINEL, 'utf8')
  const i = texto.indexOf(INICIO)
  const f = texto.indexOf(FIM)
  if (i < 0 || f < 0) falha('marcadores da tabela não encontrados em gestao/PAINEL.md')
  const linhas = texto
    .slice(i + INICIO.length, f)
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.startsWith('| T-'))
  const tarefas = linhas.map((l) => {
    const cel = l
      .slice(1, -1)
      .split('|')
      .map((c) => c.trim())
    const t = Object.fromEntries(COLUNAS.map((c, k) => [c, cel[k] ?? '']))
    t.spec = t.spec.includes('tarefas/') ? 'sim' : ''
    return t
  })
  return { texto, i, f, tarefas }
}

function gravarPainel({ texto, i, f, tarefas }) {
  const cab = `| ID | Título | Tipo | Fase | Faixa | Status | Spec | PR | Atualizado |\n|---|---|---|---|---|---|---|---|---|`
  const corpo = tarefas
    .map((t) => {
      const spec = t.spec ? `[spec](${specRel(t.id)})` : ''
      const pr = t.pr ? (t.pr.startsWith('#') ? t.pr : `#${t.pr}`) : ''
      return `| ${t.id} | ${limpa(t.titulo)} | ${t.tipo} | ${t.fase} | ${t.faixa} | ${t.status} | ${spec} | ${pr} | ${t.atualizado} |`
    })
    .join('\n')
  const novo = `${texto.slice(0, i + INICIO.length)}\n${cab}\n${corpo}\n${texto.slice(f)}`
  writeFileSync(PAINEL, novo)
}

function opcoes(args) {
  const o = { _: [] }
  for (let k = 0; k < args.length; k++) {
    const a = args[k]
    if (a.startsWith('--')) {
      const nome = a.slice(2)
      const prox = args[k + 1]
      if (prox === undefined || prox.startsWith('--')) o[nome] = true
      else {
        o[nome] = prox
        k++
      }
    } else o._.push(a)
  }
  return o
}

function acha(painel, idBruto) {
  const id = normalizaId(idBruto)
  const t = painel.tarefas.find((x) => x.id === id)
  if (!t) falha(`${id} não existe no painel`)
  return t
}

export function normalizaId(s) {
  const m = /^t-?(\d+)$/i.exec(String(s ?? '').trim())
  if (!m) falha(`ID inválido: "${s}" (use T-07)`)
  return `T-${m[1].padStart(2, '0')}`
}

function valida(campo, valor, lista) {
  if (valor !== undefined && !lista.includes(valor)) falha(`${campo} inválido: "${valor}". Use: ${lista.join(', ')}`)
}

function registrar(id, texto) {
  const p = specPath(id)
  if (!existsSync(p)) return
  let s = readFileSync(p, 'utf8')
  if (!s.includes('## Registro')) s += '\n## Registro\n'
  s = `${s.trimEnd()}\n- ${hoje()}: ${texto}\n`
  writeFileSync(p, s)
}

function criarSpec(t) {
  mkdirSync(PASTA_SPECS, { recursive: true })
  const p = specPath(t.id)
  if (existsSync(p)) return
  const modelo = existsSync(MODELO) ? readFileSync(MODELO, 'utf8') : '# {ID}: {TITULO}\n\n## Registro\n'
  writeFileSync(
    p,
    modelo
      .replaceAll('{ID}', t.id)
      .replaceAll('{TITULO}', t.titulo)
      .replaceAll('{TIPO}', t.tipo)
      .replaceAll('{FASE}', t.fase)
      .replaceAll('{FAIXA}', t.faixa)
      .replaceAll('{DATA}', hoje()),
  )
}

const fmt = (t) =>
  `${t.id}  [${t.status}]  ${t.titulo}  (${t.tipo}, fase ${t.fase || '-'}, ${t.faixa || '-'}${t.pr ? `, PR ${t.pr}` : ''}${t.spec ? ', spec' : ''})`

export function checar() {
  const erros = []
  const { tarefas } = lerPainel()
  const vistos = new Set()
  for (const t of tarefas) {
    if (!/^T-\d{2,}$/.test(t.id)) erros.push(`${t.id}: ID mal formado`)
    if (vistos.has(t.id)) erros.push(`${t.id}: ID repetido`)
    vistos.add(t.id)
    if (!STATUS.includes(t.status)) erros.push(`${t.id}: status inválido "${t.status}"`)
    if (t.tipo && !TIPOS.includes(t.tipo)) erros.push(`${t.id}: tipo inválido "${t.tipo}"`)
    if (t.faixa && !FAIXAS.includes(t.faixa)) erros.push(`${t.id}: faixa inválida "${t.faixa}"`)
    if (t.spec && !existsSync(specPath(t.id))) erros.push(`${t.id}: spec ${specRel(t.id)} não existe`)
    if (['dificil', 'muito-complexa'].includes(t.faixa) && !t.spec && !FECHADOS.includes(t.status))
      erros.push(`${t.id}: faixa ${t.faixa} exige spec`)
  }
  return erros
}

function git(...args) {
  return execFileSync('git', args, { cwd: RAIZ, encoding: 'utf8' }).trim()
}

function main() {
  const [cmd, ...resto] = argv.slice(2)
  const o = opcoes(resto)

  switch (cmd) {
    case 'nova': {
      const titulo = o._.join(' ').trim()
      if (!titulo) falha('informe o título: npm run tarefa -- nova "Título"')
      valida('tipo', o.tipo, TIPOS)
      valida('faixa', o.faixa, FAIXAS)
      valida('status', o.status, STATUS)
      const p = lerPainel()
      const maior = p.tarefas.reduce((m, t) => Math.max(m, Number(t.id.slice(2))), 0)
      const t = {
        id: `T-${String(maior + 1).padStart(2, '0')}`,
        titulo: limpa(titulo),
        tipo: o.tipo ?? 'feat',
        fase: o.fase ? String(o.fase) : '',
        faixa: o.faixa ?? '',
        status: o.status ?? 'backlog',
        spec: '',
        pr: '',
        atualizado: hoje(),
      }
      if (o.spec || ['dificil', 'muito-complexa'].includes(t.faixa)) {
        t.spec = 'sim'
        criarSpec(t)
      }
      p.tarefas.push(t)
      gravarPainel(p)
      console.log(`${t.id} criada${t.spec ? ` (spec: gestao/${specRel(t.id)})` : ''}`)
      break
    }
    case 'status': {
      const [id, status] = o._
      valida('status', status, STATUS)
      if (!status) falha(`informe o status: ${STATUS.join(', ')}`)
      const p = lerPainel()
      const t = acha(p, id)
      t.status = status
      if (o.pr) t.pr = String(o.pr)
      t.atualizado = hoje()
      gravarPainel(p)
      registrar(
        t.id,
        `status → ${status}${o.pr ? ` (PR #${String(o.pr).replace('#', '')})` : ''}${typeof o.nota === 'string' ? `. ${o.nota}` : ''}`,
      )
      console.log(fmt(t))
      break
    }
    case 'editar': {
      const p = lerPainel()
      const t = acha(p, o._[0])
      valida('tipo', o.tipo, TIPOS)
      valida('faixa', o.faixa, FAIXAS)
      if (typeof o.titulo === 'string') t.titulo = limpa(o.titulo)
      if (o.tipo) t.tipo = o.tipo
      if (o.fase) t.fase = String(o.fase)
      if (o.faixa) t.faixa = o.faixa
      if (o.pr) t.pr = String(o.pr)
      if (o.spec || ['dificil', 'muito-complexa'].includes(t.faixa)) {
        t.spec = 'sim'
        criarSpec(t)
      }
      t.atualizado = hoje()
      gravarPainel(p)
      console.log(fmt(t))
      break
    }
    case 'lista': {
      let ts = lerPainel().tarefas
      if (!o.todas && !o.status) ts = ts.filter((t) => !FECHADOS.includes(t.status))
      if (o.status) ts = ts.filter((t) => t.status === o.status)
      if (o.fase) ts = ts.filter((t) => t.fase === String(o.fase))
      console.log(ts.length ? ts.map(fmt).join('\n') : '(nenhuma tarefa)')
      break
    }
    case 'ver': {
      const t = acha(lerPainel(), o._[0])
      console.log(fmt(t))
      if (t.spec) console.log(`spec: gestao/${specRel(t.id)}`)
      break
    }
    case 'checar': {
      const erros = checar()
      if (erros.length) {
        console.error(erros.join('\n'))
        exit(1)
      }
      console.log('painel ok')
      break
    }
    case 'publicar': {
      const ramo = git('branch', '--show-current')
      if (ramo !== 'main') falha(`publicar só roda na main (atual: ${ramo}). Em branch, o painel muda junto com o PR.`)
      const erros = checar()
      if (erros.length) falha(erros.join('\n'))
      git('add', 'gestao')
      const mudou = git('diff', '--cached', '--name-only')
      if (!mudou) {
        console.log('nada a publicar')
        break
      }
      const fora = mudou.split('\n').filter((f) => !f.startsWith('gestao/'))
      if (fora.length) falha(`há arquivos fora de gestao/ no stage: ${fora.join(', ')}`)
      git('commit', '-q', '-m', `painel: ${o._.join(' ') || 'atualiza tarefas'}`)
      git('push', '-q', 'origin', 'main')
      console.log('painel publicado na main')
      break
    }
    default:
      falha('comandos: nova, status, editar, lista, ver, checar, publicar')
  }
}

if (fileURLToPath(import.meta.url) === argv[1] || argv[1]?.endsWith('tarefa.mjs')) main()
