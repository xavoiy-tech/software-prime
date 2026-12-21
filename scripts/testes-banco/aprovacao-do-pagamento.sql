-- Teste de comportamento do banco da "aprovação do cliente" que faz vencer o pagamento do tradutor "mediante aprovação"
-- (T-169, parte C) contra o banco descartável do CI (npm run teste:banco). Tudo roda numa transação que termina em ROLLBACK: nada fica gravado.
--
--   npx supabase db query -f scripts/testes-banco/aprovacao-do-pagamento.sql
--
-- Usa as pessoas de teste `rls:*` (npm run rls:preparar). Cria como dono do banco um cliente, dois tradutores externos
-- (um "mediante aprovação", outro "30 dias"), um tradutor interno e um job com partes concluídas ou não, e confere:
-- privilégios da tabela e da função, quem marca (coordenação e comercial; financeiro, executor, desativado e visitante
-- não), quem lê a tabela, cada recusa de marcar_aprovacao_pagamento (entrada, parte, job cancelado ou desfeito, etapa
-- removida, parte não concluída, tradutor que não é "mediante aprovação", pagamento já feito), tudo-ou-nada,
-- idempotência (marcar de novo não muda a data), desfazer (e só depois de estornar o pagamento), conclusão desfeita e
-- refeita (a marcação antiga não vale e pode ser refeita) e auditoria de quem marcou. Se algo estiver errado, o script
-- para com "FALHOU: ..."; se tudo passar, devolve "tudo certo".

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
-- O comando de marcar (ou desfazer) a aprovação das partes.
create function public._t_marca(p_partes uuid[], p_aprovada boolean) returns text language sql as $$
  select format('select public.marcar_aprovacao_pagamento(%L::uuid[], %L::boolean)', p_partes, p_aprovada)
$$;
-- "marcada|desmarcada" + quem marcou, lido como dono do banco.
create function public._t_estado(p_parte uuid) returns text language sql security definer set search_path = public as $$
  select coalesce((select case when aprovada_em is null then 'desmarcada' else 'marcada por ' || p.nome end
    from public.parte_aprovacoes_pagamento a left join public.pessoas p on p.id = a.aprovada_por
    where a.parte_id = p_parte), 'sem linha')
$$;
create function public._t_quando(p_parte uuid) returns timestamptz language sql security definer set search_path = public as $$
  select aprovada_em from public.parte_aprovacoes_pagamento where parte_id = p_parte
$$;
grant execute on function public._t_uid(text), public._t_como(text), public._t_anonimo(), public._t_erra(text, text),
  public._t_igual(text, text, text), public._t_conta(text), public._t_marca(uuid[], boolean),
  public._t_estado(uuid), public._t_quando(uuid) to public;

-- Job num orçamento novo, em reais, com um item e quatro destinos, um por parte:
--   p1 (executor A "mediante aprovação", concluída; destino cotado em R$ 150 para A);
--   p2 (executor B "30 dias", concluída); p3 (executor A, ainda aberta); p4 (executor interno, concluída).
-- Devolve os ids.
create function public._t_job(p_numero integer, p_cli uuid, p_consultor uuid, p_a uuid, p_b uuid, p_int uuid)
returns jsonb language plpgsql as $$
declare
  v_orc uuid := gen_random_uuid(); v_op uuid := gen_random_uuid(); v_it uuid := gen_random_uuid();
  v_job uuid := gen_random_uuid();
  v_d1 uuid := gen_random_uuid(); v_d2 uuid := gen_random_uuid(); v_d3 uuid := gen_random_uuid();
  v_d4 uuid := gen_random_uuid();
  v_e uuid; v_p1 uuid := gen_random_uuid(); v_p2 uuid := gen_random_uuid(); v_p3 uuid := gen_random_uuid();
  v_p4 uuid := gen_random_uuid();
begin
  insert into public.orcamentos (id, numero_legado, cliente_id, moeda, consultor_id)
    values (v_orc, 'T169-' || v_orc, p_cli, 'BRL', p_consultor);
  insert into public.orcamento_opcoes (id, orcamento_id, moeda, numero) values (v_op, v_orc, 'BRL', 1);
  insert into public.orcamento_itens (id, opcao_id, moeda, ordem, servico) values (v_it, v_op, 'BRL', 0, 'simples');
  insert into public.orcamento_item_destinos (id, item_id, moeda, ordem, preco_unitario, fornecedor_id, fornecedor_valor,
    fornecedor_moeda) values (v_d1, v_it, 'BRL', 0, 0.1, p_a, 150, 'BRL');
  insert into public.orcamento_item_destinos (id, item_id, moeda, ordem, preco_unitario)
    values (v_d2, v_it, 'BRL', 1, 0.1);
  insert into public.orcamento_item_destinos (id, item_id, moeda, ordem, preco_unitario)
    values (v_d3, v_it, 'BRL', 2, 0.1);
  insert into public.orcamento_item_destinos (id, item_id, moeda, ordem, preco_unitario)
    values (v_d4, v_it, 'BRL', 3, 0.1);
  insert into public.jobs (id, orcamento_id, opcao_id, numero, orcamento_aprovado) values (
    v_job, v_orc, v_op, p_numero, jsonb_build_object('moeda', 'BRL', 'valor', '250.00'));

  v_e := gen_random_uuid();
  insert into public.job_etapas (id, job_id, item_id, destino_id, cadeia, ordem, etapa_cod)
    values (v_e, v_job, v_it, v_d1, 1, 1, 'TRD');
  insert into public.job_etapa_partes (id, etapa_id, numero, executor_id, concluida_em)
    values (v_p1, v_e, 1, p_a, now() - interval '2 days');
  v_e := gen_random_uuid();
  insert into public.job_etapas (id, job_id, item_id, destino_id, cadeia, ordem, etapa_cod)
    values (v_e, v_job, v_it, v_d2, 2, 2, 'TRD');
  insert into public.job_etapa_partes (id, etapa_id, numero, executor_id, concluida_em)
    values (v_p2, v_e, 1, p_b, now() - interval '2 days');
  v_e := gen_random_uuid();
  insert into public.job_etapas (id, job_id, item_id, destino_id, cadeia, ordem, etapa_cod)
    values (v_e, v_job, v_it, v_d3, 3, 3, 'TRD');
  insert into public.job_etapa_partes (id, etapa_id, numero, executor_id)
    values (v_p3, v_e, 1, p_a);
  v_e := gen_random_uuid();
  insert into public.job_etapas (id, job_id, item_id, destino_id, cadeia, ordem, etapa_cod)
    values (v_e, v_job, v_it, v_d4, 4, 4, 'TRD');
  insert into public.job_etapa_partes (id, etapa_id, numero, executor_id, concluida_em)
    values (v_p4, v_e, 1, p_int, now() - interval '2 days');
  return jsonb_build_object('job', v_job, 'p1', v_p1, 'p2', v_p2, 'p3', v_p3, 'p4', v_p4);
end $$;

do $teste$
declare
  v_coord uuid;  v_com uuid;  v_fin uuid;  v_exec uuid;
  v_cli uuid := gen_random_uuid();
  v_a uuid;  v_b uuid;
  v_j jsonb;  v_j2 jsonb;  v_job uuid;  v_p1 uuid;  v_p2 uuid;  v_p3 uuid;  v_p4 uuid;
  v_r jsonb;  v_pag uuid;
  v_antes timestamptz;
  v_f text;
  v_n integer := 998950;
begin
  select id into v_coord from public.pessoas where id_legado = 'rls:coordenacao';
  select id into v_com from public.pessoas where id_legado = 'rls:comercial';
  select id into v_fin from public.pessoas where id_legado = 'rls:financeiro';
  select id into v_exec from public.pessoas where id_legado = 'rls:executor';
  if v_coord is null or v_com is null or v_fin is null or v_exec is null then
    raise exception 'FALHOU: pessoas de teste rls:* ausentes (npm run rls:preparar)';
  end if;

  -- 0. Privilégios ---------------------------------------------------------------------------------------------------
  v_f := 'public.marcar_aprovacao_pagamento(uuid[], boolean)';
  perform public._t_igual('authenticated executa a função', has_function_privilege('authenticated', v_f, 'execute')::text, 'true');
  perform public._t_igual('anon não executa a função', has_function_privilege('anon', v_f, 'execute')::text, 'false');
  perform public._t_igual('service_role não executa a função', has_function_privilege('service_role', v_f, 'execute')::text, 'false');
  foreach v_f in array array['insert', 'update', 'delete', 'truncate'] loop
    perform public._t_igual('authenticated não faz ' || v_f, has_table_privilege('authenticated', 'public.parte_aprovacoes_pagamento', v_f)::text, 'false');
    perform public._t_igual('anon não faz ' || v_f, has_table_privilege('anon', 'public.parte_aprovacoes_pagamento', v_f)::text, 'false');
  end loop;
  perform public._t_igual('authenticated lê a tabela', has_table_privilege('authenticated', 'public.parte_aprovacoes_pagamento', 'select')::text, 'true');
  perform public._t_igual('anon não lê a tabela', has_table_privilege('anon', 'public.parte_aprovacoes_pagamento', 'select')::text, 'false');
  perform public._t_igual('service_role não apaga', has_table_privilege('service_role', 'public.parte_aprovacoes_pagamento', 'delete')::text, 'false');
  perform public._t_igual('a tabela tem RLS ligada',
    (select relrowsecurity::text from pg_class where oid = 'public.parte_aprovacoes_pagamento'::regclass), 'true');

  insert into public.clientes (id, nome, tipo) values (v_cli, 'T169 Cliente', 'pj');
  insert into public.pessoas (nome, tipo, funcao) values ('T169 Tradutor Aprova', 'EXT', 'Tradutor externo')
    returning id into v_a;
  insert into public.pessoas (nome, tipo, funcao) values ('T169 Tradutor Trinta', 'EXT', 'Tradutor externo')
    returning id into v_b;
  insert into public.externos (pessoa_id, categorias, forma_pagamento, pagamento_modo, pagamento_dias)
    values (v_a, array['simples']::public.categoria_externo[], 'pix', 'aprovacao', null);
  insert into public.externos (pessoa_id, categorias, forma_pagamento, pagamento_modo, pagamento_dias)
    values (v_b, array['simples']::public.categoria_externo[], 'pix', 'dias', 30);

  v_j := public._t_job(v_n + 1, v_cli, v_coord, v_a, v_b, v_exec);
  v_job := (v_j ->> 'job')::uuid;
  v_p1 := (v_j ->> 'p1')::uuid;  v_p2 := (v_j ->> 'p2')::uuid;  v_p3 := (v_j ->> 'p3')::uuid;  v_p4 := (v_j ->> 'p4')::uuid;

  -- 1. Quem marca: só coordenação e comercial ------------------------------------------------------------------------
  foreach v_f in array array['financeiro', 'executor', 'inativo'] loop
    perform public._t_como(v_f);
    perform public._t_erra(public._t_marca(array[v_p1], true), 'Só a coordenação e o comercial marcam que o cliente aprovou.');
    perform public._t_erra(public._t_marca(array[v_p1], true), '[42501]');
    perform public._t_erra(public._t_marca(array[v_p1], false), '[42501]');
    perform public._t_erra(public._t_marca(null, true), '[42501]');
    reset role;
  end loop;
  perform public._t_anonimo();
  perform public._t_erra(public._t_marca(array[v_p1], true), 'permission denied');
  reset role;
  perform public._t_igual('nada gravado pelos perfis sem permissão', public._t_estado(v_p1), 'sem linha');

  -- 2. Recusas da entrada ---------------------------------------------------------------------------------------------
  perform public._t_como('coordenacao');
  perform public._t_erra(public._t_marca(array[v_p1], null), 'Informe se o cliente aprovou ou não.');
  perform public._t_erra(public._t_marca(null, true), 'Escolha ao menos uma parte.');
  perform public._t_erra(public._t_marca('{}', true), 'Escolha ao menos uma parte.');
  perform public._t_erra(public._t_marca(array[null]::uuid[], true), 'Parte não encontrada.');
  perform public._t_erra(public._t_marca(array[gen_random_uuid()], true), 'Parte não encontrada.');
  perform public._t_erra(public._t_marca(array(select gen_random_uuid() from generate_series(1, 201)), true),
    'Partes demais de uma vez.');
  reset role;
  perform public._t_igual('recusas da entrada não gravam', public._t_estado(v_p1), 'sem linha');

  -- 3. Recusas da conferência -------------------------------------------------------------------------------------------
  perform public._t_como('coordenacao');
  perform public._t_erra(public._t_marca(array[v_p3], true), 'T169 Tradutor Aprova (TRD do job ' || (v_n + 1) || '): o tradutor ainda não concluiu esta parte.');
  perform public._t_erra(public._t_marca(array[v_p2], true), 'T169 Tradutor Trinta (TRD do job ' || (v_n + 1) || '): o pagamento deste tradutor não é "mediante aprovação".');
  perform public._t_erra(public._t_marca(array[v_p4], true), 'o pagamento deste tradutor não é "mediante aprovação"');
  reset role;
  perform public._t_igual('recusas da conferência não gravam',
    public._t_estado(v_p2) || '/' || public._t_estado(v_p3) || '/' || public._t_estado(v_p4), 'sem linha/sem linha/sem linha');

  -- Etapa removida e etapa desfeita.
  update public.job_etapas set removida_em = now()
  where id = (select etapa_id from public.job_etapa_partes where id = v_p1);
  perform public._t_como('coordenacao');
  perform public._t_erra(public._t_marca(array[v_p1], true), 'esta parte não está mais no job');
  reset role;
  update public.job_etapas set removida_em = null
  where id = (select etapa_id from public.job_etapa_partes where id = v_p1);

  -- Job cancelado e job com a aprovação desfeita.
  update public.jobs set cancelado_em = now() where id = v_job;
  perform public._t_como('comercial');
  perform public._t_erra(public._t_marca(array[v_p1], true), 'o job não está mais ativo');
  reset role;
  update public.jobs set cancelado_em = null where id = v_job;
  -- Aprovação desfeita não volta: usa outro job.
  v_j2 := public._t_job(v_n + 2, v_cli, v_coord, v_a, v_b, v_exec);
  update public.jobs set aprovacao_desfeita_em = now(), numero = null where id = (v_j2 ->> 'job')::uuid;
  update public.job_etapas set desfeita_em = now() where job_id = (v_j2 ->> 'job')::uuid;
  perform public._t_como('comercial');
  perform public._t_erra(public._t_marca(array[(v_j2 ->> 'p1')::uuid], true), 'o job não está mais ativo');
  reset role;
  perform public._t_igual('recusas do job não gravam',
    public._t_estado(v_p1) || '/' || public._t_estado((v_j2 ->> 'p1')::uuid), 'sem linha/sem linha');

  -- 4. Marcar: o comercial marca; marcar de novo não muda a data -----------------------------------------------------------
  perform public._t_como('comercial');
  perform public._t_igual('o comercial marca uma parte', public.marcar_aprovacao_pagamento(array[v_p1], true)::text, '1');
  reset role;
  perform public._t_igual('quem marcou', public._t_estado(v_p1), 'marcada por ' || (select nome from public.pessoas where id = v_com));
  v_antes := public._t_quando(v_p1);
  perform public._t_igual('a marcação é de agora', (v_antes > now() - interval '1 minute' and v_antes <= now())::text, 'true');
  -- Passa o relógio da marcação para trás para provar que repetir não a renova.
  update public.parte_aprovacoes_pagamento set aprovada_em = now() - interval '1 hour' where parte_id = v_p1;
  v_antes := public._t_quando(v_p1);
  perform public._t_como('coordenacao');
  perform public._t_igual('marcar de novo não muda nada', public.marcar_aprovacao_pagamento(array[v_p1], true)::text, '0');
  reset role;
  perform public._t_igual('a data da marcação ficou', (public._t_quando(v_p1) = v_antes)::text, 'true');
  perform public._t_igual('quem marcou não mudou', public._t_estado(v_p1), 'marcada por ' || (select nome from public.pessoas where id = v_com));

  -- 5. Tudo ou nada --------------------------------------------------------------------------------------------------------
  update public.parte_aprovacoes_pagamento set aprovada_em = null, aprovada_por = null where parte_id = v_p1;
  perform public._t_como('coordenacao');
  perform public._t_erra(public._t_marca(array[v_p1, v_p3], true), 'o tradutor ainda não concluiu esta parte');
  reset role;
  perform public._t_igual('nada mudou na lista recusada', public._t_estado(v_p1), 'desmarcada');

  -- 6. Quem lê a tabela ---------------------------------------------------------------------------------------------------------
  perform public._t_como('coordenacao');
  perform public._t_igual('a coordenação marca', public.marcar_aprovacao_pagamento(array[v_p1], true)::text, '1');
  perform public._t_igual('coordenação lê', public._t_conta(format('select 1 from public.parte_aprovacoes_pagamento where parte_id = %L', v_p1)), '1');
  reset role;
  perform public._t_como('comercial');
  perform public._t_igual('comercial lê', public._t_conta(format('select 1 from public.parte_aprovacoes_pagamento where parte_id = %L', v_p1)), '1');
  reset role;
  perform public._t_como('financeiro');
  perform public._t_igual('financeiro lê', public._t_conta(format('select 1 from public.parte_aprovacoes_pagamento where parte_id = %L', v_p1)), '1');
  reset role;
  foreach v_f in array array['executor', 'inativo'] loop
    perform public._t_como(v_f);
    perform public._t_igual(v_f || ' não lê', public._t_conta('select 1 from public.parte_aprovacoes_pagamento'), '0');
    reset role;
  end loop;
  perform public._t_anonimo();
  perform public._t_erra('select 1 from public.parte_aprovacoes_pagamento', 'permission denied');
  reset role;
  -- Ninguém grava direto, nem a coordenação.
  perform public._t_como('coordenacao');
  perform public._t_erra(format('insert into public.parte_aprovacoes_pagamento (parte_id, aprovada_em, aprovada_por) values (%L, now(), %L)', v_p2, v_coord),
    'permission denied');
  perform public._t_erra(format('update public.parte_aprovacoes_pagamento set aprovada_em = null, aprovada_por = null where parte_id = %L', v_p1),
    'permission denied');
  perform public._t_erra(format('delete from public.parte_aprovacoes_pagamento where parte_id = %L', v_p1), 'permission denied');
  reset role;
  -- A linha é de uma parte só e marcada tem sempre data e pessoa (ou nenhuma das duas).
  perform public._t_erra(format('insert into public.parte_aprovacoes_pagamento (parte_id, aprovada_em) values (%L, now())', v_p2),
    'parte_aprovacoes_pagamento_par');
  perform public._t_erra(format('insert into public.parte_aprovacoes_pagamento (parte_id, aprovada_por) values (%L, %L)', v_p2, v_coord),
    'parte_aprovacoes_pagamento_par');

  -- 7. Pagamento já feito: não mexe na aprovação; depois de estornar, desfaz ------------------------------------------------
  perform public._t_como('financeiro');
  v_r := public.registrar_pagamento_fornecedor(v_a, (now() at time zone 'America/Sao_Paulo')::date,
    jsonb_build_array(jsonb_build_object('parte_id', v_p1, 'valor', 150)));
  reset role;
  v_pag := (v_r ->> 'pagamento_id')::uuid;
  perform public._t_como('coordenacao');
  perform public._t_erra(public._t_marca(array[v_p1], false), 'o pagamento já foi feito. Estorne o pagamento antes de mudar a aprovação.');
  perform public._t_erra(public._t_marca(array[v_p1], true), 'o pagamento já foi feito');
  reset role;
  perform public._t_igual('aprovação segue marcada com o pagamento feito', public._t_estado(v_p1),
    'marcada por ' || (select nome from public.pessoas where id = v_coord));
  perform public._t_como('financeiro');
  perform public.estornar_pagamento_fornecedor(v_pag, 'teste');
  reset role;
  perform public._t_como('comercial');
  perform public._t_igual('depois do estorno desfaz', public.marcar_aprovacao_pagamento(array[v_p1], false)::text, '1');
  perform public._t_igual('desfazer de novo não muda nada', public.marcar_aprovacao_pagamento(array[v_p1], false)::text, '0');
  reset role;
  perform public._t_igual('desmarcada: sem data e sem pessoa', public._t_estado(v_p1), 'desmarcada');
  perform public._t_igual('a linha não se apaga',
    (select count(*)::text from public.parte_aprovacoes_pagamento where parte_id = v_p1), '1');
  perform public._t_como('coordenacao');
  perform public._t_igual('desfazer parte que nunca foi marcada não muda nada', public.marcar_aprovacao_pagamento(array[v_p2], false)::text, '0');
  reset role;

  -- 8. Conclusão desfeita e refeita depois: a marcação antiga não vale e pode ser refeita ---------------------------------------
  perform public._t_como('coordenacao');
  perform public.marcar_aprovacao_pagamento(array[v_p1], true);
  reset role;
  update public.parte_aprovacoes_pagamento set aprovada_em = now() - interval '1 day' where parte_id = v_p1;
  v_antes := public._t_quando(v_p1);
  update public.job_etapa_partes set concluida_em = now() - interval '1 hour' where id = v_p1;
  perform public._t_como('comercial');
  perform public._t_igual('marcação anterior à conclusão é refeita', public.marcar_aprovacao_pagamento(array[v_p1], true)::text, '1');
  reset role;
  perform public._t_igual('a data nova é depois da conclusão', (public._t_quando(v_p1) > v_antes)::text, 'true');
  perform public._t_igual('quem refez', public._t_estado(v_p1), 'marcada por ' || (select nome from public.pessoas where id = v_com));

  -- 9. Auditoria: quem marcou e quem desmarcou ----------------------------------------------------------------------------------
  perform public._t_igual('marcação auditada com a pessoa',
    (select (count(*) > 0)::text from public.auditoria
     where tabela = 'parte_aprovacoes_pagamento' and registro_id = v_p1::text and por = v_com
       and contexto = 'aprovação do cliente: marcada'), 'true');
  perform public._t_igual('desmarcação auditada com a pessoa',
    (select (count(*) > 0)::text from public.auditoria
     where tabela = 'parte_aprovacoes_pagamento' and registro_id = v_p1::text and por = v_com
       and contexto = 'aprovação do cliente: desfeita'), 'true');

  set constraints all immediate;
end $teste$;

select 'tudo certo' as resultado;

rollback;
