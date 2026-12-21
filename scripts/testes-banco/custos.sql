-- Teste de comportamento dos custos de fornecedor por parte (T-85, parte B) contra o banco descartável do CI (npm run teste:banco).
-- Tudo roda numa transação que termina em ROLLBACK: nada fica gravado.
--
--   npx supabase db query -f scripts/testes-banco/custos.sql
--
-- Usa as pessoas de teste `rls:*` (npm run rls:preparar). Cria como dono do banco um cliente, dois fornecedores
-- externos, uma regra de cobrança, orçamentos (TRD cotada, apostilamento e interpretação) e jobs, e confere:
-- privilégios, perfis, cada recusa de informar_custo e limpar_custo_manual, custo zero, troca de moeda e de
-- fornecedor, voltar ao calculado, parte realocada sem herdar o custo (revisão da T-85), parte paga (não troca de
-- executor, não se remove nem se reabre), parte com custo não paga (não se remove), estorno, fornecedor da origem
-- (custos_valida) e auditoria. Se algo estiver errado, o script para com "FALHOU: ..."; se tudo passar, devolve
-- "tudo certo".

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
grant execute on function public._t_uid(text), public._t_como(text), public._t_erra(text, text),
  public._t_igual(text, text, text), public._t_custo(text, uuid) to public;

-- Job num orçamento novo, em reais, com: item com 3 serviços (destinos): d1 = TRD com cotação do fornecedor,
-- d2 = apostilamento sem etapa (valor em reais do fornecedor), d3 = interpretação com dois intérpretes (um escolhido,
-- um não), uma TRD de uma parte do fornecedor (concluída) e o job pronto para liberar. Devolve os ids.
create function public._t_job(p_numero integer, p_cli uuid, p_consultor uuid, p_ext uuid, p_concluida boolean default true)
returns jsonb language plpgsql as $$
declare
  v_orc uuid := gen_random_uuid(); v_op uuid := gen_random_uuid(); v_it uuid := gen_random_uuid();
  v_d1 uuid := gen_random_uuid(); v_d2 uuid := gen_random_uuid(); v_d3 uuid := gen_random_uuid();
  v_pr1 uuid := gen_random_uuid(); v_pr2 uuid := gen_random_uuid();
  v_job uuid := gen_random_uuid(); v_e uuid := gen_random_uuid(); v_p uuid := gen_random_uuid();
begin
  insert into public.orcamentos (id, numero_legado, cliente_id, moeda, consultor_id)
    values (v_orc, 'T85-' || v_orc, p_cli, 'BRL', p_consultor);
  insert into public.orcamento_opcoes (id, orcamento_id, moeda, numero) values (v_op, v_orc, 'BRL', 1);
  insert into public.orcamento_itens (id, opcao_id, moeda, ordem, servico) values (v_it, v_op, 'BRL', 0, 'simples');
  insert into public.orcamento_item_destinos (id, item_id, moeda, ordem, preco_unitario, fornecedor_id, fornecedor_valor,
    fornecedor_moeda) values (v_d1, v_it, 'BRL', 0, 0.1, p_ext, 150, 'BRL');
  insert into public.orcamento_item_destinos (id, item_id, moeda, ordem, preco_unitario, fornecedor_id, fornecedor_valor,
    fornecedor_moeda) values (v_d2, v_it, 'BRL', 1, 0.1, p_ext, 80, 'BRL');
  insert into public.orcamento_item_destinos (id, item_id, moeda, ordem, preco_unitario, fornecedor_id, fornecedor_valor,
    fornecedor_moeda) values (v_d3, v_it, 'BRL', 2, 0.1, p_ext, 100, 'BRL');
  insert into public.orcamento_destino_profissionais (id, destino_id, moeda, ordem, pessoa_id, valor)
    values (v_pr1, v_d3, 'BRL', 0, p_ext, 100);
  insert into public.orcamento_destino_profissionais (id, destino_id, moeda, ordem, pessoa_id, valor)
    values (v_pr2, v_d3, 'BRL', 1, null, null);
  insert into public.jobs (id, orcamento_id, opcao_id, numero, orcamento_aprovado) values (
    v_job, v_orc, v_op, p_numero, jsonb_build_object('moeda', 'BRL', 'valor', '250.00'));
  insert into public.job_etapas (id, job_id, item_id, destino_id, cadeia, ordem, etapa_cod)
    values (v_e, v_job, v_it, v_d1, 1, 1, 'TRD');
  insert into public.job_etapa_partes (id, etapa_id, numero, executor_id, concluida_em)
    values (v_p, v_e, 1, p_ext, case when p_concluida then now() end);
  return jsonb_build_object('job', v_job, 'etapa', v_e, 'parte', v_p, 'd1', v_d1, 'd2', v_d2, 'd3', v_d3,
    'pr1', v_pr1, 'pr2', v_pr2);
end $$;

do $teste$
declare
  v_coord uuid;  v_fin uuid;  v_exec uuid;
  v_cli uuid := gen_random_uuid();
  v_ext uuid;  v_ext2 uuid;  v_int uuid;
  v_regra uuid;  v_regra2 uuid;
  v_j jsonb;  v_job uuid;  v_parte uuid;  v_d1 uuid;  v_d2 uuid;  v_d3 uuid;  v_pr1 uuid;  v_pr2 uuid;
  v_pag uuid;  v_c public.custos;
  v_lida timestamptz;
  v_txt text;
  v_f text;
  v_n integer := 998500;
begin
  select id into v_coord from public.pessoas where id_legado = 'rls:coordenacao';
  select id into v_fin from public.pessoas where id_legado = 'rls:financeiro';
  select id into v_exec from public.pessoas where id_legado = 'rls:executor';
  if v_coord is null or v_fin is null or v_exec is null then
    raise exception 'FALHOU: pessoas de teste rls:* ausentes (npm run rls:preparar)';
  end if;

  -- 0. Privilégios ---------------------------------------------------------------------------------------------------
  foreach v_f in array array['public.informar_custo(uuid, uuid, uuid, numeric, public.moeda)',
      'public.limpar_custo_manual(uuid, uuid, uuid, numeric, uuid)'] loop
    perform public._t_igual('authenticated executa ' || v_f, has_function_privilege('authenticated', v_f, 'execute')::text, 'true');
    perform public._t_igual('anon não executa ' || v_f, has_function_privilege('anon', v_f, 'execute')::text, 'false');
    perform public._t_igual('service_role não executa ' || v_f, has_function_privilege('service_role', v_f, 'execute')::text, 'false');
  end loop;
  foreach v_f in array array['public.custo_origem(uuid, uuid, uuid)', 'public.custo_da_parte_esta_pago(uuid)',
      'public.job_etapa_partes_custo_executor()', 'public.job_etapa_partes_custo_reabrir()',
      'public.job_etapa_partes_custo_remover()'] loop
    perform public._t_igual('interna sem grant: ' || v_f, (has_function_privilege('authenticated', v_f, 'execute')
      or has_function_privilege('anon', v_f, 'execute') or has_function_privilege('service_role', v_f, 'execute'))::text, 'false');
  end loop;

  insert into public.clientes (id, nome, tipo) values (v_cli, 'T85 Cliente', 'pj');
  insert into public.pessoas (nome, tipo, funcao) values ('T85 Fornecedor A', 'EXT', 'Tradutor externo')
    returning id into v_ext;
  insert into public.pessoas (nome, tipo, funcao) values ('T85 Fornecedor B', 'EXT', 'Tradutor externo')
    returning id into v_ext2;
  v_int := v_exec;   -- a pessoa de teste do perfil executor é interna
  insert into public.regras_cobranca (pessoa_id, etapa_cod, unidade, valor, moeda)
    values (v_ext, 'TRD', 'lauda', 30, 'BRL') returning id into v_regra;
  insert into public.regras_cobranca (pessoa_id, etapa_cod, unidade, valor, moeda)
    values (v_ext2, 'TRD', 'lauda', 25, 'BRL') returning id into v_regra2;

  v_j := public._t_job(v_n + 1, v_cli, v_coord, v_ext);
  v_job := (v_j ->> 'job')::uuid;  v_parte := (v_j ->> 'parte')::uuid;
  v_d1 := (v_j ->> 'd1')::uuid;  v_d2 := (v_j ->> 'd2')::uuid;  v_d3 := (v_j ->> 'd3')::uuid;
  v_pr1 := (v_j ->> 'pr1')::uuid;  v_pr2 := (v_j ->> 'pr2')::uuid;

  -- 1. Perfis: só coordenação e financeiro, antes de qualquer leitura -----------------------------------------------------
  foreach v_txt in array array['comercial', 'executor', 'inativo'] loop
    perform public._t_como(v_txt);
    perform public._t_erra(format('select public.informar_custo(p_parte_id => %L, p_valor => 1, p_moeda => ''BRL'')', v_parte),
      'Só a coordenação e o financeiro informam o custo.');
    perform public._t_erra(format('select public.informar_custo(p_parte_id => %L, p_valor => 1, p_moeda => ''BRL'')', v_parte),
      '[42501]');
    perform public._t_erra(format('select public.limpar_custo_manual(p_parte_id => %L, p_valor_calculado => 1)', v_parte),
      '[42501]');
    reset role;
  end loop;
  perform public._t_igual('nada gravado pelos perfis sem permissão', public._t_custo('parte_id', v_parte), 'sem custo');

  -- 2. Recusas de informar_custo -------------------------------------------------------------------------------------------
  perform public._t_como('coordenacao');
  perform public._t_erra('select public.informar_custo(p_valor => 1, p_moeda => ''BRL'')', 'Informe uma só origem do custo.');
  perform public._t_erra(format('select public.informar_custo(p_parte_id => %L, p_destino_id => %L, p_valor => 1, '
    'p_moeda => ''BRL'')', v_parte, v_d2), 'Informe uma só origem do custo.');
  perform public._t_erra(format('select public.informar_custo(p_parte_id => %L, p_valor => -1, p_moeda => ''BRL'')', v_parte),
    'maior ou igual a zero');
  perform public._t_erra(format('select public.informar_custo(p_parte_id => %L, p_valor => 10.123, p_moeda => ''BRL'')', v_parte),
    'duas casas decimais');
  perform public._t_erra(format('select public.informar_custo(p_parte_id => %L, p_moeda => ''BRL'')', v_parte),
    'maior ou igual a zero');
  perform public._t_erra(format('select public.informar_custo(p_parte_id => %L, p_valor => 1)', v_parte), 'Escolha a moeda');
  perform public._t_erra(format('select public.informar_custo(p_parte_id => %L, p_valor => 1, p_moeda => ''BRL'')',
    gen_random_uuid()), 'Parte não encontrada.');
  perform public._t_erra(format('select public.informar_custo(p_destino_id => %L, p_valor => 1, p_moeda => ''BRL'')',
    gen_random_uuid()), 'Serviço não encontrado.');
  perform public._t_erra(format('select public.informar_custo(p_profissional_id => %L, p_valor => 1, p_moeda => ''BRL'')',
    gen_random_uuid()), 'Intérprete não encontrado.');
  -- Serviço sem etapa e intérprete só depois de "realizado" (job ainda não marcado).
  perform public._t_erra(format('select public.informar_custo(p_destino_id => %L, p_valor => 1, p_moeda => ''BRL'')', v_d2),
    'depois de marcado como realizado');
  perform public._t_erra(format('select public.informar_custo(p_profissional_id => %L, p_valor => 1, p_moeda => ''BRL'')', v_pr1),
    'marcado como realizado');
  reset role;
  perform public._t_igual('recusas não gravam', public._t_custo('parte_id', v_parte), 'sem custo');

  -- Parte sem executor e parte de executor interno.
  alter table public.job_etapa_partes disable trigger job_etapa_partes_executor_travado;
  update public.job_etapa_partes set executor_id = null where id = v_parte;
  alter table public.job_etapa_partes enable trigger job_etapa_partes_executor_travado;
  perform public._t_como('coordenacao');
  perform public._t_erra(format('select public.informar_custo(p_parte_id => %L, p_valor => 1, p_moeda => ''BRL'')', v_parte),
    'Esta parte não tem executor.');
  reset role;
  alter table public.job_etapa_partes disable trigger job_etapa_partes_executor_travado;
  update public.job_etapa_partes set executor_id = v_int where id = v_parte;
  alter table public.job_etapa_partes enable trigger job_etapa_partes_executor_travado;
  perform public._t_como('coordenacao');
  perform public._t_erra(format('select public.informar_custo(p_parte_id => %L, p_valor => 1, p_moeda => ''BRL'')', v_parte),
    'O custo é só de fornecedor externo.');
  reset role;
  alter table public.job_etapa_partes disable trigger job_etapa_partes_executor_travado;
  update public.job_etapa_partes set executor_id = v_ext where id = v_parte;
  alter table public.job_etapa_partes enable trigger job_etapa_partes_executor_travado;

  -- 3. Informar: coordenação e financeiro; zero vale; moeda e valor mudam ---------------------------------------------------
  perform public._t_como('coordenacao');
  v_c := public.informar_custo(p_parte_id => v_parte, p_valor => 120.5, p_moeda => 'BRL');
  reset role;
  perform public._t_igual('informado pela coordenação', public._t_custo('parte_id', v_parte),
    '120.50 - 120.50 BRL T85 Fornecedor A - false');
  perform public._t_igual('o job do custo é o da parte', (v_c.job_id = v_job)::text, 'true');
  perform public._t_como('financeiro');
  perform public.informar_custo(p_parte_id => v_parte, p_valor => 200, p_moeda => 'BRL');
  reset role;
  perform public._t_igual('corrigido pelo financeiro', public._t_custo('parte_id', v_parte),
    '200.00 - 200.00 BRL T85 Fornecedor A - false');
  -- T-140: só reais; outra moeda é recusada e o custo anterior continua.
  perform public._t_como('financeiro');
  perform public._t_erra(format('select public.informar_custo(p_parte_id => %L, p_valor => 1, p_moeda => ''USD'')', v_parte),
    'custos_somente_reais');
  perform public._t_erra(format('select public.informar_custo(p_parte_id => %L, p_valor => 1, p_moeda => ''EUR'')', v_parte),
    'custos_somente_reais');
  reset role;
  perform public._t_igual('outra moeda recusada, custo igual', public._t_custo('parte_id', v_parte),
    '200.00 - 200.00 BRL T85 Fornecedor A - false');
  perform public._t_como('financeiro');
  perform public.informar_custo(p_parte_id => v_parte, p_valor => 0, p_moeda => 'BRL');
  reset role;
  perform public._t_igual('custo zero vale', public._t_custo('parte_id', v_parte), '0.00 - 0.00 BRL T85 Fornecedor A - false');
  perform public._t_igual('um custo por parte', (select count(*)::text from public.custos where parte_id = v_parte), '1');

  -- 4. Voltar ao calculado (D3) --------------------------------------------------------------------------------------------
  perform public._t_como('coordenacao');
  perform public._t_erra(format('select public.limpar_custo_manual(p_parte_id => %L)', v_parte),
    'Sem valor calculado: não há para onde voltar.');
  perform public._t_erra(format('select public.limpar_custo_manual(p_parte_id => %L, p_valor_calculado => 300, '
    'p_regra_id => %L)', v_parte, v_regra2), 'não é do fornecedor da parte');
  perform public._t_erra(format('select public.limpar_custo_manual(p_parte_id => %L, p_valor_calculado => 300, '
    'p_regra_id => %L)', v_parte, gen_random_uuid()), 'não é do fornecedor da parte');
  -- Sem regra: vale só a cotação do destino da etapa (R$ 150) quando o valor enviado é o dela.
  perform public._t_erra(format('select public.limpar_custo_manual(p_parte_id => %L, p_valor_calculado => 99)', v_parte),
    'não há valor calculado');
  perform public._t_erra(format('select public.limpar_custo_manual(p_destino_id => %L, p_valor_calculado => 5)', v_d2),
    'Não há custo informado');
  v_c := public.limpar_custo_manual(p_parte_id => v_parte, p_valor_calculado => 300, p_regra_id => v_regra);
  reset role;
  perform public._t_igual('voltou ao calculado pela regra', public._t_custo('parte_id', v_parte),
    '- 300.00 300.00 BRL T85 Fornecedor A 30.0000 false');
  perform public._t_como('financeiro');
  v_c := public.limpar_custo_manual(p_parte_id => v_parte, p_valor_calculado => 999, p_regra_id => v_regra);
  reset role;
  perform public._t_igual('repetir não grava de novo', public._t_custo('parte_id', v_parte),
    '- 300.00 300.00 BRL T85 Fornecedor A 30.0000 false');
  -- Informar de novo (mesmo fornecedor) mantém o calculado e a regra de referência.
  perform public._t_como('coordenacao');
  perform public.informar_custo(p_parte_id => v_parte, p_valor => 310, p_moeda => 'BRL');
  reset role;
  perform public._t_igual('informado de novo, calculado preservado', public._t_custo('parte_id', v_parte),
    '310.00 300.00 310.00 BRL T85 Fornecedor A 30.0000 false');
  -- Cotação: informado e depois "voltar ao calculado" pela cotação (R$ 150).
  perform public._t_como('coordenacao');
  perform public.limpar_custo_manual(p_parte_id => v_parte, p_valor_calculado => 150);
  reset role;
  perform public._t_igual('voltou pela cotação, em reais', public._t_custo('parte_id', v_parte),
    '- 150.00 150.00 BRL T85 Fornecedor A - false');

  -- 5. Parte realocada: o custo informado não passa para o outro fornecedor (revisão da T-85, item 3) --------------------------
  perform public._t_como('coordenacao');
  perform public.informar_custo(p_parte_id => v_parte, p_valor => 300, p_moeda => 'BRL');
  reset role;
  select p.atualizado_em into v_lida from public.job_etapa_partes p where p.id = v_parte;
  alter table public.job_etapa_partes disable trigger job_etapa_partes_executor_travado;
  perform public._t_como('coordenacao');
  perform public.salvar_alocacao(v_job, '[]'::jsonb,
    jsonb_build_array(jsonb_build_object('id', v_parte, 'atualizado_em', v_lida, 'executor_id', v_ext2, 'prazo', null,
                                          'prazo_hora', null)));
  reset role;
  alter table public.job_etapa_partes enable trigger job_etapa_partes_executor_travado;
  perform public._t_igual('executor trocado', (select (executor_id = v_ext2)::text from public.job_etapa_partes where id = v_parte), 'true');
  perform public._t_igual('o custo do fornecedor anterior saiu', public._t_custo('parte_id', v_parte), 'sem custo');
  perform public._t_igual('a saída ficou na auditoria (linha inteira)',
    (select count(*)::text from public.auditoria where tabela = 'custos' and acao = 'delete'
       and antes ->> 'parte_id' = v_parte::text and antes ->> 'valor_manual' = '300.00'), '1');
  perform public._t_como('coordenacao');
  perform public.informar_custo(p_parte_id => v_parte, p_valor => 280, p_moeda => 'BRL');
  reset role;
  perform public._t_igual('novo custo no nome do novo fornecedor', public._t_custo('parte_id', v_parte),
    '280.00 - 280.00 BRL T85 Fornecedor B - false');
  -- Troca por qualquer caminho (aqui, direto): o custo informado sai; voltar ao mesmo executor não ressuscita.
  alter table public.job_etapa_partes disable trigger job_etapa_partes_executor_travado;
  update public.job_etapa_partes set executor_id = v_ext where id = v_parte;
  alter table public.job_etapa_partes enable trigger job_etapa_partes_executor_travado;
  perform public._t_igual('troca direta também tira o custo', public._t_custo('parte_id', v_parte), 'sem custo');

  -- Troca de executor com a linha só calculada (voltou ao calculado) e com pagamento já estornado: as duas saem.
  perform public._t_como('coordenacao');
  perform public.informar_custo(p_parte_id => v_parte, p_valor => 50, p_moeda => 'BRL');
  perform public.limpar_custo_manual(p_parte_id => v_parte, p_valor_calculado => 300, p_regra_id => v_regra);
  reset role;
  perform public._t_igual('linha só calculada', public._t_custo('parte_id', v_parte),
    '- 300.00 300.00 BRL T85 Fornecedor A 30.0000 false');
  alter table public.job_etapa_partes disable trigger job_etapa_partes_executor_travado;
  update public.job_etapa_partes set executor_id = v_ext2 where id = v_parte;
  alter table public.job_etapa_partes enable trigger job_etapa_partes_executor_travado;
  perform public._t_igual('troca tira a linha só calculada', public._t_custo('parte_id', v_parte), 'sem custo');
  alter table public.job_etapa_partes disable trigger job_etapa_partes_executor_travado;
  update public.job_etapa_partes set executor_id = v_ext where id = v_parte;
  alter table public.job_etapa_partes enable trigger job_etapa_partes_executor_travado;
  perform public._t_como('coordenacao');
  perform public.informar_custo(p_parte_id => v_parte, p_valor => 60, p_moeda => 'BRL');
  reset role;
  insert into public.pagamentos_fornecedores (fornecedor_id, valor, moeda, data)
    values (v_ext, 60, 'BRL', current_date) returning id into v_pag;
  update public.custos set pagamento_id = v_pag where parte_id = v_parte;
  update public.pagamentos_fornecedores set estornado_em = now(), estornado_por = v_coord, motivo_estorno = 'teste'
  where id = v_pag;
  perform public._t_igual('linha com pagamento estornado', public._t_custo('parte_id', v_parte),
    '60.00 - 60.00 BRL T85 Fornecedor A - true');
  alter table public.job_etapa_partes disable trigger job_etapa_partes_executor_travado;
  update public.job_etapa_partes set executor_id = v_ext2 where id = v_parte;
  alter table public.job_etapa_partes enable trigger job_etapa_partes_executor_travado;
  perform public._t_igual('troca tira a linha de pagamento estornado', public._t_custo('parte_id', v_parte), 'sem custo');
  perform public._t_igual('o pagamento estornado continua registrado',
    (select (estornado_em is not null)::text from public.pagamentos_fornecedores where id = v_pag), 'true');
  alter table public.job_etapa_partes disable trigger job_etapa_partes_executor_travado;
  update public.job_etapa_partes set executor_id = v_ext where id = v_parte;
  alter table public.job_etapa_partes enable trigger job_etapa_partes_executor_travado;

  -- 6. Fornecedor da origem (custos_valida) -------------------------------------------------------------------------------------
  perform public._t_erra(format('insert into public.custos (job_id, parte_id, fornecedor_id, valor_manual, valor_final, '
    'moeda) values (%L, %L, %L, 10, 10, ''BRL'')', v_job, v_parte, v_ext2),
    'O fornecedor do custo precisa ser o executor da parte');
  perform public._t_erra(format('insert into public.custos (job_id, destino_id, fornecedor_id, valor_manual, valor_final, '
    'moeda) values (%L, %L, %L, 10, 10, ''BRL'')', v_job, v_d2, v_ext2),
    'O fornecedor do custo precisa ser o executor da parte');
  perform public._t_erra(format('insert into public.custos (job_id, profissional_id, fornecedor_id, valor_manual, '
    'valor_final, moeda) values (%L, %L, %L, 10, 10, ''BRL'')', v_job, v_pr1, v_ext2),
    'O fornecedor do custo precisa ser o executor da parte');

  -- 7. Parte com custo não pago não se remove ---------------------------------------------------------------------------------
  perform public._t_como('coordenacao');
  perform public.informar_custo(p_parte_id => v_parte, p_valor => 90, p_moeda => 'BRL');
  reset role;
  perform public._t_erra(format('delete from public.job_etapa_partes where id = %L', v_parte),
    'Esta parte já tem custo registrado.');

  -- 8. Parte paga: congela (não troca de executor, não se remove, não se reabre) ---------------------------------------------------
  insert into public.pagamentos_fornecedores (fornecedor_id, valor, moeda, data) values (v_ext, 90, 'BRL', current_date)
    returning id into v_pag;
  update public.custos set pagamento_id = v_pag where parte_id = v_parte;
  perform public._t_igual('custo pago', public._t_custo('parte_id', v_parte), '90.00 - 90.00 BRL T85 Fornecedor A - true');
  perform public._t_como('coordenacao');
  perform public._t_erra(format('select public.informar_custo(p_parte_id => %L, p_valor => 1, p_moeda => ''BRL'')', v_parte),
    'Custo já pago não se altera.');
  perform public._t_erra(format('select public.limpar_custo_manual(p_parte_id => %L, p_valor_calculado => 300, '
    'p_regra_id => %L)', v_parte, v_regra), 'Custo já pago não se altera.');
  select p.atualizado_em into v_lida from public.job_etapa_partes p where p.id = v_parte;
  perform public._t_erra(format('select public.salvar_alocacao(%L, ''[]'', %L)', v_job,
    jsonb_build_array(jsonb_build_object('id', v_parte, 'atualizado_em', v_lida, 'executor_id', v_ext2, 'prazo', null,
                                         'prazo_hora', null))), 'Esta parte já foi paga ao fornecedor.');
  perform public._t_erra(format('select public.reabrir_parte(%L)', v_parte), 'Esta parte já foi paga ao fornecedor.');
  reset role;
  perform public._t_erra(format('delete from public.job_etapa_partes where id = %L', v_parte),
    'Esta parte já foi paga ao fornecedor.');
  perform public._t_erra(format('update public.job_etapa_partes set executor_id = null where id = %L', v_parte),
    'Esta parte já foi paga ao fornecedor.');
  perform public._t_igual('parte paga continua concluída e do mesmo executor',
    (select (concluida_em is not null and executor_id = v_ext)::text from public.job_etapa_partes where id = v_parte), 'true');
  perform public._t_igual('custo pago intacto', public._t_custo('parte_id', v_parte), '90.00 - 90.00 BRL T85 Fornecedor A - true');

  -- Pagamento estornado: volta ao "a pagar", pode ser informado de novo e a parte pode ser reaberta.
  update public.pagamentos_fornecedores set estornado_em = now(), estornado_por = v_coord, motivo_estorno = 'teste'
  where id = v_pag;
  perform public._t_como('financeiro');
  perform public.informar_custo(p_parte_id => v_parte, p_valor => 95, p_moeda => 'BRL');
  reset role;
  perform public._t_igual('estornado: informado de novo, sem o vínculo do pagamento', public._t_custo('parte_id', v_parte),
    '95.00 - 95.00 BRL T85 Fornecedor A - false');
  perform public._t_como('coordenacao');
  perform public.reabrir_parte(v_parte);
  reset role;
  perform public._t_igual('parte reaberta depois do estorno',
    (select (concluida_em is null)::text from public.job_etapa_partes where id = v_parte), 'true');

  -- 9. Serviço sem etapa e intérprete (depois de "realizado") --------------------------------------------------------------------
  update public.job_etapa_partes set concluida_em = now() where id = v_parte;
  perform public._t_como('coordenacao');
  perform public.marcar_disponivel_para_liberar(v_job);
  perform public._t_erra(format('select public.informar_custo(p_destino_id => %L, p_valor => 1, p_moeda => ''BRL'')', v_d1),
    'Este serviço tem etapas: o custo é de cada parte.');
  perform public._t_erra(format('select public.informar_custo(p_destino_id => %L, p_valor => 1, p_moeda => ''BRL'')', v_d3),
    'Este serviço tem intérpretes: o custo é de cada um.');
  perform public._t_erra(format('select public.informar_custo(p_profissional_id => %L, p_valor => 1, p_moeda => ''BRL'')', v_pr2),
    'Este intérprete ainda não foi escolhido.');
  perform public.informar_custo(p_destino_id => v_d2, p_valor => 70, p_moeda => 'BRL');
  perform public.informar_custo(p_profissional_id => v_pr1, p_valor => 0, p_moeda => 'BRL');
  reset role;
  perform public._t_igual('apostilamento informado', public._t_custo('destino_id', v_d2), '70.00 - 70.00 BRL T85 Fornecedor A - false');
  perform public._t_igual('intérprete informado (zero vale)', public._t_custo('profissional_id', v_pr1),
    '0.00 - 0.00 BRL T85 Fornecedor A - false');
  perform public._t_como('coordenacao');
  perform public._t_erra(format('select public.limpar_custo_manual(p_destino_id => %L, p_valor_calculado => 80, '
    'p_regra_id => %L)', v_d2, v_regra), 'vem do orçamento');
  perform public._t_erra(format('select public.limpar_custo_manual(p_destino_id => %L, p_valor_calculado => 81)', v_d2),
    'Sem valor no orçamento');
  perform public.limpar_custo_manual(p_destino_id => v_d2, p_valor_calculado => 80);
  perform public.limpar_custo_manual(p_profissional_id => v_pr1, p_valor_calculado => 100);
  reset role;
  perform public._t_igual('apostilamento voltou ao orçamento', public._t_custo('destino_id', v_d2),
    '- 80.00 80.00 BRL T85 Fornecedor A - false');
  perform public._t_igual('intérprete voltou ao orçamento', public._t_custo('profissional_id', v_pr1),
    '- 100.00 100.00 BRL T85 Fornecedor A - false');

  -- 10. Auditoria ----------------------------------------------------------------------------------------------------------------
  perform public._t_igual('custo informado auditado',
    (select (count(*) > 0)::text from public.auditoria where contexto like 'custo informado%'), 'true');
  perform public._t_igual('voltar ao calculado auditado',
    (select (count(*) > 0)::text from public.auditoria where contexto like 'custo voltou ao calculado%'), 'true');

  set constraints all immediate;
end $teste$;

select 'tudo certo' as resultado;

rollback;
