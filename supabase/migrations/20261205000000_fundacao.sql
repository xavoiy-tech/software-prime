-- Fase 0 — Fundação: pessoas (equipe interna e externos), perfis de acesso e login.
-- Regras: docs/03-perfis-e-permissoes.md e docs/06-executores-e-fornecedores.md.

create type public.perfil as enum ('coordenacao', 'comercial', 'financeiro', 'executor');
create type public.tipo_pessoa as enum ('INT', 'EXT');

create table public.pessoas (
  id            uuid primary key default gen_random_uuid(),
  num           text unique,                         -- nº de cadastro, ex.: "001"
  nome          text not null,
  tipo          public.tipo_pessoa not null default 'INT',
  funcao        text,                                -- texto livre exibido (Coordenação, Preparador…)
  perfil        public.perfil,                       -- nível de acesso; null = sem acesso ao sistema
  usuario       text unique,                         -- login (ex.: "fernanda")
  user_id       uuid unique references auth.users (id) on delete set null,
  email         text,
  telefone      text,
  ativo         boolean not null default true,
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  constraint usuario_minusculo check (usuario is null or usuario = lower(usuario)),
  constraint externo_sem_perfil check (tipo = 'INT' or perfil is null)
);

comment on table public.pessoas is 'Cadastro único de pessoas: equipe interna e executores externos.';

-- Mantém atualizado_em
create function public.tocar_atualizado_em() returns trigger
language plpgsql as $$
begin
  new.atualizado_em := now();
  return new;
end $$;

create trigger pessoas_atualizado_em
before update on public.pessoas
for each row execute function public.tocar_atualizado_em();

-- Perfil de quem está logado. security definer para poder ser usado dentro das políticas RLS.
create function public.perfil_atual() returns public.perfil
language sql stable security definer set search_path = public as $$
  select perfil from public.pessoas where user_id = auth.uid() and ativo
$$;

create function public.eh_coordenacao() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.perfil_atual() = 'coordenacao', false)
$$;

revoke execute on function public.perfil_atual() from public, anon;
revoke execute on function public.eh_coordenacao() from public, anon;
grant execute on function public.perfil_atual() to authenticated;
grant execute on function public.eh_coordenacao() to authenticated;

-- Permissões
alter table public.pessoas enable row level security;

-- Qualquer pessoa logada e ativa vê a lista (nomes são necessários em todas as telas).
-- Dados sensíveis (bancários, CPF) ficarão em tabela separada, restrita a coordenação e financeiro.
create policy pessoas_leitura on public.pessoas
for select to authenticated
using (public.perfil_atual() is not null);

-- Só a coordenação cadastra e altera pessoas.
create policy pessoas_insercao on public.pessoas
for insert to authenticated
with check (public.eh_coordenacao());

create policy pessoas_alteracao on public.pessoas
for update to authenticated
using (public.eh_coordenacao())
with check (public.eh_coordenacao());

-- Sem política de delete: ninguém apaga pelo app (desativar com ativo = false).
