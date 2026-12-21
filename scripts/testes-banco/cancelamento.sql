-- Teste de comportamento do cancelamento do job (T-77, parte B1) contra o banco descartável do CI (npm run teste:banco).
-- Tudo roda numa transação que termina em ROLLBACK: nada fica gravado.
--
--   npx supabase db query -f scripts/testes-banco/cancelamento.sql
--
-- Usa as pessoas de teste `rls:*` (npm run rls:preparar). Cria como dono do banco cliente, orçamentos e jobs, e confere:
-- privilégios, perfis (R1), cada recusa de estado (R2), o que fica gravado e o que NÃO muda (R3, R5), o motivo opcional,
-- o clique repetido, o stand by e o pedido de prazo encerrados (R4), os avisos (R9), o estorno em job cancelado (R8) e o
-- fechamento do stand by ao desfazer a aprovação. Se algo estiver errado, o script para com "FALHOU: ..."; se tudo
-- passar, devolve "tudo certo".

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
create function public._t_avisos(p_job uuid, p_pessoa uuid) returns text
language sql security definer set search_path = public as $$
  select count(*)::text from public.avisos where job_id = p_job and tipo = 'job_cancelado' and pessoa_id = p_pessoa
$$;
create function public._t_texto_aviso(p_job uuid, p_pessoa uuid) returns text
language sql security definer set search_path = public as $$
  select coalesce(string_agg(texto, '|'), '-') from public.avisos
  where job_id = p_job and tipo = 'job_cancelado' and pessoa_id = p_pessoa
$$;
-- "numero cancelado motivo": o que o cancelamento deixa no job.
create function public._t_job_cancelado(p_job uuid) returns text language sql security definer set search_path = public as $$
  select concat_ws('|', numero, (cancelado_em is not null)::text, coalesce(motivo_cancelamento, '-'),
    (aprovacao_desfeita_em is not null)::text) from public.jobs where id = p_job
$$;
-- O que não pode mudar com o cancelamento: etapas vivas, partes, recebimentos em vigor, notas em vigor e custos.
create function public._t_intacto(p_job uuid) returns text language sql security definer set search_path = public as $$
  select concat_ws('|',
    (select count(*) from public.job_etapas e where e.job_id = p_job and e.desfeita_em is null and e.removida_em is null),
    (select count(*) from public.job_etapa_partes p join public.job_etapas e on e.id = p.etapa_id where e.job_id = p_job),
    (select count(*) from public.recebimentos r where r.job_id = p_job and r.estornado_em is null),
    (select count(*) from public.documento_fiscal_jobs v join public.documentos_fiscais d on d.id = v.documento_fiscal_id
      where v.job_id = p_job and d.estornado_em is null),
    (select count(*) from public.custos c where c.job_id = p_job))
$$;
grant execute on function public._t_uid(text), public._t_como(text), public._t_erra(text, text),
  public._t_igual(text, text, text), public._t_avisos(uuid, uuid), public._t_texto_aviso(uuid, uuid),
  public._t_job_cancelado(uuid), public._t_intacto(uuid) to public;

-- Job num orçamento novo, em reais, com uma TRD de uma parte do executor (concluída ou não).
create function public._t_job(p_numero integer, p_cli uuid, p_consultor uuid, p_exec uuid, p_concluida boolean default false)
returns uuid language plpgsql as $$
declare
  v_orc uuid := gen_random_uuid(); v_op uuid := gen_random_uuid(); v_it uuid := gen_random_uuid();
  v_de uuid := gen_random_uuid(); v_job uuid := gen_random_uuid(); v_e uuid := gen_random_uuid();
begin
  insert into public.orcamentos (id, numero_legado, cliente_id, moeda, consultor_id)
    values (v_orc, 'T77-' || v_orc, p_cli, 'BRL', p_consultor);
  insert into public.orcamento_opcoes (id, orcamento_id, moeda, numero) values (v_op, v_orc, 'BRL', 1);
  insert into public.orcamento_itens (id, opcao_id, moeda, ordem, servico) values (v_it, v_op, 'BRL', 0, 'simples');
  insert into public.orcamento_item_destinos (id, item_id, moeda, ordem, preco_unitario) values (v_de, v_it, 'BRL', 0, 0.1);
  insert into public.jobs (id, orcamento_id, opcao_id, numero, orcamento_aprovado) values (
    v_job, v_orc, v_op, p_numero,
    jsonb_build_object('moeda', 'BRL', 'valor', '250.00',
      'orcamento', jsonb_build_object('condicao_pagamento', 'd30', 'documento_fiscal', 'nf'),
      'cliente', jsonb_build_object('tipo', 'pj'))
  );
  insert into public.job_etapas (id, job_id, item_id, destino_id, cadeia, ordem, etapa_cod)
    values (v_e, v_job, v_it, v_de, 1, 1, 'TRD');
  insert into public.job_etapa_partes (etapa_id, numero, executor_id, concluida_em)
    values (v_e, 1, p_exec, case when p_concluida then now() end);
  return v_job;
end $$;

do $teste$
declare
  v_coord uuid;  v_com uuid;  v_exec uuid;  v_fin uuid;
  v_cli uuid := gen_random_uuid();
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  v_a uuid;  v_b uuid;  v_c uuid;  v_d uuid;  v_e uuid;  v_j uuid;
  v_nota uuid;  v_rec uuid;  v_per uuid;
  v_versao timestamptz;
  v_r jsonb;
  v_txt text;
  v_f text;
  v_n integer := 998500;
begin
  select id into v_coord from public.pessoas where id_legado = 'rls:coordenacao';
  select id into v_com from public.pessoas where id_legado = 'rls:comercial';
  select id into v_exec from public.pessoas where id_legado = 'rls:executor';
  select id into v_fin from public.pessoas where id_legado = 'rls:financeiro';
  if v_coord is null or v_com is null or v_exec is null then
    raise exception 'FALHOU: pessoas de teste rls:* ausentes (npm run rls:preparar)';
  end if;

  -- 0. Privilégios ---------------------------------------------------------------------------------------------------
  v_f := 'public.cancelar_job(uuid, text, integer, timestamptz)';
  perform public._t_igual('authenticated executa ' || v_f, has_function_privilege('authenticated', v_f, 'execute')::text, 'true');
  perform public._t_igual('anon não executa ' || v_f, has_function_privilege('anon', v_f, 'execute')::text, 'false');
  perform public._t_igual('service_role não executa ' || v_f, has_function_privilege('service_role', v_f, 'execute')::text, 'false');

  insert into public.clientes (id, nome, tipo) values (v_cli, 'T77 Cliente', 'pj');

  -- 1. Quem cancela (R1, T-164): só o comercial. Coordenação, financeiro, executor e login desativado recebem 42501 antes de
  -- ler o job ----------------------------------------------------------------------------------------------------------------
  v_a := public._t_job(v_n + 1, v_cli, v_com, v_exec);
  foreach v_txt in array array['coordenacao', 'financeiro', 'executor', 'inativo'] loop
    perform public._t_como(v_txt);
    perform public._t_erra(format('select public.cancelar_job(%L)', v_a), '[42501]');
    perform public._t_erra(format('select public.cancelar_job(%L)', gen_random_uuid()), '[42501]');
    reset role;
  end loop;
  perform public._t_igual('nada mudou depois das recusas', public._t_job_cancelado(v_a), (v_n + 1) || '|false|-|false');
  perform public._t_como('comercial');
  perform public._t_erra(format('select public.cancelar_job(%L)', gen_random_uuid()), 'Job não encontrado.');
  reset role;

  -- 2. Comercial cancela, com motivo: nada se apaga e nada financeiro é criado (R3, R5) ---------------------------------
  insert into public.recebimentos (job_id, valor, moeda, data, forma_pagamento)
    values (v_a, 100, 'BRL', v_hoje, 'boleto') returning id into v_rec;
  insert into public.documentos_fiscais (cliente_id, tipo, numero, emissao, valor, moeda)
    values (v_cli, 'nf', 'T77-1', v_hoje, 250, 'BRL') returning id into v_nota;
  insert into public.documento_fiscal_jobs (documento_fiscal_id, job_id, valor, moeda) values (v_nota, v_a, 250, 'BRL');
  perform public._t_igual('antes: 1 etapa, 1 parte, 1 recebimento, 1 nota, 0 custos', public._t_intacto(v_a), '1|1|1|1|0');
  select atualizado_em into v_versao from public.jobs where id = v_a;

  perform public._t_como('comercial');
  v_r := public.cancelar_job(v_a, '  cliente desistiu  ', null, v_versao);
  reset role;
  perform public._t_igual('A cancelado: o número fica, motivo sem as sobras', public._t_job_cancelado(v_a),
    (v_n + 1) || '|true|cliente desistiu|false');
  perform public._t_igual('A: resposta sem stand by, com avisos',
    concat_ws(' ', ((v_r ->> 'cancelado_em') is not null)::text, v_r ->> 'standby_encerrado', ((v_r ->> 'avisos_criados')::integer > 0)::text),
    'true false true');
  perform public._t_igual('A: nada financeiro nem de etapa mudou', public._t_intacto(v_a), '1|1|1|1|0');

  -- Clique repetido (tela velha, com a versão de antes): recusa pela frase, não pela versão, e não grava de novo.
  perform public._t_como('comercial');
  perform public._t_erra(format('select public.cancelar_job(%L, null, null, %L)', v_a, v_versao), 'Este job foi cancelado.');
  perform public._t_erra(format('select public.cancelar_job(%L)', v_a), 'Este job foi cancelado.');
  reset role;
  perform public._t_igual('A: segundo clique não mudou o motivo', public._t_job_cancelado(v_a),
    (v_n + 1) || '|true|cliente desistiu|false');

  -- 3. Estorno continua valendo em job cancelado (R8) ----------------------------------------------------------------------
  perform public._t_como('coordenacao');
  perform public.estornar_recebimento(v_rec, 'devolvido ao cliente');
  reset role;
  perform public._t_igual('A: recebimento estornado em job cancelado', public._t_intacto(v_a), '1|1|0|1|0');

  -- 4. Outras recusas de estado (R2) --------------------------------------------------------------------------------------------
  v_b := public._t_job(v_n + 2, v_cli, v_com, v_exec, true);
  update public.jobs set liberado_em = now() where id = v_b;
  v_c := public._t_job(v_n + 3, v_cli, v_com, v_exec);
  perform public._t_como('coordenacao');
  perform public.desfazer_aprovacao(v_c);
  reset role;
  perform public._t_como('comercial');
  perform public._t_erra(format('select public.cancelar_job(%L)', v_b), 'Este job já foi liberado ao cliente.');
  perform public._t_erra(format('select public.cancelar_job(%L)', v_c), 'Este job não está mais ativo.');
  reset role;
  perform public._t_igual('B liberado segue sem cancelamento', public._t_job_cancelado(v_b), (v_n + 2) || '|false|-|false');

  -- 5. A coordenação não cancela, nem em job dela; o comercial cancela sem motivo; versão velha é recusada (PT409) ----------------
  v_d := public._t_job(v_n + 4, v_cli, v_coord, v_exec);
  perform public._t_como('coordenacao');
  perform public._t_erra(format('select public.cancelar_job(%L)', v_d), '[42501]');
  reset role;
  perform public._t_igual('D segue ativo depois da recusa à coordenação', public._t_job_cancelado(v_d), (v_n + 4) || '|false|-|false');
  perform public._t_como('comercial');
  perform public._t_erra(format('select public.cancelar_job(%L, null, null, %L)', v_d, now() - interval '1 day'), '[PT409]');
  v_r := public.cancelar_job(v_d, '   ');
  reset role;
  perform public._t_igual('D cancelado pelo comercial sem motivo', public._t_job_cancelado(v_d), (v_n + 4) || '|true|-|false');

  -- 6. Stand by aberto e pedido de prazo pendente: encerrados na mesma transação (R4) -----------------------------------------------
  v_e := public._t_job(v_n + 5, v_cli, v_com, v_exec);
  update public.jobs set prazo = v_hoje + 5, prazo_cliente = v_hoje + 7 where id = v_e;
  insert into public.standby_periodos (job_id, inicio, motivo) values (v_e, v_hoje - 4, 'teste') returning id into v_per;
  insert into public.prazo_historico (job_id, de_data, para_data, motivo, origem, situacao, solicitado_por, campo)
    values (v_e, null, v_hoje + 30, 'pedido de teste', 'pedido', 'pendente', v_coord, 'cliente');
  perform public._t_como('comercial');
  perform public._t_erra(format('select public.cancelar_job(%L)', v_e), 'informe os dias úteis parados');
  perform public._t_erra(format('select public.cancelar_job(%L, null, -1)', v_e), 'Dados inválidos (stand by).');
  perform public._t_erra(format('select public.cancelar_job(%L, null, 5)', v_e), 'Dados inválidos (stand by).');
  perform public._t_igual('recusas não gravaram nada', public._t_job_cancelado(v_e), (v_n + 5) || '|false|-|false');
  v_r := public.cancelar_job(v_e, null, 2);
  reset role;
  perform public._t_igual('E: stand by encerrado', v_r ->> 'standby_encerrado', 'true');
  perform public._t_igual('E: período fechado hoje com os dias da tela, sem adiamento',
    (select concat_ws(' ', (fim = v_hoje)::text, dias_uteis_parados, (encerrado_por = v_com)::text,
       (prorrogacao_aplicada_em is null)::text) from public.standby_periodos where id = v_per), 'true 2 true true');
  perform public._t_igual('E: prazos intactos',
    (select concat_ws(' ', (prazo = v_hoje + 5)::text, (prazo_cliente = v_hoje + 7)::text) from public.jobs where id = v_e),
    'true true');
  perform public._t_igual('E: o pedido pendente ficou recusado, sem aviso de prazo',
    (select concat_ws('|', situacao, motivo_resposta, (respondido_por = v_com)::text, (respondido_em is not null)::text,
      (select count(*) from public.avisos a where a.job_id = v_e and a.tipo in ('prazo_pedido', 'prazo_resposta')))
     from public.prazo_historico where job_id = v_e and origem = 'pedido'), 'recusado|Job cancelado.|true|true|0');

  -- 7. Avisos (R9): sem dinheiro; quem cancelou não é avisado; executor com parte aberta é; nota manda conferir --------------------------
  -- Job A (comercial cancelou, com recebimento e nota em vigor): coordenação e financeiro avisados com "valor a devolver
  -- e nota a conferir"; o executor (parte aberta) com o texto simples.
  perform public._t_igual('A: quem cancelou não recebe', public._t_avisos(v_a, v_com), '0');
  perform public._t_igual('A: coordenação avisada, com a nota', public._t_texto_aviso(v_a, v_coord),
    'Job cancelado: há valor recebido a devolver e nota emitida a conferir.');
  perform public._t_igual('A: executor com parte aberta avisado, texto simples', public._t_texto_aviso(v_a, v_exec),
    'Job cancelado.');
  if v_fin is not null then
    perform public._t_igual('A: financeiro avisado', public._t_avisos(v_a, v_fin), '1');
  end if;
  perform public._t_igual('A: os avisos não levam valor',
    (select count(*)::text from public.avisos where job_id = v_a and tipo = 'job_cancelado' and (valor is not null or moeda is not null)),
    '0');
  -- Job D (comercial cancelou, sem nota): a coordenação é avisada, o comercial (quem cancelou) não; texto simples.
  perform public._t_igual('D: coordenação avisada, texto simples', public._t_texto_aviso(v_d, v_coord), 'Job cancelado.');
  perform public._t_igual('D: quem cancelou não recebe', public._t_avisos(v_d, v_com), '0');
  -- Parte concluída não gera aviso ao executor.
  v_j := public._t_job(v_n + 6, v_cli, v_com, v_exec, true);
  perform public._t_como('comercial');
  perform public.cancelar_job(v_j);
  reset role;
  perform public._t_igual('parte concluída: executor sem aviso', public._t_avisos(v_j, v_exec), '0');

  -- 8. Desfazer a aprovação também encerra o stand by, com zero dia parado (revisão da T-84) -----------------------------------------
  v_j := public._t_job(v_n + 7, v_cli, v_com, v_exec);
  update public.jobs set prazo = v_hoje + 5 where id = v_j;
  insert into public.standby_periodos (job_id, inicio, motivo) values (v_j, v_hoje - 3, 'teste') returning id into v_per;
  perform public._t_como('coordenacao');
  perform public.desfazer_aprovacao(v_j);
  reset role;
  perform public._t_igual('stand by encerrado ao desfazer a aprovação',
    (select concat_ws(' ', (fim = v_hoje)::text, dias_uteis_parados, (encerrado_por = v_coord)::text)
     from public.standby_periodos where id = v_per), 'true 0 true');
  perform public._t_igual('prazo do job desfeito não andou',
    (select (prazo = v_hoje + 5)::text from public.jobs where id = v_j), 'true');

  -- 9. Auditoria ----------------------------------------------------------------------------------------------------------------------
  perform public._t_igual('cancelamento auditado',
    (select (count(*) > 0)::text from public.auditoria where contexto like 'cancelamento:%'), 'true');

  set constraints all immediate;
end $teste$;

select 'tudo certo' as resultado;

rollback;
