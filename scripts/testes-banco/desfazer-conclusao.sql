-- Teste de comportamento do banco de "desfazer a conclusão" (T-181, PR A) contra o banco descartável do CI (npm run teste:banco). Tudo roda numa transação
-- que termina em ROLLBACK: nada fica gravado.
--
--   npx supabase db query -f scripts/testes-banco/desfazer-conclusao.sql
--
-- Usa as pessoas de teste `rls:*` (npm run rls:preparar), um cliente e um executor externo da homologação (npm run
-- dados-teste). Confere: privilégios; o tempo para desfazer (coluna, limites, quem muda e lê, versão, auditoria);
-- desfazer_conclusao por perfil, o executor dentro e fora da janela (a conclusão é recuada no tempo pelo dono do banco,
-- porque now() não anda dentro de uma transação), a coordenação depois de dias, o que a parte volta a ser, clique
-- repetido, cada recusa (pago e estornado, etapa seguinte iniciada, concluída e por documento, job liberado, cancelado,
-- desfeito e com nota, etapa com erros, aprovação marcada), a FIN concluída junto, stand by, palavras já passadas,
-- avisos (quem recebe, sem repetir, nenhum antigo mexido), auditoria e versão (PT409). Se algo estiver errado, o script
-- para com "FALHOU: ..."; se tudo passar, devolve "tudo certo". A trava do job e da parte (concorrência) é a mesma de
-- iniciar_parte e registrar_pagamento_fornecedor (parte_para_trabalho / job_travar); aqui só se confere que a função a usa.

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
create function public._t_sn(p boolean) returns text language sql immutable as $$
  select case when p is null then 'nulo' when p then 'sim' else 'nao' end
$$;
-- Situação da parte numa linha: concluída|iniciada|concluída por (sim/nao/nulo = é o 2º argumento)|palavras|pausada.
create function public._t_estado(p_parte uuid) returns text
language sql security definer set search_path = public as $$
  select format('%s|%s|%s|%s|%s', (concluida_em is not null)::text, (iniciada_em is not null)::text,
                coalesce(concluida_por::text, '-'), coalesce(palavras_contadas::text, '-'), pausada::text)
  from public.job_etapa_partes where id = p_parte
$$;
create function public._t_eventos(p_parte uuid, p_tipo text) returns text
language sql security definer set search_path = public as $$
  select count(*)::text from public.trabalho_eventos where parte_id = p_parte and tipo::text = p_tipo
$$;
-- Avisos "conclusão desfeita" de uma pessoa para uma parte.
create function public._t_avisos(p_pessoa uuid, p_parte uuid) returns text
language sql security definer set search_path = public as $$
  select count(*)::text from public.avisos
  where pessoa_id = p_pessoa and parte_id = p_parte and tipo::text = 'conclusao_desfeita'
$$;
-- Resumo do conteúdo dos avisos (para ver que nenhum foi alterado).
create function public._t_soma_avisos(p_ids uuid[]) returns text
language sql security definer set search_path = public as $$
  select md5(coalesce(string_agg(concat_ws('~', id, pessoa_id, tipo, job_id, parte_id, coalesce(texto, ''), dados::text,
    coalesce(lido_em::text, ''), criado_em), ',' order by id), ''))
  from public.avisos where id = any (p_ids)
$$;
create function public._t_pronto(p_job uuid) returns text
language sql security definer set search_path = public as $$
  select public._t_sn(pronto_em is not null) from public.jobs where id = p_job
$$;
-- Um job novo (orçamento, opção, serviço, destino e, se pedido, arquivos); devolve os ids.
create function public._t_novo_job(p_numero integer, p_cli uuid, p_arqs integer default 0) returns jsonb
language plpgsql as $$
declare
  v_orc uuid := gen_random_uuid();  v_op uuid := gen_random_uuid();  v_i uuid := gen_random_uuid();
  v_d uuid := gen_random_uuid();  v_job uuid := gen_random_uuid();  v_a uuid;  n integer;
  v_arqs jsonb := '[]';
begin
  insert into public.orcamentos (id, numero_legado, cliente_id, moeda) values (v_orc, 'T181-' || v_orc, p_cli, 'BRL');
  insert into public.orcamento_opcoes (id, orcamento_id, moeda, numero) values (v_op, v_orc, 'BRL', 1);
  insert into public.orcamento_itens (id, opcao_id, moeda, ordem, servico) values (v_i, v_op, 'BRL', 0, 'simples');
  insert into public.orcamento_item_destinos (id, item_id, moeda, ordem, preco_unitario) values (v_d, v_i, 'BRL', 0, 0.12);
  for n in 1 .. p_arqs loop
    v_a := gen_random_uuid();
    insert into public.orcamento_item_arquivos (id, item_id, ordem, nome, paginas, palavras)
      values (v_a, v_i, n - 1, 'arq' || n || '.pdf', 1, 100);
    v_arqs := v_arqs || to_jsonb(v_a);
  end loop;
  insert into public.jobs (id, orcamento_id, opcao_id, numero) values (v_job, v_orc, v_op, p_numero);
  return jsonb_build_object('job', v_job, 'item', v_i, 'dest', v_d, 'arqs', v_arqs);
end $$;
create function public._t_ne(p_job uuid, p_item uuid, p_dest uuid, p_ordem integer, p_cod text, p_revfin boolean default false)
returns uuid language plpgsql as $$
declare v uuid := gen_random_uuid();
begin
  insert into public.job_etapas (id, job_id, item_id, destino_id, cadeia, ordem, etapa_cod, revisor_finaliza)
    values (v, p_job, p_item, p_dest, 1, p_ordem, p_cod, p_revfin);
  return v;
end $$;
-- Uma parte. p_estado: 'aberta', 'iniciada' ou 'concluida' (com p_por e a conclusão em p_em).
create function public._t_np(p_etapa uuid, p_num integer, p_exec uuid, p_estado text, p_por uuid default null,
  p_em timestamptz default now(), p_arqs jsonb default '[]') returns uuid language plpgsql as $$
declare v uuid := gen_random_uuid();  a text;
begin
  insert into public.job_etapa_partes (id, etapa_id, numero, executor_id, iniciada_em, concluida_em, concluida_por, atualizado_em)
  values (v, p_etapa, p_num, p_exec,
    case when p_estado in ('iniciada', 'concluida') then p_em - interval '1 hour' end,
    case when p_estado = 'concluida' then p_em end,
    case when p_estado = 'concluida' then p_por end,
    '2026-12-01T10:00:00Z');
  for a in select jsonb_array_elements_text(p_arqs) loop
    insert into public.parte_arquivos (parte_id, arquivo_id) values (v, a::uuid);
  end loop;
  return v;
end $$;
grant execute on function public._t_uid(text), public._t_como(text), public._t_anonimo(),
  public._t_erra(text, text), public._t_igual(text, text, text), public._t_sn(boolean), public._t_estado(uuid),
  public._t_eventos(uuid, text), public._t_avisos(uuid, uuid), public._t_soma_avisos(uuid[]), public._t_pronto(uuid) to public;

do $teste$
declare
  v_exec uuid;  v_coord uuid;  v_com uuid;  v_fin uuid;  v_ext uuid;  v_cli uuid;
  v_j jsonb;  v_job uuid;  v_item uuid;  v_dest uuid;
  -- job A: TRD (executor) → REV (externo)
  v_ea1 uuid;  v_ea2 uuid;  v_pa1 uuid;  v_pa2 uuid;
  -- job R: REV (revisor finaliza) → FIN
  v_jr jsonb;  v_er1 uuid;  v_er2 uuid;  v_pr1 uuid;  v_pr2 uuid;
  -- job D: dois documentos
  v_jd jsonb;  v_ed1 uuid;  v_ed2 uuid;  v_pd1 uuid;  v_pd2 uuid;  v_pe1 uuid;  v_pe2 uuid;
  v_arq1 uuid;  v_arq2 uuid;
  -- job P: PR SIM → TRD (palavras passadas adiante)
  v_jp jsonb;  v_ep1 uuid;  v_ep2 uuid;  v_pp1 uuid;  v_pp2 uuid;
  -- jobs liberado, cancelado, desfeito
  v_mortos uuid[] := '{}';  v_partes_mortas uuid[] := '{}';
  v_pag uuid;  v_nota uuid;
  v_v timestamptz := '2026-12-01T10:00:00Z';
  v_aud integer;  v_avisos_antes text;  v_ids_av uuid[];  v_ev text;
  v_janela integer;
  v_txt text;  v_f text;  n integer;  v_e uuid;  v_p uuid;
begin
  select id into v_exec from public.pessoas where id_legado = 'rls:executor';
  select id into v_coord from public.pessoas where id_legado = 'rls:coordenacao';
  select id into v_com from public.pessoas where id_legado = 'rls:comercial';
  select id into v_fin from public.pessoas where id_legado = 'rls:financeiro';
  if v_exec is null or v_coord is null or v_com is null or v_fin is null then
    raise exception 'FALHOU: pessoas de teste rls:* ausentes (npm run rls:preparar)';
  end if;
  select id into v_ext from public.pessoas where tipo = 'EXT' and ativo and perfil is null order by id limit 1;
  select id into v_cli from public.clientes order by criado_em, id limit 1;
  if v_ext is null or v_cli is null then
    raise exception 'FALHOU: falta cliente ou executor externo na homologação (npm run dados-teste)';
  end if;

  -- 0. Coluna e privilégios ----------------------------------------------------------------------------------------------
  perform public._t_igual('janela padrão 60', (select janela_desfazer_conclusao_s::text from public.configuracao_empresa where id), '60');
  perform public._t_igual('janela not null', public._t_sn((select attnotnull from pg_attribute
    where attrelid = 'public.configuracao_empresa'::regclass and attname = 'janela_desfazer_conclusao_s')), 'sim');
  perform public._t_igual('o app não grava a coluna direto',
    has_column_privilege('authenticated', 'public.configuracao_empresa', 'janela_desfazer_conclusao_s', 'update')::text, 'false');
  perform public._t_igual('limites no banco (5 não cabe)',
    (select count(*)::text from pg_constraint where conrelid = 'public.configuracao_empresa'::regclass
       and conname = 'configuracao_empresa_janela_desfazer'), '1');
  perform public._t_erra('update public.configuracao_empresa set janela_desfazer_conclusao_s = 5', 'configuracao_empresa_janela_desfazer');
  perform public._t_erra('update public.configuracao_empresa set janela_desfazer_conclusao_s = 601', 'configuracao_empresa_janela_desfazer');
  foreach v_f in array array['public.desfazer_conclusao(uuid, timestamptz)',
      'public.salvar_janela_desfazer_conclusao(smallint, smallint)', 'public.segundos_para_desfazer_conclusao()'] loop
    perform public._t_igual('authenticated executa ' || v_f, has_function_privilege('authenticated', v_f, 'execute')::text, 'true');
    perform public._t_igual('anon não executa ' || v_f, has_function_privilege('anon', v_f, 'execute')::text, 'false');
    perform public._t_igual('service_role não executa ' || v_f, has_function_privilege('service_role', v_f, 'execute')::text, 'false');
  end loop;
  foreach v_f in array array['public.partes_fin_juntas(uuid)', 'public.parte_seguinte_ja_comecou(uuid)'] loop
    perform public._t_igual('interna sem grant: ' || v_f, has_function_privilege('authenticated', v_f, 'execute')::text, 'false');
    perform public._t_igual('interna sem grant (anon): ' || v_f, has_function_privilege('anon', v_f, 'execute')::text, 'false');
  end loop;
  perform public._t_igual('a função trava o job e a parte como as irmãs (parte_para_trabalho)',
    public._t_sn((select prosrc like '%parte_para_trabalho(p_parte_id)%' from pg_proc where proname = 'desfazer_conclusao')), 'sim');
  perform public._t_igual('lock_timeout de 5 s',
    (select array_to_string(proconfig, ',') from pg_proc where proname = 'desfazer_conclusao'),
    'search_path=public, pg_temp,lock_timeout=5s');
  perform public._t_igual('o tipo de aviso existe',
    public._t_sn(exists (select 1 from pg_enum e join pg_type t on t.oid = e.enumtypid
      where t.typname = 'tipo_aviso' and e.enumlabel = 'conclusao_desfeita')), 'sim');

  -- 1. Dados --------------------------------------------------------------------------------------------------------------
  -- Job A: TRD do executor (rls:executor) → REV de um externo.
  v_j := public._t_novo_job(999811, v_cli);
  v_job := (v_j ->> 'job')::uuid;  v_item := (v_j ->> 'item')::uuid;  v_dest := (v_j ->> 'dest')::uuid;
  v_ea1 := public._t_ne(v_job, v_item, v_dest, 1, 'TRD');
  v_ea2 := public._t_ne(v_job, v_item, v_dest, 2, 'REV');
  v_pa1 := public._t_np(v_ea1, 1, v_exec, 'aberta');
  v_pa2 := public._t_np(v_ea2, 1, v_ext, 'aberta');
  -- Job R: REV (revisor finaliza) → FIN.
  v_jr := public._t_novo_job(999812, v_cli);
  v_er1 := public._t_ne((v_jr ->> 'job')::uuid, (v_jr ->> 'item')::uuid, (v_jr ->> 'dest')::uuid, 1, 'REV', true);
  v_er2 := public._t_ne((v_jr ->> 'job')::uuid, (v_jr ->> 'item')::uuid, (v_jr ->> 'dest')::uuid, 2, 'FIN');
  v_pr1 := public._t_np(v_er1, 1, v_exec, 'aberta');
  v_pr2 := public._t_np(v_er2, 1, v_ext, 'aberta');
  -- Job D: dois documentos; TRD e REV divididas por documento.
  v_jd := public._t_novo_job(999813, v_cli, 2);
  v_arq1 := (v_jd -> 'arqs' ->> 0)::uuid;  v_arq2 := (v_jd -> 'arqs' ->> 1)::uuid;
  v_ed1 := public._t_ne((v_jd ->> 'job')::uuid, (v_jd ->> 'item')::uuid, (v_jd ->> 'dest')::uuid, 1, 'TRD');
  v_ed2 := public._t_ne((v_jd ->> 'job')::uuid, (v_jd ->> 'item')::uuid, (v_jd ->> 'dest')::uuid, 2, 'REV');
  v_pd1 := public._t_np(v_ed1, 1, v_ext, 'concluida', v_coord, now(), jsonb_build_array(v_arq1));
  v_pd2 := public._t_np(v_ed1, 2, v_ext, 'concluida', v_coord, now(), jsonb_build_array(v_arq2));
  v_pe1 := public._t_np(v_ed2, 1, v_ext, 'aberta', null, now(), jsonb_build_array(v_arq1));
  v_pe2 := public._t_np(v_ed2, 2, v_ext, 'aberta', null, now(), jsonb_build_array(v_arq2));
  -- Job P: PR SIM (1 parte) → TRD, para conferir que as palavras passadas adiante não voltam.
  v_jp := public._t_novo_job(999814, v_cli);
  v_ep1 := public._t_ne((v_jp ->> 'job')::uuid, (v_jp ->> 'item')::uuid, null, 1, 'PR SIM');
  v_ep2 := public._t_ne((v_jp ->> 'job')::uuid, (v_jp ->> 'item')::uuid, (v_jp ->> 'dest')::uuid, 2, 'TRD');
  v_pp1 := public._t_np(v_ep1, 1, v_exec, 'iniciada');
  v_pp2 := public._t_np(v_ep2, 1, v_ext, 'aberta');
  -- Jobs liberado, cancelado e desfeito: uma TRD concluída em cada.
  for n in 1 .. 3 loop
    v_j := public._t_novo_job(999814 + n, v_cli);
    v_e := public._t_ne((v_j ->> 'job')::uuid, (v_j ->> 'item')::uuid, (v_j ->> 'dest')::uuid, 1, 'TRD');
    v_p := public._t_np(v_e, 1, v_exec, 'concluida', v_exec);
    v_mortos := v_mortos || (v_j ->> 'job')::uuid;
    v_partes_mortas := v_partes_mortas || v_p;
  end loop;
  update public.jobs set liberado_em = now() where id = v_mortos[1];
  update public.jobs set cancelado_em = now() where id = v_mortos[2];
  update public.jobs set aprovacao_desfeita_em = now(), aprovacao_desfeita_por = v_coord, numero = null where id = v_mortos[3];
  update public.job_etapas set desfeita_em = now(), desfeita_por = v_coord where job_id = v_mortos[3];
  -- A cópia congelada do orçamento (só a moeda): custo e nota exigem.
  update public.jobs set orcamento_aprovado = jsonb_build_object('moeda', 'BRL')
    where id in (v_job, (v_jr ->> 'job')::uuid, v_mortos[1]);
  set constraints all immediate;
  set constraints all deferred;

  -- 2. O tempo: quem lê, quem muda, limites, versão, auditoria ----------------------------------------------------------
  foreach v_txt in array array['coordenacao', 'executor'] loop
    perform public._t_como(v_txt);
    perform public._t_igual('lê o tempo (' || v_txt || ')', public.segundos_para_desfazer_conclusao()::text, '60');
    reset role;
  end loop;
  foreach v_txt in array array['comercial', 'financeiro', 'inativo'] loop
    perform public._t_como(v_txt);
    perform public._t_erra('select public.segundos_para_desfazer_conclusao()', '[42501]');
    perform public._t_erra('select public.salvar_janela_desfazer_conclusao(30::smallint, 60::smallint)', '[42501]');
    perform public._t_erra(format('select public.desfazer_conclusao(%L)', v_pa1), '[42501]');
    perform public._t_erra(format('select public.desfazer_conclusao(%L)', gen_random_uuid()), '[42501]');
    reset role;
  end loop;
  perform public._t_como('executor');
  perform public._t_erra('select public.salvar_janela_desfazer_conclusao(30::smallint, 60::smallint)', 'Só a coordenação muda o tempo');
  perform public._t_erra('select public.salvar_janela_desfazer_conclusao(30::smallint, 60::smallint)', '[42501]');
  reset role;
  perform public._t_anonimo();
  perform public._t_erra('select public.segundos_para_desfazer_conclusao()', '[42501]');
  perform public._t_erra('select public.salvar_janela_desfazer_conclusao(30::smallint, 60::smallint)', '[42501]');
  perform public._t_erra(format('select public.desfazer_conclusao(%L)', v_pa1), '[42501]');
  reset role;

  perform public._t_como('coordenacao');
  perform public._t_erra('select public.salvar_janela_desfazer_conclusao(null, 60::smallint)', 'Informe o tempo para desfazer, em segundos.');
  perform public._t_erra('select public.salvar_janela_desfazer_conclusao(9::smallint, 60::smallint)',
    'O tempo para desfazer vai de 10 segundos a 10 minutos (600 segundos).');
  perform public._t_erra('select public.salvar_janela_desfazer_conclusao(601::smallint, 60::smallint)',
    'O tempo para desfazer vai de 10 segundos a 10 minutos (600 segundos).');
  perform public._t_erra('select public.salvar_janela_desfazer_conclusao(0::smallint, 60::smallint)', 'vai de 10 segundos');
  perform public._t_erra('select public.salvar_janela_desfazer_conclusao(-3::smallint, 60::smallint)', 'vai de 10 segundos');
  perform public._t_erra('select public.salvar_janela_desfazer_conclusao(30::smallint, 45::smallint)', '[PT409]');
  perform public._t_erra('select public.salvar_janela_desfazer_conclusao(30::smallint, null)', '[PT409]');
  reset role;
  perform public._t_igual('recusas não mudam o tempo', (select janela_desfazer_conclusao_s::text from public.configuracao_empresa where id), '60');
  select count(*) into v_aud from public.auditoria where tabela = 'configuracao_empresa';
  perform public._t_como('coordenacao');
  perform public._t_igual('igual ao gravado: devolve e não grava',
    public.salvar_janela_desfazer_conclusao(60::smallint, 60::smallint)::text, '60');
  reset role;
  perform public._t_igual('igual ao gravado: nada na auditoria',
    (select count(*)::text from public.auditoria where tabela = 'configuracao_empresa'), v_aud::text);
  perform public._t_como('coordenacao');
  perform public._t_igual('limite mínimo', public.salvar_janela_desfazer_conclusao(10::smallint, 60::smallint)::text, '10');
  perform public._t_igual('limite máximo', public.salvar_janela_desfazer_conclusao(600::smallint, 10::smallint)::text, '600');
  perform public._t_igual('volta a 60', public.salvar_janela_desfazer_conclusao(60::smallint, 600::smallint)::text, '60');
  reset role;
  perform public._t_igual('auditoria com o "de → para"',
    (select count(*)::text from public.auditoria where tabela = 'configuracao_empresa' and por = v_coord
       and contexto = 'tempo para desfazer conclusão: 600 s → 60 s'), '1');

  -- 3. O executor desfaz a própria conclusão dentro da janela (fluxo real: iniciar e concluir) ---------------------------
  perform public._t_como('executor');
  perform public.iniciar_parte(v_pa1);
  perform public.concluir_parte(v_pa1);
  reset role;
  perform public._t_igual('concluída pelo executor', public._t_estado(v_pa1), 'true|true|' || v_exec || '|-|false');
  perform public._t_igual('aviso "concluído" à coordenação existe',
    (select count(*)::text from public.avisos where parte_id = v_pa1 and tipo::text = 'concluido' and pessoa_id = v_coord), '1');
  select count(*)::text, array_agg(id) into v_avisos_antes, v_ids_av from public.avisos where parte_id = v_pa1 and tipo::text = 'concluido';
  v_avisos_antes := v_avisos_antes || '|' || public._t_soma_avisos(v_ids_av);

  -- outro executor não desfaz; comercial não; a parte de outra pessoa é recusada antes de tudo
  perform public._t_como('executor');
  perform public._t_erra(format('select public.desfazer_conclusao(%L)', v_pa2), 'Esta parte é de outra pessoa.');
  perform public._t_erra(format('select public.desfazer_conclusao(%L)', v_pd1), '[42501]');
  reset role;

  -- versão errada: PT409 (antes de gravar)
  perform public._t_como('executor');
  perform public._t_erra(format('select public.desfazer_conclusao(%L, ''2000-01-01T00:00:00Z'')', v_pa1), '[PT409]');
  reset role;
  perform public._t_igual('PT409 não grava', public._t_estado(v_pa1), 'true|true|' || v_exec || '|-|false');

  -- fora da janela: o banco recusa, mesmo que a tela fique aberta
  update public.job_etapa_partes set concluida_em = now() - interval '61 seconds' where id = v_pa1;
  perform public._t_como('executor');
  perform public._t_erra(format('select public.desfazer_conclusao(%L)', v_pa1), 'O tempo para desfazer acabou. Peça à coordenação.');
  reset role;
  -- exatamente no limite ainda vale; um segundo a mais não
  update public.job_etapa_partes set concluida_em = now() - interval '60 seconds' where id = v_pa1;
  perform public._t_como('coordenacao');
  perform public.salvar_janela_desfazer_conclusao(30::smallint, 60::smallint);
  reset role;
  perform public._t_como('executor');
  perform public._t_igual('o executor lê o tempo novo na hora', public.segundos_para_desfazer_conclusao()::text, '30');
  perform public._t_erra(format('select public.desfazer_conclusao(%L)', v_pa1), 'O tempo para desfazer acabou.');
  reset role;
  update public.job_etapa_partes set concluida_em = now() - interval '30 seconds' where id = v_pa1;
  perform public._t_como('executor');
  perform public.desfazer_conclusao(v_pa1);   -- 30 s com janela de 30 s: no limite, vale
  reset role;
  perform public._t_igual('desfeita pelo executor: aberta, ainda iniciada, sem quem concluiu, sem palavras, sem pausa',
    public._t_estado(v_pa1), 'false|true|-|-|false');
  perform public._t_igual('evento reabrir', public._t_eventos(v_pa1, 'reabrir'), '1');
  perform public._t_igual('o aviso antigo "concluído" continua, igual', (select count(*)::text from public.avisos
    where id = any (v_ids_av)) || '|' || public._t_soma_avisos(v_ids_av), v_avisos_antes);
  perform public._t_igual('a coordenação recebe o aviso novo', public._t_avisos(v_coord, v_pa1), '1');
  perform public._t_igual('quem desfez não recebe', public._t_avisos(v_exec, v_pa1), '0');
  perform public._t_igual('o comercial não recebe (job não estava pronto)', public._t_avisos(v_com, v_pa1), '0');
  perform public._t_igual('aviso sem dinheiro, com a etapa e o job',
    (select concat_ws('|', dados ->> 'etapa', coalesce(dados ->> 'jobPronto', '-'), (valor is null)::text, (job_id = v_job)::text,
       (criado_por = v_exec)::text) from public.avisos where parte_id = v_pa1 and pessoa_id = v_coord
       and tipo::text = 'conclusao_desfeita'), 'TRD|false|true|true|true');

  -- clique repetido: devolve a parte, sem evento nem aviso novos
  perform public._t_como('executor');
  perform public.desfazer_conclusao(v_pa1);
  reset role;
  perform public._t_igual('repetir não duplica o evento', public._t_eventos(v_pa1, 'reabrir'), '1');
  perform public._t_igual('repetir não duplica o aviso', public._t_avisos(v_coord, v_pa1), '1');

  -- ele conclui de novo (volta à lista dele, "em andamento")
  perform public._t_como('executor');
  perform public.concluir_parte(v_pa1);
  reset role;
  perform public._t_igual('concluída de novo', public._t_estado(v_pa1), 'true|true|' || v_exec || '|-|false');
  perform public._t_como('coordenacao');
  perform public.salvar_janela_desfazer_conclusao(60::smallint, 30::smallint);
  reset role;

  -- 4. A coordenação desfaz depois de dias, a conclusão de qualquer pessoa --------------------------------------------------
  update public.job_etapa_partes set concluida_em = now() - interval '5 days' where id = v_pa1;
  perform public._t_como('executor');
  perform public._t_erra(format('select public.desfazer_conclusao(%L)', v_pa1), 'O tempo para desfazer acabou.');
  reset role;
  -- conclusão feita pela coordenação: o dono da parte não a desfaz
  update public.job_etapa_partes set concluida_em = now(), concluida_por = v_coord where id = v_pa1;
  perform public._t_como('executor');
  perform public._t_erra(format('select public.desfazer_conclusao(%L)', v_pa1), 'Esta conclusão não foi feita por você. Peça à coordenação.');
  reset role;
  update public.job_etapa_partes set concluida_em = now() - interval '5 days' where id = v_pa1;
  perform public._t_como('coordenacao');
  perform public.desfazer_conclusao(v_pa1);
  reset role;
  perform public._t_igual('coordenação desfez a de dias atrás', public._t_estado(v_pa1), 'false|true|-|-|false');
  perform public._t_igual('dois eventos reabrir', public._t_eventos(v_pa1, 'reabrir'), '2');
  perform public._t_igual('o executor da parte é avisado quando foi a coordenação', public._t_avisos(v_exec, v_pa1), '1');
  perform public._t_igual('quem desfez (coordenação) não recebe o aviso do segundo clique: continua só o do primeiro', public._t_avisos(v_coord, v_pa1), '1');
  perform public._t_igual('auditoria: quem, quando e qual parte',
    (select count(*)::text from public.auditoria where tabela = 'job_etapa_partes' and registro_id = v_pa1::text
       and por = v_coord and contexto = 'trabalho: desfazer conclusão TRD (job 999811)' and acao::text = 'update'), '1');
  perform public._t_igual('auditoria sem dado sensível: só as colunas da conclusão',
    (select array_to_string(campos_alterados, ',') from public.auditoria where tabela = 'job_etapa_partes'
       and registro_id = v_pa1::text and por = v_coord and contexto = 'trabalho: desfazer conclusão TRD (job 999811)'),
    'concluida_em,concluida_por');

  -- 5. Job "pronto para liberar": volta a não estar, e o comercial é avisado ------------------------------------------------
  update public.job_etapa_partes set concluida_em = now(), concluida_por = v_exec where id = v_pa1;
  update public.job_etapa_partes set concluida_em = now(), concluida_por = v_ext, iniciada_em = now() where id = v_pa2;
  update public.jobs set pronto_em = now(), pronto_por = v_coord where id = v_job;
  perform public._t_igual('job pronto', public._t_pronto(v_job), 'sim');
  -- a REV (seguinte) já concluída bloqueia: primeiro a etapa seguinte
  perform public._t_como('coordenacao');
  perform public._t_erra(format('select public.desfazer_conclusao(%L)', v_pa1),
    'A etapa seguinte (REV) já foi iniciada ou concluída. Não dá para desfazer esta conclusão.');
  reset role;
  perform public._t_igual('recusa não grava', public._t_estado(v_pa1) || '/' || public._t_pronto(v_job),
    'true|true|' || v_exec || '|-|false/sim');
  -- desfazendo a REV (última), o job deixa de estar pronto e o comercial é avisado
  perform public._t_como('coordenacao');
  perform public.desfazer_conclusao(v_pa2);
  reset role;
  perform public._t_igual('job deixa de estar pronto', public._t_pronto(v_job), 'nao');
  perform public._t_igual('o comercial é avisado quando o job estava pronto', public._t_avisos(v_com, v_pa2), '1');
  perform public._t_igual('o aviso diz que o job estava pronto',
    (select dados ->> 'jobPronto' from public.avisos where parte_id = v_pa2 and pessoa_id = v_com), 'true');
  -- REV externa sem login: nada para o executor externo (não tem perfil)
  perform public._t_igual('externo sem login não recebe', public._t_avisos(v_ext, v_pa2), '0');
  -- A REV reaberta continua iniciada: então a TRD não se desfaz (a etapa seguinte já começou)
  perform public._t_como('coordenacao');
  perform public._t_erra(format('select public.desfazer_conclusao(%L)', v_pa1), 'A etapa seguinte (REV) já foi iniciada');
  reset role;
  -- REV ainda não iniciada: a TRD pode
  update public.job_etapa_partes set iniciada_em = null where id = v_pa2;
  perform public._t_como('coordenacao');
  perform public.desfazer_conclusao(v_pa1);
  reset role;
  perform public._t_igual('REV só aberta não bloqueia', public._t_estado(v_pa1), 'false|true|-|-|false');

  -- 6. Pagamento ao tradutor ---------------------------------------------------------------------------------------------
  -- A REV é de um tradutor de fora (v_ext): concluída pela coordenação e paga.
  update public.job_etapa_partes set iniciada_em = now() - interval '1 hour', concluida_em = now(), concluida_por = v_coord
    where id = v_pa2;
  v_pag := gen_random_uuid();
  insert into public.pagamentos_fornecedores (id, fornecedor_id, valor, moeda, data) values (v_pag, v_ext, 10, 'BRL', current_date);
  insert into public.custos (job_id, parte_id, fornecedor_id, valor_calculado, valor_final, moeda, pagamento_id)
    values (v_job, v_pa2, v_ext, 10, 10, 'BRL', v_pag);
  perform public._t_como('coordenacao');
  perform public._t_erra(format('select public.desfazer_conclusao(%L)', v_pa2),
    'O pagamento desta parte já foi feito. Estorne o pagamento antes de desfazer a conclusão.');
  reset role;
  perform public._t_igual('pagamento: a parte continua concluída', public._t_estado(v_pa2), 'true|true|' || v_coord || '|-|false');
  perform public._t_igual('pagamento: o custo e o pagamento continuam',
    (select count(*)::text from public.custos where parte_id = v_pa2 and pagamento_id = v_pag), '1');
  -- estornado, libera; a linha do custo continua, pronta para o "a pagar" de novo
  update public.pagamentos_fornecedores set estornado_em = now(), estornado_por = v_coord, motivo_estorno = 'teste' where id = v_pag;
  perform public._t_como('coordenacao');
  perform public.desfazer_conclusao(v_pa2);
  reset role;
  perform public._t_igual('estornado libera', public._t_estado(v_pa2), 'false|true|-|-|false');
  perform public._t_igual('a linha do custo e o pagamento estornado continuam',
    (select count(*)::text from public.custos c join public.pagamentos_fornecedores p on p.id = c.pagamento_id
      where c.parte_id = v_pa2 and p.estornado_em is not null), '1');

  -- T-198: o pagamento adiantado (registrado antes da conclusão) não impede. O bloco se desfaz no fim.
  begin
    update public.job_etapa_partes set iniciada_em = now() - interval '1 hour', concluida_em = now(), concluida_por = v_coord
      where id = v_pa2;
    v_pag := gen_random_uuid();
    insert into public.pagamentos_fornecedores (id, fornecedor_id, valor, moeda, data, criado_em)
      values (v_pag, v_ext, 10, 'BRL', current_date, now() - interval '1 day');
    update public.custos set pagamento_id = v_pag where parte_id = v_pa2;
    perform public._t_como('coordenacao');
    perform public.desfazer_conclusao(v_pa2);
    reset role;
    perform public._t_igual('adiantado não impede', public._t_estado(v_pa2), 'false|true|-|-|false');
    perform public._t_igual('o pagamento adiantado continua em vigor',
      (select count(*)::text from public.custos c join public.pagamentos_fornecedores p on p.id = c.pagamento_id
        where c.parte_id = v_pa2 and p.estornado_em is null), '1');
    raise exception 'volta';
  exception when raise_exception then
    if sqlerrm <> 'volta' then raise; end if;
  end;

  -- 7. Por documento ------------------------------------------------------------------------------------------------------
  -- REV do documento 2 iniciada não bloqueia desfazer a TRD do documento 1.
  update public.job_etapa_partes set iniciada_em = now() where id = v_pe2;
  perform public._t_igual('o seguinte por documento (doc. 1) ainda não começou',
    coalesce(public.parte_seguinte_ja_comecou(v_pd1), 'nulo'), 'nulo');
  perform public._t_igual('o seguinte por documento (doc. 2) já começou', public.parte_seguinte_ja_comecou(v_pd2), 'REV');
  perform public._t_como('coordenacao');
  perform public.desfazer_conclusao(v_pd1);
  perform public._t_erra(format('select public.desfazer_conclusao(%L)', v_pd2), 'A etapa seguinte (REV) já foi iniciada');
  reset role;
  perform public._t_igual('doc. 1 reaberto', public._t_estado(v_pd1), 'false|true|-|-|false');
  perform public._t_igual('doc. 2 continua concluído', public._t_estado(v_pd2), 'true|true|' || v_coord || '|-|false');
  -- A REV do mesmo documento iniciada bloqueia.
  update public.job_etapa_partes set concluida_em = now(), concluida_por = v_coord where id = v_pd1;
  update public.job_etapa_partes set iniciada_em = now() where id = v_pe1;
  perform public._t_como('coordenacao');
  perform public._t_erra(format('select public.desfazer_conclusao(%L)', v_pd1), 'A etapa seguinte (REV) já foi iniciada');
  reset role;

  -- 8. REV com a FIN concluída junto ---------------------------------------------------------------------------------------
  update public.job_etapa_partes set iniciada_em = now() - interval '1 hour' where id = v_pr1;
  perform public._t_como('executor');
  perform public.concluir_parte(v_pr1);
  reset role;
  perform public._t_igual('REV concluída pelo executor', public._t_estado(v_pr1), 'true|true|' || v_exec || '|-|false');
  perform public._t_igual('a FIN concluiu junto', (select (concluida_em is not null)::text from public.job_etapa_partes where id = v_pr2), 'true');
  perform public._t_igual('as partes da FIN junto', coalesce(array_to_string(public.partes_fin_juntas(v_pr1), ','), ''), v_pr2::text);
  perform public._t_igual('a FIN junto não conta como etapa seguinte',
    coalesce(public.parte_seguinte_ja_comecou(v_pr1), 'nulo'), 'nulo');
  perform public._t_como('executor');
  perform public.desfazer_conclusao(v_pr1);
  reset role;
  perform public._t_igual('REV reaberta', public._t_estado(v_pr1), 'false|true|-|-|false');
  perform public._t_igual('FIN reaberta junto', (select (concluida_em is null)::text from public.job_etapa_partes where id = v_pr2), 'true');
  perform public._t_igual('FIN: um evento reabrir', public._t_eventos(v_pr2, 'reabrir'), '1');
  perform public._t_igual('REV: um evento reabrir', public._t_eventos(v_pr1, 'reabrir'), '1');
  -- FIN mexida depois (outro instante): recusa
  perform public._t_como('executor');
  perform public.concluir_parte(v_pr1);
  reset role;
  update public.job_etapa_partes set concluida_em = now() + interval '1 second' where id = v_pr2;
  perform public._t_igual('FIN mexida depois não é junta', coalesce(array_to_string(public.partes_fin_juntas(v_pr1), ','), ''), '');
  perform public._t_como('executor');
  perform public._t_erra(format('select public.desfazer_conclusao(%L)', v_pr1), 'A etapa seguinte (FIN) já foi iniciada ou concluída');
  reset role;
  -- FIN junto, mas já paga: recusa com a frase do pagamento
  update public.job_etapa_partes set concluida_em = (select concluida_em from public.job_etapa_partes where id = v_pr1),
    concluida_por = v_exec where id = v_pr2;
  v_pag := gen_random_uuid();
  insert into public.pagamentos_fornecedores (id, fornecedor_id, valor, moeda, data) values (v_pag, v_ext, 5, 'BRL', current_date);
  insert into public.custos (job_id, parte_id, fornecedor_id, valor_calculado, valor_final, moeda, pagamento_id)
    values ((v_jr ->> 'job')::uuid, v_pr2, v_ext, 5, 5, 'BRL', v_pag);
  perform public._t_como('coordenacao');
  perform public._t_erra(format('select public.desfazer_conclusao(%L)', v_pr1), 'O pagamento desta parte já foi feito.');
  reset role;
  -- T-198: a mesma FIN, paga antes da conclusão (adiantado), não impede. O bloco se desfaz no fim.
  begin
    update public.job_etapa_partes set concluida_em = now() + interval '1 hour' where id in (v_pr1, v_pr2);
    perform public._t_como('coordenacao');
    perform public.desfazer_conclusao(v_pr1);
    reset role;
    perform public._t_igual('adiantado da FIN junta não impede',
      (select count(*)::text from public.job_etapa_partes where id in (v_pr1, v_pr2) and concluida_em is null), '2');
    raise exception 'volta';
  exception when raise_exception then
    if sqlerrm <> 'volta' then raise; end if;
  end;

  -- 9. Job liberado, cancelado e desfeito -----------------------------------------------------------------------------------
  perform public._t_como('coordenacao');
  perform public._t_erra(format('select public.desfazer_conclusao(%L)', v_partes_mortas[1]), 'Este job já foi liberado ao cliente.');
  perform public._t_erra(format('select public.desfazer_conclusao(%L)', v_partes_mortas[2]), 'Este job foi cancelado.');
  perform public._t_erra(format('select public.desfazer_conclusao(%L)', v_partes_mortas[3]), 'Este job não está mais ativo.');
  reset role;
  perform public._t_como('executor');
  perform public._t_erra(format('select public.desfazer_conclusao(%L)', v_partes_mortas[1]), 'Este job já foi liberado ao cliente.');
  reset role;
  perform public._t_igual('nada mudou nos mortos',
    (select count(*)::text from public.job_etapa_partes where id = any (v_partes_mortas) and concluida_em is not null), '3');
  -- Job com nota emitida em vigor (job liberado e depois reaberto): recusa com a frase da nota
  update public.jobs set liberado_em = null where id = v_mortos[1];
  v_nota := gen_random_uuid();
  insert into public.documentos_fiscais (id, cliente_id, tipo, numero, emissao, valor, moeda)
    values (v_nota, v_cli, 'nf', 'T181-' || v_nota, current_date, 10, 'BRL');
  insert into public.documento_fiscal_jobs (documento_fiscal_id, job_id, valor, moeda)
    values (v_nota, v_mortos[1], 10, 'BRL');
  perform public._t_como('coordenacao');
  perform public._t_erra(format('select public.desfazer_conclusao(%L)', v_partes_mortas[1]),
    'Este job já tem nota emitida: não dá para desfazer a conclusão.');
  reset role;
  update public.documentos_fiscais set estornado_em = now(), estornado_por = v_coord, motivo_estorno = 'teste' where id = v_nota;
  perform public._t_como('coordenacao');
  perform public.desfazer_conclusao(v_partes_mortas[1]);
  reset role;
  perform public._t_igual('nota estornada libera', public._t_estado(v_partes_mortas[1]), 'false|true|-|-|false');

  -- 10. Etapa concluída "com erros" -----------------------------------------------------------------------------------------
  update public.job_etapas set com_erros = true where id = v_er1;
  update public.job_etapa_partes set concluida_em = now(), concluida_por = v_exec where id = v_pr1;
  perform public._t_como('coordenacao');
  perform public._t_erra(format('select public.desfazer_conclusao(%L)', v_pr1), 'Use "Desfazer correção" na janela do job.');
  reset role;
  update public.job_etapas set com_erros = false where id = v_er1;

  -- 11. Aprovação do pagamento marcada pelo consultor -------------------------------------------------------------------------
  update public.job_etapa_partes set iniciada_em = null where id = v_pa2;   -- a REV seguinte não começou
  update public.job_etapa_partes set concluida_em = now(), concluida_por = v_exec where id = v_pa1;
  insert into public.parte_aprovacoes_pagamento (parte_id, aprovada_em, aprovada_por) values (v_pa1, now(), v_com);
  perform public._t_como('executor');
  perform public._t_erra(format('select public.desfazer_conclusao(%L)', v_pa1),
    'O consultor já marcou que o cliente aprovou este serviço. Peça à coordenação.');
  reset role;
  perform public._t_igual('o executor não zera a marcação', (select (aprovada_em is not null)::text
    from public.parte_aprovacoes_pagamento where parte_id = v_pa1), 'true');
  perform public._t_como('coordenacao');
  perform public.desfazer_conclusao(v_pa1);
  reset role;
  perform public._t_igual('a coordenação desfaz e a marcação é zerada (a linha fica)',
    (select concat_ws('|', (aprovada_em is null)::text, (aprovada_por is null)::text)
       from public.parte_aprovacoes_pagamento where parte_id = v_pa1), 'true|true');
  perform public._t_igual('auditoria da marcação zerada',
    (select count(*)::text from public.auditoria where tabela = 'parte_aprovacoes_pagamento' and registro_id = v_pa1::text
       and acao::text = 'update' and por = v_coord and contexto like 'trabalho: desfazer conclusão TRD%'), '1');

  -- 12. Stand by: desfazer vale com o job parado ------------------------------------------------------------------------------
  update public.job_etapa_partes set concluida_em = now(), concluida_por = v_exec where id = v_pa1;
  insert into public.standby_periodos (job_id, inicio, motivo) values (v_job, current_date, 'teste');
  perform public._t_como('coordenacao');
  perform public.desfazer_conclusao(v_pa1);
  reset role;
  perform public._t_igual('desfeita com o job em stand by', public._t_estado(v_pa1), 'false|true|-|-|false');
  update public.standby_periodos set fim = inicio, dias_uteis_parados = 0 where job_id = v_job and fim is null;

  -- 13. Palavras: voltam a vazio na parte; as já passadas adiante ficam (R6) ----------------------------------------------------
  perform public._t_como('executor');
  perform public.concluir_parte(v_pp1, 500);
  reset role;
  perform public._t_igual('PR SIM concluída com o total', public._t_estado(v_pp1), 'true|true|' || v_exec || '|500|false');
  perform public._t_igual('a TRD recebeu as palavras', (select palavras::text from public.job_etapa_partes where id = v_pp2), '500');
  perform public._t_como('executor');
  perform public.desfazer_conclusao(v_pp1);
  reset role;
  perform public._t_igual('PR SIM reaberta sem total', public._t_estado(v_pp1), 'false|true|-|-|false');
  perform public._t_igual('as palavras já passadas à TRD não voltam', (select palavras::text from public.job_etapa_partes where id = v_pp2), '500');
  -- Concluída direto pela coordenação, sem início: volta a "não iniciada" (R4).
  update public.job_etapa_partes set iniciada_em = null, concluida_em = now() - interval '2 days', concluida_por = v_coord where id = v_pp1;
  perform public._t_como('coordenacao');
  perform public.desfazer_conclusao(v_pp1);
  reset role;
  perform public._t_igual('concluída direto, sem início: volta a "não iniciada"', public._t_estado(v_pp1), 'false|false|-|-|false');

  -- 14. Nenhum aviso antigo foi alterado --------------------------------------------------------------------------------------
  perform public._t_igual('avisos "concluído" antigos intactos (nenhum apagado nem alterado)',
    (select count(*)::text from public.avisos where id = any (v_ids_av)) || '|' || public._t_soma_avisos(v_ids_av), v_avisos_antes);

  -- 15. Parte inexistente --------------------------------------------------------------------------------------------------
  perform public._t_como('coordenacao');
  perform public._t_erra(format('select public.desfazer_conclusao(%L)', gen_random_uuid()), 'Parte não encontrada.');
  reset role;
end
$teste$;

select 'tudo certo' as resultado;

rollback;
