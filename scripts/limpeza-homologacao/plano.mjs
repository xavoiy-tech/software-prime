// Limpador de uso único da homologação (T-187, parte B): listas, SQL e leitura das respostas. Funções puras.
// A linha de comando é limpar.mjs; o ensaio no banco descartável do CI é ensaio.mjs. Depois de executado na homologação
// (parte C), esta pasta sai do repositório (parte D).
//
// O SQL nunca devolve linhas de dado: só nomes de tabela, nomes de login e números, num único valor marcado
// (MARCA + JSON em base64url), lido por lerResultado().

import { CONFIGURACAO_TESTE } from '../dados-teste/fixtures/configuracoes.mjs'
import { MARCADOR_FERIADO } from '../dados-teste/fixtures/feriados.mjs'
import { ORIGENS_REAIS, TABELAS_COM_ORIGEM } from '../dados-teste/seguranca.mjs'
import { PESSOAS_RLS } from '../rls/perfis.mjs'

// --- Listas ------------------------------------------------------------------------------------------------------

/** Logins das pessoas da Prime (os únicos que ficam com a marca origem = 'prototipo'). */
export const LOGINS_PESSOAS = ['fernanda', 'vieira', 'leonardo']
/** Logins de teste que ficam: os 4 da equipe de teste e os 5 do teste de permissões. */
export const LOGINS_TESTE = [
  'teste.coordenacao',
  'teste.comercial',
  'teste.financeiro',
  'teste.executor',
  ...PESSOAS_RLS.map((p) => p.usuario),
]
/** Os 12 logins que ficam (com as 12 pessoas deles). */
export const LOGINS = [...LOGINS_PESSOAS, ...LOGINS_TESTE]
/** Prova de que o banco é a homologação: este login não existe na produção. */
export const LOGIN_PROVA = 'rls.coordenacao'

/** Esvaziadas por inteiro (truncate numa instrução só, nunca em cascata; a auditoria por último). */
export const TABELAS_ESVAZIAR = [
  'orcamentos',
  'orcamento_destino_profissionais',
  'orcamento_documentos',
  'orcamento_item_arquivos',
  'orcamento_item_destinos',
  'orcamento_item_eventos',
  'orcamento_item_extras',
  'orcamento_item_paginas_previstas',
  'orcamento_itens',
  'orcamento_opcoes',
  'orcamento_parcelas',
  'jobs',
  'job_etapas',
  'job_parciais',
  'job_etapa_partes',
  'parte_arquivos',
  'parte_arquivo_palavras',
  'trabalho_eventos',
  'job_parcelas',
  'job_mudancas',
  'job_retiradas',
  'parte_aprovacoes_pagamento',
  'standby_periodos',
  'prazo_historico',
  'tjs',
  'documentos_fiscais',
  'documento_fiscal_jobs',
  'recebimentos',
  'pendencias_faturamento',
  'baixas_sem_nota',
  'pagamentos_fornecedores',
  'custos',
  'metas_mensais',
  'avisos',
  'erros_sistema',
  'exportacoes',
  'numeros_livres',
  'consultores_pix',
  'ci_fila',
  'clientes',
  'cliente_solicitantes',
  'cliente_precos',
  'cliente_dados_fiscais',
  'auditoria',
]
/** Só sai o que é de pessoa removida (coluna dona `pessoa_id`; em `pessoas`, a própria linha). */
export const TABELAS_DE_PESSOA = [
  'pessoas',
  'pessoa_capacidades',
  'assinaturas_consultores',
  'externos',
  'pessoa_pares',
  'regras_cobranca',
  'pessoas_dados_sensiveis',
]
/** Configurações: ficam (só se anulam as chaves para pessoa removida e se acertam os valores de teste abaixo). */
export const TABELAS_MANTER = [
  'funcoes',
  'tipos_etapa',
  'idiomas',
  'taxas_arquivo',
  'formas_pagamento',
  'condicoes_pagamento',
  'precos_padrao',
  'modelos_documento',
  'configuracao_empresa',
  'feriados_extras',
  'contadores',
]
export const TODAS = [...TABELAS_ESVAZIAR, ...TABELAS_DE_PESSOA, ...TABELAS_MANTER]

/** Buckets esvaziados por inteiro; em `modelos` sai só o objeto que nenhum modelo usa. */
export const BUCKETS_ESVAZIAR = ['notas', 'comprovantes-recebimento']
export const BUCKET_MODELOS = 'modelos'
export const BUCKETS = [...BUCKETS_ESVAZIAR, BUCKET_MODELOS]

/** Inclusões contadas por autor na conferência (programa, login de teste, login de pessoa). */
export const TABELAS_AUTORIA = [
  'pessoas',
  'clientes',
  'orcamentos',
  'jobs',
  'feriados_extras',
  'precos_padrao',
  'idiomas',
]

/** Último número usado depois da limpeza (semente de 05/12/2026, migração 20261206180000; docs/14 §4.19). */
export const CONTADORES_PADRAO = { orcamento: 34395, job: 21465 }
/** Preços de cartório do protótipo (docs/04): trocam só o valor que os dados de teste gravaram. */
export const CARTORIO = {
  apostila: { teste: CONFIGURACAO_TESTE.preco_apostila, real: '164.14' },
  firma: { teste: CONFIGURACAO_TESTE.preco_reconhecimento_firma, real: '8.94' },
}

export const MARCA = 'LIMPEZA_HML::'
export const DOMINIO_PADRAO = 'usuarios.prime.interno'

// --- Opções da linha de comando ----------------------------------------------------------------------------------

const MAXIMO = 2147483646

function inteiro(nome, valor, minimo) {
  if (valor === undefined || !/^\d+$/.test(valor)) return { erro: `${nome} precisa de um número inteiro.` }
  const n = Number(valor)
  if (n < minimo || n > MAXIMO) return { erro: `${nome} fora do intervalo (${minimo} a ${MAXIMO}).` }
  return { n }
}

/**
 * Lê as opções. Sem opção = conferir; --simular = transação desfeita no fim; --apagar --confirmo homologacao = vale.
 * @returns {{ modo: 'conferir' | 'simular' | 'apagar', aceito: number | null, contadores: { orcamento: number, job: number } } | { erro: string }}
 */
export function lerOpcoes(args) {
  const opcoes = { modo: 'conferir', aceito: null, contadores: { ...CONTADORES_PADRAO } }
  let simular = false
  let apagar = false
  let confirmo = null
  for (let i = 0; i < args.length; i++) {
    const a = args[i]
    if (a === '--simular') simular = true
    else if (a === '--apagar') apagar = true
    else if (a === '--confirmo') confirmo = args[++i] ?? ''
    else if (a === '--aceito-criados-por-pessoas') {
      const r = inteiro(a, args[++i], 0)
      if (r.erro) return r
      opcoes.aceito = r.n
    } else if (a === '--orcamento' || a === '--job') {
      const r = inteiro(a, args[++i], 1)
      if (r.erro) return r
      opcoes.contadores[a.slice(2)] = r.n
    } else return { erro: `Opção desconhecida: ${a}` }
  }
  if (simular && apagar) return { erro: 'Use --simular ou --apagar, não os dois.' }
  if (confirmo !== null && !apagar) return { erro: '--confirmo só vale junto com --apagar.' }
  if (apagar && confirmo !== 'homologacao') return { erro: 'Para apagar de vez: --apagar --confirmo homologacao' }
  if (simular) opcoes.modo = 'simular'
  if (apagar) opcoes.modo = 'apagar'
  return opcoes
}

/** O domínio dos logins entra no SQL: só letras, números, ponto e hífen. */
export function conferirDominio(dominio) {
  const d = String(dominio ?? '')
    .trim()
    .toLowerCase()
  return /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(d) ? d : null
}

/**
 * Opções do `supabase db query` (sem o alvo): conferir em transação só de leitura; simular e apagar com --yes (a CLI
 * pede confirmação para gravar num projeto remoto). Saída em JSON, lida por lerResultado(). O ensaio do CI roda estas
 * mesmas opções no banco descartável, para provar que a CLI instalada as aceita.
 */
export const opcoesDaCli = ({ leitura }) => `${leitura ? '--read-only' : '--yes'} --output-format json`

// --- SQL ---------------------------------------------------------------------------------------------------------

const lit = (s) => `'${String(s).replaceAll("'", "''")}'`
const arr = (lista) => `array[${lista.map(lit).join(', ')}]::text[]`
const num = (n) => {
  if (!Number.isInteger(n) || n < 0 || n > MAXIMO) throw new Error(`Número inválido no SQL: ${n}`)
  return String(n)
}
function dominioDoSql(dominio) {
  const d = conferirDominio(dominio)
  if (!d) throw new Error('Domínio de login inválido.')
  return d
}

/** Valor único devolvido pelo SQL: MARCA + JSON em base64url (sem quebra de linha nem caractere escapado). */
const embrulhar = (json) =>
  `${lit(MARCA)} || translate(encode(convert_to((${json})::text, 'UTF8'), 'base64'), E'+/=\\n', '-_')`

const contagem = (coluna) =>
  `(xpath('/row/n/text()', query_to_xml(format('select count(*) as n from public.%I', ${coluna}), false, true, '')))[1]::text::bigint`

const jsonTabelas = `(select coalesce(json_object_agg(t.tablename, ${contagem('t.tablename')} order by t.tablename), '{}'::json)
     from pg_tables t where t.schemaname = 'public')`
const jsonBuckets = `(select coalesce(json_object_agg(b.id, (select count(*) from storage.objects o where o.bucket_id = b.id)
       order by b.id), '{}'::json) from storage.buckets b)`
const jsonContadores = `(select coalesce(json_object_agg(c.tipo, c.ultimo order by c.tipo), '{}'::json) from public.contadores c)`

/** Logins do Auth pelo nome de usuário (nulo = e-mail fora do domínio dos logins). */
function cteLogins(dominio) {
  return `logins as (
    select u.id,
      case when lower(split_part(coalesce(u.email, ''), '@', 2)) = ${lit(dominio)}
        then lower(split_part(u.email, '@', 1)) end as usuario
    from auth.users u
  )`
}

/** Inclusões (auditoria) e arquivos, por autor: programa (sem login), login de teste ou login de pessoa. */
function cteCriados() {
  const classe = (semAutor) => `case when ${semAutor} then 'programa'
           when l.usuario = any (${arr(LOGINS_TESTE)}) then 'teste'
           else 'pessoa' end`
  return `criados as (
    select 'auditoria'::text as fonte, a.tabela as onde, a.em as quando, ${classe('a.usuario_auth is null')} as classe
    from public.auditoria a
    left join logins l on l.id = a.usuario_auth
    where a.acao = 'insert' and a.tabela = any (${arr(TABELAS_AUTORIA)})
    union all
    select 'arquivos'::text, o.bucket_id, o.created_at, ${classe('d.dono is null')}
    from storage.objects o
    cross join lateral (select coalesce(to_jsonb(o) ->> 'owner_id', to_jsonb(o) ->> 'owner') as dono) d
    left join logins l on l.id::text = d.dono
  )`
}

const somaOrigem = TABELAS_COM_ORIGEM.map(
  (t) => `(select count(*) from public.${t} where origem::text = any (${arr(ORIGENS_REAIS)}))`,
).join(' + ')

/**
 * Conferência (uma instrução só, para rodar com --read-only): só nomes de tabela, nomes de login e números.
 * Os caminhos dos modelos em uso voltam para o programa saber o que não apagar; não são impressos.
 */
export function sqlConferencia({ dominio }) {
  const d = dominioDoSql(dominio)
  const lista = arr(LOGINS)
  const json = `json_build_object(
    'tabelas', ${jsonTabelas},
    'buckets', ${jsonBuckets},
    'modelos_em_uso', (select coalesce(json_agg(distinct m.arquivo_path), '[]'::json)
       from public.modelos_documento m where m.arquivo_path is not null),
    'modelos_sem_uso', (select count(*) from storage.objects o where o.bucket_id = ${lit(BUCKET_MODELOS)}
       and not exists (select 1 from public.modelos_documento m where m.arquivo_path = o.name)),
    'logins_na_lista', (select count(*) from logins where usuario = any (${lista})),
    'logins_sobrando', (select coalesce(json_agg(usuario order by usuario), '[]'::json)
       from logins where usuario is not null and usuario <> all (${lista})),
    'logins_fora_do_padrao', (select count(*) from logins where usuario is null),
    'logins_faltando', (select coalesce(json_agg(x order by x), '[]'::json)
       from unnest(${lista}) x where not exists (select 1 from logins l where l.usuario = x)),
    'tem_login_prova', exists (select 1 from logins where usuario = ${lit(LOGIN_PROVA)}),
    'pessoas_da_lista', (select count(*) from public.pessoas where usuario = any (${lista})),
    'pessoas_a_remover', (select count(*) from public.pessoas where usuario is null or usuario <> all (${lista})),
    'pessoas_sem_marca', (select count(*) from public.pessoas p
       where (p.usuario is null or p.usuario <> all (${lista}))
         and (p.id_legado is null or not (starts_with(p.id_legado, 'teste:') or starts_with(p.id_legado, 'rls:')))),
    'origem_real', json_build_object(${TABELAS_COM_ORIGEM.map(
      (t) => `${lit(t)}, (select count(*) from public.${t} where origem::text = any (${arr(ORIGENS_REAIS)}))`,
    ).join(', ')}),
    'criados', (select coalesce(json_agg(json_build_object('fonte', g.fonte, 'onde', g.onde, 'classe', g.classe,
         'n', g.n, 'primeiro', g.primeiro, 'ultimo', g.ultimo) order by g.fonte, g.onde, g.classe), '[]'::json)
       from (select fonte, onde, classe, count(*) as n,
               to_char(min(quando) at time zone 'America/Sao_Paulo', 'YYYY-MM-DD') as primeiro,
               to_char(max(quando) at time zone 'America/Sao_Paulo', 'YYYY-MM-DD') as ultimo
             from criados group by fonte, onde, classe) g),
    'contadores', ${jsonContadores},
    'configuracao', (select json_build_object(
         'cnpj', c.cnpj is not distinct from ${lit(CONFIGURACAO_TESTE.cnpj)},
         'razao_social', c.razao_social is not distinct from ${lit(CONFIGURACAO_TESTE.razao_social)},
         'chave_pix', c.chave_pix is not distinct from ${lit(CONFIGURACAO_TESTE.chave_pix)},
         'titular_pix', c.titular_pix is not distinct from ${lit(CONFIGURACAO_TESTE.titular_pix)},
         'apostila', c.preco_apostila = ${CARTORIO.apostila.teste},
         'firma', c.preco_reconhecimento_firma = ${CARTORIO.firma.teste})
       from public.configuracao_empresa c where c.id),
    'feriados_teste', (select count(*) from public.feriados_extras where starts_with(nome, ${lit(MARCADOR_FERIADO)})),
    'feriados_outros', (select count(*) from public.feriados_extras where not starts_with(nome, ${lit(MARCADOR_FERIADO)}))
  )`
  return `-- Conferência do limpador da homologação (T-187): só leitura.
with ${cteLogins(d)},
${cteCriados()}
select ${embrulhar(json)} as resultado;
`
}

/**
 * Guarda (uma instrução DO, sem o ponto e vírgula final): repete as paradas da conferência dentro da transação.
 * Mensagens começam por "PARADA:".
 */
export function sqlGuarda({ dominio, aceito = 0 }) {
  const d = dominioDoSql(dominio)
  const lista = arr(LOGINS)
  return `do $guarda$
declare
  v_n bigint;
  v_txt text;
begin
  -- 1. Marca de origem: a limpeza já rodou (trava de repetição) ou já há dado real.
  select ${somaOrigem} into v_n;
  if v_n > 0 then
    raise exception 'PARADA: % registro(s) vieram do protótipo ou das planilhas (a limpeza já rodou ou já há dado real).', v_n;
  end if;
  -- 2. É a homologação: o login ${LOGIN_PROVA} não existe na produção.
  if not exists (select 1 from auth.users where lower(email) = ${lit(`${LOGIN_PROVA}@${d}`)}) then
    raise exception 'PARADA: não existe o login ${LOGIN_PROVA}; este banco não parece ser a homologação.';
  end if;
  -- 3. Toda tabela de public está numa lista, e toda tabela das listas existe.
  select string_agg(tablename, ', ' order by tablename) into v_txt
  from pg_tables where schemaname = 'public' and tablename <> all (${arr(TODAS)});
  if v_txt is not null then
    raise exception 'PARADA: tabela fora das listas do limpador: %.', v_txt;
  end if;
  select string_agg(t, ', ' order by t) into v_txt
  from unnest(${arr(TODAS)}) t where to_regclass('public.' || quote_ident(t)) is null;
  if v_txt is not null then
    raise exception 'PARADA: tabela das listas que não existe no banco: %.', v_txt;
  end if;
  -- 4. Os logins são exatamente os 12, e as pessoas deles também.
  with ${cteLogins(d)}
  select count(*) into v_n from logins where usuario is null or usuario <> all (${lista});
  if v_n > 0 then
    raise exception 'PARADA: há % login(s) fora da lista dos 12.', v_n;
  end if;
  with ${cteLogins(d)}
  select count(*) into v_n from unnest(${lista}) x where not exists (select 1 from logins l where l.usuario = x);
  if v_n > 0 then
    raise exception 'PARADA: faltam % dos 12 logins.', v_n;
  end if;
  select count(*) into v_n from public.pessoas where usuario = any (${lista});
  if v_n <> ${LOGINS.length} then
    raise exception 'PARADA: as pessoas dos 12 logins são %, não ${LOGINS.length}.', v_n;
  end if;
  -- 5. Registro ou arquivo criado por login de pessoa: só com o número exato aceito.
  with ${cteLogins(d)},
  ${cteCriados()}
  select count(*) into v_n from criados where classe = 'pessoa';
  if v_n <> ${num(aceito)} then
    raise exception 'PARADA: % registro(s) ou arquivo(s) criados por login de pessoa (aceito: ${num(aceito)}).', v_n;
  end if;
end $guarda$`
}

/**
 * Corpo da limpeza (depois da guarda, dentro da transação). Termina numa instrução que devolve as contagens.
 * Gatilhos desligados só nesta transação: nada vai para a auditoria e as travas de "não apagar" não disparam.
 */
export function sqlCorpo({ contadores = CONTADORES_PADRAO } = {}) {
  const lista = arr(LOGINS)
  const truncar = TABELAS_ESVAZIAR.filter((t) => t !== 'auditoria')
  const deDono = TABELAS_DE_PESSOA.filter((t) => t !== 'pessoas')
  const c = CONFIGURACAO_TESTE
  const anula = (campo, condicao = `${campo} = ${lit(c[campo])}`) =>
    `${campo} = case when ${condicao} then null else ${campo} end`
  const final = `json_build_object(
    'tabelas', ${jsonTabelas},
    'buckets', ${jsonBuckets},
    'contadores', ${jsonContadores},
    'pessoas', (select count(*) from public.pessoas),
    'logins', (select count(*) from auth.users))`
  return `-- 1. Desliga os gatilhos das tabelas tocadas (só nesta transação; as chaves estrangeiras continuam valendo).
do $desliga$
declare t text;
begin
  foreach t in array ${arr(TODAS)} loop
    execute format('alter table public.%I disable trigger user', t);
  end loop;
end $desliga$;

-- 2. Esvazia o movimento numa instrução só (nunca em cascata: tabela esquecida que aponte para estas faz falhar tudo).
truncate table ${truncar.map((t) => `public.${t}`).join(', ')};

-- 3. Pessoas que saem: todas menos as dos 12 logins.
create temp table _limpeza_removidas as
  select id from public.pessoas where usuario is null or usuario <> all (${lista});

${deDono.map((t) => `delete from public.${t} where pessoa_id in (select id from _limpeza_removidas);`).join('\n')}

-- 4. Anula as chaves que ainda apontam para pessoa removida (lidas de pg_constraint).
do $anula$
declare r record;
begin
  for r in
    select c.conrelid::regclass as tabela, a.attname as coluna, cardinality(c.conkey) as colunas
    from pg_constraint c
    join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
    where c.contype = 'f' and c.confrelid = 'public.pessoas'::regclass
    order by 1, 2
  loop
    if r.colunas <> 1 then
      raise exception 'PARADA: chave composta apontando para pessoas em %.', r.tabela;
    end if;
    execute format('update %s set %I = null where %I in (select id from _limpeza_removidas)', r.tabela, r.coluna, r.coluna);
  end loop;
end $anula$;

delete from public.pessoas where id in (select id from _limpeza_removidas);
drop table _limpeza_removidas;

-- 5. Configurações: sai só o que é de teste.
delete from public.feriados_extras where starts_with(nome, ${lit(MARCADOR_FERIADO)});

update public.configuracao_empresa set
  ${anula('cnpj')},
  ${anula('razao_social')},
  ${anula('tipo_chave_pix', `chave_pix = ${lit(c.chave_pix)} and tipo_chave_pix = ${lit(c.tipo_chave_pix)}`)},
  ${anula('chave_pix')},
  ${anula('titular_pix')},
  preco_apostila = case when preco_apostila = ${CARTORIO.apostila.teste} then ${CARTORIO.apostila.real} else preco_apostila end,
  preco_reconhecimento_firma = case when preco_reconhecimento_firma = ${CARTORIO.firma.teste}
    then ${CARTORIO.firma.real} else preco_reconhecimento_firma end
where id;

-- 6. Contadores no valor combinado, a auditoria por último e a marca de origem (trava de repetição).
do $contadores$
declare v_n integer;
begin
  update public.contadores set ultimo = ${num(contadores.orcamento)} where tipo = 'orcamento';
  get diagnostics v_n = row_count;
  if v_n <> 1 then raise exception 'PARADA: contador de orçamento não encontrado.'; end if;
  update public.contadores set ultimo = ${num(contadores.job)} where tipo = 'job';
  get diagnostics v_n = row_count;
  if v_n <> 1 then raise exception 'PARADA: contador de job não encontrado.'; end if;
end $contadores$;

truncate table public.auditoria;

do $marca$
declare v_n integer;
begin
  update public.pessoas set origem = 'prototipo' where usuario = any (${arr(LOGINS_PESSOAS)});
  get diagnostics v_n = row_count;
  if v_n <> ${LOGINS_PESSOAS.length} then
    raise exception 'PARADA: só % das ${LOGINS_PESSOAS.length} pessoas da Prime receberam a marca de origem.', v_n;
  end if;
end $marca$;

-- 7. Religa os gatilhos e devolve as contagens.
do $religa$
declare t text;
begin
  foreach t in array ${arr(TODAS)} loop
    execute format('alter table public.%I enable trigger user', t);
  end loop;
end $religa$;

select ${embrulhar(final)} as resultado;
`
}

/** SQL inteiro da limpeza: a guarda primeiro; --simular termina em rollback, --apagar em commit. */
export function sqlExecucao({ modo, dominio, aceito = 0, contadores = CONTADORES_PADRAO }) {
  if (modo !== 'simular' && modo !== 'apagar') throw new Error(`Modo sem SQL de execução: ${modo}`)
  return `begin;
${sqlGuarda({ dominio, aceito })};

${sqlCorpo({ contadores })}
${modo === 'simular' ? 'rollback;' : 'commit;'}
`
}

// --- Respostas ---------------------------------------------------------------------------------------------------

/** Lê o valor marcado da saída do `supabase db query` (qualquer formato). Nulo se não houver. */
export function lerResultado(saida) {
  const achados = [...String(saida ?? '').matchAll(new RegExp(`${MARCA}([A-Za-z0-9_-]{8,})`, 'g'))]
  for (const m of achados.reverse()) {
    try {
      return JSON.parse(Buffer.from(m[1], 'base64url').toString('utf8'))
    } catch {
      // segue para o anterior
    }
  }
  return null
}

/** Só a primeira linha de erro (nunca o SQL nem o detalhe, que pode trazer valores). */
export function primeiraLinhaDeErro(texto) {
  const t = String(texto ?? '')
  const parada = /PARADA:[^\n"\\]*/.exec(t)
  if (parada) return parada[0].trim()
  const erro = /ERROR:[^\n"\\]*/.exec(t)
  if (erro) return erro[0].trim()
  const primeira = t
    .split('\n')
    .map((l) => l.trim())
    .find(Boolean)
  return primeira ? primeira.slice(0, 200) : 'sem resposta'
}

/** Objetos que saem de um bucket: tudo em notas e comprovantes; em modelos, só o que nenhum modelo usa. */
export function arquivosParaApagar(bucket, nomes, modelosEmUso = []) {
  if (BUCKETS_ESVAZIAR.includes(bucket)) return [...nomes]
  if (bucket === BUCKET_MODELOS) {
    const emUso = new Set(modelosEmUso)
    return nomes.filter((n) => !emUso.has(n))
  }
  return []
}

const somar = (objeto) => Object.values(objeto ?? {}).reduce((s, n) => s + Number(n || 0), 0)

/** Total de registros e arquivos criados por login de pessoa. */
export const criadosPorPessoas = (c) =>
  (c.criados ?? []).filter((g) => g.classe === 'pessoa').reduce((s, g) => s + Number(g.n), 0)

/**
 * Paradas da conferência (parte B). Vazio = pode seguir.
 * @param {any} c resultado de sqlConferencia
 * @param {{ aceito?: number | null }} opcoes
 */
export function paradasDaConferencia(c, { aceito = null } = {}) {
  const paradas = []
  const nomes = Object.keys(c.tabelas ?? {})
  const desconhecidas = nomes.filter((t) => !TODAS.includes(t))
  const faltando = TODAS.filter((t) => !nomes.includes(t))
  if (desconhecidas.length) paradas.push(`Tabela fora das listas do limpador: ${desconhecidas.join(', ')}.`)
  if (faltando.length) paradas.push(`Tabela das listas que não existe no banco: ${faltando.join(', ')}.`)
  const bucketsDesconhecidos = Object.keys(c.buckets ?? {}).filter((b) => !BUCKETS.includes(b))
  if (bucketsDesconhecidos.length)
    paradas.push(`Bucket fora das listas do limpador: ${bucketsDesconhecidos.join(', ')}.`)
  const origem = somar(c.origem_real)
  if (origem > 0) {
    paradas.push(
      `${origem} registro(s) vieram do protótipo ou das planilhas: a limpeza já rodou ou já há dado real. Parei.`,
    )
  }
  if (!c.tem_login_prova) paradas.push(`Não existe o login ${LOGIN_PROVA}: este banco não parece ser a homologação.`)
  const sobrando = c.logins_sobrando ?? []
  const faltandoLogins = c.logins_faltando ?? []
  if (sobrando.length || Number(c.logins_fora_do_padrao) > 0 || faltandoLogins.length) {
    paradas.push('Os logins não são exatamente os 12 combinados (veja acima o que sobra ou falta).')
  }
  if (Number(c.pessoas_da_lista) !== LOGINS.length) {
    paradas.push(`As pessoas dos 12 logins são ${c.pessoas_da_lista}, não ${LOGINS.length}.`)
  }
  const porPessoas = criadosPorPessoas(c)
  if (aceito !== null && aceito !== porPessoas) {
    paradas.push(`O número aceito (${aceito}) não bate com os ${porPessoas} criados por login de pessoa.`)
  } else if (aceito === null && porPessoas > 0) {
    paradas.push(
      `${porPessoas} registro(s) ou arquivo(s) foram criados por login de pessoa (fernanda, vieira, leonardo ou ` +
        'outro login fora dos de teste) e podem ser dado verdadeiro. Leve o número ao desenvolvedor; só siga com ' +
        `--aceito-criados-por-pessoas ${porPessoas}.`,
    )
  }
  return paradas
}

const NOME_CLASSE = { programa: 'programa', teste: 'login de teste', pessoa: 'login de pessoa' }
const periodo = (g) => (g.primeiro === g.ultimo ? g.primeiro : `${g.primeiro} a ${g.ultimo}`)

function linhasDeTabelas(tabelas, lista) {
  const comLinhas = lista.filter((t) => Number(tabelas?.[t] ?? 0) > 0)
  return comLinhas.map((t) => `    ${t}: ${tabelas[t]}`)
}

/** Relatório da conferência: só nomes de tabela, nomes de login e números. */
export function relatorioConferencia(c, { contadores = CONTADORES_PADRAO } = {}) {
  const t = c.tabelas ?? {}
  const total = (lista) => lista.reduce((s, n) => s + Number(t[n] ?? 0), 0)
  const linhas = ['Conferência da homologação (só números):']
  linhas.push(`  Esvaziar: ${TABELAS_ESVAZIAR.length} tabelas, ${total(TABELAS_ESVAZIAR)} linhas no total`)
  linhas.push(...linhasDeTabelas(t, TABELAS_ESVAZIAR))
  linhas.push(`  De pessoa (sai só o que é de pessoa removida): ${total(TABELAS_DE_PESSOA)} linhas`)
  linhas.push(...linhasDeTabelas(t, TABELAS_DE_PESSOA))
  linhas.push(`  Manter: ${total(TABELAS_MANTER)} linhas`)
  linhas.push(...linhasDeTabelas(t, TABELAS_MANTER))
  const b = c.buckets ?? {}
  linhas.push(
    `  Arquivos: ${Object.entries(b)
      .map(([nome, n]) => `${nome} ${n}`)
      .join(', ')}; em ${BUCKET_MODELOS}, ${c.modelos_sem_uso} sem uso (saem)`,
  )
  const extras = []
  if ((c.logins_sobrando ?? []).length) extras.push(`a mais: ${c.logins_sobrando.join(', ')}`)
  if ((c.logins_faltando ?? []).length) extras.push(`faltando: ${c.logins_faltando.join(', ')}`)
  if (Number(c.logins_fora_do_padrao) > 0) extras.push(`com e-mail fora do padrão: ${c.logins_fora_do_padrao}`)
  linhas.push(
    `  Logins: ${c.logins_na_lista} dos ${LOGINS.length} da lista${extras.length ? `; ${extras.join('; ')}` : ''}`,
  )
  linhas.push(
    `  Pessoas: ${c.pessoas_da_lista} dos logins da lista ficam; ${c.pessoas_a_remover} saem ` +
      `(${c.pessoas_sem_marca} sem a marca teste:/rls:)`,
  )
  linhas.push(`  Feriados: ${c.feriados_teste} de teste saem; ${c.feriados_outros} outros ficam`)
  const atual = c.contadores ?? {}
  linhas.push(
    `  Contadores: orçamento ${atual.orcamento} e job ${atual.job} hoje; passam a ${contadores.orcamento} e ${contadores.job}`,
  )
  const cfg = c.configuracao ?? {}
  const deTeste = ['cnpj', 'razao_social', 'chave_pix', 'titular_pix'].filter((k) => cfg[k])
  const cartorio = [cfg.apostila ? 'apostila 150 → 164,14' : null, cfg.firma ? 'firma 25 → 8,94' : null].filter(Boolean)
  linhas.push(
    `  Configuração: ${deTeste.length ? `ainda de teste (saem): ${deTeste.join(', ')}` : 'nenhum campo de teste'}` +
      `${cartorio.length ? `; ${cartorio.join(', ')}` : ''}`,
  )
  linhas.push('  Quem criou (inclusões na auditoria e arquivos):')
  const grupos = new Map()
  for (const g of c.criados ?? []) {
    const chave = `${g.fonte} ${g.onde}`
    grupos.set(chave, [...(grupos.get(chave) ?? []), `${NOME_CLASSE[g.classe] ?? g.classe} ${g.n} (${periodo(g)})`])
  }
  if (grupos.size === 0) linhas.push('    nada')
  for (const [chave, partes] of grupos) linhas.push(`    ${chave}: ${partes.join('; ')}`)
  linhas.push(`  Criados por login de pessoa: ${criadosPorPessoas(c)}`)
  return linhas
}

/** Confere o resultado da limpeza (ou da simulação): movimento zerado e só as pessoas dos 12 logins. */
export function problemasDoResultado(r) {
  const problemas = []
  for (const t of TABELAS_ESVAZIAR) {
    const n = Number(r.tabelas?.[t] ?? Number.NaN)
    if (n !== 0) problemas.push(`${t} ficou com ${Number.isNaN(n) ? '?' : n} linha(s).`)
  }
  if (Number(r.pessoas) !== LOGINS.length) problemas.push(`Ficaram ${r.pessoas} pessoas, não ${LOGINS.length}.`)
  if (Number(r.logins) !== LOGINS.length) problemas.push(`Há ${r.logins} logins, não ${LOGINS.length}.`)
  return problemas
}

/** Resumo do depois: só números. */
export function relatorioResultado(r) {
  const t = r.tabelas ?? {}
  return [
    `  Tabelas de movimento com linhas: ${TABELAS_ESVAZIAR.filter((n) => Number(t[n]) > 0).length}`,
    `  Pessoas: ${r.pessoas}; logins: ${r.logins}`,
    `  Contadores: orçamento ${r.contadores?.orcamento}, job ${r.contadores?.job}`,
    `  Arquivos: ${Object.entries(r.buckets ?? {})
      .map(([nome, n]) => `${nome} ${n}`)
      .join(', ')}`,
  ]
}
