-- Teste de comportamento da mudança no pedido depois de aprovado (T-162), primeira parte (B1: estrutura, gatilhos e
-- checks), contra a HOMOLOGAÇÃO. Tudo roda numa transação que termina em ROLLBACK: nada fica gravado.
--
--   npx supabase db query --remote=yunoqldzhsbqcoqgvmji -f scripts/testes-banco/mudanca-do-job.sql
--
-- Usa as pessoas de teste `rls:*` (npm run rls:preparar). Cria como dono do banco cliente, orçamentos e jobs, e confere:
-- privilégios e RLS de job_mudancas e job_retiradas; os checks e a imutabilidade das duas; uma mudança aguardando por
-- job; liberar recusado com mudança aguardando; cancelar e desfazer a aprovação descartam a mudança (M16); os gatilhos
-- relaxados (etapa removida perde item e destino só quando a linha do pedido saiu; etapa viva nunca; arquivo único de
-- parte dividida e parcial em uso não saem); e a cópia congelada com versão vigente (M15). B2 (seção 8): a gravação
-- interna do pedido por modo (orcamento_gravar) e salvar_orcamento depois de aprovado. B3 (seção 9): a estrutura do
-- job para a mudança (fatos sem nomes nem valores), guardar a mudança (sem tocar o pedido nem o job) e descartá-la. As
-- funções que gravam (B4 e B5) acrescentam os seus casos neste arquivo. Se algo estiver errado, o script para com "FALHOU: ..."; se tudo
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

select 'tudo certo' as resultado;

rollback;
