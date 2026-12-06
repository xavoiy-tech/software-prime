-- T-13 — Feriados extras cadastrados pela coordenação (além dos nacionais).
-- Regras: AGENTS.md (regras 4, 5 e 7), docs/10 (feriados locais), gestao/tarefas/T-13.md.
-- Os feriados nacionais NÃO ficam aqui: são gerados por src/domain/diasUteis.ts para qualquer ano.

create table public.feriados_extras (
  id            uuid primary key default gen_random_uuid(),
  data          date not null,
  nome          text not null,
  ativo         boolean not null default true,       -- desativar em vez de apagar
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  constraint feriados_extras_data_unica unique (data),  -- um extra por dia; reativar = update ativo = true
  constraint feriados_extras_nome_preenchido check (btrim(nome) <> '')
);

comment on table public.feriados_extras is
  'Feriados extras (locais, recessos) cadastrados pela coordenação. Os nacionais não ficam aqui: são calculados em src/domain/diasUteis.ts.';

create trigger feriados_extras_atualizado_em
before update on public.feriados_extras
for each row execute function public.tocar_atualizado_em();

-- Permissões
alter table public.feriados_extras enable row level security;

-- Todos os logados e ativos leem (executores também veem prazos).
create policy feriados_extras_leitura on public.feriados_extras
for select to authenticated
using (public.perfil_atual() is not null);

-- Só a coordenação cadastra e altera.
create policy feriados_extras_insercao on public.feriados_extras
for insert to authenticated
with check (public.eh_coordenacao());

create policy feriados_extras_alteracao on public.feriados_extras
for update to authenticated
using (public.eh_coordenacao())
with check (public.eh_coordenacao());

-- Sem política de delete: ninguém apaga (desativar com ativo = false).
