-- T-14 — Configurações da empresa: CNPJ, Pix, preços de cartório, imposto padrão e, por consultor,
-- cargo e modelo de Word. O nome de assinatura fica em pessoas.nome_assinatura (T-16).
-- Regras: AGENTS.md (regras 3, 5, 6, 7 e 10), docs/14 §1.8, §4.13 e §14, gestao/tarefas/T-14.md.
-- Nenhum valor real aqui: a linha única nasce vazia e a coordenação preenche pela tela.

-- 1. configuracao_empresa (linha única) ---------------------------------------------------------

create table public.configuracao_empresa (
  id                         boolean primary key default true,
  cnpj                       text,
  razao_social               text,
  chave_pix                  text,
  tipo_chave_pix             text,
  titular_pix                text,
  preco_apostila             numeric(14,2),
  preco_reconhecimento_firma numeric(14,2),
  moeda_precos               text not null default 'BRL',
  imposto_padrao_pct         numeric(5,2),
  criado_em                  timestamptz not null default now(),
  atualizado_em              timestamptz not null default now(),
  constraint configuracao_empresa_linha_unica check (id),
  constraint configuracao_empresa_cnpj check (cnpj is null or cnpj ~ '^[0-9]{14}$'),
  constraint configuracao_empresa_tipo_pix check (
    tipo_chave_pix is null or tipo_chave_pix in ('cnpj', 'email', 'telefone', 'aleatoria')
  ),
  constraint configuracao_empresa_precos check (
    (preco_apostila is null or preco_apostila >= 0)
    and (preco_reconhecimento_firma is null or preco_reconhecimento_firma >= 0)
  ),
  constraint configuracao_empresa_moeda check (moeda_precos in ('BRL', 'USD')),
  constraint configuracao_empresa_imposto check (
    imposto_padrao_pct is null or (imposto_padrao_pct >= 0 and imposto_padrao_pct <= 100)
  )
);

comment on table public.configuracao_empresa is
  'Configuração única da empresa (CNPJ, Pix, preços de cartório, imposto padrão). Uma só linha, inserida vazia.';
comment on column public.configuracao_empresa.cnpj is 'Só os 14 dígitos.';
comment on column public.configuracao_empresa.imposto_padrao_pct is 'Imposto padrão do job, de 0 a 100 (100 = 100%).';

create trigger configuracao_empresa_atualizado_em
before update on public.configuracao_empresa
for each row execute function public.tocar_atualizado_em();

insert into public.configuracao_empresa (id) values (true);

-- 2. assinaturas_consultores --------------------------------------------------------------------

create table public.assinaturas_consultores (
  pessoa_id     uuid primary key references public.pessoas (id) on delete restrict,
  cargo         text,
  modelo_word   text not null default 'padrao',
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  constraint assinaturas_consultores_modelo check (modelo_word in ('padrao', 'coordenacao')),
  constraint assinaturas_consultores_cargo check (cargo is null or btrim(cargo) <> '')
);

comment on table public.assinaturas_consultores is
  'Cargo e modelo de Word de cada consultor interno. O nome de assinatura fica em pessoas.nome_assinatura.';

create trigger assinaturas_consultores_atualizado_em
before update on public.assinaturas_consultores
for each row execute function public.tocar_atualizado_em();

-- Só pessoa da equipe interna tem assinatura. security definer: lê pessoas qualquer que seja a RLS.
create function public.assinaturas_consultores_valida() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.pessoas where id = new.pessoa_id and tipo = 'INT') then
    raise exception 'Só pessoa da equipe interna tem assinatura.';
  end if;
  return new;
end $$;

create trigger assinaturas_consultores_valida
before insert or update of pessoa_id on public.assinaturas_consultores
for each row execute function public.assinaturas_consultores_valida();

revoke execute on function public.assinaturas_consultores_valida() from public, anon, authenticated;

-- 3. Permissões ---------------------------------------------------------------------------------

alter table public.configuracao_empresa enable row level security;
alter table public.assinaturas_consultores enable row level security;

-- Coordenação, comercial e financeiro leem; executor e anônimo não. Só a coordenação altera.
create policy configuracao_empresa_leitura on public.configuracao_empresa
for select to authenticated
using (public.tem_perfil(array['coordenacao', 'comercial', 'financeiro']::public.perfil[]));

-- Sem política de insert (a linha única já existe) e sem política de delete.
create policy configuracao_empresa_alteracao on public.configuracao_empresa
for update to authenticated
using (public.eh_coordenacao())
with check (public.eh_coordenacao());

create policy assinaturas_consultores_leitura on public.assinaturas_consultores
for select to authenticated
using (public.tem_perfil(array['coordenacao', 'comercial', 'financeiro']::public.perfil[]));

create policy assinaturas_consultores_insercao on public.assinaturas_consultores
for insert to authenticated
with check (public.eh_coordenacao());

create policy assinaturas_consultores_alteracao on public.assinaturas_consultores
for update to authenticated
using (public.eh_coordenacao())
with check (public.eh_coordenacao());

-- Privilégios explícitos (docs/14 §1.8): a homologação não os concede sozinha. Ninguém apaga.
revoke all on table public.configuracao_empresa, public.assinaturas_consultores
  from public, anon, authenticated, service_role;
grant select on table public.configuracao_empresa to authenticated;
grant update (cnpj, razao_social, chave_pix, tipo_chave_pix, titular_pix,
              preco_apostila, preco_reconhecimento_firma, moeda_precos, imposto_padrao_pct)
  on table public.configuracao_empresa to authenticated;
grant select, insert, update on table public.assinaturas_consultores to authenticated;
-- Funções do servidor (Word e PDF, Fase 2) leem com a chave de serviço.
grant select on table public.configuracao_empresa to service_role;
grant select on table public.assinaturas_consultores to service_role;

-- 4. Auditoria (T-15) ---------------------------------------------------------------------------
-- CNPJ e Pix não vão para o histórico: modo sem valores (só os nomes dos campos alterados).
select public.ativar_auditoria('public.configuracao_empresa', 'id', true);
select public.ativar_auditoria('public.assinaturas_consultores', 'pessoa_id');
