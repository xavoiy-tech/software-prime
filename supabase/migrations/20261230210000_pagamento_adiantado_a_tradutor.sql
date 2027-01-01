-- T-198 (resposta de 30/12, pergunta 12) — o financeiro registra o pagamento do tradutor "adiantado" antes de o serviço
-- terminar. Regras: gestao/tarefas/T-198.md (PR 2), docs/06 "Quando o fornecedor recebe", docs/07 e docs/14.
--
-- Três funções recriadas com a mesma assinatura e as mesmas permissões (create or replace mantém os grants): cada uma é a
-- cópia da última versão mais o trecho marcado "T-198".
--   registrar_pagamento_fornecedor   20261216120000_cancelado_com_parte_feita_a_pagar.sql: aceita a parte não concluída
--                                    de tradutor com pagamento_modo 'antecipado', em job não cancelado e não liberado.
--   desfazer_conclusao               20261217100100_desfazer_conclusao.sql: o pagamento só impede se foi registrado
--   job_etapa_partes_custo_reabrir   20261209100000_custos_funcoes.sql: depois da conclusão.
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
