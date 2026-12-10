-- T-89 (N-57, parte B) — Banco das contas a pagar a fornecedores: registrar o pagamento a um fornecedor externo (de um ou
-- vários serviços) e estornar o que foi lançado com erro. Regras: AGENTS.md (regras 3, 5 e 7), docs/03, docs/07,
-- docs/14 §3.1 e §8, gestao/tarefas/T-89.md (R1, R6, R9, R10, D2, D3, Plano §3 e a Revisão da parte A), T-83 (D3, D6, D7,
-- D8, D12, §14) e a Revisão da T-85 B (itens 1 e 3 e o detalhe "valor informado para o fornecedor anterior").
--
-- Só acrescenta (a versão publicada, que não conhece estas funções, continua funcionando): nenhuma tabela, coluna,
-- política ou grant de tabela novos; ninguém ganha delete. A tabela, os gatilhos de integridade e a chave
-- (pagamento, fornecedor, moeda) são os da T-83.
--   registrar_pagamento_fornecedor  um pagamento, em reais, a UM fornecedor externo, que quita os custos listados (parte
--                                   concluída, serviço sem etapa ou intérprete, os dois últimos depois de "realizado").
--   estornar_pagamento_fornecedor   o pagamento deixa de valer (motivo obrigatório); os custos voltam a "a pagar".
--   custos_valida                   recriada: o fornecedor do custo é o da origem também quando o custo passa a apontar
--                                   para um pagamento (T-85 B, Revisão, item 3: destino e intérprete, cujo fornecedor o
--                                   orçamento pode mudar depois de existir a linha).
--
-- TUDO EM REAIS (ordem do desenvolvedor, 09/12/2026: não haverá moeda estrangeira no sistema). A função não recebe
-- moeda nem cotação: grava o pagamento em BRL, sem cotação nem valor em reais à parte, e recusa o custo de origem em
-- outra moeda (a T-140 retira o que sobrou de moeda estrangeira nas outras tabelas e funções; aqui nada novo nasce).
--
-- Quem pode (espelho de src/domain/contasAPagar.ts, PERFIS_DO_A_PAGAR; mudar um exige mudar o outro): coordenação e
-- financeiro. Os demais e o login desativado: 42501, antes de qualquer leitura; visitante e chave de serviço sem execute.
--
-- Trava dos jobs em ordem de id com job_travar (padrão da T-83 D12), como as funções do faturamento e do recebimento;
-- o estorno trava os jobs dos custos do pagamento antes do pagamento. Mensagens em português (P0001).
--
-- O valor de cada custo vem do domínio (D2 da spec; a regra de cálculo vive em src/domain/custos.ts). O banco confere o
-- que consegue:
--   - custo informado à mão (e do fornecedor atual): o valor enviado é o informado; se mudou desde que a tela abriu, recusa
--     (revisão da T-89 A, D-e);
--   - sem valor informado: por regra de cobrança (do fornecedor, em reais), o valor enviado é o do domínio; sem regra, é a
--     cotação do destino (parte) ou o valor do orçamento (serviço sem etapa e intérprete) e precisa ser igual a ela.
--   Valor informado para o fornecedor anterior não vale para o atual: a linha passa ao fornecedor atual sem o valor
--   informado (revisão da T-85 B).
--
-- Vínculo com o pagamento estornado: o custo continua apontando para o pagamento estornado (histórico) até ser pago de
-- novo ou informado de novo. Se o executor da parte mudar nesse intervalo, o gatilho da T-85 (exceção G, docs/14 §1.10)
-- apaga a linha e o vínculo fica só na auditoria: "o que este pagamento quitou" não se monta de custos depois disso.
-- O estorno devolve a lista dos custos que soltou, para a tela mostrar na hora.

-- 1. registrar_pagamento_fornecedor ---------------------------------------------------------------------------------------
-- p_custos: [{ "parte_id" | "destino_id" | "profissional_id": "<uuid>", "valor": 150.00, "regra_id": "<uuid>"?,
--              "vencimento": "2026-12-21"? }, ...]. "valor" é o que se paga por aquele custo (o do domínio, ou o informado à
-- mão). O pagamento é a soma, maior que zero, na data dada (não pode ser futura), com a forma do cadastro do fornecedor.

create function public.registrar_pagamento_fornecedor(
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
      if exists (select 1 from public.job_etapa_partes p where p.id = v_partes[v_i] and p.concluida_em is null) then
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
  'T-89 R1, R6, R10, D2 e D3: registra um pagamento em reais a um fornecedor externo, que quita os custos da lista '
  '[{parte_id | destino_id | profissional_id, valor, regra_id?, vencimento?}]: parte concluída, serviço sem etapa ou '
  'intérprete (estes depois de "realizado"), sem pagamento em vigor e do fornecedor atual da origem. Grava ou atualiza a '
  'linha de cada custo (valor congelado; o informado à mão vale se for do fornecedor atual e igual ao enviado). Recusa '
  'custo em outra moeda, data no futuro e total zero. Coordenação e financeiro.';

-- 2. estornar_pagamento_fornecedor ----------------------------------------------------------------------------------------
-- T-83 D3 e D7: o pagamento deixa de valer (motivo obrigatório); os custos que o tinham voltam a "a pagar" porque a
-- leitura só conta o pagamento em vigor. Os custos continuam apontando para ele (histórico). Devolve a lista deles.

create function public.estornar_pagamento_fornecedor(p_id uuid, p_motivo text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp set lock_timeout = '5s' as $$
declare
  v_eu     uuid := public.pessoa_atual_id();
  v_motivo text := btrim(coalesce(p_motivo, ''));
  v_jobs   uuid[];
  v_id     uuid;
  v_pag    public.pagamentos_fornecedores;
  v_custos jsonb;
begin
  if v_eu is null or not public.tem_perfil('{coordenacao,financeiro}') then
    raise exception 'Só a coordenação e o financeiro estornam pagamentos.' using errcode = '42501';
  end if;
  if v_motivo = '' then
    raise exception 'Informe o motivo do estorno.';
  end if;
  if not exists (select 1 from public.pagamentos_fornecedores p where p.id = p_id) then
    raise exception 'Pagamento não encontrado.';
  end if;

  -- Jobs dos custos do pagamento, em ordem de id (a mesma de registrar_pagamento_fornecedor).
  select array_agg(x.job_id order by x.job_id) into v_jobs
  from (select distinct c.job_id from public.custos c where c.pagamento_id = p_id) as x;
  foreach v_id in array coalesce(v_jobs, '{}') loop
    perform public.job_travar(v_id);
  end loop;

  begin
    select * into v_pag from public.pagamentos_fornecedores p where p.id = p_id for update;
  exception when lock_not_available then
    raise exception 'O pagamento está sendo gravado por outra pessoa. Tente de novo.' using errcode = '55P03';
  end;
  if v_pag.estornado_em is not null then
    raise exception 'Este pagamento já foi estornado.';
  end if;

  select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
           'custo_id', c.id, 'job_id', c.job_id, 'parte_id', c.parte_id, 'destino_id', c.destino_id,
           'profissional_id', c.profissional_id, 'valor', c.valor_final)) order by c.id), '[]'::jsonb)
  into v_custos
  from public.custos c where c.pagamento_id = p_id;

  perform set_config('app.contexto', 'pagamento a fornecedor: estornado', true);
  update public.pagamentos_fornecedores
  set estornado_em = now(), estornado_por = v_eu, motivo_estorno = v_motivo
  where id = v_pag.id
  returning * into v_pag;

  return jsonb_build_object('pagamento_id', v_pag.id, 'fornecedor_id', v_pag.fornecedor_id,
                            'estornado_em', v_pag.estornado_em, 'custos', v_custos);
end $$;

comment on function public.estornar_pagamento_fornecedor(uuid, text) is
  'T-89 R9 e T-83 D3: estorna o pagamento a fornecedor (motivo obrigatório); ele deixa de valer e os custos voltam a "a '
  'pagar". Devolve os custos que o pagamento quitava. Só coordenação e financeiro. Nada se apaga.';

-- 3. custos_valida: o fornecedor da origem também ao pagar -------------------------------------------------------------------
-- Igual à da 20261209100100, com uma condição a mais na conferência do fornecedor: também quando o custo passa a apontar
-- para um pagamento (nulo → preenchido ou outro pagamento). Quem ligar o custo ao pagamento de um fornecedor que já não
-- é o da origem (destino ou intérprete trocados no orçamento depois de haver custo) é recusado, por qualquer caminho.

create or replace function public.custos_valida() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_orcamento uuid;
  v_ok        boolean;
  v_forn      uuid;
begin
  if tg_op = 'UPDATE' then
    if old.pagamento_id is not null and exists (
      select 1 from public.pagamentos_fornecedores p where p.id = old.pagamento_id and p.estornado_em is null
    ) and (to_jsonb(old) - 'atualizado_em') is distinct from (to_jsonb(new) - 'atualizado_em') then
      raise exception 'Custo já pago não se altera.';
    end if;
    if (new.job_id, new.parte_id, new.destino_id, new.profissional_id, new.criado_por, new.criado_em)
       is distinct from (old.job_id, old.parte_id, old.destino_id, old.profissional_id, old.criado_por, old.criado_em) then
      raise exception 'O job e a origem do custo não mudam.';
    end if;
  else
    perform 1 from public.financeiro_job(new.job_id);
  end if;

  if not exists (select 1 from public.pessoas p where p.id = new.fornecedor_id and p.tipo = 'EXT') then
    raise exception 'O custo é de fornecedor externo.';
  end if;

  if tg_op = 'INSERT' then
    select j.orcamento_id into v_orcamento from public.jobs j where j.id = new.job_id;
    if new.parte_id is not null then
      v_ok := exists (
        select 1 from public.job_etapa_partes pt join public.job_etapas e on e.id = pt.etapa_id
        where pt.id = new.parte_id and e.job_id = new.job_id
      );
    elsif new.destino_id is not null then
      v_ok := exists (
        select 1 from public.orcamento_item_destinos d
        where d.id = new.destino_id and public.orcamento_do_item(d.item_id) = v_orcamento
      );
    elsif new.profissional_id is not null then
      v_ok := exists (
        select 1 from public.orcamento_destino_profissionais pr
        join public.orcamento_item_destinos d on d.id = pr.destino_id
        where pr.id = new.profissional_id and public.orcamento_do_item(d.item_id) = v_orcamento
      );
    else
      v_ok := true;  -- o check custos_origem recusa
    end if;
    if not v_ok then
      raise exception 'A origem do custo precisa ser deste job.';
    end if;
  end if;

  -- T-85 (revisão da T-83): o fornecedor é o da origem. T-89: também ao ligar ao pagamento.
  -- (origem que não é exatamente uma fica para o check custos_origem)
  if num_nonnulls(new.parte_id, new.destino_id, new.profissional_id) = 1
     and (tg_op = 'INSERT' or new.fornecedor_id is distinct from old.fornecedor_id
          or (new.pagamento_id is not null and new.pagamento_id is distinct from old.pagamento_id)) then
    select o.fornecedor_id into v_forn from public.custo_origem(new.parte_id, new.destino_id, new.profissional_id) o;
    if v_forn is distinct from new.fornecedor_id then
      raise exception 'O fornecedor do custo precisa ser o executor da parte (ou o fornecedor do serviço).';
    end if;
  end if;

  if new.pagamento_id is not null and (tg_op = 'INSERT' or new.pagamento_id is distinct from old.pagamento_id)
     and exists (select 1 from public.pagamentos_fornecedores p where p.id = new.pagamento_id and p.estornado_em is not null) then
    raise exception 'Este pagamento foi estornado.';
  end if;
  return new;
end $$;

-- 4. Permissões ---------------------------------------------------------------------------------------------------------------

revoke all on function public.registrar_pagamento_fornecedor(uuid, date, jsonb)
  from public, anon, authenticated, service_role;
grant execute on function public.registrar_pagamento_fornecedor(uuid, date, jsonb) to authenticated;
revoke all on function public.estornar_pagamento_fornecedor(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.estornar_pagamento_fornecedor(uuid, text) to authenticated;
