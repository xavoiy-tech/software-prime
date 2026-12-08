-- Teste de comportamento do aviso "disponível para você" (T-80: registrar_disponiveis) contra a HOMOLOGAÇÃO.
-- Tudo roda numa transação que termina em ROLLBACK: nada fica gravado.
--
--   npx supabase db query --remote=bmxhkptivwrtmfisieyi -f scripts/testes-banco/disponiveis.sql
--
-- Usa as pessoas de teste `rls:*` (npm run rls:preparar), um cliente e um executor externo da homologação (npm run
-- dados-teste). Se algo estiver errado, o script para com "FALHOU: ..."; se tudo passar, devolve "tudo certo".
-- Só há um executor de teste: a coordenação e o financeiro fazem o papel dos outros executores internos com acesso.
-- Duas chamadas ao mesmo tempo (a trava do job): concorrencia-trabalho.mjs (K6).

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
create function public._t_item(p_parte uuid, p_documento text default null) returns jsonb language sql as $$
  select jsonb_build_object('parte_id', p_parte, 'documento', p_documento)
$$;
create function public._t_chamada(p_job uuid, p_itens jsonb) returns text language sql as $$
  select format('select public.registrar_disponiveis(%L, %L)', p_job, p_itens)
$$;
-- Quantos avisos "disp" o job tem (lido como dono do banco).
create function public._t_conta(p_job uuid) returns text language sql security definer set search_path = public as $$
  select count(*)::text from public.avisos where job_id = p_job and tipo = 'disp'
$$;
-- O aviso "disp" da pessoa no job com a quantidade de chaves pedida (o teste não repete essa combinação).
create function public._t_aviso(p_job uuid, p_pessoa uuid, p_chaves integer) returns public.avisos
language sql security definer set search_path = public as $$
  select * from public.avisos
  where job_id = p_job and pessoa_id = p_pessoa and tipo = 'disp' and jsonb_array_length(dados -> 'chaves') = p_chaves
$$;
grant execute on function public._t_uid(text), public._t_como(text), public._t_anonimo(),
  public._t_erra(text, text), public._t_igual(text, text, text), public._t_item(uuid, text),
  public._t_chamada(uuid, jsonb), public._t_conta(uuid), public._t_aviso(uuid, uuid, integer) to public;

-- Job novo, num orçamento novo (sem gastar número).
create function public._t_novo_job(p_numero integer, p_cli uuid, p_moeda public.moeda, p_item out uuid,
  p_destino out uuid, p_job out uuid) language plpgsql as $$
declare
  v_orc uuid := gen_random_uuid(); v_op uuid := gen_random_uuid();
begin
  p_item := gen_random_uuid(); p_destino := gen_random_uuid(); p_job := gen_random_uuid();
  insert into public.orcamentos (id, numero_legado, cliente_id, moeda, total_manual, dispensa_minimo)
    values (v_orc, 'T80-' || v_orc, p_cli, p_moeda, 0, true);
  insert into public.orcamento_opcoes (id, orcamento_id, moeda, numero) values (v_op, v_orc, p_moeda, 1);
  insert into public.orcamento_itens (id, opcao_id, moeda, ordem, servico) values (p_item, v_op, p_moeda, 0, 'simples');
  insert into public.orcamento_item_destinos (id, item_id, moeda, ordem, preco_unitario)
    values (p_destino, p_item, p_moeda, 0, 0);
  insert into public.jobs (id, orcamento_id, opcao_id, numero) values (p_job, v_orc, v_op, p_numero);
end $$;
-- Etapa com uma parte; devolve a parte.
create function public._t_etapa(p_job uuid, p_item uuid, p_destino uuid, p_ordem integer, p_cod text, p_exec uuid)
returns uuid language plpgsql as $$
declare
  v_etapa uuid := gen_random_uuid(); v_parte uuid := gen_random_uuid();
begin
  insert into public.job_etapas (id, job_id, item_id, destino_id, cadeia, ordem, etapa_cod)
    values (v_etapa, p_job, p_item, p_destino, 1, p_ordem, p_cod);
  insert into public.job_etapa_partes (id, etapa_id, numero, executor_id) values (v_parte, v_etapa, 1, p_exec);
  return v_parte;
end $$;

do $teste$
declare
  v_exec uuid;  v_coord uuid;  v_com uuid;  v_fin uuid;  v_inativo uuid;  v_ext uuid;  v_cli uuid;
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  -- job A: tudo junto. job B: US$ de valor zero (stand by). job G: o executor de teste não tem parte.
  a record;  b record;  g record;  m record;
  v_trd uuid;  v_trd2 uuid := gen_random_uuid();  v_rev uuid;  v_fin_exec uuid;  v_removida uuid;  v_ext_p uuid;
  v_inativo_p uuid;  v_feita uuid;  v_sem uuid;  v_coord_p uuid;
  v_b uuid;  v_g uuid;  v_m uuid;  v_m_rev uuid;
  v_etrd uuid;  v_eb uuid;  v_e uuid;
  v_aviso public.avisos;
  v_itens jsonb;
  v_antes text;
  v_txt text;
  v_f text;
  n integer;
begin
  select id into v_exec from public.pessoas where id_legado = 'rls:executor';
  select id into v_coord from public.pessoas where id_legado = 'rls:coordenacao';
  select id into v_com from public.pessoas where id_legado = 'rls:comercial';
  select id into v_fin from public.pessoas where id_legado = 'rls:financeiro';
  select id into v_inativo from public.pessoas where id_legado = 'rls:inativo';
  if v_exec is null or v_coord is null or v_com is null or v_fin is null or v_inativo is null then
    raise exception 'FALHOU: pessoas de teste rls:* ausentes (npm run rls:preparar)';
  end if;
  select id into v_ext from public.pessoas where tipo = 'EXT' and ativo and perfil is null order by id limit 1;
  select id into v_cli from public.clientes order by criado_em, id limit 1;
  if v_ext is null or v_cli is null then
    raise exception 'FALHOU: falta cliente ou executor externo na homologação (npm run dados-teste)';
  end if;

  -- 0. Privilégios --------------------------------------------------------------------------------------------------
  v_f := 'public.registrar_disponiveis(uuid, jsonb)';
  perform public._t_igual('authenticated executa', has_function_privilege('authenticated', v_f, 'execute')::text, 'true');
  perform public._t_igual('anon não executa', has_function_privilege('anon', v_f, 'execute')::text, 'false');
  perform public._t_igual('service_role não executa', has_function_privilege('service_role', v_f, 'execute')::text, 'false');
  perform public._t_igual('ninguém grava em avisos direto',
    has_table_privilege('authenticated', 'public.avisos', 'insert, update, delete')::text, 'false');

  -- 1. Dados (dono do banco) ----------------------------------------------------------------------------------------
  select * into a from public._t_novo_job(999801, v_cli, 'BRL');
  v_trd := public._t_etapa(a.p_job, a.p_item, a.p_destino, 1, 'TRD', v_exec);
  select etapa_id into v_etrd from public.job_etapa_partes where id = v_trd;
  insert into public.job_etapa_partes (id, etapa_id, numero, executor_id) values (v_trd2, v_etrd, 2, v_exec);
  v_rev := public._t_etapa(a.p_job, a.p_item, a.p_destino, 2, 'REV', v_fin);
  v_fin_exec := public._t_etapa(a.p_job, a.p_item, a.p_destino, 3, 'FIN', v_exec);
  v_removida := public._t_etapa(a.p_job, a.p_item, a.p_destino, 4, 'DGR', v_exec);
  update public.job_etapas set removida_em = now()
    where id = (select etapa_id from public.job_etapa_partes where id = v_removida);
  v_ext_p := public._t_etapa(a.p_job, a.p_item, a.p_destino, 5, 'EDT', v_ext);
  v_inativo_p := public._t_etapa(a.p_job, a.p_item, a.p_destino, 6, 'CONF EDT', v_inativo);
  v_feita := public._t_etapa(a.p_job, a.p_item, a.p_destino, 7, 'PR SIM', v_exec);
  update public.job_etapa_partes set concluida_em = now(), concluida_por = v_exec where id = v_feita;
  v_sem := public._t_etapa(a.p_job, a.p_item, a.p_destino, 8, 'CERT', null);
  v_coord_p := public._t_etapa(a.p_job, a.p_item, a.p_destino, 9, 'FIN', v_coord);

  select * into b from public._t_novo_job(999802, v_cli, 'USD');
  v_b := public._t_etapa(b.p_job, b.p_item, b.p_destino, 1, 'TRD', v_exec);
  select etapa_id into v_eb from public.job_etapa_partes where id = v_b;
  select * into g from public._t_novo_job(999803, v_cli, 'BRL');
  v_g := public._t_etapa(g.p_job, g.p_item, g.p_destino, 1, 'TRD', v_coord);
  set constraints all immediate;
  set constraints all deferred;

  -- 2. Quem pode ------------------------------------------------------------------------------------------------------
  foreach v_txt in array array['comercial', 'financeiro', 'inativo', 'anonimo'] loop
    if v_txt = 'anonimo' then
      perform public._t_anonimo();
    else
      perform public._t_como(v_txt);
    end if;
    perform public._t_erra(public._t_chamada(a.p_job, jsonb_build_array(public._t_item(v_trd))), '[42501]');
    perform public._t_erra(public._t_chamada(gen_random_uuid(), '[]'), '[42501]');   -- antes de ler o job
    reset role;
  end loop;
  perform public._t_como('executor');
  perform public._t_erra(public._t_chamada(gen_random_uuid(), '[]'), 'Job não encontrado.');
  perform public._t_erra(public._t_chamada(g.p_job, jsonb_build_array(public._t_item(v_g))), '[42501]');
  reset role;
  perform public._t_como('coordenacao');
  perform public._t_erra(public._t_chamada(gen_random_uuid(), '[]'), 'Job não encontrado.');

  -- 3. Dados inválidos: nada é gravado ----------------------------------------------------------------------------
  perform public._t_erra(format('select public.registrar_disponiveis(%L, null)', a.p_job), 'Dados inválidos.');
  foreach v_txt in array array[
    '{}', '"x"', 'null', '["x"]', '[[]]', '[{}]', '[{"documento": null}]', '[{"parte_id": 1}]', '[{"parte_id": "x"}]'
  ] loop
    perform public._t_erra(public._t_chamada(a.p_job, v_txt::jsonb), 'Dados inválidos.');
  end loop;
  perform public._t_erra(public._t_chamada(a.p_job,
    jsonb_build_array(public._t_item(v_trd) || '{"texto": "oi"}')), 'Dados inválidos.');
  foreach v_txt in array array['1', '"1"', '"1234"', '"PC"', '"PC0"', '"pc1"', '"01\n"', '"R$ 10,00"', 'true'] loop
    perform public._t_erra(public._t_chamada(a.p_job,
      jsonb_build_array(jsonb_build_object('parte_id', v_trd, 'documento', v_txt::jsonb))), 'Dados inválidos.');
  end loop;
  perform public._t_erra(public._t_chamada(a.p_job,
    (select jsonb_agg(public._t_item(v_trd)) from generate_series(1, 201))), 'Dados inválidos.');
  -- Parte de outro job derruba a lista inteira.
  perform public._t_erra(public._t_chamada(a.p_job,
    jsonb_build_array(public._t_item(v_trd, '01'), public._t_item(v_g))), 'Dados inválidos.');
  perform public._t_igual('nada gravado nas recusas', public._t_conta(a.p_job), '0');

  -- 4. Ignorados: lista vazia, parte que não existe, concluída, sem executor, de etapa removida, externo, inativo e
  -- quem chamou.
  perform public._t_igual('lista vazia', public.registrar_disponiveis(a.p_job, '[]')::text, '0');
  perform public._t_igual('nada a avisar', public.registrar_disponiveis(a.p_job, jsonb_build_array(
    public._t_item(gen_random_uuid()), public._t_item(v_feita), public._t_item(v_sem), public._t_item(v_removida),
    public._t_item(v_ext_p), public._t_item(v_inativo_p), public._t_item(v_coord_p),
    jsonb_build_object('parte_id', v_feita)))::text, '0');   -- sem a chave documento também vale
  perform public._t_igual('nenhum aviso', public._t_conta(a.p_job), '0');

  -- 5. Um aviso por executor, juntando etapas e documentos ----------------------------------------------------------
  v_itens := jsonb_build_array(
    public._t_item(v_trd2, '02'), public._t_item(v_trd, '01'), public._t_item(v_trd, '01'),
    public._t_item(v_fin_exec, '01'), public._t_item(v_rev, 'PC1'),
    public._t_item(v_feita), public._t_item(v_sem), public._t_item(v_removida), public._t_item(v_ext_p),
    public._t_item(v_inativo_p), public._t_item(v_coord_p));
  perform public._t_igual('dois executores avisados', public.registrar_disponiveis(a.p_job, v_itens)::text, '2');
  reset role;
  perform public._t_igual('dois avisos no job', public._t_conta(a.p_job), '2');
  v_aviso := public._t_aviso(a.p_job, v_exec, 3);
  perform public._t_igual('executor: etapas, documentos sem repetir, sem parte (duas ou mais)',
    concat_ws(' | ', v_aviso.dados ->> 'etapa', v_aviso.dados -> 'documentos', v_aviso.parte_id is null,
      v_aviso.criado_por = v_coord, v_aviso.texto is null, v_aviso.valor is null, v_aviso.moeda is null),
    concat_ws(' | ', 'TRD, FIN', '["01", "02"]'::jsonb, true, true, true, true, true));
  perform public._t_igual('chaves: etapa|documento', (v_aviso.dados -> 'chaves' ? (v_etrd::text || '|01'))::text
    || (v_aviso.dados -> 'chaves' ? (v_etrd::text || '|02'))::text, 'truetrue');
  v_aviso := public._t_aviso(a.p_job, v_fin, 1);
  perform public._t_igual('uma parte só: aviso ligado a ela',
    concat_ws(' | ', v_aviso.dados ->> 'etapa', v_aviso.dados -> 'documentos', v_aviso.parte_id = v_rev),
    concat_ws(' | ', 'REV', '["PC1"]'::jsonb, true));
  perform public._t_igual('só as chaves previstas em dados',
    (select string_agg(k, ',' order by k) from jsonb_object_keys(v_aviso.dados) k), 'chaves,documentos,etapa');

  -- 6. Repetição ------------------------------------------------------------------------------------------------------
  perform public._t_como('coordenacao');
  perform public._t_igual('repetida', public.registrar_disponiveis(a.p_job, v_itens)::text, '0');
  perform public._t_igual('mesmo documento com outra parte (um por arquivo)', public.registrar_disponiveis(a.p_job,
    jsonb_build_array(public._t_item(v_trd2, '01')))::text, '0');
  perform public._t_igual('só o que é novo entra', public.registrar_disponiveis(a.p_job,
    jsonb_build_array(public._t_item(v_trd, '01'), public._t_item(v_fin_exec)))::text, '1');
  reset role;
  v_aviso := public._t_aviso(a.p_job, v_exec, 1);
  select etapa_id into v_e from public.job_etapa_partes where id = v_fin_exec;
  perform public._t_igual('sem documento: chave etapa|parte, sem documentos',
    concat_ws(' | ', v_aviso.dados ->> 'etapa', v_aviso.dados -> 'documentos', v_aviso.parte_id = v_fin_exec,
      v_aviso.dados -> 'chaves'),
    concat_ws(' | ', 'FIN', '[]'::jsonb, true, jsonb_build_array(v_e::text || '|' || v_fin_exec::text)));

  -- Lido: avisa de novo (só a quem leu).
  perform public._t_como('executor');
  perform public.marcar_avisos_lidos();
  reset role;
  perform public._t_como('coordenacao');
  perform public._t_igual('depois de lido', public.registrar_disponiveis(a.p_job, v_itens)::text, '1');
  reset role;
  perform public._t_igual('quem não leu não recebe outro',
    (select count(*)::text from public.avisos where job_id = a.p_job and pessoa_id = v_fin and tipo = 'disp'), '1');

  -- O executor com parte no job também chama; ele mesmo fica de fora.
  perform public._t_como('executor');
  perform public._t_igual('executor avisa os outros', public.registrar_disponiveis(a.p_job,
    jsonb_build_array(public._t_item(v_fin_exec, '02'), public._t_item(v_coord_p)))::text, '1');
  reset role;
  perform public._t_igual('avisado foi a coordenação',
    (select criado_por::text from public.avisos where job_id = a.p_job and pessoa_id = v_coord and tipo = 'disp'),
    v_exec::text);
  -- Executor só com parte concluída ainda é do job.
  select * into m from public._t_novo_job(999804, v_cli, 'BRL');
  v_m := public._t_etapa(m.p_job, m.p_item, m.p_destino, 1, 'TRD', v_exec);
  update public.job_etapa_partes set concluida_em = now(), concluida_por = v_exec where id = v_m;
  v_m_rev := public._t_etapa(m.p_job, m.p_item, m.p_destino, 2, 'REV', v_fin);
  perform public._t_como('executor');
  perform public._t_igual('parte concluída não avisa',
    public.registrar_disponiveis(m.p_job, jsonb_build_array(public._t_item(v_m)))::text, '0');
  perform public._t_igual('executor que já concluiu avisa o revisor',
    public.registrar_disponiveis(m.p_job, jsonb_build_array(public._t_item(v_m_rev)))::text, '1');
  reset role;

  -- 7. Stand by: parado = 0; depois de encerrado avisa de novo (job em US$ de valor zero) --------------------------
  v_itens := jsonb_build_array(public._t_item(v_b, '01'));
  -- Aviso antigo, ainda não lido, do mesmo serviço.
  insert into public.avisos (pessoa_id, tipo, job_id, dados, criado_em, criado_por) values
    (v_exec, 'disp', b.p_job, jsonb_build_object('chaves', jsonb_build_array(v_eb::text || '|01')),
     now() - interval '2 days', null);
  perform public._t_como('coordenacao');
  perform public._t_igual('aviso antigo não lido segura', public.registrar_disponiveis(b.p_job, v_itens)::text, '0');
  reset role;
  insert into public.standby_periodos (job_id, inicio, motivo, criado_em)
    values (b.p_job, v_hoje, 'T80', now() - interval '1 day');
  perform public._t_como('coordenacao');
  perform public._t_igual('job parado', public.registrar_disponiveis(b.p_job, v_itens)::text, '0');
  reset role;
  update public.standby_periodos set fim = v_hoje, dias_uteis_parados = 0 where job_id = b.p_job;
  perform public._t_como('coordenacao');
  perform public._t_igual('saiu do stand by', public.registrar_disponiveis(b.p_job, v_itens)::text, '1');
  perform public._t_igual('repetida depois do stand by', public.registrar_disponiveis(b.p_job, v_itens)::text, '0');
  reset role;
  perform public._t_igual('um aviso novo', public._t_conta(b.p_job), '2');
  perform public._t_igual('job em US$ de valor zero: aviso sem dinheiro',
    (select concat_ws('|', count(*), bool_and(valor is null and moeda is null and texto is null),
       bool_and((select string_agg(k, ',' order by k) from jsonb_object_keys(dados) k) = 'chaves,documentos,etapa'))
     from public.avisos where job_id = b.p_job and criado_por = v_coord), '1|t|t');

  -- 8. Job liberado, cancelado e desfeito = 0 -----------------------------------------------------------------------
  v_antes := (select count(*)::text from public.avisos);
  v_itens := jsonb_build_array(public._t_item(v_g));
  for n in 1 .. 3 loop
    if n = 1 then
      update public.jobs set liberado_em = now() where id = g.p_job;
    elsif n = 2 then
      update public.jobs set liberado_em = null, cancelado_em = now() where id = g.p_job;
    else
      update public.jobs set cancelado_em = null, aprovacao_desfeita_em = now(), aprovacao_desfeita_por = v_coord,
        numero = null where id = g.p_job;
    end if;
    -- A parte é da coordenação: quem chama é ela, mas passa o executor para ter quem avisar.
    update public.job_etapa_partes set executor_id = v_exec where id = v_g;
    perform public._t_como('coordenacao');
    perform public._t_igual('job fora de uso ' || n, public.registrar_disponiveis(g.p_job, v_itens)::text, '0');
    reset role;
  end loop;
  perform public._t_igual('nada criado', (select count(*)::text from public.avisos), v_antes);
end
$teste$;

select 'tudo certo' as resultado;

rollback;
