-- Teste de comportamento dos prazos do job (T-74 B e T-161) contra o banco descartável do CI (npm run teste:banco).
-- Tudo roda numa transação que termina em ROLLBACK: nada fica gravado.
--
--   npx supabase db query -f scripts/testes-banco/prazos.sql
--
-- Usa as pessoas de teste `rls:*` (npm run rls:preparar) e um cliente da homologação (npm run dados-teste). Se algo
-- estiver errado, o script para com "FALHOU: ..."; se tudo passar, devolve "tudo certo". Cria como dono do banco
-- orçamentos (sem número: numero_legado "T74-…") e jobs, e confere: privilégios, perfil de cada função, pedido novo,
-- repetido, segundo e cancelado, autorizar e recusar (inclusive com o prazo já mudado e com o job parado, liberado,
-- cancelado ou desfeito), mudança direta do comercial, prorrogação (um e dois prazos, prazo ao cliente vazio, dado
-- antigo, a frase do histórico para 1 e para 2 dias), avisos, restrições da tabela e auditoria com contexto. O banco
-- não conta dias úteis (a tela calcula): as datas daqui só precisam respeitar "andou pelo menos N dias". O passo 12c
-- cobre o pedido de mudança do prazo de entrega (T-161): pedir, repetir, segundo pedido, recusar, cancelar, autorizar.
-- Duas sessões ao mesmo tempo: a trava do job (job_travar) é a mesma do stand by e do trabalho (concorrencia-*.mjs).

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
-- Chamadas das funções, como texto (para _t_erra).
create function public._t_sol(p_job uuid, p_de date, p_para date, p_motivo text) returns text language sql as $$
  select format('select public.solicitar_prazo_cliente(%L, %L, %L, %L)', p_job, p_de, p_para, p_motivo)
$$;
create function public._t_pent(p_job uuid, p_de date, p_para date, p_motivo text) returns text language sql as $$
  select format('select public.solicitar_prazo_entrega(%L, %L, %L, %L)', p_job, p_de, p_para, p_motivo)
$$;
create function public._t_alt(p_job uuid, p_de date, p_para date, p_motivo text) returns text language sql as $$
  select format('select public.alterar_prazo_cliente(%L, %L, %L, %L)', p_job, p_de, p_para, p_motivo)
$$;
create function public._t_ent(p_job uuid, p_de date, p_para date, p_motivo text) returns text language sql as $$
  select format('select public.alterar_prazo_entrega(%L, %L, %L, %L)', p_job, p_de, p_para, p_motivo)
$$;
create function public._t_resp(p_pedido uuid, p_autorizar boolean, p_motivo text default null) returns text language sql as $$
  select format('select public.responder_prazo_cliente(%L, %L, %L)', p_pedido, p_autorizar, p_motivo)
$$;
create function public._t_canc(p_pedido uuid) returns text language sql as $$
  select format('select public.cancelar_pedido_prazo(%L)', p_pedido)
$$;
create function public._t_pror(p_job uuid, p_dias integer, p_ede date, p_epara date, p_cde date, p_cpara date)
returns text language sql as $$
  select format('select public.prorrogar_prazos(%L, %L, %L, %L, %L, %L)', p_job, p_dias, p_ede, p_epara, p_cde, p_cpara)
$$;
-- Foto dos prazos do job, lida como dono do banco: entrega | hora | cliente.
create function public._t_prazos(p_job uuid) returns text
language sql security definer set search_path = public as $$
  select concat_ws(' | ', coalesce(j.prazo::text, '-'), coalesce(j.prazo_hora::text, '-'), coalesce(j.prazo_cliente::text, '-'))
  from public.jobs j where j.id = p_job
$$;
-- Linhas do histórico do job (campo:de>para:motivo:origem:situacao), sem a hora.
create function public._t_historico(p_job uuid) returns text
language sql security definer set search_path = public as $$
  select coalesce(string_agg(concat_ws(':', h.campo, coalesce(h.de_data::text, '-') || '>' || h.para_data, h.motivo,
    h.origem, h.situacao), ' ; ' order by h.campo, h.para_data, h.situacao), '')
  from public.prazo_historico h where h.job_id = p_job
$$;
create function public._t_quantas(p_job uuid) returns text
language sql security definer set search_path = public as $$
  select count(*)::text from public.prazo_historico where job_id = p_job
$$;
-- Quantos avisos do tipo o login recebeu naquele job, e o texto do mais novo.
create function public._t_avisos(p_job uuid, p_login text, p_tipo text) returns text
language sql security definer set search_path = public as $$
  select count(*)::text from public.avisos a
  where a.job_id = p_job and a.tipo = p_tipo::public.tipo_aviso and a.pessoa_id = public._t_pid(p_login)
$$;
create function public._t_aviso_texto(p_job uuid, p_login text, p_tipo text) returns text
language sql security definer set search_path = public as $$
  select a.texto from public.avisos a
  where a.job_id = p_job and a.tipo = p_tipo::public.tipo_aviso and a.pessoa_id = public._t_pid(p_login)
  order by a.id limit 1
$$;
grant execute on function public._t_uid(text), public._t_pid(text), public._t_como(text), public._t_anonimo(),
  public._t_erra(text, text), public._t_igual(text, text, text), public._t_sol(uuid, date, date, text),
  public._t_pent(uuid, date, date, text),
  public._t_alt(uuid, date, date, text), public._t_ent(uuid, date, date, text), public._t_resp(uuid, boolean, text), public._t_canc(uuid),
  public._t_pror(uuid, integer, date, date, date, date), public._t_prazos(uuid), public._t_historico(uuid),
  public._t_quantas(uuid), public._t_avisos(uuid, text, text), public._t_aviso_texto(uuid, text, text) to public;

-- Job com uma TRD de uma parte aberta (do executor de teste), num orçamento novo, com os prazos dados.
create function public._t_job(p_numero integer, p_cli uuid, p_exec uuid, p_entrega date, p_cliente date) returns uuid
language plpgsql as $$
declare
  v_orc uuid := gen_random_uuid(); v_op uuid := gen_random_uuid(); v_it uuid := gen_random_uuid();
  v_de uuid := gen_random_uuid(); v_job uuid := gen_random_uuid(); v_e1 uuid := gen_random_uuid();
begin
  insert into public.orcamentos (id, numero_legado, cliente_id, moeda) values (v_orc, 'T74-' || v_orc, p_cli, 'BRL');
  insert into public.orcamento_opcoes (id, orcamento_id, moeda, numero) values (v_op, v_orc, 'BRL', 1);
  insert into public.orcamento_itens (id, opcao_id, moeda, ordem, servico) values (v_it, v_op, 'BRL', 0, 'simples');
  insert into public.orcamento_item_destinos (id, item_id, moeda, ordem, preco_unitario) values (v_de, v_it, 'BRL', 0, 0.1);
  insert into public.jobs (id, orcamento_id, opcao_id, numero, prazo_tipo, prazo, prazo_hora, prazo_cliente)
    values (v_job, v_orc, v_op, p_numero,
            case when p_entrega is not null then 'fatal'::public.prazo_tipo end, p_entrega,
            case when p_entrega is not null then '18:00'::time end, p_cliente);
  insert into public.job_etapas (id, job_id, item_id, destino_id, cadeia, ordem, etapa_cod)
    values (v_e1, v_job, v_it, v_de, 1, 1, 'TRD');
  insert into public.job_etapa_partes (etapa_id, numero, executor_id) values (v_e1, 1, p_exec);
  return v_job;
end $$;

-- Pedido pendente criado como dono do banco (job parado, liberado, cancelado ou desfeito).
create function public._t_pendente(p_job uuid, p_de date, p_para date, p_quem uuid) returns uuid
language plpgsql as $$
declare v uuid := gen_random_uuid();
begin
  insert into public.prazo_historico (id, job_id, campo, de_data, para_data, motivo, origem, situacao, solicitado_por)
  values (v, p_job, 'cliente', p_de, p_para, 'pedido de teste', 'pedido', 'pendente', p_quem);
  return v;
end $$;

do $teste$
declare
  v_exec uuid;  v_coord uuid;  v_com uuid;  v_cli uuid;
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  -- A: o job principal (entrega hoje+10 às 18:00, cliente hoje+11) · B: sem prazo ao cliente · C: sem prazo nenhum
  -- D: liberado · E: cancelado · F: aprovação desfeita · G: em stand by · H: dado antigo (cliente antes da entrega)
  -- I: pedidos de mudança do prazo de entrega (T-161): entrega hoje+10 às 18:00, cliente hoje+12
  v_a uuid;  v_b uuid;  v_c uuid;  v_d uuid;  v_e uuid;  v_f uuid;  v_g uuid;  v_h uuid;  v_i uuid;
  v_p1 public.prazo_historico;
  v_p2 public.prazo_historico;
  v_p3 public.prazo_historico;
  v_q1 public.prazo_historico;
  v_q2 public.prazo_historico;
  v_q3 public.prazo_historico;
  v_x public.prazo_historico;
  v_pd uuid;  v_pe uuid;  v_pf uuid;  v_pg uuid;
  v_antes text;
  v_json jsonb;
  v_txt text;
  v_f2 text;
  v_t text;
begin
  select id into v_exec from public.pessoas where id_legado = 'rls:executor';
  select id into v_coord from public.pessoas where id_legado = 'rls:coordenacao';
  select id into v_com from public.pessoas where id_legado = 'rls:comercial';
  if v_exec is null or v_coord is null or v_com is null then
    raise exception 'FALHOU: pessoas de teste rls:* ausentes (npm run rls:preparar)';
  end if;
  select id into v_cli from public.clientes order by criado_em, id limit 1;
  if v_cli is null then
    raise exception 'FALHOU: falta cliente na homologação (npm run dados-teste)';
  end if;

  -- 0. Privilégios ---------------------------------------------------------------------------------------------------
  foreach v_f2 in array array['public.solicitar_prazo_cliente(uuid, date, date, text)',
      'public.solicitar_prazo_entrega(uuid, date, date, text)',
      'public.alterar_prazo_cliente(uuid, date, date, text)',
      'public.alterar_prazo_entrega(uuid, date, date, text)',
      'public.responder_prazo_cliente(uuid, boolean, text)',
      'public.cancelar_pedido_prazo(uuid)',
      'public.prorrogar_prazos(uuid, integer, date, date, date, date)'] loop
    perform public._t_igual('authenticated executa ' || v_f2, has_function_privilege('authenticated', v_f2, 'execute')::text, 'true');
    perform public._t_igual('anon não executa ' || v_f2, has_function_privilege('anon', v_f2, 'execute')::text, 'false');
    perform public._t_igual('service_role não executa ' || v_f2, has_function_privilege('service_role', v_f2, 'execute')::text, 'false');
  end loop;
  foreach v_f2 in array array['public.job_para_prazo(uuid)', 'public.prazo_exigir_job_aberto(uuid)',
      'public.prazo_conferir_cliente(date, date)', 'public.prazo_encerrar_pedido(uuid, text)',
      'public.prazo_pedir(uuid, public.prazo_campo, date, date, text)'] loop
    perform public._t_igual('interna sem grant: ' || v_f2, (has_function_privilege('authenticated', v_f2, 'execute')
      or has_function_privilege('anon', v_f2, 'execute') or has_function_privilege('service_role', v_f2, 'execute'))::text, 'false');
  end loop;
  perform public._t_igual('authenticated só lê prazo_historico', has_table_privilege('authenticated', 'public.prazo_historico', 'select')::text
    || has_table_privilege('authenticated', 'public.prazo_historico', 'insert, update, delete, truncate')::text, 'truefalse');
  perform public._t_igual('anon nada em prazo_historico', has_table_privilege('anon', 'public.prazo_historico', 'select, insert, update, delete')::text, 'false');
  perform public._t_igual('chave de serviço sem delete em prazo_historico', has_table_privilege('service_role', 'public.prazo_historico', 'delete, truncate')::text, 'false');

  -- 1. Dados (dono do banco; sem gastar número) ---------------------------------------------------------------------
  v_a := public._t_job(999741, v_cli, v_exec, v_hoje + 10, v_hoje + 11);
  v_b := public._t_job(999742, v_cli, v_exec, v_hoje + 10, null);
  v_c := public._t_job(999743, v_cli, v_exec, null, null);
  v_d := public._t_job(999744, v_cli, v_exec, v_hoje + 10, v_hoje + 11);
  v_e := public._t_job(999745, v_cli, v_exec, v_hoje + 10, v_hoje + 11);
  v_f := public._t_job(999746, v_cli, v_exec, v_hoje + 10, v_hoje + 11);
  v_g := public._t_job(999747, v_cli, v_exec, v_hoje + 10, v_hoje + 11);
  v_h := public._t_job(999748, v_cli, v_exec, v_hoje + 10, v_hoje + 9);
  v_i := public._t_job(999749, v_cli, v_exec, v_hoje + 10, v_hoje + 12);
  set constraints all immediate;
  set constraints all deferred;
  update public.jobs set liberado_em = now() where id = v_d;
  update public.jobs set cancelado_em = now() where id = v_e;
  update public.jobs set aprovacao_desfeita_em = now(), aprovacao_desfeita_por = v_coord, numero = null where id = v_f;
  update public.job_etapas set desfeita_em = now(), desfeita_por = v_coord where job_id = v_f;
  set constraints all immediate;
  set constraints all deferred;
  -- G entra em stand by pela função (como a coordenação faria)
  perform public._t_como('coordenacao');
  perform public.entrar_standby(v_g, 'aguardando o cliente');
  reset role;
  -- Pedidos pendentes de quem não pode mais mexer no job (liberado, cancelado, desfeito, parado)
  v_pd := public._t_pendente(v_d, v_hoje + 11, v_hoje + 12, v_coord);
  v_pe := public._t_pendente(v_e, v_hoje + 11, v_hoje + 12, v_coord);
  v_pf := public._t_pendente(v_f, v_hoje + 11, v_hoje + 12, v_coord);
  v_pg := public._t_pendente(v_g, v_hoje + 11, v_hoje + 12, v_coord);

  -- 2. Perfis: antes de qualquer leitura (id zerado) -----------------------------------------------------------------
  foreach v_txt in array array['financeiro', 'executor', 'inativo', 'anonimo'] loop
    if v_txt = 'anonimo' then
      perform public._t_anonimo();
    else
      perform public._t_como(v_txt);
    end if;
    perform public._t_erra(public._t_sol(gen_random_uuid(), null, v_hoje, 'x'), '[42501]');
    perform public._t_erra(public._t_pent(gen_random_uuid(), v_hoje, v_hoje + 1, 'x'), '[42501]');
    perform public._t_erra(public._t_alt(gen_random_uuid(), null, v_hoje, 'x'), '[42501]');
    perform public._t_erra(public._t_ent(gen_random_uuid(), v_hoje, v_hoje + 1, 'x'), '[42501]');
    perform public._t_erra(public._t_resp(gen_random_uuid(), true), '[42501]');
    perform public._t_erra(public._t_canc(gen_random_uuid()), '[42501]');
    perform public._t_erra(public._t_pror(gen_random_uuid(), 1, v_hoje, v_hoje + 1, null, null), '[42501]');
    reset role;
  end loop;
  perform public._t_como('comercial');                 -- comercial não pede nem cancela
  perform public._t_erra(public._t_sol(gen_random_uuid(), null, v_hoje, 'x'), 'Só a coordenação pede a mudança do prazo ao cliente.');
  perform public._t_erra(public._t_sol(gen_random_uuid(), null, v_hoje, 'x'), '[42501]');
  perform public._t_erra(public._t_pent(gen_random_uuid(), v_hoje, v_hoje + 1, 'x'), 'Só a coordenação pede a mudança do prazo de entrega.');
  perform public._t_erra(public._t_pent(gen_random_uuid(), v_hoje, v_hoje + 1, 'x'), '[42501]');
  perform public._t_erra(public._t_canc(gen_random_uuid()), '[42501]');
  reset role;
  perform public._t_como('coordenacao');               -- coordenação não altera nenhum prazo direto (pede) nem responde
  perform public._t_erra(public._t_ent(gen_random_uuid(), v_hoje, v_hoje + 1, 'x'), 'Só o comercial altera o prazo de entrega.');
  perform public._t_erra(public._t_ent(gen_random_uuid(), v_hoje, v_hoje + 1, 'x'), '[42501]');
  perform public._t_erra(public._t_alt(gen_random_uuid(), null, v_hoje, 'x'), 'Só o comercial altera o prazo ao cliente.');
  perform public._t_erra(public._t_alt(gen_random_uuid(), null, v_hoje, 'x'), '[42501]');
  perform public._t_erra(public._t_resp(gen_random_uuid(), true), '[42501]');
  perform public._t_erra(public._t_resp(v_pd, false), '[42501]');
  reset role;

  -- 3. Pedir: recusas ------------------------------------------------------------------------------------------------
  perform public._t_como('coordenacao');
  perform public._t_erra(public._t_sol(v_a, v_hoje + 11, v_hoje + 13, null), 'Informe o motivo.');
  perform public._t_erra(public._t_sol(v_a, v_hoje + 11, v_hoje + 13, E'  \n\t '), 'Informe o motivo.');
  perform public._t_erra(public._t_sol(v_a, v_hoje + 11, null, 'x'), 'Informe o novo prazo.');
  perform public._t_erra(public._t_sol(gen_random_uuid(), v_hoje + 11, v_hoje + 13, 'x'), 'Job não encontrado.');
  perform public._t_erra(public._t_sol(v_d, v_hoje + 11, v_hoje + 13, 'x'), 'Este job já foi liberado ao cliente.');
  perform public._t_erra(public._t_sol(v_e, v_hoje + 11, v_hoje + 13, 'x'), 'Este job foi cancelado.');
  perform public._t_erra(public._t_sol(v_f, v_hoje + 11, v_hoje + 13, 'x'), 'Este job não está mais ativo.');
  perform public._t_erra(public._t_sol(v_g, v_hoje + 11, v_hoje + 13, 'x'),
    'Este job está em stand by. Tire do stand by antes de mudar os prazos.');
  perform public._t_erra(public._t_sol(v_a, v_hoje + 10, v_hoje + 13, 'x'), '[PT409]');            -- o "de" não é o gravado
  perform public._t_erra(public._t_sol(v_a, null, v_hoje + 13, 'x'), '[PT409]');
  perform public._t_erra(public._t_sol(v_a, v_hoje + 11, v_hoje + 11, 'x'), 'O novo prazo é igual ao atual.');
  perform public._t_erra(public._t_sol(v_a, v_hoje + 11, v_hoje + 9, 'x'),                          -- R3: antes da entrega
    format('O prazo ao cliente (%s) não pode ser anterior ao prazo de entrega (%s).', to_char(v_hoje + 9, 'DD/MM'), to_char(v_hoje + 10, 'DD/MM')));
  perform public._t_igual('nada foi pedido', public._t_quantas(v_a), '0');

  -- 4. Pedir: pedido novo, repetido, segundo e cancelado --------------------------------------------------------------
  v_p1 := public.solicitar_prazo_cliente(v_a, v_hoje + 11, v_hoje + 13, '  cliente pediu mais tempo  ');
  perform public._t_igual('pedido pendente', concat_ws('|', v_p1.campo, v_p1.origem, v_p1.situacao, v_p1.de_data, v_p1.para_data,
    v_p1.motivo, v_p1.solicitado_por = v_coord, v_p1.respondido_por is null, v_p1.respondido_em is null, v_p1.parte_id is null,
    v_p1.de_hora is null and v_p1.para_hora is null),
    concat_ws('|', 'cliente', 'pedido', 'pendente', v_hoje + 11, v_hoje + 13, 'cliente pediu mais tempo', true, true, true, true, true));
  perform public._t_igual('o prazo ao cliente não mudou no pedido', public._t_prazos(v_a), concat_ws(' | ', v_hoje + 10, '18:00:00', v_hoje + 11));
  v_x := public.solicitar_prazo_cliente(v_a, v_hoje + 11, v_hoje + 13, 'cliente pediu mais tempo');
  perform public._t_igual('pedido repetido: o mesmo, sem gravar', v_x.id::text || public._t_quantas(v_a), v_p1.id::text || '1');
  perform public._t_erra(public._t_sol(v_a, v_hoje + 11, v_hoje + 14, 'outro pedido'), 'Já existe um pedido aguardando resposta do comercial.');
  perform public._t_erra(public._t_sol(v_a, v_hoje + 11, v_hoje + 13, 'outro motivo'), 'Já existe um pedido aguardando resposta do comercial.');
  -- o pedido pendente trava as outras ações do job
  perform public._t_erra(public._t_pror(v_a, 2, v_hoje + 10, v_hoje + 14, v_hoje + 11, v_hoje + 15),
    'Responda ou cancele o pedido de mudança do prazo ao cliente antes de prorrogar.');
  reset role;
  perform public._t_como('comercial');
  perform public._t_erra(public._t_alt(v_a, v_hoje + 11, v_hoje + 12, 'x'), 'Responda primeiro ao pedido da coordenação.');
  perform public._t_erra(public._t_pror(v_a, 2, v_hoje + 10, v_hoje + 14, v_hoje + 11, v_hoje + 15),
    'Responda ou cancele o pedido de mudança do prazo ao cliente antes de prorrogar.');
  reset role;
  -- aviso do pedido: todo o comercial, nunca quem pediu
  perform public._t_igual('o comercial recebeu o aviso do pedido', public._t_avisos(v_a, 'comercial', 'prazo_pedido'), '1');
  perform public._t_igual('texto do aviso do pedido', public._t_aviso_texto(v_a, 'comercial', 'prazo_pedido'),
    format('do prazo ao cliente, do dia %s para %s · cliente pediu mais tempo', to_char(v_hoje + 11, 'DD/MM'), to_char(v_hoje + 13, 'DD/MM')));
  perform public._t_igual('quem pediu não recebe', public._t_avisos(v_a, 'coordenacao', 'prazo_pedido'), '0');
  perform public._t_igual('o aviso não guarda dinheiro', (select (valor is null and moeda is null)::text from public.avisos
    where job_id = v_a and tipo = 'prazo_pedido' and pessoa_id = public._t_pid('comercial')), 'true');

  -- cancelar
  perform public._t_como('coordenacao');
  perform public._t_erra(public._t_canc(gen_random_uuid()), 'Pedido não encontrado.');
  v_x := public.cancelar_pedido_prazo(v_p1.id);
  perform public._t_igual('pedido cancelado', concat_ws('|', v_x.situacao, v_x.respondido_por = v_coord, v_x.respondido_em is not null,
    v_x.motivo_resposta), concat_ws('|', 'recusado', true, true, 'Pedido cancelado por quem pediu.'));
  perform public._t_erra(public._t_canc(v_p1.id), 'Este pedido já foi respondido.');
  perform public._t_erra(public._t_canc(v_p1.id), '[PT409]');
  perform public._t_igual('cancelar não avisa ninguém', public._t_avisos(v_a, 'coordenacao', 'prazo_resposta')
    || public._t_avisos(v_a, 'comercial', 'prazo_resposta'), '00');
  reset role;
  perform public._t_como('comercial');
  perform public._t_erra(public._t_resp(v_p1.id, true), 'Este pedido já foi respondido.');      -- cancelado: já respondido
  reset role;

  -- 5. Pedir sem prazo ao cliente gravado (de nulo): o aviso não fala do dia de antes ------------------------------------
  perform public._t_como('coordenacao');
  v_x := public.solicitar_prazo_cliente(v_b, null, v_hoje + 12, 'cliente confirmou');
  perform public._t_igual('aviso do pedido sem "de"', public._t_aviso_texto(v_b, 'comercial', 'prazo_pedido'),
    format('do prazo ao cliente para %s · cliente confirmou', to_char(v_hoje + 12, 'DD/MM')));
  perform public.cancelar_pedido_prazo(v_x.id);
  reset role;

  -- 6. Responder: recusar ---------------------------------------------------------------------------------------------
  perform public._t_como('coordenacao');
  v_p2 := public.solicitar_prazo_cliente(v_a, v_hoje + 11, v_hoje + 12, 'segundo pedido');       -- um novo cabe depois do cancelado
  reset role;
  perform public._t_como('comercial');
  perform public._t_erra(public._t_resp(gen_random_uuid(), true), 'Pedido não encontrado.');
  perform public._t_erra(public._t_resp(v_p2.id, null), 'Informe se autoriza ou recusa.');
  v_x := public.responder_prazo_cliente(v_p2.id, false, '  não confere com o contrato  ');
  perform public._t_igual('pedido recusado', concat_ws('|', v_x.situacao, v_x.respondido_por = v_com, v_x.respondido_em is not null,
    v_x.motivo_resposta, v_x.origem), concat_ws('|', 'recusado', true, true, 'não confere com o contrato', 'pedido'));
  perform public._t_igual('recusar não muda o prazo', public._t_prazos(v_a), concat_ws(' | ', v_hoje + 10, '18:00:00', v_hoje + 11));
  perform public._t_erra(public._t_resp(v_p2.id, false), 'Este pedido já foi respondido.');
  perform public._t_erra(public._t_resp(v_p2.id, true), '[PT409]');
  reset role;
  perform public._t_igual('a coordenação recebeu o aviso da resposta', public._t_avisos(v_a, 'coordenacao', 'prazo_resposta'), '1');
  perform public._t_igual('texto do aviso da recusa', public._t_aviso_texto(v_a, 'coordenacao', 'prazo_resposta'),
    format('Pedido de alteração do prazo ao cliente para %s recusado · não confere com o contrato', to_char(v_hoje + 12, 'DD/MM')));
  perform public._t_igual('quem respondeu não recebe', public._t_avisos(v_a, 'comercial', 'prazo_resposta'), '0');

  -- 7. Responder: autorizar -------------------------------------------------------------------------------------------
  perform public._t_como('coordenacao');
  v_p3 := public.solicitar_prazo_cliente(v_a, v_hoje + 11, v_hoje + 14, 'cliente confirmou a nova data');
  reset role;
  perform public._t_como('comercial');
  v_x := public.responder_prazo_cliente(v_p3.id, true);
  perform public._t_igual('pedido autorizado', concat_ws('|', v_x.situacao, v_x.respondido_por = v_com, v_x.respondido_em is not null,
    v_x.motivo_resposta is null), concat_ws('|', 'autorizado', true, true, true));
  perform public._t_igual('autorizar aplica o prazo ao cliente', public._t_prazos(v_a), concat_ws(' | ', v_hoje + 10, '18:00:00', v_hoje + 14));
  perform public._t_erra(public._t_resp(v_p3.id, true), '[PT409]');
  perform public._t_erra(public._t_resp(v_p3.id, false), 'Este pedido já foi respondido.');
  reset role;
  perform public._t_igual('a coordenação recebeu os dois avisos de resposta', public._t_avisos(v_a, 'coordenacao', 'prazo_resposta'), '2');

  -- 8. Autorizar com o prazo já mudado, com a entrega passando e com o job parado, liberado, cancelado ou desfeito ----------
  perform public._t_como('coordenacao');
  v_x := public.solicitar_prazo_cliente(v_a, v_hoje + 14, v_hoje + 16, 'mais uma vez');
  reset role;
  update public.jobs set prazo_cliente = v_hoje + 15 where id = v_a;                          -- mudou por fora
  perform public._t_como('comercial');
  perform public._t_erra(public._t_resp(v_x.id, true), 'O prazo mudou desde o pedido. Recuse e peça de novo.');
  perform public._t_erra(public._t_resp(v_x.id, true), '[PT409]');
  perform public.responder_prazo_cliente(v_x.id, false);
  reset role;
  perform public._t_igual('recusa sem motivo guarda nulo', (select (motivo_resposta is null)::text from public.prazo_historico where id = v_x.id), 'true');
  update public.jobs set prazo_cliente = v_hoje + 14 where id = v_a;
  perform public._t_como('coordenacao');
  v_x := public.solicitar_prazo_cliente(v_a, v_hoje + 14, v_hoje + 16, 'de novo');
  reset role;
  update public.jobs set prazo = v_hoje + 17 where id = v_a;                                  -- a entrega passou do pedido
  perform public._t_como('comercial');
  perform public._t_erra(public._t_resp(v_x.id, true),
    format('O prazo ao cliente (%s) não pode ser anterior ao prazo de entrega (%s).', to_char(v_hoje + 16, 'DD/MM'), to_char(v_hoje + 17, 'DD/MM')));
  perform public.responder_prazo_cliente(v_x.id, false);
  reset role;
  update public.jobs set prazo = v_hoje + 10 where id = v_a;
  -- job liberado, cancelado, desfeito e parado: autorizar recusa; recusar e cancelar valem
  perform public._t_como('comercial');
  perform public._t_erra(public._t_resp(v_pd, true), 'Este job já foi liberado ao cliente.');
  perform public._t_erra(public._t_resp(v_pe, true), 'Este job foi cancelado.');
  perform public._t_erra(public._t_resp(v_pf, true), 'Este job não está mais ativo.');
  perform public._t_erra(public._t_resp(v_pg, true), 'Este job está em stand by. Tire do stand by antes de mudar os prazos.');
  v_x := public.responder_prazo_cliente(v_pd, false, 'o job já foi liberado');
  perform public._t_igual('recusar com o job liberado', v_x.situacao::text, 'recusado');
  v_x := public.responder_prazo_cliente(v_pf, false);
  perform public._t_igual('recusar com o job desfeito', v_x.situacao::text, 'recusado');
  reset role;
  perform public._t_como('coordenacao');
  v_x := public.cancelar_pedido_prazo(v_pe);
  perform public._t_igual('cancelar com o job cancelado', v_x.situacao::text, 'recusado');
  v_x := public.cancelar_pedido_prazo(v_pg);
  perform public._t_igual('cancelar com o job parado', v_x.motivo_resposta, 'Pedido cancelado por quem pediu.');
  reset role;

  -- 9. Alterar o prazo ao cliente (comercial) ----------------------------------------------------------------------------
  perform public._t_como('comercial');
  perform public._t_erra(public._t_alt(v_a, v_hoje + 14, v_hoje + 12, null), 'Informe o motivo.');
  perform public._t_erra(public._t_alt(v_a, v_hoje + 14, null, 'x'), 'Informe o novo prazo.');
  perform public._t_erra(public._t_alt(gen_random_uuid(), v_hoje + 14, v_hoje + 12, 'x'), 'Job não encontrado.');
  perform public._t_erra(public._t_alt(v_d, v_hoje + 11, v_hoje + 12, 'x'), 'Este job já foi liberado ao cliente.');
  perform public._t_erra(public._t_alt(v_e, v_hoje + 11, v_hoje + 12, 'x'), 'Este job foi cancelado.');
  perform public._t_erra(public._t_alt(v_f, v_hoje + 11, v_hoje + 12, 'x'), 'Este job não está mais ativo.');
  perform public._t_erra(public._t_alt(v_g, v_hoje + 11, v_hoje + 12, 'x'), 'Este job está em stand by. Tire do stand by antes de mudar os prazos.');
  perform public._t_erra(public._t_alt(v_a, v_hoje + 11, v_hoje + 12, 'x'), '[PT409]');           -- "de" velho
  perform public._t_erra(public._t_alt(v_a, v_hoje + 14, v_hoje + 14, 'x'), 'O novo prazo é igual ao atual.');
  perform public._t_erra(public._t_alt(v_a, v_hoje + 14, v_hoje + 9, 'x'),
    format('O prazo ao cliente (%s) não pode ser anterior ao prazo de entrega (%s).', to_char(v_hoje + 9, 'DD/MM'), to_char(v_hoje + 10, 'DD/MM')));
  reset role;
  perform public._t_igual('nada mudou nas recusas', public._t_prazos(v_a), concat_ws(' | ', v_hoje + 10, '18:00:00', v_hoje + 14));
  perform public._t_como('comercial');
  v_x := public.alterar_prazo_cliente(v_a, v_hoje + 14, v_hoje + 10, '  cliente adiantou  ');           -- mesmo dia da entrega vale
  perform public._t_igual('alteração direta no registro', concat_ws('|', v_x.campo, v_x.origem, v_x.situacao, v_x.de_data, v_x.para_data,
    v_x.motivo, v_x.solicitado_por = v_com, v_x.respondido_por is null, v_x.de_hora is null and v_x.para_hora is null),
    concat_ws('|', 'cliente', 'manual', 'aplicado', v_hoje + 14, v_hoje + 10, 'cliente adiantou', true, true, true));
  perform public._t_igual('alteração direta grava o prazo', public._t_prazos(v_a), concat_ws(' | ', v_hoje + 10, '18:00:00', v_hoje + 10));
  perform public._t_erra(public._t_alt(v_a, v_hoje + 14, v_hoje + 10, 'cliente adiantou'), '[PT409]');   -- clique duplo
  perform public.alterar_prazo_cliente(v_a, v_hoje + 10, v_hoje + 11, 'voltou');
  reset role;
  perform public._t_igual('a coordenação recebeu o aviso da alteração', public._t_avisos(v_a, 'coordenacao', 'prazo_resposta'), '6');
  perform public._t_igual('quem alterou não recebe', public._t_avisos(v_a, 'comercial', 'prazo_resposta'), '0');
  perform public._t_como('coordenacao');
  v_x := public.solicitar_prazo_cliente(v_a, v_hoje + 11, v_hoje + 12, 'pendente');           -- coordenação ainda pode pedir
  reset role;
  perform public._t_como('comercial');
  perform public._t_erra(public._t_alt(v_a, v_hoje + 11, v_hoje + 12, 'x'), 'Responda primeiro ao pedido da coordenação.');
  perform public.responder_prazo_cliente(v_x.id, false);
  reset role;

  -- 10. Prorrogar: recusas ---------------------------------------------------------------------------------------------
  v_antes := public._t_prazos(v_a);
  perform public._t_como('coordenacao');
  perform public._t_erra(public._t_pror(v_a, 2, v_hoje + 9, v_hoje + 13, v_hoje + 11, v_hoje + 15), '[PT409]');
  perform public._t_erra(public._t_pror(v_a, 2, v_hoje + 10, v_hoje + 14, v_hoje + 10, v_hoje + 14), '[PT409]');
  perform public._t_erra(public._t_pror(v_a, 2, v_hoje + 10, v_hoje + 14, null, null), '[PT409]');
  perform public._t_erra(public._t_pror(v_a, null, v_hoje + 10, v_hoje + 14, v_hoje + 11, v_hoje + 15), 'Informe um número inteiro de 1 a 120 dias úteis.');
  perform public._t_erra(public._t_pror(v_a, 0, v_hoje + 10, v_hoje + 10, v_hoje + 11, v_hoje + 11), 'Informe um número inteiro de 1 a 120 dias úteis.');
  perform public._t_erra(public._t_pror(v_a, 121, v_hoje + 10, v_hoje + 200, v_hoje + 11, v_hoje + 200), 'Informe um número inteiro de 1 a 120 dias úteis.');
  perform public._t_erra(public._t_pror(v_a, 2, v_hoje + 10, v_hoje + 11, v_hoje + 11, v_hoje + 15), 'Dados inválidos (prazos).');   -- andou pouco
  perform public._t_erra(public._t_pror(v_a, 2, v_hoje + 10, v_hoje + 14, v_hoje + 11, v_hoje + 12), 'Dados inválidos (prazos).');
  perform public._t_erra(public._t_pror(v_a, 2, v_hoje + 10, null, v_hoje + 11, v_hoje + 15), 'Dados inválidos (prazos).');
  perform public._t_erra(public._t_pror(v_a, 2, v_hoje + 10, v_hoje + 14, v_hoje + 11, null), 'Dados inválidos (prazos).');   -- um dos dois vazio
  -- R3: estava em ordem e deixaria de estar (a entrega anda mais do que o cliente)
  perform public._t_erra(public._t_pror(v_a, 2, v_hoje + 10, v_hoje + 20, v_hoje + 11, v_hoje + 14),
    format('O prazo ao cliente (%s) não pode ser anterior ao prazo de entrega (%s).', to_char(v_hoje + 14, 'DD/MM'), to_char(v_hoje + 20, 'DD/MM')));
  perform public._t_erra(public._t_pror(gen_random_uuid(), 1, v_hoje, v_hoje + 1, null, null), 'Job não encontrado.');
  perform public._t_erra(public._t_pror(v_d, 1, v_hoje + 10, v_hoje + 11, v_hoje + 11, v_hoje + 12), 'Este job já foi liberado ao cliente.');
  perform public._t_erra(public._t_pror(v_e, 1, v_hoje + 10, v_hoje + 11, v_hoje + 11, v_hoje + 12), 'Este job foi cancelado.');
  perform public._t_erra(public._t_pror(v_f, 1, v_hoje + 10, v_hoje + 11, v_hoje + 11, v_hoje + 12), 'Este job não está mais ativo.');
  perform public._t_erra(public._t_pror(v_g, 1, v_hoje + 10, v_hoje + 11, v_hoje + 11, v_hoje + 12),
    'Este job está em stand by. Tire do stand by antes de mudar os prazos.');
  perform public._t_erra(public._t_pror(v_c, 1, null, null, null, null), 'Este job não tem prazo de entrega.');
  perform public._t_erra(public._t_pror(v_c, 1, v_hoje, v_hoje + 1, null, null), '[PT409]');
  reset role;
  perform public._t_igual('as recusas não gravaram nada', public._t_prazos(v_a), v_antes);
  perform public._t_igual('nem o histórico', public._t_quantas(v_a), '8');           -- 5 pedidos (P1, P2, P3 e dois mais) e 3 do passo 9
  -- 11. Prorrogar: coordenação (2 dias) e comercial (1 dia) --------------------------------------------------------------
  perform public._t_como('coordenacao');
  v_json := public.prorrogar_prazos(v_a, 2, v_hoje + 10, v_hoje + 14, v_hoje + 11, v_hoje + 15);
  perform public._t_igual('prorrogar devolve os prazos novos', (v_json ->> 'prazo') || '|' || (v_json ->> 'prazo_cliente'),
    (v_hoje + 14)::text || '|' || (v_hoje + 15)::text);
  perform public._t_igual('prorrogar: os dois prazos, a hora intocada', public._t_prazos(v_a), concat_ws(' | ', v_hoje + 14, '18:00:00', v_hoje + 15));
  perform public._t_erra(public._t_pror(v_a, 2, v_hoje + 10, v_hoje + 14, v_hoje + 11, v_hoje + 15), '[PT409]');       -- clique duplo
  reset role;
  perform public._t_igual('duas linhas, sem hora, frase de 2 dias', (select string_agg(concat_ws('|', campo, de_data, para_data, motivo, origem,
    situacao, solicitado_por = v_coord, de_hora is null and para_hora is null, parte_id is null), ' ; ' order by campo::text)
    from public.prazo_historico where job_id = v_a and motivo like 'prorrogado%'),
    concat_ws(' ; ', concat_ws('|', 'cliente', v_hoje + 11, v_hoje + 15, 'prorrogado em 2 dias úteis', 'manual', 'aplicado', true, true, true),
                     concat_ws('|', 'entrega', v_hoje + 10, v_hoje + 14, 'prorrogado em 2 dias úteis', 'manual', 'aplicado', true, true, true)));
  perform public._t_igual('o comercial recebeu o aviso da prorrogação', public._t_avisos(v_a, 'comercial', 'prazo_resposta'), '1');
  perform public._t_igual('texto do aviso da prorrogação', public._t_aviso_texto(v_a, 'comercial', 'prazo_resposta'),
    format('Prazos prorrogados em 2 dias úteis: entrega %s → %s · cliente %s → %s',
      to_char(v_hoje + 10, 'DD/MM'), to_char(v_hoje + 14, 'DD/MM'), to_char(v_hoje + 11, 'DD/MM'), to_char(v_hoje + 15, 'DD/MM')));
  perform public._t_igual('quem prorrogou não recebe', public._t_avisos(v_a, 'coordenacao', 'prazo_resposta'), '7');
  perform public._t_como('comercial');
  perform public.prorrogar_prazos(v_a, 1, v_hoje + 14, v_hoje + 15, v_hoje + 15, v_hoje + 16);
  reset role;
  perform public._t_igual('frase de 1 dia no singular', (select string_agg(distinct motivo, ',') from public.prazo_historico
    where job_id = v_a and de_data = v_hoje + 14 and origem = 'manual' and motivo like 'prorrogado%'), 'prorrogado em 1 dia útil');
  perform public._t_igual('a coordenação recebeu o aviso da prorrogação do comercial', public._t_avisos(v_a, 'coordenacao', 'prazo_resposta'), '8');
  perform public._t_igual('prorrogado de novo', public._t_prazos(v_a), concat_ws(' | ', v_hoje + 15, '18:00:00', v_hoje + 16));

  -- 12. Prorrogar com o prazo ao cliente vazio, dado antigo e depois alterar o vazio ---------------------------------------
  perform public._t_como('coordenacao');
  perform public._t_erra(public._t_pror(v_b, 3, v_hoje + 10, v_hoje + 13, v_hoje + 11, v_hoje + 14), '[PT409]');      -- B não tem cliente
  perform public._t_erra(public._t_pror(v_b, 3, v_hoje + 10, v_hoje + 13, null, v_hoje + 14), 'Dados inválidos (prazos).');
  perform public.prorrogar_prazos(v_b, 3, v_hoje + 10, v_hoje + 13, null, null);
  perform public.prorrogar_prazos(v_h, 2, v_hoje + 10, v_hoje + 12, v_hoje + 9, v_hoje + 11);                          -- cliente já antes: anda
  reset role;
  perform public._t_igual('B: prazo ao cliente vazio', public._t_prazos(v_b), concat_ws(' | ', v_hoje + 13, '18:00:00', '-'));
  perform public._t_igual('B: uma linha da prorrogação (entrega) e o pedido cancelado antes', public._t_historico(v_b),
    'entrega:' || (v_hoje + 10) || '>' || (v_hoje + 13) || ':prorrogado em 3 dias úteis:manual:aplicado'
    || ' ; cliente:->' || (v_hoje + 12) || ':cliente confirmou:pedido:recusado');
  perform public._t_igual('H (dado antigo): prorrogou os dois', public._t_prazos(v_h), concat_ws(' | ', v_hoje + 12, '18:00:00', v_hoje + 11));
  perform public._t_como('comercial');
  v_x := public.alterar_prazo_cliente(v_b, null, v_hoje + 20, 'cliente informou');             -- de nulo para uma data
  perform public._t_igual('B: do vazio para uma data', concat_ws('|', v_x.de_data is null, v_x.para_data), concat_ws('|', true, v_hoje + 20));
  reset role;

  -- 12b. Alterar o prazo de entrega (só o comercial; a coordenação pede) ----------------------------------------------------
  -- B: entrega hoje+13 às 18:00 (prorrogada acima), prazo ao cliente hoje+20.
  perform public._t_como('comercial');
  perform public._t_erra(public._t_ent(v_b, v_hoje + 13, v_hoje + 14, null), 'Informe o motivo.');
  perform public._t_erra(public._t_ent(v_b, v_hoje + 13, null, 'x'), 'Informe o novo prazo.');
  perform public._t_erra(public._t_ent(gen_random_uuid(), v_hoje + 13, v_hoje + 14, 'x'), 'Job não encontrado.');
  perform public._t_erra(public._t_ent(v_d, v_hoje + 10, v_hoje + 11, 'x'), 'Este job já foi liberado ao cliente.');
  perform public._t_erra(public._t_ent(v_e, v_hoje + 10, v_hoje + 11, 'x'), 'Este job foi cancelado.');
  perform public._t_erra(public._t_ent(v_f, v_hoje + 10, v_hoje + 11, 'x'), 'Este job não está mais ativo.');
  perform public._t_erra(public._t_ent(v_g, v_hoje + 10, v_hoje + 11, 'x'),
    'Este job está em stand by. Tire do stand by antes de mudar os prazos.');
  perform public._t_erra(public._t_ent(v_c, null, v_hoje + 11, 'x'), 'Este job não tem prazo de entrega.');
  perform public._t_erra(public._t_ent(v_b, v_hoje + 12, v_hoje + 14, 'x'), '[PT409]');                 -- "de" velho
  perform public._t_erra(public._t_ent(v_b, null, v_hoje + 14, 'x'), '[PT409]');
  perform public._t_erra(public._t_ent(v_b, v_hoje + 13, v_hoje + 13, 'x'), 'O novo prazo é igual ao atual.');
  perform public._t_erra(public._t_ent(v_b, v_hoje + 13, v_hoje + 21, 'x'),                              -- R3: passa do prazo ao cliente
    format('O prazo ao cliente (%s) não pode ser anterior ao prazo de entrega (%s). Altere antes o prazo ao cliente.',
      to_char(v_hoje + 20, 'DD/MM'), to_char(v_hoje + 21, 'DD/MM')));
  reset role;
  perform public._t_igual('nada mudou nas recusas da entrega', public._t_prazos(v_b), concat_ws(' | ', v_hoje + 13, '18:00:00', v_hoje + 20));
  perform public._t_como('comercial');
  v_x := public.alterar_prazo_entrega(v_b, v_hoje + 13, v_hoje + 20, '  cliente pediu a entrega no mesmo dia  ');   -- até o cliente vale
  perform public._t_igual('alteração direta da entrega no registro', concat_ws('|', v_x.campo, v_x.origem, v_x.situacao, v_x.de_data, v_x.para_data,
    v_x.motivo, v_x.solicitado_por = v_com, v_x.respondido_por is null, v_x.de_hora is null and v_x.para_hora is null, v_x.parte_id is null),
    concat_ws('|', 'entrega', 'manual', 'aplicado', v_hoje + 13, v_hoje + 20, 'cliente pediu a entrega no mesmo dia', true, true, true, true));
  perform public._t_igual('a entrega muda, a hora e o prazo ao cliente não', public._t_prazos(v_b), concat_ws(' | ', v_hoje + 20, '18:00:00', v_hoje + 20));
  perform public._t_erra(public._t_ent(v_b, v_hoje + 13, v_hoje + 20, 'cliente pediu a entrega no mesmo dia'), '[PT409]');   -- clique duplo
  perform public.alterar_prazo_entrega(v_b, v_hoje + 20, v_hoje + 15, 'voltou');
  reset role;
  perform public._t_igual('a coordenação recebeu os dois avisos da entrega', (select count(*)::text from public.avisos a
    where a.job_id = v_b and a.tipo = 'prazo_resposta' and a.pessoa_id = v_coord and a.texto like 'Prazo de entrega alterado de %'), '2');
  perform public._t_igual('texto do aviso da entrega', (select count(*)::text from public.avisos a
    where a.job_id = v_b and a.tipo = 'prazo_resposta' and a.pessoa_id = v_coord and a.texto =
      format('Prazo de entrega alterado de %s para %s · cliente pediu a entrega no mesmo dia', to_char(v_hoje + 13, 'DD/MM'), to_char(v_hoje + 20, 'DD/MM'))), '1');
  perform public._t_igual('quem alterou a entrega não recebe', (select count(*)::text from public.avisos a
    where a.job_id = v_b and a.pessoa_id = v_com and a.texto like 'Prazo de entrega alterado de %'), '0');
  -- com um pedido do prazo ao cliente pendente o comercial ainda altera a entrega (não depende do pedido)
  perform public._t_como('coordenacao');
  v_x := public.solicitar_prazo_cliente(v_b, v_hoje + 20, v_hoje + 22, 'pedido pendente na entrega');
  reset role;
  perform public._t_como('comercial');
  perform public.alterar_prazo_entrega(v_b, v_hoje + 15, v_hoje + 16, 'segue com o pedido pendente');
  perform public.responder_prazo_cliente(v_x.id, false);
  reset role;
  perform public._t_igual('B: entrega e cliente depois das alterações', public._t_prazos(v_b), concat_ws(' | ', v_hoje + 16, '18:00:00', v_hoje + 20));

  -- 12c. Pedir a mudança do prazo de entrega (T-161): só a coordenação pede; o comercial autoriza ou recusa ---------------------
  -- I: entrega hoje+10 às 18:00, prazo ao cliente hoje+12.
  perform public._t_como('coordenacao');
  perform public._t_erra(public._t_pent(v_i, v_hoje + 10, v_hoje + 11, null), 'Informe o motivo.');
  perform public._t_erra(public._t_pent(v_i, v_hoje + 10, v_hoje + 11, E'  \n\t '), 'Informe o motivo.');
  perform public._t_erra(public._t_pent(v_i, v_hoje + 10, null, 'x'), 'Informe o novo prazo.');
  perform public._t_erra(public._t_pent(gen_random_uuid(), v_hoje + 10, v_hoje + 11, 'x'), 'Job não encontrado.');
  perform public._t_erra(public._t_pent(v_d, v_hoje + 10, v_hoje + 11, 'x'), 'Este job já foi liberado ao cliente.');
  perform public._t_erra(public._t_pent(v_e, v_hoje + 10, v_hoje + 11, 'x'), 'Este job foi cancelado.');
  perform public._t_erra(public._t_pent(v_f, v_hoje + 10, v_hoje + 11, 'x'), 'Este job não está mais ativo.');
  perform public._t_erra(public._t_pent(v_g, v_hoje + 10, v_hoje + 11, 'x'),
    'Este job está em stand by. Tire do stand by antes de mudar os prazos.');
  perform public._t_erra(public._t_pent(v_c, null, v_hoje + 11, 'x'), 'Este job não tem prazo de entrega.');
  perform public._t_erra(public._t_pent(v_i, v_hoje + 9, v_hoje + 11, 'x'), '[PT409]');               -- o "de" não é o gravado
  perform public._t_erra(public._t_pent(v_i, null, v_hoje + 11, 'x'), '[PT409]');
  perform public._t_erra(public._t_pent(v_i, v_hoje + 10, v_hoje + 10, 'x'), 'O novo prazo é igual ao atual.');
  perform public._t_erra(public._t_pent(v_i, v_hoje + 10, v_hoje + 13, 'x'),                          -- R3: passa do prazo ao cliente
    format('O prazo ao cliente (%s) não pode ser anterior ao prazo de entrega (%s). Peça antes a mudança do prazo ao cliente.',
      to_char(v_hoje + 12, 'DD/MM'), to_char(v_hoje + 13, 'DD/MM')));
  perform public._t_igual('nada foi pedido na entrega', public._t_quantas(v_i), '0');

  -- pedido novo (até o mesmo dia do prazo ao cliente vale), repetido e segundo pedido
  v_q1 := public.solicitar_prazo_entrega(v_i, v_hoje + 10, v_hoje + 11, '  obra atrasou  ');
  perform public._t_igual('pedido de entrega pendente', concat_ws('|', v_q1.campo, v_q1.origem, v_q1.situacao, v_q1.de_data, v_q1.para_data,
    v_q1.motivo, v_q1.solicitado_por = v_coord, v_q1.respondido_por is null, v_q1.respondido_em is null, v_q1.parte_id is null,
    v_q1.de_hora is null and v_q1.para_hora is null),
    concat_ws('|', 'entrega', 'pedido', 'pendente', v_hoje + 10, v_hoje + 11, 'obra atrasou', true, true, true, true, true));
  perform public._t_igual('o pedido não muda os prazos', public._t_prazos(v_i), concat_ws(' | ', v_hoje + 10, '18:00:00', v_hoje + 12));
  v_x := public.solicitar_prazo_entrega(v_i, v_hoje + 10, v_hoje + 11, 'obra atrasou');
  perform public._t_igual('pedido de entrega repetido: o mesmo, sem gravar', v_x.id::text || public._t_quantas(v_i), v_q1.id::text || '1');
  perform public._t_erra(public._t_pent(v_i, v_hoje + 10, v_hoje + 12, 'outro pedido'), 'Já existe um pedido aguardando resposta do comercial.');
  perform public._t_erra(public._t_sol(v_i, v_hoje + 12, v_hoje + 13, 'do cliente'), 'Já existe um pedido aguardando resposta do comercial.');
  perform public._t_erra(public._t_pror(v_i, 1, v_hoje + 10, v_hoje + 11, v_hoje + 12, v_hoje + 13),
    'Responda ou cancele o pedido de mudança do prazo ao cliente antes de prorrogar.');
  -- a coordenação não grava jobs.prazo por conta própria (só as funções, e a prorrogação é a decisão provisória H)
  perform public._t_erra(format('update public.jobs set prazo = %L where id = %L', v_hoje + 11, v_i), '[42501]');
  reset role;
  perform public._t_igual('o comercial recebeu o aviso do pedido de entrega', public._t_avisos(v_i, 'comercial', 'prazo_pedido'), '1');
  perform public._t_igual('texto do aviso do pedido de entrega', public._t_aviso_texto(v_i, 'comercial', 'prazo_pedido'),
    format('do prazo de entrega, do dia %s para %s · obra atrasou', to_char(v_hoje + 10, 'DD/MM'), to_char(v_hoje + 11, 'DD/MM')));
  perform public._t_igual('quem pediu a entrega não recebe', public._t_avisos(v_i, 'coordenacao', 'prazo_pedido'), '0');
  perform public._t_como('comercial');                 -- o comercial não pede e, com o pedido de entrega aberto, não altera direto
  perform public._t_erra(public._t_pent(v_i, v_hoje + 10, v_hoje + 11, 'x'), '[42501]');
  perform public._t_erra(public._t_ent(v_i, v_hoje + 10, v_hoje + 11, 'x'), 'Responda primeiro ao pedido da coordenação.');
  perform public._t_erra(public._t_alt(v_i, v_hoje + 12, v_hoje + 13, 'x'), 'Responda primeiro ao pedido da coordenação.');
  reset role;

  -- recusar: nada muda; avisa quem pediu e a coordenação com o prazo de entrega
  perform public._t_como('comercial');
  v_x := public.responder_prazo_cliente(v_q1.id, false, 'prazo apertado');
  perform public._t_igual('pedido de entrega recusado', concat_ws('|', v_x.situacao, v_x.respondido_por = v_com, v_x.respondido_em is not null,
    v_x.motivo_resposta, v_x.campo), concat_ws('|', 'recusado', true, true, 'prazo apertado', 'entrega'));
  perform public._t_igual('recusar a entrega não muda os prazos', public._t_prazos(v_i), concat_ws(' | ', v_hoje + 10, '18:00:00', v_hoje + 12));
  perform public._t_erra(public._t_resp(v_q1.id, true), 'Este pedido já foi respondido.');
  reset role;
  perform public._t_igual('a coordenação recebeu a recusa da entrega', (select count(*)::text from public.avisos a
    where a.job_id = v_i and a.tipo = 'prazo_resposta' and a.pessoa_id = v_coord and a.texto =
      format('Pedido de alteração do prazo de entrega para %s recusado · prazo apertado', to_char(v_hoje + 11, 'DD/MM'))), '1');
  perform public._t_igual('quem respondeu a entrega não recebe', public._t_avisos(v_i, 'comercial', 'prazo_resposta'), '0');

  -- cancelar o pedido de entrega (qualquer pessoa da coordenação); depois o comercial volta a alterar direto
  perform public._t_como('coordenacao');
  v_x := public.solicitar_prazo_entrega(v_i, v_hoje + 10, v_hoje + 11, 'tentar de novo');
  v_x := public.cancelar_pedido_prazo(v_x.id);
  perform public._t_igual('pedido de entrega cancelado', concat_ws('|', v_x.situacao, v_x.motivo_resposta, v_x.campo),
    concat_ws('|', 'recusado', 'Pedido cancelado por quem pediu.', 'entrega'));
  -- um pedido do prazo ao cliente pendente também impede o pedido de entrega
  v_x := public.solicitar_prazo_cliente(v_i, v_hoje + 12, v_hoje + 14, 'cliente pediu mais tempo');
  perform public._t_erra(public._t_pent(v_i, v_hoje + 10, v_hoje + 11, 'x'), 'Já existe um pedido aguardando resposta do comercial.');
  reset role;
  perform public._t_como('comercial');
  perform public.responder_prazo_cliente(v_x.id, true);                -- autorizar o do cliente (muda só o prazo ao cliente)
  reset role;
  perform public._t_igual('autorizar o prazo ao cliente não toca na entrega', public._t_prazos(v_i), concat_ws(' | ', v_hoje + 10, '18:00:00', v_hoje + 14));

  -- autorizar: aplica a entrega, deixa a hora e o prazo ao cliente
  perform public._t_como('coordenacao');
  v_q2 := public.solicitar_prazo_entrega(v_i, v_hoje + 10, v_hoje + 13, 'cliente confirmou');          -- agora cabe: o cliente foi para hoje+14
  reset role;
  perform public._t_como('comercial');
  v_x := public.responder_prazo_cliente(v_q2.id, true);
  perform public._t_igual('pedido de entrega autorizado', concat_ws('|', v_x.situacao, v_x.respondido_por = v_com, v_x.respondido_em is not null,
    v_x.motivo_resposta is null, v_x.campo), concat_ws('|', 'autorizado', true, true, true, 'entrega'));
  perform public._t_igual('autorizar aplica o prazo de entrega, hora e cliente intactos', public._t_prazos(v_i),
    concat_ws(' | ', v_hoje + 13, '18:00:00', v_hoje + 14));
  perform public._t_erra(public._t_resp(v_q2.id, true), '[PT409]');
  perform public._t_erra(public._t_resp(v_q2.id, false), 'Este pedido já foi respondido.');
  reset role;
  perform public._t_igual('a coordenação recebeu a autorização da entrega', (select count(*)::text from public.avisos a
    where a.job_id = v_i and a.tipo = 'prazo_resposta' and a.pessoa_id = v_coord and a.texto =
      format('Pedido de alteração do prazo de entrega para %s autorizado', to_char(v_hoje + 13, 'DD/MM'))), '1');
  perform public._t_igual('o aviso da resposta leva o campo', (select count(*)::text from public.avisos a
    where a.job_id = v_i and a.tipo = 'prazo_resposta' and a.dados ->> 'campo' = 'entrega' and a.dados ->> 'autorizado' = 'true'
      and a.pessoa_id = v_coord), '1');

  -- autorizar com a entrega já mudada por outra via (PT409) e com o prazo ao cliente que ficou antes da nova entrega (R3)
  perform public._t_como('coordenacao');
  v_q3 := public.solicitar_prazo_entrega(v_i, v_hoje + 13, v_hoje + 14, 'de novo');
  reset role;
  update public.jobs set prazo = v_hoje + 12 where id = v_i;                                -- mudou por fora (prorrogação, stand by)
  perform public._t_como('comercial');
  perform public._t_erra(public._t_resp(v_q3.id, true), 'O prazo mudou desde o pedido. Recuse e peça de novo.');
  perform public._t_erra(public._t_resp(v_q3.id, true), '[PT409]');
  reset role;
  update public.jobs set prazo = v_hoje + 13, prazo_cliente = v_hoje + 13 where id = v_i;   -- a entrega voltou; o cliente andou para trás
  perform public._t_como('comercial');
  perform public._t_erra(public._t_resp(v_q3.id, true),
    format('O prazo ao cliente (%s) não pode ser anterior ao prazo de entrega (%s).', to_char(v_hoje + 13, 'DD/MM'), to_char(v_hoje + 14, 'DD/MM')));
  v_x := public.responder_prazo_cliente(v_q3.id, false);
  perform public._t_igual('recusar vale mesmo com os prazos mudados', v_x.situacao::text, 'recusado');
  reset role;
  perform public._t_igual('nada mudou nas recusas da entrega', public._t_prazos(v_i), concat_ws(' | ', v_hoje + 13, '18:00:00', v_hoje + 13));

  -- recusar vale em qualquer situação do job (liberado), para a entrega também
  update public.jobs set liberado_em = now() where id = v_i;
  insert into public.prazo_historico (job_id, campo, de_data, para_data, motivo, origem, situacao, solicitado_por)
    values (v_i, 'entrega', v_hoje + 13, v_hoje + 14, 'pedido com o job liberado', 'pedido', 'pendente', v_coord)
    returning * into v_x;
  perform public._t_como('comercial');
  perform public._t_erra(public._t_resp(v_x.id, true), 'Este job já foi liberado ao cliente.');
  v_x := public.responder_prazo_cliente(v_x.id, false, 'o job já foi liberado');
  perform public._t_igual('recusar a entrega com o job liberado', v_x.situacao::text, 'recusado');
  reset role;

  -- 13. Restrições da tabela --------------------------------------------------------------------------------------------
  perform public._t_erra(format('insert into public.prazo_historico (job_id, campo, para_data, para_hora, motivo, origem, situacao) '
    'values (%L, ''cliente'', %L, ''18:00'', ''x'', ''manual'', ''aplicado'')', v_a, v_hoje), 'prazo_historico_cliente');
  -- T-161: o pedido de entrega cabe na tabela (a restrição antiga saiu), mas nunca com hora nem de uma parte
  perform public._t_erra(format('insert into public.prazo_historico (job_id, campo, para_data, para_hora, motivo, origem, situacao) '
    'values (%L, ''entrega'', %L, ''18:00'', ''x'', ''pedido'', ''pendente'')', v_c, v_hoje), 'prazo_historico_pedido_sem_hora');
  perform public._t_erra(format('insert into public.prazo_historico (job_id, campo, para_data, parte_id, motivo, origem, situacao) '
    'values (%L, ''entrega'', %L, %L, ''x'', ''pedido'', ''pendente'')', v_c, v_hoje,
    (select p.id from public.job_etapa_partes p join public.job_etapas e on e.id = p.etapa_id where e.job_id = v_a limit 1)),
    'prazo_historico_pedido_do_job');
  perform public._t_erra(format('insert into public.prazo_historico (job_id, campo, para_data, motivo, origem, situacao) '
    'values (%L, ''cliente'', %L, ''x'', ''pedido'', ''aplicado'')', v_c, v_hoje), 'prazo_historico_pedido_situacao');
  perform public._t_erra(format('insert into public.prazo_historico (job_id, campo, para_data, motivo, origem, situacao) '
    'values (%L, ''cliente'', %L, ''x'', ''manual'', ''pendente'')', v_c, v_hoje), 'prazo_historico_pedido_situacao');
  perform public._t_erra(format('insert into public.prazo_historico (job_id, campo, para_data, motivo, origem, situacao, respondido_por) '
    'values (%L, ''cliente'', %L, ''x'', ''pedido'', ''pendente'', %L)', v_c, v_hoje, v_com), 'prazo_historico_pendente');
  perform public._t_erra(format('insert into public.prazo_historico (job_id, campo, para_data, motivo, origem, situacao) '
    'values (%L, ''cliente'', %L, ''x'', ''pedido'', ''autorizado'')', v_c, v_hoje), 'prazo_historico_respondido');
  perform public._t_erra(format('insert into public.prazo_historico (job_id, campo, para_data, motivo, origem, situacao, respondido_por, respondido_em, motivo_resposta) '
    'values (%L, ''cliente'', %L, ''x'', ''pedido'', ''recusado'', %L, now(), '' '')', v_c, v_hoje, v_com), 'prazo_historico_motivo_resposta');
  insert into public.prazo_historico (job_id, campo, para_data, motivo, origem, situacao) values (v_c, 'cliente', v_hoje, 'x', 'pedido', 'pendente');
  perform public._t_erra(format('insert into public.prazo_historico (job_id, campo, para_data, motivo, origem, situacao) '
    'values (%L, ''cliente'', %L, ''y'', ''pedido'', ''pendente'')', v_c, v_hoje), 'prazo_historico_um_pedido');

  -- 14. Quem lê o registro ----------------------------------------------------------------------------------------------
  foreach v_txt in array array['coordenacao', 'comercial', 'financeiro'] loop
    perform public._t_como(v_txt);
    perform public._t_igual(v_txt || ' lê o registro', (select (count(*) > 0)::text from public.prazo_historico where job_id = v_a), 'true');
    perform public._t_erra('insert into public.prazo_historico (job_id, para_data, motivo, origem, situacao) values (''' || v_a || ''', now(), ''x'', ''manual'', ''aplicado'')', '[42501]');
    reset role;
  end loop;
  perform public._t_como('executor');
  perform public._t_igual('executor não lê o registro', (select count(*)::text from public.prazo_historico), '0');
  reset role;

  -- 15. Auditoria (a tabela passa a ser auditada) com o contexto -----------------------------------------------------------
  perform public._t_igual('auditoria do pedido (quem pediu, com contexto)', (exists (
    select 1 from public.auditoria where tabela = 'prazo_historico' and registro_id = v_p1.id::text and acao = 'insert'
      and por = v_coord and contexto = 'pedido de prazo ao cliente do job 999741'))::text, 'true');
  perform public._t_igual('auditoria da resposta (quem respondeu, com contexto)', (exists (
    select 1 from public.auditoria where tabela = 'prazo_historico' and registro_id = v_p3.id::text and acao = 'update'
      and por = v_com and contexto = 'resposta ao pedido de prazo do job 999741' and 'situacao' = any (campos_alterados)))::text, 'true');
  perform public._t_igual('auditoria do pedido de entrega (quem pediu, com contexto)', (exists (
    select 1 from public.auditoria where tabela = 'prazo_historico' and registro_id = v_q1.id::text and acao = 'insert'
      and por = v_coord and contexto = 'pedido de prazo de entrega do job 999749'))::text, 'true');
  perform public._t_igual('auditoria da autorização da entrega (quem respondeu, com contexto)', (exists (
    select 1 from public.auditoria where tabela = 'prazo_historico' and registro_id = v_q2.id::text and acao = 'update'
      and por = v_com and contexto = 'resposta ao pedido de prazo do job 999749' and 'situacao' = any (campos_alterados)))::text, 'true');
  perform public._t_igual('auditoria do prazo de entrega do job na autorização', (exists (
    select 1 from public.auditoria where tabela = 'jobs' and registro_id = v_i::text and por = v_com
      and contexto = 'resposta ao pedido de prazo do job 999749' and 'prazo' = any (campos_alterados)
      and not 'prazo_cliente' = any (campos_alterados)))::text, 'true');
  perform public._t_igual('auditoria do cancelamento', (exists (
    select 1 from public.auditoria where tabela = 'prazo_historico' and registro_id = v_p1.id::text and acao = 'update'
      and por = v_coord and contexto = 'cancelamento do pedido de prazo'))::text, 'true');
  perform public._t_igual('auditoria do prazo do job na prorrogação', (exists (
    select 1 from public.auditoria where tabela = 'jobs' and registro_id = v_a::text and por = v_coord
      and contexto = 'prorrogação de prazos do job 999741' and 'prazo' = any (campos_alterados)
      and 'prazo_cliente' = any (campos_alterados)))::text, 'true');
  perform public._t_igual('auditoria do prazo de entrega na alteração direta', (exists (
    select 1 from public.auditoria where tabela = 'jobs' and registro_id = v_b::text and por = v_com
      and contexto = 'prazo de entrega do job 999742' and 'prazo' = any (campos_alterados)))::text, 'true');
  perform public._t_igual('auditoria do prazo ao cliente na alteração direta', (exists (
    select 1 from public.auditoria where tabela = 'jobs' and registro_id = v_a::text and por = v_com
      and contexto = 'prazo ao cliente do job 999741' and 'prazo_cliente' = any (campos_alterados)))::text, 'true');

  set constraints all immediate;
end
$teste$;

select 'tudo certo' as resultado;

rollback;
