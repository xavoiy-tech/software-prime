-- Teste de comportamento dos avisos ao financeiro (T-195) contra o banco descartável do CI (npm run teste:banco).
-- Tudo roda numa transação que termina em ROLLBACK: nada fica gravado.
--
--   npx supabase db query -f scripts/testes-banco/avisos-ao-financeiro.sql
--
-- Usa as pessoas de teste `rls:*` (npm run rls:preparar). Cria como dono do banco um cliente, dois fornecedores de fora e
-- orçamentos cotados, aprova por aprovar_orcamento e confere: o valor de cada fornecedor na aprovação; informar_custo e
-- limpar_custo_manual (primeiro valor, repetido, mudado, zero, financeiro como autor, intérprete e destino sem etapa,
-- cancelado, recusas); salvar_cobranca_job (parcelas e base do vencimento, só quando o que vale muda);
-- salvar_financeiro_job (nota individual x cliente mensal); e o valor cotado no "Cliente aprovou". Se algo estiver
-- errado, o script para com "FALHOU: ..."; se tudo passar, devolve "tudo certo".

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

-- Os avisos novos (dos dois tipos) da pessoa desde a última leitura, como texto; "-" = nenhum.
create table public._t_vistos (id uuid primary key);
create function public._t_novos(p_pessoa uuid) returns text
language sql security definer set search_path = public as $$
  with novos as (
    select a.id,
      case when a.tipo = 'custo_informado'
        then concat_ws(' ', 'custo', a.dados ->> 'fornecedor_nome', a.valor::text, a.moeda::text, a.dados ->> 'mudou', e.etapa_cod)
        else concat_ws(' ', 'cobranca', a.dados::text, a.valor::text) end as linha
    from public.avisos a
    left join public.job_etapa_partes p on p.id = a.parte_id
    left join public.job_etapas e on e.id = p.etapa_id
    where a.pessoa_id = p_pessoa and a.tipo in ('custo_informado', 'cobranca_mudou')
      and not exists (select 1 from public._t_vistos v where v.id = a.id)
  ), marca as (
    insert into public._t_vistos select id from novos
  )
  select coalesce(string_agg(linha, ' | ' order by linha collate "C"), '-') from novos
$$;
-- Quantos avisos dos dois tipos há no job (todas as pessoas).
create function public._t_quantos(p_job uuid) returns integer language sql security definer set search_path = public as $$
  select count(*)::integer from public.avisos where job_id = p_job and tipo in ('custo_informado', 'cobranca_mudou')
$$;
create function public._t_ver_cobranca(p_job uuid) returns text language sql security definer set search_path = public as $$
  select public.job_cobranca_versao(p_job)
$$;
create function public._t_salva(p_job uuid, p_base public.base_vencimento, p_parcelas jsonb) returns jsonb
language plpgsql as $$
begin
  return public.salvar_cobranca_job(p_job, p_base, p_parcelas, public._t_ver_cobranca(p_job));
end $$;
grant execute on function public._t_uid(text), public._t_como(text), public._t_erra(text, text),
  public._t_igual(text, text, text), public._t_ver_cobranca(uuid),
  public._t_salva(uuid, public.base_vencimento, jsonb) to public;

-- O envio completo do pedido (as linhas como estão gravadas), como em mudanca-do-job.sql.
create function public._t_pedido(p_orc uuid) returns jsonb language sql as $$
  select (to_jsonb(o) - array['criado_em', 'atualizado_em']) || jsonb_build_object('opcoes', (
    select jsonb_agg((to_jsonb(op) - array['orcamento_id', 'criado_em', 'atualizado_em']) || jsonb_build_object('itens', (
      select coalesce(jsonb_agg((to_jsonb(i) - array['opcao_id', 'criado_em', 'atualizado_em']) || jsonb_build_object(
        'destinos', (select coalesce(jsonb_agg(to_jsonb(d) - array['item_id', 'criado_em', 'atualizado_em']
                                               order by d.ordem), '[]')
                     from public.orcamento_item_destinos d where d.item_id = i.id),
        'arquivos', (select coalesce(jsonb_agg(to_jsonb(a) - array['item_id', 'criado_em', 'atualizado_em']
                                               order by a.ordem), '[]')
                     from public.orcamento_item_arquivos a where a.item_id = i.id),
        'eventos', '[]'::jsonb) order by i.ordem), '[]')
      from public.orcamento_itens i where i.opcao_id = op.id)) order by op.numero)
    from public.orcamento_opcoes op where op.orcamento_id = o.id))
  from public.orcamentos o where o.id = p_orc
$$;

do $teste$
declare
  v_coord uuid;  v_com uuid;  v_fin uuid;  v_exec uuid;
  v_cli uuid := gen_random_uuid();
  v_a uuid;  v_b uuid;
  v_nfin integer;
  v_orc uuid := gen_random_uuid();  v_op uuid := gen_random_uuid();
  v_i1 uuid := gen_random_uuid();  v_i2 uuid := gen_random_uuid();  v_i3 uuid := gen_random_uuid();
  v_d1 uuid := gen_random_uuid();  v_d2 uuid := gen_random_uuid();  v_d3 uuid := gen_random_uuid();
  v_d4 uuid := gen_random_uuid();  v_d5 uuid := gen_random_uuid();
  v_pr1 uuid := gen_random_uuid();  v_pr2 uuid := gen_random_uuid();
  v_job uuid;  v_p1 uuid;  v_p2 uuid;
  v_orc2 uuid := gen_random_uuid();  v_op2 uuid := gen_random_uuid();  v_it2 uuid := gen_random_uuid();
  v_dx uuid := gen_random_uuid();  v_dy uuid := gen_random_uuid();  v_job2 uuid;  v_m uuid;  v_ped jsonb;
  v_copia jsonb;  v_nova jsonb;  v_res jsonb;  v_pag uuid;  v_antes integer;  v_f text;  v_txt text;
begin
  select id into v_coord from public.pessoas where id_legado = 'rls:coordenacao';
  select id into v_com from public.pessoas where id_legado = 'rls:comercial';
  select id into v_fin from public.pessoas where id_legado = 'rls:financeiro';
  select id into v_exec from public.pessoas where id_legado = 'rls:executor';
  if v_coord is null or v_com is null or v_fin is null or v_exec is null then
    raise exception 'FALHOU: pessoas de teste rls:* ausentes (npm run rls:preparar)';
  end if;
  select count(*) into v_nfin from unnest(public.pessoas_por_perfil('{financeiro}'));

  -- 0. Privilégios: as internas sem execute para ninguém; as seis recriadas seguem com o grant -----------------------------
  foreach v_f in array array[
      'public.avisar_custo_informado(uuid, uuid, uuid, numeric, public.moeda, boolean)',
      'public.copia_custos_cotados(jsonb)', 'public.avisar_custos_cotados(uuid, jsonb, jsonb)'] loop
    perform public._t_igual('interna sem grant ' || v_f, (has_function_privilege('authenticated', v_f, 'execute')
      or has_function_privilege('anon', v_f, 'execute') or has_function_privilege('service_role', v_f, 'execute'))::text, 'false');
  end loop;
  foreach v_f in array array[
      'public.aprovar_orcamento(uuid, uuid, jsonb, jsonb, numeric, timestamptz)',
      'public.aprovar_mudanca_do_job(uuid, jsonb, numeric, timestamptz)',
      'public.informar_custo(uuid, uuid, uuid, numeric, public.moeda)',
      'public.limpar_custo_manual(uuid, uuid, uuid, numeric, uuid)',
      'public.salvar_cobranca_job(uuid, public.base_vencimento, jsonb, text)',
      'public.salvar_financeiro_job(uuid, date, text, boolean, text, text, timestamptz)'] loop
    perform public._t_igual('grants mantidos ' || v_f, concat_ws(' ', has_function_privilege('authenticated', v_f, 'execute'),
      has_function_privilege('anon', v_f, 'execute'), has_function_privilege('service_role', v_f, 'execute')), 't f f');
  end loop;

  -- 1. Aprovação: o valor de cada fornecedor de fora cotado ou intérprete (passo 9) ----------------------------------------
  insert into public.clientes (id, nome, tipo) values (v_cli, 'T195 Cliente', 'pj');
  insert into public.pessoas (nome, tipo, funcao) values ('T195 A', 'EXT', 'Tradutor externo') returning id into v_a;
  insert into public.pessoas (nome, tipo, funcao) values ('T195 B', 'EXT', 'Tradutor externo') returning id into v_b;
  insert into public.orcamentos (id, numero_legado, cliente_id, moeda, consultor_id, prazo_tipo, prazo, condicao_pagamento)
    values (v_orc, 'T195-' || v_orc, v_cli, 'BRL', v_com, 'ideal', '2027-01-15', 'd3060');
  insert into public.orcamento_opcoes (id, orcamento_id, moeda, numero) values (v_op, v_orc, 'BRL', 1);
  insert into public.orcamento_itens (id, opcao_id, moeda, ordem, servico, idioma_origem) values
    (v_i1, v_op, 'BRL', 0, 'simples', 'pt'),
    (v_i2, v_op, 'BRL', 1, 'interpretacao', 'pt'),
    (v_i3, v_op, 'BRL', 2, 'apostilamento', 'pt');
  -- d1: cotada R$ 300; d2: cotada R$ 0; d3: sem cotação; d4: interpretação (A e um da equipe); d5: apostilamento R$ 80.
  insert into public.orcamento_item_destinos (id, item_id, moeda, ordem, idioma_destino, fornecedor_id, fornecedor_moeda,
      fornecedor_valor) values
    (v_d1, v_i1, 'BRL', 0, 'en', v_a, 'BRL', 300),
    (v_d2, v_i1, 'BRL', 1, 'es', v_b, 'BRL', 0),
    (v_d3, v_i1, 'BRL', 2, 'fr', null, null, null),
    (v_d4, v_i2, 'BRL', 0, 'en', null, 'BRL', null),
    (v_d5, v_i3, 'BRL', 0, 'en', v_b, 'BRL', 80);
  insert into public.orcamento_destino_profissionais (id, destino_id, moeda, ordem, pessoa_id, valor) values
    (v_pr1, v_d4, 'BRL', 0, v_a, 100),
    (v_pr2, v_d4, 'BRL', 1, v_exec, 50);
  perform public._t_como('coordenacao');
  v_res := public.aprovar_orcamento(v_orc, v_op, jsonb_build_array(
    jsonb_build_object('item_id', v_i1, 'destino_id', v_d1, 'cadeia', 1, 'ordem', 1, 'etapa_cod', 'TRD', 'executor_id', v_a),
    jsonb_build_object('item_id', v_i1, 'destino_id', v_d2, 'cadeia', 1, 'ordem', 2, 'etapa_cod', 'TRD'),
    jsonb_build_object('item_id', v_i1, 'destino_id', v_d3, 'cadeia', 1, 'ordem', 3, 'etapa_cod', 'TRD')),
    '{"prazo": "2027-01-15"}', 1000);
  reset role;
  v_job := (v_res ->> 'job_id')::uuid;
  perform public._t_igual('aprovação: um aviso por fornecedor e destino, com a etapa quando há parte dele',
    public._t_novos(v_fin),
    'custo T195 A 100.00 BRL false | custo T195 A 300.00 BRL false TRD | custo T195 B 0.00 BRL false | custo T195 B 80.00 BRL false');
  perform public._t_igual('aprovação: só o financeiro, um por pessoa', public._t_quantos(v_job)::text, (4 * v_nfin)::text);
  perform public._t_igual('aprovação: o aviso de aprovado continua um por pessoa',
    (select count(*)::text from public.avisos where job_id = v_job and tipo = 'aprovado'), v_nfin::text);
  perform public._t_igual('nenhum valor em dados',
    (select string_agg(distinct k, ',' order by k) from public.avisos a, jsonb_object_keys(a.dados) k
     where a.job_id = v_job and a.tipo = 'custo_informado'), 'fornecedor_nome,mudou');
  perform public._t_igual('FK da parte no aviso não trava retirar etapa (on delete set null)',
    (select confdeltype::text from pg_constraint where conrelid = 'public.avisos'::regclass and contype = 'f'
      and confrelid = 'public.job_etapa_partes'::regclass), 'n');

  -- 2. informar_custo e limpar_custo_manual --------------------------------------------------------------------------------
  select p.id into v_p1 from public.job_etapa_partes p join public.job_etapas e on e.id = p.etapa_id
  where e.job_id = v_job and e.destino_id = v_d1;
  select p.id into v_p2 from public.job_etapa_partes p join public.job_etapas e on e.id = p.etapa_id
  where e.job_id = v_job and e.destino_id = v_d2;
  update public.job_etapa_partes set executor_id = v_b where id = v_p2;
  v_txt := format('select public.informar_custo(p_parte_id => %L, p_valor => %%s, p_moeda => ''BRL'')', v_p1);

  perform public._t_como('coordenacao');
  execute format(v_txt, '650');
  reset role;
  perform public._t_igual('primeiro valor', public._t_novos(v_fin), 'custo T195 A 650.00 BRL false TRD');
  perform public._t_como('coordenacao');
  execute format(v_txt, '650');
  execute format(v_txt, '650.00');
  reset role;
  perform public._t_igual('o mesmo valor não avisa', public._t_novos(v_fin), '-');
  v_antes := public._t_quantos(v_job);
  perform public._t_como('comercial');
  perform public._t_erra(format(v_txt, '900'), '[42501]');
  reset role;
  perform public._t_como('executor');
  perform public._t_erra(format(v_txt, '900'), '[42501]');
  reset role;
  perform public._t_como('coordenacao');
  perform public._t_erra(format(v_txt, '-1'), 'maior ou igual a zero');
  reset role;
  perform public._t_igual('recusa não avisa', public._t_quantos(v_job)::text, v_antes::text);
  perform public._t_como('coordenacao');
  execute format(v_txt, '700');
  reset role;
  perform public._t_igual('valor mudado', public._t_novos(v_fin), 'custo T195 A 700.00 BRL true TRD');
  perform public._t_como('coordenacao');
  perform public.informar_custo(p_parte_id => v_p2, p_valor => 0, p_moeda => 'BRL');
  reset role;
  perform public._t_igual('zero também avisa', public._t_novos(v_fin), 'custo T195 B 0.00 BRL false TRD');

  v_antes := public._t_quantos(v_job);
  perform public._t_como('financeiro');
  execute format(v_txt, '710');
  reset role;
  perform public._t_igual('quem grava não recebe', public._t_novos(v_fin), '-');
  perform public._t_igual('os outros do financeiro recebem', public._t_quantos(v_job)::text, (v_antes + v_nfin - 1)::text);
  perform public._t_igual('coordenação, comercial e executor sem aviso',
    (select count(*)::text from public.avisos where job_id = v_job and tipo = 'custo_informado'
      and pessoa_id in (v_coord, v_com, v_exec)), '0');

  -- Voltar ao calculado (a cotação é de R$ 300).
  v_txt := format('select public.limpar_custo_manual(p_parte_id => %L, p_valor_calculado => 300)', v_p1);
  perform public._t_como('coordenacao');
  execute v_txt;
  reset role;
  perform public._t_igual('voltar ao calculado com outro valor', public._t_novos(v_fin), 'custo T195 A 300.00 BRL true TRD');
  perform public._t_como('coordenacao');
  execute v_txt;
  perform public.informar_custo(p_parte_id => v_p1, p_valor => 300, p_moeda => 'BRL');
  execute v_txt;
  reset role;
  perform public._t_igual('repetir, digitar o calculado e voltar: sem aviso', public._t_novos(v_fin), '-');

  -- Fornecedor trocado: o custo do anterior sai e o do novo é o primeiro dele.
  update public.job_etapa_partes set executor_id = v_b where id = v_p1;
  perform public._t_igual('trocar o executor não avisa', public._t_novos(v_fin), '-');
  perform public._t_como('coordenacao');
  perform public.informar_custo(p_parte_id => v_p1, p_valor => 300, p_moeda => 'BRL');
  reset role;
  perform public._t_igual('o valor do novo fornecedor', public._t_novos(v_fin), 'custo T195 B 300.00 BRL false TRD');

  -- Intérprete e serviço sem etapa (sem parte_id).
  update public.jobs set pronto_em = now(), pronto_por = v_coord where id = v_job;
  perform public._t_como('coordenacao');
  perform public.informar_custo(p_profissional_id => v_pr1, p_valor => 120, p_moeda => 'BRL');
  perform public.informar_custo(p_destino_id => v_d5, p_valor => 90, p_moeda => 'BRL');
  reset role;
  perform public._t_igual('intérprete e destino sem etapa', public._t_novos(v_fin),
    'custo T195 A 120.00 BRL false | custo T195 B 90.00 BRL false');

  -- Custo pago: recusado, sem aviso.
  insert into public.pagamentos_fornecedores (fornecedor_id, valor, moeda, data) values (v_b, 90, 'BRL', current_date)
    returning id into v_pag;
  update public.custos set pagamento_id = v_pag where destino_id = v_d5;
  perform public._t_como('coordenacao');
  perform public._t_erra(format('select public.informar_custo(p_destino_id => %L, p_valor => 95, p_moeda => ''BRL'')', v_d5),
    'Custo já pago não se altera.');
  reset role;
  perform public._t_igual('custo pago não avisa', public._t_novos(v_fin), '-');

  -- 3. salvar_cobranca_job (condição 30/60, R$ 1.000, cliente conta da entrega) ---------------------------------------------
  perform public._t_como('comercial');
  perform public._t_salva(v_job, null, null);
  perform public._t_salva(v_job, 'entrega', null);
  perform public._t_salva(v_job, null, '[{"dias": 30, "valor": "500.00"}, {"dias": 60, "valor": "500.00"}]');
  reset role;
  perform public._t_igual('o mesmo resultado não avisa (padrão e base do cliente)', public._t_novos(v_fin), '-');
  perform public._t_como('comercial');
  perform public._t_salva(v_job, 'nota', '[{"dias": 30, "valor": "500.00"}, {"dias": 60, "valor": "500.00"}]');
  reset role;
  perform public._t_igual('só o vencimento', public._t_novos(v_fin), 'cobranca {"vencimento": "nota"}');
  perform public._t_como('coordenacao');
  perform public._t_salva(v_job, 'nota',
    '[{"dias": 30, "valor": "400.00"}, {"dias": 60, "valor": "300.00"}, {"dias": 90, "valor": "300.00"}]');
  reset role;
  perform public._t_igual('só as parcelas', public._t_novos(v_fin), 'cobranca {"parcelas": [30, 60, 90]}');
  perform public._t_como('coordenacao');
  perform public._t_salva(v_job, 'nota',
    '[{"dias": 30, "valor": "300.00"}, {"dias": 60, "valor": "400.00"}, {"dias": 90, "valor": "300.00"}]');
  reset role;
  perform public._t_igual('só os valores das parcelas', public._t_novos(v_fin), 'cobranca {"parcelas": [30, 60, 90]}');
  v_antes := public._t_quantos(v_job);
  perform public._t_como('coordenacao');
  perform public._t_erra(format('select public._t_salva(%L, null, ''[{"dias": 30, "valor": "1.00"}]'')', v_job),
    'A soma das parcelas');
  perform public._t_erra(format('select public.salvar_cobranca_job(%L, null, null, ''velha'')', v_job), '[PT409]');
  reset role;
  perform public._t_como('executor');
  perform public._t_erra(format('select public._t_salva(%L, null, null)', v_job), '[42501]');
  reset role;
  perform public._t_igual('recusa da cobrança não avisa', public._t_quantos(v_job)::text, v_antes::text);
  perform public._t_como('coordenacao');
  perform public._t_salva(v_job, null, '[{"dias": 30, "valor": "1000.00"}]');
  reset role;
  perform public._t_igual('parcelas e vencimento num aviso só', public._t_novos(v_fin),
    'cobranca {"parcelas": [30], "vencimento": "entrega"}');
  perform public._t_como('financeiro');
  perform public._t_salva(v_job, null, null);
  reset role;
  perform public._t_igual('cobrança: quem grava não recebe', public._t_novos(v_fin), '-');

  -- 4. salvar_financeiro_job (nota individual x cliente mensal) -------------------------------------------------------------
  perform public._t_como('coordenacao');
  perform public.salvar_financeiro_job(v_job, '2027-02-01', 'PC-1', false, 'observação', null);
  reset role;
  perform public._t_igual('sem mudar o tipo de nota não avisa', public._t_novos(v_fin), '-');
  perform public._t_como('comercial');
  perform public.salvar_financeiro_job(v_job, '2027-02-01', 'PC-1', true, 'observação', null);
  reset role;
  perform public._t_igual('passou para cliente mensal', public._t_novos(v_fin), 'cobranca {"faturamento": "mensal"}');
  perform public._t_como('comercial');
  perform public.salvar_financeiro_job(v_job, null, null, true, null, null);
  reset role;
  perform public._t_igual('continua mensal: sem aviso', public._t_novos(v_fin), '-');
  perform public._t_como('coordenacao');
  perform public.salvar_financeiro_job(v_job, null, null, null, null, null);
  reset role;
  perform public._t_igual('voltou à nota individual', public._t_novos(v_fin), 'cobranca {"faturamento": "nota"}');

  -- 5. Job cancelado: o custo continua avisando ----------------------------------------------------------------------------
  update public.jobs set cancelado_em = now(), motivo_cancelamento = 'teste' where id = v_job;
  perform public._t_como('coordenacao');
  perform public.informar_custo(p_profissional_id => v_pr1, p_valor => 130, p_moeda => 'BRL');
  reset role;
  perform public._t_igual('job cancelado: o custo avisa', public._t_novos(v_fin), 'custo T195 A 130.00 BRL true');

  -- 6. "Cliente aprovou": o que entra com cotação avisa; o que já estava, não -----------------------------------------------
  insert into public.orcamentos (id, numero_legado, cliente_id, moeda, consultor_id, prazo_tipo, prazo)
    values (v_orc2, 'T195M-' || v_orc2, v_cli, 'BRL', v_com, 'ideal', '2027-01-15');
  insert into public.orcamento_opcoes (id, orcamento_id, moeda, numero) values (v_op2, v_orc2, 'BRL', 1);
  insert into public.orcamento_itens (id, opcao_id, moeda, ordem, servico, idioma_origem, quantidade_arquivos)
    values (v_it2, v_op2, 'BRL', 0, 'simples', 'en', 1);
  insert into public.orcamento_item_destinos (id, item_id, moeda, ordem, idioma_destino, preco_unitario, fornecedor_id,
    fornecedor_moeda, fornecedor_valor) values (v_dx, v_it2, 'BRL', 0, 'es', 0.1, v_a, 'BRL', 200);
  insert into public.orcamento_item_arquivos (item_id, ordem, nome) values (v_it2, 0, 'doc.pdf');
  perform public._t_como('coordenacao');
  v_res := public.aprovar_orcamento(v_orc2, v_op2, jsonb_build_array(
    jsonb_build_object('item_id', v_it2, 'destino_id', v_dx, 'cadeia', 1, 'ordem', 1, 'etapa_cod', 'TRD', 'executor_id', v_a)),
    '{"prazo": "2027-01-15"}', 300);
  reset role;
  v_job2 := (v_res ->> 'job_id')::uuid;
  perform public._t_igual('segundo job: aprovação', public._t_novos(v_fin), 'custo T195 A 200.00 BRL false TRD');

  v_ped := public._t_pedido(v_orc2);
  v_ped := jsonb_set(v_ped, '{opcoes,0,itens,0,destinos}', (v_ped #> '{opcoes,0,itens,0,destinos}') || jsonb_build_array(
    (v_ped #> '{opcoes,0,itens,0,destinos,0}') || jsonb_build_object('id', v_dy, 'ordem', 1, 'idioma_destino', 'fr',
      'fornecedor_id', v_b, 'fornecedor_valor', '120.00')));
  perform public._t_como('comercial');
  v_res := public.guardar_mudanca_do_job(v_job2, v_ped, 450,
    (select atualizado_em from public.orcamentos where id = v_orc2));
  reset role;
  v_m := (v_res ->> 'mudanca_id')::uuid;
  perform public._t_igual('guardar a mudança não avisa', public._t_novos(v_fin), '-');
  perform public._t_como('comercial');
  perform public.aprovar_mudanca_do_job(v_m, jsonb_build_array(jsonb_build_object('item_id', v_it2, 'destino_id', v_dy,
      'etapa_cod', 'TRD', 'cadeia', 1, 'depois_do_item_id', v_it2, 'executor_id', v_b)), 450,
    (select atualizado_em from public.job_mudancas where id = v_m));
  reset role;
  perform public._t_igual('"Cliente aprovou": só o valor cotado que entrou', public._t_novos(v_fin),
    'custo T195 B 120.00 BRL false TRD');
  perform public._t_igual('"Cliente aprovou": o aviso do valor do job continua um por pessoa',
    (select count(*)::text from public.avisos where job_id = v_job2 and tipo = 'job_valor_mudou' and pessoa_id = v_fin), '1');

  -- Comparação das cópias: valor cotado diferente = "mudou"; valor informado à mão vale no lugar da cotação.
  select orcamento_aprovado into v_copia from public.jobs where id = v_job2;
  v_nova := jsonb_set(v_copia, '{opcoes,0,itens,0,destinos,0,fornecedor_valor}', '250');
  perform public.avisar_custos_cotados(v_job2, v_copia, v_copia);
  perform public._t_igual('cópias iguais: nada', public._t_novos(v_fin), '-');
  perform public.avisar_custos_cotados(v_job2, v_copia, v_nova);
  perform public._t_igual('cotação mudou', public._t_novos(v_fin), 'custo T195 A 250.00 BRL true TRD');
  perform public._t_como('coordenacao');
  perform public.informar_custo(p_parte_id => (
    select p.id from public.job_etapa_partes p join public.job_etapas e on e.id = p.etapa_id
    where e.job_id = v_job2 and e.destino_id = v_dx), p_valor => 210, p_moeda => 'BRL');
  reset role;
  perform public._t_igual('valor à mão', public._t_novos(v_fin), 'custo T195 A 210.00 BRL false TRD');
  perform public.avisar_custos_cotados(v_job2, v_copia, v_nova);
  perform public._t_igual('com valor à mão, a cotação não avisa', public._t_novos(v_fin), '-');

  -- Cotado trocado na alocação: não há o que pagar a ele. Sem ninguém na parte, a cotação volta a avisar.
  select p.id into v_p2 from public.job_etapa_partes p join public.job_etapas e on e.id = p.etapa_id
  where e.job_id = v_job2 and e.destino_id = v_dy;
  v_nova := jsonb_set(v_copia, '{opcoes,0,itens,0,destinos,1,fornecedor_valor}', '150');
  update public.job_etapa_partes set executor_id = v_a where id = v_p2;
  perform public.avisar_custos_cotados(v_job2, v_copia, v_nova);
  perform public._t_igual('fornecedor trocado na alocação: a cotação não avisa', public._t_novos(v_fin), '-');
  update public.job_etapa_partes set executor_id = null where id = v_p2;
  perform public.avisar_custos_cotados(v_job2, v_copia, v_nova);
  perform public._t_igual('parte sem executor: avisa, sem a etapa', public._t_novos(v_fin), 'custo T195 B 150.00 BRL true');
end $teste$;

select 'tudo certo' as resultado;

rollback;
