-- Teste de comportamento do banco das contas a pagar a fornecedores (T-89, parte B) contra o banco descartável do CI (npm run teste:banco).
-- Tudo roda numa transação que termina em ROLLBACK: nada fica gravado.
--
--   npx supabase db query -f scripts/testes-banco/pagamentos-fornecedores.sql
--
-- Usa as pessoas de teste `rls:*` (npm run rls:preparar). Cria como dono do banco um cliente, dois fornecedores
-- externos, uma regra de cobrança e jobs (partes concluídas ou não, apostilamento, intérpretes) e confere: privilégios,
-- quem registra e estorna, cada recusa de registrar_pagamento_fornecedor (entrada, fornecedor, origem, valor informado à
-- mão, regra, cotação), tudo-ou-nada, pagamento de partes de dois jobs de uma vez, valor congelado, custo já
-- pago, estorno (motivo, duplo, custos soltos), novo pagamento do mesmo custo, valor informado para o fornecedor anterior,
-- fornecedor da origem ao ligar ao pagamento (custos_valida) e auditoria. Se algo estiver errado, o script para com
-- "FALHOU: ..."; se tudo passar, devolve "tudo certo".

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
-- Foto do custo de uma origem, lida como dono do banco: "manual calculado final moeda fornecedor regra pago".
create function public._t_custo(p_col text, p_id uuid) returns text
language plpgsql security definer set search_path = public as $$
declare v text;
begin
  execute format($f$
    select concat_ws(' ', coalesce(c.valor_manual::text, '-'), coalesce(c.valor_calculado::text, '-'), c.valor_final,
                     c.moeda, p.nome, coalesce(r.valor::text, '-'), (c.pagamento_id is not null)::text)
    from public.custos c join public.pessoas p on p.id = c.fornecedor_id
    left join public.regras_cobranca r on r.id = c.regra_id
    where c.%I = %L$f$, p_col, p_id) into v;
  return coalesce(v, 'sem custo');
end $$;
-- Pagamentos do fornecedor: "em vigor/total soma-em-vigor".
create function public._t_pag(p_forn uuid) returns text language sql security definer set search_path = public as $$
  select count(*) filter (where estornado_em is null)::text || '/' || count(*)::text || ' '
    || coalesce(sum(valor) filter (where estornado_em is null), 0)::text
  from public.pagamentos_fornecedores where fornecedor_id = p_forn
$$;
-- Um custo da lista (a origem, o valor e, se houver, a regra) e o comando de registrar.
create function public._t_it(p_tipo text, p_id uuid, p_valor jsonb, p_regra uuid default null) returns jsonb language sql as $$
  select jsonb_strip_nulls(jsonb_build_object(p_tipo, p_id, 'valor', p_valor, 'regra_id', p_regra))
$$;
create function public._t_reg(p_forn uuid, p_itens jsonb, p_data text default '(now() at time zone ''America/Sao_Paulo'')::date') returns text language sql as $$
  select format('select public.registrar_pagamento_fornecedor(%L, %s, %L::jsonb)', p_forn, p_data, p_itens::text)
$$;
-- A versão da parte que a tela leria agora (T-198: obrigatória na parte ainda aberta).
create function public._t_ver(p_parte uuid) returns jsonb language sql security definer set search_path = public as $$
  select jsonb_build_object('versao', public.parte_versao_do_pagamento(p_parte))
$$;
grant execute on function public._t_uid(text), public._t_como(text), public._t_erra(text, text), public._t_ver(uuid),
  public._t_igual(text, text, text), public._t_custo(text, uuid), public._t_pag(uuid),
  public._t_it(text, uuid, jsonb, uuid), public._t_reg(uuid, jsonb, text) to public;

-- Job num orçamento novo, em reais, com um item e:
--   d1 TRD cotada (fornecedor A, R$ 150) com a parte p1 (executor A, concluída);
--   d5 sem cotação, REV, parte p2 (executor A, concluída; custo por regra);
--   d6 sem cotação, TRD, parte p3 (executor B, concluída);
--   d7 sem cotação, TRD, parte p4 (executor A, ainda aberta);
--   d2 apostilamento sem etapa (A, R$ 80); d3 interpretação com pr1 (A, R$ 100) e pr2 (ninguém escolhido);
--   d4 sem etapa (A, 50).
-- O job nasce sem "realizado" (pronto_em nulo). Devolve os ids.
create function public._t_job(p_numero integer, p_cli uuid, p_consultor uuid, p_a uuid, p_b uuid)
returns jsonb language plpgsql as $$
declare
  v_orc uuid := gen_random_uuid(); v_op uuid := gen_random_uuid(); v_it uuid := gen_random_uuid();
  v_job uuid := gen_random_uuid();
  v_d1 uuid := gen_random_uuid(); v_d2 uuid := gen_random_uuid(); v_d3 uuid := gen_random_uuid();
  v_d4 uuid := gen_random_uuid(); v_d5 uuid := gen_random_uuid(); v_d6 uuid := gen_random_uuid();
  v_d7 uuid := gen_random_uuid();
  v_pr1 uuid := gen_random_uuid(); v_pr2 uuid := gen_random_uuid();
  v_e uuid; v_p1 uuid := gen_random_uuid(); v_p2 uuid := gen_random_uuid(); v_p3 uuid := gen_random_uuid();
  v_p4 uuid := gen_random_uuid();
begin
  insert into public.orcamentos (id, numero_legado, cliente_id, moeda, consultor_id)
    values (v_orc, 'T89-' || v_orc, p_cli, 'BRL', p_consultor);
  insert into public.orcamento_opcoes (id, orcamento_id, moeda, numero) values (v_op, v_orc, 'BRL', 1);
  insert into public.orcamento_itens (id, opcao_id, moeda, ordem, servico) values (v_it, v_op, 'BRL', 0, 'simples');
  insert into public.orcamento_item_destinos (id, item_id, moeda, ordem, preco_unitario, fornecedor_id, fornecedor_valor,
    fornecedor_moeda) values (v_d1, v_it, 'BRL', 0, 0.1, p_a, 150, 'BRL');
  insert into public.orcamento_item_destinos (id, item_id, moeda, ordem, preco_unitario, fornecedor_id, fornecedor_valor,
    fornecedor_moeda) values (v_d2, v_it, 'BRL', 1, 0.1, p_a, 80, 'BRL');
  insert into public.orcamento_item_destinos (id, item_id, moeda, ordem, preco_unitario, fornecedor_id, fornecedor_valor,
    fornecedor_moeda) values (v_d3, v_it, 'BRL', 2, 0.1, p_a, 100, 'BRL');
  insert into public.orcamento_item_destinos (id, item_id, moeda, ordem, preco_unitario, fornecedor_id, fornecedor_valor,
    fornecedor_moeda) values (v_d4, v_it, 'BRL', 3, 0.1, p_a, 50, 'BRL');
  insert into public.orcamento_item_destinos (id, item_id, moeda, ordem, preco_unitario)
    values (v_d5, v_it, 'BRL', 4, 0.1);
  insert into public.orcamento_item_destinos (id, item_id, moeda, ordem, preco_unitario)
    values (v_d6, v_it, 'BRL', 5, 0.1);
  insert into public.orcamento_item_destinos (id, item_id, moeda, ordem, preco_unitario)
    values (v_d7, v_it, 'BRL', 6, 0.1);
  insert into public.orcamento_destino_profissionais (id, destino_id, moeda, ordem, pessoa_id, valor)
    values (v_pr1, v_d3, 'BRL', 0, p_a, 100);
  insert into public.orcamento_destino_profissionais (id, destino_id, moeda, ordem, pessoa_id, valor)
    values (v_pr2, v_d3, 'BRL', 1, null, null);
  insert into public.jobs (id, orcamento_id, opcao_id, numero, orcamento_aprovado) values (
    v_job, v_orc, v_op, p_numero, jsonb_build_object('moeda', 'BRL', 'valor', '250.00'));

  v_e := gen_random_uuid();
  insert into public.job_etapas (id, job_id, item_id, destino_id, cadeia, ordem, etapa_cod)
    values (v_e, v_job, v_it, v_d1, 1, 1, 'TRD');
  insert into public.job_etapa_partes (id, etapa_id, numero, executor_id, concluida_em)
    values (v_p1, v_e, 1, p_a, now());
  v_e := gen_random_uuid();
  insert into public.job_etapas (id, job_id, item_id, destino_id, cadeia, ordem, etapa_cod)
    values (v_e, v_job, v_it, v_d5, 2, 2, 'REV');
  insert into public.job_etapa_partes (id, etapa_id, numero, executor_id, concluida_em)
    values (v_p2, v_e, 1, p_a, now());
  v_e := gen_random_uuid();
  insert into public.job_etapas (id, job_id, item_id, destino_id, cadeia, ordem, etapa_cod)
    values (v_e, v_job, v_it, v_d6, 3, 3, 'TRD');
  insert into public.job_etapa_partes (id, etapa_id, numero, executor_id, concluida_em)
    values (v_p3, v_e, 1, p_b, now());
  v_e := gen_random_uuid();
  insert into public.job_etapas (id, job_id, item_id, destino_id, cadeia, ordem, etapa_cod)
    values (v_e, v_job, v_it, v_d7, 4, 4, 'TRD');
  insert into public.job_etapa_partes (id, etapa_id, numero, executor_id)
    values (v_p4, v_e, 1, p_a);
  return jsonb_build_object('job', v_job, 'orc', v_orc, 'd1', v_d1, 'd2', v_d2, 'd3', v_d3, 'd4', v_d4,
    'pr1', v_pr1, 'pr2', v_pr2, 'p1', v_p1, 'p2', v_p2, 'p3', v_p3, 'p4', v_p4);
end $$;

do $teste$
declare
  v_coord uuid;  v_fin uuid;  v_exec uuid;
  v_cli uuid := gen_random_uuid();
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  v_a uuid;  v_b uuid;  v_regra uuid;  v_regra_b uuid;
  v_j jsonb;  v_job uuid;  v_p1 uuid;  v_p2 uuid;  v_p3 uuid;  v_p4 uuid;
  v_d1 uuid;  v_d2 uuid;  v_d3 uuid;  v_d4 uuid;  v_pr1 uuid;  v_pr2 uuid;
  v_j2 jsonb;  v_job2 uuid;  v_p1b uuid;
  v_jad jsonb;  v_jobad uuid;  v_pad uuid;
  v_r jsonb;  v_pag uuid;  v_pag2 uuid;
  v_lida timestamptz;
  v_txt text;
  v_f text;
  v_n integer := 998900;
begin
  select id into v_coord from public.pessoas where id_legado = 'rls:coordenacao';
  select id into v_fin from public.pessoas where id_legado = 'rls:financeiro';
  select id into v_exec from public.pessoas where id_legado = 'rls:executor';
  if v_coord is null or v_fin is null or v_exec is null then
    raise exception 'FALHOU: pessoas de teste rls:* ausentes (npm run rls:preparar)';
  end if;

  -- 0. Privilégios ---------------------------------------------------------------------------------------------------
  foreach v_f in array array['public.registrar_pagamento_fornecedor(uuid, date, jsonb)',
      'public.estornar_pagamento_fornecedor(uuid, text)'] loop
    perform public._t_igual('authenticated executa ' || v_f, has_function_privilege('authenticated', v_f, 'execute')::text, 'true');
    perform public._t_igual('anon não executa ' || v_f, has_function_privilege('anon', v_f, 'execute')::text, 'false');
    perform public._t_igual('service_role não executa ' || v_f, has_function_privilege('service_role', v_f, 'execute')::text, 'false');
  end loop;

  insert into public.clientes (id, nome, tipo) values (v_cli, 'T89 Cliente', 'pj');
  insert into public.pessoas (nome, tipo, funcao) values ('T89 Fornecedor A', 'EXT', 'Tradutor externo')
    returning id into v_a;
  insert into public.pessoas (nome, tipo, funcao) values ('T89 Fornecedor B', 'EXT', 'Tradutor externo')
    returning id into v_b;
  insert into public.externos (pessoa_id, categorias, forma_pagamento)
    values (v_a, array['simples']::public.categoria_externo[], 'pix');
  insert into public.regras_cobranca (pessoa_id, etapa_cod, unidade, valor, moeda)
    values (v_a, 'REV', 'lauda', 30, 'BRL') returning id into v_regra;
  insert into public.regras_cobranca (pessoa_id, etapa_cod, unidade, valor, moeda)
    values (v_b, 'REV', 'lauda', 25, 'BRL') returning id into v_regra_b;
  -- T-140: só reais; regra em outra moeda é recusada.
  perform public._t_erra(format('insert into public.regras_cobranca (pessoa_id, etapa_cod, unidade, valor, moeda) '
    'values (%L, ''TRD'', ''lauda'', 10, ''USD'')', v_a), 'regras_cobranca_somente_reais');

  v_j := public._t_job(v_n + 1, v_cli, v_coord, v_a, v_b);
  v_job := (v_j ->> 'job')::uuid;
  v_p1 := (v_j ->> 'p1')::uuid;  v_p2 := (v_j ->> 'p2')::uuid;  v_p3 := (v_j ->> 'p3')::uuid;  v_p4 := (v_j ->> 'p4')::uuid;
  v_d1 := (v_j ->> 'd1')::uuid;  v_d2 := (v_j ->> 'd2')::uuid;  v_d3 := (v_j ->> 'd3')::uuid;  v_d4 := (v_j ->> 'd4')::uuid;
  v_pr1 := (v_j ->> 'pr1')::uuid;  v_pr2 := (v_j ->> 'pr2')::uuid;

  -- 1. Perfis: só coordenação e financeiro, antes de qualquer leitura -----------------------------------------------------
  foreach v_txt in array array['comercial', 'executor', 'inativo'] loop
    perform public._t_como(v_txt);
    perform public._t_erra(public._t_reg(v_a, jsonb_build_array(public._t_it('parte_id', v_p1, to_jsonb(150)))),
      'Só a coordenação e o financeiro registram pagamentos.');
    perform public._t_erra(public._t_reg(v_a, jsonb_build_array(public._t_it('parte_id', v_p1, to_jsonb(150)))), '[42501]');
    perform public._t_erra(public._t_reg(null, '[]'), '[42501]');
    perform public._t_erra(format('select public.estornar_pagamento_fornecedor(%L, ''motivo'')', gen_random_uuid()), '[42501]');
    reset role;
  end loop;
  perform public._t_igual('nada gravado pelos perfis sem permissão', public._t_pag(v_a), '0/0 0');

  -- 2. Recusas da entrada ---------------------------------------------------------------------------------------------------
  perform public._t_como('coordenacao');
  perform public._t_erra(public._t_reg(null, '[]'), 'Escolha o fornecedor.');
  perform public._t_erra(public._t_reg(gen_random_uuid(), '[]'), 'Fornecedor não encontrado.');
  perform public._t_erra(public._t_reg(v_exec, '[]'), 'O pagamento é para fornecedor externo.');
  perform public._t_erra(format('select public.registrar_pagamento_fornecedor(%L, null, %L::jsonb)', v_a,
    jsonb_build_array(public._t_it('parte_id', v_p1, to_jsonb(150)))::text), 'Informe a data do pagamento.');
  perform public._t_erra(public._t_reg(v_a, jsonb_build_array(public._t_it('parte_id', v_p1, to_jsonb(150))),
    '(now() at time zone ''America/Sao_Paulo'')::date + 2'), 'não pode ser no futuro');
  perform public._t_erra(public._t_reg(v_a, '[]'), 'Escolha ao menos um serviço.');
  perform public._t_erra(public._t_reg(v_a, '{}'), 'Escolha ao menos um serviço.');
  perform public._t_erra(format('select public.registrar_pagamento_fornecedor(%L, (now() at time zone ''America/Sao_Paulo'')::date, null)', v_a),
    'Escolha ao menos um serviço.');
  perform public._t_erra(public._t_reg(v_a, '["x"]'), 'Serviço não encontrado.');
  perform public._t_erra(public._t_reg(v_a, '[{"valor": 10}]'), 'Informe uma só origem do custo.');
  perform public._t_erra(public._t_reg(v_a, jsonb_build_array(jsonb_build_object('parte_id', v_p1, 'destino_id', v_d2,
    'valor', 10))), 'Informe uma só origem do custo.');
  perform public._t_erra(public._t_reg(v_a, '[{"parte_id": "xyz", "valor": 10}]'), 'Serviço não encontrado.');
  perform public._t_erra(public._t_reg(v_a, jsonb_build_array(public._t_it('parte_id', v_p1, to_jsonb(150), null)
    || '{"regra_id": "xyz"}'::jsonb)), 'Serviço não encontrado.');
  perform public._t_erra(public._t_reg(v_a, jsonb_build_array(jsonb_build_object('parte_id', v_p1))), 'Informe o valor.');
  perform public._t_erra(public._t_reg(v_a, jsonb_build_array(public._t_it('parte_id', v_p1, to_jsonb('abc'::text)))),
    'Valor inválido.');
  perform public._t_erra(public._t_reg(v_a, jsonb_build_array(public._t_it('parte_id', v_p1, to_jsonb(0)))),
    'maior que zero');
  perform public._t_erra(public._t_reg(v_a, jsonb_build_array(public._t_it('parte_id', v_p1, to_jsonb(-5)))),
    'maior que zero');
  perform public._t_erra(public._t_reg(v_a, jsonb_build_array(public._t_it('parte_id', v_p1, to_jsonb(150.123)))),
    'duas casas decimais');
  perform public._t_erra(public._t_reg(v_a, jsonb_build_array(public._t_it('parte_id', v_p1, to_jsonb(1000000000000)))),
    'grande demais');
  perform public._t_erra(public._t_reg(v_a, jsonb_build_array(public._t_it('parte_id', v_p1, to_jsonb(150)),
    public._t_it('parte_id', v_p1, to_jsonb(150)))), 'Serviço repetido na lista.');
  perform public._t_erra(public._t_reg(v_a, jsonb_build_array(public._t_it('parte_id', v_p1, to_jsonb(150))
    || '{"vencimento": "31/12/2026"}'::jsonb)), 'Vencimento inválido.');
  perform public._t_erra(public._t_reg(v_a, jsonb_build_array(public._t_it('parte_id', v_p1, to_jsonb(150))
    || '{"vencimento": "2026-02-31"}'::jsonb)), 'Vencimento inválido.');
  perform public._t_erra(public._t_reg(v_a, jsonb_build_array(public._t_it('parte_id', gen_random_uuid(), to_jsonb(10)))),
    'Parte não encontrada.');
  perform public._t_erra(public._t_reg(v_a, jsonb_build_array(public._t_it('destino_id', gen_random_uuid(), to_jsonb(10)))),
    'Serviço não encontrado.');
  perform public._t_erra(public._t_reg(v_a, jsonb_build_array(public._t_it('profissional_id', gen_random_uuid(), to_jsonb(10)))),
    'Intérprete não encontrado.');
  reset role;
  perform public._t_igual('recusas da entrada não gravam', public._t_pag(v_a), '0/0 0');

  -- 3. Recusas da conferência -------------------------------------------------------------------------------------------------
  perform public._t_como('coordenacao');
  perform public._t_erra(public._t_reg(v_a, jsonb_build_array(public._t_it('parte_id', v_p4, to_jsonb(150)))),
    'ainda não foi concluída');
  perform public._t_erra(public._t_reg(v_a, jsonb_build_array(public._t_it('parte_id', v_p3, to_jsonb(90), v_regra))),
    'não é mais deste fornecedor');
  perform public._t_erra(public._t_reg(v_b, jsonb_build_array(public._t_it('parte_id', v_p3, to_jsonb(90), v_regra))),
    'não é do fornecedor da parte');
  perform public._t_erra(public._t_reg(v_b, jsonb_build_array(public._t_it('parte_id', v_p3, to_jsonb(90)))),
    'Sem regra nem cotação deste fornecedor com esse valor');
  perform public._t_erra(public._t_reg(v_a, jsonb_build_array(public._t_it('parte_id', v_p1, to_jsonb(151)))),
    'Sem regra nem cotação deste fornecedor com esse valor');
  perform public._t_erra(public._t_reg(v_a, jsonb_build_array(public._t_it('parte_id', v_p2, to_jsonb(90), gen_random_uuid()))),
    'não é do fornecedor da parte');
  -- Serviço sem etapa e intérprete só depois de "realizado".
  perform public._t_erra(public._t_reg(v_a, jsonb_build_array(public._t_it('destino_id', v_d2, to_jsonb(80)))),
    'só se paga depois de marcado como realizado');
  perform public._t_erra(public._t_reg(v_a, jsonb_build_array(public._t_it('profissional_id', v_pr1, to_jsonb(100)))),
    'só se paga depois de marcado como realizado');
  reset role;
  update public.jobs set pronto_em = now() where id = v_job;
  perform public._t_como('coordenacao');
  perform public._t_erra(public._t_reg(v_a, jsonb_build_array(public._t_it('destino_id', v_d1, to_jsonb(150)))),
    'Este serviço tem etapas: o custo é de cada parte.');
  perform public._t_erra(public._t_reg(v_a, jsonb_build_array(public._t_it('destino_id', v_d3, to_jsonb(100)))),
    'Este serviço tem intérpretes: o custo é de cada um.');
  perform public._t_erra(public._t_reg(v_a, jsonb_build_array(public._t_it('profissional_id', v_pr2, to_jsonb(100)))),
    'Este intérprete ainda não foi escolhido.');
  perform public._t_erra(public._t_reg(v_a, jsonb_build_array(public._t_it('destino_id', v_d2, to_jsonb(81)))),
    'Sem valor no orçamento');
  perform public._t_erra(public._t_reg(v_a, jsonb_build_array(public._t_it('profissional_id', v_pr1, to_jsonb(101)))),
    'Sem valor no orçamento');
  perform public._t_erra(public._t_reg(v_a, jsonb_build_array(public._t_it('destino_id', v_d2, to_jsonb(80), v_regra))),
    'vem do orçamento');
  reset role;
  -- Parte de etapa removida.
  update public.job_etapas set removida_em = now()
  where job_id = v_job and id = (select etapa_id from public.job_etapa_partes where id = v_p1);
  perform public._t_como('coordenacao');
  perform public._t_erra(public._t_reg(v_a, jsonb_build_array(public._t_it('parte_id', v_p1, to_jsonb(150)))),
    'Esta etapa foi removida do job.');
  reset role;
  update public.job_etapas set removida_em = null
  where job_id = v_job and id = (select etapa_id from public.job_etapa_partes where id = v_p1);
  perform public._t_igual('recusas da conferência não gravam', public._t_pag(v_a) || ' ' || public._t_pag(v_b),
    '0/0 0 0/0 0');
  perform public._t_igual('nem linhas de custo', (select count(*)::text from public.custos where job_id = v_job), '0');

  -- Tudo ou nada: uma boa e uma recusada.
  perform public._t_como('coordenacao');
  perform public._t_erra(public._t_reg(v_a, jsonb_build_array(public._t_it('parte_id', v_p1, to_jsonb(150)),
    public._t_it('parte_id', v_p2, to_jsonb(90), v_regra_b))), 'não é do fornecedor da parte');
  reset role;
  perform public._t_igual('tudo ou nada', public._t_pag(v_a), '0/0 0');
  perform public._t_igual('tudo ou nada: sem custo gravado', public._t_custo('parte_id', v_p1), 'sem custo');

  -- 4. Pagar duas partes (cotação e regra), em reais --------------------------------------------------------------------------
  perform public._t_como('coordenacao');
  v_r := public.registrar_pagamento_fornecedor(v_a, v_hoje, jsonb_build_array(
    public._t_it('parte_id', v_p1, to_jsonb(150)) || jsonb_build_object('vencimento', '2026-12-21'),
    public._t_it('parte_id', v_p2, to_jsonb(90), v_regra)));
  reset role;
  v_pag := (v_r ->> 'pagamento_id')::uuid;
  perform public._t_igual('devolve o total e a quantidade', (v_r ->> 'valor') || ' ' || (v_r ->> 'custos'), '240.00 2');
  perform public._t_igual('pagamento: valor, moeda, data, forma, sem cotação nem valor em reais',
    (select concat_ws(' ', valor, moeda, (data = v_hoje)::text, forma_pagamento, coalesce(cotacao::text, '-'),
       coalesce(valor_brl::text, '-'), (criado_por = v_coord)::text) from public.pagamentos_fornecedores where id = v_pag),
    '240.00 BRL true pix - - true');
  perform public._t_igual('custo da cotação, congelado', public._t_custo('parte_id', v_p1),
    '- 150.00 150.00 BRL T89 Fornecedor A - true');
  perform public._t_igual('custo da regra, congelado', public._t_custo('parte_id', v_p2),
    '- 90.00 90.00 BRL T89 Fornecedor A 30.0000 true');
  perform public._t_igual('vencimento gravado', (select vencimento::text from public.custos where parte_id = v_p1), '2026-12-21');
  perform public._t_igual('os dois ligados ao pagamento',
    (select count(*)::text from public.custos where pagamento_id = v_pag), '2');
  perform public._t_igual('um pagamento em vigor', public._t_pag(v_a), '1/1 240.00');

  -- 5. Custo já pago -----------------------------------------------------------------------------------------------------------
  perform public._t_como('coordenacao');
  perform public._t_erra(public._t_reg(v_a, jsonb_build_array(public._t_it('parte_id', v_p1, to_jsonb(150)))),
    'Este serviço já foi pago.');
  perform public._t_erra(format('select public.informar_custo(p_parte_id => %L, p_valor => 1, p_moeda => ''BRL'')', v_p1),
    'Custo já pago não se altera.');
  reset role;
  perform public._t_erra(format('update public.job_etapa_partes set executor_id = %L where id = %L', v_b, v_p1),
    'Esta parte já foi paga ao fornecedor.');
  perform public._t_igual('o pagamento do custo pago continua único', public._t_pag(v_a), '1/1 240.00');

  -- 6. Estorno: perfis, motivo, inexistente -------------------------------------------------------------------------------------
  foreach v_txt in array array['comercial', 'executor', 'inativo'] loop
    perform public._t_como(v_txt);
    perform public._t_erra(format('select public.estornar_pagamento_fornecedor(%L, ''erro de lançamento'')', v_pag), '[42501]');
    reset role;
  end loop;
  perform public._t_como('financeiro');
  perform public._t_erra(format('select public.estornar_pagamento_fornecedor(%L, null)', v_pag), 'Informe o motivo do estorno.');
  perform public._t_erra(format('select public.estornar_pagamento_fornecedor(%L, ''   '')', v_pag), 'Informe o motivo do estorno.');
  perform public._t_erra(format('select public.estornar_pagamento_fornecedor(%L, ''erro'')', gen_random_uuid()),
    'Pagamento não encontrado.');
  reset role;
  perform public._t_igual('estorno recusado não estorna', public._t_pag(v_a), '1/1 240.00');

  -- Estorno pelo financeiro: devolve os custos soltos; eles continuam apontando para o pagamento estornado.
  perform public._t_como('financeiro');
  v_r := public.estornar_pagamento_fornecedor(v_pag, '  pago ao fornecedor errado  ');
  reset role;
  perform public._t_igual('estorno devolve os dois custos', jsonb_array_length(v_r -> 'custos')::text, '2');
  perform public._t_igual('o estorno guarda quem, quando e por quê',
    (select concat_ws('|', (estornado_em is not null)::text, (estornado_por = v_fin)::text, motivo_estorno)
     from public.pagamentos_fornecedores where id = v_pag), 'true|true|pago ao fornecedor errado');
  perform public._t_igual('nenhum pagamento em vigor', public._t_pag(v_a), '0/1 0');
  perform public._t_igual('o custo guarda o vínculo com o pagamento estornado', public._t_custo('parte_id', v_p1),
    '- 150.00 150.00 BRL T89 Fornecedor A - true');
  perform public._t_como('coordenacao');
  perform public._t_erra(format('select public.estornar_pagamento_fornecedor(%L, ''de novo'')', v_pag), 'já foi estornado');
  reset role;

  -- 7. Pagar de novo o mesmo custo depois do estorno (a regra mudou: o valor novo é o gravado) --------------------------------
  perform public._t_como('financeiro');
  v_r := public.registrar_pagamento_fornecedor(v_a, v_hoje, jsonb_build_array(
    public._t_it('parte_id', v_p1, to_jsonb(150)), public._t_it('parte_id', v_p2, to_jsonb(95), v_regra)));
  reset role;
  v_pag2 := (v_r ->> 'pagamento_id')::uuid;
  perform public._t_igual('novo pagamento', public._t_pag(v_a), '1/2 245.00');
  perform public._t_igual('o custo passou ao pagamento novo', (select (pagamento_id = v_pag2)::text from public.custos where parte_id = v_p2), 'true');
  perform public._t_igual('valor novo congelado', public._t_custo('parte_id', v_p2), '- 95.00 95.00 BRL T89 Fornecedor A 30.0000 true');
  perform public._t_igual('um custo por origem', (select count(*)::text from public.custos where job_id = v_job), '2');
  perform public._t_igual('ninguém aponta para o estornado',
    (select count(*)::text from public.custos where pagamento_id = v_pag), '0');

  -- Troca de executor depois do estorno: a linha sai (exceção G da T-85) e o vínculo fica só na auditoria.
  perform public._t_como('coordenacao');
  perform public.estornar_pagamento_fornecedor(v_pag2, 'outro erro');
  reset role;
  alter table public.job_etapa_partes disable trigger job_etapa_partes_executor_travado;
  update public.job_etapa_partes set executor_id = v_b where id = v_p2;
  alter table public.job_etapa_partes enable trigger job_etapa_partes_executor_travado;
  perform public._t_igual('troca de executor tira a linha do pagamento estornado', public._t_custo('parte_id', v_p2), 'sem custo');
  perform public._t_igual('o vínculo ficou na auditoria',
    (select count(*)::text from public.auditoria where tabela = 'custos' and acao = 'delete'
       and antes ->> 'parte_id' = v_p2::text and antes ->> 'pagamento_id' = v_pag2::text), '1');
  alter table public.job_etapa_partes disable trigger job_etapa_partes_executor_travado;
  update public.job_etapa_partes set executor_id = v_a where id = v_p2;
  alter table public.job_etapa_partes enable trigger job_etapa_partes_executor_travado;

  -- 8. Valor informado à mão (apostilamento): vale o informado, e só ele ----------------------------------------------------------
  perform public._t_como('coordenacao');
  perform public.informar_custo(p_destino_id => v_d2, p_valor => 70, p_moeda => 'BRL');
  perform public._t_erra(public._t_reg(v_a, jsonb_build_array(public._t_it('destino_id', v_d2, to_jsonb(80)))),
    'foi alterado por outra pessoa');
  v_r := public.registrar_pagamento_fornecedor(v_a, v_hoje, jsonb_build_array(
    public._t_it('destino_id', v_d2, to_jsonb(70)), public._t_it('profissional_id', v_pr1, to_jsonb(100))));
  reset role;
  perform public._t_igual('informado à mão e pago', public._t_custo('destino_id', v_d2), '70.00 - 70.00 BRL T89 Fornecedor A - true');
  perform public._t_igual('intérprete pelo valor do orçamento', public._t_custo('profissional_id', v_pr1),
    '- 100.00 100.00 BRL T89 Fornecedor A - true');
  perform public._t_igual('total do pagamento', v_r ->> 'valor', '170.00');
  v_pag := (v_r ->> 'pagamento_id')::uuid;
  perform public._t_como('coordenacao');
  perform public.estornar_pagamento_fornecedor(v_pag, 'conferir');
  reset role;

  -- 9. Valor informado para o fornecedor anterior não vale para o atual (revisão da T-85) ----------------------------------------
  perform public._t_como('coordenacao');
  perform public.informar_custo(p_profissional_id => v_pr1, p_valor => 55, p_moeda => 'BRL');
  reset role;
  perform public._t_igual('informado para o fornecedor A', public._t_custo('profissional_id', v_pr1),
    '55.00 100.00 55.00 BRL T89 Fornecedor A - false');
  -- O orçamento troca o intérprete para B: a linha continua no nome de A.
  update public.orcamento_destino_profissionais set pessoa_id = v_b where id = v_pr1;
  perform public._t_igual('a linha continua no nome do anterior', public._t_custo('profissional_id', v_pr1),
    '55.00 100.00 55.00 BRL T89 Fornecedor A - false');
  -- Ligar o custo ao pagamento de A por qualquer caminho: recusado (T-85, Revisão, item 3).
  insert into public.pagamentos_fornecedores (fornecedor_id, valor, moeda, data) values (v_a, 55, 'BRL', v_hoje)
    returning id into v_pag;
  perform public._t_erra(format('update public.custos set pagamento_id = %L where profissional_id = %L', v_pag, v_pr1),
    'O fornecedor do custo precisa ser o executor da parte');
  update public.pagamentos_fornecedores set estornado_em = now(), estornado_por = v_coord, motivo_estorno = 'teste' where id = v_pag;
  perform public._t_como('coordenacao');
  perform public._t_erra(public._t_reg(v_a, jsonb_build_array(public._t_it('profissional_id', v_pr1, to_jsonb(55)))),
    'não é mais deste fornecedor');
  v_r := public.registrar_pagamento_fornecedor(v_b, v_hoje, jsonb_build_array(public._t_it('profissional_id', v_pr1, to_jsonb(100))));
  reset role;
  perform public._t_igual('pago ao fornecedor atual, sem o valor do anterior', public._t_custo('profissional_id', v_pr1),
    '- 100.00 100.00 BRL T89 Fornecedor B - true');
  perform public._t_igual('o pagamento é do fornecedor B',
    (select fornecedor_id = v_b from public.pagamentos_fornecedores where id = (v_r ->> 'pagamento_id')::uuid)::text, 'true');
  perform public._t_igual('B sem forma de pagamento no cadastro',
    (select coalesce(forma_pagamento, '-') from public.pagamentos_fornecedores where id = (v_r ->> 'pagamento_id')::uuid), '-');

  -- 10. Partes de dois jobs num só pagamento -------------------------------------------------------------------------------------
  v_j2 := public._t_job(v_n + 2, v_cli, v_coord, v_a, v_b);
  v_job2 := (v_j2 ->> 'job')::uuid;  v_p1b := (v_j2 ->> 'p1')::uuid;
  perform public._t_como('financeiro');
  v_r := public.registrar_pagamento_fornecedor(v_a, v_hoje, jsonb_build_array(
    public._t_it('parte_id', v_p1b, to_jsonb(150)), public._t_it('parte_id', v_p1, to_jsonb(150))));
  reset role;
  perform public._t_igual('um pagamento, dois jobs', v_r ->> 'valor', '300.00');
  perform public._t_igual('as duas partes quitadas',
    (select count(distinct job_id)::text from public.custos where pagamento_id = (v_r ->> 'pagamento_id')::uuid), '2');

  -- 11. Auditoria ------------------------------------------------------------------------------------------------------------------
  perform public._t_igual('pagamento auditado',
    (select (count(*) > 0)::text from public.auditoria where contexto like 'pagamento a fornecedor: % serviço(s)'), 'true');
  perform public._t_igual('estorno auditado',
    (select (count(*) > 0)::text from public.auditoria where contexto = 'pagamento a fornecedor: estornado'), 'true');

  -- 12. Pagamento adiantado, antes de o serviço terminar (T-198) ----------------------------------------------------------------
  -- p4 é a TRD do executor A ainda aberta, sem regra nem cotação: o valor é informado à mão.
  v_jad := public._t_job(v_n + 3, v_cli, v_coord, v_a, v_b);
  v_jobad := (v_jad ->> 'job')::uuid;  v_pad := (v_jad ->> 'p4')::uuid;
  v_f := 'public.custo_da_parte_pago_depois_de_concluir(uuid, timestamptz)';
  perform public._t_igual('interna: authenticated não executa', has_function_privilege('authenticated', v_f, 'execute')::text, 'false');
  perform public._t_igual('interna: anon não executa', has_function_privilege('anon', v_f, 'execute')::text, 'false');
  perform public._t_igual('interna: service_role não executa', has_function_privilege('service_role', v_f, 'execute')::text, 'false');

  perform public._t_como('coordenacao');
  perform public.informar_custo(p_parte_id => v_pad, p_valor => 90, p_moeda => 'BRL');
  -- Fornecedor A ainda recebe em 30 dias: parte não concluída não se paga.
  perform public._t_erra(public._t_reg(v_a, jsonb_build_array(public._t_it('parte_id', v_pad, to_jsonb(90)))),
    'ainda não foi concluída');
  reset role;
  update public.externos set pagamento_modo = 'antecipado', pagamento_dias = null where pessoa_id = v_a;

  -- Adiantado, mas o job está cancelado (parte não começada) ou liberado: continua recusado.
  update public.jobs set cancelado_em = now(), motivo_cancelamento = 'teste' where id = v_jobad;
  perform public._t_como('financeiro');
  perform public._t_erra(public._t_reg(v_a, jsonb_build_array(public._t_it('parte_id', v_pad, to_jsonb(90)))),
    'ainda não foi concluída');
  reset role;
  update public.jobs set cancelado_em = null, motivo_cancelamento = null where id = v_jobad;
  update public.jobs set liberado_em = now() where id = v_jobad;
  perform public._t_como('financeiro');
  perform public._t_erra(public._t_reg(v_a, jsonb_build_array(public._t_it('parte_id', v_pad, to_jsonb(90)))),
    'ainda não foi concluída');
  reset role;
  update public.jobs set liberado_em = null where id = v_jobad;

  perform public._t_como('financeiro');
  -- A tela publicada antes do adiantamento parcial não manda a versão: na parte aberta, recusa.
  perform public._t_erra(public._t_reg(v_a, jsonb_build_array(public._t_it('parte_id', v_pad, to_jsonb(90)))),
    'Esta tela está desatualizada.');
  v_r := public.registrar_pagamento_fornecedor(v_a, v_hoje,
    jsonb_build_array(public._t_it('parte_id', v_pad, to_jsonb(90)) || public._t_ver(v_pad)));
  v_pag := (v_r ->> 'pagamento_id')::uuid;
  perform public._t_erra(public._t_reg(v_a, jsonb_build_array(public._t_it('parte_id', v_pad, to_jsonb(90)))), 'já foi pago');
  perform public._t_erra(format('select public.informar_custo(p_parte_id => %L, p_valor => 95, p_moeda => ''BRL'')', v_pad),
    'Custo já pago não se altera.');
  reset role;
  perform public._t_igual('adiantado pago e congelado', public._t_custo('parte_id', v_pad),
    '90.00 - 90.00 BRL T89 Fornecedor A - true');
  perform public._t_igual('a parte continua aberta', (select (concluida_em is null)::text from public.job_etapa_partes where id = v_pad), 'true');

  -- Reabrir a parte: o pagamento feito antes de concluir não impede; o registrado depois (ou no mesmo instante), sim.
  -- (Dentro da transação now() não anda: a data da conclusão é que se move.)
  update public.job_etapa_partes set concluida_em = now() + interval '1 hour', concluida_por = v_coord where id = v_pad;
  update public.job_etapa_partes set concluida_em = null, concluida_por = null where id = v_pad;
  perform public._t_igual('reaberta, e o pagamento adiantado continua', public._t_custo('parte_id', v_pad),
    '90.00 - 90.00 BRL T89 Fornecedor A - true');
  update public.job_etapa_partes set concluida_em = now() - interval '1 hour', concluida_por = v_coord where id = v_pad;
  perform public._t_erra(format('update public.job_etapa_partes set concluida_em = null where id = %L', v_pad),
    'Esta parte já foi paga ao fornecedor.');
  update public.job_etapa_partes set concluida_em = now() where id = v_pad;
  perform public._t_erra(format('update public.job_etapa_partes set concluida_em = null where id = %L', v_pad),
    'Esta parte já foi paga ao fornecedor.');
  -- Estornado: nada mais impede, e a parte (de novo aberta) pode ser paga adiantado outra vez.
  perform public._t_como('coordenacao');
  perform public.estornar_pagamento_fornecedor(v_pag, 'conferir');
  reset role;
  update public.job_etapa_partes set concluida_em = null, concluida_por = null where id = v_pad;
  perform public._t_como('coordenacao');
  perform public.registrar_pagamento_fornecedor(v_a, v_hoje,
    jsonb_build_array(public._t_it('parte_id', v_pad, to_jsonb(90)) || public._t_ver(v_pad)));
  reset role;
  perform public._t_igual('pago de novo', public._t_custo('parte_id', v_pad), '90.00 - 90.00 BRL T89 Fornecedor A - true');

  -- Pago e ainda aberto: a etapa não muda de divisão (a parte nova seria paga de novo), nem ao salvar a alocação...
  select jsonb_build_object('parciais', '[]'::jsonb, 'etapas', jsonb_build_array(jsonb_build_object(
      'etapa_id', p.etapa_id,
      'lidas', jsonb_build_array(jsonb_build_object('id', p.id, 'atualizado_em', p.atualizado_em)),
      'partes', jsonb_build_array(
        jsonb_build_object('id', p.id, 'executor_id', v_a, 'prazo', null, 'prazo_hora', null, 'palavras', null,
          'arquivo_ids', '[]'::jsonb, 'parcial_id', null, 'parcial_chave', null),
        jsonb_build_object('id', null, 'executor_id', v_b, 'prazo', null, 'prazo_hora', null, 'palavras', null,
          'arquivo_ids', '[]'::jsonb, 'parcial_id', null, 'parcial_chave', null)))))::text
  into v_txt from public.job_etapa_partes p where p.id = v_pad;
  perform public._t_como('coordenacao');
  perform public._t_erra(format('select public.salvar_alocacao(%L, ''[]''::jsonb, ''[]''::jsonb, %L::jsonb)', v_jobad, v_txt),
    'Esta etapa tem parte já paga ao fornecedor.');
  -- ... nem ao começar por documento, que divide a etapa.
  perform public._t_erra(format('select public.iniciar_parte(%L, null, %L, ''[]''::jsonb)', v_pad, gen_random_uuid()),
    'Este serviço já foi pago ao fornecedor');
  reset role;
  perform public._t_igual('a etapa paga segue com uma parte só', (
    select count(*)::text from public.job_etapa_partes p
    where p.etapa_id = (select etapa_id from public.job_etapa_partes where id = v_pad)), '1');

  set constraints all immediate;
end $teste$;

select 'tudo certo' as resultado;

rollback;
