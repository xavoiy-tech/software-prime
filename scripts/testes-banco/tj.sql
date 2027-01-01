-- Teste de comportamento do TJ (T-75) contra o banco descartável do CI (npm run teste:banco).
-- Tudo roda numa transação que termina em ROLLBACK: nada fica gravado.
--
--   npx supabase db query -f scripts/testes-banco/tj.sql
--
-- Usa as pessoas de teste `rls:*` (npm run rls:preparar) e um cliente da homologação (npm run dados-teste). Se algo
-- estiver errado, o script para com "FALHOU: ..."; se tudo passar, devolve "tudo certo". Cria como dono do banco um
-- orçamento com juramentadas (inglês e espanhol no mesmo serviço, "+ idioma" de origem, espanhol → português, uma
-- simples e uma de italiano) e jobs, e confere: privilégios, perfis, formato, cada recusa, gravar, alterar só o que
-- mudou, retirar (lógico), conflito, tudo ou nada, o juramentado da assinatura, quem lê, restrições, auditoria e o
-- TJ que continua valendo depois de desfeita a aprovação. O banco não confere a quantidade por arquivo (a tela sim).
-- T-198 (seção 14): número repetido no mesmo idioma e livro é recusado, com as exceções (outro idioma ou livro, sem
-- livro, repetido antigo que não muda, trabalho cancelado).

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
create function public._t_tj(p_numero integer, p_livro text default null, p_ini integer default null,
  p_fim integer default null) returns jsonb language sql as $$
  select jsonb_build_object('numero', p_numero, 'livro', p_livro, 'folha_inicial', p_ini, 'folha_final', p_fim)
$$;
-- As linhas ativas do destino, como a tela as leu.
create function public._t_lido(p_destino uuid) returns jsonb
language sql security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'atualizado_em', atualizado_em) order by ordem), '[]')
  from public.tjs where destino_id = p_destino and removido_em is null
$$;
create function public._t_bloco(p_item uuid, p_destino uuid, p_tjs jsonb) returns jsonb language sql as $$
  select jsonb_build_object('item_id', p_item, 'destino_id', p_destino, 'esperado', public._t_lido(p_destino),
    'tjs', p_tjs)
$$;
create function public._t_salvar(p_job uuid, p_blocos jsonb) returns text language sql as $$
  select format('select public.salvar_tj(%L, %L)', p_job, p_blocos)
$$;
-- Foto das linhas ativas do destino.
create function public._t_ativos(p_destino uuid) returns text
language sql security definer set search_path = public as $$
  select coalesce(string_agg(concat_ws(' ', ordem, numero, coalesce(livro, '-'), coalesce(folha_inicial::text, '-'),
    coalesce(folha_final::text, '-')), '; ' order by ordem), '')
  from public.tjs where destino_id = p_destino and removido_em is null
$$;
create function public._t_auditoria(p_orc uuid) returns text
language sql security definer set search_path = public as $$
  select count(*)::text from public.auditoria a
  where a.tabela = 'tjs' and a.registro_id in (select id::text from public.tjs where orcamento_id = p_orc)
$$;
grant execute on function public._t_uid(text), public._t_como(text), public._t_anonimo(),
  public._t_erra(text, text), public._t_igual(text, text, text), public._t_tj(integer, text, integer, integer),
  public._t_lido(uuid), public._t_bloco(uuid, uuid, jsonb), public._t_salvar(uuid, jsonb), public._t_ativos(uuid),
  public._t_auditoria(uuid) to public;

do $teste$
declare
  v_exec uuid;  v_coord uuid;  v_com uuid;  v_cli uuid;
  v_orc uuid := gen_random_uuid();  v_op uuid := gen_random_uuid();  v_op2 uuid := gen_random_uuid();
  -- i1 juramentada PT → EN (d1) e ES (d2) · i2 "+ idioma" de origem (francês) · i3 juramentada ES → PT
  -- i4 simples PT → EN · i5 juramentada PT → IT · i6 juramentada PT → EN da opção não aprovada
  v_i1 uuid := gen_random_uuid();  v_i2 uuid := gen_random_uuid();  v_i3 uuid := gen_random_uuid();
  v_i4 uuid := gen_random_uuid();  v_i5 uuid := gen_random_uuid();  v_i6 uuid := gen_random_uuid();
  -- v_d1 e v_d5 fixos: a gravação segue o id do destino, e o teste do "tudo ou nada" precisa gravar antes de recusar.
  v_d1 uuid := '00000000-7500-4000-8000-000000000001';  v_d5 uuid := 'ffffffff-7500-4000-8000-000000000005';
  v_d2 uuid := gen_random_uuid();  v_d3 uuid := gen_random_uuid();  v_d4 uuid := gen_random_uuid();
  v_d6 uuid := gen_random_uuid();
  v_d7 uuid := gen_random_uuid();
  v_job uuid := gen_random_uuid();  v_job2 uuid := gen_random_uuid();
  v_e1 uuid := gen_random_uuid();  v_e2 uuid := gen_random_uuid();  v_e3 uuid := gen_random_uuid();
  v_p1 uuid := gen_random_uuid();
  v_orcx uuid := gen_random_uuid();  v_opx uuid := gen_random_uuid();  v_ix uuid := gen_random_uuid();
  v_blocos jsonb;
  v_antes text;
  v_txt text;
  v_f text;
  v_id uuid;
  v_linha public.tjs;
  -- 14 (T-198): três orçamentos e jobs. A: a1 PT → EN, a2 EN → PT, a3 PT → FR, a4 "+ idioma" (do francês, principal a1).
  -- B: b1 e b2 PT → EN, b3 PT → ES. C: c1 PT → EN (o job que será cancelado).
  v_oa uuid := gen_random_uuid();  v_ob uuid := gen_random_uuid();  v_oc uuid := gen_random_uuid();
  v_pa uuid := gen_random_uuid();  v_pb uuid := gen_random_uuid();  v_pc uuid := gen_random_uuid();
  v_ja uuid := gen_random_uuid();  v_jb uuid := gen_random_uuid();  v_jc uuid := gen_random_uuid();
  v_a1 uuid := gen_random_uuid();  v_a2 uuid := gen_random_uuid();  v_a3 uuid := gen_random_uuid();
  v_a4 uuid := gen_random_uuid();  v_b1 uuid := gen_random_uuid();  v_b2 uuid := gen_random_uuid();
  v_b3 uuid := gen_random_uuid();  v_c1 uuid := gen_random_uuid();
  v_da1 uuid := gen_random_uuid();  v_da2 uuid := gen_random_uuid();  v_da3 uuid := gen_random_uuid();
  v_da4 uuid := gen_random_uuid();  v_db1 uuid := gen_random_uuid();  v_db2 uuid := gen_random_uuid();
  v_db3 uuid := gen_random_uuid();  v_dc1 uuid := gen_random_uuid();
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

  -- 0. Privilégios e marca do idioma ---------------------------------------------------------------------------------
  v_f := 'public.salvar_tj(uuid, jsonb)';
  perform public._t_igual('authenticated executa', has_function_privilege('authenticated', v_f, 'execute')::text, 'true');
  perform public._t_igual('anon não executa', has_function_privilege('anon', v_f, 'execute')::text, 'false');
  perform public._t_igual('service_role não executa', has_function_privilege('service_role', v_f, 'execute')::text, 'false');
  perform public._t_igual('authenticated só lê tjs', has_table_privilege('authenticated', 'public.tjs', 'select')::text
    || has_table_privilege('authenticated', 'public.tjs', 'insert, update, delete, truncate')::text, 'truefalse');
  perform public._t_igual('anon nada em tjs',
    has_table_privilege('anon', 'public.tjs', 'select, insert, update, delete')::text, 'false');
  perform public._t_igual('chave de serviço sem delete',
    has_table_privilege('service_role', 'public.tjs', 'delete, truncate')::text, 'false');
  perform public._t_igual('só o espanhol espera a assinatura',
    (select string_agg(codigo, ',') from public.idiomas where tj_so_na_assinatura), 'es');

  -- 1. Dados (dono do banco; sem gastar número) ----------------------------------------------------------------------
  insert into public.orcamentos (id, numero_legado, cliente_id, moeda) values
    (v_orc, 'T75-' || v_orc, v_cli, 'BRL'), (v_orcx, 'T75-X-' || v_orcx, v_cli, 'BRL');
  insert into public.orcamento_opcoes (id, orcamento_id, moeda, numero) values
    (v_op, v_orc, 'BRL', 1), (v_op2, v_orc, 'BRL', 2), (v_opx, v_orcx, 'BRL', 1);
  insert into public.orcamento_itens (id, opcao_id, moeda, ordem, servico, idioma_origem) values
    (v_i1, v_op, 'BRL', 0, 'juramentada', 'pt'),
    (v_i3, v_op, 'BRL', 2, 'juramentada', 'es'),
    (v_i4, v_op, 'BRL', 3, 'simples', 'pt'),
    (v_i5, v_op, 'BRL', 4, 'juramentada', 'pt'),
    (v_i6, v_op2, 'BRL', 5, 'juramentada', 'pt'),
    (v_ix, v_opx, 'BRL', 0, 'juramentada', 'pt');
  -- O "+ idioma" herda do principal o serviço e os idiomas de destino (o que está nele não vale).
  insert into public.orcamento_itens (id, opcao_id, moeda, ordem, servico, idioma_origem, item_origem_de_id)
    values (v_i2, v_op, 'BRL', 1, 'simples', 'fr', v_i1);
  insert into public.orcamento_item_destinos (id, item_id, moeda, ordem, idioma_destino) values
    (v_d1, v_i1, 'BRL', 0, 'en'), (v_d2, v_i1, 'BRL', 1, 'es'), (v_d3, v_i2, 'BRL', 0, null),
    (v_d4, v_i3, 'BRL', 0, 'pt'), (v_d5, v_i4, 'BRL', 0, 'en'), (v_d6, v_i5, 'BRL', 0, 'it'),
    (v_d7, v_i6, 'BRL', 0, 'en');
  insert into public.jobs (id, orcamento_id, opcao_id, numero) values (v_job, v_orc, v_op, 999751);
  -- ASS do inglês com um juramentado; ASS do espanhol dividida entre dois.
  insert into public.job_etapas (id, job_id, item_id, destino_id, cadeia, ordem, etapa_cod) values
    (v_e1, v_job, v_i1, v_d1, 1, 1, 'ASS'),
    (v_e2, v_job, v_i1, v_d2, 2, 2, 'ASS'),
    (v_e3, v_job, v_i3, v_d4, 3, 3, 'TRD');
  insert into public.job_etapa_partes (id, etapa_id, numero, executor_id) values
    (v_p1, v_e1, 1, v_exec);
  insert into public.job_etapa_partes (etapa_id, numero, executor_id) values
    (v_e2, 1, v_exec), (v_e2, 2, v_com), (v_e3, 1, v_exec);
  set constraints all immediate;
  set constraints all deferred;

  v_blocos := jsonb_build_array(public._t_bloco(v_i1, v_d1, jsonb_build_array(public._t_tj(609))));

  -- 2. Perfis (antes de qualquer leitura ou conferência) ------------------------------------------------------------
  foreach v_txt in array array['comercial', 'financeiro', 'executor', 'inativo', 'anonimo'] loop
    if v_txt = 'anonimo' then
      perform public._t_anonimo();
    else
      perform public._t_como(v_txt);
    end if;
    perform public._t_erra(public._t_salvar(v_job, v_blocos), '[42501]');
    perform public._t_erra(public._t_salvar(gen_random_uuid(), '{}'), '[42501]');
    reset role;
  end loop;

  -- 3. Formato -----------------------------------------------------------------------------------------------------
  perform public._t_como('coordenacao');
  foreach v_txt in array array[
    '{}', '[]', '[1]', '[{}]',
    (v_blocos -> 0)::text,
    jsonb_build_array((v_blocos -> 0) - 'esperado')::text,
    jsonb_build_array((v_blocos -> 0) || '{"extra": 1}')::text,
    jsonb_build_array((v_blocos -> 0) || '{"item_id": "x"}')::text,
    jsonb_build_array((v_blocos -> 0) || '{"tjs": {}}')::text,
    jsonb_build_array((v_blocos -> 0) || '{"tjs": [1]}')::text,
    jsonb_build_array((v_blocos -> 0) || '{"tjs": [{"numero": 1}]}')::text,
    jsonb_build_array((v_blocos -> 0) || '{"tjs": [{"numero": "1", "livro": null, "folha_inicial": null, "folha_final": null}]}')::text,
    jsonb_build_array((v_blocos -> 0) || '{"tjs": [{"numero": 1.5, "livro": null, "folha_inicial": null, "folha_final": null}]}')::text,
    jsonb_build_array((v_blocos -> 0) || '{"tjs": [{"numero": 9999999999, "livro": null, "folha_inicial": null, "folha_final": null}]}')::text,
    jsonb_build_array((v_blocos -> 0) || '{"esperado": [1]}')::text,
    jsonb_build_array((v_blocos -> 0) || '{"esperado": [{"id": "x", "atualizado_em": "2000-01-01"}]}')::text,
    jsonb_build_array(v_blocos -> 0, v_blocos -> 0)::text
  ] loop
    perform public._t_erra(public._t_salvar(v_job, v_txt::jsonb), 'Dados inválidos (TJ).');
  end loop;
  perform public._t_erra(format('select public.salvar_tj(%L, null)', v_job), 'Dados inválidos (TJ).');
  perform public._t_erra(public._t_salvar(v_job, jsonb_build_array(public._t_bloco(v_i1, v_d1,
    jsonb_build_array(public._t_tj(0))))), 'O número do TJ precisa ser um número inteiro maior que zero.');
  perform public._t_erra(public._t_salvar(v_job, jsonb_build_array(public._t_bloco(v_i1, v_d1,
    jsonb_build_array(public._t_tj(1, null, 0, null))))), 'A folha precisa ser um número inteiro maior que zero.');
  perform public._t_erra(public._t_salvar(v_job, jsonb_build_array(public._t_bloco(v_i1, v_d1,
    jsonb_build_array(public._t_tj(1, null, 10, 9))))), 'A folha final não pode ser menor que a inicial.');

  -- 4. Job e serviço -------------------------------------------------------------------------------------------------
  perform public._t_erra(public._t_salvar(gen_random_uuid(), v_blocos), 'Job não encontrado.');
  perform public._t_erra(public._t_salvar(v_job, jsonb_build_array(public._t_bloco(v_i6, v_d7,
    jsonb_build_array(public._t_tj(1))))), 'Este serviço não é deste job.');          -- opção não aprovada
  perform public._t_erra(public._t_salvar(v_job, jsonb_build_array(public._t_bloco(v_ix, v_d1,
    jsonb_build_array(public._t_tj(1))))), 'Este serviço não é deste job.');          -- item de outro orçamento
  perform public._t_erra(public._t_salvar(v_job, jsonb_build_array(public._t_bloco(v_i1, v_d4,
    jsonb_build_array(public._t_tj(1))))), 'Este serviço não é deste job.');          -- destino de outro item
  perform public._t_erra(public._t_salvar(v_job, jsonb_build_array(public._t_bloco(v_i4, v_d5,
    jsonb_build_array(public._t_tj(1))))), 'Este serviço não pede TJ.');              -- simples
  perform public._t_erra(public._t_salvar(v_job, jsonb_build_array(public._t_bloco(v_i5, v_d6,
    jsonb_build_array(public._t_tj(1))))), 'Este serviço não pede TJ.');              -- italiano

  -- 5. Gravar: 3 números, livro sem espaços sobrando, juramentado da ASS -----------------------------------------------
  perform public.salvar_tj(v_job, jsonb_build_array(public._t_bloco(v_i1, v_d1, jsonb_build_array(
    public._t_tj(609, '  B-2026 ', 10, 11), public._t_tj(610, 'B-2026', 12, null), public._t_tj(611, 'B-2026')))));
  perform public._t_igual('gravados', public._t_ativos(v_d1),
    '1 609 B-2026 10 11; 2 610 B-2026 12 -; 3 611 B-2026 - -');
  perform public._t_igual('juramentado, autor e vínculo', (
    select count(*)::text from public.tjs where destino_id = v_d1 and juramentado_id = v_exec and criado_por = v_coord
      and orcamento_id = v_orc and item_id = v_i1), '3');

  -- Dois juramentados na ASS ou nenhuma ASS: sem juramentado. "+ idioma" e espanhol → português pedem TJ.
  perform public.salvar_tj(v_job, jsonb_build_array(
    public._t_bloco(v_i1, v_d2, jsonb_build_array(public._t_tj(609, '   '))),   -- sem livro não é comparado (T-198)
    public._t_bloco(v_i2, v_d3, jsonb_build_array(public._t_tj(700, 'C'))),
    public._t_bloco(v_i3, v_d4, jsonb_build_array(public._t_tj(800)))));
  perform public._t_igual('livro em branco vira nulo', public._t_ativos(v_d2), '1 609 - - -');
  perform public._t_igual('sem juramentado conhecido', (
    select count(*)::text from public.tjs where destino_id in (v_d2, v_d3, v_d4) and juramentado_id is null), '3');

  -- 6. Conflito: as linhas lidas precisam ser as ativas ---------------------------------------------------------------
  v_antes := public._t_ativos(v_d1);
  v_blocos := jsonb_build_array(public._t_bloco(v_i1, v_d1, jsonb_build_array(public._t_tj(1))));
  perform public._t_erra(public._t_salvar(v_job, jsonb_set(v_blocos, '{0,esperado}', '[]')), '[PT409]');
  perform public._t_erra(public._t_salvar(v_job, jsonb_set(v_blocos, '{0,esperado,0,atualizado_em}',
    '"2000-01-01T00:00:00Z"')), '[PT409]');
  perform public._t_erra(public._t_salvar(v_job, jsonb_set(v_blocos, '{0,esperado}', (v_blocos #> '{0,esperado}')
    || jsonb_build_object('id', gen_random_uuid(), 'atualizado_em', now()))), '[PT409]');
  perform public._t_erra(public._t_salvar(v_job, jsonb_set(v_blocos, '{0,esperado}', (v_blocos #> '{0,esperado}') - 0)),
    '[PT409]');
  perform public._t_igual('conflito não grava', public._t_ativos(v_d1), v_antes);

  -- 7. Tudo ou nada: o segundo bloco recusado desfaz o primeiro, já gravado --------------------------------------------
  perform public._t_erra(public._t_salvar(v_job, jsonb_build_array(
    public._t_bloco(v_i1, v_d1, '[]'), public._t_bloco(v_i4, v_d5, jsonb_build_array(public._t_tj(1))))),
    'Este serviço não pede TJ.');
  perform public._t_igual('nada gravado', public._t_ativos(v_d1), v_antes);

  -- 8. Igual não gera auditoria; alterar mexe só na linha que mudou ----------------------------------------------------
  v_antes := public._t_auditoria(v_orc);
  perform public.salvar_tj(v_job, jsonb_build_array(public._t_bloco(v_i1, v_d1, jsonb_build_array(
    public._t_tj(609, 'B-2026', 10, 11), public._t_tj(610, 'B-2026', 12, null), public._t_tj(611, 'B-2026')))));
  perform public._t_igual('bloco igual: sem auditoria', public._t_auditoria(v_orc), v_antes);
  perform public.salvar_tj(v_job, jsonb_build_array(public._t_bloco(v_i1, v_d1, jsonb_build_array(
    public._t_tj(609, 'B-2026', 10, 11), public._t_tj(610, 'B-2026', 12, 14), public._t_tj(611, 'B-2026')))));
  perform public._t_igual('uma linha alterada', public._t_auditoria(v_orc), (v_antes::integer + 1)::text);
  reset role;
  perform public._t_igual('auditoria com quem e o contexto', (exists (
    select 1 from public.auditoria where tabela = 'tjs' and acao = 'update' and por = v_coord
      and contexto = 'TJ do job 999751' and 'folha_final' = any (campos_alterados)))::text, 'true');

  -- O juramentado gravado não se perde se a ASS ficar sem executor.
  update public.job_etapa_partes set executor_id = null where id = v_p1;
  perform public._t_como('coordenacao');
  perform public.salvar_tj(v_job, jsonb_build_array(public._t_bloco(v_i1, v_d1, jsonb_build_array(
    public._t_tj(609, 'B-2027', 10, 11), public._t_tj(610, 'B-2027'), public._t_tj(611, 'B-2027')))));
  perform public._t_igual('juramentado mantido', (
    select count(*)::text from public.tjs where destino_id = v_d1 and removido_em is null and juramentado_id = v_exec), '3');

  -- 9. Retirar é lógico; gravar de novo cria linhas novas --------------------------------------------------------------
  perform public.salvar_tj(v_job, jsonb_build_array(public._t_bloco(v_i1, v_d1,
    jsonb_build_array(public._t_tj(609, 'B-2027', 10, 11)))));
  perform public._t_igual('ficou um', public._t_ativos(v_d1), '1 609 B-2027 10 11');
  perform public._t_igual('os outros ficam retirados, com quem', (
    select count(*)::text from public.tjs where destino_id = v_d1 and removido_em is not null and removido_por = v_coord), '2');
  perform public.salvar_tj(v_job, jsonb_build_array(public._t_bloco(v_i1, v_d1, '[]')));
  perform public._t_igual('nenhum ativo', public._t_ativos(v_d1), '');
  perform public._t_igual('nada apagado', (select count(*)::text from public.tjs where destino_id = v_d1), '3');
  perform public.salvar_tj(v_job, jsonb_build_array(public._t_bloco(v_i1, v_d1,
    jsonb_build_array(public._t_tj(612, 'B-2027')))));
  perform public._t_igual('linha nova', (select count(*)::text from public.tjs where destino_id = v_d1), '4');

  -- 10. Quem lê e quem não grava direto ----------------------------------------------------------------------------------
  perform public._t_erra(format('insert into public.tjs (orcamento_id, ordem, numero) values (%L, 1, 1)', v_orc), '[42501]');
  perform public._t_erra(format('update public.tjs set numero = 1 where orcamento_id = %L', v_orc), '[42501]');
  perform public._t_erra(format('delete from public.tjs where orcamento_id = %L', v_orc), '[42501]');
  reset role;
  foreach v_txt in array array['comercial', 'financeiro'] loop
    perform public._t_como(v_txt);
    perform public._t_igual(v_txt || ' lê o TJ',
      (select count(*)::text from public.tjs where orcamento_id = v_orc and removido_em is null), '4');
    reset role;
  end loop;
  foreach v_txt in array array['executor', 'inativo'] loop
    perform public._t_como(v_txt);
    perform public._t_igual(v_txt || ' não lê o TJ', (select count(*)::text from public.tjs), '0');
    reset role;
  end loop;
  perform public._t_anonimo();
  perform public._t_erra('select count(*) from public.tjs', '[42501]');
  reset role;

  -- 11. Liberado aceita; cancelado e aprovação desfeita não (R12) -------------------------------------------------------
  update public.jobs set liberado_em = now() where id = v_job;
  perform public._t_como('coordenacao');
  perform public.salvar_tj(v_job, jsonb_build_array(public._t_bloco(v_i1, v_d1,
    jsonb_build_array(public._t_tj(613, 'B-2027')))));
  perform public._t_igual('liberado grava', public._t_ativos(v_d1), '1 613 B-2027 - -');
  reset role;
  update public.jobs set cancelado_em = now() where id = v_job;
  perform public._t_como('coordenacao');
  perform public._t_erra(public._t_salvar(v_job, jsonb_build_array(public._t_bloco(v_i1, v_d1, '[]'))),
    'Este job foi cancelado.');
  reset role;
  update public.jobs set aprovacao_desfeita_em = now(), aprovacao_desfeita_por = v_coord, numero = null where id = v_job;
  update public.job_etapas set desfeita_em = now(), desfeita_por = v_coord where job_id = v_job;
  set constraints all immediate;
  set constraints all deferred;
  perform public._t_como('coordenacao');
  perform public._t_erra(public._t_salvar(v_job, jsonb_build_array(public._t_bloco(v_i1, v_d1, '[]'))),
    'Este job não está mais ativo.');
  reset role;

  -- 12. Aprovação refeita: o TJ continua no serviço (R13); depois, serviço removido não apaga o número -----------------
  insert into public.jobs (id, orcamento_id, opcao_id, numero) values (v_job2, v_orc, v_op, 999752);
  perform public._t_como('coordenacao');
  perform public.salvar_tj(v_job2, jsonb_build_array(public._t_bloco(v_i1, v_d1,
    jsonb_build_array(public._t_tj(614, 'B-2027')))));
  perform public._t_igual('o job novo altera o mesmo TJ', public._t_ativos(v_d1), '1 614 B-2027 - -');
  reset role;
  select id into v_id from public.tjs where destino_id = v_d4 and removido_em is null;
  update public.jobs set aprovacao_desfeita_em = now(), aprovacao_desfeita_por = v_coord, numero = null where id = v_job2;
  set constraints all immediate;
  set constraints all deferred;
  delete from public.orcamento_item_destinos where id = v_d4;
  select * into v_linha from public.tjs where id = v_id;
  perform public._t_igual('destino removido: o número fica', concat_ws('|', v_linha.numero, v_linha.destino_id is null,
    v_linha.item_id = v_i3), '800|t|t');
  delete from public.orcamento_itens where id = v_i3;
  select * into v_linha from public.tjs where id = v_id;
  perform public._t_igual('item removido: o número fica', concat_ws('|', v_linha.numero, v_linha.item_id is null,
    v_linha.orcamento_id = v_orc), '800|t|t');

  -- 13. Restrições da tabela ------------------------------------------------------------------------------------------------
  perform public._t_erra(format('update public.tjs set numero = 0 where id = %L', v_id), 'tjs_numero');
  perform public._t_erra(format('update public.tjs set ordem = 0 where id = %L', v_id), 'tjs_ordem');
  perform public._t_erra(format('update public.tjs set livro = '' '' where id = %L', v_id), 'tjs_livro');
  perform public._t_erra(format('update public.tjs set folha_inicial = 5, folha_final = 4 where id = %L', v_id), 'tjs_folhas');
  perform public._t_erra(format('update public.tjs set removido_por = %L where id = %L', v_coord, v_id), 'tjs_removido');
  perform public._t_erra(format('update public.tjs set destino_id = %L where id = %L', v_d1, v_id), 'tjs_destino_com_item');
  perform public._t_erra(format('update public.tjs set orcamento_id = %L where id = %L', v_orcx, v_id),
    'O orçamento e a criação de um TJ não podem ser alterados.');
  perform public._t_erra(format('insert into public.tjs (orcamento_id, item_id, ordem, numero) values (%L, %L, 1, 1)',
    v_orc, v_ix), 'O item do TJ precisa ser do orçamento.');
  perform public._t_erra(format('insert into public.tjs (orcamento_id, item_id, destino_id, ordem, numero) '
    'values (%L, %L, %L, 1, 1)', v_orc, v_i1, v_d1), 'tjs_ativo_no_bloco');

  -- 14. T-198: número repetido no mesmo idioma e livro --------------------------------------------------------------------
  perform public._t_igual('funções internas do TJ: ninguém de fora executa', concat_ws('|',
    has_function_privilege('authenticated', 'public.tj_chave_do_livro(text)', 'execute'),
    has_function_privilege('anon', 'public.tj_chave_do_livro(text)', 'execute'),
    has_function_privilege('authenticated', 'public.tj_idioma(uuid, uuid)', 'execute'),
    has_function_privilege('anon', 'public.tj_idioma(uuid, uuid)', 'execute')), 'f|f|f|f');
  perform public._t_igual('chave do livro (como chaveDoLivro na tela)', concat_ws('|',
    public.tj_chave_do_livro('B-2026'), public.tj_chave_do_livro(' livro b-2026'),
    public.tj_chave_do_livro('Liv B-2026'), public.tj_chave_do_livro('Liv. b - 2026'),
    public.tj_chave_do_livro('Série Á'), public.tj_chave_do_livro('Livia 2'),
    public.tj_chave_do_livro('Liv'), public.tj_chave_do_livro(null)),
    'b-2026|b-2026|b-2026|b-2026|seriea|livia2||');

  insert into public.orcamentos (id, numero_legado, cliente_id, moeda) values
    (v_oa, 'T198-A-' || v_oa, v_cli, 'BRL'), (v_ob, 'T198-B-' || v_ob, v_cli, 'BRL'),
    (v_oc, 'T198-C-' || v_oc, v_cli, 'BRL');
  insert into public.orcamento_opcoes (id, orcamento_id, moeda, numero) values
    (v_pa, v_oa, 'BRL', 1), (v_pb, v_ob, 'BRL', 1), (v_pc, v_oc, 'BRL', 1);
  insert into public.orcamento_itens (id, opcao_id, moeda, ordem, servico, idioma_origem) values
    (v_a1, v_pa, 'BRL', 0, 'juramentada', 'pt'), (v_a2, v_pa, 'BRL', 1, 'juramentada', 'en'),
    (v_a3, v_pa, 'BRL', 2, 'juramentada', 'pt'),
    (v_b1, v_pb, 'BRL', 0, 'juramentada', 'pt'), (v_b2, v_pb, 'BRL', 1, 'juramentada', 'pt'),
    (v_b3, v_pb, 'BRL', 2, 'juramentada', 'pt'), (v_c1, v_pc, 'BRL', 0, 'juramentada', 'pt');
  insert into public.orcamento_itens (id, opcao_id, moeda, ordem, servico, idioma_origem, item_origem_de_id)
    values (v_a4, v_pa, 'BRL', 3, 'simples', 'fr', v_a1);
  insert into public.orcamento_item_destinos (id, item_id, moeda, ordem, idioma_destino) values
    (v_da1, v_a1, 'BRL', 0, 'en'), (v_da2, v_a2, 'BRL', 0, 'pt'), (v_da3, v_a3, 'BRL', 0, 'fr'),
    (v_da4, v_a4, 'BRL', 0, null), (v_db1, v_b1, 'BRL', 0, 'en'), (v_db2, v_b2, 'BRL', 0, 'en'),
    (v_db3, v_b3, 'BRL', 0, 'es'), (v_dc1, v_c1, 'BRL', 0, 'en');
  insert into public.jobs (id, orcamento_id, opcao_id, numero) values
    (v_ja, v_oa, v_pa, 999761), (v_jb, v_ob, v_pb, 999762), (v_jc, v_oc, v_pc, 999763);

  perform public._t_como('coordenacao');
  perform public.salvar_tj(v_ja, jsonb_build_array(
    public._t_bloco(v_a1, v_da1, jsonb_build_array(public._t_tj(9001, 'T198'))),
    public._t_bloco(v_a3, v_da3, jsonb_build_array(public._t_tj(9040, 'T198')))));
  reset role;
  perform public._t_igual('o Salvar do TJ usa a trava própria', (exists (
    select 1 from pg_locks where locktype = 'advisory' and pid = pg_backend_pid()))::text, 'true');
  perform public._t_como('coordenacao');

  -- Outro job, mesmo idioma e livro (escrito de qualquer jeito): recusa, e nada do Salvar fica (nem o bloco bom).
  foreach v_txt in array array['T198', 'livro t198', 'Liv T198', 't 198'] loop
    perform public._t_erra(public._t_salvar(v_jb, jsonb_build_array(
      public._t_bloco(v_b2, v_db2, jsonb_build_array(public._t_tj(9005, 'T198'))),
      public._t_bloco(v_b1, v_db1, jsonb_build_array(public._t_tj(9001, v_txt))))),
      format('O TJ 9001 do livro %s já está no job 999761. No mesmo idioma e livro o número não pode repetir.', v_txt));
  end loop;
  perform public._t_igual('nada gravado', public._t_ativos(v_db1) || public._t_ativos(v_db2), '');
  -- Inglês → português é o mesmo idioma; "+ idioma" usa o idioma de origem (francês).
  perform public._t_erra(public._t_salvar(v_ja, jsonb_build_array(public._t_bloco(v_a2, v_da2,
    jsonb_build_array(public._t_tj(9001, 'T198'))))), 'O TJ 9001 do livro T198 já está no job 999761.');
  perform public._t_erra(public._t_salvar(v_ja, jsonb_build_array(public._t_bloco(v_a4, v_da4,
    jsonb_build_array(public._t_tj(9040, 'T198'))))), 'O TJ 9040 do livro T198 já está no job 999761.');
  -- Dois blocos do mesmo Salvar.
  perform public._t_erra(public._t_salvar(v_jb, jsonb_build_array(
    public._t_bloco(v_b1, v_db1, jsonb_build_array(public._t_tj(9010, 'T198'))),
    public._t_bloco(v_b2, v_db2, jsonb_build_array(public._t_tj(9010, 'Liv t198'))))),
    'O TJ 9010 do livro');

  -- Aceita: outro idioma, outro livro, sem livro (nos dois lados).
  perform public.salvar_tj(v_jb, jsonb_build_array(
    public._t_bloco(v_b3, v_db3, jsonb_build_array(public._t_tj(9001, 'T198'))),
    public._t_bloco(v_b1, v_db1, jsonb_build_array(public._t_tj(9001, 'T198-B'))),
    public._t_bloco(v_b2, v_db2, jsonb_build_array(public._t_tj(9001)))));
  perform public._t_igual('aceitos', concat_ws('; ', public._t_ativos(v_db1), public._t_ativos(v_db2),
    public._t_ativos(v_db3)), '1 9001 T198-B - -; 1 9001 - - -; 1 9001 T198 - -');
  -- Um número passa de um bloco para outro no mesmo Salvar.
  perform public.salvar_tj(v_ja, jsonb_build_array(
    public._t_bloco(v_a1, v_da1, jsonb_build_array(public._t_tj(9002, 'T198'))),
    public._t_bloco(v_a2, v_da2, jsonb_build_array(public._t_tj(9001, 'T198')))));

  -- Repetido antigo (gravado fora do salvar_tj): fica, e o bloco salvo sem trocar número nem livro continua aceito.
  perform public.salvar_tj(v_jb, jsonb_build_array(public._t_bloco(v_b2, v_db2, '[]')));
  reset role;
  insert into public.tjs (orcamento_id, item_id, destino_id, ordem, numero, livro)
    values (v_ob, v_b2, v_db2, 1, 9002, 'T198');
  perform public._t_como('coordenacao');
  perform public.salvar_tj(v_jb, jsonb_build_array(public._t_bloco(v_b2, v_db2,
    jsonb_build_array(public._t_tj(9002, 'Liv T198', 3, 4)))));
  perform public._t_igual('repetido antigo continua', public._t_ativos(v_db2), '1 9002 Liv T198 3 4');
  -- Corrigir para um número livre passa; voltar ao repetido, ou retirar e digitar de novo, não.
  perform public.salvar_tj(v_jb, jsonb_build_array(public._t_bloco(v_b2, v_db2,
    jsonb_build_array(public._t_tj(9003, 'T198')))));
  perform public._t_erra(public._t_salvar(v_jb, jsonb_build_array(public._t_bloco(v_b2, v_db2,
    jsonb_build_array(public._t_tj(9002, 'T198'))))), 'O TJ 9002 do livro T198 já está no job 999761.');
  perform public.salvar_tj(v_jb, jsonb_build_array(public._t_bloco(v_b2, v_db2, '[]')));
  perform public._t_erra(public._t_salvar(v_jb, jsonb_build_array(public._t_bloco(v_b2, v_db2,
    jsonb_build_array(public._t_tj(9002, 'T198'))))), 'O TJ 9002 do livro T198 já está no job 999761.');
  -- Faixa que desloca: só o número que entra é conferido.
  perform public.salvar_tj(v_ja, jsonb_build_array(public._t_bloco(v_a1, v_da1,
    jsonb_build_array(public._t_tj(9020, 'T198'), public._t_tj(9021, 'T198')))));
  perform public.salvar_tj(v_jb, jsonb_build_array(public._t_bloco(v_b2, v_db2,
    jsonb_build_array(public._t_tj(9022, 'T198')))));
  perform public._t_erra(public._t_salvar(v_ja, jsonb_build_array(public._t_bloco(v_a1, v_da1,
    jsonb_build_array(public._t_tj(9021, 'T198'), public._t_tj(9022, 'T198'))))),
    'O TJ 9022 do livro T198 já está no job 999762.');

  -- Trabalho cancelado: o número fica livre, e o TJ continua gravado nele.
  perform public.salvar_tj(v_jc, jsonb_build_array(public._t_bloco(v_c1, v_dc1,
    jsonb_build_array(public._t_tj(9030, 'T198')))));
  perform public._t_erra(public._t_salvar(v_ja, jsonb_build_array(public._t_bloco(v_a1, v_da1,
    jsonb_build_array(public._t_tj(9030, 'T198'))))), 'O TJ 9030 do livro T198 já está no job 999763.');
  reset role;
  update public.jobs set cancelado_em = now() where id = v_jc;
  perform public._t_como('coordenacao');
  perform public.salvar_tj(v_ja, jsonb_build_array(public._t_bloco(v_a1, v_da1,
    jsonb_build_array(public._t_tj(9030, 'T198')))));
  perform public._t_igual('número do cancelado usado de novo', public._t_ativos(v_da1), '1 9030 T198 - -');
  perform public._t_igual('o TJ do cancelado continua gravado', public._t_ativos(v_dc1), '1 9030 T198 - -');

  -- Aprovação desfeita não é cancelamento: o número continua contando.
  reset role;
  update public.jobs set aprovacao_desfeita_em = now(), aprovacao_desfeita_por = v_coord, numero = null where id = v_ja;
  set constraints all immediate;
  set constraints all deferred;
  perform public._t_como('coordenacao');
  perform public._t_erra(public._t_salvar(v_jb, jsonb_build_array(public._t_bloco(v_b1, v_db1,
    jsonb_build_array(public._t_tj(9030, 'T198'))))), 'O TJ 9030 do livro T198 já está em outro serviço.');
  reset role;

  set constraints all immediate;
end
$teste$;

select 'tudo certo' as resultado;

rollback;
