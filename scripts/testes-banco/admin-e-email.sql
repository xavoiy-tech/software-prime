-- Teste da marca de admin e do e-mail de recuperação (T-182, Parte 1) contra o banco descartável do CI (npm run teste:banco).
-- Tudo roda numa transação que termina em ROLLBACK: nada fica gravado.
--
--   npx supabase db query -f scripts/testes-banco/admin-e-email.sql
--
-- Usa as pessoas de teste `rls:*` (npm run rls:preparar). Dentro da transação, `rls:inativo` vira uma segunda
-- coordenação com acesso ativo e `rls:coordenacao` vira o único admin (os admins de verdade da homologação perdem a
-- marca só aqui dentro; o rollback devolve tudo). Se algo estiver errado, o script para com "FALHOU: ..."; se tudo
-- passar, devolve "tudo certo". Confere: só admin marca e desmarca; ninguém tira a própria marca; não se tira o último
-- admin; perfil de admin não muda; o check recusa admin fora da coordenação; coordenação comum não desativa admin
-- (nem pela Acessos nem pela Equipe), nem reativa um admin, nem redefine a senha de um admin; admin e email_login
-- só pela chave de serviço; e-mail normalizado, inválido e repetido recusados; mudança pelo admin avisa (e-mail mascarado), pela própria pessoa não; as funções novas não são
-- executáveis pelo app (42501).

begin;

create function public._t_uid(p text) returns uuid language sql security definer set search_path = public as $$
  select user_id from public.pessoas where id_legado = 'rls:' || p
$$;
create function public._t_pessoa(p text) returns uuid language sql security definer set search_path = public as $$
  select id from public.pessoas where id_legado = 'rls:' || p
$$;
create function public._t_como(p text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', public._t_uid(p), 'role', 'authenticated')::text, true);
  set local role authenticated;
end $$;
create function public._t_anonimo() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '', true);
  set local role anon;
end $$;
create function public._t_erra(p_sql text, p_esperado text) returns void language plpgsql as $$
declare v text;
begin
  begin
    execute p_sql;
  exception when others then
    v := sqlerrm || ' [' || sqlstate || ']';
  end;
  if v is null then
    raise exception 'FALHOU: esperava erro "%" em: %', p_esperado, p_sql;
  end if;
  if position(p_esperado in v) = 0 then
    raise exception 'FALHOU: erro diferente em: %  |  veio: %  |  esperava: %', p_sql, v, p_esperado;
  end if;
end $$;
create function public._t_igual(p_nome text, p_obtido text, p_esperado text) returns void language plpgsql as $$
begin
  if p_obtido is distinct from p_esperado then
    raise exception 'FALHOU: % | esperava % | veio %', p_nome, p_esperado, p_obtido;
  end if;
end $$;
grant execute on function public._t_uid(text), public._t_pessoa(text), public._t_como(text), public._t_anonimo(),
  public._t_erra(text, text), public._t_igual(text, text, text) to public;

do $teste$
declare
  v_c1    uuid := public._t_pessoa('coordenacao');
  v_c2    uuid := public._t_pessoa('inativo');
  v_com   uuid := public._t_pessoa('comercial');
  v_fin   uuid := public._t_pessoa('financeiro');
  v_exec  uuid := public._t_pessoa('executor');
  v_ext   uuid := (select id from public.pessoas where tipo = 'EXT' limit 1);
  v_nome  text;
  v_antes integer;
  v_aviso public.avisos%rowtype;
  v_p     text;
begin
  if v_c1 is null or v_c2 is null or v_com is null or v_fin is null or v_exec is null then
    raise exception 'FALHOU: pessoas de teste rls:* ausentes (npm run rls:preparar)';
  end if;
  select nome into v_nome from public.pessoas where id = v_c1;
  perform set_config('request.jwt.claims', '', true);

  -- 0. Preparação (como o dono do banco): duas coordenações ativas; só v_c1 é admin ----------------------------------
  update public.pessoas set ativo = true, perfil = 'coordenacao', login_desativado_em = null where id = v_c2;
  update public.pessoas set admin = true where id = v_c1;
  update public.pessoas set admin = false where admin and id <> v_c1;
  update public.pessoas set email_login = null where id in (v_c1, v_c2, v_com, v_exec);

  -- 1. eh_admin --------------------------------------------------------------------------------------------------------
  perform public._t_como('coordenacao');
  perform public._t_igual('eh_admin do admin', public.eh_admin()::text, 'true');
  reset role;
  foreach v_p in array array['inativo', 'comercial', 'executor'] loop
    perform public._t_como(v_p);
    perform public._t_igual('eh_admin de ' || v_p, public.eh_admin()::text, 'false');
    reset role;
  end loop;
  perform set_config('request.jwt.claims', '', true);

  -- 2. Marca de admin --------------------------------------------------------------------------------------------------
  perform public._t_erra(format('select public.login_definir_admin(%L, %L, true)', v_c2, v_c2), 'Só um admin faz isso.');
  perform public._t_erra(format('select public.login_definir_admin(%L, %L, true)', v_com, v_c2), 'Só um admin faz isso.');
  perform public._t_erra(format('select public.login_definir_admin(%L, %L, true)', v_c1, v_com),
    'Só uma pessoa da coordenação com acesso ativo pode ser admin.');
  perform public._t_erra(format('update public.pessoas set admin = true where id = %L', v_com), 'pessoas_admin_so_coordenacao');
  perform public._t_erra(format('select public.login_definir_admin(%L, %L, false)', v_c1, v_c1),
    'Você não pode tirar a sua própria marca de admin.');

  perform public.login_definir_admin(v_c1, v_c2, true);
  perform public._t_igual('admin marcado', (select admin::text from public.pessoas where id = v_c2), 'true');
  perform public.login_definir_admin(v_c2, v_c1, false);
  perform public._t_igual('admin desmarcado por outro admin', (select admin::text from public.pessoas where id = v_c1), 'false');

  -- v_c2 é o único admin agora: não sai, nem pelo suporte, nem pela desativação.
  perform public._t_erra(format('select public.suporte_definir_admin(%L, false)', v_c2),
    'O sistema precisa de pelo menos um admin com acesso ativo.');
  perform public._t_erra(format('update public.pessoas set ativo = false where id = %L', v_c2),
    'O sistema precisa de pelo menos um admin com acesso ativo.');
  -- Perfil de admin não muda.
  perform public._t_erra(format('update public.pessoas set perfil = %L where id = %L', 'comercial', v_c2),
    'Tire a marca de admin antes de mudar o perfil.');

  perform public.suporte_definir_admin(v_c1, true);
  perform public._t_igual('suporte marca admin', (select admin::text from public.pessoas where id = v_c1), 'true');
  perform public._t_erra(format('select public.suporte_definir_admin(%L, true)', v_exec),
    'Só uma pessoa da coordenação com acesso ativo pode ser admin.');

  -- 3. Só um admin desativa o acesso de outro admin --------------------------------------------------------------------
  perform public.login_definir_admin(v_c1, v_c2, false); -- v_c2 volta a ser coordenação comum
  perform public._t_erra(format('select public.login_definir_desativado(%L, %L, true)', v_c2, v_c1),
    'Só um admin desativa o acesso de outro admin.');
  perform public._t_como('inativo'); -- v_c2 pela Equipe
  perform public._t_erra(format('update public.pessoas set ativo = false where id = %L', v_c1),
    'Só um admin desativa o acesso de outro admin.');
  reset role;
  perform set_config('request.jwt.claims', '', true);
  -- Admin desativa outro admin (com outro admin sobrando) e reativa.
  perform public.login_definir_admin(v_c1, v_c2, true);
  perform public.login_definir_desativado(v_c1, v_c2, true);
  perform public._t_igual('admin desativado por admin',
    (select (login_desativado_em is not null)::text from public.pessoas where id = v_c2), 'true');
  perform public.login_definir_desativado(v_c1, v_c2, false);
  -- Coordenação comum continua desativando quem não é admin.
  perform public.login_definir_admin(v_c1, v_c2, false);
  perform public.login_definir_desativado(v_c2, v_exec, true);
  perform public.login_definir_desativado(v_c2, v_exec, false);

  -- 3b. Reativar e redefinir a senha de um admin: só outro admin (revisão do PR #235) -----------------------------------
  -- v_fin vira uma terceira coordenação, sem a marca (só aqui dentro).
  update public.pessoas set perfil = 'coordenacao' where id = v_fin;
  perform public.login_definir_admin(v_c1, v_c2, true);
  perform public.login_definir_desativado(v_c1, v_c2, true); -- v_c2: admin com o acesso desativado
  perform public._t_erra(format('select public.login_definir_desativado(%L, %L, false)', v_fin, v_c2),
    'Só um admin reativa o acesso de outro admin.');
  perform public._t_igual('continua desativado',
    (select (login_desativado_em is not null)::text from public.pessoas where id = v_c2), 'true');
  perform public.login_definir_desativado(v_c1, v_c2, false);
  perform public._t_igual('admin reativado por admin',
    (select (login_desativado_em is null)::text from public.pessoas where id = v_c2), 'true');
  -- Pela Equipe ("Desativar" e "Reativar" da pessoa).
  update public.pessoas set ativo = false where id = v_c2;
  perform public._t_como('financeiro');
  perform public._t_erra(format('update public.pessoas set ativo = true where id = %L', v_c2),
    'Só um admin reativa o acesso de outro admin.');
  reset role;
  perform public._t_como('coordenacao');
  update public.pessoas set ativo = true where id = v_c2;
  reset role;
  perform set_config('request.jwt.claims', '', true);
  perform public._t_igual('admin reativado pela Equipe', (select ativo::text from public.pessoas where id = v_c2), 'true');
  -- Redefinir senha (até a Parte 3).
  perform public._t_erra(format('select public.login_registrar_senha(%L, %L)', v_fin, v_c2),
    'Só um admin redefine a senha de outro admin.');
  perform public.login_registrar_senha(v_c1, v_c2);
  perform public._t_igual('admin redefine a de outro admin',
    (select senha_redefinida_por::text from public.pessoas where id = v_c2), v_c1::text);
  perform public.login_registrar_senha(v_fin, v_exec);
  perform public._t_igual('coordenação comum redefine a de quem não é admin',
    (select senha_redefinida_por::text from public.pessoas where id = v_exec), v_fin::text);
  perform public.login_definir_admin(v_c1, v_c2, false); -- v_c2 volta a ser coordenação comum

  -- 4. E-mail de recuperação -------------------------------------------------------------------------------------------
  perform public._t_erra(format('select public.login_definir_email(%L, %L, %L)', v_c2, v_exec, 'a@exemplo.invalid'),
    'Só um admin faz isso.');
  perform public._t_erra(format('select public.login_definir_email(%L, %L, %L)', v_c1, v_exec, 'sem-arroba'),
    'Confira o e-mail.');
  perform public._t_erra(format('select public.login_definir_email(%L, %L, %L)', v_c1, v_exec, '  '), 'Informe o e-mail.');
  if v_ext is not null then
    perform public._t_erra(format('select public.login_definir_email(%L, %L, %L)', v_c1, v_ext, 'b@exemplo.invalid'),
      'Esta pessoa ainda não tem login.');
  end if;

  v_antes := (select count(*) from public.avisos where tipo::text = 'email_login_alterado');
  perform public.login_definir_email(v_c1, v_exec, '  Teste.RLS.Exec@Exemplo.INVALID ');
  perform public._t_igual('e-mail normalizado', (select email_login from public.pessoas where id = v_exec),
    'teste.rls.exec@exemplo.invalid');
  perform public._t_igual('um aviso para a pessoa',
    (select count(*) - v_antes from public.avisos where tipo::text = 'email_login_alterado')::text, '1');
  select * into v_aviso from public.avisos where pessoa_id = v_exec and tipo::text = 'email_login_alterado'
  order by criado_em desc limit 1;
  perform public._t_igual('aviso sem job, texto e valor',
    (v_aviso.job_id is null and v_aviso.texto is null and v_aviso.valor is null)::text, 'true');
  perform public._t_igual('dados do aviso',
    (select string_agg(k, ',' order by k) from jsonb_object_keys(v_aviso.dados) k), 'autor_nome,em,email_mascarado');
  perform public._t_igual('nome de quem mudou', v_aviso.dados ->> 'autor_nome', v_nome);
  perform public._t_igual('e-mail mascarado', v_aviso.dados ->> 'email_mascarado', 't***@exemplo.invalid');
  perform public._t_igual('e-mail inteiro fora do aviso', (v_aviso.dados::text like '%teste.rls.exec%')::text, 'false');

  -- O mesmo e-mail de novo não grava nem avisa.
  perform public.login_definir_email(v_c1, v_exec, 'teste.rls.exec@exemplo.invalid');
  perform public._t_igual('sem aviso repetido',
    (select count(*) - v_antes from public.avisos where tipo::text = 'email_login_alterado')::text, '1');
  -- Repetido em outra pessoa.
  perform public._t_erra(format('select public.login_definir_email(%L, %L, %L)', v_c1, v_com,
    'TESTE.rls.exec@exemplo.invalid'), 'Este e-mail já é de outra pessoa.');

  -- A própria pessoa: grava sem aviso; com acesso desativado, recusa.
  perform public.login_definir_email(v_com, v_com, 'teste.rls.com@exemplo.invalid');
  perform public._t_igual('própria pessoa grava', (select email_login from public.pessoas where id = v_com),
    'teste.rls.com@exemplo.invalid');
  perform public._t_igual('própria pessoa: sem aviso',
    (select count(*) - v_antes from public.avisos where tipo::text = 'email_login_alterado')::text, '1');
  update public.pessoas set login_desativado_em = now() where id = v_exec;
  perform public._t_erra(format('select public.login_definir_email(%L, %L, %L)', v_exec, v_exec, 'c@exemplo.invalid'),
    'Seu acesso não está ativo.');
  update public.pessoas set login_desativado_em = null where id = v_exec;

  -- 5. Pelo app: ninguém grava as colunas nem chama as funções ---------------------------------------------------------
  perform public._t_como('coordenacao'); -- nem o admin
  perform public._t_erra(format('update public.pessoas set email_login = %L where id = %L', 'd@exemplo.invalid', v_exec),
    'Login só pode ser alterado pela tela de Acessos.');
  perform public._t_erra(format('update public.pessoas set admin = true where id = %L', v_c2),
    'Login só pode ser alterado pela tela de Acessos.');
  reset role;
  foreach v_p in array array['coordenacao', 'comercial', 'financeiro', 'executor'] loop
    perform public._t_como(v_p);
    perform public._t_erra(format('select public.login_admin_valido(%L)', v_c1), '42501');
    perform public._t_erra(format('select public.login_definir_admin(%L, %L, true)', v_c1, v_c2), '42501');
    perform public._t_erra(format('select public.login_definir_email(%L, %L, %L)', v_c1, v_exec, 'e@exemplo.invalid'),
      '42501');
    perform public._t_erra(format('select public.suporte_definir_admin(%L, true)', v_c2), '42501');
    reset role;
  end loop;
  perform public._t_anonimo();
  perform public._t_erra('select public.eh_admin()', '42501');
  perform public._t_erra(format('select public.login_definir_email(%L, %L, %L)', v_c1, v_exec, 'f@exemplo.invalid'),
    '42501');
  reset role;
end
$teste$;

select 'tudo certo' as resultado;

rollback;
