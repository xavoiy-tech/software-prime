-- T-177 — Job cancelado com tradutor de fora que já começou a parte: a parte aparece em "A pagar" (valor a informar, ou o
-- calculado) e pode ser paga. Só vale para parte já iniciada de job CANCELADO; nenhuma outra regra muda. Resposta 32 da
-- Fernanda (rodada 5). A leitura entrega a data do cancelamento como "concluída em" (o vencimento conta dela); o pagamento
-- aceita a parte não concluída nesse caso. Sem tabela nova, mesmos grants.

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
      if exists (select 1 from public.job_etapa_partes p where p.id = v_partes[v_i] and p.concluida_em is null
          and not (v_job.cancelado_em is not null and p.iniciada_em is not null)) then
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

create or replace function public.partes_externas_dos_jobs(p_job_ids uuid[])
returns table (
  parte_id                   uuid,
  job_id                     uuid,
  etapa_id                   uuid,
  etapa_cod                  text,
  item_id                    uuid,
  destino_id                 uuid,
  etapa_ordem                smallint,
  etapa_removida             boolean,
  etapa_origem               public.origem_etapa,
  etapa_rodada               smallint,
  numero                     smallint,
  partes_na_etapa            integer,
  partes_no_grupo_da_cotacao integer,
  executor_id                uuid,
  executor_externo           boolean,
  concluida_em               timestamptz,
  prazo                      date,
  palavras                   integer,
  palavras_contadas          integer,
  parcial_id                 uuid,
  arquivo_ids                uuid[]
)
language plpgsql stable security definer set search_path = public, pg_temp as $$
#variable_conflict use_column
begin
  if public.pessoa_atual_id() is null or not public.tem_perfil('{coordenacao,financeiro}') then
    raise exception 'Só a coordenação e o financeiro leem as partes dos fornecedores externos.' using errcode = '42501';
  end if;

  if coalesce(cardinality(p_job_ids), 0) > 200 then
    raise exception 'Informe no máximo 200 jobs por vez (vieram %).', cardinality(p_job_ids);
  end if;

  return query
  select
    p.id,
    e.job_id,
    e.id,
    e.etapa_cod,
    e.item_id,
    e.destino_id,
    e.ordem,
    (e.removida_em is not null or e.desfeita_em is not null),
    e.origem,
    e.rodada,
    p.numero,
    (select count(*)::integer from public.job_etapa_partes q where q.etapa_id = e.id),
    (select count(*)::integer
       from public.job_etapas g
       join public.job_etapa_partes gp on gp.etapa_id = g.id
      where g.job_id = e.job_id and g.etapa_cod = e.etapa_cod
        and g.item_id is not distinct from e.item_id and g.destino_id is not distinct from e.destino_id
        and g.removida_em is null and g.desfeita_em is null and g.origem <> 'correcao' and g.rodada <= 1),
    case when x.tipo = 'EXT' then p.executor_id else pago.fornecedor_id end,
    coalesce(x.tipo = 'EXT', false),
    coalesce(p.concluida_em, case when j.cancelado_em is not null and p.iniciada_em is not null then j.cancelado_em end),
    p.prazo,
    p.palavras,
    p.palavras_contadas,
    p.parcial_id,
    coalesce((
      select array_agg(pa.arquivo_id order by ia.ordem, pa.arquivo_id)
      from public.parte_arquivos pa
      left join public.orcamento_item_arquivos ia on ia.id = pa.arquivo_id
      where pa.parte_id = p.id and pa.arquivo_id is not null
    ), '{}'::uuid[])
  from public.jobs j
  join public.job_etapas e on e.job_id = j.id
  join public.job_etapa_partes p on p.etapa_id = e.id
  left join public.pessoas x on x.id = p.executor_id
  -- A parte já paga (pagamento em vigor): continua com o valor pago mesmo que o executor tenha mudado.
  left join lateral (
    select c.fornecedor_id
    from public.custos c
    join public.pagamentos_fornecedores pg on pg.id = c.pagamento_id and pg.estornado_em is null
    where c.parte_id = p.id
    limit 1
  ) pago on true
  where j.id = any (coalesce(p_job_ids, '{}'::uuid[]))
    and j.aprovacao_desfeita_em is null
    and e.removida_em is null and e.desfeita_em is null
    and (x.tipo = 'EXT' or pago.fornecedor_id is not null)
  order by e.job_id, e.ordem, p.numero;
end $$;

