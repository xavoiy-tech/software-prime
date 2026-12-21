-- Teste do cliente sem tipo, do endereço e da condição "15 dias" (T-126, parte 1) contra o banco descartável do CI
-- (npm run teste:banco). Tudo roda numa transação que termina em ROLLBACK: nada fica gravado (nem os números gastos).
--
--   npx supabase db query -f scripts/testes-banco/cliente-sem-tipo.sql
--
-- Usa as pessoas de teste `rls:*` (npm run rls:preparar). Se algo estiver errado, o script para com "FALHOU: ...";
-- se tudo passar, devolve "tudo certo". Confere:
--   1. clientes.tipo aceita nulo e o padrão continua 'pf' para quem insere sem dizer o tipo;
--   2. salvar_cliente: tipo vazio grava nulo e continua nulo ao salvar de novo; escolher o tipo grava; endereço e
--      documento só mudam quando a chave vem (ausente = não mexe), na mesma linha;
--   3. o endereço é lido e gravado por coordenação, comercial e financeiro; o executor e o visitante não leem;
--   4. reservar_numero_orcamento guarda o solicitante do cliente sem tipo (como empresa);
--   5. salvar_orcamento_e_parcelas aceita parcelas para o cliente sem tipo e continua recusando a pessoa física;
--   6. a condição "15 dias após a entrega do serviço" existe, logo depois de "14 dias";
--   7. o cliente novo digitado no orçamento continua exigindo o tipo.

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
-- Tipo, documento e endereço gravados (lidos sem RLS), "tipo|documento|endereco" ("-" = nulo).
create function public._t_cliente(p_cli uuid) returns text
language sql security definer set search_path = public as $$
  select coalesce(c.tipo::text, '-') || '|' || coalesce(f.documento, '-') || '|' || coalesce(f.endereco, '-')
  from public.clientes c left join public.cliente_dados_fiscais f on f.cliente_id = c.id
  where c.id = p_cli
$$;
create function public._t_ver(p_cli uuid) returns timestamptz
language sql security definer set search_path = public as $$ select atualizado_em from public.clientes where id = p_cli $$;
-- Uma opção com um serviço PT→EN.
create function public._t_opcao(p_op uuid, p_item uuid, p_dest uuid) returns jsonb
language sql immutable as $$
  select jsonb_build_array(jsonb_build_object('id', p_op, 'numero', 1, 'itens', jsonb_build_array(jsonb_build_object(
    'id', p_item, 'ordem', 0, 'servico', 'simples', 'idioma_origem', 'pt', 'palavras', 1000,
    'destinos', jsonb_build_array(jsonb_build_object('id', p_dest, 'ordem', 0, 'idioma_destino', 'en',
      'preco_unitario', '0.1000'))))))
$$;
create function public._t_orc(p_cli uuid, p_consultor uuid, p_cond text, p_opcoes jsonb) returns jsonb
language sql immutable as $$
  select jsonb_build_object('cliente_id', p_cli, 'consultor_id', p_consultor, 'moeda', 'BRL', 'condicao_pagamento', p_cond,
    'prazo_tipo', 'ideal', 'com_opcoes', false, 'opcoes', p_opcoes)
$$;
create function public._t_combinadas(p_orc uuid) returns text
language sql security definer set search_path = public as $$
  select coalesce(string_agg(p.numero || ':' || coalesce(p.valor::text, '-'), '|' order by p.numero), 'nenhuma')
  from public.orcamento_parcelas p where p.orcamento_id = p_orc
$$;
grant execute on function public._t_uid(text), public._t_como(text), public._t_anonimo(), public._t_erra(text, text),
  public._t_igual(text, text, text), public._t_conta(text), public._t_cliente(uuid), public._t_ver(uuid),
  public._t_opcao(uuid, uuid, uuid), public._t_orc(uuid, uuid, text, jsonb), public._t_combinadas(uuid) to public;

do $teste$
declare
  v_com  uuid;
  v_sem  uuid := gen_random_uuid();   -- cliente sem tipo (como os da planilha)
  v_pf   uuid := gen_random_uuid();   -- pessoa física
  v_cli  uuid;
  v_p    text;
  v_r    jsonb;
  v_orc  uuid;
  v_d14  smallint;
  v_d15  public.condicoes_pagamento;
  v_parc jsonb := '[{"valor": "100.00"}, {"valor": null}]';
begin
  select id into v_com from public.pessoas where id_legado = 'rls:comercial';
  if v_com is null or public._t_uid('executor') is null or public._t_uid('financeiro') is null then
    raise exception 'FALHOU: pessoas de teste rls:* ausentes (npm run rls:preparar)';
  end if;

  -- 1. Coluna ----------------------------------------------------------------------------------------------------------
  perform public._t_igual('clientes.tipo aceita nulo',
    (select is_nullable from information_schema.columns
      where table_schema = 'public' and table_name = 'clientes' and column_name = 'tipo'), 'YES');
  insert into public.clientes (id, nome) values (v_pf, 'T126 Pessoa');
  perform public._t_igual('sem dizer o tipo, nasce pf (padrão da coluna)', public._t_cliente(v_pf), 'pf|-|-');
  insert into public.clientes (id, nome, tipo) values (v_sem, 'T126 Sem tipo', null);
  perform public._t_igual('carga grava nulo explicitamente', public._t_cliente(v_sem), '-|-|-');

  -- 2. salvar_cliente: tipo vazio continua vazio; endereço e documento --------------------------------------------------
  perform public._t_como('comercial');
  v_cli := public.salvar_cliente(jsonb_build_object('id', v_sem, 'nome', 'T126 Sem tipo', 'tipo', '',
    'endereco', '  Rua Inventada, 100  '), public._t_ver(v_sem));
  reset role;
  perform public._t_igual('salvar sem escolher o tipo mantém nulo e grava o endereço aparado',
    public._t_cliente(v_sem), '-|-|Rua Inventada, 100');

  perform public._t_como('financeiro');
  perform public.salvar_cliente(jsonb_build_object('id', v_sem, 'nome', 'T126 Sem tipo', 'tipo', null,
    'documento', '00.000.000/0001-00'), public._t_ver(v_sem));
  reset role;
  perform public._t_igual('documento sem a chave endereco não apaga o endereço',
    public._t_cliente(v_sem), '-|00.000.000/0001-00|Rua Inventada, 100');

  perform public._t_como('coordenacao');
  perform public.salvar_cliente(jsonb_build_object('id', v_sem, 'nome', 'T126 Sem tipo', 'endereco', 'Rua Nova, 1'),
    public._t_ver(v_sem));
  reset role;
  perform public._t_igual('endereco sem a chave documento não apaga o documento',
    public._t_cliente(v_sem), '-|00.000.000/0001-00|Rua Nova, 1');

  perform public._t_como('coordenacao');
  perform public.salvar_cliente(jsonb_build_object('id', v_sem, 'nome', 'T126 Sem tipo', 'documento', '',
    'endereco', '   '), public._t_ver(v_sem));
  reset role;
  perform public._t_igual('vazio apaga os dois', public._t_cliente(v_sem), '-|-|-');

  -- Escolher o tipo grava; tipo inválido é recusado.
  perform public._t_como('comercial');
  v_cli := public.salvar_cliente(jsonb_build_object('nome', 'T126 Outro', 'tipo', 'pj', 'endereco', 'Av. Teste, 2'));
  perform public._t_erra(format('select public.salvar_cliente(%L::jsonb)',
    jsonb_build_object('nome', 'T126 Inválido', 'tipo', 'xx')), 'Dados inválidos');
  reset role;
  perform public._t_igual('cliente novo com tipo escolhido', public._t_cliente(v_cli), 'pj|-|Av. Teste, 2');

  -- 3. Quem lê o endereço --------------------------------------------------------------------------------------------
  update public.cliente_dados_fiscais set endereco = 'Rua Lida, 3' where cliente_id = v_cli;
  foreach v_p in array array['coordenacao', 'comercial', 'financeiro'] loop
    perform public._t_como(v_p);
    perform public._t_igual(v_p || ' lê o endereço', public._t_conta(format(
      $$select 1 from public.cliente_dados_fiscais where cliente_id = %L and endereco = 'Rua Lida, 3'$$, v_cli)), '1');
    reset role;
  end loop;
  perform public._t_como('executor');
  perform public._t_igual('executor não lê o endereço',
    public._t_conta('select endereco from public.cliente_dados_fiscais'), '0');
  perform public._t_erra(format('select public.salvar_cliente(%L::jsonb)',
    jsonb_build_object('id', v_cli, 'nome', 'T126 Outro', 'endereco', 'x')), '42501');
  reset role;
  perform public._t_anonimo();
  perform public._t_erra('select endereco from public.cliente_dados_fiscais', 'permission denied');
  reset role;
  perform public._t_igual('o histórico do endereço não guarda o valor', (select count(*)::text from public.auditoria
    where tabela = 'cliente_dados_fiscais' and (antes::text like '%Rua %' or depois::text like '%Rua %')), '0');

  -- 4. Reserva de número: cliente sem tipo guarda o solicitante --------------------------------------------------------
  perform public._t_como('comercial');
  v_r := public.reservar_numero_orcamento(jsonb_build_object('cliente_id', v_sem, 'solicitante_nome', 'Contato Inventado',
    'consultor_id', v_com));
  reset role;
  perform public._t_igual('reserva guarda o solicitante do cliente sem tipo',
    (select solicitante_nome from public.orcamentos where id = (v_r ->> 'id')::uuid), 'Contato Inventado');
  perform public._t_como('comercial');
  v_r := public.reservar_numero_orcamento(jsonb_build_object('cliente_id', v_pf, 'solicitante_nome', 'Contato Inventado',
    'consultor_id', v_com));
  reset role;
  perform public._t_igual('pessoa física continua sem solicitante',
    (select coalesce(solicitante_nome, '-') from public.orcamentos where id = (v_r ->> 'id')::uuid), '-');

  -- 5. Parcelas combinadas: cliente sem tipo pode; pessoa física não ------------------------------------------------------
  perform public._t_como('comercial');
  v_r := public.salvar_orcamento_e_parcelas(public._t_orc(v_sem, v_com, 'd3060',
    public._t_opcao(gen_random_uuid(), gen_random_uuid(), gen_random_uuid())) || jsonb_build_object('parcelas', v_parc));
  reset role;
  v_orc := (v_r ->> 'id')::uuid;
  perform public._t_igual('cliente sem tipo tem parcelas', public._t_combinadas(v_orc), '1:100.00|2:-');
  perform public._t_como('comercial');
  perform public._t_erra(format('select public.salvar_orcamento_e_parcelas(%L::jsonb)',
    public._t_orc(v_pf, v_com, 'd3060', public._t_opcao(gen_random_uuid(), gen_random_uuid(), gen_random_uuid()))
      || jsonb_build_object('parcelas', v_parc)), 'Parcelas só valem para nota por job');
  reset role;

  -- 6. Condição "15 dias" ----------------------------------------------------------------------------------------------
  select ordem into v_d14 from public.condicoes_pagamento where codigo = 'd14';
  select * into v_d15 from public.condicoes_pagamento where codigo = 'd15';
  perform public._t_igual('condição d15', concat_ws('|', v_d15.nome, v_d15.modo, v_d15.dias, v_d15.fora_o_mes,
    v_d15.ativo, coalesce(v_d15.parcelas_dias::text, '-')), '15 dias após a entrega do serviço|nota|15|false|true|-');
  perform public._t_igual('d15 logo depois de d14', (v_d15.ordem - v_d14)::text, '1');
  perform public._t_igual('ordem sem repetição', (select (count(*) = count(distinct ordem))::text
    from public.condicoes_pagamento), 'true');
  perform public._t_como('comercial');
  v_cli := public.salvar_cliente(jsonb_build_object('nome', 'T126 Quinze', 'tipo', 'pj', 'condicao_pagamento', 'd15',
    'condicao_dias', 15));
  reset role;
  perform public._t_igual('cliente grava a condição d15',
    (select condicao_pagamento || ':' || condicao_dias from public.clientes where id = v_cli), 'd15:15');

  -- 7. Cliente novo digitado no orçamento continua exigindo o tipo ---------------------------------------------------
  perform public._t_como('comercial');
  perform public._t_erra($$select public.criar_cliente_pendente('T126 Digitado Novo', null, null)$$,
    'informe se é pessoa física ou jurídica');
  reset role;
end
$teste$;

select 'tudo certo' as resultado;

rollback;
