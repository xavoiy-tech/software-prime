-- Teste de comportamento do banco do financeiro (T-83, parte A2) contra o banco descartável do CI (npm run teste:banco).
-- Tudo roda numa transação que termina em ROLLBACK: nada fica gravado.
--
--   npx supabase db query -f scripts/testes-banco/financeiro.sql
--
-- Usa as pessoas de teste `rls:*` (npm run rls:preparar). Cria como dono do banco dois clientes, um fornecedor
-- externo, orçamentos e jobs (em reais, de outro cliente, com a aprovação desfeita e sem a cópia congelada)
-- e confere: privilégios, quem grava direto (ninguém, só metas), cada recusa dos gatilhos e dos checks (moeda, cliente,
-- valor em reais, estorno, lançamento que não se edita, custo pago congelado), metas, quem lê, buckets e auditoria.
-- Se algo estiver errado, o script para com "FALHOU: ..."; se tudo passar, devolve "tudo certo".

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
create function public._t_conta(p_sql text) returns text language plpgsql as $$
declare v bigint;
begin
  execute 'select count(*) from (' || p_sql || ') x' into v;
  return v::text;
end $$;
-- Quantas linhas um comando de escrita atingiu (erro conta como 0: a escrita não passou).
create function public._t_afeta(p_sql text) returns text language plpgsql as $$
declare v bigint;
begin
  begin
    execute p_sql;
    get diagnostics v = row_count;
  exception when others then
    v := 0;
  end;
  return v::text;
end $$;
grant execute on function public._t_uid(text), public._t_como(text), public._t_anonimo(),
  public._t_erra(text, text), public._t_igual(text, text, text), public._t_conta(text), public._t_afeta(text)
  to public;

do $teste$
declare
  v_exec uuid;  v_coord uuid;  v_ext uuid;  v_ext2 uuid;
  v_cli uuid := gen_random_uuid();  v_cli2 uuid := gen_random_uuid();
  -- Orçamentos (um job ativo por orçamento): em reais (cliente 1), de valor alto (cliente 1), em reais (cliente 2), de fora
  -- (custo de outro job), o da aprovação desfeita e o do job sem a cópia congelada.
  v_orc uuid := gen_random_uuid();  v_orcu uuid := gen_random_uuid();  v_orc2 uuid := gen_random_uuid();
  v_orcx uuid := gen_random_uuid();  v_orcd uuid := gen_random_uuid();  v_orcs uuid := gen_random_uuid();
  v_op uuid := gen_random_uuid();  v_opu uuid := gen_random_uuid();  v_op2 uuid := gen_random_uuid();
  v_opx uuid := gen_random_uuid();  v_opd uuid := gen_random_uuid();  v_ops uuid := gen_random_uuid();
  v_it uuid := gen_random_uuid();  v_itx uuid := gen_random_uuid();
  v_d1 uuid := gen_random_uuid();  v_d2 uuid := gen_random_uuid();  v_dx uuid := gen_random_uuid();
  v_pr uuid := gen_random_uuid();
  -- Jobs: em reais, de outra nota, do cliente 2, com a aprovação desfeita, sem a cópia congelada, de fora.
  v_job uuid := gen_random_uuid();  v_jobu uuid := gen_random_uuid();  v_job2 uuid := gen_random_uuid();
  v_jobd uuid := gen_random_uuid();  v_jobs uuid := gen_random_uuid();  v_jobx uuid := gen_random_uuid();
  v_e1 uuid := gen_random_uuid();  v_ex uuid := gen_random_uuid();
  v_pt1 uuid := gen_random_uuid();  v_pt2 uuid := gen_random_uuid();  v_ptx uuid := gen_random_uuid();
  v_nota uuid;  v_notau uuid;  v_nota2 uuid;  v_notaout uuid;
  v_rec uuid;  v_pend uuid;  v_pag uuid;  v_pag2 uuid;  v_pageur uuid;  v_custo uuid;
  v_tab text;
  v_txt text;
  v_f text;
begin
  select id into v_exec from public.pessoas where id_legado = 'rls:executor';
  select id into v_coord from public.pessoas where id_legado = 'rls:coordenacao';
  if v_exec is null or v_coord is null then
    raise exception 'FALHOU: pessoas de teste rls:* ausentes (npm run rls:preparar)';
  end if;

  -- 0. Privilégios ------------------------------------------------------------------------------------------------
  foreach v_tab in array array['documentos_fiscais', 'documento_fiscal_jobs', 'recebimentos',
    'pendencias_faturamento', 'pagamentos_fornecedores', 'custos'] loop
    perform public._t_igual(v_tab || ': authenticated só lê',
      has_table_privilege('authenticated', 'public.' || v_tab, 'select')::text
      || has_table_privilege('authenticated', 'public.' || v_tab, 'insert, update, delete, truncate')::text
      || has_any_column_privilege('authenticated', 'public.' || v_tab, 'insert, update')::text, 'truefalsefalse');
  end loop;
  foreach v_tab in array array['documentos_fiscais', 'documento_fiscal_jobs', 'recebimentos',
    'pendencias_faturamento', 'pagamentos_fornecedores', 'custos', 'metas_mensais'] loop
    perform public._t_igual(v_tab || ': anon nada',
      (has_table_privilege('anon', 'public.' || v_tab, 'select, insert, update, delete, truncate')
       or has_any_column_privilege('anon', 'public.' || v_tab, 'select, insert, update'))::text, 'false');
    perform public._t_igual(v_tab || ': ninguém apaga',
      (has_table_privilege('authenticated', 'public.' || v_tab, 'delete, truncate')
       or has_table_privilege('service_role', 'public.' || v_tab, 'delete, truncate'))::text, 'false');
  end loop;
  perform public._t_igual('metas: authenticated insere mês e valor, altera mês e valor, nada mais',
    has_column_privilege('authenticated', 'public.metas_mensais', 'mes', 'insert')::text
    || has_column_privilege('authenticated', 'public.metas_mensais', 'valor', 'update')::text
    || has_column_privilege('authenticated', 'public.metas_mensais', 'moeda', 'insert')::text
    || has_column_privilege('authenticated', 'public.metas_mensais', 'criado_por', 'update')::text, 'truetruefalsefalse');
  perform public._t_igual('jobs.comprovante_path: authenticated não grava',
    has_column_privilege('authenticated', 'public.jobs', 'comprovante_path', 'update')::text, 'false');
  foreach v_f in array array['public.financeiro_job(uuid)', 'public.financeiro_so_estorno(jsonb, jsonb, text[])',
    'public.financeiro_confere_nota(uuid, uuid, public.moeda)', 'public.recebimentos_valida()',
    'public.custos_valida()', 'public.metas_mensais_protege()'] loop
    perform public._t_igual(v_f || ': ninguém de fora executa',
      (has_function_privilege('authenticated', v_f, 'execute') or has_function_privilege('anon', v_f, 'execute')
       or has_function_privilege('service_role', v_f, 'execute'))::text, 'false');
  end loop;

  -- 1. Dados (dono do banco) ----------------------------------------------------------------------------------------
  insert into public.clientes (id, nome, tipo) values (v_cli, 'T83 Cliente 1', 'pj'), (v_cli2, 'T83 Cliente 2', 'pj');
  insert into public.pessoas (nome, tipo, funcao) values ('T83 Fornecedor', 'EXT', 'Tradutor externo')
    returning id into v_ext;
  insert into public.pessoas (nome, tipo, funcao) values ('T83 Fornecedor 2', 'EXT', 'Tradutor externo')
    returning id into v_ext2;
  insert into public.orcamentos (id, numero_legado, cliente_id, moeda) values
    (v_orc, 'T83-' || v_orc, v_cli, 'BRL'), (v_orcu, 'T83-U-' || v_orcu, v_cli, 'BRL'),
    (v_orc2, 'T83-2-' || v_orc2, v_cli2, 'BRL'), (v_orcx, 'T83-X-' || v_orcx, v_cli, 'BRL'),
    (v_orcd, 'T83-D-' || v_orcd, v_cli, 'BRL'), (v_orcs, 'T83-S-' || v_orcs, v_cli, 'BRL');
  insert into public.orcamento_opcoes (id, orcamento_id, moeda, numero) values
    (v_op, v_orc, 'BRL', 1), (v_opu, v_orcu, 'BRL', 1), (v_op2, v_orc2, 'BRL', 1), (v_opx, v_orcx, 'BRL', 1),
    (v_opd, v_orcd, 'BRL', 1), (v_ops, v_orcs, 'BRL', 1);
  insert into public.orcamento_itens (id, opcao_id, moeda, ordem, servico, idioma_origem) values
    (v_it, v_op, 'BRL', 0, 'simples', 'pt'), (v_itx, v_opx, 'BRL', 0, 'simples', 'pt');
  insert into public.orcamento_item_destinos (id, item_id, moeda, ordem, idioma_destino, fornecedor_id,
    fornecedor_valor, fornecedor_moeda) values
    (v_d1, v_it, 'BRL', 0, 'en', null, null, null),
    (v_d2, v_it, 'BRL', 1, 'es', v_ext, 300, 'BRL'),
    (v_dx, v_itx, 'BRL', 0, 'en', v_ext, 100, 'BRL');
  insert into public.orcamento_destino_profissionais (id, destino_id, moeda, ordem, pessoa_id, valor) values
    (v_pr, v_d2, 'BRL', 0, v_ext, 150);
  insert into public.jobs (id, orcamento_id, opcao_id, numero, orcamento_aprovado) values
    (v_job, v_orc, v_op, 999831, '{"moeda": "BRL", "valor": "250.00"}'),
    (v_jobu, v_orcu, v_opu, 999832, '{"moeda": "BRL", "valor": "400.00"}'),
    (v_job2, v_orc2, v_op2, 999833, '{"moeda": "BRL", "valor": "90.00"}'),
    (v_jobd, v_orcd, v_opd, 999834, '{"moeda": "BRL", "valor": "250.00"}'),
    (v_jobs, v_orcs, v_ops, 999835, null),
    (v_jobx, v_orcx, v_opx, 999836, '{"moeda": "BRL", "valor": "100.00"}');
  update public.jobs set aprovacao_desfeita_em = now(), aprovacao_desfeita_por = v_coord, numero = null
    where id = v_jobd;
  insert into public.job_etapas (id, job_id, item_id, destino_id, cadeia, ordem, etapa_cod) values
    (v_e1, v_job, v_it, v_d1, 1, 1, 'TRD'), (v_ex, v_jobx, v_itx, v_dx, 1, 1, 'TRD');
  insert into public.job_etapa_partes (id, etapa_id, numero, executor_id) values
    (v_pt1, v_e1, 1, v_ext), (v_pt2, v_e1, 2, v_ext), (v_ptx, v_ex, 1, v_ext);
  set constraints all immediate;
  set constraints all deferred;

  -- 2. Ninguém grava direto nos lançamentos, nem a coordenação (D1); ninguém apaga --------------------------------------
  foreach v_txt in array array['coordenacao', 'comercial', 'financeiro', 'executor'] loop
    perform public._t_como(v_txt);
    perform public._t_erra(format('insert into public.documentos_fiscais (cliente_id, tipo, numero, emissao, valor, '
      'moeda) values (%L, ''nf'', ''X1'', current_date, 1, ''BRL'')', v_cli), '[42501]');
    perform public._t_erra(format('insert into public.recebimentos (job_id, valor, moeda, data, forma_pagamento) '
      'values (%L, 1, ''BRL'', current_date, ''boleto'')', v_job), '[42501]');
    perform public._t_erra(format('insert into public.pendencias_faturamento (job_id, tipo) values (%L, ''pc'')', v_job),
      '[42501]');
    perform public._t_erra(format('insert into public.pagamentos_fornecedores (fornecedor_id, valor, moeda, data) '
      'values (%L, 1, ''BRL'', current_date)', v_ext), '[42501]');
    perform public._t_erra(format('insert into public.custos (job_id, parte_id, fornecedor_id, valor_manual, '
      'valor_final, moeda) values (%L, %L, %L, 1, 1, ''BRL'')', v_job, v_pt1, v_ext), '[42501]');
    perform public._t_erra('insert into public.documento_fiscal_jobs (documento_fiscal_id, job_id, valor, moeda) '
      'values (gen_random_uuid(), gen_random_uuid(), 1, ''BRL'')', '[42501]');
    foreach v_tab in array array['documentos_fiscais', 'documento_fiscal_jobs', 'recebimentos',
      'pendencias_faturamento', 'pagamentos_fornecedores', 'custos'] loop
      perform public._t_erra(format('update public.%I set criado_em = now()', v_tab), '[42501]');
      perform public._t_erra(format('delete from public.%I', v_tab), '[42501]');
    end loop;
    perform public._t_erra('delete from public.metas_mensais', '[42501]');
    perform public._t_erra(format('update public.jobs set comprovante_path = ''2026/x.png'' where id = %L', v_job),
      '[42501]');
    reset role;
  end loop;

  -- 3. Nota ou invoice e o vínculo com o job -----------------------------------------------------------------------------
  perform public._t_erra(format('insert into public.documentos_fiscais (cliente_id, tipo, numero, emissao, valor, moeda) '
    'values (%L, ''nf'', ''T83-1'', current_date, 0, ''BRL'')', v_cli), 'documentos_fiscais_valor');
  perform public._t_erra(format('insert into public.documentos_fiscais (cliente_id, tipo, numero, emissao, valor, moeda) '
    'values (%L, ''nf'', ''  '', current_date, 1, ''BRL'')', v_cli), 'documentos_fiscais_numero');
  perform public._t_erra(format('insert into public.documentos_fiscais (cliente_id, tipo, numero, emissao, valor, moeda, '
    'pdf_path) values (%L, ''nf'', ''T83-1'', current_date, 1, ''BRL'', '''')', v_cli), 'documentos_fiscais_pdf');
  perform public._t_erra(format('insert into public.documentos_fiscais (cliente_id, tipo, numero, emissao, valor, moeda, '
    'estornado_em) values (%L, ''nf'', ''T83-1'', current_date, 1, ''BRL'', now())', v_cli), 'documentos_fiscais_estorno');
  insert into public.documentos_fiscais (cliente_id, tipo, numero, emissao, vencimento, valor, moeda)
    values (v_cli, 'nf', 'T83-1', current_date, current_date + 30, 250, 'BRL') returning id into v_nota;
  perform public._t_erra(format('insert into public.documentos_fiscais (cliente_id, tipo, numero, emissao, valor, moeda) '
    'values (%L, ''nf'', ''T83-1'', current_date, 9, ''BRL'')', v_cli2), 'documentos_fiscais_numero_em_vigor');
  -- Mesmo número em invoice é outro documento.
  insert into public.documentos_fiscais (cliente_id, tipo, numero, emissao, valor, moeda)
    values (v_cli, 'invoice', 'T83-1', current_date, 400, 'BRL') returning id into v_notau;
  insert into public.documentos_fiscais (cliente_id, tipo, numero, emissao, valor, moeda)
    values (v_cli2, 'nf', 'T83-2', current_date, 90, 'BRL') returning id into v_nota2;

  insert into public.documento_fiscal_jobs (documento_fiscal_id, job_id, valor, moeda) values (v_nota, v_job, 250, 'BRL');
  insert into public.documento_fiscal_jobs (documento_fiscal_id, job_id, valor, moeda) values (v_notau, v_jobu, 400, 'BRL');
  insert into public.documento_fiscal_jobs (documento_fiscal_id, job_id, valor, moeda) values (v_nota2, v_job2, 90, 'BRL');
  perform public._t_erra(format('insert into public.documento_fiscal_jobs (documento_fiscal_id, job_id, valor, moeda) '
    'values (%L, %L, 1, ''USD'')', v_nota, v_jobu), 'A moeda da nota precisa ser a do job.');   -- T-140: nota só em reais (o gatilho recusa antes do check)
  perform public._t_erra(format('insert into public.documento_fiscal_jobs (documento_fiscal_id, job_id, valor, moeda) '
    'values (%L, %L, 1, ''BRL'')', v_nota, v_job2), 'A nota precisa ser do mesmo cliente do job.');
  perform public._t_erra(format('insert into public.documento_fiscal_jobs (documento_fiscal_id, job_id, valor, moeda) '
    'values (%L, %L, 1, ''BRL'')', v_nota, v_jobd), 'A aprovação deste job foi desfeita.');
  perform public._t_erra(format('insert into public.documento_fiscal_jobs (documento_fiscal_id, job_id, valor, moeda) '
    'values (%L, %L, 1, ''BRL'')', v_nota, v_jobs), 'Este job não tem a cópia do orçamento aprovado.');
  perform public._t_erra(format('insert into public.documento_fiscal_jobs (documento_fiscal_id, job_id, valor, moeda) '
    'values (%L, %L, 1, ''BRL'')', v_nota, gen_random_uuid()), 'Job não encontrado.');
  perform public._t_erra(format('insert into public.documento_fiscal_jobs (documento_fiscal_id, job_id, valor, moeda) '
    'values (%L, %L, 1, ''BRL'')', gen_random_uuid(), v_job), 'Nota não encontrada.');
  perform public._t_erra(format('insert into public.documento_fiscal_jobs (documento_fiscal_id, job_id, valor, moeda) '
    'values (%L, %L, 0, ''BRL'')', v_nota, v_jobx), 'documento_fiscal_jobs_valor');
  perform public._t_erra(format('insert into public.documento_fiscal_jobs (documento_fiscal_id, job_id, valor, moeda) '
    'values (%L, %L, 1, ''BRL'')', v_nota, v_job), 'documento_fiscal_jobs_unico');
  perform public._t_erra(format('update public.documento_fiscal_jobs set valor = 1 where documento_fiscal_id = %L', v_nota),
    'O vínculo da nota com o job não se altera');

  -- Nota registrada: só o PDF e o estorno mudam (D3, D4).
  perform public._t_erra(format('update public.documentos_fiscais set valor = 1 where id = %L', v_nota),
    'Lançamento registrado não se altera: estorne e registre de novo.');
  perform public._t_erra(format('update public.documentos_fiscais set vencimento = null where id = %L', v_nota),
    'Lançamento registrado não se altera');
  update public.documentos_fiscais set pdf_path = '2026/t83-a.pdf' where id = v_nota;
  update public.documentos_fiscais set pdf_path = '2026/t83-b.pdf' where id = v_nota;
  perform public._t_erra(format('update public.documentos_fiscais set estornado_em = now(), estornado_por = %L '
    'where id = %L', v_coord, v_nota), 'documentos_fiscais_estorno');                       -- sem motivo
  perform public._t_erra(format('update public.documentos_fiscais set estornado_em = now(), estornado_por = %L, '
    'motivo_estorno = ''   '' where id = %L', v_coord, v_nota), 'documentos_fiscais_estorno');  -- motivo em branco

  -- 4. Recebimentos ---------------------------------------------------------------------------------------------------
  perform public._t_erra(format('insert into public.recebimentos (job_id, valor, moeda, data, forma_pagamento) '
    'values (%L, 0, ''BRL'', current_date, ''boleto'')', v_job), 'recebimentos_valor');
  perform public._t_erra(format('insert into public.recebimentos (job_id, valor, moeda, data, forma_pagamento, cotacao) '
    'values (%L, 10, ''BRL'', current_date, ''boleto'', 1)', v_job), 'recebimentos_em_reais');     -- reais com cotação
  perform public._t_erra(format('insert into public.recebimentos (job_id, valor, moeda, data, forma_pagamento, valor_brl) '
    'values (%L, 10, ''BRL'', current_date, ''boleto'', 10)', v_job), 'recebimentos_em_reais');    -- reais com valor_brl
  perform public._t_erra(format('insert into public.recebimentos (job_id, valor, moeda, data, forma_pagamento) '
    'values (%L, 400, ''USD'', current_date, ''wire_swift'')', v_jobu), 'A moeda do recebimento precisa ser a do job.');  -- T-140: dólar recusado
  -- T-140: mesmo com a conta certa (US$ 400,00 × 5,2 = R$ 2.080,00), outra moeda e qualquer cotação são recusadas.
  perform public._t_erra(format('insert into public.recebimentos (job_id, valor, moeda, data, forma_pagamento, cotacao, '
    'valor_brl) values (%L, 400, ''USD'', current_date, ''wire_swift'', 5.2, 2080)', v_jobu), 'A moeda do recebimento precisa ser a do job.');
  perform public._t_erra(format('insert into public.recebimentos (job_id, valor, moeda, data, forma_pagamento, valor_brl) '
    'values (%L, 1, ''EUR'', current_date, ''wire_swift'', 5.01)', v_jobu), 'A moeda do recebimento precisa ser a do job.');
  perform public._t_erra(format('insert into public.recebimentos (job_id, valor, moeda, data, forma_pagamento, cotacao, '
    'valor_brl) values (%L, 400, ''BRL'', current_date, ''boleto'', 0, 0)', v_job), 'recebimentos_cotacao');
  perform public._t_erra(format('insert into public.recebimentos (job_id, valor, moeda, data, forma_pagamento) '
    'values (%L, 10, ''BRL'', current_date, ''pix'')', v_job), 'Esta forma de pagamento não é de cliente.');
  perform public._t_erra(format('insert into public.recebimentos (job_id, valor, moeda, data, forma_pagamento) '
    'values (%L, 10, ''BRL'', current_date, ''boleto'')', v_jobd), 'A aprovação deste job foi desfeita.');
  perform public._t_erra(format('insert into public.recebimentos (job_id, documento_fiscal_id, valor, moeda, data, '
    'forma_pagamento) values (%L, %L, 10, ''BRL'', current_date, ''boleto'')', v_job, v_nota2), 'A nota não cobre este job.');
  -- Aceitos: em reais, com e sem nota.
  insert into public.recebimentos (job_id, documento_fiscal_id, valor, moeda, data, forma_pagamento)
    values (v_jobu, v_notau, 400, 'BRL', current_date, 'wire_swift');
  insert into public.recebimentos (job_id, valor, moeda, data, forma_pagamento)
    values (v_jobu, 1, 'BRL', current_date, 'wire_swift');
  insert into public.recebimentos (job_id, documento_fiscal_id, valor, moeda, data, forma_pagamento)
    values (v_job, v_nota, 100, 'BRL', current_date, 'boleto');

  -- Adiantado (R16): sem nota, depois ligado à nota em vigor do job; então não muda mais a nota.
  insert into public.recebimentos (job_id, valor, moeda, data, forma_pagamento)
    values (v_job, 150, 'BRL', current_date, 'boleto') returning id into v_rec;
  perform public._t_erra(format('update public.recebimentos set documento_fiscal_id = %L where id = %L', v_nota2, v_rec),
    'A nota não cobre este job.');
  update public.recebimentos set documento_fiscal_id = v_nota where id = v_rec;
  perform public._t_erra(format('update public.recebimentos set documento_fiscal_id = null where id = %L', v_rec),
    'Lançamento registrado não se altera');
  perform public._t_erra(format('update public.recebimentos set valor = 151 where id = %L', v_rec),
    'Lançamento registrado não se altera: estorne e registre de novo.');
  perform public._t_erra(format('update public.recebimentos set data = current_date - 1 where id = %L', v_rec),
    'Lançamento registrado não se altera');
  perform public._t_erra(format('update public.recebimentos set estornado_em = now(), estornado_por = %L where id = %L',
    v_coord, v_rec), 'recebimentos_estorno');
  update public.recebimentos set estornado_em = now(), estornado_por = v_coord, motivo_estorno = 'Valor errado'
    where id = v_rec;
  perform public._t_erra(format('update public.recebimentos set estornado_em = null, estornado_por = null, '
    'motivo_estorno = null where id = %L', v_rec), 'Este lançamento já foi estornado.');
  perform public._t_erra(format('update public.recebimentos set motivo_estorno = ''outro'' where id = %L', v_rec),
    'Este lançamento já foi estornado.');

  -- Nota estornada: não muda mais, não recebe vínculo nem recebimento; o mesmo número volta a valer.
  update public.documentos_fiscais set estornado_em = now(), estornado_por = v_coord, motivo_estorno = 'Número errado'
    where id = v_nota;
  perform public._t_erra(format('update public.documentos_fiscais set pdf_path = ''2026/t83-c.pdf'' where id = %L',
    v_nota), 'Este lançamento já foi estornado.');
  perform public._t_erra(format('update public.documentos_fiscais set estornado_em = null, estornado_por = null, '
    'motivo_estorno = null where id = %L', v_nota), 'Este lançamento já foi estornado.');
  perform public._t_erra(format('insert into public.documento_fiscal_jobs (documento_fiscal_id, job_id, valor, moeda) '
    'values (%L, %L, 1, ''BRL'')', v_nota, v_jobx), 'Esta nota foi estornada.');
  perform public._t_erra(format('insert into public.recebimentos (job_id, documento_fiscal_id, valor, moeda, data, '
    'forma_pagamento) values (%L, %L, 10, ''BRL'', current_date, ''boleto'')', v_job, v_nota), 'Esta nota foi estornada.');
  insert into public.documentos_fiscais (cliente_id, tipo, numero, emissao, valor, moeda)
    values (v_cli, 'nf', 'T83-1', current_date, 250, 'BRL') returning id into v_notaout;
  insert into public.documento_fiscal_jobs (documento_fiscal_id, job_id, valor, moeda)
    values (v_notaout, v_job, 250, 'BRL');
  -- Estornar a nota não mexe no recebimento que apontava para ela (T-86 D3).
  perform public._t_igual('recebimento segue apontando para a nota estornada',
    (select count(*)::text from public.recebimentos where documento_fiscal_id = v_nota and estornado_em is null), '1');

  -- 5. Pendências de faturamento (R9) ---------------------------------------------------------------------------------
  insert into public.pendencias_faturamento (job_id, tipo) values (v_job, 'pc') returning id into v_pend;
  perform public._t_erra(format('insert into public.pendencias_faturamento (job_id, tipo) values (%L, ''dados'')', v_job),
    'pendencias_faturamento_aberta');
  perform public._t_erra(format('insert into public.pendencias_faturamento (job_id, tipo, texto) '
    'values (%L, ''outro'', ''  '')', v_jobu), 'pendencias_faturamento_texto');
  perform public._t_erra(format('insert into public.pendencias_faturamento (job_id, tipo) values (%L, ''pc'')', v_jobd),
    'A aprovação deste job foi desfeita.');
  perform public._t_erra(format('insert into public.pendencias_faturamento (job_id, tipo, resolvida_por) values (%L, '
    '''pc'', %L)', v_jobu, v_coord), 'pendencias_faturamento_resolvida');
  perform public._t_erra(format('update public.pendencias_faturamento set tipo = ''aprov'' where id = %L', v_pend),
    'A pendência não se altera');
  update public.pendencias_faturamento set resolvida_em = now(), resolvida_por = v_coord where id = v_pend;
  perform public._t_erra(format('update public.pendencias_faturamento set resolvida_em = null, resolvida_por = null '
    'where id = %L', v_pend), 'Esta pendência já foi resolvida.');
  insert into public.pendencias_faturamento (job_id, tipo) values (v_job, 'outro');

  -- 6. Pagamentos a fornecedores (R11) ---------------------------------------------------------------------------------
  perform public._t_erra(format('insert into public.pagamentos_fornecedores (fornecedor_id, valor, moeda, data) '
    'values (%L, 10, ''BRL'', current_date)', v_exec), 'O pagamento é para fornecedor externo.');
  perform public._t_erra(format('insert into public.pagamentos_fornecedores (fornecedor_id, valor, moeda, data, '
    'forma_pagamento) values (%L, 10, ''BRL'', current_date, ''cartao_credito'')', v_ext),
    'Esta forma de pagamento não é de fornecedor.');
  perform public._t_erra(format('insert into public.pagamentos_fornecedores (fornecedor_id, valor, moeda, data) '
    'values (%L, 0, ''BRL'', current_date)', v_ext), 'pagamentos_fornecedores_valor');
  perform public._t_erra(format('insert into public.pagamentos_fornecedores (fornecedor_id, valor, moeda, data) '
    'values (%L, 150, ''EUR'', current_date)', v_ext), 'pagamentos_fornecedores_em_reais');
  perform public._t_erra(format('insert into public.pagamentos_fornecedores (fornecedor_id, valor, moeda, data, cotacao, '
    'valor_brl) values (%L, 150, ''EUR'', current_date, 6.1234, 918.50)', v_ext), 'pagamentos_fornecedores_em_reais');
  -- T-140: mesmo com a conta certa (€ 150,00 × 6,1234 = R$ 918,51), outra moeda e qualquer cotação são recusadas.
  perform public._t_erra(format('insert into public.pagamentos_fornecedores (fornecedor_id, valor, moeda, data, '
    'forma_pagamento, cotacao, valor_brl) values (%L, 150, ''EUR'', current_date, ''pix'', 6.1234, 918.51)', v_ext),
    'pagamentos_fornecedores_sem_cotacao');
  perform public._t_erra(format('insert into public.pagamentos_fornecedores (fornecedor_id, valor, moeda, data, '
    'forma_pagamento, valor_brl) values (%L, 150, ''CAD'', current_date, ''pix'', 918.51)', v_ext),
    'pagamentos_fornecedores_sem_cotacao');
  -- Pagamento em reais de outro fornecedor (usado abaixo: não quita o custo deste).
  insert into public.pagamentos_fornecedores (fornecedor_id, valor, moeda, data, forma_pagamento)
    values (v_ext2, 150, 'BRL', current_date, 'pix') returning id into v_pageur;
  insert into public.pagamentos_fornecedores (fornecedor_id, valor, moeda, data, forma_pagamento)
    values (v_ext, 200, 'BRL', current_date, 'pix') returning id into v_pag;
  insert into public.pagamentos_fornecedores (fornecedor_id, valor, moeda, data)
    values (v_ext2, 50, 'BRL', current_date) returning id into v_pag2;
  perform public._t_erra(format('update public.pagamentos_fornecedores set data = current_date - 1 where id = %L', v_pag),
    'Lançamento registrado não se altera');

  -- 7. Custos (D6, D7) --------------------------------------------------------------------------------------------------
  perform public._t_erra(format('insert into public.custos (job_id, parte_id, fornecedor_id, valor_manual, valor_final, '
    'moeda) values (%L, %L, %L, 10, 10, ''BRL'')', v_job, v_pt1, v_exec), 'O custo é de fornecedor externo.');
  perform public._t_erra(format('insert into public.custos (job_id, parte_id, fornecedor_id, valor_manual, valor_final, '
    'moeda) values (%L, %L, %L, 10, 10, ''BRL'')', v_job, v_ptx, v_ext), 'A origem do custo precisa ser deste job.');
  perform public._t_erra(format('insert into public.custos (job_id, destino_id, fornecedor_id, valor_manual, valor_final, '
    'moeda) values (%L, %L, %L, 10, 10, ''BRL'')', v_job, v_dx, v_ext), 'A origem do custo precisa ser deste job.');
  perform public._t_erra(format('insert into public.custos (job_id, parte_id, destino_id, fornecedor_id, valor_manual, '
    'valor_final, moeda) values (%L, %L, %L, %L, 10, 10, ''BRL'')', v_job, v_pt1, v_d2, v_ext), 'custos_origem');
  perform public._t_erra(format('insert into public.custos (job_id, fornecedor_id, valor_manual, valor_final, moeda) '
    'values (%L, %L, 10, 10, ''BRL'')', v_job, v_ext), 'custos_origem');
  perform public._t_erra(format('insert into public.custos (job_id, parte_id, fornecedor_id, valor_manual, valor_final, '
    'moeda) values (%L, %L, %L, 10, 9, ''BRL'')', v_job, v_pt1, v_ext), 'custos_valor_final');
  perform public._t_erra(format('insert into public.custos (job_id, parte_id, fornecedor_id, valor_final, moeda) '
    'values (%L, %L, %L, 9, ''BRL'')', v_job, v_pt1, v_ext), 'custos_valor_final');
  perform public._t_erra(format('insert into public.custos (job_id, parte_id, fornecedor_id, valor_manual, valor_final, '
    'moeda) values (%L, %L, %L, -1, -1, ''BRL'')', v_job, v_pt1, v_ext), 'custos_valores');
  perform public._t_erra(format('insert into public.custos (job_id, parte_id, fornecedor_id, valor_manual, valor_final, '
    'moeda) values (%L, %L, %L, 10, 10, ''BRL'')', v_jobd, v_pt1, v_ext), 'A aprovação deste job foi desfeita.');
  -- Custo zero (correção) vale; um custo por origem.
  insert into public.custos (job_id, parte_id, fornecedor_id, valor_manual, valor_final, moeda)
    values (v_job, v_pt2, v_ext, 0, 0, 'BRL');
  insert into public.custos (job_id, parte_id, fornecedor_id, valor_calculado, valor_final, moeda)
    values (v_job, v_pt1, v_ext, 180, 180, 'BRL') returning id into v_custo;
  perform public._t_erra(format('insert into public.custos (job_id, parte_id, fornecedor_id, valor_manual, valor_final, '
    'moeda) values (%L, %L, %L, 10, 10, ''BRL'')', v_job, v_pt1, v_ext), 'custos_parte_id_key');
  insert into public.custos (job_id, destino_id, fornecedor_id, valor_calculado, valor_final, moeda)
    values (v_job, v_d2, v_ext, 300, 300, 'BRL');
  insert into public.custos (job_id, profissional_id, fornecedor_id, valor_calculado, valor_final, moeda)
    values (v_job, v_pr, v_ext, 150, 150, 'BRL');
  -- Antes de pagar, o custo muda (custo manual da T-85); job e origem não.
  update public.custos set valor_manual = 200, valor_final = 200 where id = v_custo;
  perform public._t_erra(format('update public.custos set parte_id = %L where id = %L', v_ptx, v_custo),
    'O job e a origem do custo não mudam.');
  perform public._t_erra(format('update public.custos set job_id = %L where id = %L', v_jobx, v_custo),
    'O job e a origem do custo não mudam.');
  -- Pagamento de outro fornecedor não quita (D8).
  perform public._t_erra(format('update public.custos set pagamento_id = %L where id = %L', v_pageur, v_custo),
    'custos_pagamento');
  perform public._t_erra(format('update public.custos set pagamento_id = %L where id = %L', v_pag2, v_custo),
    'custos_pagamento');
  -- Pago: congela (bug 4); nada apaga o pagamento (bug 3).
  update public.custos set pagamento_id = v_pag where id = v_custo;
  perform public._t_erra(format('update public.custos set valor_manual = 1, valor_final = 1 where id = %L', v_custo),
    'Custo já pago não se altera.');
  perform public._t_erra(format('update public.custos set pagamento_id = null where id = %L', v_custo),
    'Custo já pago não se altera.');
  perform public._t_erra(format('update public.custos set vencimento = current_date where id = %L', v_custo),
    'Custo já pago não se altera.');
  -- Pagamento estornado: o custo volta a poder ser pago; pagamento estornado não quita.
  update public.pagamentos_fornecedores set estornado_em = now(), estornado_por = v_coord, motivo_estorno = 'Pago a mais'
    where id = v_pag;
  perform public._t_erra(format('update public.pagamentos_fornecedores set estornado_em = null, estornado_por = null, '
    'motivo_estorno = null where id = %L', v_pag), 'Este lançamento já foi estornado.');
  update public.custos set valor_manual = 190, valor_final = 190 where id = v_custo;
  insert into public.pagamentos_fornecedores (fornecedor_id, valor, moeda, data)
    values (v_ext, 190, 'BRL', current_date) returning id into v_pag2;
  update public.custos set pagamento_id = v_pag2 where id = v_custo;
  perform public._t_erra(format('update public.custos set pagamento_id = %L where id = %L', v_pag, v_custo),
    'Custo já pago não se altera.');
  perform public._t_erra(format('insert into public.custos (job_id, parte_id, fornecedor_id, valor_manual, valor_final, '
    'moeda, pagamento_id) values (%L, %L, %L, 10, 10, ''BRL'', %L)', v_jobx, v_ptx, v_ext, v_pag),
    'Este pagamento foi estornado.');

  -- 8. Metas do mês (R10): coordenação e financeiro gravam direto (upsert); comercial e executor não ----------------------
  perform public._t_como('coordenacao');
  insert into public.metas_mensais (mes, valor) values ('2099-01-01', 1000);
  insert into public.metas_mensais (mes, valor) values ('2099-01-01', 1500)
    on conflict (mes) do update set mes = excluded.mes, valor = excluded.valor;
  perform public._t_igual('upsert da meta',
    (select valor::text || moeda::text || (criado_por = v_coord)::text from public.metas_mensais where mes = '2099-01-01'),
    '1500.00BRLtrue');
  perform public._t_erra('update public.metas_mensais set mes = ''2099-02-01'' where mes = ''2099-01-01''',
    'O mês e a criação da meta não mudam.');
  perform public._t_erra('insert into public.metas_mensais (mes, valor) values (''2099-01-15'', 1)', 'metas_mensais_mes');
  perform public._t_erra('insert into public.metas_mensais (mes, valor) values (''2099-03-01'', -1)', 'metas_mensais_valor');
  perform public._t_erra('insert into public.metas_mensais (mes, valor, moeda) values (''2099-03-01'', 1, ''USD'')',
    '[42501]');
  perform public._t_erra('delete from public.metas_mensais where mes = ''2099-01-01''', '[42501]');
  reset role;
  perform public._t_erra('insert into public.metas_mensais (mes, valor, moeda) values (''2099-03-01'', 1, ''USD'')',
    'metas_mensais_moeda');
  perform public._t_como('financeiro');
  insert into public.metas_mensais (mes, valor) values ('2099-02-01', 800);
  update public.metas_mensais set valor = 900 where mes = '2099-01-01';
  reset role;
  foreach v_txt in array array['comercial', 'executor', 'inativo'] loop
    perform public._t_como(v_txt);
    perform public._t_erra('insert into public.metas_mensais (mes, valor) values (''2099-04-01'', 1)', 'row-level security');
    perform public._t_igual(v_txt || ' não altera meta',
      public._t_afeta('update public.metas_mensais set valor = 1 where mes = ''2099-01-01'''), '0');
    reset role;
  end loop;
  perform public._t_igual('metas gravadas',
    (select string_agg(valor::text, ',' order by mes) from public.metas_mensais where mes >= '2099-01-01'), '900.00,800.00');

  -- 9. Quem lê --------------------------------------------------------------------------------------------------------
  foreach v_txt in array array['coordenacao', 'comercial', 'financeiro'] loop
    perform public._t_como(v_txt);
    perform public._t_igual(v_txt || ' lê o financeiro do cliente', concat_ws('/',
      public._t_conta(format('select 1 from public.documentos_fiscais where cliente_id in (%L, %L)', v_cli, v_cli2)),
      public._t_conta(format('select 1 from public.documento_fiscal_jobs where job_id in (%L, %L, %L)', v_job, v_jobu, v_job2)),
      public._t_conta(format('select 1 from public.recebimentos where job_id in (%L, %L)', v_job, v_jobu)),
      public._t_conta(format('select 1 from public.pendencias_faturamento where job_id = %L', v_job))), '4/4/4/2');
    perform public._t_igual(v_txt || ' e custos, pagamentos e metas', concat_ws('/',
      public._t_conta(format('select 1 from public.custos where job_id = %L', v_job)),
      public._t_conta(format('select 1 from public.pagamentos_fornecedores where fornecedor_id in (%L, %L)', v_ext, v_ext2)),
      public._t_conta('select 1 from public.metas_mensais where mes >= ''2099-01-01''')),
      case when v_txt = 'comercial' then '0/0/0' else '4/4/2' end);
    reset role;
  end loop;
  foreach v_txt in array array['executor', 'inativo'] loop
    perform public._t_como(v_txt);
    foreach v_tab in array array['documentos_fiscais', 'documento_fiscal_jobs', 'recebimentos',
      'pendencias_faturamento', 'pagamentos_fornecedores', 'custos', 'metas_mensais'] loop
      perform public._t_igual(v_txt || ' não lê ' || v_tab, public._t_conta(format('select 1 from public.%I', v_tab)), '0');
    end loop;
    reset role;
  end loop;
  perform public._t_anonimo();
  perform public._t_erra('select count(*) from public.recebimentos', '[42501]');
  perform public._t_erra('select count(*) from public.metas_mensais', '[42501]');
  reset role;

  -- 10. Buckets "notas" e "comprovantes-recebimento" -----------------------------------------------------------------------
  perform public._t_igual('buckets privados com limite e tipos',
    (select string_agg(id || ':' || (not public)::text || '/' || file_size_limit::text || '/'
       || array_to_string(allowed_mime_types, ','), ' ' order by id)
     from storage.buckets where id in ('notas', 'comprovantes-recebimento', 'comprovantes-pagamento')),
    'comprovantes-recebimento:true/10485760/application/pdf,image/png,image/jpeg notas:true/10485760/application/pdf');
  insert into storage.objects (bucket_id, name, owner_id) values
    ('notas', '2099/t83-teste.pdf', null), ('comprovantes-recebimento', '2099/t83-teste.png', null);
  foreach v_txt in array array['coordenacao', 'comercial', 'financeiro'] loop
    perform public._t_como(v_txt);
    perform public._t_igual(v_txt || ' lê os dois buckets', public._t_conta(
      'select 1 from storage.objects where name in (''2099/t83-teste.pdf'', ''2099/t83-teste.png'')'), '2');
    perform public._t_igual(v_txt || ' envia nota', public._t_afeta(format(
      'insert into storage.objects (bucket_id, name) values (''notas'', ''2099/t83-%s.pdf'')', v_txt)), '1');
    perform public._t_igual(v_txt || ' envia comprovante', public._t_afeta(format(
      'insert into storage.objects (bucket_id, name) values (''comprovantes-recebimento'', ''2099/t83-%s.png'')', v_txt)), '1');
    perform public._t_igual(v_txt || ' não altera objeto', public._t_afeta(
      'update storage.objects set name = ''2099/t83-novo.pdf'' where bucket_id = ''notas'' and name = ''2099/t83-teste.pdf'''),
      '0');
    perform public._t_igual(v_txt || ' não apaga objeto', public._t_afeta(
      'delete from storage.objects where bucket_id = ''notas'' and name = ''2099/t83-teste.pdf'''), '0');
    reset role;
  end loop;
  foreach v_txt in array array['executor', 'inativo'] loop
    perform public._t_como(v_txt);
    perform public._t_igual(v_txt || ' não lê os buckets', public._t_conta(
      'select 1 from storage.objects where bucket_id in (''notas'', ''comprovantes-recebimento'')'), '0');
    perform public._t_erra('insert into storage.objects (bucket_id, name) values (''notas'', ''2099/t83-x.pdf'')',
      'row-level security');
    perform public._t_erra('insert into storage.objects (bucket_id, name) values (''comprovantes-recebimento'', '
      '''2099/t83-x.png'')', 'row-level security');
    reset role;
  end loop;
  perform public._t_igual('nenhuma política de alterar ou apagar nos buckets do financeiro',
    (select count(*)::text from pg_policies
     where schemaname = 'storage' and tablename = 'objects' and cmd in ('UPDATE', 'DELETE', 'ALL')
       and (coalesce(qual, '') ~ 'notas|comprovantes' or coalesce(with_check, '') ~ 'notas|comprovantes')), '0');

  -- 11. Auditoria nas 7 tabelas, com valores ---------------------------------------------------------------------------
  perform public._t_igual('auditoria das 7 tabelas', (
    select string_agg(distinct tabela, ',' order by tabela) from public.auditoria
    where tabela in ('documentos_fiscais', 'documento_fiscal_jobs', 'recebimentos', 'pendencias_faturamento',
      'pagamentos_fornecedores', 'custos', 'metas_mensais')
      and em >= now()),
    'custos,documento_fiscal_jobs,documentos_fiscais,metas_mensais,pagamentos_fornecedores,pendencias_faturamento,recebimentos');
  perform public._t_igual('estorno auditado com o valor', (
    select (depois ->> 'motivo_estorno') from public.auditoria
    where tabela = 'recebimentos' and registro_id = v_rec::text and acao = 'update' and 'motivo_estorno' = any (campos_alterados)),
    'Valor errado');
  perform public._t_igual('meta auditada pela chave mês', (
    select count(*)::text from public.auditoria where tabela = 'metas_mensais' and registro_id = '2099-01-01'
      and acao = 'insert'), '1');

  set constraints all immediate;
end
$teste$;

select 'tudo certo' as resultado;

rollback;
