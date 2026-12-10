-- Teste de comportamento das conclusões pela coordenação (T-72: salvar_conclusoes, reabrir_parte e a correção de
-- palavras) contra a HOMOLOGAÇÃO. Tudo roda numa transação que termina em ROLLBACK: nada fica gravado.
--
--   npx supabase db query --remote=yunoqldzhsbqcoqgvmji -f scripts/testes-banco/conclusoes.sql
--
-- Usa as pessoas de teste `rls:*` (npm run rls:preparar), um cliente e um executor externo da homologação (npm run
-- dados-teste). Se algo estiver errado, o script para com "FALHOU: ..."; se tudo passar, devolve "tudo certo".
-- Dentro de uma transação now() não muda: as partes nascem com atualizado_em antigo (v_v), para que qualquer
-- gravação mude a versão e o conflito possa ser conferido.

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
create function public._t_eventos(p_parte uuid, p_tipo text) returns text
language sql security definer set search_path = public as $$
  select count(*)::text from public.trabalho_eventos where parte_id = p_parte and tipo::text = p_tipo
$$;
-- Situação da parte numa linha: concluída?|iniciada?|total contado|palavras previstas.
create function public._t_parte(p_parte uuid) returns text
language sql security definer set search_path = public as $$
  select format('%s|%s|%s|%s', (concluida_em is not null)::text, (iniciada_em is not null)::text,
                coalesce(palavras_contadas::text, '-'), coalesce(palavras::text, '-'))
  from public.job_etapa_partes where id = p_parte
$$;
create function public._t_arqs(p_parte uuid) returns text
language sql security definer set search_path = public as $$
  select coalesce(string_agg(palavras::text, ',' order by palavras), '-')
  from public.parte_arquivo_palavras where parte_id = p_parte
$$;
-- Uma ação de p_acoes.
create function public._t_a(p_parte uuid, p_acao text, p_palavras integer default null, p_arqs jsonb default null,
  p_versao timestamptz default '2026-12-01T10:00:00Z') returns jsonb language sql as $$
  select jsonb_build_object('parte_id', p_parte, 'acao', p_acao, 'atualizado_em', p_versao,
                            'palavras', p_palavras, 'palavras_arquivos', p_arqs)
$$;
create function public._t_salvar(p_job uuid, variadic p_acoes jsonb[]) returns text language sql as $$
  select format('select public.salvar_conclusoes(%L, %L::jsonb)', p_job, to_jsonb(p_acoes)::text)
$$;
grant execute on function public._t_uid(text), public._t_como(text), public._t_anonimo(),
  public._t_erra(text, text), public._t_igual(text, text, text), public._t_eventos(uuid, text),
  public._t_parte(uuid), public._t_arqs(uuid), public._t_a(uuid, text, integer, jsonb, timestamptz),
  public._t_salvar(uuid, jsonb[]) to public;

do $teste$
declare
  v_exec uuid;  v_coord uuid;  v_ext uuid;  v_cli uuid;
  v_v    timestamptz := '2026-12-01T10:00:00Z';
  v_orc uuid;  v_op uuid;  v_i uuid;  v_d uuid;
  v_a1 uuid := gen_random_uuid();  v_a2 uuid := gen_random_uuid();
  -- job A: PR SIM (2 arquivos) → TRD → REV (revisor finaliza) → FIN
  v_job uuid := gen_random_uuid();
  v_e1 uuid := gen_random_uuid();  v_e2 uuid := gen_random_uuid();  v_e3 uuid := gen_random_uuid();
  v_e4 uuid := gen_random_uuid();
  v_p1 uuid := gen_random_uuid();  v_p2 uuid := gen_random_uuid();  v_p3 uuid := gen_random_uuid();
  v_p4 uuid := gen_random_uuid();
  -- job B (US$, valor zero): PR JUR dividida sem arquivos (só total) → TRD de um colega interno
  v_orcb uuid;  v_opb uuid;  v_ib uuid;  v_db uuid;
  v_jobb uuid := gen_random_uuid();
  v_b1 uuid := gen_random_uuid();  v_b2 uuid := gen_random_uuid();
  v_pa uuid := gen_random_uuid();  v_pb uuid := gen_random_uuid();  v_pt uuid := gen_random_uuid();
  -- jobs liberado, cancelado e desfeito: uma TRD concluída em cada
  v_mortos uuid[] := '{}';  v_partes_mortas uuid[] := '{}';
  v_j uuid;  v_e uuid;  v_p uuid;
  v_json jsonb;
  v_acoes jsonb;
  v_antes timestamptz;
  v_txt text;
  v_f text;
  n integer;
  v_arqs_ok jsonb;
begin
  select id into v_exec from public.pessoas where id_legado = 'rls:executor';
  select id into v_coord from public.pessoas where id_legado = 'rls:coordenacao';
  if v_exec is null or v_coord is null then
    raise exception 'FALHOU: pessoas de teste rls:* ausentes (npm run rls:preparar)';
  end if;
  select id into v_ext from public.pessoas where tipo = 'EXT' and ativo and perfil is null order by id limit 1;
  select id into v_cli from public.clientes order by criado_em, id limit 1;
  if v_ext is null or v_cli is null then
    raise exception 'FALHOU: falta cliente ou executor externo na homologação (npm run dados-teste)';
  end if;

  -- 0. Privilégios --------------------------------------------------------------------------------------------------
  foreach v_f in array array['public.reabrir_parte(uuid, timestamptz)', 'public.salvar_conclusoes(uuid, jsonb)'] loop
    perform public._t_igual('authenticated executa ' || v_f, has_function_privilege('authenticated', v_f, 'execute')::text, 'true');
    perform public._t_igual('anon não executa ' || v_f, has_function_privilege('anon', v_f, 'execute')::text, 'false');
    perform public._t_igual('service_role não executa ' || v_f, has_function_privilege('service_role', v_f, 'execute')::text, 'false');
  end loop;
  foreach v_f in array array['public.conferir_palavras_da_parte(uuid, integer, jsonb)',
      'public.passar_palavras_adiante(uuid, integer)',
      'public.corrigir_palavras_da_parte(uuid, integer, jsonb)'] loop
    perform public._t_igual('interna sem grant: ' || v_f, has_function_privilege('authenticated', v_f, 'execute')::text, 'false');
    perform public._t_igual('interna sem grant (anon): ' || v_f, has_function_privilege('anon', v_f, 'execute')::text, 'false');
  end loop;

  -- 1. Dados (dono do banco; sem gastar número) ----------------------------------------------------------------------
  v_orc := gen_random_uuid();  v_op := gen_random_uuid();  v_i := gen_random_uuid();  v_d := gen_random_uuid();
  v_orcb := gen_random_uuid();  v_opb := gen_random_uuid();  v_ib := gen_random_uuid();  v_db := gen_random_uuid();
  insert into public.orcamentos (id, numero_legado, cliente_id, moeda) values (v_orc, 'T72-' || v_orc, v_cli, 'BRL');
  insert into public.orcamentos (id, numero_legado, cliente_id, moeda, total_manual, dispensa_minimo)
    values (v_orcb, 'T72-' || v_orcb, v_cli, 'USD', 0, true);
  insert into public.orcamento_opcoes (id, orcamento_id, moeda, numero) values (v_op, v_orc, 'BRL', 1), (v_opb, v_orcb, 'USD', 1);
  insert into public.orcamento_itens (id, opcao_id, moeda, ordem, servico) values
    (v_i, v_op, 'BRL', 0, 'simples'), (v_ib, v_opb, 'USD', 0, 'juramentada');
  insert into public.orcamento_item_destinos (id, item_id, moeda, ordem, preco_unitario) values
    (v_d, v_i, 'BRL', 0, 0.12), (v_db, v_ib, 'USD', 0, 0);
  insert into public.orcamento_item_arquivos (id, item_id, ordem, nome, paginas, palavras) values
    (v_a1, v_i, 0, 'um.pdf', 1, 100), (v_a2, v_i, 1, 'dois.pdf', 2, 200),
    (v_b1, v_ib, 0, 'tres.pdf', 1, 100), (v_b2, v_ib, 1, 'quatro.pdf', 1, 100);
  insert into public.jobs (id, orcamento_id, opcao_id, numero) values
    (v_job, v_orc, v_op, 999721), (v_jobb, v_orcb, v_opb, 999722);
  insert into public.job_etapas (id, job_id, item_id, destino_id, cadeia, ordem, etapa_cod, revisor_finaliza) values
    (v_e1, v_job, v_i, null, 1, 1, 'PR SIM', false),
    (v_e2, v_job, v_i, v_d, 1, 2, 'TRD', false),
    (v_e3, v_job, v_i, v_d, 1, 3, 'REV', true),
    (v_e4, v_job, v_i, v_d, 1, 4, 'FIN', false);
  insert into public.job_etapa_partes (id, etapa_id, numero, executor_id, atualizado_em) values
    (v_p1, v_e1, 1, v_ext, v_v), (v_p2, v_e2, 1, v_ext, v_v), (v_p3, v_e3, 1, v_coord, v_v), (v_p4, v_e4, 1, null, v_v);
  v_e := gen_random_uuid();
  v_j := gen_random_uuid();
  insert into public.job_etapas (id, job_id, item_id, destino_id, cadeia, ordem, etapa_cod) values
    (v_e, v_jobb, v_ib, null, 1, 1, 'PR JUR'), (v_j, v_jobb, v_ib, v_db, 1, 2, 'TRD');
  insert into public.job_etapa_partes (id, etapa_id, numero, executor_id, atualizado_em) values
    (v_pa, v_e, 1, v_ext, v_v), (v_pb, v_e, 2, v_ext, v_v), (v_pt, v_j, 1, v_exec, v_v);

  for n in 1 .. 3 loop
    v_orc := gen_random_uuid();  v_op := gen_random_uuid();  v_i := gen_random_uuid();  v_d := gen_random_uuid();
    v_j := gen_random_uuid();  v_e := gen_random_uuid();  v_p := gen_random_uuid();
    insert into public.orcamentos (id, numero_legado, cliente_id, moeda) values (v_orc, 'T72-' || v_orc, v_cli, 'BRL');
    insert into public.orcamento_opcoes (id, orcamento_id, moeda, numero) values (v_op, v_orc, 'BRL', 1);
    insert into public.orcamento_itens (id, opcao_id, moeda, ordem, servico) values (v_i, v_op, 'BRL', 0, 'simples');
    insert into public.orcamento_item_destinos (id, item_id, moeda, ordem, preco_unitario) values (v_d, v_i, 'BRL', 0, 0.1);
    insert into public.jobs (id, orcamento_id, opcao_id, numero) values (v_j, v_orc, v_op, 999722 + n);
    insert into public.job_etapas (id, job_id, item_id, destino_id, cadeia, ordem, etapa_cod)
      values (v_e, v_j, v_i, v_d, 1, 1, 'TRD');
    insert into public.job_etapa_partes (id, etapa_id, numero, executor_id, concluida_em, concluida_por, atualizado_em)
      values (v_p, v_e, 1, v_ext, now(), v_coord, v_v);
    v_mortos := v_mortos || v_j;
    v_partes_mortas := v_partes_mortas || v_p;
  end loop;
  update public.jobs set liberado_em = now() where id = v_mortos[1];
  update public.jobs set cancelado_em = now() where id = v_mortos[2];
  update public.jobs set aprovacao_desfeita_em = now(), aprovacao_desfeita_por = v_coord, numero = null where id = v_mortos[3];
  update public.job_etapas set desfeita_em = now(), desfeita_por = v_coord where job_id = v_mortos[3];
  set constraints all immediate;
  set constraints all deferred;
  select id into v_i from public.orcamento_itens where id = (select item_id from public.job_etapas where id = v_e1);
  v_arqs_ok := jsonb_build_array(jsonb_build_object('arquivo_id', v_a1, 'palavras', 110),
                                 jsonb_build_object('arquivo_id', v_a2, 'palavras', 220));

  -- 2. Perfis: só a coordenação ---------------------------------------------------------------------------------------
  foreach v_txt in array array['comercial', 'financeiro', 'executor', 'inativo'] loop
    perform public._t_como(v_txt);
    perform public._t_erra(public._t_salvar(v_job, public._t_a(v_p2, 'concluir')), '[42501]');
    perform public._t_erra(public._t_salvar(gen_random_uuid(), public._t_a(v_p2, 'concluir')), '[42501]');
    perform public._t_erra(format('select public.salvar_conclusoes(%L, ''{}'')', v_job), '[42501]');   -- antes de tudo
    perform public._t_erra(format('select public.reabrir_parte(%L)', v_p2), '[42501]');
    perform public._t_erra(format('select public.reabrir_parte(%L)', gen_random_uuid()), '[42501]');
    reset role;
  end loop;
  -- o executor não desmarca nem a própria parte
  perform public._t_como('executor');
  perform public._t_erra(format('select public.reabrir_parte(%L)', v_pt), '[42501]');
  reset role;
  perform public._t_anonimo();
  perform public._t_erra(public._t_salvar(v_job, public._t_a(v_p2, 'concluir')), '[42501]');
  perform public._t_erra(format('select public.reabrir_parte(%L)', v_p2), '[42501]');
  reset role;

  -- 3. Formato, job e parte -------------------------------------------------------------------------------------------
  perform public._t_como('coordenacao');
  foreach v_txt in array array['{}', '[]', '[1]', 'null',
      jsonb_build_array(public._t_a(v_p2, 'concluir') - 'palavras')::text,
      jsonb_build_array(public._t_a(v_p2, 'concluir') || '{"outra": 1}')::text,
      jsonb_build_array(public._t_a(v_p2, 'apagar'))::text,
      jsonb_build_array(public._t_a(v_p2, 'concluir') || '{"atualizado_em": null}')::text,
      jsonb_build_array(public._t_a(v_p2, 'concluir') || '{"palavras": 1.5}')::text,
      jsonb_build_array(public._t_a(v_p2, 'concluir') || '{"parte_id": "x"}')::text,
      jsonb_build_array(public._t_a(v_p2, 'concluir'), public._t_a(v_p2, 'reabrir'))::text,
      (select jsonb_agg(public._t_a(gen_random_uuid(), 'concluir')) from generate_series(1, 201))::text] loop
    perform public._t_erra(format('select public.salvar_conclusoes(%L, %L::jsonb)', v_job, v_txt), 'Dados inválidos (conclusões).');
  end loop;
  perform public._t_erra(public._t_salvar(gen_random_uuid(), public._t_a(v_p2, 'concluir')), 'Job não encontrado.');
  perform public._t_erra(public._t_salvar(v_job, public._t_a(v_p2, 'concluir'), public._t_a(v_pt, 'concluir')),
    'Parte não encontrada neste job.');
  perform public._t_erra(public._t_salvar(v_job, public._t_a(gen_random_uuid(), 'concluir')), 'Parte não encontrada neste job.');
  perform public._t_erra(format('select public.reabrir_parte(%L)', gen_random_uuid()), 'Parte não encontrada.');

  -- 4. Tudo ou nada: um item inválido não grava nenhum ------------------------------------------------------------------
  perform public._t_erra(public._t_salvar(v_job, public._t_a(v_p2, 'concluir'), public._t_a(v_p1, 'concluir')),
    'Informe as palavras de cada arquivo');
  perform public._t_erra(public._t_salvar(v_job, public._t_a(v_p2, 'concluir'), public._t_a(v_p4, 'concluir')),
    'Esta parte está sem executor.');
  perform public._t_erra(public._t_salvar(v_job, public._t_a(v_p2, 'concluir'),
    public._t_a(v_p3, 'concluir', null, null, '2000-01-01T00:00:00Z')), '[PT409]');
  perform public._t_igual('nada gravado depois das recusas',
    public._t_parte(v_p2) || public._t_eventos(v_p2, 'concluir'), 'false|false|-|-0');

  -- 5. PR SIM e TRD na mesma chamada: a propagação muda a TRD, sem conflito falso (D1, D2) --------------------------
  v_acoes := jsonb_build_array(public._t_a(v_p2, 'concluir'), public._t_a(v_p1, 'concluir', 330, v_arqs_ok));
  v_json := public.salvar_conclusoes(v_job, v_acoes);
  perform public._t_igual('contagens', v_json::text, '{"reabertas": 0, "concluidas": 2, "corrigidas": 0}');
  perform public._t_igual('PR SIM concluída', public._t_parte(v_p1) || '|' || public._t_arqs(v_p1), 'true|false|330|-|110,220');
  perform public._t_igual('TRD concluída com as palavras da preparação', public._t_parte(v_p2), 'true|false|-|330');
  perform public._t_igual('um evento por parte',
    public._t_eventos(v_p1, 'concluir') || public._t_eventos(v_p2, 'concluir'), '11');
  -- repetir (com as versões antigas) não grava nem duplica
  v_json := public.salvar_conclusoes(v_job, v_acoes);
  perform public._t_igual('repetida', v_json::text, '{"reabertas": 0, "concluidas": 0, "corrigidas": 0}');
  perform public._t_igual('repetida: sem evento novo',
    public._t_eventos(v_p1, 'concluir') || public._t_eventos(v_p2, 'concluir'), '11');

  -- 6. Revisor finaliza: a FIN conclui junto, mesmo pedida na mesma chamada; nenhum aviso ------------------------------
  reset role;
  update public.job_etapa_partes set atualizado_em = v_v where id = v_p3;   -- o gatilho põe now()
  select atualizado_em into v_antes from public.job_etapa_partes where id = v_p3;
  perform public._t_como('coordenacao');
  v_json := public.salvar_conclusoes(v_job, jsonb_build_array(
    public._t_a(v_p4, 'concluir', null, null, (select atualizado_em from public.job_etapa_partes where id = v_p4)),
    public._t_a(v_p3, 'concluir', null, null, v_antes)));
  perform public._t_igual('REV e FIN pedidas juntas', v_json ->> 'concluidas', '2');
  perform public._t_igual('FIN concluída junto', public._t_parte(v_p4) || '|' || public._t_eventos(v_p4, 'concluir'),
    'true|false|-|330|1');
  reset role;
  perform public._t_igual('a coordenação conclui: nenhum aviso',
    (select count(*)::text from public.avisos where parte_id in (v_p1, v_p2, v_p3, v_p4)), '0');

  -- 7. Correção das palavras: mantém data e autor, não mexe nas seguintes, sem evento -----------------------------------
  update public.job_etapa_partes set concluida_em = '2026-12-02T12:00:00Z' where id = v_p1;
  select atualizado_em into v_antes from public.job_etapa_partes where id = v_p1;
  perform public._t_como('coordenacao');
  v_acoes := jsonb_build_array(public._t_a(v_p1, 'palavras', null, jsonb_build_array(
    jsonb_build_object('arquivo_id', v_a1, 'palavras', 220), jsonb_build_object('arquivo_id', v_a2, 'palavras', 110)), v_antes));
  v_json := public.salvar_conclusoes(v_job, v_acoes);   -- mesmo total, outra distribuição: grava
  perform public._t_igual('corrigida', v_json ->> 'corrigidas', '1');
  v_acoes := jsonb_build_array(public._t_a(v_p1, 'palavras', null, jsonb_build_array(
    jsonb_build_object('arquivo_id', v_a1, 'palavras', 400), jsonb_build_object('arquivo_id', v_a2, 'palavras', 100)), v_antes));
  perform public._t_erra(format('select public.salvar_conclusoes(%L, %L::jsonb)', v_job,
    jsonb_set(v_acoes, '{0,atualizado_em}', '"2000-01-01T00:00:00Z"')::text), '[PT409]');
  reset role;
  update public.job_etapa_partes set atualizado_em = now() where id = v_p1;
  select atualizado_em into v_antes from public.job_etapa_partes where id = v_p1;
  v_acoes := jsonb_set(v_acoes, '{0,atualizado_em}', to_jsonb(v_antes));
  perform public._t_como('coordenacao');
  perform public.salvar_conclusoes(v_job, v_acoes);
  perform public._t_igual('contagem nova', public._t_parte(v_p1) || '|' || public._t_arqs(v_p1), 'true|false|500|-|100,400');
  perform public._t_igual('data e autor mantidos',
    (select (concluida_em = '2026-12-02T12:00:00Z' and concluida_por = v_coord)::text from public.job_etapa_partes where id = v_p1),
    'true');
  perform public._t_igual('as seguintes não mudam', public._t_parte(v_p2) || public._t_parte(v_p4), 'true|false|-|330true|false|-|330');
  perform public._t_igual('correção sem evento', public._t_eventos(v_p1, 'concluir') || public._t_eventos(v_p1, 'reabrir'), '10');
  v_json := public.salvar_conclusoes(v_job, jsonb_set(v_acoes, '{0,atualizado_em}', '"2000-01-01T00:00:00Z"'));
  perform public._t_igual('correção repetida: ignorada', v_json ->> 'corrigidas', '0');
  -- incompleta, etapa sem contagem e parte aberta são recusadas
  perform public._t_erra(public._t_salvar(v_job, public._t_a(v_p1, 'palavras', null,
    jsonb_build_array(jsonb_build_object('arquivo_id', v_a1, 'palavras', 5)), v_antes)), 'uma vez cada');
  perform public._t_erra(public._t_salvar(v_job, public._t_a(v_p1, 'palavras', null, null, v_antes)),
    'Informe as palavras de cada arquivo');
  reset role;
  select atualizado_em into v_antes from public.job_etapa_partes where id = v_p2;
  perform public._t_como('coordenacao');
  perform public._t_erra(public._t_salvar(v_job, public._t_a(v_p2, 'palavras', 7, null, v_antes)),
    'não tem contagem de palavras');
  perform public._t_erra(public._t_salvar(v_jobb, public._t_a(v_pa, 'palavras', 7)), 'parte concluída');

  -- 8. Desmarcar (R10, D3) ---------------------------------------------------------------------------------------------
  reset role;
  update public.jobs set pronto_em = now(), pronto_por = v_coord where id = v_job;
  select atualizado_em into v_antes from public.job_etapa_partes where id = v_p3;
  perform public._t_como('coordenacao');
  perform public._t_erra(format('select public.reabrir_parte(%L, ''2000-01-01T00:00:00Z'')', v_p3), '[PT409]');
  v_json := public.salvar_conclusoes(v_job, jsonb_build_array(public._t_a(v_p3, 'reabrir', null, null, v_antes)));
  perform public._t_igual('reaberta', v_json ->> 'reabertas', '1');
  perform public._t_igual('REV aberta, sem inventar início (sem contagem por arquivo)', public._t_parte(v_p3), 'false|false|-|330');
  perform public._t_igual('quem concluiu é limpo',
    (select (concluida_por is null and not pausada)::text from public.job_etapa_partes where id = v_p3), 'true');
  perform public._t_igual('a FIN continua concluída', public._t_parte(v_p4), 'true|false|-|330');
  perform public._t_igual('evento reabrir', public._t_eventos(v_p3, 'reabrir'), '1');
  perform public._t_igual('job deixa de estar disponível',
    (select (pronto_em is null and pronto_por is null)::text from public.jobs where id = v_job), 'true');
  perform public.reabrir_parte(v_p3, '2000-01-01T00:00:00Z');   -- repetida: antes da versão
  perform public._t_igual('reabrir repetido: um evento', public._t_eventos(v_p3, 'reabrir'), '1');
  perform public.reabrir_parte(v_p1);
  perform public._t_igual('preparação reaberta: iniciada, total limpo', public._t_parte(v_p1) || '|' || public._t_arqs(v_p1),
    'false|true|-|-|100,400');
  perform public._t_igual('D3: iniciada = a antiga conclusão',
    (select (iniciada_em = '2026-12-02T12:00:00Z')::text from public.job_etapa_partes where id = v_p1), 'true');

  -- 9. Stand by: não conclui, mas desmarca; o lote inteiro é desfeito ----------------------------------------------------
  reset role;
  insert into public.standby_periodos (job_id, inicio, motivo)
    values (v_job, (now() at time zone 'America/Sao_Paulo')::date, 'teste das conclusões');
  update public.job_etapa_partes set atualizado_em = now() where job_etapa_partes.id in (v_p1, v_p2);
  select atualizado_em into v_antes from public.job_etapa_partes where id = v_p2;
  perform public._t_como('coordenacao');
  perform public._t_erra(public._t_salvar(v_job, public._t_a(v_p2, 'reabrir', null, null, v_antes),
    public._t_a(v_p1, 'concluir', null, v_arqs_ok, v_antes)), 'Job em stand by: não dá para concluir.');
  perform public._t_igual('lote desfeito', public._t_parte(v_p2), 'true|false|-|330');
  v_json := public.salvar_conclusoes(v_job, jsonb_build_array(public._t_a(v_p2, 'reabrir', null, null, v_antes)));
  perform public._t_igual('desmarcar em stand by', v_json ->> 'reabertas', '1');

  -- desmarcar e concluir de novo: a contagem por arquivo é regravada e o que já foi passado adiante fica
  reset role;
  update public.standby_periodos set fim = inicio, dias_uteis_parados = 0 where job_id = v_job and fim is null;
  select atualizado_em into v_antes from public.job_etapa_partes where id = v_p1;
  perform public._t_como('coordenacao');
  perform public.salvar_conclusoes(v_job, jsonb_build_array(public._t_a(v_p1, 'concluir', null, v_arqs_ok, v_antes)));
  perform public._t_igual('concluída de novo', public._t_parte(v_p1) || '|' || public._t_arqs(v_p1), 'true|true|330|-|110,220');
  perform public._t_igual('dois eventos de conclusão, um de reabertura',
    public._t_eventos(v_p1, 'concluir') || public._t_eventos(v_p1, 'reabrir'), '21');
  perform public._t_igual('quem já tinha número continua com ele', public._t_parte(v_p2), 'false|false|-|330');

  -- 10. Job B: palavras faltando; correção antes da conclusão (a soma passada adiante já usa o número corrigido) --------
  perform public._t_erra(public._t_salvar(v_jobb, public._t_a(v_pa, 'concluir')), 'Informe as palavras (maior que zero).');
  perform public._t_erra(public._t_salvar(v_jobb, public._t_a(v_pa, 'concluir', 0)), 'maior que zero');
  perform public.salvar_conclusoes(v_jobb, jsonb_build_array(public._t_a(v_pa, 'concluir', 5)));
  perform public._t_igual('parte 1 de 2: não propaga', public._t_parte(v_pt), 'false|false|-|-');
  reset role;
  select atualizado_em into v_antes from public.job_etapa_partes where id = v_pa;
  perform public._t_como('coordenacao');
  v_json := public.salvar_conclusoes(v_jobb, jsonb_build_array(
    public._t_a(v_pb, 'concluir', 4), public._t_a(v_pa, 'palavras', 6, null, v_antes)));
  perform public._t_igual('correção e conclusão juntas', v_json::text, '{"reabertas": 0, "concluidas": 1, "corrigidas": 1}');
  perform public._t_igual('propagou a soma corrigida', public._t_parte(v_pt), 'false|false|-|10');
  -- a coordenação conclui também a parte de um interno (D5: o limite é da tela)
  reset role;
  select atualizado_em into v_antes from public.job_etapa_partes where id = v_pt;
  perform public._t_como('coordenacao');
  perform public.salvar_conclusoes(v_jobb, jsonb_build_array(public._t_a(v_pt, 'concluir', null, null, v_antes)));
  perform public._t_igual('parte de interno concluída', public._t_parte(v_pt), 'true|false|-|10');
  reset role;
  perform public._t_igual('nenhum aviso',
    (select count(*)::text from public.avisos where parte_id in (v_pa, v_pb, v_pt)), '0');

  -- 11. Contagem informada depois (conclusão antiga sem palavras): passa só a quem está aberto e sem número ----------
  reset role;
  v_orc := gen_random_uuid();  v_op := gen_random_uuid();  v_i := gen_random_uuid();  v_d := gen_random_uuid();
  v_j := gen_random_uuid();
  insert into public.orcamentos (id, numero_legado, cliente_id, moeda) values (v_orc, 'T72-' || v_orc, v_cli, 'BRL');
  insert into public.orcamento_opcoes (id, orcamento_id, moeda, numero) values (v_op, v_orc, 'BRL', 1);
  insert into public.orcamento_itens (id, opcao_id, moeda, ordem, servico) values (v_i, v_op, 'BRL', 0, 'simples');
  insert into public.orcamento_item_destinos (id, item_id, moeda, ordem, preco_unitario) values (v_d, v_i, 'BRL', 0, 0.1);
  insert into public.jobs (id, orcamento_id, opcao_id, numero) values (v_j, v_orc, v_op, 999726);
  -- ordem 1: preparação sem divisão; 2: preparação dividida; 3: TRD vazia; 4: REV com número; 5: FIN já concluída
  v_e1 := gen_random_uuid();  v_e2 := gen_random_uuid();  v_e3 := gen_random_uuid();  v_e4 := gen_random_uuid();
  v_e := gen_random_uuid();
  v_p1 := gen_random_uuid();  v_pa := gen_random_uuid();  v_pb := gen_random_uuid();
  v_p2 := gen_random_uuid();  v_p3 := gen_random_uuid();  v_p4 := gen_random_uuid();
  insert into public.job_etapas (id, job_id, item_id, destino_id, cadeia, ordem, etapa_cod) values
    (v_e1, v_j, v_i, null, 1, 1, 'PR SIM'), (v_e2, v_j, v_i, null, 1, 2, 'DGR'), (v_e3, v_j, v_i, v_d, 1, 3, 'TRD'),
    (v_e4, v_j, v_i, v_d, 1, 4, 'REV'), (v_e, v_j, v_i, v_d, 1, 5, 'FIN');
  insert into public.job_etapa_partes (id, etapa_id, numero, executor_id, concluida_em, concluida_por, palavras, atualizado_em)
  values
    (v_p1, v_e1, 1, v_ext, now(), v_coord, null, v_v),
    (v_pa, v_e2, 1, v_ext, now(), v_coord, null, v_v),
    (v_pb, v_e2, 2, v_ext, now(), v_coord, null, v_v),
    (v_p2, v_e3, 1, v_ext, null, null, null, v_v),
    (v_p3, v_e4, 1, v_ext, null, null, 999, v_v),
    (v_p4, v_e, 1, v_ext, now(), v_coord, null, v_v);
  set constraints all immediate;
  set constraints all deferred;
  perform public._t_como('coordenacao');
  -- preparação dividida: a correção não passa nada (protótipo)
  v_json := public.salvar_conclusoes(v_j, jsonb_build_array(
    public._t_a(v_pa, 'palavras', 30), public._t_a(v_pb, 'palavras', 40)));
  perform public._t_igual('dividida: corrigidas', v_json ->> 'corrigidas', '2');
  perform public._t_igual('dividida: não passa adiante', public._t_parte(v_p2), 'false|false|-|-');
  v_json := public.salvar_conclusoes(v_j, jsonb_build_array(public._t_a(v_p1, 'palavras', 150)));
  perform public._t_igual('informada depois', v_json ->> 'corrigidas', '1');
  perform public._t_igual('TRD sem número recebe', public._t_parte(v_p2), 'false|false|-|150');
  perform public._t_igual('REV com número não muda', public._t_parte(v_p3), 'false|false|-|999');
  perform public._t_igual('concluída não recebe', public._t_parte(v_p4), 'true|false|-|-');
  reset role;
  select atualizado_em into v_antes from public.job_etapa_partes where id = v_p1;
  perform public._t_como('coordenacao');
  perform public.salvar_conclusoes(v_j, jsonb_build_array(public._t_a(v_p1, 'palavras', 175, null, v_antes)));
  perform public._t_igual('alterada de novo: não sobrescreve a TRD', public._t_parte(v_p2), 'false|false|-|150');
  reset role;

  -- 12. Job liberado, cancelado e desfeito: nada muda --------------------------------------------------------------------
  perform public._t_como('coordenacao');
  n := 0;
  foreach v_txt in array array['Este job já foi liberado ao cliente.', 'Este job foi cancelado.', 'Este job não está mais ativo.'] loop
    n := n + 1;
    perform public._t_erra(format('select public.reabrir_parte(%L)', v_partes_mortas[n]), v_txt);
    perform public._t_erra(public._t_salvar(v_mortos[n], public._t_a(v_partes_mortas[n], 'reabrir')), v_txt);
  end loop;
  reset role;

  set constraints all immediate;
end
$teste$;

select 'tudo certo' as resultado;

rollback;
