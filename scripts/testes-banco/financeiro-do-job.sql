-- Teste de comportamento do banco do "Financeiro do job" (T-88, parte B) contra o banco descartável do CI (npm run teste:banco). Tudo roda numa transação
-- que termina em ROLLBACK: nada fica gravado.
--
--   npx supabase db query -f scripts/testes-banco/financeiro-do-job.sql
--
-- Usa as pessoas de teste `rls:*` (npm run rls:preparar). Confere: privilégios; o modo de cobrança com a marca
-- jobs.faturamento_mensal (cliente mensal não aceita parcelas nem nota por parcela); a versão da cobrança e a recusa
-- de quem salva com uma versão velha (duas pessoas ao mesmo tempo); salvar_financeiro_job (quem pode, cada recusa,
-- gravação, o padrão da empresa e jobs.imposto_pct intocados (T-168: o job não tem imposto próprio), só obs_faturamento
-- no orçamento, comprovante só antecipado, troca de modo com nota ou parcelas, versão do job) e a auditoria. Se algo estiver errado, o script para com "FALHOU: ..."; se tudo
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
-- Parcelas que valem para o job, como texto "numero:dias:valor|..." ("-" = nenhuma).
create function public._t_efetivas(p_job uuid) returns text
language sql security definer set search_path = public as $$
  select coalesce(string_agg(e.numero || ':' || e.dias || ':' || e.valor, '|' order by e.numero), '-')
  from public.job_parcelas_efetivas(p_job) e
$$;
-- Linhas de job_parcelas do job: vigentes/total.
create function public._t_gravadas(p_job uuid) returns text
language sql security definer set search_path = public as $$
  select count(*) filter (where substituida_em is null)::text || '/' || count(*)::text
  from public.job_parcelas where job_id = p_job
$$;
-- A versão da cobrança que a tela leria ao abrir, e salvar_cobranca_job chamado com a versão atual.
create function public._t_ver(p_job uuid) returns text
language sql security definer set search_path = public as $$ select public.job_cobranca_versao(p_job) $$;
create function public._t_salva(p_job uuid, p_base public.base_vencimento, p_parcelas jsonb) returns jsonb
language plpgsql as $$
begin
  return public.salvar_cobranca_job(p_job, p_base, p_parcelas, public._t_ver(p_job));
end $$;
grant execute on function public._t_uid(text), public._t_como(text), public._t_erra(text, text),
  public._t_igual(text, text, text), public._t_ver(uuid), public._t_salva(uuid, public.base_vencimento, jsonb) to public;

-- Job num orçamento novo, em reais, com a cópia congelada que a cobrança e a emissão leem. Sem etapas.
create function public._t_job(
  p_numero integer, p_cli uuid, p_consultor uuid, p_condicao text default 'd306090', p_valor text default '1000.00',
  p_tipo text default 'pj', p_liberado boolean default true
) returns uuid language plpgsql as $$
declare
  v_orc uuid := gen_random_uuid(); v_op uuid := gen_random_uuid(); v_job uuid := gen_random_uuid();
begin
  insert into public.orcamentos (id, numero_legado, cliente_id, moeda, consultor_id)
    values (v_orc, 'T88B-' || v_orc, p_cli, 'BRL', p_consultor);
  insert into public.orcamento_opcoes (id, orcamento_id, moeda, numero) values (v_op, v_orc, 'BRL', 1);
  insert into public.jobs (id, orcamento_id, opcao_id, numero, orcamento_aprovado, liberado_em, liberado_por) values (
    v_job, v_orc, v_op, p_numero,
    jsonb_build_object('moeda', 'BRL', 'valor', p_valor,
      'orcamento', jsonb_build_object('condicao_pagamento', p_condicao, 'documento_fiscal', 'nf'),
      'cliente', jsonb_build_object('tipo', p_tipo)),
    case when p_liberado then now() end, case when p_liberado then p_consultor end
  );
  return v_job;
end $$;

do $teste$
declare
  v_coord uuid;  v_com uuid;  v_fin uuid;  v_exec uuid;
  v_cli uuid := gen_random_uuid();
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  v_n integer := 998870;
  v_a uuid;  v_b uuid;  v_c uuid;  v_d uuid;  v_e uuid;  v_x uuid;
  v_r jsonb;
  v_f text;
  v_txt text;
  v_ver text;
  v_ver2 text;
  v_padrao text;
  v_orc_antes jsonb;
  v_auditorias integer;
  v_caso text[];
  v_i integer := 0;
begin
  select id into v_coord from public.pessoas where id_legado = 'rls:coordenacao';
  select id into v_com from public.pessoas where id_legado = 'rls:comercial';
  select id into v_fin from public.pessoas where id_legado = 'rls:financeiro';
  select id into v_exec from public.pessoas where id_legado = 'rls:executor';
  if v_coord is null or v_com is null or v_fin is null or v_exec is null then
    raise exception 'FALHOU: pessoas de teste rls:* ausentes (npm run rls:preparar)';
  end if;
  insert into public.clientes (id, nome, tipo) values (v_cli, 'T88B Cliente', 'pj');

  -- 0. Privilégios --------------------------------------------------------------------------------------------------------
  foreach v_f in array array[
      'public.salvar_financeiro_job(uuid, date, text, boolean, text, text, timestamptz)',
      'public.salvar_cobranca_job(uuid, public.base_vencimento, jsonb, text)'] loop
    perform public._t_igual('authenticated executa ' || v_f, has_function_privilege('authenticated', v_f, 'execute')::text, 'true');
    perform public._t_igual('anon não executa ' || v_f, has_function_privilege('anon', v_f, 'execute')::text, 'false');
    perform public._t_igual('service_role não executa ' || v_f, has_function_privilege('service_role', v_f, 'execute')::text, 'false');
  end loop;
  foreach v_f in array array['public.job_modo_cobranca(public.modo_cobranca, boolean)', 'public.job_cobranca(uuid)',
      'public.job_cobranca_versao(uuid)'] loop
    perform public._t_igual('interna sem grant ' || v_f, (has_function_privilege('authenticated', v_f, 'execute')
      or has_function_privilege('anon', v_f, 'execute') or has_function_privilege('service_role', v_f, 'execute'))::text, 'false');
  end loop;
  perform public._t_igual('a assinatura antiga de salvar_financeiro_job saiu (T-168)', case when to_regprocedure(
    'public.salvar_financeiro_job(uuid, numeric, date, text, boolean, text, text, timestamptz)') is null then 'sim' else 'nao' end, 'sim');
  perform public._t_igual('a assinatura antiga de salvar_cobranca_job saiu',
    (to_regprocedure('public.salvar_cobranca_job(uuid, public.base_vencimento, jsonb)') is null)::text, 'true');
  perform public._t_igual('authenticated não grava jobs.faturamento_mensal',
    has_column_privilege('authenticated', 'public.jobs', 'faturamento_mensal', 'update')::text, 'false');
  perform public._t_igual('authenticated não grava jobs.comprovante_path',
    has_column_privilege('authenticated', 'public.jobs', 'comprovante_path', 'update')::text, 'false');

  -- 1. O modo de cobrança com a marca do job (P-30) -----------------------------------------------------------------------
  for v_caso in select regexp_split_to_array(x, '/') from unnest(array[
      'd30/nula/nota', 'd30/true/mensal', 'd30/false/nota',
      'mensal/nula/mensal', 'mensal/true/mensal', 'mensal/false/nota',
      'avista/nula/antecipado', 'avista/true/antecipado', 'avista/false/antecipado',
      'sem_condicao/nula/nota', 'sem_condicao/true/mensal', 'sem_condicao/false/nota']) as x loop
    v_i := v_i + 1;
    v_x := public._t_job(v_n + 100 + v_i, v_cli, v_com, v_caso[1]);
    if v_caso[2] <> 'nula' then
      update public.jobs set faturamento_mensal = v_caso[2]::boolean where id = v_x;
    end if;
    perform public._t_igual('modo de ' || array_to_string(v_caso, ' '),
      (select cc_modo::text from public.job_cobranca(v_x)), v_caso[3]);
  end loop;

  -- Parcelas e a marca: cliente mensal (pela marca) não aceita parcelas nem nota por parcela.
  v_a := public._t_job(v_n + 2, v_cli, v_com, 'd3060', '3000.00');
  perform public._t_igual('30/60 sem marca: duas parcelas', public._t_efetivas(v_a), '1:30:1500.00|2:60:1500.00');
  update public.jobs set faturamento_mensal = true where id = v_a;
  perform public._t_igual('30/60 marcado como mensal: uma parcela só', public._t_efetivas(v_a), '1:30:3000.00');
  perform public._t_como('financeiro');
  perform public._t_erra(format('select public._t_salva(%L, null, %L)', v_a,
    '[{"dias": 30, "valor": "1000.00"}, {"dias": 60, "valor": "2000.00"}]'), 'Parcelas só valem para nota por job.');
  perform public._t_erra(format('select public.registrar_emissao(array[%L]::uuid[], ''nf'', ''M-1'', current_date, null, null, null, 1::smallint)', v_a),
    'Este job não tem parcelas.');
  reset role;
  update public.jobs set faturamento_mensal = false where id = v_a;
  perform public._t_igual('30/60 marcado como individual: continua com as duas', public._t_efetivas(v_a), '1:30:1500.00|2:60:1500.00');
  -- Cliente mensal no cadastro, marcado como nota individual: aceita parcelas.
  v_b := public._t_job(v_n + 3, v_cli, v_com, 'mensal', '3000.00');
  perform public._t_igual('mensal sem marca: uma parcela', public._t_efetivas(v_b), '1:0:3000.00');
  update public.jobs set faturamento_mensal = false where id = v_b;
  perform public._t_como('comercial');
  perform public._t_salva(v_b, null, '[{"dias": 30, "valor": "1000.00"}, {"dias": 60, "valor": "2000.00"}]');
  reset role;
  perform public._t_igual('mensal marcado como individual aceita parcelas', public._t_efetivas(v_b), '1:30:1000.00|2:60:2000.00');

  -- 2. A versão da cobrança e as duas pessoas ao mesmo tempo -------------------------------------------------------------
  v_c := public._t_job(v_n + 4, v_cli, v_com, 'd3060', '3000.00');
  perform public._t_igual('versão sem base e sem parcelas gravadas', public._t_ver(v_c), '|');
  perform public._t_igual('versão de job inexistente', coalesce(public._t_ver(gen_random_uuid()), 'nula'), 'nula');
  perform public._t_como('comercial');
  perform public._t_erra(format('select public.salvar_cobranca_job(%L, null, null, null)', v_c),
    'Informe a versão da cobrança que a tela mostrava.');
  reset role;
  v_ver := public._t_ver(v_c);    -- as duas janelas abriram com esta versão
  -- O comercial ajusta as parcelas.
  perform public._t_como('comercial');
  v_r := public.salvar_cobranca_job(v_c, null, '[{"dias": 30, "valor": "1000.00"}, {"dias": 60, "valor": "2000.00"}]', v_ver);
  reset role;
  perform public._t_igual('versão com as parcelas gravadas',
    public._t_ver(v_c), '|' || (select string_agg(id::text, ',' order by numero) from public.job_parcelas
      where job_id = v_c and substituida_em is null));
  perform public._t_igual('a resposta traz a versão nova', v_r ->> 'versao', public._t_ver(v_c));
  -- O financeiro, com a janela aberta antes, muda só a base: a chamada dele é recusada e nada é desfeito.
  perform public._t_como('financeiro');
  perform public._t_erra(format('select public.salvar_cobranca_job(%L, ''nota'', ''[]'', %L)', v_c, v_ver),
    'A cobrança deste job foi alterada por outra pessoa. Feche e abra de novo. [PT409]');
  reset role;
  perform public._t_igual('o ajuste do comercial continua valendo', public._t_efetivas(v_c), '1:30:1000.00|2:60:2000.00');
  perform public._t_igual('nada substituído pela recusa', public._t_gravadas(v_c), '2/2');
  perform public._t_igual('a base não mudou', (select coalesce(vencimento_base::text, 'nula') from public.jobs where id = v_c), 'nula');
  -- Com a versão atual, o financeiro grava; gravar o mesmo não muda a versão.
  v_ver := public._t_ver(v_c);
  perform public._t_como('financeiro');
  v_r := public.salvar_cobranca_job(v_c, 'nota', '[{"dias": 30, "valor": "1000.00"}, {"dias": 60, "valor": "2000.00"}]', v_ver);
  reset role;
  perform public._t_igual('base gravada, parcelas mantidas', (v_r ->> 'parcelas_trocadas') || ' ' || public._t_efetivas(v_c),
    'false 1:30:1000.00|2:60:2000.00');
  v_ver2 := public._t_ver(v_c);
  perform public._t_igual('a base muda a versão', (v_ver2 is distinct from v_ver)::text, 'true');
  -- Só a base também invalida a janela velha (quem abriu antes da mudança da base).
  perform public._t_como('comercial');
  perform public._t_erra(format('select public.salvar_cobranca_job(%L, null, null, %L)', v_c, v_ver), '[PT409]');
  v_r := public.salvar_cobranca_job(v_c, 'nota', '[{"dias": 30, "valor": "1000.00"}, {"dias": 60, "valor": "2000.00"}]', v_ver2);
  reset role;
  perform public._t_igual('repetir com a versão atual não troca nada', (v_r ->> 'parcelas_trocadas') || ' ' || public._t_ver(v_c),
    'false ' || v_ver2);
  -- Voltar ao padrão também troca a versão.
  perform public._t_como('coordenacao');
  v_r := public.salvar_cobranca_job(v_c, null, '[]', v_ver2);
  reset role;
  perform public._t_igual('padrão da condição: versão sem parcelas', public._t_ver(v_c), '|');
  -- Nota em vigor recusa antes da versão (a frase mais útil).
  v_d := public._t_job(v_n + 5, v_cli, v_com, 'd30', '500.00');
  perform public._t_como('financeiro');
  perform public.registrar_emissao(array[v_d], 'nf', 'FJ-1', v_hoje);
  perform public._t_erra(format('select public.salvar_cobranca_job(%L, null, null, ''velha'')', v_d), 'Este job já tem nota emitida');
  reset role;

  -- 3. Quem salva o financeiro do job ----------------------------------------------------------------------------------
  v_a := public._t_job(v_n + 11, v_cli, v_com, 'd30', '1000.00');
  foreach v_txt in array array['executor', 'inativo'] loop
    perform public._t_como(v_txt);
    perform public._t_erra(format('select public.salvar_financeiro_job(%L, null, null, null, null, null)', v_a), '[42501]');
    reset role;
  end loop;
  perform public._t_como('comercial');
  perform public._t_erra(format('select public.salvar_financeiro_job(%L, null, null, null, null, null)', gen_random_uuid()),
    'Job não encontrado.');
  perform public._t_erra('select public.salvar_financeiro_job(null, null, null, null, null, null)', 'Job não encontrado.');
  reset role;
  v_x := public._t_job(v_n + 12, v_cli, v_com);
  update public.jobs set cancelado_em = now() where id = v_x;
  v_b := public._t_job(v_n + 13, v_cli, v_com);
  update public.jobs set aprovacao_desfeita_em = now(), numero = null where id = v_b;
  perform public._t_como('coordenacao');
  perform public._t_erra(format('select public.salvar_financeiro_job(%L, null, null, null, null, null)', v_x), 'Este job foi cancelado.');
  perform public._t_erra(format('select public.salvar_financeiro_job(%L, null, null, null, null, null)', v_b), 'Este job não está mais ativo.');
  reset role;

  -- 4. Sem imposto no job (T-168): a função não tem o parâmetro e não toca em jobs.imposto_pct ---------------------------
  perform public._t_igual('salvar_financeiro_job sem p_imposto_pct', (select case when count(*) = 0 then 'sim' else 'nao' end
    from pg_proc p cross join unnest(p.proargnames) n
    where p.oid = 'public.salvar_financeiro_job(uuid, date, text, boolean, text, text, timestamptz)'::regprocedure
      and n = 'p_imposto_pct'), 'sim');
  -- Um percentual antigo gravado no job (só dado de teste) fica como está: a função nem lê nem grava.
  update public.jobs set imposto_pct = 6 where id = v_a;

  -- 5. Gravar, repetir, esvaziar ------------------------------------------------------------------------------------------
  select imposto_padrao_pct::text into v_padrao from public.configuracao_empresa limit 1;
  select to_jsonb(o) - 'obs_faturamento' - 'atualizado_em' into v_orc_antes
    from public.orcamentos o join public.jobs j on j.orcamento_id = o.id where j.id = v_a;
  perform public._t_como('comercial');
  v_r := public.salvar_financeiro_job(v_a, date '2027-01-15', '  PC-77  ', null, '  Enviar com o pedido de compra  ', null);
  reset role;
  perform public._t_igual('resposta', concat_ws('|', v_r ->> 'previsao_recebimento', v_r ->> 'pedido_compra',
    coalesce(v_r ->> 'faturamento_mensal', 'nulo'), v_r ->> 'obs_faturamento', coalesce(v_r ->> 'comprovante_path', 'nulo')),
    '2027-01-15|PC-77|nulo|Enviar com o pedido de compra|nulo');
  perform public._t_igual('a resposta não traz imposto', case when v_r ? 'imposto_pct' then 'sim' else 'nao' end, 'nao');
  perform public._t_igual('gravado no job', (select concat_ws('|', previsao_recebimento, pedido_compra)
    from public.jobs where id = v_a), '2027-01-15|PC-77');
  perform public._t_igual('jobs.imposto_pct intocado', (select coalesce(to_char(imposto_pct, 'FM990.00'), 'nulo')
    from public.jobs where id = v_a), '6.00');
  perform public._t_igual('observação no orçamento', (select o.obs_faturamento from public.orcamentos o
    join public.jobs j on j.orcamento_id = o.id where j.id = v_a), 'Enviar com o pedido de compra');
  perform public._t_igual('o resto do orçamento não muda', (select case when (to_jsonb(o) - 'obs_faturamento' - 'atualizado_em')
    = v_orc_antes then 'sim' else 'nao' end
    from public.orcamentos o join public.jobs j on j.orcamento_id = o.id where j.id = v_a), 'sim');
  perform public._t_igual('o padrão da empresa não muda', (select coalesce(imposto_padrao_pct::text, 'nulo')
    from public.configuracao_empresa limit 1), coalesce(v_padrao, 'nulo'));
  select count(*) into v_auditorias from public.auditoria where tabela = 'jobs' and registro_id = v_a::text;
  perform public._t_como('financeiro');
  perform public.salvar_financeiro_job(v_a, date '2027-01-15', 'PC-77', null, 'Enviar com o pedido de compra', null);
  reset role;
  perform public._t_igual('gravar o mesmo não toca no job', (select count(*) from public.auditoria
    where tabela = 'jobs' and registro_id = v_a::text)::text, v_auditorias::text);
  perform public._t_igual('contexto da auditoria', (select case when count(*) > 0 then 'sim' else 'nao' end from public.auditoria
    where tabela = 'jobs' and registro_id = v_a::text and contexto like 'financeiro do job %'), 'sim');
  -- Campos vazios gravam nulo.
  perform public._t_como('coordenacao');
  v_r := public.salvar_financeiro_job(v_a, null, '   ', false, '', null);
  reset role;
  perform public._t_igual('vazios viram nulo', concat_ws('|',
    coalesce(v_r ->> 'previsao_recebimento', 'nulo'), coalesce(v_r ->> 'pedido_compra', 'nulo'),
    case (v_r -> 'faturamento_mensal') when 'false'::jsonb then 'nao' when 'true'::jsonb then 'sim' else 'nulo' end,
    coalesce(v_r ->> 'obs_faturamento', 'nulo')), 'nulo|nulo|nao|nulo');
  perform public._t_como('financeiro');
  v_r := public.salvar_financeiro_job(v_a, null, null, null, null, null);
  reset role;
  perform public._t_igual('marca vazia volta a seguir a condição', (select case when faturamento_mensal is null then 'nulo'
    else 'preenchida' end || '|' || coalesce(to_char(imposto_pct, 'FM990.00'), 'nulo') from public.jobs where id = v_a),
    'nulo|6.00');

  -- 6. Versão do job (duas pessoas) ---------------------------------------------------------------------------------------
  perform public._t_como('comercial');
  perform public._t_erra(format('select public.salvar_financeiro_job(%L, null, null, null, null, null, now() - interval ''1 day'')', v_a),
    'Este job foi alterado por outra pessoa. Feche e abra de novo. [PT409]');
  perform public.salvar_financeiro_job(v_a, null, null, null, null, null, (select atualizado_em from public.jobs where id = v_a));
  reset role;

  -- 7. Cliente que paga antes: nota do mês e comprovante ---------------------------------------------------------------------
  v_b := public._t_job(v_n + 14, v_cli, v_com, 'avista', '800.00');
  perform public._t_como('comercial');
  perform public._t_erra(format('select public.salvar_financeiro_job(%L, null, null, true, null, null)', v_b),
    'Cliente que paga antes não entra na nota do mês.');
  foreach v_txt in array array['arquivo.exe', 'a b.pdf', '../x.pdf', 'x.pdf.exe', '2026/.pdf', '2026/a.txt'] loop
    perform public._t_erra(format('select public.salvar_financeiro_job(%L, null, null, null, null, %L)', v_b, v_txt),
      'O comprovante precisa ser um PDF ou uma imagem (PNG ou JPEG).');
  end loop;
  v_r := public.salvar_financeiro_job(v_b, null, null, false, null, '2026/3f2c1e9a-aaaa-bbbb-cccc-1234567890ab.PNG');
  reset role;
  perform public._t_igual('comprovante gravado', (select comprovante_path from public.jobs where id = v_b),
    '2026/3f2c1e9a-aaaa-bbbb-cccc-1234567890ab.PNG');
  perform public._t_igual('a resposta traz o comprovante', v_r ->> 'comprovante_path', '2026/3f2c1e9a-aaaa-bbbb-cccc-1234567890ab.PNG');
  perform public._t_como('financeiro');
  v_r := public.salvar_financeiro_job(v_b, null, null, false, null, null);
  reset role;
  perform public._t_igual('a ligação do comprovante pode sair', (select coalesce(comprovante_path, 'nulo') from public.jobs where id = v_b), 'nulo');
  -- Quem paga depois não tem comprovante; um valor antigo pode ficar ou sair, mas não entra novo.
  perform public._t_como('comercial');
  perform public._t_erra(format('select public.salvar_financeiro_job(%L, null, null, null, null, ''2026/abc.pdf'')', v_a),
    'O comprovante de pagamento é só de cliente que paga antes.');
  reset role;
  update public.jobs set comprovante_path = '2025/antigo.pdf' where id = v_a;
  perform public._t_como('comercial');
  perform public.salvar_financeiro_job(v_a, null, null, null, null, '2025/antigo.pdf');
  perform public.salvar_financeiro_job(v_a, null, null, null, null, null);
  reset role;
  perform public._t_igual('comprovante antigo saiu', (select coalesce(comprovante_path, 'nulo') from public.jobs where id = v_a), 'nulo');

  -- 8. Trocar entre nota individual e cliente mensal -----------------------------------------------------------------------
  -- Com nota em vigor: só quando o modo não muda; mudar o modo recusa até estornar a nota.
  perform public._t_como('financeiro');
  perform public.salvar_financeiro_job(v_d, null, null, false, null, null);   -- nota -> nota: não muda o modo
  perform public._t_erra(format('select public.salvar_financeiro_job(%L, null, null, true, null, null)', v_d),
    'Este job já tem nota emitida: estorne a nota antes de mudar entre nota individual e cliente mensal.');
  perform public.estornar_nota((select v.documento_fiscal_id from public.documento_fiscal_jobs v
    join public.documentos_fiscais d on d.id = v.documento_fiscal_id where v.job_id = v_d and d.estornado_em is null), 'teste');
  v_r := public.salvar_financeiro_job(v_d, null, null, true, null, null);
  reset role;
  perform public._t_igual('depois do estorno passa para mensal', coalesce(v_r ->> 'faturamento_mensal', 'nulo'), 'true');
  perform public._t_igual('e o modo do banco acompanha', (select cc_modo::text from public.job_cobranca(v_d)), 'mensal');
  -- Com parcelas ajustadas: não passa para mensal; voltando ao padrão da condição, passa.
  v_e := public._t_job(v_n + 15, v_cli, v_com, 'd3060', '3000.00');
  perform public._t_como('comercial');
  perform public._t_salva(v_e, null, '[{"dias": 30, "valor": "1000.00"}, {"dias": 60, "valor": "2000.00"}]');
  perform public.salvar_financeiro_job(v_e, null, null, false, null, null);   -- continua nota: pode
  perform public._t_erra(format('select public.salvar_financeiro_job(%L, null, null, true, null, null)', v_e),
    'Este job tem parcelas ajustadas');
  perform public._t_salva(v_e, null, '[]');
  perform public.salvar_financeiro_job(v_e, null, null, true, null, null);
  reset role;
  perform public._t_igual('sem parcelas ajustadas passa para mensal', (select cc_modo::text from public.job_cobranca(v_e)), 'mensal');
  perform public._t_igual('e fica com uma parcela só', public._t_efetivas(v_e), '1:30:3000.00');
  -- Cliente mensal no cadastro: "nota individual" também troca o modo.
  v_x := public._t_job(v_n + 16, v_cli, v_com, 'mensal', '900.00');
  perform public._t_como('coordenacao');
  perform public.salvar_financeiro_job(v_x, null, null, false, null, null);
  reset role;
  perform public._t_igual('mensal marcado como individual', (select cc_modo::text from public.job_cobranca(v_x)), 'nota');

  -- 9. Leitura: o executor não vê jobs; comercial e financeiro veem a marca -------------------------------------------------
  perform public._t_como('executor');
  perform public._t_igual('executor não lê o job', (select count(*)::text from public.jobs where id = v_e), '0');
  reset role;
  perform public._t_como('comercial');
  perform public._t_igual('comercial lê a marca', (select faturamento_mensal::text from public.jobs where id = v_e), 'true');
  reset role;

  set constraints all immediate;
end $teste$;

select 'tudo certo' as resultado;

rollback;
