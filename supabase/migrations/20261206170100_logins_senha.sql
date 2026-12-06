-- T-19 (revisão) — Redefinir senha deixa registro na auditoria: quem redefiniu, de quem e quando.
-- A senha nunca passa pelo banco: grava-se só a data em pessoas.senha_redefinida_em, e o gatilho
-- de auditoria (T-15) registra o autor (prime.autor) e a data.

alter table public.pessoas add column senha_redefinida_em timestamptz;

comment on column public.pessoas.senha_redefinida_em is
  'Última redefinição de senha pela coordenação (tela Acessos). Só a data; a senha nunca é guardada.';

-- A coluna nova também só muda pela chave de serviço: pelo app ninguém forja a data.
create or replace function public.proteger_colunas_login() returns trigger
language plpgsql set search_path = public as $$
begin
  if current_user in ('service_role', 'postgres', 'supabase_admin', 'supabase_auth_admin') then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if new.user_id is not null or new.usuario is not null or new.login_desativado_em is not null
       or new.senha_redefinida_em is not null then
      raise exception 'Login só pode ser alterado pela tela de Acessos.';
    end if;
  elsif new.user_id is distinct from old.user_id
     or new.usuario is distinct from old.usuario
     or new.login_desativado_em is distinct from old.login_desativado_em
     or new.senha_redefinida_em is distinct from old.senha_redefinida_em then
    raise exception 'Login só pode ser alterado pela tela de Acessos.';
  end if;
  return new;
end $$;

revoke execute on function public.proteger_colunas_login() from public, anon, authenticated;

-- Chamada pela Edge Function `logins` antes de trocar a senha no Auth.
create function public.login_registrar_senha(p_autor uuid, p_pessoa uuid) returns void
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

  update public.pessoas set senha_redefinida_em = now() where id = p_pessoa;
end $$;

revoke all on function public.login_registrar_senha(uuid, uuid) from public, anon, authenticated;
grant execute on function public.login_registrar_senha(uuid, uuid) to service_role;
