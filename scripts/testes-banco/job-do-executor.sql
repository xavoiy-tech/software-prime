-- Teste de comportamento do job CORTADO para o executor (T-124, parte B) contra o banco descartável do CI (npm run teste:banco).
-- Tudo roda numa transação que termina em ROLLBACK: nada fica gravado.
--
--   npx supabase db query -f scripts/testes-banco/job-do-executor.sql
--
-- Usa as pessoas de teste `rls:*` (npm run rls:preparar): a "Ana" é rls:executor. Se algo estiver errado, o script
-- para com a mensagem "FALHOU: ..."; se tudo passar, devolve uma linha "tudo certo".
-- Confere fila_do_executor, historico_do_executor e job_do_executor: privilégios (internas sem execute), perfis e
-- 42501, cabeçalho sem prazo ao cliente nem pedido de compra, só a própria pessoa em `pessoas`, partes dos outros só
-- com apelido outro-N e marcas, arquivos dela (divisão por arquivo, parcial, etapa removida não conta) e herdados
-- (mesmo arquivo do bloco anterior, etapa 2 da versão dupla, + idioma de origem), serviços sem parte como esqueleto,
-- nome_chave, palavras por arquivo e páginas das parciais só dela, totais do serviço nulos quando ela tem só parte
-- dos arquivos (sem vazamento por subtração), job com a aprovação desfeita fora de tudo, coordenação vendo o mesmo
-- recorte, e o aviso
-- "disponível para você" com o id da parte do revisor tirado da resposta cortada (R6).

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
-- O job p_job dentro da resposta { jobs: [...] }.
create function public._t_job_de(r jsonb, p_job uuid) returns jsonb language sql as $$
  select x from jsonb_array_elements(r -> 'jobs') x where x ->> 'id' = p_job::text
$$;
create function public._t_item(j jsonb, p_id uuid) returns jsonb language sql as $$
  select x from jsonb_array_elements(j -> 'itens') x where x ->> 'id' = p_id::text
$$;
create function public._t_arquivo(j jsonb, p_id uuid) returns jsonb language sql as $$
  select a from jsonb_array_elements(j -> 'itens') i cross join lateral jsonb_array_elements(i -> 'arquivos') a
  where a ->> 'id' = p_id::text
$$;
create function public._t_parte(j jsonb, p_id uuid) returns jsonb language sql as $$
  select x from jsonb_array_elements(j -> 'partes') x where x ->> 'id' = p_id::text
$$;
create function public._t_parcial(j jsonb, p_id uuid) returns jsonb language sql as $$
  select x from jsonb_array_elements(j -> 'parciais') x where x ->> 'id' = p_id::text
$$;
create function public._t_chaves_de(o jsonb) returns text language sql as $$
  select string_agg(k, ',' order by k collate "C") from jsonb_object_keys(o) k
$$;
-- Chave que lembra dinheiro, em qualquer nível (mesma lista de trabalho.sql e de chavesDeValor).
create function public._t_chave_proibida(j jsonb) returns text language sql as $$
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
  select string_agg(distinct k, ', ' order by k)
  from n cross join lateral jsonb_object_keys(case when jsonb_typeof(n.v) = 'object' then n.v else '{}'::jsonb end) k
  where k ~* '(valor|preco|total|desconto|^bv|minimo|urgencia|moeda|cotacao|fornecedor|profission|extras|condicao|forma_pagamento|documento_fiscal|obs_faturamento|orcamento_aprovado|imposto|previsao|custo)'
$$;
grant execute on function public._t_uid(text), public._t_como(text), public._t_anonimo(),
  public._t_erra(text, text), public._t_igual(text, text, text), public._t_job_de(jsonb, uuid),
  public._t_item(jsonb, uuid), public._t_arquivo(jsonb, uuid), public._t_parte(jsonb, uuid),
  public._t_parcial(jsonb, uuid), public._t_chaves_de(jsonb), public._t_chave_proibida(jsonb) to public;

do $teste$
declare
  v_ana uuid;  v_coord uuid;  v_bruno uuid := gen_random_uuid();  v_carla uuid := gen_random_uuid();
  v_cli uuid;
  v_orc uuid := gen_random_uuid();  v_op uuid := gen_random_uuid();  v_job uuid := gen_random_uuid();
  v_grupo uuid := gen_random_uuid();
  -- serviços: i1 (2 arquivos), i2 (mesmo arquivo do anterior), i3 (2 arquivos), i6 (+ idioma de i3),
  -- i4/i5 (versão dupla), i7 (só do Bruno e de ninguém)
  v_i1 uuid := gen_random_uuid();  v_i2 uuid := gen_random_uuid();  v_i3 uuid := gen_random_uuid();
  v_i4 uuid := gen_random_uuid();  v_i5 uuid := gen_random_uuid();  v_i6 uuid := gen_random_uuid();
  v_i7 uuid := gen_random_uuid();
  v_d1 uuid := gen_random_uuid();  v_d2 uuid := gen_random_uuid();  v_d3 uuid := gen_random_uuid();
  v_d4 uuid := gen_random_uuid();  v_d5 uuid := gen_random_uuid();  v_d6 uuid := gen_random_uuid();
  v_d7 uuid := gen_random_uuid();
  v_a1 uuid := gen_random_uuid();  v_a2 uuid := gen_random_uuid();  v_a3 uuid := gen_random_uuid();
  v_a4 uuid := gen_random_uuid();  v_a5 uuid := gen_random_uuid();  v_a6 uuid := gen_random_uuid();
  v_pc1 uuid := gen_random_uuid();  v_pc2 uuid := gen_random_uuid();  v_pc3 uuid := gen_random_uuid();
  v_e1 uuid := gen_random_uuid();  v_e2 uuid := gen_random_uuid();  v_e3 uuid := gen_random_uuid();
  v_e4 uuid := gen_random_uuid();  v_e5 uuid := gen_random_uuid();  v_e6 uuid := gen_random_uuid();
  v_e7 uuid := gen_random_uuid();  v_e8 uuid := gen_random_uuid();  v_e9 uuid := gen_random_uuid();
  v_e10 uuid := gen_random_uuid();
  v_p1 uuid := gen_random_uuid();  v_p2 uuid := gen_random_uuid();  v_p3 uuid := gen_random_uuid();
  v_p4 uuid := gen_random_uuid();  v_p5 uuid := gen_random_uuid();  v_p6 uuid := gen_random_uuid();
  v_p7 uuid := gen_random_uuid();  v_p8 uuid := gen_random_uuid();  v_p9 uuid := gen_random_uuid();
  v_p10 uuid := gen_random_uuid();  v_p11 uuid := gen_random_uuid();  v_p12 uuid := gen_random_uuid();
  -- job 2: só do Bruno; a Ana só tem parte em etapa removida
  v_orc2 uuid := gen_random_uuid();  v_op2 uuid := gen_random_uuid();  v_job2 uuid := gen_random_uuid();
  v_k1 uuid := gen_random_uuid();  v_k1d uuid := gen_random_uuid();  v_b1 uuid := gen_random_uuid();
  v_f1 uuid := gen_random_uuid();  v_f2 uuid := gen_random_uuid();
  -- job 3: da Ana (uma parte concluída em nov/2026 e uma aberta), com a aprovação desfeita
  v_orc3 uuid := gen_random_uuid();  v_op3 uuid := gen_random_uuid();  v_job3 uuid := gen_random_uuid();
  v_m1 uuid := gen_random_uuid();  v_m1d uuid := gen_random_uuid();  v_m1a uuid := gen_random_uuid();
  v_g1 uuid := gen_random_uuid();  v_g2 uuid := gen_random_uuid();
  v_r jsonb;  v_j jsonb;  v_x jsonb;  v_jb jsonb;
  v_bruno_ap text;  v_carla_ap text;
  v_f text;
  v_marcas text := 'concluida,etapa_id,executor_id,id,iniciada,numero,parcial_id,pausada';
begin
  select id into v_ana from public.pessoas where id_legado = 'rls:executor';
  select id into v_coord from public.pessoas where id_legado = 'rls:coordenacao';
  if v_ana is null or v_coord is null then
    raise exception 'FALHOU: pessoas de teste rls:* ausentes (npm run rls:preparar)';
  end if;
  select id into v_cli from public.clientes order by criado_em, id limit 1;
  if v_cli is null then
    raise exception 'FALHOU: falta cliente na homologação (npm run dados-teste)';
  end if;

  -- 0. Privilégios: as três leituras só para authenticated; as internas para ninguém ---------------------------------
  foreach v_f in array array['public.fila_do_executor(uuid)', 'public.historico_do_executor(uuid, text)',
      'public.job_do_executor(uuid, uuid)'] loop
    perform public._t_igual(v_f || ': authenticated executa', has_function_privilege('authenticated', v_f, 'execute')::text, 'true');
    perform public._t_igual(v_f || ': anon não executa', has_function_privilege('anon', v_f, 'execute')::text, 'false');
    perform public._t_igual(v_f || ': service_role não executa', has_function_privilege('service_role', v_f, 'execute')::text, 'false');
  end loop;
  foreach v_f in array array['public.job_cortado_para_executor(uuid, uuid)', 'public.fonte_dos_arquivos_do_job(uuid)',
      'public.complementos_do_executor(uuid[], uuid)'] loop
    perform public._t_igual('interna sem grant: ' || v_f, has_function_privilege('authenticated', v_f, 'execute')::text, 'false');
    perform public._t_igual('interna sem grant (anon): ' || v_f, has_function_privilege('anon', v_f, 'execute')::text, 'false');
  end loop;

  -- 1. Dados (dono do banco; sem gastar número) ---------------------------------------------------------------------
  insert into public.pessoas (id, nome, tipo, funcao, perfil) values
    (v_bruno, 'T124 Bruno Revisor', 'INT', 'Tradutor/Revisor', 'executor');
  insert into public.pessoas (id, nome, tipo, funcao) values (v_carla, 'T124 Carla Externa', 'EXT', null);

  insert into public.orcamentos (id, numero_legado, cliente_id, moeda) values (v_orc, 'T124-' || v_orc, v_cli, 'BRL');
  insert into public.orcamentos (id, numero_legado, cliente_id, moeda) values (v_orc2, 'T124-' || v_orc2, v_cli, 'BRL');
  insert into public.orcamento_opcoes (id, orcamento_id, moeda, numero) values (v_op, v_orc, 'BRL', 1), (v_op2, v_orc2, 'BRL', 1);
  insert into public.orcamento_itens (id, opcao_id, moeda, ordem, servico, idioma_origem, palavras, paginas,
      mesmo_arquivo_anterior, dupla_grupo, dupla_etapa) values
    (v_i1, v_op, 'BRL', 0, 'simples', 'pt', 1400, 14, false, null, null),
    (v_i2, v_op, 'BRL', 1, 'simples', 'pt', 1400, 14, true, null, null),
    (v_i3, v_op, 'BRL', 2, 'simples', 'pt', 500, 5, false, null, null),
    (v_i6, v_op, 'BRL', 3, 'simples', 'pt', 500, 5, false, null, null),
    (v_i4, v_op, 'BRL', 4, 'juramentada', 'pt', null, 1, false, v_grupo, 1),
    (v_i5, v_op, 'BRL', 5, 'juramentada', 'en', null, 1, false, v_grupo, 2),
    (v_i7, v_op, 'BRL', 6, 'simples', 'pt', 700, 4, false, null, null),
    (v_k1, v_op2, 'BRL', 0, 'simples', 'pt', 100, 1, false, null, null);
  update public.orcamento_itens set item_origem_de_id = v_i3 where id = v_i6;
  -- T-153: 12 imagens digitadas no serviço i1 (a Ana tem só um dos dois arquivos dele).
  update public.orcamento_itens set imagens = 12 where id = v_i1;
  insert into public.orcamento_item_destinos (id, item_id, moeda, ordem, idioma_destino, preco_unitario) values
    (v_d1, v_i1, 'BRL', 0, 'en', 0.1), (v_d2, v_i2, 'BRL', 0, 'es', 0.1), (v_d3, v_i3, 'BRL', 0, 'en', 0.1),
    (v_d6, v_i6, 'BRL', 0, 'es', 0.1), (v_d4, v_i4, 'BRL', 0, 'en', 95), (v_d5, v_i5, 'BRL', 0, 'es', 95),
    (v_d7, v_i7, 'BRL', 0, 'en', 0.1), (v_k1d, v_k1, 'BRL', 0, 'en', 0.1);
  insert into public.orcamento_item_arquivos (id, item_id, ordem, nome, paginas, palavras) values
    (v_a1, v_i1, 0, 'contrato.pdf', 10, 1000), (v_a2, v_i1, 1, 'anexo.pdf', 4, 400),
    (v_a3, v_i3, 0, 'contrato.pdf', 2, 200), (v_a4, v_i3, 1, null, 3, 300),
    (v_a5, v_i4, 0, 'rg.pdf', 1, 100), (v_a6, v_i7, 0, 'so-do-bruno.pdf', 4, 700),
    (v_b1, v_k1, 0, 'outro-job.pdf', 1, 100);

  insert into public.jobs (id, orcamento_id, opcao_id, numero, prazo_tipo, prazo, prazo_hora, prazo_cliente, pedido_compra)
    values (v_job, v_orc, v_op, 998241, 'fatal', '2026-12-28', '18:00', '2026-12-30', 'PO-T124');
  insert into public.jobs (id, orcamento_id, opcao_id, numero) values (v_job2, v_orc2, v_op2, 998242);
  insert into public.job_parciais (id, job_id, item_id, arquivo_id, numero, pagina_de, pagina_ate) values
    (v_pc1, v_job, v_i7, v_a6, 1, 1, 2), (v_pc2, v_job, v_i7, v_a6, 2, 3, 4), (v_pc3, v_job, v_i1, v_a1, 1, 1, 5);
  insert into public.job_etapas (id, job_id, item_id, destino_id, cadeia, ordem, etapa_cod, removida_em) values
    (v_e1, v_job, v_i1, v_d1, 1, 1, 'TRD', null),
    (v_e2, v_job, v_i1, v_d1, 1, 2, 'REV', null),
    (v_e3, v_job, v_i2, v_d2, 2, 3, 'TRD', null),
    (v_e4, v_job, v_i3, v_d3, 3, 4, 'TRD', null),
    (v_e5, v_job, v_i6, v_d6, 4, 5, 'TRD', null),
    (v_e6, v_job, v_i4, v_d4, 5, 6, 'TRD', null),
    (v_e7, v_job, v_i5, v_d5, 6, 7, 'TRD', null),
    (v_e8, v_job, v_i7, v_d7, 7, 8, 'TRD', null),
    (v_e9, v_job, v_i1, v_d1, 1, 9, 'REV', null),
    (v_e10, v_job, v_i7, v_d7, 7, 10, 'TRD', now()),
    (v_f1, v_job2, v_k1, v_k1d, 1, 1, 'TRD', null),
    (v_f2, v_job2, v_k1, v_k1d, 1, 2, 'REV', now());
  insert into public.job_etapa_partes (id, etapa_id, numero, executor_id, parcial_id, prazo, prazo_hora, palavras,
      priorizada_em, iniciada_em, pausada, concluida_em, concluida_por) values
    (v_p1, v_e1, 1, v_ana, null, '2026-12-18', null, null, null, now(), false, null, null),
    (v_p2, v_e1, 2, v_bruno, null, '2026-12-20', '10:00', 400, now(), now(), false, now(), v_bruno),
    (v_p3, v_e2, 1, v_bruno, null, '2026-12-21', null, null, null, now(), true, null, null),
    (v_p4, v_e3, 1, v_carla, null, null, null, null, null, null, false, null, null),
    (v_p5, v_e4, 1, v_bruno, null, null, null, null, null, null, false, null, null),
    (v_p6, v_e5, 1, v_ana, null, null, null, null, null, null, false, null, null),
    (v_p7, v_e6, 1, v_bruno, null, null, null, null, null, null, false, null, null),
    (v_p8, v_e7, 1, v_ana, null, null, null, null, null, null, false, null, null),
    (v_p9, v_e8, 1, v_bruno, v_pc1, null, null, null, null, null, false, null, null),
    (v_p10, v_e8, 2, null, v_pc2, '2026-12-22', null, null, null, null, false, null, null),
    (v_p11, v_e9, 1, v_ana, v_pc3, null, null, null, null, '2026-11-10 12:00:00-03', false, '2026-11-10 15:00:00-03', v_ana),
    (v_p12, v_e10, 1, v_ana, null, null, null, null, null, null, false, null, null),
    (gen_random_uuid(), v_f1, 1, v_bruno, null, null, null, null, null, null, false, null, null),
    (gen_random_uuid(), v_f2, 1, v_ana, null, null, null, null, null, null, false, null, null);
  insert into public.parte_arquivos (parte_id, arquivo_id) values (v_p1, v_a1), (v_p2, v_a2);
  insert into public.parte_arquivo_palavras (parte_id, arquivo_id, palavras) values (v_p1, v_a1, 900), (v_p2, v_a2, 400);

  insert into public.orcamentos (id, numero_legado, cliente_id, moeda) values (v_orc3, 'T124-' || v_orc3, v_cli, 'BRL');
  insert into public.orcamento_opcoes (id, orcamento_id, moeda, numero) values (v_op3, v_orc3, 'BRL', 1);
  insert into public.orcamento_itens (id, opcao_id, moeda, ordem, servico, palavras) values (v_m1, v_op3, 'BRL', 0, 'simples', 100);
  insert into public.orcamento_item_destinos (id, item_id, moeda, ordem, preco_unitario) values (v_m1d, v_m1, 'BRL', 0, 0.1);
  insert into public.orcamento_item_arquivos (id, item_id, ordem, nome, paginas) values (v_m1a, v_m1, 0, 'desfeito.pdf', 1);
  insert into public.jobs (id, orcamento_id, opcao_id, numero) values (v_job3, v_orc3, v_op3, 998243);
  insert into public.job_etapas (id, job_id, item_id, destino_id, cadeia, ordem, etapa_cod) values
    (v_g1, v_job3, v_m1, v_m1d, 1, 1, 'TRD'), (v_g2, v_job3, v_m1, v_m1d, 1, 2, 'REV');
  insert into public.job_etapa_partes (etapa_id, numero, executor_id, iniciada_em, concluida_em, concluida_por) values
    (v_g1, 1, v_ana, '2026-11-12 12:00:00-03', '2026-11-12 15:00:00-03', v_ana), (v_g2, 1, v_ana, null, null, null);
  set constraints all immediate;
  set constraints all deferred;
  -- Desfaz a aprovação do job 3 como a função faz: o job e todas as etapas.
  update public.jobs set aprovacao_desfeita_em = now(), aprovacao_desfeita_por = v_coord, numero = null where id = v_job3;
  update public.job_etapas set desfeita_em = now(), desfeita_por = v_coord where job_id = v_job3;
  set constraints all immediate;
  set constraints all deferred;

  -- 2. De onde vêm os arquivos (interna, como dono) -------------------------------------------------------------------
  perform public._t_igual('fonte: mesmo arquivo do bloco anterior',
    (select fonte_id::text from public.fonte_dos_arquivos_do_job(v_job) where item_id = v_i2), v_i1::text);
  perform public._t_igual('fonte: + idioma de origem',
    (select fonte_id::text from public.fonte_dos_arquivos_do_job(v_job) where item_id = v_i6), v_i3::text);
  perform public._t_igual('fonte: etapa 2 da versão dupla',
    (select fonte_id::text from public.fonte_dos_arquivos_do_job(v_job) where item_id = v_i5), v_i4::text);
  perform public._t_igual('fonte: serviço com arquivos usa os seus',
    (select count(*)::text from public.fonte_dos_arquivos_do_job(v_job)
     where item_id in (v_i1, v_i3, v_i4, v_i7) and fonte_id = item_id), '4');
  perform public._t_igual('fonte: uma linha por serviço do job',
    (select count(*)::text from public.fonte_dos_arquivos_do_job(v_job)), '7');

  -- 3. Permissões -----------------------------------------------------------------------------------------------------
  perform public._t_anonimo();
  perform public._t_erra('select public.fila_do_executor()', 'permission denied');
  perform public._t_erra('select public.historico_do_executor()', 'permission denied');
  perform public._t_erra(format('select public.job_do_executor(%L)', v_job), 'permission denied');
  reset role;
  perform public._t_como('inativo');
  perform public._t_erra('select public.fila_do_executor()', '[42501]');
  perform public._t_erra('select public.historico_do_executor()', '[42501]');
  perform public._t_erra(format('select public.job_do_executor(%L)', v_job), '[42501]');
  reset role;
  perform public._t_como('comercial');
  perform public._t_erra(format('select public.fila_do_executor(%L)', v_ana), '[42501]');
  perform public._t_erra(format('select public.historico_do_executor(%L)', v_ana), '[42501]');
  perform public._t_erra(format('select public.job_do_executor(%L, %L)', v_job, v_ana), '[42501]');
  perform public._t_erra(format('select public.job_do_executor(%L)', v_job), '[42501]');   -- sem parte no job
  reset role;
  perform public._t_como('executor');
  perform public._t_erra(format('select public.fila_do_executor(%L)', v_bruno), '[42501]');
  perform public._t_erra(format('select public.historico_do_executor(%L)', v_bruno), '[42501]');
  perform public._t_erra(format('select public.job_do_executor(%L, %L)', v_job, v_bruno), '[42501]');
  perform public._t_erra(format('select public.job_do_executor(%L)', v_job2), '[42501]');   -- só etapa removida
  perform public._t_erra(format('select public.job_do_executor(%L)', gen_random_uuid()), '[42501]');   -- não diz se existe
  reset role;
  perform public._t_como('coordenacao');
  perform public._t_erra(format('select public.job_do_executor(%L)', gen_random_uuid()), 'Job não encontrado.');
  reset role;

  -- 4. A fila da Ana: cabeçalho, pessoas, partes ----------------------------------------------------------------------
  perform public._t_como('executor');
  v_r := public.fila_do_executor();
  reset role;
  v_j := public._t_job_de(v_r, v_job);
  perform public._t_igual('o job está na fila dela', (v_j is not null)::text, 'true');
  perform public._t_igual('o job 2 (só etapa removida) não está', (public._t_job_de(v_r, v_job2) is null)::text, 'true');
  perform public._t_igual('pessoa_id', v_r ->> 'pessoa_id', v_ana::text);
  perform public._t_igual('nenhuma chave de valor', public._t_chave_proibida(v_r), null);
  perform public._t_igual('sem prazo ao cliente', (v_j ? 'prazo_cliente')::text, 'false');
  perform public._t_igual('sem pedido de compra', (v_j ? 'pedido_compra')::text, 'false');
  perform public._t_igual('sem o texto do pedido de compra', position('PO-T124' in v_r::text)::text, '0');
  perform public._t_igual('o prazo de entrega fica', v_j ->> 'prazo', '2026-12-28');
  perform public._t_igual('chaves do cabeçalho', public._t_chaves_de(v_j),
    'aprovacao_desfeita_em,aprovado_em,atualizado_em,cancelado_em,cliente_nome,documento_final_recebido_em,em_standby,'
    'etapas,id,itens,liberado_em,motivo_standby,numero,obs,orcamento_numero,orcamento_numero_legado,parciais,'
    'parte_arquivo_palavras,parte_arquivos,partes,prazo,prazo_hora,prazo_tipo,previa');
  perform public._t_igual('pessoas: só ela', (select string_agg(p ->> 'id', ',') from jsonb_array_elements(v_r -> 'pessoas') p),
    v_ana::text);
  perform public._t_igual('nenhum id do Bruno em lugar nenhum', position(v_bruno::text in v_r::text)::text, '0');
  perform public._t_igual('nenhum id da Carla em lugar nenhum', position(v_carla::text in v_r::text)::text, '0');
  perform public._t_igual('nenhum nome dos outros', (position('T124 Bruno' in v_r::text) + position('T124 Carla' in v_r::text))::text, '0');

  select case when v_bruno < v_carla then 'outro-1' else 'outro-2' end,
         case when v_bruno < v_carla then 'outro-2' else 'outro-1' end into v_bruno_ap, v_carla_ap;
  -- Partes da Ana: inteiras (id real, prazo, datas).
  v_x := public._t_parte(v_j, v_p1);
  perform public._t_igual('parte dela: id real', v_x ->> 'executor_id', v_ana::text);
  perform public._t_igual('parte dela: prazo', v_x ->> 'prazo', '2026-12-18');
  perform public._t_igual('parte dela: iniciada_em', ((v_x ->> 'iniciada_em') is not null)::text, 'true');
  perform public._t_igual('parte dela em etapa removida também inteira', public._t_parte(v_j, v_p12) ->> 'executor_id', v_ana::text);
  -- Partes dos outros: só as marcas e o apelido.
  foreach v_f in array array[v_p2, v_p3, v_p4, v_p5, v_p7, v_p9, v_p10]::text[] loop
    perform public._t_igual('parte dos outros só com marcas: ' || v_f, public._t_chaves_de(public._t_parte(v_j, v_f::uuid)), v_marcas);
  end loop;
  v_x := public._t_parte(v_j, v_p2);
  perform public._t_igual('Bruno vira apelido', v_x ->> 'executor_id', v_bruno_ap);
  perform public._t_igual('concluída do Bruno: marcas', (v_x ->> 'iniciada') || ',' || (v_x ->> 'concluida') || ',' || (v_x ->> 'pausada'), 'true,true,false');
  v_x := public._t_parte(v_j, v_p3);
  perform public._t_igual('REV do Bruno: mesmo apelido', v_x ->> 'executor_id', v_bruno_ap);
  perform public._t_igual('REV do Bruno: marcas', (v_x ->> 'iniciada') || ',' || (v_x ->> 'concluida') || ',' || (v_x ->> 'pausada'), 'true,false,true');
  perform public._t_igual('Bruno em outro serviço: mesmo apelido', public._t_parte(v_j, v_p5) ->> 'executor_id', v_bruno_ap);
  perform public._t_igual('Carla: outro apelido', public._t_parte(v_j, v_p4) ->> 'executor_id', v_carla_ap);
  perform public._t_igual('sem executor continua nulo', jsonb_typeof(public._t_parte(v_j, v_p10) -> 'executor_id'), 'null');
  perform public._t_igual('todas as partes do job vêm', jsonb_array_length(v_j -> 'partes')::text, '12');
  perform public._t_igual('todas as etapas do job vêm', jsonb_array_length(v_j -> 'etapas')::text, '10');
  perform public._t_igual('parte_arquivos: todas (só ids)', jsonb_array_length(v_j -> 'parte_arquivos')::text, '2');

  -- 5. Serviços e arquivos dela ---------------------------------------------------------------------------------------
  -- i1: dela (p1 com a1; p11 com a parcial de a1). a1 inteiro; a2 (do Bruno) sem nome, páginas e palavras.
  v_x := public._t_item(v_j, v_i1);
  perform public._t_igual('i1 dela: serviço', v_x ->> 'servico', 'simples');
  perform public._t_igual('i1 dela: item_origem_de_id presente', (v_x ? 'item_origem_de_id')::text, 'true');
  v_x := public._t_arquivo(v_j, v_a1);
  perform public._t_igual('a1 dela', (v_x ->> 'nome') || '|' || (v_x ->> 'paginas') || '|' || (v_x ->> 'palavras'), 'contrato.pdf|10|1000');
  v_x := public._t_arquivo(v_j, v_a2);
  perform public._t_igual('a2 não é dela: só id, ordem e chave',
    concat_ws('|', v_x ->> 'nome', v_x ->> 'paginas', v_x ->> 'palavras', v_x ->> 'palavras_word', v_x ->> 'selecao_paginas',
      v_x ->> 'imagens', v_x ->> 'duracao_seg'), '');
  perform public._t_igual('a2: ordem', v_x ->> 'ordem', '1');
  -- Vazamento por subtração (revisão do PR 173): com só a1 (10 pág., 1.000 palavras) do i1 (14 pág., 1.400), o total
  -- do serviço menos o arquivo dela daria o tamanho do a2 do Bruno. Os totais saem nulos e nada soma 1.400 ou 14.
  v_x := public._t_item(v_j, v_i1);
  perform public._t_igual('i1 com parte dos arquivos: palavras e páginas nulas',
    concat_ws('|', v_x ->> 'palavras', v_x ->> 'paginas'), '');
  perform public._t_igual('i1: nenhum número do serviço inteiro nem do a2 no serviço',
    (select count(*)::text from jsonb_each_text(v_x) e where e.value in ('1400', '14', '400', '4')), '0');
  -- T-153: a quantidade de imagens é digitada no serviço (não é soma dos arquivos) e é o trabalho dela: continua.
  perform public._t_igual('i1 com parte dos arquivos: as imagens do serviço ficam', v_x ->> 'imagens', '12');
  perform public._t_igual('i1: a soma do que ela recebe é só o a1',
    (select sum((a ->> 'palavras')::int)::text from jsonb_array_elements(v_x -> 'arquivos') a), '1000');
  -- Com todos os arquivos (i6 herda os dois do i3; i5 herda o único do i4) os totais ficam.
  v_x := public._t_item(v_j, v_i6);
  perform public._t_igual('i6 com todos os arquivos: totais', (v_x ->> 'palavras') || '|' || (v_x ->> 'paginas'), '500|5');
  perform public._t_igual('i5 com todos os arquivos: páginas', public._t_item(v_j, v_i5) ->> 'paginas', '1');
  -- i2 (mesmo arquivo do anterior, só da Carla): esqueleto.
  v_x := public._t_item(v_j, v_i2);
  perform public._t_igual('i2 esqueleto',
    concat_ws('|', v_x ->> 'servico', v_x ->> 'idioma_origem', v_x ->> 'palavras', v_x ->> 'paginas', v_x ->> 'formatacao',
      v_x ->> 'entrega', v_x ->> 'legenda', v_x ->> 'legendagem', v_x ->> 'imagens'), '');
  perform public._t_igual('i2 esqueleto: marca de herança fica', v_x ->> 'mesmo_arquivo_anterior', 'true');
  perform public._t_igual('i2 esqueleto: destino sem idioma',
    (select string_agg(coalesce(d ->> 'idioma_destino', '-') || ':' || (d ->> 'id'), ',') from jsonb_array_elements(v_x -> 'destinos') d),
    '-:' || v_d2);
  -- i3 (só do Bruno) é esqueleto, mas os arquivos dele são da Ana pelo i6 (+ idioma de origem).
  v_x := public._t_item(v_j, v_i3);
  perform public._t_igual('i3 esqueleto', coalesce(v_x ->> 'servico', '-'), '-');
  perform public._t_igual('a3 herdado pelo + idioma: inteiro', public._t_arquivo(v_j, v_a3) ->> 'paginas', '2');
  perform public._t_igual('a4 herdado (sem nome): páginas', public._t_arquivo(v_j, v_a4) ->> 'paginas', '3');
  v_x := public._t_item(v_j, v_i6);
  perform public._t_igual('i6 dela: origem', v_x ->> 'item_origem_de_id', v_i3::text);
  perform public._t_igual('i6 dela: sem arquivos próprios', jsonb_array_length(v_x -> 'arquivos')::text, '0');
  -- i4 (etapa 1 da dupla, só do Bruno) esqueleto, a5 dela pela etapa 2 (i5).
  perform public._t_igual('i4 esqueleto', coalesce(public._t_item(v_j, v_i4) ->> 'servico', '-'), '-');
  perform public._t_igual('i5 dela', public._t_item(v_j, v_i5) ->> 'servico', 'juramentada');
  perform public._t_igual('a5 herdado pela versão dupla', public._t_arquivo(v_j, v_a5) ->> 'nome', 'rg.pdf');
  -- i7: do Bruno e sem executor; a parte da Ana está em etapa removida e não conta.
  v_x := public._t_item(v_j, v_i7);
  perform public._t_igual('i7 esqueleto (etapa removida não conta)', coalesce(v_x ->> 'servico', '-'), '-');
  v_x := public._t_arquivo(v_j, v_a6);
  perform public._t_igual('a6 não é dela', coalesce(v_x ->> 'nome', '-') || coalesce(v_x ->> 'paginas', '-'), '--');
  -- nome_chave: igual para nomes iguais, nula sem nome, diferente entre nomes diferentes.
  perform public._t_igual('nome_chave: contrato.pdf igual nos dois serviços',
    (public._t_arquivo(v_j, v_a1) -> 'nome_chave' = public._t_arquivo(v_j, v_a3) -> 'nome_chave')::text, 'true');
  perform public._t_igual('nome_chave: nomes diferentes',
    (public._t_arquivo(v_j, v_a1) -> 'nome_chave' = public._t_arquivo(v_j, v_a2) -> 'nome_chave')::text, 'false');
  perform public._t_igual('nome_chave: arquivo dos outros também tem', jsonb_typeof(public._t_arquivo(v_j, v_a6) -> 'nome_chave'), 'number');
  perform public._t_igual('nome_chave: sem nome é nula', jsonb_typeof(public._t_arquivo(v_j, v_a4) -> 'nome_chave'), 'null');
  perform public._t_igual('nome_chave: primeira aparição = 1', public._t_arquivo(v_j, v_a1) ->> 'nome_chave', '1');

  -- 6. Palavras por arquivo e parciais --------------------------------------------------------------------------------
  perform public._t_igual('palavras por arquivo: só as dela',
    (select string_agg((w ->> 'parte_id') || ':' || (w ->> 'arquivo_id'), ',') from jsonb_array_elements(v_j -> 'parte_arquivo_palavras') w),
    v_p1 || ':' || v_a1);
  perform public._t_igual('parcial dela com páginas', (public._t_parcial(v_j, v_pc3) ->> 'pagina_de') || '-' || (public._t_parcial(v_j, v_pc3) ->> 'pagina_ate'), '1-5');
  perform public._t_igual('parcial do Bruno sem páginas', public._t_chaves_de(public._t_parcial(v_j, v_pc1)), 'arquivo_id,id,item_id,job_id,numero');
  perform public._t_igual('parcial sem executor sem páginas', public._t_chaves_de(public._t_parcial(v_j, v_pc2)), 'arquivo_id,id,item_id,job_id,numero');

  -- 7. Coordenação vê o mesmo recorte; o job sozinho e o histórico batem com a fila ---------------------------------
  perform public._t_como('coordenacao');
  perform public._t_igual('coordenação vê o mesmo que a Ana', (public.fila_do_executor(v_ana) = v_r)::text, 'true');
  v_jb := public._t_job_de(public.job_do_executor(v_job, v_bruno), v_job);
  reset role;
  perform public._t_igual('recorte do Bruno: sem id da Ana', position(v_ana::text in v_jb::text)::text, '0');
  perform public._t_igual('recorte do Bruno: a parte dele inteira', public._t_parte(v_jb, v_p2) ->> 'prazo', '2026-12-20');
  perform public._t_igual('recorte do Bruno: a Ana vira apelido', public._t_parte(v_jb, v_p1) ->> 'executor_id', 'outro-'
    || (select count(*) from (values (v_ana), (v_carla)) x(id) where x.id <= v_ana));
  perform public._t_igual('recorte do Bruno: i6 (só da Ana) é esqueleto', coalesce(public._t_item(v_jb, v_i6) ->> 'servico', '-'), '-');
  perform public._t_igual('recorte do Bruno: a1 é dele (REV inteira)', public._t_arquivo(v_jb, v_a1) ->> 'nome', 'contrato.pdf');
  perform public._t_igual('recorte do Bruno: a6 é dele (parcial)', public._t_arquivo(v_jb, v_a6) ->> 'nome', 'so-do-bruno.pdf');
  perform public._t_igual('recorte do Bruno: i1 inteiro dele, totais ficam',
    (public._t_item(v_jb, v_i1) ->> 'palavras') || '|' || (public._t_item(v_jb, v_i1) ->> 'paginas'), '1400|14');
  -- Parcial conta o arquivo inteiro (provisório da parte A): a6 é o único arquivo do i7 e já vem inteiro para ele, então
  -- os totais do serviço não dizem nada a mais.
  perform public._t_igual('recorte do Bruno: i7 (parcial do único arquivo) mantém os totais',
    (public._t_item(v_jb, v_i7) ->> 'paginas') || '|' || (public._t_item(v_jb, v_i7) ->> 'palavras'), '4|700');

  perform public._t_como('executor');
  perform public._t_igual('job_do_executor = o job da fila', (public._t_job_de(public.job_do_executor(v_job), v_job) = v_j)::text, 'true');
  perform public._t_igual('job_do_executor: pessoas só ela',
    jsonb_array_length(public.job_do_executor(v_job) -> 'pessoas')::text, '1');
  perform public._t_erra('select public.historico_do_executor(null, ''2026-1'')', 'Mês inválido.');
  v_x := public.historico_do_executor(null, '2026-11');
  perform public._t_igual('histórico: o mês', v_x ->> 'mes', '2026-11');
  perform public._t_igual('histórico: mesmo recorte do job', (public._t_job_de(v_x, v_job) = v_j)::text, 'true');
  perform public._t_igual('histórico: pessoas só ela',
    (select string_agg(p ->> 'id', ',') from jsonb_array_elements(v_x -> 'pessoas') p), v_ana::text);

  -- Job com a aprovação desfeita: some da fila, do histórico e da leitura de um job (todas as etapas desfeitas).
  perform public._t_igual('desfeito: fora da fila', (public._t_job_de(public.fila_do_executor(), v_job3) is null)::text, 'true');
  perform public._t_igual('desfeito: fora do histórico do mês',
    (public._t_job_de(public.historico_do_executor(null, '2026-11'), v_job3) is null)::text, 'true');
  perform public._t_erra(format('select public.job_do_executor(%L)', v_job3), '[42501]');
  reset role;
  perform public._t_como('coordenacao');
  perform public._t_igual('desfeito: fora da fila vista pela coordenação',
    (public._t_job_de(public.fila_do_executor(v_ana), v_job3) is null)::text, 'true');
  reset role;
  perform public._t_como('executor');

  -- 8. R6: o id da REV do Bruno sai da resposta cortada e o aviso "disponível" chega a ele ----------------------------
  perform public._t_igual('aviso ao revisor com o id tirado da resposta cortada',
    public.registrar_disponiveis(v_job, jsonb_build_array(jsonb_build_object(
      'parte_id', (select p ->> 'id' from jsonb_array_elements(v_j -> 'partes') p
                   where p ->> 'etapa_id' = v_e2::text and p ->> 'executor_id' = v_bruno_ap),
      'documento', '01')))::text, '1');
  reset role;
  perform public._t_igual('o aviso é do Bruno',
    (select count(*)::text from public.avisos where job_id = v_job and pessoa_id = v_bruno and tipo = 'disp'), '1');

  raise notice 'tudo certo';
end $teste$;

select 'tudo certo' as resultado;

rollback;
