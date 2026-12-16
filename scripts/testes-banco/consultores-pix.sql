-- Teste de comportamento da tabela aposentada `consultores_pix` (T-175, R3; criada na T-121, parte B) contra a
-- HOMOLOGAÇÃO. Tudo roda numa transação que termina em ROLLBACK: nada fica gravado.
--
--   npx supabase db query --remote=yunoqldzhsbqcoqgvmji -f scripts/testes-banco/consultores-pix.sql
--
-- Usa as pessoas de teste `rls:*` (npm run rls:preparar). Se algo estiver errado, o script para com "FALHOU: ...";
-- se tudo passar, devolve "tudo certo". Confere o desenho depois da aposentadoria: só a coordenação lê (comercial,
-- financeiro, executor, pessoa desativada e visitante não); ninguém grava (nem a coordenação); ninguém apaga; as
-- linhas que já existiam continuam lá (a migração não apaga nada); a auditoria segue guardando só o nome do campo.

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
  v_coord uuid := public._t_pessoa('coordenacao');
begin
  if v_com is null or v_exec is null or v_fin is null or v_coord is null then
    raise exception 'FALHOU: pessoas de teste rls:* ausentes (npm run rls:preparar)';
  end if;
  -- Linha de teste, posta pelo dono do banco (ninguém mais consegue gravar). Desfeita no ROLLBACK.
  delete from public.consultores_pix where pessoa_id in (v_com, v_exec, v_fin, v_coord);
  insert into public.consultores_pix (pessoa_id, tipo_chave_pix, chave_pix)
  values (v_com, 'aleatoria', 'chave-inventada-0001');

  -- 1. Só a coordenação lê ---------------------------------------------------------------------------------------------
  perform public._t_como('coordenacao');
  perform public._t_igual('coordenação lê', public._t_conta(format('select 1 from public.consultores_pix where pessoa_id = %L', v_com)), '1');
  reset role;
  perform public._t_como('comercial');
  perform public._t_igual('comercial não lê', public._t_conta('select 1 from public.consultores_pix'), '0');
  reset role;
  perform public._t_como('financeiro');
  perform public._t_igual('financeiro não lê', public._t_conta('select 1 from public.consultores_pix'), '0');
  reset role;
  perform public._t_como('executor');
  perform public._t_igual('executor não lê', public._t_conta('select 1 from public.consultores_pix'), '0');
  reset role;
  perform public._t_como('inativo');
  perform public._t_igual('pessoa desativada não lê', public._t_conta('select 1 from public.consultores_pix'), '0');
  reset role;
  perform public._t_anonimo();
  perform public._t_erra('select 1 from public.consultores_pix', 'permission denied');
  reset role;

  -- 2. Ninguém grava, nem a coordenação (sem privilégio de inserir e alterar) -------------------------------------------
  perform public._t_como('coordenacao');
  perform public._t_erra(format($$insert into public.consultores_pix (pessoa_id, tipo_chave_pix, chave_pix)
    values (%L, 'email', 'a@exemplo.invalid')$$, v_exec), 'permission denied');
  perform public._t_erra(format($$update public.consultores_pix set chave_pix = 'outra', tipo_chave_pix = 'email' where pessoa_id = %L$$, v_com),
    'permission denied');
  reset role;
  perform public._t_como('comercial');
  perform public._t_erra(format($$insert into public.consultores_pix (pessoa_id, tipo_chave_pix, chave_pix)
    values (%L, 'email', 'a@exemplo.invalid')$$, v_fin), 'permission denied');
  perform public._t_erra(format($$update public.consultores_pix set chave_pix = 'outra', tipo_chave_pix = 'email' where pessoa_id = %L$$, v_com),
    'permission denied');
  reset role;
  perform public._t_como('financeiro');
  perform public._t_erra(format($$update public.consultores_pix set chave_pix = 'outra', tipo_chave_pix = 'email' where pessoa_id = %L$$, v_com),
    'permission denied');
  reset role;
  perform public._t_como('executor');
  perform public._t_erra(format($$update public.consultores_pix set chave_pix = 'outra', tipo_chave_pix = 'email' where pessoa_id = %L$$, v_com),
    'permission denied');
  reset role;
  perform public._t_anonimo();
  perform public._t_erra(format($$update public.consultores_pix set chave_pix = 'x' where pessoa_id = %L$$, v_com), 'permission denied');
  reset role;
  perform public._t_igual('chave guardada segue a mesma',
    (select chave_pix from public.consultores_pix where pessoa_id = v_com), 'chave-inventada-0001');

  -- 3. Ninguém apaga ---------------------------------------------------------------------------------------------------
  perform public._t_como('coordenacao');
  perform public._t_erra('delete from public.consultores_pix', 'permission denied');
  perform public._t_erra('truncate public.consultores_pix', 'permission denied');
  reset role;

  -- 4. A regra de "só equipe interna" e a auditoria continuam valendo para o dono do banco ------------------------------
  perform public._t_erra($$insert into public.consultores_pix (pessoa_id, tipo_chave_pix, chave_pix)
    values ('00000000-0000-0000-0000-000000000000', 'email', 'a@exemplo.invalid')$$, 'Só pessoa da equipe interna');
  update public.consultores_pix set chave_pix = 'chave-inventada-0002' where pessoa_id = v_com;
  perform public._t_igual('auditoria registrou a mudança',
    (select (count(*) >= 1)::text from public.auditoria where tabela = 'consultores_pix' and registro_id = v_com::text), 'true');
  perform public._t_igual('auditoria sem antes nem depois',
    (select count(*)::text from public.auditoria where tabela = 'consultores_pix' and (antes is not null or depois is not null)), '0');
  perform public._t_igual('nenhuma chave aparece na auditoria',
    (select count(*)::text from public.auditoria
      where tabela = 'consultores_pix' and (to_jsonb(auditoria)::text like '%chave-inventada%' or to_jsonb(auditoria)::text like '%exemplo.invalid%')), '0');

  -- 5. Privilégios ----------------------------------------------------------------------------------------------------
  perform public._t_igual('anon sem nenhum acesso à tabela',
    (has_table_privilege('anon', 'public.consultores_pix', 'select') or has_table_privilege('anon', 'public.consultores_pix', 'insert')
     or has_table_privilege('anon', 'public.consultores_pix', 'update'))::text, 'false');
  perform public._t_igual('authenticated só lê',
    (has_table_privilege('authenticated', 'public.consultores_pix', 'select')
     and not has_table_privilege('authenticated', 'public.consultores_pix', 'insert')
     and not has_table_privilege('authenticated', 'public.consultores_pix', 'update')
     and not has_table_privilege('authenticated', 'public.consultores_pix', 'delete'))::text, 'true');
  perform public._t_igual('chave de serviço só lê',
    (has_table_privilege('service_role', 'public.consultores_pix', 'select')
     and not has_table_privilege('service_role', 'public.consultores_pix', 'insert')
     and not has_table_privilege('service_role', 'public.consultores_pix', 'delete'))::text, 'true');
  perform public._t_igual('função do gatilho não executável por quem entra',
    (has_function_privilege('authenticated', 'public.consultores_pix_valida()', 'execute'))::text, 'false');

  -- 6. A tabela segue guardando linhas (a migração não apaga nada) ----------------------------------------------------
  perform public._t_igual('a tabela segue guardando as linhas',
    (select (count(*) >= 1)::text from public.consultores_pix), 'true');
end
$teste$;

select 'tudo certo' as resultado;

rollback;
