// Ensaio do limpador (T-187, parte B) no BANCO DESCARTÁVEL do CI, dentro do `npm run teste:banco`: o mesmo SQL que o
// gerente vai rodar na homologação, numa transação desfeita no fim, sobre os dados inventados do CI. Cobre as bordas
// do plano: feriado real fica, configuração já editada fica, pessoa mantida apontando para pessoa removida, contador
// abaixo do atual, login a menos, registro criado por login de pessoa, e a segunda execução recusada.
// Os 3 logins da Prime não existem no CI: o ensaio os cria só dentro da transação.

import { CONFIGURACAO_TESTE } from '../dados-teste/fixtures/configuracoes.mjs'
import { MARCADOR_FERIADO } from '../dados-teste/fixtures/feriados.mjs'
import {
  CARTORIO,
  CONTADORES_PADRAO,
  conferirDominio,
  LOGINS,
  LOGINS_PESSOAS,
  sqlCorpo,
  sqlGuarda,
  TABELAS_ESVAZIAR,
} from './plano.mjs'

const lit = (s) => `'${String(s).replaceAll("'", "''")}'`
const FERIADO_REAL = 'Feriado municipal (ensaio do limpador)'
const RAZAO_REAL = 'Prime Ensaio Real Ltda'

function criarLoginsDaPrime(dominio) {
  return `insert into auth.users (id, instance_id, aud, role, email)
select gen_random_uuid(), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', u || '@' || ${lit(dominio)}
from unnest(array[${LOGINS_PESSOAS.map(lit).join(', ')}]) u;
insert into public.pessoas (nome, tipo, perfil, usuario, user_id)
select 'Ensaio ' || u, 'INT'::public.tipo_pessoa, 'coordenacao'::public.perfil, u,
  (select id from auth.users where email = u || '@' || ${lit(dominio)})
from unnest(array[${LOGINS_PESSOAS.map(lit).join(', ')}]) u;
`
}

function bordas() {
  const c = CONFIGURACAO_TESTE
  return `-- Feriado verdadeiro (sem a marca de teste): fica.
insert into public.feriados_extras (data, nome) values ('2031-03-05', ${lit(FERIADO_REAL)});
-- Configuração: razão social já editada por alguém (fica); o resto ainda com o valor de teste (sai).
update public.configuracao_empresa set cnpj = ${lit(c.cnpj)}, razao_social = ${lit(RAZAO_REAL)},
  chave_pix = ${lit(c.chave_pix)}, tipo_chave_pix = ${lit(c.tipo_chave_pix)}, titular_pix = ${lit(c.titular_pix)},
  preco_apostila = ${c.preco_apostila}, preco_reconhecimento_firma = ${c.preco_reconhecimento_firma}
where id;
-- Contadores acima do valor combinado: a limpeza volta para baixo.
update public.contadores set ultimo = ultimo + 100000;
-- Pessoa mantida (rls.coordenacao) apontando para uma pessoa que sai (equipe de teste sem login).
update public.pessoas set senha_redefinida_por = (select id from public.pessoas where id_legado = 'teste:eq-02')
where usuario = 'rls.coordenacao';
do $bordas$
begin
  if not exists (select 1 from public.pessoas where usuario = 'rls.coordenacao' and senha_redefinida_por is not null) then
    raise exception 'FALHOU: o ensaio não conseguiu montar a pessoa mantida apontando para removida.';
  end if;
end $bordas$;
`
}

function conferirDepois(dominio) {
  const guarda = sqlGuarda({ dominio, aceito: 0 })
  return `do $confere$
declare
  v_n bigint;
  v_t text;
  v_ok boolean;
begin
  foreach v_t in array array[${TABELAS_ESVAZIAR.map(lit).join(', ')}] loop
    execute format('select count(*) from public.%I', v_t) into v_n;
    if v_n <> 0 then raise exception 'FALHOU: a tabela % ficou com % linha(s).', v_t, v_n; end if;
  end loop;
  select count(*) into v_n from public.pessoas;
  if v_n <> ${LOGINS.length} then raise exception 'FALHOU: ficaram % pessoas (esperado ${LOGINS.length}).', v_n; end if;
  select count(*) into v_n from public.pessoas where usuario = any (array[${LOGINS.map(lit).join(', ')}]);
  if v_n <> ${LOGINS.length} then raise exception 'FALHOU: só % pessoas dos 12 logins ficaram.', v_n; end if;
  if not exists (select 1 from public.feriados_extras where nome = ${lit(FERIADO_REAL)}) then
    raise exception 'FALHOU: o feriado verdadeiro saiu.';
  end if;
  if exists (select 1 from public.feriados_extras where starts_with(nome, ${lit(MARCADOR_FERIADO)})) then
    raise exception 'FALHOU: sobrou feriado de teste.';
  end if;
  if not exists (
    select 1 from public.configuracao_empresa
    where id and cnpj is null and razao_social = ${lit(RAZAO_REAL)} and chave_pix is null and tipo_chave_pix is null
      and titular_pix is null and preco_apostila = ${CARTORIO.apostila.real}
      and preco_reconhecimento_firma = ${CARTORIO.firma.real}
  ) then
    raise exception 'FALHOU: a configuração não ficou como o esperado.';
  end if;
  if (select ultimo from public.contadores where tipo = 'orcamento') <> ${CONTADORES_PADRAO.orcamento}
     or (select ultimo from public.contadores where tipo = 'job') <> ${CONTADORES_PADRAO.job} then
    raise exception 'FALHOU: os contadores não voltaram ao valor combinado.';
  end if;
  if exists (select 1 from public.pessoas where usuario = 'rls.coordenacao' and senha_redefinida_por is not null) then
    raise exception 'FALHOU: a chave para a pessoa removida não foi anulada.';
  end if;
  select count(*) into v_n from public.pessoas where origem = 'prototipo';
  if v_n <> ${LOGINS_PESSOAS.length} then raise exception 'FALHOU: % pessoas com a marca de origem.', v_n; end if;
  if exists (
    select 1 from pg_trigger g join pg_class c on c.oid = g.tgrelid
    where c.relnamespace = 'public'::regnamespace and not g.tgisinternal and g.tgenabled = 'D'
  ) then
    raise exception 'FALHOU: ficou gatilho desligado.';
  end if;
  -- A segunda execução recusa pela marca de origem.
  v_ok := false;
  begin
    execute $g$
${guarda}
$g$;
  exception when others then
    v_ok := sqlerrm like 'PARADA:%protótipo%';
  end;
  if not v_ok then raise exception 'FALHOU: a segunda execução não foi recusada pela marca de origem.'; end if;
end $confere$;
`
}

/**
 * Os ensaios: { nome, sql, espera } — espera 'tudo certo' (passa) ou uma expressão que a recusa precisa trazer.
 * Todos começam por begin e terminam em rollback.
 */
export function ensaiosDaLimpeza({ dominio }) {
  const d = conferirDominio(dominio)
  if (!d) throw new Error('Domínio de login inválido no ensaio do limpador.')
  const embrulho = (partes) => `begin;\n${partes.join('\n')}\nselect 'tudo certo' as resultado;\nrollback;\n`
  const autoriaDePessoa = `insert into public.auditoria (tabela, registro_id, acao, papel, usuario_auth)
values ('clientes', 'ensaio', 'insert', 'authenticated', (select id from auth.users where email = ${lit(`fernanda@${d}`)}));
`
  return [
    {
      nome: 'limpeza completa (bordas do plano)',
      sql: embrulho([criarLoginsDaPrime(d), bordas(), `${sqlGuarda({ dominio: d })};`, sqlCorpo(), conferirDepois(d)]),
      espera: 'tudo certo',
    },
    {
      nome: 'login a menos',
      sql: embrulho([`${sqlGuarda({ dominio: d })};`]),
      espera: /PARADA: faltam 3 dos 12 logins/,
    },
    {
      nome: 'registro criado por login de pessoa',
      sql: embrulho([criarLoginsDaPrime(d), autoriaDePessoa, `${sqlGuarda({ dominio: d })};`]),
      espera: /PARADA: 1 registro\(s\) ou arquivo\(s\) criados por login de pessoa/,
    },
    {
      nome: 'registro criado por login de pessoa, aceito com o número exato',
      sql: embrulho([criarLoginsDaPrime(d), autoriaDePessoa, `${sqlGuarda({ dominio: d, aceito: 1 })};`]),
      espera: 'tudo certo',
    },
  ]
}
