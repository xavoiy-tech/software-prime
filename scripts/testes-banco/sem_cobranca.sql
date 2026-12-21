-- Teste de comportamento do trabalho sem cobrança (T-120, parte B) contra o banco descartável do CI (npm run teste:banco).
-- Tudo roda numa transação que termina em ROLLBACK: nada fica gravado (nem os números gastos).
--
--   npx supabase db query -f scripts/testes-banco/sem_cobranca.sql
--
-- Usa as pessoas de teste `rls:*` (npm run rls:preparar). Se algo estiver errado, o script para com a mensagem
-- "FALHOU: ..."; se tudo passar, devolve uma linha "tudo certo".
-- Monta como dono do banco o orçamento A (3 serviços: um com "+ idioma" ligado ao outro, fornecedor com cotação,
-- arquivo, extra, intérprete, evento e página prevista), aprova como o sistema e confere: criar_orcamento_sem_cobranca
-- (perfis, recusas, cópia, ligados, valor e cotação), a numeração (nenhum contador anda; mesmo número do original),
-- a unicidade parcial, os gatilhos, aprovar_orcamento e desfazer_aprovacao do ligado e do original, o financeiro
-- (valor zero: nenhuma nota, pendência ou recebimento; custo de fornecedor vale) e as permissões.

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
-- Uma etapa do envio (como montarAprovacao monta).
create function public._t_et(
  p_item uuid, p_destino uuid, p_ordem integer, p_cod text, p_executor uuid default null, p_prazo date default null
) returns jsonb language sql immutable as $$
  select jsonb_build_object('item_id', p_item, 'destino_id', p_destino, 'cadeia', 1, 'ordem', p_ordem,
                            'etapa_cod', p_cod, 'executor_id', p_executor, 'prazo', p_prazo)
$$;
-- Etapas de todos os serviços do orçamento (um destino por serviço): TRD (com o fornecedor da cotação), REV e FIN.
create function public._t_etapas(p_orc uuid) returns jsonb language sql as $$
  select coalesce(jsonb_agg(
    public._t_et(x.item_id, x.destino_id, ((x.rn - 1) * 3 + k.n)::integer, k.cod,
                 case when k.cod = 'TRD' then x.fornecedor_id end)
    order by x.rn, k.n), '[]'::jsonb)
  from (
    select i.id as item_id, d.id as destino_id, d.fornecedor_id,
           row_number() over (order by op.numero, i.ordem, i.id) as rn
    from public.orcamento_itens i
    join public.orcamento_opcoes op on op.id = i.opcao_id
    join public.orcamento_item_destinos d on d.item_id = i.id
    where op.orcamento_id = p_orc
  ) x
  cross join (values (1, 'TRD'), (2, 'REV'), (3, 'FIN')) as k(n, cod)
$$;
create function public._t_aprova(
  p_orc uuid, p_op uuid, p_etapas jsonb, p_prazo jsonb, p_valor text, p_versao timestamptz default null
) returns text language sql immutable as $$
  select format('select public.aprovar_orcamento(%L::uuid, %L::uuid, %L::jsonb, %L::jsonb, %s, %L::timestamptz)',
                p_orc, p_op, p_etapas, p_prazo, p_valor, p_versao)
$$;
-- Chamada de criar_orcamento_sem_cobranca em texto, para _t_erra.
create function public._t_cria(p_job uuid, p_itens uuid[], p_versao timestamptz default null) returns text
language sql immutable as $$
  select format('select public.criar_orcamento_sem_cobranca(%L::uuid, %L::uuid[], %L::timestamptz)', p_job, p_itens, p_versao)
$$;
grant execute on function public._t_uid(text), public._t_como(text), public._t_anonimo(),
  public._t_erra(text, text), public._t_igual(text, text, text),
  public._t_et(uuid, uuid, integer, text, uuid, date), public._t_etapas(uuid),
  public._t_aprova(uuid, uuid, jsonb, jsonb, text, timestamptz),
  public._t_cria(uuid, uuid[], timestamptz) to public;

do $teste$
declare
  v_coord   uuid;
  v_com     uuid;
  v_fin     uuid;
  v_f1      uuid;            -- fornecedor externo ativo
  v_cli     uuid;
  v_antigo  timestamptz := '2026-01-01T00:00:00Z';
  v_ultimo  integer;
  v_ultimo_orc integer;
  v_livres  integer;
  v_zero    uuid := '00000000-0000-0000-0000-000000000000';
  v_prazo   jsonb := '{"prazo": "2026-12-15", "prazo_hora": null, "prazo_cliente": "2026-12-16"}';
  -- original A
  v_oA uuid := gen_random_uuid(); v_opA uuid := gen_random_uuid();
  v_iA1 uuid := gen_random_uuid(); v_iA2 uuid := gen_random_uuid(); v_iA3 uuid := gen_random_uuid();
  v_dA1 uuid := gen_random_uuid(); v_dA2 uuid := gen_random_uuid(); v_dA3 uuid := gen_random_uuid();
  v_nA integer := 997701;         -- número do orçamento A
  -- original B (para o ligado cancelado)
  v_oB uuid := gen_random_uuid(); v_opB uuid := gen_random_uuid(); v_iB uuid := gen_random_uuid(); v_dB uuid := gen_random_uuid();
  -- original C (para os jobs cancelado e de orçamento legado)
  v_oC uuid := gen_random_uuid(); v_opC uuid := gen_random_uuid(); v_iC uuid := gen_random_uuid(); v_dC uuid := gen_random_uuid();
  v_oD uuid := gen_random_uuid(); v_opD uuid := gen_random_uuid(); v_iD uuid := gen_random_uuid(); v_dD uuid := gen_random_uuid();
  v_oE uuid := gen_random_uuid(); v_opE uuid := gen_random_uuid();   -- orçamento solto, sem job
  v_jA uuid; v_jB uuid; v_jC uuid; v_jD uuid;
  v_numA integer;            -- número do job A
  v_numB integer;
  v_r jsonb;
  v_s1 uuid; v_s2 uuid; v_s3 uuid; v_s4 uuid;   -- orçamentos internos criados
  v_l1 uuid; v_l2 uuid; v_l3 uuid;        -- jobs ligados
  v_n integer;
  v_job public.jobs;
  v_copia jsonb;
  v_parte uuid;
  v_perfil text;
  v_tab text;
  v_f text;
  v_ver timestamptz;
begin
  select id into v_coord from public.pessoas where id_legado = 'rls:coordenacao';
  select id into v_com from public.pessoas where id_legado = 'rls:comercial';
  select id into v_fin from public.pessoas where id_legado = 'rls:financeiro';
  if v_coord is null or v_com is null or v_fin is null then
    raise exception 'FALHOU: pessoas de teste rls:* ausentes (npm run rls:preparar)';
  end if;

  -- 0. Montagem (dono do banco) ------------------------------------------------------------------------------------
  insert into public.pessoas (nome, tipo, funcao) values ('T120 Fornecedor ativo', 'EXT', 'Tradutor externo')
    returning id into v_f1;
  insert into public.clientes (nome, tipo, moeda, valor_minimo) values ('T120 Cliente', 'pj', 'BRL', 150)
    returning id into v_cli;
  update public.numeros_livres set usado_em = now() where tipo in ('job', 'orcamento') and usado_em is null;
  select ultimo into v_ultimo from public.contadores where tipo = 'job';
  select ultimo into v_ultimo_orc from public.contadores where tipo = 'orcamento';

  insert into public.orcamentos (id, numero, cliente_id, moeda, consultor_id, prazo_tipo, prazo, prazo_cliente,
                                 com_opcoes, previa, atualizado_em) values
    (v_oA, v_nA, v_cli, 'BRL', v_com, 'ideal', '2026-12-10', '2026-12-11', false, false, v_antigo),
    (v_oB, v_nA + 1, v_cli, 'BRL', v_com, 'ideal', '2026-12-10', null, false, false, v_antigo),
    (v_oC, v_nA + 2, v_cli, 'BRL', v_com, 'ideal', '2026-12-10', null, false, false, v_antigo);
  -- D: orçamento antigo, só com número legado
  insert into public.orcamentos (id, numero_legado, cliente_id, moeda, consultor_id, prazo_tipo, prazo, atualizado_em)
    values (v_oD, 'T120-U-' || v_oD, v_cli, 'BRL', v_com, 'ideal', '2026-12-10', v_antigo);
  insert into public.orcamento_opcoes (id, orcamento_id, moeda, numero) values
    (v_opA, v_oA, 'BRL', 1), (v_opB, v_oB, 'BRL', 1), (v_opC, v_oC, 'BRL', 1), (v_opD, v_oD, 'BRL', 1);
  insert into public.orcamento_itens (id, opcao_id, moeda, ordem, servico, idioma_origem, item_origem_de_id,
                                      preco_sugerido, formatacao_preco_unitario) values
    (v_iA1, v_opA, 'BRL', 0, 'simples', 'pt', null, 0.5, 2),
    (v_iA2, v_opA, 'BRL', 1, 'simples', 'es', v_iA1, 0.7, null),
    (v_iA3, v_opA, 'BRL', 2, 'simples', 'fr', null, 0.4, null),
    (v_iB, v_opB, 'BRL', 0, 'simples', 'pt', null, null, null),
    (v_iC, v_opC, 'BRL', 0, 'simples', 'pt', null, null, null),
    (v_iD, v_opD, 'BRL', 0, 'simples', 'pt', null, null, null);
  insert into public.orcamento_item_destinos (id, item_id, moeda, ordem, idioma_destino, preco_unitario, preco_video,
                                              fornecedor_id, fornecedor_moeda, fornecedor_valor, fornecedor_prazo_du,
                                              acrescimo_pct, valor_cliente_manual) values
    (v_dA1, v_iA1, 'BRL', 0, 'en', 0.5, 1.5, v_f1, 'BRL', 300, 3, 10, 99),
    (v_dA2, v_iA2, 'BRL', 0, 'en', 0.7, null, null, null, null, null, null, null),
    (v_dA3, v_iA3, 'BRL', 0, 'pt', 0.4, null, v_f1, 'BRL', 120, 2, null, null),
    (v_dB, v_iB, 'BRL', 0, 'en', null, null, v_f1, 'BRL', 80, 2, null, null),
    (v_dC, v_iC, 'BRL', 0, 'en', null, null, null, null, null, null, null, null),
    (v_dD, v_iD, 'BRL', 0, 'en', null, null, null, null, null, null, null, null);
  insert into public.orcamento_destino_profissionais (destino_id, moeda, ordem, pessoa_id, valor)
    values (v_dA3, 'BRL', 0, v_f1, 40);
  insert into public.orcamento_item_arquivos (item_id, ordem, nome, paginas) values
    (v_iA1, 0, 'manual.docx', 5), (v_iA3, 0, 'contrato.pdf', 12);
  insert into public.orcamento_item_extras (item_id, moeda, tipo, quantidade, valor, acrescimo_pct) values
    (v_iA1, 'BRL', 'cdt', 1, 20, 5);
  insert into public.orcamento_item_eventos (item_id, ordem, data, inicio, fim) values
    (v_iA3, 0, '2026-12-20', '09:00', '12:00');
  insert into public.orcamento_item_paginas_previstas (item_id, ordem, descricao, paginas, palavras) values
    (v_iA3, 0, 'Anexo', 3, 900);

  -- Os originais viram jobs pelo caminho normal (aprovar_orcamento), com número da fila
  perform public._t_como('coordenacao');
  v_jA := (public.aprovar_orcamento(v_oA, v_opA, public._t_etapas(v_oA), v_prazo, 250.00) ->> 'job_id')::uuid;
  v_jB := (public.aprovar_orcamento(v_oB, v_opB, public._t_etapas(v_oB), v_prazo, 100.00) ->> 'job_id')::uuid;
  v_jC := (public.aprovar_orcamento(v_oC, v_opC, public._t_etapas(v_oC), v_prazo, 100.00) ->> 'job_id')::uuid;
  v_jD := (public.aprovar_orcamento(v_oD, v_opD, public._t_etapas(v_oD), v_prazo, 100.00) ->> 'job_id')::uuid;
  reset role;
  select numero into v_numA from public.jobs where id = v_jA;
  select numero into v_numB from public.jobs where id = v_jB;
  perform public._t_igual('A: número do job da fila', v_numA::text, (v_ultimo + 1)::text);
  perform public._t_igual('contador de job depois dos 4 originais',
    (select ultimo from public.contadores where tipo = 'job')::text, (v_ultimo + 4)::text);
  select ultimo into v_ultimo from public.contadores where tipo = 'job';
  select count(*) into v_livres from public.numeros_livres where tipo = 'job' and usado_em is null;

  -- 1. Permissões ---------------------------------------------------------------------------------------------------
  foreach v_f in array array['public.criar_orcamento_sem_cobranca(uuid, uuid[], timestamptz)'] loop
    perform public._t_igual('authenticated executa', has_function_privilege('authenticated', v_f, 'execute')::text, 'true');
    perform public._t_igual('anon não executa', has_function_privilege('anon', v_f, 'execute')::text, 'false');
    perform public._t_igual('service_role não executa', has_function_privilege('service_role', v_f, 'execute')::text, 'false');
  end loop;
  foreach v_f in array array['public.jobs_sem_cobranca_valida()', 'public.orcamentos_sem_cobranca_valida()',
      'public.financeiro_sem_valor_recusa()'] loop
    perform public._t_igual('interna sem grant: ' || v_f, (has_function_privilege('authenticated', v_f, 'execute')
      or has_function_privilege('anon', v_f, 'execute') or has_function_privilege('service_role', v_f, 'execute'))::text, 'false');
  end loop;
  foreach v_perfil in array array['financeiro', 'executor', 'inativo'] loop
    perform public._t_como(v_perfil);
    perform public._t_erra(public._t_cria(v_jA, array[v_iA3]), '[42501]');
    reset role;
  end loop;
  perform public._t_anonimo();
  perform public._t_erra(public._t_cria(v_jA, array[v_iA3]), '[42501]');
  reset role;
  set local role service_role;
  perform public._t_erra(public._t_cria(v_jA, array[v_iA3]), '[42501]');
  reset role;
  foreach v_perfil in array array['coordenacao', 'comercial'] loop
    perform public._t_como(v_perfil);
    perform public._t_erra(public._t_cria(v_zero, array[v_iA3]), 'Job não encontrado');
    reset role;
  end loop;

  -- 2. Recusas de dados e de estado (nada gravado) ------------------------------------------------------------------------
  perform public._t_como('comercial');
  perform public._t_erra(public._t_cria(v_jA, null), 'Marque pelo menos um serviço');
  perform public._t_erra(public._t_cria(v_jA, '{}'), 'Marque pelo menos um serviço');
  perform public._t_erra(public._t_cria(v_jA, array[v_zero]), 'não faz parte deste job');
  perform public._t_erra(public._t_cria(v_jA, array[v_iA3, v_iB]), 'não faz parte deste job');
  perform public._t_erra(public._t_cria(v_jA, array[v_iA3], '2000-01-01T00:00:00Z'), '[PT409]');
  reset role;
  perform public._t_igual('recusas não criam orçamento',
    (select count(*) from public.orcamentos where job_original_id is not null)::text, '0');

  -- 3. Criar com um serviço (iA3): a cópia ----------------------------------------------------------------------------------
  perform public._t_como('comercial');
  v_r := public.criar_orcamento_sem_cobranca(v_jA, array[v_iA3, v_iA3]);
  reset role;
  v_s1 := (v_r ->> 'orcamento_id')::uuid;
  perform public._t_igual('S1: número do orçamento do original', v_r ->> 'numero', v_nA::text);
  perform public._t_igual('S1: ligado ao job original', v_r ->> 'job_original_id', v_jA::text);
  perform public._t_igual('S1: um serviço', v_r ->> 'itens', '1');
  perform public._t_igual('S1: cabeçalho',
    (select concat_ws('|', numero, job_original_id = v_jA, moeda, total_manual, dispensa_minimo, documento_fiscal,
                      urgente, com_opcoes, previa, coalesce(enviado_em::text, '-'), coalesce(arquivado_em::text, '-'),
                      consultor_id = v_com, cliente_id = v_cli, coalesce(valor_minimo::text, '-'),
                      coalesce(condicao_pagamento, '-'), prazo_tipo, coalesce(prazo::text, '-'), origem)
     from public.orcamentos where id = v_s1),
    concat_ws('|', v_nA, 't', 'BRL', '0.00', 't', 'sem', 'f', 'f', 'f', '-', '-', 't', 't', '-',
              '-', 'ideal', '-', 'sistema'));
  perform public._t_igual('S1: uma opção com total 0',
    (select count(*) || '|' || max(numero) || '|' || max(total_sistema) from public.orcamento_opcoes where orcamento_id = v_s1), '1|1|0.00');
  perform public._t_igual('S1: serviço copiado sem preço e com id novo',
    (select concat_ws('|', count(*), max(i.ordem), max(i.moeda), max(i.servico), max(i.idioma_origem), coalesce(max(i.preco_sugerido)::text, '-'),
                      (max(i.id::text) <> v_iA3::text))
     from public.orcamento_itens i join public.orcamento_opcoes op on op.id = i.opcao_id where op.orcamento_id = v_s1),
    '1|0|BRL|simples|fr|-|t');
  perform public._t_igual('S1: destino sem preço ao cliente e COM a cotação do fornecedor',
    (select concat_ws('|', count(*), coalesce(max(d.preco_unitario)::text, '-'), coalesce(max(d.preco_video)::text, '-'),
                      coalesce(max(d.acrescimo_pct)::text, '-'), coalesce(max(d.valor_cliente_manual)::text, '-'),
                      max(d.fornecedor_id::text), max(d.fornecedor_valor), max(d.fornecedor_moeda), max(d.fornecedor_prazo_du),
                      max(d.idioma_destino))
     from public.orcamento_item_destinos d join public.orcamento_itens i on i.id = d.item_id
     join public.orcamento_opcoes op on op.id = i.opcao_id where op.orcamento_id = v_s1),
    concat_ws('|', 1, '-', '-', '-', '-', v_f1, '120.00', 'BRL', 2, 'pt'));
  perform public._t_igual('S1: intérprete, arquivo, evento e página prevista copiados',
    (select (select count(*) || '/' || max(pr.valor) from public.orcamento_destino_profissionais pr
             join public.orcamento_item_destinos d on d.id = pr.destino_id join public.orcamento_itens i on i.id = d.item_id
             join public.orcamento_opcoes op on op.id = i.opcao_id where op.orcamento_id = v_s1)
        || '|' || (select string_agg(a.nome, ',') from public.orcamento_item_arquivos a join public.orcamento_itens i on i.id = a.item_id
                   join public.orcamento_opcoes op on op.id = i.opcao_id where op.orcamento_id = v_s1)
        || '|' || (select count(*) from public.orcamento_item_eventos e join public.orcamento_itens i on i.id = e.item_id
                   join public.orcamento_opcoes op on op.id = i.opcao_id where op.orcamento_id = v_s1)
        || '|' || (select count(*) from public.orcamento_item_paginas_previstas e join public.orcamento_itens i on i.id = e.item_id
                   join public.orcamento_opcoes op on op.id = i.opcao_id where op.orcamento_id = v_s1)),
    '1/40.00|contrato.pdf|1|1');
  perform public._t_igual('A original intacto',
    (select count(*) from public.orcamento_itens i where i.opcao_id = v_opA)
      || '|' || (select preco_unitario from public.orcamento_item_destinos where id = v_dA3)
      || '|' || (select fornecedor_valor from public.orcamento_item_destinos where id = v_dA1)
      || '|' || (select count(*) from public.orcamento_item_arquivos where item_id = v_iA3),
    '3|0.4000|300.00|1');
  perform public._t_igual('nenhum contador andou',
    (select ultimo from public.contadores where tipo = 'job')::text || '|' || (select ultimo from public.contadores where tipo = 'orcamento')::text
      || '|' || (select count(*) from public.numeros_livres where tipo = 'job' and usado_em is null),
    v_ultimo || '|' || v_ultimo_orc || '|' || v_livres);

  -- 4. Criar escolhendo só o serviço derivado: o de origem vai junto; ordem e ligação refeitas --------------------------------
  perform public._t_como('coordenacao');
  v_r := public.criar_orcamento_sem_cobranca(v_jA, array[v_iA2]);
  reset role;
  v_s2 := (v_r ->> 'orcamento_id')::uuid;
  perform public._t_igual('S2: dois serviços (o derivado e a origem)', v_r ->> 'itens', '2');
  perform public._t_igual('S2: mesmo número do original, de novo', v_r ->> 'numero', v_nA::text);
  perform public._t_igual('S2: ordem 0 e 1, origem refeita para o item novo',
    (select string_agg(i.idioma_origem || ':' || i.ordem || ':' || coalesce(
       (select o.idioma_origem from public.orcamento_itens o where o.id = i.item_origem_de_id), '-'), ',' order by i.ordem)
     from public.orcamento_itens i join public.orcamento_opcoes op on op.id = i.opcao_id where op.orcamento_id = v_s2),
    'pt:0:-,es:1:pt');
  perform public._t_igual('S2: o extra da origem foi sem valor',
    (select coalesce(x.valor::text, '-') || '|' || coalesce(x.acrescimo_pct::text, '-') || '|' || x.moeda || '|' || x.quantidade
     from public.orcamento_item_extras x join public.orcamento_itens i on i.id = x.item_id
     join public.orcamento_opcoes op on op.id = i.opcao_id where op.orcamento_id = v_s2), '-|-|BRL|1');
  perform public._t_igual('S2: nenhum item do original foi tocado',
    (select count(*) from public.orcamento_itens where id in (v_iA1, v_iA2, v_iA3))::text, '3');

  -- Os três de uma vez (S3), a partir do mesmo job
  perform public._t_como('comercial');
  v_r := public.criar_orcamento_sem_cobranca(v_jA, array[v_iA1, v_iA2, v_iA3], null);
  reset role;
  v_s3 := (v_r ->> 'orcamento_id')::uuid;
  perform public._t_igual('S3: três serviços', v_r ->> 'itens', '3');
  perform public._t_igual('orçamentos de número ' || v_nA,
    (select count(*) from public.orcamentos where numero = v_nA)::text, '4');   -- o original e os três internos
  perform public._t_igual('nenhum contador andou (3 internos)',
    (select ultimo from public.contadores where tipo = 'job')::text || '|' || (select ultimo from public.contadores where tipo = 'orcamento')::text
      || '|' || (select count(*) from public.numeros_livres where tipo in ('job', 'orcamento') and usado_em is null),
    v_ultimo || '|' || v_ultimo_orc || '|' || v_livres);

  -- 5. Unicidade parcial e gatilhos de integridade ---------------------------------------------------------------------------
  perform public._t_erra(format('insert into public.orcamentos (numero, cliente_id) values (%s, %L)', v_nA, v_cli),
    'orcamentos_numero_unico');
  insert into public.orcamentos (id, numero_legado, cliente_id, moeda, consultor_id)
    values (v_oE, 'T120-E-' || v_oE, v_cli, 'BRL', v_com);
  insert into public.orcamento_opcoes (id, orcamento_id, moeda, numero) values (v_opE, v_oE, 'BRL', 1);
  perform public._t_erra(format('insert into public.jobs (orcamento_id, opcao_id, numero) values (%L, %L, %s)', v_oE, v_opE, v_numA),
    'jobs_numero_unico');
  -- número diferente do original; original ligado; original inexistente
  perform public._t_erra(format('insert into public.orcamentos (numero, cliente_id, job_original_id) values (%s, %L, %L)',
    v_nA + 500, v_cli, v_jA), 'mesmo número do orçamento do job original');
  perform public._t_erra(format('insert into public.orcamentos (numero, cliente_id, job_original_id) values (%s, %L, %L)',
    v_nA, v_cli, v_zero), 'Job original não encontrado');
  perform public._t_erra(format('insert into public.orcamentos (cliente_id, job_original_id) values (%L, %L)', v_cli, v_jA),
    'mesmo número do orçamento do job original');
  perform public._t_erra(format('update public.orcamentos set job_original_id = null where id = %L', v_s1),
    'não pode ser alterada');
  perform public._t_erra(format('update public.orcamentos set job_original_id = %L where id = %L', v_jA, v_oB),
    'não pode ser alterada');
  perform public._t_erra(format('update public.orcamentos set enviado_em = now() where id = %L', v_s1),
    'orcamentos_ligado_nao_enviado');
  perform public._t_erra(format('update public.jobs set job_original_id = %L where id = %L', v_jA, v_jB),
    'não pode ser alterada');
  perform public._t_erra(format('update public.jobs set job_original_id = id where id = %L', v_jB), 'não pode ser alterada');
  -- job ligado: número diferente; orçamento comum; orçamento ligado em job comum
  perform public._t_erra(format(
    'insert into public.jobs (orcamento_id, opcao_id, numero, job_original_id) select %L, op.id, %s, %L from public.orcamento_opcoes op where op.orcamento_id = %L',
    v_s1, v_numA + 500, v_jA, v_s1), 'mesmo número do job original');
  perform public._t_erra(format(
    'insert into public.jobs (orcamento_id, opcao_id, numero, job_original_id) select %L, op.id, %s, %L from public.orcamento_opcoes op where op.orcamento_id = %L',
    v_oB, v_numA, v_jA, v_oB), 'precisa ser o do mesmo job original');
  perform public._t_erra(format(
    'insert into public.jobs (orcamento_id, opcao_id, numero) select %L, op.id, %s from public.orcamento_opcoes op where op.orcamento_id = %L',
    v_s1, v_numA + 600, v_s1), 'só vira trabalho sem cobrança');

  -- 6. Aprovar o orçamento interno S1 (valor zero, sem mínimo, sem gastar número) -----------------------------------------------
  perform public._t_como('financeiro');
  perform public._t_erra(public._t_aprova(v_s1, (select id from public.orcamento_opcoes where orcamento_id = v_s1),
    public._t_etapas(v_s1), v_prazo, '0'), '[42501]');
  reset role;
  perform public._t_como('comercial');
  perform public._t_erra(public._t_aprova(v_s1, (select id from public.orcamento_opcoes where orcamento_id = v_s1),
    public._t_etapas(v_s1), v_prazo, '100'), 'não tem valor');
  perform public._t_erra(public._t_aprova(v_s1, (select id from public.orcamento_opcoes where orcamento_id = v_s1),
    public._t_etapas(v_s1), v_prazo, '0.01'), 'não tem valor');
  reset role;
  perform public._t_igual('recusa de valor não cria job', (select count(*) from public.jobs where orcamento_id = v_s1)::text, '0');

  perform public._t_como('comercial');
  v_r := public.aprovar_orcamento(v_s1, (select id from public.orcamento_opcoes where orcamento_id = v_s1),
    public._t_etapas(v_s1), v_prazo, 0);
  reset role;
  v_l1 := (v_r ->> 'job_id')::uuid;
  select * into v_job from public.jobs where id = v_l1;
  v_copia := v_job.orcamento_aprovado;
  perform public._t_igual('L1: mesmo número do job original', v_job.numero::text || '|' || (v_r ->> 'numero'), v_numA || '|' || v_numA);
  perform public._t_igual('L1: ligado ao original', v_job.job_original_id::text, v_jA::text);
  perform public._t_igual('L1: valor zero em reais na cópia', (v_copia ->> 'valor') || '|' || (v_copia ->> 'moeda'), '0.00|BRL');
  perform public._t_igual('L1: mínimo do cliente não congelou', coalesce((select valor_minimo::text from public.orcamentos where id = v_s1), '-'), '-');
  perform public._t_igual('L1: quem aprovou', v_job.aprovado_por::text, v_com::text);
  perform public._t_igual('L1: etapas geradas (3, uma parte cada)',
    (select count(*) || '/' || count(distinct p.etapa_id) from public.job_etapas e join public.job_etapa_partes p on p.etapa_id = e.id
     where e.job_id = v_l1 and e.origem = 'gerada'), '3/3');
  perform public._t_igual('L1: TRD com o fornecedor da cotação',
    (select p.executor_id::text from public.job_etapa_partes p join public.job_etapas e on e.id = p.etapa_id
     where e.job_id = v_l1 and e.etapa_cod = 'TRD'), v_f1::text);
  perform public._t_igual('L1: orçamento tem job', public.orcamento_tem_job(v_s1)::text, 'true');
  perform public._t_igual('aprovar não gastou número (job e orçamento)',
    (select ultimo from public.contadores where tipo = 'job')::text || '|' || (select ultimo from public.contadores where tipo = 'orcamento')::text
      || '|' || (select count(*) from public.numeros_livres where tipo in ('job', 'orcamento') and usado_em is null),
    v_ultimo || '|' || v_ultimo_orc || '|' || v_livres);
  if not exists (select 1 from public.auditoria where tabela = 'jobs' and registro_id = v_l1::text and acao = 'insert'
                 and contexto = format('aprovação sem cobrança: orçamento %s → job %s', v_nA, v_numA)) then
    raise exception 'FALHOU: auditoria do job ligado sem o contexto da aprovação';
  end if;
  -- clique duplo: nada de segundo job
  perform public._t_como('coordenacao');
  perform public._t_erra(public._t_aprova(v_s1, (select id from public.orcamento_opcoes where orcamento_id = v_s1),
    public._t_etapas(v_s1), v_prazo, '0'), 'Este orçamento já foi aprovado.');
  reset role;
  perform public._t_igual('um job só no orçamento interno', (select count(*) from public.jobs where orcamento_id = v_s1)::text, '1');

  -- Os outros dois (dois ou mais trabalhos sem cobrança do mesmo job usam o mesmo número)
  perform public._t_como('comercial');
  v_l2 := (public.aprovar_orcamento(v_s2, (select id from public.orcamento_opcoes where orcamento_id = v_s2),
    public._t_etapas(v_s2), v_prazo, 0) ->> 'job_id')::uuid;
  v_l3 := (public.aprovar_orcamento(v_s3, (select id from public.orcamento_opcoes where orcamento_id = v_s3),
    public._t_etapas(v_s3), v_prazo, 0) ->> 'job_id')::uuid;
  reset role;
  perform public._t_igual('o original e três ligados com o mesmo número',
    (select count(*) from public.jobs where numero = v_numA)::text, '4');
  perform public._t_igual('só o original é "comum" entre eles',
    (select count(*) from public.jobs where numero = v_numA and job_original_id is null)::text, '1');
  perform public._t_igual('contadores iguais depois dos três',
    (select ultimo from public.contadores where tipo = 'job')::text || '|' || (select ultimo from public.contadores where tipo = 'orcamento')::text,
    v_ultimo || '|' || v_ultimo_orc);

  -- 7. Custo de fornecedor existe e aceita zero manual (R8) -----------------------------------------------------------------
  select p.id into v_parte from public.job_etapa_partes p join public.job_etapas e on e.id = p.etapa_id
    where e.job_id = v_l1 and e.etapa_cod = 'TRD';
  perform public._t_como('coordenacao');
  perform public.informar_custo(p_parte_id => v_parte, p_valor => 300, p_moeda => 'BRL');
  reset role;
  perform public._t_igual('custo do fornecedor no trabalho sem cobrança', (select valor_final::text from public.custos where parte_id = v_parte), '300.00');
  perform public._t_como('coordenacao');
  perform public.informar_custo(p_parte_id => v_parte, p_valor => 0, p_moeda => 'BRL');
  reset role;
  perform public._t_igual('custo zero informado à mão vale', (select valor_final::text from public.custos where parte_id = v_parte), '0.00');

  -- 8. Entregue: sem aviso de nota; nada de nota, pendência ou recebimento (R5) -----------------------------------------------
  update public.job_etapa_partes p set concluida_em = now()
  from public.job_etapas e where e.id = p.etapa_id and e.job_id = v_l1;
  perform public._t_como('coordenacao');
  perform public.marcar_disponivel_para_liberar(v_l1);
  reset role;
  perform public._t_como('comercial');
  v_r := public.liberar_job(v_l1);
  reset role;
  perform public._t_igual('L1 liberado, sem aviso de nota',
    (select (liberado_em is not null)::text from public.jobs where id = v_l1) || '|' || coalesce(v_r ->> 'aviso_faturar', '-') || '|'
      || (select count(*) from public.avisos where job_id = v_l1 and tipo = 'faturar'), 'true|-|0');
  perform public._t_como('financeiro');
  perform public._t_erra(format('select public.registrar_emissao(array[%L]::uuid[], ''nf'', ''N-120'', (now() at time zone ''America/Sao_Paulo'')::date)', v_l1),
    'sem emissão');
  perform public._t_erra(format('select public.registrar_pendencia(array[%L]::uuid[], ''dados'', null)', v_l1),
    'valor zero');
  perform public._t_erra(format(
    'select public.registrar_recebimentos(%L::jsonb, (now() at time zone ''America/Sao_Paulo'')::date, ''boleto'', null)',
    jsonb_build_array(jsonb_build_object('job_id', v_l1, 'valor', '10.00'))), 'valor zero');
  reset role;
  perform public._t_erra(format('insert into public.recebimentos (job_id, moeda, valor, data, forma_pagamento) values (%L, ''BRL'', 10, (now() at time zone ''America/Sao_Paulo'')::date, ''boleto'')', v_l1),
    'valor zero');
  perform public._t_erra(format('insert into public.pendencias_faturamento (job_id, tipo) values (%L, ''dados'')', v_l1), 'valor zero');
  perform public._t_erra(format('insert into public.documento_fiscal_jobs (documento_fiscal_id, job_id, moeda, valor) values (%L, %L, ''BRL'', 10)',
    gen_random_uuid(), v_l1), 'valor zero');
  perform public._t_igual('nenhum lançamento financeiro no trabalho sem cobrança',
    ((select count(*) from public.recebimentos where job_id = v_l1) + (select count(*) from public.pendencias_faturamento where job_id = v_l1)
       + (select count(*) from public.documento_fiscal_jobs where job_id = v_l1))::text, '0');
  -- o job original continua aceitando pendência normalmente (o gatilho só olha o valor zero)
  perform public._t_como('financeiro');
  perform public.registrar_pendencia(array[v_jA], 'dados', null);
  reset role;
  perform public._t_igual('original aceita pendência', (select count(*) from public.pendencias_faturamento where job_id = v_jA)::text, '1');

  -- 9. Criar a partir de um trabalho sem cobrança: liga à raiz, nunca em cadeia (R6) ------------------------------------------------
  perform public._t_como('coordenacao');
  v_r := public.criar_orcamento_sem_cobranca(v_l1, array[((select orcamento_aprovado -> 'itens_aprovados' ->> 0 from public.jobs where id = v_l1))::uuid]);
  reset role;
  perform public._t_igual('S4: liga à raiz e usa o mesmo número', (v_r ->> 'job_original_id') || '|' || (v_r ->> 'numero'), v_jA || '|' || v_nA);
  perform public._t_igual('S4: serviço do job ligado copiado', v_r ->> 'itens', '1');
  v_s4 := (v_r ->> 'orcamento_id')::uuid;
  perform public._t_igual('orçamento ligado sempre à raiz',
    (select count(*) from public.orcamentos where job_original_id is not null and job_original_id <> v_jA)::text, '0');
  perform public._t_erra(format('insert into public.orcamentos (numero, cliente_id, job_original_id) values (%s, %L, %L)', v_nA, v_cli, v_l1),
    'nunca a outro trabalho sem cobrança');

  -- 10. Desfazer: o ligado não solta o número; o original com ligado ativo não desfaz (R10) -----------------------------------------
  perform public._t_como('coordenacao');
  perform public._t_erra(format('select public.desfazer_aprovacao(%L::uuid)', v_jA),
    'Este job tem trabalho sem cobrança ligado. Desfaça primeiro o trabalho sem cobrança.');
  perform public._t_erra(format('select public.desfazer_aprovacao(%L::uuid)', v_l1), 'já foi liberado');
  v_r := public.desfazer_aprovacao(v_l2);
  reset role;
  perform public._t_igual('L2 desfeito: sem número, número não liberado', coalesce(v_r ->> 'numero_liberado', '-') || '|'
    || (select coalesce(numero::text, '-') || '|' || (aprovacao_desfeita_em is not null) || '|' || job_original_id::text from public.jobs where id = v_l2),
    '-|-|true|' || v_jA);
  perform public._t_igual('número do original não foi para a fila',
    (select count(*) from public.numeros_livres where tipo = 'job' and numero = v_numA)::text || '|'
      || (select count(*) from public.numeros_livres where tipo = 'job' and usado_em is null), '0|' || v_livres);
  perform public._t_igual('orçamento interno de L2 voltou a ser editável', public.orcamento_tem_job(v_s2)::text, 'false');
  -- aprovar o mesmo orçamento interno de novo: outro job, o mesmo número
  perform public._t_como('comercial');
  v_n := (public.aprovar_orcamento(v_s2, (select id from public.orcamento_opcoes where orcamento_id = v_s2),
    public._t_etapas(v_s2), v_prazo, 0) ->> 'numero')::integer;
  reset role;
  perform public._t_igual('reaprovado com o mesmo número', v_n::text, v_numA::text);
  -- descartar o interno ainda não aprovado (S4): arquiva e não solta número nenhum
  perform public._t_como('comercial');
  perform public.descartar_orcamento(v_s4);
  reset role;
  perform public._t_igual('S4 descartado, nenhum número liberado',
    (select count(*) from public.numeros_livres where tipo in ('job', 'orcamento') and usado_em is null)::text, v_livres::text);
  -- orçamento interno nunca é enviado
  perform public._t_como('coordenacao');
  v_r := public.criar_orcamento_sem_cobranca(v_jA, array[v_iA3]);
  perform public._t_erra(format('select public.marcar_enviado(%L::uuid)', v_r ->> 'orcamento_id'), 'orcamentos_ligado_nao_enviado');
  reset role;

  -- Desfaz os outros ligados ativos, depois o original: L1 (liberado) sai por cancelamento e ainda guarda o número
  perform public._t_como('coordenacao');
  perform public.desfazer_aprovacao(v_l3);
  perform public.desfazer_aprovacao((select id from public.jobs where orcamento_id = v_s2 and aprovacao_desfeita_em is null));
  perform public._t_erra(format('select public.desfazer_aprovacao(%L::uuid)', v_jA), 'Desfaça primeiro o trabalho sem cobrança');
  reset role;
  update public.jobs set cancelado_em = now(), motivo_cancelamento = 'teste' where id = v_l1;
  perform public._t_como('coordenacao');
  v_r := public.desfazer_aprovacao(v_jA);
  reset role;
  perform public._t_igual('original desfeito com ligado cancelado: o número não vai para a fila',
    coalesce(v_r ->> 'numero_liberado', '-') || '|' || (select count(*) from public.numeros_livres where tipo = 'job' and usado_em is null),
    '-|' || v_livres);
  -- criar a partir de job desfeito ou cancelado
  perform public._t_como('comercial');
  perform public._t_erra(public._t_cria(v_jA, array[v_iA3]), 'foi desfeita');
  perform public._t_erra(public._t_cria(v_l1, array[v_iA3]), 'foi cancelado');
  reset role;

  -- 11. Original B: ligado ativo, original cancelado, ligado cancelado --------------------------------------------------------------
  perform public._t_como('coordenacao');
  v_r := public.criar_orcamento_sem_cobranca(v_jB, array[v_iB]);
  v_s1 := (v_r ->> 'orcamento_id')::uuid;
  v_r := public.criar_orcamento_sem_cobranca(v_jB, array[v_iB]);
  v_s2 := (v_r ->> 'orcamento_id')::uuid;
  reset role;
  perform public._t_como('comercial');
  v_l1 := (public.aprovar_orcamento(v_s1, (select id from public.orcamento_opcoes where orcamento_id = v_s1),
    public._t_etapas(v_s1), v_prazo, 0) ->> 'job_id')::uuid;
  reset role;
  perform public._t_igual('B: ligado com o número do original', (select numero::text from public.jobs where id = v_l1), v_numB::text);
  -- original cancelado: não cria nem aprova (o segundo interno já existia)
  update public.jobs set cancelado_em = now(), motivo_cancelamento = 'teste' where id = v_jB;
  perform public._t_como('coordenacao');
  perform public._t_erra(public._t_cria(v_jB, array[v_iB]), 'foi cancelado');
  perform public._t_erra(public._t_cria(v_l1, array[(select (orcamento_aprovado -> 'itens_aprovados' ->> 0)::uuid from public.jobs where id = v_l1)]),
    'O job original foi cancelado');
  perform public._t_erra(public._t_aprova(v_s2, (select id from public.orcamento_opcoes where orcamento_id = v_s2),
    public._t_etapas(v_s2), v_prazo, '0'), 'O job original foi cancelado');
  reset role;
  update public.jobs set cancelado_em = null, motivo_cancelamento = null where id = v_jB;
  -- ligado cancelado deixa desfazer o original, mas o número fica com ele
  update public.jobs set cancelado_em = now(), motivo_cancelamento = 'teste' where id = v_l1;
  perform public._t_como('coordenacao');
  v_r := public.desfazer_aprovacao(v_jB);
  reset role;
  perform public._t_igual('B desfeito: número não liberado com ligado cancelado', coalesce(v_r ->> 'numero_liberado', '-'), '-');
  perform public._t_igual('B: o ligado cancelado guarda o número',
    (select numero::text from public.jobs where id = v_l1) || '|' || (select count(*) from public.numeros_livres where tipo = 'job' and numero = v_numB), v_numB || '|0');
  -- o orçamento interno ainda não aprovado do original desfeito não aprova
  perform public._t_como('coordenacao');
  perform public._t_erra(public._t_aprova(v_s2, (select id from public.orcamento_opcoes where orcamento_id = v_s2),
    public._t_etapas(v_s2), v_prazo, '0'), 'aprovação do job original foi desfeita');
  reset role;

  -- 12. Original D (orçamento antigo, sem número): recusa criar; sem ligados o número volta à fila ---------------------------------------
  perform public._t_como('coordenacao');
  perform public._t_erra(public._t_cria(v_jD, array[v_iD]), 'é antigo e não tem número');
  select numero into v_n from public.jobs where id = v_jD;
  v_r := public.desfazer_aprovacao(v_jD);
  reset role;
  perform public._t_igual('D: sem ligados, o número volta à fila', v_r ->> 'numero_liberado', v_n::text);

  -- 13. Original C em stand by: não impede criar nem aprovar ----------------------------------------------------------------------
  perform public._t_como('coordenacao');
  perform public.entrar_standby(v_jC, 'teste do trabalho sem cobrança');
  v_r := public.criar_orcamento_sem_cobranca(v_jC, array[v_iC]);
  reset role;
  v_s1 := (v_r ->> 'orcamento_id')::uuid;
  perform public._t_como('coordenacao');
  v_l1 := (public.aprovar_orcamento(v_s1, (select id from public.orcamento_opcoes where orcamento_id = v_s1),
    public._t_etapas(v_s1), v_prazo, 0) ->> 'job_id')::uuid;
  reset role;
  perform public._t_igual('C em stand by: ligado criado com o número do original',
    (select numero::text from public.jobs where id = v_l1), (select numero::text from public.jobs where id = v_jC));

  -- 14. Ninguém grava as colunas novas direto (sem grant): 42501 ---------------------------------------------------------------------
  foreach v_perfil in array array['coordenacao', 'comercial', 'financeiro'] loop
    perform public._t_como(v_perfil);
    perform public._t_erra('update public.orcamentos set job_original_id = null where false', '[42501]');
    perform public._t_erra('update public.jobs set job_original_id = null where false', '[42501]');
    perform public._t_erra(format('insert into public.orcamentos (cliente_id, job_original_id) values (%L, %L)', v_cli, v_zero), '[42501]');
    reset role;
  end loop;

  set constraints all immediate;
end
$teste$;

select 'tudo certo' as resultado;

rollback;
