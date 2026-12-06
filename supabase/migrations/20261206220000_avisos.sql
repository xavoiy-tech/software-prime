-- T-61 (N-29) — Avisos no banco: tabela `avisos` (uma linha por pessoa avisada, com "lido" por pessoa), leitura só
-- pelo destinatário (RLS) e tempo real. Regras: AGENTS.md (regras 3, 5 e 7), docs/14 §3.1, §7, §11, §14 e §15.7,
-- gestao/tarefas/T-61.md (R1 a R12, D1 a D7). As funções (avisar, marcar_avisos_lidos, meus_avisos) ficam na
-- migração seguinte (20261206220100_avisos_funcoes.sql).
--
-- Quem grava: NINGUÉM direto pelo app. `authenticated` só lê os seus avisos. Criar é só pela função `avisar`
-- (chamada por dentro das funções das outras tarefas); marcar como lido é só por `marcar_avisos_lidos`. A chave de
-- serviço lê, insere e preenche `lido_em` (importação da Fase 7 e dados de teste). Ninguém apaga (regra 7).
--
-- Fora da auditoria (R10; entra em SEM_AUDITORIA em scripts/guardas.mjs): o aviso é cópia de um fato que já é
-- auditado na tabela de origem (aprovação, parte, prazo); a própria linha guarda quem criou (criado_por), quando
-- (criado_em) e quando foi lida (lido_em); auditar cada leitura só geraria ruído. Um gatilho recusa qualquer outra
-- mudança e qualquer exclusão (histórico só de inserção, docs/14 §14).

-- 1. Enum (docs/14 §11; R4) ------------------------------------------------------------------------------------
-- concluido: aviso de conclusão à coordenação; nota: nota de execução (protótipo l. 561 e l. 1838).
create type public.tipo_aviso as enum (
  'disp', 'prio', 'pausa', 'pronto', 'faturar', 'aprovado', 'prazo_pedido', 'prazo_resposta', 'concluido', 'nota'
);

-- 2. avisos (R1, R5, R6, R11) --------------------------------------------------------------------------------------

create table public.avisos (
  id         uuid primary key default gen_random_uuid(),
  pessoa_id  uuid not null references public.pessoas (id) on delete restrict,      -- quem é avisado
  tipo       public.tipo_aviso not null,
  job_id     uuid references public.jobs (id) on delete restrict,
  parte_id   uuid references public.job_etapa_partes (id) on delete restrict,
  texto      text,
  dados      jsonb not null default '{}',
  valor      numeric(14,2),
  moeda      public.moeda,
  criado_por uuid default public.pessoa_atual_id() references public.pessoas (id) on delete restrict,
  criado_em  timestamptz not null default now(),
  lido_em    timestamptz,
  origem     public.origem_registro not null default 'sistema',
  id_legado  text unique,
  constraint avisos_texto check (texto is null or btrim(texto) <> ''),
  constraint avisos_dados check (jsonb_typeof(dados) = 'object'),
  constraint avisos_valor_moeda check ((valor is null) = (moeda is null)),
  constraint avisos_valor_positivo check (valor is null or valor >= 0)
);

comment on table public.avisos is
  'Avisos internos, uma linha por pessoa avisada. Só inserção: a única mudança permitida é lido_em (de vazio para '
  'preenchido, uma vez). Fora da auditoria (histórico só de inserção). Criar: função avisar; ler: só o destinatário.';
comment on column public.avisos.pessoa_id is
  'Destinatário. O papel do protótipo (exec, comercial, fin...) vira uma linha por pessoa.';
comment on column public.avisos.dados is
  'Objeto JSON com o que muda por tipo (etapas e documentos do "disp", palavras, próximo...). Nunca dinheiro nem dado sensível.';
comment on column public.avisos.valor is
  'Só o aviso "aprovado" (financeiro) leva valor; nunca para quem tem perfil de executor. Zero é valor válido.';
comment on column public.avisos.criado_por is 'Nulo = sistema, importação ou chave de serviço.';

create index avisos_pessoa_recentes on public.avisos (pessoa_id, criado_em desc);
create index avisos_pessoa_nao_lidos on public.avisos (pessoa_id) where lido_em is null;
create index avisos_job on public.avisos (job_id);
create index avisos_parte on public.avisos (parte_id);

-- 3. Só inserção (R3, R10) -------------------------------------------------------------------------------------
-- Update: só passa a mudança de lido_em de vazio para preenchido. Delete e truncate: nunca (nem o dono do banco).

create function public.avisos_protege() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  if tg_op <> 'UPDATE' then
    raise exception 'Um aviso não pode ser apagado.';
  end if;
  if new.lido_em is null or old.lido_em is not null then
    raise exception 'Um aviso só pode ser marcado como lido, uma vez.';
  end if;
  if to_jsonb(new) - 'lido_em' is distinct from to_jsonb(old) - 'lido_em' then
    raise exception 'Um aviso não pode ser alterado depois de criado; só marcado como lido.';
  end if;
  return new;
end $$;

create trigger avisos_protege before update or delete on public.avisos
for each row execute function public.avisos_protege();
create trigger avisos_sem_truncate before truncate on public.avisos
for each statement execute function public.avisos_protege();

revoke all on function public.avisos_protege() from public, anon, authenticated, service_role;

-- 4. Permissões (R2, R3; docs/14 §3.1) -------------------------------------------------------------------------

alter table public.avisos enable row level security;

-- Cada pessoa lê só os seus (também a coordenação). A mesma política filtra o tempo real. Sem política de
-- insert, update nem delete.
create policy avisos_leitura on public.avisos
for select to authenticated
using (pessoa_id = (select public.pessoa_atual_id()));

revoke all on table public.avisos from public, anon, authenticated, service_role;
grant select on table public.avisos to authenticated;
-- Chave de serviço: importação da Fase 7 e dados de teste. Sem delete para ninguém.
grant select, insert on table public.avisos to service_role;
grant update (lido_em) on table public.avisos to service_role;

-- 5. Tempo real (R8) --------------------------------------------------------------------------------------------
-- Cada assinante recebe só as linhas que a política deixa ler (as suas). Idempotente: só acrescenta a tabela se a
-- publicação existe e se a tabela ainda não está nela.

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
       where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'avisos'
     ) then
    alter publication supabase_realtime add table public.avisos;
  end if;
end $$;
