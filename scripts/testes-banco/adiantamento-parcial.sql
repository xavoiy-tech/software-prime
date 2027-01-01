-- Teste de comportamento do banco do adiantamento parcial a tradutor (T-198, PR 3) contra o banco descartável do CI
-- (npm run teste:banco). Tudo roda numa transação que termina em ROLLBACK: nada fica gravado.
--
--   npx supabase db query -f scripts/testes-banco/adiantamento-parcial.sql
--
-- Usa as pessoas de teste `rls:*` (npm run rls:preparar). Cria como dono do banco um cliente, dois tradutores externos (A
-- recebe adiantado), uma regra de cobrança e jobs, e confere: privilégios; quem registra; cada recusa; uma parte antes e o
-- resto depois (o custo continua um só e o pagamento é só do que falta); duas pessoas ao mesmo tempo; pagamento confirmado
-- em tela lida antes de o serviço ser dividido; o que o adiantamento trava (trocar o tradutor, dividir, tirar, desfazer a
-- aprovação) e o que não trava (concluir, desfazer a conclusão, cancelar); estorno nas duas ordens; valor que mudou;
-- linhas que não se alteram; auditoria. Se algo estiver errado, o script para com "FALHOU: ...".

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
    raise exception 'FALHOU: deveria dar erro: %', p_sql;
  elsif position(p_esperado in v) = 0 then
    raise exception 'FALHOU: erro diferente em: %  |  veio: %  |  esperava: %', p_sql, v, p_esperado;
  end if;
end $$;
create function public._t_igual(p_nome text, p_obtido text, p_esperado text) returns void language plpgsql as $$
begin
  if p_obtido is distinct from p_esperado then
    raise exception 'FALHOU: % | esperava % | veio %', p_nome, p_esperado, p_obtido;
  end if;
end $$;
-- Foto do serviço: "final adiantado quitado | adiantado em vigor | adiantamentos em vigor/total".
create function public._t_foto(p_parte uuid) returns text language sql security definer set search_path = public as $$
  select coalesce((select concat_ws(' ', c.valor_final, c.adiantado,
           case when exists (select 1 from public.pagamentos_fornecedores g where g.id = c.pagamento_id and g.estornado_em is null)
             then 'quitado' else 'aberto' end)
         from public.custos c where c.parte_id = p_parte), 'sem custo')
    || ' | ' || public.parte_adiantado_em_vigor(p_parte)
    || ' | ' || (select count(*) filter (where g.estornado_em is null) || '/' || count(*)
                 from public.custo_adiantamentos a join public.pagamentos_fornecedores g on g.id = a.pagamento_id
                 where a.parte_id = p_parte)
$$;
-- Pagamentos do fornecedor: "em vigor/total soma-em-vigor".
create function public._t_pag(p_forn uuid) returns text language sql security definer set search_path = public as $$
  select count(*) filter (where estornado_em is null)::text || '/' || count(*)::text || ' '
    || coalesce(sum(valor) filter (where estornado_em is null), 0)::text
  from public.pagamentos_fornecedores where fornecedor_id = p_forn
$$;
-- A versão da parte que a tela leria agora.
create function public._t_ver(p_parte uuid) returns text language sql security definer set search_path = public as $$
  select public.parte_versao_do_pagamento(p_parte)
$$;
-- Comandos de adiantar e de pagar o resto, como a tela os manda.
create function public._t_adi(p_parte uuid, p_valor numeric, p_ja numeric, p_versao text default null,
  p_data text default '(now() at time zone ''America/Sao_Paulo'')::date') returns text language sql as $$
  select format('select public.registrar_adiantamento_fornecedor(%L, %s, %L, %L, %L)', p_parte, p_data, p_valor, p_ja,
    coalesce(p_versao, public._t_ver(p_parte)))
$$;
create function public._t_reg(p_forn uuid, p_parte uuid, p_valor numeric, p_ja numeric, p_regra uuid default null,
  p_versao text default null) returns text language sql as $$
  select format('select public.registrar_pagamento_fornecedor(%L, (now() at time zone ''America/Sao_Paulo'')::date, %L::jsonb)',
    p_forn, jsonb_build_array(jsonb_strip_nulls(jsonb_build_object('parte_id', p_parte, 'valor', p_valor,
      'adiantado', p_ja, 'regra_id', p_regra, 'versao', coalesce(p_versao, public._t_ver(p_parte)))))::text)
$$;
create function public._t_faz(p_sql text) returns jsonb language plpgsql as $$
declare v jsonb;
begin
  execute p_sql into v;
  return v;
end $$;
grant execute on function public._t_uid(text), public._t_como(text), public._t_erra(text, text),
  public._t_igual(text, text, text), public._t_foto(uuid), public._t_pag(uuid), public._t_ver(uuid),
  public._t_adi(uuid, numeric, numeric, text, text), public._t_reg(uuid, uuid, numeric, numeric, uuid, text),
  public._t_faz(text) to public;

-- Job em reais com um item de 1.000 palavras e duas etapas no mesmo destino: TRD (parte p1, tradutor A, aberta) e REV (parte
-- p2, sem ninguém). Devolve os ids.
create function public._t_job(p_numero integer, p_cli uuid, p_consultor uuid, p_a uuid) returns jsonb language plpgsql as $$
declare
  v_orc uuid := gen_random_uuid(); v_op uuid := gen_random_uuid(); v_it uuid := gen_random_uuid();
  v_d uuid := gen_random_uuid(); v_job uuid := gen_random_uuid(); v_e1 uuid := gen_random_uuid();
  v_e2 uuid := gen_random_uuid(); v_p1 uuid := gen_random_uuid(); v_p2 uuid := gen_random_uuid();
begin
  insert into public.orcamentos (id, numero_legado, cliente_id, moeda, consultor_id)
    values (v_orc, 'T198-' || v_orc, p_cli, 'BRL', p_consultor);
  insert into public.orcamento_opcoes (id, orcamento_id, moeda, numero) values (v_op, v_orc, 'BRL', 1);
  insert into public.orcamento_itens (id, opcao_id, moeda, ordem, servico, palavras)
    values (v_it, v_op, 'BRL', 0, 'simples', 1000);
  insert into public.orcamento_item_destinos (id, item_id, moeda, ordem, preco_unitario) values (v_d, v_it, 'BRL', 0, 0.1);
  insert into public.jobs (id, orcamento_id, opcao_id, numero, orcamento_aprovado)
    values (v_job, v_orc, v_op, p_numero, jsonb_build_object('moeda', 'BRL', 'valor', '2500.00',
      'itens_aprovados', jsonb_build_array(v_it)));
  insert into public.job_etapas (id, job_id, item_id, destino_id, cadeia, ordem, etapa_cod)
    values (v_e1, v_job, v_it, v_d, 1, 1, 'TRD'), (v_e2, v_job, v_it, v_d, 1, 2, 'REV');
  insert into public.job_etapa_partes (id, etapa_id, numero, executor_id) values (v_p1, v_e1, 1, p_a), (v_p2, v_e2, 1, null);
  return jsonb_build_object('job', v_job, 'e1', v_e1, 'p1', v_p1, 'p2', v_p2, 'item', v_it);
end $$;

do $teste$
declare
  v_coord uuid;  v_fin uuid;  v_cli uuid := gen_random_uuid();
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  v_a uuid;  v_b uuid;  v_regra uuid;
  v_j jsonb;  v_job uuid;  v_p uuid;  v_e uuid;  v_nova uuid;
  v_r jsonb;  v_ad1 uuid;  v_ad2 uuid;  v_resto uuid;
  v_txt text;  v_f text;  v_ver text;
  v_n integer := 998950;
begin
  select id into v_coord from public.pessoas where id_legado = 'rls:coordenacao';
  select id into v_fin from public.pessoas where id_legado = 'rls:financeiro';
  if v_coord is null or v_fin is null then
    raise exception 'FALHOU: pessoas de teste rls:* ausentes (npm run rls:preparar)';
  end if;

  -- 0. Privilégios ---------------------------------------------------------------------------------------------------
  v_f := 'public.registrar_adiantamento_fornecedor(uuid, date, numeric, numeric, text)';
  perform public._t_igual('authenticated executa', has_function_privilege('authenticated', v_f, 'execute')::text, 'true');
  perform public._t_igual('anon não executa', has_function_privilege('anon', v_f, 'execute')::text, 'false');
  perform public._t_igual('service_role não executa', has_function_privilege('service_role', v_f, 'execute')::text, 'false');
  foreach v_f in array array['public.parte_adiantado_em_vigor(uuid)', 'public.parte_tem_adiantamento(uuid)',
      'public.custo_da_parte_quitado(uuid)', 'public.parte_versao_do_pagamento(uuid)'] loop
    perform public._t_igual('interna ' || v_f, concat_ws(' ', has_function_privilege('authenticated', v_f, 'execute'),
      has_function_privilege('anon', v_f, 'execute'), has_function_privilege('service_role', v_f, 'execute')), 'f f f');
  end loop;
  foreach v_txt in array array['insert', 'update', 'delete'] loop
    perform public._t_igual('ninguém grava a tabela direto: ' || v_txt,
      has_table_privilege('authenticated', 'public.custo_adiantamentos', v_txt)::text, 'false');
  end loop;

  insert into public.clientes (id, nome, tipo) values (v_cli, 'T198 Cliente', 'pj');
  insert into public.pessoas (nome, tipo, funcao) values ('T198 Tradutor A', 'EXT', 'Tradutor externo') returning id into v_a;
  insert into public.pessoas (nome, tipo, funcao) values ('T198 Tradutor B', 'EXT', 'Tradutor externo') returning id into v_b;
  insert into public.externos (pessoa_id, categorias, forma_pagamento, pagamento_modo, pagamento_dias)
    values (v_a, array['simples']::public.categoria_externo[], 'pix', 'antecipado', null);
  insert into public.regras_cobranca (pessoa_id, etapa_cod, unidade, valor, moeda)
    values (v_a, 'TRD', 'palavra', 1, 'BRL') returning id into v_regra;
  v_j := public._t_job(v_n + 1, v_cli, v_coord, v_a);
  v_job := (v_j ->> 'job')::uuid;  v_p := (v_j ->> 'p1')::uuid;  v_e := (v_j ->> 'e1')::uuid;

  -- 1. Perfis -----------------------------------------------------------------------------------------------------------
  foreach v_txt in array array['comercial', 'executor', 'inativo'] loop
    perform public._t_como(v_txt);
    perform public._t_erra(public._t_adi(v_p, 500, 0), '[42501]');
    perform public._t_erra(public._t_adi(null, null, null, 'x'), '[42501]');
    reset role;
  end loop;

  -- 2. Recusas ------------------------------------------------------------------------------------------------------------
  perform public._t_como('financeiro');
  perform public._t_erra(public._t_adi(null, 500, 0, 'x'), 'Serviço não encontrado.');
  perform public._t_erra(public._t_adi(gen_random_uuid(), 500, 0, 'x'), 'Parte não encontrada.');
  perform public._t_erra(public._t_adi(v_p, 500, 0, null, 'null'), 'Informe a data do pagamento.');
  perform public._t_erra(public._t_adi(v_p, 500, 0, null, '(now() at time zone ''America/Sao_Paulo'')::date + 1'),
    'não pode ser no futuro');
  perform public._t_erra(public._t_adi(v_p, null, 0), 'Informe o valor pago agora.');
  perform public._t_erra(public._t_adi(v_p, 0, 0), 'maior que zero');
  perform public._t_erra(public._t_adi(v_p, -1, 0), 'maior que zero');
  perform public._t_erra(public._t_adi(v_p, 10.001, 0), 'duas casas decimais');
  perform public._t_erra(public._t_adi(v_p, 1000000000000, 0), 'grande demais');
  perform public._t_erra(format('select public.registrar_adiantamento_fornecedor(%L, %L, 500, 0, null)', v_p, v_hoje),
    'Esta tela está desatualizada.');
  perform public._t_erra(public._t_adi(v_p, 500, 0, 'outra'), 'Este serviço mudou depois que a lista foi lida.');
  perform public._t_erra(public._t_adi(v_p, 500, 100), 'alterado por outra pessoa');
  perform public._t_erra(public._t_adi((v_j ->> 'p2')::uuid, 500, 0), 'Esta parte não tem executor.');
  reset role;
  -- Só o tradutor que recebe adiantado, em job e serviço em andamento.
  update public.externos set pagamento_modo = 'dias', pagamento_dias = 30 where pessoa_id = v_a;
  perform public._t_como('financeiro');
  perform public._t_erra(public._t_adi(v_p, 500, 0), 'Só o tradutor que recebe adiantado');
  reset role;
  update public.externos set pagamento_modo = 'antecipado', pagamento_dias = null where pessoa_id = v_a;
  update public.jobs set cancelado_em = now(), motivo_cancelamento = 'teste' where id = v_job;
  perform public._t_como('financeiro');
  perform public._t_erra(public._t_adi(v_p, 500, 0), 'Este job foi cancelado.');
  reset role;
  update public.jobs set cancelado_em = null, motivo_cancelamento = null, liberado_em = now() where id = v_job;
  perform public._t_como('financeiro');
  perform public._t_erra(public._t_adi(v_p, 500, 0), 'Este job já foi liberado.');
  reset role;
  update public.jobs set liberado_em = null where id = v_job;
  update public.job_etapas set removida_em = now() where id = v_e;
  perform public._t_como('financeiro');
  perform public._t_erra(public._t_adi(v_p, 500, 0), 'Esta etapa foi removida do job.');
  reset role;
  update public.job_etapas set removida_em = null where id = v_e;
  -- Sem de onde tirar o valor do serviço (regra desligada, sem cotação nem valor informado).
  update public.regras_cobranca set ativo = false where id = v_regra;
  perform public._t_como('financeiro');
  perform public._t_erra(public._t_adi(v_p, 500, 0), 'Informe o valor do serviço antes');
  reset role;
  update public.regras_cobranca set ativo = true where id = v_regra;
  perform public._t_igual('recusas não gravam', public._t_pag(v_a) || ' ' || public._t_foto(v_p), '0/0 0 sem custo | 0.00 | 0/0');

  -- 3. Uma parte antes: R$ 500 de um serviço de R$ 1.000 calculado pela regra ---------------------------------------------
  v_ver := public._t_ver(v_p);
  perform public._t_como('financeiro');
  v_r := public._t_faz(public._t_adi(v_p, 500, 0));
  reset role;
  v_ad1 := (v_r ->> 'pagamento_id')::uuid;
  perform public._t_igual('devolve o valor e o total adiantado', (v_r ->> 'valor') || ' ' || (v_r ->> 'adiantado'), '500.00 500.00');
  perform public._t_igual('o custo não muda (nem ganha linha)', public._t_foto(v_p), 'sem custo | 500.00 | 1/1');
  perform public._t_igual('pagamento: valor, data, forma, quem', (select concat_ws(' ', valor, moeda, (data = v_hoje)::text,
    forma_pagamento, (criado_por = v_fin)::text) from public.pagamentos_fornecedores where id = v_ad1), '500.00 BRL true pix true');
  -- Duas pessoas ao mesmo tempo (ou uma aba antiga): a segunda leu "nada adiantado" e é recusada, nas duas funções.
  perform public._t_como('coordenacao');
  perform public._t_erra(public._t_adi(v_p, 500, 0, v_ver), 'alterado por outra pessoa');
  perform public._t_erra(public._t_reg(v_a, v_p, 1000, 0, v_regra, v_ver), 'alterado por outra pessoa');
  -- Sem "adiantado" (tela antiga) vale zero: também recusa.
  perform public._t_erra(public._t_reg(v_a, v_p, 1000, null, v_regra), 'alterado por outra pessoa');
  reset role;
  perform public._t_igual('nada gravado a mais', public._t_pag(v_a), '1/1 500.00');
  -- Mais um adiantamento.
  perform public._t_como('coordenacao');
  v_r := public._t_faz(public._t_adi(v_p, 200, 500));
  reset role;
  v_ad2 := (v_r ->> 'pagamento_id')::uuid;
  perform public._t_igual('dois adiantamentos', public._t_foto(v_p), 'sem custo | 700.00 | 2/2');
  -- Leitura: coordenação e financeiro; os outros não veem.
  foreach v_txt in array array['coordenacao 2', 'financeiro 2', 'comercial 0', 'executor 0', 'inativo 0'] loop
    perform public._t_como(split_part(v_txt, ' ', 1));
    perform public._t_igual('lê os adiantamentos: ' || split_part(v_txt, ' ', 1),
      (select count(*)::text from public.custo_adiantamentos where parte_id = v_p), split_part(v_txt, ' ', 2));
    reset role;
  end loop;

  -- 4. O que o adiantamento trava -------------------------------------------------------------------------------------------
  perform public._t_erra(format('update public.job_etapa_partes set executor_id = %L where id = %L', v_b, v_p),
    'Estorne o adiantamento antes de trocar o tradutor');
  perform public._t_erra(format('delete from public.job_etapa_partes where id = %L', v_p), 'tem pagamento adiantado ao tradutor');
  perform public._t_como('coordenacao');
  perform public._t_erra(format('select public.desfazer_aprovacao(%L, null)', v_job), 'já tem lançamento financeiro');
  select jsonb_build_object('parciais', '[]'::jsonb, 'etapas', jsonb_build_array(jsonb_build_object(
      'etapa_id', p.etapa_id,
      'lidas', jsonb_build_array(jsonb_build_object('id', p.id, 'atualizado_em', p.atualizado_em)),
      'partes', jsonb_build_array(
        jsonb_build_object('id', p.id, 'executor_id', v_a, 'prazo', null, 'prazo_hora', null, 'palavras', null,
          'arquivo_ids', '[]'::jsonb, 'parcial_id', null, 'parcial_chave', null),
        jsonb_build_object('id', null, 'executor_id', v_b, 'prazo', null, 'prazo_hora', null, 'palavras', null,
          'arquivo_ids', '[]'::jsonb, 'parcial_id', null, 'parcial_chave', null)))))::text
  into v_txt from public.job_etapa_partes p where p.id = v_p;
  perform public._t_erra(format('select public.salvar_alocacao(%L, ''[]''::jsonb, ''[]''::jsonb, %L::jsonb)', v_job, v_txt),
    'Esta etapa tem parte já paga ao fornecedor.');
  reset role;
  -- "Tirar do job": o serviço conta como pago.
  perform public._t_igual('mudança do job: serviço e idioma pagos',
    concat_ws(' ', public.estrutura_do_job_para_mudanca(v_job) #>> '{itens,0,tem_custo_pago}',
      public.estrutura_do_job_para_mudanca(v_job) #>> '{itens,0,destinos,0,tem_custo_pago}'),
    'true true');

  -- 5. O resto depois da entrega ------------------------------------------------------------------------------------------------
  -- Concluir (e desfazer a conclusão) com adiantamento passa: o dinheiro já tinha saído antes.
  update public.job_etapa_partes set concluida_em = now(), concluida_por = v_coord where id = v_p;
  update public.job_etapa_partes set concluida_em = null, concluida_por = null where id = v_p;
  update public.job_etapa_partes set concluida_em = now(), concluida_por = v_coord where id = v_p;
  perform public._t_como('financeiro');
  perform public._t_erra(public._t_adi(v_p, 100, 700), 'Este serviço já foi concluído');
  perform public._t_erra(public._t_reg(v_a, v_p, 1000, 700, v_regra, v_ver), 'Este serviço mudou depois que a lista foi lida.');
  perform public._t_erra(public._t_reg(v_a, v_p, 700, 700, v_regra), 'Não falta pagar nada deste serviço');
  perform public._t_erra(public._t_reg(v_a, v_p, 600, 700, v_regra), 'Não falta pagar nada deste serviço');
  v_r := public._t_faz(public._t_reg(v_a, v_p, 1000, 700, v_regra));
  reset role;
  v_resto := (v_r ->> 'pagamento_id')::uuid;
  perform public._t_igual('o pagamento é só do que falta', v_r ->> 'valor', '300.00');
  perform public._t_igual('custo inteiro uma vez, com o adiantado', public._t_foto(v_p), '1000.00 700.00 quitado | 700.00 | 2/2');
  perform public._t_igual('o que saiu soma o custo', public._t_pag(v_a), '3/3 1000.00');
  perform public._t_como('financeiro');
  perform public._t_erra(public._t_reg(v_a, v_p, 1000, 700, v_regra), 'Este serviço já foi pago.');
  perform public._t_erra(public._t_adi(v_p, 100, 700), 'Este serviço já foi concluído');

  -- 6. Estornos -------------------------------------------------------------------------------------------------------------------
  perform public._t_erra(format('select public.estornar_pagamento_fornecedor(%L, ''erro'')', v_ad1),
    'Estorne primeiro o pagamento do resto.');
  v_r := public.estornar_pagamento_fornecedor(v_resto, 'erro');
  perform public._t_igual('estorno do resto: devolve o que ele cobria', v_r #>> '{custos,0,valor}', '300.00');
  v_r := public.estornar_pagamento_fornecedor(v_ad1, 'erro');
  perform public._t_igual('estorno do adiantamento: devolve o serviço',
    concat_ws(' ', jsonb_array_length(v_r -> 'custos'), v_r #>> '{custos,0,valor}', (v_r #>> '{custos,0,parte_id}' = v_p::text)),
    '1 500.00 t');
  reset role;
  perform public._t_igual('sobra o segundo adiantamento', public._t_pag(v_a), '1/3 200.00');
  -- Pagar de novo o resto, agora de R$ 800.
  perform public._t_como('coordenacao');
  v_r := public._t_faz(public._t_reg(v_a, v_p, 1000, 200, v_regra));
  perform public._t_igual('resto maior depois do estorno', v_r ->> 'valor', '800.00');
  perform public.estornar_pagamento_fornecedor((v_r ->> 'pagamento_id')::uuid, 'erro');
  -- Valor informado de novo depois do estorno: a linha solta o pagamento e o adiantado volta a zero. Menor que o adiantado
  -- passa (fica "adiantado a mais"), e não há o que pagar.
  perform public.informar_custo(p_parte_id => v_p, p_valor => 150, p_moeda => 'BRL');
  perform public._t_igual('valor novo, menor que o adiantado', public._t_foto(v_p), '150.00 0.00 aberto | 200.00 | 1/2');
  perform public._t_erra(public._t_reg(v_a, v_p, 150, 200), 'Não falta pagar nada deste serviço');
  reset role;
  perform public._t_como('financeiro');
  perform public.estornar_pagamento_fornecedor(v_ad2, 'erro');
  reset role;

  -- 7. Valor informado à mão: a soma não passa dele ---------------------------------------------------------------------------------
  v_j := public._t_job(v_n + 2, v_cli, v_coord, v_a);
  v_job := (v_j ->> 'job')::uuid;  v_p := (v_j ->> 'p1')::uuid;  v_e := (v_j ->> 'e1')::uuid;
  perform public._t_como('financeiro');
  perform public.informar_custo(p_parte_id => v_p, p_valor => 1000, p_moeda => 'BRL');
  perform public._t_erra(public._t_adi(v_p, 1000.01, 0), 'passa do que falta pagar');
  perform public._t_faz(public._t_adi(v_p, 600, 0));
  perform public._t_erra(public._t_adi(v_p, 400.01, 600), 'passa do que falta pagar');
  perform public._t_igual('linha do custo intacta', public._t_foto(v_p), '1000.00 0.00 aberto | 600.00 | 1/1');
  -- Pagar o resto ainda antes da entrega.
  v_r := public._t_faz(public._t_reg(v_a, v_p, 1000, 600));
  perform public._t_igual('resto pago antes da entrega', (v_r ->> 'valor') || ' ' || public._t_foto(v_p),
    '400.00 1000.00 600.00 quitado | 600.00 | 1/1');
  reset role;
  perform public._t_erra(format('update public.custos set adiantado = 0 where parte_id = %L', v_p), 'Custo já pago não se altera');

  -- 8. Tela lida antes de o serviço ser dividido: o pagamento (ou o adiantamento) é recusado -------------------------------------------
  v_j := public._t_job(v_n + 3, v_cli, v_coord, v_a);
  v_job := (v_j ->> 'job')::uuid;  v_p := (v_j ->> 'p1')::uuid;  v_e := (v_j ->> 'e1')::uuid;
  v_ver := public._t_ver(v_p);
  -- Começar, pausar ou mudar o prazo não muda o valor: a tela aberta continua servindo.
  update public.job_etapa_partes set iniciada_em = now(), prazo = v_hoje + 5 where id = v_p;
  perform public._t_igual('começar e mudar o prazo não muda a versão', (public._t_ver(v_p) = v_ver)::text, 'true');
  insert into public.job_etapa_partes (etapa_id, numero, executor_id) values (v_e, 2, v_b) returning id into v_nova;
  perform public._t_como('financeiro');
  perform public._t_erra(public._t_reg(v_a, v_p, 1000, 0, v_regra, v_ver), 'Este serviço mudou depois que a lista foi lida.');
  perform public._t_erra(public._t_reg(v_a, v_p, 1000, 0, v_regra, v_ver), '[PT409]');
  perform public._t_erra(public._t_adi(v_p, 500, 0, v_ver), 'Este serviço mudou depois que a lista foi lida.');
  reset role;
  -- As palavras do item também fazem o valor.
  v_ver := public._t_ver(v_p);
  update public.orcamento_itens set palavras = 900 where id = (v_j ->> 'item')::uuid;
  perform public._t_igual('palavras do item mudam a versão', (public._t_ver(v_p) = v_ver)::text, 'false');
  -- Dividido e relido: paga a metade.
  perform public._t_como('financeiro');
  v_r := public._t_faz(public._t_reg(v_a, v_p, 450, 0, v_regra));
  reset role;
  perform public._t_igual('relido, paga só a parte dele', v_r ->> 'valor', '450.00');

  -- 9. Cancelado depois do adiantamento: o adiantado fica, e o que falta se paga como nos outros cancelados -----------------------------
  v_j := public._t_job(v_n + 4, v_cli, v_coord, v_a);
  v_job := (v_j ->> 'job')::uuid;  v_p := (v_j ->> 'p1')::uuid;
  perform public._t_como('financeiro');
  perform public._t_faz(public._t_adi(v_p, 100, 0));
  reset role;
  update public.job_etapa_partes set iniciada_em = now() where id = v_p;
  update public.jobs set cancelado_em = now(), motivo_cancelamento = 'teste' where id = v_job;
  perform public._t_como('financeiro');
  v_r := public._t_faz(public._t_reg(v_a, v_p, 1000, 100, v_regra));
  reset role;
  perform public._t_igual('cancelado com parte começada: paga o que falta', v_r ->> 'valor', '900.00');

  -- Cancelado antes de a parte começar: nada mais é devido, nem se adianta mais; o que foi pago continua.
  v_j := public._t_job(v_n + 5, v_cli, v_coord, v_a);
  v_job := (v_j ->> 'job')::uuid;
  perform public._t_como('financeiro');
  perform public._t_faz(public._t_adi((v_j ->> 'p1')::uuid, 100, 0));
  reset role;
  update public.jobs set cancelado_em = now(), motivo_cancelamento = 'teste' where id = v_job;
  perform public._t_como('financeiro');
  perform public._t_erra(public._t_reg(v_a, (v_j ->> 'p1')::uuid, 1000, 100, v_regra), 'ainda não foi concluída');
  perform public._t_erra(public._t_adi((v_j ->> 'p1')::uuid, 50, 100), 'Este job foi cancelado.');
  reset role;
  perform public._t_igual('cancelado sem começar: fica só o adiantado', public._t_foto((v_j ->> 'p1')::uuid), 'sem custo | 100.00 | 1/1');

  -- Três pagamentos em dias diferentes, com centavos: 333,33 + 333,33 + 333,34 fecham R$ 1.000,00.
  v_j := public._t_job(v_n + 6, v_cli, v_coord, v_a);
  v_p := (v_j ->> 'p1')::uuid;  v_job := (v_j ->> 'job')::uuid;
  perform public._t_como('financeiro');
  perform public.informar_custo(p_parte_id => v_p, p_valor => 1000, p_moeda => 'BRL');
  perform public._t_faz(public._t_adi(v_p, 333.33, 0, null, quote_literal(v_hoje - 2)));
  perform public._t_faz(public._t_adi(v_p, 333.33, 333.33, null, quote_literal(v_hoje - 1)));
  perform public._t_erra(public._t_adi(v_p, 333.35, 666.66), 'passa do que falta pagar');
  v_r := public._t_faz(public._t_reg(v_a, v_p, 1000, 666.66));
  reset role;
  perform public._t_igual('o resto fecha o valor exato', (v_r ->> 'valor') || ' ' || public._t_foto(v_p),
    '333.34 1000.00 666.66 quitado | 666.66 | 2/2');
  perform public._t_igual('cada adiantamento guarda a sua data', (select string_agg((v_hoje - g.data)::text, ',' order by g.data)
    from public.custo_adiantamentos a join public.pagamentos_fornecedores g on g.id = a.pagamento_id where a.parte_id = v_p), '2,1');

  -- 10. A tabela por qualquer caminho, como dono do banco ------------------------------------------------------------------------------
  perform public._t_erra(format('update public.custo_adiantamentos set valor = 1 where parte_id = %L', v_p), 'não se altera nem se apaga');
  perform public._t_erra(format('delete from public.custo_adiantamentos where parte_id = %L', v_p), 'não se altera nem se apaga');
  insert into public.pagamentos_fornecedores (fornecedor_id, valor, moeda, data) values (v_a, 10, 'BRL', v_hoje) returning id into v_ad1;
  perform public._t_erra(format('insert into public.custo_adiantamentos (pagamento_id, job_id, parte_id, fornecedor_id, valor) '
    'values (%L, %L, %L, %L, 11)', v_ad1, v_job, v_p, v_a), 'ter o mesmo valor');
  perform public._t_erra(format('insert into public.custo_adiantamentos (pagamento_id, job_id, parte_id, fornecedor_id, valor) '
    'values (%L, %L, %L, %L, 10)', v_ad1, v_job, v_p, v_b), 'do tradutor dela');
  perform public._t_erra(format('insert into public.custo_adiantamentos (pagamento_id, job_id, parte_id, fornecedor_id, valor) '
    'values (%L, %L, %L, %L, 10)', v_ad1, v_j ->> 'job', v_nova, v_b), 'de uma parte deste job');

  -- 11. Auditoria ------------------------------------------------------------------------------------------------------------------------
  perform public._t_igual('adiantamento auditado', (select (count(*) > 0)::text from public.auditoria
    where tabela = 'custo_adiantamentos' and contexto like 'adiantamento a fornecedor (job %'), 'true');

  set constraints all immediate;
end $teste$;

select 'tudo certo' as resultado;

rollback;
