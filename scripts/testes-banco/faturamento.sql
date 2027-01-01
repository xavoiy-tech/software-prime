-- Teste de comportamento do banco do faturamento (T-86, parte B) contra o banco descartável do CI (npm run teste:banco).
-- Tudo roda numa transação que termina em ROLLBACK: nada fica gravado.
--
--   npx supabase db query -f scripts/testes-banco/faturamento.sql
--
-- Usa as pessoas de teste `rls:*` (npm run rls:preparar). Cria como dono do banco clientes e jobs (em reais e em dólar,
-- liberados ou não, pessoa física, "sem emissão", antecipado, com a aprovação desfeita) e confere: privilégios, quem
-- emite, anexa o PDF, registra e resolve pendência e quem estorna, cada recusa de registrar_emissao (R1, R4, R6),
-- valor da nota = soma dos jobs, recebimentos ligados à nota (R8), aviso "nota" ao financeiro (R9), número repetido
-- (D10), estorno e nova emissão, pendência que substitui a aberta (D2), PDF, auditoria e o imposto gravado em cada
-- vínculo (T-197: soma ao centavo, invoice, nota antiga, mudança do imposto padrão). Se algo estiver errado, o
-- script para com "FALHOU: ..."; se tudo passar, devolve "tudo certo".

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
-- Quantos avisos de um tipo o job tem para a pessoa; texto do aviso "nota".
create function public._t_avisos(p_job uuid, p_tipo text, p_pessoa uuid) returns text
language sql security definer set search_path = public as $$
  select count(*)::text from public.avisos where job_id = p_job and tipo::text = p_tipo and pessoa_id = p_pessoa
$$;
create function public._t_texto_nota(p_job uuid, p_pessoa uuid) returns text
language sql security definer set search_path = public as $$
  select coalesce(string_agg(texto, '|'), '-') from public.avisos
  where job_id = p_job and tipo = 'nota' and pessoa_id = p_pessoa
$$;
-- A nota em vigor do job (número) ou "-".
create function public._t_nota_do_job(p_job uuid) returns text
language sql security definer set search_path = public as $$
  select coalesce(string_agg(d.numero, ',' order by d.numero), '-')
  from public.documento_fiscal_jobs v join public.documentos_fiscais d on d.id = v.documento_fiscal_id
  where v.job_id = p_job and d.estornado_em is null
$$;
-- Pendências do job: abertas e total.
create function public._t_pendencias(p_job uuid) returns text
language sql security definer set search_path = public as $$
  select count(*) filter (where resolvida_em is null)::text || '/' || count(*)::text
  from public.pendencias_faturamento where job_id = p_job
$$;
-- T-197: o imposto de cada vínculo da nota, em ordem de id do job ("nulo" = nota de antes da T-197).
create function public._t_impostos(p_nota uuid) returns text
language sql security definer set search_path = public as $$
  select coalesce(string_agg(coalesce(v.imposto::text, 'nulo'), ',' order by v.job_id), '-')
  from public.documento_fiscal_jobs v where v.documento_fiscal_id = p_nota
$$;
-- T-197: a soma dos impostos da nota e se cada um fica entre zero e o valor do vínculo ("36.81 t").
create function public._t_soma_impostos(p_nota uuid) returns text
language sql security definer set search_path = public as $$
  select concat_ws(' ', sum(v.imposto), bool_and(v.imposto >= 0 and v.imposto <= v.valor))
  from public.documento_fiscal_jobs v where v.documento_fiscal_id = p_nota
$$;
grant execute on function public._t_uid(text), public._t_como(text), public._t_erra(text, text),
  public._t_igual(text, text, text), public._t_impostos(uuid), public._t_soma_impostos(uuid), public._t_avisos(uuid, text, uuid), public._t_texto_nota(uuid, uuid),
  public._t_nota_do_job(uuid), public._t_pendencias(uuid) to public;

-- Job num orçamento novo, na moeda dada, com a cópia congelada que a emissão lê. Sem etapas (a emissão não olha etapa).
create function public._t_job(
  p_numero integer, p_cli uuid, p_consultor uuid, p_liberado boolean default true, p_condicao text default 'd30',
  p_doc text default 'nf', p_tipo text default 'pj', p_valor text default '250.00', p_moeda text default 'BRL'
) returns uuid language plpgsql as $$
declare
  v_orc uuid := gen_random_uuid(); v_op uuid := gen_random_uuid(); v_job uuid := gen_random_uuid();
begin
  insert into public.orcamentos (id, numero_legado, cliente_id, moeda, consultor_id)
    values (v_orc, 'T86-' || v_orc, p_cli, p_moeda::public.moeda, p_consultor);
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
  v_coord uuid;  v_com uuid;  v_fin uuid;  v_exec uuid;
  v_cli uuid := gen_random_uuid();
  v_cli2 uuid := gen_random_uuid();
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  v_a uuid;  v_b uuid;  v_c uuid;  v_d uuid;  v_u uuid;  v_x uuid;  v_m1 uuid;  v_m2 uuid;  v_m3 uuid;
  v_ant uuid;  v_o uuid;  v_cancel uuid;  v_desf uuid;
  v_nfin integer := cardinality(public.pessoas_por_perfil('{financeiro}'));   -- quem recebe o aviso "nota"
  v_r jsonb;
  v_nota uuid;
  v_nota2 uuid;
  v_antiga uuid;
  v_ids uuid[];
  v_f text;
  v_txt text;
  v_n integer := 998600;
  v_venc date := v_hoje + 30;
begin
  select id into v_coord from public.pessoas where id_legado = 'rls:coordenacao';
  select id into v_com from public.pessoas where id_legado = 'rls:comercial';
  select id into v_fin from public.pessoas where id_legado = 'rls:financeiro';
  select id into v_exec from public.pessoas where id_legado = 'rls:executor';
  if v_coord is null or v_com is null or v_fin is null or v_exec is null then
    raise exception 'FALHOU: pessoas de teste rls:* ausentes (npm run rls:preparar)';
  end if;

  -- 0. Privilégios ---------------------------------------------------------------------------------------------------
  foreach v_f in array array[
      'public.registrar_emissao(uuid[], public.tipo_nota, text, date, date, text, text, smallint)',
      'public.registrar_pendencia(uuid[], public.pendencia_faturamento, text)', 'public.resolver_pendencia(uuid[])',
      'public.estornar_nota(uuid, text)', 'public.anexar_pdf_nota(uuid, text)'] loop
    perform public._t_igual('authenticated executa ' || v_f, has_function_privilege('authenticated', v_f, 'execute')::text, 'true');
    perform public._t_igual('anon não executa ' || v_f, has_function_privilege('anon', v_f, 'execute')::text, 'false');
    perform public._t_igual('service_role não executa ' || v_f, has_function_privilege('service_role', v_f, 'execute')::text, 'false');
  end loop;
  v_f := 'public.faturamento_job(uuid)';
  perform public._t_igual('interna sem grant', (has_function_privilege('authenticated', v_f, 'execute')
    or has_function_privilege('anon', v_f, 'execute') or has_function_privilege('service_role', v_f, 'execute'))::text, 'false');

  insert into public.clientes (id, nome, tipo) values (v_cli, 'T86 Cliente', 'pj'), (v_cli2, 'T86 Outro Cliente', 'pj');

  v_a := public._t_job(v_n + 1, v_cli, v_com);    -- liberado, nota, reais
  v_b := public._t_job(v_n + 2, v_cli, v_com);    -- liberado, nota, reais
  v_c := public._t_job(v_n + 3, v_cli, v_com);    -- liberado, nota, reais

  -- 1. Quem pode (42501, antes de qualquer leitura) ---------------------------------------------------------------------
  foreach v_txt in array array['executor', 'inativo'] loop
    perform public._t_como(v_txt);
    perform public._t_erra(format('select public.registrar_emissao(array[%L]::uuid[], ''nf'', ''X'', current_date)', v_a), '[42501]');
    perform public._t_erra(format('select public.registrar_pendencia(array[%L]::uuid[], ''pc'')', v_a), '[42501]');
    perform public._t_erra(format('select public.resolver_pendencia(array[%L]::uuid[])', v_a), '[42501]');
    perform public._t_erra(format('select public.anexar_pdf_nota(%L, ''2026/x.pdf'')', v_a), '[42501]');
    perform public._t_erra(format('select public.estornar_nota(%L, ''motivo'')', v_a), '[42501]');
    reset role;
  end loop;
  perform public._t_como('comercial');
  perform public._t_erra(format('select public.estornar_nota(%L, ''motivo'')', v_a), '[42501]');
  reset role;

  -- 2. Recusas de registrar_emissao -----------------------------------------------------------------------------------
  perform public._t_como('comercial');
  perform public._t_erra('select public.registrar_emissao(array[]::uuid[], ''nf'', ''X'', current_date)', 'Escolha ao menos um job');
  perform public._t_erra(format('select public.registrar_emissao(array[%L]::uuid[], null, ''X'', current_date)', v_a),
    'Escolha se é nota fiscal ou invoice.');
  perform public._t_erra(format('select public.registrar_emissao(array[%L]::uuid[], ''nf'', ''   '', current_date)', v_a),
    'Informe o número da nota/fatura');
  perform public._t_erra(format('select public.registrar_emissao(array[%L]::uuid[], ''nf'', ''X'', null)', v_a),
    'Informe a data de emissão');
  perform public._t_erra(format('select public.registrar_emissao(array[%L]::uuid[], ''nf'', ''X'', current_date, current_date - 1)', v_a),
    'O vencimento não pode ser anterior à data de emissão.');
  perform public._t_erra(format('select public.registrar_emissao(array[%L]::uuid[], ''nf'', ''X'', current_date, null, null, ''nota.txt'')', v_a),
    'O arquivo da nota precisa ser um PDF.');
  perform public._t_erra(format('select public.registrar_emissao(array[%L]::uuid[], ''nf'', ''X'', current_date, null, null, ''../nota.pdf'')', v_a),
    'O arquivo da nota precisa ser um PDF.');
  perform public._t_erra(format('select public.registrar_emissao(array[%L]::uuid[], ''nf'', ''X'', current_date)',
    gen_random_uuid()), 'Job não encontrado.');
  reset role;

  -- Não liberado, pessoa física, sem emissão, valor zero, tipo errado, desfeito, cancelado.
  v_x := public._t_job(v_n + 11, v_cli, v_com, false);
  v_o := public._t_job(v_n + 12, v_cli, v_com, true, 'd30', 'nf', 'pf');
  v_d := public._t_job(v_n + 13, v_cli, v_com, true, 'd30', 'sem');
  v_u := public._t_job(v_n + 14, v_cli, v_com, true, 'd30', 'nf', 'pj', '0.00');
  perform public._t_como('comercial');
  perform public._t_erra(format('select public.registrar_emissao(array[%L]::uuid[], ''nf'', ''X'', current_date)', v_x),
    'ainda não foi liberado ao cliente');
  perform public._t_erra(format('select public.registrar_emissao(array[%L]::uuid[], ''nf'', ''X'', current_date)', v_o),
    'Pessoa física não tem emissão');
  perform public._t_erra(format('select public.registrar_emissao(array[%L]::uuid[], ''nf'', ''X'', current_date)', v_d),
    'sem emissão de nota fiscal ou invoice');
  perform public._t_erra(format('select public.registrar_emissao(array[%L]::uuid[], ''nf'', ''X'', current_date)', v_u),
    'não tem valor a faturar');
  perform public._t_erra(format('select public.registrar_emissao(array[%L]::uuid[], ''invoice'', ''X'', current_date)', v_a),
    'O tipo da nota não confere com o documento fiscal do job.');
  reset role;
  v_x := public._t_job(v_n + 15, v_cli, v_com);
  update public.jobs set cancelado_em = now() where id = v_x;
  v_cancel := v_x;
  v_o := public._t_job(v_n + 16, v_cli, v_com);
  update public.jobs set aprovacao_desfeita_em = now(), numero = null where id = v_o;
  v_desf := v_o;
  perform public._t_como('comercial');
  perform public._t_erra(format('select public.registrar_emissao(array[%L]::uuid[], ''nf'', ''X'', current_date)', v_x),
    'Este job foi cancelado.');
  perform public._t_erra(format('select public.registrar_emissao(array[%L]::uuid[], ''nf'', ''X'', current_date)', v_o),
    'Este job não está mais ativo.');
  reset role;

  -- Antecipado: só depois do primeiro recebimento em vigor (R1, bug 21).
  v_ant := public._t_job(v_n + 17, v_cli, v_com, false, 'avista');
  perform public._t_como('comercial');
  perform public._t_erra(format('select public.registrar_emissao(array[%L]::uuid[], ''nf'', ''X'', current_date)', v_ant),
    'só recebe a nota depois do primeiro pagamento');
  reset role;

  -- Pendência aberta impede (R6); clientes diferentes não se misturam (R4).
  perform public._t_como('comercial');
  perform public.registrar_pendencia(array[v_c], 'pc');
  perform public._t_erra(format('select public.registrar_emissao(array[%L]::uuid[], ''nf'', ''X'', current_date)', v_c),
    'Há pendência registrada: clique em “Pendência resolvida” antes de emitir');
  perform public.resolver_pendencia(array[v_c]);
  reset role;
  v_x := public._t_job(v_n + 21, v_cli2, v_com);
  v_u := public._t_job(v_n + 22, v_cli, v_com, true, 'd30', 'invoice', 'pj', '400.00');
  perform public._t_como('comercial');
  perform public._t_erra(format('select public.registrar_emissao(array[%L, %L]::uuid[], ''nf'', ''X'', current_date)', v_a, v_x),
    'Jobs de clientes diferentes não entram na mesma nota');
  perform public._t_erra(format('select public.registrar_emissao(array[%L]::uuid[], ''nf'', ''X'', current_date)', v_u),
    'O tipo da nota não confere com o documento fiscal do job.');
  reset role;
  perform public._t_igual('nada foi gravado pelas recusas',
    (select count(*)::text from public.documentos_fiscais where cliente_id in (v_cli, v_cli2)), '0');

  -- 3. Emissão pelo comercial: a nota, o vínculo, o aviso ao financeiro (R9) ------------------------------------------------
  perform public._t_como('comercial');
  v_r := public.registrar_emissao(array[v_a], 'nf', '  1001  ', v_hoje, v_venc, 'Tradução de documentos', null);
  reset role;
  v_nota := (v_r ->> 'documento_fiscal_id')::uuid;
  perform public._t_igual('resposta', (v_r ->> 'valor') || ' ' || (v_r ->> 'moeda') || ' ' || (v_r ->> 'avisos_criados')
    || ' ' || (v_r ->> 'recebimentos_ligados'), '250.00 BRL ' || v_nfin || ' 0');
  perform public._t_igual('nota gravada', (select concat_ws(' ', d.numero, d.tipo, d.valor, d.moeda, d.emissao = v_hoje,
    d.vencimento = v_venc, d.descricao, d.pdf_path is null, d.estornado_em is null, d.criado_por = v_com, d.cliente_id = v_cli)
    from public.documentos_fiscais d where d.id = v_nota), '1001 nf 250.00 BRL t t Tradução de documentos t t t t');
  perform public._t_igual('vínculo com o valor do job', (select concat_ws(' ', v.valor, v.moeda)
    from public.documento_fiscal_jobs v where v.documento_fiscal_id = v_nota and v.job_id = v_a), '250.00 BRL');
  perform public._t_igual('o job tem a nota', public._t_nota_do_job(v_a), '1001');
  perform public._t_igual('aviso ao financeiro', public._t_texto_nota(v_a, v_fin),
    'Nota 1001 emitida · vencimento ' || to_char(v_venc, 'DD/MM/YYYY'));
  perform public._t_igual('nenhum aviso à coordenação', public._t_avisos(v_a, 'nota', v_coord), '0');
  perform public._t_igual('nem a quem emitiu', public._t_avisos(v_a, 'nota', v_com), '0');
  perform public._t_igual('aviso sem dinheiro', (select (valor is null)::text || ' ' || (dados ->> 'numero')
    from public.avisos where job_id = v_a and tipo = 'nota' and pessoa_id = v_fin), 'true 1001');

  -- Já tem nota; número repetido do mesmo tipo (D10).
  perform public._t_como('comercial');
  perform public._t_erra(format('select public.registrar_emissao(array[%L]::uuid[], ''nf'', ''1002'', current_date)', v_a),
    'Este job já tem nota emitida');
  perform public._t_erra(format('select public.registrar_emissao(array[%L]::uuid[], ''nf'', ''1001'', current_date)', v_b),
    'Já existe nota com este número.');
  reset role;

  -- O financeiro emite sem aviso (R9); vencimento e descrição são opcionais; PDF opcional.
  perform public._t_como('financeiro');
  v_r := public.registrar_emissao(array[v_b], 'nf', '1002', v_hoje);
  reset role;
  perform public._t_igual('financeiro: nenhum aviso', (v_r ->> 'avisos_criados') || ' ' || public._t_avisos(v_b, 'nota', v_fin), '0 0');
  perform public._t_igual('sem vencimento nem descrição', (select concat_ws(' ', vencimento is null, descricao is null)
    from public.documentos_fiscais where id = (v_r ->> 'documento_fiscal_id')::uuid), 't t');

  -- Coordenação, com PDF e com um aviso sem vencimento.
  perform public._t_como('coordenacao');
  v_r := public.registrar_emissao(array[v_c], 'nf', '1003', v_hoje, null, '   ', '2026/teste-t86.pdf');
  reset role;
  perform public._t_igual('descrição em branco vira nula e o PDF fica', (select concat_ws(' ', descricao is null, pdf_path)
    from public.documentos_fiscais where id = (v_r ->> 'documento_fiscal_id')::uuid), 't 2026/teste-t86.pdf');
  perform public._t_igual('aviso sem vencimento', public._t_texto_nota(v_c, v_fin), 'Nota 1003 emitida');

  -- 4. Nota do mês: três jobs, a soma, uma nota só (R4) ------------------------------------------------------------------
  v_m1 := public._t_job(v_n + 31, v_cli2, v_com, true, 'mensal', 'nf', 'pj', '100.10');
  v_m2 := public._t_job(v_n + 32, v_cli2, v_com, true, 'mensal', 'nf', 'pj', '200.20');
  v_m3 := public._t_job(v_n + 33, v_cli2, v_com, true, 'mensal', 'nf', 'pj', '50.05');
  insert into public.avisos (pessoa_id, tipo, job_id, texto)
    values (v_com, 'faturar', v_m1, 'Liberado ao cliente: entra na nota do mês'),
           (v_com, 'faturar', v_x, 'Aviso de outro job: continua não lido');
  perform public._t_como('comercial');
  v_r := public.registrar_emissao(array[v_m3, v_m1, v_m2, v_m1], 'nf', '2001', v_hoje, v_venc);
  reset role;
  v_nota := (v_r ->> 'documento_fiscal_id')::uuid;
  perform public._t_igual('soma dos três (job repetido na lista conta uma vez)', (v_r ->> 'valor'), '350.35');
  perform public._t_igual('o aviso "faturar" do job emitido foi lido; o de outro job não', (select string_agg((lido_em is not null)::text, ',' order by (job_id = v_m1) desc)
    from public.avisos where tipo = 'faturar' and job_id in (v_m1, v_x) and pessoa_id = v_com), 'true,false');
  perform public._t_igual('um vínculo por job, com o valor de cada um', (select string_agg(v.valor::text, ',' order by v.valor)
    from public.documento_fiscal_jobs v where v.documento_fiscal_id = v_nota), '50.05,100.10,200.20');
  perform public._t_igual('vínculos somam a nota', (select (sum(v.valor) = d.valor)::text
    from public.documento_fiscal_jobs v join public.documentos_fiscais d on d.id = v.documento_fiscal_id
    where d.id = v_nota group by d.valor), 'true');
  perform public._t_igual('um aviso só, no primeiro job da lista', public._t_avisos(v_m3, 'nota', v_fin)
    || public._t_avisos(v_m1, 'nota', v_fin) || public._t_avisos(v_m2, 'nota', v_fin), '100');
  perform public._t_igual('o aviso lista os jobs', (select jsonb_array_length(dados -> 'job_ids')::text
    from public.avisos where job_id = v_m3 and tipo = 'nota' and pessoa_id = v_fin), '3');

  -- Nota do mês com um job ainda não liberado no meio: recusa tudo.
  v_x := public._t_job(v_n + 34, v_cli2, v_com, true, 'mensal');
  v_o := public._t_job(v_n + 35, v_cli2, v_com, false, 'mensal');
  perform public._t_como('comercial');
  perform public._t_erra(format('select public.registrar_emissao(array[%L, %L]::uuid[], ''nf'', ''2002'', current_date)', v_x, v_o),
    'ainda não foi liberado ao cliente');
  reset role;
  perform public._t_igual('nenhum dos dois ganhou nota', public._t_nota_do_job(v_x) || public._t_nota_do_job(v_o), '--');

  -- Invoice (documento do job), outro número do mesmo tipo e tipos diferentes (nf 1001 × invoice 1001).
  perform public._t_como('comercial');
  v_r := public.registrar_emissao(array[v_u], 'invoice', '1001', v_hoje);
  reset role;
  perform public._t_igual('invoice em reais', (v_r ->> 'valor') || ' ' || (v_r ->> 'moeda'), '400.00 BRL');

  -- 5. Antecipado: pago antes da nota; o recebimento passa a apontar para a nota (R8) -------------------------------------
  v_ant := public._t_job(v_n + 41, v_cli, v_com, false, 'avista');
  -- Só um recebimento estornado: ainda não vale como pagamento.
  insert into public.recebimentos (job_id, valor, moeda, data, forma_pagamento, estornado_em, estornado_por, motivo_estorno)
    values (v_ant, 5, 'BRL', v_hoje, 'boleto', now(), v_coord, 'teste');
  perform public._t_como('comercial');
  perform public._t_erra(format('select public.registrar_emissao(array[%L]::uuid[], ''nf'', ''3001'', current_date)', v_ant),
    'só recebe a nota depois do primeiro pagamento');
  reset role;
  insert into public.recebimentos (job_id, valor, moeda, data, forma_pagamento)
    values (v_ant, 100, 'BRL', v_hoje, 'boleto'), (v_ant, 150, 'BRL', v_hoje, 'boleto');
  perform public._t_como('comercial');
  v_r := public.registrar_emissao(array[v_ant], 'nf', '3001', v_hoje, v_venc);
  reset role;
  v_nota := (v_r ->> 'documento_fiscal_id')::uuid;
  perform public._t_igual('dois recebimentos ligados', v_r ->> 'recebimentos_ligados', '2');
  perform public._t_igual('só os em vigor apontam para a nota', (select count(*)::text from public.recebimentos
    where job_id = v_ant and documento_fiscal_id = v_nota and estornado_em is null), '2');
  perform public._t_igual('o estornado não foi tocado', (select (documento_fiscal_id is null)::text from public.recebimentos
    where job_id = v_ant and estornado_em is not null), 'true');

  -- 6. Estorno (R7, T-83 D3) e nova emissão -----------------------------------------------------------------------------------
  perform public._t_como('coordenacao');
  perform public._t_erra(format('select public.estornar_nota(%L, ''   '')', v_nota), 'Informe o motivo do estorno.');
  perform public._t_erra(format('select public.estornar_nota(%L, ''motivo'')', gen_random_uuid()), 'Nota não encontrada.');
  v_r := public.estornar_nota(v_nota, '  número errado  ');
  reset role;
  perform public._t_igual('nota estornada', (select concat_ws(' ', estornado_em is not null, estornado_por = v_coord, motivo_estorno)
    from public.documentos_fiscais where id = v_nota), 't t número errado');
  perform public._t_igual('o job volta a não ter nota em vigor', public._t_nota_do_job(v_ant), '-');
  perform public._t_igual('o recebimento segue apontando para a nota estornada (D3)', (select count(*)::text
    from public.recebimentos where job_id = v_ant and documento_fiscal_id = v_nota), '2');
  perform public._t_como('financeiro');
  perform public._t_erra(format('select public.estornar_nota(%L, ''de novo'')', v_nota), 'Esta nota já foi estornada.');
  reset role;
  -- O número da nota estornada fica livre, e o job pode ter nota nova. O recebimento já ligado à nota velha não religa.
  perform public._t_como('financeiro');
  v_r := public.registrar_emissao(array[v_ant], 'nf', '3001', v_hoje, v_venc);
  reset role;
  perform public._t_igual('nota nova com o mesmo número', public._t_nota_do_job(v_ant), '3001');
  perform public._t_igual('recebimento não religa (D3)', (v_r ->> 'recebimentos_ligados'), '0');
  -- Estorno por quem é do financeiro; job liberado volta à lista (nota nenhuma em vigor).
  perform public._t_como('financeiro');
  perform public.estornar_nota((v_r ->> 'documento_fiscal_id')::uuid, 'teste do financeiro');
  reset role;
  perform public._t_igual('job sem nota em vigor de novo', public._t_nota_do_job(v_ant), '-');

  -- 7. Pendências (R6, D2) -------------------------------------------------------------------------------------------------
  v_d := public._t_job(v_n + 51, v_cli, v_com);
  v_o := public._t_job(v_n + 52, v_cli, v_com);
  perform public._t_como('comercial');
  perform public._t_erra(format('select public.registrar_pendencia(array[%L]::uuid[], null)', v_d), 'Escolha o tipo da pendência.');
  perform public._t_erra('select public.registrar_pendencia(array[]::uuid[], ''pc'')', 'Escolha ao menos um job.');
  v_r := public.registrar_pendencia(array[v_d, v_o], 'dados', '  falta o CNPJ  ');
  perform public._t_igual('duas pendências', v_r ->> 'registradas', '2');
  reset role;
  perform public._t_igual('aberta com o texto sem espaços', (select concat_ws(' ', tipo, texto, criado_por = v_com)
    from public.pendencias_faturamento where job_id = v_d and resolvida_em is null), 'dados falta o CNPJ t');
  -- Igual à aberta: nada muda. Diferente: substitui (a antiga é resolvida, uma só aberta).
  perform public._t_como('financeiro');
  v_r := public.registrar_pendencia(array[v_d], 'dados', 'falta o CNPJ');
  perform public._t_igual('igual: nada novo', v_r ->> 'registradas', '0');
  v_r := public.registrar_pendencia(array[v_d], 'pc');
  reset role;
  perform public._t_igual('substituída: uma aberta, duas no total', public._t_pendencias(v_d), '1/2');
  perform public._t_igual('a antiga foi resolvida por quem substituiu', (select (resolvida_por = v_fin)::text
    from public.pendencias_faturamento where job_id = v_d and tipo = 'dados'), 'true');
  perform public._t_como('coordenacao');
  v_r := public.registrar_pendencia(array[v_d], 'outro');
  reset role;
  perform public._t_igual('outro sem texto', (select texto is null from public.pendencias_faturamento
    where job_id = v_d and resolvida_em is null)::text, 'true');
  -- Emitir com pendência: recusa; resolver: libera. Resolver sem pendência não muda nada.
  perform public._t_como('comercial');
  perform public._t_erra(format('select public.registrar_emissao(array[%L, %L]::uuid[], ''nf'', ''4001'', current_date)', v_d, v_o),
    'Há pendência registrada');
  v_r := public.resolver_pendencia(array[v_d, v_o]);
  perform public._t_igual('resolvidas', v_r ->> 'resolvidas', '2');
  v_r := public.resolver_pendencia(array[v_d, v_o]);
  perform public._t_igual('repetido não muda', v_r ->> 'resolvidas', '0');
  reset role;
  perform public._t_igual('nenhuma aberta', public._t_pendencias(v_d), '0/3');
  perform public._t_igual('resolvida por quem clicou', (select (resolvida_por = v_com)::text from public.pendencias_faturamento
    where job_id = v_o), 'true');
  perform public._t_como('comercial');
  v_r := public.registrar_emissao(array[v_d, v_o], 'nf', '4001', v_hoje);
  reset role;
  -- Job com nota em vigor não recebe pendência; job desfeito, cancelado e inexistente também não.
  perform public._t_como('comercial');
  perform public._t_erra(format('select public.registrar_pendencia(array[%L]::uuid[], ''pc'')', v_d), 'Este job já tem nota emitida');
  perform public._t_erra(format('select public.registrar_pendencia(array[%L]::uuid[], ''pc'')', gen_random_uuid()), 'Job não encontrado.');
  perform public._t_erra(format('select public.resolver_pendencia(array[%L]::uuid[])', gen_random_uuid()), 'Job não encontrado.');
  reset role;
  perform public._t_como('comercial');
  perform public._t_erra(format('select public.registrar_pendencia(array[%L]::uuid[], ''pc'')', v_cancel),
    'Este job foi cancelado.');
  perform public._t_erra(format('select public.registrar_pendencia(array[%L]::uuid[], ''pc'')', v_desf),
    'Este job não está mais ativo.');
  reset role;

  -- 8. PDF da nota (T-83 D4) -------------------------------------------------------------------------------------------------
  select documento_fiscal_id into v_nota from public.documento_fiscal_jobs where job_id = v_d;
  perform public._t_como('comercial');
  perform public._t_erra(format('select public.anexar_pdf_nota(%L, ''   '')', v_nota), 'Informe o PDF da nota.');
  perform public._t_erra(format('select public.anexar_pdf_nota(%L, ''2026/nota.txt'')', v_nota), 'O arquivo da nota precisa ser um PDF.');
  perform public._t_erra(format('select public.anexar_pdf_nota(%L, ''/2026/a.pdf'')', v_nota), 'O arquivo da nota precisa ser um PDF.');
  perform public._t_erra(format('select public.anexar_pdf_nota(%L, ''2026/../a.pdf'')', v_nota), 'O arquivo da nota precisa ser um PDF.');
  perform public._t_erra(format('select public.anexar_pdf_nota(%L, ''2026/a.pdf'')', gen_random_uuid()), 'Nota não encontrada.');
  v_r := public.anexar_pdf_nota(v_nota, ' 2026/a.pdf ');
  perform public._t_igual('PDF anexado', v_r ->> 'pdf_path', '2026/a.pdf');
  reset role;
  perform public._t_como('financeiro');
  perform public.anexar_pdf_nota(v_nota, '2026/b.pdf');
  reset role;
  perform public._t_igual('PDF trocado', (select pdf_path from public.documentos_fiscais where id = v_nota), '2026/b.pdf');
  perform public._t_igual('o resto da nota não mudou', (select concat_ws(' ', numero, valor, estornado_em is null)
    from public.documentos_fiscais where id = v_nota), '4001 500.00 t');
  perform public._t_como('coordenacao');
  perform public.estornar_nota(v_nota, 'teste');
  perform public._t_erra(format('select public.anexar_pdf_nota(%L, ''2026/c.pdf'')', v_nota), 'Esta nota foi estornada.');
  reset role;

  -- 9. Desfazer a aprovação: com nota em vigor recusa (T-84 R12); estornada, não impede -------------------------------------
  v_x := public._t_job(v_n + 61, v_cli, v_coord, true);
  perform public._t_como('coordenacao');
  perform public.registrar_emissao(array[v_x], 'nf', '5001', v_hoje);
  reset role;
  update public.jobs set liberado_em = null, liberado_por = null where id = v_x;
  perform public._t_como('coordenacao');
  perform public._t_erra(format('select public.desfazer_aprovacao(%L)', v_x),
    'Este job já tem lançamento financeiro: estorne antes de desfazer a aprovação.');
  perform public.estornar_nota((select documento_fiscal_id from public.documento_fiscal_jobs where job_id = v_x), 'teste');
  perform public.desfazer_aprovacao(v_x);
  reset role;

  -- 10. Auditoria ---------------------------------------------------------------------------------------------------------------
  perform public._t_igual('emissão, estorno e pendência auditados', (select (count(distinct contexto) >= 5)::text
    from public.auditoria where contexto like 'faturamento:%'), 'true');

  -- 11. Imposto gravado na nota (T-197, P-197-02 e P-197-03) ------------------------------------------------------------------
  update public.configuracao_empresa set imposto_padrao_pct = 18 where id;
  -- Um job: 18% do valor; a resposta da função não mudou.
  v_a := public._t_job(v_n + 71, v_cli, v_com, true, 'd30', 'nf', 'pj', '1000.00');
  perform public._t_como('comercial');
  v_r := public.registrar_emissao(array[v_a], 'nf', '6001', v_hoje);
  reset role;
  v_nota := (v_r ->> 'documento_fiscal_id')::uuid;
  perform public._t_igual('imposto de um job só', public._t_impostos(v_nota), '180.00');
  perform public._t_igual('a resposta continua com os mesmos campos', (select string_agg(k, ',' order by k)
    from jsonb_object_keys(v_r) as k), 'avisos_criados,documento_fiscal_id,moeda,parcela_numero,recebimentos_ligados,valor');
  -- Nota do mês com dois jobs de 102,25: 18% de 204,50 = 36,81 (e não 18,41 + 18,41); o último fica com a diferença.
  v_ids := array[
    public._t_job(v_n + 72, v_cli2, v_com, true, 'mensal', 'nf', 'pj', '102.25'),
    public._t_job(v_n + 73, v_cli2, v_com, true, 'mensal', 'nf', 'pj', '102.25')];
  perform public._t_como('comercial');
  v_r := public.registrar_emissao(v_ids, 'nf', '6002', v_hoje);
  reset role;
  v_nota2 := (v_r ->> 'documento_fiscal_id')::uuid;
  perform public._t_igual('dois jobs: o centavo fica no último', public._t_impostos(v_nota2), '18.41,18.40');
  perform public._t_igual('dois jobs: líquidos somam o líquido da nota', (select sum(v.valor - v.imposto)::text
    from public.documento_fiscal_jobs v where v.documento_fiscal_id = v_nota2), '167.69');
  -- Três jobs de valores diferentes: 18% de 350,35 = 63,063 → 63,06.
  v_ids := array[
    public._t_job(v_n + 74, v_cli2, v_com, true, 'mensal', 'nf', 'pj', '100.10'),
    public._t_job(v_n + 75, v_cli2, v_com, true, 'mensal', 'nf', 'pj', '200.20'),
    public._t_job(v_n + 76, v_cli2, v_com, true, 'mensal', 'nf', 'pj', '50.05')];
  perform public._t_como('financeiro');
  v_r := public.registrar_emissao(v_ids, 'nf', '6003', v_hoje);
  reset role;
  perform public._t_igual('três jobs: a soma é o imposto da nota',
    public._t_soma_impostos((v_r ->> 'documento_fiscal_id')::uuid), '63.06 t');
  -- Muitos jobs de centavos: a diferença não caberia no último. 18% de 0,30 = 0,05; 49% de 0,10 = 0,05.
  select array_agg(public._t_job(v_n + 80 + i, v_cli2, v_com, true, 'mensal', 'nf', 'pj', '0.03')) into v_ids
  from generate_series(1, 10) as i;
  perform public._t_como('financeiro');
  v_r := public.registrar_emissao(v_ids, 'nf', '6004', v_hoje);
  reset role;
  perform public._t_igual('centavos: nenhum imposto negativo',
    public._t_soma_impostos((v_r ->> 'documento_fiscal_id')::uuid), '0.05 t');
  update public.configuracao_empresa set imposto_padrao_pct = 49 where id;
  select array_agg(public._t_job(v_n + 90 + i, v_cli2, v_com, true, 'mensal', 'nf', 'pj', '0.01')) into v_ids
  from generate_series(1, 10) as i;
  perform public._t_como('financeiro');
  v_r := public.registrar_emissao(v_ids, 'nf', '6005', v_hoje);
  reset role;
  perform public._t_igual('centavos: nenhum imposto maior que o valor',
    public._t_soma_impostos((v_r ->> 'documento_fiscal_id')::uuid), '0.05 t');
  update public.configuracao_empresa set imposto_padrao_pct = 18 where id;
  -- Invoice não tem imposto: grava zero, não nulo (nulo é só nota antiga).
  v_x := public._t_job(v_n + 101, v_cli, v_com, true, 'd30', 'invoice', 'pj', '400.00');
  perform public._t_como('comercial');
  v_r := public.registrar_emissao(array[v_x], 'invoice', '6006', v_hoje);
  reset role;
  perform public._t_igual('invoice sem imposto', public._t_impostos((v_r ->> 'documento_fiscal_id')::uuid), '0.00');

  -- Nota de antes da T-197 (vínculo sem o imposto): aceita, fica nula e ninguém preenche depois.
  v_b := public._t_job(v_n + 102, v_cli, v_com, true, 'd30', 'nf', 'pj', '500.00');
  insert into public.documentos_fiscais (cliente_id, tipo, numero, emissao, valor, moeda)
    values (v_cli, 'nf', '6007', v_hoje, 500, 'BRL') returning id into v_antiga;
  perform public._t_erra(format('insert into public.documento_fiscal_jobs (documento_fiscal_id, job_id, valor, moeda, imposto)
    values (%L, %L, 500, ''BRL'', 500.01)', v_antiga, v_b), 'documento_fiscal_jobs_imposto');
  perform public._t_erra(format('insert into public.documento_fiscal_jobs (documento_fiscal_id, job_id, valor, moeda, imposto)
    values (%L, %L, 500, ''BRL'', -0.01)', v_antiga, v_b), 'documento_fiscal_jobs_imposto');
  insert into public.documento_fiscal_jobs (documento_fiscal_id, job_id, valor, moeda) values (v_antiga, v_b, 500, 'BRL');
  perform public._t_erra(format('update public.documento_fiscal_jobs set imposto = 90 where documento_fiscal_id = %L', v_antiga),
    'O vínculo da nota com o job não se altera');
  perform public._t_erra(format('update public.documento_fiscal_jobs set imposto = 0 where documento_fiscal_id = %L', v_nota),
    'O vínculo da nota com o job não se altera');

  -- Mudar o imposto em Configurações não mexe em nota emitida; a nota seguinte usa o novo.
  perform public._t_como('financeiro');
  perform public.salvar_imposto_padrao(20, 18);
  reset role;
  perform public._t_igual('nota emitida mantém o imposto', public._t_impostos(v_nota) || ' ' || public._t_impostos(v_nota2),
    '180.00 18.41,18.40');
  perform public._t_igual('nota antiga continua sem o imposto', public._t_impostos(v_antiga), 'nulo');
  perform public._t_como('coordenacao');
  perform public.estornar_nota(v_nota, 'teste');
  v_r := public.registrar_emissao(array[v_a], 'nf', '6001', v_hoje);
  reset role;
  perform public._t_igual('nota refeita usa o imposto novo', public._t_impostos((v_r ->> 'documento_fiscal_id')::uuid), '200.00');
  perform public._t_igual('a estornada guarda o dela', public._t_impostos(v_nota), '180.00');
  -- 0% e 100%.
  foreach v_txt in array array['0', '100'] loop
    update public.configuracao_empresa set imposto_padrao_pct = v_txt::numeric where id;
    v_x := public._t_job(v_n + 103 + (v_txt = '100')::integer, v_cli, v_com, true, 'd30', 'nf', 'pj', '1000.01');
    perform public._t_como('comercial');
    v_r := public.registrar_emissao(array[v_x], 'nf', '61' || v_txt, v_hoje);
    reset role;
    perform public._t_igual('imposto de ' || v_txt || '%', public._t_impostos((v_r ->> 'documento_fiscal_id')::uuid),
      case v_txt when '0' then '0.00' else '1000.01' end);
  end loop;
  -- A leitura é a da tabela: o comercial vê o imposto, o executor não vê a linha.
  perform public._t_como('comercial');
  perform public._t_igual('comercial lê o imposto da nota', (select v.imposto::text from public.documento_fiscal_jobs v
    where v.documento_fiscal_id = v_nota), '180.00');
  reset role;
  perform public._t_como('executor');
  perform public._t_igual('executor não lê', (select count(*)::text from public.documento_fiscal_jobs v
    where v.documento_fiscal_id = v_nota), '0');
  reset role;

  set constraints all immediate;
end $teste$;

select 'tudo certo' as resultado;

rollback;
