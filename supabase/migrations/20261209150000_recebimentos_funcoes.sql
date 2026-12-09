-- T-87 (N-55, parte B) — Banco dos recebimentos: registrar o pagamento do cliente (de um job ou de um grupo de jobs, com a
-- cotação do dia quando não é em reais) e estornar o que foi lançado com erro. Regras: AGENTS.md (regras 3, 5 e 7),
-- docs/03, docs/07, docs/14 §3.1, §7 e §8, gestao/tarefas/T-87.md (R1 a R10, D1, D3, Plano §3 e a Revisão da parte A) e
-- T-83 (D2, D3, D5, D12).
--
-- Só acrescenta (a versão publicada, que não conhece estas funções, continua funcionando): nenhuma tabela, coluna,
-- política ou grant de tabela novos; ninguém ganha delete. A tabela e os gatilhos de integridade são os da T-83.
--   registrar_recebimentos  um recebimento por job da lista, na moeda do job; em outra moeda, uma cotação do dia para o
--                           grupo e valor em reais = round(valor * cotacao, 2); aponta para a nota em vigor do job (R6);
--                           avisa o comercial "Pagamento recebido: emitir nota fiscal/invoice" (R7, uma vez por job).
--   estornar_recebimento    o recebimento deixa de valer (motivo obrigatório) e o saldo do job volta.
--
-- Quem pode (espelho de src/domain/recebimentos.ts, PERFIS_DO_RECEBIMENTO; mudar um exige mudar o outro): coordenação e
-- financeiro. Os demais e o login desativado: 42501, antes de qualquer leitura; visitante e chave de serviço sem execute.
-- O comercial só lê (política da T-83).
--
-- Todas travam os jobs em ordem de id com job_travar (padrão da T-83 D12), como as funções do faturamento (T-86).
-- Mensagens em português (P0001), as da tela (src/domain/recebimentos.ts) iguais às do domínio.
--
-- Acima do saldo: aceito (R10); o saldo fica zero e a sobra não vira crédito. Quem calcula o saldo é o domínio, que soma
-- os recebimentos em vigor DO JOB (não da nota): o pagamento ligado a uma nota estornada continua do job.

-- 1. registrar_recebimentos ---------------------------------------------------------------------------------------------
-- p_itens: [{ "job_id": "<uuid>", "valor": 1234.56 }, ...]. Baixa integral de um grupo = um item por job com saldo
-- (a tela manda o saldo de cada um); pagamento parcial = um item. Uma data, uma forma e uma cotação para o grupo.

create function public.registrar_recebimentos(
  p_itens   jsonb,
  p_data    date,
  p_forma   text,
  p_cotacao numeric default null
) returns jsonb
language plpgsql security definer set search_path = public, pg_temp set lock_timeout = '5s' as $$
declare
  v_eu      uuid := public.pessoa_atual_id();
  v_forma   text := btrim(coalesce(p_forma, ''));
  v_item    jsonb;
  v_txt     text;
  v_jobs    uuid[] := '{}';
  v_valores numeric[] := '{}';
  v_valor   numeric;
  v_uuid    uuid;
  v_ordem   uuid[];
  v_i       integer;
  v_id      uuid;
  v_job     public.jobs;
  v_f       record;
  v_moeda   public.moeda;
  v_moedas  integer;
  v_brl     numeric(14,2);
  v_nota    uuid;
  v_rec     uuid;
  v_novos   uuid[] := '{}';
  v_avisos  integer := 0;
  v_texto   text;
begin
  if v_eu is null or not public.tem_perfil('{coordenacao,financeiro}') then
    raise exception 'Só a coordenação e o financeiro registram pagamentos.' using errcode = '42501';
  end if;

  -- Entrada: a lista, cada valor, a data, a forma.
  if p_itens is null or jsonb_typeof(p_itens) <> 'array' or jsonb_array_length(p_itens) = 0 then
    raise exception 'Escolha ao menos um job.';
  end if;
  if jsonb_array_length(p_itens) > 500 then
    raise exception 'Pagamentos demais de uma vez.';
  end if;
  for v_item in select value from jsonb_array_elements(p_itens) loop
    if jsonb_typeof(v_item) <> 'object' then
      raise exception 'Job não encontrado.';
    end if;
    v_txt := v_item ->> 'job_id';
    if v_txt is null or v_txt !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      raise exception 'Job não encontrado.';
    end if;
    v_uuid := v_txt::uuid;
    if v_uuid = any (v_jobs) then
      raise exception 'Job repetido na lista.';
    end if;
    v_txt := v_item ->> 'valor';
    if v_txt is null or btrim(v_txt) = '' then
      raise exception 'Informe o valor.';
    end if;
    if jsonb_typeof(v_item -> 'valor') not in ('number', 'string') or v_txt !~ '^-?[0-9]+(\.[0-9]+)?$' then
      raise exception 'Valor inválido.';
    end if;
    v_valor := v_txt::numeric;
    if v_valor <= 0 then
      raise exception 'O valor precisa ser maior que zero.';
    end if;
    if v_valor <> round(v_valor, 2) then
      raise exception 'O valor precisa ter no máximo duas casas decimais.';
    end if;
    if v_valor >= 1000000000000 then
      raise exception 'Valor ou cotação grande demais.';
    end if;
    v_jobs := v_jobs || v_uuid;
    v_valores := v_valores || v_valor;
  end loop;
  if p_data is null then
    raise exception 'Informe a data.';
  end if;
  if v_forma = '' then
    raise exception 'Escolha a forma de pagamento.';
  end if;
  if not exists (select 1 from public.formas_pagamento f where f.codigo = v_forma and f.uso_cliente and f.ativo) then
    raise exception 'Esta forma de pagamento não está disponível para clientes.';
  end if;

  -- Jobs em ordem de id (a mesma ordem de trava de todas as funções do financeiro).
  select array_agg(x.id order by x.id) into v_ordem from unnest(v_jobs) as x(id);
  foreach v_id in array v_ordem loop
    v_job := public.job_travar(v_id);
    if v_job.aprovacao_desfeita_em is not null then
      raise exception 'Este job não está mais ativo.';
    end if;
    if v_job.cancelado_em is not null then
      raise exception 'Este job foi cancelado.';
    end if;
    perform 1 from public.faturamento_job(v_id);   -- recusa job sem a cópia congelada
  end loop;

  -- Moeda: a do job (T-83 D5); o grupo todo na mesma, com uma cotação só.
  select count(distinct f.fj_moeda), min(f.fj_moeda::text)::public.moeda into v_moedas, v_moeda
  from unnest(v_jobs) as i(id), lateral public.faturamento_job(i.id) f;
  if v_moedas > 1 then
    raise exception 'Jobs em moedas diferentes não se baixam juntos.';
  end if;
  if v_moeda = 'BRL' then
    if p_cotacao is not null then
      raise exception 'Recebimento em reais não tem cotação.';
    end if;
  else
    if p_cotacao is null or p_cotacao <= 0 then
      raise exception 'Informe a cotação.';
    end if;
    if p_cotacao <> round(p_cotacao, 4) then
      raise exception 'Use no máximo 4 casas decimais';
    end if;
    if p_cotacao >= 1000000 then
      raise exception 'Cotação grande demais';
    end if;
  end if;

  -- Confere o valor em reais de cada um antes de gravar qualquer linha.
  if v_moeda <> 'BRL' then
    for v_i in 1 .. cardinality(v_jobs) loop
      if v_valores[v_i] * p_cotacao >= 1000000000000 then
        raise exception 'Valor ou cotação grande demais.';
      end if;
      if round(v_valores[v_i] * p_cotacao, 2) <= 0 then
        raise exception 'O valor em reais ficou zerado: confira o valor e a cotação.';
      end if;
    end loop;
  end if;

  perform set_config('app.contexto', 'recebimento: pagamento registrado', true);
  for v_i in 1 .. cardinality(v_jobs) loop
    v_id := v_jobs[v_i];
    v_brl := case when v_moeda <> 'BRL' then round(v_valores[v_i] * p_cotacao, 2) end;

    -- R6: o recebimento aponta para a nota em vigor do job, se houver.
    select d.id into v_nota
    from public.documento_fiscal_jobs v join public.documentos_fiscais d on d.id = v.documento_fiscal_id
    where v.job_id = v_id and d.estornado_em is null
    order by d.emissao desc, d.criado_em desc
    limit 1;

    insert into public.recebimentos (job_id, documento_fiscal_id, valor, moeda, data, forma_pagamento, cotacao, valor_brl)
    values (v_id, v_nota, v_valores[v_i], v_moeda, p_data, v_forma, p_cotacao, v_brl)
    returning id into v_rec;
    v_novos := v_novos || v_rec;

    -- R7 (espelho de avisoNoRecebimento, src/domain/recebimentos.ts): empresa que paga adiantado, com nota ou invoice,
    -- sem nota emitida, valor maior que zero e sem aviso "faturar" antes (lido ou não: a liberação também não repete).
    select * into v_f from public.faturamento_job(v_id);
    if v_f.fj_antecipado and not v_f.fj_pessoa_fisica and v_f.fj_documento <> 'sem'
       and coalesce(v_f.fj_valor, 0) > 0 and v_nota is null
       and not exists (select 1 from public.avisos a where a.job_id = v_id and a.tipo = 'faturar') then
      v_texto := case v_f.fj_documento
        when 'invoice' then 'Pagamento recebido: emitir invoice'
        else 'Pagamento recebido: emitir nota fiscal'
      end;
      v_avisos := v_avisos + public.avisar('faturar', p_job_id := v_id, p_perfis := '{comercial}', p_texto := v_texto);
    end if;
  end loop;

  return jsonb_build_object('recebimento_ids', to_jsonb(v_novos), 'avisos_criados', v_avisos);
end $$;

comment on function public.registrar_recebimentos(jsonb, date, text, numeric) is
  'T-87 R3, R4, R6, R7 e R10: registra um recebimento por job da lista [{job_id, valor}], na moeda do job (grupo na '
  'mesma moeda); fora do real exige a cotação do dia (4 casas) e grava valor_brl = round(valor * cotacao, 2); aponta '
  'para a nota em vigor do job; cria o aviso "faturar" ao comercial quando a empresa paga adiantado sem nota (uma vez '
  'por job). Valor acima do saldo é aceito. Coordenação e financeiro; recusa job desfeito ou cancelado.';

-- 2. estornar_recebimento -----------------------------------------------------------------------------------------------
-- T-83 D3: o recebimento deixa de valer (motivo obrigatório); o saldo do job volta porque a leitura só soma os em vigor.
-- Não mexe em nota nem em aviso. O job é travado antes do recebimento (mesma ordem das demais funções).

create function public.estornar_recebimento(p_id uuid, p_motivo text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp set lock_timeout = '5s' as $$
declare
  v_eu     uuid := public.pessoa_atual_id();
  v_motivo text := btrim(coalesce(p_motivo, ''));
  v_job    uuid;
  v_rec    public.recebimentos;
begin
  if v_eu is null or not public.tem_perfil('{coordenacao,financeiro}') then
    raise exception 'Só a coordenação e o financeiro estornam pagamentos.' using errcode = '42501';
  end if;
  if v_motivo = '' then
    raise exception 'Informe o motivo do estorno.';
  end if;
  select r.job_id into v_job from public.recebimentos r where r.id = p_id;
  if v_job is null then
    raise exception 'Recebimento não encontrado.';
  end if;

  perform public.job_travar(v_job);
  begin
    select * into v_rec from public.recebimentos r where r.id = p_id for update;
  exception when lock_not_available then
    raise exception 'O recebimento está sendo gravado por outra pessoa. Tente de novo.' using errcode = '55P03';
  end;
  if v_rec.estornado_em is not null then
    raise exception 'Este recebimento já foi estornado.';
  end if;

  perform set_config('app.contexto', 'recebimento: pagamento estornado', true);
  update public.recebimentos
  set estornado_em = now(), estornado_por = v_eu, motivo_estorno = v_motivo
  where id = v_rec.id
  returning * into v_rec;

  return jsonb_build_object('recebimento_id', v_rec.id, 'job_id', v_rec.job_id, 'estornado_em', v_rec.estornado_em);
end $$;

comment on function public.estornar_recebimento(uuid, text) is
  'T-87 R5 e T-83 D3: estorna o recebimento (motivo obrigatório); ele deixa de valer e o saldo do job volta. Só '
  'coordenação e financeiro. Nada se apaga.';

-- 3. Permissões ---------------------------------------------------------------------------------------------------------

revoke all on function public.registrar_recebimentos(jsonb, date, text, numeric)
  from public, anon, authenticated, service_role;
grant execute on function public.registrar_recebimentos(jsonb, date, text, numeric) to authenticated;
revoke all on function public.estornar_recebimento(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.estornar_recebimento(uuid, text) to authenticated;
