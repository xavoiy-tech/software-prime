-- Teste de comportamento do banco das parcelas combinadas no orçamento (T-83, parte B5-2) contra o banco descartável do CI (npm run teste:banco).
-- Tudo roda numa transação que termina em ROLLBACK: nada fica gravado (nem os números gastos).
--
--   npx supabase db query -f scripts/testes-banco/orcamento-parcelas.sql
--
-- Usa as pessoas de teste `rls:*` (npm run rls:preparar). Grava orçamentos pelo envelope salvar_orcamento_e_parcelas
-- (como a tela fará), aprova por aprovar_orcamento e confere: privilégios, a gravação das parcelas junto do orçamento
-- (tudo ou nada), cada recusa do envelope, quem grava e quem lê, a cópia congelada com 'parcelas', o gatilho que grava
-- job_parcelas na aprovação (a última absorve a diferença, com os mesmos casos do domínio, parcelasDoOrcamento.test.ts),
-- as recusas da aprovação sem gastar número, opções, condição trocada no cadastro, desfazer e aprovar de novo, o
-- trabalho sem cobrança e a auditoria. Se algo estiver errado, o script para com "FALHOU: ..."; se tudo passar, devolve
-- "tudo certo".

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
-- Uma opção com um serviço PT→EN (ids fixos, para gravar de novo o mesmo orçamento sem remover nada).
create function public._t_opcao(p_op uuid, p_numero integer, p_item uuid, p_dest uuid) returns jsonb
language sql immutable as $$
  select jsonb_build_object('id', p_op, 'numero', p_numero, 'itens', jsonb_build_array(jsonb_build_object(
    'id', p_item, 'ordem', p_numero - 1, 'servico', 'simples', 'idioma_origem', 'pt', 'palavras', 1000,
    'destinos', jsonb_build_array(jsonb_build_object('id', p_dest, 'ordem', 0, 'idioma_destino', 'en',
      'preco_unitario', '0.1000')))))
$$;
-- O envio de salvar_orcamento (sem a chave 'parcelas'); p_id nulo = orçamento novo.
create function public._t_orc(p_id uuid, p_cli uuid, p_consultor uuid, p_cond text, p_opcoes jsonb) returns jsonb
language sql immutable as $$
  select jsonb_strip_nulls(jsonb_build_object('id', p_id)) || jsonb_build_object(
    'cliente_id', p_cli, 'consultor_id', p_consultor, 'moeda', 'BRL', 'condicao_pagamento', p_cond,
    'prazo_tipo', 'ideal', 'com_opcoes', jsonb_array_length(p_opcoes) > 1, 'opcoes', p_opcoes)
$$;
-- Chamada do envelope em texto, para _t_erra.
create function public._t_salva_txt(p_dados jsonb, p_versao timestamptz default null) returns text
language sql immutable as $$
  select format('select public.salvar_orcamento_e_parcelas(%L::jsonb, %L::timestamptz)', p_dados, p_versao)
$$;
-- Versão atual do orçamento (o que a tela leu).
create function public._t_ver(p_orc uuid) returns timestamptz
language sql security definer set search_path = public as $$ select atualizado_em from public.orcamentos where id = p_orc $$;
-- Parcelas combinadas do orçamento, como texto "numero:valor|..." ("-" = valor nulo; "nenhuma" = sem linha).
create function public._t_combinadas(p_orc uuid) returns text
language sql security definer set search_path = public as $$
  select coalesce(string_agg(p.numero || ':' || coalesce(p.valor::text, '-'), '|' order by p.numero), 'nenhuma')
  from public.orcamento_parcelas p where p.orcamento_id = p_orc
$$;
-- Parcelas gravadas no job (vigentes), "numero:dias:valor|..." ("nenhuma" = sem linha).
create function public._t_do_job(p_job uuid) returns text
language sql security definer set search_path = public as $$
  select coalesce(string_agg(p.numero || ':' || p.dias || ':' || p.valor, '|' order by p.numero), 'nenhuma')
  from public.job_parcelas p where p.job_id = p_job and p.substituida_em is null
$$;
create function public._t_efetivas(p_job uuid) returns text
language sql security definer set search_path = public as $$
  select coalesce(string_agg(e.numero || ':' || e.dias || ':' || e.valor, '|' order by e.numero), '-')
  from public.job_parcelas_efetivas(p_job) e
$$;
-- Etapas TRD, REV e FIN de cada serviço da opção (um destino por serviço).
create function public._t_etapas(p_op uuid) returns jsonb language sql as $$
  select coalesce(jsonb_agg(jsonb_build_object('item_id', x.item_id, 'destino_id', x.destino_id, 'cadeia', 1,
           'ordem', (x.rn - 1) * 3 + k.n, 'etapa_cod', k.cod, 'executor_id', null, 'prazo', null)
           order by x.rn, k.n), '[]'::jsonb)
  from (
    select i.id as item_id, d.id as destino_id, row_number() over (order by i.ordem, i.id) as rn
    from public.orcamento_itens i join public.orcamento_item_destinos d on d.item_id = i.id
    where i.opcao_id = p_op
  ) x
  cross join (values (1, 'TRD'), (2, 'REV'), (3, 'FIN')) as k(n, cod)
$$;
create function public._t_aprova(p_orc uuid, p_op uuid, p_valor text) returns text language sql as $$
  select format('select public.aprovar_orcamento(%L::uuid, %L::uuid, %L::jsonb, %L::jsonb, %s)',
    p_orc, p_op, public._t_etapas(p_op), '{"prazo": "2026-12-28", "prazo_hora": null, "prazo_cliente": "2026-12-29"}', p_valor)
$$;
-- Números: contador de job e números livres ainda não usados.
create function public._t_numeros() returns text language sql security definer set search_path = public as $$
  select (select ultimo from public.contadores where tipo = 'job')::text || '|'
    || (select count(*) from public.numeros_livres where tipo = 'job' and usado_em is null)::text
$$;
grant execute on function public._t_uid(text), public._t_como(text), public._t_erra(text, text),
  public._t_igual(text, text, text), public._t_opcao(uuid, integer, uuid, uuid),
  public._t_orc(uuid, uuid, uuid, text, jsonb), public._t_salva_txt(jsonb, timestamptz), public._t_ver(uuid),
  public._t_combinadas(uuid), public._t_do_job(uuid), public._t_efetivas(uuid), public._t_etapas(uuid),
  public._t_aprova(uuid, uuid, text), public._t_numeros() to public;

do $teste$
declare
  v_coord uuid;  v_com uuid;  v_fin uuid;  v_exec uuid;
  v_cli uuid := gen_random_uuid();     -- empresa
  v_pf uuid := gen_random_uuid();      -- pessoa física
  v_op1 uuid := gen_random_uuid();  v_it1 uuid := gen_random_uuid();  v_de1 uuid := gen_random_uuid();
  v_op2 uuid := gen_random_uuid();  v_it2 uuid := gen_random_uuid();  v_de2 uuid := gen_random_uuid();
  v_opcoes jsonb;
  v_tres jsonb := '[{"numero": 1, "valor": "1000.00"}, {"numero": 2, "valor": "1200.00"}, {"numero": 3, "valor": null}]';
  v_r jsonb;
  v_a uuid;  v_b uuid;  v_s uuid;  v_o uuid;  v_x uuid;
  v_job uuid;  v_job2 uuid;
  v_n integer;
  v_f text;
  v_par text[];
  v_txt text;
  v_num text;
  v_aud integer;
begin
  select id into v_coord from public.pessoas where id_legado = 'rls:coordenacao';
  select id into v_com from public.pessoas where id_legado = 'rls:comercial';
  select id into v_fin from public.pessoas where id_legado = 'rls:financeiro';
  select id into v_exec from public.pessoas where id_legado = 'rls:executor';
  if v_coord is null or v_com is null or v_fin is null or v_exec is null then
    raise exception 'FALHOU: pessoas de teste rls:* ausentes (npm run rls:preparar)';
  end if;
  insert into public.clientes (id, nome, tipo) values (v_cli, 'T83B5 Empresa', 'pj'), (v_pf, 'T83B5 Pessoa', 'pf');
  v_opcoes := jsonb_build_array(public._t_opcao(v_op1, 1, v_it1, v_de1));

  -- 0. Privilégios --------------------------------------------------------------------------------------------------------
  v_f := 'public.salvar_orcamento_e_parcelas(jsonb, timestamptz)';
  perform public._t_igual('authenticated executa o envelope', has_function_privilege('authenticated', v_f, 'execute')::text, 'true');
  perform public._t_igual('anon não executa o envelope', has_function_privilege('anon', v_f, 'execute')::text, 'false');
  perform public._t_igual('service_role não executa o envelope', has_function_privilege('service_role', v_f, 'execute')::text, 'false');
  foreach v_f in array array['public.job_parcelas_do_orcamento()', 'public.orcamento_copia(uuid)'] loop
    perform public._t_igual('interna sem grant ' || v_f, (has_function_privilege('authenticated', v_f, 'execute')
      or has_function_privilege('anon', v_f, 'execute') or has_function_privilege('service_role', v_f, 'execute'))::text, 'false');
  end loop;
  perform public._t_igual('RLS ligada em orcamento_parcelas',
    (select relrowsecurity::text from pg_class where oid = 'public.orcamento_parcelas'::regclass), 'true');
  perform public._t_igual('authenticated só lê orcamento_parcelas', concat_ws(' ',
    has_table_privilege('authenticated', 'public.orcamento_parcelas', 'select'),
    has_table_privilege('authenticated', 'public.orcamento_parcelas', 'insert'),
    has_table_privilege('authenticated', 'public.orcamento_parcelas', 'update'),
    has_table_privilege('authenticated', 'public.orcamento_parcelas', 'delete'),
    has_table_privilege('anon', 'public.orcamento_parcelas', 'select'),
    has_table_privilege('service_role', 'public.orcamento_parcelas', 'delete')), 't f f f f f');
  perform public._t_igual('as funções antigas continuam (não foram recriadas com outra assinatura)', concat_ws(' ',
    to_regprocedure('public.salvar_orcamento(jsonb, timestamptz)') is not null,
    to_regprocedure('public.aprovar_orcamento(uuid, uuid, jsonb, jsonb, numeric, timestamptz)') is not null,
    to_regprocedure('public.desfazer_aprovacao(uuid, timestamptz)') is not null), 't t t');

  -- 1. Envelope: orçamento novo com 3 parcelas (a última sem valor) -------------------------------------------------------
  perform public._t_como('comercial');
  v_r := public.salvar_orcamento_e_parcelas(
    public._t_orc(null, v_cli, v_com, 'd306090', v_opcoes) || jsonb_build_object('parcelas', v_tres));
  reset role;
  v_a := (v_r ->> 'id')::uuid;
  perform public._t_igual('devolve o mesmo que salvar_orcamento',
    (v_r ? 'id' and v_r ? 'numero' and v_r ? 'atualizado_em' and (select count(*) from jsonb_object_keys(v_r)) = 3)::text, 'true');
  perform public._t_igual('parcelas gravadas com o orçamento novo', public._t_combinadas(v_a), '1:1000.00|2:1200.00|3:-');
  perform public._t_igual('contexto da auditoria', (select string_agg(distinct contexto, ',') from public.auditoria
    where tabela = 'orcamento_parcelas' and registro_id in (select id::text from public.orcamento_parcelas where orcamento_id = v_a)),
    format('orçamento %s: parcelas', v_r ->> 'numero'));
  perform public._t_igual('cópia congelada leva as parcelas', (public.orcamento_copia(v_a) -> 'parcelas')::text,
    '[{"valor": 1000.00, "numero": 1}, {"valor": 1200.00, "numero": 2}, {"valor": null, "numero": 3}]');

  -- O número sai da posição, não do que a tela manda; gravar o mesmo não gera linha nova na auditoria.
  select count(*) into v_aud from public.auditoria where tabela = 'orcamento_parcelas';
  perform public._t_como('comercial');
  perform public.salvar_orcamento_e_parcelas(public._t_orc(v_a, v_cli, v_com, 'd306090', v_opcoes)
    || jsonb_build_object('parcelas', '[{"numero": 7, "valor": "1000"}, {"numero": 9, "valor": 1200}, {"numero": 1}]'::jsonb),
    public._t_ver(v_a));
  reset role;
  perform public._t_igual('número pela posição', public._t_combinadas(v_a), '1:1000.00|2:1200.00|3:-');
  perform public._t_igual('o mesmo não regrava', (select count(*) from public.auditoria where tabela = 'orcamento_parcelas')::text,
    v_aud::text);

  -- Chave ausente não mexe; lista vazia remove (a auditoria guarda a remoção).
  perform public._t_como('coordenacao');
  perform public.salvar_orcamento_e_parcelas(public._t_orc(v_a, v_cli, v_com, 'd306090', v_opcoes), public._t_ver(v_a));
  reset role;
  perform public._t_igual('sem a chave, as parcelas ficam', public._t_combinadas(v_a), '1:1000.00|2:1200.00|3:-');
  perform public._t_como('coordenacao');
  perform public.salvar_orcamento_e_parcelas(public._t_orc(v_a, v_cli, v_com, 'd306090', v_opcoes)
    || '{"parcelas": []}'::jsonb, public._t_ver(v_a));
  reset role;
  perform public._t_igual('lista vazia remove', public._t_combinadas(v_a), 'nenhuma');
  perform public._t_igual('remoção auditada', (select count(*)::text from public.auditoria
    where tabela = 'orcamento_parcelas' and acao = 'delete' and contexto like 'orçamento %: parcelas'
      and antes ->> 'orcamento_id' = v_a::text), '3');
  perform public._t_como('comercial');
  perform public.salvar_orcamento_e_parcelas(public._t_orc(v_a, v_cli, v_com, 'd306090', v_opcoes)
    || jsonb_build_object('parcelas', v_tres), public._t_ver(v_a));
  reset role;
  perform public._t_igual('gravadas de novo', public._t_combinadas(v_a), '1:1000.00|2:1200.00|3:-');

  -- 2. Recusas do envelope (nada é gravado: nem o orçamento) ----------------------------------------------------------------
  select count(*) into v_n from public.orcamentos where cliente_id in (v_cli, v_pf);
  perform public._t_como('comercial');
  -- Orçamento novo com parcela errada: o orçamento também não fica.
  perform public._t_erra(public._t_salva_txt(public._t_orc(null, v_cli, v_com, 'd30',
    jsonb_build_array(public._t_opcao(gen_random_uuid(), 1, gen_random_uuid(), gen_random_uuid())))
    || jsonb_build_object('parcelas', v_tres)), 'Parcelas só valem para nota por job.');
  perform public._t_erra(public._t_salva_txt(public._t_orc(null, v_pf, v_com, 'd306090',
    jsonb_build_array(public._t_opcao(gen_random_uuid(), 1, gen_random_uuid(), gen_random_uuid())))
    || jsonb_build_object('parcelas', v_tres)), 'Parcelas só valem para nota por job.');
  perform public._t_erra(public._t_salva_txt(public._t_orc(null, v_cli, v_com, 'mensal',
    jsonb_build_array(public._t_opcao(gen_random_uuid(), 1, gen_random_uuid(), gen_random_uuid())))
    || jsonb_build_object('parcelas', v_tres)), 'Parcelas só valem para nota por job.');
  perform public._t_erra(public._t_salva_txt(public._t_orc(null, v_cli, v_com, null,
    jsonb_build_array(public._t_opcao(gen_random_uuid(), 1, gen_random_uuid(), gen_random_uuid())))
    || jsonb_build_object('parcelas', v_tres)), 'Parcelas só valem para nota por job.');
  reset role;
  perform public._t_igual('nenhum orçamento criado pelas recusas',
    (select count(*) from public.orcamentos where cliente_id in (v_cli, v_pf))::text, v_n::text);

  v_txt := public._t_orc(v_a, v_cli, v_com, 'd306090', v_opcoes)::text;
  perform public._t_como('comercial');
  foreach v_par slice 1 in array array[
      ['{"x": 1}', 'Dados inválidos (parcelas).'],
      ['null', 'Dados inválidos (parcelas).'],
      ['[1, 2, 3]', 'Dados inválidos (parcelas).'],
      ['[{"valor": "1000.00"}, {"valor": null}]', 'A condição de pagamento tem 3 parcelas'],
      ['[{"valor": "0.00"}, {"valor": "1200.00"}, {"valor": null}]', 'O valor de cada parcela precisa ser maior que zero.'],
      ['[{"valor": "-5"}, {"valor": "1200.00"}, {"valor": null}]', 'O valor de cada parcela precisa ser maior que zero.'],
      ['[{"valor": "1000.001"}, {"valor": "1200.00"}, {"valor": null}]', 'Use no máximo 2 casas decimais no valor de cada parcela.'],
      ['[{"valor": "1.000,00"}, {"valor": "1200.00"}, {"valor": null}]', 'O valor de cada parcela é inválido.'],
      ['[{"valor": "1000000000000.00"}, {"valor": "1.00"}, {"valor": null}]', 'O valor de cada parcela é grande demais.'],
      ['[{"valor": "1000.00"}, {}, {"valor": null}]', 'Informe o valor de cada parcela, menos a última.'],
      ['[{"valor": "1000.00"}, {"valor": "1200.00"}, {"valor": "800.00"}]', 'A última parcela fica com o que sobrar']] loop
    perform public._t_erra(public._t_salva_txt(v_txt::jsonb || jsonb_build_object('parcelas', v_par[1]::jsonb),
      public._t_ver(v_a)), v_par[2]);
  end loop;
  reset role;
  perform public._t_igual('as recusas não mexeram nas gravadas', public._t_combinadas(v_a), '1:1000.00|2:1200.00|3:-');

  -- Quem grava: coordenação e comercial; financeiro, executor e login desativado recebem 42501.
  foreach v_f in array array['financeiro', 'executor', 'inativo'] loop
    perform public._t_como(v_f);
    perform public._t_erra(public._t_salva_txt(v_txt::jsonb || '{"parcelas": []}'::jsonb), '[42501]');
    reset role;
  end loop;

  -- 3. Leitura e gravação direta ---------------------------------------------------------------------------------------------
  foreach v_f in array array['coordenacao', 'comercial', 'financeiro'] loop
    perform public._t_como(v_f);
    perform public._t_igual(v_f || ' lê', (select count(*)::text from public.orcamento_parcelas where orcamento_id = v_a), '3');
    reset role;
  end loop;
  perform public._t_como('executor');
  perform public._t_igual('executor não lê', (select count(*)::text from public.orcamento_parcelas), '0');
  reset role;
  foreach v_f in array array['coordenacao', 'comercial', 'financeiro', 'executor'] loop
    perform public._t_como(v_f);
    perform public._t_erra(format('insert into public.orcamento_parcelas (orcamento_id, numero, valor) values (%L, 4, 10)', v_a),
      '[42501]');
    perform public._t_erra(format('update public.orcamento_parcelas set valor = 1 where orcamento_id = %L', v_a), '[42501]');
    perform public._t_erra(format('delete from public.orcamento_parcelas where orcamento_id = %L', v_a), '[42501]');
    reset role;
  end loop;
  perform public._t_erra(format('insert into public.orcamento_parcelas (orcamento_id, numero, valor) values (%L, 13, 10)', v_a),
    'orcamento_parcelas_numero');
  perform public._t_erra(format('insert into public.orcamento_parcelas (orcamento_id, numero, valor) values (%L, 5, 0)', v_a),
    'orcamento_parcelas_valor');
  perform public._t_erra(format('insert into public.orcamento_parcelas (orcamento_id, numero, valor, moeda) values (%L, 5, 1, ''USD'')', v_a),
    'orcamento_parcelas_somente_reais');
  perform public._t_erra(format('insert into public.orcamento_parcelas (orcamento_id, numero, valor) values (%L, 1, 1)', v_a),
    'orcamento_parcelas_numero_unico');

  -- 4. Aprovação sem parcelas combinadas: job sem job_parcelas, vale o padrão da condição (P-05, P-48) ------------------------
  perform public._t_como('comercial');
  v_r := public.salvar_orcamento_e_parcelas(public._t_orc(null, v_cli, v_com, 'd306090',
    jsonb_build_array(public._t_opcao(v_op2, 1, v_it2, v_de2))) || '{"parcelas": []}'::jsonb);
  v_s := (v_r ->> 'id')::uuid;
  execute public._t_aprova(v_s, v_op2, '1000.00') into v_r;
  reset role;
  perform public._t_igual('cópia sem parcelas = []', (public.orcamento_copia(v_s) -> 'parcelas')::text, '[]');
  perform public._t_igual('job com a chave vazia', (select (orcamento_aprovado -> 'parcelas')::text from public.jobs
    where id = (v_r ->> 'job_id')::uuid), '[]');
  v_job := (v_r ->> 'job_id')::uuid;
  perform public._t_igual('sem combinar: nenhuma job_parcelas', public._t_do_job(v_job), 'nenhuma');
  perform public._t_igual('sem combinar: o padrão da condição', public._t_efetivas(v_job), '1:30:333.33|2:60:333.33|3:90:333.34');

  -- 5. Aprovação com parcelas combinadas: a última absorve (P-49) ------------------------------------------------------------
  v_num := public._t_numeros();
  perform public._t_como('comercial');
  perform public._t_erra(public._t_aprova(v_a, v_op1, '2200.00'),
    'A soma das parcelas (R$ 2.200,00) precisa ficar abaixo do valor aprovado (R$ 2.200,00). Corrija as parcelas do orçamento.');
  perform public._t_erra(public._t_aprova(v_a, v_op1, '2000.00'),
    'A soma das parcelas (R$ 2.200,00) precisa ficar abaixo do valor aprovado (R$ 2.000,00).');
  perform public._t_erra(public._t_aprova(v_a, v_op1, '0.00'), 'Trabalho sem cobrança não tem parcelas.');
  reset role;
  perform public._t_igual('recusas não gastam número de job', public._t_numeros(), v_num);
  perform public._t_igual('recusas não criam job', (select count(*)::text from public.jobs where orcamento_id = v_a), '0');

  -- Condição trocada no cadastro entre a gravação e a aprovação (aqui: 30/60/90 ganha um prazo) recusa.
  update public.condicoes_pagamento set parcelas_dias = '{30,60,90,120}' where codigo = 'd306090';
  perform public._t_como('comercial');
  perform public._t_erra(public._t_aprova(v_a, v_op1, '3000.00'), 'As parcelas do orçamento não conferem com a condição de pagamento.');
  reset role;
  update public.condicoes_pagamento set parcelas_dias = '{30,60,90}' where codigo = 'd306090';
  perform public._t_igual('nem com a condição trocada', public._t_numeros(), v_num);

  perform public._t_como('comercial');
  execute public._t_aprova(v_a, v_op1, '3000.00') into v_r;
  reset role;
  v_job := (v_r ->> 'job_id')::uuid;
  perform public._t_igual('1.000 + 1.200 em R$ 3.000: a última fica com 800', public._t_do_job(v_job),
    '1:30:1000.00|2:60:1200.00|3:90:800.00');
  perform public._t_igual('quem aprovou gravou', (select string_agg(distinct (criado_por = v_com)::text, ',')
    from public.job_parcelas where job_id = v_job), 'true');
  perform public._t_igual('contexto da aprovação', (select (count(*) = 3)::text from public.auditoria
    where tabela = 'job_parcelas' and acao = 'insert' and contexto like 'aprovação: orçamento % → job %'
      and registro_id in (select id::text from public.job_parcelas where job_id = v_job)), 'true');
  perform public._t_igual('a primeira nota usa as combinadas (nada a congelar)', public.job_parcelas_congelar(v_job)::text, '0');
  perform public._t_igual('efetivas = as combinadas', public._t_efetivas(v_job), '1:30:1000.00|2:60:1200.00|3:90:800.00');

  -- Depois de aprovado (P-50): as mesmas passam sem mudar nada; diferentes, recusa. Só a coordenação grava o aprovado.
  select count(*) into v_aud from public.auditoria where tabela = 'orcamento_parcelas';
  perform public._t_como('coordenacao');
  perform public.salvar_orcamento_e_parcelas(v_txt::jsonb || jsonb_build_object('parcelas',
    '[{"valor": "1000"}, {"valor": "1200.0"}, {"valor": null}]'::jsonb), public._t_ver(v_a));
  perform public._t_erra(public._t_salva_txt(v_txt::jsonb || jsonb_build_object('parcelas',
    '[{"valor": "1000.00"}, {"valor": "1300.00"}, {"valor": null}]'::jsonb), public._t_ver(v_a)),
    'Depois de aprovado, as parcelas mudam no Financeiro do job.');
  perform public._t_erra(public._t_salva_txt(v_txt::jsonb || '{"parcelas": []}'::jsonb, public._t_ver(v_a)),
    'Depois de aprovado, as parcelas mudam no Financeiro do job.');
  perform public._t_erra(public._t_salva_txt(v_txt::jsonb || jsonb_build_object('parcelas',
    '[{"valor": "1000.00"}, {"valor": "1200.00"}, {"valor": null}, {"valor": null}]'::jsonb), public._t_ver(v_a)),
    'Depois de aprovado, as parcelas mudam no Financeiro do job.');
  reset role;
  perform public._t_igual('aprovado: nada regravado', (select count(*) from public.auditoria where tabela = 'orcamento_parcelas')::text
    || ' ' || public._t_combinadas(v_a), v_aud::text || ' 1:1000.00|2:1200.00|3:-');

  -- 6. Desfazer e aprovar de novo (P-53) -------------------------------------------------------------------------------------
  perform public._t_como('coordenacao');
  perform public.desfazer_aprovacao(v_job);
  reset role;
  perform public._t_igual('desfazer não mexe nas do orçamento', public._t_combinadas(v_a), '1:1000.00|2:1200.00|3:-');
  perform public._t_igual('o job desfeito guarda as dele', public._t_do_job(v_job), '1:30:1000.00|2:60:1200.00|3:90:800.00');
  perform public._t_como('comercial');
  perform public.salvar_orcamento_e_parcelas(v_txt::jsonb || jsonb_build_object('parcelas',
    '[{"valor": "1500.00"}, {"valor": "1000.00"}, {"valor": null}]'::jsonb), public._t_ver(v_a));
  execute public._t_aprova(v_a, v_op1, '3000.00') into v_r;
  reset role;
  v_job2 := (v_r ->> 'job_id')::uuid;
  perform public._t_igual('job novo com as parcelas do momento', public._t_do_job(v_job2), '1:30:1500.00|2:60:1000.00|3:90:500.00');
  perform public._t_igual('o desfeito continua com as dele', public._t_do_job(v_job), '1:30:1000.00|2:60:1200.00|3:90:800.00');

  -- 7. Mesmos casos do domínio (parcelasDoOrcamento.test.ts) e opções -----------------------------------------------------------
  -- R$ 1.000,01 com 333,33 + 333,33: a última fica com 333,35 (centavos inteiros, sem arredondar).
  perform public._t_como('comercial');
  v_r := public.salvar_orcamento_e_parcelas(public._t_orc(null, v_cli, v_com, 'd306090',
    jsonb_build_array(public._t_opcao(gen_random_uuid(), 1, gen_random_uuid(), gen_random_uuid())))
    || '{"parcelas": [{"valor": "333.33"}, {"valor": "333.33"}, {"valor": null}]}'::jsonb);
  v_b := (v_r ->> 'id')::uuid;
  execute public._t_aprova(v_b, (select id from public.orcamento_opcoes where orcamento_id = v_b), '1000.01') into v_r;
  reset role;
  perform public._t_igual('R$ 1.000,01: última 333,35', public._t_do_job((v_r ->> 'job_id')::uuid),
    '1:30:333.33|2:60:333.33|3:90:333.35');

  -- R$ 0,01 com uma anterior de R$ 0,01 (30/60): não sobra nada, recusa.
  perform public._t_como('comercial');
  v_r := public.salvar_orcamento_e_parcelas(public._t_orc(null, v_cli, v_com, 'd3060',
    jsonb_build_array(public._t_opcao(gen_random_uuid(), 1, gen_random_uuid(), gen_random_uuid())))
    || '{"parcelas": [{"valor": "0.01"}, {"valor": null}]}'::jsonb);
  v_b := (v_r ->> 'id')::uuid;
  perform public._t_erra(public._t_aprova(v_b, (select id from public.orcamento_opcoes where orcamento_id = v_b), '0.01'),
    'A soma das parcelas (R$ 0,01) precisa ficar abaixo do valor aprovado (R$ 0,01).');
  execute public._t_aprova(v_b, (select id from public.orcamento_opcoes where orcamento_id = v_b), '0.02') into v_r;
  reset role;
  perform public._t_igual('R$ 0,02 com 0,01: última 0,01', public._t_do_job((v_r ->> 'job_id')::uuid), '1:30:0.01|2:60:0.01');

  -- Duas opções (R$ 3.000,00 e R$ 1.500,00) com 1.000 + 1.000: a opção 2 recusa, a 1 passa com a última de 1.000.
  v_x := gen_random_uuid();
  perform public._t_como('comercial');
  v_r := public.salvar_orcamento_e_parcelas(public._t_orc(null, v_cli, v_com, 'd306090', jsonb_build_array(
      public._t_opcao(v_x, 1, gen_random_uuid(), gen_random_uuid()),
      public._t_opcao(gen_random_uuid(), 2, gen_random_uuid(), gen_random_uuid())))
    || '{"parcelas": [{"valor": "1000.00"}, {"valor": "1000.00"}, {"valor": null}]}'::jsonb);
  v_o := (v_r ->> 'id')::uuid;
  perform public._t_erra(public._t_aprova(v_o, (select id from public.orcamento_opcoes where orcamento_id = v_o and numero = 2),
    '1500.00'), 'A soma das parcelas (R$ 2.000,00) precisa ficar abaixo do valor aprovado (R$ 1.500,00).');
  execute public._t_aprova(v_o, v_x, '3000.00') into v_r;
  reset role;
  perform public._t_igual('opção 1: última 1.000', public._t_do_job((v_r ->> 'job_id')::uuid), '1:30:1000.00|2:60:1000.00|3:90:1000.00');

  -- 8. Trabalho sem cobrança nunca grava parcela ---------------------------------------------------------------------------
  -- Orçamento interno do job v_job2 (montado como dono, como criar_orcamento_sem_cobranca faria).
  v_x := gen_random_uuid();
  v_op2 := gen_random_uuid();  v_it2 := gen_random_uuid();  v_de2 := gen_random_uuid();
  insert into public.orcamentos (id, numero, cliente_id, moeda, consultor_id, prazo_tipo, condicao_pagamento, job_original_id)
    values (v_x, (select numero from public.orcamentos where id = v_a), v_cli, 'BRL', v_com, 'ideal', 'd306090', v_job2);
  insert into public.orcamento_opcoes (id, orcamento_id, moeda, numero) values (v_op2, v_x, 'BRL', 1);
  insert into public.orcamento_itens (id, opcao_id, moeda, ordem, servico, idioma_origem) values (v_it2, v_op2, 'BRL', 0, 'simples', 'pt');
  insert into public.orcamento_item_destinos (id, item_id, moeda, ordem, idioma_destino) values (v_de2, v_it2, 'BRL', 0, 'en');
  perform public._t_como('coordenacao');
  perform public._t_erra(public._t_salva_txt(public._t_orc(v_x, v_cli, v_com, 'd306090',
    jsonb_build_array(public._t_opcao(v_op2, 1, v_it2, v_de2))) || jsonb_build_object('parcelas', v_tres), public._t_ver(v_x)),
    'Trabalho sem cobrança não tem parcelas.');
  reset role;
  perform public._t_igual('interno: nada gravado', public._t_combinadas(v_x), 'nenhuma');
  -- Mesmo que alguma linha chegasse ao orçamento interno, o gatilho recusa na aprovação (valor zero).
  insert into public.orcamento_parcelas (orcamento_id, numero, valor) values (v_x, 1, 10), (v_x, 2, 10), (v_x, 3, null);
  perform public._t_como('coordenacao');
  perform public._t_erra(public._t_aprova(v_x, v_op2, '0'), 'Trabalho sem cobrança não tem parcelas.');
  reset role;
  delete from public.orcamento_parcelas where orcamento_id = v_x;
  perform public._t_como('coordenacao');
  execute public._t_aprova(v_x, v_op2, '0') into v_r;
  reset role;
  perform public._t_igual('trabalho sem cobrança sem job_parcelas', public._t_do_job((v_r ->> 'job_id')::uuid), 'nenhuma');

  -- 9. Job sem a chave 'parcelas' na cópia (antigos e dados de teste): nada muda --------------------------------------------
  v_x := gen_random_uuid();
  insert into public.orcamentos (id, numero_legado, cliente_id, moeda, consultor_id) values (v_x, 'T83B5-' || v_x, v_cli, 'BRL', v_com);
  insert into public.orcamento_opcoes (id, orcamento_id, moeda, numero) values (v_x, v_x, 'BRL', 1);
  v_b := gen_random_uuid();
  insert into public.jobs (id, orcamento_id, opcao_id, numero, orcamento_aprovado) values (v_b, v_x, v_x, 998850,
    jsonb_build_object('moeda', 'BRL', 'valor', '1000.00', 'orcamento', jsonb_build_object('condicao_pagamento', 'd306090'),
      'cliente', jsonb_build_object('tipo', 'pj')));
  perform public._t_igual('sem a chave: sem job_parcelas', public._t_do_job(v_b), 'nenhuma');
  perform public._t_igual('sem a chave: padrão da condição', public._t_efetivas(v_b), '1:30:333.33|2:60:333.33|3:90:333.34');

  set constraints all immediate;
end $teste$;

select 'tudo certo' as resultado;

rollback;
