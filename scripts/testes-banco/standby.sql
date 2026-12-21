-- Teste de comportamento do stand by (T-73) contra o banco descartável do CI (npm run teste:banco).
-- Tudo roda numa transação que termina em ROLLBACK: nada fica gravado.
--
--   npx supabase db query -f scripts/testes-banco/standby.sql
--
-- Usa as pessoas de teste `rls:*` (npm run rls:preparar) e um cliente da homologação (npm run dados-teste). Se algo
-- estiver errado, o script para com "FALHOU: ..."; se tudo passar, devolve "tudo certo". Cria como dono do banco
-- orçamentos (R$, e de valor zero, sem número: numero_legado "T73-…") e jobs, e confere: privilégios, perfis,
-- cada recusa, entrar/corrigir o motivo, sair no mesmo dia e com dias, prorrogar e depois sair, repetições, dois
-- períodos no mesmo job, o que as partes e minhas_tarefas veem com o job parado, histórico e auditoria. O banco não
-- conta dias úteis (a tela calcula): as datas daqui só precisam respeitar "andou pelo menos N dias".
-- O início no passado é ajustado como dono do banco. Duas sessões ao mesmo tempo: concorrencia-trabalho.mjs (K5).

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
create function public._t_job_json(p_de date, p_para date, p_cli_de date, p_cli_para date) returns jsonb
language sql as $$
  select jsonb_build_object('prazo_de', p_de, 'prazo_para', p_para,
    'prazo_cliente_de', p_cli_de, 'prazo_cliente_para', p_cli_para)
$$;
create function public._t_parte(p_id uuid, p_de date, p_para date) returns jsonb language sql as $$
  select jsonb_build_object('id', p_id, 'de', p_de, 'para', p_para)
$$;
create function public._t_sair(p_periodo uuid, p_hoje date, p_dias integer, p_job jsonb, p_partes jsonb)
returns text language sql as $$
  select format('select public.sair_standby(%L, %L, %L, %L, %L)', p_periodo, p_hoje, p_dias, p_job, p_partes)
$$;
create function public._t_prorrogar(p_periodo uuid, p_hoje date, p_dias integer, p_de date, p_para date)
returns text language sql as $$
  select format('select public.prorrogar_standby(%L, %L, %L, %L, %L)', p_periodo, p_hoje, p_dias, p_de, p_para)
$$;
-- Foto dos prazos do job e das partes, lida como dono do banco.
create function public._t_prazos(p_job uuid) returns text
language sql security definer set search_path = public as $$
  select concat_ws(' | ', j.prazo, j.prazo_hora, j.prazo_cliente, (
    select string_agg(concat_ws(' ', e.ordem, p.numero, coalesce(p.prazo::text, '-'), p.prazo_hora), '; '
                      order by e.ordem, p.numero)
    from public.job_etapa_partes p join public.job_etapas e on e.id = p.etapa_id where e.job_id = j.id))
  from public.jobs j where j.id = p_job
$$;
create function public._t_historico(p_job uuid) returns text
language sql security definer set search_path = public as $$
  select count(*)::text from public.prazo_historico where job_id = p_job
$$;
grant execute on function public._t_uid(text), public._t_como(text), public._t_anonimo(),
  public._t_erra(text, text), public._t_igual(text, text, text), public._t_job_json(date, date, date, date),
  public._t_parte(uuid, date, date), public._t_sair(uuid, date, integer, jsonb, jsonb),
  public._t_prorrogar(uuid, date, integer, date, date), public._t_prazos(uuid), public._t_historico(uuid) to public;

-- Job com uma TRD de uma parte aberta (do executor de teste), num orçamento novo; sem prazo.
create function public._t_job(p_numero integer, p_cli uuid, p_exec uuid) returns uuid language plpgsql as $$
declare
  v_orc uuid := gen_random_uuid(); v_op uuid := gen_random_uuid(); v_it uuid := gen_random_uuid();
  v_de uuid := gen_random_uuid(); v_job uuid := gen_random_uuid(); v_e1 uuid := gen_random_uuid();
begin
  insert into public.orcamentos (id, numero_legado, cliente_id, moeda) values (v_orc, 'T73-' || v_orc, p_cli, 'BRL');
  insert into public.orcamento_opcoes (id, orcamento_id, moeda, numero) values (v_op, v_orc, 'BRL', 1);
  insert into public.orcamento_itens (id, opcao_id, moeda, ordem, servico) values (v_it, v_op, 'BRL', 0, 'simples');
  insert into public.orcamento_item_destinos (id, item_id, moeda, ordem, preco_unitario) values (v_de, v_it, 'BRL', 0, 0.1);
  insert into public.jobs (id, orcamento_id, opcao_id, numero) values (v_job, v_orc, v_op, p_numero);
  insert into public.job_etapas (id, job_id, item_id, destino_id, cadeia, ordem, etapa_cod)
    values (v_e1, v_job, v_it, v_de, 1, 1, 'TRD');
  insert into public.job_etapa_partes (etapa_id, numero, executor_id) values (v_e1, 1, p_exec);
  return v_job;
end $$;

do $teste$
declare
  v_exec uuid;  v_coord uuid;  v_cli uuid;
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  v_orc uuid := gen_random_uuid();  v_op uuid := gen_random_uuid();  v_it uuid := gen_random_uuid();
  v_d uuid := gen_random_uuid();  v_job uuid := gen_random_uuid();
  v_e0 uuid := gen_random_uuid();  v_e1 uuid := gen_random_uuid();  v_e2 uuid := gen_random_uuid();
  v_e3 uuid := gen_random_uuid();  v_e4 uuid := gen_random_uuid();
  v_p0 uuid := gen_random_uuid();  v_p1 uuid := gen_random_uuid();  v_p2 uuid := gen_random_uuid();
  v_p3 uuid := gen_random_uuid();  v_p4 uuid := gen_random_uuid();
  -- job B: de valor zero, sem prazo de entrega nem do cliente
  v_orcb uuid := gen_random_uuid();  v_opb uuid := gen_random_uuid();  v_itb uuid := gen_random_uuid();
  v_db uuid := gen_random_uuid();  v_jobb uuid := gen_random_uuid();  v_eb uuid := gen_random_uuid();
  v_pb uuid := gen_random_uuid();
  v_jobd uuid;  v_jobe uuid;  v_jobf uuid;  v_jobg uuid;
  v_per public.standby_periodos;
  v_per2 public.standby_periodos;
  v_id1 uuid;
  v_id2 uuid;
  v_antes text;
  v_hist public.prazo_historico;
  v_json jsonb;
  v_job_ok jsonb;
  v_partes_ok jsonb;
  v_txt text;
  v_f text;
  v_t text;
begin
  select id into v_exec from public.pessoas where id_legado = 'rls:executor';
  select id into v_coord from public.pessoas where id_legado = 'rls:coordenacao';
  if v_exec is null or v_coord is null then
    raise exception 'FALHOU: pessoas de teste rls:* ausentes (npm run rls:preparar)';
  end if;
  select id into v_cli from public.clientes order by criado_em, id limit 1;
  if v_cli is null then
    raise exception 'FALHOU: falta cliente na homologação (npm run dados-teste)';
  end if;

  -- 0. Privilégios ---------------------------------------------------------------------------------------------------
  foreach v_f in array array['public.entrar_standby(uuid, text, uuid)',
      'public.prorrogar_standby(uuid, date, integer, date, date)',
      'public.sair_standby(uuid, date, integer, jsonb, jsonb)'] loop
    perform public._t_igual('authenticated executa ' || v_f, has_function_privilege('authenticated', v_f, 'execute')::text, 'true');
    perform public._t_igual('anon não executa ' || v_f, has_function_privilege('anon', v_f, 'execute')::text, 'false');
    perform public._t_igual('service_role não executa ' || v_f, has_function_privilege('service_role', v_f, 'execute')::text, 'false');
  end loop;
  foreach v_f in array array['public.job_em_standby(uuid)', 'public.job_motivo_standby(uuid)', 'public.job_para_standby(uuid)'] loop
    perform public._t_igual('interna sem grant: ' || v_f, (has_function_privilege('authenticated', v_f, 'execute')
      or has_function_privilege('anon', v_f, 'execute') or has_function_privilege('service_role', v_f, 'execute'))::text, 'false');
  end loop;
  foreach v_t in array array['public.standby_periodos', 'public.prazo_historico'] loop
    perform public._t_igual('authenticated só lê ' || v_t, has_table_privilege('authenticated', v_t, 'select')::text
      || has_table_privilege('authenticated', v_t, 'insert, update, delete, truncate')::text, 'truefalse');
    perform public._t_igual('anon nada em ' || v_t, has_table_privilege('anon', v_t, 'select, insert, update, delete')::text, 'false');
    perform public._t_igual('chave de serviço sem delete em ' || v_t, has_table_privilege('service_role', v_t, 'delete, truncate')::text, 'false');
  end loop;

  -- 1. Dados (dono do banco; sem gastar número) ---------------------------------------------------------------------
  insert into public.orcamentos (id, numero_legado, cliente_id, moeda) values (v_orc, 'T73-A-' || v_orc, v_cli, 'BRL');
  insert into public.orcamentos (id, numero_legado, cliente_id, moeda, total_manual, dispensa_minimo)
    values (v_orcb, 'T73-B-' || v_orcb, v_cli, 'BRL', 0, true);
  insert into public.orcamento_opcoes (id, orcamento_id, moeda, numero) values (v_op, v_orc, 'BRL', 1), (v_opb, v_orcb, 'BRL', 1);
  insert into public.orcamento_itens (id, opcao_id, moeda, ordem, servico)
    values (v_it, v_op, 'BRL', 0, 'simples'), (v_itb, v_opb, 'BRL', 0, 'simples');
  insert into public.orcamento_item_destinos (id, item_id, moeda, ordem, preco_unitario)
    values (v_d, v_it, 'BRL', 0, 0.1), (v_db, v_itb, 'BRL', 0, 0);
  insert into public.jobs (id, orcamento_id, opcao_id, numero, prazo_tipo, prazo, prazo_hora, prazo_cliente)
    values (v_job, v_orc, v_op, 999731, 'fatal', v_hoje + 10, '18:00', v_hoje + 11);
  insert into public.jobs (id, orcamento_id, opcao_id, numero) values (v_jobb, v_orcb, v_opb, 999732);
  -- e0 concluída · e1 aberta (prazo e hora) · e2 aberta (prazo) · e3 aberta sem prazo · e4 removida (com prazo)
  insert into public.job_etapas (id, job_id, item_id, destino_id, cadeia, ordem, etapa_cod, removida_em) values
    (v_e0, v_job, v_it, null, 1, 1, 'PR SIM', null),
    (v_e1, v_job, v_it, v_d, 1, 2, 'TRD', null),
    (v_e2, v_job, v_it, v_d, 1, 3, 'REV', null),
    (v_e3, v_job, v_it, v_d, 1, 4, 'FIN', null),
    (v_e4, v_job, v_it, v_d, 1, 5, 'CERT', now()),
    (v_eb, v_jobb, v_itb, v_db, 1, 1, 'TRD', null);
  insert into public.job_etapa_partes (id, etapa_id, numero, executor_id, prazo, prazo_hora, iniciada_em, concluida_em, concluida_por) values
    (v_p0, v_e0, 1, v_exec, v_hoje + 2, null, now(), now(), v_exec),
    (v_p1, v_e1, 1, v_exec, v_hoje + 5, '12:00', now(), null, null),
    (v_p2, v_e2, 1, v_exec, v_hoje + 7, null, null, null, null),
    (v_p3, v_e3, 1, v_exec, null, null, null, null, null),
    (v_p4, v_e4, 1, v_exec, v_hoje + 8, null, null, null, null),
    (v_pb, v_eb, 1, v_exec, null, null, null, null, null);
  v_jobd := public._t_job(999733, v_cli, v_exec);
  v_jobe := public._t_job(999734, v_cli, v_exec);
  v_jobf := public._t_job(999735, v_cli, v_exec);
  v_jobg := public._t_job(999736, v_cli, v_exec);
  set constraints all immediate;
  set constraints all deferred;
  update public.jobs set liberado_em = now() where id = v_jobd;
  update public.jobs set cancelado_em = now() where id = v_jobe;
  update public.jobs set aprovacao_desfeita_em = now(), aprovacao_desfeita_por = v_coord, numero = null where id = v_jobf;
  update public.job_etapas set desfeita_em = now(), desfeita_por = v_coord where job_id = v_jobf;
  set constraints all immediate;
  set constraints all deferred;

  v_job_ok := public._t_job_json(v_hoje + 10, v_hoje + 10, v_hoje + 11, v_hoje + 11);

  -- 2. Perfis ---------------------------------------------------------------------------------------------------------
  foreach v_txt in array array['comercial', 'financeiro', 'executor', 'inativo', 'anonimo'] loop
    if v_txt = 'anonimo' then
      perform public._t_anonimo();
    else
      perform public._t_como(v_txt);
    end if;
    perform public._t_erra(format('select public.entrar_standby(%L, ''x'')', v_job), '[42501]');
    perform public._t_erra(format('select public.entrar_standby(%L, '''')', gen_random_uuid()), '[42501]');   -- antes de tudo
    perform public._t_erra(public._t_prorrogar(gen_random_uuid(), v_hoje, 1, v_hoje, v_hoje + 1), '[42501]');
    perform public._t_erra(public._t_sair(gen_random_uuid(), v_hoje, 0, v_job_ok, '[]'), '[42501]');
    reset role;
  end loop;

  -- 3. Entrar: recusas, abertura, repetição e motivo ------------------------------------------------------------------
  perform public._t_como('coordenacao');
  perform public._t_erra(format('select public.entrar_standby(%L, null)', v_job), 'Informe o motivo do stand by.');
  perform public._t_erra(format('select public.entrar_standby(%L, %L)', v_job, E'  \n\t '), 'Informe o motivo do stand by.');
  perform public._t_erra(format('select public.entrar_standby(%L, ''x'')', gen_random_uuid()), 'Job não encontrado.');
  perform public._t_erra(format('select public.entrar_standby(%L, ''x'')', v_jobd), 'Este job já foi liberado ao cliente.');
  perform public._t_erra(format('select public.entrar_standby(%L, ''x'')', v_jobe), 'Este job foi cancelado.');
  perform public._t_erra(format('select public.entrar_standby(%L, ''x'')', v_jobf), 'Este job não está mais ativo.');
  perform public._t_erra(format('select public.entrar_standby(%L, ''x'', %L)', v_job, gen_random_uuid()), '[PT409]');
  v_per := public.entrar_standby(v_job, '  aguardando o cliente  ');
  v_id1 := v_per.id;
  perform public._t_igual('período aberto', concat_ws('|', v_per.inicio, v_per.fim is null, v_per.motivo,
    v_per.iniciado_por = v_coord, v_per.dias_uteis_prorrogados, v_per.dias_uteis_parados is null),
    concat_ws('|', v_hoje, true, 'aguardando o cliente', true, 0, true));
  v_per2 := public.entrar_standby(v_job, 'aguardando o cliente');
  perform public._t_igual('entrar repetido: o mesmo período', v_per2.id::text, v_id1::text);
  perform public._t_erra(format('select public.entrar_standby(%L, ''outro motivo'')', v_job), '[PT409]');
  v_per2 := public.entrar_standby(v_job, 'aguardando documento', v_id1);
  perform public._t_igual('motivo corrigido', concat_ws('|', v_per2.id = v_id1, v_per2.motivo), 't|aguardando documento');
  v_per2 := public.entrar_standby(v_job, 'aguardando documento', v_id1);
  perform public._t_erra(format('select public.entrar_standby(%L, ''x'', %L)', v_job, gen_random_uuid()), '[PT409]');
  perform public._t_erra(format('select public.entrar_standby(%L, ''x'', %L)', v_jobb, v_id1), '[PT409]');   -- de outro job
  perform public._t_igual('um período só', (select count(*)::text from public.standby_periodos where job_id = v_job), '1');
  reset role;
  perform public._t_erra(format('insert into public.standby_periodos (job_id, inicio, motivo) values (%L, %L, ''x'')',
    v_job, v_hoje), 'standby_periodos_aberto');

  -- 4. Job parado: o que o trabalho das partes e minhas_tarefas veem (R4) ----------------------------------------------
  perform public._t_como('executor');
  perform public._t_erra(format('select public.iniciar_parte(%L)', v_p2), 'Job em stand by: não dá para iniciar.');
  perform public._t_erra(format('select public.concluir_parte(%L)', v_p1), 'Job em stand by: não dá para concluir.');
  v_json := public.minhas_tarefas();
  select x ->> 'em_standby' || '|' || (x ->> 'motivo_standby') into v_txt
  from jsonb_array_elements(v_json -> 'jobs') x where (x ->> 'id')::uuid = v_job;
  perform public._t_igual('minhas_tarefas com o motivo', v_txt, 'true|aguardando documento');
  select x ->> 'em_standby' || '|' || coalesce(x ->> 'motivo_standby', 'nulo') into v_txt
  from jsonb_array_elements(v_json -> 'jobs') x where (x ->> 'id')::uuid = v_jobb;
  perform public._t_igual('o outro job não está parado', v_txt, 'false|nulo');
  perform public._t_igual('minhas_tarefas sem chave de valor', (v_json::text ~*
    '"(valor|preco|total|desconto|moeda|total_manual|preco_unitario|orcamento_aprovado)[a-z_]*":')::text, 'false');
  perform public._t_igual('executor não lê o período', (select count(*)::text from public.standby_periodos), '0');
  perform public._t_igual('executor não lê o histórico', (select count(*)::text from public.prazo_historico), '0');
  reset role;
  perform public._t_como('coordenacao');
  perform public.pausar_parte(v_p1);
  perform public.priorizar_parte(v_p1);
  perform public._t_erra(format('select public.retomar_parte(%L)', v_p1), 'Job em stand by: não dá para retomar.');
  perform public._t_erra(format('select public.concluir_parte(%L)', v_p1), 'Job em stand by: não dá para concluir.');
  reset role;
  foreach v_txt in array array['comercial', 'financeiro'] loop
    perform public._t_como(v_txt);
    perform public._t_igual(v_txt || ' lê o período',
      (select count(*)::text from public.standby_periodos where job_id = v_job), '1');
    reset role;
  end loop;

  -- 5. Sair no mesmo dia (nenhum prazo muda, sem histórico) -------------------------------------------------------------
  v_antes := public._t_prazos(v_job);
  perform public._t_como('coordenacao');
  perform public._t_erra(public._t_sair(gen_random_uuid(), v_hoje, 0, v_job_ok, '[]'), 'Stand by não encontrado.');
  perform public._t_erra(public._t_sair(v_id1, v_hoje - 1, 0, v_job_ok, '[]'), 'A data mudou. Feche e abra de novo.');
  perform public._t_erra(public._t_sair(v_id1, v_hoje, 1, v_job_ok, '[]'), 'Dados inválidos (stand by).');    -- > corridos
  perform public._t_erra(public._t_sair(v_id1, v_hoje, -1, v_job_ok, '[]'), 'Dados inválidos (stand by).');
  perform public._t_erra(public._t_sair(v_id1, v_hoje, null, v_job_ok, '[]'), 'Dados inválidos (stand by).');
  perform public._t_erra(public._t_sair(v_id1, v_hoje, 0, null, '[]'), 'Dados inválidos (stand by).');
  perform public._t_erra(public._t_sair(v_id1, v_hoje, 0, '[]', '[]'), 'Dados inválidos (stand by).');
  perform public._t_erra(public._t_sair(v_id1, v_hoje, 0, '{}', '[]'), 'Dados inválidos (stand by).');
  perform public._t_erra(public._t_sair(v_id1, v_hoje, 0, v_job_ok - 'prazo_de', '[]'), 'Dados inválidos (stand by).');
  perform public._t_erra(public._t_sair(v_id1, v_hoje, 0, v_job_ok || '{"extra": null}', '[]'), 'Dados inválidos (stand by).');
  perform public._t_erra(public._t_sair(v_id1, v_hoje, 0, v_job_ok || '{"prazo_de": "amanha"}', '[]'), 'Dados inválidos (stand by).');
  perform public._t_erra(public._t_sair(v_id1, v_hoje, 0, v_job_ok || '{"prazo_de": "2026-13-01"}', '[]'), 'Dados inválidos (stand by).');
  perform public._t_erra(public._t_sair(v_id1, v_hoje, 0, v_job_ok || '{"prazo_de": 1}', '[]'), 'Dados inválidos (stand by).');
  perform public._t_erra(public._t_sair(v_id1, v_hoje, 0, v_job_ok, '{}'), 'Dados inválidos (stand by).');
  perform public._t_erra(public._t_sair(v_id1, v_hoje, 0, v_job_ok, '[1]'), 'Dados inválidos (stand by).');
  perform public._t_erra(public._t_sair(v_id1, v_hoje, 0, v_job_ok, '[{"id": "x", "de": "2026-01-01", "para": "2026-01-02"}]'),
    'Dados inválidos (stand by).');
  perform public._t_erra(public._t_sair(v_id1, v_hoje, 0, v_job_ok,
    jsonb_build_array(public._t_parte(v_p1, v_hoje, v_hoje), public._t_parte(v_p1, v_hoje, v_hoje))), 'Dados inválidos (stand by).');
  perform public._t_erra(public._t_sair(v_id1, v_hoje, 0, v_job_ok,
    jsonb_build_array(public._t_parte(v_p1, null, v_hoje))), 'Dados inválidos (stand by).');
  -- 0 dias: "para" igual ao "de" e lista vazia
  perform public._t_erra(public._t_sair(v_id1, v_hoje, 0, public._t_job_json(v_hoje + 10, v_hoje + 11, v_hoje + 11, v_hoje + 11), '[]'),
    'Dados inválidos (stand by).');
  perform public._t_erra(public._t_sair(v_id1, v_hoje, 0, v_job_ok,
    jsonb_build_array(public._t_parte(v_p1, v_hoje + 5, v_hoje + 5))), 'Dados inválidos (stand by).');
  perform public._t_erra(public._t_sair(v_id1, v_hoje, 0, public._t_job_json(v_hoje + 9, v_hoje + 9, v_hoje + 11, v_hoje + 11), '[]'), '[PT409]');
  perform public._t_erra(public._t_sair(v_id1, v_hoje, 0, public._t_job_json(v_hoje + 10, v_hoje + 10, null, null), '[]'), '[PT409]');
  v_per := public.sair_standby(v_id1, v_hoje, 0, v_job_ok);
  perform public._t_igual('encerrado no mesmo dia', concat_ws('|', v_per.fim, v_per.dias_uteis_parados,
    v_per.encerrado_por = v_coord, v_per.prorrogacao_aplicada_em is not null), concat_ws('|', v_hoje, 0, true, true));
  -- Repetida: devolve sem gravar, mesmo com a data velha
  v_per2 := public.sair_standby(v_id1, v_hoje - 1, 0, v_job_ok);
  perform public._t_igual('sair repetido', (v_per2 = v_per)::text, 'true');
  perform public._t_erra(public._t_prorrogar(v_id1, v_hoje, 1, v_hoje + 10, v_hoje + 11), '[PT409]');
  perform public._t_erra(format('select public.entrar_standby(%L, ''x'', %L)', v_job, v_id1), '[PT409]');
  reset role;
  perform public._t_igual('0 dias: nenhum prazo mudou', public._t_prazos(v_job), v_antes);
  perform public._t_igual('0 dias: sem histórico', public._t_historico(v_job), '0');
  perform public._t_como('executor');
  perform public.retomar_parte(v_p1);          -- liberado depois da saída
  perform public.iniciar_parte(v_p2);
  reset role;

  -- 6. Segundo período no mesmo job: prorrogar -----------------------------------------------------------------------
  perform public._t_como('coordenacao');
  v_per := public.entrar_standby(v_job, 'cliente pediu para esperar');
  v_id2 := v_per.id;
  perform public._t_igual('dois períodos no job', concat_ws('|', v_id2 <> v_id1,
    (select count(*) from public.standby_periodos where job_id = v_job)), 't|2');
  reset role;
  update public.standby_periodos set inicio = v_hoje - 10 where id = v_id2;

  perform public._t_como('coordenacao');
  perform public._t_erra(public._t_prorrogar(gen_random_uuid(), v_hoje, 1, v_hoje + 10, v_hoje + 11), 'Stand by não encontrado.');
  perform public._t_erra(public._t_prorrogar(v_id2, v_hoje - 1, 1, v_hoje + 10, v_hoje + 11), 'A data mudou. Feche e abra de novo.');
  perform public._t_erra(public._t_prorrogar(v_id2, v_hoje, 1, v_hoje + 9, v_hoje + 11), '[PT409]');
  perform public._t_erra(public._t_prorrogar(v_id2, v_hoje, 1, null, v_hoje + 11), '[PT409]');
  perform public._t_erra(public._t_prorrogar(v_id2, v_hoje, 0, v_hoje + 10, v_hoje + 11), 'Dados inválidos (stand by).');
  perform public._t_erra(public._t_prorrogar(v_id2, v_hoje, null, v_hoje + 10, v_hoje + 11), 'Dados inválidos (stand by).');
  perform public._t_erra(public._t_prorrogar(v_id2, v_hoje, 11, v_hoje + 10, v_hoje + 30), 'Dados inválidos (stand by).');
  perform public._t_erra(public._t_prorrogar(v_id2, v_hoje, 2, v_hoje + 10, v_hoje + 11), 'Dados inválidos (stand by).');
  perform public._t_erra(public._t_prorrogar(v_id2, v_hoje, 2, v_hoje + 10, null), 'Dados inválidos (stand by).');
  v_per := public.prorrogar_standby(v_id2, v_hoje, 2, v_hoje + 10, v_hoje + 12);
  perform public._t_igual('prorrogados', concat_ws('|', v_per.dias_uteis_prorrogados, v_per.fim is null), '2|t');
  perform public._t_erra(public._t_prorrogar(v_id2, v_hoje, 2, v_hoje + 10, v_hoje + 12), '[PT409]');   -- clique duplo
  perform public._t_erra(public._t_prorrogar(v_id2, v_hoje, 9, v_hoje + 12, v_hoje + 30), 'Dados inválidos (stand by).');   -- 2 + 9 > 10
  select * into v_hist from public.prazo_historico where job_id = v_job;
  perform public._t_igual('histórico do Prorrogar (com a hora do prazo)', concat_ws('|', v_hist.de_data, v_hist.de_hora,
    v_hist.para_data, v_hist.para_hora, v_hist.motivo, v_hist.origem, v_hist.situacao, v_hist.standby_id = v_id2,
    v_hist.parte_id is null, v_hist.solicitado_por = v_coord),
    concat_ws('|', v_hoje + 10, '18:00:00', v_hoje + 12, '18:00:00', 'stand by de 2 dias úteis', 'standby', 'aplicado', true, true, true));
  v_per := public.prorrogar_standby(v_id2, v_hoje, 1, v_hoje + 12, v_hoje + 13);
  perform public._t_igual('singular no histórico',
    (select motivo from public.prazo_historico where job_id = v_job and de_data = v_hoje + 12), 'stand by de 1 dia útil');
  perform public._t_igual('prorrogado: só o prazo de entrega', public._t_prazos(v_job),
    replace(v_antes, (v_hoje + 10)::text || ' | 18:00:00', (v_hoje + 13)::text || ' | 18:00:00'));

  -- 7. Sair com dias (5 parados, 3 já prorrogados) -------------------------------------------------------------------------
  v_job_ok := public._t_job_json(v_hoje + 13, v_hoje + 15, v_hoje + 11, v_hoje + 16);
  v_partes_ok := jsonb_build_array(
    public._t_parte(v_p1, v_hoje + 5, v_hoje + 10), public._t_parte(v_p2, v_hoje + 7, v_hoje + 12));
  -- lista diferente da das partes abertas com prazo de etapas vivas, ou "de" velho: PT409
  perform public._t_erra(public._t_sair(v_id2, v_hoje, 5, v_job_ok, '[]'), '[PT409]');
  perform public._t_erra(public._t_sair(v_id2, v_hoje, 5, v_job_ok, v_partes_ok - 1), '[PT409]');
  perform public._t_erra(public._t_sair(v_id2, v_hoje, 5, v_job_ok,
    v_partes_ok || public._t_parte(v_p0, v_hoje + 2, v_hoje + 7)), '[PT409]');            -- concluída
  perform public._t_erra(public._t_sair(v_id2, v_hoje, 5, v_job_ok,
    v_partes_ok || public._t_parte(v_p4, v_hoje + 8, v_hoje + 13)), '[PT409]');           -- etapa removida
  perform public._t_erra(public._t_sair(v_id2, v_hoje, 5, v_job_ok,
    v_partes_ok || public._t_parte(v_p3, v_hoje, v_hoje + 5)), '[PT409]');                -- sem prazo
  perform public._t_erra(public._t_sair(v_id2, v_hoje, 5, v_job_ok,
    v_partes_ok || public._t_parte(v_pb, v_hoje, v_hoje + 5)), '[PT409]');                -- de outro job
  perform public._t_erra(public._t_sair(v_id2, v_hoje, 5, v_job_ok, jsonb_build_array(
    public._t_parte(v_p1, v_hoje + 4, v_hoje + 10), public._t_parte(v_p2, v_hoje + 7, v_hoje + 12))), '[PT409]');
  perform public._t_erra(public._t_sair(v_id2, v_hoje, 5,
    public._t_job_json(v_hoje + 10, v_hoje + 15, v_hoje + 11, v_hoje + 16), v_partes_ok), '[PT409]');   -- prazo velho
  -- andou menos do que precisa
  perform public._t_erra(public._t_sair(v_id2, v_hoje, 5, v_job_ok, jsonb_build_array(
    public._t_parte(v_p1, v_hoje + 5, v_hoje + 9), public._t_parte(v_p2, v_hoje + 7, v_hoje + 12))), 'Dados inválidos (stand by).');
  perform public._t_erra(public._t_sair(v_id2, v_hoje, 5,
    public._t_job_json(v_hoje + 13, v_hoje + 15, v_hoje + 11, v_hoje + 15), v_partes_ok), 'Dados inválidos (stand by).');
  perform public._t_erra(public._t_sair(v_id2, v_hoje, 5,
    public._t_job_json(v_hoje + 13, v_hoje + 14, v_hoje + 11, v_hoje + 16), v_partes_ok), 'Dados inválidos (stand by).');
  perform public._t_erra(public._t_sair(v_id2, v_hoje, 5,
    public._t_job_json(v_hoje + 13, null, v_hoje + 11, v_hoje + 16), v_partes_ok), 'Dados inválidos (stand by).');
  perform public._t_erra(public._t_sair(v_id2, v_hoje, 5,
    public._t_job_json(v_hoje + 13, v_hoje + 15, v_hoje + 11, null), v_partes_ok), 'Dados inválidos (stand by).');
  perform public._t_erra(public._t_sair(v_id2, v_hoje, 11, v_job_ok, v_partes_ok), 'Dados inválidos (stand by).');
  v_per := public.sair_standby(v_id2, v_hoje, 5, v_job_ok, v_partes_ok);
  perform public._t_igual('período encerrado', concat_ws('|', v_per.fim, v_per.dias_uteis_parados,
    v_per.dias_uteis_prorrogados, v_per.encerrado_por = v_coord), concat_ws('|', v_hoje, 5, 3, true));
  v_per2 := public.sair_standby(v_id2, v_hoje, 5, v_job_ok, v_partes_ok);
  perform public._t_igual('sair com dias repetido: nada novo', (v_per2 = v_per)::text, 'true');
  reset role;
  perform public._t_igual('prazos adiados (concluída, removida, sem prazo e horas intocadas)', public._t_prazos(v_job),
    concat_ws(' | ', v_hoje + 15, '18:00:00', v_hoje + 16,
      concat_ws('; ', '1 1 ' || (v_hoje + 2), '2 1 ' || (v_hoje + 10) || ' 12:00:00', '3 1 ' || (v_hoje + 12),
        '4 1 -', '5 1 ' || (v_hoje + 8))));
  select * into v_hist from public.prazo_historico where job_id = v_job and de_data = v_hoje + 13;
  perform public._t_igual('histórico da saída (total de dias e hora)', concat_ws('|', v_hist.para_data, v_hist.de_hora,
    v_hist.para_hora, v_hist.motivo, v_hist.standby_id = v_id2),
    concat_ws('|', v_hoje + 15, '18:00:00', '18:00:00', 'stand by de 5 dias úteis', true));
  perform public._t_igual('histórico: 2 do botão + 1 da saída + 1 do prazo ao cliente (T-74)', public._t_historico(v_job), '4');
  select * into v_hist from public.prazo_historico where job_id = v_job and campo = 'cliente' and de_data = v_hoje + 11;
  perform public._t_igual('histórico do prazo ao cliente na saída (sem hora nem parte, sem aviso)', concat_ws('|', v_hist.para_data,
      v_hist.de_hora is null and v_hist.para_hora is null, v_hist.parte_id is null, v_hist.motivo, v_hist.origem, v_hist.situacao,
      v_hist.standby_id = v_id2, (select count(*) from public.avisos where job_id = v_job and tipo in ('prazo_pedido', 'prazo_resposta'))),
    concat_ws('|', v_hoje + 16, true, true, 'stand by de 5 dias úteis', 'standby', 'aplicado', true, 0));
  perform public._t_igual('deixou de estar parado', concat_ws('|', public.job_em_standby(v_job),
    public.job_motivo_standby(v_job) is null), 'f|t');

  -- 8. Prazo de entrega já adiantado por inteiro pelo botão: não anda de novo, sem linha nova --------------------------------
  perform public._t_como('coordenacao');
  v_per := public.entrar_standby(v_job, 'de novo');
  reset role;
  update public.standby_periodos set inicio = v_hoje - 10, dias_uteis_prorrogados = 4 where id = v_per.id;
  perform public._t_como('coordenacao');
  v_partes_ok := jsonb_build_array(
    public._t_parte(v_p1, v_hoje + 10, v_hoje + 13), public._t_parte(v_p2, v_hoje + 12, v_hoje + 15));
  perform public._t_erra(public._t_sair(v_per.id, v_hoje, 3,
    public._t_job_json(v_hoje + 15, v_hoje + 16, v_hoje + 16, v_hoje + 19), v_partes_ok), 'Dados inválidos (stand by).');
  perform public.sair_standby(v_per.id, v_hoje, 3,
    public._t_job_json(v_hoje + 15, v_hoje + 15, v_hoje + 16, v_hoje + 19), v_partes_ok);
  reset role;
  perform public._t_igual('entrega parada, cliente andou', (select concat_ws('|', prazo, prazo_cliente) from public.jobs where id = v_job),
    concat_ws('|', v_hoje + 15, v_hoje + 19));
  perform public._t_igual('sem linha nova da entrega; só a do prazo ao cliente que andou', public._t_historico(v_job), '5');
  perform public._t_igual('a linha nova é a do prazo ao cliente', (select concat_ws('|', campo, de_data, para_data)
    from public.prazo_historico where job_id = v_job and standby_id = v_per.id), concat_ws('|', 'cliente', v_hoje + 16, v_hoje + 19));

  -- 9. Job sem prazo de entrega nem do cliente (valor zero): data vazia continua vazia --------------------------------
  perform public._t_como('coordenacao');
  v_per := public.entrar_standby(v_jobb, 'sem prazo');
  reset role;
  update public.standby_periodos set inicio = v_hoje - 4 where id = v_per.id;
  perform public._t_como('coordenacao');
  perform public._t_erra(public._t_prorrogar(v_per.id, v_hoje, 1, null, v_hoje + 1), 'Dados inválidos (stand by).');
  perform public._t_erra(public._t_sair(v_per.id, v_hoje, 2, public._t_job_json(null, v_hoje, null, null), '[]'),
    'Dados inválidos (stand by).');
  perform public._t_erra(public._t_sair(v_per.id, v_hoje, 2, public._t_job_json(null, null, null, v_hoje), '[]'),
    'Dados inválidos (stand by).');
  v_per := public.sair_standby(v_per.id, v_hoje, 2, public._t_job_json(null, null, null, null));
  perform public._t_igual('sem prazo: encerrado', v_per.dias_uteis_parados::text, '2');
  reset role;
  perform public._t_igual('sem prazo: continua sem', (select concat_ws('|', prazo is null, prazo_cliente is null)
    from public.jobs where id = v_jobb), 't|t');
  perform public._t_igual('sem prazo: sem histórico', public._t_historico(v_jobb), '0');

  -- 10. Job pronto entra em stand by; job cancelado com período aberto não sai por aqui ------------------------------------
  update public.job_etapa_partes p set concluida_em = now(), concluida_por = v_coord
  from public.job_etapas e where e.id = p.etapa_id and e.job_id = v_jobg;
  update public.jobs set pronto_em = now(), pronto_por = v_coord where id = v_jobg;
  perform public._t_como('coordenacao');
  v_per := public.entrar_standby(v_jobg, 'pronto, mas parado');
  reset role;
  update public.jobs set cancelado_em = now() where id = v_jobg;
  perform public._t_como('coordenacao');
  perform public._t_erra(public._t_sair(v_per.id, v_hoje, 0, public._t_job_json(null, null, null, null), '[]'),
    'Este job foi cancelado.');
  perform public._t_erra(public._t_prorrogar(v_per.id, v_hoje, 1, v_hoje, v_hoje + 1), 'Este job foi cancelado.');
  reset role;

  -- 11. Restrições da tabela e auditoria -----------------------------------------------------------------------------------
  perform public._t_erra(format('update public.standby_periodos set fim = inicio - 1 where id = %L', v_id1), 'standby_periodos_fim');
  perform public._t_erra(format('update public.standby_periodos set dias_uteis_parados = null where id = %L', v_id1),
    'standby_periodos_dias_na_saida');
  perform public._t_erra(format('update public.standby_periodos set dias_uteis_prorrogados = -1 where id = %L', v_id1),
    'standby_periodos_dias');
  perform public._t_erra(format('update public.standby_periodos set motivo = '' '' where id = %L', v_id1), 'standby_periodos_motivo');
  perform public._t_erra(format('update public.standby_periodos set encerrado_por = %L where id = %L', v_coord, v_per.id),
    'standby_periodos_so_encerrado');
  perform public._t_erra(format('insert into public.prazo_historico (job_id, para_data, motivo, origem, situacao) '
    'values (%L, %L, ''x'', ''standby'', ''aplicado'')', v_job, v_hoje), 'prazo_historico_standby');
  perform public._t_igual('auditoria do período (quem entrou)', (exists (
    select 1 from public.auditoria where tabela = 'standby_periodos' and registro_id = v_id1::text and acao = 'insert'
      and por = v_coord))::text, 'true');
  perform public._t_igual('auditoria dos prazos com o contexto', (exists (
    select 1 from public.auditoria where tabela = 'jobs' and registro_id = v_job::text
      and contexto = 'stand by do job 999731' and 'prazo' = any (campos_alterados)))::text, 'true');
  perform public._t_igual('auditoria das partes', (exists (
    select 1 from public.auditoria where tabela = 'job_etapa_partes' and registro_id = v_p1::text
      and contexto = 'stand by do job 999731' and 'prazo' = any (campos_alterados)))::text, 'true');

  set constraints all immediate;
end
$teste$;

select 'tudo certo' as resultado;

rollback;
