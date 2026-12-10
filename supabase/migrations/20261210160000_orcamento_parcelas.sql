-- T-83 (N-51, parte B5-2) — Parcelas combinadas no orçamento e cópia para o job na aprovação
-- (gestao/tarefas/T-83.md §12.7 e §15, P-47 a P-53). Regras: AGENTS.md (regras 2, 3, 5 e 7), docs/04, docs/07, docs/14.
--
-- Só acrescenta (a versão publicada, que não conhece nada disto, continua funcionando):
--   orcamento_parcelas             valor de cada parcela combinada, menos a última ("o que sobrar"); os prazos vêm da
--                                  condição de pagamento (condicoes_pagamento.parcelas_dias), não do orçamento.
--   orcamento_copia                recriada: a cópia congelada passa a levar a chave 'parcelas' ([] sem combinar).
--   salvar_orcamento_e_parcelas    envelope: chama salvar_orcamento e grava as parcelas na mesma transação.
--   gatilho em jobs                job_parcelas_do_orcamento (after insert): grava job_parcelas a partir da cópia.
-- NÃO são recriadas: aprovar_orcamento, desfazer_aprovacao, salvar_orcamento, registrar_emissao, salvar_cobranca_job,
-- job_parcelas_efetivas e job_parcelas_congelar. Jobs antigos e os dos dados de teste não têm a chave 'parcelas' na
-- cópia: nada acontece com eles. Nenhuma linha existente é apagada ou reescrita.
--
-- Espelho do domínio (src/domain/orcamento/parcelasDoOrcamento.ts, parte B5-1; mudar um exige mudar o outro):
--   podeCombinarParcelas  → salvar_orcamento_e_parcelas e o gatilho: condição com parcelas_dias, modo nota por job,
--                           cliente que não é pessoa física, orçamento comum (não interno) e valor > 0 (P-47).
--   lerParcelasCombinadas → salvar_orcamento_e_parcelas: valor > 0 com até 2 casas em cada uma, menos a última (P-48).
--   ultimaParcela/parcelasDoJob → gatilho: a última = valor aprovado − soma das anteriores, em centavos inteiros; sem
--                           sobrar ao menos R$ 0,01, a aprovação inteira é recusada (P-49).
-- O banco não calcula o total do orçamento (opções, mínimo, desconto, urgência e total manual vêm da tela): a soma só é
-- conferida na aprovação, contra o valor aprovado gravado na cópia.

-- 1. orcamento_parcelas ---------------------------------------------------------------------------------------------------
-- Uma linha por parcela combinada, por número (1 a 12); a última fica com valor nulo. Sem criado_por, como as filhas do
-- orçamento (a auditoria guarda o autor). Grava só salvar_orcamento_e_parcelas.

create table public.orcamento_parcelas (
  id            uuid primary key default gen_random_uuid(),
  orcamento_id  uuid not null references public.orcamentos (id) on delete restrict,
  numero        smallint not null,
  valor         numeric(14,2),
  moeda         public.moeda not null default 'BRL',
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  -- O índice desta chave também serve à busca por orcamento_id (é a primeira coluna): sem índice separado.
  constraint orcamento_parcelas_numero_unico unique (orcamento_id, numero),
  constraint orcamento_parcelas_numero check (numero between 1 and 12),
  constraint orcamento_parcelas_valor check (valor is null or valor > 0),
  constraint orcamento_parcelas_somente_reais check (moeda = 'BRL')
);

comment on table public.orcamento_parcelas is
  'T-83 B5-2 (P-47 a P-50): valores das parcelas combinadas no orçamento. A última não leva valor (fica com o que sobrar '
  'do valor aprovado); os prazos vêm da condição de pagamento. Sem linha = parcelas iguais da condição (P-05). Na '
  'aprovação, o gatilho job_parcelas_do_orcamento copia para job_parcelas. Grava só salvar_orcamento_e_parcelas.';
comment on column public.orcamento_parcelas.valor is
  'Valor em reais da parcela; nulo só na última (o valor aprovado menos as anteriores, calculado na aprovação).';

create trigger orcamento_parcelas_atualizado_em before update on public.orcamento_parcelas
for each row execute function public.tocar_atualizado_em();

-- 2. Cópia congelada com as parcelas ----------------------------------------------------------------------------------------
-- Igual à da T-63 (20261206230100), mais a chave 'parcelas': [{ numero, valor }] por número (valor nulo na última), ou []
-- sem parcelas combinadas. Mesma assinatura e as mesmas permissões (interna).

create or replace function public.orcamento_copia(p_orcamento_id uuid) returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'versao', 1,
    'orcamento', to_jsonb(o),
    'cliente', jsonb_build_object(
      'id', c.id, 'nome', c.nome, 'tipo', c.tipo, 'moeda', c.moeda, 'valor_minimo', c.valor_minimo
    ),
    'opcoes', coalesce((
      select jsonb_agg(to_jsonb(op) || jsonb_build_object('itens', coalesce((
        select jsonb_agg(to_jsonb(i) || jsonb_build_object(
          'destinos', coalesce((
            select jsonb_agg(to_jsonb(d) || jsonb_build_object('profissionais', coalesce((
              select jsonb_agg(to_jsonb(pr) order by pr.ordem, pr.id)
              from public.orcamento_destino_profissionais pr where pr.destino_id = d.id
            ), '[]'::jsonb)) order by d.ordem, d.id)
            from public.orcamento_item_destinos d where d.item_id = i.id
          ), '[]'::jsonb),
          'arquivos', coalesce((
            select jsonb_agg(to_jsonb(a) order by a.ordem, a.id)
            from public.orcamento_item_arquivos a where a.item_id = i.id
          ), '[]'::jsonb),
          'extras', coalesce((
            select jsonb_agg(to_jsonb(x) order by x.tipo)
            from public.orcamento_item_extras x where x.item_id = i.id
          ), '[]'::jsonb),
          'eventos', coalesce((
            select jsonb_agg(to_jsonb(ev) order by ev.ordem, ev.id)
            from public.orcamento_item_eventos ev where ev.item_id = i.id
          ), '[]'::jsonb),
          'paginas_previstas', coalesce((
            select jsonb_agg(to_jsonb(pp) order by pp.ordem, pp.id)
            from public.orcamento_item_paginas_previstas pp where pp.item_id = i.id
          ), '[]'::jsonb)
        ) order by i.ordem, i.id)
        from public.orcamento_itens i where i.opcao_id = op.id
      ), '[]'::jsonb)) order by op.numero)
      from public.orcamento_opcoes op where op.orcamento_id = o.id
    ), '[]'::jsonb),
    'parcelas', coalesce((
      select jsonb_agg(jsonb_build_object('numero', p.numero, 'valor', p.valor) order by p.numero)
      from public.orcamento_parcelas p where p.orcamento_id = o.id
    ), '[]'::jsonb)
  )
  from public.orcamentos o
  join public.clientes c on c.id = o.cliente_id
  where o.id = p_orcamento_id
$$;

comment on function public.orcamento_copia(uuid) is
  'T-63 e T-83 B5-2 (interna): cópia congelada do orçamento, versão 1 (cabeçalho, cliente sem documento fiscal, opções '
  'com itens, destinos e intérpretes, arquivos, extras, eventos e páginas previstas, com os ids; e as parcelas '
  'combinadas, [] sem combinar). Ninguém executa de fora.';

revoke all on function public.orcamento_copia(uuid) from public, anon, authenticated, service_role;

-- 3. salvar_orcamento_e_parcelas (envelope) -----------------------------------------------------------------------------
-- Mesmo envio de salvar_orcamento, mais a chave opcional 'parcelas': [{ "numero": 1, "valor": "1000.00" }, ...,
-- { "numero": N, "valor": null }]. O número sai da posição na lista (não do que a tela manda); valor em texto decimal (ou
-- número JSON), até 2 casas. Chave ausente = não mexe nas parcelas (compatível com quem chama sem ela); [] = sem
-- parcelas combinadas (remove as que havia). Tudo numa transação: erro nas parcelas desfaz o orçamento também.
-- Quem pode: coordenação e comercial (como o orçamento); a trava e a versão são as de salvar_orcamento (C2).

create function public.salvar_orcamento_e_parcelas(dados jsonb, atualizado_em_esperado timestamptz default null)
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
    select (c.tipo::text = 'pf') into v_pf from public.clientes c where c.id = v_orc.cliente_id;
    select * into v_cond from public.condicoes_pagamento c where c.codigo = v_orc.condicao_pagamento;
    v_n := coalesce(cardinality(v_cond.parcelas_dias), 0);
    if v_pf or v_n < 2 or coalesce(v_cond.modo, 'nota') <> 'nota' then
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
  'comum, cliente que não é pessoa física e condição nota por job com prazos de parcela; uma por prazo, valor > 0 com até '
  '2 casas em cada uma menos a última, que não leva valor. Depois de aprovado, só aceita as mesmas que já estão gravadas.';

revoke all on function public.salvar_orcamento_e_parcelas(jsonb, timestamptz) from public, anon, authenticated, service_role;
grant execute on function public.salvar_orcamento_e_parcelas(jsonb, timestamptz) to authenticated;

-- 4. Gatilho: o job nasce com as parcelas combinadas ------------------------------------------------------------------------
-- Roda dentro de aprovar_orcamento (o insert do job é dela): lê a cópia congelada que acabou de ser gravada (chaves
-- 'valor' e 'parcelas'). Sem parcelas combinadas, nada (vale o padrão da condição, P-05). Com parcelas, confere de novo
-- (o cadastro pode ter mudado entre a gravação e a aprovação) e grava job_parcelas; qualquer recusa desfaz a aprovação
-- inteira: nenhum job, etapa ou número é gasto (P-49). O contexto da auditoria é o de aprovar_orcamento.

create function public.job_parcelas_do_orcamento() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_lista   jsonb := new.orcamento_aprovado -> 'parcelas';
  v_c       record;
  v_n       integer;
  v_total   bigint;
  v_soma    bigint := 0;
  v_item    jsonb;
  v_pos     bigint;
  v_valor_t text;
  v_msg_cond constant text :=
    'As parcelas do orçamento não conferem com a condição de pagamento. Corrija as parcelas do orçamento.';
begin
  if v_lista is null or jsonb_typeof(v_lista) <> 'array' or jsonb_array_length(v_lista) = 0 then
    return null;
  end if;

  select * into v_c from public.job_cobranca(new.id);
  v_total := round(coalesce(v_c.cc_valor, 0) * 100)::bigint;
  if v_total <= 0 then
    raise exception 'Trabalho sem cobrança não tem parcelas.';
  end if;
  if v_c.cc_modo is distinct from 'nota' or v_c.cc_pessoa_fisica then
    raise exception 'Parcelas só valem para nota por job.';
  end if;
  v_n := coalesce(cardinality(v_c.cc_parcelas_dias), 0);
  if v_n < 2 or jsonb_array_length(v_lista) <> v_n then
    raise exception '%', v_msg_cond;
  end if;

  for v_item, v_pos in select e.valor, e.ordem from jsonb_array_elements(v_lista) with ordinality as e(valor, ordem) loop
    if jsonb_typeof(v_item) <> 'object' or (v_item ->> 'numero') is distinct from v_pos::text then
      raise exception '%', v_msg_cond;
    end if;
    v_valor_t := v_item ->> 'valor';
    if v_pos = v_n then
      if v_valor_t is not null then
        raise exception '%', v_msg_cond;
      end if;
    else
      if coalesce(v_valor_t, '') !~ '^[0-9]{1,12}(\.[0-9]{1,2})?$' then
        raise exception '%', v_msg_cond;
      end if;
      if v_valor_t::numeric <= 0 then
        raise exception '%', v_msg_cond;
      end if;
      v_soma := v_soma + round(v_valor_t::numeric * 100)::bigint;
    end if;
  end loop;

  -- A última absorve a diferença; precisa sobrar ao menos R$ 0,01 (P-49; espelho de ultimaParcela).
  if v_soma >= v_total then
    raise exception 'A soma das parcelas (%) precisa ficar abaixo do valor aprovado (%). Corrija as parcelas do orçamento.',
      'R$ ' || translate(to_char(v_soma::numeric / 100, 'FM999,999,999,999,990.00'), ',.', '.,'),
      'R$ ' || translate(to_char(v_total::numeric / 100, 'FM999,999,999,999,990.00'), ',.', '.,');
  end if;

  insert into public.job_parcelas (job_id, numero, dias, valor, moeda)
  select new.id, e.ordem::smallint, v_c.cc_parcelas_dias[e.ordem::integer],
         case when e.ordem = v_n then (v_total - v_soma)::numeric / 100 else (e.valor ->> 'valor')::numeric end,
         'BRL'
  from jsonb_array_elements(v_lista) with ordinality as e(valor, ordem);
  return null;
end $$;

comment on function public.job_parcelas_do_orcamento() is
  'T-83 B5-2 (gatilho; P-47, P-49, P-53): o job que nasce com parcelas combinadas na cópia congelada grava job_parcelas '
  '(prazos da condição; a última = valor aprovado − anteriores). Recusa valor zero, condição sem as mesmas parcelas, '
  'pessoa física, cliente mensal ou antecipado, e soma das anteriores que não deixa sobrar R$ 0,01.';

create trigger job_parcelas_do_orcamento after insert on public.jobs
for each row execute function public.job_parcelas_do_orcamento();

revoke all on function public.job_parcelas_do_orcamento() from public, anon, authenticated, service_role;

-- 5. Permissões (como as filhas do orçamento) ---------------------------------------------------------------------------------

alter table public.orcamento_parcelas enable row level security;

-- Coordenação, comercial e financeiro leem; executor e login desativado, nada.
create policy orcamento_parcelas_leitura on public.orcamento_parcelas
for select to authenticated
using ((select public.tem_perfil('{coordenacao,comercial,financeiro}')));

-- Grava só a função (salvar_orcamento_e_parcelas). Ninguém apaga direto, nem a chave de serviço (que lê, insere e
-- altera para os dados de teste e a importação).
revoke all on table public.orcamento_parcelas from public, anon, authenticated, service_role;
grant select on table public.orcamento_parcelas to authenticated;
grant select, insert, update on table public.orcamento_parcelas to service_role;

-- 6. Auditoria (não é sensível: valores do orçamento) ----------------------------------------------------------------------------

select public.ativar_auditoria('public.orcamento_parcelas', 'id');
