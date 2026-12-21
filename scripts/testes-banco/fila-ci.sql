-- Teste de comportamento da fila dos testes de homologação do CI (T-141) contra o banco descartável do CI (npm run teste:banco).
-- Tudo roda numa transação que termina em ROLLBACK: nada fica gravado (a fila real, se houver gente nela, não é afetada).
--
--   npx supabase db query -f scripts/testes-banco/fila-ci.sql
--
-- Usa as pessoas de teste `rls:*` (npm run rls:preparar). Se algo estiver errado, o script para com "FALHOU: ...";
-- se tudo passar, devolve "tudo certo". Confere: ordem de chegada, primeiro da fila executa e os outros esperam,
-- pedido repetido não duplica, sair libera a vez para o próximo, vaga que sai e volta vai para o fim, expiração de
-- quem espera sem sinal (3 min) e de quem executa demais (25 min), sair sem vaga não dá erro, identificação inválida,
-- só a coordenação ativa chama, e a tabela não tem acesso direto para ninguém.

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
grant execute on function public._t_uid(text), public._t_como(text), public._t_anonimo(),
  public._t_erra(text, text), public._t_igual(text, text, text), public._t_conta(text) to public;

do $teste$
declare
  v_n text;
begin
  -- Isola o teste de uma fila real: dentro desta transação, tudo que estava aberto é dado como terminado.
  update public.ci_fila set terminou_em = clock_timestamp() where terminou_em is null;

  -- 1. Ordem de chegada --------------------------------------------------------------------------------------------
  perform public._t_como('coordenacao');
  perform public._t_igual('A, a primeira, executa', public.ci_fila_vez('teste-A')::text, '0');
  perform public._t_igual('B espera 1', public.ci_fila_vez('teste-B')::text, '1');
  perform public._t_igual('C espera 2', public.ci_fila_vez('teste-C')::text, '2');
  perform public._t_igual('A repetindo continua com a vez', public.ci_fila_vez('teste-A')::text, '0');
  perform public._t_igual('B repetindo continua em 1', public.ci_fila_vez('teste-B')::text, '1');
  reset role;
  perform public._t_igual('pedido repetido não duplica vaga',
    (select count(*) from public.ci_fila where execucao like 'teste-%')::text, '3');

  -- 2. Sair libera a vez, na ordem ----------------------------------------------------------------------------------
  perform public._t_como('coordenacao');
  perform public.ci_fila_sair('teste-A');
  perform public._t_igual('B executa depois de A sair', public.ci_fila_vez('teste-B')::text, '0');
  perform public._t_igual('C passa a ter 1 na frente', public.ci_fila_vez('teste-C')::text, '1');
  perform public.ci_fila_sair('teste-A'); -- de novo: sem erro
  perform public.ci_fila_sair('teste-que-nao-existe'); -- sem vaga: sem erro
  reset role;

  -- 3. Quem sai e volta vai para o fim da fila ----------------------------------------------------------------------
  perform public._t_como('coordenacao');
  perform public._t_igual('A volta e espera 2 (B executa, C espera)', public.ci_fila_vez('teste-A')::text, '2');
  perform public._t_igual('C continua na frente de A', public.ci_fila_vez('teste-C')::text, '1');
  reset role;

  -- 4. Expiração de quem espera sem sinal por 3 minutos -----------------------------------------------------------
  update public.ci_fila set visto_em = clock_timestamp() - interval '10 minutes' where execucao = 'teste-C';
  perform public._t_como('coordenacao');
  perform public._t_igual('A sobe para 1 quando C some', public.ci_fila_vez('teste-A')::text, '1');
  reset role;
  perform public._t_igual('C expirou (terminou_em preenchido)',
    (select (terminou_em is not null)::text from public.ci_fila where execucao = 'teste-C'), 'true');

  -- 5. Expiração de quem executa há mais de 25 minutos ------------------------------------------------------------
  update public.ci_fila set iniciou_em = clock_timestamp() - interval '30 minutes' where execucao = 'teste-B';
  perform public._t_como('coordenacao');
  perform public._t_igual('A executa quando B passa do tempo', public.ci_fila_vez('teste-A')::text, '0');
  reset role;
  perform public._t_igual('B perdeu a vaga',
    (select (terminou_em is not null)::text from public.ci_fila where execucao = 'teste-B'), 'true');
  -- Quem perdeu a vaga e pede de novo entra no fim, atrás de quem executa
  perform public._t_como('coordenacao');
  perform public._t_igual('B volta e espera 1', public.ci_fila_vez('teste-B')::text, '1');
  perform public.ci_fila_sair('teste-A');
  perform public.ci_fila_sair('teste-B');
  reset role;
  select count(*)::text into v_n from public.ci_fila where terminou_em is null;
  perform public._t_igual('nenhuma vaga aberta no fim', v_n, '0');

  -- 6. Identificação inválida -----------------------------------------------------------------------------------------
  perform public._t_como('coordenacao');
  perform public._t_erra($$select public.ci_fila_vez('')$$, 'Identificação da execução inválida');
  perform public._t_erra($$select public.ci_fila_vez('   ')$$, 'Identificação da execução inválida');
  perform public._t_erra($$select public.ci_fila_vez(null)$$, 'Identificação da execução inválida');
  perform public._t_erra(format($$select public.ci_fila_vez(%L)$$, repeat('x', 121)), 'Identificação da execução inválida');
  perform public._t_erra($$select public.ci_fila_sair('')$$, 'Identificação da execução inválida');
  perform public._t_erra($$select public.ci_fila_sair(null)$$, 'Identificação da execução inválida');
  reset role;

  -- 7. Só a coordenação ativa chama ------------------------------------------------------------------------------------
  perform public._t_como('comercial');
  perform public._t_erra($$select public.ci_fila_vez('teste-X')$$, '[42501]');
  perform public._t_erra($$select public.ci_fila_sair('teste-X')$$, '[42501]');
  reset role;
  perform public._t_como('financeiro');
  perform public._t_erra($$select public.ci_fila_vez('teste-X')$$, '[42501]');
  reset role;
  perform public._t_como('executor');
  perform public._t_erra($$select public.ci_fila_vez('teste-X')$$, '[42501]');
  perform public._t_erra($$select public.ci_fila_sair('teste-X')$$, '[42501]');
  reset role;
  perform public._t_como('inativo');
  perform public._t_erra($$select public.ci_fila_vez('teste-X')$$, '[42501]');
  reset role;
  perform public._t_anonimo();
  perform public._t_erra($$select public.ci_fila_vez('teste-X')$$, 'permission denied');
  perform public._t_erra($$select public.ci_fila_sair('teste-X')$$, 'permission denied');
  reset role;
  perform public._t_igual('recusas não criaram vaga',
    (select count(*) from public.ci_fila where execucao = 'teste-X')::text, '0');

  -- 8. A tabela não tem acesso direto para ninguém ----------------------------------------------------------------
  perform public._t_como('coordenacao');
  perform public._t_erra('select 1 from public.ci_fila', 'permission denied');
  perform public._t_erra($$insert into public.ci_fila (execucao) values ('teste-direto')$$, 'permission denied');
  perform public._t_erra($$update public.ci_fila set terminou_em = now()$$, 'permission denied');
  perform public._t_erra('delete from public.ci_fila', 'permission denied');
  reset role;
  perform public._t_anonimo();
  perform public._t_erra('select 1 from public.ci_fila', 'permission denied');
  reset role;

  -- 9. Privilégios -----------------------------------------------------------------------------------------------------
  perform public._t_igual('anon e authenticated sem acesso à tabela',
    (not has_table_privilege('anon', 'public.ci_fila', 'select')
     and not has_table_privilege('authenticated', 'public.ci_fila', 'select')
     and not has_table_privilege('authenticated', 'public.ci_fila', 'insert')
     and not has_table_privilege('authenticated', 'public.ci_fila', 'update')
     and not has_table_privilege('authenticated', 'public.ci_fila', 'delete'))::text, 'true');
  perform public._t_igual('chave de serviço também sem acesso à tabela',
    (not has_table_privilege('service_role', 'public.ci_fila', 'select')
     and not has_table_privilege('service_role', 'public.ci_fila', 'insert')
     and not has_table_privilege('service_role', 'public.ci_fila', 'update')
     and not has_table_privilege('service_role', 'public.ci_fila', 'delete'))::text, 'true');
  perform public._t_igual('só authenticated executa as funções da fila',
    (has_function_privilege('authenticated', 'public.ci_fila_vez(text)', 'execute')
     and has_function_privilege('authenticated', 'public.ci_fila_sair(text)', 'execute')
     and not has_function_privilege('anon', 'public.ci_fila_vez(text)', 'execute')
     and not has_function_privilege('anon', 'public.ci_fila_sair(text)', 'execute')
     and not has_function_privilege('service_role', 'public.ci_fila_vez(text)', 'execute')
     and not has_function_privilege('service_role', 'public.ci_fila_sair(text)', 'execute'))::text, 'true');
  perform public._t_igual('a tabela tem RLS ligada',
    (select relrowsecurity::text from pg_class where oid = 'public.ci_fila'::regclass), 'true');
end
$teste$;

select 'tudo certo' as resultado;

rollback;
