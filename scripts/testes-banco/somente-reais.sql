-- Teste de comportamento da trava "só reais" (T-140, parte 4) contra o banco descartável do CI (npm run teste:banco).
-- Tudo roda numa transação que termina em ROLLBACK: nada fica gravado.
--
--   npx supabase db query -f scripts/testes-banco/somente-reais.sql
--
-- Se algo estiver errado, o script para com "FALHOU: ..."; se tudo passar, devolve "tudo certo". Confere:
--   1. toda coluna do tipo `moeda` (e `configuracao_empresa.moeda_precos`) tem um check que só deixa o real
--      (vale também para tabela nova: quem criar coluna de moeda sem a trava faz este teste falhar);
--   2. recebimentos e pagamentos a fornecedores têm a trava contra cotação e valor em reais;
--   3. a recusa de outra moeda na configuração da empresa, no cliente e no orçamento;
--   4. o bloco de segurança da migração aponta registro fora do real (inclusive a moeda da cópia do job).
-- As recusas de custo, regra de cobrança, nota, recebimento e pagamento em outra moeda estão em custos.sql,
-- pagamentos-fornecedores.sql e financeiro.sql.

begin;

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

-- Mesma contagem do bloco de segurança da migração 20261210100000_somente_reais.sql: devolve o que está fora do real.
create function public._t_bloco() returns text language plpgsql as $$
declare
  alvo record;
  qtd bigint;
  fora text := '';
begin
  for alvo in
    select c.table_name::text as tabela, c.column_name::text as coluna
    from information_schema.columns c
    join information_schema.tables t
      on t.table_schema = c.table_schema and t.table_name = c.table_name
    where c.table_schema = 'public'
      and t.table_type = 'BASE TABLE'
      and c.udt_name = 'moeda'
    union all
    select 'configuracao_empresa', 'moeda_precos'
    order by 1, 2
  loop
    execute format('select count(*) from public.%I where %I::text <> %L', alvo.tabela, alvo.coluna, 'BRL')
      into qtd;
    if qtd > 0 then
      fora := fora || format(' %s.%s: %s;', alvo.tabela, alvo.coluna, qtd);
    end if;
  end loop;
  select count(*) into qtd from public.jobs
    where nullif(orcamento_aprovado ->> 'moeda', '') is not null and orcamento_aprovado ->> 'moeda' <> 'BRL';
  if qtd > 0 then
    fora := fora || format(' jobs.orcamento_aprovado: %s;', qtd);
  end if;
  return fora;
end $$;

do $teste$
declare
  alvo record;
  v_cli uuid;
  v_orc uuid;
  v_sem text;
  v_cfg text;
  v_op uuid := gen_random_uuid();  v_op2 uuid := gen_random_uuid();  v_op3 uuid := gen_random_uuid();
  v_orc2 uuid;  v_orc3 uuid;
begin
  -- 1. Toda coluna de moeda tem a trava -----------------------------------------------------------------------------
  v_sem := '';
  for alvo in
    select c.table_name::text as tabela, c.column_name::text as coluna
    from information_schema.columns c
    join information_schema.tables t on t.table_schema = c.table_schema and t.table_name = c.table_name
    where c.table_schema = 'public' and t.table_type = 'BASE TABLE' and c.udt_name = 'moeda'
    union all select 'configuracao_empresa', 'moeda_precos'
    order by 1, 2
  loop
    if not exists (
      select 1 from pg_constraint k
      where k.conrelid = format('public.%I', alvo.tabela)::regclass and k.contype = 'c'
        and pg_get_constraintdef(k.oid) ~ ('\(' || alvo.coluna || ' = ''BRL''')
        and pg_get_constraintdef(k.oid) not like '%<>%'
    ) then
      v_sem := v_sem || ' ' || alvo.tabela || '.' || alvo.coluna;
    end if;
  end loop;
  perform public._t_igual('colunas de moeda sem a trava de só reais', v_sem, '');

  perform public._t_igual('recebimentos e pagamentos sem cotação',
    (select count(*)::text from pg_constraint
      where conrelid in ('public.recebimentos'::regclass, 'public.pagamentos_fornecedores'::regclass)
        and conname like '%_sem_cotacao'), '2');

  -- 2. Configuração da empresa --------------------------------------------------------------------------------------
  perform public._t_erra('update public.configuracao_empresa set moeda_precos = ''USD''', 'configuracao_empresa_moeda');
  perform public._t_erra('update public.configuracao_empresa set moeda_precos = ''EUR''', 'configuracao_empresa_moeda');
  update public.configuracao_empresa set moeda_precos = 'BRL';
  select moeda_precos into v_cfg from public.configuracao_empresa;
  perform public._t_igual('configuração em reais', v_cfg, 'BRL');

  -- 3. Cliente, orçamento e o que depende deles ---------------------------------------------------------------------
  perform public._t_erra('insert into public.clientes (nome, tipo, moeda) values (''T140 Cliente'', ''pj'', ''USD'')',
    'clientes_somente_reais');
  perform public._t_erra('insert into public.clientes (nome, tipo, moeda) values (''T140 Cliente'', ''pj'', ''EUR'')',
    'clientes_somente_reais');
  perform public._t_erra('insert into public.clientes (nome, tipo, moeda) values (''T140 Cliente'', ''pj'', ''CAD'')',
    'clientes_somente_reais');
  insert into public.clientes (nome, tipo, moeda) values ('T140 Cliente', 'pj', 'BRL') returning id into v_cli;
  perform public._t_erra(format('update public.clientes set moeda = ''USD'' where id = %L', v_cli), 'clientes_somente_reais');

  v_orc := gen_random_uuid();
  perform public._t_erra(format('insert into public.orcamentos (id, numero_legado, cliente_id, moeda) '
    'values (%L, ''T140-'' || %L, %L, ''USD'')', v_orc, v_orc, v_cli), 'orcamentos_somente_reais');
  insert into public.orcamentos (id, numero_legado, cliente_id, moeda) values (v_orc, 'T140-' || v_orc, v_cli, 'BRL');
  perform public._t_erra(format('insert into public.orcamento_opcoes (orcamento_id, moeda, numero) values (%L, ''EUR'', 1)', v_orc),
    'orcamento_opcoes_somente_reais');


  -- 4. A migração aborta com registro fora do real (simulado com a mesma contagem do bloco de segurança da migração;
  -- se aquele bloco mudar, mude `_t_bloco` junto). Primeiro um job com a cópia do orçamento aprovado em dólar, depois
  -- um cliente em dólar (tira-se a trava da tabela dentro da transação) -----------------------------------------------
  perform public._t_igual('sem registro fora do real antes da simulação', public._t_bloco(), '');
  v_orc3 := gen_random_uuid();
  insert into public.orcamentos (id, numero_legado, cliente_id, moeda) values (v_orc3, 'T140-' || v_orc3, v_cli, 'BRL');
  insert into public.orcamento_opcoes (id, orcamento_id, moeda, numero) values (v_op3, v_orc3, 'BRL', 1);
  v_orc2 := gen_random_uuid();
  insert into public.orcamentos (id, numero_legado, cliente_id, moeda) values (v_orc2, 'T140-' || v_orc2, v_cli, 'BRL');
  insert into public.orcamento_opcoes (id, orcamento_id, moeda, numero) values (v_op, v_orc, 'BRL', 1), (v_op2, v_orc2, 'BRL', 1);
  insert into public.jobs (id, orcamento_id, opcao_id, numero, orcamento_aprovado)
    values (gen_random_uuid(), v_orc, v_op, 999140, jsonb_build_object('moeda', 'BRL', 'valor', '10.00'));
  insert into public.jobs (id, orcamento_id, opcao_id, numero, orcamento_aprovado)
    values (gen_random_uuid(), v_orc2, v_op2, 999141, jsonb_build_object('valor', '10.00'));
  perform public._t_igual('cópia em reais ou sem moeda passa', public._t_bloco(), '');
  insert into public.jobs (id, orcamento_id, opcao_id, numero, orcamento_aprovado)
    values (gen_random_uuid(), v_orc3, v_op3, 999142, jsonb_build_object('moeda', 'USD', 'valor', '10.00'));
  perform public._t_igual('cópia do job em dólar é apontada', public._t_bloco(), ' jobs.orcamento_aprovado: 1;');
  alter table public.clientes drop constraint clientes_somente_reais;
  insert into public.clientes (nome, tipo, moeda) values ('T140 Cliente em dólar', 'pj', 'USD');
  perform public._t_igual('cliente em dólar também é apontado', public._t_bloco(), ' clientes.moeda: 1; jobs.orcamento_aprovado: 1;');
  perform public._t_erra('alter table public.clientes add constraint clientes_somente_reais check (moeda = ''BRL'')',
    'violated by some row');
end
$teste$;

select 'tudo certo' as resultado;

rollback;
