-- Teste de comportamento do banco do job (T-60) contra o banco descartável do CI (npm run teste:banco).
-- Tudo roda numa transação que termina em ROLLBACK: nada fica gravado.
--
--   npx supabase db query -f scripts/testes-banco/jobs.sql
--
-- Usa as pessoas de teste `rls:*` (npm run rls:preparar). Se algo estiver errado, o script para com a
-- mensagem "FALHOU: ..."; se tudo passar, devolve uma linha "tudo certo".
-- Cria como dono do banco dois orçamentos em R$ (sem número: numero_legado "T60-…"), dois jobs,
-- etapas, parciais, partes (uma do rls:executor, outra de outra pessoa), arquivos, palavras e eventos; confere
-- cada recusa do critério de aceite, as leituras por perfil, que ninguém grava nem apaga direto, a aprovação
-- desfeita (etapas desfeitas, número solto, orçamento livre para remover o que só o job desfeito usava) e a trava.
-- O que NÃO cabe numa transação (duas sessões ao mesmo tempo) fica no PR: ver "Concorrência".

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
-- Quantas linhas o papel atual enxerga (a consulta já vem filtrada pelos ids deste teste).
create function public._t_conta(p_sql text) returns text language plpgsql as $$
declare v bigint;
begin
  execute 'select count(*) from (' || p_sql || ') x' into v;
  return v::text;
end $$;
grant execute on function public._t_uid(text), public._t_como(text), public._t_anonimo(),
  public._t_erra(text, text), public._t_igual(text, text, text), public._t_conta(text) to public;

do $teste$
declare
  v_exec   uuid;
  v_coord  uuid;
  v_com    uuid;
  v_cli    uuid;
  v_orc    uuid := gen_random_uuid();   -- R$, com consultor (rls:comercial)
  v_orc2   uuid := gen_random_uuid();   -- valor zero
  v_op     uuid := gen_random_uuid();
  v_op2    uuid := gen_random_uuid();
  v_i1     uuid := gen_random_uuid();   -- juramentada, 2 destinos, 2 arquivos
  v_i2     uuid := gen_random_uuid();   -- simples, 1 destino, 1 arquivo
  v_i3     uuid := gen_random_uuid();   -- do orçamento de valor zero
  v_d1     uuid := gen_random_uuid();
  v_d2     uuid := gen_random_uuid();
  v_d3     uuid := gen_random_uuid();
  v_a1     uuid := gen_random_uuid();
  v_a2     uuid := gen_random_uuid();
  v_a3     uuid := gen_random_uuid();
  v_a4     uuid := gen_random_uuid();
  v_job    uuid := gen_random_uuid();
  v_job2   uuid := gen_random_uuid();
  v_job3   uuid := gen_random_uuid();   -- aprovado de novo depois de desfeito
  v_orc3   uuid := gen_random_uuid();   -- só para a opção removida
  v_op3    uuid := gen_random_uuid();
  v_op4    uuid := gen_random_uuid();
  v_job4   uuid := gen_random_uuid();   -- desfeito, sem etapas
  v_job5   uuid := gen_random_uuid();
  v_e1     uuid := gen_random_uuid();   -- PR JUR (preparação, sem destino)
  v_e2     uuid := gen_random_uuid();   -- TRD d1
  v_e3     uuid := gen_random_uuid();   -- REV d1
  v_e4     uuid := gen_random_uuid();   -- TRD d2
  v_eb     uuid := gen_random_uuid();   -- etapa do job de valor zero
  v_e6     uuid := gen_random_uuid();
  v_e7     uuid := gen_random_uuid();
  v_pc1    uuid := gen_random_uuid();
  v_pc2    uuid := gen_random_uuid();
  v_p1     uuid := gen_random_uuid();   -- do rls:executor
  v_p2     uuid := gen_random_uuid();   -- de outra pessoa, com parcial
  v_p3     uuid := gen_random_uuid();
  v_p4     uuid := gen_random_uuid();
  v_pb     uuid := gen_random_uuid();
  v_p6     uuid := gen_random_uuid();
  v_p7     uuid := gen_random_uuid();
  v_mesma  uuid := gen_random_uuid();
  v_ids_p  text;
  v_ids_j  text;
  v_atual  timestamptz;
  v_linhas integer;
  v_perfil text;
  v_tab    text;
  v_tabelas text[] := array['jobs', 'job_etapas', 'job_parciais', 'job_etapa_partes', 'parte_arquivos',
                            'parte_arquivo_palavras', 'trabalho_eventos'];
begin
  select id into v_exec from public.pessoas where id_legado = 'rls:executor';
  select id into v_coord from public.pessoas where id_legado = 'rls:coordenacao';
  select id into v_com from public.pessoas where id_legado = 'rls:comercial';
  if v_exec is null or v_coord is null or v_com is null then
    raise exception 'FALHOU: pessoas de teste rls:* ausentes (npm run rls:preparar)';
  end if;
  select id into v_cli from public.clientes order by criado_em, id limit 1;
  if v_cli is null then raise exception 'FALHOU: nenhum cliente na homologação (npm run dados-teste)'; end if;

  -- 1. Marcas novas de tipos_etapa (R13) e o grant da coordenação (só nome, cor e ativo) -------------------------
  perform public._t_igual('preparacao',
    (select string_agg(codigo, ',' order by ordem_padrao) from public.tipos_etapa where preparacao),
    'TRN,PR JUR,DGR,PR SIM,MM');
  perform public._t_igual('recebe_palavras',
    (select string_agg(codigo, ',' order by ordem_padrao) from public.tipos_etapa where recebe_palavras),
    'TRN,MM,REV ORG,TRD,REV,FIN');
  perform public._t_igual('conta_como_tarefa',
    (select string_agg(codigo, ',' order by ordem_padrao) from public.tipos_etapa where conta_como_tarefa),
    'PR JUR,DGR,PR SIM,EDT,LEG,CERT,ASS');
  perform public._t_igual('mostra_imagens',
    (select string_agg(codigo, ',' order by ordem_padrao) from public.tipos_etapa where mostra_imagens),
    'PR JUR,DGR,PR SIM,EDT');
  perform public._t_igual('grant marcas',
    has_column_privilege('authenticated', 'public.tipos_etapa', 'preparacao', 'UPDATE')::text, 'false');
  perform public._t_igual('grant nome',
    has_column_privilege('authenticated', 'public.tipos_etapa', 'nome', 'UPDATE')::text, 'true');

  -- 2. Orçamentos (dono do banco; sem gastar número) ------------------------------------------------------------
  insert into public.orcamentos (id, numero_legado, cliente_id, moeda, consultor_id)
    values (v_orc, 'T60-A-' || v_orc, v_cli, 'BRL', v_com);
  insert into public.orcamentos (id, numero_legado, cliente_id, moeda, total_manual, dispensa_minimo)
    values (v_orc2, 'T60-B-' || v_orc2, v_cli, 'BRL', 0, true);
  insert into public.orcamento_opcoes (id, orcamento_id, moeda, numero)
    values (v_op, v_orc, 'BRL', 1), (v_op2, v_orc2, 'BRL', 1);
  insert into public.orcamento_itens (id, opcao_id, moeda, ordem, servico) values
    (v_i1, v_op, 'BRL', 0, 'juramentada'), (v_i2, v_op, 'BRL', 1, 'simples'), (v_i3, v_op2, 'BRL', 0, 'simples');
  insert into public.orcamento_item_destinos (id, item_id, moeda, ordem, preco_unitario) values
    (v_d1, v_i1, 'BRL', 0, 95), (v_d2, v_i1, 'BRL', 1, 95), (v_d3, v_i2, 'BRL', 0, 0.085);
  insert into public.orcamento_item_arquivos (id, item_id, ordem, nome, paginas) values
    (v_a1, v_i1, 0, 'certidao.pdf', 10), (v_a2, v_i1, 1, 'historico.pdf', 4),
    (v_a3, v_i2, 0, 'manual.docx', 5), (v_a4, v_i3, 0, 'contract.docx', 2);

  -- 3. Jobs, parciais, etapas, partes, arquivos, palavras e eventos ---------------------------------------------
  perform public._t_igual('sem job', public.orcamento_tem_job(v_orc)::text, 'false');
  insert into public.jobs (id, orcamento_id, opcao_id, numero, prazo_tipo, prazo, prazo_hora)
    values (v_job, v_orc, v_op, 999901, 'fatal', '2026-12-18', '18:00');
  insert into public.jobs (id, orcamento_id, opcao_id, numero) values (v_job2, v_orc2, v_op2, 999902);
  perform public._t_igual('com job', public.orcamento_tem_job(v_orc)::text, 'true');
  perform public._t_igual('job de valor zero', public.orcamento_tem_job(v_orc2)::text, 'true');

  insert into public.job_parciais (id, job_id, item_id, arquivo_id, numero, pagina_de, pagina_ate) values
    (v_pc1, v_job, v_i1, v_a1, 1, 1, 6), (v_pc2, v_job, v_i2, v_a3, 1, 1, 5);
  insert into public.job_etapas (id, job_id, item_id, destino_id, cadeia, ordem, etapa_cod) values
    (v_e1, v_job, v_i1, null, 1, 1, 'PR JUR'),
    (v_e2, v_job, v_i1, v_d1, 1, 2, 'TRD'),
    (v_e3, v_job, v_i1, v_d1, 1, 3, 'REV'),
    (v_e4, v_job, v_i1, v_d2, 1, 4, 'TRD'),
    (v_eb, v_job2, v_i3, null, 1, 1, 'PR SIM');
  insert into public.job_etapa_partes (id, etapa_id, numero, executor_id, parcial_id, iniciada_em, priorizada_em) values
    (v_p1, v_e1, 1, v_exec, null, now() - interval '1 hour', now()),
    (v_p2, v_e2, 1, v_coord, v_pc1, null, null),
    (v_p3, v_e3, 1, null, null, null, null),
    (v_p4, v_e4, 1, null, null, null, null),
    (v_pb, v_eb, 1, null, null, null, null);
  insert into public.parte_arquivos (parte_id, arquivo_id) values (v_p1, v_a1), (v_p2, v_a1);
  insert into public.parte_arquivo_palavras (parte_id, arquivo_id, palavras) values (v_p1, v_a1, 500), (v_p1, v_a2, 0);
  insert into public.trabalho_eventos (parte_id, tipo, em, por) values
    (v_p1, 'iniciar', now() - interval '1 hour', v_exec), (v_p2, 'iniciar', now(), v_coord);
  -- tudo acima está bem formado (inclusive "toda etapa tem parte")
  set constraints all immediate;
  set constraints all deferred;
  v_ids_p := format('%L, %L, %L, %L, %L', v_p1, v_p2, v_p3, v_p4, v_pb);
  v_ids_j := format('%L, %L', v_job, v_job2);

  -- 4. O banco recusa (critério de aceite) -----------------------------------------------------------------------
  -- segundo job ativo do mesmo orçamento; job ativo sem número; opção de outro orçamento
  perform public._t_erra(format('insert into public.jobs (orcamento_id, opcao_id, numero) values (%L, %L, 999903)', v_orc, v_op), '[23505]');
  perform public._t_erra(format('insert into public.jobs (orcamento_id, opcao_id) values (%L, %L)', v_orc2, v_op2), 'jobs_numero_ou_desfeito');
  perform public._t_erra(format('insert into public.jobs (orcamento_id, opcao_id, numero, aprovacao_desfeita_em) values (%L, %L, 999904, now())', v_orc, v_op2), 'jobs_desfeito_sem_numero');
  perform public._t_erra(format('insert into public.jobs (orcamento_id, opcao_id, aprovacao_desfeita_em) values (%L, %L, now())', v_orc, v_op2), 'jobs_opcao');
  -- etapa com item de outro orçamento; destino de outro item; correção de outro job, dela mesma ou sem origem certa
  perform public._t_erra(format('insert into public.job_etapas (job_id, item_id, cadeia, ordem, etapa_cod) values (%L, %L, 1, 9, ''TRD'')', v_job, v_i3), 'precisa ser do orçamento do job');
  perform public._t_erra(format('insert into public.job_etapas (job_id, item_id, destino_id, cadeia, ordem, etapa_cod) values (%L, %L, %L, 1, 9, ''TRD'')', v_job, v_i2, v_d1), 'job_etapas_destino');
  perform public._t_erra(format('insert into public.job_etapas (job_id, item_id, cadeia, ordem, etapa_cod, origem, correcao_de_id) values (%L, %L, 1, 9, ''TRD'', ''correcao'', %L)', v_job, v_i1, v_eb), 'mesmo job');
  perform public._t_erra(format('insert into public.job_etapas (id, job_id, item_id, cadeia, ordem, etapa_cod, origem, correcao_de_id) values (%L, %L, %L, 1, 9, ''TRD'', ''correcao'', %L)', v_mesma, v_job, v_i1, v_mesma), 'dela mesma');
  perform public._t_erra(format('insert into public.job_etapas (job_id, item_id, cadeia, ordem, etapa_cod, correcao_de_id) values (%L, %L, 1, 9, ''TRD'', %L)', v_job, v_i1, v_e2), 'job_etapas_correcao');
  perform public._t_erra(format('insert into public.job_etapas (job_id, item_id, cadeia, ordem, etapa_cod, origem) values (%L, %L, 1, 9, ''TRD'', ''rodada'')', v_job, v_i1), 'job_etapas_correcao');
  -- parcial de outro item ou de outro orçamento, sem arquivo, páginas ao contrário
  perform public._t_erra(format('insert into public.job_parciais (job_id, item_id, arquivo_id, numero, pagina_de, pagina_ate) values (%L, %L, %L, 2, 1, 2)', v_job, v_i2, v_a1), 'job_parciais_arquivo');
  perform public._t_erra(format('insert into public.job_parciais (job_id, item_id, arquivo_id, numero, pagina_de, pagina_ate) values (%L, %L, %L, 2, 1, 2)', v_job, v_i3, v_a4), 'orçamento do job');
  perform public._t_erra(format('insert into public.job_parciais (job_id, item_id, numero, pagina_de, pagina_ate) values (%L, %L, 2, 1, 2)', v_job, v_i1), 'precisa de um arquivo');
  perform public._t_erra(format('insert into public.job_parciais (job_id, item_id, arquivo_id, numero, pagina_de, pagina_ate) values (%L, %L, %L, 2, 5, 4)', v_job, v_i1, v_a1), 'job_parciais_paginas');
  -- arquivo da parte e palavra por arquivo de outro item; arquivo vazio; parte com parcial de outro item
  perform public._t_erra(format('insert into public.parte_arquivos (parte_id, arquivo_id) values (%L, %L)', v_p3, v_a3), 'item da etapa');
  perform public._t_erra(format('insert into public.parte_arquivo_palavras (parte_id, arquivo_id, palavras) values (%L, %L, 10)', v_p3, v_a3), 'item da etapa');
  perform public._t_erra(format('insert into public.parte_arquivos (parte_id) values (%L)', v_p3), 'Informe o arquivo');
  perform public._t_erra(format('insert into public.parte_arquivo_palavras (parte_id, arquivo_id, palavras) values (%L, %L, -1)', v_p3, v_a1), 'parte_arquivo_palavras_valor');
  perform public._t_erra(format('insert into public.job_etapa_partes (etapa_id, numero, parcial_id) values (%L, 2, %L)', v_e2, v_pc2), 'mesmo item da etapa');
  -- parte pausada sem início; pausada e concluída; concluída por sem data; hora sem prazo; palavras negativas
  perform public._t_erra(format('update public.job_etapa_partes set pausada = true where id = %L', v_p3), 'job_etapa_partes_pausa_iniciada');
  perform public._t_erra(format('update public.job_etapa_partes set pausada = true, concluida_em = now() where id = %L', v_p1), 'job_etapa_partes_pausa_concluida');
  perform public._t_erra(format('update public.job_etapa_partes set concluida_por = %L where id = %L', v_exec, v_p3), 'job_etapa_partes_concluida_por');
  perform public._t_erra(format('update public.job_etapa_partes set prazo_hora = ''10:00'' where id = %L', v_p3), 'job_etapa_partes_prazo_hora');
  perform public._t_erra(format('update public.job_etapa_partes set palavras_contadas = -1 where id = %L', v_p3), 'job_etapa_partes_quantidades');
  -- mudar a etapa de uma parte; o item, o destino, o job e a origem de uma etapa
  perform public._t_erra(format('update public.job_etapa_partes set etapa_id = %L where id = %L', v_e3, v_p4), 'mudar de etapa');
  perform public._t_erra(format('update public.job_etapas set item_id = %L where id = %L', v_i2, v_e2), 'item de uma etapa');
  perform public._t_erra(format('update public.job_etapas set destino_id = %L where id = %L', v_d2, v_e2), 'destino de uma etapa');
  perform public._t_erra(format('update public.job_etapas set origem = ''manual'' where id = %L', v_e2), 'não podem ser alterados');
  perform public._t_erra(format('update public.job_etapas set desfeita_em = now() where id = %L', v_e2), 'Só se marca a etapa como desfeita');
  -- etapa sem nenhuma parte ao fim da transação (conferido na hora com set constraints)
  perform public._t_erra(format(
    'do $x$ begin insert into public.job_etapas (job_id, item_id, cadeia, ordem, etapa_cod) values (%L, %L, 1, 9, ''FIN''); '
    'set constraints public.job_etapas_tem_parte immediate; end $x$', v_job, v_i1), 'pelo menos uma parte');
  -- mudar orçamento, opção, aprovação, origem e cópia congelada de um job; número sem desfazer
  perform public._t_erra(format('update public.jobs set orcamento_id = %L where id = %L', v_orc2, v_job), 'não podem ser alterados');
  perform public._t_erra(format('update public.jobs set opcao_id = %L where id = %L', v_op2, v_job), 'opção aprovada');
  perform public._t_erra(format('update public.jobs set aprovado_em = now() - interval ''1 day'' where id = %L', v_job), 'não podem ser alterados');
  perform public._t_erra(format('update public.jobs set aprovado_por = %L where id = %L', v_coord, v_job), 'não podem ser alterados');
  perform public._t_erra(format('update public.jobs set origem = ''prototipo'' where id = %L', v_job), 'origem e a criação');
  perform public._t_erra(format('update public.jobs set orcamento_aprovado = ''[]'' where id = %L', v_job), 'jobs_orcamento_aprovado');
  update public.jobs set orcamento_aprovado = '{"total": "100.00"}' where id = v_job;   -- de nulo para preenchido: pode
  perform public._t_erra(format('update public.jobs set orcamento_aprovado = ''{"total": "1.00"}'' where id = %L', v_job), 'cópia do orçamento aprovado');
  perform public._t_erra(format('update public.jobs set numero = 999909 where id = %L', v_job), 'número do job');
  perform public._t_erra(format('update public.jobs set numero = null where id = %L', v_job), 'número do job');
  -- checks de marcos e valores
  perform public._t_erra(format('update public.jobs set motivo_cancelamento = ''x'' where id = %L', v_job), 'jobs_cancelamento');
  perform public._t_erra(format('update public.jobs set cancelado_em = now(), motivo_cancelamento = ''  '' where id = %L', v_job), 'jobs_cancelamento');
  perform public._t_erra(format('update public.jobs set imposto_pct = 100.01 where id = %L', v_job), 'jobs_imposto');
  perform public._t_erra(format('update public.jobs set prazo_tipo = ''ideal'' where id = %L', v_job), 'jobs_prazo_hora');
  perform public._t_erra(format('update public.jobs set pronto_por = %L where id = %L', v_coord, v_job), 'jobs_pronto');
  perform public._t_erra(format('update public.jobs set liberado_por = %L where id = %L', v_coord, v_job), 'jobs_liberado');
  perform public._t_erra(format('update public.jobs set aprovacao_desfeita_por = %L where id = %L', v_coord, v_job), 'jobs_aprovacao_desfeita');
  perform public._t_erra(format('update public.jobs set pedido_compra = '' '' where id = %L', v_job), 'jobs_pedido_compra');
  -- histórico de trabalho: só inserção, nem o dono altera ou apaga
  perform public._t_erra(format('update public.trabalho_eventos set em = now() where parte_id = %L', v_p1), 'não pode ser alterado');
  perform public._t_erra(format('delete from public.trabalho_eventos where parte_id = %L', v_p1), 'não pode ser alterado');

  -- 5. Job cancelado continua sendo job; o comercial não altera mais o orçamento -----------------------------------
  update public.jobs set cancelado_em = now() where id = v_job;
  perform public._t_igual('cancelado conta', public.orcamento_tem_job(v_orc)::text, 'true');
  update public.jobs set cancelado_em = null where id = v_job;
  perform public._t_como('comercial');
  perform public._t_erra(format('select public.salvar_orcamento(jsonb_build_object(''id'', %L, ''cliente_id'', %L))', v_orc, v_cli), 'só a coordenação');
  update public.orcamentos set obs = 'T60' where id = v_orc;
  get diagnostics v_linhas = row_count;
  perform public._t_igual('comercial não altera o orçamento com job', v_linhas::text, '0');
  reset role;
  perform public._t_como('coordenacao');
  update public.orcamentos set obs = 'T60' where id = v_orc;
  get diagnostics v_linhas = row_count;
  perform public._t_igual('coordenação altera o orçamento com job', v_linhas::text, '1');
  reset role;

  -- 6. Leitura por perfil ------------------------------------------------------------------------------------------
  perform public._t_como('executor');
  perform public._t_igual('executor: jobs', public._t_conta(format('select 1 from public.jobs where id in (%s)', v_ids_j)), '0');
  perform public._t_igual('executor: etapas', public._t_conta(format('select 1 from public.job_etapas where job_id in (%s)', v_ids_j)), '0');
  perform public._t_igual('executor: parciais', public._t_conta(format('select 1 from public.job_parciais where job_id in (%s)', v_ids_j)), '0');
  perform public._t_igual('executor: partes', public._t_conta(format('select 1 from public.job_etapa_partes where id in (%s)', v_ids_p)), '1');
  perform public._t_igual('executor: a parte é a dele', public._t_conta(format('select 1 from public.job_etapa_partes where id = %L', v_p1)), '1');
  perform public._t_igual('executor: arquivos', public._t_conta(format('select 1 from public.parte_arquivos where parte_id in (%s)', v_ids_p)), '1');
  perform public._t_igual('executor: palavras', public._t_conta(format('select 1 from public.parte_arquivo_palavras where parte_id in (%s)', v_ids_p)), '2');
  perform public._t_igual('executor: eventos', public._t_conta(format('select 1 from public.trabalho_eventos where parte_id in (%s)', v_ids_p)), '1');
  perform public._t_igual('executor da parte (sim)', public.eh_executor_da_parte(v_p1)::text, 'true');
  perform public._t_igual('executor da parte (não)', public.eh_executor_da_parte(v_p2)::text, 'false');
  perform public._t_igual('executor não é consultor', public.eh_consultor_do_job(v_job)::text, 'false');
  perform public._t_erra(format('select public.job_travar(%L)', v_job), '[42501]');
  reset role;
  foreach v_perfil in array array['comercial', 'financeiro', 'coordenacao'] loop
    perform public._t_como(v_perfil);
    perform public._t_igual(v_perfil || ': jobs', public._t_conta(format('select 1 from public.jobs where id in (%s)', v_ids_j)), '2');
    perform public._t_igual(v_perfil || ': etapas', public._t_conta(format('select 1 from public.job_etapas where job_id in (%s)', v_ids_j)), '5');
    perform public._t_igual(v_perfil || ': parciais', public._t_conta(format('select 1 from public.job_parciais where job_id in (%s)', v_ids_j)), '2');
    perform public._t_igual(v_perfil || ': partes', public._t_conta(format('select 1 from public.job_etapa_partes where id in (%s)', v_ids_p)), '5');
    perform public._t_igual(v_perfil || ': arquivos', public._t_conta(format('select 1 from public.parte_arquivos where parte_id in (%s)', v_ids_p)), '2');
    perform public._t_igual(v_perfil || ': palavras', public._t_conta(format('select 1 from public.parte_arquivo_palavras where parte_id in (%s)', v_ids_p)), '2');
    perform public._t_igual(v_perfil || ': eventos', public._t_conta(format('select 1 from public.trabalho_eventos where parte_id in (%s)', v_ids_p)),
      case when v_perfil = 'coordenacao' then '2' else '0' end);
    perform public._t_igual(v_perfil || ': executor da parte', public.eh_executor_da_parte(v_p1)::text, 'false');
    perform public._t_igual(v_perfil || ': consultor', public.eh_consultor_do_job(v_job)::text,
      case when v_perfil = 'comercial' then 'true' else 'false' end);
    reset role;
  end loop;
  perform public._t_como('inativo');
  foreach v_tab in array v_tabelas loop
    perform public._t_igual('desativado: ' || v_tab, public._t_conta(format('select 1 from public.%I', v_tab)), '0');
  end loop;
  perform public._t_igual('desativado: executor da parte', public.eh_executor_da_parte(v_p1)::text, 'false');
  reset role;
  perform public._t_anonimo();
  foreach v_tab in array v_tabelas loop
    perform public._t_erra(format('select 1 from public.%I', v_tab), '[42501]');
  end loop;
  perform public._t_erra(format('select public.eh_executor_da_parte(%L)', v_p1), '[42501]');
  perform public._t_erra(format('select public.eh_consultor_do_job(%L)', v_job), '[42501]');
  reset role;

  -- 7. Ninguém grava nem apaga direto (nem a coordenação; nem a chave de serviço apaga) ------------------------------
  foreach v_perfil in array array['coordenacao', 'comercial', 'financeiro', 'executor'] loop
    perform public._t_como(v_perfil);
    foreach v_tab in array v_tabelas loop
      perform public._t_erra(format('update public.%I set criado_em = criado_em where false', v_tab), '[42501]');
      perform public._t_erra(format('insert into public.%I default values', v_tab), '[42501]');
      perform public._t_erra(format('delete from public.%I where false', v_tab), '[42501]');
    end loop;
    reset role;
  end loop;
  set local role service_role;
  foreach v_tab in array v_tabelas loop
    perform public._t_erra(format('delete from public.%I where false', v_tab), '[42501]');
  end loop;
  perform public._t_erra('update public.trabalho_eventos set em = em where false', '[42501]');
  perform public._t_erra(format('select public.job_travar(%L)', v_job), '[42501]');
  reset role;

  -- 8. Auditoria: as 6 tabelas que mudam têm, trabalho_eventos não ---------------------------------------------------
  if not exists (select 1 from public.auditoria where tabela = 'jobs' and registro_id = v_job::text and acao = 'insert')
     or not exists (select 1 from public.auditoria where tabela = 'job_etapas' and registro_id = v_e1::text)
     or not exists (select 1 from public.auditoria where tabela = 'job_parciais' and registro_id = v_pc1::text)
     or not exists (select 1 from public.auditoria where tabela = 'job_etapa_partes' and registro_id = v_p1::text)
     or not exists (select 1 from public.auditoria a join public.parte_arquivos p on a.registro_id = p.id::text
                    where a.tabela = 'parte_arquivos' and p.parte_id = v_p1)
     or not exists (select 1 from public.auditoria a join public.parte_arquivo_palavras p on a.registro_id = p.id::text
                    where a.tabela = 'parte_arquivo_palavras' and p.parte_id = v_p1) then
    raise exception 'FALHOU: auditoria das tabelas do job';
  end if;
  if exists (select 1 from public.auditoria where tabela = 'trabalho_eventos') then
    raise exception 'FALHOU: trabalho_eventos não deveria ter auditoria';
  end if;
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and (select count(*) from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public'
          and tablename in ('jobs', 'job_etapas', 'job_etapa_partes')) <> 3 then
    raise exception 'FALHOU: tempo real (jobs, job_etapas, job_etapa_partes)';
  end if;

  -- 9. Trava do job (C1) -------------------------------------------------------------------------------------------------
  select atualizado_em into v_atual from public.jobs where id = v_job;
  perform public.job_travar(v_job);
  perform public.job_travar(v_job, v_atual);
  perform public._t_erra(format('select public.job_travar(%L, ''2000-01-01T00:00:00Z'')', v_job), '[PT409]');
  perform public._t_erra(format('select public.job_travar(%L)', gen_random_uuid()), 'Job não encontrado');

  -- 10. Desfazer a aprovação (decisão do gerente: etapas desfeitas, nada se apaga) -----------------------------------------
  perform public._t_erra(format(
    'do $x$ begin update public.jobs set aprovacao_desfeita_em = now(), numero = null where id = %L; '
    'set constraints public.jobs_etapas_desfeitas immediate; end $x$', v_job), 'todas as etapas do job');
  update public.jobs set aprovacao_desfeita_em = now(), aprovacao_desfeita_por = v_coord, numero = null where id = v_job;
  update public.job_etapas set desfeita_em = now(), desfeita_por = v_coord where job_id = v_job;
  set constraints public.jobs_etapas_desfeitas immediate;
  set constraints all deferred;
  perform public._t_igual('desfeita: sem job', public.orcamento_tem_job(v_orc)::text, 'false');
  perform public._t_erra(format('update public.jobs set numero = 999901 where id = %L', v_job), 'número do job');
  perform public._t_erra(format('update public.jobs set aprovacao_desfeita_em = null where id = %L', v_job), 'não volta');
  perform public._t_erra(format('update public.job_etapas set desfeita_em = null where id = %L', v_e1), 'Etapa desfeita não volta');
  perform public._t_erra(format('insert into public.job_etapas (job_id, item_id, cadeia, ordem, etapa_cod) values (%L, %L, 1, 9, ''FIN'')', v_job, v_i1), 'Não se acrescenta etapa');
  perform public._t_erra(format('insert into public.job_parciais (job_id, item_id, arquivo_id, numero, pagina_de, pagina_ate) values (%L, %L, %L, 3, 1, 2)', v_job, v_i1, v_a1), 'Não se acrescenta parcial');
  perform public._t_erra(format('insert into public.job_etapa_partes (etapa_id, numero) values (%L, 2)', v_e1), 'Não se acrescenta parte');
  perform public._t_como('comercial');
  perform public._t_igual('desfeita: não é mais consultor', public.eh_consultor_do_job(v_job)::text, 'false');
  reset role;

  -- aprovar de novo cria OUTRO job (o número antigo ficou livre)
  insert into public.jobs (id, orcamento_id, opcao_id, numero) values (v_job3, v_orc, v_op, 999905);
  insert into public.job_etapas (id, job_id, item_id, destino_id, cadeia, ordem, etapa_cod) values
    (v_e6, v_job3, v_i2, v_d3, 1, 1, 'TRD');
  insert into public.job_etapa_partes (id, etapa_id, numero) values (v_p6, v_e6, 1);
  insert into public.parte_arquivos (parte_id, arquivo_id) values (v_p6, v_a3);
  perform public._t_igual('aprovado de novo', public.orcamento_tem_job(v_orc)::text, 'true');

  -- o orçamento deixa de considerar as etapas desfeitas: remover o que só o job desfeito usava deixa a ligação nula
  delete from public.orcamento_item_arquivos where id in (v_a1, v_a2);
  delete from public.orcamento_item_destinos where id in (v_d1, v_d2);
  delete from public.orcamento_itens where id = v_i1;
  perform public._t_igual('arquivos da parte soltos',
    (select count(*) from public.parte_arquivos where parte_id in (v_p1, v_p2) and arquivo_id is null)::text, '2');
  perform public._t_igual('palavras soltas',
    (select count(*) from public.parte_arquivo_palavras where parte_id = v_p1 and arquivo_id is null)::text, '2');
  perform public._t_igual('parcial solta',
    (select count(*) from public.job_parciais where id = v_pc1 and arquivo_id is null and item_id is null)::text, '1');
  perform public._t_igual('etapas soltas',
    (select count(*) from public.job_etapas where job_id = v_job and item_id is null and destino_id is null)::text, '4');
  if not exists (select 1 from public.auditoria where tabela = 'job_etapas' and registro_id = v_e2::text
                 and acao = 'update' and 'destino_id' = any (campos_alterados) and antes ->> 'destino_id' = v_d1::text) then
    raise exception 'FALHOU: a auditoria deveria guardar o destino antigo da etapa desfeita';
  end if;
  -- no job ATIVO a ligação da etapa viva nunca vira nula (T-162 B1: o arquivo só sai se a parte dividida por arquivo
  -- ficar com outro; aqui a3 é o único da parte)
  perform public._t_erra(format('delete from public.orcamento_item_arquivos where id = %L', v_a3),
    'único de uma parte dividida por arquivo');
  perform public._t_erra(format('delete from public.orcamento_item_destinos where id = %L', v_d3), 'destino de uma etapa');
  -- opção removida do orçamento: o job desfeito fica sem opção; o job ativo recusa
  insert into public.orcamentos (id, numero_legado, cliente_id, moeda) values (v_orc3, 'T60-C-' || v_orc3, v_cli, 'BRL');
  insert into public.orcamento_opcoes (id, orcamento_id, moeda, numero) values (v_op3, v_orc3, 'BRL', 1), (v_op4, v_orc3, 'BRL', 2);
  insert into public.jobs (id, orcamento_id, opcao_id, aprovacao_desfeita_em) values (v_job4, v_orc3, v_op3, now());
  insert into public.jobs (id, orcamento_id, opcao_id, numero) values (v_job5, v_orc3, v_op4, 999906);
  delete from public.orcamento_opcoes where id = v_op3;
  perform public._t_igual('opção solta do job desfeito', (select (opcao_id is null)::text from public.jobs where id = v_job4), 'true');
  perform public._t_erra(format('delete from public.orcamento_opcoes where id = %L', v_op4), 'opção aprovada');

  -- 11. Correção, rodada, renumeração e casos de borda ----------------------------------------------------------------------
  insert into public.job_etapas (id, job_id, item_id, destino_id, cadeia, ordem, etapa_cod, origem, rodada, correcao_de_id)
    values (v_e7, v_job3, v_i2, v_d3, 1, 2, 'REV', 'rodada', 2, v_e6);
  insert into public.job_etapa_partes (id, etapa_id, numero) values (v_p7, v_e7, 1);
  update public.job_etapas set com_erros = true where id = v_e6;
  -- trocar a ordem de duas etapas numa transação só (única adiada)
  update public.job_etapas set ordem = case when id = v_e6 then 2 else 1 end where id in (v_e6, v_e7);
  set constraints public.job_etapas_ordem_unica immediate;
  set constraints all deferred;
  -- parte concluída sem início (coordenação concluindo parte de externo)
  update public.job_etapa_partes set concluida_em = now(), concluida_por = v_coord, palavras_contadas = 0 where id = v_p6;
  perform public._t_igual('zero continua zero', (select palavras_contadas from public.job_etapa_partes where id = v_p6)::text, '0');
  -- conclusão importada só com data: meio-dia de São Paulo, sem cair no dia anterior
  insert into public.trabalho_eventos (parte_id, tipo, em, por)
    values (v_p6, 'concluir', timestamptz '2026-12-01 12:00:00 America/Sao_Paulo', null);
  perform public._t_igual('meio-dia de São Paulo',
    (select (em at time zone 'America/Sao_Paulo')::text from public.trabalho_eventos where parte_id = v_p6 and tipo = 'concluir'),
    '2026-12-01 12:00:00');
  -- pausa só depois de iniciar
  update public.job_etapa_partes set iniciada_em = now(), pausada = true where id = v_p7;
  insert into public.trabalho_eventos (parte_id, tipo) values (v_p7, 'iniciar'), (v_p7, 'pausar'), (v_p7, 'retomar'), (v_p7, 'reabrir');

  set constraints all immediate;
end
$teste$;

select 'tudo certo' as resultado;

rollback;
