-- Teste de comportamento do registro de erros (T-10 B) contra o banco descartável do CI (npm run teste:banco).
-- Tudo roda numa transação que termina em ROLLBACK: nada fica gravado.
--
--   npx supabase db query -f scripts/testes-banco/erros.sql
--
-- Usa as pessoas de teste `rls:*` (npm run rls:preparar). Se algo estiver errado, o script para com "FALHOU: ...";
-- se tudo passar, devolve "tudo certo". Confere: quem pode registrar (pessoa ativa; sem login, executor com login
-- desativado e pessoa desativada não), origem inválida e mensagem vazia, corte de cada texto nos limites, endereço sem
-- o que vem depois de ? ou #, limite de 30 por pessoa por hora (sem afetar outra pessoa), leitura só da coordenação,
-- e que ninguém grava, altera ou apaga direto na tabela.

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
-- Quantos registros a pessoa tem na última hora (janela do limite; como dono do banco, sem RLS).
create function public._t_erros_de(p_pessoa uuid) returns text language sql security definer set search_path = public as $$
  select count(*)::text from public.erros_sistema where pessoa_id = p_pessoa and criado_em > now() - interval '1 hour'
$$;
grant execute on function public._t_uid(text), public._t_como(text), public._t_anonimo(),
  public._t_erra(text, text), public._t_igual(text, text, text), public._t_conta(text),
  public._t_erros_de(uuid) to public;

do $teste$
declare
  v_coord   uuid;
  v_com     uuid;
  v_fin     uuid;
  v_exec    uuid;
  v_inativo uuid;
  v_antes   integer;
  v_i       integer;
  r         public.erros_sistema;
begin
  select id into v_coord from public.pessoas where id_legado = 'rls:coordenacao';
  select id into v_com from public.pessoas where id_legado = 'rls:comercial';
  select id into v_fin from public.pessoas where id_legado = 'rls:financeiro';
  select id into v_exec from public.pessoas where id_legado = 'rls:executor';
  select id into v_inativo from public.pessoas where id_legado = 'rls:inativo';
  if v_coord is null or v_com is null or v_fin is null or v_exec is null or v_inativo is null then
    raise exception 'FALHOU: pessoas de teste rls:* ausentes (npm run rls:preparar)';
  end if;

  -- 1. Registrar: cada perfil ativo grava o seu, com o texto cortado nos limites ------------------------------------
  perform public._t_como('coordenacao');
  perform public.registrar_erro('tela', '/orcamentos/123?cliente=Fulano#x', repeat('m', 600), repeat('c', 50),
    repeat('p', 5000), repeat('v', 50), repeat('n', 400));
  reset role;
  select * into r from public.erros_sistema where pessoa_id = v_coord order by criado_em desc, id limit 1;
  perform public._t_igual('pessoa gravada é quem chamou', r.pessoa_id::text, v_coord::text);
  perform public._t_igual('origem', r.origem, 'tela');
  perform public._t_igual('endereço sem ? e #', r.rota, '/orcamentos/123');
  perform public._t_igual('mensagem cortada em 500', length(r.mensagem)::text, '500');
  perform public._t_igual('código cortado em 40', length(r.codigo)::text, '40');
  perform public._t_igual('pilha cortada em 4000', length(r.pilha)::text, '4000');
  perform public._t_igual('versão cortada em 40', length(r.versao)::text, '40');
  perform public._t_igual('navegador cortado em 300', length(r.navegador)::text, '300');
  perform public._t_igual('criado_em preenchido', (r.criado_em is not null)::text, 'true');

  perform public._t_como('comercial');
  perform public.registrar_erro('leitura', '/jobs', 'falhou ao ler');
  reset role;
  perform public._t_como('financeiro');
  perform public.registrar_erro('gravacao', null, 'falhou ao gravar', '42501');
  reset role;
  perform public._t_como('executor');
  perform public.registrar_erro('navegador', '', 'erro solto');
  reset role;
  select * into r from public.erros_sistema where pessoa_id = v_exec order by criado_em desc, id limit 1;
  perform public._t_igual('só a mensagem é obrigatória', (r.codigo is null and r.pilha is null)::text, 'true');

  -- 2. Recusas --------------------------------------------------------------------------------------------------------
  perform public._t_como('coordenacao');
  perform public._t_erra($$select public.registrar_erro('invalida', '/x', 'msg')$$, 'Origem do erro inválida');
  perform public._t_erra($$select public.registrar_erro(null, '/x', 'msg')$$, 'Origem do erro inválida');
  perform public._t_erra($$select public.registrar_erro('tela', '/x', '')$$, 'Mensagem do erro vazia');
  perform public._t_erra($$select public.registrar_erro('tela', '/x', '   ')$$, 'Mensagem do erro vazia');
  perform public._t_erra($$select public.registrar_erro('tela', '/x', null)$$, 'Mensagem do erro vazia');
  reset role;
  -- Pessoa desativada (rls:inativo): sem permissão
  perform public._t_como('inativo');
  perform public._t_erra($$select public.registrar_erro('tela', '/x', 'msg')$$, '[42501]');
  reset role;
  -- Login desativado: sem permissão
  update public.pessoas set login_desativado_em = now() where id = v_com;
  perform public._t_como('comercial');
  perform public._t_erra($$select public.registrar_erro('tela', '/x', 'msg')$$, '[42501]');
  reset role;
  update public.pessoas set login_desativado_em = null where id = v_com;
  -- Sem login
  perform public._t_anonimo();
  perform public._t_erra($$select public.registrar_erro('tela', '/x', 'msg')$$, 'permission denied');
  reset role;
  -- Nada disso gravou
  perform public._t_igual('recusas não gravam (inativo)', public._t_erros_de(v_inativo), '0');

  -- 3. Limite: 30 por pessoa por hora; descarta em silêncio; não afeta outra pessoa --------------------------------
  select count(*) into v_antes from public.erros_sistema
    where pessoa_id = v_fin and criado_em > now() - interval '1 hour';
  if v_antes > 30 then raise exception 'FALHOU: a pessoa de teste já passou do limite (%)', v_antes; end if;
  perform public._t_como('financeiro');
  for v_i in 1..40 loop
    perform public.registrar_erro('tela', '/limite', 'repetida ' || v_i);
  end loop;
  reset role;
  perform public._t_igual('financeiro parou em 30 na hora', public._t_erros_de(v_fin), '30');
  -- Descartada em silêncio: a chamada além do limite não dá erro
  perform public._t_como('financeiro');
  perform public.registrar_erro('tela', '/limite', 'mais uma');
  reset role;
  perform public._t_igual('continua em 30', public._t_erros_de(v_fin), '30');
  select count(*) into v_antes from public.erros_sistema where pessoa_id = v_com and criado_em > now() - interval '1 hour';
  perform public._t_como('comercial');
  perform public.registrar_erro('tela', '/limite', 'outra pessoa');
  reset role;
  perform public._t_igual('outra pessoa não é afetada', public._t_erros_de(v_com), (v_antes + 1)::text);

  -- 4. Leitura: só a coordenação -----------------------------------------------------------------------------------
  perform public._t_como('coordenacao');
  perform public._t_igual('coordenação lê', (public._t_conta('select 1 from public.erros_sistema') <> '0')::text, 'true');
  reset role;
  perform public._t_como('comercial');
  perform public._t_igual('comercial não vê', public._t_conta('select 1 from public.erros_sistema'), '0');
  reset role;
  perform public._t_como('financeiro');
  perform public._t_igual('financeiro não vê', public._t_conta('select 1 from public.erros_sistema'), '0');
  reset role;
  perform public._t_como('executor');
  perform public._t_igual('executor não vê', public._t_conta('select 1 from public.erros_sistema'), '0');
  reset role;
  perform public._t_como('inativo');
  perform public._t_igual('pessoa desativada não vê', public._t_conta('select 1 from public.erros_sistema'), '0');
  reset role;
  perform public._t_anonimo();
  perform public._t_erra('select 1 from public.erros_sistema', 'permission denied');
  reset role;

  -- 5. Ninguém grava, altera ou apaga direto (nem a coordenação) -------------------------------------------------
  perform public._t_como('coordenacao');
  perform public._t_erra(
    format($$insert into public.erros_sistema (pessoa_id, origem, mensagem) values (%L, 'tela', 'direto')$$, v_coord),
    'permission denied');
  perform public._t_erra($$update public.erros_sistema set mensagem = 'alterada'$$, 'permission denied');
  perform public._t_erra('delete from public.erros_sistema', 'permission denied');
  perform public._t_erra('truncate public.erros_sistema', 'permission denied');
  reset role;

  -- 6. Privilégios ---------------------------------------------------------------------------------------------------
  perform public._t_igual('anon sem nenhum acesso à tabela',
    (has_table_privilege('anon', 'public.erros_sistema', 'select') or has_table_privilege('anon', 'public.erros_sistema', 'insert'))::text,
    'false');
  perform public._t_igual('authenticated só lê a tabela',
    (has_table_privilege('authenticated', 'public.erros_sistema', 'select')
     and not has_table_privilege('authenticated', 'public.erros_sistema', 'insert')
     and not has_table_privilege('authenticated', 'public.erros_sistema', 'update')
     and not has_table_privilege('authenticated', 'public.erros_sistema', 'delete'))::text, 'true');
  perform public._t_igual('chave de serviço só lê a tabela',
    (has_table_privilege('service_role', 'public.erros_sistema', 'select')
     and not has_table_privilege('service_role', 'public.erros_sistema', 'insert')
     and not has_table_privilege('service_role', 'public.erros_sistema', 'update')
     and not has_table_privilege('service_role', 'public.erros_sistema', 'delete'))::text, 'true');
  perform public._t_igual('só authenticated executa registrar_erro',
    (has_function_privilege('authenticated', 'public.registrar_erro(text,text,text,text,text,text,text)', 'execute')
     and not has_function_privilege('anon', 'public.registrar_erro(text,text,text,text,text,text,text)', 'execute')
     and not has_function_privilege('service_role', 'public.registrar_erro(text,text,text,text,text,text,text)', 'execute'))::text,
    'true');
end
$teste$;

select 'tudo certo' as resultado;

rollback;
