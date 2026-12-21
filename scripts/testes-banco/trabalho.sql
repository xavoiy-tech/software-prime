-- Teste de comportamento do trabalho do executor (T-78) contra o banco descartável do CI (npm run teste:banco).
-- Tudo roda numa transação que termina em ROLLBACK: nada fica gravado.
--
--   npx supabase db query -f scripts/testes-banco/trabalho.sql
--
-- Usa as pessoas de teste `rls:*` (npm run rls:preparar), um cliente e um executor externo da homologação (npm run
-- dados-teste). Se algo estiver errado, o script para com "FALHOU: ..."; se tudo passar, devolve "tudo certo".
-- Cria como dono do banco orçamentos (R$, e de valor zero, sem número: numero_legado "T78-…") e jobs com
-- PR JUR (exige palavras, 3 arquivos) → TRD → REV (revisor finaliza) → FIN, partes do rls:executor, de outra pessoa
-- (rls:coordenacao) e de um externo, e confere: permissões por perfil, cada recusa, ação repetida sem gravar nada,
-- eventos, divisão para iniciar, palavras, propagação, FIN do revisor, avisos (destinatários, texto, dados sem
-- dinheiro), minhas_tarefas e meu_historico. Dentro de uma transação now() não muda: a versão (PT409) é conferida
-- com uma data antiga. Duas sessões ao mesmo tempo: scripts/testes-banco/concorrencia-trabalho.mjs.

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
-- Contagens lidas como dono do banco (avisos e eventos), qualquer que seja o papel do momento.
create function public._t_eventos(p_parte uuid, p_tipo text default null) returns text
language sql security definer set search_path = public as $$
  select count(*)::text from public.trabalho_eventos where parte_id = p_parte and (p_tipo is null or tipo::text = p_tipo)
$$;
create function public._t_avisos(p_parte uuid, p_tipo text) returns text
language sql security definer set search_path = public as $$
  select count(*)::text from public.avisos where parte_id = p_parte and tipo::text = p_tipo
$$;
-- Todas as chaves de um JSON, em qualquer nível.
create function public._t_chaves(j jsonb) returns setof text language sql as $$
  with recursive n(v) as (
    select j
    union all
    select c.x
    from n cross join lateral (
      select e.value from jsonb_each(case when jsonb_typeof(n.v) = 'object' then n.v else '{}'::jsonb end) e
      union all
      select a.value from jsonb_array_elements(case when jsonb_typeof(n.v) = 'array' then n.v else '[]'::jsonb end) a
    ) c(x)
  )
  select distinct k from n cross join lateral jsonb_object_keys(case when jsonb_typeof(n.v) = 'object' then n.v else '{}'::jsonb end) k
$$;
-- Chave que lembra dinheiro (Plano §6 "Nunca entram").
create function public._t_chave_proibida(j jsonb) returns text language sql as $$
  select string_agg(k, ', ' order by k) from public._t_chaves(j) k
  where k ~* '(valor|preco|total|desconto|^bv|minimo|urgencia|moeda|cotacao|fornecedor|profission|extras|condicao|forma_pagamento|documento_fiscal|obs_faturamento|orcamento_aprovado|imposto|previsao|custo)'
$$;
grant execute on function public._t_uid(text), public._t_como(text), public._t_anonimo(),
  public._t_erra(text, text), public._t_igual(text, text, text), public._t_eventos(uuid, text),
  public._t_avisos(uuid, text), public._t_chaves(jsonb), public._t_chave_proibida(jsonb) to public;

-- Job de um TRD (parte concluída em p_concluida) + REV (parte aberta), do mesmo executor, num orçamento novo.
create function public._t_job(p_numero integer, p_cli uuid, p_exec uuid, p_concluida timestamptz) returns uuid
language plpgsql as $$
declare
  v_orc uuid := gen_random_uuid(); v_op uuid := gen_random_uuid(); v_it uuid := gen_random_uuid();
  v_de uuid := gen_random_uuid(); v_job uuid := gen_random_uuid(); v_e1 uuid := gen_random_uuid();
  v_e2 uuid := gen_random_uuid();
begin
  insert into public.orcamentos (id, numero_legado, cliente_id, moeda) values (v_orc, 'T78-' || v_orc, p_cli, 'BRL');
  insert into public.orcamento_opcoes (id, orcamento_id, moeda, numero) values (v_op, v_orc, 'BRL', 1);
  insert into public.orcamento_itens (id, opcao_id, moeda, ordem, servico) values (v_it, v_op, 'BRL', 0, 'simples');
  insert into public.orcamento_item_destinos (id, item_id, moeda, ordem, preco_unitario) values (v_de, v_it, 'BRL', 0, 0.1);
  insert into public.jobs (id, orcamento_id, opcao_id, numero) values (v_job, v_orc, v_op, p_numero);
  insert into public.job_etapas (id, job_id, item_id, destino_id, cadeia, ordem, etapa_cod) values
    (v_e1, v_job, v_it, v_de, 1, 1, 'TRD'), (v_e2, v_job, v_it, v_de, 1, 2, 'REV');
  insert into public.job_etapa_partes (etapa_id, numero, executor_id, iniciada_em, concluida_em, concluida_por) values
    (v_e1, 1, p_exec, p_concluida, p_concluida, p_exec), (v_e2, 1, p_exec, null, null, null);
  return v_job;
end $$;

do $teste$
declare
  v_exec  uuid;  v_coord uuid;  v_com uuid;  v_ext uuid;  v_cli uuid;
  v_nome_exec text;
  v_qtd_coord integer;
  -- job A (R$): item i1 juramentada com 3 arquivos, 2 destinos; item i2 simples com 1 arquivo
  v_orc uuid := gen_random_uuid();  v_op uuid := gen_random_uuid();
  v_i1 uuid := gen_random_uuid();  v_i2 uuid := gen_random_uuid();
  v_d1 uuid := gen_random_uuid();  v_d2 uuid := gen_random_uuid();  v_d3 uuid := gen_random_uuid();
  v_a1 uuid := gen_random_uuid();  v_a2 uuid := gen_random_uuid();  v_a3 uuid := gen_random_uuid();
  v_a4 uuid := gen_random_uuid();
  v_job uuid := gen_random_uuid();
  v_pc1 uuid := gen_random_uuid();  v_pc2 uuid := gen_random_uuid();
  v_e1 uuid := gen_random_uuid();  v_e2 uuid := gen_random_uuid();  v_e3 uuid := gen_random_uuid();
  v_e4 uuid := gen_random_uuid();  v_e5 uuid := gen_random_uuid();  v_e6 uuid := gen_random_uuid();
  v_e7 uuid := gen_random_uuid();  v_e8 uuid := gen_random_uuid();
  v_p1 uuid := gen_random_uuid();  v_p2 uuid := gen_random_uuid();  v_p3 uuid := gen_random_uuid();
  v_p4 uuid := gen_random_uuid();  v_p5 uuid := gen_random_uuid();  v_p6 uuid := gen_random_uuid();
  v_p7 uuid := gen_random_uuid();  v_p8a uuid := gen_random_uuid();  v_p8b uuid := gen_random_uuid();
  -- job B (valor zero): um TRD
  v_orcb uuid := gen_random_uuid();  v_opb uuid := gen_random_uuid();  v_ib uuid := gen_random_uuid();
  v_db uuid := gen_random_uuid();  v_ab uuid := gen_random_uuid();  v_jobb uuid := gen_random_uuid();
  v_eb uuid := gen_random_uuid();  v_pb uuid := gen_random_uuid();
  -- job C (R$): PR JUR dividida (b1+b2 / b3) → TRD inteira (com prioridade) → REV → FIN sem executor
  v_orcc uuid := gen_random_uuid();  v_opc uuid := gen_random_uuid();  v_ic uuid := gen_random_uuid();
  v_dc uuid := gen_random_uuid();
  v_b1 uuid := gen_random_uuid();  v_b2 uuid := gen_random_uuid();  v_b3 uuid := gen_random_uuid();
  v_jobc uuid := gen_random_uuid();
  v_c1 uuid := gen_random_uuid();  v_c2 uuid := gen_random_uuid();  v_c3 uuid := gen_random_uuid();
  v_c4 uuid := gen_random_uuid();
  v_c1a uuid := gen_random_uuid();  v_c1b uuid := gen_random_uuid();  v_pc2t uuid := gen_random_uuid();
  v_pc3 uuid := gen_random_uuid();  v_pc4 uuid := gen_random_uuid();
  v_doc2 uuid;
  -- jobs D (liberado), E (cancelado), F (aprovação desfeita), G (só etapas removidas)
  v_jobd uuid;  v_jobe uuid;  v_jobf uuid;  v_jobg uuid;
  v_linha public.job_etapa_partes;
  v_antes timestamptz;
  v_json  jsonb;
  v_json2 jsonb;
  v_dados jsonb;
  v_txt   text;
  v_f     text;
  v_funcs text[] := array['iniciar_parte(%L)', 'pausar_parte(%L)', 'retomar_parte(%L)', 'priorizar_parte(%L)',
                          'tirar_prioridade(%L)', 'concluir_parte(%L)'];
begin
  select id, nome into v_exec, v_nome_exec from public.pessoas where id_legado = 'rls:executor';
  select id into v_coord from public.pessoas where id_legado = 'rls:coordenacao';
  select id into v_com from public.pessoas where id_legado = 'rls:comercial';
  if v_exec is null or v_coord is null or v_com is null then
    raise exception 'FALHOU: pessoas de teste rls:* ausentes (npm run rls:preparar)';
  end if;
  select id into v_ext from public.pessoas where tipo = 'EXT' and ativo and perfil is null order by id limit 1;
  select id into v_cli from public.clientes order by criado_em, id limit 1;
  if v_ext is null or v_cli is null then
    raise exception 'FALHOU: falta cliente ou executor externo na homologação (npm run dados-teste)';
  end if;
  v_qtd_coord := coalesce(array_length(public.pessoas_por_perfil('{coordenacao}'), 1), 0);
  perform public._t_igual('o detector de chave de valor funciona',
    public._t_chave_proibida('{"a": [{"b": {"preco_unitario": 1}}], "moeda": "BRL"}'), 'moeda, preco_unitario');

  -- 0. Privilégios: as seis e as duas leituras só para authenticated; as internas para ninguém -----------------------
  perform public._t_igual('authenticated executa iniciar',
    has_function_privilege('authenticated', 'public.iniciar_parte(uuid, timestamptz, uuid, jsonb)', 'execute')::text, 'true');
  perform public._t_igual('anon não executa concluir',
    has_function_privilege('anon', 'public.concluir_parte(uuid, integer, jsonb, uuid[], timestamptz)', 'execute')::text, 'false');
  perform public._t_igual('service_role não executa pausar',
    has_function_privilege('service_role', 'public.pausar_parte(uuid, timestamptz)', 'execute')::text, 'false');
  perform public._t_igual('authenticated executa minhas_tarefas',
    has_function_privilege('authenticated', 'public.minhas_tarefas(uuid)', 'execute')::text, 'true');
  perform public._t_igual('anon não executa meu_historico',
    has_function_privilege('anon', 'public.meu_historico(uuid, text)', 'execute')::text, 'false');
  foreach v_f in array array['public.parte_para_trabalho(uuid)', 'public.job_para_executor(uuid)',
      'public.job_em_standby(uuid)', 'public.arquivos_para_contar(uuid)', 'public.fin_do_revisor(uuid)',
      'public.registrar_evento(uuid, public.evento_trabalho)', 'public.trabalho_complementos(uuid[])'] loop
    perform public._t_igual('interna sem grant: ' || v_f, has_function_privilege('authenticated', v_f, 'execute')::text, 'false');
  end loop;

  -- 1. Dados (dono do banco; sem gastar número) ---------------------------------------------------------------------
  insert into public.orcamentos (id, numero_legado, cliente_id, moeda, consultor_id)
    values (v_orc, 'T78-A-' || v_orc, v_cli, 'BRL', v_com);
  insert into public.orcamentos (id, numero_legado, cliente_id, moeda, total_manual, dispensa_minimo)
    values (v_orcb, 'T78-B-' || v_orcb, v_cli, 'BRL', 0, true);
  insert into public.orcamentos (id, numero_legado, cliente_id, moeda) values (v_orcc, 'T78-C-' || v_orcc, v_cli, 'BRL');
  insert into public.orcamento_opcoes (id, orcamento_id, moeda, numero)
    values (v_op, v_orc, 'BRL', 1), (v_opb, v_orcb, 'BRL', 1), (v_opc, v_orcc, 'BRL', 1);
  insert into public.orcamento_itens (id, opcao_id, moeda, ordem, servico) values
    (v_i1, v_op, 'BRL', 0, 'juramentada'), (v_i2, v_op, 'BRL', 1, 'simples'),
    (v_ib, v_opb, 'BRL', 0, 'simples'), (v_ic, v_opc, 'BRL', 0, 'juramentada');
  insert into public.orcamento_item_destinos (id, item_id, moeda, ordem, preco_unitario) values
    (v_d1, v_i1, 'BRL', 0, 95), (v_d2, v_i1, 'BRL', 1, 95), (v_d3, v_i2, 'BRL', 0, 0.085),
    (v_db, v_ib, 'BRL', 0, 0), (v_dc, v_ic, 'BRL', 0, 80);
  insert into public.orcamento_item_arquivos (id, item_id, ordem, nome, paginas, palavras) values
    (v_a1, v_i1, 0, 'certidao.pdf', 10, 1000), (v_a2, v_i1, 1, 'historico.pdf', 4, 400),
    (v_a3, v_i1, 2, 'diploma.pdf', 2, 200), (v_a4, v_i2, 0, 'manual.docx', 5, 500),
    (v_ab, v_ib, 0, 'contract.docx', 2, 300),
    (v_b1, v_ic, 0, 'rg.pdf', 1, 100), (v_b2, v_ic, 1, 'cpf.pdf', 1, 200), (v_b3, v_ic, 2, 'cnh.pdf', 1, 300);

  insert into public.jobs (id, orcamento_id, opcao_id, numero, prazo_tipo, prazo, prazo_hora)
    values (v_job, v_orc, v_op, 999801, 'fatal', '2026-12-18', '18:00');
  insert into public.jobs (id, orcamento_id, opcao_id, numero) values (v_jobb, v_orcb, v_opb, 999802);
  insert into public.jobs (id, orcamento_id, opcao_id, numero, prazo) values (v_jobc, v_orcc, v_opc, 999803, '2026-12-20');
  insert into public.job_parciais (id, job_id, item_id, arquivo_id, numero, pagina_de, pagina_ate) values
    (v_pc1, v_job, v_i1, v_a1, 1, 1, 5), (v_pc2, v_job, v_i1, v_a1, 2, 6, 10);
  insert into public.job_etapas (id, job_id, item_id, destino_id, cadeia, ordem, etapa_cod, revisor_finaliza) values
    (v_e1, v_job, v_i1, null, 1, 1, 'PR JUR', false),
    (v_e2, v_job, v_i1, v_d1, 1, 2, 'TRD', false),
    (v_e3, v_job, v_i1, v_d1, 1, 3, 'REV', true),
    (v_e4, v_job, v_i1, v_d1, 1, 4, 'FIN', false),
    (v_e7, v_job, v_i1, v_d2, 1, 5, 'TRD', false),
    (v_e8, v_job, v_i1, v_d2, 1, 6, 'REV', false),
    (v_e5, v_job, v_i2, v_d3, 2, 7, 'TRD', false),
    (v_e6, v_job, v_i2, v_d3, 2, 8, 'CERT', false),
    (v_eb, v_jobb, v_ib, v_db, 1, 1, 'TRD', false),
    (v_c1, v_jobc, v_ic, null, 1, 1, 'PR JUR', false),
    (v_c2, v_jobc, v_ic, v_dc, 1, 2, 'TRD', false),
    (v_c3, v_jobc, v_ic, v_dc, 1, 3, 'REV', false),
    (v_c4, v_jobc, v_ic, v_dc, 1, 4, 'FIN', false);
  insert into public.job_etapa_partes (id, etapa_id, numero, executor_id, parcial_id, palavras, prazo, prazo_hora, priorizada_em) values
    (v_p1, v_e1, 1, v_exec, null, null, null, null, null),
    (v_p2, v_e2, 1, v_exec, null, null, null, null, null),
    (v_p3, v_e3, 1, v_exec, null, null, null, null, null),
    (v_p4, v_e4, 1, null, null, null, null, null, null),
    (v_p7, v_e7, 1, v_coord, null, 999, null, null, null),
    (v_p8a, v_e8, 1, v_exec, v_pc1, null, null, null, null),
    (v_p8b, v_e8, 2, v_exec, v_pc2, null, null, null, null),
    (v_p5, v_e5, 1, v_ext, null, null, null, null, null),
    (v_p6, v_e6, 1, v_ext, null, null, null, null, null),
    (v_pb, v_eb, 1, v_exec, null, null, null, null, null),
    (v_c1a, v_c1, 1, v_exec, null, null, null, null, null),
    (v_c1b, v_c1, 2, v_exec, null, null, null, null, null),
    (v_pc2t, v_c2, 1, v_exec, null, 600, '2026-12-19', '10:00', '2026-12-01 09:00:00-03'),
    (v_pc3, v_c3, 1, v_exec, null, null, null, null, null),
    (v_pc4, v_c4, 1, null, null, null, null, null, null);
  insert into public.parte_arquivos (parte_id, arquivo_id) values (v_c1a, v_b1), (v_c1a, v_b2), (v_c1b, v_b3);
  set constraints all immediate;
  set constraints all deferred;

  -- 2. Permissões (Plano §5; D11) ------------------------------------------------------------------------------------
  foreach v_txt in array array['comercial', 'financeiro', 'inativo'] loop
    perform public._t_como(v_txt);
    foreach v_f in array v_funcs loop
      perform public._t_erra('select public.' || format(v_f, v_p2), '[42501]');
      perform public._t_erra('select public.' || format(v_f, gen_random_uuid()), '[42501]');   -- antes de procurar
    end loop;
    reset role;
  end loop;
  perform public._t_anonimo();
  foreach v_f in array v_funcs loop
    perform public._t_erra('select public.' || format(v_f, v_p2), '[42501]');
  end loop;
  perform public._t_erra('select public.minhas_tarefas()', '[42501]');
  perform public._t_erra('select public.meu_historico()', '[42501]');
  reset role;
  perform public._t_como('executor');
  perform public._t_erra(format('select public.iniciar_parte(%L)', gen_random_uuid()), 'Parte não encontrada. [P0001]');
  -- parte de outra pessoa (rls:coordenacao): 42501 em iniciar, retomar, concluir e pausar; prioridade: só a coordenação
  perform public._t_erra(format('select public.iniciar_parte(%L)', v_p7), '[42501]');
  perform public._t_erra(format('select public.retomar_parte(%L)', v_p7), '[42501]');
  perform public._t_erra(format('select public.concluir_parte(%L)', v_p7), '[42501]');
  perform public._t_erra(format('select public.pausar_parte(%L)', v_p7), '[42501]');
  perform public._t_erra(format('select public.pausar_parte(%L)', v_p4), '[42501]');   -- sem executor
  perform public._t_erra(format('select public.priorizar_parte(%L)', v_p2), '[42501]');
  perform public._t_erra(format('select public.tirar_prioridade(%L)', v_p2), '[42501]');
  -- parte sem executor também não é dele
  perform public._t_erra(format('select public.iniciar_parte(%L)', v_p4), '[42501]');
  reset role;

  -- 3. Recusas de estado e versão ---------------------------------------------------------------------------------------
  perform public._t_como('coordenacao');
  perform public._t_erra(format('select public.iniciar_parte(%L)', v_p4), 'Esta parte está sem executor.');
  perform public._t_erra(format('select public.priorizar_parte(%L)', v_p4), 'Esta parte está sem executor.');
  perform public._t_erra(format('select public.concluir_parte(%L)', v_p4), 'Esta parte está sem executor.');
  perform public._t_erra(format('select public.pausar_parte(%L)', v_p2), 'Só dá para pausar uma parte já iniciada.');
  reset role;
  perform public._t_como('executor');
  perform public._t_erra(format('select public.retomar_parte(%L)', v_p2), 'Esta parte não está pausada.');
  perform public._t_erra(format('select public.concluir_parte(%L)', v_p2), 'Clique em Iniciar antes de concluir.');
  perform public._t_erra(format('select public.pausar_parte(%L)', v_p2), 'Só dá para pausar uma parte já iniciada.');
  perform public._t_erra(format('select public.iniciar_parte(%L, ''2000-01-01T00:00:00Z'')', v_p2), '[PT409]');
  perform public._t_erra(format('select public.iniciar_parte(%L, null, null, ''[]'')', v_p2), 'Dados inválidos (divisão).');

  -- 4. Iniciar, pausar, retomar, prioridade (eventos, avisos, ação repetida) -----------------------------------------------
  select atualizado_em into v_antes from public.job_etapa_partes where id = v_p2;
  v_linha := public.iniciar_parte(v_p2, v_antes);
  perform public._t_igual('iniciada', (v_linha.iniciada_em is not null)::text, 'true');
  perform public._t_igual('evento iniciar', public._t_eventos(v_p2, 'iniciar'), '1');
  v_linha := public.iniciar_parte(v_p2, '2000-01-01T00:00:00Z');   -- repetida: antes da versão (D7)
  perform public._t_igual('iniciar repetido: nada novo', public._t_eventos(v_p2), '1');
  reset role;
  perform public._t_igual('evento por quem agiu',
    (select (por = v_exec)::text from public.trabalho_eventos where parte_id = v_p2 and tipo = 'iniciar'), 'true');

  perform public._t_como('coordenacao');
  v_linha := public.pausar_parte(v_p2);
  perform public._t_igual('pausada', v_linha.pausada::text, 'true');
  perform public.pausar_parte(v_p2);
  reset role;
  perform public._t_igual('evento pausar (uma vez)', public._t_eventos(v_p2, 'pausar'), '1');
  perform public._t_igual('evento pausar por quem agiu',
    (select (por = v_coord)::text from public.trabalho_eventos where parte_id = v_p2 and tipo = 'pausar'), 'true');
  perform public._t_igual('aviso pausa (uma vez)', public._t_avisos(v_p2, 'pausa'), '1');
  select texto, dados into v_txt, v_dados from public.avisos where parte_id = v_p2 and tipo = 'pausa';
  perform public._t_igual('texto da pausa', v_txt, 'TRD foi pausado pela coordenação');
  perform public._t_igual('dados da pausa', v_dados::text, '{"etapa": "TRD"}');
  perform public._t_igual('pausa vai ao executor',
    (select (pessoa_id = v_exec)::text from public.avisos where parte_id = v_p2 and tipo = 'pausa'), 'true');

  perform public._t_como('executor');
  perform public._t_erra(format('select public.iniciar_parte(%L)', v_p2), 'Esta parte está pausada: use Retomar.');
  perform public._t_erra(format('select public.concluir_parte(%L)', v_p2), 'Retome a parte antes de concluir.');
  v_linha := public.retomar_parte(v_p2);
  perform public._t_igual('retomada', v_linha.pausada::text, 'false');
  perform public.retomar_parte(v_p2);
  perform public._t_igual('evento retomar (uma vez)', public._t_eventos(v_p2, 'retomar'), '1');
  reset role;
  perform public._t_igual('retomar sem aviso', (select count(*)::text from public.avisos where parte_id = v_p2), '1');

  perform public._t_como('coordenacao');
  v_linha := public.priorizar_parte(v_p2);
  perform public._t_igual('priorizada', (v_linha.priorizada_em is not null)::text, 'true');
  perform public.priorizar_parte(v_p2);
  perform public._t_igual('prioridade sem evento', public._t_eventos(v_p2), '3');
  perform public._t_igual('aviso prio (uma vez)', public._t_avisos(v_p2, 'prio'), '1');
  v_linha := public.tirar_prioridade(v_p2);
  perform public._t_igual('sem prioridade', (v_linha.priorizada_em is null)::text, 'true');
  perform public.tirar_prioridade(v_p2);
  reset role;
  perform public._t_igual('tirar prioridade sem aviso', (select count(*)::text from public.avisos where parte_id = v_p2), '2');
  perform public._t_igual('texto da prioridade',
    (select texto from public.avisos where parte_id = v_p2 and tipo = 'prio'),
    'PRIORIDADE: TRD — passe na frente do que estiver fazendo');

  -- 4b. O executor pausa a própria parte (T-119): evento dele, nenhum aviso, repetir não grava ------------------------
  perform public._t_como('executor');
  perform public._t_erra(format('select public.pausar_parte(%L, ''2000-01-01T00:00:00Z'')', v_p2), '[PT409]');
  v_linha := public.pausar_parte(v_p2);
  perform public._t_igual('pausada pelo executor', v_linha.pausada::text, 'true');
  perform public.pausar_parte(v_p2, '2000-01-01T00:00:00Z');   -- repetida: antes da versão (D7)
  perform public._t_erra(format('select public.concluir_parte(%L)', v_p2), 'Retome a parte antes de concluir.');
  reset role;
  perform public._t_como('coordenacao');
  perform public.pausar_parte(v_p2);                                  -- já pausada: nada
  reset role;
  perform public._t_igual('evento pausar do executor (só um a mais)', public._t_eventos(v_p2, 'pausar'), '2');
  perform public._t_igual('um evento pausar por quem agiu (executor)',
    (select count(*)::text from public.trabalho_eventos where parte_id = v_p2 and tipo = 'pausar' and por = v_exec), '1');
  perform public._t_igual('pausar a própria parte: nenhum aviso novo',
    (select count(*)::text from public.avisos where parte_id = v_p2), '2');
  perform public._t_como('executor');
  perform public.retomar_parte(v_p2);
  perform public._t_igual('executor retoma o que ele pausou', public._t_eventos(v_p2, 'retomar'), '2');
  reset role;

  -- 5. Stand by (período gravado como dono do banco; as funções do stand by são testadas em standby.sql) ----------------
  insert into public.standby_periodos (job_id, inicio, motivo)
    values (v_job, (now() at time zone 'America/Sao_Paulo')::date, 'teste do trabalho');
  perform public._t_como('executor');
  perform public._t_erra(format('select public.iniciar_parte(%L)', v_p3), 'Job em stand by: não dá para iniciar.');
  perform public._t_erra(format('select public.concluir_parte(%L)', v_p2), 'Job em stand by: não dá para concluir.');
  perform public._t_erra(format('select public.pausar_parte(%L)', v_p2), 'Job em stand by: não dá para pausar.');
  reset role;
  perform public._t_como('coordenacao');
  perform public.pausar_parte(v_p2);                                  -- a coordenação pausa e prioriza em stand by
  perform public.priorizar_parte(v_p2);
  perform public._t_erra(format('select public.retomar_parte(%L)', v_p2), 'Job em stand by: não dá para retomar.');
  reset role;
  update public.standby_periodos set fim = inicio, dias_uteis_parados = 0 where job_id = v_job and fim is null;
  perform public._t_como('executor');
  perform public.retomar_parte(v_p2);
  reset role;
  perform public._t_como('coordenacao');
  perform public.tirar_prioridade(v_p2);
  reset role;

  -- 6. PR JUR: palavras obrigatórias por arquivo e propagação (R7, R8) -------------------------------------------------
  perform public._t_como('executor');
  perform public.iniciar_parte(v_p1);
  perform public._t_erra(format('select public.concluir_parte(%L)', v_p1), 'Informe as palavras de cada arquivo');
  perform public._t_erra(format('select public.concluir_parte(%L, 600)', v_p1), 'Informe as palavras de cada arquivo');
  perform public._t_erra(format('select public.concluir_parte(%L, null, %L)', v_p1,
    jsonb_build_array(jsonb_build_object('arquivo_id', v_a1, 'palavras', 0), jsonb_build_object('arquivo_id', v_a2, 'palavras', 1),
                      jsonb_build_object('arquivo_id', v_a3, 'palavras', 1))), 'Informe as palavras de cada arquivo');
  perform public._t_erra(format('select public.concluir_parte(%L, null, %L)', v_p1,
    jsonb_build_array(jsonb_build_object('arquivo_id', v_a1, 'palavras', -3), jsonb_build_object('arquivo_id', v_a2, 'palavras', 1),
                      jsonb_build_object('arquivo_id', v_a3, 'palavras', 1))), 'Informe as palavras de cada arquivo');
  perform public._t_erra(format('select public.concluir_parte(%L, null, %L)', v_p1,
    jsonb_build_array(jsonb_build_object('arquivo_id', v_a1, 'palavras', 1.5), jsonb_build_object('arquivo_id', v_a2, 'palavras', 1),
                      jsonb_build_object('arquivo_id', v_a3, 'palavras', 1))), 'Informe as palavras de cada arquivo');
  perform public._t_erra(format('select public.concluir_parte(%L, null, %L)', v_p1,
    jsonb_build_array(jsonb_build_object('arquivo_id', v_a1, 'palavras', 1), jsonb_build_object('arquivo_id', v_a2, 'palavras', 1))),
    'uma vez cada');
  perform public._t_erra(format('select public.concluir_parte(%L, null, %L)', v_p1,
    jsonb_build_array(jsonb_build_object('arquivo_id', v_a1, 'palavras', 1), jsonb_build_object('arquivo_id', v_a2, 'palavras', 1),
                      jsonb_build_object('arquivo_id', v_a3, 'palavras', 1), jsonb_build_object('arquivo_id', v_a4, 'palavras', 1))),
    'uma vez cada');
  perform public._t_erra(format('select public.concluir_parte(%L, null, %L)', v_p1,
    jsonb_build_array(jsonb_build_object('arquivo_id', v_a1, 'palavras', 1), jsonb_build_object('arquivo_id', v_a1, 'palavras', 1),
                      jsonb_build_object('arquivo_id', v_a3, 'palavras', 1))), 'uma vez cada');
  perform public._t_erra(format('select public.concluir_parte(%L, 7, %L)', v_p1,
    jsonb_build_array(jsonb_build_object('arquivo_id', v_a1, 'palavras', 1), jsonb_build_object('arquivo_id', v_a2, 'palavras', 1),
                      jsonb_build_object('arquivo_id', v_a3, 'palavras', 1))), 'não confere com a soma');
  v_linha := public.concluir_parte(v_p1, null, jsonb_build_array(
    jsonb_build_object('arquivo_id', v_a3, 'palavras', 300), jsonb_build_object('arquivo_id', v_a1, 'palavras', 100),
    jsonb_build_object('arquivo_id', v_a2, 'palavras', 200)));
  perform public._t_igual('total = soma', v_linha.palavras_contadas::text, '600');
  perform public._t_igual('concluída por quem', (v_linha.concluida_por = v_exec)::text, 'true');
  reset role;
  perform public._t_igual('palavras por arquivo',
    (select string_agg(palavras::text, ',' order by palavras) from public.parte_arquivo_palavras where parte_id = v_p1), '100,200,300');
  perform public._t_igual('propagou para TRD, REV e FIN do item sem palavras',
    (select string_agg(coalesce(palavras::text, '-'), ',' order by id) from public.job_etapa_partes where id in (v_p2, v_p3, v_p4)),
    (select string_agg('600', ',') from generate_series(1, 3)));
  perform public._t_igual('TRD com palavras não muda', (select palavras::text from public.job_etapa_partes where id = v_p7), '999');
  perform public._t_igual('REV dividida não recebe',
    (select count(*)::text from public.job_etapa_partes where etapa_id = v_e8 and palavras is not null), '0');
  perform public._t_igual('outro item não recebe', (select coalesce(palavras::text, '-') from public.job_etapa_partes where id = v_p5), '-');
  select dados into v_dados from public.avisos where parte_id = v_p1 and tipo = 'concluido' limit 1;
  perform public._t_igual('aviso PR JUR: palavras e sem parte', (v_dados ->> 'palavras') || '|' || coalesce(v_dados ->> 'parte', '-'), '600|-');

  -- 7. TRD: conclusão, aviso à coordenação, próximas (R6, R10; D5), ação repetida -----------------------------------------
  perform public._t_como('executor');
  perform public._t_erra(format('select public.concluir_parte(%L, 0)', v_p2), 'maior que zero');
  perform public._t_erra(format('select public.concluir_parte(%L, null, %L)', v_p2,
    jsonb_build_array(jsonb_build_object('arquivo_id', v_a1, 'palavras', 1))), 'não recebe palavras por arquivo');
  v_linha := public.concluir_parte(v_p2, null, null, array[v_e3, gen_random_uuid(), v_e1]);
  perform public._t_igual('concluída', (v_linha.concluida_em is not null)::text, 'true');
  v_linha := public.concluir_parte(v_p2, null, null, null, '2000-01-01T00:00:00Z');   -- repetida
  perform public._t_igual('concluir repetido: um evento', public._t_eventos(v_p2, 'concluir'), '1');
  perform public._t_erra(format('select public.iniciar_parte(%L)', v_p2), 'Esta parte já foi concluída.');
  perform public._t_erra(format('select public.retomar_parte(%L)', v_p2), 'Esta parte já foi concluída.');
  perform public._t_erra(format('select public.pausar_parte(%L)', v_p2), 'Esta parte já foi concluída.');
  reset role;
  perform public._t_como('coordenacao');
  perform public._t_erra(format('select public.pausar_parte(%L)', v_p2), 'Esta parte já foi concluída.');
  perform public._t_erra(format('select public.priorizar_parte(%L)', v_p2), 'Esta parte já foi concluída.');
  perform public._t_erra(format('select public.tirar_prioridade(%L)', v_p2), 'Esta parte já foi concluída.');
  reset role;
  perform public._t_igual('um aviso concluído por pessoa da coordenação', public._t_avisos(v_p2, 'concluido'), v_qtd_coord::text);
  perform public._t_igual('nenhum aviso para quem concluiu',
    (select count(*)::text from public.avisos where parte_id = v_p2 and tipo = 'concluido' and pessoa_id = v_exec), '0');
  select dados into v_dados from public.avisos where parte_id = v_p2 and tipo = 'concluido' limit 1;
  perform public._t_igual('dados do concluído (TRD)', v_dados::text, jsonb_build_object(
    'etapa', 'TRD', 'prox', 'próximo: REV (' || v_nome_exec || ')', 'pronto', false, 'proximas',
    jsonb_build_array(jsonb_build_object('etapa', 'REV', 'etapaId', v_e3, 'executorIds', jsonb_build_array(v_exec),
                                         'semExecutor', false)),
    'faltamPartes', 0, 'finConcluida', false, 'precisaAlocar', false)::text);

  -- 8. REV com revisor que finaliza: a FIN conclui junto (R9) ------------------------------------------------------------
  perform public._t_como('executor');
  perform public.iniciar_parte(v_p3);
  v_linha := public.concluir_parte(v_p3, null, null, array[v_e4]);
  reset role;
  perform public._t_igual('FIN concluída no mesmo instante, com o executor da REV e quem concluiu',
    (select (concluida_em = v_linha.concluida_em and executor_id = v_exec and concluida_por = v_exec and not pausada)::text
     from public.job_etapa_partes where id = v_p4), 'true');
  perform public._t_igual('evento concluir na FIN', public._t_eventos(v_p4, 'concluir'), '1');
  select dados into v_dados from public.avisos where parte_id = v_p3 and tipo = 'concluido' limit 1;
  perform public._t_igual('aviso REV: FIN concluída, etapa concluída ignorada em próximas',
    (v_dados ->> 'finConcluida') || '|' || (v_dados -> 'proximas')::text || '|' || coalesce(v_dados ->> 'prox', '-'), 'true|[]|-');

  -- 9. Parciais: rótulo "PC1" (coordenação inicia e pausa; executor retoma e conclui) -----------------------------------
  perform public._t_como('coordenacao');
  perform public.iniciar_parte(v_p8a);
  perform public.pausar_parte(v_p8a);
  perform public.priorizar_parte(v_p8b);
  perform public._t_erra(format('select public.iniciar_parte(%L, null, %L, %L)', v_p8b, v_a1,
    jsonb_build_array(jsonb_build_object('arquivo_id', v_a1))), 'já foi dividida');
  reset role;
  perform public._t_igual('texto da pausa na parcial',
    (select texto || '|' || (dados ->> 'parte') from public.avisos where parte_id = v_p8a and tipo = 'pausa'),
    'REV · PC1 foi pausado pela coordenação|PC1');
  perform public._t_igual('texto da prioridade na parcial',
    (select texto from public.avisos where parte_id = v_p8b and tipo = 'prio'),
    'PRIORIDADE: REV · PC2 — passe na frente do que estiver fazendo');
  perform public._t_como('executor');
  perform public.retomar_parte(v_p8a);
  perform public.concluir_parte(v_p8a);
  reset role;
  select dados into v_dados from public.avisos where parte_id = v_p8a and tipo = 'concluido' limit 1;
  perform public._t_igual('aviso da parcial', (v_dados ->> 'parte') || '|' || (v_dados ->> 'prox') || '|' || (v_dados ->> 'faltamPartes'),
    'PC1|faltam 1 parte(s) de REV|1');

  -- 10. Externo: sem aviso; a coordenação conclui pausada e não iniciada ------------------------------------------------
  perform public._t_como('coordenacao');
  perform public.iniciar_parte(v_p5);
  perform public._t_erra(format('select public.iniciar_parte(%L, null, %L, %L)', v_p5, v_a4,
    jsonb_build_array(jsonb_build_object('arquivo_id', v_a4))), 'já foi dividida ou iniciada');
  perform public.pausar_parte(v_p5);
  perform public.priorizar_parte(v_p5);
  v_linha := public.concluir_parte(v_p5);
  perform public._t_igual('coordenação conclui pausada: pausa desfeita', v_linha.pausada::text, 'false');
  v_linha := public.concluir_parte(v_p6);
  perform public._t_igual('coordenação conclui não iniciada', (v_linha.iniciada_em is null and v_linha.concluida_por = v_coord)::text, 'true');
  reset role;
  perform public._t_igual('externo e coordenação: nenhum aviso',
    (select count(*)::text from public.avisos where parte_id in (v_p5, v_p6)), '0');

  -- 11. Divisão para iniciar um documento (R2, D4) ---------------------------------------------------------------------
  perform public._t_como('executor');
  perform public._t_erra(format('select public.iniciar_parte(%L, null, %L)', v_pc2t, v_b2), 'Dados inválidos (divisão).');
  perform public._t_erra(format('select public.iniciar_parte(%L, null, %L, %L)', v_pc2t, v_b2,
    jsonb_build_array(jsonb_build_object('arquivo_id', v_b2, 'palavras', 1, 'executor_id', v_coord))), 'Dados inválidos (divisão).');
  perform public._t_erra(format('select public.iniciar_parte(%L, null, %L, %L)', v_pc2t, v_b2,
    jsonb_build_array(jsonb_build_object('arquivo_id', v_b2), jsonb_build_object('arquivo_id', v_a1))), 'Arquivo de outro serviço');
  perform public._t_erra(format('select public.iniciar_parte(%L, null, %L, %L)', v_pc2t, v_b2,
    jsonb_build_array(jsonb_build_object('arquivo_id', v_b2), jsonb_build_object('arquivo_id', v_b2))), 'Arquivo repetido');
  perform public._t_erra(format('select public.iniciar_parte(%L, null, %L, %L)', v_pc2t, v_b2,
    jsonb_build_array(jsonb_build_object('arquivo_id', v_b1), jsonb_build_object('arquivo_id', v_b3))), 'não está na divisão');
  perform public._t_erra(format('select public.iniciar_parte(%L, null, %L, %L)', v_c1a, v_b1,
    jsonb_build_array(jsonb_build_object('arquivo_id', v_b1))), 'já foi dividida');
  -- Revisão do PR #58: divisão que deixa documento de fora é recusada (sem preparação contada: os 3 arquivos).
  perform public._t_erra(format('select public.iniciar_parte(%L, null, %L, %L)', v_pc2t, v_b2,
    jsonb_build_array(jsonb_build_object('arquivo_id', v_b2))), 'todos os documentos');
  perform public._t_erra(format('select public.iniciar_parte(%L, null, %L, %L)', v_pc2t, v_b2,
    jsonb_build_array(jsonb_build_object('arquivo_id', v_b2), jsonb_build_object('arquivo_id', v_b3))), 'todos os documentos');
  -- Com a preparação contada por arquivo em todas as partes (Doc. 01 e Doc. 03), a divisão é só desses dois.
  -- Bloco desfeito no fim (subtransação): o resto do teste segue sem a contagem.
  reset role;
  begin
    insert into public.parte_arquivo_palavras (parte_id, arquivo_id, palavras) values (v_c1a, v_b1, 5), (v_c1b, v_b3, 9);
    perform public._t_como('executor');
    perform public._t_erra(format('select public.iniciar_parte(%L, null, %L, %L)', v_pc2t, v_b3,
      jsonb_build_array(jsonb_build_object('arquivo_id', v_b1), jsonb_build_object('arquivo_id', v_b2),
        jsonb_build_object('arquivo_id', v_b3))), 'todos os documentos');
    perform public.iniciar_parte(v_pc2t, null, v_b3,
      jsonb_build_array(jsonb_build_object('arquivo_id', v_b3, 'palavras', 9), jsonb_build_object('arquivo_id', v_b1, 'palavras', 5)));
    reset role;
    perform public._t_igual('divisão pela preparação: só os documentos contados',
      (select string_agg(p.numero || ':' || a.nome, ' ' order by p.numero) from public.job_etapa_partes p
       join public.parte_arquivos pa on pa.parte_id = p.id join public.orcamento_item_arquivos a on a.id = pa.arquivo_id
       where p.etapa_id = v_c2), '1:rg.pdf 2:cnh.pdf');
    raise exception 'T78_DESFAZ';
  exception when raise_exception then
    if sqlerrm <> 'T78_DESFAZ' then
      raise;
    end if;
  end;
  reset role;
  -- A parte original volta a ter o número 1 na divisão (D4), mesmo que estivesse com outro.
  update public.job_etapa_partes set numero = 7 where id = v_pc2t;
  perform public._t_como('executor');
  v_json :=jsonb_build_array(jsonb_build_object('arquivo_id', v_b3, 'palavras', 30),
    jsonb_build_object('arquivo_id', v_b1, 'palavras', 10), jsonb_build_object('arquivo_id', v_b2, 'palavras', 20));
  v_linha := public.iniciar_parte(v_pc2t, null, v_b2, v_json);
  v_doc2 := v_linha.id;
  perform public._t_igual('iniciou só o Doc. 02', (v_linha.iniciada_em is not null and v_linha.numero = 2)::text, 'true');
  v_linha := public.iniciar_parte(v_pc2t, null, v_b2, v_json);   -- repetida (o segundo clique chega com o id original)
  perform public._t_igual('repetida devolve a mesma parte', (v_linha.id = v_doc2)::text, 'true');
  -- Repetida depois que a coordenação passou o documento para outra pessoa: não devolve a parte alheia.
  reset role;
  -- T-176: o gatilho não deixa trocar o executor de parte iniciada; o teste força o caso (defesa de iniciar_parte).
  alter table public.job_etapa_partes disable trigger job_etapa_partes_executor_travado;
  update public.job_etapa_partes set executor_id = v_coord where id = v_doc2;
  perform public._t_como('executor');
  perform public._t_erra(format('select public.iniciar_parte(%L, null, %L, %L)', v_pc2t, v_b2, v_json), 'já foi dividida');
  reset role;
  update public.job_etapa_partes set executor_id = v_exec where id = v_doc2;
  alter table public.job_etapa_partes enable trigger job_etapa_partes_executor_travado;
  perform public._t_igual('3 partes na ordem do item, herdando executor, prazo, hora e prioridade',
    (select string_agg(format('%s:%s:%s:%s:%s:%s:%s', p.numero, a.nome, p.palavras, p.executor_id = v_exec, p.prazo,
                              p.prazo_hora, p.priorizada_em = '2026-12-01 09:00:00-03'), ' ' order by p.numero)
     from public.job_etapa_partes p join public.parte_arquivos pa on pa.parte_id = p.id
     join public.orcamento_item_arquivos a on a.id = pa.arquivo_id where p.etapa_id = v_c2),
    '1:rg.pdf:10:t:2026-12-19:10:00:00:t 2:cpf.pdf:20:t:2026-12-19:10:00:00:t 3:cnh.pdf:30:t:2026-12-19:10:00:00:t');
  perform public._t_igual('a original mantém o id e fica com o 1º arquivo',
    (select a.nome from public.parte_arquivos pa join public.orcamento_item_arquivos a on a.id = pa.arquivo_id
     where pa.parte_id = v_pc2t), 'rg.pdf');
  perform public._t_igual('só uma iniciada, um evento',
    (select count(*) filter (where iniciada_em is not null)::text || '|' ||
            (select count(*) from public.trabalho_eventos t join public.job_etapa_partes q on q.id = t.parte_id where q.etapa_id = v_c2)
     from public.job_etapa_partes where etapa_id = v_c2), '1|1');
  perform public._t_como('coordenacao');
  perform public.pausar_parte(v_doc2);
  reset role;
  perform public._t_igual('texto da pausa com documento',
    (select texto || '|' || (dados ->> 'parte') from public.avisos where parte_id = v_doc2 and tipo = 'pausa'),
    'TRD · Doc. 02 foi pausado pela coordenação|doc. 02');
  perform public._t_como('executor');
  perform public.retomar_parte(v_doc2);
  perform public.concluir_parte(v_doc2);
  reset role;
  select dados into v_dados from public.avisos where parte_id = v_doc2 and tipo = 'concluido' limit 1;
  perform public._t_igual('aviso: faltam partes',
    (v_dados ->> 'parte') || '|' || (v_dados ->> 'prox') || '|' || (v_dados ->> 'faltamPartes') || '|' || (v_dados -> 'proximas')::text,
    'doc. 02|faltam 2 parte(s) de TRD|2|[]');

  -- 12. PR JUR dividida: só propaga quando a última parte conclui; FIN sem executor nas próximas ---------------------------
  perform public._t_como('executor');
  perform public.iniciar_parte(v_c1a);
  perform public.concluir_parte(v_c1a, 12, jsonb_build_array(jsonb_build_object('arquivo_id', v_b2, 'palavras', 7),
    jsonb_build_object('arquivo_id', v_b1, 'palavras', 5)));
  perform public._t_igual('parte 1 de 2: não propaga', (select coalesce(palavras::text, '-') from public.job_etapa_partes where id = v_pc3), '-');
  perform public.iniciar_parte(v_c1b);
  perform public._t_erra(format('select public.concluir_parte(%L, null, %L)', v_c1b,
    jsonb_build_array(jsonb_build_object('arquivo_id', v_b1, 'palavras', 9))), 'uma vez cada');
  perform public.concluir_parte(v_c1b, null, jsonb_build_array(jsonb_build_object('arquivo_id', v_b3, 'palavras', 9)));
  perform public._t_igual('última parte: propaga a soma', (select palavras::text from public.job_etapa_partes where id = v_pc3), '21');
  perform public._t_igual('TRD dividida não muda',
    (select string_agg(palavras::text, ',' order by numero) from public.job_etapa_partes where etapa_id = v_c2), '10,20,30');
  perform public.iniciar_parte(v_pc3);
  perform public.concluir_parte(v_pc3, null, null, array[v_c4]);
  reset role;
  select dados into v_dados from public.avisos where parte_id = v_pc3 and tipo = 'concluido' limit 1;
  perform public._t_igual('aviso: FIN sem executor',
    (v_dados ->> 'prox') || '|' || (v_dados ->> 'precisaAlocar') || '|' || (v_dados -> 'proximas' -> 0 ->> 'semExecutor'),
    'próximo: FIN — sem executor, alocar|true|true');
  select dados into v_dados from public.avisos where parte_id = v_c1a and tipo = 'concluido' limit 1;
  perform public._t_igual('aviso: parte com 2 arquivos', v_dados ->> 'parte', 'doc. 01-02');

  -- 13. Jobs fora da fila e histórico -------------------------------------------------------------------------------------
  v_jobd := public._t_job(999804, v_cli, v_exec, timestamptz '2026-11-01 00:10:00 America/Sao_Paulo');
  v_jobe := public._t_job(999805, v_cli, v_exec, timestamptz '2026-10-31 23:50:00 America/Sao_Paulo');
  v_jobf := public._t_job(999806, v_cli, v_exec, timestamptz '2026-09-15 12:00:00 America/Sao_Paulo');
  v_jobg := public._t_job(999807, v_cli, v_exec, timestamptz '2026-08-15 12:00:00 America/Sao_Paulo');
  update public.jobs set liberado_em = now() where id = v_jobd;
  update public.jobs set cancelado_em = now() where id = v_jobe;
  update public.jobs set aprovacao_desfeita_em = now(), aprovacao_desfeita_por = v_coord, numero = null where id = v_jobf;
  update public.job_etapas set desfeita_em = now(), desfeita_por = v_coord where job_id = v_jobf;
  update public.job_etapas set removida_em = now() where job_id = v_jobg;
  set constraints all immediate;
  set constraints all deferred;
  perform public._t_como('coordenacao');
  perform public._t_erra(format('select public.iniciar_parte(%L)',
    (select p.id from public.job_etapa_partes p join public.job_etapas e on e.id = p.etapa_id where e.job_id = v_jobd and p.concluida_em is null)),
    'Este job já foi liberado ao cliente.');
  perform public._t_erra(format('select public.iniciar_parte(%L)',
    (select p.id from public.job_etapa_partes p join public.job_etapas e on e.id = p.etapa_id where e.job_id = v_jobe and p.concluida_em is null)),
    'Este job foi cancelado.');
  perform public._t_erra(format('select public.iniciar_parte(%L)',
    (select p.id from public.job_etapa_partes p join public.job_etapas e on e.id = p.etapa_id where e.job_id = v_jobf and p.concluida_em is null)),
    'Este job não está mais ativo.');
  perform public._t_erra(format('select public.priorizar_parte(%L)',
    (select p.id from public.job_etapa_partes p join public.job_etapas e on e.id = p.etapa_id where e.job_id = v_jobg and p.concluida_em is null)),
    'Esta etapa foi removida do job.');
  reset role;
  -- T-119: o executor, dono das partes desses jobs, também não pausa
  for v_f, v_txt in
    select p.id::text, j.msg from (values
      (v_jobd, 'Este job já foi liberado ao cliente.'), (v_jobe, 'Este job foi cancelado.'),
      (v_jobf, 'Este job não está mais ativo.'), (v_jobg, 'Esta etapa foi removida do job.')) j(id, msg)
    join public.job_etapas e on e.job_id = j.id
    join public.job_etapa_partes p on p.etapa_id = e.id and p.concluida_em is null
  loop
    perform public._t_como('executor');
    perform public._t_erra(format('select public.pausar_parte(%L)', v_f), v_txt);
    reset role;
  end loop;

  -- 14. minhas_tarefas (R13; Plano §6) -------------------------------------------------------------------------------------
  perform public._t_como('executor');
  v_json := public.minhas_tarefas();
  perform public._t_igual('fila: pessoa', v_json ->> 'pessoa_id', v_exec::text);
  perform public._t_igual('fila: só jobs ativos com parte aberta (A, B e C; sem D, E, F, G)',
    (select string_agg(x ->> 'numero', ',' order by (x ->> 'numero')) from jsonb_array_elements(v_json -> 'jobs') x
     where (x ->> 'id')::uuid in (v_job, v_jobb, v_jobc, v_jobd, v_jobe, v_jobf, v_jobg)), '999801,999802,999803');
  select x into v_json2 from jsonb_array_elements(v_json -> 'jobs') x where (x ->> 'id')::uuid = v_job;
  perform public._t_igual('fila: o job inteiro (partes de outras pessoas)',
    (select count(*)::text from jsonb_array_elements(v_json2 -> 'partes')), '9');
  perform public._t_igual('fila: parte de outra pessoa',
    (select count(*)::text from jsonb_array_elements(v_json2 -> 'partes') p where (p ->> 'executor_id')::uuid = v_coord), '1');
  perform public._t_igual('fila: cabeçalho', (v_json2 ->> 'cliente_nome' is not null)::text || '|' || (v_json2 ->> 'prazo_hora') || '|' ||
    (v_json2 ->> 'em_standby') || '|' || jsonb_array_length(v_json2 -> 'itens') || '|' || jsonb_array_length(v_json2 -> 'parciais'),
    'true|18:00:00|false|2|2');
  perform public._t_igual('fila: palavras por arquivo da PR JUR',
    (select count(*)::text from jsonb_array_elements(v_json2 -> 'parte_arquivo_palavras') w where (w ->> 'parte_id')::uuid = v_p1), '3');
  perform public._t_igual('fila: nenhuma chave de valor', public._t_chave_proibida(v_json), null);
  select x into v_json2 from jsonb_array_elements(v_json -> 'jobs') x where (x ->> 'id')::uuid = v_jobb;
  perform public._t_igual('fila: job de valor zero sem chave de valor', public._t_chave_proibida(v_json2), null);
  perform public._t_igual('fila: pessoas e tipos', (exists (select 1 from jsonb_array_elements(v_json -> 'pessoas') p
    where (p ->> 'id')::uuid = v_ext and p ->> 'tipo' = 'EXT'))::text || '|' ||
    (exists (select 1 from jsonb_array_elements(v_json -> 'tipos_etapa') t where t ->> 'codigo' = 'PR JUR' and (t ->> 'exige_palavras')::boolean))::text,
    'true|true');
  perform public._t_erra(format('select public.minhas_tarefas(%L)', v_coord), '[42501]');
  perform public._t_erra(format('select public.meu_historico(%L)', v_coord), '[42501]');
  reset role;
  perform public._t_como('coordenacao');
  perform public._t_igual('coordenação vê o mesmo que o executor', (public.minhas_tarefas(v_exec) = v_json)::text, 'true');
  reset role;
  perform public._t_como('comercial');
  perform public._t_igual('comercial: fila vazia', (public.minhas_tarefas() -> 'jobs')::text, '[]');
  reset role;

  -- 15. meu_historico (R14) --------------------------------------------------------------------------------------------
  perform public._t_como('executor');
  perform public._t_erra('select public.meu_historico(null, ''2026-1'')', 'Mês inválido.');
  v_json := public.meu_historico(null, '2026-10');
  perform public._t_igual('histórico: meses (São Paulo), sem desfeito nem removida',
    ((v_json -> 'meses') ? '2026-11')::text || ((v_json -> 'meses') ? '2026-10')::text || ((v_json -> 'meses') ? '2026-09')::text
    || ((v_json -> 'meses') ? '2026-08')::text, 'truetruefalsefalse');
  perform public._t_igual('histórico: do mais novo ao mais antigo',
    (select jsonb_agg(m order by m desc) from jsonb_array_elements_text(v_json -> 'meses') m)::text,
    (v_json -> 'meses')::text);
  perform public._t_igual('histórico de outubro: só o cancelado (23:50)', v_json ->> 'mes' || '|' ||
    (select string_agg(x ->> 'id', ',') from jsonb_array_elements(v_json -> 'jobs') x
     where (x ->> 'id')::uuid in (v_jobd, v_jobe, v_jobf, v_jobg)), '2026-10|' || v_jobe);
  v_json := public.meu_historico(null, '2026-11');
  perform public._t_igual('histórico de novembro: o liberado (00:10)',
    (select string_agg(x ->> 'id', ',') from jsonb_array_elements(v_json -> 'jobs') x
     where (x ->> 'id')::uuid in (v_jobd, v_jobe, v_jobf, v_jobg)), v_jobd::text);
  perform public._t_igual('histórico: nenhuma chave de valor', public._t_chave_proibida(v_json), null);
  v_json := public.meu_historico(null, '2020-01');
  perform public._t_igual('mês sem conclusão cai no mais novo', v_json ->> 'mes', v_json -> 'meses' ->> 0);
  v_json := public.meu_historico();
  perform public._t_igual('sem mês: o mais novo', v_json ->> 'mes', v_json -> 'meses' ->> 0);
  reset role;
  perform public._t_como('coordenacao');
  perform public._t_igual('coordenação vê o histórico do executor',
    (public.meu_historico(v_exec, '2026-10') ->> 'pessoa_id'), v_exec::text);
  reset role;

  -- 16. Job de valor zero: conclusão que deixa o job pronto -------------------------------------------------------
  perform public._t_como('executor');
  perform public.iniciar_parte(v_pb);
  perform public.concluir_parte(v_pb, 500);
  reset role;
  select dados into v_dados from public.avisos where parte_id = v_pb and tipo = 'concluido' limit 1;
  perform public._t_igual('aviso: pronto para liberar', v_dados::text, jsonb_build_object(
    'etapa', 'TRD', 'palavras', 500, 'prox', 'pronto para liberar', 'pronto', true, 'proximas', '[]'::jsonb,
    'faltamPartes', 0, 'finConcluida', false, 'precisaAlocar', false)::text);

  -- 17. Nenhum aviso desta tarefa leva dinheiro (texto, dados, valor) ------------------------------------------------------
  perform public._t_igual('avisos sem valor nem moeda',
    (select count(*)::text from public.avisos a join public.job_etapa_partes p on p.id = a.parte_id
     join public.job_etapas e on e.id = p.etapa_id
     where e.job_id in (v_job, v_jobb, v_jobc)
       and (a.valor is not null or a.moeda is not null or public._t_chave_proibida(a.dados) is not null
            or a.texto ~ '(R\$|US\$|[0-9]+,[0-9]{2})')), '0');
  perform public._t_igual('avisos criados (concluído, prio e pausa)',
    (select count(*) > 0 from public.avisos a join public.job_etapa_partes p on p.id = a.parte_id
     join public.job_etapas e on e.id = p.etapa_id where e.job_id = v_jobb)::text, 'true');

  set constraints all immediate;
end
$teste$;

select 'tudo certo' as resultado;

rollback;
