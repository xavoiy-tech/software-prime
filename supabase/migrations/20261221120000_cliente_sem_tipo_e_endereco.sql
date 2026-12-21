-- T-126 (parte 1): cliente sem tipo (PF/PJ em branco), endereço do cliente e a condição "15 dias após a entrega".
-- Respostas do desenvolvedor de 21/12 (gestao/tarefas/T-126.md): a planilha de clientes não diz se é pessoa física ou
-- jurídica (o campo fica em branco até alguém escolher); o endereço ganha campo próprio; 49 clientes pagam em 15 dias
-- (condição nova). Regras: AGENTS.md (regras 5, 6 e 7), docs/14 §4.11, §4.15 e §4.18.
--
-- Só acrescenta ou afrouxa (a versão publicada continua funcionando):
--   clientes.tipo                  aceita nulo (= não informado; o sistema trata como empresa). O padrão 'pf' fica
--                                  para quem insere sem dizer o tipo; salvar_cliente grava nulo quando a tela manda vazio.
--   cliente_dados_fiscais.endereco texto aparado; nulo = sem endereço. Mesma RLS, grants e auditoria sem valores da tabela
--                                  (coordenação, comercial e financeiro leem e gravam; executor nunca; ninguém apaga).
--   condição d15                   "15 dias após a entrega do serviço", modo nota, logo depois de "14 dias".
--   salvar_cliente                 mesma assinatura: tipo vazio = nulo; chave `endereco` como a `documento` (ausente =
--                                  não mexe), as duas na mesma linha de cliente_dados_fiscais.
--   reservar_numero_orcamento      cliente sem tipo guarda o solicitante, como empresa (`is distinct from 'pf'`).
--   salvar_orcamento_e_parcelas    cliente sem tipo pode ter parcelas, como empresa (comparação à prova de nulo).
-- As demais leituras do tipo já tratam nulo como empresa: liberação, faturamento, cobrança e financeiro do job usam
-- `is distinct from 'pf'` / `is not distinct from 'pf'`; acrescentar_solicitante recusa só `= 'pf'`; criar_cliente_pendente
-- continua exigindo o tipo do cliente novo (cliente novo nasce como hoje).

-- 1. Tipo do cliente em branco ---------------------------------------------------------------------------------------------

alter table public.clientes alter column tipo drop not null;

comment on column public.clientes.tipo is
  'pf, pj, agencia ou estrangeira. Nulo = não informado (clientes da planilha, T-126): tratado como empresa '
  '(pede solicitante, pode ter parcelas, usa a tabela de preços padrão de pessoa jurídica). Padrão pf.';

-- 2. Endereço do cliente ---------------------------------------------------------------------------------------------------
-- Fica junto do documento (dado do cliente que o executor não lê; fora do histórico com valores). Nenhum grant novo:
-- os de tabela (select, insert, update para authenticated) já cobrem a coluna.

alter table public.cliente_dados_fiscais add column endereco text;

comment on column public.cliente_dados_fiscais.endereco is
  'Endereço do cliente, como digitado (aparado); nulo = sem endereço (T-126).';
comment on table public.cliente_dados_fiscais is
  'CPF/CNPJ/Tax ID e endereço do cliente: lidos por coordenação, comercial e financeiro; nunca por executor. A auditoria '
  'não copia os valores.';

-- 3. Condição "15 dias após a entrega do serviço" ---------------------------------------------------------------------------
-- Logo depois de "14 dias": as seguintes andam uma posição na ordem (dado de referência; nada mais muda).

update public.condicoes_pagamento
set ordem = ordem + 1
where ordem > (select c.ordem from public.condicoes_pagamento c where c.codigo = 'd14')
  and not exists (select 1 from public.condicoes_pagamento c where c.codigo = 'd15');

insert into public.condicoes_pagamento (codigo, nome, modo, dias, fora_o_mes, ordem)
select 'd15', '15 dias após a entrega do serviço', 'nota', 15, false, c.ordem + 1
from public.condicoes_pagamento c
where c.codigo = 'd14'
on conflict (codigo) do nothing;

-- 4. salvar_cliente --------------------------------------------------------------------------------------------------------
-- Igual à de 20261206160000_clientes.sql, com duas mudanças:
--   tipo: vazio ou ausente = nulo (antes caía em 'pf' e gravaria pessoa física sem ninguém escolher);
--   endereco: como documento (ausente = não mexe); só as chaves que vieram mudam na linha de cliente_dados_fiscais.
-- dados: { id?, nome, tipo, email, telefone, cliente_desde, atendente_id, moeda, valor_minimo, urgencia_pct,
--          bv_tipo, bv_valor, condicao_pagamento, condicao_dias, condicao_texto, documento_fiscal,
--          forma_pagamento, particularidades_trabalho, particularidades_financeiro, obs,
--          follow_up_ultimo, follow_up_dias,
--          documento?, endereco?,                        (ausente = não mexe)
--          solicitantes: [{ id?, nome, email, telefone? }],   (o conjunto ativo; os que não vierem são desativados)
--          precos: [{ servico, direcao, idioma_origem, idioma_destino, unidade, valor }] }

create or replace function public.salvar_cliente(dados jsonb, atualizado_em_esperado timestamptz default null)
returns uuid
language plpgsql security invoker set search_path = public as $$
declare
  v_id         uuid;
  v_nome       text;
  v_moeda      public.moeda;
  v_tipo       public.tipo_cliente;
  v_atual      timestamptz;
  v_tem_doc    boolean;
  v_tem_end    boolean;
  v_sol        jsonb;
  v_sol_id     uuid;
  v_sol_ids    uuid[] := '{}';
  v_preco      jsonb;
  v_constraint text;
begin
  if not public.tem_perfil(array['coordenacao', 'comercial', 'financeiro']::public.perfil[]) then
    raise exception 'Você não tem permissão para alterar clientes.' using errcode = '42501';
  end if;
  if dados is null or jsonb_typeof(dados) <> 'object' then
    raise exception 'Dados inválidos (cliente).';
  end if;
  if jsonb_typeof(coalesce(dados -> 'solicitantes', '[]'::jsonb)) <> 'array'
     or jsonb_typeof(coalesce(dados -> 'precos', '[]'::jsonb)) <> 'array' then
    raise exception 'Dados inválidos (solicitantes ou preços).';
  end if;

  v_nome := btrim(coalesce(dados ->> 'nome', ''));
  if v_nome = '' then
    raise exception 'Informe o nome do cliente';
  end if;

  begin
    v_id := nullif(dados ->> 'id', '')::uuid;
    v_moeda := coalesce(nullif(dados ->> 'moeda', ''), 'BRL')::public.moeda;
    v_tipo := nullif(dados ->> 'tipo', '')::public.tipo_cliente;
  exception when invalid_text_representation then
    raise exception 'Dados inválidos (cliente, tipo ou moeda).';
  end;

  begin
    -- 1. Cliente: trava a linha, confere se ninguém salvou antes e grava (inserção ou alteração)
    if v_id is not null then
      select atualizado_em into v_atual from public.clientes where id = v_id for update;
      if not found then
        raise exception 'Cliente não encontrado.';
      end if;
      if atualizado_em_esperado is not null and atualizado_em_esperado is distinct from v_atual then
        raise exception 'Este cliente foi alterado por outra pessoa. Feche e abra de novo.' using errcode = 'PT409';
      end if;
    end if;

    insert into public.clientes (
      id, nome, tipo, email, telefone, cliente_desde, atendente_id, moeda, valor_minimo, urgencia_pct,
      bv_tipo, bv_valor, condicao_pagamento, condicao_dias, condicao_texto, documento_fiscal, forma_pagamento,
      particularidades_trabalho, particularidades_financeiro, obs, follow_up_ultimo, follow_up_dias,
      pendente, criado_por
    ) values (
      coalesce(v_id, gen_random_uuid()),
      v_nome,
      v_tipo,
      nullif(btrim(coalesce(dados ->> 'email', '')), ''),
      nullif(btrim(coalesce(dados ->> 'telefone', '')), ''),
      nullif(dados ->> 'cliente_desde', '')::date,
      nullif(dados ->> 'atendente_id', '')::uuid,
      v_moeda,
      nullif(dados ->> 'valor_minimo', '')::numeric,
      coalesce(nullif(dados ->> 'urgencia_pct', '')::numeric, 0),
      coalesce(nullif(dados ->> 'bv_tipo', ''), 'pct')::public.tipo_valor,
      nullif(dados ->> 'bv_valor', '')::numeric,
      nullif(dados ->> 'condicao_pagamento', ''),
      nullif(dados ->> 'condicao_dias', '')::integer,
      nullif(btrim(coalesce(dados ->> 'condicao_texto', '')), ''),
      coalesce(nullif(dados ->> 'documento_fiscal', ''), 'nf')::public.documento_fiscal,
      nullif(dados ->> 'forma_pagamento', ''),
      nullif(btrim(coalesce(dados ->> 'particularidades_trabalho', '')), ''),
      nullif(btrim(coalesce(dados ->> 'particularidades_financeiro', '')), ''),
      nullif(btrim(coalesce(dados ->> 'obs', '')), ''),
      nullif(dados ->> 'follow_up_ultimo', '')::date,
      coalesce(nullif(dados ->> 'follow_up_dias', '')::integer, 30),
      false,
      public.pessoa_atual_id()
    )
    on conflict (id) do update
    set nome = excluded.nome, tipo = excluded.tipo, email = excluded.email, telefone = excluded.telefone,
        cliente_desde = excluded.cliente_desde, atendente_id = excluded.atendente_id, moeda = excluded.moeda,
        valor_minimo = excluded.valor_minimo, urgencia_pct = excluded.urgencia_pct, bv_tipo = excluded.bv_tipo,
        bv_valor = excluded.bv_valor, condicao_pagamento = excluded.condicao_pagamento,
        condicao_dias = excluded.condicao_dias, condicao_texto = excluded.condicao_texto,
        documento_fiscal = excluded.documento_fiscal, forma_pagamento = excluded.forma_pagamento,
        particularidades_trabalho = excluded.particularidades_trabalho,
        particularidades_financeiro = excluded.particularidades_financeiro, obs = excluded.obs,
        follow_up_ultimo = excluded.follow_up_ultimo, follow_up_dias = excluded.follow_up_dias,
        pendente = false
    returning id into v_id;

    -- 2. Documento e endereço (só os que vierem; ausente = não mexe), na mesma linha
    v_tem_doc := dados ? 'documento';
    v_tem_end := dados ? 'endereco';
    if v_tem_doc or v_tem_end then
      insert into public.cliente_dados_fiscais as f (cliente_id, documento, endereco)
      values (
        v_id,
        case when v_tem_doc then nullif(btrim(coalesce(dados ->> 'documento', '')), '') end,
        case when v_tem_end then nullif(btrim(coalesce(dados ->> 'endereco', '')), '') end
      )
      on conflict (cliente_id) do update
      set documento = case when v_tem_doc then excluded.documento else f.documento end,
          endereco = case when v_tem_end then excluded.endereco else f.endereco end;
    end if;

    -- 3. Solicitantes: a lista recebida é o conjunto ativo; os que não vieram são desativados
    for v_sol in select * from jsonb_array_elements(coalesce(dados -> 'solicitantes', '[]'::jsonb)) loop
      v_sol_id := nullif(v_sol ->> 'id', '')::uuid;
      if v_sol_id is not null then
        update public.cliente_solicitantes
        set nome = btrim(coalesce(v_sol ->> 'nome', '')),
            email = nullif(btrim(coalesce(v_sol ->> 'email', '')), ''),
            ativo = true
        where id = v_sol_id and cliente_id = v_id;
        if not found then
          raise exception 'Solicitante não encontrado neste cliente.';
        end if;
      else
        insert into public.cliente_solicitantes (cliente_id, nome, email, telefone)
        values (v_id,
                btrim(coalesce(v_sol ->> 'nome', '')),
                nullif(btrim(coalesce(v_sol ->> 'email', '')), ''),
                nullif(btrim(coalesce(v_sol ->> 'telefone', '')), ''))
        returning id into v_sol_id;
      end if;
      v_sol_ids := v_sol_ids || v_sol_id;
    end loop;
    update public.cliente_solicitantes
    set ativo = false
    where cliente_id = v_id and ativo and not (id = any (v_sol_ids));

    -- 4. Preços: upsert pela chave; serviço vazio grava valor nulo (não apaga a linha). Moeda = a do cliente.
    for v_preco in select * from jsonb_array_elements(coalesce(dados -> 'precos', '[]'::jsonb)) loop
      insert into public.cliente_precos (cliente_id, servico, direcao, idioma_origem, idioma_destino, unidade, valor, moeda)
      values (v_id,
              (v_preco ->> 'servico')::public.servico_preco,
              nullif(v_preco ->> 'direcao', '')::public.direcao,
              nullif(v_preco ->> 'idioma_origem', ''),
              nullif(v_preco ->> 'idioma_destino', ''),
              (v_preco ->> 'unidade')::public.unidade,
              nullif(v_preco ->> 'valor', '')::numeric,
              v_moeda)
      on conflict on constraint cliente_precos_chave do update
      set unidade = excluded.unidade, valor = excluded.valor, moeda = excluded.moeda, ativo = true;
    end loop;
    -- Se a moeda do cliente mudou, as linhas que não vieram (ex.: preço por par) acompanham.
    update public.cliente_precos set moeda = v_moeda where cliente_id = v_id and moeda <> v_moeda;
  exception
    when unique_violation then
      raise exception 'Cadastro repetido (solicitante ou preço duplicado).';
    when check_violation then
      get stacked diagnostics v_constraint = constraint_name;
      raise exception 'Algum dado foi recusado: confira os valores, o B.V., a urgência, os dias e a tabela de preço.'
        using detail = v_constraint;
    when foreign_key_violation then
      raise exception 'Atendente, condição de pagamento, forma de pagamento ou idioma inexistente.';
    when invalid_text_representation or numeric_value_out_of_range or invalid_datetime_format
         or datetime_field_overflow or datatype_mismatch then
      raise exception 'Dados inválidos (valores, datas ou opções).';
  end;

  return v_id;
end $$;

revoke execute on function public.salvar_cliente(jsonb, timestamptz) from public, anon;
grant execute on function public.salvar_cliente(jsonb, timestamptz) to authenticated;

-- 5. reservar_numero_orcamento ---------------------------------------------------------------------------------------------
-- Igual à de 20261209140000_orcamento_novo_em_real.sql; só a comparação do solicitante passa a ser à prova de nulo
-- (cliente sem tipo guarda o solicitante, como empresa). Mesma assinatura, grants preservados.

create or replace function public.reservar_numero_orcamento(p_dados jsonb) returns jsonb
language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  v_cliente_id uuid;
  v_nome       text;
  v_tipo       public.tipo_cliente;
  v_sol_nome   text;
  v_consultor  uuid;
  v_recebido   date;
  v_cli        public.clientes;
  v_novo       jsonb;
  v_sol_id     uuid;
  v_orc        public.orcamentos;
  v_cons_tipo  public.tipo_pessoa;
  v_cons_ativo boolean;
begin
  if not public.tem_perfil('{coordenacao,comercial}') then
    raise exception 'Você não tem permissão para reservar número de orçamento.' using errcode = '42501';
  end if;
  if p_dados is null or jsonb_typeof(p_dados) <> 'object' then
    raise exception 'Dados inválidos (reserva de número).';
  end if;

  begin
    v_cliente_id := nullif(p_dados ->> 'cliente_id', '')::uuid;
    v_nome := btrim(regexp_replace(coalesce(p_dados ->> 'cliente_nome', ''), '[[:space:]]+', ' ', 'g'));
    v_tipo := nullif(p_dados ->> 'cliente_tipo', '')::public.tipo_cliente;
    v_sol_nome := nullif(btrim(regexp_replace(coalesce(p_dados ->> 'solicitante_nome', ''), '[[:space:]]+', ' ', 'g')), '');
    v_consultor := nullif(p_dados ->> 'consultor_id', '')::uuid;
    v_recebido := coalesce(
      nullif(p_dados ->> 'recebido_em', '')::date,
      (now() at time zone 'America/Sao_Paulo')::date
    );
  exception when invalid_text_representation or invalid_datetime_format or datetime_field_overflow then
    raise exception 'Dados inválidos (cliente, consultor ou data).';
  end;

  -- 1. Cliente: o escolhido, ou o digitado (acha o que já existe ou cria um pendente)
  if v_cliente_id is null then
    if v_nome = '' then
      raise exception 'Informe o cliente para reservar o número.';
    end if;
    v_novo := public.criar_cliente_pendente(v_nome, v_tipo, v_sol_nome);
    v_cliente_id := (v_novo ->> 'id')::uuid;
  end if;
  select * into v_cli from public.clientes where id = v_cliente_id and ativo;
  if not found then
    raise exception 'Cliente não encontrado ou desativado.';
  end if;

  -- 2. Solicitante (empresa ou cliente sem tipo): o que já está no cadastro do cliente, senão o nome digitado
  if v_sol_nome is not null and v_cli.tipo is distinct from 'pf' then
    select id into v_sol_id from public.cliente_solicitantes
    where cliente_id = v_cli.id and ativo and public.chave_de_nome(nome) = public.chave_de_nome(v_sol_nome)
    order by criado_em, id
    limit 1;
  else
    v_sol_nome := null;
  end if;

  -- 3. Consultor, se veio: da equipe interna e ativo (inexistente cai na chave estrangeira, abaixo)
  if v_consultor is not null then
    select tipo, ativo into v_cons_tipo, v_cons_ativo from public.pessoas where id = v_consultor;
    if found then
      if v_cons_tipo <> 'INT' then
        raise exception 'O consultor precisa ser da equipe interna.';
      end if;
      if not v_cons_ativo then
        raise exception 'O consultor está desativado.';
      end if;
    end if;
  end if;

  -- 4. Orçamento mínimo ("A completar"); o gatilho dá o número
  begin
    insert into public.orcamentos (cliente_id, solicitante_id, solicitante_nome, consultor_id, recebido_em, moeda)
    values (v_cli.id, v_sol_id, case when v_sol_id is null then v_sol_nome end, v_consultor, v_recebido, 'BRL')
    returning * into v_orc;
  exception when foreign_key_violation then
    raise exception 'Consultor não encontrado.';
  end;

  return jsonb_build_object(
    'id', v_orc.id,
    'numero', v_orc.numero,
    'cliente_id', v_cli.id,
    'cliente_nome', v_cli.nome,
    'cliente_criado', coalesce((v_novo ->> 'criado')::boolean, false),
    'solicitante_id', v_orc.solicitante_id,
    'atualizado_em', v_orc.atualizado_em
  );
end $$;

comment on function public.reservar_numero_orcamento(jsonb) is
  'T-52 R1/R2: cria o orçamento mínimo (só o cliente; cliente novo vira pendente) e devolve id, número e dados '
  'do cliente. A moeda do orçamento nasce sempre em BRL (T-139), mesmo com cliente antigo em USD. O número nasce '
  'no insert (gatilho) e volta se algo falhar. Cliente sem tipo guarda o solicitante, como empresa (T-126). '
  'Coordenação e comercial.';

-- 6. salvar_orcamento_e_parcelas -------------------------------------------------------------------------------------------
-- Igual à de 20261210160000_orcamento_parcelas.sql; só a leitura de "é pessoa física" passa a ser à prova de nulo
-- (cliente sem tipo = empresa). Mesma assinatura; o revoke/grant de lá é repetido aqui.

create or replace function public.salvar_orcamento_e_parcelas(dados jsonb, atualizado_em_esperado timestamptz default null)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_tem_parcelas boolean;
  v_lista        jsonb;
  v_r            jsonb;
  v_orc          public.orcamentos;
  v_pf           boolean;
  v_cond         public.condicoes_pagamento;
  v_n            integer;
  v_qtd          integer;
  v_item         jsonb;
  v_pos          bigint;
  v_valor_t      text;
  v_valor        numeric;
  v_novas        jsonb := '[]';
  v_atuais       jsonb;
  v_rotulo       text;
begin
  if not public.tem_perfil('{coordenacao,comercial}') then
    raise exception 'Você não tem permissão para alterar orçamentos.' using errcode = '42501';
  end if;
  if dados is null or jsonb_typeof(dados) <> 'object' then
    raise exception 'Dados inválidos (orçamento).';
  end if;
  v_tem_parcelas := dados ? 'parcelas';
  v_lista := dados -> 'parcelas';
  if v_tem_parcelas and jsonb_typeof(v_lista) <> 'array' then
    raise exception 'Dados inválidos (parcelas).';
  end if;
  if v_tem_parcelas and exists (select 1 from jsonb_array_elements(v_lista) e where jsonb_typeof(e) <> 'object') then
    raise exception 'Dados inválidos (parcelas).';
  end if;

  -- O orçamento (trava a linha, confere a versão e devolve o id, inclusive do orçamento novo).
  v_r := public.salvar_orcamento(dados - 'parcelas', atualizado_em_esperado);
  if not v_tem_parcelas then
    return v_r;
  end if;
  select * into v_orc from public.orcamentos where id = (v_r ->> 'id')::uuid;
  v_qtd := jsonb_array_length(v_lista);

  select coalesce(jsonb_agg(jsonb_build_object('numero', p.numero, 'valor', p.valor) order by p.numero), '[]')
    into v_atuais
  from public.orcamento_parcelas p where p.orcamento_id = v_orc.id;

  -- Depois de aprovado, o job é dono das parcelas (P-50): o mesmo que está gravado passa; diferente, recusa.
  if public.orcamento_tem_job(v_orc.id) then
    select coalesce(jsonb_agg(jsonb_build_object('numero', e.ordem,
             'valor', case when (e.valor ->> 'valor') ~ '^[0-9]+(\.[0-9]+)?$' then to_jsonb((e.valor ->> 'valor')::numeric)
                           when e.valor ->> 'valor' is null then 'null'::jsonb
                           else to_jsonb(e.valor ->> 'valor') end) order by e.ordem), '[]')
      into v_novas
    from jsonb_array_elements(v_lista) with ordinality as e(valor, ordem);
    if jsonb_array_length(v_novas) <> jsonb_array_length(v_atuais) or exists (
      select 1
      from jsonb_array_elements(v_novas) with ordinality as n(x, k)
      join jsonb_array_elements(v_atuais) with ordinality as a(x, k) using (k)
      where (n.x -> 'valor') is distinct from (a.x -> 'valor')
        and not (jsonb_typeof(n.x -> 'valor') = 'number' and jsonb_typeof(a.x -> 'valor') = 'number'
                 and (n.x ->> 'valor')::numeric = (a.x ->> 'valor')::numeric)
    ) then
      raise exception 'Depois de aprovado, as parcelas mudam no Financeiro do job.';
    end if;
    return v_r;
  end if;

  if v_qtd > 0 then
    -- Quem pode ter parcelas (P-47; espelho de podeCombinarParcelas).
    if v_orc.job_original_id is not null then
      raise exception 'Trabalho sem cobrança não tem parcelas.';
    end if;
    -- Cliente sem tipo conta como empresa (T-126).
    select coalesce(c.tipo::text = 'pf', false) into v_pf from public.clientes c where c.id = v_orc.cliente_id;
    select * into v_cond from public.condicoes_pagamento c where c.codigo = v_orc.condicao_pagamento;
    v_n := coalesce(cardinality(v_cond.parcelas_dias), 0);
    if coalesce(v_pf, false) or v_n < 2 or coalesce(v_cond.modo, 'nota') <> 'nota' then
      raise exception 'Parcelas só valem para nota por job.';
    end if;
    if v_qtd <> v_n then
      raise exception 'A condição de pagamento tem % parcelas: informe o valor de cada uma, menos a última.', v_n;
    end if;

    -- Valores (P-48; espelho de lerParcelasCombinadas, com as frases das parcelas do job da B2 para o formato).
    for v_item, v_pos in select e.valor, e.ordem from jsonb_array_elements(v_lista) with ordinality as e(valor, ordem) loop
      v_valor_t := btrim(coalesce(v_item ->> 'valor', ''));
      if v_pos = v_qtd then
        if v_valor_t <> '' then
          raise exception 'A última parcela fica com o que sobrar: não informe o valor dela.';
        end if;
        v_novas := v_novas || jsonb_build_object('numero', v_pos, 'valor', null);
        continue;
      end if;
      if v_valor_t = '' then
        raise exception 'Informe o valor de cada parcela, menos a última.';
      end if;
      if v_valor_t ~ '^-' then
        raise exception 'O valor de cada parcela precisa ser maior que zero.';
      end if;
      if v_valor_t ~ '^[0-9]+\.[0-9]{3,}$' then
        raise exception 'Use no máximo 2 casas decimais no valor de cada parcela.';
      end if;
      if v_valor_t !~ '^[0-9]+(\.[0-9]{1,2})?$' then
        raise exception 'O valor de cada parcela é inválido.';
      end if;
      if length(split_part(ltrim(v_valor_t, '0'), '.', 1)) > 12 then
        raise exception 'O valor de cada parcela é grande demais.';
      end if;
      v_valor := round(v_valor_t::numeric, 2);
      if v_valor <= 0 then
        raise exception 'O valor de cada parcela precisa ser maior que zero.';
      end if;
      v_novas := v_novas || jsonb_build_object('numero', v_pos, 'valor', v_valor);
    end loop;
  end if;

  -- Grava só o que mudou (histórico sem linhas repetidas). A auditoria guarda cada linha, inclusive a removida.
  if v_atuais is distinct from v_novas then
    v_rotulo := coalesce(v_orc.numero::text, v_orc.numero_legado, '?');
    perform set_config('app.contexto', format('orçamento %s: parcelas', v_rotulo), true);
    insert into public.orcamento_parcelas as t (orcamento_id, numero, valor, moeda)
    select v_orc.id, (x ->> 'numero')::smallint, (x ->> 'valor')::numeric, 'BRL'
    from jsonb_array_elements(v_novas) as x
    on conflict on constraint orcamento_parcelas_numero_unico do update set valor = excluded.valor
    where t.valor is distinct from excluded.valor;
    delete from public.orcamento_parcelas p where p.orcamento_id = v_orc.id and p.numero > v_qtd;
  end if;

  return v_r;
end $$;

comment on function public.salvar_orcamento_e_parcelas(jsonb, timestamptz) is
  'T-83 B5-2 (P-47 a P-50): grava o orçamento (salvar_orcamento, mesma transação e mesma resposta) e as parcelas '
  'combinadas da chave "parcelas" (ausente = não mexe; [] = remove). Coordenação e comercial. Parcelas só em orçamento '
  'comum, cliente que não é pessoa física (sem tipo conta como empresa, T-126) e condição nota por job com prazos de '
  'parcela; uma por prazo, valor > 0 com até 2 casas em cada uma menos a última, que não leva valor. Depois de aprovado, '
  'só aceita as mesmas que já estão gravadas.';

revoke all on function public.salvar_orcamento_e_parcelas(jsonb, timestamptz) from public, anon, authenticated, service_role;
grant execute on function public.salvar_orcamento_e_parcelas(jsonb, timestamptz) to authenticated;
