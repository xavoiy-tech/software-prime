-- T-152 (Partes C1/C2 e C4) — Troca de senha deixa rastro e avisa a pessoa.
-- Regras: gestao/tarefas/T-152.md (R6, Plano > Parte C1/C2, C4 e "Decisões do desenvolvedor (17/12/2026)"),
-- docs/14 §4.1, AGENTS.md regras 5 a 7. A senha nunca passa pelo banco: só a data e quem trocou.
--
-- O que muda:
--   1. pessoas.senha_redefinida_por: quem fez a última troca (a coordenação, pela tela Acessos, ou a própria pessoa,
--      pelo "Trocar minha senha"). Protegida como as outras colunas de login (só a chave de serviço grava).
--   2. login_registrar_senha (mesma assinatura): grava também quem trocou.
--   3. login_avisar_senha_redefinida: aviso "senha_redefinida" à pessoa cuja senha a coordenação trocou. Chamada pela
--      Edge Function `logins` DEPOIS da troca no Auth (troca que falha não avisa). Quem troca a própria senha não é
--      avisado.
--   4. login_registrar_propria_senha: a própria pessoa trocou a senha (C4). Chamada pela Edge Function antes da
--      troca no Auth, como login_registrar_senha.
-- Quem executa as três funções: só a chave de serviço (Edge Function `logins`). Nenhuma tabela nova; políticas e
-- grants de `pessoas` não mudam (a coluna nova é lida por quem já lê a linha).

-- 1. Coluna -----------------------------------------------------------------------------------------------------------

alter table public.pessoas
  add column senha_redefinida_por uuid references public.pessoas (id) on delete restrict;

comment on column public.pessoas.senha_redefinida_em is
  'Última troca de senha: pela coordenação (tela Acessos) ou pela própria pessoa ("Trocar minha senha"). Só a data; '
  'a senha nunca é guardada.';
comment on column public.pessoas.senha_redefinida_por is
  'Quem fez a última troca de senha (a coordenação ou a própria pessoa). Nulo = nunca trocada pelo sistema.';

-- 2. A coluna nova também só muda pela chave de serviço: pelo app ninguém forja o autor ---------------------------------

create or replace function public.proteger_colunas_login() returns trigger
language plpgsql set search_path = public as $$
begin
  if current_user in ('service_role', 'postgres', 'supabase_admin', 'supabase_auth_admin') then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if new.user_id is not null or new.usuario is not null or new.login_desativado_em is not null
       or new.senha_redefinida_em is not null or new.senha_redefinida_por is not null then
      raise exception 'Login só pode ser alterado pela tela de Acessos.';
    end if;
  elsif new.user_id is distinct from old.user_id
     or new.usuario is distinct from old.usuario
     or new.login_desativado_em is distinct from old.login_desativado_em
     or new.senha_redefinida_em is distinct from old.senha_redefinida_em
     or new.senha_redefinida_por is distinct from old.senha_redefinida_por then
    raise exception 'Login só pode ser alterado pela tela de Acessos.';
  end if;
  return new;
end $$;

revoke execute on function public.proteger_colunas_login() from public, anon, authenticated;

-- 3. Troca pela coordenação: registra a data e quem trocou (antes da troca no Auth) ------------------------------------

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

  update public.pessoas set senha_redefinida_em = now(), senha_redefinida_por = p_autor where id = p_pessoa;
end $$;

comment on function public.login_registrar_senha(uuid, uuid) is
  'T-19/T-152: a coordenação vai trocar a senha da pessoa (tela Acessos). Grava a data e quem trocou; nunca a senha. '
  'Só a chave de serviço (Edge Function logins), antes da troca no Auth.';

revoke all on function public.login_registrar_senha(uuid, uuid) from public, anon, authenticated;
grant execute on function public.login_registrar_senha(uuid, uuid) to service_role;

-- 4. Aviso à pessoa cuja senha a coordenação trocou (depois da troca no Auth) ------------------------------------------
-- Devolve quantos avisos criou: 0 quando a coordenação trocou a própria senha ou quando a pessoa não recebe avisos
-- (inativa ou com o acesso desativado, filtro de `avisar`). `dados` leva só o nome de quem trocou e o instante.

create function public.login_avisar_senha_redefinida(p_autor uuid, p_pessoa uuid) returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_nome text;
begin
  if p_autor is null or p_pessoa is null then
    raise exception 'Dados incompletos.';
  end if;
  if not public.login_autor_valido(p_autor) then
    raise exception 'Só a coordenação gerencia os acessos.';
  end if;
  if p_autor = p_pessoa then
    return 0;
  end if;
  if not exists (select 1 from public.pessoas where id = p_pessoa and tipo = 'INT' and user_id is not null) then
    raise exception 'Esta pessoa ainda não tem login.';
  end if;

  select nome into v_nome from public.pessoas where id = p_autor;
  return public.avisar(
    'senha_redefinida',
    p_pessoas := array[p_pessoa],
    p_dados   := jsonb_build_object('autor_nome', v_nome, 'em', now())
  );
end $$;

comment on function public.login_avisar_senha_redefinida(uuid, uuid) is
  'T-152 C1: avisa a pessoa que a coordenação trocou a senha dela (nome de quem trocou e quando; nunca a senha). '
  'Sem aviso quando quem trocou é a própria pessoa. Só a chave de serviço (Edge Function logins), depois da troca no Auth.';

revoke all on function public.login_avisar_senha_redefinida(uuid, uuid) from public, anon, authenticated;
grant execute on function public.login_avisar_senha_redefinida(uuid, uuid) to service_role;

-- 5. A própria pessoa troca a senha (C4): registra a data e o autor (ela mesma), antes da troca no Auth -----------------
-- Só quem pode entrar: interna, ativa, com login, perfil e acesso não desativado (as mesmas condições de
-- pessoa_atual_id e perfil_atual). A Edge Function já conferiu a senha atual no Auth.

create function public.login_registrar_propria_senha(p_pessoa uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  v public.pessoas%rowtype;
begin
  if p_pessoa is null then
    raise exception 'Dados incompletos.';
  end if;

  select * into v from public.pessoas where id = p_pessoa for update;
  if not found then
    raise exception 'Pessoa não encontrada.';
  end if;
  if v.tipo <> 'INT' or v.user_id is null or not v.ativo or v.perfil is null or v.login_desativado_em is not null then
    raise exception 'Seu acesso não está ativo.';
  end if;

  perform set_config('prime.autor', p_pessoa::text, true);
  update public.pessoas set senha_redefinida_em = now(), senha_redefinida_por = p_pessoa where id = p_pessoa;
end $$;

comment on function public.login_registrar_propria_senha(uuid) is
  'T-152 C4: a pessoa vai trocar a própria senha. Grava a data e ela mesma como autora; nunca a senha. '
  'Só a chave de serviço (Edge Function logins), depois de conferir a senha atual e antes da troca no Auth.';

revoke all on function public.login_registrar_propria_senha(uuid) from public, anon, authenticated;
grant execute on function public.login_registrar_propria_senha(uuid) to service_role;
