-- T-19 — Gestão de logins pela coordenação: desativar o acesso sem apagar, colunas de login
-- protegidas e funções usadas só pela Edge Function `logins` (chave de serviço).
-- Regras: PROJECT.md (login por usuário + senha), docs/03, docs/14 §3.2, §4.1 e §14,
-- AGENTS.md regras 5 a 7, gestao/tarefas/T-19.md. Nenhuma tabela nova (usa pessoas).
-- A senha nunca passa pelo banco: ela vai só da Edge Function para o Auth.

-- 1. Coluna ------------------------------------------------------------------------------------

alter table public.pessoas add column login_desativado_em timestamptz;

comment on column public.pessoas.login_desativado_em is
  'Acesso desativado pela coordenação (tela Acessos). Nulo = acesso ativo. O login continua ligado e pode ser reativado.';

-- 2. Quem está logado: login desativado não tem perfil nem pessoa atual ------------------------
-- Todas as políticas RLS se apoiam em perfil_atual() (e eh_coordenacao(), tem_perfil()), então
-- uma sessão ainda aberta perde o acesso aos dados na próxima consulta.

create or replace function public.perfil_atual() returns public.perfil
language sql stable security definer set search_path = public as $$
  select perfil from public.pessoas
  where user_id = auth.uid() and ativo and login_desativado_em is null
$$;

create or replace function public.pessoa_atual_id() returns uuid
language sql stable security definer set search_path = public as $$
  select id from public.pessoas
  where user_id = auth.uid() and ativo and login_desativado_em is null
$$;

revoke execute on function public.perfil_atual() from public, anon;
grant execute on function public.perfil_atual() to authenticated;
revoke execute on function public.pessoa_atual_id() from public, anon;
grant execute on function public.pessoa_atual_id() to authenticated, service_role;

-- 3. Coordenação mínima: conta só quem tem o acesso ativo --------------------------------------
-- Mesma regra da T-16 (ninguém tira o próprio acesso de coordenação; sempre resta uma
-- coordenação ativa com login), agora considerando também o acesso desativado.

create or replace function public.pessoas_protege_coordenacao() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  era      boolean := old.tipo = 'INT' and old.ativo and old.perfil = 'coordenacao'
                      and old.login_desativado_em is null;
  continua boolean := new.tipo = 'INT' and new.ativo and new.perfil = 'coordenacao'
                      and new.login_desativado_em is null;
begin
  if not era then
    return new;
  end if;

  -- Sem auth.uid() (chave de serviço) esta parte não se aplica; login_definir_desativado
  -- confere o próprio autor.
  if not continua and auth.uid() is not null and old.user_id = auth.uid() then
    raise exception 'Você não pode remover o seu próprio acesso de coordenação.';
  end if;

  if old.user_id is not null and not (continua and new.user_id is not null) then
    -- serializa mudanças simultâneas de coordenação
    perform pg_advisory_xact_lock(hashtext('pessoas_protege_coordenacao'));
    if not exists (
      select 1 from public.pessoas
      where id <> old.id and tipo = 'INT' and ativo and perfil = 'coordenacao'
        and user_id is not null and login_desativado_em is null
    ) then
      raise exception 'O sistema precisa de pelo menos uma pessoa da coordenação ativa.';
    end if;
  end if;
  return new;
end $$;

revoke execute on function public.pessoas_protege_coordenacao() from public, anon, authenticated;

-- 4. Colunas de login só mudam pela chave de serviço (Edge Function, scripts) ou migração ------
-- Pelo app (authenticated), nem a coordenação grava user_id, usuario ou login_desativado_em:
-- isso passa pela tela Acessos, que chama a Edge Function. security invoker: current_user é o
-- papel de quem gravou (authenticated, service_role ou o dono, dentro das funções login_*).

create function public.proteger_colunas_login() returns trigger
language plpgsql set search_path = public as $$
begin
  if current_user in ('service_role', 'postgres', 'supabase_admin', 'supabase_auth_admin') then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if new.user_id is not null or new.usuario is not null or new.login_desativado_em is not null then
      raise exception 'Login só pode ser alterado pela tela de Acessos.';
    end if;
  elsif new.user_id is distinct from old.user_id
     or new.usuario is distinct from old.usuario
     or new.login_desativado_em is distinct from old.login_desativado_em then
    raise exception 'Login só pode ser alterado pela tela de Acessos.';
  end if;
  return new;
end $$;

create trigger pessoas_protege_login
before insert or update on public.pessoas
for each row execute function public.proteger_colunas_login();

revoke execute on function public.proteger_colunas_login() from public, anon, authenticated;

-- 5. Funções da Edge Function `logins` ---------------------------------------------------------
-- Executáveis só pela chave de serviço. A Edge Function já confirmou o token de quem chama;
-- aqui se confere de novo que o autor é coordenação com acesso ativo. O autor vai para
-- prime.autor, que a auditoria (T-15) usa quando não há auth.uid().

create function public.login_autor_valido(p_autor uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.pessoas
    where id = p_autor and tipo = 'INT' and ativo and perfil = 'coordenacao'
      and user_id is not null and login_desativado_em is null
  )
$$;

-- Liga o login recém-criado no Auth à pessoa interna ativa e sem login.
create function public.login_vincular(
  p_autor   uuid,
  p_pessoa  uuid,
  p_user_id uuid,
  p_usuario text,
  p_perfil  public.perfil
) returns void
language plpgsql security definer set search_path = public as $$
declare
  v public.pessoas%rowtype;
begin
  if p_autor is null or p_pessoa is null or p_user_id is null or p_perfil is null then
    raise exception 'Dados incompletos.';
  end if;
  if not public.login_autor_valido(p_autor) then
    raise exception 'Só a coordenação gerencia os acessos.';
  end if;
  if p_usuario is null or p_usuario !~ '^[a-z0-9][a-z0-9._-]{1,29}$' then
    raise exception 'Usuário inválido.';
  end if;

  perform set_config('prime.autor', p_autor::text, true);

  select * into v from public.pessoas where id = p_pessoa for update;
  if not found then
    raise exception 'Pessoa não encontrada.';
  end if;
  if v.tipo <> 'INT' then
    raise exception 'Executor externo não tem acesso ao sistema.';
  end if;
  if not v.ativo then
    raise exception 'Esta pessoa está desativada.';
  end if;
  if v.user_id is not null then
    raise exception 'Esta pessoa já tem login.';
  end if;
  if exists (select 1 from public.pessoas where usuario = p_usuario and id <> p_pessoa) then
    raise exception 'Este usuário já existe.';
  end if;

  begin
    update public.pessoas
    set user_id = p_user_id, usuario = p_usuario, perfil = p_perfil, login_desativado_em = null
    where id = p_pessoa;
  exception when unique_violation then
    raise exception 'Este usuário já existe.';
  end;
end $$;

-- Desativa (agora) ou reativa (nulo) o acesso. Nunca apaga: o login continua ligado.
create function public.login_definir_desativado(p_autor uuid, p_pessoa uuid, p_desativado boolean)
returns void
language plpgsql security definer set search_path = public as $$
declare
  v public.pessoas%rowtype;
begin
  if p_autor is null or p_pessoa is null or p_desativado is null then
    raise exception 'Dados incompletos.';
  end if;
  if not public.login_autor_valido(p_autor) then
    raise exception 'Só a coordenação gerencia os acessos.';
  end if;

  perform set_config('prime.autor', p_autor::text, true);

  select * into v from public.pessoas where id = p_pessoa for update;
  if not found then
    raise exception 'Pessoa não encontrada.';
  end if;
  if v.tipo <> 'INT' or v.user_id is null then
    raise exception 'Esta pessoa ainda não tem login.';
  end if;

  if not p_desativado then
    if v.login_desativado_em is not null then
      update public.pessoas set login_desativado_em = null where id = p_pessoa;
    end if;
    return;
  end if;

  if v.login_desativado_em is not null then
    raise exception 'Este acesso já está desativado.';
  end if;
  if p_pessoa = p_autor then
    raise exception 'Você não pode desativar o seu próprio acesso.';
  end if;
  if v.ativo and v.perfil = 'coordenacao' then
    -- mesma trava de pessoas_protege_coordenacao (que também confere, como última barreira)
    perform pg_advisory_xact_lock(hashtext('pessoas_protege_coordenacao'));
    if not exists (
      select 1 from public.pessoas
      where id <> p_pessoa and tipo = 'INT' and ativo and perfil = 'coordenacao'
        and user_id is not null and login_desativado_em is null
    ) then
      raise exception 'O sistema precisa de pelo menos uma pessoa da coordenação com acesso ativo.';
    end if;
  end if;

  update public.pessoas set login_desativado_em = now() where id = p_pessoa;
end $$;

revoke all on function public.login_autor_valido(uuid) from public, anon, authenticated;
revoke all on function public.login_vincular(uuid, uuid, uuid, text, public.perfil) from public, anon, authenticated;
revoke all on function public.login_definir_desativado(uuid, uuid, boolean) from public, anon, authenticated;
grant execute on function public.login_autor_valido(uuid) to service_role;
grant execute on function public.login_vincular(uuid, uuid, uuid, text, public.perfil) to service_role;
grant execute on function public.login_definir_desativado(uuid, uuid, boolean) to service_role;

-- Políticas e grants de pessoas: sem mudança (leitura para todo logado com acesso ativo;
-- insert/update só coordenação; sem delete). login_desativado_em fica visível como usuario.
