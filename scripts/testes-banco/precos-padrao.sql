-- Teste de comportamento da tabela de preços padrão (T-123, parte 1) contra o banco descartável do CI (npm run teste:banco).
-- Tudo roda numa transação que termina em ROLLBACK: nada fica gravado.
--
--   npx supabase db query -f scripts/testes-banco/precos-padrao.sql
--
-- Usa as pessoas de teste `rls:*` (npm run rls:preparar). Se algo estiver errado, o script para com "FALHOU: ...";
-- se tudo passar, devolve "tudo certo". Confere: a carga da migração (24 linhas de simples e juramentada, 8 de
-- revisão, sem repetição e com a direção derivada do par), os valores da Fernanda, as regras da tabela (direção,
-- tipo, valor, par repetido), quem lê (coordenação, comercial e financeiro), quem altera (só coordenação), que o
-- executor, a pessoa desativada e quem não entrou não leem, e que ninguém apaga.

begin;

create function public._t_uid(p text) returns uuid language sql security definer set search_path = public as $$
  select user_id from public.pessoas where id_legado = 'rls:' || p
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
-- Executa o comando e confirma que deu erro com o texto (ou o código) esperado.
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
-- Quantas linhas o papel atual enxerga.
create function public._t_conta(p_sql text) returns text language plpgsql as $$
declare v bigint;
begin
  execute 'select count(*) from (' || p_sql || ') x' into v;
  return v::text;
end $$;
-- Quantas linhas o comando alterou (com a RLS do papel atual).
create function public._t_afeta(p_sql text) returns text language plpgsql as $$
declare v bigint;
begin
  execute p_sql;
  get diagnostics v = row_count;
  return v::text;
end $$;
grant execute on function public._t_uid(text), public._t_como(text), public._t_anonimo(),
  public._t_erra(text, text), public._t_igual(text, text, text), public._t_conta(text),
  public._t_afeta(text) to public;

do $teste$
declare
  v_alvo uuid;
begin
  if (select count(*) from public.pessoas where id_legado like 'rls:%') < 5 then
    raise exception 'FALHOU: pessoas de teste rls:* ausentes (npm run rls:preparar)';
  end if;

  -- 1. Carga inicial ------------------------------------------------------------------------------------------------
  perform public._t_igual('simples ativas', public._t_conta($$select 1 from public.precos_padrao where servico = 'simples' and ativo$$), '12');
  perform public._t_igual('juramentadas ativas', public._t_conta($$select 1 from public.precos_padrao where servico = 'juramentada' and ativo$$), '12');
  perform public._t_igual('revisões ativas', public._t_conta($$select 1 from public.precos_padrao where servico = 'revisao' and ativo$$), '8');
  perform public._t_igual('sem par repetido',
    public._t_conta($$select 1 from public.precos_padrao group by servico, direcao, idioma_origem, idioma_destino, tipo_cliente having count(*) > 1$$), '0');
  perform public._t_igual('tudo em reais, por lauda',
    public._t_conta($$select 1 from public.precos_padrao where moeda <> 'BRL' or unidade <> 'lauda'$$), '0');
  perform public._t_igual('origem português é versão, destino português é tradução',
    public._t_conta($$select 1 from public.precos_padrao where servico <> 'revisao'
      and direcao is distinct from (case when idioma_origem = 'pt' then 'versao' else 'traducao' end)::public.direcao$$), '0');
  -- Mínimo (4ª rodada): R$ 180,00 só na juramentada de francês (4 linhas: FR>PT e PT>FR, pessoa jurídica e física).
  perform public._t_igual('mínimo 180,00 só na juramentada de francês',
    public._t_conta($$select 1 from public.precos_padrao where valor_minimo is not null$$), '4');
  perform public._t_igual('mínimo da juramentada de francês',
    public._t_conta($$select 1 from public.precos_padrao where servico = 'juramentada' and valor_minimo = 180.00
      and (idioma_origem = 'fr' or idioma_destino = 'fr')$$), '4');
  perform public._t_igual('simples PT>EN pessoa jurídica 20,00',
    (select valor::text from public.precos_padrao where servico = 'simples' and idioma_origem = 'pt' and idioma_destino = 'en' and tipo_cliente = 'pj'), '20.0000');
  perform public._t_igual('simples ES>PT pessoa física 25,00',
    (select valor::text from public.precos_padrao where servico = 'simples' and idioma_origem = 'es' and idioma_destino = 'pt' and tipo_cliente = 'pf'), '25.0000');
  perform public._t_igual('simples francês FR>PT pessoa jurídica 27,00',
    (select valor::text from public.precos_padrao where servico = 'simples' and idioma_origem = 'fr' and idioma_destino = 'pt' and tipo_cliente = 'pj'), '27.0000');
  perform public._t_igual('juramentada EN>PT pessoa jurídica 32,00',
    (select valor::text from public.precos_padrao where servico = 'juramentada' and idioma_origem = 'en' and idioma_destino = 'pt' and tipo_cliente = 'pj'), '32.0000');
  perform public._t_igual('versão juramentada PT>ES pessoa jurídica 34,00',
    (select valor::text from public.precos_padrao where servico = 'juramentada' and idioma_origem = 'pt' and idioma_destino = 'es' and tipo_cliente = 'pj'), '34.0000');
  perform public._t_igual('versão juramentada PT>ES pessoa física 40,00',
    (select valor::text from public.precos_padrao where servico = 'juramentada' and idioma_origem = 'pt' and idioma_destino = 'es' and tipo_cliente = 'pf'), '40.0000');
  perform public._t_igual('juramentada francês PT>FR pessoa física 50,00',
    (select valor::text from public.precos_padrao where servico = 'juramentada' and idioma_origem = 'pt' and idioma_destino = 'fr' and tipo_cliente = 'pf'), '50.0000');
  perform public._t_igual('revisão inglês pessoa física 12,50',
    (select valor::text from public.precos_padrao where servico = 'revisao' and idioma_origem = 'en' and tipo_cliente = 'pf'), '12.5000');
  perform public._t_igual('revisão francês pessoa jurídica 13,50',
    (select valor::text from public.precos_padrao where servico = 'revisao' and idioma_origem = 'fr' and tipo_cliente = 'pj'), '13.5000');
  perform public._t_igual('italiano e alemão não têm linha',
    public._t_conta($$select 1 from public.precos_padrao where idioma_origem in ('it', 'de') or idioma_destino in ('it', 'de')$$), '0');

  -- 2. Leitura ---------------------------------------------------------------------------------------------------------
  perform public._t_como('coordenacao');
  perform public._t_igual('coordenação lê', (public._t_conta('select 1 from public.precos_padrao') >= '32')::text, 'true');
  reset role;
  perform public._t_como('comercial');
  perform public._t_igual('comercial lê', (public._t_conta('select 1 from public.precos_padrao') >= '32')::text, 'true');
  reset role;
  perform public._t_como('financeiro');
  perform public._t_igual('financeiro lê', (public._t_conta('select 1 from public.precos_padrao') >= '32')::text, 'true');
  reset role;
  perform public._t_como('executor');
  perform public._t_igual('executor não lê', public._t_conta('select 1 from public.precos_padrao'), '0');
  reset role;
  perform public._t_como('inativo');
  perform public._t_igual('pessoa desativada não lê', public._t_conta('select 1 from public.precos_padrao'), '0');
  reset role;
  perform public._t_anonimo();
  perform public._t_erra('select 1 from public.precos_padrao', 'permission denied');
  reset role;

  -- 3. Só a coordenação altera -----------------------------------------------------------------------------------------
  select id into v_alvo from public.precos_padrao
    where servico = 'simples' and idioma_origem = 'pt' and idioma_destino = 'en' and tipo_cliente = 'pj';
  perform public._t_como('coordenacao');
  perform public._t_igual('coordenação altera o valor',
    public._t_afeta(format('update public.precos_padrao set valor = 21.5 where id = %L', v_alvo)), '1');
  perform public._t_igual('coordenação desativa e reativa',
    public._t_afeta(format('update public.precos_padrao set ativo = false where id = %L', v_alvo)), '1');
  perform public._t_afeta(format('update public.precos_padrao set ativo = true where id = %L', v_alvo));
  reset role;
  perform public._t_igual('valor novo gravado', (select valor::text from public.precos_padrao where id = v_alvo), '21.5000');

  perform public._t_como('comercial');
  perform public._t_igual('comercial não altera', public._t_afeta(format('update public.precos_padrao set valor = 1 where id = %L', v_alvo)), '0');
  perform public._t_erra(
    $$insert into public.precos_padrao (servico, direcao, idioma_origem, idioma_destino, tipo_cliente, valor)
      values ('simples', 'traducao', 'de', 'pt', 'pj', 20)$$, 'row-level security');
  reset role;
  perform public._t_como('financeiro');
  perform public._t_igual('financeiro não altera', public._t_afeta(format('update public.precos_padrao set valor = 1 where id = %L', v_alvo)), '0');
  perform public._t_erra(
    $$insert into public.precos_padrao (servico, direcao, idioma_origem, idioma_destino, tipo_cliente, valor)
      values ('simples', 'traducao', 'de', 'pt', 'pj', 20)$$, 'row-level security');
  reset role;
  perform public._t_como('executor');
  perform public._t_igual('executor não altera', public._t_afeta(format('update public.precos_padrao set valor = 1 where id = %L', v_alvo)), '0');
  perform public._t_erra(
    $$insert into public.precos_padrao (servico, direcao, idioma_origem, idioma_destino, tipo_cliente, valor)
      values ('simples', 'traducao', 'de', 'pt', 'pj', 20)$$, 'row-level security');
  reset role;
  perform public._t_anonimo();
  perform public._t_erra(format('update public.precos_padrao set valor = 1 where id = %L', v_alvo), 'permission denied');
  reset role;
  perform public._t_igual('valor segue o da coordenação', (select valor::text from public.precos_padrao where id = v_alvo), '21.5000');

  -- 4. Regras da tabela (a coordenação tenta e o banco recusa) ---------------------------------------------------------
  perform public._t_como('coordenacao');
  perform public._t_erra(
    $$insert into public.precos_padrao (servico, direcao, idioma_origem, idioma_destino, tipo_cliente, valor)
      values ('simples', 'traducao', 'en', 'pt', 'pj', 20)$$, 'precos_padrao_chave');
  perform public._t_erra(
    $$insert into public.precos_padrao (servico, direcao, idioma_origem, idioma_destino, tipo_cliente, valor)
      values ('simples', 'traducao', 'de', 'pt', 'pj', -1)$$, 'precos_padrao_valor');
  perform public._t_erra(
    $$insert into public.precos_padrao (servico, direcao, idioma_origem, idioma_destino, tipo_cliente, valor)
      values ('simples', 'traducao', 'de', 'pt', 'agencia', 20)$$, 'precos_padrao_tipo');
  perform public._t_erra(
    $$insert into public.precos_padrao (servico, direcao, idioma_origem, idioma_destino, tipo_cliente, valor)
      values ('simples', null, 'de', 'pt', 'pj', 20)$$, 'precos_padrao_coerencia');
  perform public._t_erra(
    $$insert into public.precos_padrao (servico, direcao, idioma_origem, idioma_destino, tipo_cliente, valor)
      values ('revisao', 'traducao', 'de', null, 'pj', 20)$$, 'precos_padrao_coerencia');
  perform public._t_erra(
    $$insert into public.precos_padrao (servico, direcao, idioma_origem, idioma_destino, tipo_cliente, valor)
      values ('simples', 'traducao', 'pt', 'pt', 'pj', 20)$$, 'precos_padrao_coerencia');
  perform public._t_erra(
    $$insert into public.precos_padrao (servico, direcao, idioma_origem, idioma_destino, tipo_cliente, valor, unidade)
      values ('simples', 'traducao', 'de', 'pt', 'pj', 20, 'pagina')$$, 'precos_padrao_unidade');
  perform public._t_erra(
    $$insert into public.precos_padrao (servico, direcao, idioma_origem, idioma_destino, tipo_cliente, valor)
      values ('simples', 'traducao', 'xx', 'pt', 'pj', 20)$$, 'foreign key');
  -- Par novo válido (alemão): a coordenação acrescenta; zero é preço válido.
  perform public._t_igual('coordenação acrescenta par',
    public._t_afeta($$insert into public.precos_padrao (servico, direcao, idioma_origem, idioma_destino, tipo_cliente, valor)
      values ('simples', 'traducao', 'de', 'pt', 'pj', 0)$$), '1');
  reset role;

  -- 5. Ninguém apaga --------------------------------------------------------------------------------------------------
  perform public._t_como('coordenacao');
  perform public._t_erra('delete from public.precos_padrao', 'permission denied');
  perform public._t_erra('truncate public.precos_padrao', 'permission denied');
  reset role;

  -- 6. Privilégios ----------------------------------------------------------------------------------------------------
  perform public._t_igual('anon sem nenhum acesso à tabela',
    (has_table_privilege('anon', 'public.precos_padrao', 'select') or has_table_privilege('anon', 'public.precos_padrao', 'insert')
     or has_table_privilege('anon', 'public.precos_padrao', 'update'))::text, 'false');
  perform public._t_igual('authenticated lê, grava e altera, nunca apaga',
    (has_table_privilege('authenticated', 'public.precos_padrao', 'select')
     and has_table_privilege('authenticated', 'public.precos_padrao', 'insert')
     and has_table_privilege('authenticated', 'public.precos_padrao', 'update')
     and not has_table_privilege('authenticated', 'public.precos_padrao', 'delete'))::text, 'true');
  perform public._t_igual('chave de serviço nunca apaga',
    (has_table_privilege('service_role', 'public.precos_padrao', 'select')
     and not has_table_privilege('service_role', 'public.precos_padrao', 'delete'))::text, 'true');
end
$teste$;

select 'tudo certo' as resultado;

rollback;
