-- T-162 (parte B2, correções da revisão) — Conferências da gravação interna do pedido. Regras: AGENTS.md (regras 5 e
-- 7), docs/14 (§5, §6 "Mudança no pedido"), gestao/tarefas/T-162.md (M3, M7, M12, M19; Revisão B2).
-- A 20261214120000 já está na homologação: esta migração recria as funções por cima (mesmas assinaturas).
--
-- 1. "Depois de aprovado, só a coordenação" volta para dentro de orcamento_gravar, no modo normal, com o id já
--    convertido (uuid). Na casca, a conferência comparava o texto do id: o id sem hífens ou entre chaves (o mesmo uuid
--    para o Postgres) pulava a conferência e o comercial gravava o orçamento aprovado (bloqueio 1 da revisão). A ordem
--    das recusas volta a ser exatamente a de antes da B2 (formato → cliente → trava → versão → perfil).
-- 2. Com job, nos três modos: linha que já existe não muda de lugar (item para outra opção; idioma, arquivo, evento ou
--    página prevista para outro item; intérprete para outro idioma). Recusa com a frase da linha nova (item 2).
-- 3. Modo retirada com job: tirando o que saiu, o pedido fica igual ao gravado. Conferido comparando o retrato do
--    pedido antes e depois da gravação (orcamento_retrato, interna), linha a linha, só nas linhas que ficaram. Podem
--    mudar só: a numeração e a ordem (opção, item, idioma, arquivo, evento, página prevista, intérprete), o total
--    calculado da opção (total_sistema) e, no serviço que perdeu arquivo, palavras, quantidade de arquivos e duração
--    dos vídeos (o domínio refaz: retiradaDoPedido/semArquivos). Qualquer outra diferença (preço, idioma, cabeçalho)
--    recusa: "A retirada só tira: preço, idioma ou outro dado do pedido não muda junto."
-- 4. salvar_orcamento: casca só com o perfil (coordenação e comercial) → orcamento_gravar(..., 'normal').

-- 1. orcamento_retrato (interna) ----------------------------------------------------------------------------------------
-- O pedido gravado, por tabela, indexado pelo id da linha, sem as colunas que a retirada pode mudar sozinha (numeração,
-- ordem, total calculado da opção) nem as de controle (criado_em, atualizado_em).

create function public.orcamento_retrato(p_orcamento_id uuid) returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'cabecalho', (select to_jsonb(o) - array['atualizado_em'] from public.orcamentos o where o.id = p_orcamento_id),
    'opcoes', (select coalesce(jsonb_object_agg(t.id,
                 to_jsonb(t) - array['numero', 'total_sistema', 'criado_em', 'atualizado_em']), '{}')
               from public.orcamento_opcoes t where t.orcamento_id = p_orcamento_id),
    'itens', (select coalesce(jsonb_object_agg(t.id, to_jsonb(t) - array['ordem', 'criado_em', 'atualizado_em']), '{}')
              from public.orcamento_itens t join public.orcamento_opcoes op on op.id = t.opcao_id
              where op.orcamento_id = p_orcamento_id),
    'destinos', (select coalesce(jsonb_object_agg(t.id, to_jsonb(t) - array['ordem', 'criado_em', 'atualizado_em']), '{}')
                 from public.orcamento_item_destinos t join public.orcamento_itens i on i.id = t.item_id
                 join public.orcamento_opcoes op on op.id = i.opcao_id where op.orcamento_id = p_orcamento_id),
    'interpretes', (select coalesce(jsonb_object_agg(t.id, to_jsonb(t) - array['ordem', 'criado_em', 'atualizado_em']), '{}')
                    from public.orcamento_destino_profissionais t join public.orcamento_item_destinos d on d.id = t.destino_id
                    join public.orcamento_itens i on i.id = d.item_id
                    join public.orcamento_opcoes op on op.id = i.opcao_id where op.orcamento_id = p_orcamento_id),
    'arquivos', (select coalesce(jsonb_object_agg(t.id, to_jsonb(t) - array['ordem', 'criado_em', 'atualizado_em']), '{}')
                 from public.orcamento_item_arquivos t join public.orcamento_itens i on i.id = t.item_id
                 join public.orcamento_opcoes op on op.id = i.opcao_id where op.orcamento_id = p_orcamento_id),
    'extras', (select coalesce(jsonb_object_agg(t.id, to_jsonb(t) - array['criado_em', 'atualizado_em']), '{}')
               from public.orcamento_item_extras t join public.orcamento_itens i on i.id = t.item_id
               join public.orcamento_opcoes op on op.id = i.opcao_id where op.orcamento_id = p_orcamento_id),
    'eventos', (select coalesce(jsonb_object_agg(t.id, to_jsonb(t) - array['ordem', 'criado_em', 'atualizado_em']), '{}')
                from public.orcamento_item_eventos t join public.orcamento_itens i on i.id = t.item_id
                join public.orcamento_opcoes op on op.id = i.opcao_id where op.orcamento_id = p_orcamento_id),
    'previstas', (select coalesce(jsonb_object_agg(t.id, to_jsonb(t) - array['ordem', 'criado_em', 'atualizado_em']), '{}')
                  from public.orcamento_item_paginas_previstas t join public.orcamento_itens i on i.id = t.item_id
                  join public.orcamento_opcoes op on op.id = i.opcao_id where op.orcamento_id = p_orcamento_id))
$$;

revoke all on function public.orcamento_retrato(uuid) from public, anon, authenticated, service_role;

-- 2. orcamento_gravar (mesma assinatura) --------------------------------------------------------------------------------

create or replace function public.orcamento_gravar(dados jsonb, atualizado_em_esperado timestamptz, p_modo text)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_cab              public.orcamentos;
  v_id               uuid;
  v_moeda            public.moeda;
  v_atual            timestamptz;
  v_tem_job          boolean := false;
  v_numero           integer;
  v_atualizado       timestamptz;
  v_opcoes           jsonb;
  v_itens            jsonb;
  v_destinos         jsonb;
  v_interpretes      jsonb;
  v_arquivos         jsonb;
  v_extras           jsonb;
  v_eventos          jsonb;
  v_previstas        jsonb;
  v_ids_opcoes       uuid[];
  v_ids_itens        uuid[];
  v_ids_destinos     uuid[];
  v_ids_interpretes  uuid[];
  v_ids_arquivos     uuid[];
  v_ids_eventos      uuid[];
  v_ids_previstas    uuid[];
  v_constraint       text;
  v_antes            jsonb;
  v_depois           jsonb;
begin
  -- 1. Modo e formato (o perfil é conferido por quem chama; o "só a coordenação" do modo normal, no passo 3)
  if p_modo is null or p_modo not in ('normal', 'mudanca', 'retirada') then
    raise exception 'Dados inválidos (modo de gravação).';
  end if;
  if dados is null or jsonb_typeof(dados) <> 'object' then
    raise exception 'Dados inválidos (orçamento).';
  end if;
  v_opcoes := coalesce(dados -> 'opcoes', '[]'::jsonb);
  if jsonb_typeof(v_opcoes) <> 'array' then
    raise exception 'Dados inválidos (opções).';
  end if;

  begin
    v_cab := jsonb_populate_record(null::public.orcamentos, dados);
    v_id := v_cab.id;
    v_moeda := coalesce(v_cab.moeda, 'BRL');
    if v_cab.cliente_id is null then
      raise exception 'Escolha um cliente.';
    end if;

    -- 3. Trava a linha até o fim da transação e confere se ninguém salvou antes (R11)
    if v_id is not null then
      select atualizado_em into v_atual from public.orcamentos where id = v_id for update;
      if not found then
        raise exception 'Orçamento não encontrado.';
      end if;
      if atualizado_em_esperado is not null and atualizado_em_esperado is distinct from v_atual then
        raise exception 'Este orçamento foi alterado por outra pessoa. Feche e abra de novo.' using errcode = 'PT409';
      end if;
      v_tem_job := public.orcamento_tem_job(v_id);
      -- Modo normal (salvar_orcamento): depois de aprovado, só a coordenação. Com o id já convertido e travado.
      -- Os modos mudanca e retirada conferem o perfil em quem chama (PERFIS_DA_MUDANCA).
      if v_tem_job and p_modo = 'normal' and not public.eh_coordenacao() then
        raise exception 'Depois de aprovado, só a coordenação altera o orçamento.' using errcode = '42501';
      end if;
    end if;

    -- Envio sem opções (chamada direta): uma opção sem itens, reaproveitando a primeira que já existe.
    if jsonb_array_length(v_opcoes) = 0 then
      v_opcoes := jsonb_build_array(jsonb_build_object(
        'id', coalesce(
          (select o.id from public.orcamento_opcoes o where o.orcamento_id = v_id order by o.numero limit 1),
          gen_random_uuid()),
        'numero', 1,
        'itens', '[]'::jsonb));
    end if;
    if exists (
      select 1 from jsonb_array_elements(v_opcoes) o
      where jsonb_typeof(o.value) <> 'object' or jsonb_typeof(coalesce(o.value -> 'itens', '[]')) <> 'array'
    ) then
      raise exception 'Dados inválidos (opções).';
    end if;

    -- Listas achatadas: cada linha leva o id do pai (o do envio vale; o que veio dentro da linha não).
    select coalesce(jsonb_agg(i.value || jsonb_build_object('opcao_id', o.value -> 'id')), '[]')
    into v_itens
    from jsonb_array_elements(v_opcoes) o
    cross join lateral jsonb_array_elements(coalesce(o.value -> 'itens', '[]')) i;

    if exists (
      select 1 from jsonb_array_elements(v_itens) i
      where jsonb_typeof(i.value) <> 'object'
         or jsonb_typeof(coalesce(i.value -> 'destinos', '[]')) <> 'array'
         or jsonb_typeof(coalesce(i.value -> 'arquivos', '[]')) <> 'array'
         or jsonb_typeof(coalesce(i.value -> 'extras', '[]')) <> 'array'
         or jsonb_typeof(coalesce(i.value -> 'eventos', '[]')) <> 'array'
         or jsonb_typeof(coalesce(i.value -> 'paginas_previstas', '[]')) <> 'array'
    ) then
      raise exception 'Dados inválidos (itens).';
    end if;

    select coalesce(jsonb_agg(
             (case when jsonb_typeof(d.value -> 'cotacao') = 'object'
                   then (d.value -> 'cotacao') - 'interpretes' else '{}'::jsonb end)
             || (d.value - 'cotacao')
             || jsonb_build_object('item_id', i.value -> 'id',
                                   'tem_cotacao', jsonb_typeof(d.value -> 'cotacao') = 'object')), '[]')
    into v_destinos
    from jsonb_array_elements(v_itens) i
    cross join lateral jsonb_array_elements(coalesce(i.value -> 'destinos', '[]')) d;

    select coalesce(jsonb_agg(p.value || jsonb_build_object('destino_id', d.value -> 'id')), '[]')
    into v_interpretes
    from jsonb_array_elements(v_itens) i
    cross join lateral jsonb_array_elements(coalesce(i.value -> 'destinos', '[]')) d
    cross join lateral jsonb_array_elements(
      case when jsonb_typeof(d.value -> 'cotacao') = 'object'
           then coalesce(d.value -> 'cotacao' -> 'interpretes', '[]') else '[]'::jsonb end) p;

    select coalesce(jsonb_agg(x.value || jsonb_build_object('item_id', i.value -> 'id')), '[]')
    into v_arquivos
    from jsonb_array_elements(v_itens) i cross join lateral jsonb_array_elements(coalesce(i.value -> 'arquivos', '[]')) x;
    select coalesce(jsonb_agg(x.value || jsonb_build_object('item_id', i.value -> 'id')), '[]')
    into v_extras
    from jsonb_array_elements(v_itens) i cross join lateral jsonb_array_elements(coalesce(i.value -> 'extras', '[]')) x;
    select coalesce(jsonb_agg(x.value || jsonb_build_object('item_id', i.value -> 'id')), '[]')
    into v_eventos
    from jsonb_array_elements(v_itens) i cross join lateral jsonb_array_elements(coalesce(i.value -> 'eventos', '[]')) x;
    select coalesce(jsonb_agg(x.value || jsonb_build_object('item_id', i.value -> 'id')), '[]')
    into v_previstas
    from jsonb_array_elements(v_itens) i
    cross join lateral jsonb_array_elements(coalesce(i.value -> 'paginas_previstas', '[]')) x;

    v_ids_opcoes := array(select x.id from jsonb_populate_recordset(null::public.orcamento_opcoes, v_opcoes) x);
    v_ids_itens := array(select x.id from jsonb_populate_recordset(null::public.orcamento_itens, v_itens) x);
    v_ids_destinos := array(select x.id from jsonb_populate_recordset(null::public.orcamento_item_destinos, v_destinos) x);
    v_ids_interpretes := array(
      select x.id from jsonb_populate_recordset(null::public.orcamento_destino_profissionais, v_interpretes) x);
    v_ids_arquivos := array(select x.id from jsonb_populate_recordset(null::public.orcamento_item_arquivos, v_arquivos) x);
    v_ids_eventos := array(select x.id from jsonb_populate_recordset(null::public.orcamento_item_eventos, v_eventos) x);
    v_ids_previstas := array(
      select x.id from jsonb_populate_recordset(null::public.orcamento_item_paginas_previstas, v_previstas) x);

    -- 8. Posse: nenhum id do envio pode ser parte de outro orçamento (orçamento novo: nenhum pode existir).
    if exists (select 1 from public.orcamento_opcoes t
               where t.id = any (v_ids_opcoes) and t.orcamento_id is distinct from v_id)
       or exists (select 1 from public.orcamento_itens t
                  where t.id = any (v_ids_itens) and public.orcamento_do_item(t.id) is distinct from v_id)
       or exists (select 1 from public.orcamento_item_destinos t
                  where t.id = any (v_ids_destinos) and public.orcamento_do_item(t.item_id) is distinct from v_id)
       or exists (select 1 from public.orcamento_destino_profissionais t
                  where t.id = any (v_ids_interpretes)
                    and public.orcamento_do_destino(t.destino_id) is distinct from v_id)
       or exists (select 1 from public.orcamento_item_arquivos t
                  where t.id = any (v_ids_arquivos) and public.orcamento_do_item(t.item_id) is distinct from v_id)
       or exists (select 1 from public.orcamento_item_eventos t
                  where t.id = any (v_ids_eventos) and public.orcamento_do_item(t.item_id) is distinct from v_id)
       or exists (select 1 from public.orcamento_item_paginas_previstas t
                  where t.id = any (v_ids_previstas) and public.orcamento_do_item(t.item_id) is distinct from v_id)
    then
      raise exception 'Dados inválidos (parte de outro orçamento).';
    end if;

    -- 4. Referências (os cadastros já existem: a gravação não cria nenhum)
    if not exists (select 1 from public.clientes where id = v_cab.cliente_id) then
      raise exception 'Cliente não encontrado.';
    end if;
    if v_cab.solicitante_id is not null and not exists (
      select 1 from public.cliente_solicitantes where id = v_cab.solicitante_id and cliente_id = v_cab.cliente_id
    ) then
      raise exception 'O solicitante escolhido não é deste cliente.';
    end if;
    if v_cab.consultor_id is not null
       and not exists (select 1 from public.pessoas where id = v_cab.consultor_id and tipo = 'INT') then
      raise exception 'O consultor precisa ser da equipe interna.';
    end if;
    if v_cab.coordenador_id is not null
       and not exists (select 1 from public.pessoas where id = v_cab.coordenador_id and tipo = 'INT') then
      raise exception 'O coordenador precisa ser da equipe interna.';
    end if;
    if exists (
      select 1 from jsonb_populate_recordset(null::public.orcamento_item_destinos, v_destinos) x
      where x.fornecedor_id is not null
        and not exists (select 1 from public.pessoas p where p.id = x.fornecedor_id and p.tipo = 'EXT')
    ) then
      raise exception 'O fornecedor da cotação precisa ser um fornecedor externo.';
    end if;
    if exists (
      select 1 from jsonb_populate_recordset(null::public.orcamento_destino_profissionais, v_interpretes) x
      where x.pessoa_id is not null
        and not exists (select 1 from public.pessoas p where p.id = x.pessoa_id and p.tipo = 'EXT')
    ) then
      raise exception 'O intérprete precisa ser um fornecedor externo.';
    end if;
    if exists (
      select 1 from jsonb_array_elements(v_destinos) d
      where (d.value ->> 'tem_cotacao')::boolean and nullif(d.value ->> 'fornecedor_moeda', '') is null
    ) then
      raise exception 'Dados inválidos (cotação sem a moeda do fornecedor).';
    end if;
    -- "+ idioma" de origem aponta para um item principal deste envio (que não é ele mesmo "+ idioma").
    if exists (
      select 1 from jsonb_populate_recordset(null::public.orcamento_itens, v_itens) x
      where x.item_origem_de_id is not null and not exists (
        select 1 from jsonb_populate_recordset(null::public.orcamento_itens, v_itens) y
        where y.id = x.item_origem_de_id and y.item_origem_de_id is null and y.id <> x.id)
    ) then
      raise exception 'Dados inválidos ("+ idioma" de origem sem o item principal).';
    end if;
    -- Versão dupla: cada grupo tem exatamente as duas etapas (R25).
    if exists (
      select 1 from jsonb_populate_recordset(null::public.orcamento_itens, v_itens) x
      where x.dupla_grupo is not null
      group by x.dupla_grupo
      having count(*) <> 2 or count(distinct x.dupla_etapa) <> 2
    ) then
      raise exception 'Dados inválidos (versão dupla sem as duas etapas).';
    end if;

    -- 9 (conferência). Depois de aprovado, o modo decide (T-162 B2): remover só na retirada ("Tirar do job"),
    -- acrescentar só na mudança ("Cliente aprovou"); o normal não faz nenhum dos dois.
    if v_tem_job and p_modo in ('normal', 'mudanca') and (
      exists (select 1 from public.orcamento_opcoes t where t.orcamento_id = v_id and t.id <> all (v_ids_opcoes))
      or exists (select 1 from public.orcamento_itens t join public.orcamento_opcoes o on o.id = t.opcao_id
                 where o.orcamento_id = v_id and t.id <> all (v_ids_itens))
      or exists (select 1 from public.orcamento_item_destinos t
                 where public.orcamento_do_item(t.item_id) = v_id and t.id <> all (v_ids_destinos))
      or exists (select 1 from public.orcamento_destino_profissionais t
                 where public.orcamento_do_destino(t.destino_id) = v_id and t.id <> all (v_ids_interpretes))
      or exists (select 1 from public.orcamento_item_arquivos t
                 where public.orcamento_do_item(t.item_id) = v_id and t.id <> all (v_ids_arquivos))
      or exists (select 1 from public.orcamento_item_eventos t
                 where public.orcamento_do_item(t.item_id) = v_id and t.id <> all (v_ids_eventos))
      or exists (select 1 from public.orcamento_item_paginas_previstas t
                 where public.orcamento_do_item(t.item_id) = v_id and t.id <> all (v_ids_previstas))
      or exists (select 1 from public.orcamento_item_extras t
                 where public.orcamento_do_item(t.item_id) = v_id
                   and not exists (select 1 from jsonb_populate_recordset(null::public.orcamento_item_extras, v_extras) x
                                   where x.item_id = t.item_id and x.tipo = t.tipo))
    ) then
      raise exception 'Para tirar um arquivo depois de aprovado, use ''Tirar do job'' na janela do job.';
    end if;
    -- Linha nova: id que ainda não existe (a posse, acima, já recusou id de outro orçamento) ou extra (item, tipo)
    -- que ainda não existe. Id ausente conta como linha nova.
    if v_tem_job and p_modo in ('normal', 'retirada') and (
      exists (select 1 from unnest(v_ids_opcoes) u(id)
              where u.id is null or not exists (select 1 from public.orcamento_opcoes t where t.id = u.id))
      or exists (select 1 from unnest(v_ids_itens) u(id)
                 where u.id is null or not exists (select 1 from public.orcamento_itens t where t.id = u.id))
      or exists (select 1 from unnest(v_ids_destinos) u(id)
                 where u.id is null or not exists (select 1 from public.orcamento_item_destinos t where t.id = u.id))
      or exists (select 1 from unnest(v_ids_interpretes) u(id)
                 where u.id is null
                    or not exists (select 1 from public.orcamento_destino_profissionais t where t.id = u.id))
      or exists (select 1 from unnest(v_ids_arquivos) u(id)
                 where u.id is null or not exists (select 1 from public.orcamento_item_arquivos t where t.id = u.id))
      or exists (select 1 from unnest(v_ids_eventos) u(id)
                 where u.id is null or not exists (select 1 from public.orcamento_item_eventos t where t.id = u.id))
      or exists (select 1 from unnest(v_ids_previstas) u(id)
                 where u.id is null
                    or not exists (select 1 from public.orcamento_item_paginas_previstas t where t.id = u.id))
      or exists (select 1 from jsonb_populate_recordset(null::public.orcamento_item_extras, v_extras) x
                 where not exists (select 1 from public.orcamento_item_extras t
                                   where t.item_id = x.item_id and t.tipo = x.tipo))
    ) then
      raise exception 'Arquivo, idioma ou serviço a mais depois de aprovado aguarda o cliente: use ''Mudar o pedido''.';
    end if;
    -- Linha que muda de lugar (nos três modos): para um serviço ou idioma, é linha a mais (M3, M7), e o outro perde
    -- sem passar por "Tirar do job" (M12). Extras são por (item, tipo): não mudam de lugar.
    if v_tem_job and (
      exists (select 1 from jsonb_populate_recordset(null::public.orcamento_itens, v_itens) x
              join public.orcamento_itens t on t.id = x.id where t.opcao_id is distinct from x.opcao_id)
      or exists (select 1 from jsonb_populate_recordset(null::public.orcamento_item_destinos, v_destinos) x
                 join public.orcamento_item_destinos t on t.id = x.id where t.item_id is distinct from x.item_id)
      or exists (select 1 from jsonb_populate_recordset(null::public.orcamento_destino_profissionais, v_interpretes) x
                 join public.orcamento_destino_profissionais t on t.id = x.id
                 where t.destino_id is distinct from x.destino_id)
      or exists (select 1 from jsonb_populate_recordset(null::public.orcamento_item_arquivos, v_arquivos) x
                 join public.orcamento_item_arquivos t on t.id = x.id where t.item_id is distinct from x.item_id)
      or exists (select 1 from jsonb_populate_recordset(null::public.orcamento_item_eventos, v_eventos) x
                 join public.orcamento_item_eventos t on t.id = x.id where t.item_id is distinct from x.item_id)
      or exists (select 1 from jsonb_populate_recordset(null::public.orcamento_item_paginas_previstas, v_previstas) x
                 join public.orcamento_item_paginas_previstas t on t.id = x.id where t.item_id is distinct from x.item_id)
    ) then
      raise exception 'Arquivo, idioma ou serviço a mais depois de aprovado aguarda o cliente: use ''Mudar o pedido''.';
    end if;
    -- Retirada com job: o retrato de antes, para conferir no fim que só saiu o que saiu.
    if v_tem_job and p_modo = 'retirada' then
      v_antes := public.orcamento_retrato(v_id);
    end if;

    -- 5. Cabeçalho: só as colunas editáveis (as mesmas do grant), já normalizadas.
    v_cab.solicitante_nome := nullif(btrim(v_cab.solicitante_nome), '');
    v_cab.canal := nullif(btrim(v_cab.canal), '');
    v_cab.recebido_em := coalesce(v_cab.recebido_em, (now() at time zone 'America/Sao_Paulo')::date);
    v_cab.com_opcoes := coalesce(v_cab.com_opcoes, false);
    v_cab.opcoes_mesmos_arquivos := coalesce(v_cab.opcoes_mesmos_arquivos, true);
    v_cab.valor_por_arquivo := coalesce(v_cab.valor_por_arquivo, false);
    v_cab.urgente := coalesce(v_cab.urgente, false);
    v_cab.urgencia_pct := coalesce(v_cab.urgencia_pct, 0);
    v_cab.desconto_tipo := coalesce(v_cab.desconto_tipo, 'pct');
    v_cab.bv_tipo := coalesce(v_cab.bv_tipo, 'pct');
    v_cab.dispensa_minimo := coalesce(v_cab.dispensa_minimo, false);
    v_cab.condicao_pagamento := nullif(btrim(v_cab.condicao_pagamento), '');
    v_cab.condicao_texto := nullif(btrim(v_cab.condicao_texto), '');
    v_cab.documento_fiscal := coalesce(v_cab.documento_fiscal, 'nf');
    v_cab.forma_pagamento := nullif(btrim(v_cab.forma_pagamento), '');
    v_cab.prazo_manual := coalesce(v_cab.prazo_manual, false);
    v_cab.previa := coalesce(v_cab.previa, false);
    v_cab.obs := nullif(btrim(v_cab.obs), '');
    v_cab.obs_faturamento := nullif(btrim(v_cab.obs_faturamento), '');

    if v_id is null then
      insert into public.orcamentos (
        cliente_id, solicitante_id, solicitante_nome, consultor_id, coordenador_id, canal, recebido_em, moeda,
        mesmo_servico_e_par, com_opcoes, opcoes_mesmos_arquivos, valor_por_arquivo, urgente, urgencia_pct,
        desconto_tipo, desconto_pct, desconto_valor, bv_tipo, bv_valor, dispensa_minimo, total_manual,
        condicao_pagamento, condicao_dias, condicao_texto, documento_fiscal, forma_pagamento, prazo_tipo, prazo,
        prazo_hora, prazo_dias, prazo_cliente, prazo_cliente_dias, prazo_manual, previa, obs, obs_faturamento,
        criado_por
      ) values (
        v_cab.cliente_id, v_cab.solicitante_id, v_cab.solicitante_nome, v_cab.consultor_id, v_cab.coordenador_id,
        v_cab.canal, v_cab.recebido_em, v_moeda, v_cab.mesmo_servico_e_par, v_cab.com_opcoes,
        v_cab.opcoes_mesmos_arquivos, v_cab.valor_por_arquivo, v_cab.urgente, v_cab.urgencia_pct,
        v_cab.desconto_tipo, v_cab.desconto_pct, v_cab.desconto_valor, v_cab.bv_tipo, v_cab.bv_valor,
        v_cab.dispensa_minimo, v_cab.total_manual, v_cab.condicao_pagamento, v_cab.condicao_dias,
        v_cab.condicao_texto, v_cab.documento_fiscal, v_cab.forma_pagamento, v_cab.prazo_tipo, v_cab.prazo,
        v_cab.prazo_hora, v_cab.prazo_dias, v_cab.prazo_cliente, v_cab.prazo_cliente_dias, v_cab.prazo_manual,
        v_cab.previa, v_cab.obs, v_cab.obs_faturamento, public.pessoa_atual_id()
      )
      returning id, numero, atualizado_em into v_id, v_numero, v_atualizado;

      -- Clique duplo: a conferência de posse lá em cima pode ter rodado antes de outra gravação do mesmo envio
      -- terminar. Depois do insert (que esperou essa gravação no contador), nenhuma parte enviada pode existir.
      if exists (select 1 from public.orcamento_opcoes t where t.id = any (v_ids_opcoes))
         or exists (select 1 from public.orcamento_itens t where t.id = any (v_ids_itens))
         or exists (select 1 from public.orcamento_item_destinos t where t.id = any (v_ids_destinos))
         or exists (select 1 from public.orcamento_destino_profissionais t where t.id = any (v_ids_interpretes))
         or exists (select 1 from public.orcamento_item_arquivos t where t.id = any (v_ids_arquivos))
         or exists (select 1 from public.orcamento_item_eventos t where t.id = any (v_ids_eventos))
         or exists (select 1 from public.orcamento_item_paginas_previstas t where t.id = any (v_ids_previstas))
      then
        raise exception 'Este orçamento já foi salvo (clique duplo ou outra aba). Feche e abra de novo.'
          using errcode = 'PT409';
      end if;
    else
      -- Roda sempre (mesmo sem mudança): o atualizado_em anda e a trava vale também quando só os filhos
      -- mudaram. Moeda nova propaga pelas chaves compostas (D2) antes de gravar os filhos.
      update public.orcamentos set
        cliente_id = v_cab.cliente_id, solicitante_id = v_cab.solicitante_id,
        solicitante_nome = v_cab.solicitante_nome, consultor_id = v_cab.consultor_id,
        coordenador_id = v_cab.coordenador_id, canal = v_cab.canal, recebido_em = v_cab.recebido_em,
        moeda = v_moeda, mesmo_servico_e_par = v_cab.mesmo_servico_e_par, com_opcoes = v_cab.com_opcoes,
        opcoes_mesmos_arquivos = v_cab.opcoes_mesmos_arquivos, valor_por_arquivo = v_cab.valor_por_arquivo,
        urgente = v_cab.urgente, urgencia_pct = v_cab.urgencia_pct, desconto_tipo = v_cab.desconto_tipo,
        desconto_pct = v_cab.desconto_pct, desconto_valor = v_cab.desconto_valor, bv_tipo = v_cab.bv_tipo,
        bv_valor = v_cab.bv_valor, dispensa_minimo = v_cab.dispensa_minimo, total_manual = v_cab.total_manual,
        condicao_pagamento = v_cab.condicao_pagamento, condicao_dias = v_cab.condicao_dias,
        condicao_texto = v_cab.condicao_texto, documento_fiscal = v_cab.documento_fiscal,
        forma_pagamento = v_cab.forma_pagamento, prazo_tipo = v_cab.prazo_tipo, prazo = v_cab.prazo,
        prazo_hora = v_cab.prazo_hora, prazo_dias = v_cab.prazo_dias, prazo_cliente = v_cab.prazo_cliente,
        prazo_cliente_dias = v_cab.prazo_cliente_dias, prazo_manual = v_cab.prazo_manual,
        previa = v_cab.previa, obs = v_cab.obs, obs_faturamento = v_cab.obs_faturamento,
        atualizado_em = now()
      where id = v_id
      returning numero, atualizado_em into v_numero, v_atualizado;
    end if;

    -- 6. Opções (upsert por id; só grava o que mudou)
    insert into public.orcamento_opcoes as t (
      id, orcamento_id, moeda, numero, total_sistema, prazo_dias, prazo, prazo_cliente_dias, prazo_manual
    )
    select x.id, v_id, v_moeda, x.numero, x.total_sistema, x.prazo_dias, x.prazo, x.prazo_cliente_dias,
           coalesce(x.prazo_manual, false)
    from jsonb_populate_recordset(null::public.orcamento_opcoes, v_opcoes) x
    on conflict (id) do update set
      numero = excluded.numero, total_sistema = excluded.total_sistema, prazo_dias = excluded.prazo_dias,
      prazo = excluded.prazo, prazo_cliente_dias = excluded.prazo_cliente_dias, prazo_manual = excluded.prazo_manual
    where t.orcamento_id = v_id
      and (t.numero, t.total_sistema, t.prazo_dias, t.prazo, t.prazo_cliente_dias, t.prazo_manual)
          is distinct from (excluded.numero, excluded.total_sistema, excluded.prazo_dias, excluded.prazo,
                            excluded.prazo_cliente_dias, excluded.prazo_manual);

    -- 7. Itens em duas passadas: primeiro tudo sem o "+ idioma" (que pode apontar para item ainda não
    -- gravado), depois o "+ idioma" (só onde mudou).
    insert into public.orcamento_itens as t (
      id, opcao_id, moeda, ordem, servico, idioma_origem, dupla_grupo, dupla_etapa, dupla_direta,
      mesmo_arquivo_anterior, palavras, quantidade_arquivos, unidade, quantidade_manual, preco_sugerido,
      minimo_padrao, minimo_padrao_preco, unidade_video, videos_duracao_seg, formatacao, formatacao_preco_unitario, formatacao_todos_arquivos,
      formatacao_qtd_arquivos, formatacao_conferida, paginas, imagens, paginas_parciais, entrega,
      sem_taxa_arquivo, legenda, legendagem, legenda_antes, minutos_legenda
    )
    select x.id, x.opcao_id, v_moeda, x.ordem, x.servico, nullif(x.idioma_origem, ''), x.dupla_grupo,
           x.dupla_etapa, coalesce(x.dupla_direta, false), coalesce(x.mesmo_arquivo_anterior, false), x.palavras,
           x.quantidade_arquivos, coalesce(x.unidade, 'palavra'), x.quantidade_manual, x.preco_sugerido,
           x.minimo_padrao, x.minimo_padrao_preco,
           coalesce(x.unidade_video, 'lauda'), coalesce(x.videos_duracao_seg, '{}'), x.formatacao,
           x.formatacao_preco_unitario, coalesce(x.formatacao_todos_arquivos, true), x.formatacao_qtd_arquivos,
           coalesce(x.formatacao_conferida, false), x.paginas, x.imagens, coalesce(x.paginas_parciais, false),
           x.entrega, coalesce(x.sem_taxa_arquivo, false), coalesce(x.legenda, false), x.legendagem,
           coalesce(x.legenda_antes, false), x.minutos_legenda
    from jsonb_populate_recordset(null::public.orcamento_itens, v_itens) x
    on conflict (id) do update set
      opcao_id = excluded.opcao_id, moeda = excluded.moeda, ordem = excluded.ordem, servico = excluded.servico,
      idioma_origem = excluded.idioma_origem, dupla_grupo = excluded.dupla_grupo,
      dupla_etapa = excluded.dupla_etapa, dupla_direta = excluded.dupla_direta,
      mesmo_arquivo_anterior = excluded.mesmo_arquivo_anterior, palavras = excluded.palavras,
      quantidade_arquivos = excluded.quantidade_arquivos, unidade = excluded.unidade,
      quantidade_manual = excluded.quantidade_manual, preco_sugerido = excluded.preco_sugerido,
      minimo_padrao = excluded.minimo_padrao, minimo_padrao_preco = excluded.minimo_padrao_preco,
      unidade_video = excluded.unidade_video, videos_duracao_seg = excluded.videos_duracao_seg,
      formatacao = excluded.formatacao, formatacao_preco_unitario = excluded.formatacao_preco_unitario,
      formatacao_todos_arquivos = excluded.formatacao_todos_arquivos,
      formatacao_qtd_arquivos = excluded.formatacao_qtd_arquivos,
      formatacao_conferida = excluded.formatacao_conferida, paginas = excluded.paginas,
      imagens = excluded.imagens, paginas_parciais = excluded.paginas_parciais, entrega = excluded.entrega,
      sem_taxa_arquivo = excluded.sem_taxa_arquivo, legenda = excluded.legenda,
      legendagem = excluded.legendagem, legenda_antes = excluded.legenda_antes,
      minutos_legenda = excluded.minutos_legenda
    where public.orcamento_do_item(t.id) = v_id
      and (t.opcao_id, t.moeda, t.ordem, t.servico, t.idioma_origem, t.dupla_grupo, t.dupla_etapa,
           t.dupla_direta, t.mesmo_arquivo_anterior, t.palavras, t.quantidade_arquivos, t.unidade,
           t.quantidade_manual, t.preco_sugerido, t.minimo_padrao, t.minimo_padrao_preco, t.unidade_video, t.videos_duracao_seg, t.formatacao,
           t.formatacao_preco_unitario, t.formatacao_todos_arquivos, t.formatacao_qtd_arquivos,
           t.formatacao_conferida, t.paginas, t.imagens, t.paginas_parciais, t.entrega, t.sem_taxa_arquivo,
           t.legenda, t.legendagem, t.legenda_antes, t.minutos_legenda)
          is distinct from
          (excluded.opcao_id, excluded.moeda, excluded.ordem, excluded.servico, excluded.idioma_origem,
           excluded.dupla_grupo, excluded.dupla_etapa, excluded.dupla_direta, excluded.mesmo_arquivo_anterior,
           excluded.palavras, excluded.quantidade_arquivos, excluded.unidade, excluded.quantidade_manual,
           excluded.preco_sugerido, excluded.minimo_padrao, excluded.minimo_padrao_preco, excluded.unidade_video, excluded.videos_duracao_seg, excluded.formatacao,
           excluded.formatacao_preco_unitario, excluded.formatacao_todos_arquivos,
           excluded.formatacao_qtd_arquivos, excluded.formatacao_conferida, excluded.paginas, excluded.imagens,
           excluded.paginas_parciais, excluded.entrega, excluded.sem_taxa_arquivo, excluded.legenda,
           excluded.legendagem, excluded.legenda_antes, excluded.minutos_legenda);

    update public.orcamento_itens t
    set item_origem_de_id = x.item_origem_de_id
    from jsonb_populate_recordset(null::public.orcamento_itens, v_itens) x
    where t.id = x.id and t.item_origem_de_id is distinct from x.item_origem_de_id;

    -- Intérpretes que saíram: antes dos destinos (destino que perde a cotação não pode ter intérprete).
    delete from public.orcamento_destino_profissionais t
    using public.orcamento_item_destinos d, public.orcamento_itens i, public.orcamento_opcoes o
    where d.id = t.destino_id and i.id = d.item_id and o.id = i.opcao_id and o.orcamento_id = v_id
      and t.id <> all (v_ids_interpretes);

    -- Destinos e cotação (a moeda do fornecedor é própria; a do destino é a do orçamento)
    insert into public.orcamento_item_destinos as t (
      id, item_id, moeda, ordem, idioma_destino, preco_unitario, preco_video, preco_legenda_minuto,
      fornecedor_id, fornecedor_valor, fornecedor_moeda, fornecedor_prazo_du, acrescimo_pct,
      valor_cliente_manual, estimada
    )
    select x.id, x.item_id, v_moeda, x.ordem, nullif(x.idioma_destino, ''), x.preco_unitario, x.preco_video,
           x.preco_legenda_minuto, x.fornecedor_id, x.fornecedor_valor, x.fornecedor_moeda,
           x.fornecedor_prazo_du, x.acrescimo_pct, x.valor_cliente_manual, coalesce(x.estimada, false)
    from jsonb_populate_recordset(null::public.orcamento_item_destinos, v_destinos) x
    on conflict (id) do update set
      item_id = excluded.item_id, moeda = excluded.moeda, ordem = excluded.ordem,
      idioma_destino = excluded.idioma_destino, preco_unitario = excluded.preco_unitario,
      preco_video = excluded.preco_video, preco_legenda_minuto = excluded.preco_legenda_minuto,
      fornecedor_id = excluded.fornecedor_id, fornecedor_valor = excluded.fornecedor_valor,
      fornecedor_moeda = excluded.fornecedor_moeda, fornecedor_prazo_du = excluded.fornecedor_prazo_du,
      acrescimo_pct = excluded.acrescimo_pct, valor_cliente_manual = excluded.valor_cliente_manual,
      estimada = excluded.estimada
    where public.orcamento_do_item(t.item_id) = v_id
      and (t.item_id, t.moeda, t.ordem, t.idioma_destino, t.preco_unitario, t.preco_video,
           t.preco_legenda_minuto, t.fornecedor_id, t.fornecedor_valor, t.fornecedor_moeda,
           t.fornecedor_prazo_du, t.acrescimo_pct, t.valor_cliente_manual, t.estimada)
          is distinct from
          (excluded.item_id, excluded.moeda, excluded.ordem, excluded.idioma_destino, excluded.preco_unitario,
           excluded.preco_video, excluded.preco_legenda_minuto, excluded.fornecedor_id,
           excluded.fornecedor_valor, excluded.fornecedor_moeda, excluded.fornecedor_prazo_du,
           excluded.acrescimo_pct, excluded.valor_cliente_manual, excluded.estimada);

    -- Intérpretes: a moeda é a do fornecedor do destino (chave composta)
    insert into public.orcamento_destino_profissionais as t (id, destino_id, moeda, ordem, pessoa_id, valor)
    select x.id, x.destino_id,
           (select d.fornecedor_moeda from public.orcamento_item_destinos d where d.id = x.destino_id),
           x.ordem, x.pessoa_id, x.valor
    from jsonb_populate_recordset(null::public.orcamento_destino_profissionais, v_interpretes) x
    on conflict (id) do update set
      destino_id = excluded.destino_id, moeda = excluded.moeda, ordem = excluded.ordem,
      pessoa_id = excluded.pessoa_id, valor = excluded.valor
    where public.orcamento_do_destino(t.destino_id) = v_id
      and (t.destino_id, t.moeda, t.ordem, t.pessoa_id, t.valor)
          is distinct from (excluded.destino_id, excluded.moeda, excluded.ordem, excluded.pessoa_id, excluded.valor);

    -- Arquivos
    insert into public.orcamento_item_arquivos as t (
      id, item_id, ordem, nome, paginas, imagens, palavras, palavras_word, duracao_seg, digitalizado,
      selecao_paginas
    )
    select x.id, x.item_id, x.ordem, nullif(btrim(x.nome), ''), x.paginas, x.imagens, x.palavras,
           x.palavras_word, x.duracao_seg, x.digitalizado, nullif(btrim(x.selecao_paginas), '')
    from jsonb_populate_recordset(null::public.orcamento_item_arquivos, v_arquivos) x
    on conflict (id) do update set
      item_id = excluded.item_id, ordem = excluded.ordem, nome = excluded.nome, paginas = excluded.paginas,
      imagens = excluded.imagens, palavras = excluded.palavras, palavras_word = excluded.palavras_word,
      duracao_seg = excluded.duracao_seg, digitalizado = excluded.digitalizado,
      selecao_paginas = excluded.selecao_paginas
    where public.orcamento_do_item(t.item_id) = v_id
      and (t.item_id, t.ordem, t.nome, t.paginas, t.imagens, t.palavras, t.palavras_word, t.duracao_seg,
           t.digitalizado, t.selecao_paginas)
          is distinct from
          (excluded.item_id, excluded.ordem, excluded.nome, excluded.paginas, excluded.imagens, excluded.palavras,
           excluded.palavras_word, excluded.duracao_seg, excluded.digitalizado, excluded.selecao_paginas);

    -- Extras: chave (item, tipo); o item já foi conferido como deste orçamento
    insert into public.orcamento_item_extras as t (
      item_id, moeda, tipo, quantidade, valor, acrescimo_pct, dias_uteis, meio_envio
    )
    select x.item_id, v_moeda, x.tipo, x.quantidade, x.valor, x.acrescimo_pct, x.dias_uteis, x.meio_envio
    from jsonb_populate_recordset(null::public.orcamento_item_extras, v_extras) x
    on conflict on constraint orcamento_item_extras_tipo_unico do update set
      moeda = excluded.moeda, quantidade = excluded.quantidade, valor = excluded.valor,
      acrescimo_pct = excluded.acrescimo_pct, dias_uteis = excluded.dias_uteis, meio_envio = excluded.meio_envio
    where (t.moeda, t.quantidade, t.valor, t.acrescimo_pct, t.dias_uteis, t.meio_envio)
          is distinct from (excluded.moeda, excluded.quantidade, excluded.valor, excluded.acrescimo_pct,
                            excluded.dias_uteis, excluded.meio_envio);

    -- Dias do evento (interpretação)
    insert into public.orcamento_item_eventos as t (id, item_id, ordem, data, inicio, fim)
    select x.id, x.item_id, x.ordem, x.data, x.inicio, x.fim
    from jsonb_populate_recordset(null::public.orcamento_item_eventos, v_eventos) x
    on conflict (id) do update set
      item_id = excluded.item_id, ordem = excluded.ordem, data = excluded.data, inicio = excluded.inicio,
      fim = excluded.fim
    where public.orcamento_do_item(t.item_id) = v_id
      and (t.item_id, t.ordem, t.data, t.inicio, t.fim)
          is distinct from (excluded.item_id, excluded.ordem, excluded.data, excluded.inicio, excluded.fim);

    -- Páginas previstas (prévia)
    insert into public.orcamento_item_paginas_previstas as t (id, item_id, ordem, descricao, paginas, palavras)
    select x.id, x.item_id, x.ordem, nullif(btrim(x.descricao), ''), x.paginas, x.palavras
    from jsonb_populate_recordset(null::public.orcamento_item_paginas_previstas, v_previstas) x
    on conflict (id) do update set
      item_id = excluded.item_id, ordem = excluded.ordem, descricao = excluded.descricao,
      paginas = excluded.paginas, palavras = excluded.palavras
    where public.orcamento_do_item(t.item_id) = v_id
      and (t.item_id, t.ordem, t.descricao, t.paginas, t.palavras)
          is distinct from (excluded.item_id, excluded.ordem, excluded.descricao, excluded.paginas, excluded.palavras);

    -- 9. Remoções (o que é deste orçamento e não veio), de baixo para cima. A auditoria guarda cada linha.
    delete from public.orcamento_item_destinos t
    using public.orcamento_itens i, public.orcamento_opcoes o
    where i.id = t.item_id and o.id = i.opcao_id and o.orcamento_id = v_id and t.id <> all (v_ids_destinos);

    delete from public.orcamento_item_arquivos t
    using public.orcamento_itens i, public.orcamento_opcoes o
    where i.id = t.item_id and o.id = i.opcao_id and o.orcamento_id = v_id and t.id <> all (v_ids_arquivos);

    delete from public.orcamento_item_extras t
    using public.orcamento_itens i, public.orcamento_opcoes o
    where i.id = t.item_id and o.id = i.opcao_id and o.orcamento_id = v_id
      and not exists (
        select 1 from jsonb_populate_recordset(null::public.orcamento_item_extras, v_extras) x
        where x.item_id = t.item_id and x.tipo = t.tipo);

    delete from public.orcamento_item_eventos t
    using public.orcamento_itens i, public.orcamento_opcoes o
    where i.id = t.item_id and o.id = i.opcao_id and o.orcamento_id = v_id and t.id <> all (v_ids_eventos);

    delete from public.orcamento_item_paginas_previstas t
    using public.orcamento_itens i, public.orcamento_opcoes o
    where i.id = t.item_id and o.id = i.opcao_id and o.orcamento_id = v_id and t.id <> all (v_ids_previstas);

    -- Itens "+ idioma" antes dos principais (a ligação é restrict)
    delete from public.orcamento_itens t
    using public.orcamento_opcoes o
    where o.id = t.opcao_id and o.orcamento_id = v_id and t.item_origem_de_id is not null
      and t.id <> all (v_ids_itens);
    delete from public.orcamento_itens t
    using public.orcamento_opcoes o
    where o.id = t.opcao_id and o.orcamento_id = v_id and t.id <> all (v_ids_itens);

    delete from public.orcamento_opcoes t where t.orcamento_id = v_id and t.id <> all (v_ids_opcoes);

    -- Confere já a numeração das opções (única adiada), para o erro sair traduzido aqui dentro.
    -- Retirada com job: nas linhas que ficaram, nada mudou além da numeração, da ordem, do total calculado da opção
    -- e, no serviço que perdeu arquivo, das palavras, da quantidade de arquivos e da duração dos vídeos.
    if v_tem_job and p_modo = 'retirada' then
      v_depois := public.orcamento_retrato(v_id);
      if v_depois -> 'cabecalho' is distinct from v_antes -> 'cabecalho'
         or exists (
           select 1 from (values ('opcoes'), ('destinos'), ('interpretes'), ('arquivos'), ('extras'), ('eventos'),
                                 ('previstas')) as tab(nome)
           cross join lateral jsonb_each(v_depois -> tab.nome) d
           where d.value is distinct from v_antes -> tab.nome -> d.key)
         or exists (
           select 1 from jsonb_each(v_depois -> 'itens') d
           where case
                   when exists (select 1 from jsonb_each(v_antes -> 'arquivos') a
                                where a.value ->> 'item_id' = d.key and not (v_depois -> 'arquivos') ? a.key)
                   then (d.value - array['palavras', 'quantidade_arquivos', 'videos_duracao_seg'])
                        is distinct from ((v_antes -> 'itens' -> d.key) - array['palavras', 'quantidade_arquivos', 'videos_duracao_seg'])
                   else d.value is distinct from v_antes -> 'itens' -> d.key
                 end)
      then
        raise exception 'A retirada só tira: preço, idioma ou outro dado do pedido não muda junto.';
      end if;
    end if;

    set constraints public.orcamento_opcoes_numero_unico immediate;
    set constraints public.orcamento_opcoes_numero_unico deferred;
  exception
    when unique_violation then
      raise exception 'Dados inválidos (número de opção ou extra repetido).';
    when cardinality_violation then
      raise exception 'Dados inválidos (a mesma parte veio duas vezes).';
    when check_violation then
      get stacked diagnostics v_constraint = constraint_name;
      raise exception 'Algum dado foi recusado: confira valores, percentuais, quantidades, prazos e extras.'
        using detail = v_constraint;
    when not_null_violation then
      raise exception 'Dados inválidos (falta um campo obrigatório).';
    when foreign_key_violation then
      raise exception 'Cliente, pessoa, idioma, condição ou forma de pagamento inexistente, ou parte do orçamento fora do lugar.';
    when invalid_text_representation or numeric_value_out_of_range or invalid_datetime_format
         or datetime_field_overflow or datatype_mismatch or invalid_parameter_value then
      raise exception 'Dados inválidos (valores, datas ou opções).';
  end;

  return jsonb_build_object('id', v_id, 'numero', v_numero, 'atualizado_em', v_atualizado);
end $$;

revoke all on function public.orcamento_gravar(jsonb, timestamptz, text) from public, anon, authenticated, service_role;

comment on function public.orcamento_gravar(jsonb, timestamptz, text) is
  'Interna (T-162 B2): grava o orçamento inteiro. Modo normal (com job: só a coordenação, nada a mais nem a menos), mudanca (só acrescenta) ou retirada (só tira; o resto igual ao gravado).';

-- 3. salvar_orcamento (casca) -------------------------------------------------------------------------------------------

create or replace function public.salvar_orcamento(dados jsonb, atualizado_em_esperado timestamptz default null)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  -- Perfil, antes de ler qualquer coisa. "Depois de aprovado, só a coordenação" fica em orcamento_gravar (modo normal),
  -- com o id já convertido e a linha travada.
  if not public.tem_perfil('{coordenacao,comercial}') then
    raise exception 'Você não tem permissão para alterar orçamentos.' using errcode = '42501';
  end if;
  return public.orcamento_gravar(dados, atualizado_em_esperado, 'normal');
end $$;

revoke execute on function public.salvar_orcamento(jsonb, timestamptz) from public, anon;
grant execute on function public.salvar_orcamento(jsonb, timestamptz) to authenticated;
