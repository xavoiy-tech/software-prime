-- T-198 (resposta final 4 de 30/12: "às vezes uma parte antes e o resto depois") — adiantamento parcial a tradutor.
-- Regras: gestao/tarefas/T-198.md (PR 3), docs/06 "Quando o fornecedor recebe", docs/07 e docs/14.
--
-- O custo do serviço continua um só (docs/07). Cada adiantamento é um pagamento próprio, ligado ao serviço:
--   falta = valor do serviço - adiantamentos em vigor ("em vigor" = pagamento não estornado).
-- O pagamento do resto quita e congela o custo, como antes, e guarda quanto já estava adiantado (custos.adiantado): o valor
-- daquele pagamento é valor_final - adiantado.
--
-- NADA DO QUE JÁ FOI LANÇADO MUDA: nenhuma linha é inserida, alterada ou apagada por esta migração. A coluna nova nasce
-- zero (ninguém tinha adiantamento parcial), então todo pagamento e custo já gravado vale o mesmo que valia.
--
-- Novo: tabela custo_adiantamentos; coluna custos.adiantado; registrar_adiantamento_fornecedor; quatro internas e dois
-- gatilhos. Recriadas com a mesma assinatura, por cópia da última versão mais os trechos marcados "T-198 (PR 3)":
--   registrar_pagamento_fornecedor   20261230210000   paga só o que falta; confere o já adiantado e a versão da parte.
--   estornar_pagamento_fornecedor    20261209180000   estorna também o adiantamento; recusa se o resto já foi pago.
--   estrutura_do_job_para_mudanca    20261215010000   adiantamento conta como pago ("Tirar do job").
--   desfazer_aprovacao               20261211200100   recusa com adiantamento em vigor.
--   partes_externas_dos_jobs         20261216120000   ganha a coluna versao (por isso cai e nasce de novo, com os mesmos grants).
--   custo_da_parte_esta_pago         20261209100000   passa a contar o adiantamento. Quem a usa recusa mexer no serviço com
--                                                     dinheiro pago: dividir a etapa (salvar_alocacao), começar por documento
--                                                     (iniciar_parte), desfazer a correção (desfazer_correcao) e os dois
--                                                     gatilhos abaixo. Dividir com adiantamento pagaria a mais: o adiantado
--                                                     fica na primeira parte e a parte nova pediria o valor cheio dela.
--   job_etapa_partes_custo_executor e job_etapa_partes_custo_remover   20261209100000   frase própria do adiantamento.
-- Concluir, desfazer a conclusão (desfazer_conclusao) e reabrir (job_etapa_partes_custo_reabrir) não olham adiantamento.

-- 1. custo_adiantamentos ---------------------------------------------------------------------------------------------------

create table public.custo_adiantamentos (
  id            uuid primary key default gen_random_uuid(),
  -- Um pagamento de adiantamento é de um serviço só.
  pagamento_id  uuid not null unique,
  job_id        uuid not null references public.jobs (id) on delete restrict,
  parte_id      uuid not null references public.job_etapa_partes (id) on delete restrict,
  fornecedor_id uuid not null references public.pessoas (id) on delete restrict,
  valor         numeric(14,2) not null,
  moeda         public.moeda not null default 'BRL',
  criado_por    uuid default public.pessoa_atual_id() references public.pessoas (id) on delete restrict,
  criado_em     timestamptz not null default now(),
  constraint custo_adiantamentos_valor check (valor > 0),
  constraint custo_adiantamentos_somente_reais check (moeda = 'BRL'),
  -- O pagamento é do mesmo fornecedor e da mesma moeda (como em custos, T-83 D8).
  constraint custo_adiantamentos_pagamento foreign key (pagamento_id, fornecedor_id, moeda)
    references public.pagamentos_fornecedores (id, fornecedor_id, moeda) on delete restrict
);

comment on table public.custo_adiantamentos is
  'T-198: parte do valor de um serviço paga ao tradutor "adiantado" antes de o serviço terminar. Um por pagamento; em vigor '
  'enquanto o pagamento não for estornado. Não se altera nem se apaga: errado, estorna o pagamento. O custo do serviço '
  '(custos) continua um só; falta = valor do serviço menos os adiantamentos em vigor.';
comment on column public.custo_adiantamentos.moeda is 'Sempre BRL (T-140); mantida pela regra 3 do AGENTS.md (moeda junto do valor).';

create index custo_adiantamentos_parte on public.custo_adiantamentos (parte_id);
create index custo_adiantamentos_job on public.custo_adiantamentos (job_id);
create index custo_adiantamentos_fornecedor on public.custo_adiantamentos (fornecedor_id);

-- Integridade por qualquer caminho: na entrada, a parte é do job e do fornecedor e o pagamento está em vigor com o mesmo
-- valor; depois, nada muda nem se apaga.
create function public.custo_adiantamentos_valida() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if tg_op <> 'INSERT' then
    raise exception 'Adiantamento registrado não se altera nem se apaga: estorne o pagamento e registre de novo.';
  end if;
  if not exists (
    select 1 from public.job_etapa_partes p join public.job_etapas e on e.id = p.etapa_id
    where p.id = new.parte_id and e.job_id = new.job_id and p.executor_id = new.fornecedor_id
  ) then
    raise exception 'O adiantamento precisa ser de uma parte deste job e do tradutor dela.';
  end if;
  if not exists (
    select 1 from public.pagamentos_fornecedores g
    where g.id = new.pagamento_id and g.estornado_em is null and g.valor = new.valor
  ) then
    raise exception 'O pagamento do adiantamento precisa estar em vigor e ter o mesmo valor.';
  end if;
  if exists (select 1 from public.custos c where c.pagamento_id = new.pagamento_id) then
    raise exception 'Este pagamento já quita um serviço: não pode ser adiantamento.';
  end if;
  return new;
end $$;

create trigger custo_adiantamentos_valida before insert or update or delete on public.custo_adiantamentos
for each row execute function public.custo_adiantamentos_valida();

revoke all on function public.custo_adiantamentos_valida() from public, anon, authenticated, service_role;

-- Permissões: leem coordenação e financeiro (como custos e pagamentos); ninguém grava direto; ninguém altera nem apaga.
alter table public.custo_adiantamentos enable row level security;
create policy custo_adiantamentos_leitura on public.custo_adiantamentos
for select to authenticated
using ((select public.tem_perfil('{coordenacao,financeiro}')));
revoke all on table public.custo_adiantamentos from public, anon, authenticated, service_role;
grant select on table public.custo_adiantamentos to authenticated;
-- Dados de teste (chave de serviço).
grant select, insert on table public.custo_adiantamentos to service_role;

select public.ativar_auditoria('public.custo_adiantamentos');

-- 2. custos.adiantado --------------------------------------------------------------------------------------------------------

alter table public.custos
  add column adiantado numeric(14,2) not null default 0,
  add constraint custos_valores_adiantado check (adiantado >= 0 and adiantado <= valor_final);

comment on column public.custos.adiantado is
  'T-198: quanto do serviço já estava adiantado quando o resto foi pago (pagamento_id). O valor daquele pagamento é '
  'valor_final - adiantado. Sem pagamento, zero.';

-- 3. Internas ------------------------------------------------------------------------------------------------------------------

create function public.parte_adiantado_em_vigor(p_parte_id uuid) returns numeric
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(sum(a.valor), 0)::numeric(14,2)
  from public.custo_adiantamentos a
  join public.pagamentos_fornecedores g on g.id = a.pagamento_id
  where a.parte_id = p_parte_id and g.estornado_em is null
$$;
comment on function public.parte_adiantado_em_vigor(uuid) is
  'T-198 (interna): soma dos adiantamentos em vigor da parte (zero sem nenhum, ou para origem que não é parte).';

create function public.parte_tem_adiantamento(p_parte_id uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (
    select 1 from public.custo_adiantamentos a
    join public.pagamentos_fornecedores g on g.id = a.pagamento_id
    where a.parte_id = p_parte_id and g.estornado_em is null
  )
$$;
comment on function public.parte_tem_adiantamento(uuid) is 'T-198 (interna): a parte tem adiantamento em vigor?';

-- O serviço quitado (o pagamento do resto, ou de tudo, em vigor): o que custo_da_parte_esta_pago respondia antes.
create function public.custo_da_parte_quitado(p_parte_id uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (
    select 1 from public.custos c
    join public.pagamentos_fornecedores p on p.id = c.pagamento_id
    where c.parte_id = p_parte_id and p.estornado_em is null
  )
$$;
comment on function public.custo_da_parte_quitado(uuid) is
  'T-198 (interna): a parte tem custo com o pagamento em vigor (quitada e congelada)? Adiantamento não conta.';

create or replace function public.custo_da_parte_esta_pago(p_parte_id uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select public.custo_da_parte_quitado(p_parte_id) or public.parte_tem_adiantamento(p_parte_id)
$$;
comment on function public.custo_da_parte_esta_pago(uuid) is
  'T-85/T-198 (interna): há dinheiro pago em vigor por esta parte (quitação ou adiantamento)? Com ele, a parte não troca de '
  'tradutor, não sai e a etapa não se divide.';

-- O que faz o valor do serviço: as partes da etapa (e as que dividem a mesma cotação), com tradutor, palavras, divisão e se
-- estão concluídas, e as palavras e páginas do item. Não entram início, pausa, prazo nem prioridade (não mudam o valor).
create function public.parte_versao_do_pagamento(p_parte_id uuid) returns text
language sql stable security definer set search_path = public, pg_temp as $$
  select md5(concat_ws('#',
    (select string_agg(concat_ws('|', q.id, coalesce(q.executor_id::text, '-'), coalesce(q.palavras::text, '-'),
              coalesce(q.palavras_contadas::text, '-'), coalesce(q.parcial_id::text, '-'), (q.concluida_em is not null),
              coalesce((select string_agg(pa.arquivo_id::text, ',' order by pa.arquivo_id)
                        from public.parte_arquivos pa where pa.parte_id = q.id), '-')), ';' order by q.id)
     from public.job_etapas g join public.job_etapa_partes q on q.etapa_id = g.id
     where g.job_id = e.job_id
       and (g.id = e.id
            or (g.etapa_cod = e.etapa_cod and g.item_id is not distinct from e.item_id
                and g.destino_id is not distinct from e.destino_id and g.removida_em is null and g.desfeita_em is null
                and g.origem <> 'correcao' and g.rodada <= 1))),
    (select coalesce(i.palavras::text, '-') from public.orcamento_itens i where i.id = e.item_id),
    (select string_agg(concat_ws('|', ia.id, coalesce(ia.palavras::text, '-'), coalesce(ia.palavras_word::text, '-'),
              coalesce(ia.paginas::text, '-')), ';' order by ia.id)
     from public.orcamento_item_arquivos ia where ia.item_id = e.item_id)))
  from public.job_etapa_partes p join public.job_etapas e on e.id = p.etapa_id
  where p.id = p_parte_id
$$;
comment on function public.parte_versao_do_pagamento(uuid) is
  'T-198 (interna): resumo (md5) do que faz o valor calculado da parte. Sai em partes_externas_dos_jobs e volta ao pagar: '
  'diferente = o serviço foi dividido, mudou de tradutor ou de palavras, ou foi concluído depois da leitura da tela.';

revoke all on function public.parte_adiantado_em_vigor(uuid) from public, anon, authenticated, service_role;
revoke all on function public.parte_tem_adiantamento(uuid) from public, anon, authenticated, service_role;
revoke all on function public.custo_da_parte_quitado(uuid) from public, anon, authenticated, service_role;
revoke all on function public.parte_versao_do_pagamento(uuid) from public, anon, authenticated, service_role;

-- O adiantado da linha só existe junto do pagamento que quitou o resto, e é o que estava em vigor naquela hora. Sem
-- pagamento (valor informado de novo depois do estorno) volta a zero: informar_custo e limpar_custo_manual não mudam.
create function public.custos_adiantado_confere() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.pagamento_id is null then
    new.adiantado := 0;
  elsif tg_op = 'INSERT' or new.pagamento_id is distinct from old.pagamento_id
        or new.adiantado is distinct from old.adiantado then
    if new.adiantado <> public.parte_adiantado_em_vigor(new.parte_id) then
      raise exception 'O valor adiantado do custo precisa ser o que está em vigor.';
    end if;
    if exists (select 1 from public.custo_adiantamentos a where a.pagamento_id = new.pagamento_id) then
      raise exception 'O pagamento de um adiantamento não quita o serviço.';
    end if;
  end if;
  return new;
end $$;

-- Depois de custos_valida (os gatilhos rodam por ordem de nome), que recusa primeiro o custo já pago.
create trigger custos_valida_adiantado before insert or update on public.custos
for each row execute function public.custos_adiantado_confere();

revoke all on function public.custos_adiantado_confere() from public, anon, authenticated, service_role;

-- 4. registrar_adiantamento_fornecedor -----------------------------------------------------------------------------------------
-- p_valor: o que foi pago agora. p_ja_adiantado: o que a tela mostrava como já adiantado. p_versao: a versão da parte que a
-- tela leu (partes_externas_dos_jobs).

create function public.registrar_adiantamento_fornecedor(
  p_parte_id     uuid,
  p_data         date,
  p_valor        numeric,
  p_ja_adiantado numeric,
  p_versao       text
) returns jsonb
language plpgsql security definer set search_path = public, pg_temp set lock_timeout = '5s' as $$
declare
  v_eu     uuid := public.pessoa_atual_id();
  v_job_id uuid;
  v_forn   uuid;
  v_job    public.jobs;
  v_parte  public.job_etapa_partes;
  v_etapa  public.job_etapas;
  v_c      public.custos;
  v_ja     numeric(14,2);
  v_manual numeric(14,2);
  v_forma  text;
  v_pag    uuid;
begin
  if v_eu is null or not public.tem_perfil('{coordenacao,financeiro}') then
    raise exception 'Só a coordenação e o financeiro registram pagamentos.' using errcode = '42501';
  end if;

  if p_parte_id is null then
    raise exception 'Serviço não encontrado.';
  end if;
  if p_data is null then
    raise exception 'Informe a data do pagamento.';
  end if;
  if p_data > (now() at time zone 'America/Sao_Paulo')::date then
    raise exception 'A data do pagamento não pode ser no futuro.';
  end if;
  if p_valor is null then
    raise exception 'Informe o valor pago agora.';
  end if;
  if p_valor <= 0 then
    raise exception 'O valor pago agora precisa ser maior que zero.';
  end if;
  if p_valor <> round(p_valor, 2) then
    raise exception 'O valor precisa ter no máximo duas casas decimais.';
  end if;
  if p_valor >= 1000000000000 then
    raise exception 'Valor grande demais.';
  end if;

  -- Trava do job (a mesma das outras funções do financeiro); depois lê de novo a origem, já travada.
  select o.job_id into v_job_id from public.custo_origem(p_parte_id, null, null) o;
  v_job := public.job_travar(v_job_id);
  select o.job_id, o.fornecedor_id into v_job_id, v_forn from public.custo_origem(p_parte_id, null, null) o;
  if v_job_id is distinct from v_job.id then
    raise exception 'A alocação deste job foi alterada por outra pessoa. Feche e abra de novo.' using errcode = 'PT409';
  end if;
  select * into v_parte from public.job_etapa_partes p where p.id = p_parte_id;
  select * into v_etapa from public.job_etapas e where e.id = v_parte.etapa_id;

  if v_job.aprovacao_desfeita_em is not null then
    raise exception 'Este job não está mais ativo.';
  end if;
  if v_job.cancelado_em is not null then
    raise exception 'Este job foi cancelado.';
  end if;
  if v_job.liberado_em is not null then
    raise exception 'Este job já foi liberado.';
  end if;
  if v_etapa.removida_em is not null or v_etapa.desfeita_em is not null then
    raise exception 'Esta etapa foi removida do job.';
  end if;
  if v_forn is null then
    raise exception 'Esta parte não tem executor.';
  end if;
  if not exists (select 1 from public.pessoas pe where pe.id = v_forn and pe.tipo = 'EXT') then
    raise exception 'O pagamento é para fornecedor externo.';
  end if;
  if not exists (select 1 from public.externos x where x.pessoa_id = v_forn and x.pagamento_modo = 'antecipado') then
    raise exception 'Só o tradutor que recebe adiantado (no cadastro) recebe uma parte antes.';
  end if;
  if v_parte.concluida_em is not null then
    raise exception 'Este serviço já foi concluído: registre o pagamento do que falta.';
  end if;
  if public.custo_da_parte_quitado(p_parte_id) then
    raise exception 'Este serviço já foi pago.';
  end if;

  -- A tela precisa ter lido o serviço como ele está: a mesma divisão e os mesmos adiantamentos. É o que impede pagar duas
  -- vezes por uma aba antiga ou por duas pessoas ao mesmo tempo (a segunda espera a trava e encontra outro valor adiantado).
  if p_versao is null then
    raise exception 'Esta tela está desatualizada. Atualize a página e confira o valor antes de pagar.';
  end if;
  if p_versao is distinct from public.parte_versao_do_pagamento(p_parte_id) then
    raise exception 'Este serviço mudou depois que a lista foi lida. Feche, confira o valor e tente de novo.'
      using errcode = 'PT409';
  end if;
  v_ja := public.parte_adiantado_em_vigor(p_parte_id);
  if coalesce(p_ja_adiantado, 0) <> v_ja then
    raise exception 'O valor adiantado deste serviço foi alterado por outra pessoa. Feche e abra de novo.'
      using errcode = 'PT409';
  end if;

  -- O serviço precisa ter valor. Informado à mão: a soma não passa dele. Calculado: a conta é do domínio (custos.ts); aqui se
  -- confere que há de onde calcular (cotação ou regra deste fornecedor) e que não é correção, que não tem custo.
  select * into v_c from public.custos c where c.parte_id = p_parte_id for update;
  if found and v_c.valor_manual is not null and v_c.fornecedor_id = v_forn then
    v_manual := v_c.valor_manual;
  end if;
  if v_manual is not null then
    if v_ja + p_valor > v_manual then
      raise exception 'O valor pago agora passa do que falta pagar deste serviço.';
    end if;
  elsif v_etapa.origem = 'correcao' or v_etapa.rodada > 1 or not (
    exists (select 1 from public.regras_cobranca r where r.pessoa_id = v_forn and r.ativo)
    or exists (
      select 1 from public.orcamento_item_destinos d
      where d.id = v_etapa.destino_id and d.fornecedor_id = v_forn and d.fornecedor_valor > 0)
  ) then
    raise exception 'Informe o valor do serviço antes de registrar o adiantamento.';
  end if;

  -- A forma é a do cadastro do fornecedor (como em registrar_pagamento_fornecedor).
  select e.forma_pagamento into v_forma
  from public.externos e join public.formas_pagamento f on f.codigo = e.forma_pagamento and f.uso_fornecedor
  where e.pessoa_id = v_forn;

  perform set_config('app.contexto', format('adiantamento a fornecedor (job %s)', v_job.numero), true);
  insert into public.pagamentos_fornecedores (fornecedor_id, valor, moeda, data, forma_pagamento)
  values (v_forn, p_valor, 'BRL', p_data, v_forma)
  returning id into v_pag;
  insert into public.custo_adiantamentos (pagamento_id, job_id, parte_id, fornecedor_id, valor, moeda)
  values (v_pag, v_job.id, p_parte_id, v_forn, p_valor, 'BRL');

  return jsonb_build_object('pagamento_id', v_pag, 'valor', p_valor::numeric(14,2), 'adiantado', (v_ja + p_valor)::numeric(14,2));
end $$;

comment on function public.registrar_adiantamento_fornecedor(uuid, date, numeric, numeric, text) is
  'T-198: registra o pagamento de uma parte do valor de um serviço ainda não concluído, de tradutor "adiantado". O custo do '
  'serviço não muda; o resto se paga depois por registrar_pagamento_fornecedor. Recusa job cancelado ou liberado, serviço '
  'concluído, quitado ou sem valor, adiantado ou versão diferentes dos lidos pela tela e soma acima do valor informado. Só '
  'coordenação e financeiro.';

revoke all on function public.registrar_adiantamento_fornecedor(uuid, date, numeric, numeric, text)
  from public, anon, authenticated, service_role;
grant execute on function public.registrar_adiantamento_fornecedor(uuid, date, numeric, numeric, text) to authenticated;

-- 5. registrar_pagamento_fornecedor ----------------------------------------------------------------------------------------------
-- Cada item pode trazer "adiantado" (o que a tela leu como já adiantado; ausente = 0) e "versao". "valor" continua sendo o
-- custo inteiro do serviço; o pagamento é a soma do que falta.
create or replace function public.registrar_pagamento_fornecedor(
  p_fornecedor_id uuid,
  p_data          date,
  p_custos        jsonb
) returns jsonb
language plpgsql security definer set search_path = public, pg_temp set lock_timeout = '5s' as $$
declare
  v_eu      uuid := public.pessoa_atual_id();
  v_item    jsonb;
  v_txt     text;
  v_regex   constant text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
  v_partes  uuid[] := '{}';
  v_destinos uuid[] := '{}';
  v_profs   uuid[] := '{}';
  v_valores numeric[] := '{}';
  v_regras  uuid[] := '{}';
  v_vencs   date[] := '{}';
  v_adiants numeric[] := '{}';   -- T-198 (PR 3): quanto a tela leu como já adiantado
  v_versoes text[] := '{}';      -- T-198 (PR 3): parte_versao_do_pagamento lida pela tela
  v_jobs    uuid[] := '{}';
  v_ordem   uuid[];
  v_n       integer;
  v_i       integer;
  v_id      uuid;
  v_valor   numeric;
  v_origens integer;
  v_job_id  uuid;
  v_forn    uuid;
  v_job     public.jobs;
  v_c       public.custos;
  v_achou   boolean;
  v_manual  boolean;
  v_moeda   public.moeda;
  v_cot_v   numeric;
  v_cot_m   public.moeda;
  v_cot_f   uuid;
  v_regra_m public.moeda;
  v_total   numeric(14,2) := 0;
  v_forma   text;
  v_pag     uuid;
begin
  if v_eu is null or not public.tem_perfil('{coordenacao,financeiro}') then
    raise exception 'Só a coordenação e o financeiro registram pagamentos.' using errcode = '42501';
  end if;

  -- Entrada: fornecedor, data e a lista.
  if p_fornecedor_id is null then
    raise exception 'Escolha o fornecedor.';
  end if;
  if not exists (select 1 from public.pessoas p where p.id = p_fornecedor_id) then
    raise exception 'Fornecedor não encontrado.';
  end if;
  if not exists (select 1 from public.pessoas p where p.id = p_fornecedor_id and p.tipo = 'EXT') then
    raise exception 'O pagamento é para fornecedor externo.';
  end if;
  if p_data is null then
    raise exception 'Informe a data do pagamento.';
  end if;
  if p_data > (now() at time zone 'America/Sao_Paulo')::date then
    raise exception 'A data do pagamento não pode ser no futuro.';
  end if;
  if p_custos is null or jsonb_typeof(p_custos) <> 'array' or jsonb_array_length(p_custos) = 0 then
    raise exception 'Escolha ao menos um serviço.';
  end if;
  if jsonb_array_length(p_custos) > 200 then
    raise exception 'Serviços demais de uma vez.';
  end if;

  for v_item in select value from jsonb_array_elements(p_custos) loop
    if jsonb_typeof(v_item) <> 'object' then
      raise exception 'Serviço não encontrado.';
    end if;
    -- Exatamente uma origem, como uuid válido.
    v_origens := 0;
    foreach v_txt in array array['parte_id', 'destino_id', 'profissional_id'] loop
      if coalesce(jsonb_typeof(v_item -> v_txt), 'null') <> 'null' then
        v_origens := v_origens + 1;
      end if;
    end loop;
    if v_origens <> 1 then
      raise exception 'Informe uma só origem do custo.';
    end if;
    foreach v_txt in array array['parte_id', 'destino_id', 'profissional_id', 'regra_id'] loop
      if coalesce(jsonb_typeof(v_item -> v_txt), 'null') <> 'null'
         and (jsonb_typeof(v_item -> v_txt) <> 'string' or (v_item ->> v_txt) !~* v_regex) then
        raise exception 'Serviço não encontrado.';
      end if;
    end loop;
    v_partes := v_partes || (v_item ->> 'parte_id')::uuid;
    v_destinos := v_destinos || (v_item ->> 'destino_id')::uuid;
    v_profs := v_profs || (v_item ->> 'profissional_id')::uuid;
    v_regras := v_regras || (v_item ->> 'regra_id')::uuid;

    v_txt := v_item ->> 'valor';
    if v_txt is null or btrim(v_txt) = '' then
      raise exception 'Informe o valor.';
    end if;
    if jsonb_typeof(v_item -> 'valor') not in ('number', 'string') or v_txt !~ '^-?[0-9]+(\.[0-9]+)?$' then
      raise exception 'Valor inválido.';
    end if;
    v_valor := v_txt::numeric;
    if v_valor <= 0 then
      raise exception 'O valor de cada serviço precisa ser maior que zero.';
    end if;
    if v_valor <> round(v_valor, 2) then
      raise exception 'O valor precisa ter no máximo duas casas decimais.';
    end if;
    if v_valor >= 1000000000000 then
      raise exception 'Valor grande demais.';
    end if;
    v_valores := v_valores || v_valor;

    v_txt := v_item ->> 'vencimento';
    if coalesce(jsonb_typeof(v_item -> 'vencimento'), 'null') <> 'null' then
      if jsonb_typeof(v_item -> 'vencimento') <> 'string' or v_txt !~ '^\d{4}-\d{2}-\d{2}$' then
        raise exception 'Vencimento inválido.';
      end if;
      begin
        v_vencs := v_vencs || v_txt::date;
      exception when others then
        raise exception 'Vencimento inválido.';
      end;
    else
      v_vencs := v_vencs || null::date;
    end if;

    -- T-198 (PR 3): o que a tela leu como já adiantado (ausente = nada) e a versão da parte.
    v_txt := v_item ->> 'adiantado';
    if coalesce(jsonb_typeof(v_item -> 'adiantado'), 'null') = 'null' then
      v_adiants := v_adiants || 0::numeric;
    elsif jsonb_typeof(v_item -> 'adiantado') not in ('number', 'string') or v_txt !~ '^[0-9]{1,12}(\.[0-9]{1,2})?$' then
      raise exception 'Valor adiantado inválido.';
    else
      v_adiants := v_adiants || v_txt::numeric;
    end if;
    v_versoes := v_versoes || (v_item ->> 'versao');
  end loop;
  v_n := cardinality(v_valores);

  -- A mesma origem não entra duas vezes.
  if (select count(distinct coalesce(v_partes[i], v_destinos[i], v_profs[i])) from generate_series(1, v_n) as i) <> v_n then
    raise exception 'Serviço repetido na lista.';
  end if;

  -- Job de cada origem (leitura sem trava, só para saber quais travar; recusa origem inexistente).
  for v_i in 1 .. v_n loop
    select o.job_id into v_job_id from public.custo_origem(v_partes[v_i], v_destinos[v_i], v_profs[v_i]) o;
    v_jobs := v_jobs || v_job_id;
  end loop;

  -- Jobs em ordem de id (a mesma de todas as funções do financeiro).
  select array_agg(x.id order by x.id) into v_ordem from (select distinct unnest(v_jobs) as id) as x;
  foreach v_id in array v_ordem loop
    perform public.job_travar(v_id);
  end loop;

  -- Com os jobs travados: confere cada custo e soma.
  for v_i in 1 .. v_n loop
    select o.job_id, o.fornecedor_id into v_job_id, v_forn
    from public.custo_origem(v_partes[v_i], v_destinos[v_i], v_profs[v_i]) o;
    if v_job_id is distinct from v_jobs[v_i] then
      raise exception 'A alocação deste job foi alterada por outra pessoa. Feche e abra de novo.' using errcode = 'PT409';
    end if;
    select * into v_job from public.jobs j where j.id = v_job_id;
    if v_job.aprovacao_desfeita_em is not null then
      raise exception 'Este job não está mais ativo.';
    end if;

    if v_profs[v_i] is not null and v_forn is null then
      raise exception 'Este intérprete ainda não foi escolhido.';
    end if;
    if v_forn is distinct from p_fornecedor_id then
      raise exception 'Este serviço não é mais deste fornecedor. Feche e abra de novo.';
    end if;

    if v_partes[v_i] is not null then
      if exists (
        select 1 from public.job_etapa_partes p join public.job_etapas e on e.id = p.etapa_id
        where p.id = v_partes[v_i] and (e.removida_em is not null or e.desfeita_em is not null)
      ) then
        raise exception 'Esta etapa foi removida do job.';
      end if;
      -- T-198: o tradutor "adiantado" também recebe antes de concluir, em job que não está cancelado nem liberado.
      if exists (select 1 from public.job_etapa_partes p where p.id = v_partes[v_i] and p.concluida_em is null
          and not (v_job.cancelado_em is not null and p.iniciada_em is not null)
          and not (v_job.cancelado_em is null and v_job.liberado_em is null and exists (
            select 1 from public.externos x where x.pessoa_id = p_fornecedor_id and x.pagamento_modo = 'antecipado'))) then
        raise exception 'Esta parte ainda não foi concluída.';
      end if;
    else
      if v_job.pronto_em is null then
        raise exception 'Este serviço só se paga depois de marcado como realizado.';
      end if;
      if v_destinos[v_i] is not null then
        if exists (
          select 1 from public.job_etapas e
          where e.job_id = v_job.id and e.destino_id = v_destinos[v_i] and e.removida_em is null and e.desfeita_em is null
        ) then
          raise exception 'Este serviço tem etapas: o custo é de cada parte.';
        end if;
        if exists (select 1 from public.orcamento_destino_profissionais pr where pr.destino_id = v_destinos[v_i]) then
          raise exception 'Este serviço tem intérpretes: o custo é de cada um.';
        end if;
      end if;
    end if;

    -- A linha do custo, se já existe.
    select * into v_c from public.custos c
    where c.parte_id is not distinct from v_partes[v_i] and c.destino_id is not distinct from v_destinos[v_i]
      and c.profissional_id is not distinct from v_profs[v_i]
    for update;
    v_achou := found;
    v_manual := false;
    if v_achou then
      if v_c.pagamento_id is not null and exists (
        select 1 from public.pagamentos_fornecedores pg where pg.id = v_c.pagamento_id and pg.estornado_em is null
      ) then
        raise exception 'Este serviço já foi pago.';
      end if;
      -- Valor informado só vale para o fornecedor para quem foi informado.
      v_manual := v_c.valor_manual is not null and v_c.fornecedor_id = v_forn;
    end if;

    -- T-198 (PR 3): o serviço precisa estar como a tela o leu. O valor calculado por regra vem da tela, e uma divisão
    -- (ou palavras, conclusão) feita depois da leitura o deixaria velho: a parte seria paga pelo serviço inteiro. Na parte
    -- aberta a versão é obrigatória; na concluída, que não se divide mais, a tela publicada antes desta ainda serve.
    if v_partes[v_i] is not null then
      if v_versoes[v_i] is null then
        if exists (select 1 from public.job_etapa_partes p where p.id = v_partes[v_i] and p.concluida_em is null)
           and v_job.cancelado_em is null then
          raise exception 'Esta tela está desatualizada. Atualize a página e confira o valor antes de pagar.';
        end if;
      elsif v_versoes[v_i] is distinct from public.parte_versao_do_pagamento(v_partes[v_i]) then
        raise exception 'Este serviço mudou depois que a lista foi lida. Feche, confira o valor e tente de novo.'
          using errcode = 'PT409';
      end if;
    end if;
    -- T-198 (PR 3): paga-se só o que falta, e o já adiantado precisa ser o que a tela mostrou.
    if v_adiants[v_i] <> public.parte_adiantado_em_vigor(v_partes[v_i]) then
      raise exception 'O valor adiantado deste serviço foi alterado por outra pessoa. Feche e abra de novo.'
        using errcode = 'PT409';
    end if;
    if v_valores[v_i] <= v_adiants[v_i] then
      raise exception 'Não falta pagar nada deste serviço: o valor adiantado já cobre o custo.';
    end if;

    if v_manual then
      if v_c.moeda <> 'BRL' then
        raise exception 'Este custo não está em reais. O sistema trabalha só em reais.';
      end if;
      if v_valores[v_i] <> v_c.valor_manual then
        raise exception 'O custo deste serviço foi alterado por outra pessoa. Feche e abra de novo.';
      end if;
    elsif v_partes[v_i] is not null then
      if v_regras[v_i] is not null then
        select rc.moeda into v_regra_m from public.regras_cobranca rc
        where rc.id = v_regras[v_i] and rc.pessoa_id = v_forn;
        if v_regra_m is null then
          raise exception 'Esta regra de cobrança não é do fornecedor da parte.';
        end if;
        if v_regra_m <> 'BRL' then
          raise exception 'Este custo não está em reais. O sistema trabalha só em reais.';
        end if;
      else
        select d.fornecedor_valor, d.fornecedor_moeda, d.fornecedor_id into v_cot_v, v_cot_m, v_cot_f
        from public.job_etapa_partes p
        join public.job_etapas e on e.id = p.etapa_id
        join public.orcamento_item_destinos d on d.id = e.destino_id
        where p.id = v_partes[v_i];
        if v_cot_f is distinct from v_forn or v_cot_m is null or v_cot_v is distinct from v_valores[v_i] then
          raise exception 'Sem regra nem cotação deste fornecedor com esse valor: não há valor calculado.';
        end if;
        if v_cot_m <> 'BRL' then
          raise exception 'Este custo não está em reais. O sistema trabalha só em reais.';
        end if;
      end if;
    else
      if v_regras[v_i] is not null then
        raise exception 'Este custo vem do orçamento, não de regra de cobrança.';
      end if;
      if v_destinos[v_i] is not null then
        select d.fornecedor_valor, d.fornecedor_moeda into v_cot_v, v_cot_m
        from public.orcamento_item_destinos d where d.id = v_destinos[v_i];
      else
        select pr.valor, pr.moeda into v_cot_v, v_cot_m
        from public.orcamento_destino_profissionais pr where pr.id = v_profs[v_i];
      end if;
      if v_cot_v is null or v_cot_m is null or v_cot_v is distinct from v_valores[v_i] then
        raise exception 'Sem valor no orçamento: não há valor calculado.';
      end if;
      if v_cot_m <> 'BRL' then
        raise exception 'Este custo não está em reais. O sistema trabalha só em reais.';
      end if;
    end if;

    v_total := v_total + v_valores[v_i] - v_adiants[v_i];   -- T-198 (PR 3): só o que falta
  end loop;

  if v_total <= 0 then
    raise exception 'O total do pagamento precisa ser maior que zero.';
  end if;
  if v_total >= 1000000000000 then
    raise exception 'Valor grande demais.';
  end if;

  -- A forma é a do cadastro do fornecedor (só se for uma forma de fornecedor; nulo = o cadastro não informa).
  select e.forma_pagamento into v_forma
  from public.externos e join public.formas_pagamento f on f.codigo = e.forma_pagamento and f.uso_fornecedor
  where e.pessoa_id = p_fornecedor_id;

  perform set_config('app.contexto', format('pagamento a fornecedor: %s serviço(s)', v_n), true);
  insert into public.pagamentos_fornecedores (fornecedor_id, valor, moeda, data, forma_pagamento)
  values (p_fornecedor_id, v_total, 'BRL', p_data, v_forma)
  returning id into v_pag;

  -- Grava ou atualiza a linha de cada custo e liga ao pagamento. Congela o valor (bug 4).
  for v_i in 1 .. v_n loop
    select o.job_id, o.fornecedor_id into v_job_id, v_forn
    from public.custo_origem(v_partes[v_i], v_destinos[v_i], v_profs[v_i]) o;

    select * into v_c from public.custos c
    where c.parte_id is not distinct from v_partes[v_i] and c.destino_id is not distinct from v_destinos[v_i]
      and c.profissional_id is not distinct from v_profs[v_i];
    if found then
      v_manual := v_c.valor_manual is not null and v_c.fornecedor_id = v_forn;
      update public.custos c
      set fornecedor_id = v_forn,
          moeda = 'BRL',
          pagamento_id = v_pag,
          vencimento = coalesce(v_vencs[v_i], c.vencimento),
          valor_manual = case when v_manual then c.valor_manual end,
          valor_calculado = case when v_manual then c.valor_calculado else v_valores[v_i] end,
          valor_final = v_valores[v_i],
          adiantado = v_adiants[v_i],   -- T-198 (PR 3)
          regra_id = case when v_manual then c.regra_id else v_regras[v_i] end,
          calculado_em = case when v_manual then c.calculado_em else now() end
      where c.id = v_c.id;
    else
      insert into public.custos (job_id, parte_id, destino_id, profissional_id, fornecedor_id, regra_id,
                                 valor_calculado, valor_final, moeda, vencimento, calculado_em, pagamento_id, adiantado)
      values (v_job_id, v_partes[v_i], v_destinos[v_i], v_profs[v_i], v_forn, v_regras[v_i],
              v_valores[v_i], v_valores[v_i], 'BRL', v_vencs[v_i], now(), v_pag, v_adiants[v_i]);
    end if;
  end loop;

  return jsonb_build_object('pagamento_id', v_pag, 'valor', v_total, 'custos', v_n);
end $$;

comment on function public.registrar_pagamento_fornecedor(uuid, date, jsonb) is
  'T-89/T-177/T-198: um pagamento em reais a um fornecedor externo, que quita e congela os custos listados (tudo ou nada). '
  'O pagamento é a soma do que falta de cada serviço (valor menos adiantamentos em vigor); adiantado ou versão da parte '
  'diferentes dos lidos pela tela são recusados, e a parte aberta exige a versão. Parte não concluída só entra em job '
  'cancelado, se já iniciada, ou de tradutor "adiantado" em job não cancelado nem liberado. Só coordenação e financeiro.';

-- 6. estornar_pagamento_fornecedor -----------------------------------------------------------------------------------------------
create or replace function public.estornar_pagamento_fornecedor(p_id uuid, p_motivo text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp set lock_timeout = '5s' as $$
declare
  v_eu     uuid := public.pessoa_atual_id();
  v_motivo text := btrim(coalesce(p_motivo, ''));
  v_jobs   uuid[];
  v_id     uuid;
  v_pag    public.pagamentos_fornecedores;
  v_custos jsonb;
  v_adiant jsonb;   -- T-198 (PR 3)
begin
  if v_eu is null or not public.tem_perfil('{coordenacao,financeiro}') then
    raise exception 'Só a coordenação e o financeiro estornam pagamentos.' using errcode = '42501';
  end if;
  if v_motivo = '' then
    raise exception 'Informe o motivo do estorno.';
  end if;
  if not exists (select 1 from public.pagamentos_fornecedores p where p.id = p_id) then
    raise exception 'Pagamento não encontrado.';
  end if;

  -- Jobs dos custos do pagamento, em ordem de id (a mesma de registrar_pagamento_fornecedor).
  select array_agg(x.job_id order by x.job_id) into v_jobs
  from (select c.job_id from public.custos c where c.pagamento_id = p_id
        union   -- T-198 (PR 3): o job do serviço adiantado
        select a.job_id from public.custo_adiantamentos a where a.pagamento_id = p_id) as x;
  foreach v_id in array coalesce(v_jobs, '{}') loop
    perform public.job_travar(v_id);
  end loop;

  begin
    select * into v_pag from public.pagamentos_fornecedores p where p.id = p_id for update;
  exception when lock_not_available then
    raise exception 'O pagamento está sendo gravado por outra pessoa. Tente de novo.' using errcode = '55P03';
  end;
  if v_pag.estornado_em is not null then
    raise exception 'Este pagamento já foi estornado.';
  end if;
  -- T-198 (PR 3): o resto foi pago contando com este adiantamento: sai primeiro o pagamento do resto.
  if exists (
    select 1 from public.custo_adiantamentos a
    where a.pagamento_id = p_id and public.custo_da_parte_quitado(a.parte_id)
  ) then
    raise exception 'O resto deste serviço já foi pago. Estorne primeiro o pagamento do resto.';
  end if;

  select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
           'custo_id', c.id, 'job_id', c.job_id, 'parte_id', c.parte_id, 'destino_id', c.destino_id,
           'profissional_id', c.profissional_id, 'valor', c.valor_final - c.adiantado)) order by c.id), '[]'::jsonb)
  into v_custos
  from public.custos c where c.pagamento_id = p_id;
  -- T-198 (PR 3): o serviço do adiantamento, que volta a faltar esse valor (sem custo_id: o custo não muda).
  select coalesce(jsonb_agg(jsonb_build_object('job_id', a.job_id, 'parte_id', a.parte_id, 'valor', a.valor)), '[]'::jsonb)
  into v_adiant
  from public.custo_adiantamentos a where a.pagamento_id = p_id;

  perform set_config('app.contexto', 'pagamento a fornecedor: estornado', true);
  update public.pagamentos_fornecedores
  set estornado_em = now(), estornado_por = v_eu, motivo_estorno = v_motivo
  where id = v_pag.id
  returning * into v_pag;

  return jsonb_build_object('pagamento_id', v_pag.id, 'fornecedor_id', v_pag.fornecedor_id,
                            'estornado_em', v_pag.estornado_em, 'custos', v_custos || v_adiant);
end $$;

comment on function public.estornar_pagamento_fornecedor(uuid, text) is
  'T-89 R9, T-83 D3 e T-198: estorna o pagamento a fornecedor (motivo obrigatório); ele deixa de valer e os custos voltam a '
  '"a pagar" (o adiantamento volta ao que falta). Recusa o adiantamento de serviço cujo resto já foi pago: estorna-se '
  'primeiro o resto. Devolve os serviços que o pagamento cobria. Só coordenação e financeiro. Nada se apaga.';

-- 7. Gatilhos da parte com dinheiro pago (mesmos nomes) ----------------------------------------------------------------------------

create or replace function public.job_etapa_partes_custo_executor() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if public.custo_da_parte_quitado(old.id) then
    raise exception 'Esta parte já foi paga ao fornecedor.';
  end if;
  if public.parte_tem_adiantamento(old.id) then   -- T-198 (PR 3)
    raise exception 'Esta parte tem pagamento adiantado ao tradutor. Estorne o adiantamento antes de trocar o tradutor.';
  end if;
  delete from public.custos where parte_id = old.id;
  return new;
end $$;

create or replace function public.job_etapa_partes_custo_remover() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if public.custo_da_parte_quitado(old.id) then
    raise exception 'Esta parte já foi paga ao fornecedor.';
  end if;
  if public.parte_tem_adiantamento(old.id) then   -- T-198 (PR 3)
    raise exception 'Esta parte tem pagamento adiantado ao tradutor. Estorne o adiantamento antes.';
  end if;
  if exists (select 1 from public.custos c where c.parte_id = old.id)
     -- T-198 (PR 3): o adiantamento estornado continua no histórico (no lugar do erro da chave estrangeira).
     or exists (select 1 from public.custo_adiantamentos a where a.parte_id = old.id) then
    raise exception 'Esta parte já tem custo registrado.';
  end if;
  return old;
end $$;

-- 8. estrutura_do_job_para_mudanca -------------------------------------------------------------------------------------------------
create or replace function public.estrutura_do_job_para_mudanca(p_job_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_job public.jobs;
  v_res jsonb;
begin
  -- Perfil antes de qualquer leitura (M4, M19).
  if public.pessoa_atual_id() is null or not public.tem_perfil('{coordenacao,comercial}') then
    raise exception 'Só a coordenação e o comercial mudam o pedido do job.' using errcode = '42501';
  end if;
  select * into v_job from public.jobs where id = p_job_id;
  if v_job.id is null then
    raise exception 'Job não encontrado.';
  end if;

  with et as (
    select e.id, e.item_id, e.destino_id, e.cadeia, e.ordem,
           (e.origem <> 'correcao' and e.rodada <= 1) as trabalho
    from public.job_etapas e
    where e.job_id = v_job.id and e.removida_em is null and e.desfeita_em is null
  ),
  pt as (
    select p.id, et.item_id, et.destino_id, et.trabalho,
           (p.iniciada_em is not null or p.concluida_em is not null or p.palavras_contadas is not null
            or p.parcial_id is not null
            or exists (select 1 from public.parte_arquivo_palavras w where w.parte_id = p.id)
            or exists (select 1 from public.trabalho_eventos t where t.parte_id = p.id)) as comecou,
           (p.concluida_em is not null) as concluida,
           exists (
             select 1 from public.custos c join public.pagamentos_fornecedores pg on pg.id = c.pagamento_id
             where c.parte_id = p.id and pg.estornado_em is null
           ) or public.parte_tem_adiantamento(p.id) as pago,   -- T-198 (PR 3): o adiantado conta como pago
           coalesce((select array_agg(pa.arquivo_id) from public.parte_arquivos pa
                     where pa.parte_id = p.id and pa.arquivo_id is not null), '{}'::uuid[]) as arquivos,
           (select x.arquivo_id from public.job_parciais x where x.id = p.parcial_id) as parcial_arquivo
    from public.job_etapa_partes p join et on et.id = p.etapa_id
  ),
  itens as (
    select i.id, i.ordem, o.numero as opcao_numero,
           public.mudanca_bloco_do_item(v_job.orcamento_id, i.id) as bloco,
           -- Realizado (T-84) ou evento já acontecido: o serviço, os idiomas e os arquivos contam como concluídos,
           -- também os que não têm etapa (interpretação, apostilamento), cuja conta a pagar nasce do realizado.
           (v_job.pronto_em is not null or exists (
              select 1 from public.orcamento_item_eventos ev
              where ev.item_id = i.id and ev.data <= (now() at time zone 'America/Sao_Paulo')::date)) as feito
    from public.orcamento_itens i join public.orcamento_opcoes o on o.id = i.opcao_id
    where o.orcamento_id = v_job.orcamento_id
      and i.id::text in (
        select jsonb_array_elements_text(
          case when jsonb_typeof(v_job.orcamento_aprovado -> 'itens_aprovados') = 'array'
               then v_job.orcamento_aprovado -> 'itens_aprovados' else '[]'::jsonb end))
  ),
  custo_destinos as (
    select d.id
    from public.orcamento_item_destinos d join itens on itens.id = d.item_id
    where exists (select 1 from public.custos c where c.destino_id = d.id)
       or exists (select 1 from public.orcamento_destino_profissionais pr join public.custos c on c.profissional_id = pr.id
                  where pr.destino_id = d.id)
  ),
  tjs_ativos as (
    select t.item_id, t.destino_id from public.tjs t
    where t.orcamento_id = v_job.orcamento_id and t.removido_em is null
  )
  select jsonb_build_object(
    'maior_cadeia', (select coalesce(max(e.cadeia), 0) from public.job_etapas e where e.job_id = v_job.id),
    'nota_em_vigor', exists (
      select 1 from public.documento_fiscal_jobs v join public.documentos_fiscais d on d.id = v.documento_fiscal_id
      where v.job_id = v_job.id and d.estornado_em is null),
    'recebido_em_vigor', exists (
      select 1 from public.recebimentos r where r.job_id = v_job.id and r.estornado_em is null),
    'pago_sem_nota', exists (
      select 1 from public.baixas_sem_nota b where b.job_id = v_job.id and b.estornado_em is null),
    'itens', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', it.id,
        'tem_etapa_viva', exists (select 1 from et where et.item_id = it.id),
        'cadeia', (select et.cadeia from et where et.item_id = it.id order by et.trabalho desc, et.ordem limit 1),
        'dividido_por_arquivo', exists (select 1 from pt where pt.item_id = it.id and cardinality(pt.arquivos) > 0),
        'comecado', exists (select 1 from pt where pt.item_id = it.id and pt.trabalho and pt.comecou),
        'concluido', it.feito or exists (select 1 from pt where pt.item_id = it.id and pt.trabalho and pt.concluida),
        'tem_custo_pago', exists (select 1 from pt where pt.item_id = it.id and pt.pago),
        'tem_custo_registrado', exists (
          select 1 from custo_destinos cd join public.orcamento_item_destinos d on d.id = cd.id where d.item_id = it.id),
        'tem_tj_ativo', exists (select 1 from tjs_ativos t where t.item_id = it.id),
        'destinos', (
          select coalesce(jsonb_agg(jsonb_build_object(
            'id', d.id,
            'tem_etapa_viva', exists (select 1 from et where et.item_id = it.id and et.destino_id = d.id),
            'comecado', exists (select 1 from pt where pt.item_id = it.id and pt.destino_id = d.id
                                  and pt.trabalho and pt.comecou),
            'concluido', it.feito or exists (select 1 from pt where pt.item_id = it.id and pt.destino_id = d.id
                                               and pt.trabalho and pt.concluida),
            'tem_custo_pago', exists (select 1 from pt where pt.item_id = it.id and pt.destino_id = d.id and pt.pago),
            'tem_custo_registrado', exists (select 1 from custo_destinos cd where cd.id = d.id),
            'tem_tj_ativo', exists (select 1 from tjs_ativos t where t.item_id = it.id and t.destino_id = d.id)
          ) order by d.ordem), '[]'::jsonb)
          from public.orcamento_item_destinos d where d.item_id = it.id),
        'arquivos', (
          select coalesce(jsonb_agg(jsonb_build_object(
            'id', a.id,
            'comecado', exists (select 1 from pt where pt.item_id = any (it.bloco) and pt.trabalho and pt.comecou
                                  and (cardinality(pt.arquivos) = 0 or a.id = any (pt.arquivos))),
            'concluido', it.feito or exists (select 1 from pt where pt.item_id = any (it.bloco) and pt.trabalho
                                               and pt.concluida
                                               and (cardinality(pt.arquivos) = 0 or a.id = any (pt.arquivos))),
            'tem_custo_pago', exists (select 1 from pt where pt.item_id = any (it.bloco) and pt.pago
                                        and (cardinality(pt.arquivos) = 0 or a.id = any (pt.arquivos))),
            'tem_custo_registrado', false,
            'tem_tj_ativo', exists (select 1 from tjs_ativos t where t.item_id = any (it.bloco)),
            'unico_da_parte', exists (select 1 from pt where pt.item_id = any (it.bloco) and pt.arquivos = array[a.id]),
            'tem_parcial_viva', exists (select 1 from pt where pt.parcial_arquivo = a.id)
          ) order by a.ordem), '[]'::jsonb)
          from public.orcamento_item_arquivos a where a.item_id = it.id)
      ) order by it.opcao_numero, it.ordem)
      from itens it), '[]'::jsonb)
  ) into v_res;
  return v_res;
end $$;

-- 9. desfazer_aprovacao --------------------------------------------------------------------------------------------------------------
create or replace function public.desfazer_aprovacao(p_job_id uuid, p_atualizado_em_esperado timestamptz default null)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp set lock_timeout = '5s' as $$
declare
  v_eu        uuid := public.pessoa_atual_id();
  v_orc_id    uuid;
  v_orc       public.orcamentos;
  v_job       public.jobs;
  v_numero    integer;
  v_liberado  boolean;
  v_atualizado timestamptz;
begin
  if not public.tem_perfil('{coordenacao,comercial}') then
    raise exception 'Você não tem permissão para desfazer a aprovação.' using errcode = '42501';
  end if;

  -- Trava orçamento → job (C2): o orçamento do job é lido sem travar e travado primeiro.
  select orcamento_id into v_orc_id from public.jobs where id = p_job_id;
  if not found then
    raise exception 'Job não encontrado.';
  end if;
  begin
    v_orc := public.orcamento_travar(v_orc_id, null);
  exception when lock_not_available then
    raise exception 'O orçamento está sendo gravado por outra pessoa. Tente de novo.' using errcode = '55P03';
  end;
  v_job := public.job_travar(p_job_id, p_atualizado_em_esperado);

  -- Estado (R16). Parte iniciada e não concluída não impede (protótipo; pergunta 3).
  if v_job.aprovacao_desfeita_em is not null then
    raise exception 'A aprovação deste job já foi desfeita.';
  end if;
  if v_job.cancelado_em is not null then
    raise exception 'Este job foi cancelado.';
  end if;
  if v_job.liberado_em is not null then
    raise exception 'Este job já foi liberado.';
  end if;
  if exists (
    select 1 from public.job_etapa_partes p join public.job_etapas e on e.id = p.etapa_id
    where e.job_id = v_job.id and e.desfeita_em is null and p.concluida_em is not null
  ) then
    raise exception 'Este job já tem etapa concluída e não pode voltar para orçamento.';
  end if;

  -- Quem (R15, D5): a coordenação sempre; o comercial só o que aprovou e com a janela "Job criado" aberta.
  if not public.eh_coordenacao()
     and (v_job.aprovado_por is distinct from v_eu or (v_job.arquivos_renomeados and v_job.pasta_transferida)) then
    raise exception 'Só a coordenação pode desfazer esta aprovação.' using errcode = '42501';
  end if;

  -- T-84 R12: lançamento em vigor impede.
  if exists (select 1 from public.recebimentos r where r.job_id = v_job.id and r.estornado_em is null)
     or exists (
       select 1 from public.documento_fiscal_jobs v
       join public.documentos_fiscais d on d.id = v.documento_fiscal_id
       where v.job_id = v_job.id and d.estornado_em is null
     )
     or exists (
       select 1 from public.custos c
       join public.pagamentos_fornecedores pg on pg.id = c.pagamento_id
       where c.job_id = v_job.id and pg.estornado_em is null
     )
     or exists (   -- T-198 (PR 3): adiantamento a tradutor em vigor
       select 1 from public.custo_adiantamentos a
       join public.pagamentos_fornecedores pg on pg.id = a.pagamento_id
       where a.job_id = v_job.id and pg.estornado_em is null
     ) then
    raise exception 'Este job já tem lançamento financeiro: estorne antes de desfazer a aprovação.';
  end if;

  -- T-120 R10: o número do original não pode voltar para a fila com trabalho sem cobrança ativo ligado a ele.
  if exists (
    select 1 from public.jobs l
    where l.job_original_id = v_job.id and l.aprovacao_desfeita_em is null and l.cancelado_em is null
  ) then
    raise exception 'Este job tem trabalho sem cobrança ligado. Desfaça primeiro o trabalho sem cobrança.';
  end if;

  v_numero := v_job.numero;
  perform set_config('app.contexto', format('aprovação desfeita: job %s', v_numero), true);
  perform public.prazo_encerrar_pedido(v_job.id, 'Aprovação desfeita.');          -- T-74: o pedido pendente não fica órfão

  -- T-77 (revisão da T-84): o stand by aberto termina com o job; sem dias parados, nenhum prazo é mexido.
  update public.standby_periodos
  set fim = (now() at time zone 'America/Sao_Paulo')::date, dias_uteis_parados = 0, encerrado_por = v_eu
  where job_id = v_job.id and fim is null;

  update public.jobs
  set aprovacao_desfeita_em = now(), aprovacao_desfeita_por = v_eu, numero = null
  where id = v_job.id;
  update public.job_etapas
  set desfeita_em = now(), desfeita_por = v_eu
  where job_id = v_job.id and desfeita_em is null;

  -- Mínimo de volta (R9): o valor de antes da aprovação, guardado na cópia. Job importado sem cópia: não mexe.
  update public.orcamentos
  set valor_minimo = case
        when v_job.orcamento_aprovado ? 'valor_minimo_antes'
          then (v_job.orcamento_aprovado ->> 'valor_minimo_antes')::numeric
        else valor_minimo
      end,
      atualizado_em = now()
  where id = v_orc.id
  returning atualizado_em into v_atualizado;

  -- O número volta à fila só se era deste job: o trabalho sem cobrança usa o do original, e o original não o solta
  -- enquanto um ligado (cancelado) ainda o guarda.
  v_liberado := v_numero is not null
    and v_job.job_original_id is null
    and not exists (select 1 from public.jobs l where l.job_original_id = v_job.id and l.numero is not distinct from v_numero)
    and public.liberar_numero('job', v_numero, 'aprovação desfeita');

  return jsonb_build_object(
    'orcamento_id', v_orc.id,
    'orcamento_atualizado_em', v_atualizado,
    'numero_liberado', case when v_liberado then v_numero end
  );
end $$;

comment on function public.desfazer_aprovacao(uuid, timestamptz) is
  'T-63 R14 a R16, T-84 R12, T-120 R10, T-74, T-77 e T-198: marca o job e todas as etapas como desfeitos (nada se apaga), '
  'solta o número para a fila, volta o mínimo, devolve a edição do orçamento, encerra o pedido de mudança do prazo ao cliente '
  'que estiver pendente e o stand by aberto (zero dias úteis parados). Recusa job desfeito, cancelado, liberado, com parte '
  'concluída, com recebimento, nota em vigor, custo pago ou adiantamento a tradutor, e o original com trabalho sem cobrança '
  'ativo ligado. O trabalho sem cobrança fica sem número e não o solta (é do original). Coordenação sempre; comercial só o '
  'job que aprovou, com a janela "Job criado" aberta.';

-- 10. partes_externas_dos_jobs --------------------------------------------------------------------------------------------------------
-- Coluna nova no fim (versao): o retorno de uma função não muda com create or replace. A tela publicada antes desta ignora a
-- coluna a mais.
drop function public.partes_externas_dos_jobs(uuid[]);

create function public.partes_externas_dos_jobs(p_job_ids uuid[])
returns table (
  parte_id                   uuid,
  job_id                     uuid,
  etapa_id                   uuid,
  etapa_cod                  text,
  item_id                    uuid,
  destino_id                 uuid,
  etapa_ordem                smallint,
  etapa_removida             boolean,
  etapa_origem               public.origem_etapa,
  etapa_rodada               smallint,
  numero                     smallint,
  partes_na_etapa            integer,
  partes_no_grupo_da_cotacao integer,
  executor_id                uuid,
  executor_externo           boolean,
  concluida_em               timestamptz,
  prazo                      date,
  palavras                   integer,
  palavras_contadas          integer,
  parcial_id                 uuid,
  arquivo_ids                uuid[],
  versao                     text
)
language plpgsql stable security definer set search_path = public, pg_temp as $$
#variable_conflict use_column
begin
  if public.pessoa_atual_id() is null or not public.tem_perfil('{coordenacao,financeiro}') then
    raise exception 'Só a coordenação e o financeiro leem as partes dos fornecedores externos.' using errcode = '42501';
  end if;

  if coalesce(cardinality(p_job_ids), 0) > 200 then
    raise exception 'Informe no máximo 200 jobs por vez (vieram %).', cardinality(p_job_ids);
  end if;

  return query
  select
    p.id,
    e.job_id,
    e.id,
    e.etapa_cod,
    e.item_id,
    e.destino_id,
    e.ordem,
    (e.removida_em is not null or e.desfeita_em is not null),
    e.origem,
    e.rodada,
    p.numero,
    (select count(*)::integer from public.job_etapa_partes q where q.etapa_id = e.id),
    (select count(*)::integer
       from public.job_etapas g
       join public.job_etapa_partes gp on gp.etapa_id = g.id
      where g.job_id = e.job_id and g.etapa_cod = e.etapa_cod
        and g.item_id is not distinct from e.item_id and g.destino_id is not distinct from e.destino_id
        and g.removida_em is null and g.desfeita_em is null and g.origem <> 'correcao' and g.rodada <= 1),
    case when x.tipo = 'EXT' then p.executor_id else pago.fornecedor_id end,
    coalesce(x.tipo = 'EXT', false),
    coalesce(p.concluida_em, case when j.cancelado_em is not null and p.iniciada_em is not null then j.cancelado_em end),
    p.prazo,
    p.palavras,
    p.palavras_contadas,
    p.parcial_id,
    coalesce((
      select array_agg(pa.arquivo_id order by ia.ordem, pa.arquivo_id)
      from public.parte_arquivos pa
      left join public.orcamento_item_arquivos ia on ia.id = pa.arquivo_id
      where pa.parte_id = p.id and pa.arquivo_id is not null
    ), '{}'::uuid[]),
    public.parte_versao_do_pagamento(p.id)   -- T-198 (PR 3)
  from public.jobs j
  join public.job_etapas e on e.job_id = j.id
  join public.job_etapa_partes p on p.etapa_id = e.id
  left join public.pessoas x on x.id = p.executor_id
  -- A parte já paga (pagamento em vigor): continua com o valor pago mesmo que o executor tenha mudado.
  left join lateral (
    select c.fornecedor_id
    from public.custos c
    join public.pagamentos_fornecedores pg on pg.id = c.pagamento_id and pg.estornado_em is null
    where c.parte_id = p.id
    limit 1
  ) pago on true
  where j.id = any (coalesce(p_job_ids, '{}'::uuid[]))
    and j.aprovacao_desfeita_em is null
    and e.removida_em is null and e.desfeita_em is null
    and (x.tipo = 'EXT' or pago.fornecedor_id is not null)
  order by e.job_id, e.ordem, p.numero;
end $$;

comment on function public.partes_externas_dos_jobs(uuid[]) is
  'T-125 B (leitura; só coordenação e financeiro): as partes de etapa cujo executor é fornecedor externo (pessoa EXT) e '
  'as já pagas (pagamento em vigor) cujo executor mudou, dos jobs informados (até 200; job com a aprovação desfeita não '
  'entra), só com o que o custo usa: etapa viva (removida ou desfeita não vem), serviço, ordem, origem e rodada, número e '
  'total de partes da etapa, total do conjunto da cotação, fornecedor, se é externo, conclusão (em job cancelado, a parte '
  'iniciada vem concluída no dia do cancelamento, T-177), prazo, palavras, parcial, arquivos e a versão (T-198: resumo do '
  'que faz o valor, devolvido ao pagar). Na parte paga cujo executor não é mais externo, executor_id é o fornecedor pago e '
  'executor_externo é falso. Não devolve parte de executor interno sem pagamento, início, hora do prazo, pausa, prioridade, '
  'quem concluiu, eventos, correções, "com erros" nem palavras por arquivo.';

revoke all on function public.partes_externas_dos_jobs(uuid[]) from public, anon, authenticated, service_role;
grant execute on function public.partes_externas_dos_jobs(uuid[]) to authenticated;
