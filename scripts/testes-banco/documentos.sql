-- Teste de comportamento dos modelos de Word e do registro de documentos gerados (T-66, parte A) contra a
-- HOMOLOGAÇÃO. Tudo roda numa transação que termina em ROLLBACK: nada fica gravado (nem objeto no Storage).
--
--   npx supabase db query --remote=bmxhkptivwrtmfisieyi -f scripts/testes-banco/documentos.sql
--
-- Usa as pessoas de teste `rls:*` (npm run rls:preparar) e um orçamento de teste com número (npm run dados-teste).
-- Se algo estiver errado, o script para com "FALHOU: ..."; se tudo passar, devolve "tudo certo".
-- Confere: registrar_documento_orcamento (perfis, número certo, número legado, número errado, orçamento que não
-- existe, modelo desconhecido), orcamento_documentos imutável e só lida por coordenação, comercial e financeiro,
-- modelos_documento (quem lê, só a coordenação troca o arquivo, enviado_em/enviado_por pelo banco, sem inserir) e
-- o bucket `modelos` (quem lê, só a coordenação envia e só em word/ ou assinaturas/, ninguém altera nem apaga).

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
create function public._t_conta(p_sql text) returns text language plpgsql as $$
declare v bigint;
begin
  execute 'select count(*) from (' || p_sql || ') x' into v;
  return v::text;
end $$;
-- Quantas linhas um comando de escrita atingiu (erro conta como 0: a escrita não passou).
create function public._t_afeta(p_sql text) returns text language plpgsql as $$
declare v bigint;
begin
  begin
    execute p_sql;
    get diagnostics v = row_count;
  exception when others then
    v := 0;
  end;
  return v::text;
end $$;
grant execute on function public._t_uid(text), public._t_pessoa(text), public._t_como(text), public._t_anonimo(),
  public._t_erra(text, text), public._t_igual(text, text, text), public._t_conta(text), public._t_afeta(text)
  to public;

do $teste$
declare
  v_orc      uuid;
  v_numero   text;
  v_cliente  uuid;
  v_legado   uuid;
  v_id       uuid;
  v_coord    uuid := public._t_pessoa('coordenacao');
  v_sql      text;
  v_antes    integer;
begin
  if v_coord is null then
    raise exception 'FALHOU: faltam as pessoas rls:* (rode npm run rls:preparar)';
  end if;
  select id, numero::text, cliente_id into v_orc, v_numero, v_cliente
  from public.orcamentos where numero is not null order by numero limit 1;
  if v_orc is null then
    raise exception 'FALHOU: nenhum orçamento com número na homologação (rode npm run dados-teste)';
  end if;
  -- Orçamento antigo, com número legado (só nesta transação).
  insert into public.orcamentos (cliente_id, numero_legado, origem)
  values (v_cliente, 'U9T66', 'prototipo') returning id into v_legado;

  select count(*) into v_antes from public.orcamento_documentos where orcamento_id = v_orc;

  -- 1. registrar_documento_orcamento ----------------------------------------------------------------------------
  v_sql := format(
    'select public.registrar_documento_orcamento(%L, ''docx'', ''padrao'', %L, %L)',
    v_orc, v_numero, v_numero || ' - Cliente.docx'
  );
  perform public._t_como('financeiro');
  perform public._t_erra(v_sql, '42501');
  perform public._t_como('executor');
  perform public._t_erra(v_sql, '42501');
  perform public._t_como('inativo');
  perform public._t_erra(v_sql, '42501');
  perform public._t_anonimo();
  perform public._t_erra(v_sql, 'permission denied');

  perform public._t_como('comercial');
  execute v_sql into v_id;
  reset role;
  perform public._t_igual('registro do comercial: número',
    (select numero_impresso from public.orcamento_documentos where id = v_id), v_numero);
  perform public._t_igual('registro do comercial: quem gerou',
    (select gerado_por::text from public.orcamento_documentos where id = v_id), public._t_pessoa('comercial')::text);
  perform public._t_igual('registro do comercial: modelo e tipo',
    (select modelo_codigo || '/' || tipo from public.orcamento_documentos where id = v_id), 'padrao/docx');
  perform public._t_igual('registro do comercial: arquivo não guardado',
    (select coalesce(path, 'nulo') from public.orcamento_documentos where id = v_id), 'nulo');

  perform public._t_como('coordenacao');
  perform public._t_erra(format(
    'select public.registrar_documento_orcamento(%L, ''docx'', ''coordenacao'', %L, ''x.docx'')',
    v_orc, v_numero || '1'), 'O número impresso no documento não é o número do orçamento.');
  perform public._t_erra(format(
    'select public.registrar_documento_orcamento(%L, ''docx'', ''coordenacao'', ''rascunho'', ''x.docx'')',
    v_orc), 'O número impresso no documento não é o número do orçamento.');
  perform public._t_erra(format(
    'select public.registrar_documento_orcamento(%L, ''docx'', ''coordenacao'', null, ''x.docx'')',
    v_orc), 'O número impresso no documento não é o número do orçamento.');
  perform public._t_erra(
    'select public.registrar_documento_orcamento(''00000000-0000-0000-0000-000000000000'', ''docx'', ''padrao'', ''1'', ''x.docx'')',
    'Orçamento não encontrado.');
  perform public._t_erra(format(
    'select public.registrar_documento_orcamento(%L, ''docx'', ''outro'', %L, ''x.docx'')',
    v_orc, v_numero), 'Modelo de Word desconhecido.');
  perform public._t_erra(format(
    'select public.registrar_documento_orcamento(%L, ''docx'', ''padrao'', %L, '' '')',
    v_orc, v_numero), 'Informe o nome do arquivo.');
  -- Número legado: aceita o legado; recusa o número de outro orçamento.
  execute format(
    'select public.registrar_documento_orcamento(%L, ''docx'', ''coordenacao'', ''U9T66'', ''U9T66.docx'')',
    v_legado) into v_id;
  perform public._t_erra(format(
    'select public.registrar_documento_orcamento(%L, ''docx'', ''coordenacao'', %L, ''x.docx'')',
    v_legado, v_numero), 'O número impresso no documento não é o número do orçamento.');
  -- PDF não exige modelo.
  execute format(
    'select public.registrar_documento_orcamento(%L, ''pdf'', null, %L, ''x.pdf'')', v_orc, v_numero) into v_id;

  -- 2. orcamento_documentos: leitura e imutabilidade ------------------------------------------------------------
  perform public._t_como('financeiro');
  perform public._t_igual('financeiro lê documentos gerados',
    public._t_conta(format('select 1 from public.orcamento_documentos where orcamento_id = %L', v_orc)),
    (v_antes + 2)::text);
  perform public._t_como('executor');
  perform public._t_igual('executor não lê documentos gerados',
    public._t_conta('select 1 from public.orcamento_documentos'), '0');
  perform public._t_como('coordenacao');
  perform public._t_erra(format('update public.orcamento_documentos set nome_arquivo = ''y'' where id = %L', v_id),
    'permission denied');
  perform public._t_erra(format('delete from public.orcamento_documentos where id = %L', v_id), 'permission denied');
  perform public._t_erra(format(
    'insert into public.orcamento_documentos (orcamento_id, tipo, numero_impresso, nome_arquivo) values (%L, ''pdf'', %L, ''y'')',
    v_orc, v_numero), 'permission denied');
  reset role;
  -- Nem o dono do banco altera ou apaga.
  perform public._t_erra(format('update public.orcamento_documentos set nome_arquivo = ''y'' where id = %L', v_id),
    'não pode ser alterado nem apagado');
  perform public._t_erra(format('delete from public.orcamento_documentos where id = %L', v_id),
    'não pode ser alterado nem apagado');
  -- E o número impresso é conferido também fora da função.
  perform public._t_erra(format(
    'insert into public.orcamento_documentos (orcamento_id, tipo, modelo_codigo, numero_impresso, nome_arquivo) values (%L, ''docx'', ''padrao'', ''999999'', ''y'')',
    v_orc), 'O número impresso no documento não é o número do orçamento.');

  -- 3. modelos_documento ----------------------------------------------------------------------------------------
  perform public._t_como('comercial');
  perform public._t_igual('comercial lê os modelos', public._t_conta('select 1 from public.modelos_documento'), '2');
  perform public._t_igual('comercial não troca o arquivo', public._t_afeta(
    'update public.modelos_documento set arquivo_path = ''word/padrao/x.docx'' where codigo = ''padrao'''), '0');
  perform public._t_como('financeiro');
  perform public._t_igual('financeiro não lê os modelos', public._t_conta('select 1 from public.modelos_documento'), '0');
  perform public._t_como('executor');
  perform public._t_igual('executor não lê os modelos', public._t_conta('select 1 from public.modelos_documento'), '0');
  perform public._t_como('coordenacao');
  perform public._t_igual('coordenação troca o arquivo', public._t_afeta(
    'update public.modelos_documento set arquivo_path = ''word/padrao/t66.docx'', nome_arquivo = ''Modelo.docx'' where codigo = ''padrao'''), '1');
  reset role;
  perform public._t_igual('enviado_por é quem trocou',
    (select enviado_por::text from public.modelos_documento where codigo = 'padrao'), v_coord::text);
  perform public._t_igual('enviado_em preenchido pelo banco',
    (select (enviado_em is not null)::text from public.modelos_documento where codigo = 'padrao'), 'true');
  perform public._t_como('coordenacao');
  perform public._t_erra('update public.modelos_documento set arquivo_path = ''outro/x.docx'' where codigo = ''padrao''',
    'modelos_documento_arquivo');
  perform public._t_erra('update public.modelos_documento set enviado_em = now() where codigo = ''padrao''',
    'permission denied');
  perform public._t_erra('update public.modelos_documento set nome = ''X'' where codigo = ''padrao''',
    'permission denied');
  perform public._t_erra('insert into public.modelos_documento (codigo, nome) values (''padrao'', ''X'')',
    'permission denied');
  perform public._t_erra('delete from public.modelos_documento where codigo = ''padrao''', 'permission denied');
  -- Assinatura: a imagem só no caminho do bucket; o modelo precisa existir.
  perform public._t_erra(format(
    'insert into public.assinaturas_consultores (pessoa_id, modelo_word) values (%L, ''outro'')', v_coord),
    'assinaturas_consultores_modelo');
  perform public._t_erra(format(
    'insert into public.assinaturas_consultores (pessoa_id, imagem_assinatura_path) values (%L, ''word/x.png'') on conflict (pessoa_id) do update set imagem_assinatura_path = excluded.imagem_assinatura_path',
    v_coord), 'assinaturas_consultores_imagem');

  -- 4. Bucket `modelos` -------------------------------------------------------------------------------------------
  reset role;
  perform public._t_igual('bucket privado com limite e tipos',
    (select (not public)::text || '/' || file_size_limit::text || '/' || array_length(allowed_mime_types, 1)::text
     from storage.buckets where id = 'modelos'), 'true/5242880/3');
  insert into storage.objects (bucket_id, name, owner_id) values ('modelos', 'word/padrao/t66-teste.docx', null);
  perform public._t_como('comercial');
  perform public._t_igual('comercial lê objeto do bucket',
    public._t_conta('select 1 from storage.objects where bucket_id = ''modelos'' and name = ''word/padrao/t66-teste.docx'''), '1');
  perform public._t_erra('insert into storage.objects (bucket_id, name) values (''modelos'', ''word/padrao/t66-com.docx'')',
    'row-level security');
  perform public._t_como('financeiro');
  perform public._t_igual('financeiro não lê o bucket',
    public._t_conta('select 1 from storage.objects where bucket_id = ''modelos'''), '0');
  perform public._t_erra('insert into storage.objects (bucket_id, name) values (''modelos'', ''word/padrao/t66-fin.docx'')',
    'row-level security');
  perform public._t_como('executor');
  perform public._t_igual('executor não lê o bucket',
    public._t_conta('select 1 from storage.objects where bucket_id = ''modelos'''), '0');
  perform public._t_erra('insert into storage.objects (bucket_id, name) values (''modelos'', ''assinaturas/x/t66.png'')',
    'row-level security');
  perform public._t_como('coordenacao');
  perform public._t_igual('coordenação envia modelo', public._t_afeta(
    'insert into storage.objects (bucket_id, name) values (''modelos'', ''word/coordenacao/t66-coord.docx'')'), '1');
  perform public._t_igual('coordenação envia assinatura', public._t_afeta(
    'insert into storage.objects (bucket_id, name) values (''modelos'', ''assinaturas/x/t66-coord.png'')'), '1');
  perform public._t_erra('insert into storage.objects (bucket_id, name) values (''modelos'', ''outro/t66.docx'')',
    'row-level security');
  perform public._t_igual('coordenação não altera objeto', public._t_afeta(
    'update storage.objects set name = ''word/padrao/t66-novo.docx'' where bucket_id = ''modelos'' and name = ''word/padrao/t66-teste.docx'''), '0');
  perform public._t_igual('coordenação não apaga objeto', public._t_afeta(
    'delete from storage.objects where bucket_id = ''modelos'' and name = ''word/padrao/t66-teste.docx'''), '0');
  reset role;
  -- O apagar direto pode falhar por outro motivo (proteção do próprio Storage); a regra "nunca alterar nem apagar"
  -- do bucket se confere nas políticas: nenhuma de UPDATE, DELETE ou ALL em storage.objects menciona o bucket.
  perform public._t_igual('nenhuma política de alterar ou apagar no bucket modelos',
    (select count(*)::text from pg_policies
     where schemaname = 'storage' and tablename = 'objects' and cmd in ('UPDATE', 'DELETE', 'ALL')
       and (coalesce(qual, '') like '%modelos%' or coalesce(with_check, '') like '%modelos%')), '0');
  perform public._t_igual('políticas do bucket modelos: só ler e enviar',
    (select string_agg(cmd, ',' order by cmd) from pg_policies
     where schemaname = 'storage' and tablename = 'objects'
       and (coalesce(qual, '') like '%modelos%' or coalesce(with_check, '') like '%modelos%')), 'INSERT,SELECT');
end
$teste$;

select 'tudo certo' as resultado;

rollback;
