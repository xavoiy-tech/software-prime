-- T-121 (parte B) — Chave Pix própria de cada consultor, usada no Word do orçamento (R4).
-- Regras: AGENTS.md (regras 3, 5, 6, 7 e 10), docs/14 §13, gestao/tarefas/T-121.md (R4 e "1. Banco").
-- Tabela própria, e não coluna de assinaturas_consultores, porque a auditoria daquela copia os valores
-- (regra 6) e esta não pode copiar a chave. Não reaproveita pessoas_dados_sensiveis: aquele é o dado para PAGAR a
-- pessoa e o comercial não lê. Nenhuma chave real aqui: a tabela nasce vazia e a coordenação preenche pela tela.

create table public.consultores_pix (
  pessoa_id      uuid primary key references public.pessoas (id) on delete restrict,
  chave_pix      text,
  tipo_chave_pix text,
  criado_em      timestamptz not null default now(),
  atualizado_em  timestamptz not null default now(),
  constraint consultores_pix_tipo check (
    tipo_chave_pix is null or tipo_chave_pix in ('cnpj', 'cpf', 'email', 'telefone', 'aleatoria')
  ),
  constraint consultores_pix_chave check (chave_pix is null or btrim(chave_pix) <> ''),
  -- Tipo e chave andam juntos: os dois preenchidos ou os dois vazios (vazio = vale a chave da empresa).
  constraint consultores_pix_par check ((chave_pix is null) = (tipo_chave_pix is null))
);

comment on table public.consultores_pix is
  'Chave Pix própria do consultor interno, impressa no Word do orçamento dele. Vazia = vale a chave da empresa (configuracao_empresa). Dado pessoal: a auditoria não copia os valores.';
comment on column public.consultores_pix.chave_pix is
  'Como digitada pela coordenação (a tela valida o formato). Nunca vai para a auditoria.';
comment on column public.consultores_pix.tipo_chave_pix is 'cnpj, cpf, email, telefone ou aleatoria.';

create trigger consultores_pix_atualizado_em
before update on public.consultores_pix
for each row execute function public.tocar_atualizado_em();

-- Só pessoa da equipe interna é consultor. security definer: lê pessoas qualquer que seja a RLS.
create function public.consultores_pix_valida() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.pessoas where id = new.pessoa_id and tipo = 'INT') then
    raise exception 'Só pessoa da equipe interna tem chave Pix de consultor.';
  end if;
  return new;
end $$;

create trigger consultores_pix_valida
before insert or update of pessoa_id on public.consultores_pix
for each row execute function public.consultores_pix_valida();

revoke execute on function public.consultores_pix_valida() from public, anon, authenticated;

-- Permissões ------------------------------------------------------------------------------------
alter table public.consultores_pix enable row level security;

-- Coordenação, comercial e financeiro leem (a chave sai impressa no orçamento, que o comercial gera;
-- exceção à regra 6 registrada em docs/14 §13). Executor e anônimo não leem. Só a coordenação grava.
create policy consultores_pix_leitura on public.consultores_pix
for select to authenticated
using (public.tem_perfil(array['coordenacao', 'comercial', 'financeiro']::public.perfil[]));

create policy consultores_pix_insercao on public.consultores_pix
for insert to authenticated
with check (public.eh_coordenacao());

create policy consultores_pix_alteracao on public.consultores_pix
for update to authenticated
using (public.eh_coordenacao())
with check (public.eh_coordenacao());

-- Privilégios explícitos (docs/14 §1.8). Ninguém apaga: remover a chave é pôr os dois campos em nulo.
revoke all on table public.consultores_pix from public, anon, authenticated, service_role;
grant select, insert, update on table public.consultores_pix to authenticated;
-- Funções do servidor (Word e PDF) leem com a chave de serviço.
grant select on table public.consultores_pix to service_role;

-- Auditoria (T-15): modo sem valores. Só o nome do campo alterado, nunca a chave.
select public.ativar_auditoria('public.consultores_pix', 'pessoa_id', true);
