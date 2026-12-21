-- Teste da troca de senha (T-152, Partes C1/C2 e C4) contra o banco descartável do CI (npm run teste:banco).
-- Tudo roda numa transação que termina em ROLLBACK: nada fica gravado.
--
--   npx supabase db query -f scripts/testes-banco/senha-trocada.sql
--
-- Usa as pessoas de teste `rls:*` (npm run rls:preparar). Se algo estiver errado, o script para com "FALHOU: ...";
-- se tudo passar, devolve "tudo certo". Confere: a troca pela coordenação grava a data e quem trocou; o aviso
-- `senha_redefinida` vai só para a pessoa, com o nome de quem trocou e o instante (nunca a senha); quem troca a própria
-- senha não é avisado; autor que não é coordenação ativa é recusado; a troca pela própria pessoa grava ela como autora
-- e recusa acesso inativo; pelo app ninguém grava as colunas de login nem chama as funções (42501).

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
grant execute on function public._t_uid(text), public._t_pessoa(text), public._t_como(text), public._t_anonimo(),
  public._t_erra(text, text), public._t_igual(text, text, text) to public;

do $teste$
declare
  v_coord uuid := public._t_pessoa('coordenacao');
  v_com   uuid := public._t_pessoa('comercial');
  v_exec  uuid := public._t_pessoa('executor');
  v_inat  uuid := public._t_pessoa('inativo');
  v_nome  text;
  v_antes integer;
  v_aviso public.avisos%rowtype;
  v_p     text;
begin
  if v_coord is null or v_com is null or v_exec is null or v_inat is null then
    raise exception 'FALHOU: pessoas de teste rls:* ausentes (npm run rls:preparar)';
  end if;
  select nome into v_nome from public.pessoas where id = v_coord;
  perform set_config('request.jwt.claims', '', true);

  -- 1. Troca pela coordenação: data e autor ---------------------------------------------------------------------------
  perform public.login_registrar_senha(v_coord, v_exec);
  perform public._t_igual('autor gravado',
    (select senha_redefinida_por::text from public.pessoas where id = v_exec), v_coord::text);
  perform public._t_igual('data gravada',
    (select (senha_redefinida_em = now())::text from public.pessoas where id = v_exec), 'true');

  -- 2. Aviso à pessoa (C1) ---------------------------------------------------------------------------------------------
  v_antes := (select count(*) from public.avisos where tipo::text = 'senha_redefinida');
  perform public._t_igual('um aviso criado', public.login_avisar_senha_redefinida(v_coord, v_exec)::text, '1');
  select * into v_aviso from public.avisos where pessoa_id = v_exec and tipo::text = 'senha_redefinida'
  order by criado_em desc limit 1;
  perform public._t_igual('aviso só para a pessoa',
    (select count(*) - v_antes from public.avisos where tipo::text = 'senha_redefinida')::text, '1');
  perform public._t_igual('aviso sem job, texto e valor',
    (v_aviso.job_id is null and v_aviso.texto is null and v_aviso.valor is null)::text, 'true');
  perform public._t_igual('dados só com autor_nome e em',
    (select string_agg(k, ',' order by k) from jsonb_object_keys(v_aviso.dados) k), 'autor_nome,em');
  perform public._t_igual('nome de quem trocou', v_aviso.dados ->> 'autor_nome', v_nome);
  perform public._t_igual('nada de senha nos dados', (v_aviso.dados::text ~* 'senha|password')::text, 'false');

  -- Quem troca a própria senha (coordenação pela tela Acessos) não recebe aviso.
  v_antes := (select count(*) from public.avisos where tipo::text = 'senha_redefinida');
  perform public._t_igual('própria senha: nenhum aviso', public.login_avisar_senha_redefinida(v_coord, v_coord)::text, '0');
  perform public._t_igual('própria senha: nada gravado',
    (select count(*) - v_antes from public.avisos where tipo::text = 'senha_redefinida')::text, '0');

  -- Autor que não é coordenação ativa é recusado (comercial; coordenação desativada).
  perform public._t_erra(format('select public.login_avisar_senha_redefinida(%L, %L)', v_com, v_exec),
    'Só a coordenação gerencia os acessos.');
  perform public._t_erra(format('select public.login_avisar_senha_redefinida(%L, %L)', v_inat, v_exec),
    'Só a coordenação gerencia os acessos.');
  perform public._t_erra(format('select public.login_avisar_senha_redefinida(%L, null)', v_coord), 'Dados incompletos.');

  -- 3. Troca pela própria pessoa (C4) ---------------------------------------------------------------------------------
  perform public.login_registrar_propria_senha(v_com);
  perform public._t_igual('própria: autor é ela mesma',
    (select senha_redefinida_por::text from public.pessoas where id = v_com), v_com::text);
  perform public._t_erra(format('select public.login_registrar_propria_senha(%L)', v_inat), 'Seu acesso não está ativo.');
  update public.pessoas set login_desativado_em = now() where id = v_exec;
  perform public._t_erra(format('select public.login_registrar_propria_senha(%L)', v_exec), 'Seu acesso não está ativo.');
  update public.pessoas set login_desativado_em = null where id = v_exec;

  -- 4. Pelo app: ninguém grava as colunas nem chama as funções ---------------------------------------------------------
  perform public._t_como('coordenacao');
  perform public._t_erra(format('update public.pessoas set senha_redefinida_por = %L where id = %L', v_com, v_exec),
    'Login só pode ser alterado pela tela de Acessos.');
  reset role;
  foreach v_p in array array['coordenacao', 'comercial', 'financeiro', 'executor'] loop
    perform public._t_como(v_p);
    perform public._t_erra(format('select public.login_avisar_senha_redefinida(%L, %L)', v_coord, v_exec), '42501');
    perform public._t_erra(format('select public.login_registrar_propria_senha(%L)', public.pessoa_atual_id()), '42501');
    reset role;
  end loop;
  perform public._t_anonimo();
  perform public._t_erra(format('select public.login_avisar_senha_redefinida(%L, %L)', v_coord, v_exec), '42501');
  reset role;
end
$teste$;

select 'tudo certo' as resultado;

rollback;
