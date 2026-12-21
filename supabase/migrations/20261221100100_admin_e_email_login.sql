-- T-182 (Parte 1) — Marca de admin e e-mail de recuperação da senha.
-- Regras: gestao/tarefas/T-182.md (R1 a R10; Plano > Parte 1, itens 1 a 9), docs/03, docs/14 §4.1, AGENTS.md regras 5 a 7.
--
-- O que muda (só acréscimos; nada existente deixa de funcionar):
--   1. pessoas.admin: marca em pessoas da coordenação. O admin vê tudo como a coordenação (é coordenação) e é quem,
--      na Parte 2, vai pedir o link de nova senha em nome de outra pessoa. Ninguém troca a senha de ninguém.
--   2. pessoas.email_login: e-mail real para o link de nova senha. NÃO é o e-mail do login no Auth (que continua o
--      interno sintético, usado só para entrar) nem o e-mail de contato da Equipe (que qualquer coordenação edita).
--   3. As duas colunas entram em proteger_colunas_login: pelo app ninguém as grava; só a chave de serviço (Edge
--      Function `logins`, que confere o admin) e as funções abaixo.
--   4. Gatilho pessoas_protege_admin: sempre resta um admin com acesso ativo; perfil de admin não muda; só um admin
--      tira o acesso de outro admin (também pela Equipe).
--   5. eh_admin(): para a tela e para a Edge Function. Funções login_* novas: só a chave de serviço.
--   6. login_definir_desativado recriada (mesma assinatura): só um admin desativa o acesso de outro admin.
--   7. suporte_definir_admin: marca o primeiro admin (script do desenvolvedor, `npm run suporte`), só a chave de serviço.
-- Nenhuma tabela nova. Políticas e grants de `pessoas` não mudam: as colunas novas são lidas por quem já lê a linha
-- (coordenação, comercial e financeiro leem todas; os demais, só a própria).

-- 1. Colunas ----------------------------------------------------------------------------------------------------------

alter table public.pessoas
  add column admin boolean not null default false,
  add column email_login text;

alter table public.pessoas
  add constraint pessoas_admin_so_coordenacao check (not admin or (tipo = 'INT' and perfil = 'coordenacao')),
  add constraint pessoas_email_login_valido check (
    email_login = lower(btrim(email_login)) and email_login ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'
  );

create unique index pessoas_email_login_unico on public.pessoas (email_login) where email_login is not null;

comment on column public.pessoas.admin is
  'Admin (T-182): pessoa da coordenação que pede, em nome de outra pessoa, o link para ela escolher a senha nova. '
  'Nunca troca a senha de ninguém. Só muda pela Edge Function logins (outro admin) ou pelo suporte do desenvolvedor.';
comment on column public.pessoas.email_login is
  'E-mail real para o link de nova senha (T-182). Não é o e-mail do login no Auth. Só muda pela Edge Function logins '
  '(um admin, ou a própria pessoa com a senha atual). Nulo = sem e-mail de recuperação.';

-- 2. As colunas novas também só mudam pela chave de serviço --------------------------------------------------------------
-- Cópia da versão de 20261218120100_senha_trocada.sql, com admin e email_login.

create or replace function public.proteger_colunas_login() returns trigger
language plpgsql set search_path = public as $$
begin
  if current_user in ('service_role', 'postgres', 'supabase_admin', 'supabase_auth_admin') then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if new.user_id is not null or new.usuario is not null or new.login_desativado_em is not null
       or new.senha_redefinida_em is not null or new.senha_redefinida_por is not null
       or new.admin or new.email_login is not null then
      raise exception 'Login só pode ser alterado pela tela de Acessos.';
    end if;
  elsif new.user_id is distinct from old.user_id
     or new.usuario is distinct from old.usuario
     or new.login_desativado_em is distinct from old.login_desativado_em
     or new.senha_redefinida_em is distinct from old.senha_redefinida_em
     or new.senha_redefinida_por is distinct from old.senha_redefinida_por
     or new.admin is distinct from old.admin
     or new.email_login is distinct from old.email_login then
    raise exception 'Login só pode ser alterado pela tela de Acessos.';
  end if;
  return new;
end $$;

revoke execute on function public.proteger_colunas_login() from public, anon, authenticated;

-- 3. Quem é admin (para a tela e para a Edge Function) ---------------------------------------------------------------
-- Admin de verdade: marcado, da coordenação, ativo e com acesso ativo (as mesmas condições de perfil_atual()).

create function public.eh_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((
    select admin from public.pessoas
    where user_id = auth.uid() and tipo = 'INT' and ativo and perfil = 'coordenacao' and login_desativado_em is null
  ), false)
$$;

comment on function public.eh_admin() is
  'T-182: quem está logado é admin (marcado, coordenação, ativo, acesso ativo). A garantia das ações de admin está nas '
  'funções login_* (chave de serviço), que conferem o autor de novo.';

revoke all on function public.eh_admin() from public, anon;
grant execute on function public.eh_admin() to authenticated, service_role;

-- 4. Gatilho: sempre resta um admin com acesso ativo -----------------------------------------------------------------
-- Só age quando a linha era admin. Mesma trava de pessoas_protege_coordenacao (serializa as duas contagens).
-- Pelo app (auth.uid() presente, ex.: "Desativar" na Equipe), só um admin tira o acesso de outro admin. Pela chave de
-- serviço (auth.uid() nulo), a função que chamou já conferiu o autor.

create function public.pessoas_protege_admin() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  era      boolean := old.admin and old.tipo = 'INT' and old.ativo and old.perfil = 'coordenacao'
                      and old.user_id is not null and old.login_desativado_em is null;
  continua boolean := new.admin and new.tipo = 'INT' and new.ativo and new.perfil = 'coordenacao'
                      and new.user_id is not null and new.login_desativado_em is null;
begin
  if not old.admin then
    return new;
  end if;

  if new.admin and new.perfil is distinct from old.perfil then
    raise exception 'Tire a marca de admin antes de mudar o perfil.';
  end if;

  if era and not continua then
    if auth.uid() is not null and not public.eh_admin() then
      raise exception 'Só um admin desativa o acesso de outro admin.';
    end if;
    perform pg_advisory_xact_lock(hashtext('pessoas_protege_coordenacao'));
    if not exists (
      select 1 from public.pessoas
      where id <> old.id and admin and tipo = 'INT' and ativo and perfil = 'coordenacao'
        and user_id is not null and login_desativado_em is null
    ) then
      raise exception 'O sistema precisa de pelo menos um admin com acesso ativo.';
    end if;
  end if;
  return new;
end $$;

create trigger pessoas_protege_admin
before update on public.pessoas
for each row execute function public.pessoas_protege_admin();

revoke execute on function public.pessoas_protege_admin() from public, anon, authenticated;

-- 5. Funções da Edge Function `logins` (só a chave de serviço) -------------------------------------------------------
-- A Edge Function já conferiu o token e eh_admin(); aqui se confere de novo no banco e se grava prime.autor (auditoria).

create function public.login_admin_valido(p_autor uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.login_autor_valido(p_autor)
     and exists (select 1 from public.pessoas where id = p_autor and admin)
$$;

comment on function public.login_admin_valido(uuid) is
  'T-182: o autor é admin com acesso ativo (coordenação, ativo, com login, acesso não desativado e marcado).';

-- Tornar admin / tirar a marca. Só um admin; o alvo da marca é coordenação interna, ativa, com login e acesso ativo;
-- ninguém tira a própria marca; o último admin com acesso ativo fica (gatilho).
create function public.login_definir_admin(p_autor uuid, p_pessoa uuid, p_admin boolean) returns void
language plpgsql security definer set search_path = public as $$
declare
  v public.pessoas%rowtype;
begin
  if p_autor is null or p_pessoa is null or p_admin is null then
    raise exception 'Dados incompletos.';
  end if;
  if not public.login_admin_valido(p_autor) then
    raise exception 'Só um admin faz isso.';
  end if;

  perform set_config('prime.autor', p_autor::text, true);

  select * into v from public.pessoas where id = p_pessoa for update;
  if not found then
    raise exception 'Pessoa não encontrada.';
  end if;
  if not p_admin and p_pessoa = p_autor then
    raise exception 'Você não pode tirar a sua própria marca de admin.';
  end if;
  if v.admin = p_admin then
    return;
  end if;
  if p_admin and not (v.tipo = 'INT' and v.ativo and v.perfil = 'coordenacao' and v.user_id is not null
                      and v.login_desativado_em is null) then
    raise exception 'Só uma pessoa da coordenação com acesso ativo pode ser admin.';
  end if;

  update public.pessoas set admin = p_admin where id = p_pessoa;
end $$;

comment on function public.login_definir_admin(uuid, uuid, boolean) is
  'T-182: um admin marca ou desmarca outra pessoa da coordenação como admin. Só a chave de serviço (Edge Function logins).';

-- E-mail de recuperação: um admin muda o de qualquer pessoa com login; a própria pessoa muda o seu (a Edge Function já
-- conferiu a senha atual). Mudança feita pelo admin avisa a pessoa (e-mail mascarado; nunca o endereço inteiro).
create function public.login_definir_email(p_autor uuid, p_pessoa uuid, p_email text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v         public.pessoas%rowtype;
  v_proprio boolean := p_autor = p_pessoa;
  v_email   text := lower(btrim(coalesce(p_email, '')));
  v_nome    text;
begin
  if p_autor is null or p_pessoa is null then
    raise exception 'Dados incompletos.';
  end if;
  if not v_proprio and not public.login_admin_valido(p_autor) then
    raise exception 'Só um admin faz isso.';
  end if;
  if v_email = '' then
    raise exception 'Informe o e-mail.';
  end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'Confira o e-mail.';
  end if;

  select * into v from public.pessoas where id = p_pessoa for update;
  if not found then
    raise exception 'Pessoa não encontrada.';
  end if;
  if v_proprio then
    if v.tipo <> 'INT' or v.user_id is null or not v.ativo or v.perfil is null or v.login_desativado_em is not null then
      raise exception 'Seu acesso não está ativo.';
    end if;
  elsif v.tipo <> 'INT' or v.user_id is null then
    raise exception 'Esta pessoa ainda não tem login.';
  end if;
  if v.email_login is not distinct from v_email then
    return;
  end if;

  perform set_config('prime.autor', p_autor::text, true);
  begin
    update public.pessoas set email_login = v_email where id = p_pessoa;
  exception when unique_violation then
    raise exception 'Este e-mail já é de outra pessoa.';
  end;

  if not v_proprio then
    select nome into v_nome from public.pessoas where id = p_autor;
    perform public.avisar(
      'email_login_alterado',
      p_pessoas := array[p_pessoa],
      p_dados   := jsonb_build_object(
        'autor_nome', v_nome,
        'em', now(),
        'email_mascarado', left(split_part(v_email, '@', 1), 1) || '***@' || split_part(v_email, '@', 2)
      )
    );
  end if;
end $$;

comment on function public.login_definir_email(uuid, uuid, text) is
  'T-182: grava o e-mail de recuperação (um admin, para qualquer pessoa com login; ou a própria pessoa). Mudança pelo '
  'admin avisa a pessoa com o e-mail mascarado. Só a chave de serviço (Edge Function logins).';

-- 6. Desativar: só um admin desativa o acesso de outro admin ---------------------------------------------------------
-- Cópia de 20261206170000_logins.sql com a regra nova. O "último admin" é conferido pelo gatilho.

create or replace function public.login_definir_desativado(p_autor uuid, p_pessoa uuid, p_desativado boolean)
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
  if v.admin and not public.login_admin_valido(p_autor) then
    raise exception 'Só um admin desativa o acesso de outro admin.';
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

-- 7. Suporte do desenvolvedor: marcar o primeiro admin (scripts/suporte-acessos.mjs) -----------------------------------
-- Sem autor (o comando do desenvolvedor não é uma pessoa do sistema). As mesmas condições do alvo; o gatilho mantém
-- pelo menos um admin com acesso ativo.

create function public.suporte_definir_admin(p_pessoa uuid, p_admin boolean) returns void
language plpgsql security definer set search_path = public as $$
declare
  v public.pessoas%rowtype;
begin
  if p_pessoa is null or p_admin is null then
    raise exception 'Dados incompletos.';
  end if;
  select * into v from public.pessoas where id = p_pessoa for update;
  if not found then
    raise exception 'Pessoa não encontrada.';
  end if;
  if v.admin = p_admin then
    return;
  end if;
  if p_admin and not (v.tipo = 'INT' and v.ativo and v.perfil = 'coordenacao' and v.user_id is not null
                      and v.login_desativado_em is null) then
    raise exception 'Só uma pessoa da coordenação com acesso ativo pode ser admin.';
  end if;
  update public.pessoas set admin = p_admin where id = p_pessoa;
end $$;

comment on function public.suporte_definir_admin(uuid, boolean) is
  'T-182: o desenvolvedor marca ou desmarca um admin por comando (npm run suporte -- admin). Só a chave de serviço.';

-- 8. Quem executa ------------------------------------------------------------------------------------------------------

revoke all on function public.login_admin_valido(uuid) from public, anon, authenticated;
revoke all on function public.login_definir_admin(uuid, uuid, boolean) from public, anon, authenticated;
revoke all on function public.login_definir_email(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.suporte_definir_admin(uuid, boolean) from public, anon, authenticated;
revoke all on function public.login_definir_desativado(uuid, uuid, boolean) from public, anon, authenticated;
grant execute on function public.login_admin_valido(uuid) to service_role;
grant execute on function public.login_definir_admin(uuid, uuid, boolean) to service_role;
grant execute on function public.login_definir_email(uuid, uuid, text) to service_role;
grant execute on function public.suporte_definir_admin(uuid, boolean) to service_role;
grant execute on function public.login_definir_desativado(uuid, uuid, boolean) to service_role;
