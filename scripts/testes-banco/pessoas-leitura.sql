-- Teste de quem lê o cadastro de pessoas (T-152, Parte A) contra o banco descartável do CI (npm run teste:banco).
-- Tudo roda numa transação que termina em ROLLBACK: nada fica gravado.
--
--   npx supabase db query -f scripts/testes-banco/pessoas-leitura.sql
--
-- Usa as pessoas de teste `rls:*` (npm run rls:preparar) e uma pessoa externa qualquer da homologação. Se algo
-- estiver errado, o script para com "FALHOU: ..."; se tudo passar, devolve "tudo certo". Confere: coordenação,
-- comercial e financeiro leem todas as pessoas (com contato e observações); o executor lê só a própria linha e nada
-- dos colegas nem dos externos; executor com acesso desativado, sem perfil, coordenação desativada e visitante não
-- leem nada; inserção e alteração continuam só da coordenação.

begin;

create function public._t_uid(p text) returns uuid language sql security definer set search_path = public as $$
  select user_id from public.pessoas where id_legado = 'rls:' || p
$$;
create function public._t_pessoa(p text) returns uuid language sql security definer set search_path = public as $$
  select id from public.pessoas where id_legado = 'rls:' || p
$$;
create function public._t_como(p text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', public._t_uid(p), 'role', 'authenticated')::text, true);
  set local role authenticated;
end $$;
create function public._t_anonimo() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '', true);
  set local role anon;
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
-- Quantas linhas o papel atual enxerga.
create function public._t_conta(p_sql text) returns text language plpgsql as $$
declare v bigint;
begin
  execute 'select count(*) from (' || p_sql || ') x' into v;
  return v::text;
end $$;
-- Quantas linhas o comando alterou (com a RLS do papel atual).
create function public._t_afeta(p_sql text) returns text language plpgsql as $$
declare v bigint;
begin
  execute p_sql;
  get diagnostics v = row_count;
  return v::text;
end $$;
grant execute on function public._t_uid(text), public._t_pessoa(text), public._t_como(text), public._t_anonimo(),
  public._t_erra(text, text), public._t_igual(text, text, text), public._t_conta(text),
  public._t_afeta(text) to public;

do $teste$
declare
  v_com   uuid := public._t_pessoa('comercial');
  v_exec  uuid := public._t_pessoa('executor');
  v_fin   uuid := public._t_pessoa('financeiro');
  v_ext   uuid;
  v_total text;
  v_p     text;
begin
  if v_com is null or v_exec is null or v_fin is null or public._t_uid('executor') is null then
    raise exception 'FALHOU: pessoas de teste rls:* ausentes (npm run rls:preparar)';
  end if;
  select id into v_ext from public.pessoas where tipo = 'EXT' limit 1;
  if v_ext is null then
    raise exception 'FALHOU: nenhuma pessoa externa na homologação (npm run dados-teste)';
  end if;
  -- Contato e observação inventados (desfeitos no fim), para conferir que o executor não os lê.
  update public.pessoas set email = 'colega@exemplo.invalid', telefone = '+5500000000001', obs = 'obs-de-teste'
  where id in (v_com, v_ext);
  v_total := (select count(*)::text from public.pessoas);

  -- 1. Coordenação, comercial e financeiro leem todas as pessoas, com contato e observações ---------------------------
  foreach v_p in array array['coordenacao', 'comercial', 'financeiro'] loop
    perform public._t_como(v_p);
    perform public._t_igual(v_p || ' lê todas as pessoas', public._t_conta('select 1 from public.pessoas'), v_total);
    perform public._t_igual(v_p || ' lê o contato do colega e do externo',
      public._t_conta(format($$select 1 from public.pessoas
        where id in (%L, %L) and email is not null and telefone is not null and obs is not null$$, v_com, v_ext)), '2');
    perform public._t_igual(v_p || ' lê a linha do executor',
      public._t_conta(format('select 1 from public.pessoas where id = %L', v_exec)), '1');
    reset role;
  end loop;

  -- 2. Executor: só a própria linha -------------------------------------------------------------------------------------
  perform public._t_como('executor');
  perform public._t_igual('executor lê só 1 linha', public._t_conta('select 1 from public.pessoas'), '1');
  perform public._t_igual('a linha é a dele',
    public._t_conta(format('select 1 from public.pessoas where id = %L', v_exec)), '1');
  perform public._t_igual('executor não lê o colega da equipe',
    public._t_conta(format('select email, telefone, obs from public.pessoas where id = %L', v_com)), '0');
  perform public._t_igual('executor não lê o externo',
    public._t_conta(format('select email, telefone, obs from public.pessoas where id = %L', v_ext)), '0');
  perform public._t_igual('nenhum contato de outra pessoa',
    public._t_conta($$select 1 from public.pessoas where email = 'colega@exemplo.invalid' or obs = 'obs-de-teste'$$), '0');
  -- O que o sistema lê para o executor continua funcionando: o próprio login e a marca da função.
  perform public._t_igual('login do executor acha o próprio cadastro',
    public._t_conta($$select id, nome, perfil from public.pessoas where user_id = auth.uid()$$), '1');
  perform public._t_igual('perfil_atual do executor', public.perfil_atual()::text, 'executor');
  -- Alterar continua só da coordenação (nem a própria linha).
  perform public._t_igual('executor não altera a própria linha',
    public._t_afeta(format($$update public.pessoas set obs = 'mudou' where id = %L$$, v_exec)), '0');
  perform public._t_erra('delete from public.pessoas', 'permission denied');
  reset role;

  -- 3. Comercial e financeiro leem, mas não alteram ------------------------------------------------------------------
  foreach v_p in array array['comercial', 'financeiro'] loop
    perform public._t_como(v_p);
    perform public._t_igual(v_p || ' não altera pessoa',
      public._t_afeta(format($$update public.pessoas set obs = 'mudou' where id = %L$$, v_ext)), '0');
    reset role;
  end loop;

  -- 4. Sem acesso: coordenação desativada e visitante -----------------------------------------------------------------
  perform public._t_como('inativo');
  perform public._t_igual('coordenação desativada não lê', public._t_conta('select 1 from public.pessoas'), '0');
  reset role;
  perform public._t_anonimo();
  perform public._t_erra('select 1 from public.pessoas', 'permission denied');
  reset role;

  -- 5. Executor com o acesso desativado pela coordenação: nada ----------------------------------------------------------
  -- As mudanças de preparo rodam sem login (como script), para os gatilhos de `pessoas` não as tomarem como do executor.
  perform set_config('request.jwt.claims', '', true);
  update public.pessoas set login_desativado_em = now() where id = v_exec;
  perform public._t_como('executor');
  perform public._t_igual('executor com acesso desativado não lê', public._t_conta('select 1 from public.pessoas'), '0');
  reset role;
  perform set_config('request.jwt.claims', '', true);
  update public.pessoas set login_desativado_em = null where id = v_exec;

  -- 6. Login sem perfil (sem acesso ao sistema): nada, nem a própria linha ----------------------------------------------
  update public.pessoas set perfil = null where id = v_exec;
  perform public._t_como('executor');
  perform public._t_igual('login sem perfil não lê', public._t_conta('select 1 from public.pessoas'), '0');
  reset role;
  perform set_config('request.jwt.claims', '', true);
  update public.pessoas set perfil = 'executor' where id = v_exec;

  -- 7. Privilégios não mudaram ----------------------------------------------------------------------------------------
  perform public._t_igual('anon sem acesso à tabela',
    (has_table_privilege('anon', 'public.pessoas', 'select') or has_table_privilege('anon', 'public.pessoas', 'insert')
     or has_table_privilege('anon', 'public.pessoas', 'update'))::text, 'false');
  perform public._t_igual('authenticated lê, grava e altera, nunca apaga',
    (has_table_privilege('authenticated', 'public.pessoas', 'select')
     and has_table_privilege('authenticated', 'public.pessoas', 'insert')
     and has_table_privilege('authenticated', 'public.pessoas', 'update')
     and not has_table_privilege('authenticated', 'public.pessoas', 'delete'))::text, 'true');
end
$teste$;

select 'tudo certo' as resultado;

rollback;
