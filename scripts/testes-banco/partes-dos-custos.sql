-- Teste de comportamento da leitura das partes de externos para o custo (T-125, parte B) contra o banco descartável do CI (npm run teste:banco).
-- Tudo roda numa transação que termina em ROLLBACK: nada fica gravado.
--
--   npx supabase db query -f scripts/testes-banco/partes-dos-custos.sql
--
-- Usa as pessoas de teste `rls:*` (npm run rls:preparar). Se algo estiver errado, o script para com a mensagem
-- "FALHOU: ..."; se tudo passar, devolve uma linha "tudo certo".
-- Confere partes_externas_dos_jobs e destinos_com_etapas_dos_jobs: privilégios, perfis (só coordenação e financeiro; os demais 42501), limite de 200,
-- só partes de fornecedor externo, só as colunas do custo (nenhuma de andamento), etapa removida, job com a aprovação
-- desfeita, parte trocada de executor, arquivos e palavras por arquivo e a ordem; e que meus_avisos não traz etapa de
-- produção nem quem avisou entre executores para comercial e financeiro (T-125 B3).

begin;

-- T-176: onde este teste simula a troca de executor de parte já começada ou feita, o gatilho que a recusa
-- (executor-travado.sql) fica desligado só em volta do comando; as recusas esperadas continuam com ele ligado.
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
grant execute on function public._t_uid(text), public._t_como(text), public._t_anonimo(),
  public._t_erra(text, text), public._t_igual(text, text, text) to public;

-- Job num orçamento novo, com um item de 2 arquivos (a1 ordem 0, a2 ordem 1) e:
--   e1 TRD (ordem 1): p1 fornecedor A, parte 1, arquivo a1 (100 palavras), concluída, palavras 100, contadas 100,
--                     prazo 2026-12-20 10:30; p2 executor interno, parte 2, arquivo a2;
--   e2 REV (ordem 2): p3 fornecedor B, aberta, iniciada, pausada e priorizada (nada disso pode sair);
--   e3 TRD (ordem 3): removida, mesmo serviço e destino de e1; p4 fornecedor A (não vem na lista nem conta no grupo);
--   e4 TRD (ordem 4): p5 sem executor (mesmo serviço e destino de e1: divide a cotação);
--   e5 TRD (ordem 5): rodada 2 (origem 'rodada'), p6 fornecedor A (não divide a cotação);
--   e6 TRD (ordem 6): só de interno (p7), mesmo serviço e destino de e1: divide a cotação sem aparecer;
--   e8 TRD (ordem 8): correção de e1 (origem 'correcao'), só de interno (p10 e p11): não divide a cotação;
--   e7 REV (ordem 7): SEM destino (preparação), p8 fornecedor A e p9 interno: o grupo se compara com `is not distinct from`.
-- O destino tem cotação do fornecedor A (R$ 150). Devolve os ids.
create function public._t_job(p_numero integer, p_cli uuid, p_a uuid, p_b uuid, p_interno uuid)
returns jsonb language plpgsql as $$
declare
  v_orc uuid := gen_random_uuid(); v_op uuid := gen_random_uuid(); v_it uuid := gen_random_uuid();
  v_job uuid := gen_random_uuid();
  v_d uuid := gen_random_uuid();
  v_a1 uuid := gen_random_uuid(); v_a2 uuid := gen_random_uuid();
  v_e1 uuid := gen_random_uuid(); v_e2 uuid := gen_random_uuid(); v_e3 uuid := gen_random_uuid(); v_e4 uuid := gen_random_uuid(); v_e5 uuid := gen_random_uuid(); v_e6 uuid := gen_random_uuid(); v_e7 uuid := gen_random_uuid(); v_e8 uuid := gen_random_uuid();
  v_p1 uuid := gen_random_uuid(); v_p2 uuid := gen_random_uuid(); v_p3 uuid := gen_random_uuid();
  v_p4 uuid := gen_random_uuid(); v_p5 uuid := gen_random_uuid(); v_p6 uuid := gen_random_uuid(); v_p7 uuid := gen_random_uuid(); v_p8 uuid := gen_random_uuid();
  v_p9 uuid := gen_random_uuid(); v_p10 uuid := gen_random_uuid(); v_p11 uuid := gen_random_uuid();
begin
  insert into public.orcamentos (id, numero_legado, cliente_id, moeda)
    values (v_orc, 'T125-' || v_orc, p_cli, 'BRL');
  insert into public.orcamento_opcoes (id, orcamento_id, moeda, numero) values (v_op, v_orc, 'BRL', 1);
  insert into public.orcamento_itens (id, opcao_id, moeda, ordem, servico) values (v_it, v_op, 'BRL', 0, 'simples');
  insert into public.orcamento_item_destinos (id, item_id, moeda, ordem, preco_unitario, fornecedor_id, fornecedor_valor,
    fornecedor_moeda) values (v_d, v_it, 'BRL', 0, 0.1, p_a, 150, 'BRL');
  insert into public.orcamento_item_arquivos (id, item_id, ordem, nome, paginas) values
    (v_a1, v_it, 0, 'a1.pdf', 1), (v_a2, v_it, 1, 'a2.pdf', 1);
  insert into public.jobs (id, orcamento_id, opcao_id, numero, orcamento_aprovado) values (
    v_job, v_orc, v_op, p_numero, jsonb_build_object('moeda', 'BRL', 'valor', '250.00'));

  insert into public.job_etapas (id, job_id, item_id, destino_id, cadeia, ordem, etapa_cod)
    values (v_e1, v_job, v_it, v_d, 1, 1, 'TRD');
  insert into public.job_etapa_partes (id, etapa_id, numero, executor_id, concluida_em, prazo, prazo_hora, palavras,
    palavras_contadas)
    values (v_p1, v_e1, 1, p_a, now(), '2026-12-20', '10:30', 100, 100);
  insert into public.job_etapa_partes (id, etapa_id, numero, executor_id, palavras) values (v_p2, v_e1, 2, p_interno, 50);
  insert into public.parte_arquivos (parte_id, arquivo_id) values (v_p1, v_a1), (v_p2, v_a2);
  insert into public.parte_arquivo_palavras (parte_id, arquivo_id, palavras) values (v_p1, v_a1, 100);

  insert into public.job_etapas (id, job_id, item_id, destino_id, cadeia, ordem, etapa_cod)
    values (v_e2, v_job, v_it, v_d, 2, 2, 'REV');
  insert into public.job_etapa_partes (id, etapa_id, numero, executor_id, iniciada_em, pausada, priorizada_em)
    values (v_p3, v_e2, 1, p_b, now(), true, now());

  insert into public.job_etapas (id, job_id, item_id, destino_id, cadeia, ordem, etapa_cod, removida_em)
    values (v_e3, v_job, v_it, v_d, 3, 3, 'TRD', now());
  insert into public.job_etapa_partes (id, etapa_id, numero, executor_id) values (v_p4, v_e3, 1, p_a);

  insert into public.job_etapas (id, job_id, item_id, destino_id, cadeia, ordem, etapa_cod)
    values (v_e4, v_job, v_it, v_d, 4, 4, 'TRD');
  insert into public.job_etapa_partes (id, etapa_id, numero) values (v_p5, v_e4, 1);

  insert into public.job_etapas (id, job_id, item_id, destino_id, cadeia, ordem, etapa_cod, origem, rodada, correcao_de_id)
    values (v_e5, v_job, v_it, v_d, 5, 5, 'TRD', 'rodada', 2, v_e1);
  insert into public.job_etapa_partes (id, etapa_id, numero, executor_id) values (v_p6, v_e5, 1, p_a);

  insert into public.job_etapas (id, job_id, item_id, destino_id, cadeia, ordem, etapa_cod)
    values (v_e6, v_job, v_it, v_d, 6, 6, 'TRD');
  insert into public.job_etapa_partes (id, etapa_id, numero, executor_id) values (v_p7, v_e6, 1, p_interno);

  insert into public.job_etapas (id, job_id, item_id, destino_id, cadeia, ordem, etapa_cod)
    values (v_e7, v_job, v_it, null, 7, 7, 'REV');
  insert into public.job_etapa_partes (id, etapa_id, numero, executor_id) values (v_p8, v_e7, 1, p_a);
  insert into public.job_etapa_partes (id, etapa_id, numero, executor_id) values (v_p9, v_e7, 2, p_interno);

  insert into public.job_etapas (id, job_id, item_id, destino_id, cadeia, ordem, etapa_cod, origem, correcao_de_id)
    values (v_e8, v_job, v_it, v_d, 6, 8, 'TRD', 'correcao', v_e1);
  insert into public.job_etapa_partes (id, etapa_id, numero, executor_id) values (v_p10, v_e8, 1, p_interno);
  insert into public.job_etapa_partes (id, etapa_id, numero, executor_id) values (v_p11, v_e8, 2, p_interno);

  return jsonb_build_object('job', v_job, 'e1', v_e1, 'e2', v_e2, 'e3', v_e3, 'a1', v_a1, 'a2', v_a2,
    'p1', v_p1, 'p2', v_p2, 'p3', v_p3, 'p4', v_p4, 'p5', v_p5, 'p6', v_p6, 'p7', v_p7, 'p8', v_p8, 'p9', v_p9, 'd', v_d);
end $$;
grant execute on function public._t_job(integer, uuid, uuid, uuid, uuid) to public;

do $teste$
declare
  v_coord uuid;  v_fin uuid;  v_exec uuid;
  v_cli uuid := gen_random_uuid();
  v_a uuid;  v_b uuid;
  v_j jsonb;  v_job uuid;
  v_j2 jsonb; v_job2 uuid;
  v_p1 uuid;  v_p3 uuid;  v_p4 uuid;  v_p6 uuid;  v_p8 uuid;  v_a1 uuid;  v_a2 uuid;
  v_txt text;
  v_n integer := 998950;
  v_cols text;
  v_ids uuid[];
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  v_j3 jsonb;  v_job3 uuid;  v_j5 jsonb;  v_job5 uuid;  v_r jsonb;
begin
  select id into v_coord from public.pessoas where id_legado = 'rls:coordenacao';
  select id into v_fin from public.pessoas where id_legado = 'rls:financeiro';
  select id into v_exec from public.pessoas where id_legado = 'rls:executor';
  if v_coord is null or v_fin is null or v_exec is null then
    raise exception 'FALHOU: pessoas de teste rls:* ausentes (npm run rls:preparar)';
  end if;

  -- 0. Privilégios -------------------------------------------------------------------------------------------------------
  foreach v_txt in array array['public.partes_externas_dos_jobs(uuid[])', 'public.destinos_com_etapas_dos_jobs(uuid[])'] loop
    perform public._t_igual(v_txt || ': authenticated executa', has_function_privilege('authenticated', v_txt, 'execute')::text, 'true');
    perform public._t_igual(v_txt || ': anon não executa', has_function_privilege('anon', v_txt, 'execute')::text, 'false');
    perform public._t_igual(v_txt || ': service_role não executa', has_function_privilege('service_role', v_txt, 'execute')::text, 'false');
  end loop;

  insert into public.clientes (id, nome, tipo) values (v_cli, 'T125 Cliente', 'pj');
  insert into public.pessoas (nome, tipo, funcao) values ('T125 Fornecedor A', 'EXT', 'Tradutor externo')
    returning id into v_a;
  insert into public.pessoas (nome, tipo, funcao) values ('T125 Fornecedor B', 'EXT', 'Tradutor externo')
    returning id into v_b;

  v_j := public._t_job(v_n + 1, v_cli, v_a, v_b, v_exec);
  v_job := (v_j ->> 'job')::uuid;
  v_p1 := (v_j ->> 'p1')::uuid;  v_p3 := (v_j ->> 'p3')::uuid;  v_p4 := (v_j ->> 'p4')::uuid;  v_p6 := (v_j ->> 'p6')::uuid;  v_p8 := (v_j ->> 'p8')::uuid;
  v_a1 := (v_j ->> 'a1')::uuid;  v_a2 := (v_j ->> 'a2')::uuid;

  -- 1. Perfis: só coordenação e financeiro, antes de qualquer leitura -----------------------------------------------------
  foreach v_txt in array array['comercial', 'executor', 'inativo'] loop
    perform public._t_como(v_txt);
    perform public._t_erra(format('select * from public.partes_externas_dos_jobs(%L::uuid[])', array[v_job]), '42501');
    perform public._t_erra('select * from public.partes_externas_dos_jobs(''{}''::uuid[])', '42501');
    perform public._t_erra(format('select * from public.destinos_com_etapas_dos_jobs(%L::uuid[])', array[v_job]), '42501');
    reset role;
  end loop;
  perform public._t_anonimo();
  perform public._t_erra(format('select * from public.partes_externas_dos_jobs(%L::uuid[])', array[v_job]),
    'permission denied');
  perform public._t_erra(format('select * from public.destinos_com_etapas_dos_jobs(%L::uuid[])', array[v_job]),
    'permission denied');
  reset role;

  -- 2. O que a coordenação e o financeiro leem ---------------------------------------------------------------------------
  foreach v_txt in array array['coordenacao', 'financeiro'] loop
    perform public._t_como(v_txt);

    -- Só partes de fornecedor externo de etapa viva: p1 (A), p3 (B), p6 (A, rodada 2) e p8 (A, sem destino). Nada de
    -- interno, nem sem executor, nem de etapa removida (p4).
    perform public._t_igual(v_txt || ': só as partes externas',
      (select string_agg(x.parte_id::text, ',' order by x.etapa_ordem, x.numero)
       from public.partes_externas_dos_jobs(array[v_job]) x),
      (v_j ->> 'p1') || ',' || (v_j ->> 'p3') || ',' || (v_j ->> 'p6') || ',' || (v_j ->> 'p8'));
    perform public._t_igual(v_txt || ': nenhum dado de interno em coluna alguma',
      (select count(*)::text from public.partes_externas_dos_jobs(array[v_job]) x
        where to_jsonb(x)::text like '%' || v_exec::text || '%'), '0');
    perform public._t_igual(v_txt || ': etapa removida não vem',
      (select count(*)::text from public.partes_externas_dos_jobs(array[v_job]) x where x.etapa_removida), '0');
    perform public._t_igual(v_txt || ': nada do executor interno nem da parte sem executor',
      (select count(*)::text from public.partes_externas_dos_jobs(array[v_job]) x
        where x.parte_id in ((v_j ->> 'p2')::uuid, (v_j ->> 'p5')::uuid) or x.executor_id = v_exec), '0');

    -- p1: tudo o que o custo usa.
    perform public._t_igual(v_txt || ': p1 etapa e ordem',
      (select x.etapa_cod || '/' || x.etapa_ordem || '/' || x.numero || '/' || x.partes_na_etapa || '/' || x.etapa_removida
         || '/' || x.etapa_origem || '/' || x.etapa_rodada
       from public.partes_externas_dos_jobs(array[v_job]) x where x.parte_id = v_p1), 'TRD/1/1/2/false/gerada/1');
    -- A cotação do destino é dividida por p1, p2 (interno) e p5 (sem executor); a rodada 2 (p6) não entra.
    -- (e1 com 2 partes, e4 sem executor, e6 só de interno; e3 removida, e5 rodada 2 e e8 correção ficam de fora.)
    perform public._t_igual(v_txt || ': p1 divide a cotação com 4 partes de qualquer executor',
      (select x.partes_no_grupo_da_cotacao::text from public.partes_externas_dos_jobs(array[v_job]) x
        where x.parte_id = v_p1), '4');
    perform public._t_igual(v_txt || ': p8 (sem destino) compara destino nulo com nulo: 2 partes',
      (select x.partes_no_grupo_da_cotacao || '/' || x.partes_na_etapa || '/' || (x.destino_id is null)
       from public.partes_externas_dos_jobs(array[v_job]) x where x.parte_id = v_p8), '2/2/true');
    perform public._t_igual(v_txt || ': p6 é rodada 2 (origem e rodada)',
      (select x.etapa_origem || '/' || x.etapa_rodada || '/' || x.partes_na_etapa
       from public.partes_externas_dos_jobs(array[v_job]) x where x.parte_id = v_p6), 'rodada/2/1');
    perform public._t_igual(v_txt || ': p3 é um grupo só dela',
      (select x.partes_no_grupo_da_cotacao::text from public.partes_externas_dos_jobs(array[v_job]) x
        where x.parte_id = v_p3), '1');
    perform public._t_igual(v_txt || ': p4 (etapa removida) não vem',
      (select count(*)::text from public.partes_externas_dos_jobs(array[v_job]) x where x.parte_id = v_p4), '0');
    perform public._t_igual(v_txt || ': p1 fornecedor, prazo e palavras',
      (select (x.executor_id = v_a)::text || '/' || x.executor_externo || '/' || x.prazo || '/' || x.palavras || '/'
         || x.palavras_contadas || '/' || (x.concluida_em is not null)::text || '/' || (x.job_id = v_job)::text
       from public.partes_externas_dos_jobs(array[v_job]) x where x.parte_id = v_p1),
      'true/true/2026-12-20/100/100/true/true');
    perform public._t_igual(v_txt || ': p1 só o arquivo da própria parte',
      (select array_to_string(x.arquivo_ids, ',') from public.partes_externas_dos_jobs(array[v_job]) x
        where x.parte_id = v_p1), v_a1::text);
    -- p3: aberta; sem arquivos e sem palavras; vazio, nunca nulo.
    perform public._t_igual(v_txt || ': p3 aberta, sem arquivos',
      (select (x.concluida_em is null)::text || '/' || cardinality(x.arquivo_ids)
       from public.partes_externas_dos_jobs(array[v_job]) x where x.parte_id = v_p3), 'true/0');

    reset role;
  end loop;

  -- As colunas devolvidas (a lista fechada do custo; qualquer coluna a mais ou a menos precisa de decisão).
  select string_agg(coalesce(n, ''), ',' order by ord) into v_cols
  from (
    select unnest(p.proargnames) as n, generate_subscripts(p.proargnames, 1) as ord,
           unnest(p.proargmodes) as m
    from pg_proc p where p.oid = 'public.partes_externas_dos_jobs(uuid[])'::regprocedure
  ) c where m = 't';
  perform public._t_igual('colunas da função', v_cols,
    'parte_id,job_id,etapa_id,etapa_cod,item_id,destino_id,etapa_ordem,etapa_removida,etapa_origem,etapa_rodada,'
    'numero,partes_na_etapa,partes_no_grupo_da_cotacao,executor_id,executor_externo,concluida_em,prazo,palavras,'
    'palavras_contadas,parcial_id,arquivo_ids,versao');
  perform public._t_igual('nenhuma coluna de andamento ou de quem concluiu',
    (select count(*)::text from regexp_split_to_table(v_cols, ',') c
      where c in ('iniciada_em', 'pausada', 'priorizada_em', 'concluida_por', 'atualizado_em', 'com_erros', 'criado_por',
                  'origem', 'correcao_de_id', 'documentos', 'revisao_paralela', 'revisor_finaliza', 'prazo_hora',
                  'palavras_por_arquivo')), '0');

  -- 3. Zero ids, id inexistente, nulo ------------------------------------------------------------------------------------
  perform public._t_como('financeiro');
  perform public._t_igual('lista vazia',
    (select count(*)::text from public.partes_externas_dos_jobs('{}'::uuid[])), '0');
  perform public._t_igual('id inexistente',
    (select count(*)::text from public.partes_externas_dos_jobs(array['00000000-0000-0000-0000-000000000000']::uuid[])), '0');
  perform public._t_igual('nulo',
    (select count(*)::text from public.partes_externas_dos_jobs(null)), '0');
  reset role;

  -- 4. Limite de 200 ids -------------------------------------------------------------------------------------------------
  perform public._t_como('coordenacao');
  select array_agg(gen_random_uuid()) into v_ids from generate_series(1, 200);
  perform public._t_igual('200 ids passam',
    (select count(*)::text from public.partes_externas_dos_jobs(v_ids)), '0');
  select array_agg(gen_random_uuid()) into v_ids from generate_series(1, 201);
  perform public._t_erra(format('select * from public.partes_externas_dos_jobs(%L::uuid[])', v_ids),
    'no máximo 200 jobs');
  reset role;

  -- 5. Job com a aprovação desfeita: nada ---------------------------------------------------------------------------------
  v_j2 := public._t_job(v_n + 2, v_cli, v_a, v_b, v_exec);
  v_job2 := (v_j2 ->> 'job')::uuid;
  perform public._t_como('financeiro');
  perform public._t_igual('antes de desfazer: o job 2 aparece',
    (select count(*)::text from public.partes_externas_dos_jobs(array[v_job2])), '4');
  reset role;
  update public.jobs set aprovacao_desfeita_em = now(), numero = null where id = v_job2;
  perform public._t_como('financeiro');
  perform public._t_igual('job desfeito: nada',
    (select count(*)::text from public.partes_externas_dos_jobs(array[v_job2])), '0');
  perform public._t_igual('dois jobs: só o que está de pé',
    (select count(*)::text from public.partes_externas_dos_jobs(array[v_job, v_job2])), '4');
  reset role;

  -- 6. Parte trocada de executor: vale o executor de agora ----------------------------------------------------------------
  alter table public.job_etapa_partes disable trigger job_etapa_partes_executor_travado;
  update public.job_etapa_partes set executor_id = v_exec where id = v_p3;     -- p3 passa ao interno
  alter table public.job_etapa_partes enable trigger job_etapa_partes_executor_travado;
  alter table public.job_etapa_partes disable trigger job_etapa_partes_executor_travado;
  update public.job_etapa_partes set executor_id = v_b where id = v_p6;        -- p6 passa ao fornecedor B
  alter table public.job_etapa_partes enable trigger job_etapa_partes_executor_travado;
  perform public._t_como('coordenacao');
  perform public._t_igual('p3 saiu da lista (agora é interno)',
    (select count(*)::text from public.partes_externas_dos_jobs(array[v_job]) x where x.parte_id = v_p3), '0');
  perform public._t_igual('p6 mostra o fornecedor novo',
    (select (x.executor_id = v_b)::text from public.partes_externas_dos_jobs(array[v_job]) x where x.parte_id = v_p6), 'true');
  reset role;

  -- 7. Uma parte com os dois arquivos: ordem dos arquivos é a do item ---------------------------------------------------------
  insert into public.parte_arquivos (parte_id, arquivo_id) values (v_p6, v_a2), (v_p6, v_a1);
  perform public._t_como('financeiro');
  perform public._t_igual('arquivos na ordem do item',
    (select array_to_string(x.arquivo_ids, ',') from public.partes_externas_dos_jobs(array[v_job]) x where x.parte_id = v_p6),
    v_a1::text || ',' || v_a2::text);
  reset role;

  -- 8. A função não grava nada (parte e eventos iguais depois das leituras) ----------------------------------------------------
  perform public._t_igual('nenhum evento de trabalho criado',
    (select count(*)::text from public.trabalho_eventos where parte_id in (v_p1, v_p3, v_p6)), '0');

  -- 9. Avisos (B3): comercial e financeiro não recebem etapa de produção nem aviso de quem é executor -------------------------
  foreach v_txt in array array['comercial', 'financeiro'] loop
    perform public._t_como(v_txt);
    perform public._t_igual(v_txt || ': avisos sem parte nem etapa',
      (select count(*)::text from public.meus_avisos(200) x where x.parte_id is not null or x.etapa_cod is not null), '0');
    perform public._t_igual(v_txt || ': nenhum aviso criado por quem tem perfil de executor',
      (select count(*)::text from public.meus_avisos(200) x
        where x.criado_por in (select id from public.pessoas where perfil = 'executor')), '0');
    reset role;
  end loop;

  -- 10. Destinos com etapa viva (qualquer executor) -------------------------------------------------------------------------
  v_j5 := public._t_job(v_n + 5, v_cli, v_a, v_b, v_exec);
  v_job5 := (v_j5 ->> 'job')::uuid;
  -- Todas as partes passam a ser do executor interno: nada de externo, mas o destino continua com etapa viva.
  alter table public.job_etapa_partes disable trigger job_etapa_partes_executor_travado;
  update public.job_etapa_partes set executor_id = v_exec
    where etapa_id in (select id from public.job_etapas where job_id = v_job5);
  alter table public.job_etapa_partes enable trigger job_etapa_partes_executor_travado;
  foreach v_txt in array array['coordenacao', 'financeiro'] loop
    perform public._t_como(v_txt);
    perform public._t_igual(v_txt || ': job só de interno: nenhuma parte externa',
      (select count(*)::text from public.partes_externas_dos_jobs(array[v_job5])), '0');
    perform public._t_igual(v_txt || ': job só de interno: o destino tem etapa',
      (select count(*)::text || '/' || bool_and(x.destino_id = (v_j5 ->> 'd')::uuid)::text || '/' || bool_and(x.job_id = v_job5)::text
       from public.destinos_com_etapas_dos_jobs(array[v_job5]) x), '1/true/true');
    perform public._t_igual(v_txt || ': job desfeito não tem destinos',
      (select count(*)::text from public.destinos_com_etapas_dos_jobs(array[v_job2])), '0');
    perform public._t_igual(v_txt || ': lista vazia e nula',
      (select count(*)::text from public.destinos_com_etapas_dos_jobs('{}'::uuid[]))
      || (select count(*)::text from public.destinos_com_etapas_dos_jobs(null)), '00');
    perform public._t_igual(v_txt || ': dois jobs, um destino cada',
      (select count(*)::text from public.destinos_com_etapas_dos_jobs(array[v_job, v_job5])), '2');
    perform public._t_erra(format('select * from public.destinos_com_etapas_dos_jobs(%L::uuid[])', (
      select array_agg(gen_random_uuid()) from generate_series(1, 201))), 'no máximo 200 jobs');
    reset role;
  end loop;
  -- Etapa removida não conta: sem etapa viva, o destino não aparece.
  update public.job_etapas set removida_em = now() where job_id = v_job5;
  perform public._t_como('financeiro');
  perform public._t_igual('só etapas removidas: nenhum destino',
    (select count(*)::text from public.destinos_com_etapas_dos_jobs(array[v_job5])), '0');
  reset role;

  -- 11. Parte já paga cujo executor virou interno continua na lista, com o fornecedor que foi pago ----------------------------
  insert into public.externos (pessoa_id, categorias, forma_pagamento)
    values (v_a, array['simples']::public.categoria_externo[], 'pix');
  v_j3 := public._t_job(v_n + 3, v_cli, v_a, v_b, v_exec);
  v_job3 := (v_j3 ->> 'job')::uuid;
  perform public._t_como('financeiro');
  v_r := public.registrar_pagamento_fornecedor(v_a, v_hoje,
    jsonb_build_array(jsonb_build_object('parte_id', v_j3 ->> 'p1', 'valor', 150)));
  reset role;
  -- O banco já impede trocar o executor de parte paga (gatilho job_etapa_partes_custo_executor): o caso abaixo é só uma
  -- defesa da função. Confere o bloqueio e, para exercitar a defesa, desliga o gatilho só dentro desta transação.
  perform public._t_erra(format('update public.job_etapa_partes set executor_id = %L where id = %L', v_exec, v_j3 ->> 'p1'),
    'já foi paga');
  alter table public.job_etapa_partes disable trigger job_etapa_partes_custo_executor;
  alter table public.job_etapa_partes disable trigger job_etapa_partes_executor_travado;
  update public.job_etapa_partes set executor_id = v_exec where id = (v_j3 ->> 'p1')::uuid;
  alter table public.job_etapa_partes enable trigger job_etapa_partes_executor_travado;
  alter table public.job_etapa_partes enable trigger job_etapa_partes_custo_executor;
  foreach v_txt in array array['coordenacao', 'financeiro'] loop
    perform public._t_como(v_txt);
    perform public._t_igual(v_txt || ': a parte paga continua, com o fornecedor pago e sem o interno',
      (select (x.executor_id = v_a)::text || '/' || x.executor_externo
       from public.partes_externas_dos_jobs(array[v_job3]) x where x.parte_id = (v_j3 ->> 'p1')::uuid), 'true/false');
    perform public._t_igual(v_txt || ': nenhuma coluna com o interno',
      (select count(*)::text from public.partes_externas_dos_jobs(array[v_job3]) x
        where to_jsonb(x)::text like '%' || v_exec::text || '%'), '0');
    reset role;
  end loop;
  -- Estornado o pagamento, a parte (agora de interno) sai da lista.
  perform public._t_como('financeiro');
  perform public.estornar_pagamento_fornecedor((v_r ->> 'pagamento_id')::uuid, 'teste');
  perform public._t_igual('pagamento estornado: a parte do interno sai',
    (select count(*)::text from public.partes_externas_dos_jobs(array[v_job3]) x where x.parte_id = (v_j3 ->> 'p1')::uuid), '0');
  reset role;
  -- 12. T-177: parte iniciada de job cancelado vem como "concluída" no dia do cancelamento e pode ser paga ----------------
  -- Job novo: p3 (fornecedor B) está iniciada e não concluída. Antes do cancelamento a leitura a entrega sem conclusão e o
  -- pagamento é recusado; depois do cancelamento ela vem com a data do cancelamento e o pagamento é aceito.
  v_j5 := public._t_job(v_n + 6, v_cli, v_a, v_b, v_exec);
  v_job5 := (v_j5 ->> 'job')::uuid;
  perform public._t_como('financeiro');
  perform public._t_igual('job ativo: parte iniciada sem conclusão',
    (select (x.concluida_em is null)::text from public.partes_externas_dos_jobs(array[v_job5]) x
      where x.parte_id = (v_j5 ->> 'p3')::uuid), 'true');
  perform public._t_erra(format('select public.registrar_pagamento_fornecedor(%L, %L, %L::jsonb)', v_b, v_hoje,
    jsonb_build_array(jsonb_build_object('parte_id', v_j5 ->> 'p3', 'valor', 80))::text), 'ainda não foi concluída');
  reset role;
  update public.jobs set cancelado_em = now() where id = v_job5;
  perform public._t_como('financeiro');
  perform public._t_igual('job cancelado: parte iniciada vem concluída no dia do cancelamento',
    (select (x.concluida_em is not null)::text from public.partes_externas_dos_jobs(array[v_job5]) x
      where x.parte_id = (v_j5 ->> 'p3')::uuid), 'true');
  perform public.informar_custo(p_parte_id => (v_j5 ->> 'p3')::uuid, p_valor => 80, p_moeda => 'BRL');
  v_r := public.registrar_pagamento_fornecedor(v_b, v_hoje,
    jsonb_build_array(jsonb_build_object('parte_id', v_j5 ->> 'p3', 'valor', 80)));
  perform public._t_igual('job cancelado: o pagamento da parte iniciada é aceito', v_r ->> 'valor', '80.00');
  reset role;
end $teste$;

select 'tudo certo' as resultado;

rollback;
