-- Teste de comportamento do gatilho "o tradutor não troca depois de começar" (T-176 fatia 1, R3) contra o banco descartável do CI (npm run teste:banco).
-- Tudo roda numa transação que termina em ROLLBACK: nada fica gravado.
--
--   npx supabase db query -f scripts/testes-banco/executor-travado.sql
--
-- Usa as pessoas de teste `rls:*` (npm run rls:preparar) só para entrar como coordenação, e um cliente da homologação
-- (npm run dados-teste). Os executores são criados aqui dentro e somem no rollback. Se algo estiver errado, o script para
-- com "FALHOU: ..."; se tudo passar, devolve "tudo certo".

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
-- O executor da parte, lido como dono do banco.
create function public._t_exec(p_id uuid) returns text
language sql security definer set search_path = public as $$
  select coalesce(executor_id::text, '-') from public.job_etapa_partes where id = p_id
$$;
-- Linha de p_partes de salvar_alocacao com a versão atual.
create function public._t_p(p_id uuid, p_exec uuid) returns jsonb
language sql security definer set search_path = public as $$
  select jsonb_build_object('id', p_id, 'atualizado_em', (select atualizado_em from public.job_etapa_partes where id = p_id),
    'executor_id', p_exec, 'prazo', null, 'prazo_hora', null)
$$;
create function public._t_sql(p_job uuid, p_partes jsonb) returns text language sql as $$
  select format('select public.salvar_alocacao(%L, ''[]'', %L::jsonb)', p_job, p_partes::text)
$$;
-- Divisão (p_divisoes): lidas de uma etapa, parte da divisão e a chamada em texto.
create function public._t_lidas(p_etapa uuid) returns jsonb
language sql security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'atualizado_em', atualizado_em) order by numero), '[]'::jsonb)
  from public.job_etapa_partes where etapa_id = p_etapa
$$;
create function public._t_pt(p_id uuid, p_exec uuid, p_arq uuid) returns jsonb language sql as $$
  select jsonb_build_object('id', p_id, 'executor_id', p_exec, 'prazo', null, 'prazo_hora', null, 'palavras', null,
    'arquivo_ids', jsonb_build_array(p_arq), 'parcial_id', null, 'parcial_chave', null)
$$;
create function public._t_sqld(p_job uuid, p_etapa uuid, p_partes jsonb) returns text
language sql security definer set search_path = public as $$
  select format('select public.salvar_alocacao(%L, ''[]'', ''[]'', %L::jsonb)', p_job,
    jsonb_build_object('parciais', '[]'::jsonb, 'etapas', jsonb_build_array(
      jsonb_build_object('etapa_id', p_etapa, 'lidas', public._t_lidas(p_etapa), 'partes', p_partes)))::text)
$$;
grant execute on function public._t_uid(text), public._t_como(text), public._t_erra(text, text),
  public._t_igual(text, text, text), public._t_exec(uuid), public._t_p(uuid, uuid), public._t_sql(uuid, jsonb),
  public._t_lidas(uuid), public._t_pt(uuid, uuid, uuid), public._t_sqld(uuid, uuid, jsonb) to public;

do $teste$
declare
  v_coord uuid;  v_cli uuid;
  v_a uuid := gen_random_uuid();  v_b uuid := gen_random_uuid();   -- executores internos com TRD e REV
  v_orc uuid := gen_random_uuid();  v_op uuid := gen_random_uuid();  v_i uuid := gen_random_uuid();
  v_d uuid := gen_random_uuid();  v_ar1 uuid := gen_random_uuid();  v_ar2 uuid := gen_random_uuid();
  v_job uuid := gen_random_uuid();
  v_et uuid := gen_random_uuid();   -- TRD sem divisão
  v_ed uuid := gen_random_uuid();   -- TRD dividida em 2 documentos
  v_er uuid := gen_random_uuid();   -- REV (revisor finaliza)
  v_ep uuid := gen_random_uuid();   -- TRD do fornecedor externo
  v_ef uuid := gen_random_uuid();   -- FIN
  v_p_livre uuid := gen_random_uuid();      -- ninguém começou
  v_p_ini uuid := gen_random_uuid();        -- iniciada
  v_p_pausa uuid := gen_random_uuid();      -- iniciada e pausada
  v_p_conc uuid := gen_random_uuid();       -- iniciada e concluída
  v_p_direta uuid := gen_random_uuid();     -- concluída direto (sem iniciada_em)
  v_p_reaberta uuid := gen_random_uuid();   -- iniciada, concluída e reaberta
  v_p_semexec uuid := gen_random_uuid();    -- iniciada, sem executor
  v_d1 uuid := gen_random_uuid();           -- documento 1 da etapa dividida: iniciada
  v_d2 uuid := gen_random_uuid();           -- documento 2 da etapa dividida: parada
  v_r uuid := gen_random_uuid();            -- REV
  v_f uuid := gen_random_uuid();            -- FIN sem executor
  v_ext uuid := gen_random_uuid();   -- externo, para a parte paga
  v_pago uuid := gen_random_uuid();  -- parte iniciada de externo, com custo pago
  v_pag uuid;
  v_msg_c text := 'Este serviço já foi começado: o tradutor não pode ser trocado.';
  v_msg_p text := 'Esta parte já foi paga ao fornecedor.';
  v_msg_x text := 'Este serviço já foi concluído: o tradutor não pode ser trocado.';
begin
  select id into v_coord from public.pessoas where id_legado = 'rls:coordenacao';
  if v_coord is null or public._t_uid('coordenacao') is null then
    raise exception 'FALHOU: pessoas de teste rls:* ausentes (npm run rls:preparar)';
  end if;
  select id into v_cli from public.clientes order by criado_em, id limit 1;
  if v_cli is null then
    raise exception 'FALHOU: falta cliente na homologação (npm run dados-teste)';
  end if;

  -- 1. Dados (dono do banco) ---------------------------------------------------------------------------------------------
  insert into public.pessoas (id, nome, tipo, funcao) values
    (v_a, 'T176 Interno A', 'INT', 'Tradutor/Revisor'), (v_b, 'T176 Interno B', 'INT', 'Tradutor/Revisor');
  insert into public.pessoas (id, nome, tipo) values (v_ext, 'T176 Externo', 'EXT');
  insert into public.externos (pessoa_id, categorias) values (v_ext, '{simples}');
  insert into public.pessoa_capacidades (pessoa_id, etapa_cod) values
    (v_a, 'TRD'), (v_a, 'REV'), (v_b, 'TRD'), (v_b, 'REV');
  insert into public.orcamentos (id, numero_legado, cliente_id, moeda) values (v_orc, 'T176-' || v_orc, v_cli, 'BRL');
  insert into public.orcamento_opcoes (id, orcamento_id, moeda, numero) values (v_op, v_orc, 'BRL', 1);
  insert into public.orcamento_itens (id, opcao_id, moeda, ordem, servico) values (v_i, v_op, 'BRL', 0, 'simples');
  insert into public.orcamento_item_destinos (id, item_id, moeda, ordem, preco_unitario) values (v_d, v_i, 'BRL', 0, 0.1);
  insert into public.orcamento_item_arquivos (id, item_id, ordem, nome, paginas) values
    (v_ar1, v_i, 0, 'A1', 10), (v_ar2, v_i, 1, 'A2', 20);
  insert into public.jobs (id, orcamento_id, opcao_id, numero, orcamento_aprovado) values
    (v_job, v_orc, v_op, 999796, jsonb_build_object('moeda', 'BRL', 'valor', '250.00'));
  insert into public.job_etapas (id, job_id, item_id, destino_id, cadeia, ordem, etapa_cod, revisor_finaliza) values
    (v_et, v_job, v_i, v_d, 1, 1, 'TRD', false),
    (v_ed, v_job, v_i, v_d, 1, 2, 'TRD', false),
    (v_er, v_job, v_i, v_d, 1, 3, 'REV', true),
    (v_ef, v_job, v_i, v_d, 1, 4, 'FIN', false);
  -- Etapa v_et: uma parte por caso (os casos mexem em partes de etapas diferentes só para o teste ser curto).
  insert into public.job_etapa_partes (id, etapa_id, numero, executor_id, iniciada_em, pausada, concluida_em, concluida_por) values
    (v_p_livre, v_et, 1, v_a, null, false, null, null),
    (v_p_ini, v_et, 2, v_a, now(), false, null, null),
    (v_p_pausa, v_et, 3, v_a, now(), true, null, null),
    (v_p_conc, v_et, 4, v_a, now(), false, now(), v_coord),
    (v_p_direta, v_et, 5, v_a, null, false, now(), v_coord),
    (v_p_reaberta, v_et, 6, v_a, now(), false, null, null),
    (v_p_semexec, v_et, 7, null, now(), false, null, null);
  insert into public.job_etapa_partes (id, etapa_id, numero, executor_id, iniciada_em) values
    (v_d1, v_ed, 1, v_a, now());
  insert into public.job_etapa_partes (id, etapa_id, numero, executor_id) values
    (v_d2, v_ed, 2, v_a),
    (v_f, v_ef, 1, null);
  insert into public.parte_arquivos (parte_id, arquivo_id) values (v_d1, v_ar1), (v_d2, v_ar2);
  insert into public.job_etapa_partes (id, etapa_id, numero, executor_id, iniciada_em) values
    (v_r, v_er, 1, v_a, now());
  -- Parte iniciada de fornecedor externo, com custo já pago (etapa própria, sem divisão).
  insert into public.job_etapas (id, job_id, item_id, destino_id, cadeia, ordem, etapa_cod) values
    (v_ep, v_job, v_i, v_d, 1, 5, 'TRD');
  insert into public.job_etapa_partes (id, etapa_id, numero, executor_id, iniciada_em) values (v_pago, v_ep, 1, v_ext, now());
  insert into public.custos (job_id, parte_id, fornecedor_id, valor_manual, valor_final, moeda)
    values (v_job, v_pago, v_ext, 90, 90, 'BRL');
  insert into public.pagamentos_fornecedores (fornecedor_id, valor, moeda, data) values (v_ext, 90, 'BRL', current_date)
    returning id into v_pag;
  update public.custos set pagamento_id = v_pag where parte_id = v_pago;
  set constraints all immediate;
  set constraints all deferred;

  -- 2. Gatilho: parte que ninguém começou troca, esvazia e volta ---------------------------------------------------------
  update public.job_etapa_partes set executor_id = v_b where id = v_p_livre;
  perform public._t_igual('parte parada troca', public._t_exec(v_p_livre), v_b::text);
  update public.job_etapa_partes set executor_id = null where id = v_p_livre;
  perform public._t_igual('parte parada fica sem executor', public._t_exec(v_p_livre), '-');
  update public.job_etapa_partes set executor_id = v_a where id = v_p_livre;

  -- 3. Gatilho: parte começada ou concluída não troca nem esvazia --------------------------------------------------------
  perform public._t_erra(format('update public.job_etapa_partes set executor_id = %L where id = %L', v_b, v_p_ini), v_msg_c);
  perform public._t_erra(format('update public.job_etapa_partes set executor_id = null where id = %L', v_p_ini), v_msg_c);
  perform public._t_erra(format('update public.job_etapa_partes set executor_id = %L where id = %L', v_b, v_p_pausa), v_msg_c);
  perform public._t_erra(format('update public.job_etapa_partes set executor_id = %L where id = %L', v_b, v_p_conc), v_msg_x);
  perform public._t_erra(format('update public.job_etapa_partes set executor_id = null where id = %L', v_p_conc), v_msg_x);
  perform public._t_erra(format('update public.job_etapa_partes set executor_id = %L where id = %L', v_b, v_p_direta), v_msg_x);
  -- reaberta: ninguém concluída, mas já foi iniciada
  perform public._t_erra(format('update public.job_etapa_partes set executor_id = %L where id = %L', v_b, v_p_reaberta), v_msg_c);
  perform public._t_igual('nada mudou nas travadas',
    (select count(*)::text from public.job_etapa_partes
     where id in (v_p_ini, v_p_pausa, v_p_conc, v_p_direta, v_p_reaberta) and executor_id = v_a), '5');

  -- 4. Gatilho: o mesmo executor não é troca; preencher parte sem executor vale -----------------------------------------
  update public.job_etapa_partes set executor_id = v_a where id = v_p_ini;
  update public.job_etapa_partes set executor_id = v_b where id = v_p_semexec;
  perform public._t_igual('parte iniciada sem executor aceita preenchimento', public._t_exec(v_p_semexec), v_b::text);
  -- depois de preenchida, já não troca
  perform public._t_erra(format('update public.job_etapa_partes set executor_id = %L where id = %L', v_a, v_p_semexec), v_msg_c);
  -- outros campos da parte começada seguem editáveis (prazo)
  update public.job_etapa_partes set prazo = '2026-12-30' where id = v_p_ini;

  -- 5. salvar_alocacao (coordenação): troca recusada e nada gravado; parte parada troca; etapa dividida parte a parte -----
  perform public._t_como('coordenacao');
  perform public._t_erra(public._t_sql(v_job, jsonb_build_array(public._t_p(v_p_ini, v_b))), v_msg_c);
  perform public._t_erra(public._t_sql(v_job, jsonb_build_array(public._t_p(v_p_conc, v_b))), v_msg_x);
  perform public._t_erra(public._t_sql(v_job, jsonb_build_array(public._t_p(v_p_conc, null))), v_msg_x);
  -- uma troca boa junto com uma recusada: tudo desfeito
  perform public._t_erra(public._t_sql(v_job, jsonb_build_array(public._t_p(v_p_livre, v_b), public._t_p(v_p_ini, v_b))), v_msg_c);
  reset role;
  perform public._t_igual('nada foi gravado pela chamada recusada', public._t_exec(v_p_livre), v_a::text);
  perform public._t_igual('parte iniciada intacta', public._t_exec(v_p_ini), v_a::text);

  perform public._t_como('coordenacao');
  perform public.salvar_alocacao(v_job, '[]', jsonb_build_array(public._t_p(v_p_livre, v_b)));
  reset role;
  perform public._t_igual('salvar_alocacao troca a parte parada', public._t_exec(v_p_livre), v_b::text);

  -- etapa dividida: o documento 1 (iniciado) trava; o 2 (parado) troca
  perform public._t_como('coordenacao');
  perform public._t_erra(public._t_sql(v_job, jsonb_build_array(public._t_p(v_d1, v_b))), v_msg_c);
  perform public.salvar_alocacao(v_job, '[]', jsonb_build_array(public._t_p(v_d2, v_b)));
  reset role;
  perform public._t_igual('documento parado troca', public._t_exec(v_d2), v_b::text);
  perform public._t_igual('documento iniciado fica', public._t_exec(v_d1), v_a::text);

  -- 5b. Divisão (p_divisoes): a parte iniciada não troca de executor nem some do executor; a parada troca
  perform public._t_como('coordenacao');
  perform public._t_erra(public._t_sqld(v_job, v_ed, jsonb_build_array(
    public._t_pt(v_d1, v_b, v_ar1), public._t_pt(v_d2, v_b, v_ar2))), v_msg_c);
  perform public._t_erra(public._t_sqld(v_job, v_ed, jsonb_build_array(
    public._t_pt(v_d1, null, v_ar1), public._t_pt(v_d2, v_a, v_ar2))), v_msg_c);
  reset role;
  perform public._t_igual('divisão recusada não gravou nada', public._t_exec(v_d2), v_b::text);
  perform public._t_igual('divisão recusada: o iniciado fica', public._t_exec(v_d1), v_a::text);
  perform public._t_como('coordenacao');
  perform public.salvar_alocacao(v_job, '[]', '[]', jsonb_build_object('parciais', '[]'::jsonb, 'etapas', jsonb_build_array(
    jsonb_build_object('etapa_id', v_ed, 'lidas', public._t_lidas(v_ed), 'partes', jsonb_build_array(
      public._t_pt(v_d1, v_a, v_ar1), public._t_pt(v_d2, v_a, v_ar2))))));
  reset role;
  perform public._t_igual('divisão que só muda o documento parado grava', public._t_exec(v_d2), v_a::text);

  -- 5c. Parte iniciada e paga ao fornecedor: vale a frase do custo (o gatilho do custo dispara antes)
  perform public._t_erra(format('update public.job_etapa_partes set executor_id = %L where id = %L', v_a, v_pago), v_msg_p);
  perform public._t_erra(format('update public.job_etapa_partes set executor_id = null where id = %L', v_pago), v_msg_p);
  perform public._t_como('coordenacao');
  perform public._t_erra(public._t_sql(v_job, jsonb_build_array(public._t_p(v_pago, v_a))), v_msg_p);
  reset role;
  perform public._t_igual('parte paga intacta', public._t_exec(v_pago), v_ext::text);

  -- 6. A conclusão pela coordenação em parte sem executor (coalesce) continua funcionando --------------------------------
  -- A TRD v_et já tem partes; para a FIN seguir a REV, a REV (iniciada, v_a) precisa ser a última aberta da etapa.
  update public.job_etapa_partes set concluida_em = now(), concluida_por = v_coord, iniciada_em = now(), pausada = false
    where etapa_id in (v_et, v_ed) and concluida_em is null;
  perform public._t_como('coordenacao');
  perform public.concluir_parte(v_r);
  reset role;
  perform public._t_igual('a FIN sem executor recebe o da REV ao concluir (coalesce, não é troca)',
    public._t_exec(v_f), v_a::text);
  perform public._t_igual('a REV ficou concluída',
    (select (concluida_em is not null)::text from public.job_etapa_partes where id = v_r), 'true');

end
$teste$;

select 'tudo certo' as resultado;
rollback;
