// Carregador da planilha de clientes (T-126, parte 2): npm run clientes:planilha -- <arquivo.xlsx> [modo]
//
// Modos:
//   (nenhum)                                   conferir: só lê a planilha e mostra as contagens; não conecta a nada.
//   --simular                                  roda a carga na homologação numa transação desfeita no fim (rollback).
//   --gravar --confirmo homologacao            grava na homologação (commit). Recusa se houver cliente de outra
//     [--aceito-outros-clientes <N exato>]     origem, salvo o número exato deles.
//
// Travas (antes de qualquer conexão): só a homologação, pela ref fixa (nunca --linked, nunca a produção); a planilha
// dentro da pasta do projeto só é aceita em dados/ (fora do Git). O SQL vai para um arquivo temporário com nome
// sorteado, apagado no fim, e roda por `supabase db query --remote=<ref>`. A saída tem só contagens; erro mostra só o
// código do banco e o nome da restrição. Nenhum caminho imprime valor de célula (dado real, AGENTS.md regra 6).
// Não usa a trava de "sem dado real" dos dados de teste (T-187): a carga grava origem 'planilha' de propósito.

import { spawnSync } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { REF_HOMOLOGACAO, REF_PRODUCAO } from '../dados-teste/trava.mjs'
import { ErroPlanilha, lerPlanilhaDeClientes } from './ler-xlsx.mjs'
import { montarSql, resultadoDaCarga } from './sql.mjs'

export const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..', '..')

/** A carga só fala com esta ref (constante; a produção nunca). */
export const REF_DA_CARGA = REF_HOMOLOGACAO

const USO =
  'Uso: npm run clientes:planilha -- <arquivo.xlsx> [--simular | --gravar --confirmo homologacao ' +
  '[--aceito-outros-clientes N]]'

/** Erro com mensagem fixa, que pode ir para a tela. */
export class Recusa extends Error {
  constructor(mensagem) {
    super(mensagem)
    this.name = 'Recusa'
  }
}

/** Argumentos → { arquivo, modo, outrosAceitos }. Qualquer opção de alvo (--linked, --remote, ref) é recusada. */
export function lerArgumentos(argv) {
  const r = { arquivo: null, modo: 'conferir', outrosAceitos: 0, confirmo: null }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (/^--(linked|remote|ref|project-ref|db-url|producao|local)\b/.test(a))
      throw new Recusa('o carregador só fala com a homologação, por uma ref fixa: não aceita escolher o banco')
    if (a.includes(REF_PRODUCAO)) throw new Recusa('produção recusada: a carga é só na homologação')
    if (a === '--simular' || a === '--gravar') {
      if (r.modo !== 'conferir') throw new Recusa('escolha um modo só: --simular ou --gravar')
      r.modo = a.slice(2)
    } else if (a === '--confirmo') {
      r.confirmo = argv[++i] ?? ''
    } else if (a === '--aceito-outros-clientes') {
      const n = argv[++i] ?? ''
      if (!/^\d{1,6}$/.test(n)) throw new Recusa('--aceito-outros-clientes pede o número exato (ex.: 0)')
      r.outrosAceitos = Number(n)
    } else if (a.startsWith('-')) {
      throw new Recusa(`opção desconhecida: ${a.replace(/[^\w-]/g, '').slice(0, 40)}\n${USO}`)
    } else if (r.arquivo === null) {
      r.arquivo = a
    } else {
      throw new Recusa(`informe só um arquivo\n${USO}`)
    }
  }
  if (!r.arquivo) throw new Recusa(USO)
  if (r.modo === 'gravar' && r.confirmo !== 'homologacao')
    throw new Recusa('para gravar, confirme o alvo: --gravar --confirmo homologacao')
  if (r.modo !== 'gravar' && (r.confirmo !== null || r.outrosAceitos !== 0))
    throw new Recusa('--confirmo e --aceito-outros-clientes só valem com --gravar')
  return r
}

/** Pastas do projeto: a deste código e, se ele roda numa worktree (.claude/worktrees/x), a pasta principal. */
export function pastasDoProjeto(raiz = RAIZ) {
  const pastas = [resolve(raiz)]
  const m = /^(.*)[\\/]\.claude[\\/]worktrees[\\/][^\\/]+[\\/]?$/.exec(resolve(raiz))
  if (m) pastas.push(resolve(m[1]))
  return pastas
}

function dentro(pasta, caminho) {
  const rel = relative(pasta, caminho)
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel))
}

/**
 * Planilha dentro da pasta do projeto só em dados/ (fora do Git). Fora do projeto (ex.: anexo baixado) é aceita.
 * Comparação sem diferenciar maiúsculas no Windows.
 */
export function conferirLocal(arquivo, { raiz = RAIZ, windows = process.platform === 'win32' } = {}) {
  const norm = (p) => (windows ? resolve(p).toLowerCase() : resolve(p))
  const alvo = norm(arquivo)
  // A pasta mais interna que contém o arquivo (a worktree fica dentro da principal) decide qual dados/ vale.
  const pasta = pastasDoProjeto(raiz)
    .map(norm)
    .filter((p) => dentro(p, alvo))
    .sort((a, b) => b.length - a.length)[0]
  if (pasta && (!dentro(join(pasta, 'dados'), alvo) || alvo === norm(join(pasta, 'dados'))))
    throw new Recusa('a planilha está dentro da pasta do projeto fora de dados/: mova-a para dados/ (fora do Git)')
  if (!/\.xlsx$/i.test(alvo)) throw new Recusa('o arquivo precisa ser uma planilha .xlsx')
}

/** Comando que roda o SQL (a ref é a constante da homologação; o único dado variável é o arquivo temporário). */
export function montarComando(arquivoSql, ref = REF_DA_CARGA) {
  if (ref !== REF_HOMOLOGACAO || ref === REF_PRODUCAO) throw new Recusa('a carga só roda na homologação')
  if (/["\r\n]/.test(arquivoSql)) throw new Recusa('caminho do arquivo temporário inválido')
  return `npx supabase db query --remote=${ref} --yes -f "${arquivoSql}"`
}

/** Executa o SQL por arquivo temporário (apagado no finally). Devolve a saída do comando. */
export function rodarSql(sql, { executar = spawnSync, pasta = tmpdir() } = {}) {
  const arquivo = join(pasta, `prime-carga-${randomBytes(12).toString('hex')}.sql`)
  try {
    writeFileSync(arquivo, sql, { encoding: 'utf8', mode: 0o600 })
    const r = executar(montarComando(arquivo), { cwd: RAIZ, encoding: 'utf8', shell: true })
    return { status: r.status, saida: `${r.stdout ?? ''}${r.stderr ?? ''}` }
  } finally {
    rmSync(arquivo, { force: true })
  }
}

/** Domínio (TypeScript) carregado pelo Vite; nos testes, injetado. */
async function importarDominio() {
  const { runnerImport } = await import('vite')
  const { module } = await runnerImport('/src/domain/importacao/clientesDaPlanilha.ts', {
    root: RAIZ,
    configFile: false,
    logLevel: 'silent',
  })
  return module
}

function sha256(texto) {
  return createHash('sha256').update(texto, 'utf8').digest('hex')
}

function hojeEmSaoPaulo() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date())
}

const ROTULO_AVISO = {
  'follow-texto': 'Follow em texto',
  'follow-data-fora': 'Follow com data fora de 1990 até hoje',
  ramo: 'Ramo',
  banco: 'Banco',
  'cliente-desde-texto': 'Cliente desde em texto',
  'cliente-desde-data-fora': 'Cliente desde com data fora de 1990 até hoje',
  'email-sem-valido': 'E-mail sem endereço válido',
  'prazo-sem-numero': 'Prazo sem número',
  'forma-desconhecida': 'Forma de pagamento não reconhecida',
  'preco-texto': 'Preço em texto',
  'preco-zero': 'Preço zero',
  'preco-unidades-diferentes': 'Preço com unidades diferentes no grupo',
}

function lista(mapa) {
  const pares = Object.entries(mapa).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
  return pares.length ? pares.map(([k, n]) => `${k} ${n}`).join(' · ') : '0'
}

/** Resumo (só números e códigos) → linhas de texto. */
export function textoDoResumo(s) {
  const recusas = Object.entries(s.recusas)
  const avisos = Object.entries(s.avisos).map(([k, n]) => [ROTULO_AVISO[k] ?? k, n])
  return [
    `Linhas com dado: ${s.linhas} · entrariam: ${s.entram} · recusadas: ${recusas.reduce((t, [, n]) => t + n, 0)}`,
    ...(recusas.length ? [`  recusas por motivo: ${lista(Object.fromEntries(recusas))}`] : []),
    `Com solicitante ${s.comSolicitante} · endereço ${s.comEndereco} · e-mail ${s.comEmail} · telefone ${s.comTelefone}`,
    `Com follow-up ${s.comFollowUp} · cliente desde ${s.comClienteDesde} · particularidades ${s.comParticularidades} · observações ${s.comObservacoes}`,
    `Condição: ${lista(s.condicoes)}`,
    `Forma: ${lista(s.formas)}`,
    `Preços: ${lista(s.precos)} · clientes sem preço: ${s.clientesSemPreco}`,
    `Para as observações: ${avisos.length ? lista(Object.fromEntries(avisos)) : '0'}`,
  ]
}

export function textoDasContagens(c) {
  return [
    `Planilha: ${c.na_planilha} · inseridos agora: ${c.inseridos} · já carregados: ${c.ja_carregados}`,
    `Nomes que já existem com outra origem (ficaram de fora): ${c.nomes_de_outra_origem} · clientes de outra origem no banco: ${c.clientes_de_outra_origem}`,
    `Gravados junto: solicitantes ${c.solicitantes} · preços ${c.precos} · endereços ${c.enderecos}`,
    `Clientes da planilha no banco: ${c.clientes_da_planilha_no_banco}`,
  ]
}

/**
 * Fluxo inteiro, com as dependências injetáveis (testes). Devolve o código de saída. `escrever` recebe só textos
 * fixos e números.
 */
export async function executar(argv, deps = {}) {
  const {
    escrever = (t) => console.log(t),
    escreverErro = (t) => console.error(t),
    lerArquivo = (p) => readFileSync(p),
    existe = existsSync,
    dominio: dominioInjetado,
    rodar = rodarSql,
    hoje = hojeEmSaoPaulo(),
    alvo = 'Homologação',
  } = deps
  try {
    const args = lerArgumentos(argv)
    conferirLocal(args.arquivo)
    if (!existe(args.arquivo)) throw new Recusa('arquivo não encontrado')

    const { linhas } = lerPlanilhaDeClientes(lerArquivo(args.arquivo))
    const d = dominioInjetado ?? (await importarDominio())
    const resultados = d.mapearPlanilha(linhas, { hash: sha256, condicoes: d.CONDICOES_DA_PLANILHA, hoje })
    const s = d.resumo(resultados)
    escrever(`Conferência da planilha (${args.modo === 'conferir' ? 'só leitura, sem conectar' : args.modo}):`)
    for (const l of textoDoResumo(s)) escrever(`  ${l}`)
    if (args.modo === 'conferir') return 0

    const sql = montarSql(d.paraCarga(resultados), { modo: args.modo, outrosAceitos: args.outrosAceitos })
    const r = await rodar(sql)
    const resultado = resultadoDaCarga(r, args.modo)
    if (!resultado.ok) {
      escreverErro(`Carga sem confirmação: ${resultado.mensagem}`)
      return 1
    }
    escrever(args.modo === 'gravar' ? `${alvo} (gravado):` : `${alvo} (simulação, tudo desfeito no fim):`)
    for (const l of textoDasContagens(resultado.contagens)) escrever(`  ${l}`)
    return 0
  } catch (e) {
    // Só mensagens próprias (fixas) vão para a tela; qualquer outro erro mostra só o tipo.
    if (e instanceof Recusa || e instanceof ErroPlanilha) escreverErro(`Recusado: ${e.message}`)
    else escreverErro(`Falha inesperada (${e?.name ?? 'erro'}); detalhes omitidos para não mostrar dado da planilha.`)
    return 1
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await executar(process.argv.slice(2))
}
