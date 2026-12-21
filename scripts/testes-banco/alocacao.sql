-- Teste de comportamento da gravação da alocação (T-70 e T-71 parte B, salvar_alocacao) contra o banco descartável do CI (npm run teste:banco).
-- Tudo roda numa transação que termina em ROLLBACK: nada fica gravado.
--
--   npx supabase db query -f scripts/testes-banco/alocacao.sql
--
-- Usa as pessoas de teste `rls:*` (npm run rls:preparar) só para entrar com cada perfil, e um cliente da homologação
-- (npm run dados-teste). Os executores (internos com e sem capacidade, administrativo, desativado, externos simples,
-- juramentado e cotado) são criados aqui dentro, como dono do banco, e somem no rollback; nenhuma parte fica com
-- rls:executor. Se algo estiver errado, o script para com "FALHOU: ..."; se tudo passar, devolve "tudo certo".
-- Dentro de uma transação now() não muda: a versão (PT409) é conferida com uma data antiga.
-- Duas sessões ao mesmo tempo: scripts/testes-banco/concorrencia-alocacao.mjs.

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
-- Linha de p_partes / p_etapas com a versão atual (ou a informada), lida como dono do banco.
create function public._t_p(p_id uuid, p_exec uuid, p_prazo text, p_hora text, p_versao timestamptz default null)
returns jsonb language sql security definer set search_path = public as $$
  select jsonb_build_object('id', p_id,
    'atualizado_em', coalesce(p_versao, (select atualizado_em from public.job_etapa_partes where id = p_id)),
    'executor_id', p_exec, 'prazo', p_prazo, 'prazo_hora', p_hora)
$$;
create function public._t_e(p_id uuid, p_ordem integer, p_rf boolean, p_rp boolean, p_versao timestamptz default null)
returns jsonb language sql security definer set search_path = public as $$
  select jsonb_build_object('id', p_id,
    'atualizado_em', coalesce(p_versao, (select atualizado_em from public.job_etapas where id = p_id)),
    'ordem', p_ordem, 'revisor_finaliza', p_rf, 'revisao_paralela', p_rp)
$$;
-- A chamada em texto, para _t_erra.
create function public._t_sql(p_job uuid, p_etapas jsonb, p_partes jsonb) returns text language sql as $$
  select format('select public.salvar_alocacao(%L, %L::jsonb, %L::jsonb)', p_job, p_etapas::text, p_partes::text)
$$;
-- Linhas de auditoria de um registro (lidas como dono do banco).
create function public._t_auditoria(p_tabela text, p_id uuid) returns text
language sql security definer set search_path = public as $$
  select count(*)::text from public.auditoria where tabela = p_tabela and registro_id = p_id::text
$$;
-- T-71: lidas de uma etapa (versões atuais), parte da divisão, etapa da divisão, parcial nova e a chamada com
-- p_divisoes em texto.
create function public._t_lidas(p_etapa uuid) returns jsonb
language sql security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'atualizado_em', atualizado_em) order by numero), '[]'::jsonb)
  from public.job_etapa_partes where etapa_id = p_etapa
$$;
create function public._t_pt(p_id uuid, p_exec uuid, p_prazo text, p_hora text, p_palavras integer, p_arqs uuid[],
  p_pc uuid default null, p_chave text default null) returns jsonb language sql as $$
  select jsonb_build_object('id', p_id, 'executor_id', p_exec, 'prazo', p_prazo, 'prazo_hora', p_hora,
    'palavras', p_palavras, 'arquivo_ids', to_jsonb(coalesce(p_arqs, '{}'::uuid[])), 'parcial_id', p_pc,
    'parcial_chave', p_chave)
$$;
create function public._t_div(p_etapa uuid, p_partes jsonb, p_lidas jsonb default null) returns jsonb
language sql security definer set search_path = public as $$
  select jsonb_build_object('etapa_id', p_etapa, 'lidas', coalesce(p_lidas, public._t_lidas(p_etapa)), 'partes', p_partes)
$$;
create function public._t_d1(p_etapa uuid, p_partes jsonb, p_parciais jsonb default '[]') returns jsonb
language sql security definer set search_path = public as $$
  select jsonb_build_object('parciais', p_parciais, 'etapas', jsonb_build_array(public._t_div(p_etapa, p_partes)))
$$;
create function public._t_pc(p_chave text, p_item uuid, p_arq uuid, p_numero integer, p_de integer, p_ate integer)
returns jsonb language sql as $$
  select jsonb_build_object('chave', p_chave, 'item_id', p_item, 'arquivo_id', p_arq, 'numero', p_numero,
    'pagina_de', p_de, 'pagina_ate', p_ate)
$$;
create function public._t_sqld(p_job uuid, p_div jsonb, p_partes jsonb default '[]') returns text language sql as $$
  select format('select public.salvar_alocacao(%L, %L::jsonb, %L::jsonb, %L::jsonb)', p_job, '[]', p_partes::text,
    p_div::text)
$$;
grant execute on function public._t_uid(text), public._t_como(text), public._t_anonimo(),
  public._t_erra(text, text), public._t_igual(text, text, text),
  public._t_p(uuid, uuid, text, text, timestamptz), public._t_e(uuid, integer, boolean, boolean, timestamptz),
  public._t_sql(uuid, jsonb, jsonb), public._t_auditoria(text, uuid), public._t_lidas(uuid),
  public._t_pt(uuid, uuid, text, text, integer, uuid[], uuid, text), public._t_div(uuid, jsonb, jsonb),
  public._t_d1(uuid, jsonb, jsonb), public._t_pc(text, uuid, uuid, integer, integer, integer),
  public._t_sqld(uuid, jsonb, jsonb) to public;

-- Orçamento com uma opção, para os jobs de estado (liberado, cancelado, desfeito).
create function public._t_orcamento(p_cli uuid, p_moeda text, out o uuid, out op uuid) language plpgsql as $$
begin
  o := gen_random_uuid();
  op := gen_random_uuid();
  insert into public.orcamentos (id, numero_legado, cliente_id, moeda) values (o, 'T70-' || o, p_cli, p_moeda::public.moeda);
  insert into public.orcamento_opcoes (id, orcamento_id, moeda, numero) values (op, o, p_moeda::public.moeda, 1);
end $$;

do $teste$
declare
  v_coord uuid;  v_cli uuid;
  -- executores criados aqui
  v_int1 uuid := gen_random_uuid();   -- interno com TRD e REV
  v_int2 uuid := gen_random_uuid();   -- interno só com REV
  v_adm  uuid := gen_random_uuid();   -- interno administrativo (Financeiro)
  v_inat uuid := gen_random_uuid();   -- interno com TRD, desativado depois de alocado
  v_ext  uuid := gen_random_uuid();   -- externo simples
  v_extj uuid := gen_random_uuid();   -- externo juramentado
  v_extc uuid := gen_random_uuid();   -- externo simples cotado no destino d1
  -- job J (R$): item i1 juramentada (destinos d1 cotado e d2), item i2 simples (d3)
  v_orc uuid := gen_random_uuid();  v_op uuid := gen_random_uuid();
  v_i1 uuid := gen_random_uuid();  v_i2 uuid := gen_random_uuid();
  v_d1 uuid := gen_random_uuid();  v_d2 uuid := gen_random_uuid();  v_d3 uuid := gen_random_uuid();
  v_job uuid := gen_random_uuid();
  v_e1 uuid := gen_random_uuid();  v_e2 uuid := gen_random_uuid();  v_e3 uuid := gen_random_uuid();
  v_e4 uuid := gen_random_uuid();  v_e5 uuid := gen_random_uuid();  v_e6 uuid := gen_random_uuid();
  v_e7 uuid := gen_random_uuid();  v_e8 uuid := gen_random_uuid();  v_e9 uuid := gen_random_uuid();
  v_p1 uuid := gen_random_uuid();  v_p2 uuid := gen_random_uuid();  v_p3 uuid := gen_random_uuid();
  v_p4 uuid := gen_random_uuid();  v_p5 uuid := gen_random_uuid();  v_p6 uuid := gen_random_uuid();
  v_p7 uuid := gen_random_uuid();  v_p8 uuid := gen_random_uuid();  v_p9 uuid := gen_random_uuid();
  -- job U (valor zero): um TRD
  v_orcu uuid := gen_random_uuid();  v_opu uuid := gen_random_uuid();  v_iu uuid := gen_random_uuid();
  v_du uuid := gen_random_uuid();  v_jobu uuid := gen_random_uuid();  v_eu uuid := gen_random_uuid();
  v_pu uuid := gen_random_uuid();
  -- jobs L (liberado), C (cancelado), D (aprovação desfeita)
  v_o record;
  v_jobl uuid := gen_random_uuid();  v_jobc uuid := gen_random_uuid();  v_jobd uuid := gen_random_uuid();
  v_velha timestamptz := '2000-01-01T00:00:00Z';
  v_json jsonb;
  v_aud  text;
  v_txt  text;
  -- T-71: job K (R$): item ik simples com 3 arquivos (destinos kd1, kd2), item ik2 com 1 arquivo (kd3)
  v_orck uuid := gen_random_uuid();  v_opk uuid := gen_random_uuid();
  v_ik uuid := gen_random_uuid();  v_ik2 uuid := gen_random_uuid();
  v_kd1 uuid := gen_random_uuid();  v_kd2 uuid := gen_random_uuid();  v_kd3 uuid := gen_random_uuid();
  v_ka1 uuid := gen_random_uuid();  v_ka2 uuid := gen_random_uuid();  v_ka3 uuid := gen_random_uuid();
  v_kb1 uuid := gen_random_uuid();  v_ua1 uuid := gen_random_uuid();  v_ua2 uuid := gen_random_uuid();
  v_jobk uuid := gen_random_uuid();
  v_k1 uuid := gen_random_uuid();   -- TRD kd1, 1 parte, priorizada
  v_k2 uuid := gen_random_uuid();   -- REV kd1, 1 parte com aviso
  v_k3 uuid := gen_random_uuid();   -- FIN kd1, 1 parte com o interno desativado
  v_k5 uuid := gen_random_uuid();   -- TRD kd2, parte iniciada
  v_k6 uuid := gen_random_uuid();   -- REV kd2, 4 partes: iniciada, limpa, com evento, com histórico de prazo
  v_k7 uuid := gen_random_uuid();   -- TRD kd3 (item ik2), concluída
  v_kp1 uuid := gen_random_uuid();  v_kp2 uuid := gen_random_uuid();  v_kp3 uuid := gen_random_uuid();
  v_kp5 uuid := gen_random_uuid();  v_kp7 uuid := gen_random_uuid();
  v_kp6a uuid := gen_random_uuid();  v_kp6b uuid := gen_random_uuid();
  v_kp6c uuid := gen_random_uuid();  v_kp6d uuid := gen_random_uuid();
  v_pck uuid := gen_random_uuid();  -- parcial do item ik2
  v_av uuid := gen_random_uuid();  v_av2 uuid := gen_random_uuid();
  v_prio timestamptz := '2026-12-01T12:00:00Z';
  v_n2 uuid;  v_n3 uuid;  v_pc1 uuid;  v_pc2 uuid;  v_fin2 uuid;
  v_pt jsonb;
begin
  select id into v_coord from public.pessoas where id_legado = 'rls:coordenacao';
  if v_coord is null or public._t_uid('executor') is null or public._t_uid('comercial') is null then
    raise exception 'FALHOU: pessoas de teste rls:* ausentes (npm run rls:preparar)';
  end if;
  select id into v_cli from public.clientes order by criado_em, id limit 1;
  if v_cli is null then
    raise exception 'FALHOU: falta cliente na homologação (npm run dados-teste)';
  end if;

  -- 0. Privilégios: só authenticated executa -------------------------------------------------------------------------
  perform public._t_igual('authenticated executa',
    has_function_privilege('authenticated', 'public.salvar_alocacao(uuid, jsonb, jsonb, jsonb)', 'execute')::text, 'true');
  perform public._t_igual('anon não executa',
    has_function_privilege('anon', 'public.salvar_alocacao(uuid, jsonb, jsonb, jsonb)', 'execute')::text, 'false');
  perform public._t_igual('service_role não executa',
    has_function_privilege('service_role', 'public.salvar_alocacao(uuid, jsonb, jsonb, jsonb)', 'execute')::text, 'false');
  perform public._t_igual('security definer',
    (select prosecdef::text from pg_proc where oid = 'public.salvar_alocacao(uuid, jsonb, jsonb, jsonb)'::regprocedure), 'true');
  perform public._t_igual('lock_timeout de 5 s e search_path fixo',
    (select array_to_string(proconfig, ' ') from pg_proc where oid = 'public.salvar_alocacao(uuid, jsonb, jsonb, jsonb)'::regprocedure),
    'search_path=public, pg_temp lock_timeout=5s');
  -- T-71 D1: uma versão só (a de 3 argumentos saiu); a conferência do executor é interna
  perform public._t_igual('sem a versão de 3 argumentos',
    (to_regprocedure('public.salvar_alocacao(uuid, jsonb, jsonb)') is null)::text, 'true');
  perform public._t_igual('só uma salvar_alocacao',
    (select count(*)::text from pg_proc where proname = 'salvar_alocacao' and pronamespace = 'public'::regnamespace), '1');
  perform public._t_igual('conferir_executor_da_parte sem execute',
    (has_function_privilege('authenticated', 'public.conferir_executor_da_parte(uuid)', 'execute')
     or has_function_privilege('anon', 'public.conferir_executor_da_parte(uuid)', 'execute')
     or has_function_privilege('service_role', 'public.conferir_executor_da_parte(uuid)', 'execute'))::text, 'false');
  perform public._t_igual('nenhum delete para papel nenhum (T-71)',
    (select count(*)::text from information_schema.role_table_grants
     where table_schema = 'public' and privilege_type = 'DELETE'
       and table_name in ('job_etapa_partes', 'parte_arquivos', 'job_parciais', 'avisos')
       and grantee in ('anon', 'authenticated', 'service_role')), '0');
  perform public._t_igual('aviso fica sem parte quando ela sai (D5)',
    (select confdeltype::text from pg_constraint where conname = 'avisos_parte_id_fkey'), 'n');

  -- 1. Dados (dono do banco; sem gastar número) ------------------------------------------------------------------------
  insert into public.pessoas (id, nome, tipo, funcao) values
    (v_int1, 'T70 Interno TRD REV', 'INT', 'Tradutor/Revisor'),
    (v_int2, 'T70 Interno REV', 'INT', 'Tradutor/Revisor'),
    (v_adm, 'T70 Administrativo', 'INT', 'Financeiro'),
    (v_inat, 'T70 Interno desativado', 'INT', 'Tradutor/Revisor'),
    (v_ext, 'T70 Externo', 'EXT', null),
    (v_extj, 'T70 Externo juramentado', 'EXT', null),
    (v_extc, 'T70 Externo cotado', 'EXT', null);
  insert into public.externos (pessoa_id, categorias) values
    (v_ext, '{simples}'), (v_extj, '{juramentada}'), (v_extc, '{simples}');
  insert into public.pessoa_capacidades (pessoa_id, etapa_cod) values
    (v_int1, 'TRD'), (v_int1, 'REV'), (v_int2, 'REV'), (v_inat, 'TRD');

  insert into public.orcamentos (id, numero_legado, cliente_id, moeda) values (v_orc, 'T70-A-' || v_orc, v_cli, 'BRL');
  insert into public.orcamentos (id, numero_legado, cliente_id, moeda, total_manual, dispensa_minimo)
    values (v_orcu, 'T70-U-' || v_orcu, v_cli, 'BRL', 0, true);
  insert into public.orcamento_opcoes (id, orcamento_id, moeda, numero) values (v_op, v_orc, 'BRL', 1), (v_opu, v_orcu, 'BRL', 1);
  insert into public.orcamento_itens (id, opcao_id, moeda, ordem, servico) values
    (v_i1, v_op, 'BRL', 0, 'juramentada'), (v_i2, v_op, 'BRL', 1, 'simples'), (v_iu, v_opu, 'BRL', 0, 'simples');
  insert into public.orcamento_item_destinos (id, item_id, moeda, ordem, preco_unitario, fornecedor_id, fornecedor_moeda, fornecedor_valor) values
    (v_d1, v_i1, 'BRL', 0, 95, v_extc, 'BRL', 50), (v_d2, v_i1, 'BRL', 1, 95, null, null, null),
    (v_d3, v_i2, 'BRL', 0, 0.085, null, null, null), (v_du, v_iu, 'BRL', 0, 0, null, null, null);
  insert into public.orcamento_item_arquivos (id, item_id, ordem, nome, paginas) values
    (v_ua1, v_iu, 0, 'U1', 3), (v_ua2, v_iu, 1, 'U2', 4);

  -- T-71: job K
  insert into public.orcamentos (id, numero_legado, cliente_id, moeda) values (v_orck, 'T71-K-' || v_orck, v_cli, 'BRL');
  insert into public.orcamento_opcoes (id, orcamento_id, moeda, numero) values (v_opk, v_orck, 'BRL', 1);
  insert into public.orcamento_itens (id, opcao_id, moeda, ordem, servico) values
    (v_ik, v_opk, 'BRL', 0, 'simples'), (v_ik2, v_opk, 'BRL', 1, 'simples');
  insert into public.orcamento_item_destinos (id, item_id, moeda, ordem, preco_unitario) values
    (v_kd1, v_ik, 'BRL', 0, 0.1), (v_kd2, v_ik, 'BRL', 1, 0.1), (v_kd3, v_ik2, 'BRL', 0, 0.1);
  insert into public.orcamento_item_arquivos (id, item_id, ordem, nome, paginas) values
    (v_ka1, v_ik, 0, 'A1', 10), (v_ka2, v_ik, 1, 'A2', 20), (v_ka3, v_ik, 2, 'A3', 30), (v_kb1, v_ik2, 0, 'B1', 5);
  insert into public.jobs (id, orcamento_id, opcao_id, numero) values (v_jobk, v_orck, v_opk, 999705);
  insert into public.job_etapas (id, job_id, item_id, destino_id, cadeia, ordem, etapa_cod) values
    (v_k1, v_jobk, v_ik, v_kd1, 1, 1, 'TRD'), (v_k2, v_jobk, v_ik, v_kd1, 1, 2, 'REV'),
    (v_k3, v_jobk, v_ik, v_kd1, 1, 3, 'FIN'), (v_k5, v_jobk, v_ik, v_kd2, 1, 5, 'TRD'),
    (v_k6, v_jobk, v_ik, v_kd2, 1, 6, 'REV'), (v_k7, v_jobk, v_ik2, v_kd3, 2, 7, 'TRD');
  insert into public.job_etapa_partes (id, etapa_id, numero, executor_id, prazo, priorizada_em, iniciada_em, concluida_em, concluida_por) values
    (v_kp1, v_k1, 1, v_int1, '2026-12-20', v_prio, null, null, null),
    (v_kp2, v_k2, 1, null, null, null, null, null, null),
    (v_kp3, v_k3, 1, v_inat, null, null, null, null, null),
    (v_kp5, v_k5, 1, v_int1, null, null, now(), null, null),
    (v_kp6a, v_k6, 1, v_int1, null, null, now(), null, null),
    (v_kp6b, v_k6, 2, v_int1, null, null, null, null, null),
    (v_kp6c, v_k6, 3, null, null, null, null, null, null),
    (v_kp6d, v_k6, 4, null, null, null, null, null, null),
    (v_kp7, v_k7, 1, v_int1, null, null, now(), now(), v_coord);
  insert into public.parte_arquivos (parte_id, arquivo_id) values
    (v_kp6a, v_ka1), (v_kp6b, v_ka2), (v_kp6c, v_ka3);
  insert into public.trabalho_eventos (parte_id, tipo) values (v_kp6c, 'reabrir');
  insert into public.prazo_historico (job_id, parte_id, para_data, motivo, origem, situacao)
    values (v_jobk, v_kp6d, '2026-12-22', 'teste', 'manual', 'aplicado');
  insert into public.job_parciais (id, job_id, item_id, arquivo_id, numero, pagina_de, pagina_ate)
    values (v_pck, v_jobk, v_ik2, v_kb1, 1, 1, 2);
  insert into public.avisos (id, pessoa_id, tipo, job_id, parte_id, texto) values
    (v_av, v_coord, 'prio', v_jobk, v_kp2, 'teste T-71'), (v_av2, v_coord, 'prio', v_jobk, v_kp1, 'teste T-71');

  insert into public.jobs (id, orcamento_id, opcao_id, numero) values (v_job, v_orc, v_op, 999701), (v_jobu, v_orcu, v_opu, 999702);
  insert into public.job_etapas (id, job_id, item_id, destino_id, cadeia, ordem, etapa_cod, removida_em) values
    (v_e1, v_job, v_i1, null, 1, 1, 'PR JUR', null),
    (v_e2, v_job, v_i1, v_d1, 1, 2, 'TRD', null),
    (v_e3, v_job, v_i1, v_d1, 1, 3, 'REV', null),
    (v_e4, v_job, v_i1, v_d1, 1, 4, 'FIN', null),
    (v_e5, v_job, v_i1, v_d1, 1, 5, 'ASS', null),
    (v_e6, v_job, v_i2, v_d3, 2, 6, 'TRD', null),
    (v_e7, v_job, v_i2, v_d3, 2, 7, 'REV', null),
    (v_e8, v_job, v_i1, v_d2, 1, 8, 'TRD', null),
    (v_e9, v_job, v_i1, v_d2, 1, 9, 'REV', now()),
    (v_eu, v_jobu, v_iu, v_du, 1, 1, 'TRD', null);
  insert into public.job_etapa_partes (id, etapa_id, numero, executor_id, iniciada_em, concluida_em, concluida_por) values
    (v_p1, v_e1, 1, v_int1, null, null, null),
    (v_p2, v_e2, 1, null, null, null, null),
    (v_p3, v_e3, 1, null, null, null, null),
    (v_p4, v_e4, 1, null, null, null, null),
    (v_p5, v_e5, 1, null, null, null, null),
    (v_p6, v_e6, 1, v_inat, null, null, null),
    (v_p7, v_e7, 1, v_int1, now(), now(), v_coord),
    (v_p8, v_e8, 1, null, null, null, null),
    (v_p9, v_e9, 1, null, null, null, null),
    (v_pu, v_eu, 1, null, null, null, null);
  update public.pessoas set ativo = false where id = v_inat;   -- desativado depois de alocado no TRD do item 2

  select * into v_o from public._t_orcamento(v_cli, 'BRL');
  insert into public.jobs (id, orcamento_id, opcao_id, numero, liberado_em) values (v_jobl, v_o.o, v_o.op, 999703, now());
  select * into v_o from public._t_orcamento(v_cli, 'BRL');
  insert into public.jobs (id, orcamento_id, opcao_id, numero, cancelado_em, motivo_cancelamento)
    values (v_jobc, v_o.o, v_o.op, 999704, now(), 'teste');
  select * into v_o from public._t_orcamento(v_cli, 'BRL');
  insert into public.jobs (id, orcamento_id, opcao_id, numero, aprovacao_desfeita_em) values (v_jobd, v_o.o, v_o.op, null, now());
  set constraints all immediate;
  set constraints all deferred;

  -- 2. Permissões: só a coordenação (antes de qualquer leitura) --------------------------------------------------------
  foreach v_txt in array array['comercial', 'financeiro', 'executor', 'inativo'] loop
    perform public._t_como(v_txt);
    perform public._t_erra(public._t_sql(v_job, '[]', jsonb_build_array(public._t_p(v_p2, v_int1, null, null))), '[42501]');
    perform public._t_erra(public._t_sql(gen_random_uuid(), '[]', '[]'), '[42501]');
    perform public._t_erra(public._t_sqld(v_jobk,
      public._t_d1(v_k1, jsonb_build_array(public._t_pt(v_kp1, v_int1, null, null, null, '{}')))), '[42501]');
    reset role;
  end loop;
  perform public._t_anonimo();
  perform public._t_erra(public._t_sql(v_job, '[]', '[]'), '[42501]');
  perform public._t_erra(public._t_sqld(v_jobk, '{}'), '[42501]');
  reset role;

  -- 3. Formato (nada lido antes): coordenação -------------------------------------------------------------------------
  perform public._t_como('coordenacao');
  perform public._t_erra(public._t_sql(v_job, '{}', '[]'), 'Dados inválidos (alocação).');
  perform public._t_erra(public._t_sql(v_job, '[]', '[1]'), 'Dados inválidos (alocação).');
  perform public._t_erra(public._t_sql(v_job, jsonb_build_array(public._t_e(v_e3, 3, true, false) - 'ordem'), '[]'),
    'Dados inválidos (alocação).');
  perform public._t_erra(public._t_sql(v_job, jsonb_build_array(public._t_e(v_e3, 3, true, false) || '{"x": 1}'), '[]'),
    'Dados inválidos (alocação).');
  perform public._t_erra(public._t_sql(v_job, jsonb_build_array(public._t_e(v_e3, 3, true, false) || '{"ordem": "3"}'), '[]'),
    'Dados inválidos (alocação).');
  perform public._t_erra(public._t_sql(v_job, jsonb_build_array(public._t_e(v_e3, 3, true, false) || '{"ordem": 3.5}'), '[]'),
    'Dados inválidos (alocação).');
  perform public._t_erra(public._t_sql(v_job, jsonb_build_array(public._t_e(v_e3, 3, true, false) || '{"revisor_finaliza": "sim"}'), '[]'),
    'Dados inválidos (alocação).');
  perform public._t_erra(public._t_sql(v_job, jsonb_build_array(public._t_e(v_e3, 3, true, false) || '{"atualizado_em": "ontem"}'), '[]'),
    'Dados inválidos (alocação).');
  perform public._t_erra(public._t_sql(v_job, '[]', jsonb_build_array(public._t_p(v_p2, v_int1, null, null) || '{"id": "abc"}')),
    'Dados inválidos (alocação).');
  perform public._t_erra(public._t_sql(v_job, '[]', jsonb_build_array(public._t_p(v_p2, v_int1, null, null) || '{"executor_id": 7}')),
    'Dados inválidos (alocação).');
  perform public._t_erra(public._t_sql(v_job, '[]', jsonb_build_array(public._t_p(v_p2, v_int1, '2026-02-30', null))),
    'Dados inválidos (alocação).');
  perform public._t_erra(public._t_sql(v_job, '[]', jsonb_build_array(public._t_p(v_p2, v_int1, '2026-12-15', '25:00'))),
    'Dados inválidos (alocação).');
  perform public._t_erra(public._t_sql(v_job, '[]',
    jsonb_build_array(public._t_p(v_p2, v_int1, null, null), public._t_p(v_p2, null, null, null))), 'Dados inválidos (alocação).');

  -- 4. Job: inexistente, desfeito, cancelado, liberado; nada enviado ---------------------------------------------------
  perform public._t_erra(public._t_sql(gen_random_uuid(), '[]', '[]'), 'Job não encontrado.');
  perform public._t_erra(public._t_sql(v_jobd, '[]', '[]'), 'Este job não está mais ativo.');
  perform public._t_erra(public._t_sql(v_jobc, '[]', '[]'), 'Este job foi cancelado.');
  perform public._t_erra(public._t_sql(v_jobl, '[]', '[]'), 'Este job já foi liberado ao cliente.');
  v_json := public.salvar_alocacao(v_job);
  perform public._t_igual('nada enviado: devolve vazio', v_json::text, '{"etapas": [], "partes": [], "divisoes": [], "parciais": []}');
  -- chamada de hoje da tela (3 argumentos com nome) e divisões vazias
  v_json := public.salvar_alocacao(p_job_id => v_job, p_etapas => '[]'::jsonb, p_partes => '[]'::jsonb);
  perform public._t_igual('chamada com 3 argumentos', v_json::text, '{"etapas": [], "partes": [], "divisoes": [], "parciais": []}');
  v_json := public.salvar_alocacao(v_job, '[]', '[]', '{"parciais": [], "etapas": []}');
  perform public._t_igual('divisões vazias', v_json::text, '{"etapas": [], "partes": [], "divisoes": [], "parciais": []}');
  v_json := public.salvar_alocacao(v_job, '[]', '[]', null);
  perform public._t_igual('divisões nulas', v_json::text, '{"etapas": [], "partes": [], "divisoes": [], "parciais": []}');
  perform public._t_erra(public._t_sqld(v_jobc, '{}'), 'Este job foi cancelado.');
  perform public._t_erra(public._t_sqld(v_jobl, '{}'), 'Este job já foi liberado ao cliente.');

  -- 5. Etapas ----------------------------------------------------------------------------------------------------------
  perform public._t_erra(public._t_sql(v_job, jsonb_build_array(public._t_e(v_eu, 1, false, false)), '[]'),
    'Etapa não encontrada neste job.');
  perform public._t_erra(public._t_sql(v_job, jsonb_build_array(public._t_e(gen_random_uuid(), 1, false, false, v_velha)), '[]'),
    'Etapa não encontrada neste job.');
  perform public._t_erra(public._t_sql(v_job, jsonb_build_array(public._t_e(v_e9, 9, false, false)), '[]'),
    'Esta etapa foi removida do job.');
  perform public._t_erra(public._t_sql(v_job, jsonb_build_array(public._t_e(v_e3, 3, true, false, v_velha)), '[]'),
    'A alocação deste job foi alterada por outra pessoa. Feche e abra de novo. [PT409]');
  perform public._t_erra(public._t_sql(v_job, jsonb_build_array(public._t_e(v_e2, 2, true, false)), '[]'),
    'Só a revisão tem essa opção.');
  perform public._t_erra(public._t_sql(v_job, jsonb_build_array(public._t_e(v_e4, 4, false, true)), '[]'),
    'Só a revisão tem essa opção.');
  perform public._t_erra(public._t_sql(v_job, jsonb_build_array(public._t_e(v_e7, 7, false, true)), '[]'),
    'Esta etapa já foi concluída.');
  -- troca entre itens diferentes (TRD do item 1 ↔ TRD do item 2), ordem sozinha, ordem repetida
  perform public._t_erra(public._t_sql(v_job,
    jsonb_build_array(public._t_e(v_e2, 6, false, false), public._t_e(v_e6, 2, false, false)), '[]'), 'Ordem das etapas inválida.');
  perform public._t_erra(public._t_sql(v_job, jsonb_build_array(public._t_e(v_e2, 3, false, false)), '[]'),
    'Ordem das etapas inválida.');
  perform public._t_erra(public._t_sql(v_job,
    jsonb_build_array(public._t_e(v_e2, 8, false, false), public._t_e(v_e8, 8, false, false)), '[]'), 'Ordem das etapas inválida.');
  -- linha igual com versão velha: ignorada, sem PT409 (D3)
  v_aud := public._t_auditoria('job_etapas', v_e3);
  v_json := public.salvar_alocacao(v_job, jsonb_build_array(public._t_e(v_e3, 3, false, false, v_velha)), '[]');
  perform public._t_igual('etapa igual: nada gravado', v_json::text, '{"etapas": [], "partes": [], "divisoes": [], "parciais": []}');
  perform public._t_igual('etapa igual: auditoria sem linha nova', public._t_auditoria('job_etapas', v_e3), v_aud);

  -- 6. Partes ----------------------------------------------------------------------------------------------------------
  perform public._t_erra(public._t_sql(v_job, '[]', jsonb_build_array(public._t_p(v_pu, v_int1, null, null))),
    'Parte não encontrada neste job.');
  perform public._t_erra(public._t_sql(v_job, '[]', jsonb_build_array(public._t_p(gen_random_uuid(), v_int1, null, null, v_velha))),
    'Parte não encontrada neste job.');
  perform public._t_erra(public._t_sql(v_job, '[]', jsonb_build_array(public._t_p(v_p9, v_int1, null, null))),
    'Esta etapa foi removida do job.');
  perform public._t_erra(public._t_sql(v_job, '[]', jsonb_build_array(public._t_p(v_p2, v_int1, null, null, v_velha))),
    'A alocação deste job foi alterada por outra pessoa. Feche e abra de novo. [PT409]');
  perform public._t_erra(public._t_sql(v_job, '[]', jsonb_build_array(public._t_p(v_p2, v_int1, null, '10:00'))),
    'Informe o prazo antes da hora.');
  perform public._t_erra(public._t_sql(v_job, '[]', jsonb_build_array(public._t_p(v_p2, gen_random_uuid(), null, null))),
    'Este executor não está mais ativo.');
  -- desativado escolhido de novo (em outra parte)
  perform public._t_erra(public._t_sql(v_job, '[]', jsonb_build_array(public._t_p(v_p8, v_inat, null, null))),
    'Este executor não está mais ativo.');
  perform public._t_erra(public._t_sql(v_job, '[]', jsonb_build_array(public._t_p(v_p2, v_adm, null, null))),
    'Função administrativa não recebe etapas.');
  perform public._t_erra(public._t_sql(v_job, '[]', jsonb_build_array(public._t_p(v_p2, v_int2, null, null))),
    'Essa pessoa não faz a etapa TRD.');
  perform public._t_erra(public._t_sql(v_job, '[]', jsonb_build_array(public._t_p(v_p5, v_int1, null, null))),
    'Essa pessoa não faz a etapa ASS.');
  perform public._t_erra(public._t_sql(v_job, '[]', jsonb_build_array(public._t_p(v_p5, v_ext, null, null))),
    'Essa pessoa não faz a etapa ASS.');
  perform public._t_erra(public._t_sql(v_job, '[]', jsonb_build_array(public._t_p(v_p3, v_ext, null, null))),
    'Essa pessoa não faz a etapa REV.');
  perform public._t_erra(public._t_sql(v_job, '[]', jsonb_build_array(public._t_p(v_p1, v_ext, null, null))),
    'Essa pessoa não faz a etapa PR JUR.');
  -- FIN para alguém sem capacidade, sem "o revisor também finaliza": recusa
  perform public._t_erra(public._t_sql(v_job, '[]', jsonb_build_array(public._t_p(v_p4, v_int2, null, null))),
    'Essa pessoa não faz a etapa FIN.');
  perform public._t_igual('recusa não grava nada',
    (select coalesce(executor_id::text, 'nulo') from public.job_etapa_partes where id = v_p4), 'nulo');
  -- linha igual com versão velha: ignorada
  v_aud := public._t_auditoria('job_etapa_partes', v_p6);
  v_json := public.salvar_alocacao(v_job, '[]', jsonb_build_array(public._t_p(v_p6, v_inat, null, null, v_velha)));
  perform public._t_igual('parte igual: nada gravado', v_json::text, '{"etapas": [], "partes": [], "divisoes": [], "parciais": []}');
  perform public._t_igual('parte igual: auditoria sem linha nova', public._t_auditoria('job_etapa_partes', v_p6), v_aud);

  -- 7. Gravações aceitas -------------------------------------------------------------------------------------------------
  -- FIN do revisor (revisão do PR #62, detalhe 4): REV marcada, REV e FIN com o revisor (sem capacidade em FIN)
  v_json := public.salvar_alocacao(v_job,
    jsonb_build_array(public._t_e(v_e3, 3, true, false)),
    jsonb_build_array(public._t_p(v_p3, v_int2, null, null), public._t_p(v_p4, v_int2, null, null)));
  perform public._t_igual('FIN do revisor: etapa devolvida', (v_json -> 'etapas' -> 0 ->> 'id'), v_e3::text);
  perform public._t_igual('FIN do revisor: duas partes devolvidas', jsonb_array_length(v_json -> 'partes')::text, '2');
  perform public._t_igual('FIN do revisor: gravado',
    (select (e.revisor_finaliza and p3.executor_id = v_int2 and p4.executor_id = v_int2)::text
     from public.job_etapas e, public.job_etapa_partes p3, public.job_etapa_partes p4
     where e.id = v_e3 and p3.id = v_p3 and p4.id = v_p4), 'true');

  -- R13 (T-71; revisão do PR #64, detalhe 2): revisão em paralelo sem TRD viva antes no mesmo item e destino. Aqui
  -- a TRD do grupo (e2) vai para depois da REV na mesma chamada: recusa. Com a TRD antes: aceita.
  perform public._t_erra(public._t_sql(v_job,
    jsonb_build_array(public._t_e(v_e2, 8, false, false), public._t_e(v_e8, 2, false, false),
                      public._t_e(v_e3, 3, true, true)), '[]'),
    'A revisão em paralelo precisa de uma tradução antes dela.');
  v_json := public.salvar_alocacao(v_job, jsonb_build_array(public._t_e(v_e3, 3, true, true)), '[]');
  perform public._t_igual('em paralelo com a TRD antes', jsonb_array_length(v_json -> 'etapas')::text, '1');

  -- executor, prazo, hora, troca de ordem no mesmo item, desmarcar a revisão em paralelo (a TRD do grupo vai para
  -- depois), externos (TRD, cotado na REV, juramentado na ASS), desativado mantido com prazo novo, executor retirado
  v_aud := public._t_auditoria('job_etapa_partes', v_p2);
  v_json := public.salvar_alocacao(v_job,
    jsonb_build_array(public._t_e(v_e2, 8, false, false), public._t_e(v_e8, 2, false, false),
                      public._t_e(v_e3, 3, true, false)),
    jsonb_build_array(public._t_p(v_p2, v_ext, '2026-12-15', '14:00'), public._t_p(v_p3, v_extc, '2026-12-16', null),
                      public._t_p(v_p5, v_extj, null, null), public._t_p(v_p6, v_inat, '2026-12-17', '09:30'),
                      public._t_p(v_p1, null, null, null), public._t_p(v_p8, v_int1, '2026-12-14', null)));
  perform public._t_igual('devolve 3 etapas e 6 partes',
    jsonb_array_length(v_json -> 'etapas')::text || '/' || jsonb_array_length(v_json -> 'partes')::text, '3/6');
  perform public._t_igual('ordens trocadas',
    (select string_agg(ordem::text, ',' order by id = v_e8) from public.job_etapas where id in (v_e2, v_e8)), '8,2');
  perform public._t_igual('caixas da REV',
    (select (revisor_finaliza and not revisao_paralela)::text from public.job_etapas where id = v_e3), 'true');
  perform public._t_igual('TRD com externo, prazo e hora',
    (select concat_ws('|', (executor_id = v_ext)::text, prazo, prazo_hora) from public.job_etapa_partes where id = v_p2),
    'true|2026-12-15|14:00:00');
  perform public._t_igual('REV com o externo cotado',
    (select (executor_id = v_extc)::text from public.job_etapa_partes where id = v_p3), 'true');
  perform public._t_igual('ASS com juramentado',
    (select (executor_id = v_extj)::text from public.job_etapa_partes where id = v_p5), 'true');
  perform public._t_igual('desativado mantido com prazo novo',
    (select concat_ws('|', (executor_id = v_inat)::text, prazo, prazo_hora) from public.job_etapa_partes where id = v_p6),
    'true|2026-12-17|09:30:00');
  perform public._t_igual('executor retirado', (select coalesce(executor_id::text, 'nulo') from public.job_etapa_partes where id = v_p1), 'nulo');
  reset role;
  perform public._t_igual('auditoria com o contexto da alocação',
    (select count(*)::text from public.auditoria
     where tabela = 'job_etapa_partes' and registro_id = v_p2::text and contexto = 'alocação do job 999701'
       and por = v_coord), '1');
  perform public._t_igual('auditoria: uma linha nova', public._t_auditoria('job_etapa_partes', v_p2), (v_aud::int + 1)::text);
  perform public._t_igual('nada mais muda no job',
    (select count(*)::text from public.auditoria where tabela = 'jobs' and registro_id = v_job::text and acao = 'update'), '0');

  -- 8. Job de valor zero (a função não lê dinheiro) ---------------------------------------------------------------
  perform public._t_como('coordenacao');
  v_json := public.salvar_alocacao(v_jobu, '[]', jsonb_build_array(public._t_p(v_pu, v_int1, '2026-12-18', null)));
  perform public._t_igual('job de valor zero: gravado', jsonb_array_length(v_json -> 'partes')::text, '1');
  -- desmarcar a FIN do revisor em REV não concluída é aceito
  v_json := public.salvar_alocacao(v_job, jsonb_build_array(public._t_e(v_e3, 3, false, false)), '[]');
  perform public._t_igual('desmarcar as caixas', jsonb_array_length(v_json -> 'etapas')::text, '1');
  reset role;

  -- 9. Divisões (T-71 parte B, Plano §3) ---------------------------------------------------------------------------------
  perform public._t_como('coordenacao');
  v_pt := public._t_pt(v_kp1, v_int1, '2026-12-20', null, null, '{}');

  -- 9.1 Formato (nada lido antes)
  perform public._t_erra(format('select public.salvar_alocacao(%L, ''[]'', ''[]'', ''[]'')', v_jobk), 'Dados inválidos (alocação).');
  perform public._t_erra(public._t_sqld(v_jobk, '{"x": []}'), 'Dados inválidos (alocação).');
  perform public._t_erra(public._t_sqld(v_jobk, '{"etapas": {}}'), 'Dados inválidos (alocação).');
  perform public._t_erra(public._t_sqld(v_jobk, '{"parciais": null}'), 'Dados inválidos (alocação).');
  perform public._t_erra(public._t_sqld(v_jobk, public._t_d1(v_k1, '[]')), 'Dados inválidos (alocação).');
  perform public._t_erra(public._t_sqld(v_jobk, public._t_d1(v_k1,
    (select jsonb_agg(public._t_pt(null, null, null, null, null, '{}')) from generate_series(1, 201)))), 'Dados inválidos (alocação).');
  perform public._t_erra(public._t_sqld(v_jobk, jsonb_build_object('etapas',
    jsonb_build_array(public._t_div(v_k1, jsonb_build_array(v_pt)) - 'lidas'))), 'Dados inválidos (alocação).');
  perform public._t_erra(public._t_sqld(v_jobk, jsonb_build_object('etapas', jsonb_build_array(public._t_div(v_k1,
    jsonb_build_array(v_pt), jsonb_build_array(jsonb_build_object('id', v_kp1)))))), 'Dados inválidos (alocação).');
  foreach v_txt in array array[
    (v_pt - 'palavras')::text, (v_pt || '{"x": 1}')::text, (v_pt || '{"palavras": -1}')::text,
    (v_pt || '{"palavras": 1.5}')::text, (v_pt || '{"palavras": "10"}')::text, (v_pt || '{"arquivo_ids": "abc"}')::text,
    (v_pt || '{"arquivo_ids": ["abc"]}')::text, (v_pt || '{"arquivo_ids": [1]}')::text, (v_pt || '{"id": "abc"}')::text,
    (v_pt || '{"prazo": "2026-02-30"}')::text, (v_pt || '{"parcial_chave": "nao-existe"}')::text,
    (v_pt || jsonb_build_object('id', v_kp2))::text
  ] loop
    perform public._t_erra(public._t_sqld(v_jobk, public._t_d1(v_k1, jsonb_build_array(v_txt::jsonb))),
      'Dados inválidos (alocação).');
  end loop;
  -- parcial_id e parcial_chave juntos (a chave existe e é usada: só esse motivo)
  perform public._t_erra(public._t_sqld(v_jobk, public._t_d1(v_k1,
    jsonb_build_array(v_pt || jsonb_build_object('parcial_id', v_pck, 'parcial_chave', 'c1')),
    jsonb_build_array(public._t_pc('c1', v_ik, v_ka1, 1, 1, 5)))), 'Dados inválidos (alocação).');
  -- parcial nova sem uso, número 0, páginas invertidas, chave repetida, chave vazia
  perform public._t_erra(public._t_sqld(v_jobk, public._t_d1(v_k1, jsonb_build_array(v_pt),
    jsonb_build_array(public._t_pc('c1', v_ik, v_ka1, 1, 1, 5)))), 'Dados inválidos (alocação).');
  foreach v_txt in array array[
    public._t_pc('c1', v_ik, v_ka1, 0, 1, 5)::text, public._t_pc('c1', v_ik, v_ka1, 1, 0, 5)::text,
    public._t_pc('c1', v_ik, v_ka1, 1, 6, 5)::text, public._t_pc('', v_ik, v_ka1, 1, 1, 5)::text
  ] loop
    perform public._t_erra(public._t_sqld(v_jobk, public._t_d1(v_k1,
      jsonb_build_array(public._t_pt(v_kp1, v_int1, null, null, null, array[v_ka1], null, v_txt::jsonb ->> 'chave')),
      jsonb_build_array(v_txt::jsonb))), 'Dados inválidos (alocação).');
  end loop;
  perform public._t_erra(public._t_sqld(v_jobk, public._t_d1(v_k1,
    jsonb_build_array(public._t_pt(v_kp1, v_int1, null, null, null, array[v_ka1], null, 'c1')),
    jsonb_build_array(public._t_pc('c1', v_ik, v_ka1, 1, 1, 5), public._t_pc('c1', v_ik, v_ka1, 2, 6, 9)))),
    'Dados inválidos (alocação).');
  -- parte repetida, etapa repetida, lida repetida
  perform public._t_erra(public._t_sqld(v_jobk, public._t_d1(v_k1, jsonb_build_array(v_pt, v_pt))), 'Dados inválidos (alocação).');
  perform public._t_erra(public._t_sqld(v_jobk, jsonb_build_object('etapas', jsonb_build_array(
    public._t_div(v_k1, jsonb_build_array(v_pt)), public._t_div(v_k1, jsonb_build_array(v_pt))))), 'Dados inválidos (alocação).');
  perform public._t_erra(public._t_sqld(v_jobk, jsonb_build_object('etapas', jsonb_build_array(public._t_div(v_k1,
    jsonb_build_array(v_pt), public._t_lidas(v_k1) || public._t_lidas(v_k1))))), 'Dados inválidos (alocação).');
  perform public._t_erra(public._t_sqld(v_jobk, public._t_d1(v_k1,
    jsonb_build_array(public._t_pt(v_kp1, v_int1, null, null, null, array[v_ka1, v_ka1])))), 'Arquivo repetido na parte.');
  -- parte em p_partes de etapa que vai em divisões (D2)
  perform public._t_erra(public._t_sqld(v_jobk, public._t_d1(v_k1, jsonb_build_array(v_pt)),
    jsonb_build_array(public._t_p(v_kp1, v_int2, null, null))), 'Dados inválidos (alocação).');

  -- 9.2 Recusas que leem o banco
  perform public._t_erra(public._t_sqld(v_jobk, public._t_d1(v_e1,
    jsonb_build_array(public._t_pt(v_p1, null, null, null, null, '{}')))), 'Etapa não encontrada neste job.');
  perform public._t_erra(public._t_sqld(v_job, public._t_d1(v_e9,
    jsonb_build_array(public._t_pt(v_p9, null, null, null, null, '{}')))), 'Esta etapa foi removida do job.');
  perform public._t_erra(public._t_sqld(v_jobk, jsonb_build_object('etapas', jsonb_build_array(public._t_div(v_k1,
    jsonb_build_array(v_pt), jsonb_build_array(jsonb_build_object('id', v_kp1, 'atualizado_em', v_velha)))))),
    'A alocação deste job foi alterada por outra pessoa. Feche e abra de novo. [PT409]');
  perform public._t_erra(public._t_sqld(v_jobk, jsonb_build_object('etapas', jsonb_build_array(public._t_div(v_k6,
    jsonb_build_array(public._t_pt(v_kp6a, v_int1, null, null, null, array[v_ka1])),
    jsonb_build_array(public._t_lidas(v_k6) -> 0))))),
    'A alocação deste job foi alterada por outra pessoa. Feche e abra de novo. [PT409]');
  perform public._t_erra(public._t_sqld(v_jobk, public._t_d1(v_k1,
    jsonb_build_array(public._t_pt(v_kp1, v_int1, null, null, null, array[v_kb1])))), 'O arquivo precisa ser do item da etapa.');
  perform public._t_erra(public._t_sqld(v_jobk, public._t_d1(v_k1,
    jsonb_build_array(public._t_pt(v_kp1, v_int1, null, null, null, array[v_kb1], v_pck)))),
    'O arquivo precisa ser do item da etapa.');
  perform public._t_erra(public._t_sqld(v_jobk, public._t_d1(v_k1,
    jsonb_build_array(public._t_pt(v_kp1, v_int1, null, null, null, '{}', v_pck)))),
    'A parcial precisa ser do mesmo job e do mesmo item da etapa.');
  perform public._t_erra(public._t_sqld(v_jobk, public._t_d1(v_k1,
    jsonb_build_array(public._t_pt(v_kp1, v_int1, null, null, null, '{}', null, 'c1')),
    jsonb_build_array(public._t_pc('c1', v_ik2, v_kb1, 1, 1, 2)))), 'A parcial precisa ser do mesmo job e do mesmo item da etapa.');
  perform public._t_erra(public._t_sqld(v_jobk, public._t_d1(v_k1,
    jsonb_build_array(public._t_pt(v_kp1, v_int1, null, null, null, array[v_ka2], null, 'c1')),
    jsonb_build_array(public._t_pc('c1', v_ik, v_ka1, 1, 1, 5)))), 'O arquivo da parte precisa ser o da parcial.');
  perform public._t_erra(public._t_sqld(v_jobk, public._t_d1(v_k1,
    jsonb_build_array(public._t_pt(v_kp1, v_int1, null, null, null, '{}', null, 'c1')),
    jsonb_build_array(public._t_pc('c1', v_ik, v_kb1, 1, 1, 5)))), 'A parcial precisa de um arquivo do item.');
  perform public._t_erra(public._t_sqld(v_jobk, public._t_d1(v_k1,
    jsonb_build_array(public._t_pt(v_kp1, v_int1, null, '10:00', null, '{}')))), 'Informe o prazo antes da hora.');
  perform public._t_erra(public._t_sqld(v_jobk, public._t_d1(v_k1,
    jsonb_build_array(public._t_pt(v_kp1, gen_random_uuid(), null, null, null, '{}')))), 'Este executor não está mais ativo.');
  -- parte nova com quem não faz TRD; o mesmo interno desativado só vale onde já estava (FIN)
  perform public._t_erra(public._t_sqld(v_jobk, public._t_d1(v_k1, jsonb_build_array(
    public._t_pt(v_kp1, v_int1, null, null, null, array[v_ka1]),
    public._t_pt(null, v_int2, null, null, null, array[v_ka2])))), 'Essa pessoa não faz a etapa TRD.');
  perform public._t_erra(public._t_sqld(v_jobk, public._t_d1(v_k1, jsonb_build_array(
    public._t_pt(v_kp1, v_int1, null, null, null, array[v_ka1]),
    public._t_pt(null, v_inat, null, null, null, array[v_ka2])))), 'Este executor não está mais ativo.');
  -- R9: etapa com parte iniciada (k5) não aceita parte nova, nem trocar arquivos ou parcial da iniciada
  perform public._t_erra(public._t_sqld(v_jobk, public._t_d1(v_k5, jsonb_build_array(
    public._t_pt(v_kp5, v_int1, null, null, null, '{}'), public._t_pt(null, v_int1, null, null, null, '{}')))),
    'Esta etapa já tem parte iniciada ou concluída: atualize a janela.');
  perform public._t_erra(public._t_sqld(v_jobk, public._t_d1(v_k5, jsonb_build_array(
    public._t_pt(v_kp5, v_int1, null, null, null, array[v_ka1])))),
    'Esta etapa já tem parte iniciada ou concluída: atualize a janela.');
  perform public._t_erra(public._t_sqld(v_jobk, public._t_d1(v_k5, jsonb_build_array(
    public._t_pt(v_kp5, v_int1, null, null, null, array[v_ka1], null, 'c1')),
    jsonb_build_array(public._t_pc('c1', v_ik, v_ka1, 1, 1, 5)))),
    'Esta etapa já tem parte iniciada ou concluída: atualize a janela.');
  perform public._t_erra(public._t_sqld(v_jobk, public._t_d1(v_k6, jsonb_build_array(
    public._t_pt(v_kp6b, v_int1, null, null, null, array[v_ka2]), public._t_pt(v_kp6c, null, null, null, null, array[v_ka3]),
    public._t_pt(v_kp6d, null, null, null, null, '{}')))),
    'Esta etapa já tem parte iniciada ou concluída: atualize a janela.');
  perform public._t_erra(public._t_sqld(v_jobk, public._t_d1(v_k7, jsonb_build_array(
    public._t_pt(v_kp7, v_int1, null, null, null, '{}')))), 'Esta etapa já foi concluída.');
  -- D4: parte com histórico (evento; histórico de prazo) não sai
  perform public._t_erra(public._t_sqld(v_jobk, public._t_d1(v_k6, jsonb_build_array(
    public._t_pt(v_kp6a, v_int1, null, null, null, array[v_ka1]), public._t_pt(v_kp6b, v_int1, null, null, null, array[v_ka2]),
    public._t_pt(v_kp6d, null, null, null, null, '{}')))),
    'Esta parte já tem histórico e não pode ser removida.');
  perform public._t_erra(public._t_sqld(v_jobk, public._t_d1(v_k6, jsonb_build_array(
    public._t_pt(v_kp6a, v_int1, null, null, null, array[v_ka1]), public._t_pt(v_kp6b, v_int1, null, null, null, array[v_ka2]),
    public._t_pt(v_kp6c, null, null, null, null, array[v_ka3])))),
    'Esta parte já tem histórico e não pode ser removida.');
  perform public._t_igual('recusas não gravam nada',
    (select count(*)::text from public.job_etapa_partes where etapa_id in (v_k1, v_k5, v_k6)), '6');

  -- 9.3 Dividir (R1): 3 partes, a primeira mantém o id, as novas herdam a prioridade; prazo de sábado é aceito
  v_json := public.salvar_alocacao(v_jobk, '[]', '[]', public._t_d1(v_k1, jsonb_build_array(
    public._t_pt(v_kp1, v_int1, '2026-12-19', '10:00', 100, array[v_ka1]),
    public._t_pt(null, v_int1, '2026-12-19', '10:00', 200, array[v_ka2]),
    public._t_pt(null, v_int1, '2026-12-21', null, 0, array[v_ka3]))));
  perform public._t_igual('dividir: 3 partes devolvidas', jsonb_array_length(v_json -> 'divisoes' -> 0 -> 'partes')::text, '3');
  perform public._t_igual('dividir: a primeira mantém o id', v_json -> 'divisoes' -> 0 -> 'partes' -> 0 ->> 'id', v_kp1::text);
  v_n2 := (v_json -> 'divisoes' -> 0 -> 'partes' -> 1 ->> 'id')::uuid;
  v_n3 := (v_json -> 'divisoes' -> 0 -> 'partes' -> 2 ->> 'id')::uuid;
  reset role;
  perform public._t_igual('dividir: número, arquivo e palavras',
    (select string_agg(p.numero || ':' || ia.nome || ':' || p.palavras, ',' order by p.numero)
     from public.job_etapa_partes p join public.parte_arquivos pa on pa.parte_id = p.id
     join public.orcamento_item_arquivos ia on ia.id = pa.arquivo_id where p.etapa_id = v_k1), '1:A1:100,2:A2:200,3:A3:0');
  perform public._t_igual('dividir: novas herdam a prioridade',
    (select count(*)::text from public.job_etapa_partes where etapa_id = v_k1 and priorizada_em = v_prio), '3');
  perform public._t_igual('dividir: auditoria com o contexto',
    (select count(*)::text from public.auditoria
     where tabela = 'job_etapa_partes' and registro_id = v_n2::text and acao = 'insert'
       and contexto = 'alocação do job 999705' and por = v_coord), '1');

  -- 9.4 Mover (R5): ordem nova vira o número
  perform public._t_como('coordenacao');
  v_json := public.salvar_alocacao(v_jobk, '[]', '[]', public._t_d1(v_k1, jsonb_build_array(
    public._t_pt(v_n3, v_int1, '2026-12-21', null, 0, array[v_ka3]),
    public._t_pt(v_kp1, v_int1, '2026-12-19', '10:00', 100, array[v_ka1]),
    public._t_pt(v_n2, v_int1, '2026-12-19', '10:00', 200, array[v_ka2]))));
  perform public._t_igual('mover: devolve na ordem nova',
    v_json -> 'divisoes' -> 0 -> 'partes' -> 0 ->> 'id', v_n3::text);
  reset role;
  perform public._t_igual('mover: números',
    (select string_agg(ia.nome, ',' order by p.numero)
     from public.job_etapa_partes p join public.parte_arquivos pa on pa.parte_id = p.id
     join public.orcamento_item_arquivos ia on ia.id = pa.arquivo_id where p.etapa_id = v_k1), 'A3,A1,A2');

  -- 9.5 Trocar arquivos e remover (× numa parte não começada; o arquivo A3 fica sem parte: só aviso na tela)
  perform public._t_como('coordenacao');
  v_json := public.salvar_alocacao(v_jobk, '[]', '[]', public._t_d1(v_k1, jsonb_build_array(
    public._t_pt(v_kp1, v_int1, '2026-12-19', '10:00', 100, array[v_ka1, v_ka2]),
    public._t_pt(v_n2, v_int1, '2026-12-19', '10:00', 200, '{}'))));
  reset role;
  perform public._t_igual('remover: a parte saiu', (select count(*)::text from public.job_etapa_partes where id = v_n3), '0');
  perform public._t_igual('remover: auditoria guarda a linha inteira',
    (select count(*)::text from public.auditoria
     where tabela = 'job_etapa_partes' and registro_id = v_n3::text and acao = 'delete' and por = v_coord
       and antes ->> 'etapa_id' = v_k1::text and antes ->> 'palavras' = '0' and antes ->> 'prazo' = '2026-12-21'
       and contexto = 'alocação do job 999705'), '1');
  perform public._t_igual('remover: arquivos da parte apagados com auditoria',
    (select count(*)::text from public.auditoria
     where tabela = 'parte_arquivos' and acao = 'delete' and antes ->> 'parte_id' = v_n3::text), '1');
  perform public._t_igual('trocar arquivos: A1 e A2 na primeira, nenhum na segunda',
    (select string_agg(p.numero || ':' || coalesce(ia.nome, '-'), ',' order by p.numero, ia.nome)
     from public.job_etapa_partes p left join public.parte_arquivos pa on pa.parte_id = p.id
     left join public.orcamento_item_arquivos ia on ia.id = pa.arquivo_id where p.etapa_id = v_k1), '1:A1,1:A2,2:-');

  -- 9.6 Desfazer divisão (R6): 1 parte sem arquivos; o aviso da parte que fica continua com ela
  perform public._t_como('coordenacao');
  v_json := public.salvar_alocacao(v_jobk, '[]', '[]', public._t_d1(v_k1, jsonb_build_array(
    public._t_pt(v_kp1, v_int1, '2026-12-21', null, 300, '{}'))));
  reset role;
  perform public._t_igual('desfazer: uma parte, sem arquivos',
    (select count(*)::text || '/' || (select count(*) from public.parte_arquivos pa join public.job_etapa_partes q on q.id = pa.parte_id where q.etapa_id = v_k1)
     from public.job_etapa_partes where etapa_id = v_k1), '1/0');
  perform public._t_igual('desfazer: número 1 e soma das palavras',
    (select numero || ':' || palavras from public.job_etapa_partes where id = v_kp1), '1:300');
  perform public._t_igual('aviso da parte que fica', (select (parte_id = v_kp1)::text from public.avisos where id = v_av2), 'true');

  -- 9.7 Parciais (R7, R8, R11): PC1 e PC2 da REV replicadas na FIN. A REV troca a parte por duas novas (a antiga
  -- sai; o aviso dela fica sem parte, D5); a FIN reaproveita a parte e mantém o interno desativado (já estava nela).
  perform public._t_como('coordenacao');
  v_json := public.salvar_alocacao(v_jobk, '[]', '[]', jsonb_build_object(
    'parciais', jsonb_build_array(public._t_pc('c1', v_ik, v_ka1, 1, 1, 5), public._t_pc('c2', v_ik, v_ka1, 2, 6, 10)),
    'etapas', jsonb_build_array(
      public._t_div(v_k2, jsonb_build_array(
        public._t_pt(null, null, null, null, null, array[v_ka1], null, 'c1'),
        public._t_pt(null, null, null, null, null, array[v_ka1], null, 'c2'))),
      public._t_div(v_k3, jsonb_build_array(
        public._t_pt(v_kp3, v_inat, null, null, null, array[v_ka1], null, 'c1'),
        public._t_pt(null, v_inat, null, null, null, array[v_ka1], null, 'c2'))))));
  perform public._t_igual('parciais: duas devolvidas', jsonb_array_length(v_json -> 'parciais')::text, '2');
  v_pc1 := (select (x ->> 'id')::uuid from jsonb_array_elements(v_json -> 'parciais') x where x ->> 'chave' = 'c1');
  v_pc2 := (select (x ->> 'id')::uuid from jsonb_array_elements(v_json -> 'parciais') x where x ->> 'chave' = 'c2');
  reset role;
  perform public._t_igual('parciais: gravadas com as páginas',
    (select string_agg(numero || ':' || pagina_de || '-' || pagina_ate, ',' order by numero)
     from public.job_parciais where id in (v_pc1, v_pc2) and job_id = v_jobk and item_id = v_ik and arquivo_id = v_ka1),
    '1:1-5,2:6-10');
  perform public._t_igual('parciais: REV e FIN usam as mesmas',
    (select string_agg(e.etapa_cod || p.numero || '=' || (case p.parcial_id when v_pc1 then 'PC1' when v_pc2 then 'PC2' end), ','
                       order by e.ordem, p.numero)
     from public.job_etapa_partes p join public.job_etapas e on e.id = p.etapa_id where e.id in (v_k2, v_k3)),
    'REV1=PC1,REV2=PC2,FIN1=PC1,FIN2=PC2');
  perform public._t_igual('parciais: a FIN mantém a parte', (select parcial_id = v_pc1 from public.job_etapa_partes where id = v_kp3)::text, 'true');
  perform public._t_igual('parciais: a parte antiga da REV saiu', (select count(*)::text from public.job_etapa_partes where id = v_kp2), '0');
  perform public._t_igual('D5: o aviso fica, sem a parte',
    (select coalesce(parte_id::text, 'nulo') || '|' || texto from public.avisos where id = v_av), 'nulo|teste T-71');
  perform public._t_igual('parciais: auditoria da parte que saiu',
    (select count(*)::text from public.auditoria
     where tabela = 'job_etapa_partes' and registro_id = v_kp2::text and acao = 'delete'), '1');
  -- o gatilho dos avisos continua recusando qualquer outra mudança (parte que ainda existe)
  perform public._t_erra(format('update public.avisos set parte_id = null where id = %L', v_av2),
    'Um aviso só pode ser marcado como lido, uma vez.');
  perform public._t_erra(format('delete from public.avisos where id = %L', v_av), 'Um aviso não pode ser apagado.');

  -- Parcial já gravada (parcial_id): trocar a ordem das partes da FIN; arquivo diferente do da parcial é recusado
  perform public._t_como('coordenacao');
  v_fin2 := (select p.id from public.job_etapa_partes p where p.etapa_id = v_k3 and p.id <> v_kp3);
  perform public._t_erra(public._t_sqld(v_jobk, public._t_d1(v_k3, jsonb_build_array(
    public._t_pt(v_kp3, v_inat, null, null, null, array[v_ka2], v_pc1),
    public._t_pt(v_fin2, v_inat, null, null, null, array[v_ka1], v_pc2)))), 'O arquivo da parte precisa ser o da parcial.');
  v_json := public.salvar_alocacao(v_jobk, '[]', '[]', public._t_d1(v_k3, jsonb_build_array(
    public._t_pt(v_fin2, v_inat, null, null, null, array[v_ka1], v_pc2),
    public._t_pt(v_kp3, v_inat, null, null, null, array[v_ka1], v_pc1))));
  perform public._t_igual('parcial gravada: ordem trocada', v_json -> 'divisoes' -> 0 -> 'partes' -> 0 ->> 'id', v_fin2::text);
  -- R11: refazer as parciais só da REV (replicação desmarcada) cria linhas novas, também PC1 e PC2 do mesmo arquivo;
  -- as antigas ficam, usadas pela FIN, e cada parte aponta a sua
  v_json := public.salvar_alocacao(v_jobk, '[]', '[]', public._t_d1(v_k2, jsonb_build_array(
      public._t_pt(null, null, null, null, null, array[v_ka1], null, 'n1'),
      public._t_pt(null, null, null, null, null, array[v_ka1], null, 'n2')),
    jsonb_build_array(public._t_pc('n1', v_ik, v_ka1, 1, 1, 3), public._t_pc('n2', v_ik, v_ka1, 2, 4, 10))));
  reset role;
  perform public._t_igual('parciais refeitas não apagam as antigas',
    (select count(*)::text from public.job_parciais where job_id = v_jobk), '5');
  perform public._t_igual('R11: cada etapa com o próprio intervalo',
    (select string_agg(e.etapa_cod || p.numero || '=' || pc.pagina_de || '-' || pc.pagina_ate, ',' order by e.ordem, p.numero)
     from public.job_etapa_partes p join public.job_etapas e on e.id = p.etapa_id
     join public.job_parciais pc on pc.id = p.parcial_id where e.id in (v_k2, v_k3)),
    'REV1=1-3,REV2=4-10,FIN1=6-10,FIN2=1-5');

  -- 9.8 Etapa com parte iniciada (R9): muda prazo e ordem, preenche o executor da parte parada e tira a parte não começada;
  -- a iniciada continua com o executor dela (T-176: o executor de parte iniciada não troca)
  perform public._t_como('coordenacao');
  v_json := public.salvar_alocacao(v_jobk, '[]', '[]', public._t_d1(v_k6, jsonb_build_array(
    public._t_pt(v_kp6c, v_int2, null, null, null, array[v_ka3]),
    public._t_pt(v_kp6a, v_int1, '2026-12-22', null, 50, array[v_ka1]),
    public._t_pt(v_kp6d, null, null, null, null, '{}'))));
  reset role;
  perform public._t_igual('andamento: ordem, executor e a parte limpa fora',
    (select string_agg(case p.id when v_kp6a then 'a' when v_kp6b then 'b' when v_kp6c then 'c' when v_kp6d then 'd' end,
                       ',' order by p.numero) from public.job_etapa_partes p where p.etapa_id = v_k6), 'c,a,d');
  perform public._t_igual('andamento: a parte parada ganhou o executor', (select executor_id::text from public.job_etapa_partes where id = v_kp6c), v_int2::text);
  perform public._t_igual('andamento: a iniciada continua iniciada, com o arquivo',
    (select (p.iniciada_em is not null and p.executor_id = v_int1 and p.prazo = '2026-12-22'
             and exists (select 1 from public.parte_arquivos pa where pa.parte_id = p.id and pa.arquivo_id = v_ka1))::text
     from public.job_etapa_partes p where p.id = v_kp6a), 'true');

  -- 9.9 Job de valor zero: dividir dá o mesmo resultado (a função não lê dinheiro)
  perform public._t_como('coordenacao');
  v_json := public.salvar_alocacao(v_jobu, '[]', '[]', public._t_d1(v_eu, jsonb_build_array(
    public._t_pt(v_pu, v_int1, '2026-12-18', null, null, array[v_ua1]),
    public._t_pt(null, v_int1, '2026-12-18', null, null, array[v_ua2]))));
  perform public._t_igual('job de valor zero: dividido', jsonb_array_length(v_json -> 'divisoes' -> 0 -> 'partes')::text, '2');
  reset role;
  perform public._t_igual('divisões não mexem no job',
    (select count(*)::text from public.auditoria where tabela = 'jobs' and registro_id in (v_jobk::text, v_jobu::text)
       and acao = 'update'), '0');

  set constraints all immediate;   -- ordem única no job (adiada) confere as trocas
end
$teste$;

select 'tudo certo' as resultado;

rollback;
