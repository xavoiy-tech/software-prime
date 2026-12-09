-- T-10, parte B: registro das falhas do sistema (docs/14 §4.22).
-- O navegador já limpa o texto antes de enviar (src/domain/erros.ts: sem valores, CPF/CNPJ, e-mails, nome de
-- pessoa nem o que foi digitado); o banco confere de novo o tamanho e a origem e limita a quantidade por pessoa.
-- Só a coordenação lê. Ninguém grava direto: o registro entra só por registrar_erro(). Sem exclusão, sem
-- auditoria (histórico só de inserção) e sem limpeza automática por ora.

-- 1. Tabela ----------------------------------------------------------------------------------------------------

create table public.erros_sistema (
  id         uuid primary key default gen_random_uuid(),
  criado_em  timestamptz not null default now(),
  pessoa_id  uuid not null references public.pessoas (id),
  origem     text not null,
  rota       text,
  mensagem   text not null,
  codigo     text,
  pilha      text,
  versao     text,
  navegador  text,
  constraint erros_sistema_origem check (origem in ('tela', 'leitura', 'gravacao', 'navegador')),
  constraint erros_sistema_mensagem check (btrim(mensagem) <> '' and char_length(mensagem) <= 500),
  constraint erros_sistema_rota check (char_length(rota) <= 200),
  constraint erros_sistema_codigo check (char_length(codigo) <= 40),
  constraint erros_sistema_pilha check (char_length(pilha) <= 4000),
  constraint erros_sistema_versao check (char_length(versao) <= 40),
  constraint erros_sistema_navegador check (char_length(navegador) <= 300)
);

comment on table public.erros_sistema is
  'Falhas do sistema vistas no navegador (T-10 B). Texto já limpo de dado de pessoa e de cliente; só a coordenação lê; só se grava por registrar_erro().';

create index erros_sistema_criado_em_idx on public.erros_sistema (criado_em desc);
-- Conta por pessoa na última hora (limite de registrar_erro).
create index erros_sistema_pessoa_idx on public.erros_sistema (pessoa_id, criado_em desc);

-- 2. Permissões (AGENTS.md regra 5) ------------------------------------------------------------------------------

alter table public.erros_sistema enable row level security;

create policy erros_sistema_leitura on public.erros_sistema
for select to authenticated
using ((select public.eh_coordenacao()));

revoke all on table public.erros_sistema from public, anon, authenticated, service_role;
grant select on table public.erros_sistema to authenticated, service_role;

-- 3. Registrar ------------------------------------------------------------------------------------------------------

-- Qualquer pessoa ativa registra o seu. Corta os textos nos limites da tabela; acima de 30 por pessoa por hora,
-- descarta em silêncio (uma tela quebrada em laço não pode encher o banco nem gerar outro erro).
create function public.registrar_erro(
  p_origem    text,
  p_rota      text,
  p_mensagem  text,
  p_codigo    text default null,
  p_pilha     text default null,
  p_versao    text default null,
  p_navegador text default null
) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_pessoa uuid := public.pessoa_atual_id();
  v_n      integer;
begin
  if v_pessoa is null then
    raise exception 'Sem permissão para registrar erro.' using errcode = '42501';
  end if;
  if p_origem is null or p_origem not in ('tela', 'leitura', 'gravacao', 'navegador') then
    raise exception 'Origem do erro inválida.';
  end if;
  if p_mensagem is null or btrim(p_mensagem) = '' then
    raise exception 'Mensagem do erro vazia.';
  end if;

  -- Duas chamadas ao mesmo tempo da mesma pessoa não passam do limite juntas.
  perform pg_advisory_xact_lock(hashtextextended('erros_sistema:' || v_pessoa::text, 0));
  select count(*) into v_n from public.erros_sistema
   where pessoa_id = v_pessoa and criado_em > now() - interval '1 hour';
  if v_n >= 30 then
    return;
  end if;

  insert into public.erros_sistema (pessoa_id, origem, rota, mensagem, codigo, pilha, versao, navegador)
  values (
    v_pessoa,
    p_origem,
    -- Endereço sem o que vem depois de ? ou #
    left(split_part(split_part(p_rota, '#', 1), '?', 1), 200),
    left(btrim(p_mensagem), 500),
    left(p_codigo, 40),
    left(p_pilha, 4000),
    left(p_versao, 40),
    left(p_navegador, 300)
  );
end $$;

revoke all on function public.registrar_erro(text, text, text, text, text, text, text)
  from public, anon, authenticated, service_role;
grant execute on function public.registrar_erro(text, text, text, text, text, text, text) to authenticated;
