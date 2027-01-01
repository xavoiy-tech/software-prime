-- Teste de comportamento da aprovação (T-63) contra o banco descartável do CI (npm run teste:banco).
-- Tudo roda numa transação que termina em ROLLBACK: nada fica gravado (nem o número do job gasto).
--
--   npx supabase db query -f scripts/testes-banco/aprovacao.sql
--
-- Usa as pessoas de teste `rls:*` (npm run rls:preparar). Se algo estiver errado, o script para com a mensagem
-- "FALHOU: ..."; se tudo passar, devolve uma linha "tudo certo".
-- Monta como dono do banco (orçamentos com número legado "T63-…", sem gastar número de orçamento): clientes em
-- R$ com mínimos diferentes, fornecedor ativo e desativado e os orçamentos A (simples, 2 destinos com cotação), B
-- (3 opções, uma "+ idioma"), C (juramentada, cliente com mínimo menor), D (valor zero, cotação de fornecedor desativado), E (prévia,
-- em R$), F (só interpretação), G (arquivado) e H (sem consultor). Confere aprovar_orcamento (e o aviso ao financeiro),
-- confirmar_job_criado, desfazer_aprovacao, marcar_documento_final_recebido, a regra "job desfeito sem número" e as
-- permissões (Plano §7, casos 1 a 10). O que precisa de duas sessões fica em concorrencia-aprovacao.mjs.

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
-- Chamada de aprovar_orcamento em texto, para _t_erra.
create function public._t_aprova(
  p_orc uuid, p_op uuid, p_etapas jsonb, p_prazo jsonb, p_valor text, p_versao timestamptz default null
) returns text language sql immutable as $$
  select format('select public.aprovar_orcamento(%L::uuid, %L::uuid, %L::jsonb, %L::jsonb, %s, %L::timestamptz)',
                p_orc, p_op, p_etapas, p_prazo, p_valor, p_versao)
$$;
grant execute on function public._t_uid(text), public._t_como(text), public._t_anonimo(),
  public._t_erra(text, text), public._t_igual(text, text, text),
  public._t_et(uuid, uuid, integer, text, uuid, date),
  public._t_aprova(uuid, uuid, jsonb, jsonb, text, timestamptz) to public;

do $teste$
declare
  v_coord   uuid;
  v_com     uuid;
  v_fin     uuid;
  v_exec    uuid;
  v_inativo uuid;
  v_f1      uuid;            -- fornecedor externo ativo
  v_f2      uuid;            -- fornecedor externo desativado
  v_cli     uuid;            -- R$, mínimo 150
  v_cli_usd uuid;            -- R$, mínimo 80
  v_antigo  timestamptz := '2026-01-01T00:00:00Z';
  v_ultimo  integer;
  v_livres  integer;
  v_qtd_fin integer;
  -- orçamentos, opções, itens, destinos, arquivos
  v_oA uuid := gen_random_uuid(); v_opA uuid := gen_random_uuid(); v_iA uuid := gen_random_uuid();
  v_dA1 uuid := gen_random_uuid(); v_dA2 uuid := gen_random_uuid(); v_aA uuid := gen_random_uuid();
  v_oB uuid := gen_random_uuid(); v_opB1 uuid := gen_random_uuid(); v_opB2 uuid := gen_random_uuid();
  v_opB3 uuid := gen_random_uuid(); v_iB1 uuid := gen_random_uuid(); v_iB2 uuid := gen_random_uuid();
  v_iB3 uuid := gen_random_uuid(); v_dB1 uuid := gen_random_uuid(); v_dB2 uuid := gen_random_uuid();
  v_dB3 uuid := gen_random_uuid(); v_iB4 uuid := gen_random_uuid(); v_dB4 uuid := gen_random_uuid();
  -- I: salvo no formato antigo (T-196): cada etapa e cada idioma numa opção
  v_oI uuid := gen_random_uuid(); v_opI uuid[] := array(select gen_random_uuid() from generate_series(1, 5));
  v_iI uuid[] := array(select gen_random_uuid() from generate_series(1, 5)); v_grupoI uuid := gen_random_uuid();
  v_oC uuid := gen_random_uuid(); v_opC uuid := gen_random_uuid(); v_iC uuid := gen_random_uuid();
  v_dC uuid := gen_random_uuid();
  v_oD uuid := gen_random_uuid(); v_opD uuid := gen_random_uuid(); v_iD uuid := gen_random_uuid();
  v_dD uuid := gen_random_uuid();
  v_oE uuid := gen_random_uuid(); v_opE uuid := gen_random_uuid(); v_iE uuid := gen_random_uuid();
  v_dE uuid := gen_random_uuid();
  v_oF uuid := gen_random_uuid(); v_opF uuid := gen_random_uuid(); v_iF uuid := gen_random_uuid();
  v_dF uuid := gen_random_uuid();
  v_oG uuid := gen_random_uuid(); v_opG uuid := gen_random_uuid(); v_iG uuid := gen_random_uuid();
  v_oH uuid := gen_random_uuid(); v_opH uuid := gen_random_uuid(); v_iH uuid := gen_random_uuid();
  v_prazo   jsonb := '{"prazo": "2026-12-15", "prazo_hora": null, "prazo_cliente": "2026-12-16"}';
  v_etA     jsonb;
  v_etB     jsonb;
  v_etC     jsonb;
  v_etD     jsonb;
  v_etE     jsonb;
  v_r       jsonb;
  v_jA uuid; v_jB uuid; v_jC uuid; v_jD uuid; v_jD2 uuid; v_jE uuid; v_jF uuid;
  v_nD      integer;
  v_job     public.jobs;
  v_copia   jsonb;
  v_linhas  integer;
  v_perfil  text;
  v_tab     text;
  v_em      timestamptz;
  v_zero    text := '00000000-0000-0000-0000-000000000000';
begin
  select id into v_coord from public.pessoas where id_legado = 'rls:coordenacao';
  select id into v_com from public.pessoas where id_legado = 'rls:comercial';
  select id into v_fin from public.pessoas where id_legado = 'rls:financeiro';
  select id into v_exec from public.pessoas where id_legado = 'rls:executor';
  select id into v_inativo from public.pessoas where id_legado = 'rls:inativo';
  if v_coord is null or v_com is null or v_fin is null or v_exec is null or v_inativo is null then
    raise exception 'FALHOU: pessoas de teste rls:* ausentes (npm run rls:preparar)';
  end if;

  -- 0. Montagem (dono do banco) ------------------------------------------------------------------------------------
  insert into public.pessoas (nome, tipo, funcao) values ('T63 Fornecedor ativo', 'EXT', 'Tradutor externo')
    returning id into v_f1;
  insert into public.pessoas (nome, tipo, funcao, ativo) values ('T63 Fornecedor desativado', 'EXT', 'Tradutor externo', false)
    returning id into v_f2;
  insert into public.clientes (nome, tipo, moeda, valor_minimo) values ('T63 Cliente R$', 'pj', 'BRL', 150)
    returning id into v_cli;
  insert into public.clientes (nome, tipo, moeda, valor_minimo) values ('T63 Cliente R$ com mínimo menor', 'pj', 'BRL', 80)
    returning id into v_cli_usd;
  -- Fila do job sem livres: o número esperado é o último + 1 (desfeito no rollback).
  update public.numeros_livres set usado_em = now() where tipo = 'job' and usado_em is null;
  select ultimo into v_ultimo from public.contadores where tipo = 'job';
  select count(*) into v_qtd_fin from unnest(public.pessoas_por_perfil('{financeiro}'));

  insert into public.orcamentos (id, numero_legado, cliente_id, moeda, consultor_id, prazo_tipo, prazo, prazo_cliente,
                                 com_opcoes, previa, arquivado_em, motivo_arquivamento, atualizado_em) values
    (v_oA, 'T63-A-' || v_oA, v_cli, 'BRL', v_com, 'ideal', '2026-12-10', '2026-12-11', false, false, null, null, v_antigo),
    (v_oB, 'T63-B-' || v_oB, v_cli, 'BRL', v_com, 'ideal', '2026-12-10', null, true, false, null, null, v_antigo),
    (v_oC, 'T63-C-' || v_oC, v_cli_usd, 'BRL', v_com, 'fatal', '2026-12-18', null, false, false, null, null, v_antigo),
    (v_oD, 'T63-D-' || v_oD, v_cli, 'BRL', v_coord, 'ideal', '2026-12-10', null, false, false, null, null, v_antigo),
    (v_oE, 'T63-E-' || v_oE, v_cli, 'BRL', v_com, 'data', '2026-12-20', null, false, true, null, null, v_antigo),
    (v_oF, 'T63-F-' || v_oF, v_cli, 'BRL', v_com, null, null, null, false, false, null, null, v_antigo),
    (v_oG, 'T63-G-' || v_oG, v_cli, 'BRL', v_com, 'ideal', '2026-12-10', null, false, false, now(), 'recusado', v_antigo),
    (v_oH, 'T63-H-' || v_oH, v_cli, 'BRL', null, 'ideal', '2026-12-10', null, false, false, null, null, v_antigo),
    (v_oI, 'T63-I-' || v_oI, v_cli, 'BRL', v_com, 'ideal', '2026-12-10', null, true, false, null, null, v_antigo);
  insert into public.orcamento_opcoes (id, orcamento_id, moeda, numero) values
    (v_opA, v_oA, 'BRL', 1), (v_opB1, v_oB, 'BRL', 1), (v_opB2, v_oB, 'BRL', 2), (v_opB3, v_oB, 'BRL', 3),
    (v_opC, v_oC, 'BRL', 1), (v_opD, v_oD, 'BRL', 1), (v_opE, v_oE, 'BRL', 1), (v_opF, v_oF, 'BRL', 1),
    (v_opG, v_oG, 'BRL', 1), (v_opH, v_oH, 'BRL', 1);
  insert into public.orcamento_itens (id, opcao_id, moeda, ordem, servico, idioma_origem, item_origem_de_id) values
    (v_iA, v_opA, 'BRL', 0, 'simples', 'pt', null),
    (v_iB3, v_opB1, 'BRL', 0, 'juramentada', 'pt', null),
    (v_iB1, v_opB2, 'BRL', 1, 'simples', 'pt', null),
    (v_iB2, v_opB2, 'BRL', 2, 'simples', 'es', v_iB1),
    (v_iB4, v_opB3, 'BRL', 3, 'certificada', 'pt', null),
    (v_iC, v_opC, 'BRL', 0, 'juramentada', 'pt', null),
    (v_iD, v_opD, 'BRL', 0, 'simples', 'pt', null),
    (v_iE, v_opE, 'BRL', 0, 'simples', 'pt', null),
    (v_iF, v_opF, 'BRL', 0, 'interpretacao', 'pt', null),
    (v_iG, v_opG, 'BRL', 0, 'simples', 'pt', null),
    (v_iH, v_opH, 'BRL', 0, 'simples', 'pt', null);
  insert into public.orcamento_opcoes (id, orcamento_id, moeda, numero)
    select v_opI[k], v_oI, 'BRL', k from generate_series(1, 5) k;
  insert into public.orcamento_itens (id, opcao_id, moeda, ordem, servico, idioma_origem, item_origem_de_id, dupla_grupo,
                                      dupla_etapa) values
    (v_iI[1], v_opI[1], 'BRL', 0, 'juramentada', 'es', null, v_grupoI, 1),
    (v_iI[2], v_opI[2], 'BRL', 1, 'juramentada', 'pt', null, v_grupoI, 2),
    (v_iI[3], v_opI[3], 'BRL', 2, 'simples', 'pt', null, null, null),
    (v_iI[4], v_opI[4], 'BRL', 3, 'simples', 'es', v_iI[3], null, null),
    (v_iI[5], v_opI[5], 'BRL', 4, 'certificada', 'pt', null, null, null);
  insert into public.orcamento_item_destinos (id, item_id, moeda, ordem, idioma_destino, fornecedor_id, fornecedor_moeda,
                                              fornecedor_valor, fornecedor_prazo_du) values
    (v_dA1, v_iA, 'BRL', 0, 'ja', v_f1, 'BRL', 300, 3),
    (v_dA2, v_iA, 'BRL', 1, 'zh', v_f2, 'BRL', 280, 4),
    (v_dB1, v_iB1, 'BRL', 0, 'en', null, null, null, null),
    (v_dB2, v_iB2, 'BRL', 0, 'en', null, null, null, null),
    (v_dB3, v_iB3, 'BRL', 0, 'fr', null, null, null, null),
    (v_dB4, v_iB4, 'BRL', 0, 'en', null, null, null, null),
    (v_dC, v_iC, 'BRL', 0, 'en', null, null, null, null),
    (v_dD, v_iD, 'BRL', 0, 'en', v_f2, 'BRL', 0, 2),
    (v_dE, v_iE, 'BRL', 0, 'en', null, null, null, null),
    (v_dF, v_iF, 'BRL', 0, 'en', null, 'BRL', null, null);
  insert into public.orcamento_item_arquivos (id, item_id, ordem, nome, paginas) values (v_aA, v_iA, 0, 'manual.docx', 5);

  v_etA := jsonb_build_array(
    public._t_et(v_iA, null, 1, 'PR SIM'),
    public._t_et(v_iA, v_dA1, 2, 'TRD', v_f1, '2026-12-10'),
    public._t_et(v_iA, v_dA1, 3, 'REV'),
    public._t_et(v_iA, v_dA1, 4, 'FIN'),
    public._t_et(v_iA, v_dA2, 5, 'TRD'),
    public._t_et(v_iA, v_dA2, 6, 'REV'),
    public._t_et(v_iA, v_dA2, 7, 'FIN'));
  -- B: a opção 2 tem o serviço e o "+ idioma" de origem dele; vão as etapas dos dois (R5, T-196)
  v_etB := jsonb_build_array(
    public._t_et(v_iB1, v_dB1, 1, 'TRD'), public._t_et(v_iB1, v_dB1, 2, 'REV'), public._t_et(v_iB1, v_dB1, 3, 'FIN'),
    public._t_et(v_iB2, v_dB2, 4, 'TRD'), public._t_et(v_iB2, v_dB2, 5, 'REV'), public._t_et(v_iB2, v_dB2, 6, 'FIN'));
  v_etC := jsonb_build_array(
    public._t_et(v_iC, null, 1, 'PR JUR'), public._t_et(v_iC, v_dC, 2, 'TRD'), public._t_et(v_iC, v_dC, 3, 'REV'),
    public._t_et(v_iC, v_dC, 4, 'FIN'), public._t_et(v_iC, v_dC, 5, 'ASS'));
  v_etD := jsonb_build_array(
    public._t_et(v_iD, v_dD, 1, 'TRD'), public._t_et(v_iD, v_dD, 2, 'REV'), public._t_et(v_iD, v_dD, 3, 'FIN'));
  v_etE := jsonb_build_array(
    public._t_et(v_iE, v_dE, 1, 'TRD'), public._t_et(v_iE, v_dE, 2, 'REV'), public._t_et(v_iE, v_dE, 3, 'FIN'));

  -- 1. Permissão: financeiro, executor, desativado, visitante e chave de serviço não passam (42501) -----------------
  foreach v_perfil in array array['financeiro', 'executor', 'inativo'] loop
    perform public._t_como(v_perfil);
    perform public._t_erra(public._t_aprova(v_oA, v_opA, v_etA, v_prazo, '100'), '[42501]');
    perform public._t_erra(format('select public.desfazer_aprovacao(%L::uuid)', v_zero), '[42501]');
    perform public._t_erra(format('select public.confirmar_job_criado(%L::uuid)', v_zero), '[42501]');
    perform public._t_erra(format('select public.marcar_documento_final_recebido(%L::uuid)', v_zero), '[42501]');
    perform public._t_erra(format('select public.orcamento_copia(%L::uuid)', v_oA), '[42501]');
    reset role;
  end loop;
  perform public._t_anonimo();
  perform public._t_erra(public._t_aprova(v_oA, v_opA, v_etA, v_prazo, '100'), '[42501]');
  perform public._t_erra(format('select public.desfazer_aprovacao(%L::uuid)', v_zero), '[42501]');
  perform public._t_erra(format('select public.confirmar_job_criado(%L::uuid)', v_zero), '[42501]');
  perform public._t_erra(format('select public.marcar_documento_final_recebido(%L::uuid)', v_zero), '[42501]');
  reset role;
  set local role service_role;
  perform public._t_erra(public._t_aprova(v_oA, v_opA, v_etA, v_prazo, '100'), '[42501]');
  perform public._t_erra(format('select public.orcamento_copia(%L::uuid)', v_oA), '[42501]');
  reset role;
  foreach v_perfil in array array['coordenacao', 'comercial'] loop
    perform public._t_como(v_perfil);
    perform public._t_erra(format('select public.orcamento_copia(%L::uuid)', v_oA), '[42501]');
    perform public._t_erra(public._t_aprova(v_zero::uuid, v_zero::uuid, '[]', '{}', '0'), 'Orçamento não encontrado');
    perform public._t_erra(format('select public.desfazer_aprovacao(%L::uuid)', v_zero), 'Job não encontrado');
    perform public._t_erra(format('select public.confirmar_job_criado(%L::uuid)', v_zero), 'Job não encontrado');
    perform public._t_erra(format('select public.marcar_documento_final_recebido(%L::uuid)', v_zero), 'Job não encontrado');
    reset role;
  end loop;
  perform public._t_igual('perfis recusados não gastam número',
    (select ultimo from public.contadores where tipo = 'job')::text, v_ultimo::text);

  -- 2. Recusas de estado e de dados (nada gravado, número não gasto) --------------------------------------------------
  perform public._t_como('coordenacao');
  perform public._t_erra(public._t_aprova(v_oG, v_opG, jsonb_build_array(public._t_et(v_iG, null, 1, 'TRD')), v_prazo, '10'), 'está arquivado. Reabra');
  perform public._t_erra(public._t_aprova(v_oH, v_opH, jsonb_build_array(public._t_et(v_iH, null, 1, 'TRD')), v_prazo, '10'), 'Informe o consultor');
  perform public._t_erra(public._t_aprova(v_oD, v_opA, v_etD, v_prazo, '10'), 'Escolha a opção que o cliente aprovou');
  perform public._t_erra(public._t_aprova(v_oB, v_opB2, jsonb_build_array(public._t_et(v_iB3, v_dB3, 1, 'TRD')), v_prazo, '10'), 'fora da opção aprovada');
  -- T-196: não dá para aprovar só uma parte da opção; no formato antigo, a opção com parte ligada em outra é recusada.
  perform public._t_erra(public._t_aprova(v_oB, v_opB2, jsonb_build_array(public._t_et(v_iB1, v_dB1, 1, 'TRD')), v_prazo, '10'), 'Faltam as etapas do serviço 3.');
  for k in 1..4 loop
    perform public._t_erra(public._t_aprova(v_oI, v_opI[k], '[]', v_prazo, '10'), 'antes de as etapas e os idiomas ficarem na mesma opção');
  end loop;
  perform public._t_erra(public._t_aprova(v_oI, v_opI[5], '[]', v_prazo, '10'), 'Faltam as etapas do serviço 5.');
  perform public._t_erra(public._t_aprova(v_oD, v_opD, jsonb_build_array(public._t_et(v_iA, v_dA1, 1, 'TRD')), v_prazo, '10'), 'fora da opção aprovada');
  perform public._t_erra(public._t_aprova(v_oD, v_opD, jsonb_build_array(public._t_et(v_iD, v_dD, 1, 'TRD'), public._t_et(v_iD, v_dD, 3, 'REV')), v_prazo, '10'), 'A ordem das etapas');
  perform public._t_erra(public._t_aprova(v_oD, v_opD, jsonb_build_array(public._t_et(v_iD, v_dD, 1, 'TRD'), public._t_et(v_iD, v_dD, 1, 'REV')), v_prazo, '10'), 'A ordem das etapas');
  perform public._t_erra(public._t_aprova(v_oD, v_opD, jsonb_build_array(public._t_et(v_iD, v_dD, 1, 'PR SIM'), public._t_et(v_iD, v_dD, 2, 'TRD')), v_prazo, '10'), 'Destino da etapa não confere');
  perform public._t_erra(public._t_aprova(v_oD, v_opD, jsonb_build_array(public._t_et(v_iD, v_dA1, 1, 'TRD')), v_prazo, '10'), 'Destino da etapa não confere');
  perform public._t_erra(public._t_aprova(v_oD, v_opD, jsonb_build_array(public._t_et(v_iD, null, 1, 'TRD')), v_prazo, '10'), 'Destino da etapa não confere');
  perform public._t_erra(public._t_aprova(v_oD, v_opD, '[]', v_prazo, '10'), 'Faltam as etapas do serviço 1.');
  perform public._t_erra(public._t_aprova(v_oD, v_opD, jsonb_build_array(public._t_et(v_iD, v_dD, 1, 'XYZ')), v_prazo, '10'), 'Tipo de etapa não encontrado');
  perform public._t_erra(public._t_aprova(v_oD, v_opD, jsonb_build_array(public._t_et(v_iD, v_dD, 1, 'TRD', v_f1)), v_prazo, '10'), 'só pode vir da cotação');
  perform public._t_erra(public._t_aprova(v_oD, v_opD, jsonb_build_array(public._t_et(v_iD, v_dD, 1, 'TRD', v_f2)), v_prazo, '10'), 'só pode vir da cotação');
  perform public._t_erra(public._t_aprova(v_oD, v_opD, v_etD, '{"prazo": null}', '10'), 'Informe o prazo do job');
  perform public._t_erra(public._t_aprova(v_oD, v_opD, v_etD, '{"prazo": "2026-12-15", "prazo_hora": "10:00"}', '10'), 'horário do prazo');
  perform public._t_erra(public._t_aprova(v_oD, v_opD, v_etD, v_prazo, '-1'), 'Valor aprovado inválido');
  perform public._t_erra(public._t_aprova(v_oD, v_opD, v_etD, v_prazo, '10.555'), 'Valor aprovado inválido');
  perform public._t_erra(public._t_aprova(v_oD, v_opD, v_etD, v_prazo, 'null'), 'Valor aprovado inválido');
  perform public._t_erra(public._t_aprova(v_oD, v_opD, v_etD, v_prazo, '10', '2000-01-01T00:00:00Z'), '[PT409]');
  perform public._t_erra(public._t_aprova(v_oD, v_opD, '[{"item_id": "x", "cadeia": 1, "ordem": 1, "etapa_cod": "TRD"}]', v_prazo, '10'), 'Dados inválidos (aprovação)');
  perform public._t_erra(public._t_aprova(v_oD, v_opD, '[1]', v_prazo, '10'), 'Dados inválidos (aprovação)');
  perform public._t_erra(public._t_aprova(v_oD, v_opD, '{}', v_prazo, '10'), 'Dados inválidos (aprovação)');
  perform public._t_erra(public._t_aprova(v_oD, v_opD, v_etD, '[]', '10'), 'Dados inválidos (aprovação)');
  perform public._t_erra(public._t_aprova(v_oD, v_opD, v_etD, '{"prazo": "2026-02-30"}', '10'), 'Dados inválidos (aprovação)');
  perform public._t_erra(public._t_aprova(v_oD, v_opD, '[{"item_id": null, "cadeia": 1, "ordem": 1, "etapa_cod": "TRD"}]', v_prazo, '10'), 'Dados inválidos (aprovação)');
  reset role;
  perform public._t_igual('recusas não gastam número', (select ultimo from public.contadores where tipo = 'job')::text, v_ultimo::text);
  perform public._t_igual('recusas não criam job',
    (select count(*) from public.jobs where orcamento_id in (v_oA, v_oB, v_oD, v_oG, v_oH, v_oI))::text, '0');
  perform public._t_igual('recusas não liberam número',
    (select count(*) from public.numeros_livres where tipo = 'job' and usado_em is null)::text, '0');

  -- 3. Coordenação aprova A (caso 1) -----------------------------------------------------------------------------------
  perform public._t_como('coordenacao');
  v_r := public.aprovar_orcamento(v_oA, v_opA, v_etA, v_prazo, 250.00, v_antigo);
  reset role;
  v_jA := (v_r ->> 'job_id')::uuid;
  select * into v_job from public.jobs where id = v_jA;
  v_copia := v_job.orcamento_aprovado;
  perform public._t_igual('A: número = último + 1', v_job.numero::text, (v_ultimo + 1)::text);
  perform public._t_igual('A: número devolvido', v_r ->> 'numero', (v_ultimo + 1)::text);
  perform public._t_igual('A: contador', (select ultimo from public.contadores where tipo = 'job')::text, (v_ultimo + 1)::text);
  perform public._t_igual('A: um job', (select count(*) from public.jobs where orcamento_id = v_oA)::text, '1');
  perform public._t_igual('A: aprovado por', v_job.aprovado_por::text, v_coord::text);
  perform public._t_igual('A: opção', v_job.opcao_id::text, v_opA::text);
  perform public._t_igual('A: prazo', concat_ws('|', v_job.prazo_tipo, v_job.prazo, v_job.prazo_hora, v_job.prazo_cliente),
    'ideal|2026-12-15|2026-12-16');
  perform public._t_igual('A: etapas na ordem',
    (select string_agg(etapa_cod || ':' || coalesce(destino_id::text, '-'), ',' order by ordem) from public.job_etapas where job_id = v_jA),
    format('PR SIM:-,TRD:%s,REV:%s,FIN:%s,TRD:%s,REV:%s,FIN:%s', v_dA1, v_dA1, v_dA1, v_dA2, v_dA2, v_dA2));
  perform public._t_igual('A: origem gerada', (select count(*) from public.job_etapas where job_id = v_jA and origem = 'gerada')::text, '7');
  perform public._t_igual('A: uma parte por etapa',
    (select count(*) || '/' || count(distinct p.etapa_id) || '/' || max(p.numero)
     from public.job_etapa_partes p join public.job_etapas e on e.id = p.etapa_id where e.job_id = v_jA), '7/7/1');
  perform public._t_igual('A: TRD com o fornecedor e o prazo enviados',
    (select p.executor_id || '|' || p.prazo from public.job_etapa_partes p join public.job_etapas e on e.id = p.etapa_id
     where e.job_id = v_jA and e.ordem = 2), v_f1 || '|2026-12-10');
  perform public._t_igual('A: demais partes sem executor',
    (select count(*) from public.job_etapa_partes p join public.job_etapas e on e.id = p.etapa_id
     where e.job_id = v_jA and e.ordem <> 2 and (p.executor_id is not null or p.prazo is not null))::text, '0');
  perform public._t_igual('A: cópia versão', v_copia ->> 'versao', '1');
  perform public._t_igual('A: cópia valor', v_copia ->> 'valor', '250.00');
  perform public._t_igual('A: cópia moeda', v_copia ->> 'moeda', 'BRL');
  perform public._t_igual('A: cópia opção', (v_copia ->> 'opcao_id') || '|' || (v_copia ->> 'opcao_numero'), v_opA || '|1');
  perform public._t_igual('A: itens aprovados', (v_copia -> 'itens_aprovados')::text, jsonb_build_array(v_iA)::text);
  perform public._t_igual('A: cópia com os ids',
    concat_ws('|', v_copia -> 'orcamento' ->> 'id', v_copia -> 'opcoes' -> 0 ->> 'id', v_copia -> 'opcoes' -> 0 -> 'itens' -> 0 ->> 'id',
              v_copia -> 'opcoes' -> 0 -> 'itens' -> 0 -> 'destinos' -> 0 ->> 'id', v_copia -> 'opcoes' -> 0 -> 'itens' -> 0 -> 'destinos' -> 1 ->> 'id',
              v_copia -> 'opcoes' -> 0 -> 'itens' -> 0 -> 'arquivos' -> 0 ->> 'id'),
    concat_ws('|', v_oA, v_opA, v_iA, v_dA1, v_dA2, v_aA));
  perform public._t_igual('A: cópia da cotação', v_copia -> 'opcoes' -> 0 -> 'itens' -> 0 -> 'destinos' -> 0 ->> 'fornecedor_id', v_f1::text);
  perform public._t_igual('A: cliente sem documento fiscal',
    (select string_agg(k, ',' order by k) from jsonb_object_keys(v_copia -> 'cliente') k), 'id,moeda,nome,tipo,valor_minimo');
  perform public._t_igual('A: mínimo congelado', (select valor_minimo::text from public.orcamentos where id = v_oA), '150.00');
  perform public._t_igual('A: mínimo na cópia', v_copia -> 'orcamento' ->> 'valor_minimo', '150.00');
  perform public._t_igual('A: mínimo de antes', v_copia ->> 'valor_minimo_antes', null);
  perform public._t_igual('A: orçamento tem job', public.orcamento_tem_job(v_oA)::text, 'true');
  perform public._t_igual('A: versão do orçamento mudou',
    (select (atualizado_em > v_antigo)::text from public.orcamentos where id = v_oA), 'true');
  perform public._t_igual('A: versão devolvida', v_r ->> 'orcamento_atualizado_em',
    (select to_jsonb(atualizado_em) #>> '{}' from public.orcamentos where id = v_oA));
  perform public._t_igual('A: enviado e arquivado intocados',
    (select concat_ws('|', enviado_em, arquivado_em) from public.orcamentos where id = v_oA), '');
  if not exists (select 1 from public.auditoria where tabela = 'jobs' and registro_id = v_jA::text and acao = 'insert'
                 and contexto = format('aprovação: orçamento T63-A-%s → job %s', v_oA, v_ultimo + 1)) then
    raise exception 'FALHOU: auditoria do job sem o contexto da aprovação';
  end if;
  -- aprovar de novo
  perform public._t_como('comercial');
  perform public._t_erra(public._t_aprova(v_oA, v_opA, v_etA, v_prazo, '250'), 'Este orçamento já foi aprovado.');
  reset role;

  -- 4. Comercial aprova B (opção 2 com o serviço e o "+ idioma"), C, D (zero), E (prévia), F (interpretação) ------
  perform public._t_como('comercial');
  v_jB := (public.aprovar_orcamento(v_oB, v_opB2, v_etB, '{"prazo": "2026-12-12"}', 180.5) ->> 'job_id')::uuid;
  v_jC := (public.aprovar_orcamento(v_oC, v_opC, v_etC, '{"prazo": "2026-12-18", "prazo_hora": "18:00"}', 123.45) ->> 'job_id')::uuid;
  v_jD := (public.aprovar_orcamento(v_oD, v_opD, v_etD, v_prazo, 0) ->> 'job_id')::uuid;
  v_jE := (public.aprovar_orcamento(v_oE, v_opE, v_etE, '{"prazo": "2026-12-20"}', 99.9) ->> 'job_id')::uuid;
  v_jF := (public.aprovar_orcamento(v_oF, v_opF, '[]', '{}', 600) ->> 'job_id')::uuid;
  reset role;
  perform public._t_igual('B: aprovado pelo comercial, opção 2',
    (select aprovado_por || '|' || opcao_id from public.jobs where id = v_jB), v_com || '|' || v_opB2);
  perform public._t_igual('B: etapas dos dois serviços da opção',
    (select string_agg(item_id || ':' || etapa_cod, ',' order by ordem) from public.job_etapas where job_id = v_jB),
    format('%s:TRD,%s:REV,%s:FIN,%s:TRD,%s:REV,%s:FIN', v_iB1, v_iB1, v_iB1, v_iB2, v_iB2, v_iB2));
  perform public._t_igual('B: itens aprovados (todos os da opção)',
    (select orcamento_aprovado -> 'itens_aprovados' from public.jobs where id = v_jB)::text, jsonb_build_array(v_iB1, v_iB2)::text);
  perform public._t_igual('B: as outras opções continuam', (select count(*) from public.orcamento_opcoes where orcamento_id = v_oB)::text, '3');
  perform public._t_igual('B: cópia com as 3 opções', (select jsonb_array_length(orcamento_aprovado -> 'opcoes') from public.jobs where id = v_jB)::text, '3');
  perform public._t_igual('C: BRL na cópia', (select orcamento_aprovado ->> 'moeda' || '|' || (orcamento_aprovado ->> 'valor') from public.jobs where id = v_jC), 'BRL|123.45');
  perform public._t_igual('C: fatal com hora', (select prazo_tipo || '|' || prazo_hora from public.jobs where id = v_jC), 'fatal|18:00:00');
  perform public._t_igual('C: mínimo do cliente (menor)', (select valor_minimo::text from public.orcamentos where id = v_oC), '80.00');
  perform public._t_igual('D: valor zero', (select orcamento_aprovado ->> 'valor' from public.jobs where id = v_jD), '0.00');
  perform public._t_igual('E: prévia congela o mínimo do cliente', (select valor_minimo::text from public.orcamentos where id = v_oE), '150.00');
  perform public._t_igual('F: só interpretação, sem etapas e sem prazo',
    (select count(*) from public.job_etapas where job_id = v_jF) || '|' || (select coalesce(prazo::text, '-') || coalesce(prazo_tipo::text, '-') from public.jobs where id = v_jF), '0|--');
  perform public._t_igual('números seguidos',
    (select string_agg(numero::text, ',' order by numero) from public.jobs where id in (v_jA, v_jB, v_jC, v_jD, v_jE, v_jF)),
    concat_ws(',', v_ultimo + 1, v_ultimo + 2, v_ultimo + 3, v_ultimo + 4, v_ultimo + 5, v_ultimo + 6));

  -- 5. Aviso ao financeiro na aprovação (T-194): existe antes de qualquer resposta da janela "Job criado" -----------
  perform public._t_igual('aprovação: um aviso por pessoa do financeiro, em cada job',
    (select string_agg(x.n || '/' || x.p, ',' order by x.job_id)
     from (select job_id, count(*) as n, count(distinct pessoa_id) as p from public.avisos
           where job_id in (v_jA, v_jB, v_jC, v_jD, v_jE, v_jF) and tipo = 'aprovado' group by job_id) x),
    (select string_agg(v_qtd_fin || '/' || v_qtd_fin, ',') from generate_series(1, 6)));
  perform public._t_igual('aprovação: o rls:financeiro recebeu',
    (select count(*) from public.avisos where job_id = v_jB and pessoa_id = v_fin)::text, '1');
  perform public._t_igual('aprovação: valor, moeda, opção e texto',
    (select string_agg(distinct concat_ws('|', valor, moeda, dados::text, coalesce(texto, '-')), ';') from public.avisos where job_id = v_jB),
    '180.50|BRL|{"opcao": 2}|-');
  perform public._t_igual('aprovação: aviso sem opção',
    (select string_agg(distinct concat_ws('|', valor, moeda, dados::text), ';') from public.avisos where job_id = v_jC), '123.45|BRL|{}');
  perform public._t_igual('aprovação: valor zero também avisa',
    (select string_agg(distinct concat_ws('|', valor, moeda), ';') from public.avisos where job_id = v_jD), '0.00|BRL');
  perform public._t_igual('aprovação: quem aprovou não recebe',
    (select count(*) from public.avisos where job_id = v_jB and pessoa_id = v_com)::text, '0');
  perform public._t_igual('aprovação: marcas da janela seguem falsas',
    (select arquivos_renomeados || '|' || pasta_transferida from public.jobs where id = v_jB), 'false|false');

  -- Janela "Job criado" (R12, R13): grava marcas e observações; o aviso já existe e não se repete
  perform public._t_como('comercial');
  v_r := public.confirmar_job_criado(v_jB, '  Observação para a execução  ', 'Observação para o financeiro');
  reset role;
  perform public._t_igual('janela: nenhum aviso novo', v_r ->> 'avisos_criados', '0');
  perform public._t_igual('janela: marcas', (select arquivos_renomeados || '|' || pasta_transferida from public.jobs where id = v_jB), 'true|true');
  perform public._t_igual('janela: observações',
    (select obs || '|' || obs_faturamento from public.orcamentos where id = v_oB), 'Observação para a execução|Observação para o financeiro');
  perform public._t_como('coordenacao');
  perform public._t_igual('janela: repetir não duplica', public.confirmar_job_criado(v_jB) ->> 'avisos_criados', '0');
  reset role;
  perform public._t_igual('janela: total de avisos', (select count(*) from public.avisos where job_id = v_jB)::text, v_qtd_fin::text);
  -- Observação em branco (omitida, vazia ou só espaços) mantém o texto; preenchida substitui só a dela.
  perform public._t_igual('janela: chamada só com o job mantém as observações',
    (select obs || '|' || obs_faturamento from public.orcamentos where id = v_oB), 'Observação para a execução|Observação para o financeiro');
  perform public._t_como('coordenacao');
  perform public.confirmar_job_criado(v_jB, '', '   ');
  reset role;
  perform public._t_igual('janela: observações em branco mantêm o texto',
    (select obs || '|' || obs_faturamento from public.orcamentos where id = v_oB), 'Observação para a execução|Observação para o financeiro');
  perform public._t_como('coordenacao');
  perform public.confirmar_job_criado(v_jB, null, '  Nova para o financeiro ');
  reset role;
  perform public._t_igual('janela: preenchida substitui só a dela',
    (select obs || '|' || obs_faturamento from public.orcamentos where id = v_oB), 'Observação para a execução|Nova para o financeiro');
  perform public._t_como('comercial');
  perform public._t_erra(format('select public.confirmar_job_criado(%L::uuid)', v_jB), 'Depois de fechada a janela');
  perform public._t_erra(format('select public.confirmar_job_criado(%L::uuid)', v_jB), '[42501]');
  perform public._t_igual('janela C', public.confirmar_job_criado(v_jC) ->> 'avisos_criados', '0');
  reset role;
  perform public._t_como('coordenacao');
  perform public._t_igual('janela A (coordenação)', public.confirmar_job_criado(v_jA) ->> 'avisos_criados', '0');
  reset role;
  perform public._t_igual('aviso do A (coordenação aprovou e fechou)',
    (select count(*) from public.avisos where job_id = v_jA and valor = 250)::text, v_qtd_fin::text);

  -- 6. Documento final recebido (R18) -----------------------------------------------------------------------------------
  perform public._t_como('comercial');
  v_em := public.marcar_documento_final_recebido(v_jE);
  perform public._t_erra(format('select public.marcar_documento_final_recebido(%L::uuid)', v_jE), 'O documento final já foi registrado');
  perform public._t_erra(format('select public.marcar_documento_final_recebido(%L::uuid)', v_jA), 'não é de orçamento prévio');
  reset role;
  perform public._t_igual('documento final gravado', (select (documento_final_recebido_em = v_em)::text from public.jobs where id = v_jE), 'true');
  perform public._t_igual('prévia continua marcada', (select previa::text from public.orcamentos where id = v_oE), 'true');

  -- 7. Desfazer (R14 a R16) ---------------------------------------------------------------------------------------------
  -- comercial que não aprovou (A foi da coordenação)
  perform public._t_como('comercial');
  perform public._t_erra(format('select public.desfazer_aprovacao(%L::uuid)', v_jA), 'Só a coordenação pode desfazer');
  -- comercial que aprovou, janela aberta: D (versão velha recusada antes)
  perform public._t_erra(format('select public.desfazer_aprovacao(%L::uuid, %L::timestamptz)', v_jD, '2000-01-01T00:00:00Z'), '[PT409]');
  select numero into v_nD from public.jobs where id = v_jD;
  v_r := public.desfazer_aprovacao(v_jD);
  reset role;
  perform public._t_igual('D: número devolvido', v_r ->> 'numero_liberado', v_nD::text);
  select * into v_job from public.jobs where id = v_jD;
  perform public._t_igual('D: job desfeito sem número',
    concat_ws('|', v_job.numero, (v_job.aprovacao_desfeita_em is not null)::text, v_job.aprovacao_desfeita_por), 'true|' || v_com);
  perform public._t_igual('D: etapas desfeitas',
    (select count(*) filter (where desfeita_em is not null and desfeita_por = v_com) || '/' || count(*) from public.job_etapas where job_id = v_jD), '3/3');
  perform public._t_igual('D: número na fila',
    (select count(*) from public.numeros_livres where tipo = 'job' and numero = v_nD and usado_em is null and motivo = 'aprovação desfeita')::text, '1');
  perform public._t_igual('D: mínimo de volta', (select coalesce(valor_minimo::text, 'nulo') from public.orcamentos where id = v_oD), 'nulo');
  perform public._t_igual('D: orçamento sem job', public.orcamento_tem_job(v_oD)::text, 'false');
  perform public._t_igual('D: nada apagado', (select count(*) from public.job_etapa_partes p join public.job_etapas e on e.id = p.etapa_id where e.job_id = v_jD)::text, '3');
  if not exists (select 1 from public.auditoria where tabela = 'jobs' and registro_id = v_jD::text and acao = 'update'
                 and contexto = format('aprovação desfeita: job %s', v_nD)) then
    raise exception 'FALHOU: auditoria da aprovação desfeita sem o contexto';
  end if;
  perform public._t_como('comercial');
  update public.orcamentos set obs = 'T63 editável de novo' where id = v_oD;
  get diagnostics v_linhas = row_count;
  perform public._t_igual('D: o comercial volta a editar', v_linhas::text, '1');
  perform public._t_erra(format('select public.desfazer_aprovacao(%L::uuid)', v_jD), 'já foi desfeita');
  perform public._t_erra(format('select public.confirmar_job_criado(%L::uuid)', v_jD), 'aprovação deste job foi desfeita');
  -- 8. Aprovar de novo: outro job com o número liberado (o menor livre)
  v_jD2 := (public.aprovar_orcamento(v_oD, v_opD, v_etD, v_prazo, 0) ->> 'job_id')::uuid;
  reset role;
  perform public._t_igual('D: outro job', (v_jD2 <> v_jD)::text, 'true');
  perform public._t_igual('D: com o número liberado', (select numero from public.jobs where id = v_jD2)::text, v_nD::text);
  perform public._t_igual('D: o desfeito continua desfeito',
    (select count(*) from public.job_etapas where job_id = v_jD and desfeita_em is not null)::text, '3');
  perform public._t_igual('D: mínimo congelado de novo', (select valor_minimo::text from public.orcamentos where id = v_oD), '150.00');

  -- coordenação depois da janela fechada: B (comercial aprovou e fechou)
  perform public._t_como('comercial');
  perform public._t_erra(format('select public.desfazer_aprovacao(%L::uuid)', v_jB), 'Só a coordenação pode desfazer');
  reset role;
  perform public._t_como('coordenacao');
  perform public.desfazer_aprovacao(v_jB);
  reset role;
  perform public._t_igual('B: desfeito pela coordenação', (select (numero is null and aprovacao_desfeita_por = v_coord)::text from public.jobs where id = v_jB), 'true');
  perform public._t_igual('B: avisos ficam', (select count(*) from public.avisos where job_id = v_jB)::text, v_qtd_fin::text);
  perform public._t_igual('D: o aviso do job desfeito na janela continua',
    (select count(*) from public.avisos where job_id = v_jD and tipo = 'aprovado')::text, v_qtd_fin::text);

  -- recusas: cancelado, liberado, parte concluída; parte só iniciada não impede
  update public.jobs set cancelado_em = now() where id = v_jC;
  update public.jobs set liberado_em = now() where id = v_jE;
  update public.job_etapa_partes p set concluida_em = now()
  from public.job_etapas e where e.id = p.etapa_id and e.job_id = v_jA and e.ordem = 2;
  perform public._t_como('coordenacao');
  perform public._t_erra(format('select public.desfazer_aprovacao(%L::uuid)', v_jC), 'Este job foi cancelado');
  perform public._t_erra(format('select public.confirmar_job_criado(%L::uuid)', v_jC), 'Este job foi cancelado');
  perform public._t_erra(format('select public.desfazer_aprovacao(%L::uuid)', v_jE), 'Este job já foi liberado');
  perform public._t_erra(format('select public.marcar_documento_final_recebido(%L::uuid)', v_jE), 'Este job já foi liberado');
  perform public._t_erra(format('select public.desfazer_aprovacao(%L::uuid)', v_jA), 'etapa concluída');
  reset role;
  update public.job_etapa_partes p set concluida_em = null, iniciada_em = now()
  from public.job_etapas e where e.id = p.etapa_id and e.job_id = v_jA and e.ordem = 2;
  perform public._t_como('coordenacao');
  perform public.desfazer_aprovacao(v_jA);
  reset role;
  perform public._t_igual('A: desfeito com parte iniciada', (select (aprovacao_desfeita_em is not null)::text from public.jobs where id = v_jA), 'true');
  perform public._t_igual('A: mínimo de volta', (select coalesce(valor_minimo::text, 'nulo') from public.orcamentos where id = v_oA), 'nulo');

  -- 9. Regra R17: job desfeito que mantém o número é recusado (nem o dono do banco grava)
  perform public._t_erra(format('update public.jobs set aprovacao_desfeita_em = now() where id = %L', v_jF), 'jobs_desfeito_sem_numero');

  -- 10. Ninguém grava direto em jobs, etapas e partes (continua 42501) -------------------------------------------------
  foreach v_perfil in array array['coordenacao', 'comercial'] loop
    perform public._t_como(v_perfil);
    foreach v_tab in array array['jobs', 'job_etapas', 'job_etapa_partes'] loop
      perform public._t_erra(format('update public.%I set criado_em = criado_em where false', v_tab), '[42501]');
      perform public._t_erra(format('insert into public.%I default values', v_tab), '[42501]');
    end loop;
    perform public._t_erra('update public.orcamentos set valor_minimo = 1 where false', '[42501]');
    reset role;
  end loop;

  set constraints all immediate;
end
$teste$;

select 'tudo certo' as resultado;

rollback;
