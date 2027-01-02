-- Teste de comportamento do banco das parcelas do job e da base do vencimento (T-83, parte B2) contra o banco descartável do CI (npm run teste:banco).
-- Tudo roda numa transação que termina em ROLLBACK: nada fica gravado.
--
--   npx supabase db query -f scripts/testes-banco/cobranca.sql
--
-- Usa as pessoas de teste `rls:*` (npm run rls:preparar). Cria como dono do banco clientes e jobs com a cópia congelada
-- (30/60, 30/60/90, 30 dias, mensal, à vista, pessoa física, valor zero, cancelado, desfeito) e confere: privilégios,
-- a condição "30/60/90" e o check dos prazos, a divisão das parcelas igual à do domínio (dividirEmParcelas: os mesmos
-- casos de src/domain/parcelas.test.ts), quem muda a cobrança, cada recusa de salvar_cobranca_job (mesmas frases de
-- lerParcelas), a troca que só substitui (nada se apaga), a nota por parcela e a nota única em registrar_emissao, o
-- congelamento na primeira nota, o estorno que libera a parcela, a proteção da tabela e a auditoria. Se algo estiver
-- errado, o script para com "FALHOU: ..."; se tudo passar, devolve "tudo certo".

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
-- Notas em vigor do job: "numero:parcela" (parcela "u" = nota única), em ordem de número.
create function public._t_notas(p_job uuid) returns text
language sql security definer set search_path = public as $$
  select coalesce(string_agg(d.numero || ':' || coalesce(p.numero::text, 'u') || ':' || v.valor, ',' order by d.numero), '-')
  from public.documento_fiscal_jobs v
  join public.documentos_fiscais d on d.id = v.documento_fiscal_id
  left join public.job_parcelas p on p.id = v.parcela_id
  where v.job_id = p_job and d.estornado_em is null
$$;
-- T-197: o imposto de cada nota em vigor do job: "numero:imposto", em ordem de número.
create function public._t_impostos(p_job uuid) returns text
language sql security definer set search_path = public as $$
  select coalesce(string_agg(d.numero || ':' || coalesce(v.imposto::text, 'nulo'), ',' order by d.numero), '-')
  from public.documento_fiscal_jobs v
  join public.documentos_fiscais d on d.id = v.documento_fiscal_id
  where v.job_id = p_job and d.estornado_em is null
$$;
grant execute on function public._t_uid(text), public._t_como(text), public._t_erra(text, text),
  public._t_igual(text, text, text) to public;

-- salvar_cobranca_job pede a versão que a tela leu (T-88 B): estes testes (da B2) chamam pelo atalho que lê a versão
-- atual e a repassa; a conferência da versão em si é testada em scripts/testes-banco/financeiro-do-job.sql.
create function public._t_ver(p_job uuid) returns text
language sql security definer set search_path = public as $$ select public.job_cobranca_versao(p_job) $$;
create function public._t_salva(p_job uuid, p_base public.base_vencimento, p_parcelas jsonb) returns jsonb
language plpgsql as $$
begin
  return public.salvar_cobranca_job(p_job, p_base, p_parcelas, public._t_ver(p_job));
end $$;
grant execute on function public._t_ver(uuid), public._t_salva(uuid, public.base_vencimento, jsonb) to public;

-- Job num orçamento novo, em reais, com a cópia congelada que a cobrança e a emissão leem. Sem etapas.
create function public._t_job(
  p_numero integer, p_cli uuid, p_consultor uuid, p_condicao text default 'd306090', p_valor text default '1000.00',
  p_tipo text default 'pj', p_liberado boolean default true
) returns uuid language plpgsql as $$
declare
  v_orc uuid := gen_random_uuid(); v_op uuid := gen_random_uuid(); v_job uuid := gen_random_uuid();
begin
  insert into public.orcamentos (id, numero_legado, cliente_id, moeda, consultor_id)
    values (v_orc, 'T83B2-' || v_orc, p_cli, 'BRL', p_consultor);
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
  v_n integer := 998830;
  v_a uuid;  v_b uuid;  v_c uuid;  v_d uuid;  v_x uuid;  v_y uuid;
  v_r jsonb;
  v_nota uuid;
  v_f text;
  v_txt text;
  v_treze jsonb;
begin
  select id into v_coord from public.pessoas where id_legado = 'rls:coordenacao';
  select id into v_com from public.pessoas where id_legado = 'rls:comercial';
  select id into v_fin from public.pessoas where id_legado = 'rls:financeiro';
  select id into v_exec from public.pessoas where id_legado = 'rls:executor';
  if v_coord is null or v_com is null or v_fin is null or v_exec is null then
    raise exception 'FALHOU: pessoas de teste rls:* ausentes (npm run rls:preparar)';
  end if;

  -- 0. Privilégios --------------------------------------------------------------------------------------------------------
  foreach v_f in array array[
      'public.salvar_cobranca_job(uuid, public.base_vencimento, jsonb, text)',
      'public.registrar_emissao(uuid[], public.tipo_nota, text, date, date, text, text, smallint)'] loop
    perform public._t_igual('authenticated executa ' || v_f, has_function_privilege('authenticated', v_f, 'execute')::text, 'true');
    perform public._t_igual('anon não executa ' || v_f, has_function_privilege('anon', v_f, 'execute')::text, 'false');
    perform public._t_igual('service_role não executa ' || v_f, has_function_privilege('service_role', v_f, 'execute')::text, 'false');
  end loop;
  foreach v_f in array array['public.job_cobranca(uuid)', 'public.job_cobranca_versao(uuid)', 'public.job_parcelas_efetivas(uuid)',
      'public.job_parcelas_congelar(uuid)', 'public.job_parcelas_protege()'] loop
    perform public._t_igual('interna sem grant ' || v_f, (has_function_privilege('authenticated', v_f, 'execute')
      or has_function_privilege('anon', v_f, 'execute') or has_function_privilege('service_role', v_f, 'execute'))::text, 'false');
  end loop;
  perform public._t_igual('a assinatura antiga de registrar_emissao saiu',
    (to_regprocedure('public.registrar_emissao(uuid[], public.tipo_nota, text, date, date, text, text)') is null)::text, 'true');
  perform public._t_igual('RLS ligada em job_parcelas',
    (select relrowsecurity::text from pg_class where oid = 'public.job_parcelas'::regclass), 'true');
  perform public._t_igual('authenticated só lê job_parcelas', concat_ws(' ',
    has_table_privilege('authenticated', 'public.job_parcelas', 'select'),
    has_table_privilege('authenticated', 'public.job_parcelas', 'insert'),
    has_table_privilege('authenticated', 'public.job_parcelas', 'update'),
    has_table_privilege('authenticated', 'public.job_parcelas', 'delete'),
    has_table_privilege('anon', 'public.job_parcelas', 'select'),
    has_table_privilege('service_role', 'public.job_parcelas', 'delete')), 't f f f f f');
  perform public._t_igual('authenticated não grava jobs.vencimento_base',
    has_column_privilege('authenticated', 'public.jobs', 'vencimento_base', 'update')::text, 'false');

  -- 1. Condições e base do vencimento --------------------------------------------------------------------------------------
  perform public._t_igual('30/60 e 30/60/90', (select string_agg(codigo || '=' || parcelas_dias::text || '/' || dias, ' ' order by ordem)
    from public.condicoes_pagamento where parcelas_dias is not null), 'd3060={30,60}/30 d306090={30,60,90}/30');
  perform public._t_igual('30/60/90 logo depois de 30/60', (select (b.ordem = a.ordem + 1)::text
    from public.condicoes_pagamento a, public.condicoes_pagamento b where a.codigo = 'd3060' and b.codigo = 'd306090'), 'true');
  perform public._t_igual('ordem sem repetição', (select (count(distinct ordem) = count(*))::text from public.condicoes_pagamento), 'true');
  perform public._t_igual('30/60/90 é nota por job', (select concat_ws(' ', modo, fora_o_mes, ativo, nome)
    from public.condicoes_pagamento where codigo = 'd306090'), 'nota f t 30/60/90 dias após a entrega do serviço');
  foreach v_txt in array array['{60,30}', '{30,30}', '{30}', '{-1,30}', '{30,10000}', '{30,null}',
      '{1,2,3,4,5,6,7,8,9,10,11,12,13}', '{{30,60},{90,120}}'] loop
    perform public._t_erra(format('update public.condicoes_pagamento set parcelas_dias = %L where codigo = ''d30''', v_txt),
      'condicoes_pagamento_parcelas_dias');
  end loop;
  update public.condicoes_pagamento set parcelas_dias = '{0,15,9999}' where codigo = 'd30';   -- aceito (desfeito no fim)
  update public.condicoes_pagamento set parcelas_dias = null where codigo = 'd30';

  insert into public.clientes (id, nome, tipo) values (v_cli, 'T83B2 Cliente', 'pj');
  perform public._t_igual('cliente novo conta da entrega (P-01)',
    (select vencimento_base::text from public.clientes where id = v_cli), 'entrega');
  perform public._t_igual('nenhum cliente sem base', (select count(*)::text from public.clientes where vencimento_base is null), '0');

  -- 2. Parcelas que valem: a mesma divisão do domínio (P-05) ---------------------------------------------------------------
  perform public._t_igual('R$ 1.000,00 em 30/60/90', public._t_efetivas(public._t_job(v_n + 1, v_cli, v_com)),
    '1:30:333.33|2:60:333.33|3:90:333.34');
  perform public._t_igual('R$ 200,00 em 30/60/90 (para baixo, resto na última)',
    public._t_efetivas(public._t_job(v_n + 2, v_cli, v_com, 'd306090', '200.00')), '1:30:66.66|2:60:66.66|3:90:66.68');
  perform public._t_igual('R$ 0,05 em 30/60/90', public._t_efetivas(public._t_job(v_n + 3, v_cli, v_com, 'd306090', '0.05')),
    '1:30:0.01|2:60:0.01|3:90:0.03');
  perform public._t_igual('R$ 0,02 em 30/60/90: uma só', public._t_efetivas(public._t_job(v_n + 4, v_cli, v_com, 'd306090', '0.02')),
    '1:30:0.02');
  perform public._t_igual('R$ 3.000,00 em 30/60', public._t_efetivas(public._t_job(v_n + 5, v_cli, v_com, 'd3060', '3000.00')),
    '1:30:1500.00|2:60:1500.00');
  perform public._t_igual('R$ 1.000,01 em 30/60', public._t_efetivas(public._t_job(v_n + 6, v_cli, v_com, 'd3060', '1000.01')),
    '1:30:500.00|2:60:500.01');
  perform public._t_igual('30 dias: parcela única', public._t_efetivas(public._t_job(v_n + 7, v_cli, v_com, 'd30', '3000.00')),
    '1:30:3000.00');
  perform public._t_igual('pessoa física com 30/60: parcela única',
    public._t_efetivas(public._t_job(v_n + 8, v_cli, v_com, 'd3060', '3000.00', 'pf')), '1:30:3000.00');
  perform public._t_igual('mensal: parcela única sem dias', public._t_efetivas(public._t_job(v_n + 9, v_cli, v_com, 'mensal', '3000.00')),
    '1:0:3000.00');
  perform public._t_igual('valor zero: nenhuma (DD4)', public._t_efetivas(public._t_job(v_n + 10, v_cli, v_com, 'd306090', '0.00')), '-');

  -- 3. Quem muda a cobrança (P-07) -------------------------------------------------------------------------------------------
  v_a := public._t_job(v_n + 21, v_cli, v_com);   -- R$ 1.000,00 em 30/60/90, liberado
  foreach v_txt in array array['executor', 'inativo'] loop
    perform public._t_como(v_txt);
    perform public._t_erra(format('select public._t_salva(%L, null, null)', v_a), '[42501]');
    reset role;
  end loop;

  -- 4. Recusas de salvar_cobranca_job (frases de lerParcelas) ----------------------------------------------------------------
  perform public._t_como('comercial');
  perform public._t_erra(format('select public._t_salva(%L, null, null)', gen_random_uuid()), 'Job não encontrado.');
  perform public._t_erra('select public._t_salva(null, null, null)', 'Job não encontrado.');
  perform public._t_erra(format('select public._t_salva(%L, null, ''{"dias": 30}'')', v_a),
    'Informe as parcelas numa lista.');
  perform public._t_erra(format('select public._t_salva(%L, null, %L)', v_a,
    '[{"dias": 30, "valor": "500.00"}, {"dias": 60, "valor": "499.99"}]'),
    'A soma das parcelas (R$ 999,99) precisa ser igual ao valor do job (R$ 1.000,00).');
  perform public._t_erra(format('select public._t_salva(%L, null, %L)', v_a,
    '[{"dias": 60, "valor": "500.00"}, {"dias": 30, "valor": "500.00"}]'), 'Os dias das parcelas precisam ser crescentes.');
  perform public._t_erra(format('select public._t_salva(%L, null, %L)', v_a,
    '[{"dias": 30, "valor": "500.00"}, {"dias": 30, "valor": "500.00"}]'), 'Os dias das parcelas precisam ser crescentes.');
  perform public._t_erra(format('select public._t_salva(%L, null, %L)', v_a,
    '[{"dias": 30, "valor": "0.00"}, {"dias": 60, "valor": "1000.00"}]'), 'O valor de cada parcela precisa ser maior que zero.');
  perform public._t_erra(format('select public._t_salva(%L, null, %L)', v_a,
    '[{"dias": 30, "valor": "-10.00"}, {"dias": 60, "valor": "1010.00"}]'), 'O valor de cada parcela precisa ser maior que zero.');
  perform public._t_erra(format('select public._t_salva(%L, null, %L)', v_a,
    '[{"dias": 30, "valor": "500.005"}, {"dias": 60, "valor": "499.995"}]'),
    'Use no máximo 2 casas decimais no valor de cada parcela.');
  perform public._t_erra(format('select public._t_salva(%L, null, %L)', v_a,
    '[{"dias": 30, "valor": "1.000,00"}]'), 'O valor de cada parcela é inválido.');
  perform public._t_erra(format('select public._t_salva(%L, null, %L)', v_a,
    '[{"dias": 30, "valor": "1000000000000.00"}]'), 'O valor de cada parcela é grande demais.');
  perform public._t_erra(format('select public._t_salva(%L, null, %L)', v_a,
    '[{"dias": 30}]'), 'Informe o valor de cada parcela.');
  perform public._t_erra(format('select public._t_salva(%L, null, %L)', v_a,
    '[{"valor": "1000.00"}]'), 'Informe os dias de cada parcela.');
  perform public._t_erra(format('select public._t_salva(%L, null, %L)', v_a,
    '[{"dias": -30, "valor": "1000.00"}]'), 'Informe os dias de cada parcela.');
  perform public._t_erra(format('select public._t_salva(%L, null, %L)', v_a,
    '[{"dias": 30.5, "valor": "1000.00"}]'), 'Informe os dias de cada parcela.');
  perform public._t_erra(format('select public._t_salva(%L, null, %L)', v_a,
    '[{"dias": 10000, "valor": "1000.00"}]'), 'Os dias de cada parcela vão até 9999.');
  perform public._t_erra(format('select public._t_salva(%L, null, %L)', v_a, '["30"]'),
    'Informe os dias de cada parcela.');
  select jsonb_agg(jsonb_build_object('dias', i * 10, 'valor', case when i = 13 then '880.00' else '10.00' end))
    into v_treze from generate_series(1, 13) i;
  perform public._t_erra(format('select public._t_salva(%L, null, %L)', v_a, v_treze), 'No máximo 12 parcelas.');
  reset role;

  v_x := public._t_job(v_n + 22, v_cli, v_com, 'mensal');
  v_y := public._t_job(v_n + 23, v_cli, v_com, 'avista');
  v_b := public._t_job(v_n + 24, v_cli, v_com, 'd3060', '1000.00', 'pf');
  v_c := public._t_job(v_n + 25, v_cli, v_com, 'd306090', '0.00');
  perform public._t_como('financeiro');
  foreach v_d in array array[v_x, v_y, v_b] loop
    perform public._t_erra(format('select public._t_salva(%L, null, %L)', v_d,
      '[{"dias": 30, "valor": "500.00"}, {"dias": 60, "valor": "500.00"}]'), 'Parcelas só valem para nota por job.');
  end loop;
  perform public._t_erra(format('select public._t_salva(%L, null, %L)', v_c,
    '[{"dias": 30, "valor": "500.00"}]'), 'Trabalho sem cobrança não tem parcelas.');
  reset role;
  -- Sem parcelas, a base vale para todos (pessoa física também guarda o ajuste; o domínio conta da liberação, P-04).
  perform public._t_como('financeiro');
  perform public._t_salva(v_b, 'nota', '[]');
  reset role;
  perform public._t_igual('base gravada sem parcelas', (select vencimento_base::text from public.jobs where id = v_b), 'nota');

  v_x := public._t_job(v_n + 26, v_cli, v_com);
  update public.jobs set cancelado_em = now() where id = v_x;
  v_y := public._t_job(v_n + 27, v_cli, v_com);
  update public.jobs set aprovacao_desfeita_em = now(), numero = null where id = v_y;
  perform public._t_como('coordenacao');
  perform public._t_erra(format('select public._t_salva(%L, ''nota'', null)', v_x), 'Este job foi cancelado.');
  perform public._t_erra(format('select public._t_salva(%L, ''nota'', null)', v_y), 'Este job não está mais ativo.');
  reset role;
  perform public._t_igual('nada gravado pelas recusas', (select count(*)::text from public.job_parcelas p
    join public.jobs j on j.id = p.job_id join public.orcamentos o on o.id = j.orcamento_id where o.cliente_id = v_cli), '0');

  -- 5. Gravar, repetir, voltar ao padrão: só substitui ---------------------------------------------------------------------
  perform public._t_como('comercial');
  v_r := public._t_salva(v_a, 'nota', '[{"dias": 30, "valor": "400.00"}, {"dias": 45, "valor": 600}]');
  reset role;
  perform public._t_igual('resposta com as parcelas', concat_ws(' ', v_r ->> 'vencimento_base', v_r ->> 'parcelas_trocadas',
    jsonb_array_length(v_r -> 'parcelas')), 'nota true 2');
  perform public._t_igual('valem as gravadas', public._t_efetivas(v_a), '1:30:400.00|2:45:600.00');
  perform public._t_igual('base no job', (select vencimento_base::text from public.jobs where id = v_a), 'nota');
  perform public._t_igual('quem gravou', (select string_agg(distinct (criado_por = v_com)::text, ',') from public.job_parcelas
    where job_id = v_a), 'true');
  perform public._t_como('financeiro');
  v_r := public._t_salva(v_a, 'nota', '[{"dias": 30, "valor": "400"}, {"dias": 45, "valor": "600.00"}]');
  reset role;
  perform public._t_igual('as mesmas parcelas não substituem nada', (v_r ->> 'parcelas_trocadas') || ' ' || public._t_gravadas(v_a),
    'false 2/2');
  perform public._t_como('coordenacao');
  v_r := public._t_salva(v_a, null, '[]');
  reset role;
  perform public._t_igual('lista vazia volta à condição', public._t_efetivas(v_a), '1:30:333.33|2:60:333.33|3:90:333.34');
  perform public._t_igual('as antigas ficam, substituídas', public._t_gravadas(v_a), '0/2');
  perform public._t_igual('quem substituiu', (select string_agg(distinct (substituida_por = v_coord)::text, ',')
    from public.job_parcelas where job_id = v_a), 'true');
  perform public._t_igual('base volta a seguir o cliente', (select coalesce(vencimento_base::text, 'nula') from public.jobs
    where id = v_a), 'nula');

  -- 6. A tabela não se grava direto, não se edita e ninguém apaga -----------------------------------------------------------
  foreach v_txt in array array['coordenacao', 'comercial', 'financeiro', 'executor'] loop
    perform public._t_como(v_txt);
    perform public._t_erra(format('insert into public.job_parcelas (job_id, numero, dias, valor) values (%L, 1, 30, 1000)', v_a),
      '[42501]');
    perform public._t_erra(format('update public.job_parcelas set dias = 31 where job_id = %L', v_a), '[42501]');
    perform public._t_erra(format('delete from public.job_parcelas where job_id = %L', v_a), '[42501]');
    reset role;
  end loop;
  perform public._t_como('executor');
  perform public._t_igual('executor não lê', (select count(*)::text from public.job_parcelas), '0');
  reset role;
  perform public._t_como('comercial');
  perform public._t_igual('comercial lê', (select (count(*) >= 2)::text from public.job_parcelas where job_id = v_a), 'true');
  reset role;
  perform public._t_erra(format('update public.job_parcelas set substituida_em = null, substituida_por = null where job_id = %L', v_a),
    'Esta parcela já foi substituída.');
  perform public._t_como('financeiro');
  perform public._t_salva(v_a, null, '[{"dias": 30, "valor": "1000.00"}]');
  reset role;
  perform public._t_erra(format('update public.job_parcelas set valor = 999 where job_id = %L and substituida_em is null', v_a),
    'Parcela registrada não se altera: grave as parcelas de novo.');
  perform public._t_erra(format('insert into public.job_parcelas (job_id, numero, dias, valor, moeda) values (%L, 5, 60, 10, ''USD'')', v_a),
    'job_parcelas_somente_reais');
  perform public._t_erra(format('insert into public.job_parcelas (job_id, numero, dias, valor) values (%L, 1, 60, 10)', v_a),
    'job_parcelas_vigentes');
  perform public._t_erra(format('insert into public.job_parcelas (job_id, numero, dias, valor) values (%L, 13, 60, 10)', v_a),
    'job_parcelas_numero');
  perform public._t_erra(format('insert into public.job_parcelas (job_id, numero, dias, valor) values (%L, 2, 60, 0)', v_a),
    'job_parcelas_valor');
  perform public._t_igual('uma parcela gravada vale sozinha', public._t_efetivas(v_a), '1:30:1000.00');
  perform public._t_como('financeiro');
  perform public._t_salva(v_a, null, '[]');
  reset role;

  update public.configuracao_empresa set imposto_padrao_pct = 18 where id;   -- ponto de partida conhecido (T-197)

  -- 7. Nota por parcela (P-09) -----------------------------------------------------------------------------------------------
  perform public._t_igual('antes da nota, nada gravado', public._t_gravadas(v_a), '0/3');
  v_x := public._t_job(v_n + 31, v_cli, v_com);
  v_y := public._t_job(v_n + 32, v_cli, v_com, 'd30');
  v_b := public._t_job(v_n + 33, v_cli, v_com, 'd306090', '0.02');
  v_txt := public._t_job(v_n + 34, v_cli, v_com, 'd306090', '1000.00', 'pj', false)::text;
  perform public._t_como('comercial');
  perform public._t_erra(format('select public.registrar_emissao(array[%L]::uuid[], ''nf'', ''P-0'', current_date, null, null, null, 4::smallint)', v_a),
    'Parcela não encontrada.');
  perform public._t_erra(format('select public.registrar_emissao(array[%L, %L]::uuid[], ''nf'', ''P-0'', current_date, null, null, null, 1::smallint)',
    v_a, v_x), 'Nota de parcela é de um job só.');
  perform public._t_erra(format('select public.registrar_emissao(array[%L]::uuid[], ''nf'', ''P-0'', current_date, null, null, null, 1::smallint)',
    v_y), 'Este job não tem parcelas.');
  perform public._t_erra(format('select public.registrar_emissao(array[%L]::uuid[], ''nf'', ''P-0'', current_date, null, null, null, 1::smallint)',
    v_b), 'Este job não tem parcelas.');
  perform public._t_erra(format('select public.registrar_emissao(array[%L]::uuid[], ''nf'', ''P-0'', current_date, null, null, null, 1::smallint)',
    v_c), 'Este job não tem valor a faturar.');
  perform public._t_erra(format('select public.registrar_emissao(array[%L]::uuid[], ''nf'', ''P-0'', current_date, null, null, null, 1::smallint)',
    v_txt), 'Este job ainda não foi liberado ao cliente.');
  reset role;
  perform public._t_igual('as recusas não congelaram nada', public._t_gravadas(v_a), '0/3');

  perform public._t_como('comercial');
  v_r := public.registrar_emissao(array[v_a], 'nf', 'P-1', v_hoje, v_hoje + 30, null, null, 1::smallint);
  reset role;
  perform public._t_igual('nota da 1ª parcela', concat_ws(' ', v_r ->> 'valor', v_r ->> 'parcela_numero'), '333.33 1');
  perform public._t_igual('a primeira nota congela as parcelas', public._t_gravadas(v_a), '3/6');
  perform public._t_igual('congeladas = as da condição', public._t_efetivas(v_a), '1:30:333.33|2:60:333.33|3:90:333.34');
  perform public._t_igual('vínculo da parcela', public._t_notas(v_a), 'P-1:1:333.33');
  perform public._t_igual('o aviso ao financeiro leva a parcela', (select dados ->> 'parcela_numero' from public.avisos
    where tipo = 'nota' and pessoa_id = v_fin and dados ->> 'numero' = 'P-1'), '1');

  perform public._t_como('financeiro');
  perform public._t_erra(format('select public.registrar_emissao(array[%L]::uuid[], ''nf'', ''P-9'', current_date, null, null, null, 1::smallint)', v_a),
    'Esta parcela já tem nota emitida.');
  perform public._t_erra(format('select public.registrar_emissao(array[%L]::uuid[], ''nf'', ''U-9'', current_date)', v_a),
    'Este job já tem nota emitida');
  perform public._t_erra(format('select public._t_salva(%L, ''nota'', null)', v_a),
    'Este job já tem nota emitida: estorne a nota antes de mudar a cobrança.');
  v_r := public.registrar_emissao(array[v_a], 'nf', 'P-2', v_hoje, null, null, null, 2::smallint);
  reset role;
  perform public._t_igual('nota da 2ª parcela', public._t_notas(v_a), 'P-1:1:333.33,P-2:2:333.33');
  perform public._t_igual('a 2ª nota não congela de novo', public._t_gravadas(v_a), '3/6');
  -- T-197: cada nota de parcela grava o imposto da parcela (18% de 333,33 = 59,9994 → 60,00).
  perform public._t_igual('imposto de cada parcela', public._t_impostos(v_a), 'P-1:60.00,P-2:60.00');

  -- Estornar a nota da 1ª parcela libera a parcela.
  perform public._t_como('coordenacao');
  perform public.estornar_nota((select documento_fiscal_id from public.documento_fiscal_jobs v
    join public.documentos_fiscais d on d.id = v.documento_fiscal_id where v.job_id = v_a and d.numero = 'P-1'), 'teste');
  v_r := public.registrar_emissao(array[v_a], 'nf', 'P-1B', v_hoje, null, null, null, 1::smallint);
  reset role;
  perform public._t_igual('parcela liberada e emitida de novo', public._t_notas(v_a), 'P-1B:1:333.33,P-2:2:333.33');

  -- 8. Nota única de um job com parcelas -----------------------------------------------------------------------------------
  v_d := public._t_job(v_n + 41, v_cli, v_com, 'd3060', '3000.00');
  perform public._t_como('financeiro');
  v_r := public.registrar_emissao(array[v_d], 'nf', 'U-1', v_hoje, v_hoje + 60);
  reset role;
  perform public._t_igual('nota única com o valor do job', concat_ws(' ', v_r ->> 'valor', coalesce(v_r ->> 'parcela_numero', 'nula')),
    '3000.00 nula');
  perform public._t_igual('vínculo sem parcela', public._t_notas(v_d), 'U-1:u:3000.00');
  perform public._t_igual('imposto da nota única', public._t_impostos(v_d), 'U-1:540.00');
  perform public._t_igual('nota única também congela', public._t_gravadas(v_d), '2/2');
  perform public._t_como('financeiro');
  perform public._t_erra(format('select public.registrar_emissao(array[%L]::uuid[], ''nf'', ''P-9'', current_date, null, null, null, 1::smallint)', v_d),
    'Este job já tem nota emitida');
  -- Estornada a nota, a cobrança volta a poder mudar (as congeladas são substituídas, nada se apaga).
  perform public.estornar_nota((v_r ->> 'documento_fiscal_id')::uuid, 'teste');
  perform public._t_salva(v_d, 'entrega', '[{"dias": 30, "valor": "1000.00"}, {"dias": 60, "valor": "2000.00"}]');
  reset role;
  perform public._t_igual('novas parcelas depois do estorno', public._t_efetivas(v_d), '1:30:1000.00|2:60:2000.00');
  perform public._t_igual('as congeladas ficaram, substituídas', public._t_gravadas(v_d), '2/4');
  perform public._t_como('comercial');
  v_r := public.registrar_emissao(array[v_d], 'nf', 'P-D2', v_hoje, null, null, null, 2::smallint);
  reset role;
  perform public._t_igual('nota da parcela ajustada', public._t_notas(v_d), 'P-D2:2:2000.00');

  -- Job de parcela única (30 dias): a nota única continua como antes, sem gravar parcela.
  v_x := public._t_job(v_n + 42, v_cli, v_com, 'd30', '250.00');
  perform public._t_como('comercial');
  perform public.registrar_emissao(array[v_x], 'nf', 'U-2', v_hoje);
  reset role;
  perform public._t_igual('parcela única não congela', public._t_gravadas(v_x) || ' ' || public._t_notas(v_x), '0/0 U-2:u:250.00');

  -- 9. Auditoria --------------------------------------------------------------------------------------------------------------
  perform public._t_igual('job_parcelas auditada', (select (count(*) > 0)::text from public.auditoria
    where tabela = 'job_parcelas'), 'true');
  perform public._t_igual('contexto da cobrança', (select (count(*) > 0)::text from public.auditoria
    where tabela = 'job_parcelas' and contexto like 'cobrança do job %'), 'true');

  set constraints all immediate;
end $teste$;

select 'tudo certo' as resultado;

rollback;
