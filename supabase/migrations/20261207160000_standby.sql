-- T-73 (N-41) — Stand by do job no banco: standby_periodos, prazo_historico, entrar_standby, prorrogar_standby,
-- sair_standby e as duas funções da T-78 (job_em_standby, job_motivo_standby) lendo a tabela. Regras: AGENTS.md
-- (regras 4, 5 e 7), docs/05 "Stand by", docs/03 (só a coordenação), docs/12 §5 bug 8, docs/14 §3.2, §6 e §14,
-- gestao/tarefas/T-73.md (R1 a R10, D1 a D6, Plano §3 e item 4 da Revisão do PR #67).
--
-- Quem pode (PERFIS_DO_STANDBY, src/domain/job/standby.ts): só a coordenação; comercial, financeiro, executor e
-- login desativado: 42501; visitante e chave de serviço sem execute.
--
-- O banco confere, não calcula (D1, D2): os dias úteis e as datas novas vêm da tela (planoDeSaida,
-- prorrogacaoDisponivel). A tela manda o valor "de" e "para" de cada prazo; o "de" precisa ser o gravado (senão
-- PT409) e, na saída, a lista de partes precisa ser exatamente a das partes abertas com prazo. "Hoje" é a data de
-- São Paulo. A hora do prazo nunca muda.

-- 1. Enums (docs/14 §11) -------------------------------------------------------------------------------------------

create type public.prazo_origem as enum ('manual', 'standby', 'pedido');
create type public.prazo_situacao as enum ('pendente', 'autorizado', 'recusado', 'aplicado');

-- 2. Períodos de stand by (D3) -------------------------------------------------------------------------------------

create table public.standby_periodos (
  id                      uuid primary key default gen_random_uuid(),
  job_id                  uuid not null references public.jobs (id) on delete restrict,
  inicio                  date not null,
  fim                     date,                              -- nulo = o job está em stand by
  motivo                  text not null,
  dias_uteis_parados      smallint,                          -- gravado na saída
  dias_uteis_prorrogados  smallint not null default 0,       -- já adiados no prazo de entrega pelo botão (bug 8)
  prorrogacao_aplicada_em timestamptz,                       -- quando a saída aplicou o adiamento
  iniciado_por            uuid default public.pessoa_atual_id() references public.pessoas (id) on delete restrict,
  encerrado_por           uuid references public.pessoas (id) on delete restrict,
  criado_em               timestamptz not null default now(),
  atualizado_em           timestamptz not null default now(),
  constraint standby_periodos_fim check (fim is null or fim >= inicio),
  constraint standby_periodos_motivo check (btrim(motivo) <> ''),
  constraint standby_periodos_dias_na_saida check ((dias_uteis_parados is null) = (fim is null)),
  constraint standby_periodos_dias check (
    (dias_uteis_parados is null or dias_uteis_parados >= 0) and dias_uteis_prorrogados >= 0
  ),
  constraint standby_periodos_so_encerrado check (
    fim is not null or (prorrogacao_aplicada_em is null and encerrado_por is null)
  )
);

comment on table public.standby_periodos is
  'T-73: períodos em que o job ficou em stand by (fim nulo = parado agora; um aberto por job). Nunca se apagam.';
comment on column public.standby_periodos.dias_uteis_prorrogados is
  'Dias úteis já adiados no prazo de entrega pelo botão Prorrogar; a saída anda só o que faltar.';

create unique index standby_periodos_aberto on public.standby_periodos (job_id) where fim is null;
create index standby_periodos_job on public.standby_periodos (job_id);

create trigger standby_periodos_atualizado_em before update on public.standby_periodos
for each row execute function public.tocar_atualizado_em();

-- 3. Histórico de prazo (D5; a T-74 acrescenta os pedidos) ----------------------------------------------------------

create table public.prazo_historico (
  id             uuid primary key default gen_random_uuid(),
  job_id         uuid not null references public.jobs (id) on delete restrict,
  parte_id       uuid references public.job_etapa_partes (id) on delete restrict,   -- nulo = prazo do job
  de_data        date,
  de_hora        time,
  para_data      date not null,
  para_hora      time,
  motivo         text not null,
  origem         public.prazo_origem not null,
  situacao       public.prazo_situacao not null,
  standby_id     uuid references public.standby_periodos (id) on delete restrict,
  solicitado_por uuid default public.pessoa_atual_id() references public.pessoas (id) on delete restrict,
  solicitado_em  timestamptz not null default now(),
  respondido_por uuid references public.pessoas (id) on delete restrict,
  respondido_em  timestamptz,
  criado_em      timestamptz not null default now(),
  atualizado_em  timestamptz not null default now(),
  constraint prazo_historico_motivo check (btrim(motivo) <> ''),
  constraint prazo_historico_standby check ((origem = 'standby') = (standby_id is not null))
);

comment on table public.prazo_historico is
  'T-73: registro das mudanças de prazo que o usuário vê (hoje só as do stand by no prazo de entrega).';
comment on column public.prazo_historico.parte_id is 'Nulo = prazo de entrega do job.';

create index prazo_historico_job on public.prazo_historico (job_id);
create index prazo_historico_parte on public.prazo_historico (parte_id);
create index prazo_historico_standby_id on public.prazo_historico (standby_id);

create trigger prazo_historico_atualizado_em before update on public.prazo_historico
for each row execute function public.tocar_atualizado_em();

-- 4. Permissões (docs/14 §3.1 e §6) ----------------------------------------------------------------------------------
-- Leitura: coordenação, comercial e financeiro (o executor recebe o stand by pela minhas_tarefas). Ninguém grava
-- direto pelo app: só as funções abaixo. Chave de serviço: importação e dados de teste. Ninguém apaga.

alter table public.standby_periodos enable row level security;
alter table public.prazo_historico enable row level security;

create policy standby_periodos_leitura on public.standby_periodos
for select to authenticated
using ((select public.tem_perfil('{coordenacao,comercial,financeiro}')));

create policy prazo_historico_leitura on public.prazo_historico
for select to authenticated
using ((select public.tem_perfil('{coordenacao,comercial,financeiro}')));

revoke all on table public.standby_periodos, public.prazo_historico from public, anon, authenticated, service_role;
grant select on table public.standby_periodos, public.prazo_historico to authenticated;
grant select, insert, update on table public.standby_periodos, public.prazo_historico to service_role;

-- prazo_historico é histórico (SEM_AUDITORIA em scripts/guardas.mjs, docs/14 §14).
select public.ativar_auditoria('public.standby_periodos');

-- 5. Interna: trava o job e recusa os que não aceitam stand by (R3) --------------------------------------------------

create function public.job_para_standby(p_job_id uuid) returns public.jobs
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_job public.jobs;
begin
  v_job := public.job_travar(p_job_id);
  if v_job.aprovacao_desfeita_em is not null then
    raise exception 'Este job não está mais ativo.';
  end if;
  if v_job.cancelado_em is not null then
    raise exception 'Este job foi cancelado.';
  end if;
  if v_job.liberado_em is not null then
    raise exception 'Este job já foi liberado ao cliente.';
  end if;
  return v_job;
end $$;

comment on function public.job_para_standby(uuid) is
  'T-73 (interna): trava o job (job_travar) e recusa o desfeito, cancelado ou liberado. Devolve a linha travada.';

revoke all on function public.job_para_standby(uuid) from public, anon, authenticated, service_role;

-- 6. Entrar em stand by e corrigir o motivo (R1, R3) -----------------------------------------------------------------

create function public.entrar_standby(
  p_job_id uuid,
  p_motivo text,
  p_periodo_id uuid default null
) returns public.standby_periodos
language plpgsql security definer set search_path = public, pg_temp set lock_timeout = '5s' as $$
declare
  v_motivo  text := btrim(coalesce(p_motivo, ''), E' \t\r\n');
  v_job     public.jobs;
  v_periodo public.standby_periodos;
begin
  if not public.tem_perfil('{coordenacao}') then
    raise exception 'Só a coordenação altera o stand by do job.' using errcode = '42501';
  end if;
  if v_motivo = '' then
    raise exception 'Informe o motivo do stand by.';
  end if;

  v_job := public.job_para_standby(p_job_id);
  select * into v_periodo from public.standby_periodos s where s.job_id = v_job.id and s.fim is null for update;

  if p_periodo_id is null then
    if v_periodo.id is not null then
      if v_periodo.motivo = v_motivo then
        return v_periodo;                                            -- clique duplo: nada gravado
      end if;
      raise exception 'O stand by deste job foi alterado por outra pessoa. Feche e abra de novo.' using errcode = 'PT409';
    end if;
    perform set_config('app.contexto', format('stand by do job %s', v_job.numero), true);
    insert into public.standby_periodos (job_id, inicio, motivo, iniciado_por)
    values (v_job.id, (now() at time zone 'America/Sao_Paulo')::date, v_motivo, public.pessoa_atual_id())
    returning * into v_periodo;
    return v_periodo;
  end if;

  -- Correção do motivo do período que a tela leu, se ainda for o aberto deste job.
  if v_periodo.id is distinct from p_periodo_id then
    raise exception 'O stand by deste job foi alterado por outra pessoa. Feche e abra de novo.' using errcode = 'PT409';
  end if;
  if v_periodo.motivo = v_motivo then
    return v_periodo;
  end if;
  perform set_config('app.contexto', format('stand by do job %s', v_job.numero), true);
  update public.standby_periodos set motivo = v_motivo where id = v_periodo.id returning * into v_periodo;
  return v_periodo;
end $$;

comment on function public.entrar_standby(uuid, text, uuid) is
  'T-73 R1/R3: abre o período de stand by (início = hoje em São Paulo) ou, com p_periodo_id, corrige o motivo do '
  'aberto. Só a coordenação; recusa job desfeito, cancelado ou liberado; repetir não grava; conflito = PT409.';

-- 7. Prorrogar durante o stand by (R9): só o prazo de entrega --------------------------------------------------------

create function public.prorrogar_standby(
  p_periodo_id uuid,
  p_hoje date,
  p_dias integer,
  p_prazo_de date,
  p_prazo_para date
) returns public.standby_periodos
language plpgsql security definer set search_path = public, pg_temp set lock_timeout = '5s' as $$
declare
  v_job_id  uuid;
  v_job     public.jobs;
  v_periodo public.standby_periodos;
begin
  if not public.tem_perfil('{coordenacao}') then
    raise exception 'Só a coordenação altera o stand by do job.' using errcode = '42501';
  end if;
  select s.job_id into v_job_id from public.standby_periodos s where s.id = p_periodo_id;
  if v_job_id is null then
    raise exception 'Stand by não encontrado.';
  end if;

  v_job := public.job_para_standby(v_job_id);
  select * into v_periodo from public.standby_periodos s where s.id = p_periodo_id for update;
  if v_periodo.fim is not null then
    raise exception 'O stand by deste job foi alterado por outra pessoa. Feche e abra de novo.' using errcode = 'PT409';
  end if;
  if p_hoje is distinct from (now() at time zone 'America/Sao_Paulo')::date then
    raise exception 'A data mudou. Feche e abra de novo.';
  end if;
  -- Antes da conta dos dias: o clique duplo chega com o "de" antigo.
  if v_job.prazo is distinct from p_prazo_de then
    raise exception 'O stand by deste job foi alterado por outra pessoa. Feche e abra de novo.' using errcode = 'PT409';
  end if;
  if p_dias is null or p_dias < 1 or p_dias > (p_hoje - v_periodo.inicio) - v_periodo.dias_uteis_prorrogados
     or p_prazo_de is null or p_prazo_para is null or p_prazo_para - p_prazo_de < p_dias then
    raise exception 'Dados inválidos (stand by).';
  end if;

  perform set_config('app.contexto', format('stand by do job %s', v_job.numero), true);
  update public.jobs set prazo = p_prazo_para where id = v_job.id;
  update public.standby_periodos set dias_uteis_prorrogados = dias_uteis_prorrogados + p_dias
  where id = v_periodo.id
  returning * into v_periodo;
  insert into public.prazo_historico
    (job_id, de_data, de_hora, para_data, para_hora, motivo, origem, situacao, standby_id, solicitado_por)
  values
    (v_job.id, p_prazo_de, v_job.prazo_hora, p_prazo_para, v_job.prazo_hora,
     'stand by de ' || case when p_dias = 1 then '1 dia útil' else p_dias || ' dias úteis' end,
     'standby', 'aplicado', v_periodo.id, public.pessoa_atual_id());
  return v_periodo;
end $$;

comment on function public.prorrogar_standby(uuid, date, integer, date, date) is
  'T-73 R9: adia só o prazo de entrega pelos dias parados ainda não adiados (calculados na tela), soma em '
  'dias_uteis_prorrogados e grava o histórico. Só a coordenação; conflito = PT409.';

-- 8. Sair do stand by (R6, R7) ----------------------------------------------------------------------------------------
-- p_job: exatamente {prazo_de, prazo_para, prazo_cliente_de, prazo_cliente_para} (datas ou nulo).
-- p_partes: [{id, de, para}] das partes abertas, com prazo, de etapas vivas; vazia quando p_dias_uteis = 0.

create function public.sair_standby(
  p_periodo_id uuid,
  p_hoje date,
  p_dias_uteis integer,
  p_job jsonb,
  p_partes jsonb default '[]'::jsonb
) returns public.standby_periodos
language plpgsql security definer set search_path = public, pg_temp set lock_timeout = '5s' as $$
declare
  v_partes       jsonb := coalesce(p_partes, '[]'::jsonb);
  v_prazo_de     date;
  v_prazo_para   date;
  v_cliente_de   date;
  v_cliente_para date;
  v_falta        integer;
  v_job_id       uuid;
  v_job          public.jobs;
  v_periodo      public.standby_periodos;
begin
  if not public.tem_perfil('{coordenacao}') then
    raise exception 'Só a coordenação altera o stand by do job.' using errcode = '42501';
  end if;

  -- Formato (nada é lido antes)
  if p_job is null or jsonb_typeof(p_job) <> 'object' or jsonb_typeof(v_partes) <> 'array' then
    raise exception 'Dados inválidos (stand by).';
  end if;
  if (select count(*) <> 4
             or not coalesce(array_agg(k) <@ array['prazo_de', 'prazo_para', 'prazo_cliente_de', 'prazo_cliente_para'], false)
      from jsonb_object_keys(p_job) k)
     or exists (
       select 1 from jsonb_each(p_job) x
       where jsonb_typeof(x.value) not in ('string', 'null')
          or (jsonb_typeof(x.value) = 'string' and x.value #>> '{}' !~ '^\d{4}-\d{2}-\d{2}$')
     )
     or exists (
       select 1 from jsonb_array_elements(v_partes) x
       where case
               when jsonb_typeof(x) <> 'object' then true
               else (select count(*) <> 3 or not coalesce(array_agg(k) <@ array['id', 'de', 'para'], false)
                     from jsonb_object_keys(x) k)
                    or jsonb_typeof(x -> 'id') <> 'string'
                    or coalesce(x ->> 'de', '') !~ '^\d{4}-\d{2}-\d{2}$'
                    or coalesce(x ->> 'para', '') !~ '^\d{4}-\d{2}-\d{2}$'
             end
     ) then
    raise exception 'Dados inválidos (stand by).';
  end if;
  begin
    v_prazo_de := (p_job ->> 'prazo_de')::date;
    v_prazo_para := (p_job ->> 'prazo_para')::date;
    v_cliente_de := (p_job ->> 'prazo_cliente_de')::date;
    v_cliente_para := (p_job ->> 'prazo_cliente_para')::date;
    perform count(x.*) from jsonb_to_recordset(v_partes) as x(id uuid, de date, para date);
  exception when data_exception then
    raise exception 'Dados inválidos (stand by).';
  end;
  if (select count(*) <> count(distinct x.id) from jsonb_to_recordset(v_partes) as x(id uuid)) then
    raise exception 'Dados inválidos (stand by).';
  end if;

  select s.job_id into v_job_id from public.standby_periodos s where s.id = p_periodo_id;
  if v_job_id is null then
    raise exception 'Stand by não encontrado.';
  end if;
  v_job := public.job_para_standby(v_job_id);
  select * into v_periodo from public.standby_periodos s where s.id = p_periodo_id for update;
  if v_periodo.fim is not null then
    return v_periodo;                                                -- já encerrado (clique duplo): nada gravado
  end if;

  if p_hoje is distinct from (now() at time zone 'America/Sao_Paulo')::date then
    raise exception 'A data mudou. Feche e abra de novo.';
  end if;
  if p_dias_uteis is null or p_dias_uteis < 0 or p_dias_uteis > p_hoje - v_periodo.inicio then
    raise exception 'Dados inválidos (stand by).';
  end if;
  if v_job.prazo is distinct from v_prazo_de or v_job.prazo_cliente is distinct from v_cliente_de then
    raise exception 'O stand by deste job foi alterado por outra pessoa. Feche e abra de novo.' using errcode = 'PT409';
  end if;

  if p_dias_uteis = 0 then
    if v_prazo_para is distinct from v_prazo_de or v_cliente_para is distinct from v_cliente_de
       or jsonb_array_length(v_partes) <> 0 then
      raise exception 'Dados inválidos (stand by).';
    end if;
  else
    -- A lista é exatamente a das partes abertas, com prazo, de etapas vivas, com o prazo que a tela leu.
    perform 1 from public.job_etapa_partes p
    join public.job_etapas e on e.id = p.etapa_id
    where e.job_id = v_job.id
    order by p.id
    for update of p;
    if exists (
      select 1
      from (
        select p.id, p.prazo
        from public.job_etapa_partes p
        join public.job_etapas e on e.id = p.etapa_id
        where e.job_id = v_job.id and e.removida_em is null and e.desfeita_em is null
          and p.concluida_em is null and p.prazo is not null
      ) a
      full join jsonb_to_recordset(v_partes) as x(id uuid, de date) on x.id = a.id
      where a.id is null or x.id is null or a.prazo is distinct from x.de
    ) then
      raise exception 'O stand by deste job foi alterado por outra pessoa. Feche e abra de novo.' using errcode = 'PT409';
    end if;
    if exists (
      select 1 from jsonb_to_recordset(v_partes) as x(de date, para date) where x.para - x.de < p_dias_uteis
    ) then
      raise exception 'Dados inválidos (stand by).';
    end if;
    -- Data vazia continua vazia; o prazo de entrega anda só o que o botão Prorrogar ainda não adiou.
    v_falta := greatest(0, p_dias_uteis - v_periodo.dias_uteis_prorrogados);
    if (v_cliente_de is null) <> (v_cliente_para is null)
       or v_cliente_para - v_cliente_de < p_dias_uteis
       or (v_prazo_de is null) <> (v_prazo_para is null)
       or (v_falta = 0 and v_prazo_para is distinct from v_prazo_de)
       or v_prazo_para - v_prazo_de < v_falta then
      raise exception 'Dados inválidos (stand by).';
    end if;
  end if;

  perform set_config('app.contexto', format('stand by do job %s', v_job.numero), true);
  if v_prazo_para is distinct from v_prazo_de or v_cliente_para is distinct from v_cliente_de then
    update public.jobs set prazo = v_prazo_para, prazo_cliente = v_cliente_para where id = v_job.id;
  end if;
  update public.job_etapa_partes p set prazo = x.para
  from jsonb_to_recordset(v_partes) as x(id uuid, para date)
  where p.id = x.id;
  update public.standby_periodos
  set fim = p_hoje, dias_uteis_parados = p_dias_uteis, prorrogacao_aplicada_em = now(),
      encerrado_por = public.pessoa_atual_id()
  where id = v_periodo.id
  returning * into v_periodo;
  if v_prazo_para is distinct from v_prazo_de then
    insert into public.prazo_historico
      (job_id, de_data, de_hora, para_data, para_hora, motivo, origem, situacao, standby_id, solicitado_por)
    values
      (v_job.id, v_prazo_de, v_job.prazo_hora, v_prazo_para, v_job.prazo_hora,
       'stand by de ' || case when p_dias_uteis = 1 then '1 dia útil' else p_dias_uteis || ' dias úteis' end,
       'standby', 'aplicado', v_periodo.id, public.pessoa_atual_id());
  end if;
  return v_periodo;
end $$;

comment on function public.sair_standby(uuid, date, integer, jsonb, jsonb) is
  'T-73 R6/R7: encerra o período e grava os prazos adiados que a tela calculou (job, cliente e partes abertas), '
  'conferindo o "de" (PT409) e a lista de partes; histórico só do prazo de entrega. Só a coordenação; repetir não grava.';

revoke all on function public.entrar_standby(uuid, text, uuid) from public, anon, authenticated, service_role;
grant execute on function public.entrar_standby(uuid, text, uuid) to authenticated;
revoke all on function public.prorrogar_standby(uuid, date, integer, date, date)
  from public, anon, authenticated, service_role;
grant execute on function public.prorrogar_standby(uuid, date, integer, date, date) to authenticated;
revoke all on function public.sair_standby(uuid, date, integer, jsonb, jsonb)
  from public, anon, authenticated, service_role;
grant execute on function public.sair_standby(uuid, date, integer, jsonb, jsonb) to authenticated;

-- 9. As duas funções da T-78 passam a ler a tabela (mesma assinatura, sem grant) -------------------------------------
-- iniciar_parte, retomar_parte, concluir_parte (recusa) e minhas_tarefas/meu_historico (leitura) já as chamam.

create or replace function public.job_em_standby(p_job_id uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.standby_periodos s where s.job_id = p_job_id and s.fim is null)
$$;

comment on function public.job_em_standby(uuid) is
  'T-78/T-73 (interna): o job está em stand by (há período aberto)?';

create or replace function public.job_motivo_standby(p_job_id uuid) returns text
language sql stable security definer set search_path = public, pg_temp as $$
  select s.motivo from public.standby_periodos s where s.job_id = p_job_id and s.fim is null
$$;

comment on function public.job_motivo_standby(uuid) is
  'T-78/T-73 (interna): motivo do stand by aberto do job (nulo se não está parado).';

revoke all on function public.job_em_standby(uuid) from public, anon, authenticated, service_role;
revoke all on function public.job_motivo_standby(uuid) from public, anon, authenticated, service_role;
