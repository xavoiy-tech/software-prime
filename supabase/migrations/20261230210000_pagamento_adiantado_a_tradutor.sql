-- T-198 (resposta de 30/12, pergunta 12) — o financeiro registra o pagamento do tradutor "adiantado" antes de o serviço
-- terminar. Regras: gestao/tarefas/T-198.md (PR 2), docs/06 "Quando o fornecedor recebe", docs/07 e docs/14.
--
-- Seis funções recriadas com a mesma assinatura e as mesmas permissões (create or replace mantém os grants): cada uma é a
-- cópia da última versão mais o trecho marcado "T-198".
--   registrar_pagamento_fornecedor   20261216120000_cancelado_com_parte_feita_a_pagar.sql: aceita a parte não concluída
--                                    de tradutor com pagamento_modo 'antecipado', em job não cancelado e não liberado.
--   desfazer_conclusao               20261217100100_desfazer_conclusao.sql: o pagamento só impede se foi registrado
--   job_etapa_partes_custo_reabrir   20261209100000_custos_funcoes.sql: depois da conclusão.
--   salvar_alocacao                  20261214210000_retirar_do_job.sql: recusa mudar a divisão de etapa com parte aberta
--                                    paga (senão a parte nova seria paga de novo).
--   iniciar_parte                    20261214210000_retirar_do_job.sql: recusa começar por documento (que divide a etapa)
--                                    o serviço pago.
--   desfazer_correcao                20261216160000_correcao_do_servico_inteiro.sql: recusa rodada com parte paga.
-- Uma função interna nova (sem execute para ninguém). Nenhuma tabela, coluna, política ou grant de tabela; nenhuma linha é
-- inserida, alterada ou apagada: todo pagamento e custo já lançado fica como está (o registrado depois da conclusão continua
-- impedindo desfazer, como antes). Quem está pago continua sem poder trocar de tradutor nem sair do job (gatilhos da T-85).

-- 1. Interna ---------------------------------------------------------------------------------------------------------------
-- A parte tem pagamento em vigor registrado depois (ou no instante) da conclusão dada? Sem conclusão: não.
create function public.custo_da_parte_pago_depois_de_concluir(p_parte_id uuid, p_concluida_em timestamptz)
returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (
    select 1 from public.custos c
    join public.pagamentos_fornecedores p on p.id = c.pagamento_id
    where c.parte_id = p_parte_id and p.estornado_em is null and p.criado_em >= p_concluida_em
  )
$$;

comment on function public.custo_da_parte_pago_depois_de_concluir(uuid, timestamptz) is
  'T-198 (interna): a parte tem custo com pagamento em vigor registrado depois da conclusão? O pagamento adiantado '
  '(registrado antes) não conta: não impede desfazer a conclusão nem reabrir a parte.';

revoke all on function public.custo_da_parte_pago_depois_de_concluir(uuid, timestamptz)
  from public, anon, authenticated, service_role;

-- 2. registrar_pagamento_fornecedor ---------------------------------------------------------------------------------------
create or replace function public.registrar_pagamento_fornecedor(
  p_fornecedor_id uuid,
  p_data          date,
  p_custos        jsonb
) returns jsonb
language plpgsql security definer set search_path = public, pg_temp set lock_timeout = '5s' as $$
declare
  v_eu      uuid := public.pessoa_atual_id();
  v_item    jsonb;
  v_txt     text;
  v_regex   constant text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
  v_partes  uuid[] := '{}';
  v_destinos uuid[] := '{}';
  v_profs   uuid[] := '{}';
  v_valores numeric[] := '{}';
  v_regras  uuid[] := '{}';
  v_vencs   date[] := '{}';
  v_jobs    uuid[] := '{}';
  v_ordem   uuid[];
  v_n       integer;
  v_i       integer;
  v_id      uuid;
  v_valor   numeric;
  v_origens integer;
  v_job_id  uuid;
  v_forn    uuid;
  v_job     public.jobs;
  v_c       public.custos;
  v_achou   boolean;
  v_manual  boolean;
  v_moeda   public.moeda;
  v_cot_v   numeric;
  v_cot_m   public.moeda;
  v_cot_f   uuid;
  v_regra_m public.moeda;
  v_total   numeric(14,2) := 0;
  v_forma   text;
  v_pag     uuid;
begin
  if v_eu is null or not public.tem_perfil('{coordenacao,financeiro}') then
    raise exception 'Só a coordenação e o financeiro registram pagamentos.' using errcode = '42501';
  end if;

  -- Entrada: fornecedor, data e a lista.
  if p_fornecedor_id is null then
    raise exception 'Escolha o fornecedor.';
  end if;
  if not exists (select 1 from public.pessoas p where p.id = p_fornecedor_id) then
    raise exception 'Fornecedor não encontrado.';
  end if;
  if not exists (select 1 from public.pessoas p where p.id = p_fornecedor_id and p.tipo = 'EXT') then
    raise exception 'O pagamento é para fornecedor externo.';
  end if;
  if p_data is null then
    raise exception 'Informe a data do pagamento.';
  end if;
  if p_data > (now() at time zone 'America/Sao_Paulo')::date then
    raise exception 'A data do pagamento não pode ser no futuro.';
  end if;
  if p_custos is null or jsonb_typeof(p_custos) <> 'array' or jsonb_array_length(p_custos) = 0 then
    raise exception 'Escolha ao menos um serviço.';
  end if;
  if jsonb_array_length(p_custos) > 200 then
    raise exception 'Serviços demais de uma vez.';
  end if;

  for v_item in select value from jsonb_array_elements(p_custos) loop
    if jsonb_typeof(v_item) <> 'object' then
      raise exception 'Serviço não encontrado.';
    end if;
    -- Exatamente uma origem, como uuid válido.
    v_origens := 0;
    foreach v_txt in array array['parte_id', 'destino_id', 'profissional_id'] loop
      if coalesce(jsonb_typeof(v_item -> v_txt), 'null') <> 'null' then
        v_origens := v_origens + 1;
      end if;
    end loop;
    if v_origens <> 1 then
      raise exception 'Informe uma só origem do custo.';
    end if;
    foreach v_txt in array array['parte_id', 'destino_id', 'profissional_id', 'regra_id'] loop
      if coalesce(jsonb_typeof(v_item -> v_txt), 'null') <> 'null'
         and (jsonb_typeof(v_item -> v_txt) <> 'string' or (v_item ->> v_txt) !~* v_regex) then
        raise exception 'Serviço não encontrado.';
      end if;
    end loop;
    v_partes := v_partes || (v_item ->> 'parte_id')::uuid;
    v_destinos := v_destinos || (v_item ->> 'destino_id')::uuid;
    v_profs := v_profs || (v_item ->> 'profissional_id')::uuid;
    v_regras := v_regras || (v_item ->> 'regra_id')::uuid;

    v_txt := v_item ->> 'valor';
    if v_txt is null or btrim(v_txt) = '' then
      raise exception 'Informe o valor.';
    end if;
    if jsonb_typeof(v_item -> 'valor') not in ('number', 'string') or v_txt !~ '^-?[0-9]+(\.[0-9]+)?$' then
      raise exception 'Valor inválido.';
    end if;
    v_valor := v_txt::numeric;
    if v_valor <= 0 then
      raise exception 'O valor de cada serviço precisa ser maior que zero.';
    end if;
    if v_valor <> round(v_valor, 2) then
      raise exception 'O valor precisa ter no máximo duas casas decimais.';
    end if;
    if v_valor >= 1000000000000 then
      raise exception 'Valor grande demais.';
    end if;
    v_valores := v_valores || v_valor;

    v_txt := v_item ->> 'vencimento';
    if coalesce(jsonb_typeof(v_item -> 'vencimento'), 'null') <> 'null' then
      if jsonb_typeof(v_item -> 'vencimento') <> 'string' or v_txt !~ '^\d{4}-\d{2}-\d{2}$' then
        raise exception 'Vencimento inválido.';
      end if;
      begin
        v_vencs := v_vencs || v_txt::date;
      exception when others then
        raise exception 'Vencimento inválido.';
      end;
    else
      v_vencs := v_vencs || null::date;
    end if;
  end loop;
  v_n := cardinality(v_valores);

  -- A mesma origem não entra duas vezes.
  if (select count(distinct coalesce(v_partes[i], v_destinos[i], v_profs[i])) from generate_series(1, v_n) as i) <> v_n then
    raise exception 'Serviço repetido na lista.';
  end if;

  -- Job de cada origem (leitura sem trava, só para saber quais travar; recusa origem inexistente).
  for v_i in 1 .. v_n loop
    select o.job_id into v_job_id from public.custo_origem(v_partes[v_i], v_destinos[v_i], v_profs[v_i]) o;
    v_jobs := v_jobs || v_job_id;
  end loop;

  -- Jobs em ordem de id (a mesma de todas as funções do financeiro).
  select array_agg(x.id order by x.id) into v_ordem from (select distinct unnest(v_jobs) as id) as x;
  foreach v_id in array v_ordem loop
    perform public.job_travar(v_id);
  end loop;

  -- Com os jobs travados: confere cada custo e soma.
  for v_i in 1 .. v_n loop
    select o.job_id, o.fornecedor_id into v_job_id, v_forn
    from public.custo_origem(v_partes[v_i], v_destinos[v_i], v_profs[v_i]) o;
    if v_job_id is distinct from v_jobs[v_i] then
      raise exception 'A alocação deste job foi alterada por outra pessoa. Feche e abra de novo.' using errcode = 'PT409';
    end if;
    select * into v_job from public.jobs j where j.id = v_job_id;
    if v_job.aprovacao_desfeita_em is not null then
      raise exception 'Este job não está mais ativo.';
    end if;

    if v_profs[v_i] is not null and v_forn is null then
      raise exception 'Este intérprete ainda não foi escolhido.';
    end if;
    if v_forn is distinct from p_fornecedor_id then
      raise exception 'Este serviço não é mais deste fornecedor. Feche e abra de novo.';
    end if;

    if v_partes[v_i] is not null then
      if exists (
        select 1 from public.job_etapa_partes p join public.job_etapas e on e.id = p.etapa_id
        where p.id = v_partes[v_i] and (e.removida_em is not null or e.desfeita_em is not null)
      ) then
        raise exception 'Esta etapa foi removida do job.';
      end if;
      -- T-198: o tradutor "adiantado" também recebe antes de concluir, em job que não está cancelado nem liberado.
      if exists (select 1 from public.job_etapa_partes p where p.id = v_partes[v_i] and p.concluida_em is null
          and not (v_job.cancelado_em is not null and p.iniciada_em is not null)
          and not (v_job.cancelado_em is null and v_job.liberado_em is null and exists (
            select 1 from public.externos x where x.pessoa_id = p_fornecedor_id and x.pagamento_modo = 'antecipado'))) then
        raise exception 'Esta parte ainda não foi concluída.';
      end if;
    else
      if v_job.pronto_em is null then
        raise exception 'Este serviço só se paga depois de marcado como realizado.';
      end if;
      if v_destinos[v_i] is not null then
        if exists (
          select 1 from public.job_etapas e
          where e.job_id = v_job.id and e.destino_id = v_destinos[v_i] and e.removida_em is null and e.desfeita_em is null
        ) then
          raise exception 'Este serviço tem etapas: o custo é de cada parte.';
        end if;
        if exists (select 1 from public.orcamento_destino_profissionais pr where pr.destino_id = v_destinos[v_i]) then
          raise exception 'Este serviço tem intérpretes: o custo é de cada um.';
        end if;
      end if;
    end if;

    -- A linha do custo, se já existe.
    select * into v_c from public.custos c
    where c.parte_id is not distinct from v_partes[v_i] and c.destino_id is not distinct from v_destinos[v_i]
      and c.profissional_id is not distinct from v_profs[v_i]
    for update;
    v_achou := found;
    v_manual := false;
    if v_achou then
      if v_c.pagamento_id is not null and exists (
        select 1 from public.pagamentos_fornecedores pg where pg.id = v_c.pagamento_id and pg.estornado_em is null
      ) then
        raise exception 'Este serviço já foi pago.';
      end if;
      -- Valor informado só vale para o fornecedor para quem foi informado.
      v_manual := v_c.valor_manual is not null and v_c.fornecedor_id = v_forn;
    end if;

    if v_manual then
      if v_c.moeda <> 'BRL' then
        raise exception 'Este custo não está em reais. O sistema trabalha só em reais.';
      end if;
      if v_valores[v_i] <> v_c.valor_manual then
        raise exception 'O custo deste serviço foi alterado por outra pessoa. Feche e abra de novo.';
      end if;
    elsif v_partes[v_i] is not null then
      if v_regras[v_i] is not null then
        select rc.moeda into v_regra_m from public.regras_cobranca rc
        where rc.id = v_regras[v_i] and rc.pessoa_id = v_forn;
        if v_regra_m is null then
          raise exception 'Esta regra de cobrança não é do fornecedor da parte.';
        end if;
        if v_regra_m <> 'BRL' then
          raise exception 'Este custo não está em reais. O sistema trabalha só em reais.';
        end if;
      else
        select d.fornecedor_valor, d.fornecedor_moeda, d.fornecedor_id into v_cot_v, v_cot_m, v_cot_f
        from public.job_etapa_partes p
        join public.job_etapas e on e.id = p.etapa_id
        join public.orcamento_item_destinos d on d.id = e.destino_id
        where p.id = v_partes[v_i];
        if v_cot_f is distinct from v_forn or v_cot_m is null or v_cot_v is distinct from v_valores[v_i] then
          raise exception 'Sem regra nem cotação deste fornecedor com esse valor: não há valor calculado.';
        end if;
        if v_cot_m <> 'BRL' then
          raise exception 'Este custo não está em reais. O sistema trabalha só em reais.';
        end if;
      end if;
    else
      if v_regras[v_i] is not null then
        raise exception 'Este custo vem do orçamento, não de regra de cobrança.';
      end if;
      if v_destinos[v_i] is not null then
        select d.fornecedor_valor, d.fornecedor_moeda into v_cot_v, v_cot_m
        from public.orcamento_item_destinos d where d.id = v_destinos[v_i];
      else
        select pr.valor, pr.moeda into v_cot_v, v_cot_m
        from public.orcamento_destino_profissionais pr where pr.id = v_profs[v_i];
      end if;
      if v_cot_v is null or v_cot_m is null or v_cot_v is distinct from v_valores[v_i] then
        raise exception 'Sem valor no orçamento: não há valor calculado.';
      end if;
      if v_cot_m <> 'BRL' then
        raise exception 'Este custo não está em reais. O sistema trabalha só em reais.';
      end if;
    end if;

    v_total := v_total + v_valores[v_i];
  end loop;

  if v_total <= 0 then
    raise exception 'O total do pagamento precisa ser maior que zero.';
  end if;
  if v_total >= 1000000000000 then
    raise exception 'Valor grande demais.';
  end if;

  -- A forma é a do cadastro do fornecedor (só se for uma forma de fornecedor; nulo = o cadastro não informa).
  select e.forma_pagamento into v_forma
  from public.externos e join public.formas_pagamento f on f.codigo = e.forma_pagamento and f.uso_fornecedor
  where e.pessoa_id = p_fornecedor_id;

  perform set_config('app.contexto', format('pagamento a fornecedor: %s serviço(s)', v_n), true);
  insert into public.pagamentos_fornecedores (fornecedor_id, valor, moeda, data, forma_pagamento)
  values (p_fornecedor_id, v_total, 'BRL', p_data, v_forma)
  returning id into v_pag;

  -- Grava ou atualiza a linha de cada custo e liga ao pagamento. Congela o valor (bug 4).
  for v_i in 1 .. v_n loop
    select o.job_id, o.fornecedor_id into v_job_id, v_forn
    from public.custo_origem(v_partes[v_i], v_destinos[v_i], v_profs[v_i]) o;

    select * into v_c from public.custos c
    where c.parte_id is not distinct from v_partes[v_i] and c.destino_id is not distinct from v_destinos[v_i]
      and c.profissional_id is not distinct from v_profs[v_i];
    if found then
      v_manual := v_c.valor_manual is not null and v_c.fornecedor_id = v_forn;
      update public.custos c
      set fornecedor_id = v_forn,
          moeda = 'BRL',
          pagamento_id = v_pag,
          vencimento = coalesce(v_vencs[v_i], c.vencimento),
          valor_manual = case when v_manual then c.valor_manual end,
          valor_calculado = case when v_manual then c.valor_calculado else v_valores[v_i] end,
          valor_final = v_valores[v_i],
          regra_id = case when v_manual then c.regra_id else v_regras[v_i] end,
          calculado_em = case when v_manual then c.calculado_em else now() end
      where c.id = v_c.id;
    else
      insert into public.custos (job_id, parte_id, destino_id, profissional_id, fornecedor_id, regra_id,
                                 valor_calculado, valor_final, moeda, vencimento, calculado_em, pagamento_id)
      values (v_job_id, v_partes[v_i], v_destinos[v_i], v_profs[v_i], v_forn, v_regras[v_i],
              v_valores[v_i], v_valores[v_i], 'BRL', v_vencs[v_i], now(), v_pag);
    end if;
  end loop;

  return jsonb_build_object('pagamento_id', v_pag, 'valor', v_total, 'custos', v_n);
end $$;

comment on function public.registrar_pagamento_fornecedor(uuid, date, jsonb) is
  'T-89/T-177/T-198: um pagamento em reais a um fornecedor externo, que quita e congela os custos listados (tudo ou nada). '
  'Parte não concluída só entra em job cancelado, se já iniciada, ou de tradutor "adiantado" em job não cancelado nem '
  'liberado. Só coordenação e financeiro.';

-- 3. desfazer_conclusao --------------------------------------------------------------------------------------------------
create or replace function public.desfazer_conclusao(p_parte_id uuid, p_atualizado_em timestamptz default null)
returns public.job_etapa_partes
language plpgsql security definer set search_path = public, pg_temp set lock_timeout = '5s' as $$
declare
  v_eu      uuid := public.pessoa_atual_id();
  v_coord   boolean := public.eh_coordenacao();
  v_parte   public.job_etapa_partes;
  v_etapa   public.job_etapas;
  v_job     public.jobs;
  v_janela  integer;
  v_seg     text;
  v_juntas  uuid[];
  v_ids     uuid[];
  v_pronto  boolean;
  v_dados   jsonb;
  v_id      uuid;
begin
  -- 1. Perfil
  if v_eu is null or not public.tem_perfil('{coordenacao,executor}') then
    raise exception 'Você não tem permissão para desfazer esta conclusão.' using errcode = '42501';
  end if;

  -- 2. Parte, dono, trava, versão
  v_parte := public.parte_para_trabalho(p_parte_id);
  select * into v_etapa from public.job_etapas where id = v_parte.etapa_id;
  select * into v_job from public.jobs where id = v_etapa.job_id;
  if v_parte.concluida_em is null then
    return v_parte;
  end if;
  perform public.parte_conferir_versao(v_parte, p_atualizado_em);

  -- 3. Nota e etapa com erros
  if exists (
    select 1 from public.documento_fiscal_jobs v
    join public.documentos_fiscais d on d.id = v.documento_fiscal_id
    where v.job_id = v_job.id and d.estornado_em is null
  ) then
    raise exception 'Este job já tem nota emitida: não dá para desfazer a conclusão.';
  end if;
  if v_etapa.com_erros then
    raise exception 'Esta etapa foi concluída com erros por um pedido de correção. Use "Desfazer correção" na janela do job.';
  end if;

  -- 4. Executor: a própria conclusão, dentro da duração
  if not v_coord then
    if v_parte.concluida_por is distinct from v_eu then
      raise exception 'Esta conclusão não foi feita por você. Peça à coordenação.';
    end if;
    select janela_desfazer_conclusao_s into v_janela from public.configuracao_empresa where id;
    if now() > v_parte.concluida_em + make_interval(secs => v_janela) then
      raise exception 'O tempo para desfazer acabou. Peça à coordenação.';
    end if;
  end if;

  -- 5. Efeitos já acontecidos
  v_juntas := public.partes_fin_juntas(v_parte.id);
  -- T-198: só o pagamento registrado depois da conclusão impede (o adiantado não dependia dela). As partes da FIN juntas
  -- têm a mesma conclusão.
  if public.custo_da_parte_pago_depois_de_concluir(v_parte.id, v_parte.concluida_em)
     or exists (select 1 from unnest(v_juntas) j(id)
                where public.custo_da_parte_pago_depois_de_concluir(j.id, v_parte.concluida_em)) then
    raise exception 'O pagamento desta parte já foi feito. Estorne o pagamento antes de desfazer a conclusão.';
  end if;
  v_seg := public.parte_seguinte_ja_comecou(v_parte.id);
  if v_seg is not null then
    raise exception 'A etapa seguinte (%) já foi iniciada ou concluída. Não dá para desfazer esta conclusão.', v_seg;
  end if;
  if not v_coord and exists (
    select 1 from public.parte_aprovacoes_pagamento a where a.parte_id = v_parte.id and a.aprovada_em is not null
  ) then
    raise exception 'O consultor já marcou que o cliente aprovou este serviço. Peça à coordenação.';
  end if;

  -- 6. Grava
  perform set_config('app.contexto',
    format('trabalho: desfazer conclusão %s (job %s)', v_etapa.etapa_cod, v_job.numero), true);
  v_pronto := v_job.pronto_em is not null;
  v_ids := array[v_parte.id] || v_juntas;

  update public.parte_aprovacoes_pagamento set aprovada_em = null, aprovada_por = null
  where parte_id = v_parte.id and aprovada_em is not null;

  update public.job_etapa_partes p
  set concluida_em = null,
      concluida_por = null,
      palavras_contadas = null,
      pausada = false,
      iniciada_em = coalesce(p.iniciada_em, case
        when exists (select 1 from public.parte_arquivo_palavras w where w.parte_id = p.id) then p.concluida_em
      end)
  where p.id = any (v_ids);
  foreach v_id in array v_ids loop
    perform public.registrar_evento(v_id, 'reabrir');
  end loop;
  select * into v_parte from public.job_etapa_partes where id = v_parte.id;

  update public.jobs set pronto_em = null, pronto_por = null where id = v_job.id and pronto_em is not null;

  -- 7. Aviso (R8): coordenação (menos quem desfez), o executor da parte quando foi a coordenação, e o comercial se o job
  -- estava "pronto para liberar". Sem dinheiro e sem dado sensível.
  v_dados := jsonb_strip_nulls(jsonb_build_object(
    'etapa', v_etapa.etapa_cod,
    'parte', public.parte_no_aviso(v_parte.id),
    'jobPronto', v_pronto
  ));
  perform public.avisar(
    'conclusao_desfeita',
    p_parte_id := v_parte.id,
    p_pessoas := case when v_coord and v_parte.executor_id is not null then array[v_parte.executor_id] else '{}'::uuid[] end,
    p_perfis := case when v_pronto then '{coordenacao,comercial}'::public.perfil[] else '{coordenacao}'::public.perfil[] end,
    p_sem_pessoa := v_eu,
    p_dados := v_dados
  );

  return v_parte;
end $$;

comment on function public.desfazer_conclusao(uuid, timestamptz) is
  'T-181/T-198: desfaz a conclusão de uma parte (e da FIN concluída junto). Executor: só a que ele concluiu, dentro de '
  'janela_desfazer_conclusao_s; coordenação: a qualquer momento. Recusa pagamento registrado depois da conclusão (o '
  'adiantado não impede), etapa seguinte iniciada ou concluída, job liberado, cancelado ou com nota e etapa concluída com '
  'erros; aprovação marcada pelo consultor só a coordenação desfaz (e a marcação é zerada). Parte aberta volta sem gravar. '
  'Evento reabrir, aviso conclusao_desfeita.';

-- 4. Reabrir parte concluída com custo pago (gatilho job_etapa_partes_custo_reabrir, mesmo nome) -----------------------------
create or replace function public.job_etapa_partes_custo_reabrir() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if public.custo_da_parte_pago_depois_de_concluir(old.id, old.concluida_em) then
    raise exception 'Esta parte já foi paga ao fornecedor.';
  end if;
  return new;
end $$;

-- 5. Divisão de serviço pago: salvar_alocacao ------------------------------------------------------------------------------
create or replace function public.salvar_alocacao(
  p_job_id uuid,
  p_etapas jsonb default '[]'::jsonb,
  p_partes jsonb default '[]'::jsonb,
  p_divisoes jsonb default '{}'::jsonb
) returns jsonb
language plpgsql security definer set search_path = public, pg_temp set lock_timeout = '5s' as $$
declare
  v_etapas  jsonb := coalesce(p_etapas, '[]'::jsonb);
  v_partes  jsonb := coalesce(p_partes, '[]'::jsonb);
  v_div     jsonb := coalesce(p_divisoes, '{}'::jsonb);
  v_pcs     jsonb;
  v_dets    jsonb;
  v_job     public.jobs;
  v_mud_e   uuid[] := '{}';
  v_mud_p   uuid[] := '{}';
  v_exec_p  uuid[] := '{}';
  v_rp_nova uuid[] := '{}';
  v_div_ids uuid[] := '{}';
  v_permit  text[] := '{}';
  v_mapa    jsonb := '{}'::jsonb;
  v_ret_e   jsonb;
  v_ret_p   jsonb;
  v_ret_d   jsonb := '[]'::jsonb;
  v_ret_pc  jsonb := '[]'::jsonb;
  v_and     boolean;
  v_todas   boolean;
  v_prio    timestamptz;
  v_sai     uuid[];
  v_arqs    uuid[];
  v_pc      uuid;
  v_id      uuid;
  v_mudou   boolean;
  r         record;
  d         record;
  f         record;
begin
  -- 1. Perfil, antes de qualquer leitura (T-78 D11)
  if not public.tem_perfil('{coordenacao}') then
    raise exception 'Só a coordenação altera a alocação do job.' using errcode = '42501';
  end if;

  -- 2. Formato (nada é lido nem gravado antes). Etapa: exatamente id, atualizado_em, ordem, revisor_finaliza,
  -- revisao_paralela. Parte: exatamente id, atualizado_em, executor_id, prazo, prazo_hora (os três podem ser nulos).
  if jsonb_typeof(v_etapas) <> 'array' or jsonb_typeof(v_partes) <> 'array' or jsonb_typeof(v_div) <> 'object'
     or exists (select 1 from jsonb_object_keys(v_div) k where k not in ('parciais', 'etapas')) then
    raise exception 'Dados inválidos (alocação).';
  end if;
  v_pcs := coalesce(v_div -> 'parciais', '[]'::jsonb);
  v_dets := coalesce(v_div -> 'etapas', '[]'::jsonb);
  if jsonb_typeof(v_pcs) <> 'array' or jsonb_typeof(v_dets) <> 'array' then
    raise exception 'Dados inválidos (alocação).';
  end if;
  if exists (
       select 1 from jsonb_array_elements(v_etapas) x
       where case
               when jsonb_typeof(x) <> 'object' then true
               else (select count(*) <> 5
                            or not (array_agg(k) <@ array['id', 'atualizado_em', 'ordem', 'revisor_finaliza', 'revisao_paralela'])
                     from jsonb_object_keys(x) k)
                    or jsonb_typeof(x -> 'id') <> 'string'
                    or jsonb_typeof(x -> 'atualizado_em') <> 'string'
                    or jsonb_typeof(x -> 'ordem') <> 'number'
                    or jsonb_typeof(x -> 'revisor_finaliza') <> 'boolean'
                    or jsonb_typeof(x -> 'revisao_paralela') <> 'boolean'
             end
     ) or exists (
       select 1 from jsonb_array_elements(v_partes) x
       where case
               when jsonb_typeof(x) <> 'object' then true
               else (select count(*) <> 5
                            or not (array_agg(k) <@ array['id', 'atualizado_em', 'executor_id', 'prazo', 'prazo_hora'])
                     from jsonb_object_keys(x) k)
                    or jsonb_typeof(x -> 'id') <> 'string'
                    or jsonb_typeof(x -> 'atualizado_em') <> 'string'
                    or jsonb_typeof(x -> 'executor_id') not in ('string', 'null')
                    or jsonb_typeof(x -> 'prazo') not in ('string', 'null')
                    or jsonb_typeof(x -> 'prazo_hora') not in ('string', 'null')
             end
     ) then
    raise exception 'Dados inválidos (alocação).';
  end if;
  -- Divisões: parcial nova com exatamente as 6 chaves; etapa com etapa_id, lidas e partes (1 a 200); lida com id e
  -- atualizado_em; parte com as 8 chaves, arquivo_ids lista de textos.
  if jsonb_array_length(v_pcs) > 200
     or exists (
       select 1 from jsonb_array_elements(v_pcs) x
       where case
               when jsonb_typeof(x) <> 'object' then true
               else (select count(*) <> 6
                            or not (array_agg(k) <@ array['chave', 'item_id', 'arquivo_id', 'numero', 'pagina_de', 'pagina_ate'])
                     from jsonb_object_keys(x) k)
                    or jsonb_typeof(x -> 'chave') <> 'string' or btrim(x ->> 'chave') = ''
                    or jsonb_typeof(x -> 'item_id') <> 'string'
                    or jsonb_typeof(x -> 'arquivo_id') <> 'string'
                    or jsonb_typeof(x -> 'numero') <> 'number'
                    or jsonb_typeof(x -> 'pagina_de') <> 'number'
                    or jsonb_typeof(x -> 'pagina_ate') <> 'number'
             end
     ) or exists (
       select 1 from jsonb_array_elements(v_dets) x
       where case
               when jsonb_typeof(x) <> 'object' then true
               else (select count(*) <> 3 or not (array_agg(k) <@ array['etapa_id', 'lidas', 'partes'])
                     from jsonb_object_keys(x) k)
                    or jsonb_typeof(x -> 'etapa_id') <> 'string'
                    or jsonb_typeof(x -> 'lidas') <> 'array'
                    or jsonb_typeof(x -> 'partes') <> 'array'
             end
     ) then
    raise exception 'Dados inválidos (alocação).';
  end if;
  if exists (
       select 1 from jsonb_array_elements(v_dets) x
       where jsonb_array_length(x -> 'partes') not between 1 and 200
     ) or exists (
       select 1 from jsonb_array_elements(v_dets) x, jsonb_array_elements(x -> 'lidas') l
       where case
               when jsonb_typeof(l) <> 'object' then true
               else (select count(*) <> 2 or not (array_agg(k) <@ array['id', 'atualizado_em'])
                     from jsonb_object_keys(l) k)
                    or jsonb_typeof(l -> 'id') <> 'string'
                    or jsonb_typeof(l -> 'atualizado_em') <> 'string'
             end
     ) or exists (
       select 1 from jsonb_array_elements(v_dets) x, jsonb_array_elements(x -> 'partes') p
       where case
               when jsonb_typeof(p) <> 'object' then true
               else (select count(*) <> 8
                            or not (array_agg(k) <@ array['id', 'executor_id', 'prazo', 'prazo_hora', 'palavras',
                                                          'arquivo_ids', 'parcial_id', 'parcial_chave'])
                     from jsonb_object_keys(p) k)
                    or jsonb_typeof(p -> 'id') not in ('string', 'null')
                    or jsonb_typeof(p -> 'executor_id') not in ('string', 'null')
                    or jsonb_typeof(p -> 'prazo') not in ('string', 'null')
                    or jsonb_typeof(p -> 'prazo_hora') not in ('string', 'null')
                    or jsonb_typeof(p -> 'palavras') not in ('number', 'null')
                    or jsonb_typeof(p -> 'parcial_id') not in ('string', 'null')
                    or jsonb_typeof(p -> 'parcial_chave') not in ('string', 'null')
                    or case
                         when jsonb_typeof(p -> 'arquivo_ids') <> 'array' then true
                         else exists (
                           select 1 from jsonb_array_elements(p -> 'arquivo_ids') a where jsonb_typeof(a) <> 'string'
                         )
                       end
             end
     ) then
    raise exception 'Dados inválidos (alocação).';
  end if;
  begin
    perform count(x.*) from jsonb_to_recordset(v_etapas)
      as x(id uuid, atualizado_em timestamptz, ordem smallint, revisor_finaliza boolean, revisao_paralela boolean);
    perform count(x.*) from jsonb_to_recordset(v_partes)
      as x(id uuid, atualizado_em timestamptz, executor_id uuid, prazo date, prazo_hora time);
    perform count(x.*) from jsonb_to_recordset(v_pcs)
      as x(chave text, item_id uuid, arquivo_id uuid, numero smallint, pagina_de integer, pagina_ate integer);
    perform count(x.*) from jsonb_to_recordset(v_dets) as x(etapa_id uuid);
    perform count(l.*) from jsonb_array_elements(v_dets) x,
      jsonb_to_recordset(x -> 'lidas') as l(id uuid, atualizado_em timestamptz);
    perform count(p.*) from jsonb_array_elements(v_dets) x,
      jsonb_to_recordset(x -> 'partes')
        as p(id uuid, executor_id uuid, prazo date, prazo_hora time, palavras integer, parcial_id uuid, parcial_chave text);
    perform count(a::uuid) from jsonb_array_elements(v_dets) x, jsonb_array_elements(x -> 'partes') p,
      jsonb_array_elements_text(p -> 'arquivo_ids') a;
  exception when data_exception then
    raise exception 'Dados inválidos (alocação).';
  end;
  if (select count(*) <> count(distinct x.id) from jsonb_to_recordset(v_etapas) as x(id uuid))
     or (select count(*) <> count(distinct x.id) from jsonb_to_recordset(v_partes) as x(id uuid)) then
    raise exception 'Dados inválidos (alocação).';
  end if;
  -- Divisões, sem ler o banco: parcial com número e páginas válidos e chave única, e toda usada; etapa sem repetir;
  -- lidas sem repetir; parte existente uma vez só, e entre as lidas da sua etapa; parcial_id e parcial_chave nunca
  -- juntos; chave que existe; palavras >= 0; arquivo repetido na parte.
  if exists (
       select 1 from jsonb_to_recordset(v_pcs) as x(numero smallint, pagina_de integer, pagina_ate integer)
       where x.numero < 1 or x.pagina_de < 1 or x.pagina_ate < x.pagina_de
     )
     or (select count(*) <> count(distinct x.chave) from jsonb_to_recordset(v_pcs) as x(chave text))
     or (select count(*) <> count(distinct x.etapa_id) from jsonb_to_recordset(v_dets) as x(etapa_id uuid))
     or exists (
       select 1 from jsonb_array_elements(v_dets) x
       where (select count(*) <> count(distinct l.id) from jsonb_to_recordset(x -> 'lidas') as l(id uuid))
          or exists (
               select 1 from jsonb_to_recordset(x -> 'partes') as p(id uuid)
               where p.id is not null
                 and not exists (select 1 from jsonb_to_recordset(x -> 'lidas') as l(id uuid) where l.id = p.id)
             )
     )
     or (select count(p.id) <> count(distinct p.id)
         from jsonb_array_elements(v_dets) x, jsonb_to_recordset(x -> 'partes') as p(id uuid))
     or exists (
       select 1 from jsonb_array_elements(v_dets) x,
         jsonb_to_recordset(x -> 'partes') as p(palavras integer, parcial_id uuid, parcial_chave text)
       where (p.parcial_id is not null and p.parcial_chave is not null)
          or p.palavras < 0
          or (p.parcial_chave is not null
              and not exists (select 1 from jsonb_to_recordset(v_pcs) as c(chave text) where c.chave = p.parcial_chave))
     )
     or exists (
       select 1 from jsonb_to_recordset(v_pcs) as c(chave text)
       where not exists (
         select 1 from jsonb_array_elements(v_dets) x, jsonb_to_recordset(x -> 'partes') as p(parcial_chave text)
         where p.parcial_chave = c.chave
       )
     ) then
    raise exception 'Dados inválidos (alocação).';
  end if;
  if exists (
    select 1 from jsonb_array_elements(v_dets) x, jsonb_array_elements(x -> 'partes') p
    where (select count(*) <> count(distinct a::uuid) from jsonb_array_elements_text(p -> 'arquivo_ids') a)
  ) then
    raise exception 'Arquivo repetido na parte.';
  end if;
  select coalesce(array_agg(x.etapa_id), '{}') into v_div_ids from jsonb_to_recordset(v_dets) as x(etapa_id uuid);

  -- 3. Trava do job (C1): ocupada = 55P03; inexistente = "Job não encontrado."
  v_job := public.job_travar(p_job_id);

  -- 4. Estado do job (mesmas frases da T-78)
  if v_job.aprovacao_desfeita_em is not null then
    raise exception 'Este job não está mais ativo.';
  end if;
  if v_job.cancelado_em is not null then
    raise exception 'Este job foi cancelado.';
  end if;
  if v_job.liberado_em is not null then
    raise exception 'Este job já foi liberado ao cliente.';
  end if;

  -- Nada enviado: devolve sem gravar (depois da trava e do estado, para a tela saber que o job não aceita mais).
  if jsonb_array_length(v_etapas) = 0 and jsonb_array_length(v_partes) = 0 and jsonb_array_length(v_dets) = 0 then
    return jsonb_build_object('etapas', '[]'::jsonb, 'partes', '[]'::jsonb, 'divisoes', '[]'::jsonb,
                              'parciais', '[]'::jsonb);
  end if;

  -- Linhas enviadas travadas (depois do job, C2), sempre na mesma ordem: as etapas e as partes enviadas e todas as
  -- partes das etapas com divisão.
  begin
    perform 1 from public.job_etapas e
    where e.id in (select x.id from jsonb_to_recordset(v_etapas) as x(id uuid)) or e.id = any (v_div_ids)
    order by e.id
    for update;
    perform 1 from public.job_etapa_partes p
    where p.id in (select x.id from jsonb_to_recordset(v_partes) as x(id uuid)) or p.etapa_id = any (v_div_ids)
    order by p.id
    for update;
  exception when lock_not_available then
    raise exception 'O job está sendo gravado por outra pessoa. Tente de novo.' using errcode = '55P03';
  end;

  -- 5. Etapas enviadas
  for r in
    select x.id, x.atualizado_em as lida, x.ordem, x.revisor_finaliza as rf, x.revisao_paralela as rp,
           e.id as achada, e.job_id, e.etapa_cod, e.removida_em, e.desfeita_em, e.atualizado_em as versao,
           e.ordem as ordem_atual, e.revisor_finaliza as rf_atual, e.revisao_paralela as rp_atual
    from jsonb_to_recordset(v_etapas)
      as x(id uuid, atualizado_em timestamptz, ordem smallint, revisor_finaliza boolean, revisao_paralela boolean)
    left join public.job_etapas e on e.id = x.id
    order by x.id
  loop
    if r.achada is null or r.job_id is distinct from p_job_id then
      raise exception 'Etapa não encontrada neste job.';
    end if;
    if r.removida_em is not null or r.desfeita_em is not null then
      raise exception 'Esta etapa foi removida do job.';
    end if;
    continue when r.ordem = r.ordem_atual and r.rf = r.rf_atual and r.rp = r.rp_atual;   -- igual: ignora (D3)
    if r.lida is distinct from r.versao then
      raise exception 'A alocação deste job foi alterada por outra pessoa. Feche e abra de novo.' using errcode = 'PT409';
    end if;
    if ((r.rf and not r.rf_atual) or (r.rp and not r.rp_atual)) and r.etapa_cod <> 'REV' then
      raise exception 'Só a revisão tem essa opção.';
    end if;
    if (r.rf <> r.rf_atual or r.rp <> r.rp_atual)
       and not exists (select 1 from public.job_etapa_partes p where p.etapa_id = r.id and p.concluida_em is null) then
      raise exception 'Esta etapa já foi concluída.';
    end if;
    if r.rp and not r.rp_atual then
      v_rp_nova := v_rp_nova || r.id;   -- R13, conferida com as ordens já gravadas
    end if;
    v_mud_e := v_mud_e || r.id;
  end loop;

  -- Ordem (D5): por item, as ordens novas das etapas que mudaram são as antigas delas, trocadas.
  if exists (
    select 1
    from jsonb_to_recordset(v_etapas) as x(id uuid, ordem smallint)
    join public.job_etapas e on e.id = x.id
    where x.id = any (v_mud_e)
    group by e.item_id
    having array_agg(x.ordem order by x.ordem) <> array_agg(e.ordem order by e.ordem)
  ) then
    raise exception 'Ordem das etapas inválida.';
  end if;

  -- 6. Partes enviadas (só de etapas sem divisão nesta chamada)
  for r in
    select x.id, x.atualizado_em as lida, x.executor_id, x.prazo, x.prazo_hora,
           p.id as achada, p.etapa_id, p.executor_id as exec_atual, p.prazo as prazo_atual, p.prazo_hora as hora_atual,
           p.atualizado_em as versao, e.job_id, e.removida_em, e.desfeita_em
    from jsonb_to_recordset(v_partes)
      as x(id uuid, atualizado_em timestamptz, executor_id uuid, prazo date, prazo_hora time)
    left join public.job_etapa_partes p on p.id = x.id
    left join public.job_etapas e on e.id = p.etapa_id
    order by x.id
  loop
    if r.achada is null or r.job_id is distinct from p_job_id then
      raise exception 'Parte não encontrada neste job.';
    end if;
    if r.etapa_id = any (v_div_ids) then
      raise exception 'Dados inválidos (alocação).';   -- a etapa com divisão vai inteira em p_divisoes (D2)
    end if;
    if r.removida_em is not null or r.desfeita_em is not null then
      raise exception 'Esta etapa foi removida do job.';
    end if;
    continue when r.executor_id is not distinct from r.exec_atual and r.prazo is not distinct from r.prazo_atual
                  and r.prazo_hora is not distinct from r.hora_atual;                    -- igual: ignora (D3)
    if r.lida is distinct from r.versao then
      raise exception 'A alocação deste job foi alterada por outra pessoa. Feche e abra de novo.' using errcode = 'PT409';
    end if;
    if r.prazo_hora is not null and r.prazo is null then
      raise exception 'Informe o prazo antes da hora.';
    end if;
    -- Executor novo: diferente do atual e de quem já é executor de alguma parte da etapa (T-71 Plano §3 item 6).
    if r.executor_id is not null and r.executor_id is distinct from r.exec_atual
       and not exists (
         select 1 from public.job_etapa_partes q where q.etapa_id = r.etapa_id and q.executor_id = r.executor_id
       ) then
      if not exists (select 1 from public.pessoas pe where pe.id = r.executor_id) then
        raise exception 'Este executor não está mais ativo.';
      end if;
      v_exec_p := v_exec_p || r.id;   -- conferido depois de gravar (FIN do revisor)
    end if;
    v_mud_p := v_mud_p || r.id;
  end loop;

  -- 7. Etapas com divisão (Plano §3 itens 1 a 4)
  for d in
    select x.etapa_id, x.lidas, x.partes, e.id as achada, e.job_id, e.item_id, e.removida_em, e.desfeita_em
    from jsonb_to_recordset(v_dets) as x(etapa_id uuid, lidas jsonb, partes jsonb)
    left join public.job_etapas e on e.id = x.etapa_id
    order by x.etapa_id
  loop
    if d.achada is null or d.job_id is distinct from p_job_id then
      raise exception 'Etapa não encontrada neste job.';
    end if;
    if d.removida_em is not null or d.desfeita_em is not null then
      raise exception 'Esta etapa foi removida do job.';
    end if;
    -- D2: as lidas são exatamente as partes de hoje, com a mesma versão.
    if (select count(*) from public.job_etapa_partes p where p.etapa_id = d.etapa_id) <> jsonb_array_length(d.lidas)
       or exists (
         select 1 from jsonb_to_recordset(d.lidas) as l(id uuid, atualizado_em timestamptz)
         left join public.job_etapa_partes p on p.id = l.id and p.etapa_id = d.etapa_id
         where p.id is null or p.atualizado_em is distinct from l.atualizado_em
       ) then
      raise exception 'A alocação deste job foi alterada por outra pessoa. Feche e abra de novo.' using errcode = 'PT409';
    end if;
    -- T-198: serviço pago antes de concluir não se redivide (a parte nova voltaria a "a pagar" e seria paga duas vezes).
    if exists (
      select 1 from public.job_etapa_partes q
      where q.etapa_id = d.etapa_id and q.concluida_em is null and public.custo_da_parte_esta_pago(q.id)
    ) then
      raise exception 'Esta etapa tem parte já paga ao fornecedor. Estorne o pagamento antes de mudar a divisão.';
    end if;
    -- Arquivos e parciais do item da etapa.
    if exists (
      select 1 from jsonb_array_elements(d.partes) p, jsonb_array_elements_text(p -> 'arquivo_ids') a
      where not exists (
        select 1 from public.orcamento_item_arquivos ia where ia.id = a::uuid and ia.item_id = d.item_id
      )
    ) then
      raise exception 'O arquivo precisa ser do item da etapa.';
    end if;
    if exists (
      select 1 from jsonb_to_recordset(d.partes) as p(parcial_id uuid, parcial_chave text)
      where (p.parcial_id is not null and not exists (
               select 1 from public.job_parciais pc
               where pc.id = p.parcial_id and pc.job_id = p_job_id and pc.item_id = d.item_id
             ))
         or (p.parcial_chave is not null and not exists (
               select 1 from jsonb_to_recordset(v_pcs) as c(chave text, item_id uuid)
               where c.chave = p.parcial_chave and c.item_id = d.item_id
             ))
    ) then
      raise exception 'A parcial precisa ser do mesmo job e do mesmo item da etapa.';
    end if;
    if exists (
      select 1
      from jsonb_array_elements(d.partes) p
      left join public.job_parciais pc on pc.id = (p ->> 'parcial_id')::uuid
      left join jsonb_to_recordset(v_pcs) as c(chave text, arquivo_id uuid) on c.chave = p ->> 'parcial_chave'
      cross join lateral jsonb_array_elements_text(p -> 'arquivo_ids') a
      where coalesce(pc.arquivo_id, c.arquivo_id) is not null
        and a::uuid is distinct from coalesce(pc.arquivo_id, c.arquivo_id)
    ) then
      raise exception 'O arquivo da parte precisa ser o da parcial.';
    end if;
    if exists (
      select 1 from jsonb_to_recordset(d.partes) as p(prazo date, prazo_hora time)
      where p.prazo_hora is not null and p.prazo is null
    ) then
      raise exception 'Informe o prazo antes da hora.';
    end if;
    if exists (
      select 1 from jsonb_to_recordset(d.partes) as p(executor_id uuid)
      where p.executor_id is not null and not exists (select 1 from public.pessoas pe where pe.id = p.executor_id)
    ) then
      raise exception 'Este executor não está mais ativo.';
    end if;

    -- R9: andamento não se perde.
    select bool_or(p.iniciada_em is not null or p.concluida_em is not null), bool_and(p.concluida_em is not null)
    into v_and, v_todas
    from public.job_etapa_partes p where p.etapa_id = d.etapa_id;
    if v_todas then
      raise exception 'Esta etapa já foi concluída.';
    end if;
    if v_and and (
      exists (select 1 from jsonb_to_recordset(d.partes) as p(id uuid) where p.id is null)
      or exists (
        select 1 from public.job_etapa_partes q
        where q.etapa_id = d.etapa_id and (q.iniciada_em is not null or q.concluida_em is not null)
          and not exists (
            select 1 from jsonb_array_elements(d.partes) p
            where (p ->> 'id')::uuid = q.id
              and p ->> 'parcial_chave' is null
              and (p ->> 'parcial_id')::uuid is not distinct from q.parcial_id
              and coalesce((select array_agg(a::uuid order by a::uuid) from jsonb_array_elements_text(p -> 'arquivo_ids') a), '{}')
                  = coalesce((select array_agg(pa.arquivo_id order by pa.arquivo_id) from public.parte_arquivos pa
                              where pa.parte_id = q.id and pa.arquivo_id is not null), '{}')
          )
      )
    ) then
      raise exception 'Esta etapa já tem parte iniciada ou concluída: atualize a janela.';
    end if;

    -- D4: parte que sai só se nunca foi trabalhada.
    if exists (
      select 1 from public.job_etapa_partes q
      where q.etapa_id = d.etapa_id
        and not exists (select 1 from jsonb_to_recordset(d.partes) as p(id uuid) where p.id = q.id)
        and (q.iniciada_em is not null or q.concluida_em is not null or q.palavras_contadas is not null
             or exists (select 1 from public.trabalho_eventos t where t.parte_id = q.id)
             or exists (select 1 from public.parte_arquivo_palavras w where w.parte_id = q.id)
             or exists (select 1 from public.prazo_historico h where h.parte_id = q.id))
    ) then
      raise exception 'Esta parte já tem histórico e não pode ser removida.';
    end if;

    -- Executores que já estão na etapa (item 6): aceitos nas partes dela sem nova conferência.
    v_permit := v_permit || array(
      select d.etapa_id::text || ':' || p.executor_id::text
      from public.job_etapa_partes p where p.etapa_id = d.etapa_id and p.executor_id is not null
    );
  end loop;

  -- 8. Grava (itens 5 e 6)
  perform set_config('app.contexto', format('alocação do job %s', v_job.numero), true);

  with u as (
    update public.job_etapas e
    set ordem = x.ordem, revisor_finaliza = x.revisor_finaliza, revisao_paralela = x.revisao_paralela
    from jsonb_to_recordset(v_etapas) as x(id uuid, ordem smallint, revisor_finaliza boolean, revisao_paralela boolean)
    where e.id = x.id and e.id = any (v_mud_e)
    returning e.id, e.atualizado_em
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', u.id, 'atualizado_em', u.atualizado_em) order by u.id), '[]'::jsonb)
  into v_ret_e from u;

  -- R13: revisão em paralelo que passa a verdadeira precisa de TRD viva antes, no mesmo item e destino.
  if exists (
    select 1 from public.job_etapas rv
    where rv.id = any (v_rp_nova)
      and not exists (
        select 1 from public.job_etapas t
        where t.job_id = rv.job_id and t.etapa_cod = 'TRD' and t.removida_em is null and t.desfeita_em is null
          and t.item_id is not distinct from rv.item_id and t.destino_id is not distinct from rv.destino_id
          and t.ordem < rv.ordem
      )
  ) then
    raise exception 'A revisão em paralelo precisa de uma tradução antes dela.';
  end if;

  with u as (
    update public.job_etapa_partes p
    set executor_id = x.executor_id, prazo = x.prazo, prazo_hora = x.prazo_hora
    from jsonb_to_recordset(v_partes) as x(id uuid, executor_id uuid, prazo date, prazo_hora time)
    where p.id = x.id and p.id = any (v_mud_p)
    returning p.id, p.atualizado_em
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', u.id, 'atualizado_em', u.atualizado_em) order by u.id), '[]'::jsonb)
  into v_ret_p from u;

  -- Parciais novas (nunca se apagam; refazer cria linhas novas, R11).
  for r in
    select x.chave, x.item_id, x.arquivo_id, x.numero, x.pagina_de, x.pagina_ate
    from jsonb_to_recordset(v_pcs)
      as x(chave text, item_id uuid, arquivo_id uuid, numero smallint, pagina_de integer, pagina_ate integer)
    order by x.numero, x.chave
  loop
    if not exists (
      select 1 from public.orcamento_item_arquivos ia where ia.id = r.arquivo_id and ia.item_id = r.item_id
    ) then
      raise exception 'A parcial precisa de um arquivo do item.';
    end if;
    insert into public.job_parciais (job_id, item_id, arquivo_id, numero, pagina_de, pagina_ate)
    values (p_job_id, r.item_id, r.arquivo_id, r.numero, r.pagina_de, r.pagina_ate)
    returning id into v_id;
    v_mapa := v_mapa || jsonb_build_object(r.chave, v_id);
    v_ret_pc := v_ret_pc || jsonb_build_array(jsonb_build_object('chave', r.chave, 'id', v_id));
  end loop;

  for d in
    select x.etapa_id, x.lidas, x.partes
    from jsonb_to_recordset(v_dets) as x(etapa_id uuid, lidas jsonb, partes jsonb)
    order by x.etapa_id
  loop
    -- Parte nova de etapa que tinha 1 parte herda a prioridade dela (como iniciar_parte, T-78 D4).
    select case when count(*) = 1 then max(p.priorizada_em) end into v_prio
    from public.job_etapa_partes p where p.etapa_id = d.etapa_id;

    -- Saem (D4, já conferidas): primeiro os arquivos, depois a parte; os avisos dela ficam sem parte (D5).
    select coalesce(array_agg(q.id), '{}') into v_sai
    from public.job_etapa_partes q
    where q.etapa_id = d.etapa_id
      and not exists (select 1 from jsonb_to_recordset(d.partes) as p(id uuid) where p.id = q.id);
    delete from public.parte_arquivos where parte_id = any (v_sai);
    delete from public.job_etapa_partes where id = any (v_sai);

    for f in
      select (x.v ->> 'id')::uuid as id, (x.v ->> 'executor_id')::uuid as executor_id, (x.v ->> 'prazo')::date as prazo,
             (x.v ->> 'prazo_hora')::time as prazo_hora, (x.v ->> 'palavras')::integer as palavras,
             (x.v ->> 'parcial_id')::uuid as parcial_id, x.v ->> 'parcial_chave' as parcial_chave,
             x.v -> 'arquivo_ids' as arquivo_ids, x.n::smallint as numero
      from jsonb_array_elements(d.partes) with ordinality as x(v, n)
      order by x.n
    loop
      v_pc := coalesce(f.parcial_id, (v_mapa ->> f.parcial_chave)::uuid);
      select coalesce(array_agg(a::uuid), '{}') into v_arqs from jsonb_array_elements_text(f.arquivo_ids) a;
      if f.id is null then
        insert into public.job_etapa_partes
          (etapa_id, numero, parcial_id, executor_id, prazo, prazo_hora, palavras, priorizada_em)
        values (d.etapa_id, f.numero, v_pc, f.executor_id, f.prazo, f.prazo_hora, f.palavras, v_prio)
        returning id into v_id;
        insert into public.parte_arquivos (parte_id, arquivo_id) select v_id, a from unnest(v_arqs) a;
      else
        -- Arquivos: troca só os que mudaram; a linha da parte é tocada para a versão mudar.
        v_mudou := exists (
                     select 1 from public.parte_arquivos pa
                     where pa.parte_id = f.id and pa.arquivo_id <> all (v_arqs)
                   )
                   or exists (
                     select 1 from unnest(v_arqs) a
                     where not exists (select 1 from public.parte_arquivos pa where pa.parte_id = f.id and pa.arquivo_id = a)
                   );
        if v_mudou then
          delete from public.parte_arquivos pa
          where pa.parte_id = f.id and pa.arquivo_id <> all (v_arqs);
          insert into public.parte_arquivos (parte_id, arquivo_id)
          select f.id, a from unnest(v_arqs) a
          where not exists (select 1 from public.parte_arquivos pa where pa.parte_id = f.id and pa.arquivo_id = a);
        end if;
        update public.job_etapa_partes p
        set numero = f.numero, parcial_id = v_pc, executor_id = f.executor_id, prazo = f.prazo,
            prazo_hora = f.prazo_hora, palavras = f.palavras
        where p.id = f.id
          and (v_mudou or (p.numero, p.parcial_id, p.executor_id, p.prazo, p.prazo_hora, p.palavras)
                          is distinct from (f.numero, v_pc, f.executor_id, f.prazo, f.prazo_hora, f.palavras));
      end if;
    end loop;

    v_ret_d := v_ret_d || jsonb_build_array(jsonb_build_object(
      'etapa_id', d.etapa_id,
      'partes', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'atualizado_em', p.atualizado_em)
                                           order by p.numero), '[]'::jsonb)
                 from public.job_etapa_partes p where p.etapa_id = d.etapa_id)
    ));
  end loop;

  -- Executor novo (T-70 D6), com os valores já gravados: a FIN do revisor é a escolha feita na REV. Nas etapas com
  -- divisão, quem já era executor de alguma parte da etapa não é conferido de novo.
  for r in
    select p.id
    from public.job_etapa_partes p
    where p.id = any (v_exec_p)
       or (p.etapa_id = any (v_div_ids) and p.executor_id is not null
           and (p.etapa_id::text || ':' || p.executor_id::text) <> all (v_permit))
    order by p.id
  loop
    perform public.conferir_executor_da_parte(r.id);
  end loop;

  -- 9. Devolve as versões novas das linhas gravadas
  return jsonb_build_object('etapas', v_ret_e, 'partes', v_ret_p, 'divisoes', v_ret_d, 'parciais', v_ret_pc);
end $$;

comment on function public.salvar_alocacao(uuid, jsonb, jsonb, jsonb) is
  'T-70 R14/R15 e T-71 (partes e parciais): grava a alocação do job (ordem e caixas das etapas; executor, prazo e '
  'hora das partes; divisão das etapas em partes, arquivos e parciais), numa transação, com versão por linha e, na '
  'etapa com divisão, de todas as partes lidas (PT409). Só a coordenação; recusa job desfeito, cancelado ou liberado, '
  'etapa removida, ordem que não seja troca dentro do item, caixas fora da REV ou em etapa concluída, revisão em '
  'paralelo sem tradução antes, executor novo inativo ou incapaz, parte nova ou troca de arquivos e parcial em etapa '
  'com andamento, remoção de parte com histórico e mudança de divisão em etapa com parte aberta já paga (T-198). Parte '
  'nunca trabalhada que sai é apagada (auditoria guarda a linha). Devolve {etapas, partes, divisoes, parciais}.';

-- 6. Divisão de serviço pago: começar por documento -------------------------------------------------------------------------
create or replace function public.iniciar_parte(
  p_parte_id uuid,
  p_atualizado_em timestamptz default null,
  p_arquivo_id uuid default null,
  p_divisao jsonb default null
) returns public.job_etapa_partes
language plpgsql security definer set search_path = public, pg_temp set lock_timeout = '5s' as $$
declare
  v_eu       uuid := public.pessoa_atual_id();
  v_coord    boolean := public.eh_coordenacao();
  v_parte    public.job_etapa_partes;
  v_etapa    public.job_etapas;
  v_job      public.jobs;
  v_qtd      integer;
  v_id       uuid;
  v_alvo     uuid;
  v_esperada uuid[];
  r          record;
begin
  if v_eu is null or not public.tem_perfil('{coordenacao,executor}') then
    raise exception 'Você não tem permissão para iniciar esta parte.' using errcode = '42501';
  end if;
  if p_arquivo_id is null and p_divisao is not null then
    raise exception 'Dados inválidos (divisão).';
  end if;

  v_parte := public.parte_para_trabalho(p_parte_id);
  select * into v_etapa from public.job_etapas where id = v_parte.etapa_id;
  select * into v_job from public.jobs where id = v_etapa.job_id;

  if v_parte.concluida_em is not null then
    raise exception 'Esta parte já foi concluída.';
  end if;

  -- Ação repetida (D7): já iniciada e não pausada. Com divisão, a parte do arquivo escolhido já iniciada (o
  -- segundo clique chega com o id da parte original, que agora é a do 1º arquivo), e do executor que chama.
  if p_arquivo_id is null then
    if v_parte.iniciada_em is not null and not v_parte.pausada then
      return v_parte;
    end if;
  elsif public.etapa_dividida(v_etapa.id) or v_parte.iniciada_em is not null then
    select p.* into v_parte
    from public.job_etapa_partes p
    where p.etapa_id = v_etapa.id and p.concluida_em is null and p.iniciada_em is not null and not p.pausada
      and (v_coord or p.executor_id = v_eu)
      and exists (select 1 from public.parte_arquivos pa where pa.parte_id = p.id and pa.arquivo_id = p_arquivo_id)
      and not exists (
        select 1 from public.parte_arquivos pa
        where pa.parte_id = p.id and pa.arquivo_id is not null and pa.arquivo_id <> p_arquivo_id
      );
    if found then
      return v_parte;
    end if;
    raise exception 'Esta etapa já foi dividida ou iniciada: atualize a lista.';
  end if;

  perform public.parte_conferir_versao(v_parte, p_atualizado_em);

  if v_parte.executor_id is null then
    raise exception 'Esta parte está sem executor.';
  end if;
  if v_parte.pausada then
    raise exception 'Esta parte está pausada: use Retomar.';
  end if;
  if public.job_em_standby(v_job.id) then
    raise exception 'Job em stand by: não dá para iniciar.';
  end if;

  perform set_config('app.contexto', format('trabalho: iniciar %s (job %s)', v_etapa.etapa_cod, v_job.numero), true);
  v_alvo := v_parte.id;

  if p_arquivo_id is not null then
    -- T-198: começar por documento divide a etapa; serviço pago antes de concluir não se divide.
    if public.custo_da_parte_esta_pago(v_parte.id) then
      raise exception 'Este serviço já foi pago ao fornecedor: não dá para começar por documento, que o dividiria. Marque a conclusão na janela do job ou estorne o pagamento.';
    end if;
    -- Formato: lista não vazia de {arquivo_id, palavras (inteiro >= 0 ou nulo)}, sem outras chaves.
    if p_divisao is null or jsonb_typeof(p_divisao) <> 'array' or jsonb_array_length(p_divisao) = 0
       or exists (
         select 1 from jsonb_array_elements(p_divisao) x
         where jsonb_typeof(x) <> 'object'
            or exists (select 1 from jsonb_object_keys(x) k where k not in ('arquivo_id', 'palavras'))
       ) then
      raise exception 'Dados inválidos (divisão).';
    end if;
    begin
      perform count(x.*) from jsonb_to_recordset(p_divisao) as x(arquivo_id uuid, palavras integer);
    exception when invalid_text_representation or numeric_value_out_of_range then
      raise exception 'Dados inválidos (divisão).';
    end;
    if exists (
      select 1 from jsonb_to_recordset(p_divisao) as x(arquivo_id uuid, palavras integer)
      where x.arquivo_id is null or x.palavras < 0
    ) then
      raise exception 'Dados inválidos (divisão).';
    end if;
    if (select count(*) <> count(distinct x.arquivo_id) from jsonb_to_recordset(p_divisao) as x(arquivo_id uuid)) then
      raise exception 'Arquivo repetido na divisão.';
    end if;
    if exists (
      select 1 from jsonb_to_recordset(p_divisao) as x(arquivo_id uuid)
      where not exists (
        select 1 from public.orcamento_item_arquivos a where a.id = x.arquivo_id and a.item_id = v_etapa.item_id
      )
    ) then
      raise exception 'Arquivo de outro serviço na divisão.';
    end if;
    if not exists (
      select 1 from jsonb_to_recordset(p_divisao) as x(arquivo_id uuid) where x.arquivo_id = p_arquivo_id
    ) then
      raise exception 'O arquivo escolhido não está na divisão.';
    end if;

    -- Etapa ainda inteira (uma parte, sem arquivos, sem parcial, sem andamento).
    select count(*) into v_qtd from public.job_etapa_partes where etapa_id = v_etapa.id;
    if v_qtd <> 1 or v_parte.parcial_id is not null or v_parte.iniciada_em is not null
       or exists (select 1 from public.parte_arquivos pa where pa.parte_id = v_parte.id and pa.arquivo_id is not null) then
      raise exception 'Esta etapa já foi dividida ou iniciada: atualize a lista.';
    end if;

    -- Lista completa (divisaoParaIniciar): item com 2 ou mais arquivos e exatamente os arquivos esperados.
    if (select count(*) from public.orcamento_item_arquivos a where a.item_id = v_etapa.item_id) < 2 then
      raise exception 'Este serviço não tem arquivos para dividir.';
    end if;
    v_esperada := public.divisao_esperada(v_etapa.id);
    if exists (
         select unnest(v_esperada)
         except select x.arquivo_id from jsonb_to_recordset(p_divisao) as x(arquivo_id uuid)
       ) or exists (
         select x.arquivo_id from jsonb_to_recordset(p_divisao) as x(arquivo_id uuid)
         except select unnest(v_esperada)
       ) then
      raise exception 'A divisão precisa ter todos os documentos do serviço: atualize a lista.';
    end if;

    for r in
      select x.arquivo_id, x.palavras, row_number() over (order by a.ordem, a.id) as n
      from jsonb_to_recordset(p_divisao) as x(arquivo_id uuid, palavras integer)
      join public.orcamento_item_arquivos a on a.id = x.arquivo_id
      order by a.ordem, a.id
    loop
      if r.n = 1 then
        update public.job_etapa_partes set palavras = r.palavras, numero = 1 where id = v_parte.id;
        v_id := v_parte.id;
      else
        insert into public.job_etapa_partes (etapa_id, numero, executor_id, prazo, prazo_hora, priorizada_em, palavras)
        values (v_etapa.id, r.n, v_parte.executor_id, v_parte.prazo, v_parte.prazo_hora, v_parte.priorizada_em,
                r.palavras)
        returning id into v_id;
      end if;
      insert into public.parte_arquivos (parte_id, arquivo_id) values (v_id, r.arquivo_id);
      if r.arquivo_id = p_arquivo_id then
        v_alvo := v_id;
      end if;
    end loop;
  end if;

  update public.job_etapa_partes set iniciada_em = now(), pausada = false where id = v_alvo
  returning * into v_parte;
  perform public.registrar_evento(v_alvo, 'iniciar');
  return v_parte;
end $$;

comment on function public.iniciar_parte(uuid, timestamptz, uuid, jsonb) is
  'T-78 R1/R2: grava o início da parte (evento iniciar). Com p_arquivo_id, divide a etapa inteira "um por arquivo" '
  '(p_divisao da tela, conferida: exatamente os documentos esperados, divisao_esperada) e inicia só aquele documento. '
  'Coordenação (parte com executor) e o executor da parte; recusa parte concluída, pausada, sem executor, job em '
  'stand by, desfeito, cancelado ou liberado e, com p_arquivo_id, parte já paga ao fornecedor (T-198).';

-- 7. Correção com serviço pago -----------------------------------------------------------------------------------------------
create or replace function public.desfazer_correcao(p_etapa_id uuid, p_atualizado_em timestamptz default null)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp set lock_timeout = '5s' as $$
declare
  v_job_id    uuid;
  v_job       public.jobs;
  v_etapa     public.job_etapas;
  v_pedinte   public.job_etapas;
  v_rodada    uuid[];
  v_revisor   boolean;
  v_contexto  text;
  v_inicio    timestamptz;
  v_dividida  boolean;
  r           record;
begin
  if public.pessoa_atual_id() is null or not public.eh_coordenacao() then
    raise exception 'Só a coordenação desfaz uma correção.' using errcode = '42501';
  end if;
  select e.job_id into v_job_id from public.job_etapas e where e.id = p_etapa_id;
  if v_job_id is null then
    raise exception 'Etapa não encontrada.';
  end if;

  v_job := public.job_travar(v_job_id);
  if v_job.aprovacao_desfeita_em is not null then
    raise exception 'Este job não está mais ativo.';
  end if;
  if v_job.cancelado_em is not null then
    raise exception 'Este job foi cancelado.';
  end if;
  if v_job.liberado_em is not null then
    raise exception 'Este job já foi liberado ao cliente.';
  end if;
  begin
    select * into v_etapa from public.job_etapas where id = p_etapa_id for update;
  exception when lock_not_available then
    raise exception 'O job está sendo gravado por outra pessoa. Tente de novo.' using errcode = '55P03';
  end;

  if v_etapa.removida_em is not null then
    return jsonb_build_object('etapa_id', v_etapa.correcao_de_id, 'removidas', '[]'::jsonb, 'desfeita', false);
  end if;
  if p_atualizado_em is not null and p_atualizado_em is distinct from v_etapa.atualizado_em then
    raise exception 'A alocação deste job foi alterada por outra pessoa. Feche e abra de novo.' using errcode = 'PT409';
  end if;
  if v_etapa.correcao_de_id is null
     or not ((v_etapa.etapa_cod = 'TRD' and v_etapa.origem = 'correcao')
             or (v_etapa.etapa_cod = 'EDT' and v_etapa.rodada > 1)) then
    raise exception 'Esta etapa não é de uma correção.';
  end if;

  -- A rodada: as etapas vivas criadas pelo mesmo pedido.
  select array_agg(x.id order by x.ordem), bool_or(x.revisor_finaliza), min(x.criado_em)
  into v_rodada, v_revisor, v_inicio
  from public.job_etapas x
  where x.job_id = v_job.id and x.correcao_de_id = v_etapa.correcao_de_id
    and x.removida_em is null and x.desfeita_em is null;

  -- Não solta uma rodada mais nova, que ficaria apontando para uma etapa removida.
  if exists (
    select 1 from public.job_etapas x
    where x.correcao_de_id = any (v_rodada) and x.removida_em is null and x.desfeita_em is null
  ) then
    raise exception 'Há uma correção mais nova: desfaça primeiro a mais nova.';
  end if;
  -- (c) Nunca tira trabalho concluído do histórico.
  if exists (
    select 1 from public.job_etapa_partes p where p.etapa_id = any (v_rodada) and p.concluida_em is not null
  ) then
    raise exception 'Esta correção já tem trabalho concluído: não dá para desfazer.';
  end if;
  -- T-198: nem o serviço pago antes de concluir (o pagamento ficaria sem o processo e o valor sairia do custo do job).
  if exists (
    select 1 from public.job_etapa_partes p
    where p.etapa_id = any (v_rodada) and public.custo_da_parte_esta_pago(p.id)
  ) then
    raise exception 'Esta correção tem parte já paga ao fornecedor. Estorne o pagamento antes de desfazer.';
  end if;
  if public.etapa_dividida(v_etapa.id) then
    raise exception 'A correção não vale para etapa dividida.';
  end if;

  select * into v_pedinte from public.job_etapas where id = v_etapa.correcao_de_id;
  v_dividida := public.etapa_dividida(v_pedinte.id);
  v_contexto := format('correção: desfazer na %s (job %s)', v_pedinte.etapa_cod, v_job.numero);

  perform set_config('app.contexto', v_contexto, true);
  update public.job_etapas set removida_em = now() where id = any (v_rodada);

  -- A parte única volta sempre; com a revisão dividida, só as que o pedido concluiu (T-176): as concluídas antes do
  -- pedido têm a conclusão anterior ao nascimento da rodada.
  for r in
    select p.id from public.job_etapa_partes p
    where p.etapa_id = v_pedinte.id and p.concluida_em is not null
      and (not v_dividida or p.concluida_em >= v_inicio)
    order by p.numero
  loop
    perform public.reabrir_parte(r.id);
  end loop;

  -- (d) A caixa "o revisor também finaliza" volta para a revisão que pediu.
  perform set_config('app.contexto', v_contexto, true);
  update public.job_etapas
  set com_erros = false, revisor_finaliza = revisor_finaliza or v_revisor
  where id = v_pedinte.id;
  update public.jobs set pronto_em = null, pronto_por = null where id = v_job.id and pronto_em is not null;

  return jsonb_build_object('etapa_id', v_pedinte.id, 'removidas', to_jsonb(v_rodada), 'desfeita', true);
end $$;

comment on function public.desfazer_correcao(uuid, timestamptz) is
  'T-76/T-176 R5: tira a rodada de correção (removida_em; nada se apaga), reabre a etapa que pediu (com a revisão '
  'dividida, só as partes que o pedido concluiu), limpa o "com erros" e devolve a ela a caixa do revisor. Recusa '
  'rodada com trabalho concluído, com parte já paga (T-198) ou com uma mais nova aberta. Só a coordenação; vale com o '
  'job em stand by; pedido repetido não grava. Espelho de planoDeDesfazer (correcao.ts).';
