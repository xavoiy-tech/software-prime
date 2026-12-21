-- Teste de comportamento do banco da baixa sem nota (T-168, parte 3) contra o banco descartável do CI (npm run teste:banco).
-- Tudo roda numa transação que termina em ROLLBACK: nada fica gravado.
--
--   npx supabase db query -f scripts/testes-banco/baixa-sem-nota.sql
--
-- Usa as pessoas de teste `rls:*` (npm run rls:preparar). Cria como dono do banco clientes e jobs e confere: privilégios
-- e RLS da tabela, quem dá e quem estorna a baixa, cada recusa de dar_baixa_sem_nota (na ordem de baixaSemNotaCabe e com
-- as frases de validarBaixaSemNota), a baixa que grava o pagamento do saldo, a que só põe a marca (job já pago), o aviso
-- "faturar" lido, a nota recusada com baixa em vigor, o pagamento da baixa que não se estorna sozinho, o estorno (baixa e
-- pagamento juntos; depois dele, baixa nova e nota aceitas), as escritas diretas recusadas, o gatilho que só deixa o
-- estorno mudar, o índice de uma baixa em vigor por job e a auditoria. Cada comparação é feita à parte (verdadeiro ou
-- falso de um fato só). Se algo estiver errado, o script para com "FALHOU: ..."; se tudo passar, devolve "tudo certo".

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
-- O comando de dar a baixa (data e forma como texto SQL; motivo como valor).
create function public._t_dar(p_job uuid, p_data text default '(now() at time zone ''America/Sao_Paulo'')::date', p_forma text default 'transferencia_pix',
  p_motivo text default null) returns text language sql as $$
  select format('select public.dar_baixa_sem_nota(%L, %s, %L, %L)', p_job, p_data, p_forma, p_motivo)
$$;
-- Recebimentos do job: em vigor / total, e a soma em vigor.
create function public._t_receb(p_job uuid) returns text language sql security definer set search_path = public as $$
  select count(*) filter (where estornado_em is null)::text || '/' || count(*)::text || ' '
    || coalesce(sum(valor) filter (where estornado_em is null), 0)::text
  from public.recebimentos where job_id = p_job
$$;
-- Baixas do job: em vigor / total.
create function public._t_baixas(p_job uuid) returns text language sql security definer set search_path = public as $$
  select count(*) filter (where estornado_em is null)::text || '/' || count(*)::text
  from public.baixas_sem_nota where job_id = p_job
$$;
-- Avisos "faturar" do job ainda não lidos e o total.
create function public._t_faturar(p_job uuid) returns text language sql security definer set search_path = public as $$
  select count(*) filter (where lido_em is null)::text || '/' || count(*)::text
  from public.avisos where job_id = p_job and tipo = 'faturar'
$$;
grant execute on function public._t_uid(text), public._t_como(text), public._t_erra(text, text),
  public._t_igual(text, text, text), public._t_dar(uuid, text, text, text), public._t_receb(uuid),
  public._t_baixas(uuid), public._t_faturar(uuid) to public;

-- Job num orçamento novo, com a cópia congelada que o financeiro lê. Sem etapas.
create function public._t_job(
  p_numero integer, p_cli uuid, p_consultor uuid, p_liberado boolean default true, p_condicao text default 'd30',
  p_doc text default 'nf', p_tipo text default 'pj', p_valor text default '1000.00'
) returns uuid language plpgsql as $$
declare
  v_orc uuid := gen_random_uuid(); v_op uuid := gen_random_uuid(); v_job uuid := gen_random_uuid();
begin
  insert into public.orcamentos (id, numero_legado, cliente_id, moeda, consultor_id)
    values (v_orc, 'T168-' || v_orc, p_cli, 'BRL', p_consultor);
  insert into public.orcamento_opcoes (id, orcamento_id, moeda, numero) values (v_op, v_orc, 'BRL', 1);
  insert into public.jobs (id, orcamento_id, opcao_id, numero, orcamento_aprovado, liberado_em, liberado_por) values (
    v_job, v_orc, v_op, p_numero,
    jsonb_build_object('moeda', 'BRL', 'valor', p_valor,
      'orcamento', jsonb_build_object('condicao_pagamento', p_condicao, 'documento_fiscal', p_doc),
      'cliente', jsonb_build_object('tipo', p_tipo)),
    case when p_liberado then now() end, case when p_liberado then p_consultor end
  );
  return v_job;
end $$;

do $teste$
declare
  v_coord uuid;  v_com uuid;  v_fin uuid;
  v_cli uuid := gen_random_uuid();
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  v_a uuid;  v_b uuid;  v_inv uuid;  v_men uuid;
  v_pago uuid;  v_parte uuid;  v_acima uuid;  v_antsem uuid;
  v_canc uuid;  v_rec2 uuid;
  v_pf uuid;  v_sem uuid;  v_zero uuid;  v_cancel uuid;  v_desf uuid;  v_nota uuid;  v_parc uuid;  v_naolib uuid;
  v_r jsonb;
  v_baixa uuid;  v_rec uuid;  v_baixa2 uuid;
  v_f text;
  v_txt text;
  v_longo text := repeat('a', 501);
  v_n integer := 998800;
begin
  select id into v_coord from public.pessoas where id_legado = 'rls:coordenacao';
  select id into v_com from public.pessoas where id_legado = 'rls:comercial';
  select id into v_fin from public.pessoas where id_legado = 'rls:financeiro';
  if v_coord is null or v_com is null or v_fin is null then
    raise exception 'FALHOU: pessoas de teste rls:* ausentes (npm run rls:preparar)';
  end if;

  -- 0. Privilégios e RLS -------------------------------------------------------------------------------------------------
  foreach v_f in array array[
      'public.dar_baixa_sem_nota(uuid, date, text, text)', 'public.estornar_baixa_sem_nota(uuid, text)'] loop
    perform public._t_igual('authenticated executa ' || v_f, has_function_privilege('authenticated', v_f, 'execute')::text, 'true');
    perform public._t_igual('anon não executa ' || v_f, has_function_privilege('anon', v_f, 'execute')::text, 'false');
    perform public._t_igual('service_role não executa ' || v_f, has_function_privilege('service_role', v_f, 'execute')::text, 'false');
  end loop;
  perform public._t_igual('RLS ligada', (select relrowsecurity::text from pg_class where oid = 'public.baixas_sem_nota'::regclass), 'true');
  perform public._t_igual('authenticated lê', has_table_privilege('authenticated', 'public.baixas_sem_nota', 'select')::text, 'true');
  perform public._t_igual('authenticated não insere', has_table_privilege('authenticated', 'public.baixas_sem_nota', 'insert')::text, 'false');
  perform public._t_igual('authenticated não altera', has_table_privilege('authenticated', 'public.baixas_sem_nota', 'update')::text, 'false');
  perform public._t_igual('authenticated não apaga', has_table_privilege('authenticated', 'public.baixas_sem_nota', 'delete')::text, 'false');
  perform public._t_igual('anon não lê', has_table_privilege('anon', 'public.baixas_sem_nota', 'select')::text, 'false');
  perform public._t_igual('service_role não apaga', has_table_privilege('service_role', 'public.baixas_sem_nota', 'delete')::text, 'false');
  perform public._t_igual('uma baixa em vigor por job (índice único parcial)',
    (select (indexdef like '%UNIQUE%' and indexdef like '%(job_id)%' and indexdef like '%estornado_em IS NULL%')::text
     from pg_indexes where schemaname = 'public' and indexname = 'baixas_sem_nota_em_vigor'), 'true');

  insert into public.clientes (id, nome, tipo) values (v_cli, 'T168 Cliente', 'pj');
  v_a := public._t_job(v_n + 1, v_cli, v_com);

  -- 1. Quem pode (42501, antes de qualquer leitura) -------------------------------------------------------------------
  -- Dar a baixa: só o financeiro (nem a coordenação). Estornar: coordenação e financeiro.
  foreach v_txt in array array['executor', 'inativo', 'comercial', 'coordenacao'] loop
    perform public._t_como(v_txt);
    perform public._t_erra(public._t_dar(v_a), '[42501]');
    reset role;
  end loop;
  foreach v_txt in array array['executor', 'inativo', 'comercial'] loop
    perform public._t_como(v_txt);
    perform public._t_erra(format('select public.estornar_baixa_sem_nota(%L, ''motivo'')', gen_random_uuid()), '[42501]');
    reset role;
  end loop;

  -- 2. Recusas de dar_baixa_sem_nota, na ordem de baixaSemNotaCabe ------------------------------------------------------
  v_cancel := public._t_job(v_n + 11, v_cli, v_com);
  update public.jobs set cancelado_em = now() where id = v_cancel;
  v_desf := public._t_job(v_n + 12, v_cli, v_com);
  update public.jobs set aprovacao_desfeita_em = now(), numero = null where id = v_desf;
  v_zero := public._t_job(v_n + 13, v_cli, v_com, true, 'd30', 'nf', 'pj', '0.00');
  v_pf := public._t_job(v_n + 14, v_cli, v_com, true, 'd30', 'nf', 'pf');
  v_sem := public._t_job(v_n + 15, v_cli, v_com, true, 'd30', 'sem');
  v_nota := public._t_job(v_n + 16, v_cli, v_com);
  v_parc := public._t_job(v_n + 17, v_cli, v_com, true, 'd306090');
  v_naolib := public._t_job(v_n + 18, v_cli, v_com, false, 'd30');
  perform public._t_como('coordenacao');
  perform public.registrar_emissao(array[v_nota], 'nf', 'T168-9001', v_hoje);
  perform public.registrar_emissao(array[v_parc], 'nf', 'T168-9002', v_hoje, null, null, null, 1::smallint);
  reset role;

  perform public._t_como('financeiro');
  perform public._t_erra('select public.dar_baixa_sem_nota(null, (now() at time zone ''America/Sao_Paulo'')::date, ''transferencia_pix'', null)', 'Job não encontrado.');
  perform public._t_erra(public._t_dar(gen_random_uuid()), 'Job não encontrado.');
  perform public._t_erra(public._t_dar(v_cancel), 'Este job não está mais ativo.');
  perform public._t_erra(public._t_dar(v_desf), 'Este job não está mais ativo.');
  perform public._t_erra(public._t_dar(v_zero), 'Trabalho sem cobrança não tem baixa.');
  perform public._t_erra(public._t_dar(v_pf), 'Pessoa física não recebe nota: registre o pagamento.');
  perform public._t_erra(public._t_dar(v_sem), 'Cliente sem emissão de nota: registre o pagamento.');
  perform public._t_erra(public._t_dar(v_nota), 'Este job já tem nota emitida: estorne a nota antes.');
  perform public._t_erra(public._t_dar(v_parc), 'Este job já tem nota emitida: estorne a nota antes.');   -- só a 1ª parcela
  perform public._t_erra(public._t_dar(v_naolib), 'A baixa sem nota é para job já liberado ou de cliente que paga antes.');
  -- O que se digita (job liberado, com saldo).
  perform public._t_erra(public._t_dar(v_a, '(now() at time zone ''America/Sao_Paulo'')::date + 1'), 'A data do pagamento não pode ser no futuro.');
  perform public._t_erra(public._t_dar(v_a, 'null'), 'Informe a data.');
  perform public._t_erra(public._t_dar(v_a, '''2019-12-31''::date'), 'A data do pagamento está muito antiga. Confira o ano.');
  perform public._t_erra(public._t_dar(v_a, '(now() at time zone ''America/Sao_Paulo'')::date', '   '), 'Escolha a forma de pagamento.');
  perform public._t_erra(public._t_dar(v_a, '(now() at time zone ''America/Sao_Paulo'')::date', null), 'Escolha a forma de pagamento.');
  perform public._t_erra(public._t_dar(v_a, '(now() at time zone ''America/Sao_Paulo'')::date', 'pix'), 'Esta forma de pagamento não está disponível para clientes.');
  perform public._t_erra(public._t_dar(v_a, '(now() at time zone ''America/Sao_Paulo'')::date', 'nao-existe'), 'Esta forma de pagamento não está disponível para clientes.');
  reset role;
  insert into public.formas_pagamento (codigo, nome, uso_cliente, uso_fornecedor, ordem, ativo)
    values ('t168_inativa', 'T168 inativa', true, false, 999, false);
  perform public._t_como('financeiro');
  perform public._t_erra(public._t_dar(v_a, '(now() at time zone ''America/Sao_Paulo'')::date', 't168_inativa'), 'Esta forma de pagamento não está disponível para clientes.');
  perform public._t_erra(public._t_dar(v_a, '(now() at time zone ''America/Sao_Paulo'')::date', 'transferencia_pix', v_longo), 'A observação pode ter até 500 caracteres.');
  reset role;
  perform public._t_igual('as recusas não gravaram baixa',
    (select count(*)::text from public.baixas_sem_nota where job_id in (v_a, v_cancel, v_desf, v_zero, v_pf, v_sem, v_nota, v_parc, v_naolib)), '0');
  perform public._t_igual('as recusas não gravaram pagamento',
    (select count(*)::text from public.recebimentos where job_id in (v_a, v_cancel, v_desf, v_zero, v_pf, v_sem, v_nota, v_parc, v_naolib)), '0');

  -- 3. PJ liberado sem pagamento: a baixa grava o pagamento do valor cheio e a marca ---------------------------------------
  insert into public.avisos (pessoa_id, tipo, job_id, texto) values (v_com, 'faturar', v_a, 'Job liberado: emitir nota fiscal');
  perform public._t_como('financeiro');
  v_r := public.dar_baixa_sem_nota(v_a, v_hoje, 'transferencia_pix', '  Cliente pagou e não precisa de nota  ');
  reset role;
  v_baixa := (v_r ->> 'baixa_id')::uuid;
  v_rec := (v_r ->> 'recebimento_id')::uuid;
  perform public._t_igual('valor da baixa = o saldo inteiro', v_r ->> 'valor', '1000.00');
  perform public._t_igual('a baixa gravou um pagamento', (v_rec is not null)::text, 'true');
  perform public._t_igual('pagamentos do job', public._t_receb(v_a), '1/1 1000.00');
  perform public._t_igual('pagamento na data dada', (select (data = v_hoje)::text from public.recebimentos where id = v_rec), 'true');
  perform public._t_igual('pagamento na forma dada', (select forma_pagamento from public.recebimentos where id = v_rec), 'transferencia_pix');
  perform public._t_igual('pagamento sem nota', (select (documento_fiscal_id is null)::text from public.recebimentos where id = v_rec), 'true');
  perform public._t_igual('pagamento criado pelo financeiro', (select (criado_por = v_fin)::text from public.recebimentos where id = v_rec), 'true');
  perform public._t_igual('baixa aponta para o pagamento', (select (recebimento_id = v_rec)::text from public.baixas_sem_nota where id = v_baixa), 'true');
  perform public._t_igual('observação sem os espaços', (select motivo from public.baixas_sem_nota where id = v_baixa), 'Cliente pagou e não precisa de nota');
  perform public._t_igual('baixa criada pelo financeiro', (select (criado_por = v_fin)::text from public.baixas_sem_nota where id = v_baixa), 'true');
  perform public._t_igual('baixa em vigor', public._t_baixas(v_a), '1/1');
  perform public._t_igual('aviso "faturar" lido e nenhum aviso novo', public._t_faturar(v_a), '0/1');

  perform public._t_como('financeiro');
  perform public._t_erra(public._t_dar(v_a), 'Este job já foi pago sem nota.');
  reset role;
  -- P-168-07: com a baixa em vigor, nota nenhuma (pela função e por fora dela).
  perform public._t_como('coordenacao');
  perform public._t_erra(format('select public.registrar_emissao(array[%L]::uuid[], ''nf'', ''T168-9003'', (now() at time zone ''America/Sao_Paulo'')::date)', v_a),
    'Este job foi pago sem nota: estorne a baixa antes de emitir.');
  -- Com a baixa em vigor, nenhum pagamento do job se estorna (regra provisória de 14/12, migração 20261214240000).
  perform public._t_erra(format('select public.estornar_recebimento(%L, ''motivo'')', v_rec), 'Desfaça a baixa sem nota antes de estornar o pagamento.');
  reset role;
  perform public._t_erra(format('update public.recebimentos set estornado_em = now(), estornado_por = %L, motivo_estorno = ''x'' where id = %L',
    v_coord, v_rec), 'Desfaça a baixa sem nota antes de estornar o pagamento.');
  perform public._t_igual('o pagamento da baixa continua em vigor', public._t_receb(v_a), '1/1 1000.00');

  -- 4. Cliente que paga antes, ainda não liberado: já pago (só a marca), pago em parte, acima do valor, sem pagamento ------
  v_pago := public._t_job(v_n + 21, v_cli, v_com, false, 'avista', 'nf', 'pj', '500.00');
  v_parte := public._t_job(v_n + 22, v_cli, v_com, false, 'avista', 'nf', 'pj', '500.00');
  v_acima := public._t_job(v_n + 23, v_cli, v_com, false, 'avista', 'nf', 'pj', '500.00');
  v_antsem := public._t_job(v_n + 24, v_cli, v_com, false, 'avista', 'nf', 'pj', '500.00');
  perform public._t_como('financeiro');
  perform public.registrar_recebimentos(jsonb_build_array(jsonb_build_object('job_id', v_pago, 'valor', 500)), v_hoje, 'boleto');
  perform public.registrar_recebimentos(jsonb_build_array(jsonb_build_object('job_id', v_parte, 'valor', 200)), v_hoje, 'boleto');
  perform public.registrar_recebimentos(jsonb_build_array(jsonb_build_object('job_id', v_acima, 'valor', 600)), v_hoje, 'boleto');
  perform public._t_igual('o pagamento adiantado avisou o comercial', (public._t_faturar(v_pago) <> '0/0')::text, 'true');
  -- Já pago: data e forma são ignoradas (até inválidas), a observação fica nula.
  v_r := public.dar_baixa_sem_nota(v_pago, v_hoje + 5, 'nao-existe', '   ');
  reset role;
  perform public._t_igual('já pago: valor zero', v_r ->> 'valor', '0.00');
  perform public._t_igual('já pago: sem pagamento novo', (v_r -> 'recebimento_id' = 'null'::jsonb)::text, 'true');
  perform public._t_igual('já pago: pagamentos iguais', public._t_receb(v_pago), '1/1 500.00');
  perform public._t_igual('já pago: só a marca', (select (recebimento_id is null)::text from public.baixas_sem_nota
    where id = (v_r ->> 'baixa_id')::uuid), 'true');
  perform public._t_igual('já pago: observação vazia vira nula', (select (motivo is null)::text from public.baixas_sem_nota
    where id = (v_r ->> 'baixa_id')::uuid), 'true');
  perform public._t_igual('já pago: aviso "faturar" lido', split_part(public._t_faturar(v_pago), '/', 1), '0');
  v_baixa2 := (v_r ->> 'baixa_id')::uuid;
  -- Só a marca: os pagamentos de antes também não se estornam enquanto a baixa vale (provisório de 14/12).
  v_rec2 := (select id from public.recebimentos where job_id = v_pago and estornado_em is null);
  perform public._t_como('financeiro');
  perform public._t_erra(format('select public.estornar_recebimento(%L, ''motivo'')', v_rec2),
    'Desfaça a baixa sem nota antes de estornar o pagamento.');
  reset role;
  perform public._t_como('coordenacao');
  perform public._t_erra(format('select public.estornar_recebimento(%L, ''motivo'')', v_rec2),
    'Desfaça a baixa sem nota antes de estornar o pagamento.');
  reset role;
  perform public._t_igual('só a marca: o pagamento de antes continua em vigor', public._t_receb(v_pago), '1/1 500.00');
  perform public._t_como('financeiro');
  v_r := public.dar_baixa_sem_nota(v_parte, v_hoje, 'boleto', null);
  reset role;
  perform public._t_igual('pago em parte: o restante', v_r ->> 'valor', '300.00');
  perform public._t_igual('pago em parte: quitado', public._t_receb(v_parte), '2/2 500.00');
  perform public._t_como('financeiro');
  v_r := public.dar_baixa_sem_nota(v_acima, null, null, null);
  reset role;
  perform public._t_igual('pago acima do valor: saldo zero, só a marca', v_r ->> 'valor', '0.00');
  perform public._t_igual('pago acima do valor: pagamentos iguais', public._t_receb(v_acima), '1/1 600.00');
  perform public._t_como('financeiro');
  v_r := public.dar_baixa_sem_nota(v_antsem, v_hoje, 'transferencia_pix', null);
  reset role;
  perform public._t_igual('paga antes e ainda não pagou: o valor cheio', v_r ->> 'valor', '500.00');

  -- Invoice de empresa de fora e cliente mensal liberados também aceitam.
  v_inv := public._t_job(v_n + 31, v_cli, v_com, true, 'd30', 'invoice');
  v_men := public._t_job(v_n + 32, v_cli, v_com, true, 'd30');
  update public.jobs set faturamento_mensal = true where id = v_men;
  perform public._t_como('financeiro');
  perform public.dar_baixa_sem_nota(v_inv, v_hoje, 'transferencia_pix', null);
  perform public.dar_baixa_sem_nota(v_men, v_hoje, 'transferencia_pix', null);
  reset role;
  perform public._t_igual('invoice: baixa em vigor', public._t_baixas(v_inv), '1/1');
  perform public._t_igual('cliente mensal: baixa em vigor', public._t_baixas(v_men), '1/1');

  -- 5. Leitura (RLS): coordenação, comercial e financeiro veem; o executor não ---------------------------------------------
  foreach v_txt in array array['coordenacao', 'comercial', 'financeiro'] loop
    perform public._t_como(v_txt);
    perform public._t_igual(v_txt || ' lê a baixa', (select count(*)::text from public.baixas_sem_nota where id = v_baixa), '1');
    reset role;
  end loop;
  perform public._t_como('executor');
  perform public._t_igual('executor não lê a baixa', (select count(*)::text from public.baixas_sem_nota where id = v_baixa), '0');
  reset role;

  -- 6. Escrita direta: o app não insere, não altera e não apaga; o gatilho só deixa o estorno mudar -------------------------
  perform public._t_como('financeiro');
  perform public._t_erra(format('insert into public.baixas_sem_nota (job_id) values (%L)', v_naolib), '[42501]');
  perform public._t_erra(format('update public.baixas_sem_nota set motivo = ''x'' where id = %L', v_baixa), '[42501]');
  perform public._t_erra(format('delete from public.baixas_sem_nota where id = %L', v_baixa), '[42501]');
  reset role;
  perform public._t_como('coordenacao');
  perform public._t_erra(format('insert into public.baixas_sem_nota (job_id) values (%L)', v_naolib), '[42501]');
  perform public._t_erra(format('update public.baixas_sem_nota set motivo = ''x'' where id = %L', v_baixa), '[42501]');
  reset role;
  perform public._t_erra(format('update public.baixas_sem_nota set motivo = ''outro'' where id = %L', v_baixa),
    'Lançamento registrado não se altera: estorne e registre de novo.');
  perform public._t_erra(format('update public.baixas_sem_nota set recebimento_id = null where id = %L', v_baixa),
    'Lançamento registrado não se altera: estorne e registre de novo.');
  -- Uma em vigor por job, mesmo por fora das funções.
  perform public._t_erra(format('insert into public.baixas_sem_nota (job_id, criado_por) values (%L, %L)', v_a, v_fin), '[23505]');
  -- O pagamento é do próprio job.
  perform public._t_erra(format('insert into public.baixas_sem_nota (job_id, recebimento_id, criado_por) values (%L, %L, %L)',
    v_naolib, v_rec, v_fin), 'O recebimento da baixa precisa ser deste job e estar em vigor.');
  perform public._t_erra(format('insert into public.baixas_sem_nota (job_id, motivo, criado_por) values (%L, ''   '', %L)',
    v_naolib, v_fin), '[23514]');
  perform public._t_erra(format('insert into public.baixas_sem_nota (job_id, criado_por) values (%L, %L)', v_desf, v_fin),
    'A aprovação deste job foi desfeita.');

  -- 7. Estorno ---------------------------------------------------------------------------------------------------------------
  perform public._t_como('coordenacao');
  perform public._t_erra(format('select public.estornar_baixa_sem_nota(%L, ''   '')', v_baixa), 'Informe o motivo do estorno.');
  perform public._t_erra(format('select public.estornar_baixa_sem_nota(%L, null)', v_baixa), 'Informe o motivo do estorno.');
  perform public._t_erra(format('select public.estornar_baixa_sem_nota(%L, ''motivo'')', gen_random_uuid()), 'Baixa sem nota não encontrada.');
  perform public._t_erra('select public.estornar_baixa_sem_nota(null, ''motivo'')', 'Baixa sem nota não encontrada.');
  reset role;
  perform public._t_igual('as recusas não estornaram', public._t_baixas(v_a), '1/1');
  -- A coordenação estorna: a baixa e o pagamento dela, com o mesmo motivo.
  perform public._t_como('coordenacao');
  v_r := public.estornar_baixa_sem_nota(v_baixa, '  O cliente pediu a nota  ');
  reset role;
  perform public._t_igual('resposta: a baixa', v_r ->> 'baixa_id', v_baixa::text);
  perform public._t_igual('resposta: o job', v_r ->> 'job_id', v_a::text);
  perform public._t_igual('resposta: o pagamento foi estornado', v_r ->> 'recebimento_estornado', 'true');
  perform public._t_igual('baixa estornada', public._t_baixas(v_a), '0/1');
  perform public._t_igual('baixa estornada pela coordenação', (select (estornado_por = v_coord)::text from public.baixas_sem_nota where id = v_baixa), 'true');
  perform public._t_igual('motivo do estorno da baixa', (select motivo_estorno from public.baixas_sem_nota where id = v_baixa), 'O cliente pediu a nota');
  perform public._t_igual('pagamento estornado', public._t_receb(v_a), '0/1 0');
  perform public._t_igual('pagamento estornado pela coordenação', (select (estornado_por = v_coord)::text from public.recebimentos where id = v_rec), 'true');
  perform public._t_igual('mesmo motivo no pagamento', (select motivo_estorno from public.recebimentos where id = v_rec), 'O cliente pediu a nota');
  perform public._t_como('financeiro');
  perform public._t_erra(format('select public.estornar_baixa_sem_nota(%L, ''de novo'')', v_baixa), 'Esta baixa sem nota já foi estornada.');
  reset role;
  perform public._t_erra(format('update public.baixas_sem_nota set motivo_estorno = ''outro'' where id = %L', v_baixa),
    'Este lançamento já foi estornado.');
  -- Depois do estorno: baixa nova aceita; estornada pelo financeiro, a nota passa.
  perform public._t_como('financeiro');
  v_r := public.dar_baixa_sem_nota(v_a, v_hoje, 'transferencia_pix', null);
  reset role;
  perform public._t_igual('baixa nova depois do estorno', public._t_baixas(v_a), '1/2');
  perform public._t_igual('baixa nova: o valor cheio de novo', v_r ->> 'valor', '1000.00');
  perform public._t_como('financeiro');
  perform public.estornar_baixa_sem_nota((v_r ->> 'baixa_id')::uuid, 'engano');
  reset role;
  perform public._t_como('coordenacao');
  v_r := public.registrar_emissao(array[v_a], 'nf', 'T168-9004', v_hoje);
  reset role;
  perform public._t_igual('sem baixa em vigor, a nota passa', (v_r ->> 'documento_fiscal_id' is not null)::text, 'true');
  perform public._t_como('financeiro');
  perform public._t_erra(public._t_dar(v_a), 'Este job já tem nota emitida: estorne a nota antes.');
  reset role;
  -- Estornar a baixa que só pôs a marca não mexe nos pagamentos de antes.
  perform public._t_como('financeiro');
  v_r := public.estornar_baixa_sem_nota(v_baixa2, 'engano');
  reset role;
  perform public._t_igual('só a marca: nenhum pagamento estornado', v_r ->> 'recebimento_estornado', 'false');
  perform public._t_igual('só a marca: pagamentos iguais', public._t_receb(v_pago), '1/1 500.00');
  perform public._t_igual('só a marca: baixa estornada', public._t_baixas(v_pago), '0/1');
  -- Desfeita a baixa, o pagamento de antes volta a se estornar.
  perform public._t_como('financeiro');
  perform public.estornar_recebimento(v_rec2, 'valor errado');
  reset role;
  perform public._t_igual('sem baixa em vigor, o pagamento se estorna', public._t_receb(v_pago), '0/1 0');

  -- Estorno da baixa em job cancelado depois dela (é por onde a devolução começa): vale, e estorna o pagamento junto.
  v_canc := public._t_job(v_n + 41, v_cli, v_com);
  perform public._t_como('financeiro');
  v_r := public.dar_baixa_sem_nota(v_canc, v_hoje, 'transferencia_pix', null);
  reset role;
  update public.jobs set cancelado_em = now() where id = v_canc;
  perform public._t_como('coordenacao');
  perform public._t_erra(format('select public.estornar_recebimento(%L, ''devolução'')', (v_r ->> 'recebimento_id')::uuid),
    'Desfaça a baixa sem nota antes de estornar o pagamento.');
  v_r := public.estornar_baixa_sem_nota((v_r ->> 'baixa_id')::uuid, 'Job cancelado: devolver ao cliente');
  reset role;
  perform public._t_igual('cancelado: o pagamento da baixa foi estornado', v_r ->> 'recebimento_estornado', 'true');
  perform public._t_igual('cancelado: baixa estornada', public._t_baixas(v_canc), '0/1');
  perform public._t_igual('cancelado: nenhum pagamento em vigor', public._t_receb(v_canc), '0/1 0');
  perform public._t_igual('cancelado: o job continua cancelado', (select (cancelado_em is not null)::text from public.jobs where id = v_canc), 'true');
  perform public._t_como('financeiro');
  perform public._t_erra(public._t_dar(v_canc), 'Este job não está mais ativo.');
  reset role;

  -- 8. Auditoria ---------------------------------------------------------------------------------------------------------------
  perform public._t_igual('baixa auditada', (select (count(*) > 0)::text from public.auditoria
    where tabela = 'baixas_sem_nota' and registro_id = v_baixa::text and acao = 'insert'), 'true');
  perform public._t_igual('estorno auditado', (select (count(*) > 0)::text from public.auditoria
    where tabela = 'baixas_sem_nota' and registro_id = v_baixa::text and acao = 'update'), 'true');
  perform public._t_igual('contexto da baixa', (select (count(*) > 0)::text from public.auditoria
    where contexto like 'baixa sem nota do job %'), 'true');
  perform public._t_igual('contexto do estorno', (select (count(*) > 0)::text from public.auditoria
    where contexto like 'baixa sem nota estornada (job %'), 'true');

  set constraints all immediate;
end $teste$;

select 'tudo certo' as resultado;

rollback;
