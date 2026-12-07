-- Teste de comportamento de receber_documento_final (T-59) contra a HOMOLOGAÇÃO.
-- Tudo roda numa transação que termina em ROLLBACK: nada fica gravado.
--
--   npx supabase db query --remote=bmxhkptivwrtmfisieyi -f scripts/testes-banco/documento-final.sql
--
-- Usa as pessoas de teste `rls:*` (npm run rls:preparar). Se algo estiver errado, o script para com a
-- mensagem "FALHOU: ..."; se tudo passar, devolve uma linha "tudo certo".
-- O que NÃO cabe numa transação (duas sessões ao mesmo tempo) está em concorrencia-documento-final.mjs.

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

-- Orçamento prévio de um serviço, com um arquivo preliminar e uma página prevista (dono do banco).
create function public._t_previa(
  p_cliente uuid, p_consultor uuid, p_moeda public.moeda default 'BRL', p_enviado timestamptz default null,
  p_previa boolean default true, p_arquivado timestamptz default null
) returns uuid language plpgsql as $$
declare
  v_orc  uuid := gen_random_uuid();
  v_op   uuid := gen_random_uuid();
  v_item uuid := gen_random_uuid();
begin
  insert into public.orcamentos (id, numero_legado, cliente_id, moeda, consultor_id, previa, enviado_em,
                                 arquivado_em, motivo_arquivamento, atualizado_em)
  values (v_orc, 'T59-' || v_orc, p_cliente, p_moeda, p_consultor, p_previa, p_enviado, p_arquivado,
          case when p_arquivado is null then null else 'recusado'::public.motivo_arquivamento end, '2026-01-01T00:00:00Z');
  insert into public.orcamento_opcoes (id, orcamento_id, moeda, numero) values (v_op, v_orc, p_moeda, 1);
  insert into public.orcamento_itens (id, opcao_id, moeda, ordem, servico, idioma_origem, palavras)
  values (v_item, v_op, p_moeda, 0, 'simples', 'pt', 1000);
  insert into public.orcamento_item_destinos (id, item_id, moeda, ordem, idioma_destino)
  values (gen_random_uuid(), v_item, p_moeda, 0, 'en');
  insert into public.orcamento_item_arquivos (id, item_id, ordem, nome) values (gen_random_uuid(), v_item, 0, 'previa.pdf');
  insert into public.orcamento_item_paginas_previstas (item_id, ordem, descricao, paginas, palavras)
  values (v_item, 0, 'Notarização', 1, 160);
  return v_orc;
end $$;

-- O envio do documento final: o mesmo orçamento sem prévia, com o arquivo definitivo e sem páginas previstas.
create function public._t_dados(p_orc uuid) returns jsonb language sql security definer set search_path = public as $$
  select jsonb_build_object(
    'id', o.id, 'cliente_id', o.cliente_id, 'consultor_id', o.consultor_id, 'moeda', o.moeda, 'previa', false,
    'urgencia_pct', '0.00',
    'opcoes', jsonb_build_array(jsonb_build_object(
      'id', op.id, 'numero', 1, 'total_sistema', '100.00', 'prazo_manual', false,
      'itens', jsonb_build_array(jsonb_build_object(
        'id', i.id, 'ordem', 0, 'servico', 'simples', 'idioma_origem', 'pt', 'palavras', 1100,
        'dupla_direta', false, 'mesmo_arquivo_anterior', false, 'unidade', 'palavra', 'unidade_video', 'lauda',
        'videos_duracao_seg', '[]'::jsonb, 'formatacao_todos_arquivos', true, 'formatacao_conferida', false,
        'paginas_parciais', false, 'sem_taxa_arquivo', false, 'legenda', false, 'legenda_antes', false,
        'destinos', jsonb_build_array(jsonb_build_object(
          'id', d.id, 'ordem', 0, 'idioma_destino', 'en', 'preco_unitario', '0.1000', 'cotacao', null)),
        'arquivos', jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'ordem', 0, 'nome', 'final.docx')),
        'extras', '[]'::jsonb, 'eventos', '[]'::jsonb, 'paginas_previstas', '[]'::jsonb)))))
  from public.orcamentos o
  join public.orcamento_opcoes op on op.orcamento_id = o.id
  join public.orcamento_itens i on i.opcao_id = op.id
  join public.orcamento_item_destinos d on d.item_id = i.id
  where o.id = p_orc
$$;

-- Chamada em texto, para _t_erra.
create function public._t_chamada(
  p_orc uuid, p_dados jsonb, p_antes text default '116.00', p_novo text default '100.00',
  p_versao timestamptz default null
) returns text language sql immutable as $$
  select format('select public.receber_documento_final(%L::uuid, %L::jsonb, %L::numeric, %L::numeric, %L::timestamptz)',
                p_orc, p_dados, p_antes, p_novo, p_versao)
$$;

-- Fotografia do que a função poderia mudar: cabeçalho, arquivos e páginas previstas.
create function public._t_foto(p_orc uuid) returns text language sql security definer set search_path = public as $$
  select (select to_jsonb(o)::text from public.orcamentos o where o.id = p_orc)
    || (select count(*)::text || coalesce(string_agg(a.nome, ',' order by a.nome), '')
        from public.orcamento_item_arquivos a where public.orcamento_do_item(a.item_id) = p_orc)
    || (select count(*)::text from public.orcamento_item_paginas_previstas p
        where public.orcamento_do_item(p.item_id) = p_orc)
$$;

grant execute on function public._t_uid(text), public._t_como(text), public._t_anonimo(),
  public._t_erra(text, text), public._t_igual(text, text, text), public._t_dados(uuid),
  public._t_chamada(uuid, jsonb, text, text, timestamptz), public._t_foto(uuid) to public;

do $teste$
declare
  v_com     uuid;
  v_cli     uuid;
  v_enviado timestamptz := '2026-02-01T00:00:00Z';
  v_a       uuid;   -- enviado, valor muda
  v_b       uuid;   -- enviado, valor igual
  v_c       uuid;   -- US$, não enviado, valor muda
  v_s       uuid;   -- sem valor de antes
  v_d       uuid;   -- recusas
  v_e       uuid;   -- não prévio
  v_f       uuid;   -- arquivado
  v_g       uuid;   -- com job
  v_r       jsonb;
  v_o       public.orcamentos;
  v_foto    text;
  v_dados   jsonb;
  v_perfil  text;
  v_op      uuid;
  v_coluna  text;
begin
  select id into v_com from public.pessoas where id_legado = 'rls:comercial';
  if v_com is null then raise exception 'FALHOU: pessoas de teste rls:* ausentes (npm run rls:preparar)'; end if;
  insert into public.clientes (nome, tipo, moeda) values ('T59 Cliente', 'pj', 'BRL') returning id into v_cli;

  v_a := public._t_previa(v_cli, v_com, 'BRL', v_enviado);
  v_b := public._t_previa(v_cli, v_com, 'BRL', v_enviado);
  v_c := public._t_previa(v_cli, v_com, 'USD');
  v_s := public._t_previa(v_cli, v_com, 'BRL', v_enviado);
  v_d := public._t_previa(v_cli, v_com, 'BRL', v_enviado);
  v_e := public._t_previa(v_cli, v_com, 'BRL', null, false);
  v_f := public._t_previa(v_cli, v_com, 'BRL', v_enviado, true, now());
  v_g := public._t_previa(v_cli, v_com, 'BRL', v_enviado);
  select id into v_op from public.orcamento_opcoes where orcamento_id = v_g;
  insert into public.jobs (orcamento_id, opcao_id, numero) values (v_g, v_op, 999959);

  -- 1 e 4. Prévia enviada, valor mudou: marcos, "enviado" limpo e o orçamento gravado de verdade --------------------
  perform public._t_como('comercial');
  v_r := public.receber_documento_final(v_a, public._t_dados(v_a), 116.00, 100.00, '2026-01-01T00:00:00Z');
  reset role;
  perform public._t_igual('1 mudou', v_r ->> 'valor_mudou', 'true');
  perform public._t_igual('1 reenviar', v_r ->> 'reenviar', 'true');
  perform public._t_igual('1 id', v_r ->> 'id', v_a::text);
  select * into v_o from public.orcamentos where id = v_a;
  perform public._t_igual('1 previa', v_o.previa::text, 'false');
  perform public._t_igual('1 documento final', (v_o.documento_final_em is not null)::text, 'true');
  perform public._t_igual('1 revisto de', v_o.valor_revisto_de::text, '116.00');
  perform public._t_igual('1 revisto para', v_o.valor_revisto_para::text, '100.00');
  perform public._t_igual('1 revisto em', (v_o.valor_revisto_em is not null)::text, 'true');
  perform public._t_igual('1 volta a não enviado', coalesce(v_o.enviado_em::text, 'nulo'), 'nulo');
  perform public._t_igual('1 versão devolvida', (v_r ->> 'atualizado_em')::timestamptz::text, v_o.atualizado_em::text);
  perform public._t_igual('4 arquivos', (
    select string_agg(a.nome, ',') from public.orcamento_item_arquivos a
    where public.orcamento_do_item(a.item_id) = v_a), 'final.docx');
  perform public._t_igual('4 páginas previstas', (
    select count(*)::text from public.orcamento_item_paginas_previstas p
    where public.orcamento_do_item(p.item_id) = v_a), '0');
  perform public._t_igual('auditoria com contexto', (
    select count(*) > 0 from public.auditoria x
    where x.contexto like 'documento final recebido:%' and x.registro_id::text = v_a::text)::text, 'true');

  -- Segunda vez: recusada com o motivo certo, mesmo com a versão velha (clique duplo) ---------------------------
  v_dados := public._t_dados(v_a);
  v_foto := public._t_foto(v_a);
  perform public._t_como('coordenacao');
  perform public._t_erra(public._t_chamada(v_a, v_dados), 'O documento final já foi registrado.');
  perform public._t_erra(public._t_chamada(v_a, v_dados, '116.00', '100.00', '2026-01-01T00:00:00Z'),
                         'O documento final já foi registrado.');
  reset role;
  perform public._t_igual('2a vez não muda', public._t_foto(v_a), v_foto);

  -- 2. Valor igual: só a data; continua enviado ------------------------------------------------------------------
  perform public._t_como('coordenacao');
  v_r := public.receber_documento_final(v_b, public._t_dados(v_b), 100.00, 100.00);
  reset role;
  perform public._t_igual('2 mudou', v_r ->> 'valor_mudou', 'false');
  perform public._t_igual('2 reenviar', v_r ->> 'reenviar', 'false');
  select * into v_o from public.orcamentos where id = v_b;
  perform public._t_igual('2 documento final', (v_o.documento_final_em is not null)::text, 'true');
  perform public._t_igual('2 sem revisão', coalesce(v_o.valor_revisto_de::text, v_o.valor_revisto_para::text,
                                                    v_o.valor_revisto_em::text, 'nulo'), 'nulo');
  perform public._t_igual('2 continua enviado', (v_o.enviado_em = v_enviado)::text, 'true');

  -- 3. Não enviado (US$) com valor mudado em 1 centavo: revisto sem reenviar ------------------------------------
  perform public._t_como('comercial');
  v_r := public.receber_documento_final(v_c, public._t_dados(v_c), 100.00, 100.01);
  reset role;
  perform public._t_igual('3 mudou', v_r ->> 'valor_mudou', 'true');
  perform public._t_igual('3 reenviar', v_r ->> 'reenviar', 'false');
  select * into v_o from public.orcamentos where id = v_c;
  perform public._t_igual('3 revisto para', v_o.valor_revisto_para::text, '100.01');
  perform public._t_igual('3 moeda', v_o.moeda::text, 'USD');

  -- Sem valor de antes: não há revisão
  perform public._t_como('comercial');
  v_r := public.receber_documento_final(v_s, public._t_dados(v_s), null, 100.00);
  reset role;
  perform public._t_igual('sem antes: mudou', v_r ->> 'valor_mudou', 'false');
  select * into v_o from public.orcamentos where id = v_s;
  perform public._t_igual('sem antes: continua enviado', (v_o.enviado_em = v_enviado)::text, 'true');

  -- 5. Recusas, cada uma sem mudar nada --------------------------------------------------------------------------
  v_dados := public._t_dados(v_d);
  v_foto := public._t_foto(v_d);
  foreach v_perfil in array array['financeiro', 'executor', 'inativo'] loop
    perform public._t_como(v_perfil);
    perform public._t_erra(public._t_chamada(v_d, v_dados), 'Você não tem permissão para registrar o documento final.');
    reset role;
  end loop;
  perform public._t_anonimo();
  perform public._t_erra(public._t_chamada(v_d, v_dados), '[42501]');
  reset role;

  perform public._t_como('comercial');
  perform public._t_erra(public._t_chamada(v_d, jsonb_set(v_dados, '{previa}', 'true')), 'Retire a prévia');
  perform public._t_erra(public._t_chamada(v_d, jsonb_set(v_dados, '{previa}', '"true"')), 'Retire a prévia');
  perform public._t_erra(public._t_chamada(v_d, jsonb_set(v_dados, '{opcoes,0,itens,0,paginas_previstas}',
    jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'ordem', 0, 'paginas', 1)))), 'Retire a prévia');
  perform public._t_erra(public._t_chamada(v_d, v_dados, '116.00', '-1.00'), 'valor do orçamento');
  perform public._t_erra(public._t_chamada(v_d, v_dados, '116.00', '100.001'), 'valor do orçamento');
  perform public._t_erra(public._t_chamada(v_d, v_dados, '116.00', 'NaN'), 'valor do orçamento');
  perform public._t_erra(public._t_chamada(v_d, v_dados, '116.00', null), 'valor do orçamento');
  perform public._t_erra(public._t_chamada(v_d, v_dados, '-0.01', '100.00'), 'valor anterior');
  perform public._t_erra(public._t_chamada(v_d, v_dados, '1.005', '100.00'), 'valor anterior');
  perform public._t_erra(public._t_chamada(v_d, jsonb_set(v_dados, '{id}', to_jsonb(v_a))), 'Dados inválidos (orçamento).');
  perform public._t_erra(public._t_chamada(v_d, v_dados - 'id'), 'Dados inválidos (orçamento).');
  perform public._t_erra(public._t_chamada(v_d, v_dados, '116.00', '100.00', '2000-01-01T00:00:00Z'), '[PT409]');
  perform public._t_erra(public._t_chamada('00000000-0000-0000-0000-000000000000',
    jsonb_set(v_dados, '{id}', '"00000000-0000-0000-0000-000000000000"')), 'Orçamento não encontrado.');
  -- 6. Falha na gravação (cliente inexistente) desfaz também os marcos
  perform public._t_erra(public._t_chamada(v_d, jsonb_set(v_dados, '{cliente_id}', to_jsonb(gen_random_uuid()))),
                         'Cliente não encontrado.');
  reset role;
  perform public._t_igual('recusas não mudam nada', public._t_foto(v_d), v_foto);

  v_dados := public._t_dados(v_e);
  v_foto := public._t_foto(v_e);
  perform public._t_como('coordenacao');
  perform public._t_erra(public._t_chamada(v_e, v_dados), 'Este orçamento não é prévio.');
  reset role;
  perform public._t_igual('não prévio não muda', public._t_foto(v_e), v_foto);

  v_dados := public._t_dados(v_f);
  v_foto := public._t_foto(v_f);
  perform public._t_como('coordenacao');
  perform public._t_erra(public._t_chamada(v_f, v_dados), 'Este orçamento está arquivado. Reabra antes.');
  reset role;
  perform public._t_igual('arquivado não muda', public._t_foto(v_f), v_foto);

  v_dados := public._t_dados(v_g);
  v_foto := public._t_foto(v_g);
  perform public._t_como('coordenacao');
  perform public._t_erra(public._t_chamada(v_g, v_dados), 'Este orçamento já foi aprovado.');
  reset role;
  perform public._t_igual('com job não muda', public._t_foto(v_g), v_foto);

  -- 7. Os marcos continuam sem gravação direta -------------------------------------------------------------------
  foreach v_perfil in array array['coordenacao', 'comercial'] loop
    perform public._t_como(v_perfil);
    foreach v_coluna in array array['documento_final_em', 'valor_revisto_de', 'valor_revisto_para',
                                    'valor_revisto_em', 'enviado_em'] loop
      perform public._t_erra(format('update public.orcamentos set %I = null where false', v_coluna), '[42501]');
    end loop;
    reset role;
  end loop;
end $teste$;

select 'tudo certo' as resultado;

rollback;
