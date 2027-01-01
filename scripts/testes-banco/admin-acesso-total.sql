-- Teste do acesso total do admin (T-199) contra o banco descartável do CI (npm run teste:banco).
-- Tudo roda numa transação que termina em ROLLBACK: nada fica gravado.
--
--   npx supabase db query -f scripts/testes-banco/admin-acesso-total.sql
--
-- Usa as pessoas de teste `rls:*` (npm run rls:preparar). Dentro da transação, `rls:coordenacao` vira o único admin e
-- `rls:inativo` vira uma coordenação comum (ativa, sem a marca). Confere as seis ações que a coordenação não faz (liberar
-- job de cliente que não é dela, cancelar, mudar os dois prazos, responder ao pedido de prazo, baixa sem nota): dão certo
-- para o admin; são recusadas, com as mesmas frases, à coordenação comum e aos outros perfis; cada trava de integridade
-- recusa também o admin; os avisos chegam ao comercial; a nota emitida por admin ainda avisa o financeiro; tirada a marca
-- ou desativado o login, a chamada seguinte já é recusada. Se algo estiver errado, o script para com "FALHOU: ..."; se
-- tudo passar, devolve "tudo certo".

begin;

create function public._t_uid(p text) returns uuid language sql security definer set search_path = public as $$
  select user_id from public.pessoas where id_legado = 'rls:' || p
$$;
create function public._t_pid(p text) returns uuid language sql security definer set search_path = public as $$
  select id from public.pessoas where id_legado = 'rls:' || p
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
-- As chamadas, como texto (para _t_erra).
create function public._t_lib(p_job uuid, p_dias integer default null) returns text language sql as $$
  select format('select public.liberar_job(%L, %L)', p_job, p_dias)
$$;
create function public._t_can(p_job uuid, p_dias integer default null, p_versao timestamptz default null)
returns text language sql as $$
  select format('select public.cancelar_job(%L, null, %L, %L)', p_job, p_dias, p_versao)
$$;
create function public._t_alt(p_job uuid, p_de date, p_para date, p_motivo text default 'teste') returns text language sql as $$
  select format('select public.alterar_prazo_cliente(%L, %L, %L, %L)', p_job, p_de, p_para, p_motivo)
$$;
create function public._t_ent(p_job uuid, p_de date, p_para date, p_motivo text default 'teste') returns text language sql as $$
  select format('select public.alterar_prazo_entrega(%L, %L, %L, %L)', p_job, p_de, p_para, p_motivo)
$$;
create function public._t_resp(p_pedido uuid, p_autorizar boolean) returns text language sql as $$
  select format('select public.responder_prazo_cliente(%L, %L)', p_pedido, p_autorizar)
$$;
create function public._t_bai(p_job uuid) returns text language sql as $$
  select format('select public.dar_baixa_sem_nota(%L, %L, %L)', p_job, (now() at time zone 'America/Sao_Paulo')::date,
    'transferencia_pix')
$$;
-- Avisos do tipo naquele job, por login, na ordem: admin, coordenação comum, comercial, financeiro.
create function public._t_avisos(p_job uuid, p_tipo text) returns text
language sql security definer set search_path = public as $$
  select string_agg((select count(*) from public.avisos a
    where a.job_id = p_job and a.tipo::text = p_tipo and a.pessoa_id = public._t_pid(l.login))::text, ' ' order by l.n)
  from (values (1, 'coordenacao'), (2, 'inativo'), (3, 'comercial'), (4, 'financeiro')) as l(n, login)
$$;
-- Os marcos e os prazos do job: "liberado cancelado entrega cliente" (prazos em dias a partir de hoje).
create function public._t_job_hoje(p_job uuid) returns text language sql security definer set search_path = public as $$
  select concat_ws(' ', (liberado_em is not null)::text, (cancelado_em is not null)::text,
    coalesce((prazo - (now() at time zone 'America/Sao_Paulo')::date)::text, '-'),
    coalesce((prazo_cliente - (now() at time zone 'America/Sao_Paulo')::date)::text, '-'))
  from public.jobs where id = p_job
$$;
grant execute on function public._t_uid(text), public._t_pid(text), public._t_como(text), public._t_erra(text, text),
  public._t_igual(text, text, text), public._t_lib(uuid, integer), public._t_can(uuid, integer, timestamptz),
  public._t_alt(uuid, date, date, text), public._t_ent(uuid, date, date, text), public._t_resp(uuid, boolean),
  public._t_bai(uuid), public._t_avisos(uuid, text), public._t_job_hoje(uuid) to public;

-- Job do comercial num orçamento novo, em reais, com uma TRD de uma parte do executor (concluída ou não), entrega em 10
-- dias e prazo ao cliente em 12. O cliente não é "atendido por" ninguém: o job não é da coordenação.
create function public._t_job(
  p_numero integer, p_cli uuid, p_concluida boolean default false, p_liberado boolean default false,
  p_tipo text default 'pj', p_valor text default '1000.00', p_previa boolean default false
) returns uuid language plpgsql as $$
declare
  v_orc uuid := gen_random_uuid(); v_op uuid := gen_random_uuid(); v_it uuid := gen_random_uuid();
  v_de uuid := gen_random_uuid(); v_job uuid := gen_random_uuid(); v_e uuid := gen_random_uuid();
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  insert into public.orcamentos (id, numero_legado, cliente_id, moeda, consultor_id, previa)
    values (v_orc, 'T199-' || v_orc, p_cli, 'BRL', public._t_pid('comercial'), p_previa);
  insert into public.orcamento_opcoes (id, orcamento_id, moeda, numero) values (v_op, v_orc, 'BRL', 1);
  insert into public.orcamento_itens (id, opcao_id, moeda, ordem, servico) values (v_it, v_op, 'BRL', 0, 'simples');
  insert into public.orcamento_item_destinos (id, item_id, moeda, ordem, preco_unitario) values (v_de, v_it, 'BRL', 0, 0.1);
  insert into public.jobs (id, orcamento_id, opcao_id, numero, prazo_tipo, prazo, prazo_hora, prazo_cliente, orcamento_aprovado)
  values (v_job, v_orc, v_op, p_numero, 'fatal', v_hoje + 10, '18:00', v_hoje + 12,
    jsonb_build_object('moeda', 'BRL', 'valor', p_valor,
      'orcamento', jsonb_build_object('condicao_pagamento', 'd30', 'documento_fiscal', 'nf'),
      'cliente', jsonb_build_object('tipo', p_tipo)));
  insert into public.job_etapas (id, job_id, item_id, destino_id, cadeia, ordem, etapa_cod)
    values (v_e, v_job, v_it, v_de, 1, 1, 'TRD');
  insert into public.job_etapa_partes (etapa_id, numero, executor_id, concluida_em)
    values (v_e, 1, public._t_pid('executor'), case when p_concluida or p_liberado then now() end);
  if p_liberado then
    update public.jobs set pronto_em = now(), liberado_em = now() where id = v_job;
  end if;
  return v_job;
end $$;

do $teste$
declare
  v_adm uuid := public._t_pid('coordenacao');      -- o admin
  v_c2  uuid := public._t_pid('inativo');          -- coordenação comum, sem a marca
  v_com uuid := public._t_pid('comercial');
  v_fin uuid := public._t_pid('financeiro');
  v_cli uuid := gen_random_uuid();
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  v_n integer := 997100;
  v_a uuid;  v_b uuid;  v_c uuid;  v_d uuid;  v_e uuid;  v_j uuid;
  v_lib uuid;  v_canc uuid;  v_desf uuid;  v_par uuid;
  v_ped public.prazo_historico;
  v_linha public.prazo_historico;
  v_r jsonb;
  v_f text;
  v_txt text;
begin
  if v_adm is null or v_c2 is null or v_com is null or v_fin is null or public._t_pid('executor') is null then
    raise exception 'FALHOU: pessoas de teste rls:* ausentes (npm run rls:preparar)';
  end if;
  perform set_config('request.jwt.claims', '', true);

  -- 0. Preparação (dono do banco): v_adm é o único admin; v_c2 é coordenação ativa sem a marca --------------------------
  update public.pessoas set ativo = true, perfil = 'coordenacao', login_desativado_em = null where id = v_c2;
  update public.pessoas set admin = true where id = v_adm;
  update public.pessoas set admin = false where admin and id <> v_adm;
  insert into public.clientes (id, nome, tipo) values (v_cli, 'T199 Cliente', 'pj');

  foreach v_f in array array['public.liberar_job(uuid, integer)', 'public.cancelar_job(uuid, text, integer, timestamptz)',
      'public.alterar_prazo_cliente(uuid, date, date, text)', 'public.alterar_prazo_entrega(uuid, date, date, text)',
      'public.responder_prazo_cliente(uuid, boolean, text)', 'public.dar_baixa_sem_nota(uuid, date, text, text)'] loop
    perform public._t_igual('só authenticated executa ' || v_f, concat_ws(' ',
      has_function_privilege('authenticated', v_f, 'execute')::text, has_function_privilege('anon', v_f, 'execute')::text,
      has_function_privilege('service_role', v_f, 'execute')::text), 'true false false');
  end loop;
  v_f := 'public.tem_perfil_ou_admin(public.perfil[])';
  perform public._t_igual('nenhum login executa ' || v_f, concat_ws(' ',
    has_function_privilege('authenticated', v_f, 'execute')::text, has_function_privilege('anon', v_f, 'execute')::text),
    'false false');

  -- 1. tem_perfil_ou_admin: perfil comercial | financeiro | coordenação (chamada pelo dono, com a pessoa logada) ------------
  for v_txt, v_f in
    select * from (values ('coordenacao', 'true true true'), ('inativo', 'false false true'), ('comercial', 'true false false'),
      ('financeiro', 'false true false'), ('executor', 'false false false')) as x(login, esperado)
  loop
    perform set_config('request.jwt.claims', json_build_object('sub', public._t_uid(v_txt), 'role', 'authenticated')::text, true);
    perform public._t_igual('tem_perfil_ou_admin de ' || v_txt, concat_ws(' ', public.tem_perfil_ou_admin('{comercial}')::text,
      public.tem_perfil_ou_admin('{financeiro}')::text, public.tem_perfil_ou_admin('{coordenacao}')::text), v_f);
  end loop;
  perform set_config('request.jwt.claims', '', true);
  perform public._t_igual('tem_perfil_ou_admin sem login', public.tem_perfil_ou_admin('{comercial,coordenacao}')::text, 'false');

  -- Jobs das travas: liberado, cancelado, desfeito e parado (em stand by há 4 dias).
  v_lib := public._t_job(v_n + 1, v_cli, true, true);
  v_canc := public._t_job(v_n + 2, v_cli, true);
  update public.jobs set pronto_em = now(), cancelado_em = now() where id = v_canc;
  v_desf := public._t_job(v_n + 3, v_cli);
  perform public._t_como('coordenacao');
  perform public.desfazer_aprovacao(v_desf);
  reset role;
  v_par := public._t_job(v_n + 4, v_cli, true);
  update public.jobs set pronto_em = now() where id = v_par;
  insert into public.standby_periodos (job_id, inicio, motivo) values (v_par, v_hoje - 4, 'teste');

  -- 2. Sem a marca: as seis ações recusadas, com as mesmas frases ----------------------------------------------------------
  v_a := public._t_job(v_n + 10, v_cli, true);                      -- disponível, para liberar
  update public.jobs set pronto_em = now() where id = v_a;
  v_b := public._t_job(v_n + 11, v_cli, false);                     -- em andamento: cancelar
  v_c := public._t_job(v_n + 12, v_cli, false);                     -- em andamento: prazos
  v_d := public._t_job(v_n + 13, v_cli, true, true);                -- liberado: baixa sem nota
  perform public._t_como('coordenacao');                            -- o admin também continua podendo pedir
  v_ped := public.solicitar_prazo_cliente(v_c, v_hoje + 12, v_hoje + 14, 'cliente pediu');
  reset role;

  perform public._t_como('inativo');
  perform public._t_igual('coordenação comum não é admin', public.eh_admin()::text, 'false');
  perform public._t_erra(public._t_lib(v_a), 'A coordenação só libera os jobs dos próprios clientes. [42501]');
  perform public._t_erra(public._t_can(v_b), 'Só o comercial cancela o job. [42501]');
  perform public._t_erra(public._t_alt(v_c, v_hoje + 12, v_hoje + 13), 'Só o comercial altera o prazo ao cliente. [42501]');
  perform public._t_erra(public._t_ent(v_c, v_hoje + 10, v_hoje + 11), 'Só o comercial altera o prazo de entrega. [42501]');
  perform public._t_erra(public._t_resp(v_ped.id, true), 'Só o comercial responde ao pedido de mudança de prazo. [42501]');
  perform public._t_erra(public._t_resp(v_ped.id, false), 'Só o comercial responde ao pedido de mudança de prazo. [42501]');
  perform public._t_erra(public._t_bai(v_d), 'Só o financeiro dá baixa sem nota. [42501]');
  reset role;
  -- Os outros perfis também ficam como estavam.
  perform public._t_como('comercial');
  perform public._t_erra(public._t_bai(v_d), 'Só o financeiro dá baixa sem nota. [42501]');
  reset role;
  foreach v_txt in array array['financeiro', 'executor'] loop
    perform public._t_como(v_txt);
    perform public._t_erra(public._t_lib(v_a), '[42501]');
    perform public._t_erra(public._t_can(v_b), '[42501]');
    perform public._t_erra(public._t_alt(v_c, v_hoje + 12, v_hoje + 13), '[42501]');
    perform public._t_erra(public._t_ent(v_c, v_hoje + 10, v_hoje + 11), '[42501]');
    perform public._t_erra(public._t_resp(v_ped.id, true), '[42501]');
    reset role;
  end loop;
  perform public._t_como('executor');
  perform public._t_erra(public._t_bai(v_d), '[42501]');
  reset role;
  perform public._t_igual('as recusas não mudaram nada', concat_ws(' | ', public._t_job_hoje(v_a), public._t_job_hoje(v_b),
    public._t_job_hoje(v_c), (select count(*)::text from public.baixas_sem_nota where job_id = v_d)),
    'false false 10 12 | false false 10 12 | false false 10 12 | 0');

  -- 3. Liberar -------------------------------------------------------------------------------------------------------------------
  perform public._t_como('coordenacao');
  perform public._t_igual('o admin é admin', public.eh_admin()::text, 'true');
  v_r := public.liberar_job(v_a);
  reset role;
  perform public._t_igual('admin libera job de cliente que não é dele', public._t_job_hoje(v_a), 'true false 10 12');
  perform public._t_igual('quem liberou é o admin', (select (liberado_por = v_adm)::text from public.jobs where id = v_a), 'true');
  perform public._t_igual('emitir a nota continua avisando só o comercial', public._t_avisos(v_a, 'faturar'), '0 0 1 0');
  -- Travas.
  v_j := public._t_job(v_n + 20, v_cli, true);                      -- serviços concluídos, mas ninguém marcou disponível
  v_e := public._t_job(v_n + 21, v_cli, false);                     -- marcado, com serviço aberto
  update public.jobs set pronto_em = now() where id = v_e;
  perform public._t_como('coordenacao');
  perform public._t_erra(public._t_lib(v_a), 'Este job já foi liberado ao cliente.');
  perform public._t_erra(public._t_lib(v_canc), 'Este job foi cancelado.');
  perform public._t_erra(public._t_lib(v_desf), 'Este job não está mais ativo.');
  perform public._t_erra(public._t_lib(v_j), 'ainda não marcou este job como disponível');
  perform public._t_erra(public._t_lib(v_e), 'Ainda há serviços em aberto neste job.');
  perform public._t_erra(public._t_lib(v_par), 'O job está em stand by: informe os dias úteis parados.');
  -- O admin marca "disponível" e libera.
  perform public.marcar_disponivel_para_liberar(v_j);
  perform public.liberar_job(v_j);
  reset role;
  perform public._t_igual('admin marca disponível e libera', public._t_job_hoje(v_j), 'true false 10 12');
  v_j := public._t_job(v_n + 22, v_cli, true, false, 'pj', '1000.00', true);
  update public.jobs set pronto_em = now() where id = v_j;
  perform public._t_como('coordenacao');
  perform public._t_erra(public._t_lib(v_j), 'Aguardando o documento final');
  reset role;

  -- 4. Cancelar --------------------------------------------------------------------------------------------------------------------
  perform public._t_como('coordenacao');
  perform public._t_erra(public._t_can(v_b, null, now() - interval '1 day'), '[PT409]');
  perform public.cancelar_job(v_b, 'cliente desistiu');
  perform public._t_erra(public._t_can(v_b), 'Este job foi cancelado.');
  perform public._t_erra(public._t_can(v_lib), 'Este job já foi liberado ao cliente.');
  perform public._t_erra(public._t_can(v_desf), 'Este job não está mais ativo.');
  perform public._t_erra(public._t_can(v_par), 'O job está em stand by: informe os dias úteis parados.');
  reset role;
  perform public._t_igual('admin cancela job em andamento', public._t_job_hoje(v_b), 'false true 10 12');
  perform public._t_igual('o job cancelado guarda o número e o motivo',
    (select concat_ws(' ', numero - v_n, motivo_cancelamento) from public.jobs where id = v_b), '11 cliente desistiu');
  perform public._t_igual('cancelamento: avisa os outros, menos quem cancelou', public._t_avisos(v_b, 'job_cancelado'), '0 1 1 1');
  perform public._t_igual('cancelamento: avisa o executor com parte aberta', (select count(*)::text from public.avisos
    where job_id = v_b and tipo = 'job_cancelado' and pessoa_id = public._t_pid('executor')), '1');

  -- 5. Responder ao pedido de prazo --------------------------------------------------------------------------------------------------
  perform public._t_igual('o pedido do admin avisa o comercial', public._t_avisos(v_c, 'prazo_pedido'), '0 0 1 0');
  perform public._t_como('coordenacao');
  perform public._t_erra(public._t_alt(v_c, v_hoje + 12, v_hoje + 13), 'Responda primeiro ao pedido da coordenação.');
  v_linha := public.responder_prazo_cliente(v_ped.id, true, 'combinado');       -- o pedido é dele mesmo
  perform public._t_erra(public._t_resp(v_ped.id, false), 'Este pedido já foi respondido. [PT409]');
  reset role;
  perform public._t_igual('admin autoriza o próprio pedido', concat_ws(' ', v_linha.situacao::text,
    (v_linha.respondido_por = v_adm)::text, public._t_job_hoje(v_c)), 'autorizado true false false 10 14');
  perform public._t_igual('resposta do admin: avisa a outra coordenação e o comercial, nunca quem respondeu',
    public._t_avisos(v_c, 'prazo_resposta'), '0 1 1 0');

  v_j := public._t_job(v_n + 30, v_cli, false);                     -- pedido da coordenação comum, de entrega
  perform public._t_como('inativo');
  v_ped := public.solicitar_prazo_entrega(v_j, v_hoje + 10, v_hoje + 11, 'volume maior');
  reset role;
  perform public._t_como('coordenacao');
  perform public._t_erra(public._t_ent(v_j, v_hoje + 10, v_hoje + 12), 'Responda primeiro ao pedido da coordenação.');
  v_linha := public.responder_prazo_cliente(v_ped.id, false, 'mantém');
  reset role;
  perform public._t_igual('admin recusa o pedido de outra pessoa', concat_ws(' ', v_linha.situacao::text, public._t_job_hoje(v_j)),
    'recusado false false 10 12');
  perform public._t_igual('a recusa avisa quem pediu (uma vez) e o comercial', public._t_avisos(v_j, 'prazo_resposta'), '0 1 1 0');

  perform public._t_como('inativo');                                -- o prazo muda depois do pedido
  v_ped := public.solicitar_prazo_entrega(v_j, v_hoje + 10, v_hoje + 11, 'volume maior');
  reset role;
  update public.jobs set prazo = v_hoje + 9 where id = v_j;
  perform public._t_como('coordenacao');
  perform public._t_erra(public._t_resp(v_ped.id, true), 'O prazo mudou desde o pedido. Recuse e peça de novo. [PT409]');
  reset role;
  update public.jobs set prazo = v_hoje + 10, prazo_cliente = v_hoje + 10 where id = v_j;
  perform public._t_como('coordenacao');                            -- autorizar poria a entrega depois do cliente
  perform public._t_erra(public._t_resp(v_ped.id, true), 'não pode ser anterior ao prazo de entrega');
  reset role;

  -- 6. Mudar os prazos direto -----------------------------------------------------------------------------------------------------------
  v_j := public._t_job(v_n + 31, v_cli, false);
  perform public._t_como('coordenacao');
  perform public._t_erra(public._t_alt(v_j, v_hoje + 12, v_hoje + 9), 'não pode ser anterior ao prazo de entrega');
  perform public._t_erra(public._t_ent(v_j, v_hoje + 10, v_hoje + 13), 'não pode ser anterior ao prazo de entrega');
  perform public._t_erra(public._t_alt(v_j, v_hoje + 12, v_hoje + 13, '  '), 'Informe o motivo.');
  perform public._t_erra(public._t_alt(v_j, v_hoje + 11, v_hoje + 13), '[PT409]');
  perform public._t_erra(public._t_ent(v_j, v_hoje + 9, v_hoje + 11), '[PT409]');
  for v_f, v_e in select * from (values ('Este job já foi liberado ao cliente.', v_lib), ('Este job foi cancelado.', v_canc),
      ('Este job não está mais ativo.', v_desf), ('Este job está em stand by.', v_par)) as x(frase, job)
  loop
    perform public._t_erra(public._t_alt(v_e, v_hoje + 12, v_hoje + 13), v_f);
    perform public._t_erra(public._t_ent(v_e, v_hoje + 10, v_hoje + 11), v_f);
  end loop;
  perform public._t_igual('as recusas não mudaram os prazos', public._t_job_hoje(v_j), 'false false 10 12');
  v_linha := public.alterar_prazo_cliente(v_j, v_hoje + 12, v_hoje + 15, 'cliente pediu mais tempo');
  reset role;
  perform public._t_igual('admin muda o prazo ao cliente', concat_ws(' ', public._t_job_hoje(v_j), v_linha.origem::text,
    v_linha.situacao::text, (v_linha.solicitado_por = v_adm)::text), 'false false 10 15 manual aplicado true');
  perform public._t_igual('mudança do admin: avisa a outra coordenação e o comercial', public._t_avisos(v_j, 'prazo_resposta'),
    '0 1 1 0');
  perform public._t_como('coordenacao');
  perform public.alterar_prazo_entrega(v_j, v_hoje + 10, v_hoje + 14, 'volume maior');
  reset role;
  perform public._t_igual('admin muda o prazo de entrega', public._t_job_hoje(v_j), 'false false 14 15');
  perform public._t_igual('a hora da entrega não muda', (select prazo_hora::text from public.jobs where id = v_j), '18:00:00');
  perform public._t_igual('segunda mudança: mais um aviso para cada', public._t_avisos(v_j, 'prazo_resposta'), '0 2 2 0');
  -- O comercial age como antes: só a coordenação toda é avisada.
  v_j := public._t_job(v_n + 32, v_cli, false);
  perform public._t_como('comercial');
  perform public.alterar_prazo_cliente(v_j, v_hoje + 12, v_hoje + 15, 'cliente pediu mais tempo');
  perform public.alterar_prazo_entrega(v_j, v_hoje + 10, v_hoje + 11, 'volume maior');
  reset role;
  perform public._t_igual('mudança do comercial: avisa só a coordenação', public._t_avisos(v_j, 'prazo_resposta'), '2 2 0 0');

  -- 7. Baixa sem nota ------------------------------------------------------------------------------------------------------------------------
  perform public._t_como('coordenacao');
  v_r := public.dar_baixa_sem_nota(v_d, v_hoje, 'transferencia_pix', 'não precisa de nota');
  perform public._t_erra(public._t_bai(v_d), 'Este job já foi pago sem nota.');
  perform public._t_erra(format('select public.registrar_emissao(array[%L]::uuid[], ''nf'', ''T199-1'', %L)', v_d, v_hoje),
    'estorne a baixa antes de emitir');
  perform public._t_erra(format('select public.estornar_recebimento(%L, ''engano'')', v_r ->> 'recebimento_id'),
    'Desfaça a baixa sem nota antes de estornar o pagamento.');
  reset role;
  perform public._t_igual('admin dá baixa sem nota: o saldo inteiro', v_r ->> 'valor', '1000.00');
  perform public._t_igual('a baixa e o pagamento são do admin', (select concat_ws(' ', (b.criado_por = v_adm)::text,
    (r.criado_por = v_adm)::text) from public.baixas_sem_nota b join public.recebimentos r on r.id = b.recebimento_id
    where b.job_id = v_d and b.estornado_em is null), 'true true');
  perform public._t_igual('a baixa não cria aviso', (select count(*)::text from public.avisos where job_id = v_d), '0');
  -- Travas.
  perform public._t_como('coordenacao');
  perform public._t_erra(public._t_bai(v_canc), 'Este job não está mais ativo.');
  perform public._t_erra(public._t_bai(v_desf), 'Este job não está mais ativo.');
  perform public._t_erra(public._t_bai(v_c), 'A baixa sem nota é para job já liberado ou de cliente que paga antes.');
  reset role;
  v_j := public._t_job(v_n + 40, v_cli, true, true, 'pj', '0.00');
  v_e := public._t_job(v_n + 41, v_cli, true, true, 'pf');
  perform public._t_como('coordenacao');
  perform public._t_erra(public._t_bai(v_j), 'Trabalho sem cobrança não tem baixa.');
  perform public._t_erra(public._t_bai(v_e), 'Pessoa física não recebe nota: registre o pagamento.');

  -- 8. A nota emitida por admin continua avisando o financeiro; com ela, não cabe baixa ---------------------------------------------------------
  perform public.registrar_emissao(array[v_lib], 'nf', 'T199-2', v_hoje);
  perform public._t_erra(public._t_bai(v_lib), 'Este job já tem nota emitida: estorne a nota antes.');
  reset role;
  perform public._t_igual('nota emitida por admin avisa o financeiro', public._t_avisos(v_lib, 'nota'), '0 0 0 1');

  -- 9. Sem a marca, ou com o login desativado, a chamada seguinte já é recusada -------------------------------------------------------------------
  perform set_config('request.jwt.claims', '', true);
  v_a := public._t_job(v_n + 50, v_cli, true);
  update public.jobs set pronto_em = now() where id = v_a;
  v_c := public._t_job(v_n + 51, v_cli, false);
  v_d := public._t_job(v_n + 52, v_cli, true, true);
  v_ped := null;
  perform public._t_como('inativo');
  v_ped := public.solicitar_prazo_cliente(v_c, v_hoje + 12, v_hoje + 14, 'cliente pediu');
  reset role;
  perform set_config('request.jwt.claims', '', true);
  perform public._t_erra(format('select public.suporte_definir_admin(%L, false)', v_adm),
    'O sistema precisa de pelo menos um admin com acesso ativo.');
  perform public.login_definir_admin(v_adm, v_c2, true);
  foreach v_txt in array array['sem a marca', 'login desativado'] loop
    perform set_config('request.jwt.claims', '', true);
    if v_txt = 'sem a marca' then
      perform public.login_definir_admin(v_c2, v_adm, false);
    else
      perform public.login_definir_admin(v_c2, v_adm, true);
      perform public.login_definir_desativado(v_c2, v_adm, true);
    end if;
    perform public._t_como('coordenacao');
    perform public._t_igual('não é mais admin: ' || v_txt, public.eh_admin()::text, 'false');
    perform public._t_erra(public._t_lib(v_a), '[42501]');
    perform public._t_erra(public._t_can(v_c), '[42501]');
    perform public._t_erra(public._t_alt(v_c, v_hoje + 12, v_hoje + 13), '[42501]');
    perform public._t_erra(public._t_ent(v_c, v_hoje + 10, v_hoje + 11), '[42501]');
    perform public._t_erra(public._t_resp(v_ped.id, true), '[42501]');
    perform public._t_erra(public._t_bai(v_d), '[42501]');
    reset role;
  end loop;
  -- E quem ganhou a marca já pode.
  perform public._t_como('inativo');
  perform public.responder_prazo_cliente(v_ped.id, true);
  perform public.liberar_job(v_a);
  perform public.cancelar_job(v_c);
  perform public.dar_baixa_sem_nota(v_d, v_hoje, 'transferencia_pix');
  reset role;
  perform public._t_igual('o admin novo faz tudo', concat_ws(' | ', public._t_job_hoje(v_a), public._t_job_hoje(v_c),
    (select count(*)::text from public.baixas_sem_nota where job_id = v_d)), 'true false 10 12 | false true 10 14 | 1');

  set constraints all immediate;
end
$teste$;

select 'tudo certo' as resultado;

rollback;
