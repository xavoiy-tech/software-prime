-- T-16 — Equipe interna: funções, tipos de etapa, capacidades por pessoa e acréscimos em pessoas.
-- Regras: docs/03, docs/06, docs/14 §1.8, §3.2, §4.1 a §4.3, §4.10 e §11; gestao/tarefas/T-16.md.
-- Nenhum dado ligado a nome de pessoa: as capacidades entram pela tela ou pela importação (T-23).
-- Auditoria: a T-15 ainda não existe; ela liga o gatilho nestas tabelas quando entrar.

-- 1. Enums -------------------------------------------------------------------------------------

-- Rastro de importação (D8). T-18 e T-23 reaproveitam.
create type public.origem_registro as enum ('sistema', 'prototipo', 'planilha');

-- Como se forma a lista de executores de cada etapa (R6, R7).
create type public.regra_executor as enum ('capacidade', 'qualquer_executor', 'juramentado_do_par');

-- 2. Funções auxiliares (D32) -------------------------------------------------------------------

-- id da pessoa ativa ligada ao login atual.
create function public.pessoa_atual_id() returns uuid
language sql stable security definer set search_path = public as $$
  select id from public.pessoas where user_id = auth.uid() and ativo
$$;

-- Ex.: tem_perfil('{coordenacao,financeiro}').
create function public.tem_perfil(perfis public.perfil[]) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.perfil_atual() = any (perfis), false)
$$;

revoke execute on function public.pessoa_atual_id() from public, anon;
revoke execute on function public.tem_perfil(public.perfil[]) from public, anon;
grant execute on function public.pessoa_atual_id() to authenticated;
grant execute on function public.tem_perfil(public.perfil[]) to authenticated;
-- pessoa_atual_id() é padrão de criado_por: scripts com a chave de serviço também inserem.
grant execute on function public.pessoa_atual_id() to service_role;

-- 3. funcoes (referência; D7) -------------------------------------------------------------------

create table public.funcoes (
  nome           text primary key,
  ordem          smallint not null,
  administrativa boolean not null default false,  -- fora da execução (docs/03): não recebe etapas
  consultor      boolean not null default false,  -- aparece como consultor do orçamento
  ativo          boolean not null default true,
  criado_em      timestamptz not null default now(),
  atualizado_em  timestamptz not null default now(),
  constraint funcoes_nome_preenchido check (btrim(nome) <> '')
);

comment on table public.funcoes is 'Funções da equipe interna. Administrativa = fora da execução; consultor = atende orçamentos.';

create trigger funcoes_atualizado_em
before update on public.funcoes
for each row execute function public.tocar_atualizado_em();

-- As 11 funções do protótipo (FUNCOES), na mesma ordem.
insert into public.funcoes (nome, ordem, administrativa, consultor) values
  ('Gerente de projetos',        1, false, true),
  ('Coordenação',                2, false, true),
  ('Comercial',                  3, true,  true),
  ('Financeiro',                 4, true,  false),
  ('Preparador',                 5, false, false),
  ('Preparador/RH',              6, false, false),
  ('Tradutor/Revisor',           7, false, false),
  ('Tradutor juramentado',       8, false, false),
  ('Tradutor externo',           9, false, false),
  ('Tradutor de idiomas raros', 10, false, false),
  ('Intérprete',                11, false, false);

-- Funções já gravadas em pessoas e fora da lista: entram no fim, para a FK não perder dado.
insert into public.funcoes (nome, ordem)
select f.funcao, 100 + row_number() over (order by f.funcao)
from (select distinct funcao from public.pessoas where funcao is not null and btrim(funcao) <> '') f
on conflict (nome) do nothing;

-- 4. tipos_etapa (referência; D13) --------------------------------------------------------------

create table public.tipos_etapa (
  codigo          text primary key,                 -- sigla exibida (PR JUR, REV ORG…)
  nome            text not null,
  ordem_padrao    smallint not null unique,
  cor             text not null,                    -- cor das planilhas (docs/09)
  exige_palavras  boolean not null default false,
  replica_parcial boolean not null default true,
  regra_executor  public.regra_executor not null default 'capacidade',
  ativo           boolean not null default true,
  criado_em       timestamptz not null default now(),
  atualizado_em   timestamptz not null default now(),
  constraint tipos_etapa_cor_hex check (cor ~ '^#[0-9A-Fa-f]{6}$')
);

comment on table public.tipos_etapa is 'Etapas de produção (docs/02), na ordem padrão, com cor e regra de quem pode executar.';

create trigger tipos_etapa_atualizado_em
before update on public.tipos_etapa
for each row execute function public.tocar_atualizado_em();

-- 17 siglas de docs/02 na ordem padrão; cores de docs/09; palavras obrigatórias de docs/05;
-- sem réplica de parcial em ASS, CERT, RF, APOST, CDT (docs/12 §2).
insert into public.tipos_etapa (codigo, nome, ordem_padrao, cor, exige_palavras, replica_parcial, regra_executor) values
  ('TRN',      'Transcrição',               1, '#FF9999', true,  true,  'capacidade'),
  ('PR JUR',   'Preparação juramentada',    2, '#FF9999', true,  true,  'capacidade'),
  ('DGR',      'Diagramação',               3, '#FF9999', true,  true,  'capacidade'),
  ('PR SIM',   'Preparação simples',        4, '#FF9999', true,  true,  'capacidade'),
  ('MM',       'Montagem',                  5, '#FF9999', false, true,  'capacidade'),
  ('REV ORG',  'Revisão do original',       6, '#BDD7EE', false, true,  'capacidade'),
  ('TRD',      'Tradução',                  7, '#FCE4D6', false, true,  'capacidade'),
  ('REV',      'Revisão',                   8, '#BDD7EE', false, true,  'capacidade'),
  ('EDT',      'Editoração',                9, '#B889DB', false, true,  'capacidade'),
  ('CONF EDT', 'Conferência da editoração', 10, '#9BC2E6', false, true,  'capacidade'),
  ('LEG',      'Legendagem',                11, '#B889DB', false, true,  'capacidade'),
  ('FIN',      'Finalização',               12, '#9BC2E6', false, true,  'capacidade'),
  ('CERT',     'Certificação',              13, '#FFFF99', false, false, 'capacidade'),
  ('ASS',      'Assinatura',                14, '#3F89CD', false, false, 'juramentado_do_par'),
  ('RF',       'Reconhecimento de firma',   15, '#D9EAD3', false, false, 'qualquer_executor'),
  ('APOST',    'Apostilamento',             16, '#D9EAD3', false, false, 'qualquer_executor'),
  ('CDT',      'Registro em CDT',           17, '#D9EAD3', false, false, 'qualquer_executor');

-- 5. pessoas: acréscimos (D8, D9) ---------------------------------------------------------------

-- O nº passa a ser só dígitos. Se algum cadastro existente violar, a migração para aqui sem
-- alterar dado: corrigir o nº à mão e aplicar de novo.
do $$
declare
  invalidos text;
begin
  select string_agg(format('%s (%s)', num, nome), ', ') into invalidos
  from public.pessoas where num is not null and num !~ '^[0-9]+$';
  if invalidos is not null then
    raise exception 'Nº de cadastro com caracteres que não são números: %', invalidos;
  end if;
end $$;

alter table public.pessoas
  add column id_legado       text unique,
  add column origem          public.origem_registro not null default 'sistema',
  add column pendente        boolean not null default false,
  add column nome_assinatura text,
  add column obs             text,
  add column desativado_em   timestamptz,
  add column criado_por      uuid default public.pessoa_atual_id()
    references public.pessoas (id) on delete restrict,
  add constraint pessoas_num_digitos check (num is null or num ~ '^[0-9]+$'),
  add constraint pessoas_funcao_fk foreign key (funcao)
    references public.funcoes (nome) on update cascade on delete restrict;

comment on column public.pessoas.nome_assinatura is 'Nome completo usado na assinatura do orçamento.';
comment on column public.pessoas.desativado_em is 'Gravado e limpo pelo gatilho pessoas_marca_desativacao.';

-- desativado_em acompanha ativo; ninguém grava a data à mão.
create function public.pessoas_marca_desativacao() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'INSERT' or new.ativo is distinct from old.ativo then
    new.desativado_em := case when new.ativo then null else now() end;
  else
    new.desativado_em := old.desativado_em;
  end if;
  return new;
end $$;

create trigger pessoas_marca_desativacao
before insert or update on public.pessoas
for each row execute function public.pessoas_marca_desativacao();

-- Ninguém tira o próprio acesso de coordenação; sempre resta uma coordenação ativa com login.
-- security definer: precisa contar as coordenações mesmo que a RLS mude.
create function public.pessoas_protege_coordenacao() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  era      boolean := old.tipo = 'INT' and old.ativo and old.perfil = 'coordenacao';
  continua boolean := new.tipo = 'INT' and new.ativo and new.perfil = 'coordenacao';
begin
  if not era then
    return new;
  end if;

  -- Sem auth.uid() (script com a chave de serviço) esta parte não se aplica.
  if not continua and auth.uid() is not null and old.user_id = auth.uid() then
    raise exception 'Você não pode remover o seu próprio acesso de coordenação.';
  end if;

  if old.user_id is not null and not (continua and new.user_id is not null) then
    -- serializa mudanças simultâneas de coordenação
    perform pg_advisory_xact_lock(hashtext('pessoas_protege_coordenacao'));
    if not exists (
      select 1 from public.pessoas
      where id <> old.id and tipo = 'INT' and ativo and perfil = 'coordenacao' and user_id is not null
    ) then
      raise exception 'O sistema precisa de pelo menos uma pessoa da coordenação ativa.';
    end if;
  end if;
  return new;
end $$;

create trigger pessoas_protege_coordenacao
before update on public.pessoas
for each row execute function public.pessoas_protege_coordenacao();

revoke execute on function public.pessoas_marca_desativacao() from public, anon, authenticated;
revoke execute on function public.pessoas_protege_coordenacao() from public, anon, authenticated;

-- 6. pessoa_capacidades (D11) -------------------------------------------------------------------

create table public.pessoa_capacidades (
  id            uuid primary key default gen_random_uuid(),
  pessoa_id     uuid not null references public.pessoas (id) on delete restrict,
  etapa_cod     text not null references public.tipos_etapa (codigo) on update cascade on delete restrict,
  prioridade    smallint not null default 0,      -- maior primeiro; > 0 = grupo "Prioridade"
  par_raro      boolean not null default false,   -- também na TRD de par raro
  ativo         boolean not null default true,    -- desmarcar = desativar (regra 7)
  criado_por    uuid default public.pessoa_atual_id() references public.pessoas (id) on delete restrict,
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  constraint pessoa_capacidades_unica unique (pessoa_id, etapa_cod),
  constraint pessoa_capacidades_prioridade check (prioridade >= 0),
  constraint pessoa_capacidades_par_raro check (not par_raro or etapa_cod = 'TRD')
);

comment on table public.pessoa_capacidades is
  'Etapas que cada pessoa faz, com prioridade na lista de executores. Substitui CAP e EXEC_FIX do protótipo.';

create index pessoa_capacidades_etapa on public.pessoa_capacidades (etapa_cod);

create trigger pessoa_capacidades_atualizado_em
before update on public.pessoa_capacidades
for each row execute function public.tocar_atualizado_em();

-- Interno: só etapas marcadas por pessoa e nunca função administrativa (docs/03).
-- Externos (T-17) usam a mesma tabela só para a marca "mais comuns" e não passam por aqui.
create function public.pessoa_capacidades_valida() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_tipo  public.tipo_pessoa;
  v_adm   boolean;
  v_regra public.regra_executor;
begin
  if not new.ativo then
    return new;
  end if;
  select p.tipo, coalesce(f.administrativa, false) into v_tipo, v_adm
  from public.pessoas p left join public.funcoes f on f.nome = p.funcao
  where p.id = new.pessoa_id;
  if v_tipo is distinct from 'INT' then
    return new;
  end if;
  if v_adm then
    raise exception 'Função administrativa não recebe etapas.';
  end if;
  select regra_executor into v_regra from public.tipos_etapa where codigo = new.etapa_cod;
  if v_regra = 'qualquer_executor' then
    raise exception 'A etapa % não se marca por pessoa: qualquer executor interno pode fazê-la.', new.etapa_cod;
  elsif v_regra = 'juramentado_do_par' then
    raise exception 'A etapa % é só do tradutor juramentado do par.', new.etapa_cod;
  end if;
  return new;
end $$;

create trigger pessoa_capacidades_valida
before insert or update on public.pessoa_capacidades
for each row execute function public.pessoa_capacidades_valida();

revoke execute on function public.pessoa_capacidades_valida() from public, anon, authenticated;

-- 7. Permissões ---------------------------------------------------------------------------------

alter table public.funcoes enable row level security;
alter table public.tipos_etapa enable row level security;
alter table public.pessoa_capacidades enable row level security;

-- funcoes: todos os logados leem; só a coordenação altera; inserção só por migração.
create policy funcoes_leitura on public.funcoes
for select to authenticated
using (public.perfil_atual() is not null);

create policy funcoes_alteracao on public.funcoes
for update to authenticated
using (public.eh_coordenacao())
with check (public.eh_coordenacao());

-- tipos_etapa: todos os logados leem (executores veem nome e cor); só a coordenação altera.
create policy tipos_etapa_leitura on public.tipos_etapa
for select to authenticated
using (public.perfil_atual() is not null);

create policy tipos_etapa_alteracao on public.tipos_etapa
for update to authenticated
using (public.eh_coordenacao())
with check (public.eh_coordenacao());

-- pessoa_capacidades: só a coordenação (a alocação é só dela).
create policy pessoa_capacidades_leitura on public.pessoa_capacidades
for select to authenticated
using (public.tem_perfil(array['coordenacao']::public.perfil[]));

create policy pessoa_capacidades_insercao on public.pessoa_capacidades
for insert to authenticated
with check (public.tem_perfil(array['coordenacao']::public.perfil[]));

create policy pessoa_capacidades_alteracao on public.pessoa_capacidades
for update to authenticated
using (public.tem_perfil(array['coordenacao']::public.perfil[]))
with check (public.tem_perfil(array['coordenacao']::public.perfil[]));

-- Sem política de delete em nenhuma tabela: ninguém apaga (ativo = false).

-- Privilégios explícitos (docs/14 §1.8): a homologação não os concede sozinha.
-- pessoas também (as políticas da fundação continuam as mesmas).
revoke all on table public.pessoas, public.funcoes, public.tipos_etapa, public.pessoa_capacidades
  from anon, authenticated;
grant select, insert, update on table public.pessoas to authenticated;
grant select, update on table public.funcoes, public.tipos_etapa to authenticated;
grant select, insert, update on table public.pessoa_capacidades to authenticated;
-- Scripts com a chave de serviço (criar-usuario, importação T-23).
grant select, insert, update on table public.pessoas, public.funcoes, public.tipos_etapa, public.pessoa_capacidades
  to service_role;

-- 8. salvar_pessoa_interna ----------------------------------------------------------------------
-- Grava a pessoa interna e as suas capacidades numa única transação (tudo ou nada).
-- security invoker: a RLS vale (só a coordenação grava). Não toca usuario, user_id,
-- id_legado nem origem. Capacidades que não vieram são desativadas (não apagadas).
-- p_pessoa: { id?, num, nome, funcao, perfil, nome_assinatura, obs }
-- p_capacidades: [{ etapa_cod, prioridade, par_raro }]
create function public.salvar_pessoa_interna(p_pessoa jsonb, p_capacidades jsonb default '[]'::jsonb)
returns uuid
language plpgsql security invoker set search_path = public as $$
declare
  v_id     uuid;
  v_nome   text := btrim(coalesce(p_pessoa ->> 'nome', ''));
  v_num    text := nullif(btrim(coalesce(p_pessoa ->> 'num', '')), '');
  v_funcao text := nullif(btrim(coalesce(p_pessoa ->> 'funcao', '')), '');
  v_assin  text := nullif(btrim(coalesce(p_pessoa ->> 'nome_assinatura', '')), '');
  v_obs    text := nullif(btrim(coalesce(p_pessoa ->> 'obs', '')), '');
  v_perfil public.perfil;
  v_tipo   public.tipo_pessoa;
  v_func_antiga text;
  v_adm    boolean := false;
  v_f_ativo boolean;
  v_caps   jsonb := coalesce(p_capacidades, '[]'::jsonb);
  v_cap    jsonb;
  v_etapa  text;
  v_prio   integer;
  v_raro   boolean;
  v_etapas text[] := '{}';
begin
  if not public.eh_coordenacao() then
    raise exception 'Só a coordenação pode alterar a equipe.' using errcode = '42501';
  end if;

  begin
    v_id := nullif(p_pessoa ->> 'id', '')::uuid;
    v_perfil := nullif(p_pessoa ->> 'perfil', '')::public.perfil;
  exception when invalid_text_representation then
    raise exception 'Dados inválidos (pessoa ou nível de acesso).';
  end;

  if v_nome = '' then
    raise exception 'Informe o nome';
  end if;
  if v_num is not null and v_num !~ '^[0-9]+$' then
    raise exception 'O nº deve ter só números';
  end if;
  if v_num is not null and exists (
    select 1 from public.pessoas
    where (v_id is null or id <> v_id) and num ~ '^[0-9]+$' and num::numeric = v_num::numeric
  ) then
    raise exception 'O nº % já está em uso', v_num;
  end if;

  if v_id is not null then
    select tipo, funcao into v_tipo, v_func_antiga from public.pessoas where id = v_id for update;
    if not found then
      raise exception 'Pessoa não encontrada.';
    end if;
    if v_tipo <> 'INT' then
      raise exception 'Esta pessoa é um executor externo.';
    end if;
  end if;

  if v_funcao is not null then
    select administrativa, ativo into v_adm, v_f_ativo from public.funcoes where nome = v_funcao;
    if not found then
      raise exception 'Função inexistente: %', v_funcao;
    end if;
    if not v_f_ativo and v_funcao is distinct from v_func_antiga then
      raise exception 'A função % está desativada', v_funcao;
    end if;
  end if;

  if jsonb_typeof(v_caps) <> 'array' then
    raise exception 'Dados inválidos (etapas).';
  end if;
  if v_adm and jsonb_array_length(v_caps) > 0 then
    raise exception 'Função administrativa não recebe etapas.';
  end if;

  begin
    if v_id is null then
      insert into public.pessoas (num, nome, tipo, funcao, perfil, nome_assinatura, obs)
      values (v_num, v_nome, 'INT', v_funcao, v_perfil, v_assin, v_obs)
      returning id into v_id;
    else
      update public.pessoas
      set num = v_num, nome = v_nome, funcao = v_funcao, perfil = v_perfil,
          nome_assinatura = v_assin, obs = v_obs
      where id = v_id;
    end if;
  exception when unique_violation then
    raise exception 'O nº % já está em uso', v_num;
  end;

  for v_cap in select * from jsonb_array_elements(v_caps) loop
    v_etapa := v_cap ->> 'etapa_cod';
    begin
      v_prio := coalesce((v_cap ->> 'prioridade')::integer, 0);
      v_raro := coalesce((v_cap ->> 'par_raro')::boolean, false);
    exception when invalid_text_representation then
      raise exception 'Dados inválidos (etapa %).', v_etapa;
    end;
    if not exists (select 1 from public.tipos_etapa where codigo = v_etapa) then
      raise exception 'Etapa inexistente: %', v_etapa;
    end if;
    if v_prio < 0 or v_prio > 32767 then
      raise exception 'Prioridade inválida na etapa %.', v_etapa;
    end if;
    if v_raro and v_etapa <> 'TRD' then
      raise exception 'A marca de par raro só vale para TRD.';
    end if;

    insert into public.pessoa_capacidades (pessoa_id, etapa_cod, prioridade, par_raro, ativo)
    values (v_id, v_etapa, v_prio, v_raro, true)
    on conflict (pessoa_id, etapa_cod)
    do update set prioridade = excluded.prioridade, par_raro = excluded.par_raro, ativo = true;
    v_etapas := v_etapas || v_etapa;
  end loop;

  update public.pessoa_capacidades
  set ativo = false
  where pessoa_id = v_id and ativo and not (etapa_cod = any (v_etapas));

  return v_id;
end $$;

revoke execute on function public.salvar_pessoa_interna(jsonb, jsonb) from public, anon;
grant execute on function public.salvar_pessoa_interna(jsonb, jsonb) to authenticated;
