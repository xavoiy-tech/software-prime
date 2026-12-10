-- Teste de comportamento do banco dos recebimentos (T-87, parte B) contra a HOMOLOGAÇÃO.
-- Tudo roda numa transação que termina em ROLLBACK: nada fica gravado.
--
--   npx supabase db query --remote=yunoqldzhsbqcoqgvmji -f scripts/testes-banco/recebimentos.sql
--
-- Usa as pessoas de teste `rls:*` (npm run rls:preparar). Cria como dono do banco clientes e jobs (em reais e em dólar,
-- antecipados, pessoa física, "sem emissão", valor zero, cancelado, com a aprovação desfeita) e confere: privilégios, quem
-- registra e estorna, cada recusa de registrar_recebimentos (valor, data, forma, moeda, cotação, job), tudo-ou-nada,
-- baixa de um grupo com uma cotação (valor em reais = round(valor * cotacao, 2)), recebimento ligado à nota em vigor
-- (R6), valor acima do saldo (R10), o aviso "Pagamento recebido: emitir nota" (R7: uma vez por job, nunca com nota
-- emitida, pessoa física, "sem emissão" ou valor zero), estorno (motivo, duplo, volta a registrar) e auditoria. Se algo
-- estiver errado, o script para com "FALHOU: ..."; se tudo passar, devolve "tudo certo".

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
-- Um item da lista de pagamentos e o comando de registrar (a lista, a data, a forma e a cotação como texto SQL).
create function public._t_it(p_job uuid, p_valor jsonb) returns jsonb language sql as $$
  select jsonb_build_object('job_id', p_job, 'valor', p_valor)
$$;
create function public._t_reg(p_itens jsonb, p_data text default 'current_date', p_forma text default 'boleto',
  p_cot text default 'null') returns text language sql as $$
  select format('select public.registrar_recebimentos(%L::jsonb, %s, %L, %s)', p_itens::text, p_data, p_forma, p_cot)
$$;
-- Avisos "faturar" do job: quantos (todos) e o texto de um deles.
create function public._t_faturar(p_job uuid) returns text language sql security definer set search_path = public as $$
  select count(*)::text from public.avisos where job_id = p_job and tipo = 'faturar'
$$;
create function public._t_texto_faturar(p_job uuid, p_pessoa uuid) returns text
language sql security definer set search_path = public as $$
  select coalesce(string_agg(texto, '|'), '-') from public.avisos
  where job_id = p_job and tipo = 'faturar' and pessoa_id = p_pessoa
$$;
-- Recebimentos do job: em vigor / total, e a soma em vigor.
create function public._t_receb(p_job uuid) returns text language sql security definer set search_path = public as $$
  select count(*) filter (where estornado_em is null)::text || '/' || count(*)::text || ' '
    || coalesce(sum(valor) filter (where estornado_em is null), 0)::text
  from public.recebimentos where job_id = p_job
$$;
grant execute on function public._t_uid(text), public._t_como(text), public._t_erra(text, text),
  public._t_igual(text, text, text), public._t_it(uuid, jsonb), public._t_reg(jsonb, text, text, text),
  public._t_faturar(uuid), public._t_texto_faturar(uuid, uuid), public._t_receb(uuid) to public;

-- Job num orçamento novo, na moeda dada, com a cópia congelada que o financeiro lê. Sem etapas.
create function public._t_job(
  p_numero integer, p_cli uuid, p_consultor uuid, p_liberado boolean default true, p_condicao text default 'd30',
  p_doc text default 'nf', p_tipo text default 'pj', p_valor text default '250.00', p_moeda text default 'BRL'
) returns uuid language plpgsql as $$
declare
  v_orc uuid := gen_random_uuid(); v_op uuid := gen_random_uuid(); v_job uuid := gen_random_uuid();
begin
  insert into public.orcamentos (id, numero_legado, cliente_id, moeda, consultor_id)
    values (v_orc, 'T87-' || v_orc, p_cli, p_moeda::public.moeda, p_consultor);
  insert into public.orcamento_opcoes (id, orcamento_id, moeda, numero) values (v_op, v_orc, p_moeda::public.moeda, 1);
  insert into public.jobs (id, orcamento_id, opcao_id, numero, orcamento_aprovado, liberado_em, liberado_por) values (
    v_job, v_orc, v_op, p_numero,
    jsonb_build_object('moeda', p_moeda, 'valor', p_valor,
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
  v_a uuid;  v_b uuid;  v_c uuid;  v_u1 uuid;  v_u2 uuid;  v_x uuid;  v_y uuid;
  v_ant uuid;  v_inv uuid;  v_pf uuid;  v_sem uuid;  v_zero uuid;  v_nota uuid;  v_d30 uuid;  v_antn uuid;
  v_cancel uuid;  v_desf uuid;
  v_ncom integer := cardinality(public.pessoas_por_perfil('{comercial}'));   -- quem recebe o aviso "faturar"
  v_r jsonb;
  v_rec uuid;
  v_f text;
  v_txt text;
  v_n integer := 998700;
begin
  select id into v_coord from public.pessoas where id_legado = 'rls:coordenacao';
  select id into v_com from public.pessoas where id_legado = 'rls:comercial';
  select id into v_fin from public.pessoas where id_legado = 'rls:financeiro';
  if v_coord is null or v_com is null or v_fin is null then
    raise exception 'FALHOU: pessoas de teste rls:* ausentes (npm run rls:preparar)';
  end if;

  -- 0. Privilégios ---------------------------------------------------------------------------------------------------
  foreach v_f in array array[
      'public.registrar_recebimentos(jsonb, date, text, numeric)', 'public.estornar_recebimento(uuid, text)'] loop
    perform public._t_igual('authenticated executa ' || v_f, has_function_privilege('authenticated', v_f, 'execute')::text, 'true');
    perform public._t_igual('anon não executa ' || v_f, has_function_privilege('anon', v_f, 'execute')::text, 'false');
    perform public._t_igual('service_role não executa ' || v_f, has_function_privilege('service_role', v_f, 'execute')::text, 'false');
  end loop;

  insert into public.clientes (id, nome, tipo) values (v_cli, 'T87 Cliente', 'pj');
  v_a := public._t_job(v_n + 1, v_cli, v_com, true, 'd30', 'nf', 'pj', '1000.00');
  v_b := public._t_job(v_n + 2, v_cli, v_com, true, 'd30', 'nf', 'pj', '500.00');
  v_c := public._t_job(v_n + 3, v_cli, v_com, true, 'd30', 'nf', 'pj', '300.00');

  -- 1. Quem pode (42501, antes de qualquer leitura): executor, login desativado e comercial ---------------------------
  foreach v_txt in array array['executor', 'inativo', 'comercial'] loop
    perform public._t_como(v_txt);
    perform public._t_erra(public._t_reg(jsonb_build_array(public._t_it(v_a, to_jsonb(10)))), '[42501]');
    perform public._t_erra(format('select public.estornar_recebimento(%L, ''motivo'')', v_a), '[42501]');
    reset role;
  end loop;

  -- 2. Recusas de registrar_recebimentos --------------------------------------------------------------------------------
  perform public._t_como('coordenacao');
  perform public._t_erra(public._t_reg('[]'::jsonb), 'Escolha ao menos um job.');
  perform public._t_erra(public._t_reg('{"job_id": 1}'::jsonb), 'Escolha ao menos um job.');
  perform public._t_erra(public._t_reg(jsonb_build_array(public._t_it(gen_random_uuid(), to_jsonb(10)))), 'Job não encontrado.');
  perform public._t_erra(public._t_reg(jsonb_build_array('{"job_id": "abc", "valor": 10}'::jsonb)), 'Job não encontrado.');
  perform public._t_erra(public._t_reg(jsonb_build_array(jsonb_build_object('job_id', v_a))), 'Informe o valor.');
  perform public._t_erra(public._t_reg(jsonb_build_array(public._t_it(v_a, to_jsonb('abc'::text)))), 'Valor inválido.');
  perform public._t_erra(public._t_reg(jsonb_build_array(public._t_it(v_a, to_jsonb(0)))), 'O valor precisa ser maior que zero.');
  perform public._t_erra(public._t_reg(jsonb_build_array(public._t_it(v_a, to_jsonb(-5)))), 'O valor precisa ser maior que zero.');
  perform public._t_erra(public._t_reg(jsonb_build_array(public._t_it(v_a, '1.005'::jsonb))), 'no máximo duas casas decimais');
  perform public._t_erra(public._t_reg(jsonb_build_array(public._t_it(v_a, to_jsonb(1000000000000)))), 'grande demais');
  perform public._t_erra(public._t_reg(jsonb_build_array(public._t_it(v_a, to_jsonb(10)), public._t_it(v_a, to_jsonb(20)))), 'Job repetido na lista.');
  perform public._t_erra(public._t_reg(jsonb_build_array(public._t_it(v_a, to_jsonb(10))), 'null'), 'Informe a data.');
  perform public._t_erra(public._t_reg(jsonb_build_array(public._t_it(v_a, to_jsonb(10))), 'current_date + 2'),
    'A data do pagamento não pode ser no futuro.');
  perform public._t_erra(public._t_reg(jsonb_build_array(public._t_it(v_a, to_jsonb(10))), 'current_date', '   '), 'Escolha a forma de pagamento.');
  perform public._t_erra(public._t_reg(jsonb_build_array(public._t_it(v_a, to_jsonb(10))), 'current_date', null), 'Escolha a forma de pagamento.');
  perform public._t_erra(public._t_reg(jsonb_build_array(public._t_it(v_a, to_jsonb(10))), 'current_date', 'nao-existe'), 'não está disponível para clientes');
  perform public._t_erra(public._t_reg(jsonb_build_array(public._t_it(v_a, to_jsonb(10))), 'current_date', 'pix'), 'não está disponível para clientes');
  -- Em reais não há cotação.
  perform public._t_erra(public._t_reg(jsonb_build_array(public._t_it(v_a, to_jsonb(10))), 'current_date', 'boleto', '5.2'),
    'Recebimento em reais não tem cotação.');
  reset role;

  -- Cancelado, desfeito, pessoa... e tudo-ou-nada: um job ruim no meio da lista não grava nenhum.
  v_cancel := public._t_job(v_n + 11, v_cli, v_com);
  update public.jobs set cancelado_em = now() where id = v_cancel;
  v_desf := public._t_job(v_n + 12, v_cli, v_com);
  update public.jobs set aprovacao_desfeita_em = now(), numero = null where id = v_desf;
  perform public._t_como('financeiro');
  perform public._t_erra(public._t_reg(jsonb_build_array(public._t_it(v_cancel, to_jsonb(10)))), 'Este job foi cancelado.');
  perform public._t_erra(public._t_reg(jsonb_build_array(public._t_it(v_desf, to_jsonb(10)))), 'Este job não está mais ativo.');
  perform public._t_erra(public._t_reg(jsonb_build_array(public._t_it(v_a, to_jsonb(10)), public._t_it(v_cancel, to_jsonb(10)))),
    'Este job foi cancelado.');
  reset role;

  -- Dólar: sem cotação, cotação com 5 casas, cotação zero, valor em reais zerado, moedas misturadas.
  v_u1 := public._t_job(v_n + 21, v_cli, v_com, true, 'd30', 'invoice', 'pj', '400.00', 'USD');
  v_u2 := public._t_job(v_n + 22, v_cli, v_com, true, 'd30', 'invoice', 'pj', '100.00', 'USD');
  perform public._t_como('coordenacao');
  perform public._t_erra(public._t_reg(jsonb_build_array(public._t_it(v_u1, to_jsonb(10)))), 'Informe a cotação.');
  perform public._t_erra(public._t_reg(jsonb_build_array(public._t_it(v_u1, to_jsonb(10))), 'current_date', 'boleto', '0'), 'Informe a cotação.');
  perform public._t_erra(public._t_reg(jsonb_build_array(public._t_it(v_u1, to_jsonb(10))), 'current_date', 'boleto', '5.12345'),
    'Use no máximo 4 casas decimais');
  perform public._t_erra(public._t_reg(jsonb_build_array(public._t_it(v_u1, to_jsonb(10))), 'current_date', 'boleto', '1000000'),
    'Cotação grande demais');
  perform public._t_erra(public._t_reg(jsonb_build_array(public._t_it(v_u1, to_jsonb(0.01))), 'current_date', 'boleto', '0.0001'),
    'O valor em reais ficou zerado');
  perform public._t_erra(public._t_reg(jsonb_build_array(public._t_it(v_u1, to_jsonb(10)), public._t_it(v_a, to_jsonb(10))), 'current_date', 'boleto', '5.2'),
    'Jobs em moedas diferentes não se baixam juntos.');
  reset role;
  perform public._t_igual('nada foi gravado pelas recusas',
    (select count(*)::text from public.recebimentos where job_id in (v_a, v_b, v_c, v_cancel, v_desf, v_u1, v_u2)), '0');

  -- 3. Em reais: um pagamento parcial e a baixa de um grupo ---------------------------------------------------------------
  perform public._t_como('coordenacao');
  v_r := public.registrar_recebimentos(jsonb_build_array(public._t_it(v_a, to_jsonb(400.5))), v_hoje, 'boleto');
  reset role;
  perform public._t_igual('um recebimento, nenhum aviso (não é antecipado)', jsonb_array_length(v_r -> 'recebimento_ids')::text
    || ' ' || (v_r ->> 'avisos_criados'), '1 0');
  perform public._t_igual('recebimento em reais gravado', (select concat_ws(' ', valor, moeda, data = v_hoje, forma_pagamento,
    cotacao is null, valor_brl is null, documento_fiscal_id is null, estornado_em is null, criado_por = v_coord)
    from public.recebimentos where id = (v_r -> 'recebimento_ids' ->> 0)::uuid), '400.50 BRL t boleto t t t t t');
  perform public._t_como('financeiro');
  v_r := public.registrar_recebimentos(jsonb_build_array(public._t_it(v_b, to_jsonb(500)), public._t_it(v_c, to_jsonb('300.00'::text))),
    v_hoje - 1, 'boleto');
  reset role;
  perform public._t_igual('a baixa gravou um por job, na ordem pedida', jsonb_array_length(v_r -> 'recebimento_ids')::text
    || ' ' || public._t_receb(v_b) || ' ' || public._t_receb(v_c), '2 1/1 500.00 1/1 300.00');
  perform public._t_igual('criado pelo financeiro, na data dada', (select concat_ws(' ', criado_por = v_fin, data = v_hoje - 1)
    from public.recebimentos where job_id = v_b), 't t');
  -- Acima do saldo é aceito (R10): o job de R$ 300 recebe R$ 350 a mais.
  perform public._t_como('coordenacao');
  perform public.registrar_recebimentos(jsonb_build_array(public._t_it(v_c, to_jsonb(350))), v_hoje, 'boleto');
  reset role;
  perform public._t_igual('acima do saldo, aceito', public._t_receb(v_c), '2/2 650.00');

  -- 4. Em dólar: uma cotação para o grupo, valor em reais calculado no banco (R4) ---------------------------------------------
  perform public._t_como('coordenacao');
  v_r := public.registrar_recebimentos(jsonb_build_array(public._t_it(v_u1, to_jsonb(400)), public._t_it(v_u2, '33.33'::jsonb)),
    v_hoje, 'boleto', 5.2);
  reset role;
  perform public._t_igual('dólar: valor, cotação e valor em reais', (select string_agg(concat_ws(' ', valor, moeda, cotacao, valor_brl), '|'
    order by valor) from public.recebimentos where job_id in (v_u1, v_u2)), '33.33 USD 5.2000 173.32|400.00 USD 5.2000 2080.00');
  -- Meio centavo para cima, como paraReais: US$ 1,00 × 5,0050 = R$ 5,01.
  v_x := public._t_job(v_n + 23, v_cli, v_com, true, 'd30', 'invoice', 'pj', '10.00', 'USD');
  perform public._t_como('financeiro');
  perform public.registrar_recebimentos(jsonb_build_array(public._t_it(v_x, to_jsonb(1))), v_hoje, 'boleto', 5.005);
  reset role;
  perform public._t_igual('arredondamento', (select valor_brl::text from public.recebimentos where job_id = v_x), '5.01');

  -- 5. Nota em vigor (R6): o recebimento aponta para ela; estornada, deixa de apontar -----------------------------------------
  v_y := public._t_job(v_n + 31, v_cli, v_com, true, 'd30', 'nf', 'pj', '200.00');
  perform public._t_como('coordenacao');
  v_r := public.registrar_emissao(array[v_y], 'nf', 'T87-9001', v_hoje, v_hoje + 30);
  perform public.registrar_recebimentos(jsonb_build_array(public._t_it(v_y, to_jsonb(50))), v_hoje, 'boleto');
  v_nota := (v_r ->> 'documento_fiscal_id')::uuid;
  reset role;
  perform public._t_igual('aponta para a nota em vigor', (select (documento_fiscal_id = v_nota)::text from public.recebimentos
    where job_id = v_y), 'true');
  perform public._t_como('financeiro');
  perform public.estornar_nota(v_nota, 'teste');
  perform public.registrar_recebimentos(jsonb_build_array(public._t_it(v_y, to_jsonb(60))), v_hoje, 'boleto');
  reset role;
  perform public._t_igual('o antigo segue na nota estornada; o novo não aponta para nota nenhuma',
    (select string_agg((documento_fiscal_id is not distinct from v_nota)::text || '/' || (documento_fiscal_id is null)::text, ' ' order by valor)
     from public.recebimentos where job_id = v_y), 'true/false false/true');
  perform public._t_igual('o job soma os dois (o recebido é do job, não da nota)', public._t_receb(v_y), '2/2 110.00');

  -- 6. O aviso "Pagamento recebido: emitir nota" (R7) -----------------------------------------------------------------------------
  v_ant := public._t_job(v_n + 41, v_cli, v_com, false, 'avista', 'nf', 'pj', '1000.00');
  v_inv := public._t_job(v_n + 42, v_cli, v_com, false, 'avista', 'invoice', 'pj', '1000.00');
  v_pf := public._t_job(v_n + 43, v_cli, v_com, false, 'avista', 'nf', 'pf', '1000.00');
  v_sem := public._t_job(v_n + 44, v_cli, v_com, false, 'avista', 'sem', 'pj', '1000.00');
  v_zero := public._t_job(v_n + 45, v_cli, v_com, false, 'avista', 'nf', 'pj', '0.00');
  v_d30 := public._t_job(v_n + 46, v_cli, v_com, false, 'd30', 'nf', 'pj', '1000.00');
  v_antn := public._t_job(v_n + 47, v_cli, v_com, false, 'avista', 'nf', 'pj', '1000.00');
  perform public._t_como('financeiro');
  v_r := public.registrar_recebimentos(jsonb_build_array(public._t_it(v_ant, to_jsonb(400))), v_hoje, 'boleto');
  perform public._t_igual('antecipado com nota: um aviso por pessoa do comercial', (v_r ->> 'avisos_criados') || ' ' || public._t_faturar(v_ant),
    v_ncom || ' ' || v_ncom);
  reset role;
  perform public._t_igual('texto da nota fiscal', public._t_texto_faturar(v_ant, v_com), 'Pagamento recebido: emitir nota fiscal');
  perform public._t_igual('aviso sem dinheiro', (select (valor is null)::text from public.avisos
    where job_id = v_ant and tipo = 'faturar' and pessoa_id = v_com), 'true');
  -- Segunda parcela: não avisa de novo. Estorno e novo pagamento: também não.
  perform public._t_como('coordenacao');
  v_r := public.registrar_recebimentos(jsonb_build_array(public._t_it(v_ant, to_jsonb(600))), v_hoje, 'boleto');
  perform public._t_igual('segunda parcela: nenhum aviso novo', (v_r ->> 'avisos_criados') || ' ' || public._t_faturar(v_ant), '0 ' || v_ncom);
  v_rec := (v_r -> 'recebimento_ids' ->> 0)::uuid;
  perform public.estornar_recebimento(v_rec, 'valor errado');
  v_r := public.registrar_recebimentos(jsonb_build_array(public._t_it(v_ant, to_jsonb(600))), v_hoje, 'boleto');
  perform public._t_igual('estorno e novo pagamento: nenhum aviso novo', (v_r ->> 'avisos_criados') || ' ' || public._t_faturar(v_ant), '0 ' || v_ncom);
  reset role;
  -- Aviso já lido continua valendo como aviso feito.
  update public.avisos set lido_em = now() where job_id = v_ant and tipo = 'faturar';
  perform public._t_como('coordenacao');
  v_r := public.registrar_recebimentos(jsonb_build_array(public._t_it(v_ant, to_jsonb(10))), v_hoje, 'boleto');
  reset role;
  perform public._t_igual('aviso lido: não repete', (v_r ->> 'avisos_criados') || ' ' || public._t_faturar(v_ant), '0 ' || v_ncom);
  -- Invoice.
  perform public._t_como('coordenacao');
  v_r := public.registrar_recebimentos(jsonb_build_array(public._t_it(v_inv, to_jsonb(100))), v_hoje, 'boleto');
  reset role;
  perform public._t_igual('texto da invoice', public._t_texto_faturar(v_inv, v_com), 'Pagamento recebido: emitir invoice');
  -- Sem aviso: pessoa física, "sem emissão", valor zero, cliente que não paga adiantado.
  perform public._t_como('coordenacao');
  v_r := public.registrar_recebimentos(jsonb_build_array(public._t_it(v_pf, to_jsonb(100)), public._t_it(v_sem, to_jsonb(100)),
    public._t_it(v_zero, to_jsonb(100)), public._t_it(v_d30, to_jsonb(100))), v_hoje, 'boleto');
  reset role;
  perform public._t_igual('sem aviso: PF, sem emissão, valor zero e não antecipado', (v_r ->> 'avisos_criados') || ' ' || public._t_faturar(v_pf)
    || public._t_faturar(v_sem) || public._t_faturar(v_zero) || public._t_faturar(v_d30), '0 0000');
  -- Job que já tem aviso "faturar" (de outra origem): não avisa.
  insert into public.avisos (pessoa_id, tipo, job_id, texto) values (v_com, 'faturar', v_antn, 'Aviso que já existia');
  perform public._t_como('coordenacao');
  v_r := public.registrar_recebimentos(jsonb_build_array(public._t_it(v_antn, to_jsonb(100))), v_hoje, 'boleto');
  reset role;
  perform public._t_igual('já avisado de outra origem: não avisa', (v_r ->> 'avisos_criados') || ' ' || public._t_faturar(v_antn), '0 1');
  -- Antecipado com nota já emitida: não avisa, e o recebimento aponta para a nota.
  v_x := public._t_job(v_n + 48, v_cli, v_com, false, 'avista', 'nf', 'pj', '1000.00');
  insert into public.recebimentos (job_id, valor, moeda, data, forma_pagamento) values (v_x, 100, 'BRL', v_hoje, 'boleto');
  perform public._t_como('coordenacao');
  v_r := public.registrar_emissao(array[v_x], 'nf', 'T87-9002', v_hoje);
  v_nota := (v_r ->> 'documento_fiscal_id')::uuid;
  v_r := public.registrar_recebimentos(jsonb_build_array(public._t_it(v_x, to_jsonb(200))), v_hoje, 'boleto');
  reset role;
  perform public._t_igual('nota emitida: não avisa', (v_r ->> 'avisos_criados') || ' ' || public._t_faturar(v_x), '0 0');
  perform public._t_igual('e o recebimento novo aponta para a nota', (select (documento_fiscal_id = v_nota)::text
    from public.recebimentos where id = (v_r -> 'recebimento_ids' ->> 0)::uuid), 'true');

  -- 7. Estorno -------------------------------------------------------------------------------------------------------------------
  perform public._t_como('coordenacao');
  v_r := public.registrar_recebimentos(jsonb_build_array(public._t_it(v_a, to_jsonb(100))), v_hoje, 'boleto');
  v_rec := (v_r -> 'recebimento_ids' ->> 0)::uuid;
  perform public._t_erra(format('select public.estornar_recebimento(%L, ''   '')', v_rec), 'Informe o motivo do estorno.');
  perform public._t_erra(format('select public.estornar_recebimento(%L, null)', v_rec), 'Informe o motivo do estorno.');
  perform public._t_erra(format('select public.estornar_recebimento(%L, ''motivo'')', gen_random_uuid()), 'Recebimento não encontrado.');
  perform public._t_erra('select public.estornar_recebimento(null, ''motivo'')', 'Recebimento não encontrado.');
  reset role;
  perform public._t_igual('recusas não estornaram', public._t_receb(v_a), '2/2 500.50');
  perform public._t_como('financeiro');
  v_r := public.estornar_recebimento(v_rec, '  digitei o valor errado  ');
  reset role;
  perform public._t_igual('resposta do estorno', (v_r ->> 'recebimento_id') || ' ' || (v_r ->> 'job_id'), v_rec || ' ' || v_a);
  perform public._t_igual('estornado, com quem e o motivo', (select concat_ws(' ', estornado_em is not null, estornado_por = v_fin, motivo_estorno)
    from public.recebimentos where id = v_rec), 't t digitei o valor errado');
  perform public._t_igual('o saldo volta: só o outro conta', public._t_receb(v_a), '1/2 400.50');
  perform public._t_como('coordenacao');
  perform public._t_erra(format('select public.estornar_recebimento(%L, ''de novo'')', v_rec), 'Este recebimento já foi estornado.');
  -- Estorno em job que já tem a nota emitida e em dólar também valem; registrar de novo depois do estorno vale.
  perform public.registrar_recebimentos(jsonb_build_array(public._t_it(v_a, to_jsonb(100))), v_hoje, 'boleto');
  reset role;
  perform public._t_igual('registrar de novo', public._t_receb(v_a), '2/3 500.50');
  -- O que foi estornado não se altera por outro caminho (gatilho da T-83).
  perform public._t_erra(format('update public.recebimentos set valor = 1 where id = %L', v_rec), 'Este lançamento já foi estornado.');

  -- 8. Desfazer a aprovação com recebimento em vigor recusa (T-84 R12) ------------------------------------------------------------
  v_x := public._t_job(v_n + 51, v_cli, v_coord, false);
  perform public._t_como('coordenacao');
  v_r := public.registrar_recebimentos(jsonb_build_array(public._t_it(v_x, to_jsonb(10))), v_hoje, 'boleto');
  perform public._t_erra(format('select public.desfazer_aprovacao(%L)', v_x),
    'Este job já tem lançamento financeiro: estorne antes de desfazer a aprovação.');
  perform public.estornar_recebimento((v_r -> 'recebimento_ids' ->> 0)::uuid, 'teste');
  perform public.desfazer_aprovacao(v_x);
  reset role;

  -- 9. Auditoria -------------------------------------------------------------------------------------------------------------------
  perform public._t_igual('registro e estorno auditados', (select (count(distinct contexto) >= 2)::text
    from public.auditoria where contexto like 'recebimento:%'), 'true');

  set constraints all immediate;
end $teste$;

select 'tudo certo' as resultado;

rollback;
