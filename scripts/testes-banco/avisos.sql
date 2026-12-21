-- Teste de comportamento dos avisos (T-61) contra o banco descartável do CI (npm run teste:banco).
-- Tudo roda numa transação que termina em ROLLBACK: nada fica gravado.
--
--   npx supabase db query -f scripts/testes-banco/avisos.sql
--
-- Usa as pessoas de teste `rls:*` (npm run rls:preparar) e dois jobs que já existem na homologação (npm run
-- dados-teste). Se algo estiver errado, o script para com "FALHOU: ..."; se tudo passar, devolve "tudo certo".
-- Confere: avisar (uma linha por pessoa, sem repetir; externo, inativo e login desativado pulados; quem agiu não
-- recebe; valor nunca para executor e nada gravado; valor e moeda juntos; parte de outro job; dados e texto),
-- o gatilho (só lido_em, uma vez; nada apaga), marcar_avisos_lidos, meus_avisos (80, 200, ordem, executor sem valor,
-- rótulos, p_pessoa_id só da coordenação) e os privilégios. O Realtime fica fora (precisa de duas sessões).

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
-- Quantos avisos da marca (texto) existem para a pessoa (como dono do banco).
create function public._t_marca(p_texto text) returns text language sql security definer set search_path = public as $$
  select count(*)::text from public.avisos where texto = p_texto
$$;
grant execute on function public._t_uid(text), public._t_como(text), public._t_anonimo(),
  public._t_erra(text, text), public._t_igual(text, text, text), public._t_conta(text), public._t_marca(text) to public;

do $teste$
declare
  v_coord  uuid;
  v_com    uuid;
  v_fin    uuid;
  v_exec   uuid;
  v_inativo uuid;
  v_ext    uuid;
  v_job1   uuid;
  v_job2   uuid;
  v_parte2 uuid;
  v_n      integer;
  v_total_fin integer;
  v_id     uuid;
  v_id_coord uuid;
  v_ids    uuid[];
  v_i      integer;
  v_antes  timestamptz;
  v_json   jsonb;
begin
  select id into v_coord from public.pessoas where id_legado = 'rls:coordenacao';
  select id into v_com from public.pessoas where id_legado = 'rls:comercial';
  select id into v_fin from public.pessoas where id_legado = 'rls:financeiro';
  select id into v_exec from public.pessoas where id_legado = 'rls:executor';
  select id into v_inativo from public.pessoas where id_legado = 'rls:inativo';
  if v_coord is null or v_com is null or v_fin is null or v_exec is null or v_inativo is null then
    raise exception 'FALHOU: pessoas de teste rls:* ausentes (npm run rls:preparar)';
  end if;
  select id into v_ext from public.pessoas where tipo = 'EXT' and ativo and perfil is null order by id limit 1;
  if v_ext is null then raise exception 'FALHOU: nenhum executor externo na homologação (npm run dados-teste)'; end if;
  -- um job ativo (com número) com parte e outro job diferente. Ativo: a homologação também tem jobs com a
  -- aprovação desfeita (sem número), deixados pelo teste de concorrência da aprovação (T-63).
  select e.job_id, p.id into v_job2, v_parte2
  from public.job_etapa_partes p join public.job_etapas e on e.id = p.etapa_id
  join public.jobs j on j.id = e.job_id
  where j.aprovacao_desfeita_em is null
  order by p.id limit 1;
  select id into v_job1 from public.jobs where id <> v_job2 order by id limit 1;
  if v_job1 is null or v_job2 is null then raise exception 'FALHOU: faltam jobs na homologação (npm run dados-teste)'; end if;

  -- 1. Uma linha por pessoa: perfil + a mesma pessoa por nome não repete -----------------------------------------
  select count(*) into v_total_fin from public.pessoas
    where ativo and login_desativado_em is null and perfil = 'financeiro';
  v_n := public.avisar('aprovado', p_job_id := v_job1, p_pessoas := array[v_fin, v_fin], p_perfis := '{financeiro}',
                       p_texto := 'T61-a', p_valor := 10.5, p_moeda := 'BRL');
  perform public._t_igual('devolve quantos criou', v_n::text, v_total_fin::text);
  perform public._t_igual('uma linha por pessoa', public._t_marca('T61-a'), v_total_fin::text);
  perform public._t_igual('uma só do financeiro de teste',
    (select count(*)::text from public.avisos where texto = 'T61-a' and pessoa_id = v_fin), '1');
  perform public._t_igual('criado_por nulo na chave de serviço',
    (select count(*)::text from public.avisos where texto = 'T61-a' and criado_por is not null), '0');

  -- 2. Externo, inativo e login desativado: pulados, sem erro ---------------------------------------------------------
  perform public._t_igual('externo e inativo',
    public.avisar('nota', p_job_id := v_job1, p_pessoas := array[v_ext, v_inativo], p_texto := 'T61-b')::text, '0');
  update public.pessoas set login_desativado_em = now() where id = v_com;
  perform public._t_igual('login desativado',
    public.avisar('nota', p_job_id := v_job1, p_pessoas := array[v_com], p_texto := 'T61-b')::text,
    '0');
  update public.pessoas set login_desativado_em = null where id = v_com;
  perform public._t_igual('nada gravado para quem não pode', public._t_marca('T61-b'), '0');
  perform public._t_igual('sem destinatário', public.avisar('nota')::text, '0');
  perform public._t_igual('nulos', public.avisar('nota', p_pessoas := null, p_perfis := null)::text, '0');

  -- 3. Quem agiu não recebe -----------------------------------------------------------------------------------------------
  v_n := public.avisar('concluido', p_job_id := v_job1, p_perfis := '{coordenacao}', p_sem_pessoa := v_coord,
                       p_texto := 'T61-c');
  perform public._t_igual('coordenação sem quem agiu',
    (select count(*)::text from public.avisos where texto = 'T61-c' and pessoa_id = v_coord), '0');
  perform public._t_igual('só o outro destinatário', public._t_marca('T61-c'), v_n::text);

  -- 4. Valor nunca para executor e nada gravado nem para os outros -------------------------------------------------------
  perform public._t_erra(
    format($f$select public.avisar('aprovado', p_pessoas := array[%L::uuid, %L::uuid], p_texto := 'T61-d',
            p_valor := 5, p_moeda := 'BRL')$f$, v_fin, v_exec),
    'executor');
  perform public._t_igual('nada gravado (valor e executor)', public._t_marca('T61-d'), '0');
  perform public.avisar('nota', p_pessoas := array[v_exec], p_texto := 'T61-e');   -- sem valor, executor recebe
  perform public._t_igual('executor recebe aviso sem valor', public._t_marca('T61-e'), '1');

  -- 5. Valor e moeda ----------------------------------------------------------------------------------------------------------
  perform public._t_igual('zero em BRL',
    public.avisar('aprovado', p_pessoas := array[v_fin], p_texto := 'T61-f', p_valor := 0, p_moeda := 'BRL')::text, '1');
  perform public._t_igual('zero em reais',
    public.avisar('aprovado', p_pessoas := array[v_fin], p_texto := 'T61-f', p_valor := 0, p_moeda := 'BRL')::text, '1');
  perform public._t_erra(format($f$select public.avisar('aprovado', p_pessoas := array[%L::uuid], p_valor := 1)$f$, v_fin),
    'valor e a moeda');
  perform public._t_erra(format($f$select public.avisar('aprovado', p_pessoas := array[%L::uuid], p_moeda := 'BRL')$f$, v_fin),
    'valor e a moeda');
  perform public._t_erra(
    format($f$select public.avisar('aprovado', p_pessoas := array[%L::uuid], p_valor := -1, p_moeda := 'BRL')$f$, v_fin),
    'negativo');

  -- 6. Job, parte, dados e texto --------------------------------------------------------------------------------------------
  perform public._t_erra(
    format($f$select public.avisar('nota', p_job_id := %L::uuid, p_parte_id := %L::uuid, p_pessoas := array[%L::uuid])$f$,
           v_job1, v_parte2, v_fin),
    'outro job');
  perform public._t_erra(
    format($f$select public.avisar('nota', p_job_id := '00000000-0000-0000-0000-000000000000', p_pessoas := array[%L::uuid])$f$, v_fin),
    'Job não encontrado');
  perform public._t_erra(
    format($f$select public.avisar('nota', p_parte_id := '00000000-0000-0000-0000-000000000000', p_pessoas := array[%L::uuid])$f$, v_fin),
    'Parte do job não encontrada');
  perform public._t_erra(
    format($f$select public.avisar('nota', p_pessoas := array[%L::uuid], p_dados := '[]'::jsonb)$f$, v_fin), 'objeto');
  perform public._t_erra(
    format($f$select public.avisar('nota', p_pessoas := array[%L::uuid], p_texto := '   ')$f$, v_fin), 'em branco');
  -- sem job, o job vem da parte
  perform public.avisar('nota', p_parte_id := v_parte2, p_pessoas := array[v_fin], p_texto := 'T61-g',
                        p_dados := '{"docs": 2}');
  perform public._t_igual('job preenchido pela parte',
    (select job_id::text from public.avisos where texto = 'T61-g'), v_job2::text);
  perform public._t_igual('dados guardados', (select dados ->> 'docs' from public.avisos where texto = 'T61-g'), '2');

  -- 7. Gatilho: só lido_em, uma vez; nada apaga ------------------------------------------------------------------------------
  select id into v_id from public.avisos where texto = 'T61-e';
  perform public._t_erra(format('update public.avisos set texto = ''x'' where id = %L', v_id), 'marcado como lido, uma vez');
  perform public._t_erra(format('update public.avisos set pessoa_id = %L where id = %L', v_fin, v_id),
    'marcado como lido, uma vez');
  perform public._t_erra(format('update public.avisos set texto = ''x'', lido_em = now() where id = %L', v_id),
    'não pode ser alterado');
  perform public._t_erra(format('update public.avisos set lido_em = null where id = %L', v_id), 'marcado como lido, uma vez');
  perform public._t_erra(format('delete from public.avisos where id = %L', v_id), 'não pode ser apagado');
  perform public._t_erra('truncate public.avisos', 'não pode ser apagado');
  update public.avisos set lido_em = now() where id = v_id;
  perform public._t_erra(format('update public.avisos set lido_em = now() + interval ''1 day'' where id = %L', v_id),
    'marcado como lido, uma vez');
  perform public._t_erra(format('update public.avisos set texto = ''x'', lido_em = now() where id = %L', v_id),
    'marcado como lido, uma vez');

  -- 8. Privilégios ---------------------------------------------------------------------------------------------------------------
  perform public._t_igual('autenticado lê', has_table_privilege('authenticated', 'public.avisos', 'SELECT')::text, 'true');
  perform public._t_igual('autenticado não insere', has_table_privilege('authenticated', 'public.avisos', 'INSERT')::text, 'false');
  perform public._t_igual('autenticado não altera', has_table_privilege('authenticated', 'public.avisos', 'UPDATE')::text, 'false');
  perform public._t_igual('autenticado não apaga', has_table_privilege('authenticated', 'public.avisos', 'DELETE')::text, 'false');
  perform public._t_igual('visitante não lê', has_table_privilege('anon', 'public.avisos', 'SELECT')::text, 'false');
  perform public._t_igual('serviço insere', has_table_privilege('service_role', 'public.avisos', 'INSERT')::text, 'true');
  perform public._t_igual('serviço só altera lido_em',
    has_column_privilege('service_role', 'public.avisos', 'lido_em', 'UPDATE')::text || has_column_privilege('service_role', 'public.avisos', 'texto', 'UPDATE')::text,
    'truefalse');
  perform public._t_igual('serviço não apaga', has_table_privilege('service_role', 'public.avisos', 'DELETE')::text, 'false');
  v_json := to_jsonb(array[
    has_function_privilege('authenticated', to_regprocedure('public.avisar(public.tipo_aviso, uuid, uuid, uuid[], public.perfil[], uuid, text, jsonb, numeric, public.moeda)'), 'EXECUTE'),
    has_function_privilege('anon', to_regprocedure('public.avisar(public.tipo_aviso, uuid, uuid, uuid[], public.perfil[], uuid, text, jsonb, numeric, public.moeda)'), 'EXECUTE'),
    has_function_privilege('authenticated', to_regprocedure('public.pessoas_por_perfil(public.perfil[])'), 'EXECUTE'),
    has_function_privilege('service_role', to_regprocedure('public.avisar(public.tipo_aviso, uuid, uuid, uuid[], public.perfil[], uuid, text, jsonb, numeric, public.moeda)'), 'EXECUTE'),
    has_function_privilege('anon', to_regprocedure('public.marcar_avisos_lidos(uuid[])'), 'EXECUTE'),
    has_function_privilege('anon', to_regprocedure('public.meus_avisos(integer, uuid)'), 'EXECUTE')
  ]);
  perform public._t_igual('execute das funções', v_json::text, '[false, false, false, true, false, false]');

  -- 9. Leitura por dono e inserção pela API ---------------------------------------------------------------------------------------
  perform public._t_como('comercial');
  perform public._t_igual('comercial não lê o do financeiro',
    public._t_conta(format('select 1 from public.avisos where pessoa_id = %L', v_fin)), '0');
  perform public._t_erra('insert into public.avisos (pessoa_id, tipo) values (gen_random_uuid(), ''nota'')', 'permission denied');
  perform public._t_erra('update public.avisos set lido_em = now()', 'permission denied');
  perform public._t_erra('delete from public.avisos', 'permission denied');
  perform public._t_erra('select public.avisar(''nota'')', 'permission denied');
  reset role;
  perform public._t_como('financeiro');
  perform public._t_igual('financeiro lê os seus',
    (public._t_conta(format('select 1 from public.avisos where pessoa_id = %L and texto like ''T61-%%''', v_fin)))::text,
    (select count(*)::text from public.avisos where pessoa_id = v_fin and texto like 'T61-%'));
  perform public._t_igual('financeiro não lê o do executor',
    public._t_conta(format('select 1 from public.avisos where pessoa_id = %L', v_exec)), '0');
  reset role;
  perform public._t_anonimo();
  perform public._t_erra('select count(*) from public.avisos', 'permission denied');
  perform public._t_erra('select public.meus_avisos()', 'permission denied');
  reset role;

  -- 10. marcar_avisos_lidos ---------------------------------------------------------------------------------------------------------
  select id into v_id_coord from public.avisos where texto = 'T61-a' and pessoa_id = v_coord;
  if v_id_coord is null then
    perform public.avisar('nota', p_pessoas := array[v_coord], p_texto := 'T61-h');
    select id into v_id_coord from public.avisos where texto = 'T61-h';
  end if;
  select count(*) into v_n from public.avisos where pessoa_id = v_fin and lido_em is null;
  perform public._t_como('financeiro');
  perform public._t_igual('id de outra pessoa não muda nada', public.marcar_avisos_lidos(array[v_id_coord])::text, '0');
  perform public._t_igual('lista vazia não marca', public.marcar_avisos_lidos('{}')::text, '0');
  perform public._t_igual('marca todos os seus', public.marcar_avisos_lidos()::text, v_n::text);
  perform public._t_igual('repetir devolve 0', public.marcar_avisos_lidos()::text, '0');
  reset role;
  perform public._t_igual('o de outra pessoa continua não lido',
    (select count(*)::text from public.avisos where id = v_id_coord and lido_em is null), '1');
  perform public._t_como('inativo');
  perform public._t_erra('select public.marcar_avisos_lidos()', 'Sem permissão');
  perform public._t_erra('select public.meus_avisos()', 'Sem permissão');
  reset role;

  -- 11. meus_avisos ---------------------------------------------------------------------------------------------------------------------
  for v_i in 1..85 loop
    insert into public.avisos (pessoa_id, tipo, job_id, texto, criado_em)
    values (v_fin, 'nota', v_job1, 'T61-lote', now() - make_interval(mins => v_i));
  end loop;
  -- um aviso com valor, que o financeiro vê e o executor não (inserido direto: avisar recusa valor para executor)
  insert into public.avisos (pessoa_id, tipo, job_id, texto, valor, moeda, criado_em)
  values (v_exec, 'aprovado', v_job1, 'T61-valor', 99.9, 'BRL', now());
  insert into public.avisos (pessoa_id, tipo, parte_id, job_id, texto, valor, moeda, criado_por, criado_em)
  values (v_fin, 'aprovado', v_parte2, v_job2, 'T61-rotulos', 7, 'BRL', v_coord, now() + interval '1 hour');

  perform public._t_como('financeiro');
  select count(*) into v_n from public.meus_avisos();
  perform public._t_igual('padrão 80', v_n::text, '80');
  select count(*) into v_n from public.meus_avisos(500);
  if v_n > 200 or v_n < 86 then raise exception 'FALHOU: pedir 500 devolveu % (esperava entre 86 e 200)', v_n; end if;
  select count(*) into v_n from public.meus_avisos(0);
  perform public._t_igual('limite mínimo 1', v_n::text, '1');
  -- do mais novo para o mais antigo
  perform public._t_igual('ordem decrescente',
    (select (count(*) filter (where criado_em < proximo))::text from (
       select criado_em, lead(criado_em) over (order by ordem) as proximo
       from (select criado_em, row_number() over () as ordem from public.meus_avisos(200)) t
     ) u),
    '0');
  perform public._t_igual('o mais novo vem primeiro', (select texto from public.meus_avisos(1)), 'T61-rotulos');
  -- rótulos
  perform public._t_igual('rótulos do job e do cliente',
    (select (m.job_numero = j.numero and m.orcamento_numero is not distinct from o.numero and m.cliente_nome = c.nome
             and m.etapa_cod = e.etapa_cod and m.criado_por_nome = pe.nome and m.valor = 7 and m.moeda = 'BRL')::text
     from public.meus_avisos(1) m
     join public.jobs j on j.id = m.job_id join public.orcamentos o on o.id = j.orcamento_id
     join public.clientes c on c.id = o.cliente_id
     join public.job_etapa_partes pt on pt.id = m.parte_id join public.job_etapas e on e.id = pt.etapa_id
     join public.pessoas pe on pe.id = m.criado_por),
    'true');
  -- p_pessoa_id de outra pessoa: só a coordenação
  perform public._t_erra(format('select public.meus_avisos(80, %L)', v_exec), 'Sem permissão');
  perform public._t_igual('pedir o próprio id é permitido',
    (select count(*)::text from public.meus_avisos(1, v_fin)), '1');
  reset role;

  perform public._t_como('executor');
  perform public._t_igual('executor sem valor',
    (select (valor is null and moeda is null)::text from public.meus_avisos() where texto = 'T61-valor'), 'true');
  reset role;
  perform public._t_como('coordenacao');
  perform public._t_igual('coordenação vê como o executor: sem valor',
    (select (valor is null and moeda is null)::text from public.meus_avisos(80, v_exec) where texto = 'T61-valor'), 'true');
  perform public._t_igual('coordenação vê como o financeiro: com valor',
    (select (valor = 7)::text from public.meus_avisos(1, v_fin)), 'true');
  perform public._t_igual('coordenação não lê direto o do financeiro',
    public._t_conta(format('select 1 from public.avisos where pessoa_id = %L', v_fin)), '0');
  reset role;
end
$teste$;

select 'tudo certo' as resultado;

rollback;
