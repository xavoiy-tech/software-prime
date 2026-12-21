-- T-182 (Parte 1, revisão do PR #235, pontos 1, 2 e 5) — Só um admin mexe no acesso de outro admin.
-- Regras: gestao/tarefas/T-182.md (seção Revisão, 21/12/2026), docs/03 ("Admin e senhas"), AGENTS.md regras 5 a 7.
--
-- O que muda (só acréscimos às regras; mesmas assinaturas, grants refeitos iguais):
--   1. Reativar: só um admin reativa o acesso de um admin desativado. Pela tela Acessos (login_definir_desativado,
--      ramo de reativar) e pela Equipe (gatilho pessoas_protege_admin, quando a pessoa volta a ser admin com acesso
--      ativo e quem grava pelo app não é admin). Sem isso, uma coordenação sem a marca devolveria a marca a um admin
--      que outro admin desligou.
--   2. Redefinir senha (vale enquanto existir, até a Parte 3): só um admin redefine a senha de outro admin
--      (login_registrar_senha, chamada antes da troca no Auth). Sem isso, uma coordenação sem a marca trocaria a senha
--      de um admin e entraria como ele.
--   5. Comentário de pessoas.admin: autor nulo na auditoria = comando de suporte do desenvolvedor.
-- Nenhuma tabela, coluna, política nem grant novos.

-- 1a. Gatilho: a desativação (já existia) e a reativação pelo app ----------------------------------------------------
-- Cópia de 20261221100100_admin_e_email_login.sql com o ramo da reativação.

create or replace function public.pessoas_protege_admin() returns trigger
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

  -- Volta a ser admin com acesso ativo (ex.: "Reativar" na Equipe): pelo app, só um admin.
  if not era and continua and auth.uid() is not null and not public.eh_admin() then
    raise exception 'Só um admin reativa o acesso de outro admin.';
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

revoke execute on function public.pessoas_protege_admin() from public, anon, authenticated;

-- 1b. Acessos: reativar o acesso de um admin, só um admin ------------------------------------------------------------
-- Cópia de 20261221100100_admin_e_email_login.sql com a regra no ramo de reativar.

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
      if v.admin and not public.login_admin_valido(p_autor) then
        raise exception 'Só um admin reativa o acesso de outro admin.';
      end if;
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

-- 2. Redefinir senha: a de um admin, só um admin ---------------------------------------------------------------------
-- Cópia de 20261218120100_senha_trocada.sql com a regra. Chamada pela Edge Function antes da troca no Auth: se ela
-- recusar, nada muda.

create or replace function public.login_registrar_senha(p_autor uuid, p_pessoa uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  v public.pessoas%rowtype;
begin
  if p_autor is null or p_pessoa is null then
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
  if v.admin and not public.login_admin_valido(p_autor) then
    raise exception 'Só um admin redefine a senha de outro admin.';
  end if;

  update public.pessoas set senha_redefinida_em = now(), senha_redefinida_por = p_autor where id = p_pessoa;
end $$;

-- 5. Auditoria da marca dada por comando ------------------------------------------------------------------------------

comment on column public.pessoas.admin is
  'Admin (T-182): pessoa da coordenação que pede, em nome de outra pessoa, o link para ela escolher a senha nova. '
  'Nunca troca a senha de ninguém. Só muda pela Edge Function logins (outro admin) ou pelo suporte do desenvolvedor '
  '(suporte_definir_admin): na auditoria, mudança desta coluna sem autor = comando do desenvolvedor.';

-- Quem executa (iguais aos de antes) ---------------------------------------------------------------------------------

revoke all on function public.login_definir_desativado(uuid, uuid, boolean) from public, anon, authenticated;
revoke all on function public.login_registrar_senha(uuid, uuid) from public, anon, authenticated;
grant execute on function public.login_definir_desativado(uuid, uuid, boolean) to service_role;
grant execute on function public.login_registrar_senha(uuid, uuid) to service_role;
