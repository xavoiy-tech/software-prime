-- Teste de comportamento do registro de exportações (T-103) contra o banco descartável do CI (npm run teste:banco).
-- Tudo roda numa transação que termina em ROLLBACK: nada fica gravado.
--
--   npx supabase db query -f scripts/testes-banco/exportacoes.sql
--
-- Usa as pessoas de teste `rls:*` (npm run rls:preparar). Confere: quem registra (coordenação e financeiro; comercial,
-- executor, desativados e visitante não), que a pessoa gravada é sempre a de quem chama, conjunto fora da lista,
-- conjunto vazio e número de linhas inválido, que o financeiro não registra "etapas-e-partes" (só a coordenação lê
-- etapas, T-125), leitura só da coordenação e que ninguém grava, altera ou apaga direto.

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
create function public._t_anonimo() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '', true);
  set local role anon;
end $$;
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
create function public._t_conta(p_sql text) returns text language plpgsql as $$
declare v bigint;
begin
  execute 'select count(*) from (' || p_sql || ') x' into v;
  return v::text;
end $$;
-- Quantos registros a pessoa fez de um conjunto (como dono do banco, sem RLS).
create function public._t_exportacoes_de(p_pessoa uuid, p_conjunto text) returns text
language sql security definer set search_path = public as $$
  select count(*)::text from public.exportacoes where pessoa_id = p_pessoa and conjunto = p_conjunto
$$;
grant execute on function public._t_uid(text), public._t_como(text), public._t_anonimo(),
  public._t_erra(text, text), public._t_igual(text, text, text), public._t_conta(text),
  public._t_exportacoes_de(uuid, text) to public;

do $teste$
declare
  v_coord   uuid;
  v_com     uuid;
  v_fin     uuid;
  v_exec    uuid;
  v_inativo uuid;
  r         public.exportacoes;
begin
  select id into v_coord from public.pessoas where id_legado = 'rls:coordenacao';
  select id into v_com from public.pessoas where id_legado = 'rls:comercial';
  select id into v_fin from public.pessoas where id_legado = 'rls:financeiro';
  select id into v_exec from public.pessoas where id_legado = 'rls:executor';
  select id into v_inativo from public.pessoas where id_legado = 'rls:inativo';
  if v_coord is null or v_com is null or v_fin is null or v_exec is null or v_inativo is null then
    raise exception 'FALHOU: pessoas de teste rls:* ausentes (npm run rls:preparar)';
  end if;

  -- 1. Coordenação e financeiro registram, sempre em nome de quem chama -----------------------------------------------
  perform public._t_como('coordenacao');
  perform public.registrar_exportacao('clientes', 12);
  reset role;
  select * into r from public.exportacoes where pessoa_id = v_coord and conjunto = 'clientes' order by criado_em desc limit 1;
  perform public._t_igual('pessoa gravada é quem chamou', r.pessoa_id::text, v_coord::text);
  perform public._t_igual('linhas', r.linhas::text, '12');
  perform public._t_igual('criado_em preenchido', (r.criado_em is not null)::text, 'true');

  perform public._t_como('financeiro');
  perform public.registrar_exportacao('a-pagar', 0);
  reset role;
  select * into r from public.exportacoes where pessoa_id = v_fin and conjunto = 'a-pagar' order by criado_em desc limit 1;
  perform public._t_igual('financeiro registra em nome dele', r.pessoa_id::text, v_fin::text);
  perform public._t_igual('zero linhas é aceito', r.linhas::text, '0');

  -- Mais de 1000 linhas (a leitura é paginada) também é um número válido
  perform public._t_como('coordenacao');
  perform public.registrar_exportacao('jobs', 2500);
  reset role;
  perform public._t_igual('2500 linhas', (select linhas::text from public.exportacoes
    where pessoa_id = v_coord and conjunto = 'jobs' order by criado_em desc limit 1), '2500');

  -- A coordenação registra o conjunto que só ela lê
  perform public._t_como('coordenacao');
  perform public.registrar_exportacao('etapas-e-partes', 3);
  reset role;
  perform public._t_igual('coordenação registra etapas e partes', public._t_exportacoes_de(v_coord, 'etapas-e-partes'), '1');

  -- 2. Recusas --------------------------------------------------------------------------------------------------------
  perform public._t_como('comercial');
  perform public._t_erra($$select public.registrar_exportacao('clientes', 1)$$, '[42501]');
  reset role;
  perform public._t_como('executor');
  perform public._t_erra($$select public.registrar_exportacao('clientes', 1)$$, '[42501]');
  reset role;
  perform public._t_como('inativo');
  perform public._t_erra($$select public.registrar_exportacao('clientes', 1)$$, '[42501]');
  reset role;
  perform public._t_anonimo();
  perform public._t_erra($$select public.registrar_exportacao('clientes', 1)$$, 'permission denied');
  reset role;
  perform public._t_igual('comercial não registrou', public._t_exportacoes_de(v_com, 'clientes'), '0');
  perform public._t_igual('executor não registrou', public._t_exportacoes_de(v_exec, 'clientes'), '0');
  perform public._t_igual('desativado não registrou', public._t_exportacoes_de(v_inativo, 'clientes'), '0');

  -- Login desativado: sem permissão
  update public.pessoas set login_desativado_em = now() where id = v_fin;
  perform public._t_como('financeiro');
  perform public._t_erra($$select public.registrar_exportacao('clientes', 1)$$, '[42501]');
  reset role;
  update public.pessoas set login_desativado_em = null where id = v_fin;

  -- Dado inválido
  perform public._t_como('coordenacao');
  perform public._t_erra($$select public.registrar_exportacao('qualquer-coisa', 1)$$, 'exportacoes_conjunto');
  perform public._t_erra($$select public.registrar_exportacao('', 1)$$, 'Conjunto da exportação vazio');
  perform public._t_erra($$select public.registrar_exportacao('  ', 1)$$, 'Conjunto da exportação vazio');
  perform public._t_erra($$select public.registrar_exportacao(null, 1)$$, 'Conjunto da exportação vazio');
  perform public._t_erra($$select public.registrar_exportacao('clientes', -1)$$, 'Número de linhas da exportação inválido');
  perform public._t_erra($$select public.registrar_exportacao('clientes', null)$$, 'Número de linhas da exportação inválido');
  reset role;

  -- O financeiro não registra o conjunto que só a coordenação lê
  perform public._t_como('financeiro');
  perform public._t_erra($$select public.registrar_exportacao('etapas-e-partes', 1)$$, '[42501]');
  reset role;
  perform public._t_igual('financeiro não registrou etapas e partes', public._t_exportacoes_de(v_fin, 'etapas-e-partes'), '0');

  -- 3. Leitura: só a coordenação --------------------------------------------------------------------------------------
  perform public._t_como('coordenacao');
  perform public._t_igual('coordenação lê', (public._t_conta('select 1 from public.exportacoes') <> '0')::text, 'true');
  reset role;
  perform public._t_como('comercial');
  perform public._t_igual('comercial não vê', public._t_conta('select 1 from public.exportacoes'), '0');
  reset role;
  perform public._t_como('financeiro');
  perform public._t_igual('financeiro não vê nem o que ele mesmo baixou', public._t_conta('select 1 from public.exportacoes'), '0');
  reset role;
  perform public._t_como('executor');
  perform public._t_igual('executor não vê', public._t_conta('select 1 from public.exportacoes'), '0');
  reset role;
  perform public._t_como('inativo');
  perform public._t_igual('pessoa desativada não vê', public._t_conta('select 1 from public.exportacoes'), '0');
  reset role;
  perform public._t_anonimo();
  perform public._t_erra('select 1 from public.exportacoes', 'permission denied');
  reset role;

  -- 4. Ninguém grava, altera ou apaga direto (nem a coordenação) --------------------------------------------------
  perform public._t_como('coordenacao');
  perform public._t_erra(
    format($$insert into public.exportacoes (pessoa_id, conjunto, linhas) values (%L, 'clientes', 1)$$, v_coord),
    'permission denied');
  perform public._t_erra($$update public.exportacoes set linhas = 0$$, 'permission denied');
  perform public._t_erra('delete from public.exportacoes', 'permission denied');
  perform public._t_erra('truncate public.exportacoes', 'permission denied');
  reset role;

  -- 5. Privilégios ---------------------------------------------------------------------------------------------------
  perform public._t_igual('anon sem nenhum acesso à tabela',
    (has_table_privilege('anon', 'public.exportacoes', 'select') or has_table_privilege('anon', 'public.exportacoes', 'insert'))::text,
    'false');
  perform public._t_igual('authenticated só lê a tabela',
    (has_table_privilege('authenticated', 'public.exportacoes', 'select')
     and not has_table_privilege('authenticated', 'public.exportacoes', 'insert')
     and not has_table_privilege('authenticated', 'public.exportacoes', 'update')
     and not has_table_privilege('authenticated', 'public.exportacoes', 'delete'))::text, 'true');
  perform public._t_igual('só authenticated executa registrar_exportacao',
    (has_function_privilege('authenticated', 'public.registrar_exportacao(text,integer)', 'execute')
     and not has_function_privilege('anon', 'public.registrar_exportacao(text,integer)', 'execute')
     and not has_function_privilege('service_role', 'public.registrar_exportacao(text,integer)', 'execute'))::text,
    'true');
end
$teste$;

select 'tudo certo' as resultado;

rollback;
