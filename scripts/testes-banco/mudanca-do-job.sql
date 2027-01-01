-- Teste de comportamento da mudança no pedido depois de aprovado (T-162), primeira parte (B1: estrutura, gatilhos e
-- checks), contra o banco descartável do CI (npm run teste:banco). Tudo roda numa transação que termina em ROLLBACK: nada fica gravado.
--
--   npx supabase db query -f scripts/testes-banco/mudanca-do-job.sql
--
-- Usa as pessoas de teste `rls:*` (npm run rls:preparar). Cria como dono do banco cliente, orçamentos e jobs, e confere:
-- privilégios e RLS de job_mudancas e job_retiradas; os checks e a imutabilidade das duas; uma mudança aguardando por
-- job; liberar recusado com mudança aguardando; cancelar e desfazer a aprovação descartam a mudança (M16); os gatilhos
-- relaxados (etapa removida perde item e destino só quando a linha do pedido saiu; etapa viva nunca; arquivo único de
-- parte dividida e parcial em uso não saem); e a cópia congelada com versão vigente (M15). B2 (seção 8): a gravação
-- interna do pedido por modo (orcamento_gravar) e salvar_orcamento depois de aprovado. B3 (seção 9): a estrutura do
-- job para a mudança (fatos sem nomes nem valores), guardar a mudança (sem tocar o pedido nem o job) e descartá-la. B4
-- (seção 10): tirar do job (retirar_do_job) com cada fato que bloqueia ou deixa tirar, por perfil; o descarte que aprova
-- com o valor igual; e as recusas novas de guardar. B5 (seção 12): o "Cliente aprovou" (aprovar_mudanca_do_job), a
-- recusa do valor com baixa sem nota e as páginas da formatação na retirada; seção 13, as correções da revisão B5 e o
-- "manter o valor"; seções 14 e 15, as da C1 (a cópia mantém o cabeçalho; serviço a mais em pedido "Sim"). Seção 16: as
-- palavras que ficam (T-176); seção 17: tirar arquivo baixa tudo que o usa (T-196). Se algo estiver errado, o script para
-- com "FALHOU: ..."; se tudo passar, devolve "tudo certo".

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
-- Quantas linhas o papel atual enxerga (a consulta já vem filtrada pelos ids deste teste).
create function public._t_conta(p_sql text) returns text language plpgsql as $$
declare v bigint;
begin
  execute 'select count(*) from (' || p_sql || ') x' into v;
  return v::text;
end $$;
-- "situacao|motivo|descartada" de cada mudança do job, da mais antiga para a mais nova.
create function public._t_mudancas(p_job uuid) returns text language sql security definer set search_path = public as $$
  select coalesce(string_agg(concat_ws('|', situacao, coalesce(motivo_descarte, '-'), (descartada_em is not null)::text),
    ' ; ' order by criada_em, id), '-')
  from public.job_mudancas where job_id = p_job
$$;
-- Booleano (do banco ou do jsonb) como 'sim'/'nao', independente de como o rodador mostra o booleano (t/f ou true).
create function public._t_s(p boolean) returns text language sql immutable as $$
  select case when p then 'sim' when not p then 'nao' else 'nulo' end
$$;
create function public._t_jb(p jsonb) returns text language sql immutable as $$
  select case when p = 'true'::jsonb then 'sim' when p = 'false'::jsonb then 'nao' else 'outro' end
$$;
grant execute on function public._t_uid(text), public._t_como(text), public._t_erra(text, text),
  public._t_igual(text, text, text), public._t_conta(text), public._t_mudancas(uuid), public._t_s(boolean),
  public._t_jb(jsonb) to public;

-- Job num orçamento novo, em reais: um item simples com dois destinos (ordem 0 e 1) e `p_arquivos` arquivos (ordem 0..n-1),
-- com a cópia congelada mínima (as chaves que jobs_protege preserva). Sem etapas: cada caso monta as suas.
create function public._t_job(p_numero integer, p_cli uuid, p_consultor uuid, p_arquivos integer default 0)
returns uuid language plpgsql as $$
declare
  v_orc uuid := gen_random_uuid(); v_op uuid := gen_random_uuid(); v_it uuid := gen_random_uuid();
  v_job uuid := gen_random_uuid();
begin
  insert into public.orcamentos (id, numero_legado, cliente_id, moeda, consultor_id)
    values (v_orc, 'T162-' || v_orc, p_cli, 'BRL', p_consultor);
  insert into public.orcamento_opcoes (id, orcamento_id, moeda, numero) values (v_op, v_orc, 'BRL', 1);
  insert into public.orcamento_itens (id, opcao_id, moeda, ordem, servico) values (v_it, v_op, 'BRL', 0, 'simples');
  insert into public.orcamento_item_destinos (item_id, moeda, ordem, preco_unitario)
    values (v_it, 'BRL', 0, 0.1), (v_it, 'BRL', 1, 0.1);
  insert into public.orcamento_item_arquivos (item_id, ordem, nome)
    select v_it, n, 'arquivo-' || n || '.pdf' from generate_series(0, p_arquivos - 1) as n;
  insert into public.jobs (id, orcamento_id, opcao_id, numero, orcamento_aprovado) values (
    v_job, v_orc, v_op, p_numero,
    jsonb_build_object('moeda', 'BRL', 'valor', '250.00', 'opcao_id', v_op, 'opcao_numero', 1,
      'itens_aprovados', jsonb_build_array(v_it), 'aprovado_em', now() - interval '2 days',
      'valor_minimo_antes', null,
      'orcamento', jsonb_build_object('condicao_pagamento', 'd30', 'documento_fiscal', 'nf'),
      'cliente', jsonb_build_object('tipo', 'pj'))
  );
  return v_job;
end $$;
-- Item do job (o único) e o destino ou arquivo da ordem pedida.
create function public._t_item(p_job uuid) returns uuid language sql as $$
  select i.id from public.jobs j join public.orcamento_opcoes o on o.orcamento_id = j.orcamento_id
  join public.orcamento_itens i on i.opcao_id = o.id where j.id = p_job
$$;
create function public._t_destino(p_job uuid, p_ordem integer) returns uuid language sql as $$
  select d.id from public.orcamento_item_destinos d where d.item_id = public._t_item(p_job) and d.ordem = p_ordem
$$;
create function public._t_arquivo(p_job uuid, p_ordem integer) returns uuid language sql as $$
  select a.id from public.orcamento_item_arquivos a where a.item_id = public._t_item(p_job) and a.ordem = p_ordem
$$;
-- Etapa com uma parte (número 1), opcionalmente já removida; devolve o id da etapa.
create function public._t_etapa(p_job uuid, p_destino uuid, p_ordem integer, p_cod text, p_removida boolean default false)
returns uuid language plpgsql as $$
declare v_e uuid := gen_random_uuid();
begin
  insert into public.job_etapas (id, job_id, item_id, destino_id, cadeia, ordem, etapa_cod, removida_em)
    values (v_e, p_job, public._t_item(p_job), p_destino, 1, p_ordem, p_cod, case when p_removida then now() end);
  insert into public.job_etapa_partes (etapa_id, numero) values (v_e, 1);
  return v_e;
end $$;

-- Parte B2: o envio de salvar_orcamento com o pedido como está gravado (cabeçalho mínimo, opções, itens, destinos e
-- arquivos), e variações dele no primeiro serviço da primeira opção.
create function public._t_envio(p_orc uuid) returns jsonb language sql as $$
  select jsonb_build_object('id', o.id, 'cliente_id', o.cliente_id, 'moeda', o.moeda, 'consultor_id', o.consultor_id,
    'opcoes', (select jsonb_agg(jsonb_build_object('id', op.id, 'numero', op.numero,
      'itens', (select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'ordem', i.ordem, 'servico', i.servico,
        'destinos', (select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'ordem', d.ordem,
                       'preco_unitario', d.preco_unitario) order by d.ordem), '[]')
                     from public.orcamento_item_destinos d where d.item_id = i.id),
        'arquivos', (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'ordem', a.ordem, 'nome', a.nome)
                       order by a.ordem), '[]')
                     from public.orcamento_item_arquivos a where a.item_id = i.id)) order by i.ordem), '[]')
                from public.orcamento_itens i where i.opcao_id = op.id)) order by op.numero)
      from public.orcamento_opcoes op where op.orcamento_id = o.id))
  from public.orcamentos o where o.id = p_orc
$$;
create function public._t_com_arquivo(p_env jsonb, p_id uuid) returns jsonb language sql as $$
  select jsonb_set(p_env, '{opcoes,0,itens,0,arquivos}', (p_env #> '{opcoes,0,itens,0,arquivos}')
    || jsonb_build_array(jsonb_build_object('id', p_id,
         'ordem', jsonb_array_length(p_env #> '{opcoes,0,itens,0,arquivos}'), 'nome', 'novo.pdf')))
$$;
create function public._t_sem_arquivo(p_env jsonb, p_ordem integer) returns jsonb language sql as $$
  select jsonb_set(p_env, '{opcoes,0,itens,0,arquivos}', coalesce((
    select jsonb_agg(a order by (a ->> 'ordem')::integer)
    from jsonb_array_elements(p_env #> '{opcoes,0,itens,0,arquivos}') a
    where (a ->> 'ordem')::integer <> p_ordem), '[]'))
$$;
create function public._t_arquivo_id(p_env jsonb, p_ordem integer) returns uuid language sql as $$
  select (a ->> 'id')::uuid from jsonb_array_elements(p_env #> '{opcoes,0,itens,0,arquivos}') a
  where (a ->> 'ordem')::integer = p_ordem
$$;
grant execute on function public._t_com_arquivo(jsonb, uuid), public._t_sem_arquivo(jsonb, integer) to public;

do $teste$
declare
  v_h uuid;  v_orc uuid;  v_env jsonb;  v_res jsonb;
  v_i uuid;  v_orc2 uuid;  v_op2 uuid;  v_itb uuid;
  v_coord uuid;  v_com uuid;  v_exec uuid;  v_fin uuid;
  v_cli uuid := gen_random_uuid();
  v_n integer := 998300;
  v_a uuid;  v_b uuid;  v_c uuid;  v_d uuid;  v_e uuid;  v_f uuid;  v_g uuid;
  v_it uuid;  v_d0 uuid;  v_d1 uuid;
  v_a1 uuid;  v_a2 uuid;  v_a3 uuid;  v_a4 uuid;  v_a5 uuid;
  v_trd uuid;  v_rev uuid;  v_trd1 uuid;  v_rev1 uuid;  v_prep uuid;
  v_p1 uuid;  v_p2 uuid;  v_p3 uuid;  v_pc4 uuid;  v_pc5 uuid;
  v_m uuid;  v_mb uuid;  v_mg uuid;  v_r uuid;
  v_copia jsonb;  v_nova jsonb;
  v_txt text;
  v_tab text;
  -- parte B3
  v_j uuid;  v_orcj uuid;  v_envj jsonb;  v_ver timestamptz;  v_novo uuid;  v_mj uuid;  v_mver timestamptz;
  v_est jsonb;  v_x uuid;  v_orcx uuid;  v_envx jsonb;  v_verx timestamptz;
  v_k uuid;  v_kd0 uuid;  v_kd1 uuid;  v_k1 uuid;  v_k2 uuid;  v_k3 uuid;  v_kpc uuid;  v_ktrd uuid;  v_krev uuid;
  v_kp1 uuid;  v_kp2 uuid;
begin
  select id into v_coord from public.pessoas where id_legado = 'rls:coordenacao';
  select id into v_com from public.pessoas where id_legado = 'rls:comercial';
  select id into v_exec from public.pessoas where id_legado = 'rls:executor';
  select id into v_fin from public.pessoas where id_legado = 'rls:financeiro';
  if v_coord is null or v_com is null or v_exec is null then
    raise exception 'FALHOU: pessoas de teste rls:* ausentes (npm run rls:preparar)';
  end if;

  -- 0. Privilégios e RLS: authenticated e service_role só leem; anon nada; ninguém grava nem apaga direto ----------------
  foreach v_tab in array array['public.job_mudancas', 'public.job_retiradas'] loop
    perform public._t_igual(v_tab || ': RLS ligada',
      (select relrowsecurity::text from pg_class where oid = v_tab::regclass), 'true');
    perform public._t_igual(v_tab || ': authenticated lê',
      has_table_privilege('authenticated', v_tab, 'select')::text, 'true');
    perform public._t_igual(v_tab || ': authenticated não grava nem apaga',
      concat_ws(' ', has_table_privilege('authenticated', v_tab, 'insert')::text, has_table_privilege('authenticated', v_tab, 'update')::text,
        has_table_privilege('authenticated', v_tab, 'delete')::text), 'false false false');
    perform public._t_igual(v_tab || ': anon nada',
      concat_ws(' ', has_table_privilege('anon', v_tab, 'select')::text, has_table_privilege('anon', v_tab, 'insert')::text), 'false false');
    perform public._t_igual(v_tab || ': service_role só lê',
      concat_ws(' ', has_table_privilege('service_role', v_tab, 'select')::text, has_table_privilege('service_role', v_tab, 'insert')::text,
        has_table_privilege('service_role', v_tab, 'update')::text, has_table_privilege('service_role', v_tab, 'delete')::text),
      'true false false false');
  end loop;

  insert into public.clientes (id, nome, tipo) values (v_cli, 'T162 Cliente', 'pj');

  -- 1. job_mudancas: checks, uma aguardando por job, imutabilidade ---------------------------------------------------------
  v_a := public._t_job(v_n + 1, v_cli, v_com);
  perform public._t_erra(format('insert into public.job_mudancas (job_id, valor_de, valor_para) values (%L, -1, 10)', v_a),
    'job_mudancas_valores');
  perform public._t_erra(format(
    'insert into public.job_mudancas (job_id, valor_de, valor_para, moeda) values (%L, 10, 10, ''USD'')', v_a),
    'job_mudancas_somente_reais');
  perform public._t_erra(format(
    'insert into public.job_mudancas (job_id, valor_de, valor_para, proposta, orcamento_versao) values (%L, 10, 10, ''[]'', now())', v_a),
    'job_mudancas_proposta');
  perform public._t_erra(format(
    'insert into public.job_mudancas (job_id, valor_de, valor_para, proposta) values (%L, 10, 10, ''{}'')', v_a),
    'job_mudancas_proposta_versao');
  perform public._t_erra(format(
    'insert into public.job_mudancas (job_id, valor_de, valor_para, situacao, aprovada_em) values (%L, 10, 10, ''aprovada'', now())', v_a),
    'job_mudancas_aprovada');
  perform public._t_erra(format(
    'insert into public.job_mudancas (job_id, valor_de, valor_para, situacao) values (%L, 10, 10, ''descartada'')', v_a),
    'job_mudancas_descartada');
  perform public._t_erra(format(
    'insert into public.job_mudancas (job_id, valor_de, valor_para, motivo_descarte) values (%L, 10, 10, ''x'')', v_a),
    'job_mudancas_motivo_descarte');
  perform public._t_erra(format(
    'insert into public.job_mudancas (job_id, valor_de, valor_para, etapas_criadas) values (%L, 10, 10, 2)', v_a),
    'job_mudancas_etapas_criadas');

  insert into public.job_mudancas (job_id, valor_de, valor_para) values (v_a, 250, 300) returning id into v_m;
  perform public._t_erra(format('insert into public.job_mudancas (job_id, valor_de, valor_para) values (%L, 250, 280)', v_a),
    'job_mudancas_uma_aguardando');
  perform public._t_erra(format('update public.job_mudancas set valor_de = 1 where id = %L', v_m), 'não podem ser alterados');
  perform public._t_erra(format('update public.job_mudancas set criada_em = now() - interval ''1 day'' where id = %L', v_m),
    'não podem ser alterados');
  perform public._t_erra(format('update public.job_mudancas set moeda = ''USD'' where id = %L', v_m), 'não podem ser alterados');
  -- Aguardando: a proposta e o valor novo mudam.
  update public.job_mudancas set proposta = '{"orcamento": {}}', orcamento_versao = now(), valor_para = 320 where id = v_m;
  perform public._t_igual('aguardando muda a proposta e o valor novo',
    (select concat_ws('|', situacao, valor_para, (proposta is not null)::text) from public.job_mudancas where id = v_m),
    'aguardando|320.00|true');
  perform public._t_erra(format('delete from public.job_mudancas where id = %L', v_m), 'Mudança no pedido não se apaga.');

  -- 2. job_retiradas: checks, mesma mudança e mesmo job, etapas removidas, só inserção ------------------------------------
  v_b := public._t_job(v_n + 2, v_cli, v_com);
  insert into public.job_mudancas (job_id, valor_de, valor_para) values (v_b, 250, 200) returning id into v_mb;
  perform public._t_erra(format(
    'insert into public.job_retiradas (job_id, mudanca_id, alvo, alvo_id, descricao, classe) values (%L, %L, ''arquivo'', gen_random_uuid(), ''Doc. 01'', ''comecada'')',
    v_a, v_m), 'job_retiradas_motivo_comecada');
  perform public._t_erra(format(
    'insert into public.job_retiradas (job_id, mudanca_id, alvo, alvo_id, descricao, classe) values (%L, %L, ''arquivo'', gen_random_uuid(), ''  '', ''livre'')',
    v_a, v_m), 'job_retiradas_descricao');
  perform public._t_erra(format(
    'insert into public.job_retiradas (job_id, mudanca_id, alvo, alvo_id, descricao, classe, motivo) values (%L, %L, ''arquivo'', gen_random_uuid(), ''Doc. 01'', ''comecada'', ''  '')',
    v_a, v_m), 'job_retiradas_motivo');
  perform public._t_erra(format(
    'insert into public.job_retiradas (job_id, mudanca_id, alvo, alvo_id, descricao, classe) values (%L, %L, ''arquivo'', gen_random_uuid(), ''Doc. 01'', ''livre'')',
    v_a, v_mb), 'job_retiradas_mudanca');
  v_trd := public._t_etapa(v_a, public._t_destino(v_a, 0), 1, 'TRD');
  perform public._t_erra(format(
    'insert into public.job_retiradas (job_id, mudanca_id, alvo, alvo_id, descricao, classe, etapas_removidas) values (%L, %L, ''destino'', gen_random_uuid(), ''Inglês'', ''livre'', array[%L]::uuid[])',
    v_a, v_m, v_trd), 'já marcadas como removidas');
  v_rev := public._t_etapa(v_b, public._t_destino(v_b, 0), 1, 'REV', true);
  perform public._t_erra(format(
    'insert into public.job_retiradas (job_id, mudanca_id, alvo, alvo_id, descricao, classe, etapas_removidas) values (%L, %L, ''destino'', gen_random_uuid(), ''Inglês'', ''livre'', array[%L]::uuid[])',
    v_a, v_m, v_rev), 'já marcadas como removidas');
  update public.job_etapas set removida_em = now() where id = v_trd;
  insert into public.job_retiradas (job_id, mudanca_id, alvo, alvo_id, descricao, classe, motivo, etapas_removidas)
    values (v_a, v_m, 'destino', gen_random_uuid(), 'Inglês', 'comecada', 'cliente desistiu do inglês', array[v_trd])
    returning id into v_r;
  perform public._t_erra(format('update public.job_retiradas set motivo = ''outro'' where id = %L', v_r),
    'não pode ser alterado nem apagado');
  perform public._t_erra(format('delete from public.job_retiradas where id = %L', v_r), 'não pode ser alterado nem apagado');

  -- 3. Leitura por perfil: coordenação, comercial e financeiro leem; o executor e o login desativado não; ninguém grava -------
  foreach v_txt in array array['coordenacao', 'comercial', 'financeiro'] loop
    if v_txt = 'financeiro' and v_fin is null then
      continue;
    end if;
    perform public._t_como(v_txt);
    perform public._t_igual(v_txt || ' lê a mudança',
      public._t_conta(format('select 1 from public.job_mudancas where job_id = %L', v_a)), '1');
    perform public._t_igual(v_txt || ' lê a retirada',
      public._t_conta(format('select 1 from public.job_retiradas where job_id = %L', v_a)), '1');
    perform public._t_erra(format('insert into public.job_mudancas (job_id, valor_de, valor_para) values (%L, 1, 1)', v_b),
      '[42501]');
    perform public._t_erra(format('update public.job_mudancas set valor_para = 1 where id = %L', v_m), '[42501]');
    reset role;
  end loop;
  foreach v_txt in array array['executor', 'inativo'] loop
    perform public._t_como(v_txt);
    perform public._t_igual(v_txt || ' não lê a mudança',
      public._t_conta(format('select 1 from public.job_mudancas where job_id = %L', v_a)), '0');
    perform public._t_igual(v_txt || ' não lê a retirada',
      public._t_conta(format('select 1 from public.job_retiradas where job_id = %L', v_a)), '0');
    reset role;
  end loop;

  -- 4. Mudança aguardando × liberar, cancelar e desfazer a aprovação (M16) ------------------------------------------------
  perform public._t_erra(format('update public.jobs set liberado_em = now() where id = %L', v_a),
    'Há uma mudança no pedido aguardando o cliente');
  perform public._t_igual('A segue sem liberar', (select (liberado_em is null)::text from public.jobs where id = v_a), 'true');
  update public.jobs set cancelado_em = now(), motivo_cancelamento = 'teste' where id = v_a;
  perform public._t_igual('cancelar descarta a mudança aguardando', public._t_mudancas(v_a), 'descartada|Job cancelado.|true');
  perform public._t_erra(format('update public.job_mudancas set valor_para = 1 where id = %L', v_m),
    'já aprovada ou descartada não muda mais');
  perform public._t_erra(format('insert into public.job_mudancas (job_id, valor_de, valor_para) values (%L, 250, 300)', v_a),
    'Este job foi cancelado.');

  v_c := public._t_job(v_n + 3, v_cli, v_com);
  insert into public.job_mudancas (job_id, valor_de, valor_para) values (v_c, 250, 300);
  perform public._t_como('coordenacao');
  perform public.desfazer_aprovacao(v_c);
  reset role;
  perform public._t_igual('desfazer descarta a mudança aguardando', public._t_mudancas(v_c),
    'descartada|Aprovação desfeita.|true');
  perform public._t_erra(format('insert into public.job_mudancas (job_id, valor_de, valor_para) values (%L, 250, 300)', v_c),
    'Este job não está mais ativo.');

  v_d := public._t_job(v_n + 4, v_cli, v_com);
  update public.jobs set liberado_em = now() where id = v_d;   -- sem mudança aguardando: libera
  perform public._t_erra(format('insert into public.job_mudancas (job_id, valor_de, valor_para) values (%L, 250, 300)', v_d),
    'Este job já foi liberado ao cliente.');
  -- Mudança já descartada não impede liberar; job sem mudança nenhuma também não.
  perform public._t_igual('B: a mudança aguardando segue', public._t_mudancas(v_b), 'aguardando|-|false');

  -- 5. Gatilhos relaxados: etapa, parcial e arquivo da parte quando a linha do pedido sai -----------------------------------
  -- Job E: arquivos a1..a5 e destinos d0, d1. TRD viva (d0) dividida: parte 1 com a1 e a2 (palavras de a2), parte 2 só
  -- com a3, parte 3 com a parcial de a4; REV removida (d0) com a parcial de a5; TRD e REV vivas do destino d1.
  v_e := public._t_job(v_n + 5, v_cli, v_com, 5);
  v_it := public._t_item(v_e);
  v_d0 := public._t_destino(v_e, 0);
  v_d1 := public._t_destino(v_e, 1);
  v_a1 := public._t_arquivo(v_e, 0);  v_a2 := public._t_arquivo(v_e, 1);  v_a3 := public._t_arquivo(v_e, 2);
  v_a4 := public._t_arquivo(v_e, 3);  v_a5 := public._t_arquivo(v_e, 4);
  insert into public.job_parciais (job_id, item_id, arquivo_id, numero, pagina_de, pagina_ate)
    values (v_e, v_it, v_a4, 1, 1, 5) returning id into v_pc4;
  insert into public.job_parciais (job_id, item_id, arquivo_id, numero, pagina_de, pagina_ate)
    values (v_e, v_it, v_a5, 1, 1, 5) returning id into v_pc5;
  v_trd := public._t_etapa(v_e, v_d0, 1, 'TRD');
  select id into v_p1 from public.job_etapa_partes where etapa_id = v_trd;
  insert into public.job_etapa_partes (etapa_id, numero) values (v_trd, 2) returning id into v_p2;
  insert into public.job_etapa_partes (etapa_id, numero, parcial_id) values (v_trd, 3, v_pc4) returning id into v_p3;
  insert into public.parte_arquivos (parte_id, arquivo_id) values (v_p1, v_a1), (v_p1, v_a2), (v_p2, v_a3);
  insert into public.parte_arquivo_palavras (parte_id, arquivo_id, palavras) values (v_p1, v_a2, 100);
  v_rev := public._t_etapa(v_e, v_d0, 2, 'REV', true);
  update public.job_etapa_partes set parcial_id = v_pc5 where etapa_id = v_rev;
  v_trd1 := public._t_etapa(v_e, v_d1, 3, 'TRD');
  v_rev1 := public._t_etapa(v_e, v_d1, 4, 'REV');

  -- Sem a linha do pedido sair, nada vira nulo (nem em etapa removida).
  perform public._t_erra(format('update public.job_etapas set item_id = null where id = %L', v_trd),
    'O item de uma etapa não pode ser alterado.');
  perform public._t_erra(format('update public.job_etapas set item_id = null where id = %L', v_rev),
    'O item de uma etapa não pode ser alterado.');
  perform public._t_erra(format('update public.job_etapas set destino_id = null where id = %L', v_rev),
    'O destino de uma etapa não pode ser alterado.');
  perform public._t_erra(format('update public.parte_arquivos set arquivo_id = null where parte_id = %L and arquivo_id = %L', v_p1, v_a2),
    'Informe o arquivo do item.');
  perform public._t_erra(format('update public.job_parciais set arquivo_id = null where id = %L', v_pc5),
    'A parcial precisa de um arquivo do item.');
  perform public._t_erra(format(
    'insert into public.job_parciais (job_id, item_id, arquivo_id, numero, pagina_de, pagina_ate) values (%L, %L, null, 2, 1, 2)', v_e, v_it),
    'A parcial precisa de um arquivo do item.');
  perform public._t_erra(format('insert into public.parte_arquivos (parte_id, arquivo_id) values (%L, null)', v_p2),
    'Informe o arquivo do item.');

  -- a2 sai: a parte 1 segue com a1; o arquivo da parte e as palavras ficam com a ligação nula.
  delete from public.orcamento_item_arquivos where id = v_a2;
  perform public._t_igual('a2 saiu: parte 1 com 1 arquivo vivo e 1 nulo',
    (select concat_ws(' ', count(*) filter (where arquivo_id is not null), count(*) filter (where arquivo_id is null))
     from public.parte_arquivos where parte_id = v_p1), '1 1');
  perform public._t_igual('a2 saiu: palavras guardadas, sem a ligação',
    (select concat_ws(' ', count(*), max(palavras)) from public.parte_arquivo_palavras where parte_id = v_p1 and arquivo_id is null),
    '1 100');
  -- a3 é o único da parte 2 (etapa viva dividida por arquivo): não sai.
  perform public._t_erra(format('delete from public.orcamento_item_arquivos where id = %L', v_a3),
    'único de uma parte dividida por arquivo');
  -- a4 tem parcial usada pela parte 3 da TRD viva: não sai.
  perform public._t_erra(format('delete from public.orcamento_item_arquivos where id = %L', v_a4),
    'entrega parcial numa etapa em andamento');
  -- a5 tem parcial usada só pela REV removida: sai, e a parcial fica sem o arquivo.
  delete from public.orcamento_item_arquivos where id = v_a5;
  perform public._t_igual('a5 saiu: parcial sem o arquivo, com o item',
    (select concat_ws(' ', (arquivo_id is null)::text, (item_id = v_it)::text) from public.job_parciais where id = v_pc5),
    'true true');

  -- d1 com etapas vivas não sai; removidas as etapas do d1, sai, e as etapas ficam sem destino (com o item).
  perform public._t_erra(format('delete from public.orcamento_item_destinos where id = %L', v_d1),
    'O destino de uma etapa não pode ser alterado.');
  update public.job_etapas set removida_em = now() where id in (v_trd1, v_rev1);
  delete from public.orcamento_item_destinos where id = v_d1;
  perform public._t_igual('d1 saiu: etapas removidas sem destino, com o item',
    (select string_agg(concat_ws(' ', (destino_id is null)::text, (item_id = v_it)::text), ',' order by ordem)
     from public.job_etapas where id in (v_trd1, v_rev1)), 'true true,true true');

  -- Job F: o serviço inteiro sai. A preparação viva segura o item; removida, o item sai e as etapas ficam sem ele.
  v_f := public._t_job(v_n + 6, v_cli, v_com);
  v_prep := public._t_etapa(v_f, null, 1, 'PR SIM');
  v_trd := public._t_etapa(v_f, public._t_destino(v_f, 0), 2, 'TRD', true);
  delete from public.orcamento_item_destinos where item_id = public._t_item(v_f) and ordem = 1;
  delete from public.orcamento_item_destinos where id = public._t_destino(v_f, 0);
  v_it := public._t_item(v_f);
  perform public._t_erra(format('delete from public.orcamento_itens where id = %L', v_it),
    'O item de uma etapa não pode ser alterado.');
  update public.job_etapas set removida_em = now() where id = v_prep;
  delete from public.orcamento_itens where id = v_it;
  perform public._t_igual('item saiu: as duas etapas removidas sem item nem destino',
    (select string_agg(concat_ws(' ', (item_id is null)::text, (destino_id is null)::text, (removida_em is not null)::text), ','
       order by ordem) from public.job_etapas where job_id = v_f), 'true true true,true true true');
  perform public._t_igual('partes das etapas removidas continuam',
    (select count(*)::text from public.job_etapa_partes p join public.job_etapas e on e.id = p.etapa_id where e.job_id = v_f), '2');

  -- 6. Cópia congelada com versão vigente (M15) ---------------------------------------------------------------------------
  v_g := public._t_job(v_n + 7, v_cli, v_com);
  select orcamento_aprovado into v_copia from public.jobs where id = v_g;
  v_nova := v_copia || jsonb_build_object('valor', '300.00');
  perform public._t_erra(format('update public.jobs set orcamento_aprovado = %L where id = %L', v_nova, v_g),
    'cópia do orçamento aprovado');
  insert into public.job_mudancas (job_id, valor_de, valor_para) values (v_g, 250, 300) returning id into v_mg;
  -- Aprovar exige a cópia anterior.
  perform public._t_erra(format('update public.job_mudancas set situacao = ''aprovada'', aprovada_em = now() where id = %L', v_mg),
    'job_mudancas_aprovada');
  -- Mudança aprovada com outra cópia anterior não serve.
  update public.job_mudancas set situacao = 'aprovada', aprovada_em = now(), aprovada_por = v_com,
    copia_anterior = v_copia || jsonb_build_object('valor', '1.00')
  where id = v_mg;
  v_nova := v_copia || jsonb_build_object('valor', '300.00', 'mudanca_id', v_mg, 'mudanca_em', now());
  perform public._t_erra(format('update public.jobs set orcamento_aprovado = %L where id = %L', v_nova, v_g),
    'cópia do orçamento aprovado');

  v_g := public._t_job(v_n + 8, v_cli, v_com);
  select orcamento_aprovado into v_copia from public.jobs where id = v_g;
  insert into public.job_mudancas (job_id, valor_de, valor_para) values (v_g, 250, 300) returning id into v_mg;
  update public.job_mudancas set situacao = 'aprovada', aprovada_em = now(), aprovada_por = v_com, copia_anterior = v_copia
  where id = v_mg;
  -- Sem mudanca_id na cópia nova: recusa.
  perform public._t_erra(format('update public.jobs set orcamento_aprovado = %L where id = %L',
    v_copia || jsonb_build_object('valor', '300.00'), v_g), 'cópia do orçamento aprovado');
  -- Mudando as chaves da aprovação original: recusa.
  foreach v_txt in array array['aprovado_em', 'opcao_id', 'opcao_numero', 'valor_minimo_antes'] loop
    v_nova := v_copia || jsonb_build_object('valor', '300.00', 'mudanca_id', v_mg) || jsonb_build_object(v_txt, 'outro');
    perform public._t_erra(format('update public.jobs set orcamento_aprovado = %L where id = %L', v_nova, v_g),
      'aprovação original');
  end loop;
  v_nova := v_copia || jsonb_build_object('valor', '300.00', 'mudanca_id', v_mg, 'mudanca_em', now());
  update public.jobs set orcamento_aprovado = v_nova where id = v_g;
  perform public._t_igual('cópia nova vigente, chaves da aprovação preservadas',
    (select concat_ws('|', orcamento_aprovado ->> 'valor', (orcamento_aprovado ->> 'mudanca_id' = v_mg::text)::text,
       (orcamento_aprovado -> 'valor_minimo_antes' = v_copia -> 'valor_minimo_antes')::text,
       (orcamento_aprovado ->> 'aprovado_em' = v_copia ->> 'aprovado_em')::text)
     from public.jobs where id = v_g), '300.00|true|true|true');
  perform public._t_igual('a cópia anterior ficou inteira na mudança',
    (select (copia_anterior = v_copia)::text from public.job_mudancas where id = v_mg), 'true');
  -- A mesma mudança não troca a cópia de novo (a anterior dela não é mais a vigente).
  perform public._t_erra(format('update public.jobs set orcamento_aprovado = %L where id = %L',
    v_nova || jsonb_build_object('valor', '400.00'), v_g), 'cópia do orçamento aprovado');
  perform public._t_erra(format('update public.job_mudancas set valor_para = 1 where id = %L', v_mg),
    'já aprovada ou descartada não muda mais');

  -- 7. Auditoria ----------------------------------------------------------------------------------------------------------
  perform public._t_igual('job_mudancas e job_retiradas auditadas',
    (select string_agg(distinct tabela, ',' order by tabela) from public.auditoria
     where tabela in ('job_mudancas', 'job_retiradas') and registro_id in (v_m::text, v_r::text, v_mg::text)),
    'job_mudancas,job_retiradas');

  -- 8. Parte B2: orcamento_gravar (interna, por modo) e salvar_orcamento (casca) ------------------------------------------
  -- Comparações em 'sim'/'nao' (case), independentes de como o rodador mostra o booleano.
  perform public._t_igual('orcamento_gravar: ninguém de fora executa',
    concat_ws(' ',
      case when has_function_privilege('authenticated', 'public.orcamento_gravar(jsonb, timestamptz, text)', 'execute') then 'sim' else 'nao' end,
      case when has_function_privilege('anon', 'public.orcamento_gravar(jsonb, timestamptz, text)', 'execute') then 'sim' else 'nao' end,
      case when has_function_privilege('service_role', 'public.orcamento_gravar(jsonb, timestamptz, text)', 'execute') then 'sim' else 'nao' end),
    'nao nao nao');
  perform public._t_igual('salvar_orcamento: authenticated executa, anon não',
    concat_ws(' ',
      case when has_function_privilege('authenticated', 'public.salvar_orcamento(jsonb, timestamptz)', 'execute') then 'sim' else 'nao' end,
      case when has_function_privilege('anon', 'public.salvar_orcamento(jsonb, timestamptz)', 'execute') then 'sim' else 'nao' end),
    'sim nao');

  -- Job H: um serviço, dois idiomas, dois arquivos; o envio é o pedido como está gravado.
  v_h := public._t_job(v_n + 9, v_cli, v_com, 2);
  select orcamento_id into v_orc from public.jobs where id = v_h;
  v_env := public._t_envio(v_orc);
  v_it := public._t_item(v_h);

  perform public._t_como('coordenacao');
  -- orcamento_gravar não é chamável por quem está logado.
  perform public._t_erra(format('select public.orcamento_gravar(%L::jsonb, null, ''normal'')', v_env), '42501');
  -- O envio igual ao gravado passa (a coordenação grava o aprovado, como antes).
  perform public.salvar_orcamento(v_env, null);
  -- Arquivo, idioma, serviço, extra ou opção a mais: recusa (vai por "Mudar o pedido").
  perform public._t_erra(format('select public.salvar_orcamento(%L::jsonb)', public._t_com_arquivo(v_env, gen_random_uuid())),
    'aguarda o cliente: use ''Mudar o pedido''');
  perform public._t_erra(format('select public.salvar_orcamento(%L::jsonb)',
    jsonb_set(v_env, '{opcoes,0,itens,0,destinos}', (v_env #> '{opcoes,0,itens,0,destinos}')
      || jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'ordem', 2, 'preco_unitario', 0.1)))),
    'aguarda o cliente');
  perform public._t_erra(format('select public.salvar_orcamento(%L::jsonb)',
    jsonb_set(v_env, '{opcoes,0,itens}', (v_env #> '{opcoes,0,itens}')
      || jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'ordem', 1, 'servico', 'simples')))),
    'aguarda o cliente');
  perform public._t_erra(format('select public.salvar_orcamento(%L::jsonb)',
    jsonb_set(v_env, '{opcoes,0,itens,0,extras}', '[{"tipo": "etiqueta"}]'::jsonb)),
    'aguarda o cliente');
  perform public._t_erra(format('select public.salvar_orcamento(%L::jsonb)',
    jsonb_set(v_env, '{opcoes}', (v_env -> 'opcoes')
      || jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'numero', 2, 'itens', '[]'::jsonb)))),
    'aguarda o cliente');
  -- Tirar um arquivo: recusa com a orientação do "Tirar do job".
  perform public._t_erra(format('select public.salvar_orcamento(%L::jsonb)', public._t_sem_arquivo(v_env, 1)),
    'use ''Tirar do job'' na janela do job');
  reset role;
  perform public._t_igual('nada gravado nas recusas',
    (select count(*)::text from public.orcamento_item_arquivos where item_id = v_it)
      || ' ' || (select count(*)::text from public.orcamento_item_destinos where item_id = v_it)
      || ' ' || (select count(*)::text from public.orcamento_itens i join public.orcamento_opcoes o on o.id = i.opcao_id
                 where o.orcamento_id = v_orc), '2 2 1');

  -- Comercial com job: "só a coordenação", na ordem de antes (sem cliente e versão velha respondem primeiro).
  perform public._t_como('comercial');
  perform public._t_erra(format('select public.salvar_orcamento(%L::jsonb)', v_env), 'só a coordenação');
  perform public._t_erra(format('select public.salvar_orcamento(%L::jsonb, %L::timestamptz)',
    v_env, (select atualizado_em from public.orcamentos where id = v_orc)), 'só a coordenação');
  perform public._t_erra(format('select public.salvar_orcamento(%L::jsonb, %L::timestamptz)', v_env, now() - interval '1 day'),
    'PT409');
  perform public._t_erra(format('select public.salvar_orcamento(%L::jsonb)', v_env - 'cliente_id'), 'Escolha um cliente.');
  reset role;
  -- Financeiro e executor: 42501 antes de qualquer leitura.
  perform public._t_como('financeiro');
  perform public._t_erra(format('select public.salvar_orcamento(%L::jsonb)', v_env), '42501');
  reset role;
  perform public._t_como('executor');
  perform public._t_erra(format('select public.salvar_orcamento(%L::jsonb)', v_env), '42501');
  reset role;

  -- Coordenação com versão velha: PT409, como antes.
  perform public._t_como('coordenacao');
  perform public._t_erra(format('select public.salvar_orcamento(%L::jsonb, %L::timestamptz)', v_env, now() - interval '1 day'),
    'PT409');
  reset role;

  -- Modo inválido.
  perform public._t_erra(format('select public.orcamento_gravar(%L::jsonb, null, ''outro'')', v_env), 'modo de gravação');
  perform public._t_erra(format('select public.orcamento_gravar(%L::jsonb, null, null)', v_env), 'modo de gravação');

  -- Modo mudança (com job): acrescenta; não tira.
  v_a1 := gen_random_uuid();
  perform public._t_erra(format('select public.orcamento_gravar(%L::jsonb, null, ''mudanca'')', public._t_sem_arquivo(v_env, 1)),
    'use ''Tirar do job''');
  perform public.orcamento_gravar(public._t_com_arquivo(v_env, v_a1), null, 'mudanca');
  perform public._t_igual('mudança: arquivo novo gravado',
    (select string_agg(nome, ',' order by ordem) from public.orcamento_item_arquivos where item_id = v_it),
    'arquivo-0.pdf,arquivo-1.pdf,novo.pdf');

  -- Modo retirada (com job): tira; não acrescenta.
  v_env := public._t_envio(v_orc);
  perform public._t_erra(format('select public.orcamento_gravar(%L::jsonb, null, ''retirada'')',
    public._t_com_arquivo(v_env, gen_random_uuid())), 'aguarda o cliente');
  v_res := public.orcamento_gravar(public._t_sem_arquivo(v_env, 1), null, 'retirada');
  perform public._t_igual('retirada: o arquivo saiu, o resto ficou',
    (select string_agg(nome, ',' order by ordem) from public.orcamento_item_arquivos where item_id = v_it),
    'arquivo-0.pdf,novo.pdf');
  perform public._t_igual('retirada devolve id e versão',
    concat_ws(' ', case when (v_res ->> 'id')::uuid = v_orc then 'sim' else 'nao' end,
      case when (v_res ->> 'atualizado_em')::timestamptz = (select atualizado_em from public.orcamentos where id = v_orc)
           then 'sim' else 'nao' end), 'sim sim');
  perform public._t_igual('auditoria guardou o arquivo apagado',
    (select count(*)::text from public.auditoria where tabela = 'orcamento_item_arquivos' and acao = 'delete'
       and registro_id = public._t_arquivo_id(v_env, 1)::text), '1');

  -- Revisão B2, bloqueio 1: o mesmo uuid em outra grafia (sem hífens, entre chaves) não pula "só a coordenação".
  v_env := public._t_envio(v_orc);
  perform public._t_como('comercial');
  perform public._t_erra(format('select public.salvar_orcamento(%L::jsonb)',
    jsonb_set(v_env, '{id}', to_jsonb(replace(v_orc::text, '-', '')))), 'só a coordenação');
  perform public._t_erra(format('select public.salvar_orcamento(%L::jsonb)',
    jsonb_set(v_env, '{id}', to_jsonb('{' || v_orc::text || '}'))), 'só a coordenação');
  perform public._t_erra(format('select public.salvar_orcamento(%L::jsonb)',
    jsonb_set(v_env, '{id}', to_jsonb(upper(v_orc::text)))), 'só a coordenação');
  perform public._t_erra(format('select public.salvar_orcamento_e_parcelas(%L::jsonb)',
    jsonb_set(v_env, '{id}', to_jsonb(replace(v_orc::text, '-', '')))), 'só a coordenação');
  reset role;
  perform public._t_igual('orcamento_retrato: ninguém de fora executa',
    concat_ws(' ',
      case when has_function_privilege('authenticated', 'public.orcamento_retrato(uuid)', 'execute') then 'sim' else 'nao' end,
      case when has_function_privilege('anon', 'public.orcamento_retrato(uuid)', 'execute') then 'sim' else 'nao' end,
      case when has_function_privilege('service_role', 'public.orcamento_retrato(uuid)', 'execute') then 'sim' else 'nao' end),
    'nao nao nao');

  -- Revisão B2, item 2: job I com duas opções (A na opção 1, do job; B na opção 2). Linha que muda de lugar recusa nos
  -- três modos; na retirada, só sai o que saiu.
  v_i := public._t_job(v_n + 10, v_cli, v_com, 2);
  select orcamento_id into v_orc2 from public.jobs where id = v_i;
  v_op2 := gen_random_uuid();  v_itb := gen_random_uuid();
  insert into public.orcamento_opcoes (id, orcamento_id, moeda, numero) values (v_op2, v_orc2, 'BRL', 2);
  insert into public.orcamento_itens (id, opcao_id, moeda, ordem, servico) values (v_itb, v_op2, 'BRL', 0, 'simples');
  insert into public.orcamento_item_destinos (item_id, moeda, ordem, preco_unitario) values (v_itb, 'BRL', 0, 0.1);
  insert into public.orcamento_item_arquivos (item_id, ordem, nome) values (v_itb, 0, 'b.pdf');
  v_env := public._t_envio(v_orc2);
  -- serviço B para a opção do job
  v_txt := jsonb_set(jsonb_set(v_env, '{opcoes,0,itens}', (v_env #> '{opcoes,0,itens}') || (v_env #> '{opcoes,1,itens}')),
    '{opcoes,1,itens}', '[]')::text;
  perform public._t_como('coordenacao');
  perform public._t_erra(format('select public.salvar_orcamento(%L::jsonb)', v_txt), 'aguarda o cliente');
  reset role;
  perform public._t_erra(format('select public.orcamento_gravar(%L::jsonb, null, ''mudanca'')', v_txt), 'aguarda o cliente');
  perform public._t_erra(format('select public.orcamento_gravar(%L::jsonb, null, ''retirada'')', v_txt), 'aguarda o cliente');
  -- arquivo 0 do serviço A para o serviço B
  v_txt := jsonb_set(public._t_sem_arquivo(v_env, 0), '{opcoes,1,itens,0,arquivos}', (v_env #> '{opcoes,1,itens,0,arquivos}')
    || jsonb_build_array(jsonb_build_object('id', public._t_arquivo_id(v_env, 0), 'ordem', 1, 'nome', 'arquivo-0.pdf')))::text;
  perform public._t_como('coordenacao');
  perform public._t_erra(format('select public.salvar_orcamento(%L::jsonb)', v_txt), 'aguarda o cliente');
  reset role;
  perform public._t_erra(format('select public.orcamento_gravar(%L::jsonb, null, ''mudanca'')', v_txt), 'aguarda o cliente');
  perform public._t_erra(format('select public.orcamento_gravar(%L::jsonb, null, ''retirada'')', v_txt), 'aguarda o cliente');
  -- retirada que leva junto preço, cabeçalho ou palavras de um serviço que não perdeu arquivo
  perform public._t_erra(format('select public.orcamento_gravar(%L::jsonb, null, ''retirada'')',
    jsonb_set(public._t_sem_arquivo(v_env, 1), '{opcoes,0,itens,0,destinos,0,preco_unitario}', '0.99')), 'A retirada só tira');
  perform public._t_erra(format('select public.orcamento_gravar(%L::jsonb, null, ''retirada'')',
    public._t_sem_arquivo(v_env, 1) || '{"obs": "outra coisa"}'::jsonb), 'A retirada só tira');
  perform public._t_erra(format('select public.orcamento_gravar(%L::jsonb, null, ''retirada'')',
    jsonb_set(public._t_sem_arquivo(v_env, 1), '{opcoes,1,itens,0,palavras}', '500')), 'A retirada só tira');
  perform public._t_igual('nada gravado nas recusas do job I',
    (select string_agg(a.nome || '@' || case when a.item_id = v_itb then 'B' else 'A' end, ',' order by a.nome)
     from public.orcamento_item_arquivos a where a.item_id in (v_itb, public._t_item(v_i)))
      || ' ' || (select string_agg(d.preco_unitario::text, ',') from public.orcamento_item_destinos d where d.item_id = v_itb)
      || ' ' || (select count(*)::text from public.orcamento_itens i where i.opcao_id = v_op2),
    'arquivo-0.pdf@A,arquivo-1.pdf@A,b.pdf@B 0.1000 1');
  -- retirada certa: tira o arquivo 1 de A, refaz as palavras de A (perdeu arquivo) e reordena o que ficou
  v_res := public.orcamento_gravar(jsonb_set(public._t_sem_arquivo(v_env, 1), '{opcoes,0,itens,0,palavras}', '100'),
    null, 'retirada');
  perform public._t_igual('retirada certa gravou',
    (select string_agg(a.nome, ',') from public.orcamento_item_arquivos a where a.item_id = public._t_item(v_i))
      || ' ' || (select coalesce(palavras::text, '-') from public.orcamento_itens where id = public._t_item(v_i)),
    'arquivo-0.pdf 100');

  -- Sem job: o comercial grava, acrescenta e tira, como sempre (os três modos iguais).
  perform public._t_como('comercial');
  v_a2 := gen_random_uuid();
  v_res := public.salvar_orcamento(jsonb_build_object('cliente_id', v_cli, 'opcoes', jsonb_build_array(
    jsonb_build_object('id', gen_random_uuid(), 'numero', 1, 'itens', jsonb_build_array(
      jsonb_build_object('id', v_a2, 'ordem', 0, 'servico', 'simples',
        'arquivos', jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'ordem', 0, 'nome', 'a.pdf'))))))));
  v_orc := (v_res ->> 'id')::uuid;
  reset role;
  v_env := public._t_envio(v_orc);
  perform public._t_como('comercial');
  v_res := public.salvar_orcamento(public._t_com_arquivo(v_env, gen_random_uuid()), (v_res ->> 'atualizado_em')::timestamptz);
  reset role;
  perform public._t_igual('sem job: acrescenta',
    (select count(*)::text from public.orcamento_item_arquivos where item_id = v_a2), '2');
  perform public._t_como('comercial');
  v_res := public.salvar_orcamento(v_env, (v_res ->> 'atualizado_em')::timestamptz);
  reset role;
  perform public._t_igual('sem job: tira',
    (select string_agg(nome, ',') from public.orcamento_item_arquivos where item_id = v_a2), 'a.pdf');
  perform public.orcamento_gravar(public._t_com_arquivo(v_env, gen_random_uuid()), null, 'retirada');
  perform public._t_igual('sem job: retirada acrescenta',
    (select count(*)::text from public.orcamento_item_arquivos where item_id = v_a2), '2');
  perform public.orcamento_gravar(v_env, null, 'mudanca');
  perform public._t_igual('sem job: retirada acrescenta e mudança tira',
    (select string_agg(nome, ',') from public.orcamento_item_arquivos where item_id = v_a2), 'a.pdf');

  -- 9. Parte B3: estrutura_do_job_para_mudanca, guardar_mudanca_do_job e descartar_mudanca_do_job -------------------------
  -- Booleanos sempre por _t_s/_t_jb ('sim'/'nao').
  perform public._t_igual('B3: authenticated executa as três; anon não',
    concat_ws(' ',
      public._t_s(has_function_privilege('authenticated', 'public.estrutura_do_job_para_mudanca(uuid)', 'execute')),
      public._t_s(has_function_privilege('authenticated',
        'public.guardar_mudanca_do_job(uuid, jsonb, numeric, timestamptz, timestamptz)', 'execute')),
      public._t_s(has_function_privilege('authenticated',
        'public.descartar_mudanca_do_job(uuid, timestamptz, numeric)', 'execute')),
      public._t_s(has_function_privilege('anon', 'public.estrutura_do_job_para_mudanca(uuid)', 'execute')),
      public._t_s(has_function_privilege('anon',
        'public.guardar_mudanca_do_job(uuid, jsonb, numeric, timestamptz, timestamptz)', 'execute')),
      public._t_s(has_function_privilege('anon', 'public.descartar_mudanca_do_job(uuid, timestamptz, numeric)', 'execute'))),
    'sim sim sim nao nao nao');
  perform public._t_igual('B3: as internas, ninguém de fora',
    concat_ws(' ',
      public._t_s(has_function_privilege('authenticated', 'public.mudanca_bloco_do_item(uuid, uuid)', 'execute')),
      public._t_s(has_function_privilege('service_role', 'public.mudanca_bloco_do_item(uuid, uuid)', 'execute')),
      public._t_s(has_function_privilege('authenticated', 'public.mudanca_falta_cotacao(uuid, jsonb)', 'execute')),
      public._t_s(has_function_privilege('service_role', 'public.mudanca_falta_cotacao(uuid, jsonb)', 'execute'))),
    'nao nao nao nao');

  -- Job J: um serviço, dois idiomas, dois arquivos, sem etapas; valor do job R$ 250,00.
  v_j := public._t_job(v_n + 11, v_cli, v_com, 2);
  select orcamento_id into v_orcj from public.jobs where id = v_j;
  v_envj := public._t_envio(v_orcj);
  select atualizado_em into v_ver from public.orcamentos where id = v_orcj;
  v_novo := gen_random_uuid();

  -- Financeiro, executor e login desativado: 42501 antes de qualquer leitura.
  foreach v_txt in array array['financeiro', 'executor', 'inativo'] loop
    if v_txt = 'financeiro' and v_fin is null then
      continue;
    end if;
    perform public._t_como(v_txt);
    perform public._t_erra(format('select public.estrutura_do_job_para_mudanca(%L)', v_j), '[42501]');
    perform public._t_erra(format('select public.guardar_mudanca_do_job(%L, %L::jsonb, 300, %L::timestamptz)',
      v_j, public._t_com_arquivo(v_envj, v_novo), v_ver), '[42501]');
    perform public._t_erra(format('select public.descartar_mudanca_do_job(%L, now())', gen_random_uuid()), '[42501]');
    reset role;
  end loop;

  -- Guardar (comercial): a mudança nasce aguardando; o pedido, o job e o histórico do pedido não mudam (M7).
  perform public._t_como('comercial');
  perform public._t_erra(format('select public.estrutura_do_job_para_mudanca(%L)', gen_random_uuid()), 'Job não encontrado.');
  perform public._t_erra(format('select public.guardar_mudanca_do_job(%L, %L::jsonb, 300, %L::timestamptz)',
    gen_random_uuid(), public._t_com_arquivo(v_envj, v_novo), v_ver), 'Job não encontrado.');
  v_res := public.guardar_mudanca_do_job(v_j, public._t_com_arquivo(v_envj, v_novo), 300, v_ver);
  reset role;
  v_mj := (v_res ->> 'mudanca_id')::uuid;
  v_mver := (v_res ->> 'atualizado_em')::timestamptz;
  perform public._t_igual('guardar: aguardando, de 250 para 300, com a proposta e a versão do pedido',
    (select concat_ws('|', situacao, valor_de, valor_para, moeda, public._t_s(proposta is not null),
       public._t_s(orcamento_versao = v_ver), public._t_s(atualizado_em = v_mver), public._t_s(criada_por = v_com))
     from public.job_mudancas where id = v_mj),
    'aguardando|250.00|300.00|BRL|sim|sim|sim|sim');
  perform public._t_igual('guardar não toca o pedido nem o job (o ensaio foi desfeito)',
    concat_ws('|',
      (select count(*)::text from public.orcamento_item_arquivos where item_id = public._t_item(v_j)),
      public._t_s((select atualizado_em from public.orcamentos where id = v_orcj) = v_ver),
      (select orcamento_aprovado ->> 'valor' from public.jobs where id = v_j),
      (select count(*)::text from public.auditoria where registro_id = v_novo::text),
      public._t_s(exists (select 1 from public.orcamento_item_arquivos where id = v_novo))),
    '2|sim|250.00|0|nao');

  perform public._t_como('comercial');
  -- Clique repetido (sem a versão da mudança): recusa, sem gravar outra.
  perform public._t_erra(format('select public.guardar_mudanca_do_job(%L, %L::jsonb, 300, %L::timestamptz)',
    v_j, public._t_com_arquivo(v_envj, v_novo), v_ver), 'Há outra mudança guardada');
  -- Versão velha da mudança: PT409.
  perform public._t_erra(format('select public.guardar_mudanca_do_job(%L, %L::jsonb, 300, %L::timestamptz, %L::timestamptz)',
    v_j, public._t_com_arquivo(v_envj, v_novo), v_ver, now() - interval '1 day'), 'PT409');
  -- Versão velha do pedido: PT409 com a frase da mudança.
  perform public._t_erra(format('select public.guardar_mudanca_do_job(%L, %L::jsonb, 300, %L::timestamptz, %L::timestamptz)',
    v_j, public._t_com_arquivo(v_envj, v_novo), now() - interval '1 day', v_mver), 'O pedido mudou depois que você abriu');
  perform public._t_erra(format('select public.guardar_mudanca_do_job(%L, %L::jsonb, 300, null, %L::timestamptz)',
    v_j, public._t_com_arquivo(v_envj, v_novo), v_mver), 'versão do pedido');
  -- A proposta não tira nada; tem de mudar alguma coisa; valor e pedido conferidos.
  perform public._t_erra(format('select public.guardar_mudanca_do_job(%L, %L::jsonb, 300, %L::timestamptz, %L::timestamptz)',
    v_j, public._t_sem_arquivo(v_envj, 1), v_ver, v_mver), 'Para tirar um arquivo, use ''Tirar do job''.');
  perform public._t_erra(format('select public.guardar_mudanca_do_job(%L, %L::jsonb, 300, %L::timestamptz, %L::timestamptz)',
    v_j, jsonb_set(v_envj, '{opcoes,0,itens,0,destinos}', '[]'), v_ver, v_mver), 'Para tirar um arquivo');
  perform public._t_erra(format('select public.guardar_mudanca_do_job(%L, %L::jsonb, 300, %L::timestamptz, %L::timestamptz)',
    v_j, v_envj, v_ver, v_mver), 'Nada mudou no pedido.');
  perform public._t_erra(format('select public.guardar_mudanca_do_job(%L, %L::jsonb, -1, %L::timestamptz, %L::timestamptz)',
    v_j, public._t_com_arquivo(v_envj, v_novo), v_ver, v_mver), 'valor novo');
  perform public._t_erra(format('select public.guardar_mudanca_do_job(%L, %L::jsonb, 300.005, %L::timestamptz, %L::timestamptz)',
    v_j, public._t_com_arquivo(v_envj, v_novo), v_ver, v_mver), 'valor novo');
  perform public._t_erra(format('select public.guardar_mudanca_do_job(%L, null, 300, %L::timestamptz, %L::timestamptz)',
    v_j, v_ver, v_mver), 'Dados inválidos (proposta).');
  perform public._t_erra(format('select public.guardar_mudanca_do_job(%L, %L::jsonb, 300, %L::timestamptz, %L::timestamptz)',
    v_j, jsonb_set(public._t_com_arquivo(v_envj, v_novo), '{id}', to_jsonb(v_orc::text)), v_ver, v_mver),
    'não é do pedido deste job');
  perform public._t_erra(format('select public.guardar_mudanca_do_job(%L, %L::jsonb, 300, %L::timestamptz, %L::timestamptz)',
    v_j, public._t_com_arquivo(v_envj, v_novo) || '{"moeda": "USD"}'::jsonb, v_ver, v_mver), 'só jobs em reais');
  -- Trocar a proposta (com a versão da mudança): a mesma mudança, proposta e valor novos.
  v_res := public.guardar_mudanca_do_job(v_j,
    public._t_com_arquivo(public._t_com_arquivo(v_envj, v_novo), gen_random_uuid()), 350, v_ver, v_mver);
  reset role;
  perform public._t_igual('trocar a proposta: uma mudança só, com o valor novo',
    (select concat_ws('|', count(*), max(valor_para), max(jsonb_array_length(proposta #> '{opcoes,0,itens,0,arquivos}')))
     from public.job_mudancas where job_id = v_j), '1|350.00|4');
  perform public._t_igual('trocar devolve a mesma mudança', (v_res ->> 'mudanca_id'), v_mj::text);
  v_mver := (v_res ->> 'atualizado_em')::timestamptz;

  -- Estrutura do job J para a mudança (comercial): o pedido não mudou; sem etapas, nada começou.
  perform public._t_como('comercial');
  v_est := public.estrutura_do_job_para_mudanca(v_j);
  reset role;
  perform public._t_igual('estrutura de J (sem etapas)',
    concat_ws('|', v_est ->> 'maior_cadeia', public._t_jb(v_est -> 'nota_em_vigor'),
      public._t_jb(v_est -> 'recebido_em_vigor'), jsonb_array_length(v_est -> 'itens'),
      public._t_s(v_est #>> '{itens,0,id}' = public._t_item(v_j)::text),
      public._t_jb(v_est #> '{itens,0,tem_etapa_viva}'), coalesce(v_est #>> '{itens,0,cadeia}', 'nula'),
      public._t_jb(v_est #> '{itens,0,comecado}'), jsonb_array_length(v_est #> '{itens,0,destinos}'),
      jsonb_array_length(v_est #> '{itens,0,arquivos}')),
    '0|nao|nao|1|sim|nao|nula|nao|2|2');

  -- Descartar sem retirada: descartada; o pedido e o job não mudam; repetir recusa sem gravar.
  perform public._t_como('comercial');
  perform public._t_erra(format('select public.descartar_mudanca_do_job(%L, %L::timestamptz)', gen_random_uuid(), v_mver),
    'Mudança não encontrada.');
  perform public._t_erra(format('select public.descartar_mudanca_do_job(%L, %L::timestamptz)', v_mj, now() - interval '1 day'),
    'PT409');
  v_res := public.descartar_mudanca_do_job(v_mj, v_mver);
  perform public._t_erra(format('select public.descartar_mudanca_do_job(%L, %L::timestamptz)', v_mj, v_mver),
    'Esta mudança já foi descartada.');
  reset role;
  perform public._t_igual('descartar sem retirada',
    concat_ws('|', v_res ->> 'situacao',
      (select concat_ws('|', situacao, public._t_s(descartada_em is not null), public._t_s(descartada_por = v_com),
         coalesce(motivo_descarte, '-'), public._t_s(proposta is not null))
       from public.job_mudancas where id = v_mj),
      (select count(*)::text from public.orcamento_item_arquivos where item_id = public._t_item(v_j)),
      (select orcamento_aprovado ->> 'valor' from public.jobs where id = v_j)),
    'descartada|descartada|sim|sim|-|sim|2|250.00');

  -- Descartar com retirada: o valor ainda espera o cliente (M8); a proposta sai e o valor é o recalculado pela tela.
  perform public._t_como('coordenacao');
  v_res := public.guardar_mudanca_do_job(v_j, public._t_com_arquivo(v_envj, v_novo), 300, v_ver);
  reset role;
  v_mj := (v_res ->> 'mudanca_id')::uuid;
  v_mver := (v_res ->> 'atualizado_em')::timestamptz;
  insert into public.job_retiradas (job_id, mudanca_id, alvo, alvo_id, descricao, classe)
    values (v_j, v_mj, 'arquivo', gen_random_uuid(), 'Doc. 09 · saiu.pdf', 'livre');
  perform public._t_como('comercial');
  perform public._t_erra(format('select public.descartar_mudanca_do_job(%L, %L::timestamptz)', v_mj, v_mver),
    'valor do job sem a mudança');
  perform public._t_erra(format('select public.descartar_mudanca_do_job(%L, %L::timestamptz, 200.001)', v_mj, v_mver),
    'valor do job sem a mudança');
  v_res := public.descartar_mudanca_do_job(v_mj, v_mver, 200);
  perform public._t_erra(format('select public.descartar_mudanca_do_job(%L, %L::timestamptz, 200)', v_mj, v_mver),
    'Esta mudança já foi descartada.');
  reset role;
  perform public._t_igual('descartar com retirada: continua aguardando, sem proposta, com o valor recalculado',
    concat_ws('|', v_res ->> 'situacao', v_res ->> 'valor_para',
      (select concat_ws('|', situacao, valor_para, public._t_s(proposta is null), public._t_s(orcamento_versao is null),
         public._t_s(descartada_em is null))
       from public.job_mudancas where id = v_mj)),
    'aguardando|200.00|aguardando|200.00|sim|sim|sim');
  -- Guardar de novo, por cima da mudança só de retirada (com a versão dela): a mesma mudança volta a ter proposta.
  perform public._t_como('comercial');
  v_res := public.guardar_mudanca_do_job(v_j, public._t_com_arquivo(v_envj, v_novo), 280, v_ver,
    (select atualizado_em from public.job_mudancas where id = v_mj));
  reset role;
  perform public._t_igual('guardar por cima da retirada: a mesma mudança, com proposta',
    concat_ws('|', public._t_s((v_res ->> 'mudanca_id')::uuid = v_mj),
      (select concat_ws('|', situacao, valor_para, public._t_s(proposta is not null)) from public.job_mudancas where id = v_mj)),
    'sim|aguardando|280.00|sim');

  -- Só job ativo: cancelado (A), aprovação desfeita (C), liberado (D).
  foreach v_x in array array[v_a, v_c, v_d] loop
    select orcamento_id into v_orcx from public.jobs where id = v_x;
    v_envx := public._t_com_arquivo(public._t_envio(v_orcx), gen_random_uuid());
    select atualizado_em into v_verx from public.orcamentos where id = v_orcx;
    v_txt := format('select public.guardar_mudanca_do_job(%L, %L::jsonb, 300, %L::timestamptz)', v_x, v_envx, v_verx);
    perform public._t_como('coordenacao');
    perform public._t_erra(v_txt, case v_x when v_a then 'Este job foi cancelado.'
                                           when v_c then 'Este job não está mais ativo.'
                                           else 'Este job já foi liberado ao cliente.' end);
    reset role;
  end loop;

  -- Pedido com opções (provisório, pergunta 7 do PR A): serviço ou opção a mais recusa; arquivo a mais no serviço do job
  -- passa.
  v_x := public._t_job(v_n + 12, v_cli, v_com, 1);
  select orcamento_id into v_orcx from public.jobs where id = v_x;
  v_op2 := gen_random_uuid();  v_itb := gen_random_uuid();
  insert into public.orcamento_opcoes (id, orcamento_id, moeda, numero) values (v_op2, v_orcx, 'BRL', 2);
  insert into public.orcamento_itens (id, opcao_id, moeda, ordem, servico) values (v_itb, v_op2, 'BRL', 0, 'simples');
  update public.orcamentos set com_opcoes = true where id = v_orcx;
  v_envx := public._t_envio(v_orcx) || '{"com_opcoes": true}'::jsonb;
  select atualizado_em into v_verx from public.orcamentos where id = v_orcx;
  perform public._t_como('comercial');
  perform public._t_erra(format('select public.guardar_mudanca_do_job(%L, %L::jsonb, 300, %L::timestamptz)', v_x,
    jsonb_set(v_envx, '{opcoes,0,itens}', (v_envx #> '{opcoes,0,itens}')
      || jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'ordem', 1, 'servico', 'simples'))), v_verx),
    'Pedido aprovado com opções');
  perform public._t_erra(format('select public.guardar_mudanca_do_job(%L, %L::jsonb, 300, %L::timestamptz)', v_x,
    jsonb_set(v_envx, '{opcoes}', (v_envx -> 'opcoes')
      || jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'numero', 3, 'itens', '[]'::jsonb))), v_verx),
    'Pedido aprovado com opções');
  perform public.guardar_mudanca_do_job(v_x, public._t_com_arquivo(v_envx, gen_random_uuid()), 300, v_verx);
  reset role;
  perform public._t_igual('opções: arquivo a mais no serviço do job guardado',
    (select concat_ws('|', count(*), max(situacao::text)) from public.job_mudancas where job_id = v_x), '1|aguardando');

  -- Job aprovado no formato antigo (T-196 T3): o "+ idioma" do serviço do job ficou em outra opção. A mudança continua
  -- como antes, com o pedido no arranjo em que foi gravado.
  v_x := public._t_job(v_n + 90, v_cli, v_com, 1);
  select orcamento_id into v_orcx from public.jobs where id = v_x;
  v_op2 := gen_random_uuid();  v_itb := gen_random_uuid();
  insert into public.orcamento_opcoes (id, orcamento_id, moeda, numero) values (v_op2, v_orcx, 'BRL', 2);
  insert into public.orcamento_itens (id, opcao_id, moeda, ordem, servico, idioma_origem, item_origem_de_id)
    values (v_itb, v_op2, 'BRL', 1, 'simples', 'es', (select i.id from public.orcamento_itens i
      join public.orcamento_opcoes o on o.id = i.opcao_id where o.orcamento_id = v_orcx));
  update public.orcamentos set com_opcoes = true where id = v_orcx;
  v_envx := public._t_envio(v_orcx) || '{"com_opcoes": true}'::jsonb;
  v_envx := jsonb_set(v_envx, '{opcoes,1,itens,0}', (v_envx #> '{opcoes,1,itens,0}')
    || jsonb_build_object('idioma_origem', 'es', 'item_origem_de_id', v_envx #> '{opcoes,0,itens,0,id}'));
  select atualizado_em into v_verx from public.orcamentos where id = v_orcx;
  perform public._t_como('comercial');
  perform public.guardar_mudanca_do_job(v_x, public._t_com_arquivo(v_envx, gen_random_uuid()), 300, v_verx);
  reset role;
  perform public._t_igual('formato antigo: a mudança é guardada e as opções continuam separadas',
    (select concat_ws('|', count(*), max(situacao::text)) from public.job_mudancas where job_id = v_x)
      || '|' || (select count(distinct i.opcao_id) from public.orcamento_itens i
                 join public.orcamento_opcoes o on o.id = i.opcao_id where o.orcamento_id = v_orcx), '1|aguardando|2');

  -- Cotação sem valor no que entra a mais (revisão 2 do PR A, item 2): serviço novo de um idioma cotado (origem que não
  -- é orçada na hora), sem o valor do fornecedor, recusa; com o valor, passa.
  insert into public.idiomas (codigo, nome, orca_interno) values ('zz', 'T162 Idioma cotado', false)
    on conflict (codigo) do update set orca_interno = false;
  v_x := public._t_job(v_n + 13, v_cli, v_com, 1);
  select orcamento_id into v_orcx from public.jobs where id = v_x;
  v_envx := public._t_envio(v_orcx);
  select atualizado_em into v_verx from public.orcamentos where id = v_orcx;
  perform public._t_como('comercial');
  foreach v_txt in array array['{"fornecedor_moeda": "BRL"}', 'sem cotação'] loop
    perform public._t_erra(format('select public.guardar_mudanca_do_job(%L, %L::jsonb, 400, %L::timestamptz)', v_x,
      jsonb_set(v_envx, '{opcoes,0,itens}', (v_envx #> '{opcoes,0,itens}') || jsonb_build_array(jsonb_build_object(
        'id', gen_random_uuid(), 'ordem', 1, 'servico', 'simples', 'idioma_origem', 'zz',
        'destinos', jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'ordem', 0, 'idioma_destino', 'pt')
          || case when v_txt = 'sem cotação' then '{}'::jsonb else jsonb_build_object('cotacao', v_txt::jsonb) end),
        'arquivos', jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'ordem', 0, 'nome', 'cotado.pdf'))))),
      v_verx), 'Informe a cotação do fornecedor para o que entra a mais no pedido.');
  end loop;
  v_res := public.guardar_mudanca_do_job(v_x,
    jsonb_set(v_envx, '{opcoes,0,itens}', (v_envx #> '{opcoes,0,itens}') || jsonb_build_array(jsonb_build_object(
      'id', gen_random_uuid(), 'ordem', 1, 'servico', 'simples', 'idioma_origem', 'zz',
      'destinos', jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'ordem', 0, 'idioma_destino', 'pt',
        'cotacao', jsonb_build_object('fornecedor_moeda', 'BRL', 'fornecedor_valor', '100.00'))),
      'arquivos', jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'ordem', 0, 'nome', 'cotado.pdf'))))),
    400, v_verx);
  reset role;
  perform public._t_igual('cotação com valor: guardada, o pedido segue com um serviço',
    concat_ws('|', (select valor_para::text from public.job_mudancas where id = (v_res ->> 'mudanca_id')::uuid),
      (select count(*)::text from public.orcamento_itens i join public.orcamento_opcoes o on o.id = i.opcao_id
       where o.orcamento_id = v_orcx)),
    '400.00|1');

  -- Estrutura com trabalho (job K, três arquivos): TRD viva do idioma 0 dividida (parte 1 só com a1, com palavras por
  -- arquivo; parte 2 com a2 e a3); REV viva do idioma 1 com a parcial de a3 (cobre todos).
  v_k := public._t_job(v_n + 14, v_cli, v_com, 3);
  v_kd0 := public._t_destino(v_k, 0);  v_kd1 := public._t_destino(v_k, 1);
  v_k1 := public._t_arquivo(v_k, 0);  v_k2 := public._t_arquivo(v_k, 1);  v_k3 := public._t_arquivo(v_k, 2);
  insert into public.job_parciais (job_id, item_id, arquivo_id, numero, pagina_de, pagina_ate)
    values (v_k, public._t_item(v_k), v_k3, 1, 1, 5) returning id into v_kpc;
  v_ktrd := public._t_etapa(v_k, v_kd0, 1, 'TRD');
  select id into v_kp1 from public.job_etapa_partes where etapa_id = v_ktrd;
  insert into public.job_etapa_partes (etapa_id, numero) values (v_ktrd, 2) returning id into v_kp2;
  insert into public.parte_arquivos (parte_id, arquivo_id) values (v_kp1, v_k1), (v_kp2, v_k2), (v_kp2, v_k3);
  insert into public.parte_arquivo_palavras (parte_id, arquivo_id, palavras) values (v_kp1, v_k1, 100);
  v_krev := public._t_etapa(v_k, v_kd1, 2, 'REV');
  update public.job_etapa_partes set parcial_id = v_kpc where etapa_id = v_krev;
  perform public._t_como('coordenacao');
  v_est := public.estrutura_do_job_para_mudanca(v_k);
  reset role;
  perform public._t_igual('estrutura de K: job',
    concat_ws('|', v_est ->> 'maior_cadeia', public._t_jb(v_est -> 'nota_em_vigor'),
      public._t_jb(v_est -> 'recebido_em_vigor'), jsonb_array_length(v_est -> 'itens')),
    '1|nao|nao|1');
  perform public._t_igual('estrutura de K: serviço',
    concat_ws('|', public._t_jb(v_est #> '{itens,0,tem_etapa_viva}'), v_est #>> '{itens,0,cadeia}',
      public._t_jb(v_est #> '{itens,0,dividido_por_arquivo}'), public._t_jb(v_est #> '{itens,0,comecado}'),
      public._t_jb(v_est #> '{itens,0,concluido}'), public._t_jb(v_est #> '{itens,0,tem_custo_pago}'),
      public._t_jb(v_est #> '{itens,0,tem_custo_registrado}'), public._t_jb(v_est #> '{itens,0,tem_tj_ativo}')),
    'sim|1|sim|sim|nao|nao|nao|nao');
  perform public._t_igual('estrutura de K: idiomas (viva, começado)',
    (select string_agg(concat_ws(' ', public._t_s(d ->> 'id' = case n when 1 then v_kd0::text else v_kd1::text end),
       public._t_jb(d -> 'tem_etapa_viva'), public._t_jb(d -> 'comecado'), public._t_jb(d -> 'concluido')), ',' order by n)
     from jsonb_array_elements(v_est #> '{itens,0,destinos}') with ordinality as t(d, n)),
    'sim sim sim nao,sim sim sim nao');
  perform public._t_igual('estrutura de K: arquivos (começado, único da parte, parcial em uso)',
    (select string_agg(concat_ws(' ', public._t_jb(a -> 'comecado'), public._t_jb(a -> 'unico_da_parte'),
       public._t_jb(a -> 'tem_parcial_viva'), public._t_jb(a -> 'tem_custo_registrado')), ',' order by n)
     from jsonb_array_elements(v_est #> '{itens,0,arquivos}') with ordinality as t(a, n)),
    'sim sim nao nao,sim nao nao nao,sim nao sim nao');
  perform public._t_igual('estrutura sem nomes nem valores',
    concat_ws('|', position('executor' in v_est::text), position('valor' in v_est::text), position('nome' in v_est::text)),
    '0|0|0');

  set constraints all immediate;
end $teste$;

-- 10. Parte B4: retirar_do_job ("Tirar do job"), descartar com retirada e guardar com as recusas novas ---------------------
-- Orçamento com serviços à vontade (idioma de origem EN) e o job da opção 1 (todos os serviços dela aprovados), com a
-- cópia mínima que o financeiro lê; o envio completo do pedido (as linhas como estão gravadas) e o envio sem algumas.
create function public._t_orc(p_cli uuid, p_consultor uuid, p_numero integer default null) returns uuid
language plpgsql as $$
declare v_orc uuid := gen_random_uuid();
begin
  insert into public.orcamentos (id, numero, numero_legado, cliente_id, moeda, consultor_id)
    values (v_orc, p_numero, case when p_numero is null then 'T162B4-' || v_orc end, p_cli, 'BRL', p_consultor);
  insert into public.orcamento_opcoes (orcamento_id, moeda, numero) values (v_orc, 'BRL', 1);
  return v_orc;
end $$;
create function public._t_serv(p_orc uuid, p_ordem integer, p_servico text, p_destinos text[], p_arquivos integer)
returns uuid language plpgsql as $$
declare v_it uuid := gen_random_uuid();
begin
  insert into public.orcamento_itens (id, opcao_id, moeda, ordem, servico, idioma_origem)
    select v_it, o.id, 'BRL', p_ordem, p_servico::public.servico, 'en'
    from public.orcamento_opcoes o where o.orcamento_id = p_orc and o.numero = 1;
  insert into public.orcamento_item_destinos (item_id, moeda, ordem, idioma_destino, preco_unitario)
    select v_it, 'BRL', t.n - 1, t.d, 0.1 from unnest(p_destinos) with ordinality as t(d, n);
  insert into public.orcamento_item_arquivos (item_id, ordem, nome)
    select v_it, n, 'doc-' || n || '.pdf' from generate_series(0, p_arquivos - 1) as n;
  -- Como o formulário grava: a quantidade de arquivos é a da lista.
  update public.orcamento_itens set quantidade_arquivos = nullif(p_arquivos, 0) where id = v_it;
  return v_it;
end $$;
create function public._t_job_de(p_numero integer, p_orc uuid, p_valor numeric default 300) returns uuid
language plpgsql as $$
declare v_job uuid := gen_random_uuid(); v_op uuid;
begin
  select id into v_op from public.orcamento_opcoes where orcamento_id = p_orc and numero = 1;
  insert into public.jobs (id, orcamento_id, opcao_id, numero, orcamento_aprovado) values (
    v_job, p_orc, v_op, p_numero,
    jsonb_build_object('moeda', 'BRL', 'valor', round(p_valor, 2)::text, 'opcao_id', v_op, 'opcao_numero', 1,
      'itens_aprovados', (select jsonb_agg(i.id order by i.ordem) from public.orcamento_itens i where i.opcao_id = v_op),
      'aprovado_em', now() - interval '2 days', 'valor_minimo_antes', null,
      'orcamento', jsonb_build_object('condicao_pagamento', 'd30', 'documento_fiscal', 'nf'),
      'cliente', jsonb_build_object('tipo', 'pj')));
  return v_job;
end $$;
create function public._t_dest(p_item uuid, p_ordem integer) returns uuid language sql as $$
  select id from public.orcamento_item_destinos where item_id = p_item and ordem = p_ordem
$$;
create function public._t_arq(p_item uuid, p_ordem integer) returns uuid language sql as $$
  select id from public.orcamento_item_arquivos where item_id = p_item and ordem = p_ordem
$$;
-- Etapa (cadeia 1) com uma parte, do serviço e idioma pedidos; devolve o id da etapa.
create function public._t_et(p_job uuid, p_item uuid, p_destino uuid, p_ordem integer, p_cod text,
  p_exec uuid default null) returns uuid language plpgsql as $$
declare v_e uuid := gen_random_uuid();
begin
  insert into public.job_etapas (id, job_id, item_id, destino_id, cadeia, ordem, etapa_cod)
    values (v_e, p_job, p_item, p_destino, 1, p_ordem, p_cod);
  insert into public.job_etapa_partes (etapa_id, numero, executor_id) values (v_e, 1, p_exec);
  return v_e;
end $$;
create function public._t_parte(p_etapa uuid) returns uuid language sql as $$
  select id from public.job_etapa_partes where etapa_id = p_etapa order by numero limit 1
$$;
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
        'eventos', (select coalesce(jsonb_agg(to_jsonb(ev) - array['item_id', 'criado_em', 'atualizado_em']
                                              order by ev.ordem), '[]')
                    from public.orcamento_item_eventos ev where ev.item_id = i.id)) order by i.ordem), '[]')
      from public.orcamento_itens i where i.opcao_id = op.id)) order by op.numero)
    from public.orcamento_opcoes op where op.orcamento_id = o.id))
  from public.orcamentos o where o.id = p_orc
$$;
-- O pedido sem os serviços, idiomas e arquivos de p_ids. No serviço que perde arquivo, a quantidade de arquivos passa a
-- ser a dos que ficam (a conta do formulário; revisão B4, item 1).
create function public._t_pedido_sem(p_orc uuid, p_ids uuid[]) returns jsonb language sql as $$
  select jsonb_set(e.v, '{opcoes}', (
    select coalesce(jsonb_agg(op.v || jsonb_build_object('itens', (
      select coalesce(jsonb_agg(it.v || jsonb_build_object(
        'destinos', (select coalesce(jsonb_agg(d.v order by d.n), '[]')
                     from jsonb_array_elements(it.v -> 'destinos') with ordinality as d(v, n)
                     where not ((d.v ->> 'id')::uuid = any (p_ids))),
        'arquivos', fa.v)
        || case when jsonb_array_length(fa.v) between 1 and jsonb_array_length(it.v -> 'arquivos') - 1
                then jsonb_build_object('quantidade_arquivos', jsonb_array_length(fa.v)) else '{}'::jsonb end
        order by it.n), '[]')
      from jsonb_array_elements(op.v -> 'itens') with ordinality as it(v, n)
      cross join lateral (select coalesce(jsonb_agg(a.v order by a.n), '[]') as v
                          from jsonb_array_elements(it.v -> 'arquivos') with ordinality as a(v, n)
                          where not ((a.v ->> 'id')::uuid = any (p_ids))) fa
      where not ((it.v ->> 'id')::uuid = any (p_ids)))) order by op.n), '[]')
    from jsonb_array_elements(e.v -> 'opcoes') with ordinality as op(v, n)))
  from (select public._t_pedido(p_orc) as v) e
$$;
create function public._t_ver(p_orc uuid) returns timestamptz language sql as $$
  select atualizado_em from public.orcamentos where id = p_orc
$$;
create function public._t_alvo(p_alvo text, p_id uuid) returns jsonb language sql immutable as $$
  select jsonb_build_array(jsonb_build_object('alvo', p_alvo, 'id', p_id))
$$;
create function public._t_tira(p_job uuid, p_alvos jsonb, p_pedido jsonb, p_valor numeric, p_motivo text,
  p_versao timestamptz) returns text language sql immutable as $$
  select format('select public.retirar_do_job(%L, %L::jsonb, %L::jsonb, %s, %L, %L::timestamptz)',
    p_job, p_alvos, p_pedido, p_valor, p_motivo, p_versao)
$$;
-- Job padrão da B4: S1 (simples EN>ES, FR; 2 arquivos) e S2 (simples EN>PT; 1 arquivo), com TRD do ES (ordem 1), TRD
-- do FR (2) e TRD de S2 (3). Valor R$ 300,00.
create function public._t_job_b4(p_numero integer, p_cli uuid, p_consultor uuid) returns uuid language plpgsql as $$
declare v_orc uuid; v_s1 uuid; v_s2 uuid; v_job uuid;
begin
  v_orc := public._t_orc(p_cli, p_consultor);
  v_s1 := public._t_serv(v_orc, 0, 'simples', array['es', 'fr'], 2);
  v_s2 := public._t_serv(v_orc, 1, 'simples', array['pt'], 1);
  v_job := public._t_job_de(p_numero, v_orc);
  perform public._t_et(v_job, v_s1, public._t_dest(v_s1, 0), 1, 'TRD');
  perform public._t_et(v_job, v_s1, public._t_dest(v_s1, 1), 2, 'TRD');
  perform public._t_et(v_job, v_s2, public._t_dest(v_s2, 0), 3, 'TRD');
  return v_job;
end $$;
create function public._t_s1(p_job uuid) returns uuid language sql as $$
  select i.id from public.jobs j join public.orcamento_opcoes o on o.orcamento_id = j.orcamento_id
  join public.orcamento_itens i on i.opcao_id = o.id where j.id = p_job and i.ordem = 0
$$;
create function public._t_orc_do(p_job uuid) returns uuid language sql as $$
  select orcamento_id from public.jobs where id = p_job
$$;
create function public._t_trd(p_job uuid, p_ordem integer) returns uuid language sql as $$
  select id from public.job_etapas where job_id = p_job and ordem = p_ordem
$$;
grant execute on function public._t_alvo(text, uuid), public._t_tira(uuid, jsonb, jsonb, numeric, text, timestamptz)
  to public;

do $b4$
declare
  v_coord uuid;  v_com uuid;  v_exec uuid;  v_fin uuid;  v_ext uuid;
  v_cli uuid := gen_random_uuid();  v_cli2 uuid := gen_random_uuid();
  v_n integer := 998400;
  v_orc uuid;  v_job uuid;  v_s1 uuid;  v_s2 uuid;  v_s3 uuid;  v_s1b uuid;
  v_d0 uuid;  v_d1 uuid;  v_a0 uuid;  v_a1 uuid;  v_a2 uuid;
  v_e1 uuid;  v_e2 uuid;  v_e3 uuid;  v_e4 uuid;  v_e5 uuid;
  v_p uuid;  v_p2 uuid;  v_ped jsonb;  v_ped2 jsonb;  v_ped3 jsonb;  v_ver timestamptz;  v_res jsonb;  v_m uuid;
  v_txt text;  v_copia jsonb;  v_pag uuid;  v_nota uuid;  v_tj uuid;  v_pc uuid;  v_rec uuid;  v_orig uuid;
  v_orc2 uuid;  v_op2 uuid;  v_novo uuid;  v_mver timestamptz;  v_grupo uuid := gen_random_uuid();
begin
  -- A seção anterior termina conferindo as restrições na hora: aqui a etapa e a parte entram em comandos separados.
  set constraints all deferred;
  select id into v_coord from public.pessoas where id_legado = 'rls:coordenacao';
  select id into v_com from public.pessoas where id_legado = 'rls:comercial';
  select id into v_exec from public.pessoas where id_legado = 'rls:executor';
  select id into v_fin from public.pessoas where id_legado = 'rls:financeiro';
  insert into public.pessoas (nome, tipo, funcao) values ('T162 B4 Fornecedor', 'EXT', 'Tradutor externo')
    returning id into v_ext;
  insert into public.clientes (id, nome, tipo) values (v_cli, 'T162 B4 Cliente', 'pj'), (v_cli2, 'T162 B4 Outro', 'pj');

  -- 10.0 Quem executa: authenticated chama retirar_do_job; anon não; as internas, ninguém de fora.
  perform public._t_igual('B4: authenticated executa; anon não; internas de ninguém',
    concat_ws(' ',
      public._t_s(has_function_privilege('authenticated',
        'public.retirar_do_job(uuid, jsonb, jsonb, numeric, text, timestamptz, timestamptz, jsonb)', 'execute')),
      public._t_s(has_function_privilege('anon',
        'public.retirar_do_job(uuid, jsonb, jsonb, numeric, text, timestamptz, timestamptz, jsonb)', 'execute')),
      public._t_s(has_function_privilege('authenticated', 'public.job_aplicar_mudanca(uuid, uuid[], integer)', 'execute')),
      public._t_s(has_function_privilege('service_role', 'public.job_aplicar_mudanca(uuid, uuid[], integer)', 'execute')),
      public._t_s(has_function_privilege('authenticated', 'public.retirada_itens_junto(uuid, uuid[], uuid[])', 'execute')),
      public._t_s(has_function_privilege('authenticated',
        'public.retirada_descricao(public.alvo_retirada, uuid)', 'execute'))),
    'sim nao nao nao nao nao');

  -- 10.1 Job L: S1 (EN>ES, FR; 3 arquivos) e S2 (EN>PT; 1 arquivo). TRD e REV do ES, TRD do FR; TRD de S2 com o
  -- executor interno e REV de S2 com o fornecedor externo. Valor R$ 300,00.
  v_orc := public._t_orc(v_cli, v_com);
  v_s1 := public._t_serv(v_orc, 0, 'simples', array['es', 'fr'], 3);
  v_s2 := public._t_serv(v_orc, 1, 'simples', array['pt'], 1);
  v_job := public._t_job_de(v_n + 1, v_orc, 300);
  v_d0 := public._t_dest(v_s1, 0);  v_d1 := public._t_dest(v_s1, 1);
  v_a0 := public._t_arq(v_s1, 0);  v_a1 := public._t_arq(v_s1, 1);  v_a2 := public._t_arq(v_s1, 2);
  v_e1 := public._t_et(v_job, v_s1, v_d0, 1, 'TRD');
  v_e2 := public._t_et(v_job, v_s1, v_d0, 2, 'REV');
  v_e3 := public._t_et(v_job, v_s1, v_d1, 3, 'TRD');
  v_e4 := public._t_et(v_job, v_s2, public._t_dest(v_s2, 0), 4, 'TRD', v_exec);
  v_e5 := public._t_et(v_job, v_s2, public._t_dest(v_s2, 0), 5, 'REV', v_ext);

  -- Financeiro, executor e login desativado: 42501 antes de qualquer leitura.
  v_ped := public._t_pedido_sem(v_orc, array[v_a2]);
  v_ver := public._t_ver(v_orc);
  foreach v_txt in array array['financeiro', 'executor', 'inativo'] loop
    if v_txt = 'financeiro' and v_fin is null then
      continue;
    end if;
    perform public._t_como(v_txt);
    perform public._t_erra(public._t_tira(v_job, public._t_alvo('arquivo', v_a2), v_ped, 280, null, v_ver), '[42501]');
    reset role;
  end loop;

  -- Recusas que não gravam nada.
  v_ped2 := public._t_pedido_sem(v_orc, array[v_a1, v_a2]);
  v_ped3 := public._t_pedido(v_orc);
  perform public._t_como('comercial');
  perform public._t_erra(public._t_tira(gen_random_uuid(), public._t_alvo('arquivo', v_a2), v_ped, 280, null, v_ver),
    'Job não encontrado.');
  perform public._t_erra(public._t_tira(v_job, '[]', v_ped, 280, null, v_ver), 'Escolha o que tirar do job.');
  perform public._t_erra(public._t_tira(v_job, '[{"alvo": "outro", "id": "x"}]', v_ped, 280, null, v_ver),
    'Dados inválidos (o que sai).');
  perform public._t_erra(public._t_tira(v_job, '[{"id": "00000000-0000-0000-0000-000000000000"}]', v_ped, 280, null, v_ver),
    'Dados inválidos (o que sai).');
  perform public._t_erra(public._t_tira(v_job, public._t_alvo('arquivo', gen_random_uuid()), v_ped, 280, null, v_ver),
    'Este arquivo já saiu do pedido.');
  perform public._t_erra(public._t_tira(v_job, public._t_alvo('destino', gen_random_uuid()), v_ped, 280, null, v_ver),
    'Este idioma já saiu do pedido.');
  perform public._t_erra(public._t_tira(v_job, public._t_alvo('arquivo', v_a2), v_ped, 280, null,
    now() - interval '1 day'), 'O pedido mudou depois que você abriu');
  perform public._t_erra(public._t_tira(v_job, public._t_alvo('arquivo', v_a2), v_ped, 280.001, null, v_ver), 'valor novo');
  perform public._t_erra(public._t_tira(v_job, public._t_alvo('arquivo', v_a2), v_ped, -1, null, v_ver), 'valor novo');
  -- O pedido enviado tira exatamente o que sai (nem a mais, nem a menos) e nada mais muda junto.
  perform public._t_erra(public._t_tira(v_job, public._t_alvo('arquivo', v_a2), v_ped2, 280, null, v_ver),
    'não confere com o que sai do job');
  perform public._t_erra(public._t_tira(v_job, public._t_alvo('arquivo', v_a2), v_ped3, 280, null, v_ver),
    'não confere com o que sai do job');
  perform public._t_erra(public._t_tira(v_job, public._t_alvo('arquivo', v_a2),
    jsonb_set(v_ped, '{opcoes,0,itens,0,destinos,0,preco_unitario}', '0.99'), 280, null, v_ver), 'A retirada só tira');
  perform public._t_erra(public._t_tira(v_job, public._t_alvo('arquivo', v_a2),
    jsonb_set(v_ped, '{id}', to_jsonb(gen_random_uuid())), 280, null, v_ver), 'o pedido não é deste job');
  reset role;
  perform public._t_igual('recusas não gravam',
    concat_ws('|', (select count(*) from public.orcamento_item_arquivos where item_id = v_s1),
      (select count(*) from public.job_mudancas where job_id = v_job),
      (select count(*) from public.job_etapas where job_id = v_job and removida_em is not null),
      public._t_s(public._t_ver(v_orc) = v_ver)),
    '3|0|0|sim');

  -- Arquivo livre, pelo comercial: sai na hora, nenhuma etapa sai; o valor espera o cliente (M8).
  perform public._t_como('comercial');
  v_res := public.retirar_do_job(v_job, public._t_alvo('arquivo', v_a2), v_ped, 280, null, v_ver);
  -- Clique repetido: o arquivo já saiu (antes do aviso de versão).
  perform public._t_erra(public._t_tira(v_job, public._t_alvo('arquivo', v_a2), v_ped, 280, null, v_ver),
    'Este arquivo já saiu do pedido.');
  reset role;
  v_m := (v_res ->> 'mudanca_id')::uuid;
  perform public._t_igual('tirar arquivo livre: aguardando, sem etapa removida, valor do job igual',
    concat_ws('|', v_res ->> 'situacao', v_res ->> 'valor_para', jsonb_array_length(v_res -> 'etapas_removidas'),
      (select concat_ws('|', situacao, valor_de, valor_para, public._t_s(proposta is null)) from public.job_mudancas
       where id = v_m),
      (select count(*) from public.orcamento_item_arquivos where item_id = v_s1),
      (select orcamento_aprovado ->> 'valor' from public.jobs where id = v_job),
      (select count(*) from public.job_etapas where job_id = v_job and removida_em is not null)),
    'aguardando|280.00|0|aguardando|300.00|280.00|sim|2|300.00|0');
  perform public._t_igual('histórico do arquivo tirado',
    (select concat_ws('|', alvo, classe, coalesce(motivo, '-'), descricao, cardinality(etapas_removidas),
       public._t_s(feita_por = v_com))
     from public.job_retiradas where mudanca_id = v_m and alvo_id = v_a2),
    'arquivo|livre|-|Doc. 03 · doc-2.pdf · Serviço 1 · Tradução simples EN>ES, FR|0|sim');
  perform public._t_igual('a auditoria guardou o arquivo apagado',
    (select count(*)::text from public.auditoria
     where tabela = 'orcamento_item_arquivos' and acao = 'delete' and registro_id = v_a2::text), '1');

  -- Idioma livre, pelo comercial: as etapas do FR saem da fila (ficam, sem o idioma); a mesma mudança, valor novo.
  v_ped := public._t_pedido_sem(v_orc, array[v_d1]);
  v_ver := public._t_ver(v_orc);
  perform public._t_como('comercial');
  v_res := public.retirar_do_job(v_job, public._t_alvo('destino', v_d1), v_ped, 260, null, v_ver);
  reset role;
  perform public._t_igual('tirar idioma: a etapa do FR removida, sem o idioma; a mesma mudança',
    concat_ws('|', public._t_s((v_res ->> 'mudanca_id')::uuid = v_m), v_res ->> 'valor_para',
      public._t_s((v_res -> 'etapas_removidas') = jsonb_build_array(v_e3)),
      (select concat_ws(' ', public._t_s(removida_em is not null), public._t_s(destino_id is null),
         public._t_s(item_id = v_s1)) from public.job_etapas where id = v_e3),
      (select count(*) from public.job_etapas where job_id = v_job and removida_em is null)),
    'sim|260.00|sim|sim sim sim|4');
  perform public._t_igual('histórico do idioma tirado',
    (select concat_ws('|', descricao, public._t_s(etapas_removidas = array[v_e3]))
     from public.job_retiradas where alvo_id = v_d1),
    'Idioma FR · Serviço 1 · Tradução simples EN>ES, FR|sim');

  -- Antes de tirar S2: a parte do fornecedor externo entra no custo e o executor interno tem o job na fila.
  perform public._t_como('coordenacao');
  perform public._t_igual('antes: uma parte externa viva', (select count(*)::text from public.partes_externas_dos_jobs(array[v_job])), '1');
  reset role;
  perform public._t_como('executor');
  perform public._t_igual('antes: o job na fila do executor',
    public._t_s(position(v_job::text in public.fila_do_executor()::text) > 0), 'sim');
  reset role;

  -- Serviço inteiro, pela coordenação, com o valor igual ao do job: a mudança aguardando fica aprovada e a cópia nova
  -- vale (M8, M15), com as chaves da aprovação original.
  select orcamento_aprovado into v_copia from public.jobs where id = v_job;
  v_ped := public._t_pedido_sem(v_orc, array[v_s2]);
  v_ver := public._t_ver(v_orc);
  perform public._t_como('coordenacao');
  v_res := public.retirar_do_job(v_job, public._t_alvo('item', v_s2), v_ped, 300, null, v_ver);
  reset role;
  perform public._t_igual('serviço com o valor igual: aprovada; a cópia nova vale',
    concat_ws('|', v_res ->> 'situacao', jsonb_array_length(v_res -> 'etapas_removidas'),
      (select concat_ws('|', situacao, valor_para, public._t_s(copia_anterior = v_copia), public._t_s(aprovada_por = v_coord))
       from public.job_mudancas where id = v_m),
      (select concat_ws('|', orcamento_aprovado ->> 'valor', public._t_s(orcamento_aprovado ->> 'mudanca_id' = v_m::text),
         jsonb_array_length(orcamento_aprovado -> 'itens_aprovados'),
         public._t_s(orcamento_aprovado -> 'aprovado_em' = v_copia -> 'aprovado_em'),
         public._t_s(orcamento_aprovado -> 'valor_minimo_antes' = v_copia -> 'valor_minimo_antes'),
         public._t_s(orcamento_aprovado -> 'opcao_id' = v_copia -> 'opcao_id'))
       from public.jobs where id = v_job)),
    'aprovada|2|aprovada|300.00|sim|sim|300.00|sim|1|sim|sim|sim');
  perform public._t_igual('serviço tirado: as etapas ficam, sem o item nem o idioma; as partes continuam',
    (select string_agg(concat_ws(' ', public._t_s(e.removida_em is not null), public._t_s(e.item_id is null),
       public._t_s(e.destino_id is null), (select count(*) from public.job_etapa_partes p where p.etapa_id = e.id)), ','
       order by e.ordem) from public.job_etapas e where e.id in (v_e4, v_e5)),
    'sim sim sim 1,sim sim sim 1');
  perform public._t_igual('avisos: o executor da parte aberta e o comercial; não quem tirou; sem valor',
    concat_ws('|',
      (select count(*) from public.avisos where job_id = v_job and tipo = 'servico_retirado' and pessoa_id = v_exec),
      (select count(*) from public.avisos where job_id = v_job and tipo = 'servico_retirado' and pessoa_id = v_coord),
      (select count(*) from public.avisos where job_id = v_job and tipo = 'servico_retirado' and pessoa_id = v_com),
      (select count(*) from public.avisos where job_id = v_job and tipo = 'servico_retirado' and valor is not null),
      (select string_agg(distinct texto, ',') from public.avisos where job_id = v_job and tipo = 'servico_retirado')),
    '1|2|1|0|Serviço retirado do job.');
  perform public._t_como('executor');
  perform public._t_igual('depois: o job sai da fila do executor',
    public._t_s(position(v_job::text in public.fila_do_executor()::text) > 0), 'nao');
  perform public._t_erra(format('select public.job_do_executor(%L)', v_job), '[42501]');
  reset role;
  perform public._t_como('coordenacao');
  perform public._t_igual('depois: a parte externa removida sai do custo',
    (select count(*)::text from public.partes_externas_dos_jobs(array[v_job])), '0');
  reset role;

  -- Último serviço: tirar S1, o último idioma dele ou todos os arquivos dele de uma vez: "cancele o job".
  v_ver := public._t_ver(v_orc);
  v_ped := public._t_pedido_sem(v_orc, array[v_s1]);
  v_ped2 := public._t_pedido_sem(v_orc, array[v_a0, v_a1]);
  perform public._t_como('coordenacao');
  perform public._t_erra(public._t_tira(v_job, public._t_alvo('item', v_s1), v_ped, 0, null, v_ver),
    'Para tirar tudo, cancele o job.');
  perform public._t_erra(public._t_tira(v_job, public._t_alvo('destino', v_d0), v_ped, 0, null, v_ver),
    'Para tirar tudo, cancele o job.');
  perform public._t_erra(public._t_tira(v_job, jsonb_build_array(jsonb_build_object('alvo', 'arquivo', 'id', v_a0),
    jsonb_build_object('alvo', 'arquivo', 'id', v_a1)), v_ped2, 0, null, v_ver), 'Para tirar tudo, cancele o job.');
  perform public._t_erra(public._t_tira(v_job, public._t_alvo('item', v_s2), v_ped, 0, null, v_ver),
    'Este serviço já saiu do pedido.');
  reset role;

  -- 10.2 Fatos que bloqueiam (M12): concluído, custo pago (o estornado não conta), custo registrado, TJ (o removido não
  -- conta), único da parte e parcial em uso. Cada caso num job padrão (S1 com 2 arquivos; S2).
  -- Concluído.
  v_job := public._t_job_b4(v_n + 2, v_cli, v_com);
  v_orc := public._t_orc_do(v_job);  v_s1 := public._t_s1(v_job);
  update public.job_etapa_partes set iniciada_em = now(), concluida_em = now()
  where id = public._t_parte(public._t_trd(v_job, 1));
  v_ver := public._t_ver(v_orc);
  perform public._t_como('coordenacao');
  perform public._t_erra(public._t_tira(v_job, public._t_alvo('item', v_s1), public._t_pedido_sem(v_orc, array[v_s1]),
    100, 'motivo', v_ver), 'Este trabalho já foi concluído: por enquanto, não sai pelo sistema.');
  perform public._t_erra(public._t_tira(v_job, public._t_alvo('arquivo', public._t_arq(v_s1, 0)),
    public._t_pedido_sem(v_orc, array[public._t_arq(v_s1, 0)]), 250, 'motivo', v_ver), 'já foi concluído');
  reset role;

  -- Custo pago; depois de estornado o pagamento, sai (o custo e o pagamento ficam como estão).
  v_job := public._t_job_b4(v_n + 3, v_cli, v_com);
  v_orc := public._t_orc_do(v_job);  v_s1 := public._t_s1(v_job);
  v_p := public._t_parte(public._t_trd(v_job, 1));
  update public.job_etapa_partes set executor_id = v_ext where id = v_p;
  insert into public.pagamentos_fornecedores (fornecedor_id, valor, moeda, data) values (v_ext, 60, 'BRL', current_date)
    returning id into v_pag;
  insert into public.custos (job_id, parte_id, fornecedor_id, valor_calculado, valor_final, moeda, pagamento_id)
    values (v_job, v_p, v_ext, 60, 60, 'BRL', v_pag);
  v_ver := public._t_ver(v_orc);
  v_ped := public._t_pedido_sem(v_orc, array[public._t_arq(v_s1, 0)]);
  perform public._t_como('coordenacao');
  perform public._t_erra(public._t_tira(v_job, public._t_alvo('arquivo', public._t_arq(v_s1, 0)), v_ped, 250, 'motivo', v_ver),
    'Este trabalho já foi pago ao fornecedor: não sai pelo sistema.');
  reset role;
  update public.pagamentos_fornecedores set estornado_em = now(), estornado_por = v_coord, motivo_estorno = 'teste'
  where id = v_pag;
  perform public._t_como('comercial');
  v_res := public.retirar_do_job(v_job, public._t_alvo('arquivo', public._t_arq(v_s1, 0)), v_ped, 250, null, v_ver);
  reset role;
  perform public._t_igual('pagamento estornado não segura; custo e pagamento intactos',
    concat_ws('|', v_res ->> 'situacao',
      (select concat_ws(' ', valor_final, public._t_s(pagamento_id = v_pag)) from public.custos where parte_id = v_p),
      (select concat_ws(' ', valor, public._t_s(estornado_em is not null)) from public.pagamentos_fornecedores
       where id = v_pag)),
    'aguardando|60.00 sim|60.00 sim');

  -- Custo registrado do idioma (o custo do destino segura a linha: on delete restrict).
  v_job := public._t_job_b4(v_n + 4, v_cli, v_com);
  v_orc := public._t_orc_do(v_job);  v_s1 := public._t_s1(v_job);
  update public.orcamento_item_destinos set fornecedor_id = v_ext, fornecedor_moeda = 'BRL', fornecedor_valor = 50
  where id = public._t_dest(v_s1, 1);
  insert into public.custos (job_id, destino_id, fornecedor_id, valor_calculado, valor_final, moeda)
    values (v_job, public._t_dest(v_s1, 1), v_ext, 50, 50, 'BRL');
  v_ver := public._t_ver(v_orc);
  perform public._t_como('coordenacao');
  perform public._t_erra(public._t_tira(v_job, public._t_alvo('destino', public._t_dest(v_s1, 1)),
    public._t_pedido_sem(v_orc, array[public._t_dest(v_s1, 1)]), 250, 'motivo', v_ver),
    'Este serviço já tem custo registrado: não sai pelo sistema.');
  reset role;

  -- TJ ativo no serviço (a posição do TJ é a do arquivo); removido, não segura.
  v_job := public._t_job_b4(v_n + 5, v_cli, v_com);
  v_orc := public._t_orc_do(v_job);  v_s1 := public._t_s1(v_job);
  insert into public.tjs (orcamento_id, item_id, destino_id, ordem, numero)
    values (v_orc, v_s1, public._t_dest(v_s1, 0), 1, 1) returning id into v_tj;
  v_ver := public._t_ver(v_orc);
  v_ped := public._t_pedido_sem(v_orc, array[public._t_arq(v_s1, 1)]);
  perform public._t_como('coordenacao');
  perform public._t_erra(public._t_tira(v_job, public._t_alvo('arquivo', public._t_arq(v_s1, 1)), v_ped, 250, 'motivo', v_ver),
    'Este serviço já tem TJ preenchido: não sai pelo sistema.');
  reset role;
  update public.tjs set removido_em = now(), removido_por = v_coord where id = v_tj;
  perform public._t_como('comercial');
  v_res := public.retirar_do_job(v_job, public._t_alvo('arquivo', public._t_arq(v_s1, 1)), v_ped, 250, null, v_ver);
  reset role;
  perform public._t_igual('TJ removido não segura', v_res ->> 'situacao', 'aguardando');

  -- Único arquivo de uma parte dividida por arquivo; e arquivo com entrega parcial numa etapa viva.
  v_job := public._t_job_b4(v_n + 6, v_cli, v_com);
  v_orc := public._t_orc_do(v_job);  v_s1 := public._t_s1(v_job);
  v_p := public._t_parte(public._t_trd(v_job, 1));
  insert into public.job_etapa_partes (etapa_id, numero) values (public._t_trd(v_job, 1), 2) returning id into v_p2;
  insert into public.parte_arquivos (parte_id, arquivo_id) values (v_p, public._t_arq(v_s1, 0)), (v_p2, public._t_arq(v_s1, 1));
  insert into public.job_parciais (job_id, item_id, arquivo_id, numero, pagina_de, pagina_ate)
    values (v_job, v_s1, public._t_arq(v_s1, 1), 1, 1, 3) returning id into v_pc;
  update public.job_etapa_partes set parcial_id = v_pc where id = public._t_parte(public._t_trd(v_job, 2));
  v_ver := public._t_ver(v_orc);
  perform public._t_como('coordenacao');
  perform public._t_erra(public._t_tira(v_job, public._t_alvo('arquivo', public._t_arq(v_s1, 0)),
    public._t_pedido_sem(v_orc, array[public._t_arq(v_s1, 0)]), 250, 'motivo', v_ver),
    'Este arquivo é o único de uma parte da divisão por arquivo: mude a divisão antes de tirá-lo.');
  reset role;
  delete from public.parte_arquivos where parte_id = v_p2;
  perform public._t_como('coordenacao');
  perform public._t_erra(public._t_tira(v_job, public._t_alvo('arquivo', public._t_arq(v_s1, 1)),
    public._t_pedido_sem(v_orc, array[public._t_arq(v_s1, 1)]), 250, 'motivo', v_ver),
    'Este arquivo tem entrega parcial numa etapa em andamento: não pode sair do pedido.');
  reset role;

  -- 10.3 Começado (M5): o comercial é recusado; a coordenação precisa do motivo; com motivo, sai (classe comecada).
  -- A parte dividida com dois arquivos perde um: a ligação dele fica nula, as palavras por arquivo ficam guardadas.
  v_job := public._t_job_b4(v_n + 7, v_cli, v_com);
  v_orc := public._t_orc_do(v_job);  v_s1 := public._t_s1(v_job);
  v_a0 := public._t_arq(v_s1, 0);  v_a1 := public._t_arq(v_s1, 1);
  v_p := public._t_parte(public._t_trd(v_job, 1));
  insert into public.parte_arquivos (parte_id, arquivo_id) values (v_p, v_a0), (v_p, v_a1);
  insert into public.parte_arquivo_palavras (parte_id, arquivo_id, palavras) values (v_p, v_a1, 120);
  v_ver := public._t_ver(v_orc);
  v_ped := public._t_pedido_sem(v_orc, array[v_a1]);
  perform public._t_como('comercial');
  perform public._t_erra(public._t_tira(v_job, public._t_alvo('arquivo', v_a1), v_ped, 250, 'motivo', v_ver),
    'Este trabalho já foi começado: peça à coordenação.');
  reset role;
  perform public._t_como('coordenacao');
  perform public._t_erra(public._t_tira(v_job, public._t_alvo('arquivo', v_a1), v_ped, 250, '   ', v_ver),
    'Informe o motivo: este trabalho já foi começado.');
  v_res := public.retirar_do_job(v_job, public._t_alvo('arquivo', v_a1), v_ped, 250, '  cliente desistiu  ', v_ver);
  reset role;
  perform public._t_igual('começado, pela coordenação, com motivo; a parte segue com o outro arquivo',
    concat_ws('|', v_res ->> 'situacao',
      (select concat_ws(' ', classe, motivo) from public.job_retiradas where alvo_id = v_a1),
      (select concat_ws(' ', count(*) filter (where arquivo_id = v_a0), count(*) filter (where arquivo_id is null))
       from public.parte_arquivos where parte_id = v_p),
      (select concat_ws(' ', count(*), max(palavras)) from public.parte_arquivo_palavras
       where parte_id = v_p and arquivo_id is null)),
    'aguardando|comecada cliente desistiu|1 1|1 120');

  -- Correção e rodada seguinte não contam como trabalho do arquivo: o comercial tira.
  v_job := public._t_job_b4(v_n + 8, v_cli, v_com);
  v_orc := public._t_orc_do(v_job);  v_s1 := public._t_s1(v_job);
  insert into public.job_etapas (job_id, item_id, destino_id, cadeia, ordem, etapa_cod, origem, correcao_de_id)
    values (v_job, v_s1, public._t_dest(v_s1, 0), 1, 4, 'TRD', 'correcao', public._t_trd(v_job, 1))
    returning id into v_e1;
  insert into public.job_etapa_partes (etapa_id, numero, iniciada_em) values (v_e1, 1, now());
  v_ver := public._t_ver(v_orc);
  perform public._t_como('comercial');
  v_res := public.retirar_do_job(v_job, public._t_alvo('arquivo', public._t_arq(v_s1, 0)),
    public._t_pedido_sem(v_orc, array[public._t_arq(v_s1, 0)]), 250, null, v_ver);
  reset role;
  perform public._t_igual('correção iniciada não conta como começado',
    (select classe::text from public.job_retiradas where mudanca_id = (v_res ->> 'mudanca_id')::uuid), 'livre');

  -- 10.4 Versão dupla: tirar uma etapa leva a outra junto (as etapas das duas saem).
  v_orc := public._t_orc(v_cli, v_com);
  v_s1 := public._t_serv(v_orc, 0, 'simples', array['pt'], 1);
  v_s2 := public._t_serv(v_orc, 1, 'simples', array['pt'], 0);
  v_s3 := public._t_serv(v_orc, 2, 'simples', array['es'], 1);
  update public.orcamento_itens set dupla_grupo = v_grupo, dupla_etapa = 1 where id = v_s1;
  update public.orcamento_itens set dupla_grupo = v_grupo, dupla_etapa = 2, mesmo_arquivo_anterior = true where id = v_s2;
  v_job := public._t_job_de(v_n + 9, v_orc);
  perform public._t_et(v_job, v_s1, public._t_dest(v_s1, 0), 1, 'TRD');
  perform public._t_et(v_job, v_s2, public._t_dest(v_s2, 0), 2, 'TRD');
  perform public._t_et(v_job, v_s3, public._t_dest(v_s3, 0), 3, 'TRD');
  v_ver := public._t_ver(v_orc);
  perform public._t_como('comercial');
  v_res := public.retirar_do_job(v_job, public._t_alvo('item', v_s1), public._t_pedido_sem(v_orc, array[v_s1, v_s2]),
    150, null, v_ver);
  -- Mandar só a etapa 1 fora do pedido não confere (a 2 sai junto).
  reset role;
  perform public._t_igual('versão dupla: as duas saem, com as etapas delas',
    concat_ws('|', jsonb_array_length(v_res -> 'etapas_removidas'),
      (select count(*) from public.orcamento_itens i join public.orcamento_opcoes o on o.id = i.opcao_id
       where o.orcamento_id = v_orc),
      (select count(*) from public.job_retiradas where job_id = v_job),
      (select cardinality(etapas_removidas) from public.job_retiradas where job_id = v_job)),
    '2|1|1|2');

  -- "+ idioma" de origem: o idioma tirado do principal sai também do "+ idioma".
  v_orc := public._t_orc(v_cli, v_com);
  v_s1 := public._t_serv(v_orc, 0, 'simples', array['es', 'fr'], 1);
  v_s1b := public._t_serv(v_orc, 1, 'simples', array['es', 'fr'], 0);
  update public.orcamento_itens set item_origem_de_id = v_s1, idioma_origem = 'de' where id = v_s1b;
  v_job := public._t_job_de(v_n + 10, v_orc);
  perform public._t_et(v_job, v_s1, public._t_dest(v_s1, 0), 1, 'TRD');
  perform public._t_et(v_job, v_s1, public._t_dest(v_s1, 1), 2, 'TRD');
  perform public._t_et(v_job, v_s1b, public._t_dest(v_s1b, 0), 3, 'TRD');
  perform public._t_et(v_job, v_s1b, public._t_dest(v_s1b, 1), 4, 'TRD');
  v_ver := public._t_ver(v_orc);
  perform public._t_como('comercial');
  perform public._t_erra(public._t_tira(v_job, public._t_alvo('destino', public._t_dest(v_s1, 0)),
    public._t_pedido_sem(v_orc, array[public._t_dest(v_s1, 0)]), 200, null, v_ver), 'não confere com o que sai do job');
  v_res := public.retirar_do_job(v_job, public._t_alvo('destino', public._t_dest(v_s1, 0)),
    public._t_pedido_sem(v_orc, array[public._t_dest(v_s1, 0), public._t_dest(v_s1b, 0)]), 200, null, v_ver);
  reset role;
  perform public._t_igual('+ idioma: o ES sai dos dois; o FR fica nos dois',
    concat_ws('|', jsonb_array_length(v_res -> 'etapas_removidas'),
      (select string_agg(d.idioma_destino, ',' order by i.ordem, d.ordem) from public.orcamento_item_destinos d
       join public.orcamento_itens i on i.id = d.item_id where d.item_id in (v_s1, v_s1b)),
      (select cardinality(etapas_removidas) from public.job_retiradas where job_id = v_job)),
    '2|fr,fr|2');

  -- 10.5 Nota ou recebimento em vigor (M13): mudar o valor é recusado antes de tirar; com o valor igual, sai (e já fica
  -- aprovada). O recebimento estornado não conta.
  v_job := public._t_job_b4(v_n + 11, v_cli, v_com);
  v_orc := public._t_orc_do(v_job);  v_s1 := public._t_s1(v_job);
  insert into public.documentos_fiscais (cliente_id, tipo, numero, emissao, valor, moeda)
    values (v_cli, 'nf', 'T162-B4-1', current_date, 300, 'BRL') returning id into v_nota;
  insert into public.documento_fiscal_jobs (documento_fiscal_id, job_id, valor, moeda) values (v_nota, v_job, 300, 'BRL');
  v_ver := public._t_ver(v_orc);
  v_ped := public._t_pedido_sem(v_orc, array[public._t_arq(v_s1, 0)]);
  perform public._t_como('comercial');
  perform public._t_erra(public._t_tira(v_job, public._t_alvo('arquivo', public._t_arq(v_s1, 0)), v_ped, 250, null, v_ver),
    'Este job já tem nota emitida ou pagamento registrado. Por enquanto, a mudança de valor desse job não é feita pelo sistema: fale com o financeiro.');
  v_res := public.retirar_do_job(v_job, public._t_alvo('arquivo', public._t_arq(v_s1, 0)), v_ped, 300, null, v_ver);
  reset role;
  perform public._t_igual('nota: com o valor igual sai, aprovada; nota intacta',
    concat_ws('|', v_res ->> 'situacao',
      (select concat_ws(' ', valor, public._t_s(estornado_em is null)) from public.documentos_fiscais where id = v_nota)),
    'aprovada|300.00 sim');

  v_job := public._t_job_b4(v_n + 12, v_cli, v_com);
  v_orc := public._t_orc_do(v_job);  v_s1 := public._t_s1(v_job);
  insert into public.recebimentos (job_id, valor, moeda, data, forma_pagamento)
    values (v_job, 100, 'BRL', current_date, 'boleto') returning id into v_rec;
  v_ver := public._t_ver(v_orc);
  v_ped := public._t_pedido_sem(v_orc, array[public._t_arq(v_s1, 0)]);
  perform public._t_como('comercial');
  perform public._t_erra(public._t_tira(v_job, public._t_alvo('arquivo', public._t_arq(v_s1, 0)), v_ped, 250, null, v_ver),
    'Este job já tem nota emitida ou pagamento registrado.');
  reset role;
  update public.recebimentos set estornado_em = now(), estornado_por = v_coord, motivo_estorno = 'teste' where id = v_rec;
  perform public._t_como('comercial');
  v_res := public.retirar_do_job(v_job, public._t_alvo('arquivo', public._t_arq(v_s1, 0)), v_ped, 250, null, v_ver);
  reset role;
  perform public._t_igual('recebimento estornado não conta', v_res ->> 'situacao', 'aguardando');

  -- 10.6 Stand by não impede; job liberado ou cancelado recusa.
  v_job := public._t_job_b4(v_n + 13, v_cli, v_com);
  v_orc := public._t_orc_do(v_job);  v_s1 := public._t_s1(v_job);
  insert into public.standby_periodos (job_id, inicio, motivo) values (v_job, current_date, 'cliente pediu para parar');
  v_ver := public._t_ver(v_orc);
  perform public._t_como('comercial');
  v_res := public.retirar_do_job(v_job, public._t_alvo('arquivo', public._t_arq(v_s1, 0)),
    public._t_pedido_sem(v_orc, array[public._t_arq(v_s1, 0)]), 250, null, v_ver);
  reset role;
  perform public._t_igual('stand by: tira', v_res ->> 'situacao', 'aguardando');

  v_job := public._t_job_b4(v_n + 14, v_cli, v_com);
  v_orc := public._t_orc_do(v_job);  v_s1 := public._t_s1(v_job);
  update public.jobs set liberado_em = now() where id = v_job;
  v_ver := public._t_ver(v_orc);
  perform public._t_como('coordenacao');
  perform public._t_erra(public._t_tira(v_job, public._t_alvo('arquivo', public._t_arq(v_s1, 0)),
    public._t_pedido_sem(v_orc, array[public._t_arq(v_s1, 0)]), 250, null, v_ver), 'Este job já foi liberado ao cliente.');
  reset role;
  update public.jobs set liberado_em = null, cancelado_em = now(), motivo_cancelamento = 'teste' where id = v_job;
  perform public._t_como('coordenacao');
  perform public._t_erra(public._t_tira(v_job, public._t_alvo('arquivo', public._t_arq(v_s1, 0)),
    public._t_pedido_sem(v_orc, array[public._t_arq(v_s1, 0)]), 250, null, v_ver), 'Este job foi cancelado.');
  reset role;

  -- 10.7 Trabalho sem cobrança: o valor fica sempre R$ 0,00 (e com o valor igual, a mudança já fica aprovada).
  -- O original precisa de número de orçamento (o interno repete o número).
  v_orc := public._t_orc(v_cli, v_com, v_n + 15);
  v_s1 := public._t_serv(v_orc, 0, 'simples', array['es'], 1);
  v_orig := public._t_job_de(v_n + 15, v_orc);
  perform public._t_et(v_orig, v_s1, public._t_dest(v_s1, 0), 1, 'TRD');
  v_orc := gen_random_uuid();
  insert into public.orcamentos (id, numero, cliente_id, moeda, consultor_id, job_original_id)
    values (v_orc, v_n + 15, v_cli, 'BRL', v_com, v_orig);
  insert into public.orcamento_opcoes (orcamento_id, moeda, numero) values (v_orc, 'BRL', 1);
  v_s1 := public._t_serv(v_orc, 0, 'simples', array['es'], 2);
  v_job := gen_random_uuid();
  insert into public.jobs (id, orcamento_id, opcao_id, numero, job_original_id, orcamento_aprovado)
    select v_job, v_orc, o.id, v_n + 15, v_orig,
      jsonb_build_object('moeda', 'BRL', 'valor', '0.00', 'opcao_id', o.id, 'opcao_numero', 1,
        'itens_aprovados', jsonb_build_array(v_s1), 'aprovado_em', now() - interval '1 day', 'valor_minimo_antes', null,
        'orcamento', jsonb_build_object('condicao_pagamento', 'd30', 'documento_fiscal', 'nf'),
        'cliente', jsonb_build_object('tipo', 'pj'))
    from public.orcamento_opcoes o where o.orcamento_id = v_orc;
  perform public._t_et(v_job, v_s1, public._t_dest(v_s1, 0), 1, 'TRD');
  v_ver := public._t_ver(v_orc);
  v_ped := public._t_pedido_sem(v_orc, array[public._t_arq(v_s1, 0)]);
  perform public._t_como('comercial');
  perform public._t_erra(public._t_tira(v_job, public._t_alvo('arquivo', public._t_arq(v_s1, 0)), v_ped, 10, null, v_ver),
    'Trabalho sem cobrança: o valor do job fica sempre R$ 0,00.');
  v_res := public.retirar_do_job(v_job, public._t_alvo('arquivo', public._t_arq(v_s1, 0)), v_ped, 0, null, v_ver);
  reset role;
  perform public._t_igual('sem cobrança: valor 0, aprovada; a cópia segue em 0',
    concat_ws('|', v_res ->> 'situacao', (select orcamento_aprovado ->> 'valor' from public.jobs where id = v_job)),
    'aprovada|0.00');

  -- 10.8 Proposta guardada aguardando o cliente: tirar recusa até aprovar ou descartar. Descartar a proposta de uma
  -- mudança com retirada, com o valor do pedido atual igual ao do job: a mudança fica aprovada (M8; revisão B3, item 4).
  v_job := public._t_job_b4(v_n + 16, v_cli, v_com);
  v_orc := public._t_orc_do(v_job);  v_s1 := public._t_s1(v_job);
  v_ver := public._t_ver(v_orc);
  perform public._t_como('comercial');
  v_res := public.retirar_do_job(v_job, public._t_alvo('arquivo', public._t_arq(v_s1, 1)),
    public._t_pedido_sem(v_orc, array[public._t_arq(v_s1, 1)]), 280, null, v_ver);
  v_m := (v_res ->> 'mudanca_id')::uuid;
  v_ver := public._t_ver(v_orc);
  v_novo := gen_random_uuid();
  v_res := public.guardar_mudanca_do_job(v_job, public._t_com_arquivo(public._t_envio(v_orc), v_novo), 320, v_ver,
    (select atualizado_em from public.job_mudancas where id = v_m));
  perform public._t_erra(public._t_tira(v_job, public._t_alvo('arquivo', public._t_arq(v_s1, 0)),
    public._t_pedido_sem(v_orc, array[public._t_arq(v_s1, 0)]), 250, null, v_ver),
    'Há arquivos a mais aguardando o cliente: marque ''Cliente aprovou'' ou descarte a mudança antes de tirar.');
  select orcamento_aprovado into v_copia from public.jobs where id = v_job;
  v_res := public.descartar_mudanca_do_job(v_m, (v_res ->> 'atualizado_em')::timestamptz, 300);
  reset role;
  perform public._t_igual('descartar com retirada e o valor igual: aprovada; a cópia nova vale',
    concat_ws('|', v_res ->> 'situacao',
      (select concat_ws(' ', situacao, valor_para, public._t_s(proposta is null), public._t_s(copia_anterior = v_copia))
       from public.job_mudancas where id = v_m),
      (select concat_ws(' ', orcamento_aprovado ->> 'valor', public._t_s(orcamento_aprovado ->> 'mudanca_id' = v_m::text))
       from public.jobs where id = v_job)),
    'aprovada|aprovada 300.00 sim sim|300.00 sim');
  -- Aprovada, a próxima retirada (o idioma FR) cria outra mudança, que parte do valor da cópia nova.
  v_ver := public._t_ver(v_orc);
  perform public._t_como('comercial');
  v_res := public.retirar_do_job(v_job, public._t_alvo('destino', public._t_dest(v_s1, 1)),
    public._t_pedido_sem(v_orc, array[public._t_dest(v_s1, 1)]), 260, null, v_ver);
  reset role;
  perform public._t_igual('depois de aprovada, outra mudança',
    concat_ws('|', public._t_s((v_res ->> 'mudanca_id')::uuid <> v_m),
      (select concat_ws(' ', valor_de, valor_para) from public.job_mudancas where id = (v_res ->> 'mudanca_id')::uuid)),
    'sim|300.00 260.00');

  -- 10.9 Serviço que perdeu arquivo: as palavras só podem ser as de antes, a soma das que ficaram ou (T-176) até as de antes; a duração dos
  -- vídeos só perde a do arquivo que saiu (revisão B2 (2), item 1).
  v_orc := public._t_orc(v_cli, v_com);
  v_s1 := public._t_serv(v_orc, 0, 'simples', array['es'], 3);
  v_s2 := public._t_serv(v_orc, 1, 'video', array['pt'], 2);
  update public.orcamento_itens set palavras = 600 where id = v_s1;
  update public.orcamento_item_arquivos set palavras = 100 * (ordem + 1) where item_id = v_s1;
  update public.orcamento_itens set videos_duracao_seg = array[60, 120] where id = v_s2;
  v_job := public._t_job_de(v_n + 17, v_orc);
  perform public._t_et(v_job, v_s1, public._t_dest(v_s1, 0), 1, 'TRD');
  perform public._t_et(v_job, v_s2, public._t_dest(v_s2, 0), 2, 'TRD');
  v_ver := public._t_ver(v_orc);
  v_ped := public._t_pedido_sem(v_orc, array[public._t_arq(v_s1, 2)]);
  perform public._t_como('coordenacao');
  perform public._t_erra(public._t_tira(v_job, public._t_alvo('arquivo', public._t_arq(v_s1, 2)),
    jsonb_set(v_ped, '{opcoes,0,itens,0,palavras}', '5000'), 250, null, v_ver),
    'As palavras que ficam não podem passar das de hoje.');
  perform public._t_erra(public._t_tira(v_job, public._t_alvo('arquivo', public._t_arq(v_s1, 2)),
    jsonb_set(v_ped, '{opcoes,0,itens,0,quantidade_arquivos}', '7'), 250, null, v_ver), 'seguem a conta do sistema');
  perform public.retirar_do_job(v_job, public._t_alvo('arquivo', public._t_arq(v_s1, 2)),
    jsonb_set(v_ped, '{opcoes,0,itens,0,palavras}', '300'), 250, null, v_ver);
  reset role;
  v_ver := public._t_ver(v_orc);
  v_ped := public._t_pedido_sem(v_orc, array[public._t_arq(v_s2, 1)]);
  perform public._t_como('coordenacao');
  perform public._t_erra(public._t_tira(v_job, public._t_alvo('arquivo', public._t_arq(v_s2, 1)), v_ped, 200, null, v_ver),
    'seguem a conta do sistema');
  perform public.retirar_do_job(v_job, public._t_alvo('arquivo', public._t_arq(v_s2, 1)),
    jsonb_set(jsonb_set(v_ped, '{opcoes,0,itens,1,videos_duracao_seg}', '[60]'), '{opcoes,0,itens,1,palavras}', '160'),
    200, null, v_ver);
  reset role;
  perform public._t_igual('palavras pela soma; vídeo sem a duração do que saiu',
    concat_ws('|', (select palavras from public.orcamento_itens where id = v_s1),
      (select concat_ws(' ', videos_duracao_seg::text, palavras, quantidade_arquivos) from public.orcamento_itens
       where id = v_s2)),
    '300|{60} 160 1');

  -- 10.10 Guardar (revisão B3, itens 1 e 2): a proposta não troca cliente, consultor nem opções, nem mexe fora dos
  -- serviços do job; com nota ou recebimento em vigor, mudar o valor é recusado já ao guardar.
  v_job := public._t_job_b4(v_n + 18, v_cli, v_com);
  v_orc := public._t_orc_do(v_job);
  v_op2 := gen_random_uuid();
  insert into public.orcamento_opcoes (id, orcamento_id, moeda, numero) values (v_op2, v_orc, 'BRL', 2);
  v_s3 := gen_random_uuid();
  insert into public.orcamento_itens (id, opcao_id, moeda, ordem, servico) values (v_s3, v_op2, 'BRL', 0, 'simples');
  v_ver := public._t_ver(v_orc);
  v_ped := public._t_com_arquivo(public._t_envio(v_orc), gen_random_uuid());
  perform public._t_como('comercial');
  perform public._t_erra(format('select public.guardar_mudanca_do_job(%L, %L::jsonb, 320, %L::timestamptz)', v_job,
    v_ped || jsonb_build_object('cliente_id', v_cli2), v_ver), 'Na mudança do pedido só entram arquivo, idioma, serviço e preço.');
  perform public._t_erra(format('select public.guardar_mudanca_do_job(%L, %L::jsonb, 320, %L::timestamptz)', v_job,
    v_ped || jsonb_build_object('consultor_id', v_coord), v_ver), 'só entram arquivo, idioma, serviço e preço');
  perform public._t_erra(format('select public.guardar_mudanca_do_job(%L, %L::jsonb, 320, %L::timestamptz)', v_job,
    v_ped || '{"com_opcoes": true}'::jsonb, v_ver), 'só entram arquivo, idioma, serviço e preço');
  perform public._t_erra(format('select public.guardar_mudanca_do_job(%L, %L::jsonb, 320, %L::timestamptz)', v_job,
    jsonb_set(v_ped, '{opcoes,1,itens,0,servico}', '"juramentada"'), v_ver), 'só entram arquivo, idioma, serviço e preço');
  reset role;
  insert into public.recebimentos (job_id, valor, moeda, data, forma_pagamento)
    values (v_job, 100, 'BRL', current_date, 'boleto');
  perform public._t_como('comercial');
  perform public._t_erra(format('select public.guardar_mudanca_do_job(%L, %L::jsonb, 320, %L::timestamptz)', v_job,
    v_ped, v_ver), 'Este job já tem nota emitida ou pagamento registrado.');
  v_res := public.guardar_mudanca_do_job(v_job, v_ped, 300, v_ver);
  reset role;
  perform public._t_igual('guardar com recebimento e o valor igual: aguardando',
    (select situacao::text from public.job_mudancas where id = (v_res ->> 'mudanca_id')::uuid), 'aguardando');

  set constraints all immediate;
end $b4$;

-- 11. Revisão B4 (20261214250000): o que depende dos arquivos segue a conta do sistema; realizado e evento contam como
-- concluídos; quem já começou é avisado quando sai só um arquivo dele. Cada caso falha sem a correção.
do $b4r$
declare
  v_coord uuid;  v_com uuid;  v_exec uuid;
  v_cli uuid := gen_random_uuid();
  v_n integer := 998500;
  v_orc uuid;  v_job uuid;  v_s1 uuid;  v_s2 uuid;  v_i uuid;  v_ap uuid;
  v_ped jsonb;  v_ver timestamptz;  v_res jsonb;
begin
  set constraints all deferred;
  select id into v_coord from public.pessoas where id_legado = 'rls:coordenacao';
  select id into v_com from public.pessoas where id_legado = 'rls:comercial';
  select id into v_exec from public.pessoas where id_legado = 'rls:executor';
  insert into public.clientes (id, nome, tipo) values (v_cli, 'T162 B4R Cliente', 'pj');

  -- 11.1 Juramentada com 3 certidões (quantidade 3): tirar uma e manter a quantidade 3 é recusado (o cliente pagaria a
  -- taxa, a apostila e o reconhecimento da que saiu); com 2, grava 2.
  v_orc := public._t_orc(v_cli, v_com);
  v_s1 := public._t_serv(v_orc, 0, 'juramentada', array['pt'], 3);
  v_s2 := public._t_serv(v_orc, 1, 'simples', array['es'], 1);
  v_job := public._t_job_de(v_n + 1, v_orc);
  perform public._t_et(v_job, v_s1, public._t_dest(v_s1, 0), 1, 'TRD');
  perform public._t_et(v_job, v_s2, public._t_dest(v_s2, 0), 2, 'TRD');
  v_ver := public._t_ver(v_orc);
  v_ped := public._t_pedido_sem(v_orc, array[public._t_arq(v_s1, 1)]);
  perform public._t_como('comercial');
  perform public._t_erra(public._t_tira(v_job, public._t_alvo('arquivo', public._t_arq(v_s1, 1)),
    jsonb_set(v_ped, '{opcoes,0,itens,0,quantidade_arquivos}', '3'), 200, null, v_ver), 'seguem a conta do sistema');
  perform public.retirar_do_job(v_job, public._t_alvo('arquivo', public._t_arq(v_s1, 1)), v_ped, 200, null, v_ver);
  reset role;
  perform public._t_igual('juramentada: quantidade dos arquivos que ficam',
    (select concat_ws(' ', quantidade_arquivos, (select count(*) from public.orcamento_item_arquivos where item_id = v_s1))
     from public.orcamento_itens where id = v_s1), '2 2');

  -- 11.2 Vídeo com 480 palavras (60 s + 120 s): tirar o de 120 s mantendo 480 é recusado; só passa com 160.
  v_orc := public._t_orc(v_cli, v_com);
  v_s1 := public._t_serv(v_orc, 0, 'video', array['es'], 2);
  v_s2 := public._t_serv(v_orc, 1, 'simples', array['es'], 1);
  update public.orcamento_itens set videos_duracao_seg = array[60, 120], palavras = 480 where id = v_s1;
  v_job := public._t_job_de(v_n + 2, v_orc);
  perform public._t_et(v_job, v_s1, public._t_dest(v_s1, 0), 1, 'TRD');
  perform public._t_et(v_job, v_s2, public._t_dest(v_s2, 0), 2, 'TRD');
  v_ver := public._t_ver(v_orc);
  v_ped := jsonb_set(public._t_pedido_sem(v_orc, array[public._t_arq(v_s1, 1)]),
    '{opcoes,0,itens,0,videos_duracao_seg}', '[60]');
  perform public._t_como('comercial');
  perform public._t_erra(public._t_tira(v_job, public._t_alvo('arquivo', public._t_arq(v_s1, 1)), v_ped, 200, null, v_ver),
    'seguem a conta do sistema');
  perform public.retirar_do_job(v_job, public._t_alvo('arquivo', public._t_arq(v_s1, 1)),
    jsonb_set(v_ped, '{opcoes,0,itens,0,palavras}', '160'), 200, null, v_ver);
  reset role;
  perform public._t_igual('vídeo: palavras da duração que fica',
    (select concat_ws(' ', palavras, quantidade_arquivos) from public.orcamento_itens where id = v_s1), '160 1');

  -- 11.3 Minutos a legendar (vinham da duração: 3,00) e páginas da diagramação (10 = 4 + 6): passam a 1,00 e 4; minutos
  -- que não são os da duração e páginas que não são as dos arquivos que ficam (a mais ou a menos; B5) são recusados.
  v_orc := public._t_orc(v_cli, v_com);
  v_s1 := public._t_serv(v_orc, 0, 'simples', array['es'], 2);
  v_s2 := public._t_serv(v_orc, 1, 'simples', array['fr'], 2);
  update public.orcamento_item_arquivos set nome = 'm' || ordem || '.mp3', duracao_seg = 60 * (ordem + 1)
  where item_id = v_s1;
  update public.orcamento_itens set legenda = true, minutos_legenda = 3 where id = v_s1;
  update public.orcamento_item_arquivos set paginas = 4 + 2 * ordem where item_id = v_s2;
  update public.orcamento_itens set formatacao = 'diagramacao', paginas = 10 where id = v_s2;
  v_job := public._t_job_de(v_n + 3, v_orc);
  perform public._t_et(v_job, v_s1, public._t_dest(v_s1, 0), 1, 'TRD');
  perform public._t_et(v_job, v_s2, public._t_dest(v_s2, 0), 2, 'TRD');
  v_ver := public._t_ver(v_orc);
  v_ped := public._t_pedido_sem(v_orc, array[public._t_arq(v_s1, 1), public._t_arq(v_s2, 1)]);
  perform public._t_como('coordenacao');
  perform public._t_erra(public._t_tira(v_job, jsonb_build_array(
      jsonb_build_object('alvo', 'arquivo', 'id', public._t_arq(v_s1, 1)),
      jsonb_build_object('alvo', 'arquivo', 'id', public._t_arq(v_s2, 1))),
    jsonb_set(jsonb_set(v_ped, '{opcoes,0,itens,0,minutos_legenda}', '2'), '{opcoes,0,itens,1,paginas}', '4'),
    200, null, v_ver), 'os minutos a legendar seguem a duração dos arquivos que ficam');
  perform public._t_erra(public._t_tira(v_job, jsonb_build_array(
      jsonb_build_object('alvo', 'arquivo', 'id', public._t_arq(v_s1, 1)),
      jsonb_build_object('alvo', 'arquivo', 'id', public._t_arq(v_s2, 1))),
    jsonb_set(jsonb_set(v_ped, '{opcoes,0,itens,0,minutos_legenda}', '1'), '{opcoes,0,itens,1,paginas}', '11'),
    200, null, v_ver), 'as páginas da formatação seguem as dos arquivos que ficam');
  perform public._t_erra(public._t_tira(v_job, jsonb_build_array(
      jsonb_build_object('alvo', 'arquivo', 'id', public._t_arq(v_s1, 1)),
      jsonb_build_object('alvo', 'arquivo', 'id', public._t_arq(v_s2, 1))),
    jsonb_set(jsonb_set(v_ped, '{opcoes,0,itens,0,minutos_legenda}', '1'), '{opcoes,0,itens,1,paginas}', '5'),
    200, null, v_ver), 'as páginas da formatação seguem as dos arquivos que ficam');
  perform public.retirar_do_job(v_job, jsonb_build_array(
      jsonb_build_object('alvo', 'arquivo', 'id', public._t_arq(v_s1, 1)),
      jsonb_build_object('alvo', 'arquivo', 'id', public._t_arq(v_s2, 1))),
    jsonb_set(jsonb_set(v_ped, '{opcoes,0,itens,0,minutos_legenda}', '1'), '{opcoes,0,itens,1,paginas}', '4'),
    200, null, v_ver);
  reset role;
  perform public._t_igual('minutos e páginas dos arquivos que ficam',
    concat_ws('|', (select minutos_legenda from public.orcamento_itens where id = v_s1),
      (select paginas from public.orcamento_itens where id = v_s2)), '1.00|4');

  -- 11.4 Interpretação e apostilamento (sem etapas) com o job marcado "Realizado": a conta a pagar nasce daí, então
  -- não saem (nem pelo comercial, nem pela coordenação com motivo). Sem o realizado, saem.
  v_orc := public._t_orc(v_cli, v_com);
  v_s1 := public._t_serv(v_orc, 0, 'simples', array['es'], 1);
  v_i := public._t_serv(v_orc, 1, 'interpretacao', array['pt'], 0);
  v_ap := public._t_serv(v_orc, 2, 'apostilamento', array[]::text[], 1);
  v_job := public._t_job_de(v_n + 4, v_orc);
  perform public._t_et(v_job, v_s1, public._t_dest(v_s1, 0), 1, 'TRD');
  update public.job_etapa_partes set iniciada_em = now(), concluida_em = now()
  where id = public._t_parte(public._t_trd(v_job, 1));
  update public.jobs set pronto_em = now(), pronto_por = v_coord where id = v_job;
  v_ver := public._t_ver(v_orc);
  perform public._t_como('comercial');
  perform public._t_erra(public._t_tira(v_job, public._t_alvo('item', v_i), public._t_pedido_sem(v_orc, array[v_i]),
    100, null, v_ver), 'Este trabalho já foi concluído: por enquanto, não sai pelo sistema.');
  perform public._t_erra(public._t_tira(v_job, public._t_alvo('item', v_ap), public._t_pedido_sem(v_orc, array[v_ap]),
    100, null, v_ver), 'Este trabalho já foi concluído: por enquanto, não sai pelo sistema.');
  reset role;
  perform public._t_como('coordenacao');
  perform public._t_erra(public._t_tira(v_job, public._t_alvo('item', v_i), public._t_pedido_sem(v_orc, array[v_i]),
    100, 'motivo', v_ver), 'Este trabalho já foi concluído');
  v_res := public.estrutura_do_job_para_mudanca(v_job);
  reset role;
  perform public._t_igual('realizado: interpretação concluída na estrutura',
    (select concat_ws(' ', public._t_jb(x -> 'concluido'), public._t_jb(x #> '{destinos,0,concluido}'))
     from jsonb_array_elements(v_res -> 'itens') x where x ->> 'id' = v_i::text), 'sim sim');
  perform public._t_igual('nada saiu', (select count(*)::text from public.job_retiradas where job_id = v_job), '0');

  -- 11.5 Interpretação com o evento já acontecido (ontem), job não realizado: não sai. Com o evento amanhã, sai.
  v_orc := public._t_orc(v_cli, v_com);
  v_s1 := public._t_serv(v_orc, 0, 'simples', array['es'], 1);
  v_i := public._t_serv(v_orc, 1, 'interpretacao', array['pt'], 0);
  v_s2 := public._t_serv(v_orc, 2, 'interpretacao', array['en'], 0);
  insert into public.orcamento_item_eventos (item_id, ordem, data) values
    (v_i, 0, (now() at time zone 'America/Sao_Paulo')::date - 1),
    (v_s2, 0, (now() at time zone 'America/Sao_Paulo')::date + 1);
  v_job := public._t_job_de(v_n + 5, v_orc);
  perform public._t_et(v_job, v_s1, public._t_dest(v_s1, 0), 1, 'TRD');
  v_ver := public._t_ver(v_orc);
  perform public._t_como('comercial');
  perform public._t_erra(public._t_tira(v_job, public._t_alvo('item', v_i), public._t_pedido_sem(v_orc, array[v_i]),
    100, null, v_ver), 'Este trabalho já foi concluído: por enquanto, não sai pelo sistema.');
  v_res := public.retirar_do_job(v_job, public._t_alvo('item', v_s2), public._t_pedido_sem(v_orc, array[v_s2]),
    100, null, v_ver);
  reset role;
  perform public._t_igual('evento amanhã: sai livre',
    (select classe::text from public.job_retiradas where mudanca_id = (v_res ->> 'mudanca_id')::uuid), 'livre');

  -- 11.6 Sai só um arquivo de um tradutor que já começou (parte sem divisão): ele é avisado, sem etapa removida.
  v_job := public._t_job_b4(v_n + 6, v_cli, v_com);
  v_orc := public._t_orc_do(v_job);  v_s1 := public._t_s1(v_job);
  update public.job_etapa_partes set executor_id = v_exec, iniciada_em = now()
  where id = public._t_parte(public._t_trd(v_job, 1));
  v_ver := public._t_ver(v_orc);
  perform public._t_como('coordenacao');
  v_res := public.retirar_do_job(v_job, public._t_alvo('arquivo', public._t_arq(v_s1, 0)),
    public._t_pedido_sem(v_orc, array[public._t_arq(v_s1, 0)]), 250, 'cliente desistiu', v_ver);
  reset role;
  perform public._t_igual('arquivo começado: o tradutor é avisado; nenhuma etapa sai',
    concat_ws('|', jsonb_array_length(v_res -> 'etapas_removidas'),
      (select count(*) from public.avisos where job_id = v_job and tipo = 'servico_retirado' and pessoa_id = v_exec)),
    '0|1');

  set constraints all immediate;
end $b4r$;

-- 12. Parte B5: aprovar_mudanca_do_job ("Cliente aprovou"), a recusa do valor com baixa sem nota (T-168) e as páginas da
-- formatação na retirada. Propostas: o pedido como está gravado (_t_pedido) com um idioma novo no serviço 1 e/ou um
-- serviço novo no fim (cópia do serviço 2, EN>ES, com outro arquivo).
create function public._t_com_idioma(p_ped jsonb, p_id uuid, p_idioma text) returns jsonb language sql as $$
  select jsonb_set(p_ped, '{opcoes,0,itens,0,destinos}', (p_ped #> '{opcoes,0,itens,0,destinos}')
    || jsonb_build_array((p_ped #> '{opcoes,0,itens,0,destinos,0}') || jsonb_build_object('id', p_id,
         'ordem', jsonb_array_length(p_ped #> '{opcoes,0,itens,0,destinos}'), 'idioma_destino', p_idioma)))
$$;
create function public._t_com_servico(p_ped jsonb, p_item uuid, p_destino uuid, p_arquivo uuid) returns jsonb
language sql as $$
  select jsonb_set(p_ped, '{opcoes,0,itens}', (p_ped #> '{opcoes,0,itens}') || jsonb_build_array(
    (p_ped #> '{opcoes,0,itens,1}') || jsonb_build_object('id', p_item,
      'ordem', jsonb_array_length(p_ped #> '{opcoes,0,itens}'),
      'destinos', jsonb_build_array((p_ped #> '{opcoes,0,itens,1,destinos,0}')
        || jsonb_build_object('id', p_destino, 'ordem', 0, 'idioma_destino', 'es')),
      'arquivos', jsonb_build_array((p_ped #> '{opcoes,0,itens,1,arquivos,0}')
        || jsonb_build_object('id', p_arquivo, 'ordem', 0, 'nome', 's3.pdf')),
      'eventos', '[]'::jsonb)))
$$;
-- Uma etapa nova como etapasDaMudanca devolve.
create function public._t_etp(p_item uuid, p_destino uuid, p_cod text, p_cadeia integer, p_depois uuid default null,
  p_exec uuid default null) returns jsonb language sql immutable as $$
  select jsonb_build_object('item_id', p_item, 'destino_id', p_destino, 'etapa_cod', p_cod, 'cadeia', p_cadeia,
    'depois_do_item_id', p_depois, 'executor_id', p_exec, 'prazo', null)
$$;
create function public._t_aprova(p_m uuid, p_etapas jsonb, p_valor numeric, p_versao timestamptz) returns text
language sql immutable as $$
  select format('select public.aprovar_mudanca_do_job(%L, %L::jsonb, %s, %L::timestamptz)', p_m, p_etapas, p_valor,
    p_versao)
$$;
create function public._t_mver(p_m uuid) returns timestamptz language sql security definer set search_path = public as $$
  select atualizado_em from public.job_mudancas where id = p_m
$$;
-- "ordem sigla idioma cadeia" das etapas vivas do job, na ordem.
create function public._t_etapas(p_job uuid) returns text language sql security definer set search_path = public as $$
  select string_agg(concat_ws(' ', e.ordem, e.etapa_cod, coalesce(d.idioma_destino, '-'), e.cadeia), ' | '
                    order by e.ordem)
  from public.job_etapas e left join public.orcamento_item_destinos d on d.id = e.destino_id
  where e.job_id = p_job and e.removida_em is null
$$;
-- Quantos avisos job_valor_mudou do job cada pessoa pedida recebeu, mais o valor e o texto.
create function public._t_avisos(p_job uuid, p_pessoas uuid[]) returns text language sql security definer
set search_path = public as $$
  select concat_ws(' | ',
    (select string_agg((select count(*) from public.avisos a
                        where a.job_id = p_job and a.tipo = 'job_valor_mudou' and a.pessoa_id = u.p)::text,
                       ' ' order by u.n)
     from unnest(p_pessoas) with ordinality as u(p, n)),
    (select coalesce(min(a.valor)::text, 'sem valor') from public.avisos a
     where a.job_id = p_job and a.tipo = 'job_valor_mudou'),
    (select coalesce(min(a.texto), 'sem aviso') from public.avisos a
     where a.job_id = p_job and a.tipo = 'job_valor_mudou'))
$$;
grant execute on function public._t_etp(uuid, uuid, text, integer, uuid, uuid),
  public._t_aprova(uuid, jsonb, numeric, timestamptz), public._t_mver(uuid) to public;

do $b5$
declare
  v_coord uuid;  v_com uuid;  v_exec uuid;  v_fin uuid;  v_quem uuid;
  v_cli uuid := gen_random_uuid();
  v_n integer := 998600;
  v_orc uuid;  v_job uuid;  v_s1 uuid;  v_s2 uuid;  v_s3 uuid;  v_dit uuid;  v_dde uuid;  v_a3 uuid;  v_anovo uuid;
  v_ped jsonb;  v_res jsonb;  v_m uuid;  v_et jsonb;  v_txt text;  v_copia jsonb;  v_rec uuid;  v_ver timestamptz;
  v_baixa uuid;
begin
  set constraints all deferred;
  select id into v_coord from public.pessoas where id_legado = 'rls:coordenacao';
  select id into v_com from public.pessoas where id_legado = 'rls:comercial';
  select id into v_exec from public.pessoas where id_legado = 'rls:executor';
  select id into v_fin from public.pessoas where id_legado = 'rls:financeiro';
  -- Quem dá a baixa sem nota e, no aviso, a pessoa do financeiro (sem o login do financeiro, a da coordenação).
  v_quem := coalesce(v_fin, v_coord);
  insert into public.clientes (id, nome, tipo) values (v_cli, 'T162 B5 Cliente', 'pj');

  -- 12.0 Quem executa; a conta das páginas selecionadas é a do domínio (paginasSelecionadas).
  perform public._t_igual('B5: authenticated executa; anon não; internas de ninguém',
    concat_ws(' ',
      public._t_s(has_function_privilege('authenticated',
        'public.aprovar_mudanca_do_job(uuid, jsonb, numeric, timestamptz)', 'execute')),
      public._t_s(has_function_privilege('anon',
        'public.aprovar_mudanca_do_job(uuid, jsonb, numeric, timestamptz)', 'execute')),
      public._t_s(has_function_privilege('authenticated',
        'public.mudanca_recusa_do_valor(uuid, numeric, numeric)', 'execute')),
      public._t_s(has_function_privilege('authenticated', 'public.paginas_selecionadas(text, integer)', 'execute'))),
    'sim nao nao nao');
  perform public._t_igual('páginas selecionadas: a mesma conta do domínio',
    concat_ws(' ',
      coalesce(public.paginas_selecionadas('1-3, 6', 10)::text, 'nulo'),
      coalesce(public.paginas_selecionadas('págs. 2 a 5', null)::text, 'nulo'),
      coalesce(public.paginas_selecionadas('', 7)::text, 'nulo'),
      coalesce(public.paginas_selecionadas('todas', null)::text, 'nulo'),
      coalesce(public.paginas_selecionadas('capa', 7)::text, 'nulo'),
      coalesce(public.paginas_selecionadas('3-1 e 2', null)::text, 'nulo'),
      coalesce(public.paginas_selecionadas('8-20', 10)::text, 'nulo'),
      coalesce(public.paginas_selecionadas('1-5; 3-7', null)::text, 'nulo')),
    '4 4 7 nulo nulo 3 3 7');

  -- 12.1 Job padrão (S1 EN>ES, FR; S2 EN>PT; TRD 1, 2 e 3; R$ 300,00; parcelas 150 + 150). Proposta guardada: um
  -- arquivo a mais no S1 (ninguém começou: fica nele), o idioma PT no S1 e o serviço S3 (EN>ES; idiomas orçados na
  -- hora, sem cotação). Valor novo R$ 380,00.
  v_job := public._t_job_b4(v_n + 1, v_cli, v_com);
  v_orc := public._t_orc_do(v_job);  v_s1 := public._t_s1(v_job);
  select i.id into v_s2 from public.orcamento_itens i
  where i.opcao_id = (select opcao_id from public.jobs where id = v_job) and i.ordem = 1;
  v_dit := gen_random_uuid();  v_s3 := gen_random_uuid();  v_dde := gen_random_uuid();  v_a3 := gen_random_uuid();
  v_anovo := gen_random_uuid();
  v_ped := public._t_com_servico(
    public._t_com_idioma(public._t_com_arquivo(public._t_pedido(v_orc), v_anovo), v_dit, 'pt'), v_s3, v_dde, v_a3);
  insert into public.job_parcelas (job_id, numero, dias, valor) values (v_job, 1, 30, 150), (v_job, 2, 60, 150);
  perform public._t_como('comercial');
  v_res := public.guardar_mudanca_do_job(v_job, v_ped, 380, public._t_ver(v_orc));
  reset role;
  v_m := (v_res ->> 'mudanca_id')::uuid;
  v_ver := public._t_mver(v_m);
  v_et := jsonb_build_array(
    public._t_etp(v_s1, v_dit, 'TRD', 1, v_s1),
    public._t_etp(v_s3, v_dde, 'TRD', 2),
    public._t_etp(v_s3, v_dde, 'REV', 2));

  -- Financeiro, executor e login desativado: 42501 antes de qualquer leitura.
  foreach v_txt in array array['financeiro', 'executor', 'inativo'] loop
    if v_txt = 'financeiro' and v_fin is null then
      continue;
    end if;
    perform public._t_como(v_txt);
    perform public._t_erra(public._t_aprova(v_m, v_et, 380, v_ver), '[42501]');
    reset role;
  end loop;

  -- Recusas que não gravam nada.
  perform public._t_como('comercial');
  perform public._t_erra(public._t_aprova(gen_random_uuid(), v_et, 380, v_ver), 'Mudança não encontrada.');
  perform public._t_erra(public._t_aprova(v_m, '{}', 380, v_ver), 'Dados inválidos (etapas).');
  perform public._t_erra(public._t_aprova(v_m, '[{"item_id": "x"}]', 380, v_ver), 'Dados inválidos (etapas).');
  perform public._t_erra(public._t_aprova(v_m, v_et, 380, v_ver - interval '1 day'), '[PT409]');
  perform public._t_erra(public._t_aprova(v_m, v_et, 370, v_ver), 'O valor aprovado não é o da mudança guardada');
  perform public._t_erra(public._t_aprova(v_m, v_et, 380.001, v_ver), 'Dados inválidos (valor novo).');
  -- Falta o idioma novo; falta o serviço novo.
  perform public._t_erra(public._t_aprova(v_m, v_et - 0, 380, v_ver), 'Faltam as etapas do serviço 1.');
  perform public._t_erra(public._t_aprova(v_m, jsonb_build_array(v_et -> 0), 380, v_ver),
    'Faltam as etapas do serviço 3.');
  -- Nunca por cima do que existe (bug 7): etapa de idioma que já estava no job, ou preparação num serviço do job.
  perform public._t_erra(public._t_aprova(v_m,
    v_et || jsonb_build_array(public._t_etp(v_s2, public._t_dest(v_s2, 0), 'REV', 1, v_s2)), 380, v_ver),
    'Etapa fora do que entrou na mudança.');
  perform public._t_erra(public._t_aprova(v_m,
    v_et || jsonb_build_array(public._t_etp(v_s1, null, 'PR SIM', 1, v_s1)), 380, v_ver),
    'Etapa fora do que entrou na mudança.');
  perform public._t_erra(public._t_aprova(v_m,
    v_et || jsonb_build_array(public._t_etp(v_s3, v_dit, 'FIN', 2)), 380, v_ver),
    'Destino da etapa não confere com o serviço.');
  perform public._t_erra(public._t_aprova(v_m,
    v_et || jsonb_build_array(public._t_etp(v_s3, v_dde, 'XYZ', 2)), 380, v_ver), 'Tipo de etapa não encontrado.');
  perform public._t_erra(public._t_aprova(v_m, jsonb_set(v_et, '{1,executor_id}', to_jsonb(v_exec)), 380, v_ver),
    'O executor só pode vir da cotação do fornecedor.');
  -- Cadeia: o serviço novo abre uma nova (maior que todas); o idioma novo fica na do serviço.
  perform public._t_erra(public._t_aprova(v_m, jsonb_set(jsonb_set(v_et, '{1,cadeia}', '1'), '{2,cadeia}', '1'),
    380, v_ver), 'Dados inválidos (etapas).');
  perform public._t_erra(public._t_aprova(v_m, jsonb_set(v_et, '{0,cadeia}', '5'), 380, v_ver),
    'Dados inválidos (etapas).');
  reset role;
  perform public._t_igual('recusas não gravam',
    concat_ws('|', public._t_etapas(v_job), (select count(*) from public.orcamento_item_arquivos where item_id = v_s1),
      (select count(*) from public.orcamento_itens where id = v_s3),
      (select situacao::text from public.job_mudancas where id = v_m),
      (select orcamento_aprovado ->> 'valor' from public.jobs where id = v_job),
      (select count(*) from public.job_parcelas where job_id = v_job and substituida_em is not null)),
    '1 TRD es 1 | 2 TRD fr 1 | 3 TRD pt 1|2|0|aguardando|300.00|0');

  -- Aprova (comercial). Clique repetido: "já foi aprovada", sem gravar de novo.
  select orcamento_aprovado into v_copia from public.jobs where id = v_job;
  perform public._t_como('comercial');
  v_res := public.aprovar_mudanca_do_job(v_m, v_et, 380, v_ver);
  perform public._t_erra(public._t_aprova(v_m, v_et, 380, v_ver), 'Esta mudança já foi aprovada.');
  reset role;
  perform public._t_igual('aprovada: o que a função devolve',
    concat_ws('|', v_res ->> 'valor', v_res ->> 'etapas_criadas', public._t_s((v_res ->> 'job_id')::uuid = v_job),
      public._t_s((v_res ->> 'job_atualizado_em') is not null),
      public._t_s((v_res ->> 'orcamento_atualizado_em') is not null)),
    '380.00|3|sim|sim|sim');
  -- O idioma novo logo depois da última etapa do S1 (o S2 desce uma posição); o serviço novo no fim, cadeia nova.
  perform public._t_igual('etapas novas no lugar certo',
    public._t_etapas(v_job), '1 TRD es 1 | 2 TRD fr 1 | 3 TRD pt 1 | 4 TRD pt 1 | 5 TRD es 2 | 6 REV es 2');
  perform public._t_igual('etapas novas: origem manual, uma parte cada',
    concat_ws('|',
      (select count(*) from public.job_etapas where job_id = v_job and origem = 'manual'),
      (select count(*) from public.job_etapa_partes p join public.job_etapas e on e.id = p.etapa_id
       where e.job_id = v_job and e.origem = 'manual' and p.numero = 1 and p.executor_id is null)),
    '3|3');
  perform public._t_igual('o pedido recebeu a proposta',
    concat_ws('|', (select count(*) from public.orcamento_item_arquivos where item_id = v_s1),
      (select count(*) from public.orcamento_item_destinos where item_id = v_s1),
      (select count(*) from public.orcamento_itens where id = v_s3)),
    '3|3|1');
  perform public._t_igual('mudança aprovada por quem marcou, com a cópia velha',
    (select concat_ws(' ', situacao, etapas_criadas, public._t_s(aprovada_por = v_com),
       public._t_s(copia_anterior = v_copia))
     from public.job_mudancas where id = v_m),
    'aprovada 3 sim sim');
  perform public._t_igual('cópia nova: valor aprovado, serviço novo, chaves da aprovação original',
    (select concat_ws(' ', orcamento_aprovado ->> 'valor', jsonb_array_length(orcamento_aprovado -> 'itens_aprovados'),
       public._t_s(orcamento_aprovado ->> 'mudanca_id' = v_m::text),
       public._t_s((orcamento_aprovado -> 'aprovado_em') = (v_copia -> 'aprovado_em')),
       public._t_s((orcamento_aprovado -> 'opcao_id') = (v_copia -> 'opcao_id')),
       public._t_s(orcamento_aprovado ? 'valor_minimo_antes'))
     from public.jobs where id = v_job),
    '380.00 3 sim sim sim sim');
  perform public._t_igual('parcelas: a última absorve a diferença (substituída, nunca editada)',
    concat_ws('|',
      (select string_agg(numero || ':' || valor, ',' order by numero) from public.job_parcelas
       where job_id = v_job and substituida_em is null),
      (select count(*) from public.job_parcelas
       where job_id = v_job and substituida_em is not null and substituida_por = v_com)),
    '1:150.00,2:230.00|1');
  perform public._t_igual('aviso: coordenação e financeiro, não quem marcou nem o executor; valor no campo',
    public._t_avisos(v_job, array[v_coord, v_quem, v_com, v_exec]),
    '1 1 0 0 | 380.00 | O cliente aprovou a mudança no pedido: o valor do job mudou e há etapas novas a alocar.');

  -- 12.2 M10 conferido de novo: o tradutor começou depois de guardar, então o arquivo a mais não entra no serviço.
  v_job := public._t_job_b4(v_n + 2, v_cli, v_com);
  v_orc := public._t_orc_do(v_job);
  perform public._t_como('comercial');
  v_res := public.guardar_mudanca_do_job(v_job, public._t_com_arquivo(public._t_pedido(v_orc), gen_random_uuid()), 350,
    public._t_ver(v_orc));
  reset role;
  v_m := (v_res ->> 'mudanca_id')::uuid;
  update public.job_etapa_partes set executor_id = v_exec, iniciada_em = now()
  where id = public._t_parte(public._t_trd(v_job, 1));
  perform public._t_como('coordenacao');
  perform public._t_erra(public._t_aprova(v_m, '[]', 350, public._t_mver(v_m)),
    'O serviço 1 já começou: o arquivo novo entra como serviço novo.');
  reset role;
  -- Vídeo num serviço só de PDF muda as etapas (falta a transcrição): não entra no serviço.
  v_job := public._t_job_b4(v_n + 3, v_cli, v_com);
  v_orc := public._t_orc_do(v_job);
  perform public._t_como('comercial');
  v_res := public.guardar_mudanca_do_job(v_job,
    replace(public._t_com_arquivo(public._t_pedido(v_orc), gen_random_uuid())::text, '"novo.pdf"', '"novo.mp4"')::jsonb,
    350, public._t_ver(v_orc));
  v_m := (v_res ->> 'mudanca_id')::uuid;
  perform public._t_erra(public._t_aprova(v_m, '[]', 350, public._t_mver(v_m)),
    'O arquivo novo muda as etapas do serviço 1: ele entra como serviço novo.');
  reset role;
  -- Arquivo a mais livre e o mesmo valor: aprovada, nenhuma etapa, nenhum aviso.
  v_job := public._t_job_b4(v_n + 4, v_cli, v_com);
  v_orc := public._t_orc_do(v_job);
  perform public._t_como('comercial');
  v_res := public.guardar_mudanca_do_job(v_job, public._t_com_arquivo(public._t_pedido(v_orc), gen_random_uuid()), 300,
    public._t_ver(v_orc));
  v_m := (v_res ->> 'mudanca_id')::uuid;
  v_res := public.aprovar_mudanca_do_job(v_m, '[]', 300, public._t_mver(v_m));
  reset role;
  perform public._t_igual('arquivo a mais, mesmo valor: aprovada, sem etapa nem aviso',
    concat_ws('|', v_res ->> 'etapas_criadas', (select situacao::text from public.job_mudancas where id = v_m),
      public._t_etapas(v_job), public._t_avisos(v_job, array[v_coord])),
    '0|aprovada|1 TRD es 1 | 2 TRD fr 1 | 3 TRD pt 1|0 | sem valor | sem aviso');

  -- 12.3 Idioma novo e o mesmo valor: o aviso de etapas novas vai só à coordenação, sem valor.
  v_job := public._t_job_b4(v_n + 5, v_cli, v_com);
  v_orc := public._t_orc_do(v_job);  v_s1 := public._t_s1(v_job);
  v_dit := gen_random_uuid();
  perform public._t_como('comercial');
  v_res := public.guardar_mudanca_do_job(v_job, public._t_com_idioma(public._t_pedido(v_orc), v_dit, 'pt'), 300,
    public._t_ver(v_orc));
  v_m := (v_res ->> 'mudanca_id')::uuid;
  v_res := public.aprovar_mudanca_do_job(v_m, jsonb_build_array(public._t_etp(v_s1, v_dit, 'TRD', 1, v_s1)), 300,
    public._t_mver(v_m));
  reset role;
  perform public._t_igual('idioma novo, mesmo valor: etapa no lugar e aviso só à coordenação',
    concat_ws('|', public._t_etapas(v_job), public._t_avisos(v_job, array[v_coord, v_fin, v_com])),
    '1 TRD es 1 | 2 TRD fr 1 | 3 TRD pt 1 | 4 TRD pt 1|1 0 0 | sem valor | Arquivo a mais no job: etapas novas a alocar.');

  -- 12.4 Mudança só de retirada: sem etapas novas; o valor novo vale na cópia e o aviso vai sem a frase de etapas.
  v_job := public._t_job_b4(v_n + 6, v_cli, v_com);
  v_orc := public._t_orc_do(v_job);  v_s1 := public._t_s1(v_job);
  perform public._t_como('comercial');
  v_res := public.retirar_do_job(v_job, public._t_alvo('arquivo', public._t_arq(v_s1, 1)),
    public._t_pedido_sem(v_orc, array[public._t_arq(v_s1, 1)]), 280, null, public._t_ver(v_orc));
  v_m := (v_res ->> 'mudanca_id')::uuid;
  perform public._t_erra(public._t_aprova(v_m, jsonb_build_array(public._t_etp(v_s1, null, 'TRD', 9)), 280,
    public._t_mver(v_m)), 'Esta mudança não traz arquivo a mais: não há etapas novas.');
  reset role;
  perform public._t_como('coordenacao');
  v_res := public.aprovar_mudanca_do_job(v_m, '[]', 280, public._t_mver(v_m));
  reset role;
  perform public._t_igual('retirada aprovada: valor novo na cópia; aviso ao comercial (e ao financeiro), não a quem marcou',
    concat_ws('|', (select orcamento_aprovado ->> 'valor' from public.jobs where id = v_job),
      public._t_avisos(v_job, array[v_coord, v_com])),
    '280.00|0 1 | 280.00 | O cliente aprovou a mudança no pedido: o valor do job mudou.');
  if v_fin is not null then
    perform public._t_igual('retirada aprovada: o financeiro é avisado',
      (select count(*)::text from public.avisos where job_id = v_job and tipo = 'job_valor_mudou' and pessoa_id = v_fin),
      '1');
  end if;

  -- 12.5 Pago sem nota (T-168; decisão de 14/12): mudar o valor é recusado ao aprovar, ao guardar e ao tirar, com a
  -- frase própria; com a baixa estornada e o recebimento em vigor, volta a frase da M13.
  v_job := public._t_job_b4(v_n + 7, v_cli, v_com);
  v_orc := public._t_orc_do(v_job);
  v_ped := public._t_com_arquivo(public._t_pedido(v_orc), gen_random_uuid());
  perform public._t_como('comercial');
  v_res := public.guardar_mudanca_do_job(v_job, v_ped, 350, public._t_ver(v_orc));
  reset role;
  v_m := (v_res ->> 'mudanca_id')::uuid;
  insert into public.recebimentos (job_id, valor, moeda, data, forma_pagamento)
    values (v_job, 300, 'BRL', current_date, 'boleto') returning id into v_rec;
  insert into public.baixas_sem_nota (job_id, recebimento_id, criado_por) values (v_job, v_rec, v_quem)
    returning id into v_baixa;
  perform public._t_como('comercial');
  perform public._t_erra(public._t_aprova(v_m, '[]', 350, public._t_mver(v_m)),
    'Este job foi pago sem nota. Por enquanto, a mudança de valor desse job não é feita pelo sistema: fale com o financeiro.');
  perform public._t_erra(format(
    'select public.guardar_mudanca_do_job(%L, %L::jsonb, 360, %L::timestamptz, %L::timestamptz)',
    v_job, v_ped, public._t_ver(v_orc), public._t_mver(v_m)), 'Este job foi pago sem nota');
  v_res := public.estrutura_do_job_para_mudanca(v_job);
  reset role;
  perform public._t_igual('estrutura: pago sem nota', public._t_jb(v_res -> 'pago_sem_nota'), 'sim');
  update public.baixas_sem_nota set estornado_em = now(), estornado_por = v_coord, motivo_estorno = 'teste'
  where id = v_baixa;
  perform public._t_como('comercial');
  perform public._t_erra(public._t_aprova(v_m, '[]', 350, public._t_mver(v_m)),
    'Este job já tem nota emitida ou pagamento registrado.');
  v_res := public.estrutura_do_job_para_mudanca(v_job);
  reset role;
  perform public._t_igual('estrutura: baixa estornada não conta', public._t_jb(v_res -> 'pago_sem_nota'), 'nao');
  perform public._t_igual('recusas do valor não gravam',
    concat_ws('|', (select situacao::text from public.job_mudancas where id = v_m),
      (select orcamento_aprovado ->> 'valor' from public.jobs where id = v_job)), 'aguardando|300.00');

  v_job := public._t_job_b4(v_n + 8, v_cli, v_com);
  v_orc := public._t_orc_do(v_job);  v_s1 := public._t_s1(v_job);
  insert into public.recebimentos (job_id, valor, moeda, data, forma_pagamento)
    values (v_job, 300, 'BRL', current_date, 'boleto') returning id into v_rec;
  insert into public.baixas_sem_nota (job_id, recebimento_id, criado_por) values (v_job, v_rec, v_quem);
  v_ver := public._t_ver(v_orc);
  v_ped := public._t_pedido_sem(v_orc, array[public._t_arq(v_s1, 0)]);
  perform public._t_como('comercial');
  perform public._t_erra(public._t_tira(v_job, public._t_alvo('arquivo', public._t_arq(v_s1, 0)), v_ped, 250, null, v_ver),
    'Este job foi pago sem nota. Por enquanto, a mudança de valor desse job não é feita pelo sistema: fale com o financeiro.');
  v_res := public.retirar_do_job(v_job, public._t_alvo('arquivo', public._t_arq(v_s1, 0)), v_ped, 300, null, v_ver);
  reset role;
  perform public._t_igual('pago sem nota: tirar com o valor igual passa (aprovada)', v_res ->> 'situacao', 'aprovada');

  -- 12.6 Parcelas que passam do valor novo: recusado (corrigir no Financeiro); nada muda.
  v_job := public._t_job_b4(v_n + 9, v_cli, v_com);
  v_orc := public._t_orc_do(v_job);  v_s1 := public._t_s1(v_job);
  insert into public.job_parcelas (job_id, numero, dias, valor) values (v_job, 1, 30, 200), (v_job, 2, 60, 100);
  perform public._t_como('comercial');
  v_res := public.retirar_do_job(v_job, public._t_alvo('arquivo', public._t_arq(v_s1, 1)),
    public._t_pedido_sem(v_orc, array[public._t_arq(v_s1, 1)]), 150, null, public._t_ver(v_orc));
  v_m := (v_res ->> 'mudanca_id')::uuid;
  perform public._t_erra(public._t_aprova(v_m, '[]', 150, public._t_mver(v_m)),
    'As parcelas combinadas passam do valor novo: corrija as parcelas no Financeiro do job.');
  reset role;
  perform public._t_igual('parcelas que passam: nada muda',
    concat_ws('|', (select situacao::text from public.job_mudancas where id = v_m),
      (select string_agg(numero || ':' || valor, ',' order by numero) from public.job_parcelas
       where job_id = v_job and substituida_em is null)), 'aguardando|1:200.00,2:100.00');

  -- 12.7 Mudança descartada; pedido mudado depois de guardar (PT409).
  v_job := public._t_job_b4(v_n + 10, v_cli, v_com);
  v_orc := public._t_orc_do(v_job);
  perform public._t_como('comercial');
  v_res := public.guardar_mudanca_do_job(v_job, public._t_com_arquivo(public._t_pedido(v_orc), gen_random_uuid()), 350,
    public._t_ver(v_orc));
  v_m := (v_res ->> 'mudanca_id')::uuid;
  perform public.descartar_mudanca_do_job(v_m, (v_res ->> 'atualizado_em')::timestamptz, 300);
  perform public._t_erra(public._t_aprova(v_m, '[]', 350, public._t_mver(v_m)), 'Esta mudança foi descartada.');
  reset role;
  v_job := public._t_job_b4(v_n + 11, v_cli, v_com);
  v_orc := public._t_orc_do(v_job);
  perform public._t_como('comercial');
  v_res := public.guardar_mudanca_do_job(v_job, public._t_com_arquivo(public._t_pedido(v_orc), gen_random_uuid()), 350,
    public._t_ver(v_orc));
  reset role;
  v_m := (v_res ->> 'mudanca_id')::uuid;
  update public.job_mudancas set orcamento_versao = orcamento_versao - interval '1 day' where id = v_m;
  perform public._t_como('comercial');
  perform public._t_erra(public._t_aprova(v_m, '[]', 350, public._t_mver(v_m)),
    'O pedido mudou depois de guardar a mudança: abra e guarde de novo.');
  reset role;

  -- 12.8 Páginas da formatação com seleção de páginas (revisão B4 (2), item 1): o certificado com editoração tinha 9
  -- páginas = 3 (págs. 1-3 de um arquivo de 4) + 6; sai o de 6: só 3 é aceito (a soma dos que ficam, com a seleção).
  v_orc := public._t_orc(v_cli, v_com);
  v_s1 := public._t_serv(v_orc, 0, 'simples', array['es'], 1);
  v_s2 := public._t_serv(v_orc, 1, 'certificada', array['fr'], 2);
  update public.orcamento_item_arquivos set paginas = 4, selecao_paginas = '1-3' where item_id = v_s2 and ordem = 0;
  update public.orcamento_item_arquivos set paginas = 6 where item_id = v_s2 and ordem = 1;
  update public.orcamento_itens set formatacao = 'editoracao', paginas = 9 where id = v_s2;
  v_job := public._t_job_de(v_n + 12, v_orc);
  perform public._t_et(v_job, v_s1, public._t_dest(v_s1, 0), 1, 'TRD');
  perform public._t_et(v_job, v_s2, public._t_dest(v_s2, 0), 2, 'TRD');
  v_ver := public._t_ver(v_orc);
  v_ped := public._t_pedido_sem(v_orc, array[public._t_arq(v_s2, 1)]);
  perform public._t_como('coordenacao');
  perform public._t_erra(public._t_tira(v_job, public._t_alvo('arquivo', public._t_arq(v_s2, 1)),
    jsonb_set(v_ped, '{opcoes,0,itens,1,paginas}', '4'), 200, null, v_ver),
    'A retirada só tira: as páginas da formatação seguem as dos arquivos que ficam.');
  perform public.retirar_do_job(v_job, public._t_alvo('arquivo', public._t_arq(v_s2, 1)),
    jsonb_set(v_ped, '{opcoes,0,itens,1,paginas}', '3'), 200, null, v_ver);
  reset role;
  perform public._t_igual('páginas pela seleção dos arquivos que ficam',
    (select paginas::text from public.orcamento_itens where id = v_s2), '3');

  set constraints all immediate;
end $b5$;

-- 13. Revisão B5 (20261215020000): cabeçalho só de preço; "Disponível para liberar" desfeito por serviço novo; etapa
-- repetida; manter o valor (pergunta 1, provisório); "Cliente aprovou" com stand by, cancelado, desfeito e liberado.
do $b5r$
declare
  v_coord uuid;  v_com uuid;  v_fin uuid;
  v_cli uuid := gen_random_uuid();
  v_n integer := 998700;
  v_orc uuid;  v_job uuid;  v_s1 uuid;  v_s3 uuid;  v_dpt uuid;  v_dde uuid;  v_a3 uuid;
  v_ped jsonb;  v_ruim jsonb;  v_res jsonb;  v_m uuid;  v_txt text;  v_cond text;  v_doc text;  v_rec uuid;
begin
  set constraints all deferred;
  select id into v_coord from public.pessoas where id_legado = 'rls:coordenacao';
  select id into v_com from public.pessoas where id_legado = 'rls:comercial';
  select id into v_fin from public.pessoas where id_legado = 'rls:financeiro';
  insert into public.clientes (id, nome, tipo) values (v_cli, 'T162 B5R Cliente', 'pj');

  perform public._t_igual('B5R: manter o valor executa authenticated; anon não; a interna do cabeçalho, ninguém',
    concat_ws(' ',
      public._t_s(has_function_privilege('authenticated', 'public.manter_valor_da_mudanca(uuid, text, timestamptz)',
        'execute')),
      public._t_s(has_function_privilege('anon', 'public.manter_valor_da_mudanca(uuid, text, timestamptz)', 'execute')),
      public._t_s(has_function_privilege('authenticated', 'public.mudanca_cabecalho_fora_do_preco(jsonb, jsonb)',
        'execute'))),
    'sim nao nao');

  -- 13.1 Cabeçalho (revisão B5, item 1): com um arquivo a mais, trocar a condição de pagamento, o documento fiscal ou a
  -- observação é recusado ao guardar; desconto (preço) passa. No "Cliente aprovou", a mesma recusa de novo, para a
  -- mudança que chegasse por outro caminho.
  v_job := public._t_job_b4(v_n + 1, v_cli, v_com);
  v_orc := public._t_orc_do(v_job);
  select coalesce(condicao_pagamento, '-'), documento_fiscal::text into v_cond, v_doc from public.orcamentos where id = v_orc;
  v_ped := public._t_com_arquivo(public._t_pedido(v_orc), gen_random_uuid());
  perform public._t_como('comercial');
  perform public._t_erra(format('select public.guardar_mudanca_do_job(%L, %L::jsonb, 300, %L::timestamptz)', v_job,
    v_ped || jsonb_build_object('condicao_pagamento', case when v_cond = 'd306090' then 'd30' else 'd306090' end),
    public._t_ver(v_orc)), 'Na mudança do pedido só entram arquivo, idioma, serviço e preço.');
  perform public._t_erra(format('select public.guardar_mudanca_do_job(%L, %L::jsonb, 300, %L::timestamptz)', v_job,
    v_ped || jsonb_build_object('documento_fiscal', case when v_doc = 'sem' then 'nf' else 'sem' end),
    public._t_ver(v_orc)), 'Na mudança do pedido só entram arquivo, idioma, serviço e preço.');
  perform public._t_erra(format('select public.guardar_mudanca_do_job(%L, %L::jsonb, 300, %L::timestamptz)', v_job,
    v_ped || '{"obs": "outra observação"}'::jsonb, public._t_ver(v_orc)),
    'Na mudança do pedido só entram arquivo, idioma, serviço e preço.');
  v_res := public.guardar_mudanca_do_job(v_job, v_ped || '{"desconto_pct": 10}'::jsonb, 270, public._t_ver(v_orc));
  v_m := (v_res ->> 'mudanca_id')::uuid;
  perform public.aprovar_mudanca_do_job(v_m, '[]', 270, public._t_mver(v_m));
  reset role;
  perform public._t_igual('desconto entra; a condição e o documento fiscal ficam',
    (select concat_ws(' ', desconto_pct, coalesce(condicao_pagamento, '-'), documento_fiscal)
     from public.orcamentos where id = v_orc),
    concat_ws(' ', '10.00', v_cond, v_doc));
  -- Mudança gravada sem passar por guardar (dono do banco), com o documento fiscal trocado: o aprovar recusa.
  v_job := public._t_job_b4(v_n + 2, v_cli, v_com);
  v_orc := public._t_orc_do(v_job);
  v_ruim := public._t_com_arquivo(public._t_pedido(v_orc), gen_random_uuid()) || '{"documento_fiscal": "sem"}'::jsonb;
  insert into public.job_mudancas (job_id, valor_de, valor_para, proposta, orcamento_versao)
    values (v_job, 300, 300, v_ruim, public._t_ver(v_orc)) returning id into v_m;
  perform public._t_como('comercial');
  perform public._t_erra(public._t_aprova(v_m, '[]', 300, public._t_mver(v_m)),
    'Na mudança do pedido só entram arquivo, idioma, serviço e preço.');
  reset role;
  perform public._t_igual('aprovar recusado não grava', concat_ws('|',
    (select documento_fiscal::text from public.orcamentos where id = v_orc),
    (select situacao::text from public.job_mudancas where id = v_m)), 'nf|aguardando');

  -- 13.2 Job "Disponível para liberar" e apostilamento a mais (serviço novo sem etapa): o "Cliente aprovou" tira a marca.
  v_job := public._t_job_b4(v_n + 3, v_cli, v_com);
  v_orc := public._t_orc_do(v_job);
  v_s3 := gen_random_uuid();  v_dde := gen_random_uuid();  v_a3 := gen_random_uuid();
  v_ped := public._t_com_servico(public._t_pedido(v_orc), v_s3, v_dde, v_a3);
  v_ped := jsonb_set(jsonb_set(v_ped, '{opcoes,0,itens,2,servico}', '"apostilamento"'), '{opcoes,0,itens,2,destinos}', '[]');
  update public.jobs set pronto_em = now(), pronto_por = v_coord where id = v_job;
  perform public._t_como('comercial');
  v_res := public.guardar_mudanca_do_job(v_job, v_ped, 500, public._t_ver(v_orc));
  v_m := (v_res ->> 'mudanca_id')::uuid;
  v_res := public.aprovar_mudanca_do_job(v_m, '[]', 500, public._t_mver(v_m));
  reset role;
  perform public._t_igual('apostilamento novo: sem etapa e o job deixa de estar disponível para liberar',
    concat_ws('|', v_res ->> 'etapas_criadas',
      (select concat_ws(' ', public._t_s(pronto_em is null), public._t_s(pronto_por is null)) from public.jobs
       where id = v_job)),
    '0|sim sim');

  -- 13.3 A mesma etapa repetida no envio é recusada.
  v_job := public._t_job_b4(v_n + 4, v_cli, v_com);
  v_orc := public._t_orc_do(v_job);  v_s1 := public._t_s1(v_job);
  v_dpt := gen_random_uuid();
  perform public._t_como('comercial');
  v_res := public.guardar_mudanca_do_job(v_job, public._t_com_idioma(public._t_pedido(v_orc), v_dpt, 'pt'), 300,
    public._t_ver(v_orc));
  v_m := (v_res ->> 'mudanca_id')::uuid;
  perform public._t_erra(public._t_aprova(v_m, jsonb_build_array(public._t_etp(v_s1, v_dpt, 'TRD', 1, v_s1),
    public._t_etp(v_s1, v_dpt, 'TRD', 1, v_s1)), 300, public._t_mver(v_m)), 'Dados inválidos (etapas).');
  reset role;

  -- 13.4 Manter o valor (pergunta 1, provisório): retirada aguardando o cliente e, depois, um sinal recebido.
  v_job := public._t_job_b4(v_n + 5, v_cli, v_com);
  v_orc := public._t_orc_do(v_job);  v_s1 := public._t_s1(v_job);
  insert into public.job_parcelas (job_id, numero, dias, valor) values (v_job, 1, 30, 100), (v_job, 2, 60, 200);
  perform public._t_como('comercial');
  v_res := public.retirar_do_job(v_job, public._t_alvo('arquivo', public._t_arq(v_s1, 1)),
    public._t_pedido_sem(v_orc, array[public._t_arq(v_s1, 1)]), 280, null, public._t_ver(v_orc));
  reset role;
  v_m := (v_res ->> 'mudanca_id')::uuid;
  insert into public.recebimentos (job_id, valor, moeda, data, forma_pagamento)
    values (v_job, 100, 'BRL', current_date, 'boleto') returning id into v_rec;
  -- Sem saída antes: o "Cliente aprovou" é recusado pela M13.
  perform public._t_como('coordenacao');
  perform public._t_erra(public._t_aprova(v_m, '[]', 280, public._t_mver(v_m)),
    'Este job já tem nota emitida ou pagamento registrado.');
  reset role;
  -- Só a coordenação.
  foreach v_txt in array array['comercial', 'financeiro', 'executor', 'inativo'] loop
    if v_txt = 'financeiro' and v_fin is null then
      continue;
    end if;
    perform public._t_como(v_txt);
    perform public._t_erra(format('select public.manter_valor_da_mudanca(%L, %L, %L::timestamptz)', v_m, 'motivo',
      public._t_mver(v_m)), '[42501]');
    reset role;
  end loop;
  perform public._t_como('coordenacao');
  perform public._t_erra(format('select public.manter_valor_da_mudanca(%L, %L, %L::timestamptz)', v_m, '   ',
    public._t_mver(v_m)), 'Informe o motivo para manter o valor.');
  perform public._t_erra(format('select public.manter_valor_da_mudanca(%L, %L, %L::timestamptz)', gen_random_uuid(),
    'motivo', public._t_mver(v_m)), 'Mudança não encontrada.');
  perform public._t_erra(format('select public.manter_valor_da_mudanca(%L, %L, %L::timestamptz)', v_m, 'motivo',
    public._t_mver(v_m) - interval '1 day'), '[PT409]');
  v_res := public.manter_valor_da_mudanca(v_m, 'cliente já pagou o sinal', public._t_mver(v_m));
  perform public._t_erra(format('select public.manter_valor_da_mudanca(%L, %L, %L::timestamptz)', v_m, 'motivo',
    public._t_mver(v_m)), 'Esta mudança já foi aprovada.');
  reset role;
  perform public._t_igual('manter o valor: aprovada com o valor de antes e o motivo; a cópia fica no valor de antes',
    concat_ws('|', v_res ->> 'valor',
      (select concat_ws(' ', situacao, valor_para, etapas_criadas, public._t_s(aprovada_por = v_coord))
       from public.job_mudancas where id = v_m),
      (select valor_mantido_motivo from public.job_mudancas where id = v_m),
      (select concat_ws(' ', orcamento_aprovado ->> 'valor', public._t_s(orcamento_aprovado ->> 'mudanca_id' = v_m::text))
       from public.jobs where id = v_job)),
    '300.00|aprovada 300.00 0 sim|cliente já pagou o sinal|300.00 sim');
  perform public._t_igual('manter o valor: nada financeiro muda; aviso ao financeiro, sem valor',
    concat_ws('|',
      (select string_agg(numero || ':' || valor, ',' order by numero) from public.job_parcelas
       where job_id = v_job and substituida_em is null),
      (select count(*) from public.job_parcelas where job_id = v_job and substituida_em is not null),
      (select public._t_s(estornado_em is null) from public.recebimentos where id = v_rec),
      public._t_avisos(v_job, array[coalesce(v_fin, v_coord), v_coord])),
    case when v_fin is null
      then '1:100.00,2:200.00|0|sim|0 0 | sem valor | sem aviso'
      else '1:100.00,2:200.00|0|sim|1 0 | sem valor | A coordenação fechou a mudança no pedido mantendo o valor do job '
           || '(havia pagamento ou nota). Motivo: cliente já pagou o sinal' end);
  -- O job sai do beco: sem mudança aguardando, liberar não é mais recusado pela M16.
  update public.jobs set liberado_em = now() where id = v_job;
  perform public._t_igual('manter o valor: o job libera', (select public._t_s(liberado_em is not null) from public.jobs
    where id = v_job), 'sim');

  -- Nada impede o valor novo (sem pagamento nem nota): é "Cliente aprovou".
  v_job := public._t_job_b4(v_n + 6, v_cli, v_com);
  v_orc := public._t_orc_do(v_job);  v_s1 := public._t_s1(v_job);
  perform public._t_como('coordenacao');
  v_res := public.retirar_do_job(v_job, public._t_alvo('arquivo', public._t_arq(v_s1, 1)),
    public._t_pedido_sem(v_orc, array[public._t_arq(v_s1, 1)]), 280, null, public._t_ver(v_orc));
  v_m := (v_res ->> 'mudanca_id')::uuid;
  perform public._t_erra(format('select public.manter_valor_da_mudanca(%L, %L, %L::timestamptz)', v_m, 'motivo',
    public._t_mver(v_m)), 'Nada impede o valor novo: marque ''Cliente aprovou''.');
  reset role;
  -- Arquivo a mais aguardando: descartar antes.
  v_job := public._t_job_b4(v_n + 7, v_cli, v_com);
  v_orc := public._t_orc_do(v_job);
  perform public._t_como('comercial');
  v_res := public.guardar_mudanca_do_job(v_job, public._t_com_arquivo(public._t_pedido(v_orc), gen_random_uuid()), 350,
    public._t_ver(v_orc));
  reset role;
  v_m := (v_res ->> 'mudanca_id')::uuid;
  insert into public.recebimentos (job_id, valor, moeda, data, forma_pagamento)
    values (v_job, 100, 'BRL', current_date, 'boleto');
  perform public._t_como('coordenacao');
  perform public._t_erra(format('select public.manter_valor_da_mudanca(%L, %L, %L::timestamptz)', v_m, 'motivo',
    public._t_mver(v_m)), 'Esta mudança tem arquivo a mais aguardando o cliente');
  reset role;
  -- O motivo só vale com o valor de antes.
  perform public._t_erra(format(
    'insert into public.job_mudancas (job_id, valor_de, valor_para, valor_mantido_motivo) values (%L, 300, 280, ''x'')',
    public._t_job_b4(v_n + 8, v_cli, v_com)), 'job_mudancas_valor_mantido');

  -- 13.5 "Cliente aprovou" e o estado do job: stand by não impede; cancelar e desfazer a aprovação descartam a mudança
  -- (M16), então o aprovar recusa com "foi descartada"; liberar com a mudança aguardando é recusado (M16), então o job
  -- liberado nunca tem mudança aguardando.
  v_job := public._t_job_b4(v_n + 9, v_cli, v_com);
  v_orc := public._t_orc_do(v_job);
  perform public._t_como('comercial');
  v_res := public.guardar_mudanca_do_job(v_job, public._t_com_arquivo(public._t_pedido(v_orc), gen_random_uuid()), 350,
    public._t_ver(v_orc));
  reset role;
  v_m := (v_res ->> 'mudanca_id')::uuid;
  insert into public.standby_periodos (job_id, inicio, motivo) values (v_job, current_date, 'cliente pediu para parar');
  perform public._t_como('comercial');
  v_res := public.aprovar_mudanca_do_job(v_m, '[]', 350, public._t_mver(v_m));
  reset role;
  perform public._t_igual('stand by: aprova', (select situacao::text from public.job_mudancas where id = v_m), 'aprovada');

  v_job := public._t_job_b4(v_n + 10, v_cli, v_com);
  v_orc := public._t_orc_do(v_job);
  perform public._t_como('comercial');
  v_res := public.guardar_mudanca_do_job(v_job, public._t_com_arquivo(public._t_pedido(v_orc), gen_random_uuid()), 350,
    public._t_ver(v_orc));
  reset role;
  v_m := (v_res ->> 'mudanca_id')::uuid;
  update public.jobs set cancelado_em = now(), motivo_cancelamento = 'teste' where id = v_job;
  perform public._t_como('comercial');
  perform public._t_erra(public._t_aprova(v_m, '[]', 350, public._t_mver(v_m)), 'Esta mudança foi descartada.');
  reset role;

  v_job := public._t_job_b4(v_n + 11, v_cli, v_com);
  v_orc := public._t_orc_do(v_job);
  perform public._t_como('comercial');
  v_res := public.guardar_mudanca_do_job(v_job, public._t_com_arquivo(public._t_pedido(v_orc), gen_random_uuid()), 350,
    public._t_ver(v_orc));
  reset role;
  v_m := (v_res ->> 'mudanca_id')::uuid;
  perform public._t_erra(format('update public.jobs set liberado_em = now() where id = %L', v_job),
    'Há uma mudança no pedido aguardando o cliente');
  perform public._t_como('coordenacao');
  perform public.desfazer_aprovacao(v_job);
  reset role;
  perform public._t_como('comercial');
  perform public._t_erra(public._t_aprova(v_m, '[]', 350, public._t_mver(v_m)), 'Esta mudança foi descartada.');
  reset role;
  perform public._t_igual('desfeito: a mudança foi descartada pelo job',
    public._t_mudancas(v_job), 'descartada|Aprovação desfeita.|true');

  set constraints all immediate;
end $b5r$;

-- 14. Revisão B5 (2), item 1 (20261215030000): a mudança aplicada só leva para o job o que ela mudou. O pedido aprovado
-- regravado pelo banco com outra condição de pagamento e "sem nota", e o cliente que virou pessoa física, não entram na
-- cópia congelada do job quando uma retirada de mesmo valor (aprovada na hora) troca a cópia.
do $c1$
declare
  v_com uuid;
  v_cli uuid := gen_random_uuid();
  v_orc uuid;  v_job uuid;  v_s1 uuid;  v_res jsonb;  v_cond text;  v_doc text;  v_cond2 text;
begin
  set constraints all deferred;
  select id into v_com from public.pessoas where id_legado = 'rls:comercial';
  insert into public.clientes (id, nome, tipo) values (v_cli, 'T162 C1 Cliente', 'pj');
  v_job := public._t_job_b4(998801, v_cli, v_com);
  v_orc := public._t_orc_do(v_job);  v_s1 := public._t_s1(v_job);
  select coalesce(orcamento_aprovado -> 'orcamento' ->> 'condicao_pagamento', '-'),
         orcamento_aprovado -> 'orcamento' ->> 'documento_fiscal'
    into v_cond, v_doc from public.jobs where id = v_job;
  v_cond2 := case when v_cond = 'd306090' then 'd30' else 'd306090' end;
  update public.orcamentos
    set condicao_pagamento = v_cond2, documento_fiscal = case when v_doc = 'sem' then 'nf' else 'sem' end::public.documento_fiscal
    where id = v_orc;
  update public.clientes set tipo = 'pf' where id = v_cli;

  perform public._t_como('comercial');
  v_res := public.retirar_do_job(v_job, public._t_alvo('arquivo', public._t_arq(v_s1, 1)),
    public._t_pedido_sem(v_orc, array[public._t_arq(v_s1, 1)]), 300, null, public._t_ver(v_orc));
  reset role;
  perform public._t_igual('C1: retirada de mesmo valor aprovada na hora',
    (select situacao::text from public.job_mudancas where id = (v_res ->> 'mudanca_id')::uuid), 'aprovada');
  perform public._t_igual('C1: a cópia troca (arquivo sai), mas condição, documento fiscal e cliente ficam os de antes',
    (select concat_ws('|',
       public._t_s(orcamento_aprovado ->> 'mudanca_id' = v_res ->> 'mudanca_id'),
       (select jsonb_array_length(i -> 'arquivos') from jsonb_array_elements(orcamento_aprovado #> '{opcoes,0,itens}') i
        where i ->> 'id' = v_s1::text),
       coalesce(orcamento_aprovado -> 'orcamento' ->> 'condicao_pagamento', '-'),
       orcamento_aprovado -> 'orcamento' ->> 'documento_fiscal',
       orcamento_aprovado -> 'cliente' ->> 'tipo')
     from public.jobs where id = v_job),
    concat_ws('|', 'sim', '1', v_cond, v_doc, 'pj'));

  set constraints all immediate;
end $c1$;

-- 15. Revisão C1, item 1 (20261215040000): serviço a mais em pedido de um serviço respondido com "Sim" ("Todos os
-- arquivos terão o mesmo serviço e o mesmo par de idiomas?"). A mudança passa a resposta para "Não" e acrescenta o
-- serviço; a volta (de "Não" para "Sim") e o "Sim" que vira vazio continuam recusados.
do $c1b$
declare
  v_com uuid;  v_coord uuid;
  v_cli uuid := gen_random_uuid();
  v_orc uuid;  v_job uuid;  v_s1 uuid;  v_s2 uuid := gen_random_uuid();  v_d2 uuid := gen_random_uuid();
  v_a2 uuid := gen_random_uuid();  v_ped jsonb;  v_res jsonb;  v_m uuid;  v_antes jsonb;
  v_orc2 uuid;  v_job2 uuid;
begin
  set constraints all deferred;
  select id into v_com from public.pessoas where id_legado = 'rls:comercial';
  select id into v_coord from public.pessoas where id_legado = 'rls:coordenacao';
  insert into public.clientes (id, nome, tipo) values (v_cli, 'T162 C1b Cliente', 'pj');
  -- Pedido de um serviço (EN>ES, um arquivo), respondido "Sim"; job com a TRD; R$ 300,00.
  v_orc := public._t_orc(v_cli, v_com);
  v_s1 := public._t_serv(v_orc, 0, 'simples', array['es'], 1);
  update public.orcamentos set mesmo_servico_e_par = true where id = v_orc;
  v_job := public._t_job_de(998811, v_orc);
  perform public._t_et(v_job, v_s1, public._t_dest(v_s1, 0), 1, 'TRD');
  select jsonb_build_object('item', to_jsonb(i), 'destinos', (select jsonb_agg(to_jsonb(d)) from public.orcamento_item_destinos d where d.item_id = i.id))
    into v_antes from public.orcamento_itens i where i.id = v_s1;
  -- O serviço novo: cópia do serviço 1 com outros ids (EN>ES, outro arquivo).
  v_ped := public._t_pedido(v_orc);
  v_ped := jsonb_set(v_ped, '{opcoes,0,itens}', (v_ped #> '{opcoes,0,itens}') || jsonb_build_array(
    (v_ped #> '{opcoes,0,itens,0}') || jsonb_build_object('id', v_s2, 'ordem', 1,
      'destinos', jsonb_build_array((v_ped #> '{opcoes,0,itens,0,destinos,0}') || jsonb_build_object('id', v_d2)),
      'arquivos', jsonb_build_array((v_ped #> '{opcoes,0,itens,0,arquivos,0}')
        || jsonb_build_object('id', v_a2, 'nome', 'c1b.pdf')))));

  perform public._t_como('comercial');
  -- Com o "Sim" mantido ou apagado, o serviço a mais continua recusado (o "Sim" não vira vazio).
  perform public._t_erra(format('select public.guardar_mudanca_do_job(%L, %L::jsonb, 400, %L::timestamptz)', v_job,
    v_ped || '{"mesmo_servico_e_par": null}'::jsonb, public._t_ver(v_orc)), 'Na mudança do pedido só entram');
  -- "Sim" para "Não": guarda.
  v_ped := v_ped || '{"mesmo_servico_e_par": false}'::jsonb;
  v_res := public.guardar_mudanca_do_job(v_job, v_ped, 400, public._t_ver(v_orc));
  v_m := (v_res ->> 'mudanca_id')::uuid;
  reset role;
  perform public._t_igual('C1b: guardar não toca o pedido (continua "Sim", um serviço)',
    concat_ws('|', public._t_s((select mesmo_servico_e_par from public.orcamentos where id = v_orc)),
      (select count(*)::text from public.orcamento_itens i join public.orcamento_opcoes o on o.id = i.opcao_id
       where o.orcamento_id = v_orc)),
    'sim|1');

  perform public._t_como('coordenacao');
  v_res := public.aprovar_mudanca_do_job(v_m, jsonb_build_array(
    public._t_etp(v_s2, v_d2, 'TRD', 2), public._t_etp(v_s2, v_d2, 'REV', 2)), 400, public._t_mver(v_m));
  reset role;
  perform public._t_igual('C1b: "Cliente aprovou" põe o "Não" e o serviço novo no pedido e na cópia do job',
    concat_ws('|',
      (select situacao::text from public.job_mudancas where id = v_m),
      public._t_s((select mesmo_servico_e_par from public.orcamentos where id = v_orc)),
      (select count(*)::text from public.orcamento_itens i join public.orcamento_opcoes o on o.id = i.opcao_id
       where o.orcamento_id = v_orc),
      (select concat_ws(' ', orcamento_aprovado ->> 'valor',
         public._t_jb(orcamento_aprovado -> 'orcamento' -> 'mesmo_servico_e_par'),
         jsonb_array_length(orcamento_aprovado -> 'itens_aprovados'),
         orcamento_aprovado -> 'orcamento' ->> 'condicao_pagamento')
       from public.jobs where id = v_job),
      public._t_etapas(v_job)),
    'aprovada|nao|2|400.00 nao 2 d30|1 TRD es 1 | 2 TRD es 2 | 3 REV es 2');
  perform public._t_igual('C1b: o serviço aprovado e o preço dele ficam intactos',
    public._t_s((select jsonb_build_object('item', to_jsonb(i) - 'atualizado_em',
       'destinos', (select jsonb_agg(to_jsonb(d) - 'atualizado_em') from public.orcamento_item_destinos d where d.item_id = i.id))
     from public.orcamento_itens i where i.id = v_s1)
     = jsonb_build_object('item', (v_antes -> 'item') - 'atualizado_em',
         'destinos', (select jsonb_agg(d - 'atualizado_em') from jsonb_array_elements(v_antes -> 'destinos') d))),
    'sim');

  -- De "Não" para "Sim": recusado (só a passagem para "Não" entra).
  v_orc2 := public._t_orc(v_cli, v_com);
  perform public._t_serv(v_orc2, 0, 'simples', array['es'], 1);
  update public.orcamentos set mesmo_servico_e_par = false where id = v_orc2;
  v_job2 := public._t_job_de(998812, v_orc2);
  perform public._t_como('comercial');
  perform public._t_erra(format('select public.guardar_mudanca_do_job(%L, %L::jsonb, 300, %L::timestamptz)', v_job2,
    public._t_com_arquivo(public._t_pedido(v_orc2), gen_random_uuid()) || '{"mesmo_servico_e_par": true}'::jsonb,
    public._t_ver(v_orc2)), 'Na mudança do pedido só entram');
  reset role;

  set constraints all immediate;
end $c1b$;

-- 16. T-176, fatia 2 (20261216170000): ao tirar arquivo de serviço cobrado por palavras (valor por arquivo desligado,
-- com ou sem palavras gravadas em cada arquivo pela leitura dos Word), a janela manda as palavras que ficam (inteiro de
-- 1 até as de hoje). Com valor por arquivo ligado, o número solto segue recusado. O resto da regra "a retirada só tira"
-- segue.
do $t176$
declare
  v_com uuid;  v_coord uuid;
  v_cli uuid := gen_random_uuid();
  v_n integer := 998900;
  v_orc uuid;  v_job uuid;  v_s1 uuid;  v_s2 uuid;  v_ped jsonb;  v_ver timestamptz;  v_res jsonb;
begin
  set constraints all deferred;
  select id into v_com from public.pessoas where id_legado = 'rls:comercial';
  select id into v_coord from public.pessoas where id_legado = 'rls:coordenacao';
  insert into public.clientes (id, nome, tipo) values (v_cli, 'T176 Cliente', 'pj');

  -- 16.1 Tradução com 1.000 palavras e 3 arquivos Word já lidos (100, 200 e 300 palavras gravadas por arquivo), valor por
  -- arquivo desligado (o caso comum). Tirar um: 0, vazio e mais que as de hoje
  -- são recusados (o de mais, com frase própria); 600 passa, e o valor novo só vale depois do "Cliente aprovou".
  v_orc := public._t_orc(v_cli, v_com);
  v_s1 := public._t_serv(v_orc, 0, 'simples', array['es'], 3);
  v_s2 := public._t_serv(v_orc, 1, 'simples', array['pt'], 1);
  update public.orcamento_itens set palavras = 1000 where id = v_s1;
  update public.orcamento_item_arquivos set palavras = 100 * (ordem + 1) where item_id = v_s1;
  v_job := public._t_job_de(v_n + 1, v_orc);
  perform public._t_et(v_job, v_s1, public._t_dest(v_s1, 0), 1, 'TRD');
  perform public._t_et(v_job, v_s2, public._t_dest(v_s2, 0), 2, 'TRD');
  v_ver := public._t_ver(v_orc);
  v_ped := public._t_pedido_sem(v_orc, array[public._t_arq(v_s1, 2)]);
  perform public._t_como('comercial');
  perform public._t_erra(public._t_tira(v_job, public._t_alvo('arquivo', public._t_arq(v_s1, 2)),
    jsonb_set(v_ped, '{opcoes,0,itens,0,palavras}', '0'), 250, null, v_ver), 'seguem a conta do sistema');
  perform public._t_erra(public._t_tira(v_job, public._t_alvo('arquivo', public._t_arq(v_s1, 2)),
    jsonb_set(v_ped, '{opcoes,0,itens,0,palavras}', '-5'), 250, null, v_ver), 'Algum dado foi recusado');
  perform public._t_erra(public._t_tira(v_job, public._t_alvo('arquivo', public._t_arq(v_s1, 2)),
    jsonb_set(v_ped, '{opcoes,0,itens,0,palavras}', 'null'), 250, null, v_ver), 'seguem a conta do sistema');
  perform public._t_erra(public._t_tira(v_job, public._t_alvo('arquivo', public._t_arq(v_s1, 2)),
    jsonb_set(v_ped, '{opcoes,0,itens,0,palavras}', '1001'), 250, null, v_ver),
    'As palavras que ficam não podem passar das de hoje.');
  reset role;
  perform public._t_igual('16.1 nada saiu e as palavras seguem as de antes',
    concat_ws('|', (select palavras from public.orcamento_itens where id = v_s1),
      (select count(*) from public.orcamento_item_arquivos where item_id = v_s1),
      (select count(*) from public.job_retiradas where job_id = v_job)), '1000|3|0');
  perform public._t_como('comercial');
  v_res := public.retirar_do_job(v_job, public._t_alvo('arquivo', public._t_arq(v_s1, 2)),
    jsonb_set(v_ped, '{opcoes,0,itens,0,palavras}', '600'), 250, null, v_ver);
  reset role;
  perform public._t_igual('16.1 600 palavras: o arquivo sai, o valor novo aguarda o cliente',
    concat_ws('|', (select palavras from public.orcamento_itens where id = v_s1),
      (select quantidade_arquivos from public.orcamento_itens where id = v_s1),
      (select valor from public.jobs j, lateral (select (j.orcamento_aprovado ->> 'valor')::numeric as valor) x
       where j.id = v_job),
      (select concat_ws(' ', situacao, valor_de, valor_para) from public.job_mudancas
       where id = (v_res ->> 'mudanca_id')::uuid)),
    '600|2|300.00|aguardando 300.00 250.00');

  -- 16.2 Arquivos sem palavras gravadas: mesmo número de palavras passa (o valor não baixa; quem avisa é a tela). A coordenação também pode.
  v_orc := public._t_orc(v_cli, v_com);
  v_s1 := public._t_serv(v_orc, 0, 'simples', array['es'], 3);
  v_s2 := public._t_serv(v_orc, 1, 'simples', array['pt'], 1);
  update public.orcamento_itens set palavras = 1000 where id = v_s1;
  v_job := public._t_job_de(v_n + 2, v_orc);
  perform public._t_et(v_job, v_s1, public._t_dest(v_s1, 0), 1, 'TRD');
  perform public._t_et(v_job, v_s2, public._t_dest(v_s2, 0), 2, 'TRD');
  v_ver := public._t_ver(v_orc);
  v_ped := public._t_pedido_sem(v_orc, array[public._t_arq(v_s1, 2)]);
  perform public._t_como('coordenacao');
  perform public.retirar_do_job(v_job, public._t_alvo('arquivo', public._t_arq(v_s1, 2)),
    jsonb_set(v_ped, '{opcoes,0,itens,0,palavras}', '1000'), 300, null, v_ver);
  reset role;
  perform public._t_igual('16.2 palavras iguais: grava, 2 arquivos',
    concat_ws('|', (select palavras from public.orcamento_itens where id = v_s1),
      (select count(*) from public.orcamento_item_arquivos where item_id = v_s1)), '1000|2');

  -- 16.3 Valor por arquivo ligado, com palavras por arquivo (100, 200, 300): número solto continua recusado (só a soma
  -- dos que ficam ou as de antes). Desligado, o mesmo número solto passa; passar das de hoje tem frase própria.
  v_orc := public._t_orc(v_cli, v_com);
  v_s1 := public._t_serv(v_orc, 0, 'simples', array['es'], 3);
  v_s2 := public._t_serv(v_orc, 1, 'simples', array['pt'], 1);
  update public.orcamento_itens set palavras = 600 where id = v_s1;
  update public.orcamento_item_arquivos set palavras = 100 * (ordem + 1) where item_id = v_s1;
  update public.orcamentos set valor_por_arquivo = true where id = v_orc;
  v_job := public._t_job_de(v_n + 3, v_orc);
  perform public._t_et(v_job, v_s1, public._t_dest(v_s1, 0), 1, 'TRD');
  perform public._t_et(v_job, v_s2, public._t_dest(v_s2, 0), 2, 'TRD');
  v_ver := public._t_ver(v_orc);
  v_ped := public._t_pedido_sem(v_orc, array[public._t_arq(v_s1, 2)]);
  perform public._t_como('coordenacao');
  perform public._t_erra(public._t_tira(v_job, public._t_alvo('arquivo', public._t_arq(v_s1, 2)),
    jsonb_set(v_ped, '{opcoes,0,itens,0,palavras}', '250'), 250, null, v_ver), 'seguem a conta do sistema');
  reset role;
  v_orc := public._t_orc(v_cli, v_com);
  v_s1 := public._t_serv(v_orc, 0, 'simples', array['es'], 3);
  v_s2 := public._t_serv(v_orc, 1, 'simples', array['pt'], 1);
  update public.orcamento_itens set palavras = 600 where id = v_s1;
  update public.orcamento_item_arquivos set palavras = 100 * (ordem + 1) where item_id = v_s1;
  v_job := public._t_job_de(v_n + 5, v_orc);
  perform public._t_et(v_job, v_s1, public._t_dest(v_s1, 0), 1, 'TRD');
  perform public._t_et(v_job, v_s2, public._t_dest(v_s2, 0), 2, 'TRD');
  v_ver := public._t_ver(v_orc);
  v_ped := public._t_pedido_sem(v_orc, array[public._t_arq(v_s1, 2)]);
  perform public._t_como('coordenacao');
  perform public._t_erra(public._t_tira(v_job, public._t_alvo('arquivo', public._t_arq(v_s1, 2)),
    jsonb_set(v_ped, '{opcoes,0,itens,0,palavras}', '601'), 250, null, v_ver),
    'As palavras que ficam não podem passar das de hoje.');
  perform public.retirar_do_job(v_job, public._t_alvo('arquivo', public._t_arq(v_s1, 2)),
    jsonb_set(v_ped, '{opcoes,0,itens,0,palavras}', '400'), 250, null, v_ver);
  reset role;
  perform public._t_igual('16.3 valor por arquivo desligado: 400 palavras aceitas',
    concat_ws('|', (select palavras from public.orcamento_itens where id = v_s1),
      (select count(*) from public.orcamento_item_arquivos where item_id = v_s1)), '400|2');

  -- 16.4 Nota ou recebimento em vigor: com o valor mudando, recusa antes de gravar (M13); nada fica gravado.
  v_orc := public._t_orc(v_cli, v_com);
  v_s1 := public._t_serv(v_orc, 0, 'simples', array['es'], 3);
  v_s2 := public._t_serv(v_orc, 1, 'simples', array['pt'], 1);
  update public.orcamento_itens set palavras = 1000 where id = v_s1;
  v_job := public._t_job_de(v_n + 4, v_orc);
  perform public._t_et(v_job, v_s1, public._t_dest(v_s1, 0), 1, 'TRD');
  perform public._t_et(v_job, v_s2, public._t_dest(v_s2, 0), 2, 'TRD');
  insert into public.recebimentos (job_id, valor, moeda, data, forma_pagamento)
    values (v_job, 100, 'BRL', current_date, 'boleto');
  v_ver := public._t_ver(v_orc);
  v_ped := public._t_pedido_sem(v_orc, array[public._t_arq(v_s1, 2)]);
  perform public._t_como('coordenacao');
  perform public._t_erra(public._t_tira(v_job, public._t_alvo('arquivo', public._t_arq(v_s1, 2)),
    jsonb_set(v_ped, '{opcoes,0,itens,0,palavras}', '600'), 250, null, v_ver),
    'Este job já tem nota emitida ou pagamento registrado.');
  reset role;
  perform public._t_igual('16.4 nada gravado',
    concat_ws('|', (select palavras from public.orcamento_itens where id = v_s1),
      (select count(*) from public.orcamento_item_arquivos where item_id = v_s1)), '1000|3');

  set constraints all immediate;
end $t176$;

-- 17. T-196, entrega B (20261230180000): tirar um arquivo baixa as palavras de tudo que o usa no job (a outra etapa da
-- versão dupla, o "+ idioma" e o "mesmo arquivo"), e o que já foi feito no outro idioma também segura a retirada.
-- O pedido sem um arquivo, com as palavras de cada serviço da opção 1 (na ordem) informadas.
create function public._t_palavras(p_ped jsonb, p_palavras integer[]) returns jsonb language plpgsql immutable as $$
begin
  for n in 1 .. cardinality(p_palavras) loop
    p_ped := jsonb_set(p_ped, array['opcoes', '0', 'itens', (n - 1)::text, 'palavras'], coalesce(to_jsonb(p_palavras[n]), 'null'));
  end loop;
  return p_ped;
end $$;
-- As palavras de cada serviço do orçamento, na ordem, e quantos arquivos há.
create function public._t_ficou(p_orc uuid) returns text language sql security definer set search_path = public as $$
  select string_agg(coalesce(i.palavras::text, '-'), ' ' order by o.numero, i.ordem) || '|'
    || (select count(*) from public.orcamento_item_arquivos a join public.orcamento_itens x on x.id = a.item_id
        join public.orcamento_opcoes y on y.id = x.opcao_id where y.orcamento_id = p_orc)
  from public.orcamento_itens i join public.orcamento_opcoes o on o.id = i.opcao_id where o.orcamento_id = p_orc
$$;
grant execute on function public._t_palavras(jsonb, integer[]) to public;

do $t196b$
declare
  v_com uuid;  v_coord uuid;  v_exec uuid;
  v_cli uuid := gen_random_uuid();
  v_n integer := 998920;
  v_orc uuid;  v_job uuid;  v_s1 uuid;  v_s2 uuid;  v_s3 uuid;  v_s4 uuid;  v_arq uuid;  v_m uuid;  v_op uuid;
  v_ped jsonb;  v_ver timestamptz;  v_res jsonb;  v_grupo uuid;  v_quem text;
  v_segue constant text := 'A retirada só tira: as palavras, a quantidade de arquivos e a duração dos vídeos do serviço seguem a conta do sistema.';
  v_passa constant text := 'As palavras que ficam não podem passar das de hoje.';
  v_outro constant text := 'A retirada só tira: preço, idioma ou outro dado do pedido não muda junto.';
  v_pag constant text := 'A retirada só tira: as páginas da formatação seguem as dos arquivos que ficam.';
begin
  set constraints all deferred;
  select id into v_com from public.pessoas where id_legado = 'rls:comercial';
  select id into v_coord from public.pessoas where id_legado = 'rls:coordenacao';
  select id into v_exec from public.pessoas where id_legado = 'rls:executor';
  insert into public.clientes (id, nome, tipo) values (v_cli, 'T196 Cliente', 'pj');
  perform public._t_igual('17.0 as funções internas seguem fechadas; "Tirar do job" segue aberto a quem tem login',
    concat_ws('|',
      public._t_s(has_function_privilege('authenticated', 'public.mudanca_bloco_do_item(uuid, uuid)', 'execute')),
      public._t_s(has_function_privilege('service_role', 'public.mudanca_bloco_do_item(uuid, uuid)', 'execute')),
      public._t_s(has_function_privilege('authenticated', 'public.orcamento_gravar(jsonb, timestamptz, text)', 'execute')),
      public._t_s(has_function_privilege('anon',
        'public.retirar_do_job(uuid, jsonb, jsonb, numeric, text, timestamptz, timestamptz, jsonb)', 'execute')),
      public._t_s(has_function_privilege('authenticated',
        'public.retirar_do_job(uuid, jsonb, jsonb, numeric, text, timestamptz, timestamptz, jsonb)', 'execute'))),
    'nao|nao|nao|nao|sim');

  -- 17.1 Versão dupla (1.000 palavras em cada etapa, 3 arquivos) e um serviço à parte (500). Na etapa 2, acima das de
  -- hoje, zero, vazio e decimal recusam; no serviço que não usa o arquivo, qualquer mudança recusa. Com 600 em cada
  -- etapa, as duas baixam e o valor do job só muda no "Cliente aprovou".
  v_orc := public._t_orc(v_cli, v_com);
  v_s1 := public._t_serv(v_orc, 0, 'simples', array['pt'], 3);
  v_s2 := public._t_serv(v_orc, 1, 'simples', array['es'], 0);
  v_s3 := public._t_serv(v_orc, 2, 'simples', array['fr'], 1);
  v_grupo := gen_random_uuid();
  update public.orcamento_itens set palavras = 1000, dupla_grupo = v_grupo, dupla_etapa = 1 where id = v_s1;
  update public.orcamento_itens set palavras = 1000, dupla_grupo = v_grupo, dupla_etapa = 2 where id = v_s2;
  update public.orcamento_itens set palavras = 500 where id = v_s3;
  v_job := public._t_job_de(v_n + 1, v_orc);
  perform public._t_et(v_job, v_s1, public._t_dest(v_s1, 0), 1, 'TRD');
  perform public._t_et(v_job, v_s2, public._t_dest(v_s2, 0), 2, 'TRD', v_exec);
  perform public._t_et(v_job, v_s3, public._t_dest(v_s3, 0), 3, 'TRD');
  v_arq := public._t_arq(v_s1, 2);
  v_ver := public._t_ver(v_orc);
  v_ped := public._t_pedido_sem(v_orc, array[v_arq]);
  perform public._t_como('comercial');
  perform public._t_erra(public._t_tira(v_job, public._t_alvo('arquivo', v_arq),
    public._t_palavras(v_ped, array[600, 1001]), 250, null, v_ver), v_passa);
  perform public._t_erra(public._t_tira(v_job, public._t_alvo('arquivo', v_arq),
    public._t_palavras(v_ped, array[600, 0]), 250, null, v_ver), v_segue);
  perform public._t_erra(public._t_tira(v_job, public._t_alvo('arquivo', v_arq),
    public._t_palavras(v_ped, array[600, null]), 250, null, v_ver), v_segue);
  -- Decimal: a coluna é inteira e a gravação recusa.
  perform public._t_erra(public._t_tira(v_job, public._t_alvo('arquivo', v_arq),
    jsonb_set(public._t_palavras(v_ped, array[600]), '{opcoes,0,itens,1,palavras}', '600.5'), 250, null, v_ver),
    'Dados inválidos');
  perform public._t_erra(public._t_tira(v_job, public._t_alvo('arquivo', v_arq),
    public._t_palavras(v_ped, array[600, 600, 400]), 250, null, v_ver), v_outro);
  perform public._t_erra(public._t_tira(v_job, public._t_alvo('arquivo', v_arq),
    jsonb_set(public._t_palavras(v_ped, array[600, 600]), '{opcoes,0,itens,1,destinos,0,preco_unitario}', '0.05'), 250,
    null, v_ver), v_outro);
  reset role;
  perform public._t_igual('17.1 recusas: nada gravado',
    public._t_ficou(v_orc) || '|' || (select count(*) from public.job_retiradas where job_id = v_job), '1000 1000 500|4|0');
  perform public._t_como('comercial');
  v_res := public.retirar_do_job(v_job, public._t_alvo('arquivo', v_arq), public._t_palavras(v_ped, array[600, 600]), 250,
    null, v_ver);
  reset role;
  v_m := (v_res ->> 'mudanca_id')::uuid;
  perform public._t_igual('17.1 as duas etapas baixam; o valor aguarda o cliente; quem faz a etapa 2 é avisado',
    concat_ws('|', public._t_ficou(v_orc), (select orcamento_aprovado ->> 'valor' from public.jobs where id = v_job),
      (select concat_ws(' ', situacao, valor_de, valor_para) from public.job_mudancas where id = v_m),
      (select count(*) from public.avisos where job_id = v_job and tipo = 'servico_retirado' and pessoa_id = v_exec)),
    '600 600 500|3|300.00|aguardando 300.00 250.00|1');
  perform public._t_como('comercial');
  perform public.aprovar_mudanca_do_job(v_m, '[]', 250, public._t_mver(v_m));
  reset role;
  perform public._t_igual('17.1 depois do "Cliente aprovou", o valor do job é o novo',
    (select orcamento_aprovado ->> 'valor' from public.jobs where id = v_job), '250.00');

  -- 17.2 "+ idioma" com contagem própria (1.000 no inglês, 300 no alemão): cada um com a sua.
  v_orc := public._t_orc(v_cli, v_com);
  v_s1 := public._t_serv(v_orc, 0, 'simples', array['pt'], 2);
  v_s2 := public._t_serv(v_orc, 1, 'simples', array['pt'], 0);
  update public.orcamento_itens set palavras = 1000 where id = v_s1;
  update public.orcamento_itens set palavras = 300, item_origem_de_id = v_s1, idioma_origem = 'de' where id = v_s2;
  v_job := public._t_job_de(v_n + 2, v_orc);
  perform public._t_et(v_job, v_s1, public._t_dest(v_s1, 0), 1, 'TRD');
  perform public._t_et(v_job, v_s2, public._t_dest(v_s2, 0), 2, 'TRD', v_exec);
  v_arq := public._t_arq(v_s1, 1);
  v_ver := public._t_ver(v_orc);
  v_ped := public._t_pedido_sem(v_orc, array[v_arq]);
  perform public._t_como('comercial');
  perform public._t_erra(public._t_tira(v_job, public._t_alvo('arquivo', v_arq),
    public._t_palavras(v_ped, array[600, 301]), 250, null, v_ver), v_passa);
  perform public.retirar_do_job(v_job, public._t_alvo('arquivo', v_arq), public._t_palavras(v_ped, array[600, 200]), 250,
    null, v_ver);
  reset role;
  perform public._t_igual('17.2 "+ idioma": 600 e 200; quem faz o outro idioma é avisado',
    concat_ws('|', public._t_ficou(v_orc),
      (select count(*) from public.avisos where job_id = v_job and tipo = 'servico_retirado' and pessoa_id = v_exec)),
    '600 200|1|1');

  -- 17.3 O outro idioma já concluído segura a retirada; com TJ, também; começado, pede a coordenação e o motivo.
  foreach v_quem in array array['concluido', 'tj', 'comecado'] loop
    v_orc := public._t_orc(v_cli, v_com);
    v_s1 := public._t_serv(v_orc, 0, 'simples', array['pt'], 2);
    v_s2 := public._t_serv(v_orc, 1, 'simples', array['pt'], 0);
    update public.orcamento_itens set palavras = 1000 where id = v_s1;
    update public.orcamento_itens set palavras = 1000, item_origem_de_id = v_s1, idioma_origem = 'de' where id = v_s2;
    v_job := public._t_job_de(v_n + case v_quem when 'concluido' then 3 when 'tj' then 4 else 5 end, v_orc);
    perform public._t_et(v_job, v_s1, public._t_dest(v_s1, 0), 1, 'TRD');
    perform public._t_et(v_job, v_s2, public._t_dest(v_s2, 0), 2, 'TRD');
    if v_quem = 'tj' then
      insert into public.tjs (orcamento_id, item_id, destino_id, ordem, numero)
        values (v_orc, v_s2, public._t_dest(v_s2, 0), 1, 1);
    else
      update public.job_etapa_partes
      set executor_id = v_exec, iniciada_em = now(), concluida_em = case when v_quem = 'concluido' then now() end
      where id = public._t_parte(public._t_trd(v_job, 2));
    end if;
    v_arq := public._t_arq(v_s1, 1);
    v_ver := public._t_ver(v_orc);
    v_ped := public._t_palavras(public._t_pedido_sem(v_orc, array[v_arq]), array[600, 600]);
    if v_quem = 'comecado' then
      perform public._t_como('comercial');
      perform public._t_erra(public._t_tira(v_job, public._t_alvo('arquivo', v_arq), v_ped, 250, null, v_ver),
        'Este trabalho já foi começado: peça à coordenação.');
      reset role;
      perform public._t_como('coordenacao');
      perform public.retirar_do_job(v_job, public._t_alvo('arquivo', v_arq), v_ped, 250, 'cliente desistiu', v_ver);
      reset role;
      perform public._t_igual('17.3 outro idioma começado: a coordenação tira com motivo', public._t_ficou(v_orc), '600 600|1');
    else
      perform public._t_como('coordenacao');
      perform public._t_erra(public._t_tira(v_job, public._t_alvo('arquivo', v_arq), v_ped, 250, 'motivo', v_ver),
        case v_quem when 'tj' then 'Este serviço já tem TJ preenchido: não sai pelo sistema.'
          else 'Este trabalho já foi concluído: por enquanto, não sai pelo sistema.' end);
      reset role;
      perform public._t_igual('17.3 ' || v_quem || ': nada sai', public._t_ficou(v_orc), '1000 1000|2');
    end if;
  end loop;

  -- 17.4 "Mesmo arquivo" em corrente: o serviço 2 usa os arquivos do 1 e o 3 usa os do 2; o 4 tem os seus.
  v_orc := public._t_orc(v_cli, v_com);
  v_s1 := public._t_serv(v_orc, 0, 'simples', array['pt'], 2);
  v_s2 := public._t_serv(v_orc, 1, 'simples', array['es'], 0);
  v_s3 := public._t_serv(v_orc, 2, 'simples', array['fr'], 0);
  v_s4 := public._t_serv(v_orc, 3, 'simples', array['it'], 1);
  update public.orcamento_itens set palavras = 1000 where id in (v_s1, v_s2, v_s4);
  update public.orcamento_itens set palavras = 800 where id = v_s3;
  update public.orcamento_itens set mesmo_arquivo_anterior = true where id in (v_s2, v_s3);
  v_job := public._t_job_de(v_n + 6, v_orc);
  perform public._t_et(v_job, v_s1, public._t_dest(v_s1, 0), 1, 'TRD');
  perform public._t_et(v_job, v_s4, public._t_dest(v_s4, 0), 2, 'TRD');
  v_arq := public._t_arq(v_s1, 0);
  v_ver := public._t_ver(v_orc);
  v_ped := public._t_pedido_sem(v_orc, array[v_arq]);
  perform public._t_como('comercial');
  perform public._t_erra(public._t_tira(v_job, public._t_alvo('arquivo', v_arq),
    public._t_palavras(v_ped, array[600, 600, 500, 600]), 250, null, v_ver), v_outro);
  perform public.retirar_do_job(v_job, public._t_alvo('arquivo', v_arq), public._t_palavras(v_ped, array[600, 600, 500]),
    250, null, v_ver);
  reset role;
  perform public._t_igual('17.4 "mesmo arquivo": os três que usam o arquivo baixam', public._t_ficou(v_orc),
    '600 600 500 1000|2');

  -- 17.5 Valor por arquivo (100 + 200 + 300): a etapa 2, com as mesmas 600, só aceita a soma que fica (300); o
  -- "+ idioma", com contagem própria (450), aceita a que for informada.
  v_orc := public._t_orc(v_cli, v_com);
  v_s1 := public._t_serv(v_orc, 0, 'simples', array['pt'], 3);
  v_s2 := public._t_serv(v_orc, 1, 'simples', array['es'], 0);
  v_s3 := public._t_serv(v_orc, 2, 'simples', array['pt'], 0);
  v_grupo := gen_random_uuid();
  update public.orcamento_item_arquivos set palavras = 100 * (ordem + 1) where item_id = v_s1;
  update public.orcamento_itens set palavras = 600, dupla_grupo = v_grupo, dupla_etapa = 1 where id = v_s1;
  update public.orcamento_itens set palavras = 600, dupla_grupo = v_grupo, dupla_etapa = 2 where id = v_s2;
  update public.orcamento_itens set palavras = 450, item_origem_de_id = v_s1, idioma_origem = 'de' where id = v_s3;
  update public.orcamentos set valor_por_arquivo = true where id = v_orc;
  v_job := public._t_job_de(v_n + 7, v_orc);
  perform public._t_et(v_job, v_s1, public._t_dest(v_s1, 0), 1, 'TRD');
  perform public._t_et(v_job, v_s2, public._t_dest(v_s2, 0), 2, 'TRD');
  v_arq := public._t_arq(v_s1, 2);
  v_ver := public._t_ver(v_orc);
  v_ped := public._t_pedido_sem(v_orc, array[v_arq]);
  perform public._t_como('comercial');
  perform public._t_erra(public._t_tira(v_job, public._t_alvo('arquivo', v_arq),
    public._t_palavras(v_ped, array[300, 250, 200]), 250, null, v_ver), v_segue);
  perform public._t_erra(public._t_tira(v_job, public._t_alvo('arquivo', v_arq),
    public._t_palavras(v_ped, array[300, 300, 451]), 250, null, v_ver), v_passa);
  perform public.retirar_do_job(v_job, public._t_alvo('arquivo', v_arq), public._t_palavras(v_ped, array[300, 300, 200]),
    250, null, v_ver);
  reset role;
  perform public._t_igual('17.5 valor por arquivo: a etapa 2 segue a soma; o outro idioma, a contagem dele',
    public._t_ficou(v_orc), '300 300 200|2');

  -- 17.6 Páginas da formatação da etapa 2: iguais às do serviço dono dos arquivos (10), passam às dele (4); outro número
  -- recusa. Diferentes desde antes (7), ficam como estavam.
  for n in 1 .. 2 loop
    v_orc := public._t_orc(v_cli, v_com);
    v_s1 := public._t_serv(v_orc, 0, 'simples', array['pt'], 2);
    v_s2 := public._t_serv(v_orc, 1, 'simples', array['es'], 0);
    v_grupo := gen_random_uuid();
    update public.orcamento_item_arquivos set paginas = 4 + 2 * ordem where item_id = v_s1;
    update public.orcamento_itens set palavras = 1000, formatacao = 'diagramacao', paginas = 10, dupla_grupo = v_grupo,
      dupla_etapa = 1 where id = v_s1;
    update public.orcamento_itens set palavras = 1000, formatacao = 'diagramacao', paginas = case n when 1 then 10 else 7 end,
      dupla_grupo = v_grupo, dupla_etapa = 2 where id = v_s2;
    v_job := public._t_job_de(v_n + 7 + n, v_orc);
    perform public._t_et(v_job, v_s1, public._t_dest(v_s1, 0), 1, 'TRD');
    perform public._t_et(v_job, v_s2, public._t_dest(v_s2, 0), 2, 'TRD');
    v_arq := public._t_arq(v_s1, 1);
    v_ver := public._t_ver(v_orc);
    v_ped := jsonb_set(public._t_palavras(public._t_pedido_sem(v_orc, array[v_arq]), array[600, 600]),
      '{opcoes,0,itens,0,paginas}', '4');
    perform public._t_como('comercial');
    perform public._t_erra(public._t_tira(v_job, public._t_alvo('arquivo', v_arq),
      jsonb_set(v_ped, '{opcoes,0,itens,1,paginas}', '5'), 250, null, v_ver), v_pag);
    if n = 2 then
      perform public._t_erra(public._t_tira(v_job, public._t_alvo('arquivo', v_arq),
        jsonb_set(v_ped, '{opcoes,0,itens,1,paginas}', '4'), 250, null, v_ver), v_pag);
    end if;
    perform public.retirar_do_job(v_job, public._t_alvo('arquivo', v_arq),
      case n when 1 then jsonb_set(v_ped, '{opcoes,0,itens,1,paginas}', '4') else v_ped end, 250, null, v_ver);
    reset role;
    perform public._t_igual('17.6 páginas da etapa 2, caso ' || n,
      (select string_agg(paginas::text, ' ' order by ordem) from public.orcamento_itens where id in (v_s1, v_s2)),
      case n when 1 then '4 4' else '4 7' end);
  end loop;

  -- 17.7 Job aprovado no formato antigo (T-196 T3): a etapa 2 ficou em outra opção, fora do job. "Tirar do job" segue como
  -- antes: só baixa o serviço do job; mudar o da outra opção recusa.
  v_orc := public._t_orc(v_cli, v_com);
  v_s1 := public._t_serv(v_orc, 0, 'simples', array['pt'], 2);
  v_s2 := public._t_serv(v_orc, 1, 'simples', array['es'], 0);
  v_grupo := gen_random_uuid();
  insert into public.orcamento_opcoes (orcamento_id, moeda, numero) values (v_orc, 'BRL', 2) returning id into v_op;
  update public.orcamento_itens set palavras = 1000, dupla_grupo = v_grupo, dupla_etapa = 1 where id = v_s1;
  update public.orcamento_itens set palavras = 1000, dupla_grupo = v_grupo, dupla_etapa = 2, opcao_id = v_op where id = v_s2;
  update public.orcamentos set com_opcoes = true where id = v_orc;
  v_job := public._t_job_de(v_n + 10, v_orc);
  perform public._t_et(v_job, v_s1, public._t_dest(v_s1, 0), 1, 'TRD');
  v_arq := public._t_arq(v_s1, 1);
  v_ver := public._t_ver(v_orc);
  v_ped := public._t_palavras(public._t_pedido_sem(v_orc, array[v_arq]), array[600]);
  perform public._t_como('comercial');
  perform public._t_erra(public._t_tira(v_job, public._t_alvo('arquivo', v_arq),
    jsonb_set(v_ped, '{opcoes,1,itens,0,palavras}', '600'), 250, null, v_ver), v_outro);
  perform public.retirar_do_job(v_job, public._t_alvo('arquivo', v_arq), v_ped, 250, null, v_ver);
  reset role;
  perform public._t_igual('17.7 formato antigo: só o serviço do job baixa; as opções continuam separadas',
    public._t_ficou(v_orc) || '|' || (select count(distinct i.opcao_id) from public.orcamento_itens i
      join public.orcamento_opcoes o on o.id = i.opcao_id where o.orcamento_id = v_orc), '600 1000|1|2');

  -- 17.8 A ordem da tela com as opções intercaladas: o "mesmo arquivo" da opção 2 (ordem 1) segue o serviço da ordem 0;
  -- o da ordem 2, sem a marca, não.
  v_orc := public._t_orc(v_cli, v_com);
  v_s1 := public._t_serv(v_orc, 0, 'simples', array['pt'], 1);
  v_s2 := public._t_serv(v_orc, 1, 'simples', array['es'], 0);
  v_s3 := public._t_serv(v_orc, 2, 'simples', array['fr'], 1);
  insert into public.orcamento_opcoes (orcamento_id, moeda, numero) values (v_orc, 'BRL', 2) returning id into v_op;
  update public.orcamento_itens set mesmo_arquivo_anterior = true, opcao_id = v_op where id = v_s2;
  perform public._t_igual('17.8 quem usa os arquivos do primeiro serviço',
    concat_ws('|', public._t_s(public.mudanca_bloco_do_item(v_orc, v_s1) = array[v_s1, v_s2]),
      public._t_s(public.mudanca_bloco_do_item(v_orc, v_s3) = array[v_s3]),
      cardinality(public.mudanca_bloco_do_item(v_orc, gen_random_uuid()))), 'sim|sim|0');

  -- 17.9 Arquivo a mais quando só o outro idioma começou: no mesmo serviço, o banco recusa; num serviço à parte que leva o
  -- "+ idioma" religado ao serviço novo, guarda e aprova.
  v_orc := public._t_orc(v_cli, v_com);
  v_s1 := public._t_serv(v_orc, 0, 'simples', array['pt'], 1);
  v_s2 := public._t_serv(v_orc, 1, 'simples', array['pt'], 0);
  update public.orcamento_itens set palavras = 1000 where id = v_s1;
  update public.orcamento_itens set palavras = 300, item_origem_de_id = v_s1, idioma_origem = 'es' where id = v_s2;
  v_job := public._t_job_de(v_n + 11, v_orc);
  perform public._t_et(v_job, v_s1, public._t_dest(v_s1, 0), 1, 'TRD');
  perform public._t_et(v_job, v_s2, public._t_dest(v_s2, 0), 2, 'TRD', v_exec);
  v_ver := public._t_ver(v_orc);
  v_ped := public._t_com_arquivo(public._t_pedido(v_orc), gen_random_uuid());
  perform public._t_como('comercial');
  v_res := public.guardar_mudanca_do_job(v_job, v_ped, 350, v_ver);
  reset role;
  update public.job_etapa_partes set iniciada_em = now() where id = public._t_parte(public._t_trd(v_job, 2));
  v_m := (v_res ->> 'mudanca_id')::uuid;
  perform public._t_como('comercial');
  perform public._t_erra(public._t_aprova(v_m, '[]', 350, public._t_mver(v_m)), 'o arquivo novo entra como serviço novo');
  perform public.descartar_mudanca_do_job(v_m, public._t_mver(v_m));
  reset role;
  v_s3 := gen_random_uuid();  v_s4 := gen_random_uuid();
  v_ped := public._t_pedido(v_orc);
  v_ped := jsonb_set(v_ped, '{opcoes,0,itens}', (v_ped #> '{opcoes,0,itens}') || jsonb_build_array(
    (v_ped #> '{opcoes,0,itens,0}') || jsonb_build_object('id', v_s3, 'ordem', 2, 'palavras', 400,
      'destinos', jsonb_build_array((v_ped #> '{opcoes,0,itens,0,destinos,0}') || jsonb_build_object('id', gen_random_uuid())),
      'arquivos', jsonb_build_array((v_ped #> '{opcoes,0,itens,0,arquivos,0}')
        || jsonb_build_object('id', gen_random_uuid(), 'nome', 'a-mais.pdf'))),
    (v_ped #> '{opcoes,0,itens,1}') || jsonb_build_object('id', v_s4, 'ordem', 3, 'palavras', 100, 'item_origem_de_id', v_s3,
      'destinos', jsonb_build_array((v_ped #> '{opcoes,0,itens,1,destinos,0}') || jsonb_build_object('id', gen_random_uuid())))));
  v_ver := public._t_ver(v_orc);
  perform public._t_como('comercial');
  v_res := public.guardar_mudanca_do_job(v_job, v_ped, 350, v_ver);
  v_m := (v_res ->> 'mudanca_id')::uuid;
  perform public.aprovar_mudanca_do_job(v_m, jsonb_build_array(
    public._t_etp(v_s3, (v_ped #>> '{opcoes,0,itens,2,destinos,0,id}')::uuid, 'TRD', 2),
    public._t_etp(v_s4, (v_ped #>> '{opcoes,0,itens,3,destinos,0,id}')::uuid, 'TRD', 3)), 350, public._t_mver(v_m));
  reset role;
  perform public._t_igual('17.9 serviço à parte com o outro idioma: entram os dois, ligados entre si',
    concat_ws('|', public._t_ficou(v_orc), (select orcamento_aprovado ->> 'valor' from public.jobs where id = v_job),
      (select public._t_s(item_origem_de_id = v_s3) from public.orcamento_itens where id = v_s4)),
    '1000 300 400 100|2|350.00|sim');

  set constraints all immediate;
end $t196b$;

-- 18. T-196, entrega C (20261230230000): o valor novo do fornecedor ao tirar arquivo de etapa de preço fechado, a pendência
-- "Valor do fornecedor a confirmar" e as três saídas dela (confirmado, atualizado, saiu).
create function public._t_tira_c(p_job uuid, p_alvos jsonb, p_pedido jsonb, p_valor numeric, p_versao timestamptz,
  p_cotacoes jsonb) returns text language sql immutable as $$
  select format('select public.retirar_do_job(%L, %L::jsonb, %L::jsonb, %s, null, %L::timestamptz, null, %L::jsonb)',
    p_job, p_alvos, p_pedido, p_valor, p_versao, p_cotacoes)
$$;
-- O valor novo ou "pendente" (nulo) de um idioma, como a tela manda.
create function public._t_cot(p_destino uuid, p_valor text) returns jsonb language sql immutable as $$
  select jsonb_build_array(case when p_valor is null then jsonb_build_object('destino_id', p_destino, 'pendente', true)
                                else jsonb_build_object('destino_id', p_destino, 'valor', p_valor) end)
$$;
-- O pedido com outro valor num campo do idioma da posição pedida.
create function public._t_valor(p_ped jsonb, p_item integer, p_destino integer, p_campo text, p_valor numeric) returns jsonb
language sql immutable as $$
  select jsonb_set(p_ped, array['opcoes', '0', 'itens', p_item::text, 'destinos', p_destino::text, p_campo], to_jsonb(p_valor))
$$;
-- "resolucao:valor_mantido" de cada pendência do job (confirmado, atualizado, saiu e, por último, "aberta").
create function public._t_pend(p_job uuid) returns text language sql security definer set search_path = public as $$
  select coalesce(string_agg(coalesce(resolucao::text, 'aberta') || ':' || valor_mantido, ' '
    order by resolucao nulls last), '-')
  from public.job_valores_pendentes where job_id = p_job
$$;
-- Versão dupla: etapa 1 por palavra (4 arquivos) e etapa 2 em preço fechado de R$ 500,00. Job de R$ 600,00.
create function public._t_job_fechado(p_numero integer, p_cli uuid, p_consultor uuid, p_ext uuid) returns uuid
language plpgsql as $$
declare v_orc uuid; v_s1 uuid; v_s2 uuid; v_job uuid; v_grupo uuid := gen_random_uuid();
begin
  v_orc := public._t_orc(p_cli, p_consultor);
  v_s1 := public._t_serv(v_orc, 0, 'simples', array['pt'], 4);
  v_s2 := public._t_serv(v_orc, 1, 'simples', array['de'], 0);
  update public.orcamento_itens set palavras = 1000, dupla_grupo = v_grupo, dupla_etapa = 1 where id = v_s1;
  update public.orcamento_itens set palavras = 1000, dupla_grupo = v_grupo, dupla_etapa = 2 where id = v_s2;
  update public.orcamento_item_destinos
  set preco_unitario = null, fornecedor_id = p_ext, fornecedor_valor = 500, fornecedor_moeda = 'BRL' where item_id = v_s2;
  v_job := public._t_job_de(p_numero, v_orc, 600);
  perform public._t_et(v_job, v_s1, public._t_dest(v_s1, 0), 1, 'TRD');
  perform public._t_et(v_job, v_s2, public._t_dest(v_s2, 0), 2, 'TRD');
  return v_job;
end $$;
-- O valor do fornecedor gravado num idioma.
create function public._t_forn(p_destino uuid) returns text language sql security definer set search_path = public as $$
  select coalesce(fornecedor_valor::text, '-') || '/' || coalesce(valor_cliente_manual::text, '-')
  from public.orcamento_item_destinos where id = p_destino
$$;
grant execute on function public._t_tira_c(uuid, jsonb, jsonb, numeric, timestamptz, jsonb), public._t_cot(uuid, text),
  public._t_valor(jsonb, integer, integer, text, numeric), public._t_pend(uuid), public._t_forn(uuid) to public;

do $t196c$
declare
  v_com uuid;  v_coord uuid;  v_fin uuid;  v_ext uuid;
  v_cli uuid := gen_random_uuid();
  v_n integer := 998940;
  v_orc uuid;  v_job uuid;  v_s1 uuid;  v_s2 uuid;  v_d uuid;  v_arq uuid;  v_m uuid;  v_p uuid;
  v_alvo jsonb;  v_ped jsonb;  v_novo jsonb;  v_ver timestamptz;  v_res jsonb;
  v_formato constant text := 'Dados inválidos (valor novo do fornecedor).';
begin
  set constraints all deferred;
  select id into v_com from public.pessoas where id_legado = 'rls:comercial';
  select id into v_coord from public.pessoas where id_legado = 'rls:coordenacao';
  select id into v_fin from public.pessoas where id_legado = 'rls:financeiro';
  insert into public.pessoas (nome, tipo, funcao) values ('T196 C Fornecedor', 'EXT', 'Tradutor externo') returning id into v_ext;
  insert into public.clientes (id, nome, tipo) values (v_cli, 'T196 C Cliente', 'pj');
  perform public._t_igual('18.0 uma versão só de retirar_do_job; internas fechadas; confirmar aberta a quem tem login',
    concat_ws('|', (select count(*) from pg_proc where proname = 'retirar_do_job' and pronamespace = 'public'::regnamespace),
      public._t_s(has_function_privilege('authenticated', 'public.job_valores_pendentes_pelo_pedido()', 'execute')),
      public._t_s(has_function_privilege('anon', 'public.confirmar_valor_do_fornecedor(uuid)', 'execute')),
      public._t_s(has_function_privilege('authenticated', 'public.confirmar_valor_do_fornecedor(uuid)', 'execute'))),
    '1|nao|nao|sim');

  -- 18.1 Valor novo informado: as duas etapas entram na mesma retirada; recusas do formato e de quem não perdeu arquivo.
  v_job := public._t_job_fechado(v_n + 1, v_cli, v_com, v_ext);
  v_orc := public._t_orc_do(v_job);
  v_s1 := public._t_s1(v_job);
  select i.id into v_s2 from public.orcamento_itens i join public.orcamento_opcoes o on o.id = i.opcao_id
  where o.orcamento_id = v_orc and i.ordem = 1;
  v_d := public._t_dest(v_s2, 0);
  v_arq := public._t_arq(v_s1, 3);
  v_alvo := public._t_alvo('arquivo', v_arq);
  v_ver := public._t_ver(v_orc);
  v_ped := public._t_palavras(public._t_pedido_sem(v_orc, array[v_arq]), array[600, 600]);
  v_novo := public._t_valor(v_ped, 1, 0, 'fornecedor_valor', 300);
  perform public._t_como('comercial');
  perform public._t_erra(public._t_tira_c(v_job, v_alvo, public._t_valor(v_ped, 1, 0, 'fornecedor_valor', 0), 360, v_ver,
    public._t_cot(v_d, '0')), 'precisa ser maior que zero');
  perform public._t_erra(public._t_tira_c(v_job, v_alvo, v_novo, 360, v_ver, public._t_cot(v_d, '300.001')), v_formato);
  perform public._t_erra(public._t_tira_c(v_job, v_alvo, v_novo, 360, v_ver, public._t_cot(v_d, 'abc')), v_formato);
  perform public._t_erra(public._t_tira_c(v_job, v_alvo, v_novo, 360, v_ver, '{}'), v_formato);
  perform public._t_erra(public._t_tira_c(v_job, v_alvo, v_novo, 360, v_ver,
    jsonb_build_array(jsonb_build_object('destino_id', v_d))), v_formato);
  perform public._t_erra(public._t_tira_c(v_job, v_alvo, v_novo, 360, v_ver,
    jsonb_build_array(jsonb_build_object('destino_id', v_d, 'valor', '300', 'pendente', true))), v_formato);
  perform public._t_erra(public._t_tira_c(v_job, v_alvo, v_novo, 360, v_ver,
    public._t_cot(v_d, '300') || public._t_cot(v_d, null)), v_formato);
  -- A etapa cobrada por palavra não é de preço fechado.
  perform public._t_erra(public._t_tira_c(v_job, v_alvo, v_novo, 360, v_ver,
    public._t_cot(v_d, '300') || public._t_cot(public._t_dest(v_s1, 0), '10')), 'só muda no idioma de preço fechado');
  -- O pedido enviado e o valor informado precisam ser o mesmo; sem informar, o valor não muda.
  perform public._t_erra(public._t_tira_c(v_job, v_alvo, v_novo, 360, v_ver, public._t_cot(v_d, '310')),
    'Dados inválidos (pedido).');
  perform public._t_erra(public._t_tira_c(v_job, v_alvo, v_novo, 360, v_ver, public._t_cot(v_d, null)),
    'A retirada só tira');
  perform public._t_erra(public._t_tira(v_job, v_alvo, v_novo, 360, null, v_ver), 'A retirada só tira');
  reset role;
  perform public._t_igual('18.1 recusas: nada gravado', concat_ws('|', public._t_ficou(v_orc), public._t_forn(v_d), public._t_pend(v_job)),
    '1000 1000|4|500.00/-|-');
  perform public._t_como('comercial');
  v_res := public.retirar_do_job(v_job, v_alvo, v_novo, 360, null, v_ver, null, public._t_cot(v_d, '300'));
  reset role;
  perform public._t_igual('18.1 valor novo: as duas etapas mudam, sem pendência, e o valor do job espera o cliente',
    concat_ws('|', public._t_ficou(v_orc), public._t_forn(v_d), public._t_pend(v_job), v_res ->> 'situacao',
      (select orcamento_aprovado ->> 'valor' from public.jobs where id = v_job)),
    '600 600|3|300.00/-|-|aguardando|600.00');

  -- 18.2 Sem o valor novo: o arquivo sai, o valor de hoje fica e a pendência abre; quem lê e quem confirma.
  v_job := public._t_job_fechado(v_n + 2, v_cli, v_com, v_ext);
  v_orc := public._t_orc_do(v_job);
  v_s1 := public._t_s1(v_job);
  select i.id into v_s2 from public.orcamento_itens i join public.orcamento_opcoes o on o.id = i.opcao_id
  where o.orcamento_id = v_orc and i.ordem = 1;
  v_d := public._t_dest(v_s2, 0);
  v_arq := public._t_arq(v_s1, 3);
  v_ver := public._t_ver(v_orc);
  v_ped := public._t_palavras(public._t_pedido_sem(v_orc, array[v_arq]), array[600, 600]);
  perform public._t_como('comercial');
  perform public.retirar_do_job(v_job, public._t_alvo('arquivo', v_arq), v_ped, 560, null, v_ver, null,
    public._t_cot(v_d, null));
  perform public._t_igual('18.2 o comercial vê a pendência',
    public._t_conta(format('select 1 from public.job_valores_pendentes where job_id = %L', v_job)), '1');
  reset role;
  select id into v_p from public.job_valores_pendentes where job_id = v_job and resolvida_em is null;
  perform public._t_igual('18.2 pendência aberta com quem e quanto',
    concat_ws('|', public._t_ficou(v_orc), public._t_forn(v_d), public._t_pend(v_job),
      (select public._t_s(criada_por = v_com and destino_id = v_d and not da_equipe) from public.job_valores_pendentes where id = v_p)),
    '600 600|3|500.00/-|aberta:500.00|sim');
  perform public._t_como('executor');
  perform public._t_igual('18.2 o executor não vê',
    public._t_conta(format('select 1 from public.job_valores_pendentes where job_id = %L', v_job)), '0');
  perform public._t_erra(format('select public.confirmar_valor_do_fornecedor(%L)', v_p), '42501');
  reset role;
  if v_fin is not null then
    perform public._t_como('financeiro');
    perform public._t_igual('18.2 o financeiro vê',
      public._t_conta(format('select 1 from public.job_valores_pendentes where job_id = %L', v_job)), '1');
    perform public._t_erra(format('select public.confirmar_valor_do_fornecedor(%L)', v_p), '42501');
    reset role;
  end if;
  perform public._t_como('coordenacao');
  perform public._t_erra(format('update public.job_valores_pendentes set resolucao = null where id = %L', v_p), '42501');
  reset role;

  -- Segunda retirada com a pendência aberta: pendente (ou tela antiga, que não informa) mantém a mesma.
  v_arq := public._t_arq(v_s1, 2);
  v_ver := public._t_ver(v_orc);
  v_ped := public._t_palavras(public._t_pedido_sem(v_orc, array[v_arq]), array[500, 500]);
  perform public._t_como('comercial');
  perform public.retirar_do_job(v_job, public._t_alvo('arquivo', v_arq), v_ped, 550, null, v_ver);
  reset role;
  perform public._t_igual('18.2 segunda retirada sem informar: a mesma pendência segue aberta',
    concat_ws('|', public._t_pend(v_job), public._t_s(exists (select 1 from public.job_valores_pendentes
      where id = v_p and resolvida_em is null))), 'aberta:500.00|sim');
  -- Terceira, com o valor novo: fecha como atualizado.
  v_arq := public._t_arq(v_s1, 1);
  v_ver := public._t_ver(v_orc);
  v_ped := public._t_valor(public._t_palavras(public._t_pedido_sem(v_orc, array[v_arq]), array[400, 400]), 1, 0,
    'fornecedor_valor', 450);
  perform public._t_como('comercial');
  perform public.retirar_do_job(v_job, public._t_alvo('arquivo', v_arq), v_ped, 490, null, v_ver, null,
    public._t_cot(v_d, '450'));
  perform public._t_erra(format('select public.confirmar_valor_do_fornecedor(%L)', v_p), 'já foi confirmado ou atualizado');
  reset role;
  perform public._t_igual('18.2 valor novo na retirada seguinte: atualizado',
    concat_ws('|', public._t_forn(v_d), public._t_pend(v_job),
      (select public._t_s(resolvida_por = v_com) from public.job_valores_pendentes where id = v_p)),
    '450.00/-|atualizado:500.00|sim');

  -- 18.3 Valor do job igual (a retirada fecha na hora) e pendência aberta; "O valor continua o mesmo" a fecha. Digitar o
  -- valor de hoje é confirmação: nenhuma pendência.
  v_job := public._t_job_fechado(v_n + 3, v_cli, v_com, v_ext);
  v_orc := public._t_orc_do(v_job);
  v_s1 := public._t_s1(v_job);
  select d.id into v_d from public.orcamento_item_destinos d join public.orcamento_itens i on i.id = d.item_id
  join public.orcamento_opcoes o on o.id = i.opcao_id where o.orcamento_id = v_orc and i.ordem = 1;
  v_arq := public._t_arq(v_s1, 3);
  v_ver := public._t_ver(v_orc);
  v_ped := public._t_pedido_sem(v_orc, array[v_arq]);
  perform public._t_como('comercial');
  v_res := public.retirar_do_job(v_job, public._t_alvo('arquivo', v_arq), v_ped, 600, null, v_ver, null,
    public._t_cot(v_d, null));
  reset role;
  perform public._t_igual('18.3 valor igual: a mudança fecha e a pendência segue',
    concat_ws('|', v_res ->> 'situacao', public._t_pend(v_job)), 'aprovada|aberta:500.00');
  select id into v_p from public.job_valores_pendentes where job_id = v_job;
  perform public._t_como('coordenacao');
  perform public.confirmar_valor_do_fornecedor(v_p);
  perform public._t_erra(format('select public.confirmar_valor_do_fornecedor(%L)', v_p), 'já foi confirmado ou atualizado');
  reset role;
  perform public._t_igual('18.3 confirmado por quem clicou; o valor não muda',
    concat_ws('|', public._t_forn(v_d), public._t_pend(v_job),
      (select public._t_s(resolvida_por = v_coord) from public.job_valores_pendentes where id = v_p)),
    '500.00/-|confirmado:500.00|sim');
  perform public._t_erra(format('update public.job_valores_pendentes set resolucao = ''saiu'' where id = %L', v_p),
    'já foi resolvida');
  perform public._t_erra(format('delete from public.job_valores_pendentes where id = %L', v_p), 'não se apaga');
  v_arq := public._t_arq(v_s1, 2);
  v_ver := public._t_ver(v_orc);
  v_ped := public._t_pedido_sem(v_orc, array[v_arq]);
  perform public._t_como('comercial');
  perform public.retirar_do_job(v_job, public._t_alvo('arquivo', v_arq), v_ped, 600, null, v_ver, null,
    public._t_cot(v_d, '500.00'));
  reset role;
  perform public._t_igual('18.3 o mesmo valor de hoje conta como confirmado: sem pendência nova',
    public._t_pend(v_job), 'confirmado:500.00');

  -- 18.4 "Mudar o pedido" com o valor novo: guardar não fecha a pendência; o "Cliente aprovou" fecha.
  v_arq := public._t_arq(v_s1, 1);
  v_ver := public._t_ver(v_orc);
  v_ped := public._t_pedido_sem(v_orc, array[v_arq]);
  perform public._t_como('comercial');
  perform public.retirar_do_job(v_job, public._t_alvo('arquivo', v_arq), v_ped, 600, null, v_ver);
  reset role;
  v_ver := public._t_ver(v_orc);
  v_ped := public._t_valor(public._t_pedido(v_orc), 1, 0, 'fornecedor_valor', 400);
  perform public._t_como('comercial');
  v_res := public.guardar_mudanca_do_job(v_job, v_ped, 500, v_ver);
  v_m := (v_res ->> 'mudanca_id')::uuid;
  perform public._t_igual('18.4 guardada: continua a confirmar', public._t_pend(v_job), 'confirmado:500.00 aberta:500.00');
  perform public.aprovar_mudanca_do_job(v_m, '[]', 500, public._t_mver(v_m));
  reset role;
  perform public._t_igual('18.4 "Cliente aprovou": atualizado, com o valor novo no pedido e no job',
    concat_ws('|', public._t_forn(v_d), public._t_pend(v_job),
      (select orcamento_aprovado ->> 'valor' from public.jobs where id = v_job)),
    '400.00/-|confirmado:500.00 atualizado:500.00|500.00');

  -- 18.5 Dois idiomas no mesmo serviço, um deles em preço fechado: sem informar, abre a pendência; o idioma sai, ela fecha.
  v_orc := public._t_orc(v_cli, v_com);
  v_s1 := public._t_serv(v_orc, 0, 'simples', array['pt', 'de'], 2);
  update public.orcamento_itens set palavras = 1000 where id = v_s1;
  v_d := public._t_dest(v_s1, 1);
  update public.orcamento_item_destinos
  set preco_unitario = null, fornecedor_id = v_ext, fornecedor_valor = 500, fornecedor_moeda = 'BRL' where id = v_d;
  v_job := public._t_job_de(v_n + 4, v_orc, 600);
  perform public._t_et(v_job, v_s1, public._t_dest(v_s1, 0), 1, 'TRD');
  perform public._t_et(v_job, v_s1, v_d, 2, 'TRD');
  v_arq := public._t_arq(v_s1, 1);
  v_ver := public._t_ver(v_orc);
  v_ped := public._t_palavras(public._t_pedido_sem(v_orc, array[v_arq]), array[600]);
  perform public._t_como('comercial');
  perform public.retirar_do_job(v_job, public._t_alvo('arquivo', v_arq), v_ped, 560, null, v_ver);
  reset role;
  perform public._t_igual('18.5 tela antiga, sem informar: vira pendência', public._t_pend(v_job), 'aberta:500.00');
  v_ver := public._t_ver(v_orc);
  v_ped := public._t_pedido_sem(v_orc, array[v_d]);
  perform public._t_como('comercial');
  perform public.retirar_do_job(v_job, public._t_alvo('destino', v_d), v_ped, 60, null, v_ver, null, '[]');
  reset role;
  perform public._t_igual('18.5 o idioma saiu: a pendência fecha', public._t_pend(v_job), 'saiu:500.00');

  -- 18.6 Preço fechado da equipe (T-167), sem fornecedor: o valor da equipe muda ou fica pendente. Job cancelado não confirma.
  v_job := public._t_job_fechado(v_n + 5, v_cli, v_com, v_ext);
  v_orc := public._t_orc_do(v_job);
  v_s1 := public._t_s1(v_job);
  select d.id into v_d from public.orcamento_item_destinos d join public.orcamento_itens i on i.id = d.item_id
  join public.orcamento_opcoes o on o.id = i.opcao_id where o.orcamento_id = v_orc and i.ordem = 1;
  update public.orcamento_item_destinos set fornecedor_id = null, fornecedor_valor = null, valor_cliente_manual = 200 where id = v_d;
  v_arq := public._t_arq(v_s1, 3);
  v_ver := public._t_ver(v_orc);
  v_ped := public._t_valor(public._t_pedido_sem(v_orc, array[v_arq]), 1, 0, 'valor_cliente_manual', 150);
  perform public._t_como('comercial');
  perform public.retirar_do_job(v_job, public._t_alvo('arquivo', v_arq), v_ped, 600, null, v_ver, null,
    public._t_cot(v_d, '150'));
  reset role;
  perform public._t_igual('18.6 valor novo da equipe', concat_ws('|', public._t_forn(v_d), public._t_pend(v_job)), '-/150.00|-');
  v_arq := public._t_arq(v_s1, 2);
  v_ver := public._t_ver(v_orc);
  v_ped := public._t_pedido_sem(v_orc, array[v_arq]);
  perform public._t_como('comercial');
  perform public.retirar_do_job(v_job, public._t_alvo('arquivo', v_arq), v_ped, 600, null, v_ver, null,
    public._t_cot(v_d, null));
  reset role;
  select id into v_p from public.job_valores_pendentes where job_id = v_job and da_equipe and resolvida_em is null;
  perform public._t_igual('18.6 pendente da equipe', public._t_pend(v_job), 'aberta:150.00');
  update public.jobs set cancelado_em = now(), motivo_cancelamento = 'teste' where id = v_job;
  perform public._t_como('comercial');
  perform public._t_erra(format('select public.confirmar_valor_do_fornecedor(%L)', v_p), 'Este job foi cancelado.');
  perform public._t_erra(format('select public.confirmar_valor_do_fornecedor(%L)', gen_random_uuid()), 'Pendência não encontrada.');
  reset role;

  -- 18.7 Valor novo do fornecedor com o valor do job igual: a mudança fecha na hora e o financeiro é avisado (T-195).
  if v_fin is not null then
    v_job := public._t_job_fechado(v_n + 6, v_cli, v_com, v_ext);
    v_orc := public._t_orc_do(v_job);
    v_s1 := public._t_s1(v_job);
    select d.id into v_d from public.orcamento_item_destinos d join public.orcamento_itens i on i.id = d.item_id
    join public.orcamento_opcoes o on o.id = i.opcao_id where o.orcamento_id = v_orc and i.ordem = 1;
    v_arq := public._t_arq(v_s1, 3);
    v_ver := public._t_ver(v_orc);
    v_ped := public._t_valor(public._t_pedido_sem(v_orc, array[v_arq]), 1, 0, 'fornecedor_valor', 450);
    perform public._t_como('comercial');
    v_res := public.retirar_do_job(v_job, public._t_alvo('arquivo', v_arq), v_ped, 600, null, v_ver, null,
      public._t_cot(v_d, '450'));
    reset role;
    perform public._t_igual('18.7 o financeiro é avisado do valor novo',
      concat_ws('|', v_res ->> 'situacao', (select string_agg(distinct a.valor::text, ' ') from public.avisos a
        where a.job_id = v_job and a.tipo = 'custo_informado' and a.pessoa_id = v_fin)), 'aprovada|450.00');
  end if;

  -- 18.8 Job já liberado: "O valor continua o mesmo" ainda fecha a pendência, e nada mais muda.
  v_job := public._t_job_fechado(v_n + 7, v_cli, v_com, v_ext);
  v_orc := public._t_orc_do(v_job);
  v_s1 := public._t_s1(v_job);
  select d.id into v_d from public.orcamento_item_destinos d join public.orcamento_itens i on i.id = d.item_id
  join public.orcamento_opcoes o on o.id = i.opcao_id where o.orcamento_id = v_orc and i.ordem = 1;
  v_arq := public._t_arq(v_s1, 3);
  v_ver := public._t_ver(v_orc);
  v_ped := public._t_pedido_sem(v_orc, array[v_arq]);
  perform public._t_como('comercial');
  perform public.retirar_do_job(v_job, public._t_alvo('arquivo', v_arq), v_ped, 600, null, v_ver, null,
    public._t_cot(v_d, null));
  reset role;
  update public.jobs set liberado_em = now() where id = v_job;
  select id into v_p from public.job_valores_pendentes where job_id = v_job;
  perform public._t_igual('18.8 a pendência não impede liberar e segue aberta', public._t_pend(v_job), 'aberta:500.00');
  perform public._t_como('comercial');
  perform public.confirmar_valor_do_fornecedor(v_p);
  reset role;
  perform public._t_igual('18.8 confirmado depois de liberado; valores iguais',
    concat_ws('|', public._t_forn(v_d), public._t_pend(v_job),
      (select concat_ws(' ', orcamento_aprovado ->> 'valor', public._t_s(liberado_em is not null))
       from public.jobs where id = v_job)),
    '500.00/-|confirmado:500.00|600.00 sim');

  -- 18.9 O caminho mais comum: a retirada ainda aguarda o cliente e o valor novo entra em "Mudar o pedido", na mesma mudança.
  v_job := public._t_job_fechado(v_n + 8, v_cli, v_com, v_ext);
  v_orc := public._t_orc_do(v_job);
  v_s1 := public._t_s1(v_job);
  select d.id into v_d from public.orcamento_item_destinos d join public.orcamento_itens i on i.id = d.item_id
  join public.orcamento_opcoes o on o.id = i.opcao_id where o.orcamento_id = v_orc and i.ordem = 1;
  v_arq := public._t_arq(v_s1, 3);
  v_ver := public._t_ver(v_orc);
  v_ped := public._t_palavras(public._t_pedido_sem(v_orc, array[v_arq]), array[600, 600]);
  perform public._t_como('comercial');
  v_res := public.retirar_do_job(v_job, public._t_alvo('arquivo', v_arq), v_ped, 560, null, v_ver, null,
    public._t_cot(v_d, null));
  reset role;
  select id into v_m from public.job_mudancas where job_id = v_job and situacao = 'aguardando';
  perform public._t_igual('18.9 a retirada aguarda o cliente, com a pendência aberta',
    concat_ws('|', v_res ->> 'situacao', public._t_pend(v_job)), 'aguardando|aberta:500.00');
  v_ver := public._t_ver(v_orc);
  v_ped := public._t_valor(public._t_pedido(v_orc), 1, 0, 'fornecedor_valor', 300);
  perform public._t_como('comercial');
  v_res := public.guardar_mudanca_do_job(v_job, v_ped, 360, v_ver, public._t_mver(v_m));
  reset role;
  perform public._t_igual('18.9 guardado na mesma mudança: o valor de hoje fica e continua a confirmar',
    concat_ws('|', public._t_s((v_res ->> 'mudanca_id')::uuid = v_m), public._t_forn(v_d), public._t_pend(v_job)),
    'sim|500.00/-|aberta:500.00');
  perform public._t_como('comercial');
  perform public.aprovar_mudanca_do_job(v_m, '[]', 360, public._t_mver(v_m));
  reset role;
  perform public._t_igual('18.9 "Cliente aprovou": atualizado, com o valor novo no pedido e no job',
    concat_ws('|', public._t_forn(v_d), public._t_pend(v_job),
      (select orcamento_aprovado ->> 'valor' from public.jobs where id = v_job)),
    '300.00/-|atualizado:500.00|360.00');

  set constraints all immediate;
end $t196c$;

select 'tudo certo' as resultado;

rollback;
