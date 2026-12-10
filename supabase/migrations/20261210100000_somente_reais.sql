-- T-140 (parte 4): o sistema só trabalha em reais (ordem do desenvolvedor, 09/12/2026).
-- Só trava, de forma aditiva: não altera dado, função, política nem permissão.
-- O tipo `moeda` mantém os quatro valores (o Postgres não retira valor de enum sem recriar o tipo;
-- isso fica para a parte 7); a trava é um `check` em cada coluna.
-- A migração aborta, sem gravar nada, se houver registro fora do real.

do $$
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

  -- Cópia congelada do orçamento aprovado do job (JSON; não é coluna do tipo `moeda`): o financeiro lê a moeda daqui.
  select count(*) into qtd from public.jobs
    where nullif(orcamento_aprovado ->> 'moeda', '') is not null and orcamento_aprovado ->> 'moeda' <> 'BRL';
  if qtd > 0 then
    fora := fora || format(' jobs.orcamento_aprovado: %s;', qtd);
  end if;

  if fora <> '' then
    raise exception 'Há registro fora do real: converta ou revise antes de publicar (T-140).%', fora;
  end if;
end
$$;

-- Colunas obrigatórias: só o real.
alter table public.cliente_precos add constraint cliente_precos_somente_reais check (moeda = 'BRL');
alter table public.clientes add constraint clientes_somente_reais check (moeda = 'BRL');
alter table public.custos add constraint custos_somente_reais check (moeda = 'BRL');
alter table public.documento_fiscal_jobs add constraint documento_fiscal_jobs_somente_reais check (moeda = 'BRL');
alter table public.documentos_fiscais add constraint documentos_fiscais_somente_reais check (moeda = 'BRL');
alter table public.orcamento_destino_profissionais add constraint orcamento_destino_profissionais_somente_reais check (moeda = 'BRL');
alter table public.orcamento_item_destinos add constraint orcamento_item_destinos_somente_reais check (moeda = 'BRL');
alter table public.orcamento_item_extras add constraint orcamento_item_extras_somente_reais check (moeda = 'BRL');
alter table public.orcamento_itens add constraint orcamento_itens_somente_reais check (moeda = 'BRL');
alter table public.orcamento_opcoes add constraint orcamento_opcoes_somente_reais check (moeda = 'BRL');
alter table public.orcamentos add constraint orcamentos_somente_reais check (moeda = 'BRL');
alter table public.pagamentos_fornecedores add constraint pagamentos_fornecedores_somente_reais check (moeda = 'BRL');
alter table public.precos_padrao add constraint precos_padrao_somente_reais check (moeda = 'BRL');
alter table public.recebimentos add constraint recebimentos_somente_reais check (moeda = 'BRL');
alter table public.regras_cobranca add constraint regras_cobranca_somente_reais check (moeda = 'BRL');
alter table public.taxas_arquivo add constraint taxas_arquivo_somente_reais check (moeda = 'BRL');
-- `metas_mensais` já tem `metas_mensais_moeda check (moeda = 'BRL')`.

-- Colunas que aceitam vazio: vazio ou real.
alter table public.avisos add constraint avisos_somente_reais check (moeda is null or moeda = 'BRL');
alter table public.orcamento_item_destinos add constraint orcamento_item_destinos_fornecedor_somente_reais
  check (fornecedor_moeda is null or fornecedor_moeda = 'BRL');

-- Sem cotação nem conversão: tudo já nasce em reais.
alter table public.recebimentos add constraint recebimentos_sem_cotacao check (cotacao is null and valor_brl is null);
alter table public.pagamentos_fornecedores add constraint pagamentos_fornecedores_sem_cotacao check (cotacao is null and valor_brl is null);

-- Moeda dos preços da empresa: só o real.
alter table public.configuracao_empresa drop constraint configuracao_empresa_moeda;
alter table public.configuracao_empresa add constraint configuracao_empresa_moeda check (moeda_precos = 'BRL');

-- Comentários nas colunas.
do $$
declare
  alvo record;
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
  loop
    execute format('comment on column public.%I.%I is %L', alvo.tabela, alvo.coluna, 'Sempre BRL (T-140); mantida pela regra 3 do AGENTS.md (moeda junto do valor).');
  end loop;
end
$$;
comment on column public.recebimentos.cotacao is 'Sempre nula (T-140): só reais.';
comment on column public.recebimentos.valor_brl is 'Sempre nulo (T-140): só reais.';
comment on column public.pagamentos_fornecedores.cotacao is 'Sempre nula (T-140): só reais.';
comment on column public.pagamentos_fornecedores.valor_brl is 'Sempre nulo (T-140): só reais.';
