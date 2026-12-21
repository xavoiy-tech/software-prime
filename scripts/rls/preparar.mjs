// Prepara os logins do teste de permissões no BANCO DESCARTÁVEL do CI (T-04; T-187). Nunca roda na produção nem na
// homologação, que guarda dados reais: a trava exige o endereço local do `supabase start` e CI=true.
// Uso:
//   npm run rls:preparar                    cria/reativa os 5 logins rls.* e as 5 pessoas de teste (repetível)
//   npm run rls:preparar -- --rotacionar    gera uma senha nova e troca em todos os logins
//   opções: --yes            (não pergunta; uso do CI)
//
// Lê SÓ o arquivo .env.homologacao (como o dados-teste; no CI, o temporário de scripts/ci/banco-descartavel.mjs). A senha
// é gerada aqui, gravada nesse arquivo como RLS_SENHA_TESTE e NUNCA aparece no terminal. A trava dos dados de teste roda
// antes de qualquer conexão. O CI não usa mais segredo do GitHub: a senha nasce e morre com o banco descartável.

import { readFileSync, writeFileSync } from 'node:fs'
import { basename } from 'node:path'
import { argv, exit, stdin } from 'node:process'
import { createClient } from '@supabase/supabase-js'
import { estaNoCi } from '../ci/no-ci.mjs'
import { ARQUIVO_HOMOLOGACAO, lerAmbiente } from '../dados-teste/ambiente.mjs'
import { criarContexto } from '../dados-teste/contexto.mjs'
import { verificarSemDadoReal } from '../dados-teste/seguranca.mjs'
import { criarRelatorio, igual, lancar } from '../dados-teste/sincronia.mjs'
import { perguntar } from '../dados-teste/terminal.mjs'
import { URL_DESCARTAVEL, validarAlvo } from '../dados-teste/trava.mjs'
import { SENHA_MINIMA } from './ambiente.mjs'
import { emailDe, PESSOAS_RLS } from './perfis.mjs'
import {
  aplicarSenhaNoTexto,
  gerarSenha,
  linhaAvisoRls,
  linhaPessoaRls,
  PERFIS_COM_AVISO,
  senhaServe,
} from './preparar-nucleo.mjs'

const falhar = (texto) => {
  console.error(texto)
  exit(1)
}

// 1. Argumentos ----------------------------------------------------------------------------------
const args = argv.slice(2)
const CONHECIDOS = ['--yes', '--rotacionar', '--ambiente']
const valorDe = (opcao) => {
  const i = args.indexOf(opcao)
  return i >= 0 ? (args[i + 1] ?? '') : null
}
const arquivoAmbiente = valorDe('--ambiente')
const desconhecidos = args.filter((a, i) => !CONHECIDOS.includes(a) && args[i - 1] !== '--ambiente')
if (desconhecidos.length) falhar(`Não entendi: ${desconhecidos.join(' ')}. Use: --rotacionar, --yes.`)
if (args.includes('--ambiente') && !arquivoAmbiente) falhar('Depois de --ambiente, escreva o caminho do arquivo.')
if (arquivoAmbiente && /^\.env(\.local)?$/.test(basename(arquivoAmbiente))) {
  falhar('RECUSADO: --ambiente não aceita os arquivos .env do dia a dia (que apontam para a produção).')
}
const semPerguntar = args.includes('--yes')
const rotacionar = args.includes('--rotacionar')

// 2. Ambiente e trava, ANTES de qualquer conexão -------------------------------------------------
const caminho = arquivoAmbiente ?? ARQUIVO_HOMOLOGACAO
const ambiente = lerAmbiente(caminho)
if (ambiente.erro) falhar(ambiente.erro)
const valores = ambiente.valores
const alvo = validarAlvo(valores, { destino: 'descartavel', ci: estaNoCi() })
if (!alvo.ok) falhar(`RECUSADO: ${alvo.motivo}\nNada foi feito: nenhuma conexão foi aberta.`)

// 3. Confirmação ---------------------------------------------------------------------------------
console.log(`Alvo: ${URL_DESCARTAVEL} (banco descartável do CI)`)
if (!semPerguntar) {
  if (!stdin.isTTY) falhar('Sem terminal para perguntar. Rode num terminal, ou use --yes se for de propósito.')
  const r = await perguntar(
    'Vou criar/reativar os 5 logins de teste de permissão (rls.*) no banco descartável. Para continuar, digite "descartavel": ',
  )
  if (r.toLowerCase() !== 'descartavel') falhar('Cancelado.')
}

// 4. Senha: reaproveita a do arquivo, ou gera uma nova (e grava ANTES de mudar os logins) ---------
let senha = valores.RLS_SENHA_TESTE?.trim()
if (rotacionar || !senhaServe(senha)) {
  senha = gerarSenha()
  try {
    writeFileSync(caminho, aplicarSenhaNoTexto(readFileSync(caminho, 'utf8'), senha))
  } catch (e) {
    falhar(`Não consegui gravar a senha em ${basename(caminho)} (${e.message}). Nada foi mudado no banco.`)
  }
  console.log(`Senha nova gerada e gravada em ${basename(caminho)} (RLS_SENHA_TESTE). Ela não é mostrada aqui.`)
} else {
  console.log(`Reaproveitando a senha que já está em ${basename(caminho)} (use --rotacionar para trocar).`)
}

// 5. Conexão e segunda trava ---------------------------------------------------------------------
const relatorio = criarRelatorio()
const ctx = criarContexto({ valores, senha, modo: 'semear', relatorio })
const limpo = await verificarSemDadoReal(ctx.admin)
if (!limpo.ok) falhar(`RECUSADO: ${limpo.motivo}`)

// 6. Logins e pessoas ----------------------------------------------------------------------------
const contas = { criadas: 0, atualizadas: 0, semMudanca: 0 }
const idsPessoas = {}
for (const p of PESSOAS_RLS) {
  const userId = await ctx.garantirLogin(p.usuario)
  const linha = linhaPessoaRls(p.chave, userId)

  const { data: atual, error } = await ctx.admin
    .from('pessoas')
    .select('*')
    .eq('id_legado', linha.id_legado)
    .maybeSingle()
  if (error) lancar(error, `Ler a pessoa ${p.usuario}`)

  if (!atual) {
    const { data: criada, error: e } = await ctx.admin.from('pessoas').insert(linha).select('id').single()
    if (e) lancar(e, `Criar a pessoa ${p.usuario}`)
    idsPessoas[p.chave] = criada.id
    contas.criadas++
    continue
  }
  idsPessoas[p.chave] = atual.id
  const mudancas = Object.fromEntries(Object.entries(linha).filter(([k, v]) => !igual(atual[k], v)))
  // O nº só entra na criação: se alguém renumerou, não brigamos com a coordenação por isso.
  delete mudancas.num
  if (Object.keys(mudancas).length === 0) {
    contas.semMudanca++
    continue
  }
  const { error: e } = await ctx.admin.from('pessoas').update(mudancas).eq('id', atual.id)
  if (e) lancar(e, `Atualizar a pessoa ${p.usuario}`)
  contas.atualizadas++
}

// 6b. Um aviso de teste por login ativo (T-61): o teste de permissões prova que cada um lê só o seu. Criado pela
// chave de serviço (sem passar por `avisar`); repetível (só cria o que falta). Já nasce lido: não suja nenhum contador.
let avisosCriados = 0
for (const chave of PERFIS_COM_AVISO) {
  const linha = linhaAvisoRls(chave, idsPessoas[chave])
  const { data: existe, error } = await ctx.admin.from('avisos').select('id').eq('id_legado', linha.id_legado).limit(1)
  if (error) lancar(error, `Ler o aviso de teste ${chave}`)
  if (existe.length) continue
  const { error: e } = await ctx.admin.from('avisos').insert(linha)
  if (e) lancar(e, `Criar o aviso de teste ${chave}`)
  avisosCriados++
}
console.log(`Avisos de teste: ${avisosCriados} criados, ${PERFIS_COM_AVISO.length - avisosCriados} já existiam.`)

// 7. Confere que cada login entra com a senha (só diz "ok" ou o motivo; nunca mostra a senha) ------
const dominio = valores.VITE_LOGIN_DOMAIN?.trim() || 'usuarios.prime.interno'
let falhas = 0
let clienteCoordenacao = null
for (const p of PESSOAS_RLS) {
  const cliente = createClient(valores.VITE_SUPABASE_URL.trim(), valores.VITE_SUPABASE_ANON_KEY.trim(), {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { error } = await cliente.auth.signInWithPassword({ email: emailDe(p.chave, dominio), password: senha })
  if (error) {
    falhas++
    console.error(`  ${p.usuario}: NÃO entrou (${error.message})`)
  } else {
    console.log(`  ${p.usuario}: entra com a senha`)
    if (p.chave === 'coordenacao') clienteCoordenacao = cliente
  }
}

// 7b. Uma falha de teste em `erros_sistema` (T-10 B): o teste de permissões precisa de uma linha para provar que só a
// coordenação lê. Ninguém grava direto na tabela, então entra pela própria função, como a coordenação de teste.
if (clienteCoordenacao) {
  const { count, error: eConta } = await ctx.admin.from('erros_sistema').select('id', { count: 'exact', head: true })
  if (eConta) {
    console.log(`Falha de teste: tabela erros_sistema ainda não existe neste banco (${eConta.code ?? 'sem código'}).`)
  } else if (count === 0) {
    const { error: e } = await clienteCoordenacao.rpc('registrar_erro', {
      p_origem: 'navegador',
      p_rota: '/teste-automatico',
      p_mensagem: 'Falha de teste do teste automático de permissões (dado inventado). Não mexer.',
      p_versao: 'teste',
    })
    if (e) lancar(e, 'Criar a falha de teste')
    console.log('Falha de teste: 1 criada.')
  } else {
    console.log('Falha de teste: já existe.')
  }
}

// 7c. Um download de teste em `exportacoes` (T-103): o teste de permissões precisa de uma linha para provar que só a
// coordenação lê. Ninguém grava direto, então entra pela própria função, como a coordenação de teste.
if (clienteCoordenacao) {
  const { count, error: eConta } = await ctx.admin.from('exportacoes').select('id', { count: 'exact', head: true })
  if (eConta) {
    console.log(`Download de teste: tabela exportacoes ainda não existe neste banco (${eConta.code ?? 'sem código'}).`)
  } else if (count === 0) {
    const { error: e } = await clienteCoordenacao.rpc('registrar_exportacao', {
      p_conjunto: 'feriados-extras',
      p_linhas: 0,
    })
    if (e) lancar(e, 'Criar o download de teste')
    console.log('Download de teste: 1 criado.')
  } else {
    console.log('Download de teste: já existe.')
  }
}

// 7d. Um número livre de teste em `numeros_livres` (T-187): no banco descartável, criado do zero, nenhuma tela devolveu
// número ainda, e o teste de permissões precisa de uma linha-testemunha. Entra pela própria função (que só as funções do
// banco e a chave de serviço chamam, como o desfazer da aprovação): o job nº 1 (abaixo do contador e sem job com esse número) volta para a fila. Quem o reaproveitar depois só
// marca a linha como usada; ela continua existindo.
if (clienteCoordenacao) {
  const { count, error: eConta } = await ctx.admin.from('numeros_livres').select('id', { count: 'exact', head: true })
  if (eConta) {
    console.log(`Número livre de teste: não consegui contar (${eConta.code ?? 'sem código'}).`)
  } else if (count === 0) {
    const { error: e } = await ctx.admin.rpc('liberar_numero', {
      p_tipo: 'job',
      p_numero: 1,
      p_motivo: 'Número livre de teste do teste automático de permissões (dado inventado).',
    })
    if (e) lancar(e, 'Criar o número livre de teste')
    console.log('Número livre de teste: 1 criado.')
  } else {
    console.log('Número livre de teste: já existe.')
  }
}

console.log(
  `Pessoas de teste: ${contas.criadas} criadas, ${contas.atualizadas} atualizadas, ${contas.semMudanca} sem mudança.`,
)
if (falhas) falhar(`${falhas} login(ns) não entraram. Rode de novo com --rotacionar.`)

console.log(`(Senha com ${SENHA_MINIMA}+ caracteres; vale só neste banco descartável.)`)
exit(0)
