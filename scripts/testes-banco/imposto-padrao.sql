-- Teste de comportamento do banco do imposto padrão (T-168, parte 2) contra o banco descartável do CI (npm run teste:banco). Tudo roda numa transação que
-- termina em ROLLBACK: nada fica gravado.
--
--   npx supabase db query -f scripts/testes-banco/imposto-padrao.sql
--
-- Usa as pessoas de teste `rls:*` (npm run rls:preparar). Confere: a coluna nunca vazia (not null, default 18);
-- privilégios (o app não grava a coluna direto, só pela função); salvar_imposto_padrao (quem pode, cada recusa com as
-- frases de lerImpostoPadrao, a versão lida ao abrir, gravar o mesmo não toca na linha, o contexto da auditoria).
-- As comparações de verdadeiro/falso usam `case`, independentes do formato do booleano em texto. Se algo estiver
-- errado, o script para com "FALHOU: ..."; se tudo passar, devolve "tudo certo".

begin;

create function public._t_uid(p text) returns uuid language sql security definer set search_path = public as $$
  select user_id from public.pessoas where id_legado = 'rls:' || p
$$;
create function public._t_como(p text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', public._t_uid(p), 'role', 'authenticated')::text, true);
  set local role authenticated;
end $$;
-- Executa o comando e confirma que deu erro com o texto (ou o código) esperado.
create function public._t_erra(p_sql text, p_esperado text) returns void language plpgsql as $$
declare v text;
begin
  begin
    execute p_sql;
  exception when others then
    v := sqlerrm || ' [' || sqlstate || ']';
  end;
  if v is null then
    raise exception 'FALHOU: esperava erro "%" em: %', p_esperado, p_sql;
  end if;
  if position(p_esperado in v) = 0 then
    raise exception 'FALHOU: erro diferente em: %  |  veio: %  |  esperava: %', p_sql, v, p_esperado;
  end if;
end $$;
create function public._t_igual(p_nome text, p_obtido text, p_esperado text) returns void language plpgsql as $$
begin
  if p_obtido is distinct from p_esperado then
    raise exception 'FALHOU: % | esperava % | veio %', p_nome, p_esperado, p_obtido;
  end if;
end $$;
-- Verdadeiro/falso como 'sim'/'nao' (não depende de o booleano virar 't' ou 'true').
create function public._t_sn(p boolean) returns text language sql immutable as $$
  select case when p is null then 'nulo' when p then 'sim' else 'nao' end
$$;
-- O imposto gravado, como texto com 2 casas ('18.00'), lido sem a RLS.
create function public._t_pct() returns text language sql security definer set search_path = public as $$
  select to_char(imposto_padrao_pct, 'FM990.00') from public.configuracao_empresa where id
$$;
grant execute on function public._t_uid(text), public._t_como(text), public._t_erra(text, text),
  public._t_igual(text, text, text), public._t_sn(boolean), public._t_pct() to public;

do $teste$
declare
  v_f       text := 'public.salvar_imposto_padrao(numeric, numeric)';
  v_txt     text;
  v_r       jsonb;
  v_ctid    text;
  v_audit   integer;
  v_atual   numeric;
begin
  if (select count(*) from public.pessoas where id_legado in ('rls:coordenacao', 'rls:comercial', 'rls:financeiro',
      'rls:executor', 'rls:inativo')) < 5 then
    raise exception 'FALHOU: pessoas de teste rls:* ausentes (npm run rls:preparar)';
  end if;

  -- 0. A coluna e os privilégios ---------------------------------------------------------------------------------------------
  perform public._t_igual('imposto padrão not null', public._t_sn((select attnotnull from pg_attribute
    where attrelid = 'public.configuracao_empresa'::regclass and attname = 'imposto_padrao_pct')), 'sim');
  -- O default avaliado (o texto da expressão pode vir com ou sem conversão de tipo).
  select pg_get_expr(d.adbin, d.adrelid) into v_txt from pg_attrdef d
    join pg_attribute a on a.attrelid = d.adrelid and a.attnum = d.adnum
    where d.adrelid = 'public.configuracao_empresa'::regclass and a.attname = 'imposto_padrao_pct';
  perform public._t_igual('há default', public._t_sn(v_txt is not null), 'sim');
  execute format('select (%s)::numeric', v_txt) into v_atual;
  perform public._t_igual('default 18', to_char(v_atual, 'FM990.00'), '18.00');
  perform public._t_igual('nunca vazio', public._t_sn(public._t_pct() is not null), 'sim');
  perform public._t_erra('update public.configuracao_empresa set imposto_padrao_pct = null where id', '23502');
  perform public._t_igual('authenticated não grava a coluna direto', public._t_sn(
    has_column_privilege('authenticated', 'public.configuracao_empresa', 'imposto_padrao_pct', 'update')), 'nao');
  perform public._t_igual('os outros campos continuam com o grant', public._t_sn(
    has_column_privilege('authenticated', 'public.configuracao_empresa', 'moeda_precos', 'update')), 'sim');
  perform public._t_igual('authenticated executa', public._t_sn(has_function_privilege('authenticated', v_f, 'execute')), 'sim');
  perform public._t_igual('anon não executa', public._t_sn(has_function_privilege('anon', v_f, 'execute')), 'nao');
  perform public._t_igual('service_role não executa', public._t_sn(has_function_privilege('service_role', v_f, 'execute')), 'nao');
  perform public._t_igual('a assinatura antiga de salvar_financeiro_job saiu', public._t_sn(
    to_regprocedure('public.salvar_financeiro_job(uuid, numeric, date, text, boolean, text, text, timestamptz)') is null), 'sim');
  perform public._t_igual('a assinatura nova de salvar_financeiro_job existe', public._t_sn(
    to_regprocedure('public.salvar_financeiro_job(uuid, date, text, boolean, text, text, timestamptz)') is not null), 'sim');

  -- Ponto de partida conhecido: 18%.
  update public.configuracao_empresa set imposto_padrao_pct = 18 where id;

  -- 1. Update direto pelo app: recusado até para a coordenação -------------------------------------------------------------
  perform public._t_como('coordenacao');
  perform public._t_erra('update public.configuracao_empresa set imposto_padrao_pct = 10 where id', '[42501]');
  reset role;
  perform public._t_igual('o update direto não gravou', public._t_pct(), '18.00');

  -- 2. Quem pode ------------------------------------------------------------------------------------------------------------
  foreach v_txt in array array['comercial', 'executor', 'inativo'] loop
    perform public._t_como(v_txt);
    perform public._t_erra('select public.salvar_imposto_padrao(16, 18)', 'Você não tem permissão para mudar o imposto. [42501]');
    reset role;
  end loop;
  -- Sem login (anônimo): nem executa a função.
  perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
  set local role anon;
  perform public._t_erra('select public.salvar_imposto_padrao(16, 18)', '[42501]');
  reset role;
  perform public._t_igual('as recusas de permissão não gravaram', public._t_pct(), '18.00');

  -- 3. Recusas do valor (mesmas frases de lerImpostoPadrao) ------------------------------------------------------------------
  perform public._t_como('financeiro');
  perform public._t_erra('select public.salvar_imposto_padrao(null, 18)', 'Informe o imposto.');
  perform public._t_erra('select public.salvar_imposto_padrao(-1, 18)', 'O imposto não pode ser negativo.');
  perform public._t_erra('select public.salvar_imposto_padrao(100.5, 18)', 'O imposto vai de 0 a 100.');
  perform public._t_erra('select public.salvar_imposto_padrao(6.255, 18)', 'Use no máximo 2 casas decimais.');
  reset role;
  perform public._t_igual('as recusas do valor não gravaram', public._t_pct(), '18.00');

  -- 4. Versão lida ao abrir (duas pessoas) -----------------------------------------------------------------------------------
  perform public._t_como('coordenacao');
  perform public._t_erra('select public.salvar_imposto_padrao(16, 17)',
    'O imposto foi alterado por outra pessoa. Feche e abra de novo. [PT409]');
  perform public._t_erra('select public.salvar_imposto_padrao(16, null)', '[PT409]');
  reset role;
  perform public._t_igual('a recusa da versão não gravou', public._t_pct(), '18.00');

  -- 5. Gravar: financeiro e coordenação -------------------------------------------------------------------------------------
  perform public._t_como('financeiro');
  v_r := public.salvar_imposto_padrao(16, 18);
  reset role;
  perform public._t_igual('o financeiro grava', public._t_pct(), '16.00');
  perform public._t_igual('a resposta traz o novo', to_char((v_r ->> 'imposto_padrao_pct')::numeric, 'FM990.00'), '16.00');
  perform public._t_igual('a resposta traz atualizado_em', public._t_sn(v_r ? 'atualizado_em'), 'sim');
  perform public._t_igual('auditoria com o de → para no contexto', (select count(*)::text from public.auditoria
    where tabela = 'configuracao_empresa' and em >= now() and contexto = 'imposto padrão: 18,00% → 16,00%'), '1');
  perform public._t_igual('a auditoria continua sem valores', public._t_sn(exists (select 1 from public.auditoria
    where tabela = 'configuracao_empresa' and em >= now() and contexto = 'imposto padrão: 18,00% → 16,00%'
      and (antes is not null or depois is not null))), 'nao');

  perform public._t_como('coordenacao');
  v_r := public.salvar_imposto_padrao(6.25, 16);
  reset role;
  perform public._t_igual('a coordenação grava, com 2 casas', public._t_pct(), '6.25');
  perform public._t_como('coordenacao');
  perform public.salvar_imposto_padrao(0, 6.25);
  reset role;
  perform public._t_igual('zero vale', public._t_pct(), '0.00');
  perform public._t_como('financeiro');
  perform public.salvar_imposto_padrao(100, 0);
  reset role;
  perform public._t_igual('cem vale', public._t_pct(), '100.00');

  -- 6. Gravar o mesmo não toca na linha --------------------------------------------------------------------------------------
  -- now() não muda dentro da transação: a prova é a posição física da linha (todo update grava uma versão nova).
  select ctid::text into v_ctid from public.configuracao_empresa where id;
  select count(*) into v_audit from public.auditoria where tabela = 'configuracao_empresa';
  perform public._t_como('financeiro');
  v_r := public.salvar_imposto_padrao(100.00, 100);
  reset role;
  perform public._t_igual('valor igual não grava a linha',
    (select ctid::text from public.configuracao_empresa where id), v_ctid);
  perform public._t_igual('valor igual não entra na auditoria',
    (select count(*) from public.auditoria where tabela = 'configuracao_empresa')::text, v_audit::text);

  -- 7. A leitura: o executor não lê a configuração; o comercial lê o imposto ----------------------------------------------------
  perform public._t_como('executor');
  perform public._t_igual('executor não lê', (select count(*)::text from public.configuracao_empresa), '0');
  reset role;
  perform public._t_como('comercial');
  select imposto_padrao_pct into v_atual from public.configuracao_empresa where id;
  reset role;
  perform public._t_igual('comercial lê o imposto', to_char(v_atual, 'FM990.00'), '100.00');

  -- 8. O percentual das notas antigas (T-197): copiado do padrão na migração; o sistema não altera --------------------------------
  perform public._t_igual('percentual das notas antigas nunca vazio', public._t_sn((select attnotnull from pg_attribute
    where attrelid = 'public.configuracao_empresa'::regclass and attname = 'imposto_notas_antigas_pct')), 'sim');
  perform public._t_igual('authenticated não grava o percentual das notas antigas', public._t_sn(
    has_column_privilege('authenticated', 'public.configuracao_empresa', 'imposto_notas_antigas_pct', 'update')), 'nao');
  perform public._t_como('coordenacao');
  perform public._t_erra('update public.configuracao_empresa set imposto_notas_antigas_pct = 10 where id', '[42501]');
  reset role;
  -- As trocas do padrão acima (16, 6,25, 0 e 100) não mexeram nele.
  perform public._t_igual('mudar o imposto padrão não muda o das notas antigas',
    (select to_char(imposto_notas_antigas_pct, 'FM990.00') from public.configuracao_empresa where id), '18.00');
end $teste$;

select 'tudo certo' as resultado;

rollback;
