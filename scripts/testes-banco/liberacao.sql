-- Teste de comportamento da liberação do job (T-84, parte B; T-156 e T-164: atendido por e ausência por período) contra a
-- HOMOLOGAÇÃO.
-- Tudo roda numa transação que termina em ROLLBACK: nada fica gravado.
--
--   npx supabase db query --remote=yunoqldzhsbqcoqgvmji -f scripts/testes-banco/liberacao.sql
--
-- Usa as pessoas de teste `rls:*` (npm run rls:preparar). Cria como dono do banco clientes, um fornecedor externo,
-- orçamentos e jobs, e confere: privilégios, perfis, cada recusa, quem libera (D1), aviso "pronto" e "faturar" (R9),
-- stand by encerrado sem mexer nos prazos, reabrir, o "Atendido por" e a ausência por período do comercial (T-156, T-164;
-- consultora do orçamento NÃO basta), o "disponível" desfeito por serviço reaberto ou novo (R11) e a
-- recusa de desfazer a aprovação com lançamento financeiro (R12). Se algo estiver errado, o script para com
-- "FALHOU: ..."; se tudo passar, devolve "tudo certo".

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
-- Marcos do job, lidos como dono do banco: "pronto liberado".
create function public._t_marcos(p_job uuid) returns text language sql security definer set search_path = public as $$
  select concat_ws(' ', (pronto_em is not null)::text, (liberado_em is not null)::text) from public.jobs where id = p_job
$$;
create function public._t_avisos(p_job uuid, p_tipo text, p_pessoa uuid) returns text
language sql security definer set search_path = public as $$
  select count(*)::text from public.avisos where job_id = p_job and tipo::text = p_tipo and pessoa_id = p_pessoa
$$;
create function public._t_texto_faturar(p_job uuid, p_pessoa uuid) returns text
language sql security definer set search_path = public as $$
  select coalesce(string_agg(texto, '|'), '-') from public.avisos
  where job_id = p_job and tipo = 'faturar' and pessoa_id = p_pessoa
$$;
grant execute on function public._t_uid(text), public._t_como(text), public._t_erra(text, text),
  public._t_igual(text, text, text), public._t_marcos(uuid), public._t_avisos(uuid, text, uuid),
  public._t_texto_faturar(uuid, uuid) to public;

-- Job num orçamento novo, em reais, com uma TRD de uma parte do fornecedor (concluída ou não). p_etapa = false: job sem
-- etapas (interpretação). A cópia congelada leva só o que a liberação e o financeiro leem.
create function public._t_job(
  p_numero integer, p_cli uuid, p_consultor uuid, p_exec uuid, p_concluida boolean default true,
  p_etapa boolean default true, p_condicao text default 'd30', p_doc text default 'nf', p_tipo text default 'pj',
  p_valor text default '250.00', p_previa boolean default false
) returns uuid language plpgsql as $$
declare
  v_orc uuid := gen_random_uuid(); v_op uuid := gen_random_uuid(); v_it uuid := gen_random_uuid();
  v_de uuid := gen_random_uuid(); v_job uuid := gen_random_uuid(); v_e uuid := gen_random_uuid();
begin
  insert into public.orcamentos (id, numero_legado, cliente_id, moeda, consultor_id, previa)
    values (v_orc, 'T84-' || v_orc, p_cli, 'BRL', p_consultor, p_previa);
  insert into public.orcamento_opcoes (id, orcamento_id, moeda, numero) values (v_op, v_orc, 'BRL', 1);
  insert into public.orcamento_itens (id, opcao_id, moeda, ordem, servico) values (v_it, v_op, 'BRL', 0, 'simples');
  insert into public.orcamento_item_destinos (id, item_id, moeda, ordem, preco_unitario) values (v_de, v_it, 'BRL', 0, 0.1);
  insert into public.jobs (id, orcamento_id, opcao_id, numero, orcamento_aprovado) values (
    v_job, v_orc, v_op, p_numero,
    jsonb_build_object('moeda', 'BRL', 'valor', p_valor,
      'orcamento', jsonb_build_object('condicao_pagamento', p_condicao, 'documento_fiscal', p_doc),
      'cliente', jsonb_build_object('tipo', p_tipo))
  );
  if p_etapa then
    insert into public.job_etapas (id, job_id, item_id, destino_id, cadeia, ordem, etapa_cod)
      values (v_e, v_job, v_it, v_de, 1, 1, 'TRD');
    insert into public.job_etapa_partes (etapa_id, numero, executor_id, concluida_em)
      values (v_e, 1, p_exec, case when p_concluida then now() end);
  end if;
  return v_job;
end $$;

do $teste$
declare
  v_coord uuid;  v_com uuid;  v_exec uuid;  v_ext uuid;  v_fin uuid;
  v_cli2 uuid := gen_random_uuid();
  v_cli uuid := gen_random_uuid();
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  v_a uuid;  v_b uuid;  v_s uuid;  v_p uuid;  v_stb uuid;  v_j uuid;
  v_parte uuid;  v_etapa uuid;  v_nota uuid;  v_rec uuid;  v_pag uuid;
  v_per uuid;  v_k uuid;
  v_r jsonb;
  v_txt text;
  v_f text;
  v_n integer := 998400;
  r record;
begin
  select id into v_coord from public.pessoas where id_legado = 'rls:coordenacao';
  select id into v_com from public.pessoas where id_legado = 'rls:comercial';
  select id into v_exec from public.pessoas where id_legado = 'rls:executor';
  select id into v_fin from public.pessoas where id_legado = 'rls:financeiro';
  if v_coord is null or v_com is null or v_exec is null then
    raise exception 'FALHOU: pessoas de teste rls:* ausentes (npm run rls:preparar)';
  end if;

  -- 0. Privilégios ---------------------------------------------------------------------------------------------------
  foreach v_f in array array['public.marcar_disponivel_para_liberar(uuid)', 'public.liberar_job(uuid, integer)',
      'public.reabrir_job(uuid)', 'public.definir_ausencia(uuid, date, date)'] loop
    perform public._t_igual('authenticated executa ' || v_f, has_function_privilege('authenticated', v_f, 'execute')::text, 'true');
    perform public._t_igual('anon não executa ' || v_f, has_function_privilege('anon', v_f, 'execute')::text, 'false');
    perform public._t_igual('service_role não executa ' || v_f, has_function_privilege('service_role', v_f, 'execute')::text, 'false');
  end loop;
  foreach v_f in array array['public.job_e_da_coordenadora(uuid, uuid)', 'public.job_tem_servico_aberto(uuid)',
      'public.job_aguarda_documento_final(uuid)', 'public.job_perde_o_disponivel()'] loop
    perform public._t_igual('interna sem grant: ' || v_f, (has_function_privilege('authenticated', v_f, 'execute')
      or has_function_privilege('anon', v_f, 'execute') or has_function_privilege('service_role', v_f, 'execute'))::text, 'false');
  end loop;

  insert into public.clientes (id, nome, tipo) values (v_cli, 'T84 Cliente', 'pj');
  -- Cliente 2 é "atendido por" a coordenadora (T-164: só o cliente marcado como dela é dela); o cliente do resto do teste
  -- não tem atendente.
  insert into public.clientes (id, nome, tipo, atendente_id) values (v_cli2, 'T156 Cliente da coordenadora', 'pj', v_coord);
  insert into public.pessoas (nome, tipo, funcao) values ('T84 Fornecedor', 'EXT', 'Tradutor externo')
    returning id into v_ext;

  -- 1. Marcar disponível ---------------------------------------------------------------------------------------------
  -- A: consultor comercial, uma parte aberta. B: cliente atendido por a coordenadora (D1, T-164).
  v_a := public._t_job(v_n + 1, v_cli, v_com, v_ext, false);
  v_b := public._t_job(v_n + 2, v_cli2, v_com, v_ext, true, true, 'd30', 'invoice');

  foreach v_txt in array array['comercial', 'financeiro', 'executor', 'inativo'] loop
    perform public._t_como(v_txt);
    perform public._t_erra(format('select public.marcar_disponivel_para_liberar(%L)', v_b), '[42501]');
    reset role;
  end loop;
  perform public._t_como('coordenacao');
  perform public._t_erra(format('select public.marcar_disponivel_para_liberar(%L)', v_a),
    'Ainda há serviços em aberto neste job.');
  perform public._t_erra(format('select public.liberar_job(%L)', v_b), 'ainda não marcou');
  reset role;
  perform public._t_como('comercial');
  perform public._t_erra(format('select public.liberar_job(%L)', v_b), 'ainda não marcou');
  perform public._t_erra(format('select public.reabrir_job(%L)', v_b), 'Este job não está liberado.');
  reset role;

  update public.job_etapa_partes p set concluida_em = now()
  from public.job_etapas e where e.id = p.etapa_id and e.job_id = v_a;
  perform public._t_como('coordenacao');
  v_r := public.marcar_disponivel_para_liberar(v_a);
  perform public._t_igual('A marcado', (v_r ->> 'marcado') || ' ' || public._t_marcos(v_a), 'true true false');
  v_r := public.marcar_disponivel_para_liberar(v_a);
  perform public._t_igual('A repetido não grava', (v_r ->> 'marcado') || ' ' || (v_r ->> 'avisos_criados'), 'false 0');
  reset role;
  perform public._t_igual('A: um aviso pronto ao comercial', public._t_avisos(v_a, 'pronto', v_com), '1');
  perform public._t_igual('A: nenhum à coordenadora (job não é dela)', public._t_avisos(v_a, 'pronto', v_coord), '0');
  perform public._t_igual('A: quem marcou', (select (pronto_por = v_coord)::text from public.jobs where id = v_a), 'true');

  perform public._t_como('coordenacao');
  perform public.marcar_disponivel_para_liberar(v_b);
  reset role;
  perform public._t_igual('B: pronto à coordenadora, no job dela', public._t_avisos(v_b, 'pronto', v_coord), '1');
  perform public._t_igual('B: pronto ao comercial', public._t_avisos(v_b, 'pronto', v_com), '1');

  -- 2. Liberar (A pelo comercial) e reabrir ---------------------------------------------------------------------------
  perform public._t_como('coordenacao');
  perform public._t_erra(format('select public.liberar_job(%L)', v_a), 'só libera os jobs dos próprios clientes');
  reset role;
  foreach v_txt in array array['financeiro', 'executor', 'inativo'] loop
    perform public._t_como(v_txt);
    perform public._t_erra(format('select public.liberar_job(%L)', v_a), '[42501]');
    perform public._t_erra(format('select public.reabrir_job(%L)', v_a), '[42501]');
    reset role;
  end loop;

  perform public._t_como('comercial');
  v_r := public.liberar_job(v_a);
  perform public._t_igual('A liberado', public._t_marcos(v_a) || ' ' || (v_r ->> 'aviso_faturar'),
    'true true Liberado ao cliente: emitir nota fiscal');
  perform public._t_erra(format('select public.liberar_job(%L)', v_a), 'já foi liberado');
  reset role;
  perform public._t_igual('A: faturar ao comercial, mesmo sendo quem liberou', public._t_texto_faturar(v_a, v_com),
    'Liberado ao cliente: emitir nota fiscal');
  perform public._t_igual('A: nenhum faturar à coordenação', public._t_avisos(v_a, 'faturar', v_coord), '0');
  perform public._t_igual('A: avisos pronto lidos',
    (select count(*)::text from public.avisos where job_id = v_a and tipo = 'pronto' and lido_em is null), '0');
  perform public._t_igual('A: quem liberou', (select (liberado_por = v_com)::text from public.jobs where id = v_a), 'true');
  perform public._t_como('coordenacao');
  perform public._t_erra(format('select public.marcar_disponivel_para_liberar(%L)', v_a), 'já foi liberado');
  reset role;

  perform public._t_como('comercial');
  perform public.reabrir_job(v_a);
  reset role;
  perform public._t_igual('A reaberto mantém o disponível', public._t_marcos(v_a), 'true false');
  perform public._t_como('comercial');
  v_r := public.liberar_job(v_a);
  reset role;
  perform public._t_igual('A liberado de novo não repete o faturar',
    public._t_avisos(v_a, 'faturar', v_com) || ' ' || coalesce(v_r ->> 'aviso_faturar', '-'), '1 -');

  -- B pela coordenadora (job dela), invoice; ela também reabre. Com um pedido de prazo ao cliente pendente (T-74): liberar o encerra.
  insert into public.prazo_historico (job_id, campo, de_data, para_data, motivo, origem, situacao, solicitado_por)
    values (v_b, 'cliente', null, v_hoje + 30, 'pedido de teste', 'pedido', 'pendente', v_coord);
  perform public._t_como('coordenacao');
  v_r := public.liberar_job(v_b);
  perform public._t_igual('B: invoice', v_r ->> 'aviso_faturar', 'Liberado ao cliente: emitir invoice');
  perform public.reabrir_job(v_b);
  perform public._t_igual('B reaberto', public._t_marcos(v_b), 'true false');
  reset role;
  perform public._t_igual('B: liberar encerra o pedido de prazo pendente (sem aviso)', (select concat_ws('|', situacao, motivo_resposta,
      (respondido_por = v_coord)::text, (respondido_em is not null)::text,
      (select count(*) from public.avisos a where a.job_id = v_b and a.tipo in ('prazo_pedido', 'prazo_resposta')))
    from public.prazo_historico where job_id = v_b and origem = 'pedido'), 'recusado|Job liberado.|true|true|0');

  -- 3. Aviso "faturar" (R9) --------------------------------------------------------------------------------------------
  for r in
    select * from (values
      (11, 'mensal', 'nf', 'pj', '250.00', 'Liberado ao cliente: entra na nota do mês'),
      (12, 'avista', 'nf', 'pj', '250.00', '-'),
      (13, 'd30', 'nf', 'pf', '250.00', '-'),
      (14, 'd30', 'sem', 'pj', '250.00', '-'),
      (15, 'd30', 'nf', 'pj', '0.00', '-'),
      (16, null, 'nf', 'agencia', '250.00', 'Liberado ao cliente: emitir nota fiscal')
    ) as x(n, condicao, doc, tipo, valor, esperado)
  loop
    v_j := public._t_job(v_n + r.n, v_cli, v_com, v_ext, true, true, r.condicao, r.doc, r.tipo, r.valor);
    perform public._t_como('coordenacao');
    perform public.marcar_disponivel_para_liberar(v_j);
    reset role;
    perform public._t_como('comercial');
    perform public.liberar_job(v_j);
    reset role;
    perform public._t_igual('faturar caso ' || r.n, public._t_texto_faturar(v_j, v_com), r.esperado);
  end loop;

  -- Nota já emitida: sem aviso; nota estornada não conta.
  for r in select * from (values (17, false, '-'), (18, true, 'Liberado ao cliente: emitir nota fiscal'))
    as x(n, estornada, esperado)
  loop
    v_j := public._t_job(v_n + r.n, v_cli, v_com, v_ext);
    insert into public.documentos_fiscais (cliente_id, tipo, numero, emissao, valor, moeda)
      values (v_cli, 'nf', 'T84-' || r.n, v_hoje, 250, 'BRL') returning id into v_nota;
    insert into public.documento_fiscal_jobs (documento_fiscal_id, job_id, valor, moeda) values (v_nota, v_j, 250, 'BRL');
    if r.estornada then
      update public.documentos_fiscais set estornado_em = now(), estornado_por = v_coord, motivo_estorno = 'teste'
      where id = v_nota;
    end if;
    perform public._t_como('coordenacao');
    perform public.marcar_disponivel_para_liberar(v_j);
    reset role;
    perform public._t_como('comercial');
    perform public.liberar_job(v_j);
    reset role;
    perform public._t_igual('faturar com nota, caso ' || r.n, public._t_texto_faturar(v_j, v_com), r.esperado);
  end loop;

  -- 4. Job sem etapas ("Realizado") e orçamento prévio (R3, R6) --------------------------------------------------------
  v_s := public._t_job(v_n + 21, v_cli, v_com, v_ext, true, false);
  v_p := public._t_job(v_n + 22, v_cli, v_com, v_ext, true, true, 'd30', 'nf', 'pj', '250.00', true);
  perform public._t_como('coordenacao');
  perform public.marcar_disponivel_para_liberar(v_s);
  perform public.marcar_disponivel_para_liberar(v_p);
  reset role;
  perform public._t_igual('sem etapas marcado', public._t_marcos(v_s), 'true false');
  perform public._t_igual('prévia: o aviso leva a pendência do documento final',
    (select dados ->> 'documento_final_pendente' from public.avisos where job_id = v_p and pessoa_id = v_com), 'true');
  perform public._t_igual('job comum: aviso sem a pendência',
    (select dados::text from public.avisos where job_id = v_s and pessoa_id = v_com), '{}');
  perform public._t_como('comercial');
  perform public._t_erra(format('select public.liberar_job(%L)', v_p), 'Aguardando o documento final');
  perform public.liberar_job(v_s);
  reset role;
  update public.jobs set documento_final_recebido_em = now() where id = v_p;
  perform public._t_como('comercial');
  perform public.liberar_job(v_p);
  reset role;
  perform public._t_igual('prévia com documento final libera', public._t_marcos(v_p), 'true true');

  -- 5. Stand by (D4): marca e libera; a parada termina sem mexer nos prazos ---------------------------------------------
  v_stb := public._t_job(v_n + 31, v_cli, v_com, v_ext);
  update public.jobs set prazo = v_hoje + 5, prazo_cliente = v_hoje + 7 where id = v_stb;
  insert into public.standby_periodos (job_id, inicio, motivo) values (v_stb, v_hoje - 4, 'teste')
    returning id into v_per;
  perform public._t_como('coordenacao');
  perform public.marcar_disponivel_para_liberar(v_stb);
  reset role;
  perform public._t_como('comercial');
  perform public._t_erra(format('select public.liberar_job(%L)', v_stb), 'informe os dias úteis parados');
  perform public._t_erra(format('select public.liberar_job(%L, -1)', v_stb), 'Dados inválidos (stand by).');
  perform public._t_erra(format('select public.liberar_job(%L, 5)', v_stb), 'Dados inválidos (stand by).');
  v_r := public.liberar_job(v_stb, 2);
  reset role;
  perform public._t_igual('stand by encerrado', v_r ->> 'standby_encerrado', 'true');
  perform public._t_igual('período fechado hoje, sem adiamento aplicado',
    (select concat_ws(' ', (fim = v_hoje)::text, dias_uteis_parados, (encerrado_por = v_com)::text,
       (prorrogacao_aplicada_em is null)::text) from public.standby_periodos where id = v_per), 'true 2 true true');
  perform public._t_igual('prazos iguais',
    (select concat_ws(' ', (prazo = v_hoje + 5)::text, (prazo_cliente = v_hoje + 7)::text) from public.jobs where id = v_stb),
    'true true');

  -- 6. O "disponível" se desfaz quando volta a haver serviço aberto (R11) ------------------------------------------------
  v_j := public._t_job(v_n + 41, v_cli, v_com, v_ext);
  select p.id, p.etapa_id into v_parte, v_etapa
  from public.job_etapa_partes p join public.job_etapas e on e.id = p.etapa_id where e.job_id = v_j;
  perform public._t_como('coordenacao');
  perform public.marcar_disponivel_para_liberar(v_j);
  perform public.reabrir_parte(v_parte);
  reset role;
  perform public._t_igual('reabrir a parte desfaz', public._t_marcos(v_j), 'false false');
  perform public._t_como('comercial');
  perform public._t_erra(format('select public.liberar_job(%L)', v_j), 'ainda não marcou');
  reset role;
  update public.job_etapa_partes set concluida_em = now() where id = v_parte;
  perform public._t_como('coordenacao');
  perform public.marcar_disponivel_para_liberar(v_j);
  reset role;
  insert into public.job_etapa_partes (etapa_id, numero, executor_id) values (v_etapa, 2, v_ext);
  perform public._t_igual('parte nova aberta desfaz', public._t_marcos(v_j), 'false false');

  -- Job sem etapas que ganha uma etapa.
  v_j := public._t_job(v_n + 42, v_cli, v_com, v_ext, true, false);
  perform public._t_como('coordenacao');
  perform public.marcar_disponivel_para_liberar(v_j);
  reset role;
  v_etapa := gen_random_uuid();
  insert into public.job_etapas (id, job_id, item_id, destino_id, cadeia, ordem, etapa_cod)
  select v_etapa, v_j, i.id, d.id, 1, 1, 'TRD'
  from public.jobs j
  join public.orcamento_itens i on i.opcao_id = j.opcao_id
  join public.orcamento_item_destinos d on d.item_id = i.id
  where j.id = v_j;
  insert into public.job_etapa_partes (etapa_id, numero, executor_id) values (v_etapa, 1, v_ext);
  perform public._t_igual('etapa acrescentada desfaz', public._t_marcos(v_j), 'false false');

  -- 7. Cancelado e aprovação desfeita ------------------------------------------------------------------------------------
  v_j := public._t_job(v_n + 51, v_cli2, v_com, v_ext);
  update public.jobs set pronto_em = now(), pronto_por = v_coord, cancelado_em = now() where id = v_j;
  perform public._t_como('coordenacao');
  perform public._t_erra(format('select public.marcar_disponivel_para_liberar(%L)', v_j), 'Este job foi cancelado.');
  perform public._t_erra(format('select public.liberar_job(%L)', v_j), 'Este job foi cancelado.');
  perform public._t_erra(format('select public.reabrir_job(%L)', v_j), 'Este job foi cancelado.');
  reset role;
  v_j := public._t_job(v_n + 52, v_cli2, v_com, v_ext, false);
  insert into public.prazo_historico (job_id, campo, de_data, para_data, motivo, origem, situacao, solicitado_por)
    values (v_j, 'cliente', null, v_hoje + 30, 'pedido de teste', 'pedido', 'pendente', v_coord);
  perform public._t_como('coordenacao');
  perform public.desfazer_aprovacao(v_j);
  perform public._t_igual('desfazer a aprovação encerra o pedido de prazo pendente', (select concat_ws('|', situacao, motivo_resposta,
      (respondido_por = v_coord)::text) from public.prazo_historico where job_id = v_j and origem = 'pedido'), 'recusado|Aprovação desfeita.|true');
  perform public._t_erra(format('select public.marcar_disponivel_para_liberar(%L)', v_j), 'não está mais ativo');
  perform public._t_erra(format('select public.liberar_job(%L)', v_j), 'não está mais ativo');
  perform public._t_erra(format('select public.reabrir_job(%L)', v_j), 'não está mais ativo');
  reset role;

  -- 8. Desfazer a aprovação com lançamento financeiro (R12) --------------------------------------------------------------
  v_txt := 'Este job já tem lançamento financeiro: estorne antes de desfazer a aprovação.';
  -- recebimento
  v_j := public._t_job(v_n + 61, v_cli, v_com, v_ext, false);
  insert into public.recebimentos (job_id, valor, moeda, data, forma_pagamento)
    values (v_j, 10, 'BRL', v_hoje, 'boleto') returning id into v_rec;
  perform public._t_como('coordenacao');
  perform public._t_erra(format('select public.desfazer_aprovacao(%L)', v_j), v_txt);
  reset role;
  update public.recebimentos set estornado_em = now(), estornado_por = v_coord, motivo_estorno = 'teste' where id = v_rec;
  perform public._t_como('coordenacao');
  perform public.desfazer_aprovacao(v_j);
  reset role;
  -- nota
  v_j := public._t_job(v_n + 62, v_cli, v_com, v_ext, false);
  insert into public.documentos_fiscais (cliente_id, tipo, numero, emissao, valor, moeda)
    values (v_cli, 'nf', 'T84-62', v_hoje, 250, 'BRL') returning id into v_nota;
  insert into public.documento_fiscal_jobs (documento_fiscal_id, job_id, valor, moeda) values (v_nota, v_j, 250, 'BRL');
  perform public._t_como('coordenacao');
  perform public._t_erra(format('select public.desfazer_aprovacao(%L)', v_j), v_txt);
  reset role;
  update public.documentos_fiscais set estornado_em = now(), estornado_por = v_coord, motivo_estorno = 'teste'
  where id = v_nota;
  perform public._t_como('coordenacao');
  perform public.desfazer_aprovacao(v_j);
  reset role;
  -- custo pago
  v_j := public._t_job(v_n + 63, v_cli, v_com, v_ext, false);
  select p.id into v_parte
  from public.job_etapa_partes p join public.job_etapas e on e.id = p.etapa_id where e.job_id = v_j;
  insert into public.pagamentos_fornecedores (fornecedor_id, valor, moeda, data)
    values (v_ext, 50, 'BRL', v_hoje) returning id into v_pag;
  insert into public.custos (job_id, parte_id, fornecedor_id, valor_manual, valor_final, moeda, pagamento_id)
    values (v_j, v_parte, v_ext, 50, 50, 'BRL', v_pag);
  perform public._t_como('coordenacao');
  perform public._t_erra(format('select public.desfazer_aprovacao(%L)', v_j), v_txt);
  reset role;
  update public.pagamentos_fornecedores set estornado_em = now(), estornado_por = v_coord, motivo_estorno = 'teste'
  where id = v_pag;
  perform public._t_como('coordenacao');
  perform public.desfazer_aprovacao(v_j);
  reset role;
  -- custo ainda não pago não impede
  v_j := public._t_job(v_n + 64, v_cli, v_com, v_ext, false);
  insert into public.custos (job_id, parte_id, fornecedor_id, valor_manual, valor_final, moeda)
  select v_j, p.id, v_ext, 0, 0, 'BRL'
  from public.job_etapa_partes p join public.job_etapas e on e.id = p.etapa_id where e.job_id = v_j;
  perform public._t_como('coordenacao');
  perform public.desfazer_aprovacao(v_j);
  reset role;
  perform public._t_igual('desfeito', (select (aprovacao_desfeita_em is not null)::text from public.jobs where id = v_j), 'true');

  -- 8b. Cliente atendido por e ausência por período do comercial (T-156, T-164) ----------------------------------------
  -- (b) cliente dela, consultor comercial: aviso "pronto" a ela e a liberação, só depois do clique.
  v_j := public._t_job(v_n + 71, v_cli2, v_com, v_ext);
  perform public._t_como('coordenacao');
  perform public._t_erra(format('select public.liberar_job(%L)', v_j), 'ainda não marcou');
  perform public.marcar_disponivel_para_liberar(v_j);
  reset role;
  perform public._t_igual('cliente dela: pronto à coordenadora', public._t_avisos(v_j, 'pronto', v_coord), '1');
  perform public._t_igual('cliente dela: pronto ao comercial', public._t_avisos(v_j, 'pronto', v_com), '1');
  perform public._t_como('coordenacao');
  perform public.liberar_job(v_j);
  reset role;
  perform public._t_igual('cliente dela: coordenação libera', public._t_marcos(v_j), 'true true');

  -- O caso do comercial presente continua recusando (cliente sem atendente, consultor comercial).
  v_j := public._t_job(v_n + 72, v_cli, v_com, v_ext);
  perform public._t_como('coordenacao');
  perform public.marcar_disponivel_para_liberar(v_j);
  perform public._t_erra(format('select public.liberar_job(%L)', v_j), 'só libera os jobs dos próprios clientes');
  reset role;
  perform public._t_igual('comercial presente: sem aviso pronto à coordenadora', public._t_avisos(v_j, 'pronto', v_coord), '0');

  -- T-164: ser a consultora do orçamento NÃO basta. Cliente sem atendente, orçamento feito por ela: não é dela liberar e
  -- ela não recebe o aviso "pronto" (o comercial recebe).
  v_k := public._t_job(v_n + 78, v_cli, v_coord, v_ext);
  perform public._t_como('coordenacao');
  perform public.marcar_disponivel_para_liberar(v_k);
  perform public._t_erra(format('select public.liberar_job(%L)', v_k), 'só libera os jobs dos próprios clientes');
  perform public._t_erra(format('select public.reabrir_job(%L)', v_k), 'Este job não está liberado.');
  reset role;
  perform public._t_igual('consultora de cliente que não é dela: sem aviso pronto', public._t_avisos(v_k, 'pronto', v_coord), '0');
  perform public._t_igual('consultora de cliente que não é dela: não é da coordenadora', public.job_e_da_coordenadora(v_k, v_coord)::text, 'false');
  perform public._t_como('comercial');
  perform public.liberar_job(v_k);
  reset role;
  perform public._t_igual('consultora de cliente que não é dela: o comercial libera', public._t_marcos(v_k), 'true true');

  -- (c) comercial ausente: quem marca, recusas, marcar e retirar.
  foreach v_txt in array array['comercial', 'financeiro', 'executor', 'inativo'] loop
    perform public._t_como(v_txt);
    perform public._t_erra(format('select public.definir_ausencia(%L, %L, %L)', v_com, v_hoje, v_hoje + 5), '[42501]');
    reset role;
  end loop;
  perform public._t_como('coordenacao');
  perform public._t_erra(format('select public.definir_ausencia(%L, %L, %L)', gen_random_uuid(), v_hoje, v_hoje + 1),
    'Pessoa não encontrada.');
  perform public._t_erra(format('select public.definir_ausencia(%L, %L, null)', v_com, v_hoje),
    'Informe o primeiro e o último dia da ausência.');
  perform public._t_erra(format('select public.definir_ausencia(%L, null, %L)', v_com, v_hoje),
    'Informe o primeiro e o último dia da ausência.');
  perform public._t_erra(format('select public.definir_ausencia(%L, %L, %L)', v_com, v_hoje + 5, v_hoje),
    'não pode vir antes do primeiro');
  perform public._t_erra(format('select public.definir_ausencia(%L, %L, %L)', v_com, v_hoje - 5, v_hoje - 1),
    'não pode estar no passado');
  -- Quem não é da equipe interna ativa não ganha ausência.
  perform public._t_erra(format('select public.definir_ausencia(%L, %L, %L)', v_ext, v_hoje, v_hoje + 5),
    'Só se marca ausência de quem é da equipe interna e está ativo.');
  -- Qualquer funcionário interno ativo pode ter ausência (férias), de qualquer perfil; retirar vale e repetir não grava.
  foreach v_per in array array[v_coord, v_exec] loop
    v_r := public.definir_ausencia(v_per, v_hoje + 10, v_hoje + 12);
    perform public._t_igual('ausência de outro perfil marcada', (v_r ->> 'ausente_de') || ' ' || (v_r ->> 'mudou'),
      (v_hoje + 10)::text || ' true');
    v_r := public.definir_ausencia(v_per, null, null);
    perform public._t_igual('ausência de outro perfil retirada', (v_r ->> 'mudou') || ' ' || coalesce(v_r ->> 'ausente_de', '-'), 'true -');
  end loop;

  -- Período no futuro: ainda não vale. O job 72 (comercial presente) segue recusado.
  v_r := public.definir_ausencia(v_com, v_hoje + 3, v_hoje + 7);
  perform public._t_igual('ausência futura marcada', (v_r ->> 'ausente_de') || ' ' || (v_r ->> 'ausente_ate') || ' ' || (v_r ->> 'mudou'),
    (v_hoje + 3)::text || ' ' || (v_hoje + 7)::text || ' true');
  v_r := public.definir_ausencia(v_com, v_hoje + 3, v_hoje + 7);
  perform public._t_igual('o mesmo período de novo não muda', v_r ->> 'mudou', 'false');
  perform public._t_erra(format('select public.liberar_job(%L)', v_j), 'só libera os jobs dos próprios clientes');
  reset role;
  perform public._t_igual('ausência gravada', (select ausente_de::text || ' ' || ausente_ate::text from public.pessoas where id = v_com),
    (v_hoje + 3)::text || ' ' || (v_hoje + 7)::text);
  perform public._t_igual('ausência auditada',
    (select (count(*) > 0)::text from public.auditoria where contexto like 'equipe: ausência marcada%'), 'true');

  -- Período que já acabou: não vale (o dia de São Paulo passou do último dia).
  update public.pessoas set ausente_de = v_hoje - 10, ausente_ate = v_hoje - 1 where id = v_com;
  perform public._t_como('coordenacao');
  perform public._t_erra(format('select public.liberar_job(%L)', v_j), 'só libera os jobs dos próprios clientes');
  reset role;
  perform public._t_igual('ausência encerrada: não é da coordenadora', public.job_e_da_coordenadora(v_j, v_coord)::text, 'false');

  -- Hoje é o último dia (inclusive): vale. O job 72 (comercial presente na hora do clique) passa a ser da coordenadora.
  update public.pessoas set ausente_de = v_hoje - 3, ausente_ate = v_hoje where id = v_com;
  perform public._t_como('coordenacao');
  perform public.liberar_job(v_j);
  reset role;
  perform public._t_igual('comercial ausente (último dia): coordenação libera', public._t_marcos(v_j), 'true true');

  -- Hoje é o primeiro dia (inclusive): vale. O aviso "pronto" vai também à coordenadora, e o comercial segue liberando.
  perform public._t_como('coordenacao');
  v_r := public.definir_ausencia(v_com, v_hoje, v_hoje + 14);
  reset role;
  perform public._t_igual('ausência em andamento marcada', v_r ->> 'mudou', 'true');
  v_j := public._t_job(v_n + 73, v_cli, v_com, v_ext);
  perform public._t_como('coordenacao');
  perform public.marcar_disponivel_para_liberar(v_j);
  reset role;
  perform public._t_igual('comercial ausente: pronto à coordenadora', public._t_avisos(v_j, 'pronto', v_coord), '1');
  perform public._t_como('comercial');
  perform public.liberar_job(v_j);
  reset role;
  perform public._t_igual('comercial ausente ainda libera', public._t_marcos(v_j), 'true true');

  -- Ausência retirada: volta a recusar; o comercial libera igual.
  perform public._t_como('coordenacao');
  v_r := public.definir_ausencia(v_com, null, null);
  perform public._t_igual('ausência retirada', (v_r ->> 'mudou') || ' ' || coalesce(v_r ->> 'ausente_de', '-'), 'true -');
  v_r := public.definir_ausencia(v_com, null, null);
  perform public._t_igual('retirar de novo não muda', v_r ->> 'mudou', 'false');
  reset role;
  v_j := public._t_job(v_n + 74, v_cli, v_com, v_ext);
  perform public._t_como('coordenacao');
  perform public.marcar_disponivel_para_liberar(v_j);
  perform public._t_erra(format('select public.liberar_job(%L)', v_j), 'só libera os jobs dos próprios clientes');
  reset role;
  perform public._t_igual('ausência retirada: sem aviso pronto à coordenadora', public._t_avisos(v_j, 'pronto', v_coord), '0');
  perform public._t_como('comercial');
  perform public.liberar_job(v_j);
  reset role;
  perform public._t_igual('comercial presente libera', public._t_marcos(v_j), 'true true');

  -- A restrição da tabela: datas pela metade ou fim antes do início não entram nem por gravação direta.
  perform public._t_erra(format('update public.pessoas set ausente_de = %L, ausente_ate = null where id = %L', v_hoje, v_com),
    'pessoas_ausencia_periodo');
  perform public._t_erra(format('update public.pessoas set ausente_de = %L, ausente_ate = %L where id = %L', v_hoje + 2, v_hoje, v_com),
    'pessoas_ausencia_periodo');

  -- A ausência só abre jobs do comercial (perfil financeiro ausente não abre nada) e o dono ausente também conta pelo cliente.
  update public.pessoas set ausente_de = v_hoje, ausente_ate = v_hoje + 5 where id = v_fin;
  v_j := public._t_job(v_n + 75, v_cli, v_fin, v_ext);
  perform public._t_como('coordenacao');
  perform public.marcar_disponivel_para_liberar(v_j);
  perform public._t_erra(format('select public.liberar_job(%L)', v_j), 'só libera os jobs dos próprios clientes');
  reset role;
  update public.pessoas set ausente_de = v_hoje, ausente_ate = v_hoje + 5 where id = v_com;
  update public.clientes set atendente_id = v_com where id = v_cli;
  v_j := public._t_job(v_n + 76, v_cli, v_coord, v_ext);
  perform public._t_igual('comercial atendente ausente: é da coordenação', public.job_e_da_coordenadora(v_j, v_coord)::text, 'true');
  update public.pessoas set ausente_de = null, ausente_ate = null where id = v_com;
  update public.clientes set atendente_id = null where id = v_cli;

  -- A ausência não fica presa (migração 20261211220000). Desativar a limpa e reativar não a traz de volta.
  update public.pessoas set ausente_de = v_hoje, ausente_ate = v_hoje + 5 where id = v_com;
  update public.pessoas set ativo = false where id = v_com;
  perform public._t_igual('desativar limpa a ausência',
    (select coalesce(ausente_de::text, '-') || ' ' || coalesce(ausente_ate::text, '-') from public.pessoas where id = v_com), '- -');
  update public.pessoas set ativo = true where id = v_com;
  perform public._t_igual('reativar não traz a ausência de volta',
    (select coalesce(ausente_de::text, '-') from public.pessoas where id = v_com), '-');
  -- Mudar de perfil não apaga a ausência (é um fato da pessoa), mas quem deixou de ser comercial não abre nada.
  v_j := public._t_job(v_n + 79, v_cli, v_com, v_ext);
  update public.pessoas set ausente_de = v_hoje, ausente_ate = v_hoje + 5 where id = v_com;
  perform public._t_igual('comercial ausente: é da coordenação', public.job_e_da_coordenadora(v_j, v_coord)::text, 'true');
  update public.pessoas set perfil = 'financeiro' where id = v_com;
  perform public._t_igual('mudou de perfil: a ausência fica', (select (ausente_de is not null)::text from public.pessoas where id = v_com), 'true');
  perform public._t_igual('mudou de perfil: já não abre os jobs', public.job_e_da_coordenadora(v_j, v_coord)::text, 'false');
  update public.pessoas set perfil = 'comercial' where id = v_com;
  update public.pessoas set ausente_de = null, ausente_ate = null where id = v_com;
  perform public._t_como('comercial');
  perform public._t_erra(format('select public.definir_ausencia(%L, null, null)', v_com), '[42501]');
  reset role;

  -- Bordas: sem consultor e sem atendente não vira "da coordenação" (nulo não casa com nulo); pessoa nula também não.
  v_j := public._t_job(v_n + 77, v_cli, null, v_ext);
  perform public._t_igual('sem consultor nem atendente: não é da coordenadora', public.job_e_da_coordenadora(v_j, v_coord)::text, 'false');
  perform public._t_igual('pessoa nula: não é da coordenadora', public.job_e_da_coordenadora(v_j, null)::text, 'false');

  -- 9. Auditoria das liberações -------------------------------------------------------------------------------------------
  perform public._t_igual('liberação auditada',
    (select (count(*) > 0)::text from public.auditoria where contexto like 'liberação:%'), 'true');

  set constraints all immediate;
end $teste$;

select 'tudo certo' as resultado;

rollback;
