-- Teste de comportamento das correções (T-76: criar_rodada_de_correcao, pedir_correcao_ao_tradutor e
-- desfazer_correcao; T-81: devolver_para_edt) contra o banco descartável do CI (npm run teste:banco). Tudo roda numa transação que termina em ROLLBACK: nada fica gravado.
--
--   npx supabase db query -f scripts/testes-banco/correcoes.sql
--
-- Usa as pessoas de teste `rls:*` (npm run rls:preparar), um cliente e um executor externo da homologação (npm run
-- dados-teste). Se algo estiver errado, o script para com "FALHOU: ..."; se tudo passar, devolve "tudo certo".
-- Dentro de uma transação now() não muda: etapas e partes nascem com atualizado_em antigo (v_v), para que qualquer
-- gravação mude a versão e o conflito possa ser conferido.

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
-- As etapas do job numa linha: ordem.sigla.origem.rodada.marcas (F = revisor finaliza, E = com erros, C = todas as
-- partes concluídas, X = removida).
create function public._t_job(p_job uuid) returns text
language sql security definer set search_path = public as $$
  select string_agg(format('%s.%s.%s.%s.%s', e.ordem, e.etapa_cod, e.origem, e.rodada, concat(
           case when e.revisor_finaliza then 'F' end,
           case when e.com_erros then 'E' end,
           case when not exists (select 1 from public.job_etapa_partes p where p.etapa_id = e.id and p.concluida_em is null)
                then 'C' end,
           case when e.removida_em is not null then 'X' end)), ' ' order by e.ordem)
  from public.job_etapas e where e.job_id = p_job
$$;
-- A etapa viva (a última criada, pela ordem) daquela sigla, e a primeira parte dela.
create function public._t_etapa(p_job uuid, p_ordem integer) returns uuid
language sql security definer set search_path = public as $$
  select id from public.job_etapas where job_id = p_job and ordem = p_ordem
$$;
create function public._t_parte_de(p_job uuid, p_ordem integer) returns uuid
language sql security definer set search_path = public as $$
  select p.id from public.job_etapa_partes p join public.job_etapas e on e.id = p.etapa_id
  where e.job_id = p_job and e.ordem = p_ordem order by p.numero limit 1
$$;
-- executor|palavras|prazo da primeira parte da etapa naquela posição.
create function public._t_dados(p_job uuid, p_ordem integer) returns text
language sql security definer set search_path = public as $$
  select format('%s|%s|%s', coalesce(p.executor_id::text, '-'), coalesce(p.palavras::text, '-'),
                coalesce(p.prazo::text, '-'))
  from public.job_etapa_partes p where p.id = public._t_parte_de(p_job, p_ordem)
$$;
create function public._t_eventos(p_parte uuid, p_tipo text) returns text
language sql security definer set search_path = public as $$
  select count(*)::text from public.trabalho_eventos where parte_id = p_parte and tipo::text = p_tipo
$$;
create function public._t_linhas(p_job uuid) returns text
language sql security definer set search_path = public as $$
  select format('%s|%s',
    (select count(*) from public.job_etapas where job_id = p_job),
    (select count(*) from public.job_etapa_partes p join public.job_etapas e on e.id = p.etapa_id where e.job_id = p_job))
$$;
grant execute on function public._t_uid(text), public._t_como(text), public._t_anonimo(),
  public._t_erra(text, text), public._t_igual(text, text, text), public._t_job(uuid), public._t_etapa(uuid, integer),
  public._t_parte_de(uuid, integer), public._t_dados(uuid, integer), public._t_eventos(uuid, text),
  public._t_linhas(uuid) to public;

do $teste$
declare
  v_exec uuid;  v_coord uuid;  v_ext uuid;  v_cli uuid;  v_pago uuid;
  v_v    timestamptz := '2026-12-01T10:00:00Z';
  v_velha text := '2000-01-01T00:00:00Z';
  v_orc uuid;  v_op uuid;  v_i uuid;  v_i2 uuid;  v_d uuid;  v_d2 uuid;
  -- job A (dois itens): TRD de fora (feita) → REV (revisor finaliza) → FIN → DGR removida → TRD de outro item
  v_job uuid := gen_random_uuid();
  v_trd uuid;  v_rev uuid;  v_rev2 uuid;  v_trd2 uuid;
  v_prev uuid;  v_prev2 uuid;
  -- job B: tradutor da equipe; job C: editoração (EDT → CONF EDT → FIN); job D: recusas
  v_jobb uuid;  v_jobc uuid;  v_jobd uuid;  v_job_sem uuid;
  v_mortos uuid[] := '{}';
  -- devolver_para_edt (T-81): sem editoração antes; conferência dividida; sem executor; a parte que confere
  v_job_se uuid;  v_job_div uuid;  v_job_nin uuid;  v_pconf uuid;
  v_j uuid;  v_e uuid;
  -- T-176: correção do serviço inteiro (revisão dividida): job E (tradutor de fora), job F (tradutor da equipe)
  v_jobe uuid;  v_jobf uuid;  v_lidas jsonb;  v_pe uuid[];  v_trde uuid;
  v_json jsonb;
  v_antes text;
  v_lida timestamptz;
  v_txt text;
  v_f text;
  v_avisos bigint;
  n integer;
begin
  select id into v_exec from public.pessoas where id_legado = 'rls:executor';
  select id into v_coord from public.pessoas where id_legado = 'rls:coordenacao';
  if v_exec is null or v_coord is null then
    raise exception 'FALHOU: pessoas de teste rls:* ausentes (npm run rls:preparar)';
  end if;
  select id into v_ext from public.pessoas where tipo = 'EXT' and ativo and perfil is null order by id limit 1;
  select id into v_cli from public.clientes order by criado_em, id limit 1;
  if v_ext is null or v_cli is null then
    raise exception 'FALHOU: falta cliente ou executor externo na homologação (npm run dados-teste)';
  end if;

  -- 0. Privilégios --------------------------------------------------------------------------------------------------
  foreach v_f in array array['public.pedir_correcao_ao_tradutor(uuid, timestamptz, jsonb)',
      'public.desfazer_correcao(uuid, timestamptz)', 'public.devolver_para_edt(uuid, timestamptz)'] loop
    perform public._t_igual('authenticated executa ' || v_f, has_function_privilege('authenticated', v_f, 'execute')::text, 'true');
    perform public._t_igual('anon não executa ' || v_f, has_function_privilege('anon', v_f, 'execute')::text, 'false');
    perform public._t_igual('service_role não executa ' || v_f, has_function_privilege('service_role', v_f, 'execute')::text, 'false');
  end loop;
  v_f := 'public.criar_rodada_de_correcao(uuid, text)';
  foreach v_txt in array array['authenticated', 'anon', 'service_role'] loop
    perform public._t_igual('interna sem grant: ' || v_txt, has_function_privilege(v_txt, v_f, 'execute')::text, 'false');
  end loop;

  -- 1. Dados (dono do banco; sem gastar número) ----------------------------------------------------------------------
  -- Cada job: um orçamento com um item e um destino; o job A tem um segundo item.
  for n in 1 .. 8 loop
    v_orc := gen_random_uuid();  v_op := gen_random_uuid();  v_i := gen_random_uuid();  v_d := gen_random_uuid();
    v_j := gen_random_uuid();
    insert into public.orcamentos (id, numero_legado, cliente_id, moeda) values (v_orc, 'T76-' || v_orc, v_cli, 'BRL');
    insert into public.orcamento_opcoes (id, orcamento_id, moeda, numero) values (v_op, v_orc, 'BRL', 1);
    insert into public.orcamento_itens (id, opcao_id, moeda, ordem, servico) values (v_i, v_op, 'BRL', 0, 'simples');
    insert into public.orcamento_item_destinos (id, item_id, moeda, ordem, preco_unitario) values (v_d, v_i, 'BRL', 0, 0.1);
    insert into public.jobs (id, orcamento_id, opcao_id, numero) values (v_j, v_orc, v_op, 999760 + n);
    if n = 1 then
      v_job := v_j;
      v_i2 := gen_random_uuid();  v_d2 := gen_random_uuid();
      insert into public.orcamento_itens (id, opcao_id, moeda, ordem, servico) values (v_i2, v_op, 'BRL', 1, 'simples');
      insert into public.orcamento_item_destinos (id, item_id, moeda, ordem, preco_unitario) values (v_d2, v_i2, 'BRL', 0, 0.1);
      insert into public.job_etapas (job_id, item_id, destino_id, cadeia, ordem, etapa_cod, revisor_finaliza, removida_em, atualizado_em) values
        (v_j, v_i, v_d, 1, 1, 'TRD', false, null, v_v), (v_j, v_i, v_d, 1, 2, 'REV', true, null, v_v),
        (v_j, v_i, v_d, 1, 3, 'FIN', false, null, v_v), (v_j, v_i, v_d, 1, 4, 'DGR', false, now(), v_v),
        (v_j, v_i2, v_d2, 2, 5, 'TRD', false, null, v_v);
    elsif n = 2 then   -- tradutor da equipe
      v_jobb := v_j;
      insert into public.job_etapas (job_id, item_id, destino_id, cadeia, ordem, etapa_cod, atualizado_em) values
        (v_j, v_i, v_d, 1, 1, 'TRD', v_v), (v_j, v_i, v_d, 1, 2, 'REV', v_v);
    elsif n = 3 then   -- editoração
      v_jobc := v_j;
      insert into public.job_etapas (job_id, item_id, destino_id, cadeia, ordem, etapa_cod, atualizado_em) values
        (v_j, v_i, v_d, 1, 1, 'EDT', v_v), (v_j, v_i, v_d, 1, 2, 'CONF EDT', v_v), (v_j, v_i, v_d, 1, 3, 'FIN', v_v);
    elsif n = 4 then   -- recusas: revisão dividida (item único, duas partes)
      v_jobd := v_j;
      insert into public.job_etapas (job_id, item_id, destino_id, cadeia, ordem, etapa_cod, atualizado_em) values
        (v_j, v_i, v_d, 1, 1, 'TRD', v_v), (v_j, v_i, v_d, 1, 2, 'REV', v_v), (v_j, v_i, v_d, 1, 3, 'FIN', v_v);
    elsif n = 5 then   -- revisão sem tradução antes
      v_job_sem := v_j;
      insert into public.job_etapas (job_id, item_id, destino_id, cadeia, ordem, etapa_cod, atualizado_em)
        values (v_j, v_i, v_d, 1, 1, 'REV', v_v);
    else   -- 6 a 8: liberado, cancelado e desfeito
      insert into public.job_etapas (job_id, item_id, destino_id, cadeia, ordem, etapa_cod, atualizado_em) values
        (v_j, v_i, v_d, 1, 1, 'TRD', v_v), (v_j, v_i, v_d, 1, 2, 'REV', v_v);
      v_mortos := v_mortos || v_j;
    end if;
  end loop;
  -- Uma parte por etapa: TRD com o tradutor de fora (no job B, com a equipe); REV e CONF EDT com a coordenação e o
  -- executor; FIN e DGR sem executor.
  insert into public.job_etapa_partes (etapa_id, numero, executor_id, palavras, prazo, atualizado_em)
  select e.id, 1,
         case e.etapa_cod
           when 'TRD' then case when e.job_id = v_jobb then v_exec else v_ext end
           when 'REV' then v_coord
           when 'EDT' then v_exec
           when 'CONF EDT' then v_exec
         end,
         case when e.etapa_cod = 'TRD' then 1000 end, date '2026-12-15', v_v
  from public.job_etapas e where e.job_id in (select id from public.jobs where numero between 999761 and 999768);
  insert into public.job_etapa_partes (etapa_id, numero, executor_id, atualizado_em)
    values (public._t_etapa(v_jobd, 2), 2, v_exec, v_v);
  -- Traduções e editoração entregues.
  update public.job_etapa_partes set concluida_em = now(), concluida_por = v_coord
  where id in (public._t_parte_de(v_job, 1), public._t_parte_de(v_jobb, 1), public._t_parte_de(v_jobc, 1));
  update public.jobs set liberado_em = now() where id = v_mortos[1];
  update public.jobs set cancelado_em = now() where id = v_mortos[2];
  update public.jobs set aprovacao_desfeita_em = now(), aprovacao_desfeita_por = v_coord, numero = null where id = v_mortos[3];
  update public.job_etapas set desfeita_em = now(), desfeita_por = v_coord where job_id = v_mortos[3];
  set constraints all immediate;
  set constraints all deferred;
  v_trd := public._t_etapa(v_job, 1);
  v_rev := public._t_etapa(v_job, 2);
  v_prev := public._t_parte_de(v_job, 2);
  v_antes := '1.TRD.gerada.1.C 2.REV.gerada.1.F 3.FIN.gerada.1. 4.DGR.gerada.1.X 5.TRD.gerada.1.';
  perform public._t_igual('situação inicial do job A', public._t_job(v_job), v_antes);
  select count(*) into v_avisos from public.avisos;

  -- 2. Perfis: só a coordenação ---------------------------------------------------------------------------------------
  foreach v_txt in array array['comercial', 'financeiro', 'executor', 'inativo'] loop
    perform public._t_como(v_txt);
    perform public._t_erra(format('select public.pedir_correcao_ao_tradutor(%L)', v_prev), '[42501]');
    perform public._t_erra(format('select public.pedir_correcao_ao_tradutor(%L)', gen_random_uuid()), '[42501]');
    perform public._t_erra(format('select public.desfazer_correcao(%L)', v_rev), '[42501]');
    perform public._t_erra(format('select public.desfazer_correcao(%L)', gen_random_uuid()), '[42501]');
    perform public._t_erra(format('select public.criar_rodada_de_correcao(%L, ''tradutor'')', v_prev), '[42501]');
    reset role;
  end loop;
  perform public._t_anonimo();
  perform public._t_erra(format('select public.pedir_correcao_ao_tradutor(%L)', v_prev), '[42501]');
  perform public._t_erra(format('select public.desfazer_correcao(%L)', v_rev), '[42501]');
  reset role;
  perform public._t_como('coordenacao');
  perform public._t_erra(format('select public.criar_rodada_de_correcao(%L, ''tradutor'')', v_prev), '[42501]');

  -- 3. Recusas do pedido ----------------------------------------------------------------------------------------------
  perform public._t_erra(format('select public.pedir_correcao_ao_tradutor(%L)', gen_random_uuid()), 'Parte não encontrada.');
  perform public._t_erra(format('select public.pedir_correcao_ao_tradutor(%L, %L)', v_prev, v_velha), '[PT409]');
  perform public._t_erra(format('select public.pedir_correcao_ao_tradutor(%L)', public._t_parte_de(v_job, 3)),
    'A correção ao tradutor é pedida na revisão.');
  perform public._t_erra(format('select public.pedir_correcao_ao_tradutor(%L)', public._t_parte_de(v_job, 1)),
    'Esta etapa já foi concluída.');
  perform public._t_erra(format('select public.pedir_correcao_ao_tradutor(%L)', public._t_parte_de(v_job, 4)),
    'Esta etapa foi removida do job.');
  perform public._t_erra(format('select public.pedir_correcao_ao_tradutor(%L)', public._t_parte_de(v_jobb, 2)),
    'A correção é pedida quando o tradutor é de fora.');
  -- T-176: a revisão dividida vale para o serviço inteiro, mas só com as partes lidas (secção 10).
  perform public._t_erra(format('select public.pedir_correcao_ao_tradutor(%L)', public._t_parte_de(v_jobd, 2)),
    'Dados inválidos (alocação).');
  perform public._t_erra(format('select public.pedir_correcao_ao_tradutor(%L)', public._t_parte_de(v_job_sem, 1)),
    'Não há tradução antes desta revisão.');
  perform public._t_erra(format('select public.pedir_correcao_ao_tradutor(%L)', public._t_parte_de(v_mortos[1], 2)),
    'Este job já foi liberado ao cliente.');
  perform public._t_erra(format('select public.pedir_correcao_ao_tradutor(%L)', public._t_parte_de(v_mortos[2], 2)),
    'Este job foi cancelado.');
  perform public._t_erra(format('select public.pedir_correcao_ao_tradutor(%L)', public._t_parte_de(v_mortos[3], 2)),
    'Este job não está mais ativo.');
  reset role;
  -- (b) Stand by: não se pede.
  insert into public.standby_periodos (job_id, inicio, motivo, iniciado_por)
    values (v_job, date '2026-12-01', '[TESTE] correção', v_coord);
  perform public._t_como('coordenacao');
  perform public._t_erra(format('select public.pedir_correcao_ao_tradutor(%L)', v_prev),
    'Job em stand by: não dá para pedir correção.');
  reset role;
  update public.standby_periodos set fim = date '2026-12-01', dias_uteis_parados = 0, encerrado_por = v_coord
  where job_id = v_job;
  perform public._t_igual('nada gravado depois das recusas', public._t_job(v_job), v_antes);

  -- 4. O pedido: numeração (com etapa removida no meio e outro item depois), executores, palavras e caixa --------------
  update public.jobs set pronto_em = now(), pronto_por = v_coord where id = v_job;
  -- A revisão está iniciada e pausada. (O gatilho muda atualizado_em: a tela manda a versão que leu.)
  update public.job_etapa_partes set iniciada_em = now(), pausada = true where id = v_prev;
  select atualizado_em into v_lida from public.job_etapa_partes where id = v_prev;
  perform public._t_como('coordenacao');
  v_json := public.pedir_correcao_ao_tradutor(v_prev, v_lida);
  perform public._t_igual('criada', v_json ->> 'criada', 'true');
  perform public._t_igual('rodada nova', v_json ->> 'rodada', '2');
  -- clique repetido, ainda com a versão antiga: a mesma rodada, sem gravar
  perform public._t_igual('clique repetido não cria', public.pedir_correcao_ao_tradutor(v_prev, v_v) ->> 'criada', 'false');
  perform public._t_igual('clique repetido devolve a mesma rodada',
    (public.pedir_correcao_ao_tradutor(v_prev, v_v) -> 'etapas')::text, (v_json -> 'etapas')::text);
  reset role;
  set constraints all immediate;
  set constraints all deferred;
  v_trd2 := (v_json -> 'etapas' ->> 0)::uuid;
  v_rev2 := (v_json -> 'etapas' ->> 1)::uuid;
  v_prev2 := public._t_parte_de(v_job, 4);
  perform public._t_igual('depois do pedido', public._t_job(v_job),
    '1.TRD.gerada.1.C 2.REV.gerada.1.EC 3.TRD.correcao.1. 4.REV.rodada.2.F 5.FIN.gerada.1. 6.DGR.gerada.1.X 7.TRD.gerada.1.');
  perform public._t_igual('ids devolvidos', v_trd2::text || v_rev2::text,
    public._t_etapa(v_job, 3)::text || public._t_etapa(v_job, 4)::text);
  perform public._t_igual('tradução de correção: mesmo tradutor, 0 palavras, sem prazo', public._t_dados(v_job, 3), v_ext || '|0|-');
  perform public._t_igual('nova revisão: mesmo revisor, 0 palavras, sem prazo', public._t_dados(v_job, 4), v_coord || '|0|-');
  perform public._t_igual('aponta para a revisão que pediu',
    (select count(*)::text from public.job_etapas
     where correcao_de_id = v_rev and item_id = (select item_id from public.job_etapas where id = v_rev) and cadeia = 1), '2');
  perform public._t_igual('parte que pediu: concluída pela coordenação, sem pausa',
    (select (concluida_em is not null and concluida_por = v_coord and not pausada)::text
     from public.job_etapa_partes where id = v_prev), 'true');
  perform public._t_igual('um evento concluir', public._t_eventos(v_prev, 'concluir'), '1');
  perform public._t_igual('sai o disponível para liberar',
    (select (pronto_em is null and pronto_por is null)::text from public.jobs where id = v_job), 'true');
  perform public._t_igual('7 etapas e 7 partes', public._t_linhas(v_job), '7|7');

  -- (e) Revisão desmarcada com a correção aberta: não abre segunda rodada a partir dela.
  perform public._t_como('coordenacao');
  perform public.reabrir_parte(v_prev);
  perform public._t_erra(format('select public.pedir_correcao_ao_tradutor(%L)', v_prev),
    'Já há uma correção aberta para esta revisão. Use Desfazer correção.');
  -- Recusas do desfazer
  perform public._t_erra(format('select public.desfazer_correcao(%L)', gen_random_uuid()), 'Etapa não encontrada.');
  perform public._t_erra(format('select public.desfazer_correcao(%L, %L)', v_trd2, v_velha), '[PT409]');
  foreach v_e in array array[v_trd, v_rev, v_rev2] loop
    perform public._t_erra(format('select public.desfazer_correcao(%L)', v_e), 'Esta etapa não é de uma correção.');
  end loop;
  perform public._t_erra(format('select public.desfazer_correcao(%L)', public._t_etapa(v_mortos[1], 1)),
    'Este job já foi liberado ao cliente.');
  perform public._t_erra(format('select public.desfazer_correcao(%L)', public._t_etapa(v_mortos[2], 1)),
    'Este job foi cancelado.');
  perform public._t_erra(format('select public.desfazer_correcao(%L)', public._t_etapa(v_mortos[3], 1)),
    'Este job não está mais ativo.');

  -- 5. Segunda rodada (3ª revisão) pedida na 2ª antes de a primeira correção ser entregue --------------------------------
  v_json := public.pedir_correcao_ao_tradutor(v_prev2);
  perform public._t_igual('3ª revisão', v_json ->> 'rodada', '3');
  -- Desmarcar a 2ª revisão não permite soltar a rodada mais nova.
  perform public.reabrir_parte(v_prev2);
  perform public._t_erra(format('select public.desfazer_correcao(%L)', v_trd2),
    'Há uma correção mais nova: desfaça primeiro a mais nova.');
  v_json := public.desfazer_correcao((v_json -> 'etapas' ->> 0)::uuid);
  perform public._t_igual('desfaz a mais nova', v_json ->> 'desfeita', 'true');
  perform public._t_igual('volta para a 2ª revisão', v_json ->> 'etapa_id', v_rev2::text);
  reset role;
  perform public._t_igual('depois de desfazer a mais nova', public._t_job(v_job),
    '1.TRD.gerada.1.C 2.REV.gerada.1.E 3.TRD.correcao.1. 4.REV.rodada.2.F 5.TRD.correcao.1.X 6.REV.rodada.3.FX '
    '7.FIN.gerada.1. 8.DGR.gerada.1.X 9.TRD.gerada.1.');

  -- (c) Trabalho concluído na rodada: não se desfaz.
  perform public._t_como('coordenacao');
  perform public.concluir_parte(public._t_parte_de(v_job, 3));
  perform public._t_erra(format('select public.desfazer_correcao(%L)', v_trd2),
    'Esta correção já tem trabalho concluído: não dá para desfazer.');
  perform public.reabrir_parte(public._t_parte_de(v_job, 3));

  -- (T-198) Parte da rodada paga adiantado: não se desfaz até o estorno.
  reset role;
  select count(*) into n from public.avisos;   -- os avisos do pagamento e do estorno não contam no item 9
  insert into public.externos (pessoa_id, categorias) values (v_ext, array['simples']::public.categoria_externo[])
    on conflict (pessoa_id) do nothing;
  update public.externos set pagamento_modo = 'antecipado', pagamento_dias = null where pessoa_id = v_ext;
  -- Custo só se lança em job com a cópia do orçamento aprovado (os jobs deste teste nascem sem ela).
  update public.jobs set orcamento_aprovado = jsonb_build_object('moeda', 'BRL', 'valor', '250.00') where id = v_job;
  perform public._t_como('coordenacao');
  -- Sem regra nem cotação para a correção: o valor é informado à mão.
  perform public.informar_custo(p_parte_id => public._t_parte_de(v_job, 3), p_valor => 90, p_moeda => 'BRL');
  v_pago :=(public.registrar_pagamento_fornecedor(v_ext, (now() at time zone 'America/Sao_Paulo')::date,
    jsonb_build_array(jsonb_build_object('parte_id', public._t_parte_de(v_job, 3), 'valor', 90,
      'versao', (select x.versao from public.partes_externas_dos_jobs(array[v_job]) x
                 where x.parte_id = public._t_parte_de(v_job, 3))))) ->> 'pagamento_id')::uuid;
  perform public._t_erra(format('select public.desfazer_correcao(%L)', v_trd2),
    'Esta correção tem parte já paga ao fornecedor. Estorne o pagamento antes de desfazer.');
  perform public.estornar_pagamento_fornecedor(v_pago, 'teste');
  reset role;
  v_avisos := v_avisos + (select count(*) from public.avisos) - n;
  perform public._t_como('coordenacao');

  -- 6. Desfazer, também em stand by; (d) a caixa volta; nada se apaga ---------------------------------------------------
  perform public.concluir_parte(v_prev);   -- a revisão que pediu, de novo concluída: o desfazer a reabre
  reset role;
  insert into public.standby_periodos (job_id, inicio, motivo, iniciado_por)
    values (v_job, date '2026-12-02', '[TESTE] correção', v_coord);
  update public.jobs set pronto_em = now(), pronto_por = v_coord where id = v_job;
  n := public._t_eventos(v_prev, 'reabrir')::integer;
  select atualizado_em into v_lida from public.job_etapas where id = v_trd2;
  perform public._t_como('coordenacao');
  v_json := public.desfazer_correcao(v_trd2, v_lida);
  perform public._t_igual('desfeita', v_json ->> 'desfeita', 'true');
  perform public._t_igual('as duas saem', jsonb_array_length(v_json -> 'removidas')::text, '2');
  perform public._t_igual('clique repetido no desfazer', public.desfazer_correcao(v_trd2, v_v) ->> 'desfeita', 'false');
  reset role;
  perform public._t_igual('depois de desfazer', public._t_job(v_job),
    '1.TRD.gerada.1.C 2.REV.gerada.1.F 3.TRD.correcao.1.X 4.REV.rodada.2.FX 5.TRD.correcao.1.X 6.REV.rodada.3.FX '
    '7.FIN.gerada.1. 8.DGR.gerada.1.X 9.TRD.gerada.1.');
  perform public._t_igual('um evento reabrir a mais', public._t_eventos(v_prev, 'reabrir'), (n + 1)::text);
  perform public._t_igual('sai o disponível para liberar (desfazer)',
    (select (pronto_em is null)::text from public.jobs where id = v_job), 'true');
  perform public._t_igual('nada apagado', public._t_linhas(v_job), '9|9');
  update public.standby_periodos set fim = date '2026-12-02', dias_uteis_parados = 0, encerrado_por = v_coord
  where job_id = v_job and fim is null;

  -- Dá para pedir de novo, e o revisor finaliza passa outra vez para a revisão nova.
  perform public._t_como('coordenacao');
  perform public._t_igual('pede de novo', public.pedir_correcao_ao_tradutor(v_prev) ->> 'criada', 'true');
  reset role;
  set constraints all immediate;
  set constraints all deferred;
  perform public._t_igual('depois de pedir de novo', left(public._t_job(v_job), 69),
    '1.TRD.gerada.1.C 2.REV.gerada.1.EC 3.TRD.correcao.1. 4.REV.rodada.2.F');

  -- 7. Rodada de editoração (a peça que a T-81 usa): a interna com a pessoa do executor, e o desfazer -----------------
  v_prev := public._t_parte_de(v_jobc, 2);
  perform set_config('request.jwt.claims',
    json_build_object('sub', public._t_uid('executor'), 'role', 'authenticated')::text, true);
  perform public._t_erra(format('select public.criar_rodada_de_correcao(%L, ''outra'')', v_prev), 'Tipo de correção inválido.');
  perform public._t_erra(format('select public.criar_rodada_de_correcao(%L, ''tradutor'')', v_prev),
    'A correção ao tradutor é pedida na revisão.');
  perform public._t_erra(format('select public.criar_rodada_de_correcao(%L, ''edt'')', public._t_parte_de(v_jobc, 1)),
    'A volta para a editoração é pedida na conferência.');
  v_json := public.criar_rodada_de_correcao(v_prev, 'edt');
  perform public._t_igual('2ª editoração', v_json ->> 'rodada', '2');
  set constraints all immediate;
  set constraints all deferred;
  perform public._t_igual('rodada de editoração', public._t_job(v_jobc),
    '1.EDT.gerada.1.C 2.CONF EDT.gerada.1.EC 3.EDT.rodada.2. 4.CONF EDT.rodada.2. 5.FIN.gerada.1.');
  perform public._t_igual('editorador, palavras em branco', public._t_dados(v_jobc, 3), v_exec || '|-|-');
  perform public._t_igual('quem conferiu, palavras em branco', public._t_dados(v_jobc, 4), v_exec || '|-|-');
  perform public._t_igual('concluída por quem conferiu',
    (select concluida_por::text from public.job_etapa_partes where id = v_prev), v_exec::text);
  update public.job_etapa_partes set concluida_em = null, concluida_por = null where id = v_prev;
  perform public._t_erra(format('select public.criar_rodada_de_correcao(%L, ''edt'')', v_prev),
    'Esta conferência já foi devolvida para a editoração. Avise a coordenação.');
  update public.job_etapa_partes set concluida_em = now(), concluida_por = v_exec where id = v_prev;
  perform public._t_como('coordenacao');
  perform public._t_igual('desfaz a rodada de editoração',
    public.desfazer_correcao(public._t_etapa(v_jobc, 3)) ->> 'desfeita', 'true');
  reset role;
  perform public._t_igual('conferência pendente de novo', public._t_job(v_jobc),
    '1.EDT.gerada.1.C 2.CONF EDT.gerada.1. 3.EDT.rodada.2.X 4.CONF EDT.rodada.2.X 5.FIN.gerada.1.');

  -- 8. "Devolver para EDT" (T-81): quem confere a editoração ----------------------------------------------------------
  -- Três jobs a mais: sem editoração antes da conferência; conferência dividida; conferência sem executor.
  for n in 9 .. 11 loop
    v_orc := gen_random_uuid();  v_op := gen_random_uuid();  v_i := gen_random_uuid();  v_d := gen_random_uuid();
    v_j := gen_random_uuid();
    insert into public.orcamentos (id, numero_legado, cliente_id, moeda) values (v_orc, 'T81-' || v_orc, v_cli, 'BRL');
    insert into public.orcamento_opcoes (id, orcamento_id, moeda, numero) values (v_op, v_orc, 'BRL', 1);
    insert into public.orcamento_itens (id, opcao_id, moeda, ordem, servico) values (v_i, v_op, 'BRL', 0, 'simples');
    insert into public.orcamento_item_destinos (id, item_id, moeda, ordem, preco_unitario) values (v_d, v_i, 'BRL', 0, 0.1);
    insert into public.jobs (id, orcamento_id, opcao_id, numero) values (v_j, v_orc, v_op, 999760 + n);
    insert into public.job_etapas (job_id, item_id, destino_id, cadeia, ordem, etapa_cod, atualizado_em) values
      (v_j, v_i, v_d, 1, 1, 'CONF EDT', v_v), (v_j, v_i, v_d, 1, 2, 'FIN', v_v);
    insert into public.job_etapa_partes (etapa_id, numero, executor_id, atualizado_em) values
      (public._t_etapa(v_j, 1), 1, case when n < 11 then v_exec end, v_v),
      (public._t_etapa(v_j, 2), 1, null, v_v);
    if n = 9 then
      v_job_se := v_j;
    elsif n = 10 then
      v_job_div := v_j;
      insert into public.job_etapa_partes (etapa_id, numero, executor_id, atualizado_em)
        values (public._t_etapa(v_j, 1), 2, v_exec, v_v);
    else
      v_job_nin := v_j;
    end if;
  end loop;
  set constraints all immediate;
  set constraints all deferred;

  -- A conferência do job C voltou a pendente no item 7, sem início.
  v_pconf := public._t_parte_de(v_jobc, 2);
  v_antes := public._t_job(v_jobc);

  -- Perfis e dono
  foreach v_txt in array array['comercial', 'financeiro', 'inativo'] loop
    perform public._t_como(v_txt);
    perform public._t_erra(format('select public.devolver_para_edt(%L)', v_pconf), '[42501]');
    perform public._t_erra(format('select public.devolver_para_edt(%L)', gen_random_uuid()), '[42501]');
    reset role;
  end loop;
  perform public._t_anonimo();
  perform public._t_erra(format('select public.devolver_para_edt(%L)', v_pconf), '[42501]');
  reset role;
  -- Outro executor: a mesma conferência passada para outra pessoa, já iniciada.
  -- T-176: o gatilho não deixa trocar o executor de parte iniciada; aqui o caso é forçado (defesa de devolver_para_edt).
  alter table public.job_etapa_partes disable trigger job_etapa_partes_executor_travado;
  update public.job_etapa_partes set executor_id = v_coord, iniciada_em = now() where id = v_pconf;
  perform public._t_como('executor');
  perform public._t_erra(format('select public.devolver_para_edt(%L)', v_pconf), 'Esta parte é de outra pessoa. [42501]');
  reset role;
  update public.job_etapa_partes set executor_id = v_exec, iniciada_em = null where id = v_pconf;
  alter table public.job_etapa_partes enable trigger job_etapa_partes_executor_travado;

  -- Recusas do executor dono
  perform public._t_como('executor');
  perform public._t_erra(format('select public.devolver_para_edt(%L)', gen_random_uuid()), 'Parte não encontrada.');
  perform public._t_erra(format('select public.devolver_para_edt(%L)', v_pconf),
    'Clique em Iniciar antes de devolver para a editoração.');
  perform public._t_erra(format('select public.devolver_para_edt(%L)', public._t_parte_de(v_jobc, 1)),
    'Esta etapa já foi concluída.');
  perform public._t_erra(format('select public.devolver_para_edt(%L)', public._t_parte_de(v_job_div, 1)),
    'A correção não vale para etapa dividida.');
  reset role;
  update public.job_etapa_partes set iniciada_em = now(), pausada = true where id = v_pconf;
  perform public._t_como('executor');
  perform public._t_erra(format('select public.devolver_para_edt(%L)', v_pconf),
    'Retome a parte antes de devolver para a editoração.');
  perform public._t_erra(format('select public.devolver_para_edt(%L, %L)', v_pconf, v_velha), '[PT409]');
  reset role;
  update public.job_etapa_partes set pausada = false where id = v_pconf;
  -- Recusas da coordenação (outra etapa, sem executor e job morto)
  perform public._t_como('coordenacao');
  perform public._t_erra(format('select public.devolver_para_edt(%L)', public._t_parte_de(v_job_se, 2)),
    'A volta para a editoração é pedida na conferência.');
  perform public._t_erra(format('select public.devolver_para_edt(%L)', public._t_parte_de(v_job_nin, 1)),
    'Esta parte está sem executor.');
  perform public._t_erra(format('select public.devolver_para_edt(%L)', public._t_parte_de(v_mortos[1], 2)),
    'Este job já foi liberado ao cliente.');
  perform public._t_erra(format('select public.devolver_para_edt(%L)', public._t_parte_de(v_mortos[2], 2)),
    'Este job foi cancelado.');
  perform public._t_erra(format('select public.devolver_para_edt(%L)', public._t_parte_de(v_mortos[3], 2)),
    'Este job não está mais ativo.');
  reset role;
  -- Stand by: nem o executor nem a coordenação devolvem.
  insert into public.standby_periodos (job_id, inicio, motivo, iniciado_por)
    values (v_jobc, date '2026-12-03', '[TESTE] correção', v_coord);
  foreach v_txt in array array['executor', 'coordenacao'] loop
    perform public._t_como(v_txt);
    perform public._t_erra(format('select public.devolver_para_edt(%L)', v_pconf),
      'Job em stand by: não dá para devolver para a editoração.');
    reset role;
  end loop;
  update public.standby_periodos set fim = date '2026-12-03', dias_uteis_parados = 0, encerrado_por = v_coord
  where job_id = v_jobc and fim is null;
  perform public._t_igual('nada gravado depois das recusas (devolver)', public._t_job(v_jobc), v_antes);

  -- O executor dono devolve, com a versão que leu; o clique repetido não cria outra rodada.
  update public.jobs set pronto_em = now(), pronto_por = v_coord where id = v_jobc;
  select atualizado_em into v_lida from public.job_etapa_partes where id = v_pconf;
  n := public._t_eventos(v_pconf, 'concluir')::integer;
  perform public._t_como('executor');
  v_json := public.devolver_para_edt(v_pconf, v_lida);
  perform public._t_igual('devolvida', v_json ->> 'criada', 'true');
  perform public._t_igual('2ª rodada de editoração', v_json ->> 'rodada', '2');
  perform public._t_igual('clique repetido não cria (devolver)',
    public.devolver_para_edt(v_pconf, v_v) ->> 'criada', 'false');
  perform public._t_igual('clique repetido devolve a mesma rodada (devolver)',
    (public.devolver_para_edt(v_pconf, v_v) -> 'etapas')::text, (v_json -> 'etapas')::text);
  reset role;
  set constraints all immediate;
  set constraints all deferred;
  perform public._t_igual('depois de devolver, a FIN continua pendente', public._t_job(v_jobc),
    '1.EDT.gerada.1.C 2.CONF EDT.gerada.1.EC 3.EDT.rodada.2. 4.CONF EDT.rodada.2. 5.EDT.rodada.2.X '
    '6.CONF EDT.rodada.2.X 7.FIN.gerada.1.');
  perform public._t_igual('nova editoração com o editorador', public._t_dados(v_jobc, 3), v_exec || '|-|-');
  perform public._t_igual('nova conferência com quem conferiu', public._t_dados(v_jobc, 4), v_exec || '|-|-');
  perform public._t_igual('um evento concluir a mais', public._t_eventos(v_pconf, 'concluir'), (n + 1)::text);
  perform public._t_igual('sai o disponível para liberar (devolver)',
    (select (pronto_em is null and pronto_por is null)::text from public.jobs where id = v_jobc), 'true');

  -- Conferência desmarcada com a editoração 2ª aberta: não abre segunda rodada a partir dela.
  perform public._t_como('coordenacao');
  perform public.reabrir_parte(v_pconf);
  reset role;
  perform public._t_como('executor');
  perform public._t_erra(format('select public.devolver_para_edt(%L)', v_pconf),
    'Esta conferência já foi devolvida para a editoração. Avise a coordenação.');
  reset role;
  perform public._t_como('coordenacao');
  perform public.concluir_parte(v_pconf);
  perform public._t_igual('desfazer a rodada devolvida',
    public.desfazer_correcao(public._t_etapa(v_jobc, 3)) ->> 'desfeita', 'true');
  reset role;
  perform public._t_igual('conferência pendente depois de desfazer',
    (select (p.concluida_em is null and not e.com_erros)::text
     from public.job_etapa_partes p join public.job_etapas e on e.id = p.etapa_id where p.id = v_pconf), 'true');
  -- Conferência concluída sem erros (gravada direto, para não criar o aviso "concluído"): recusa.
  update public.job_etapa_partes set concluida_em = now(), concluida_por = v_exec where id = v_pconf;
  perform public._t_como('executor');
  perform public._t_erra(format('select public.devolver_para_edt(%L)', v_pconf), 'Esta etapa já foi concluída.');
  reset role;

  -- A coordenação devolve direto (sem início); sem editoração antes, a nova EDT nasce sem executor.
  perform public._t_como('coordenacao');
  v_json := public.devolver_para_edt(public._t_parte_de(v_job_se, 1));
  perform public._t_igual('a coordenação devolve', v_json ->> 'criada', 'true');
  reset role;
  set constraints all immediate;
  set constraints all deferred;
  perform public._t_igual('rodada sem editoração antes', public._t_job(v_job_se),
    '1.CONF EDT.gerada.1.EC 2.EDT.rodada.2. 3.CONF EDT.rodada.2. 4.FIN.gerada.1.');
  perform public._t_igual('nova editoração sem executor', public._t_dados(v_job_se, 2), '-|-|-');

  -- 10. Correção do serviço inteiro (T-176): revisão dividida por documento --------------------------------------------------
  -- Job E: TRD de fora (feita) → REV em três documentos (coordenação, executor, coordenação; o 2º já concluído antes do
  -- pedido) → FIN. Job F: o mesmo com o tradutor da equipe. Parte sem arquivos também é divisão (mais de uma parte).
  for n in 12 .. 13 loop
    v_orc := gen_random_uuid();  v_op := gen_random_uuid();  v_i := gen_random_uuid();  v_d := gen_random_uuid();
    v_j := gen_random_uuid();
    insert into public.orcamentos (id, numero_legado, cliente_id, moeda) values (v_orc, 'T176-' || v_orc, v_cli, 'BRL');
    insert into public.orcamento_opcoes (id, orcamento_id, moeda, numero) values (v_op, v_orc, 'BRL', 1);
    insert into public.orcamento_itens (id, opcao_id, moeda, ordem, servico) values (v_i, v_op, 'BRL', 0, 'simples');
    insert into public.orcamento_item_destinos (id, item_id, moeda, ordem, preco_unitario) values (v_d, v_i, 'BRL', 0, 0.1);
    insert into public.jobs (id, orcamento_id, opcao_id, numero) values (v_j, v_orc, v_op, 999760 + n);
    insert into public.job_etapas (job_id, item_id, destino_id, cadeia, ordem, etapa_cod, revisor_finaliza, atualizado_em) values
      (v_j, v_i, v_d, 1, 1, 'TRD', false, v_v), (v_j, v_i, v_d, 1, 2, 'REV', true, v_v),
      (v_j, v_i, v_d, 1, 3, 'FIN', false, v_v);
    insert into public.job_etapa_partes (etapa_id, numero, executor_id, palavras, atualizado_em) values
      (public._t_etapa(v_j, 1), 1, case when n = 12 then v_ext else v_exec end, 1000, v_v),
      (public._t_etapa(v_j, 2), 1, v_coord, null, v_v),
      (public._t_etapa(v_j, 2), 2, v_exec, null, v_v),
      (public._t_etapa(v_j, 2), 3, v_coord, null, v_v),
      (public._t_etapa(v_j, 3), 1, null, null, v_v);
    if n = 12 then v_jobe := v_j; else v_jobf := v_j; end if;
  end loop;
  -- A tradução entregue e, na revisão, o 2º documento concluído um dia antes (antes do pedido).
  update public.job_etapa_partes set concluida_em = now(), concluida_por = v_coord
  where id in (public._t_parte_de(v_jobe, 1), public._t_parte_de(v_jobf, 1));
  update public.job_etapa_partes set concluida_em = now() - interval '1 day', concluida_por = v_coord
  where etapa_id in (public._t_etapa(v_jobe, 2), public._t_etapa(v_jobf, 2)) and numero = 2;
  set constraints all immediate;
  set constraints all deferred;
  v_pe := array(select id from public.job_etapa_partes where etapa_id = public._t_etapa(v_jobe, 2) order by numero);
  v_antes := '1.TRD.gerada.1.C 2.REV.gerada.1.F 3.FIN.gerada.1.';
  perform public._t_igual('situação inicial do job E', public._t_job(v_jobe), v_antes);
  perform public._t_igual('situação inicial do job E: linhas', public._t_linhas(v_jobe), '3|5');

  -- As partes lidas, como a tela manda: [{id, atualizado_em}] de todas.
  v_lidas := (select jsonb_agg(jsonb_build_object('id', p.id, 'atualizado_em', p.atualizado_em) order by p.numero)
              from public.job_etapa_partes p where p.etapa_id = public._t_etapa(v_jobe, 2));

  -- Perfis: só a coordenação (com as partes lidas, a recusa de perfil vem antes de qualquer leitura).
  foreach v_txt in array array['comercial', 'financeiro', 'executor', 'inativo'] loop
    perform public._t_como(v_txt);
    perform public._t_erra(format('select public.pedir_correcao_ao_tradutor(%L, null, %L)', v_pe[1], v_lidas), '[42501]');
    reset role;
  end loop;

  perform public._t_como('coordenacao');
  -- Recusas: sem as partes lidas, com uma a menos, com uma a mais, repetida, e com a versão velha.
  perform public._t_erra(format('select public.pedir_correcao_ao_tradutor(%L)', v_pe[1]), 'Dados inválidos (alocação).');
  perform public._t_erra(format('select public.pedir_correcao_ao_tradutor(%L, null, %L)', v_pe[1], '{}'::jsonb),
    'Dados inválidos (alocação).');
  perform public._t_erra(format('select public.pedir_correcao_ao_tradutor(%L, null, %L)', v_pe[1], v_lidas - 2), '[PT409]');
  perform public._t_erra(format('select public.pedir_correcao_ao_tradutor(%L, null, %L)', v_pe[1],
    v_lidas || jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'atualizado_em', v_v))), '[PT409]');
  perform public._t_erra(format('select public.pedir_correcao_ao_tradutor(%L, null, %L)', v_pe[1],
    jsonb_build_array(v_lidas -> 0, v_lidas -> 0, v_lidas -> 2)), '[PT409]');
  perform public._t_erra(format('select public.pedir_correcao_ao_tradutor(%L, null, %L)', v_pe[1],
    jsonb_set(v_lidas, '{2,atualizado_em}', to_jsonb(v_velha))), '[PT409]');
  -- Tradutor da equipe: o pedido não vale, mesmo com a revisão dividida.
  perform public._t_erra(format('select public.pedir_correcao_ao_tradutor(%L, null, %L)', public._t_parte_de(v_jobf, 2),
    (select jsonb_agg(jsonb_build_object('id', p.id, 'atualizado_em', p.atualizado_em) order by p.numero)
     from public.job_etapa_partes p where p.etapa_id = public._t_etapa(v_jobf, 2))),
    'A correção é pedida quando o tradutor é de fora.');
  reset role;
  -- Stand by: não se pede.
  insert into public.standby_periodos (job_id, inicio, motivo, iniciado_por)
    values (v_jobe, date '2026-12-04', '[TESTE] correção', v_coord);
  perform public._t_como('coordenacao');
  perform public._t_erra(format('select public.pedir_correcao_ao_tradutor(%L, null, %L)', v_pe[1], v_lidas),
    'Job em stand by: não dá para pedir correção.');
  reset role;
  update public.standby_periodos set fim = date '2026-12-04', dias_uteis_parados = 0, encerrado_por = v_coord
  where job_id = v_jobe;
  perform public._t_igual('nada gravado depois das recusas (serviço inteiro)', public._t_job(v_jobe), v_antes);
  perform public._t_igual('nada gravado: linhas', public._t_linhas(v_jobe), '3|5');

  -- O pedido: as duas partes abertas ficam concluídas "com erros"; o 2º documento segue como estava.
  update public.jobs set pronto_em = now(), pronto_por = v_coord where id = v_jobe;
  perform public._t_como('coordenacao');
  v_json := public.pedir_correcao_ao_tradutor(v_pe[2], null, v_lidas);
  reset role;
  set constraints all immediate;
  set constraints all deferred;
  perform public._t_igual('serviço inteiro: criada', v_json ->> 'criada', 'true');
  perform public._t_igual('serviço inteiro: rodada', v_json ->> 'rodada', '2');
  v_trde := (v_json -> 'etapas' ->> 0)::uuid;
  perform public._t_igual('serviço inteiro: depois do pedido', public._t_job(v_jobe),
    '1.TRD.gerada.1.C 2.REV.gerada.1.EC 3.TRD.correcao.1. 4.REV.rodada.2.F 5.FIN.gerada.1.');
  perform public._t_igual('serviço inteiro: ids devolvidos', v_trde::text || (v_json -> 'etapas' ->> 1),
    public._t_etapa(v_jobe, 3)::text || public._t_etapa(v_jobe, 4)::text);
  perform public._t_igual('serviço inteiro: tradução de correção com o tradutor, 0 palavras, sem prazo',
    public._t_dados(v_jobe, 3), v_ext || '|0|-');
  perform public._t_igual('serviço inteiro: nova revisão com o revisor principal, 0 palavras, sem prazo',
    public._t_dados(v_jobe, 4), v_coord || '|0|-');
  perform public._t_igual('serviço inteiro: as etapas novas têm uma parte cada', public._t_linhas(v_jobe), '5|7');
  perform public._t_igual('serviço inteiro: partes concluídas pelo pedido',
    (select count(*)::text from public.job_etapa_partes
     where etapa_id = public._t_etapa(v_jobe, 2) and concluida_em = now() and concluida_por = v_coord and not pausada), '2');
  perform public._t_igual('serviço inteiro: o documento já concluído segue como estava',
    (select (concluida_em = now() - interval '1 day')::text from public.job_etapa_partes where id = v_pe[2]), 'true');
  perform public._t_igual('serviço inteiro: um evento concluir em cada parte aberta',
    public._t_eventos(v_pe[1], 'concluir') || public._t_eventos(v_pe[2], 'concluir') || public._t_eventos(v_pe[3], 'concluir'),
    '101');
  perform public._t_igual('serviço inteiro: sai o disponível para liberar',
    (select (pronto_em is null and pronto_por is null)::text from public.jobs where id = v_jobe), 'true');

  -- Clique repetido (com qualquer versão) devolve a mesma rodada e não grava.
  perform public._t_como('coordenacao');
  perform public._t_igual('serviço inteiro: clique repetido não cria',
    public.pedir_correcao_ao_tradutor(v_pe[1], null, v_lidas) ->> 'criada', 'false');
  perform public._t_igual('serviço inteiro: clique repetido devolve a mesma rodada',
    (public.pedir_correcao_ao_tradutor(v_pe[3], null, '[]'::jsonb) -> 'etapas')::text, (v_json -> 'etapas')::text);
  reset role;
  perform public._t_igual('serviço inteiro: nada novo depois do clique repetido', public._t_linhas(v_jobe), '5|7');

  -- Desfazer: reabre só as partes que o pedido concluiu (a do 2º documento, concluída antes, continua).
  perform public._t_como('coordenacao');
  perform public._t_igual('serviço inteiro: desfeita', public.desfazer_correcao(v_trde) ->> 'desfeita', 'true');
  reset role;
  perform public._t_igual('serviço inteiro: depois de desfazer', public._t_job(v_jobe),
    '1.TRD.gerada.1.C 2.REV.gerada.1.F 3.TRD.correcao.1.X 4.REV.rodada.2.FX 5.FIN.gerada.1.');
  perform public._t_igual('serviço inteiro: só duas partes reabertas',
    (select string_agg((concluida_em is not null)::text, ',' order by numero)
     from public.job_etapa_partes where etapa_id = public._t_etapa(v_jobe, 2)), 'false,true,false');
  perform public._t_igual('serviço inteiro: o documento anterior segue concluído há um dia',
    (select (concluida_em = now() - interval '1 day')::text from public.job_etapa_partes where id = v_pe[2]), 'true');
  perform public._t_igual('serviço inteiro: nada apagado', public._t_linhas(v_jobe), '5|7');

  -- Dá para pedir de novo (partes lidas novas): mesma regra.
  v_lidas := (select jsonb_agg(jsonb_build_object('id', p.id, 'atualizado_em', p.atualizado_em) order by p.numero)
              from public.job_etapa_partes p where p.etapa_id = public._t_etapa(v_jobe, 2));
  perform public._t_como('coordenacao');
  perform public._t_igual('serviço inteiro: pede de novo', public.pedir_correcao_ao_tradutor(v_pe[1], null, v_lidas) ->> 'criada', 'true');
  reset role;
  perform public._t_igual('serviço inteiro: depois de pedir de novo', left(public._t_job(v_jobe), 69),
    '1.TRD.gerada.1.C 2.REV.gerada.1.EC 3.TRD.correcao.1. 4.REV.rodada.2.F');

  -- A editoração dividida continua recusada (a T-81 não muda): a interna recusa antes de gravar.
  perform public._t_erra(format('select public.devolver_para_edt(%L)', public._t_parte_de(v_job_div, 1)),
    'A correção não vale para etapa dividida.');

  -- 9. Nenhum aviso (o "disponível" é da T-80) ------------------------------------------------------------------------
  perform public._t_igual('nenhum aviso criado', (select count(*)::text from public.avisos), v_avisos::text);
end
$teste$;

select 'tudo certo' as resultado;

rollback;
