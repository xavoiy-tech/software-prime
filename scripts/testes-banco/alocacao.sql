-- Teste de comportamento da gravação da alocação (T-70, salvar_alocacao) contra a HOMOLOGAÇÃO.
-- Tudo roda numa transação que termina em ROLLBACK: nada fica gravado.
--
--   npx supabase db query --remote=bmxhkptivwrtmfisieyi -f scripts/testes-banco/alocacao.sql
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
grant execute on function public._t_uid(text), public._t_como(text), public._t_anonimo(),
  public._t_erra(text, text), public._t_igual(text, text, text),
  public._t_p(uuid, uuid, text, text, timestamptz), public._t_e(uuid, integer, boolean, boolean, timestamptz),
  public._t_sql(uuid, jsonb, jsonb), public._t_auditoria(text, uuid) to public;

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
  -- job U (US$, valor zero): um TRD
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
    has_function_privilege('authenticated', 'public.salvar_alocacao(uuid, jsonb, jsonb)', 'execute')::text, 'true');
  perform public._t_igual('anon não executa',
    has_function_privilege('anon', 'public.salvar_alocacao(uuid, jsonb, jsonb)', 'execute')::text, 'false');
  perform public._t_igual('service_role não executa',
    has_function_privilege('service_role', 'public.salvar_alocacao(uuid, jsonb, jsonb)', 'execute')::text, 'false');
  perform public._t_igual('security definer',
    (select prosecdef::text from pg_proc where oid = 'public.salvar_alocacao(uuid, jsonb, jsonb)'::regprocedure), 'true');
  perform public._t_igual('lock_timeout de 5 s e search_path fixo',
    (select array_to_string(proconfig, ' ') from pg_proc where oid = 'public.salvar_alocacao(uuid, jsonb, jsonb)'::regprocedure),
    'search_path=public, pg_temp lock_timeout=5s');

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
    values (v_orcu, 'T70-U-' || v_orcu, v_cli, 'USD', 0, true);
  insert into public.orcamento_opcoes (id, orcamento_id, moeda, numero) values (v_op, v_orc, 'BRL', 1), (v_opu, v_orcu, 'USD', 1);
  insert into public.orcamento_itens (id, opcao_id, moeda, ordem, servico) values
    (v_i1, v_op, 'BRL', 0, 'juramentada'), (v_i2, v_op, 'BRL', 1, 'simples'), (v_iu, v_opu, 'USD', 0, 'simples');
  insert into public.orcamento_item_destinos (id, item_id, moeda, ordem, preco_unitario, fornecedor_id, fornecedor_moeda, fornecedor_valor) values
    (v_d1, v_i1, 'BRL', 0, 95, v_extc, 'BRL', 50), (v_d2, v_i1, 'BRL', 1, 95, null, null, null),
    (v_d3, v_i2, 'BRL', 0, 0.085, null, null, null), (v_du, v_iu, 'USD', 0, 0, null, null, null);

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
    reset role;
  end loop;
  perform public._t_anonimo();
  perform public._t_erra(public._t_sql(v_job, '[]', '[]'), '[42501]');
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
  perform public._t_igual('nada enviado: devolve vazio', v_json::text, '{"etapas": [], "partes": []}');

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
  perform public._t_igual('etapa igual: nada gravado', v_json::text, '{"etapas": [], "partes": []}');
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
  perform public._t_igual('parte igual: nada gravado', v_json::text, '{"etapas": [], "partes": []}');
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

  -- executor, prazo, hora, troca de ordem no mesmo item, revisão em paralelo, externos (TRD, cotado na REV,
  -- juramentado na ASS), desativado mantido com prazo novo, executor retirado
  v_aud := public._t_auditoria('job_etapa_partes', v_p2);
  v_json := public.salvar_alocacao(v_job,
    jsonb_build_array(public._t_e(v_e2, 8, false, false), public._t_e(v_e8, 2, false, false),
                      public._t_e(v_e3, 3, true, true)),
    jsonb_build_array(public._t_p(v_p2, v_ext, '2026-12-15', '14:00'), public._t_p(v_p3, v_extc, '2026-12-16', null),
                      public._t_p(v_p5, v_extj, null, null), public._t_p(v_p6, v_inat, '2026-12-17', '09:30'),
                      public._t_p(v_p1, null, null, null), public._t_p(v_p8, v_int1, '2026-12-14', null)));
  perform public._t_igual('devolve 3 etapas e 6 partes',
    jsonb_array_length(v_json -> 'etapas')::text || '/' || jsonb_array_length(v_json -> 'partes')::text, '3/6');
  perform public._t_igual('ordens trocadas',
    (select string_agg(ordem::text, ',' order by id = v_e8) from public.job_etapas where id in (v_e2, v_e8)), '8,2');
  perform public._t_igual('caixas da REV',
    (select (revisor_finaliza and revisao_paralela)::text from public.job_etapas where id = v_e3), 'true');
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

  -- 8. Job em US$ e valor zero (a função não lê dinheiro) ---------------------------------------------------------------
  perform public._t_como('coordenacao');
  v_json := public.salvar_alocacao(v_jobu, '[]', jsonb_build_array(public._t_p(v_pu, v_int1, '2026-12-18', null)));
  perform public._t_igual('job em US$: gravado', jsonb_array_length(v_json -> 'partes')::text, '1');
  -- desmarcar a FIN do revisor em REV não concluída é aceito
  v_json := public.salvar_alocacao(v_job, jsonb_build_array(public._t_e(v_e3, 3, false, false)), '[]');
  perform public._t_igual('desmarcar as caixas', jsonb_array_length(v_json -> 'etapas')::text, '1');
  reset role;

  set constraints all immediate;   -- ordem única no job (adiada) confere as trocas
end
$teste$;

select 'tudo certo' as resultado;

rollback;
