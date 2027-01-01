-- T-196, entrega B (resposta 14 da Fernanda, 30/12): tirar um arquivo de job aprovado baixa as palavras de tudo que usa
-- aquele arquivo (a outra etapa da versão dupla, os "+ idioma" de origem e os seguintes "mesmo arquivo" do job), com a
-- contagem de cada um quando forem diferentes. O valor continua só valendo no "Cliente aprovou" (M8).
--
-- Três funções recriadas, com a mesma assinatura e as mesmas permissões, a partir da versão mais nova de cada uma. Nenhuma
-- tabela, coluna, política ou grant novos; nenhum registro lançado é alterado.
--   1. mudanca_bloco_do_item (de 20261214140000): inclui o "+ idioma". Assim o outro idioma concluído, pago, com TJ ou
--      começado passa a contar ao tirar o arquivo (estrutura_do_job_para_mudanca), o executor dele é avisado e o arquivo a
--      mais não entra num serviço cujo outro idioma já começou (aprovar_mudanca_do_job). Os itens seguem a ordem da tela
--      (a mesma de linhasNaOrdem, no domínio), que desde a entrega A2 pode intercalar as opções.
--   2. orcamento_gravar (de 20261216104000): no modo retirada, as palavras podem mudar também em quem usa o arquivo que saiu.
--   3. retirar_do_job (de 20261216170000): confere quem mudou e quanto (inteiro de 1 até as de hoje, ou a soma nova no valor
--      por arquivo) e as páginas da formatação que acompanham as do serviço dono dos arquivos.

-- 1. mudanca_bloco_do_item -------------------------------------------------------------------------------------------------

create or replace function public.mudanca_bloco_do_item(p_orcamento_id uuid, p_item_id uuid) returns uuid[]
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_geral    boolean;
  v_ids      uuid[];
  v_mudou    boolean := true;
  v_anterior uuid;
  r          record;
begin
  if not exists (
    select 1 from public.orcamento_itens i join public.orcamento_opcoes o on o.id = i.opcao_id
    where i.id = p_item_id and o.orcamento_id = p_orcamento_id
  ) then
    return '{}';
  end if;
  -- A ordem gravada é a posição no orçamento inteiro; quando se repete ou poria as opções fora do número delas, vale a
  -- ordem das opções.
  select coalesce(sum(x.itens) = (
             select count(distinct i.ordem) from public.orcamento_itens i join public.orcamento_opcoes o on o.id = i.opcao_id
             where o.orcamento_id = p_orcamento_id), false)
         and not coalesce(bool_or(x.primeira < x.anterior), false)
  into v_geral
  from (select count(*) as itens, min(i.ordem) as primeira, lag(min(i.ordem)) over (order by o.numero) as anterior
        from public.orcamento_itens i join public.orcamento_opcoes o on o.id = i.opcao_id
        where o.orcamento_id = p_orcamento_id
        group by o.id, o.numero) x;

  v_ids := array[p_item_id];
  while v_mudou loop
    v_mudou := false;
    v_anterior := null;
    for r in
      select i.id, i.dupla_grupo, i.item_origem_de_id, i.mesmo_arquivo_anterior
      from public.orcamento_itens i join public.orcamento_opcoes o on o.id = i.opcao_id
      where o.orcamento_id = p_orcamento_id
      order by case when v_geral then 0 else o.numero end, i.ordem, i.id
    loop
      if not (r.id = any (v_ids)) and (
           (r.dupla_grupo is not null and exists (
              select 1 from public.orcamento_itens x where x.id = any (v_ids) and x.dupla_grupo = r.dupla_grupo))
           or (r.item_origem_de_id is not null and r.item_origem_de_id = any (v_ids))
           or (r.mesmo_arquivo_anterior and v_anterior is not null and v_anterior = any (v_ids))) then
        v_ids := v_ids || r.id;
        v_mudou := true;
      end if;
      v_anterior := r.id;
    end loop;
  end loop;
  return v_ids;
end $$;

revoke all on function public.mudanca_bloco_do_item(uuid, uuid) from public, anon, authenticated, service_role;

-- 2. orcamento_gravar ------------------------------------------------------------------------------------------------------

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
  v_ligados          uuid[];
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
      -- T-196: os serviços que usam os arquivos que saem (versão dupla, "+ idioma", "mesmo arquivo"), antes de tirar.
      v_ligados := array(
        select distinct u.id
        from public.orcamento_item_arquivos t
        join public.orcamento_itens i on i.id = t.item_id
        join public.orcamento_opcoes o on o.id = i.opcao_id
        cross join lateral unnest(public.mudanca_bloco_do_item(v_id, t.item_id)) as u(id)
        where o.orcamento_id = v_id and t.id <> all (v_ids_arquivos));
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
      minimo_padrao, unidade_video, videos_duracao_seg, formatacao, formatacao_preco_unitario, formatacao_todos_arquivos,
      formatacao_qtd_arquivos, formatacao_conferida, paginas, imagens, paginas_parciais, entrega,
      sem_taxa_arquivo, legenda, legendagem, legenda_antes, minutos_legenda
    )
    select x.id, x.opcao_id, v_moeda, x.ordem, x.servico, nullif(x.idioma_origem, ''), x.dupla_grupo,
           x.dupla_etapa, coalesce(x.dupla_direta, false), coalesce(x.mesmo_arquivo_anterior, false), x.palavras,
           x.quantidade_arquivos, coalesce(x.unidade, 'palavra'), x.quantidade_manual, x.preco_sugerido,
           x.minimo_padrao,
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
      minimo_padrao = excluded.minimo_padrao,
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
           t.quantidade_manual, t.preco_sugerido, t.minimo_padrao, t.unidade_video, t.videos_duracao_seg, t.formatacao,
           t.formatacao_preco_unitario, t.formatacao_todos_arquivos, t.formatacao_qtd_arquivos,
           t.formatacao_conferida, t.paginas, t.imagens, t.paginas_parciais, t.entrega, t.sem_taxa_arquivo,
           t.legenda, t.legendagem, t.legenda_antes, t.minutos_legenda)
          is distinct from
          (excluded.opcao_id, excluded.moeda, excluded.ordem, excluded.servico, excluded.idioma_origem,
           excluded.dupla_grupo, excluded.dupla_etapa, excluded.dupla_direta, excluded.mesmo_arquivo_anterior,
           excluded.palavras, excluded.quantidade_arquivos, excluded.unidade, excluded.quantidade_manual,
           excluded.preco_sugerido, excluded.minimo_padrao, excluded.unidade_video, excluded.videos_duracao_seg, excluded.formatacao,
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
      valor_cliente_manual, estimada, sujeito_ao_minimo
    )
    select x.id, x.item_id, v_moeda, x.ordem, nullif(x.idioma_destino, ''), x.preco_unitario, x.preco_video,
           x.preco_legenda_minuto, x.fornecedor_id, x.fornecedor_valor, x.fornecedor_moeda,
           x.fornecedor_prazo_du, x.acrescimo_pct, x.valor_cliente_manual, coalesce(x.estimada, false),
           coalesce(x.sujeito_ao_minimo, false)
    from jsonb_populate_recordset(null::public.orcamento_item_destinos, v_destinos) x
    on conflict (id) do update set
      item_id = excluded.item_id, moeda = excluded.moeda, ordem = excluded.ordem,
      idioma_destino = excluded.idioma_destino, preco_unitario = excluded.preco_unitario,
      preco_video = excluded.preco_video, preco_legenda_minuto = excluded.preco_legenda_minuto,
      fornecedor_id = excluded.fornecedor_id, fornecedor_valor = excluded.fornecedor_valor,
      fornecedor_moeda = excluded.fornecedor_moeda, fornecedor_prazo_du = excluded.fornecedor_prazo_du,
      acrescimo_pct = excluded.acrescimo_pct, valor_cliente_manual = excluded.valor_cliente_manual,
      estimada = excluded.estimada, sujeito_ao_minimo = excluded.sujeito_ao_minimo
    where public.orcamento_do_item(t.item_id) = v_id
      and (t.item_id, t.moeda, t.ordem, t.idioma_destino, t.preco_unitario, t.preco_video,
           t.preco_legenda_minuto, t.fornecedor_id, t.fornecedor_valor, t.fornecedor_moeda,
           t.fornecedor_prazo_du, t.acrescimo_pct, t.valor_cliente_manual, t.estimada, t.sujeito_ao_minimo)
          is distinct from
          (excluded.item_id, excluded.moeda, excluded.ordem, excluded.idioma_destino, excluded.preco_unitario,
           excluded.preco_video, excluded.preco_legenda_minuto, excluded.fornecedor_id,
           excluded.fornecedor_valor, excluded.fornecedor_moeda, excluded.fornecedor_prazo_du,
           excluded.acrescimo_pct, excluded.valor_cliente_manual, excluded.estimada, excluded.sujeito_ao_minimo);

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
    -- e, no serviço que perdeu arquivo, das palavras, da quantidade de arquivos e da duração dos vídeos; nos outros que
    -- usam o mesmo arquivo, só das palavras (T-196; retirar_do_job confere quais e quanto).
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
                   when d.key::uuid = any (v_ligados)
                   then (d.value - 'palavras') is distinct from ((v_antes -> 'itens' -> d.key) - 'palavras')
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
  'Interna (T-162 B2, T-174, T-196): grava o orçamento inteiro. Modo normal (com job: só a coordenação, nada a mais nem a menos), mudanca (só acrescenta) ou retirada (só tira; o resto igual ao gravado, fora as palavras de quem usa o arquivo que saiu).';

-- 3. retirar_do_job --------------------------------------------------------------------------------------------------------

create or replace function public.retirar_do_job(
  p_job_id uuid,
  p_alvos jsonb,
  p_pedido jsonb,
  p_valor_para numeric,
  p_motivo text,
  p_orcamento_versao timestamptz,
  p_job_versao timestamptz default null
) returns jsonb
language plpgsql security definer set search_path = public, pg_temp set lock_timeout = '5s' as $$
declare
  v_eu         uuid := public.pessoa_atual_id();
  v_motivo     text := nullif(btrim(coalesce(p_motivo, ''), E' \t\r\n'), '');
  v_orc_id     uuid;
  v_orc        public.orcamentos;
  v_job        public.jobs;
  v_mud        public.job_mudancas;
  v_cab        public.orcamentos;
  v_alvos      jsonb;
  v_valor_de   numeric;
  v_do_job     uuid[];
  v_itens      uuid[] := '{}';
  v_destinos   uuid[] := '{}';
  v_arquivos   uuid[] := '{}';
  v_inteiros   uuid[];
  v_item       uuid;
  v_mudou      boolean;
  v_est        jsonb;
  v_fatos      jsonb;
  v_bloqueio   text;
  v_classe     public.classe_retirada;
  v_etapas     uuid[];
  v_escopo_i   uuid[];
  v_escopo_d   uuid[];
  v_registro   jsonb := '[]';
  v_arqs_antes jsonb;
  v_antes      jsonb;
  v_depois     jsonb;
  v_soma       bigint;
  v_perdem     uuid[];
  v_ligados    jsonb := '{}';
  v_junto      boolean;
  v_ped        jsonb;
  v_desejado   jsonb := '{}';
  v_linha      public.orcamento_itens;
  v_seg        numeric;
  v_seg_antes  numeric;
  v_minutos    numeric;
  v_paginas    integer;
  v_pag_antes  numeric;
  v_pag_depois numeric;
  v_recusa     text;
  v_videos     jsonb;
  v_executores uuid[];
  v_avisos     integer := 0;
  a            record;
  r            record;
begin
  -- 1. Perfil antes de qualquer leitura (M4, M19).
  if v_eu is null or not public.tem_perfil('{coordenacao,comercial}') then
    raise exception 'Só a coordenação e o comercial mudam o pedido do job.' using errcode = '42501';
  end if;

  -- 2. Formato do que sai: [{alvo, id}], ao menos um.
  if p_alvos is null or jsonb_typeof(p_alvos) <> 'array' then
    raise exception 'Dados inválidos (o que sai).';
  end if;
  if jsonb_array_length(p_alvos) = 0 then
    raise exception 'Escolha o que tirar do job.';
  end if;
  begin
    select jsonb_agg(jsonb_build_object('alvo', (e ->> 'alvo')::public.alvo_retirada, 'id', (e ->> 'id')::uuid)
                     order by t.n)
    into v_alvos
    from jsonb_array_elements(p_alvos) with ordinality as t(e, n);
  exception when others then
    raise exception 'Dados inválidos (o que sai).';
  end;
  if exists (select 1 from jsonb_array_elements(v_alvos) e
             where jsonb_typeof(e -> 'alvo') <> 'string' or jsonb_typeof(e -> 'id') <> 'string') then
    raise exception 'Dados inválidos (o que sai).';
  end if;

  -- 3. Trava: orçamento → job → mudança aguardando → partes das etapas do job (C2 da T-63). O job é travado sem
  -- conferir a versão ainda: o segundo clique recebe "já saiu do pedido", não o aviso de versão.
  select orcamento_id into v_orc_id from public.jobs where id = p_job_id;
  if v_orc_id is null then
    raise exception 'Job não encontrado.';
  end if;
  begin
    select * into v_orc from public.orcamentos where id = v_orc_id for update;
  exception when lock_not_available then
    raise exception 'O pedido está sendo gravado por outra pessoa. Tente de novo.' using errcode = '55P03';
  end;
  v_job := public.job_travar(p_job_id);
  select * into v_mud from public.job_mudancas m
  where m.job_id = v_job.id and m.situacao = 'aguardando' for update;
  begin
    perform 1 from public.job_etapa_partes p join public.job_etapas e on e.id = p.etapa_id
    where e.job_id = v_job.id for update of p;
  exception when lock_not_available then
    raise exception 'O job está sendo gravado por outra pessoa. Tente de novo.' using errcode = '55P03';
  end;

  -- 4. Só job ativo (as frases de cancelar_job). Stand by não impede.
  if v_job.aprovacao_desfeita_em is not null then
    raise exception 'Este job não está mais ativo.';
  end if;
  if v_job.cancelado_em is not null then
    raise exception 'Este job foi cancelado.';
  end if;
  if v_job.liberado_em is not null then
    raise exception 'Este job já foi liberado ao cliente.';
  end if;

  -- 5. O que sai, alvo a alvo (oQueSai). Os serviços do job são os da cópia que ainda estão no pedido.
  select coalesce(array_agg(i.id), '{}') into v_do_job
  from public.orcamento_itens i join public.orcamento_opcoes o on o.id = i.opcao_id
  where o.orcamento_id = v_orc.id
    and i.id::text in (
      select jsonb_array_elements_text(
        case when jsonb_typeof(v_job.orcamento_aprovado -> 'itens_aprovados') = 'array'
             then v_job.orcamento_aprovado -> 'itens_aprovados' else '[]'::jsonb end));

  for a in
    select (e ->> 'alvo')::public.alvo_retirada as alvo, (e ->> 'id')::uuid as id
    from jsonb_array_elements(v_alvos) with ordinality as t(e, n)
    order by t.n
  loop
    v_item := null;
    if a.alvo = 'item' then
      select i.id into v_item
      from public.orcamento_itens i join public.orcamento_opcoes o on o.id = i.opcao_id
      where i.id = a.id and o.orcamento_id = v_orc.id;
      if v_item is null then
        raise exception 'Este serviço já saiu do pedido.';
      end if;
    elsif a.alvo = 'arquivo' then
      select x.item_id into v_item
      from public.orcamento_item_arquivos x join public.orcamento_itens i on i.id = x.item_id
      join public.orcamento_opcoes o on o.id = i.opcao_id
      where x.id = a.id and o.orcamento_id = v_orc.id;
      if v_item is null then
        raise exception 'Este arquivo já saiu do pedido.';
      end if;
    else
      select x.item_id into v_item
      from public.orcamento_item_destinos x join public.orcamento_itens i on i.id = x.item_id
      join public.orcamento_opcoes o on o.id = i.opcao_id
      where x.id = a.id and o.orcamento_id = v_orc.id;
      if v_item is null then
        raise exception 'Este idioma já saiu do pedido.';
      end if;
    end if;
    if not (v_item = any (v_do_job)) then
      raise exception 'Este serviço não faz parte do job.';
    end if;

    if a.alvo = 'item'
       or (a.alvo = 'arquivo' and (select count(*) from public.orcamento_item_arquivos x where x.item_id = v_item) = 1)
       or (a.alvo = 'destino' and (select count(*) from public.orcamento_item_destinos x where x.item_id = v_item) = 1) then
      -- Serviço inteiro (arquivo único ou idioma único do serviço = tirar o serviço).
      v_itens := v_itens || public.retirada_itens_junto(v_orc.id, v_do_job, array[v_item]);
    elsif a.alvo = 'arquivo' then
      v_arquivos := v_arquivos || a.id;
    else
      -- Idioma: sai também dos "+ idioma" de origem (o mesmo idioma); o filho que só tinha esse idioma sai inteiro.
      v_destinos := v_destinos || a.id;
      v_inteiros := '{}';
      for r in
        select f.id as filho,
               (select count(*) from public.orcamento_item_destinos d2 where d2.item_id = f.id) as qtd,
               (select d2.id from public.orcamento_item_destinos d2
                where d2.item_id = f.id
                  and d2.idioma_destino = (select d.idioma_destino from public.orcamento_item_destinos d where d.id = a.id)
                order by d2.ordem, d2.id limit 1) as igual
        from public.orcamento_itens f
        where f.item_origem_de_id = v_item and f.id = any (v_do_job)
      loop
        continue when r.igual is null;
        if r.qtd = 1 then
          v_inteiros := v_inteiros || r.filho;
        else
          v_destinos := v_destinos || r.igual;
        end if;
      end loop;
      if cardinality(v_inteiros) > 0 then
        v_itens := v_itens || public.retirada_itens_junto(v_orc.id, v_do_job, v_inteiros);
      end if;
    end if;
  end loop;

  -- 6. Versões: a do pedido (obrigatória) e a do job (quando a tela manda).
  if p_orcamento_versao is null then
    raise exception 'Dados inválidos (versão do pedido).';
  end if;
  if p_orcamento_versao is distinct from v_orc.atualizado_em then
    raise exception 'O pedido mudou depois que você abriu: feche e abra de novo.' using errcode = 'PT409';
  end if;
  if p_job_versao is not null and p_job_versao is distinct from v_job.atualizado_em then
    raise exception 'Este job foi alterado por outra pessoa. Feche e abra de novo.' using errcode = 'PT409';
  end if;

  -- 7. Proposta guardada aguardando o cliente: tirar agora deixaria a proposta trazer de volta o que saiu (provisório).
  if v_mud.id is not null and v_mud.proposta is not null then
    raise exception 'Há arquivos a mais aguardando o cliente: marque ''Cliente aprovou'' ou descarte a mudança antes de tirar.';
  end if;

  -- 8. Valor (M17, M18): só reais, >= 0, até 2 casas; sem cobrança, só zero.
  if coalesce(v_job.orcamento_aprovado ->> 'moeda', 'BRL') <> 'BRL' or v_orc.moeda <> 'BRL' then
    raise exception 'Por enquanto, só jobs em reais mudam o pedido pelo sistema.';
  end if;
  if p_valor_para is null or p_valor_para < 0 or p_valor_para <> round(p_valor_para, 2)
     or p_valor_para >= 1000000000000 then
    raise exception 'Dados inválidos (valor novo).';
  end if;
  if v_job.job_original_id is not null and p_valor_para <> 0 then
    raise exception 'Trabalho sem cobrança: o valor do job fica sempre R$ 0,00.';
  end if;
  begin
    v_valor_de := (v_job.orcamento_aprovado ->> 'valor')::numeric;
  exception when others then
    v_valor_de := null;
  end;
  if v_valor_de is null or v_valor_de < 0 then
    raise exception 'Dados inválidos (valor do job).';
  end if;

  -- 9. Junta (juntarOQueSai): o serviço que ficaria sem nenhum arquivo ou sem nenhum idioma sai inteiro; depois, precisa
  -- sobrar algum serviço do job no pedido.
  v_mudou := true;
  while v_mudou loop
    v_mudou := false;
    for r in
      select i.id
      from public.orcamento_itens i join public.orcamento_opcoes o on o.id = i.opcao_id
      where o.orcamento_id = v_orc.id and i.id = any (v_do_job)
      order by o.numero, i.ordem, i.id
    loop
      continue when r.id = any (v_itens);
      if (exists (select 1 from public.orcamento_item_arquivos x where x.item_id = r.id)
          and not exists (select 1 from public.orcamento_item_arquivos x
                          where x.item_id = r.id and not (x.id = any (v_arquivos))))
         or (exists (select 1 from public.orcamento_item_destinos x where x.item_id = r.id)
             and not exists (select 1 from public.orcamento_item_destinos x
                             where x.item_id = r.id and not (x.id = any (v_destinos)))) then
        v_itens := v_itens || public.retirada_itens_junto(v_orc.id, v_do_job, array[r.id]);
        v_mudou := true;
      end if;
    end loop;
  end loop;
  v_itens := array(select distinct u from unnest(v_itens) as u);
  if not exists (select 1 from unnest(v_do_job) as u where not (u = any (v_itens))) then
    raise exception 'Para tirar tudo, cancele o job.';
  end if;
  v_destinos := array(select distinct d.id from public.orcamento_item_destinos d
                      where d.id = any (v_destinos) and not (d.item_id = any (v_itens)));
  v_arquivos := array(select distinct x.id from public.orcamento_item_arquivos x
                      where x.id = any (v_arquivos) and not (x.item_id = any (v_itens)));

  -- 10. Classifica (classificarRetirada) pelos fatos do trabalho de estrutura_do_job_para_mudanca: bloqueado sempre
  -- recusa; começado só a coordenação, com motivo (podeRetirar).
  v_est := public.estrutura_do_job_para_mudanca(v_job.id);
  select coalesce(jsonb_agg(f.fato), '[]'::jsonb) into v_fatos
  from (
    select it.v as fato from jsonb_array_elements(v_est -> 'itens') as it(v)
    where (it.v ->> 'id')::uuid = any (v_itens)
    union all
    select d.v from jsonb_array_elements(v_est -> 'itens') as it(v), jsonb_array_elements(it.v -> 'destinos') as d(v)
    where (d.v ->> 'id')::uuid = any (v_destinos)
    union all
    select x.v from jsonb_array_elements(v_est -> 'itens') as it(v), jsonb_array_elements(it.v -> 'arquivos') as x(v)
    where (x.v ->> 'id')::uuid = any (v_arquivos)
  ) f;
  v_bloqueio := case
    when exists (select 1 from jsonb_array_elements(v_fatos) f where f -> 'concluido' = 'true'::jsonb)
      then 'Este trabalho já foi concluído: por enquanto, não sai pelo sistema.'
    when exists (select 1 from jsonb_array_elements(v_fatos) f where f -> 'tem_custo_pago' = 'true'::jsonb)
      then 'Este trabalho já foi pago ao fornecedor: não sai pelo sistema.'
    when exists (select 1 from jsonb_array_elements(v_fatos) f where f -> 'tem_custo_registrado' = 'true'::jsonb)
      then 'Este serviço já tem custo registrado: não sai pelo sistema.'
    when exists (select 1 from jsonb_array_elements(v_fatos) f where f -> 'tem_tj_ativo' = 'true'::jsonb)
      then 'Este serviço já tem TJ preenchido: não sai pelo sistema.'
    when exists (select 1 from jsonb_array_elements(v_fatos) f where f -> 'unico_da_parte' = 'true'::jsonb)
      then 'Este arquivo é o único de uma parte da divisão por arquivo: mude a divisão antes de tirá-lo.'
    when exists (select 1 from jsonb_array_elements(v_fatos) f where f -> 'tem_parcial_viva' = 'true'::jsonb)
      then 'Este arquivo tem entrega parcial numa etapa em andamento: não pode sair do pedido.'
  end;
  if v_bloqueio is not null then
    raise exception '%', v_bloqueio;
  end if;
  v_classe := case when exists (select 1 from jsonb_array_elements(v_fatos) f where f -> 'comecado' = 'true'::jsonb)
                   then 'comecada' else 'livre' end;
  if v_classe = 'comecada' then
    if not public.eh_coordenacao() then
      raise exception 'Este trabalho já foi começado: peça à coordenação.';
    end if;
    if v_motivo is null then
      raise exception 'Informe o motivo: este trabalho já foi começado.';
    end if;
  end if;

  -- 11. Valor (provisório, pergunta 1; T-168, decisão de 14/12): com o valor mudando, pago sem nota, nota ou recebimento
  -- em vigor recusam antes de tirar (senão a etapa sairia, o "Cliente aprovou" seria recusado e a liberação ficaria
  -- travada).
  v_recusa := public.mudanca_recusa_do_valor(v_job.id, v_valor_de, p_valor_para);
  if v_recusa is not null then
    raise exception '%', v_recusa;
  end if;

  -- 12. O pedido enviado é deste job.
  if p_pedido is null or jsonb_typeof(p_pedido) <> 'object' then
    raise exception 'Dados inválidos (pedido).';
  end if;
  begin
    v_cab := jsonb_populate_record(null::public.orcamentos, p_pedido);
  exception when others then
    raise exception 'Dados inválidos (pedido).';
  end;
  if v_cab.id is distinct from v_orc.id then
    raise exception 'Dados inválidos (o pedido não é deste job).';
  end if;

  -- 13. Antes de apagar: as etapas vivas que só existiam pelo que sai (serviço: todas as dele; idioma: as do idioma;
  -- arquivo: nenhuma, a etapa segue com os outros arquivos), a descrição e as etapas de cada alvo, e a ordem dos
  -- arquivos de cada serviço (para a duração dos vídeos).
  select coalesce(array_agg(e.id order by e.ordem), '{}') into v_etapas
  from public.job_etapas e
  where e.job_id = v_job.id and e.removida_em is null and e.desfeita_em is null
    and (e.item_id = any (v_itens) or e.destino_id = any (v_destinos));

  for a in
    select y.alvo, y.id
    from (select distinct on (x.id) x.alvo, x.id, x.n
          from (select (e ->> 'alvo')::public.alvo_retirada as alvo, (e ->> 'id')::uuid as id, t.n
                from jsonb_array_elements(v_alvos) with ordinality as t(e, n)) x
          order by x.id, x.n) y
    order by y.n
  loop
    v_item := case a.alvo
      when 'item' then a.id
      when 'destino' then (select d.item_id from public.orcamento_item_destinos d where d.id = a.id)
      else (select x.item_id from public.orcamento_item_arquivos x where x.id = a.id)
    end;
    v_escopo_i := '{}';
    v_escopo_d := '{}';
    if v_item = any (v_itens) then
      v_escopo_i := public.retirada_itens_junto(v_orc.id, v_do_job, array[v_item]);
    elsif a.alvo = 'destino' then
      v_escopo_d := array[a.id] || array(
        select d2.id from public.orcamento_item_destinos d2 join public.orcamento_itens f on f.id = d2.item_id
        where f.item_origem_de_id = v_item and d2.id = any (v_destinos)
          and d2.idioma_destino = (select d.idioma_destino from public.orcamento_item_destinos d where d.id = a.id));
      v_escopo_i := array(select f.id from public.orcamento_itens f
                          where f.item_origem_de_id = v_item and f.id = any (v_itens));
      if cardinality(v_escopo_i) > 0 then
        v_escopo_i := public.retirada_itens_junto(v_orc.id, v_do_job, v_escopo_i);
      end if;
    end if;
    v_registro := v_registro || jsonb_build_array(jsonb_build_object(
      'alvo', a.alvo, 'id', a.id, 'descricao', public.retirada_descricao(a.alvo, a.id),
      'etapas', to_jsonb(array(
        select e.id from public.job_etapas e
        where e.id = any (v_etapas) and (e.item_id = any (v_escopo_i) or e.destino_id = any (v_escopo_d))
        order by e.ordem))));
  end loop;

  select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'item_id', x.item_id, 'n', x.n)), '[]'::jsonb)
  into v_arqs_antes
  from (select a2.id, a2.item_id, row_number() over (partition by a2.item_id order by a2.ordem, a2.id) as n
        from public.orcamento_item_arquivos a2 join public.orcamento_itens i on i.id = a2.item_id
        join public.orcamento_opcoes o on o.id = i.opcao_id
        where o.orcamento_id = v_orc.id) x;

  -- 13b. Revisão B4, item 3: quem tem parte aberta numa etapa viva do bloco que cobre o arquivo que sai (sem divisão
  -- por arquivo, ou com o arquivo na divisão) também é avisado, mesmo sem etapa removida.
  select coalesce(array_agg(distinct p.executor_id), '{}') into v_executores
  from public.orcamento_item_arquivos arq
  join public.job_etapas e on e.job_id = v_job.id and e.removida_em is null and e.desfeita_em is null
   and e.item_id = any (public.mudanca_bloco_do_item(v_orc.id, arq.item_id))
  join public.job_etapa_partes p on p.etapa_id = e.id
  where arq.id = any (v_arquivos) and p.executor_id is not null and p.concluida_em is null
    and (not exists (select 1 from public.parte_arquivos pa where pa.parte_id = p.id and pa.arquivo_id is not null)
         or exists (select 1 from public.parte_arquivos pa where pa.parte_id = p.id and pa.arquivo_id = arq.id));

  -- 13c. Serviços que perdem arquivo: o envio leva as páginas da formatação e os minutos a legendar que o domínio
  -- recalculou; orcamento_gravar (modo retirada) grava com os de antes e eles são conferidos e gravados no fim.
  v_perdem := array(select distinct arq.item_id from public.orcamento_item_arquivos arq where arq.id = any (v_arquivos));
  -- T-196: os outros serviços do job que usam os arquivos que saem (versão dupla, "+ idioma", "mesmo arquivo"), cada um
  -- com o serviço dono dos arquivos: {ligado: dono}.
  select coalesce(jsonb_object_agg(x.ligado, x.dono), '{}'::jsonb) into v_ligados
  from (select distinct on (u.id) u.id as ligado, i.id as dono
        from public.orcamento_itens i join public.orcamento_opcoes o on o.id = i.opcao_id
        cross join lateral unnest(public.mudanca_bloco_do_item(v_orc.id, i.id)) as u(id)
        where i.id = any (v_perdem) and u.id = any (v_do_job)
          and not (u.id = any (v_perdem)) and not (u.id = any (v_itens))
        order by u.id, o.numero, i.ordem) x;
  v_ped := p_pedido;
  begin
    for r in
      select o.n - 1 as oi, i.n - 1 as ii, i.v as linha
      from jsonb_array_elements(case when jsonb_typeof(p_pedido -> 'opcoes') = 'array'
                                     then p_pedido -> 'opcoes' else '[]'::jsonb end) with ordinality as o(v, n)
      cross join lateral jsonb_array_elements(case when jsonb_typeof(o.v -> 'itens') = 'array'
                                                   then o.v -> 'itens' else '[]'::jsonb end) with ordinality as i(v, n)
    loop
      v_linha := jsonb_populate_record(null::public.orcamento_itens, r.linha);
      continue when v_linha.id is null;
      if v_ligados ? v_linha.id::text then
        -- O serviço ligado só leva as páginas da formatação (conferidas no fim).
        v_desejado := v_desejado || jsonb_build_object(v_linha.id::text, jsonb_build_object('paginas', v_linha.paginas));
        select x.paginas into v_linha.paginas from public.orcamento_itens x where x.id = v_linha.id;
        v_ped := jsonb_set(v_ped, array['opcoes', r.oi::text, 'itens', r.ii::text, 'paginas'],
                           coalesce(to_jsonb(v_linha.paginas), 'null'::jsonb));
        continue;
      end if;
      continue when not (v_linha.id = any (v_perdem));
      v_desejado := v_desejado || jsonb_build_object(v_linha.id::text,
        jsonb_build_object('paginas', v_linha.paginas, 'minutos_legenda', v_linha.minutos_legenda));
      select x.paginas, x.minutos_legenda into v_linha.paginas, v_linha.minutos_legenda
      from public.orcamento_itens x where x.id = v_linha.id;
      v_ped := jsonb_set(jsonb_set(v_ped, array['opcoes', r.oi::text, 'itens', r.ii::text, 'paginas'],
                                   coalesce(to_jsonb(v_linha.paginas), 'null'::jsonb)),
                         array['opcoes', r.oi::text, 'itens', r.ii::text, 'minutos_legenda'],
                         coalesce(to_jsonb(v_linha.minutos_legenda), 'null'::jsonb));
    end loop;
  exception when others then
    raise exception 'Dados inválidos (pedido).';
  end;

  -- 14. Grava: etapas removidas (nunca apagadas), o pedido sem as linhas (as ligações das etapas removidas, parciais e
  -- arquivos das partes viram nulas pelo on delete set null), conferências, a mudança e o histórico.
  perform set_config('app.contexto', format('retirada: job %s', v_job.numero), true);
  if cardinality(v_etapas) > 0 then
    update public.job_etapas set removida_em = now() where id = any (v_etapas);
  end if;
  v_antes := public.orcamento_retrato(v_orc.id);
  perform public.orcamento_gravar(v_ped, p_orcamento_versao, 'retirada');
  v_depois := public.orcamento_retrato(v_orc.id);

  -- Saiu exatamente o que sai: o serviço com tudo dele; o idioma com os intérpretes; o arquivo. Nenhuma opção sai.
  if exists (
       select 1
       from (values ('itens'), ('destinos'), ('interpretes'), ('arquivos'), ('extras'), ('eventos'), ('previstas'),
                    ('opcoes')) as tab(nome)
       cross join lateral jsonb_each(v_antes -> tab.nome) l
       where not ((v_depois -> tab.nome) ? l.key)
         and not coalesce(case tab.nome
           when 'itens' then l.key::uuid = any (v_itens)
           when 'destinos' then l.key::uuid = any (v_destinos) or (l.value ->> 'item_id')::uuid = any (v_itens)
           when 'arquivos' then l.key::uuid = any (v_arquivos) or (l.value ->> 'item_id')::uuid = any (v_itens)
           when 'interpretes' then (l.value ->> 'destino_id')::uuid = any (v_destinos)
             or (v_antes -> 'destinos' -> (l.value ->> 'destino_id') ->> 'item_id')::uuid = any (v_itens)
           when 'opcoes' then false
           else (l.value ->> 'item_id')::uuid = any (v_itens)
         end, false))
     or exists (select 1 from unnest(v_itens) as u where (v_depois -> 'itens') ? u::text)
     or exists (select 1 from unnest(v_destinos) as u where (v_depois -> 'destinos') ? u::text)
     or exists (select 1 from unnest(v_arquivos) as u where (v_depois -> 'arquivos') ? u::text) then
    raise exception 'O pedido enviado não confere com o que sai do job: feche e abra de novo.';
  end if;

  -- No serviço que perdeu arquivo (revisão B4, item 1), a mesma conta do formulário (semArquivos no domínio):
  --   quantidade de arquivos = os que ficaram (taxa por arquivo, apostila, reconhecimento, cobrança por documento);
  --   vídeo: a duração de cada um que ficou, na ordem, e as palavras = a estimativa da duração que fica (160 por
  --     minuto; sem duração, vazio); os demais: palavras de antes ou a soma das palavras por arquivo que ficaram, e a
  --     duração igual;
  --   minutos a legendar (Simples): os de antes, ou, quando eram os da duração dos arquivos de áudio e vídeo, os da
  --     duração que fica (vazio sem nenhuma);
  --   páginas da formatação: as de antes ou, quando eram a soma das páginas usadas dos arquivos, exatamente a soma das
  --     dos arquivos que ficaram (paginasQueFicam; revisão B4 (2), item 1).
  for r in
    select d.key as id, d.value as depois, v_antes -> 'itens' -> d.key as antes,
           coalesce(v_desejado -> d.key, '{}'::jsonb) as desejado
    from jsonb_each(v_depois -> 'itens') d
    where exists (select 1 from jsonb_array_elements(v_arqs_antes) x
                  where x ->> 'item_id' = d.key and not ((v_depois -> 'arquivos') ? (x ->> 'id')))
  loop
    select sum((x.value ->> 'palavras')::bigint) into v_soma
    from jsonb_each(v_depois -> 'arquivos') x
    where x.value ->> 'item_id' = r.id and x.value ->> 'palavras' is not null;
    select case when r.antes ->> 'servico' = 'video' then coalesce((
             select jsonb_agg(coalesce(r.antes -> 'videos_duracao_seg' -> ((x ->> 'n')::integer - 1), 'null'::jsonb)
                              order by (x ->> 'n')::integer)
             from jsonb_array_elements(v_arqs_antes) x
             where x ->> 'item_id' = r.id and (v_depois -> 'arquivos') ? (x ->> 'id')), '[]'::jsonb)
           else r.antes -> 'videos_duracao_seg' end
    into v_videos;
    select coalesce(sum((v #>> '{}')::numeric), 0) into v_seg
    from jsonb_array_elements(v_videos) v where jsonb_typeof(v) = 'number';
    -- T-176 (R1, resposta 24): fora do valor por arquivo, quem tira o arquivo informa as palavras que ficam; passar das de
    -- hoje tem frase própria (o resto cai na frase da conta do sistema, abaixo).
    if r.antes ->> 'servico' <> 'video' and (v_soma is null or not v_orc.valor_por_arquivo)
       and (case when jsonb_typeof(r.depois -> 'palavras') = 'number' and jsonb_typeof(r.antes -> 'palavras') = 'number'
                 then (r.depois ->> 'palavras')::numeric > (r.antes ->> 'palavras')::numeric else false end) then
      raise exception 'As palavras que ficam não podem passar das de hoje.';
    end if;
    if (r.depois -> 'quantidade_arquivos') is distinct from to_jsonb(
         (select count(*)::integer from jsonb_each(v_depois -> 'arquivos') x where x.value ->> 'item_id' = r.id))
       or (r.depois -> 'videos_duracao_seg') is distinct from v_videos
       or (r.antes ->> 'servico' = 'video'
           and (r.depois -> 'palavras') is distinct from
               (case when v_seg > 0 then to_jsonb(round(v_seg * 8 / 3)::integer) else 'null'::jsonb end))
       or (r.antes ->> 'servico' <> 'video'
           and (r.depois -> 'palavras') is distinct from (r.antes -> 'palavras')
           and not coalesce(v_soma is not null and (r.depois -> 'palavras') = to_jsonb(v_soma), false)
           -- Palavras vazias só quando o pedido é por arquivo e nenhum que ficou tem palavras (a soma vazia da conta do
           -- sistema); em outro caso, vazio zeraria o valor do serviço.
           and not coalesce(v_soma is null and v_orc.valor_por_arquivo
                            and (r.depois -> 'palavras') = 'null'::jsonb, false)
           and not coalesce((v_soma is null or not v_orc.valor_por_arquivo)
                            and case when jsonb_typeof(r.depois -> 'palavras') = 'number'
                                      and jsonb_typeof(r.antes -> 'palavras') = 'number'
                                     then (r.depois ->> 'palavras')::numeric = trunc((r.depois ->> 'palavras')::numeric)
                                          and (r.depois ->> 'palavras')::numeric >= 1
                                          and (r.depois ->> 'palavras')::numeric <= (r.antes ->> 'palavras')::numeric
                                     else false end, false)) then
      raise exception 'A retirada só tira: as palavras, a quantidade de arquivos e a duração dos vídeos do serviço seguem a conta do sistema.';
    end if;

    -- Minutos a legendar: a duração dos arquivos de áudio e vídeo da lista, antes e depois.
    select coalesce(sum(greatest(coalesce((x.value ->> 'duracao_seg')::numeric, 0), 0)), 0) into v_seg_antes
    from jsonb_each(v_antes -> 'arquivos') x
    where x.value ->> 'item_id' = r.id
      and lower(substring(coalesce(x.value ->> 'nome', '') from '\.([^.]+)$'))
          ~ '^(mp4|mov|avi|mkv|wmv|m4v|webm|mpe?g|mp3|wav|m4a|aac|ogg|wma)$';
    select coalesce(sum(greatest(coalesce((x.value ->> 'duracao_seg')::numeric, 0), 0)), 0) into v_seg
    from jsonb_each(v_depois -> 'arquivos') x
    where x.value ->> 'item_id' = r.id
      and lower(substring(coalesce(x.value ->> 'nome', '') from '\.([^.]+)$'))
          ~ '^(mp4|mov|avi|mkv|wmv|m4v|webm|mpe?g|mp3|wav|m4a|aac|ogg|wma)$';
    v_minutos := (r.antes ->> 'minutos_legenda')::numeric;
    if r.antes ->> 'servico' = 'simples' and v_minutos is not null and v_seg_antes > 0
       and v_minutos = round(v_seg_antes * 5 / 3) / 100 then
      v_minutos := case when v_seg <= 0 then null
                        when (r.antes ->> 'legenda')::boolean then round(v_seg * 5 / 3) / 100
                        else v_minutos end;
    end if;
    if (r.desejado -> 'minutos_legenda') is distinct from (r.antes -> 'minutos_legenda')
       and (r.desejado ->> 'minutos_legenda')::numeric is distinct from v_minutos then
      raise exception 'A retirada só tira: os minutos a legendar seguem a duração dos arquivos que ficam.';
    end if;
    -- Páginas da formatação (revisão B4 (2), item 1; decisão do gerente de 14/12): as de antes ou, quando eram as
    -- consideradas dos arquivos (paginasQueFicam: formatação cobrada por página, fora do "+ idioma"), exatamente a soma
    -- das páginas usadas dos arquivos que ficaram (a seleção de páginas conta, pela mesma conta: paginas_selecionadas).
    v_paginas := (r.desejado ->> 'paginas')::integer;
    if (r.desejado -> 'paginas') is distinct from (r.antes -> 'paginas') then
      select coalesce(sum(case
               when coalesce(regexp_replace(x.value ->> 'selecao_paginas', '^\s+|\s+$', '', 'g'), '') <> ''
                 then coalesce(public.paginas_selecionadas(x.value ->> 'selecao_paginas', (x.value ->> 'paginas')::integer), 0)
               else coalesce((x.value ->> 'paginas')::numeric, 0) end), 0)
      into v_pag_antes
      from jsonb_each(v_antes -> 'arquivos') x where x.value ->> 'item_id' = r.id;
      select coalesce(sum(case
               when coalesce(regexp_replace(x.value ->> 'selecao_paginas', '^\s+|\s+$', '', 'g'), '') <> ''
                 then coalesce(public.paginas_selecionadas(x.value ->> 'selecao_paginas', (x.value ->> 'paginas')::integer), 0)
               else coalesce((x.value ->> 'paginas')::numeric, 0) end), 0)
      into v_pag_depois
      from jsonb_each(v_depois -> 'arquivos') x where x.value ->> 'item_id' = r.id;
      if not coalesce(
           (r.antes ->> 'item_origem_de_id') is null
           and r.antes ->> 'servico' in ('simples', 'certificada')
           and r.antes ->> 'formatacao' in ('diagramacao', 'editoracao')
           and (r.antes ->> 'paginas')::numeric > 0
           and (r.antes ->> 'paginas')::numeric = v_pag_antes
           and v_pag_depois > 0 and v_pag_depois < (r.antes ->> 'paginas')::numeric
           and v_paginas = v_pag_depois, false) then
        raise exception 'A retirada só tira: as páginas da formatação seguem as dos arquivos que ficam.';
      end if;
    end if;
    if (r.desejado -> 'paginas') is distinct from (r.antes -> 'paginas')
       or (r.desejado -> 'minutos_legenda') is distinct from (r.antes -> 'minutos_legenda') then
      update public.orcamento_itens
      set paginas = v_paginas, minutos_legenda = (r.desejado ->> 'minutos_legenda')::numeric
      where id = r.id::uuid;
    end if;
  end loop;

  -- T-196: palavras diferentes só em quem perdeu arquivo (acima) e nos serviços do job que usam o mesmo arquivo.
  if exists (
    select 1 from jsonb_each(v_depois -> 'itens') d
    where not (d.key::uuid = any (v_perdem)) and not (v_ligados ? d.key)
      and (d.value -> 'palavras') is distinct from (v_antes -> 'itens' -> d.key -> 'palavras')
  ) then
    raise exception 'A retirada só tira: preço, idioma ou outro dado do pedido não muda junto.';
  end if;
  -- Serviço ligado (comLigados e itensQuePedemPalavras no domínio): as palavras de antes ou um inteiro de 1 até elas; com
  -- valor por arquivo, quem tinha as mesmas do dono dos arquivos acompanha as dele (a soma nova). As páginas da formatação
  -- da etapa 2 e do "mesmo arquivo" ficam como estavam ou, quando eram iguais às do dono, passam às dele.
  for r in
    select l.key as id, v_antes -> 'itens' -> l.key as antes, v_depois -> 'itens' -> l.key as depois,
           v_antes -> 'itens' -> l.value as dono_antes, v_depois -> 'itens' -> l.value as dono_depois,
           coalesce(v_desejado -> l.key, '{}'::jsonb) as desejado,
           (v_desejado -> l.value ->> 'paginas')::integer as dono_paginas
    from jsonb_each_text(v_ligados) l
  loop
    if (r.depois -> 'palavras') is distinct from (r.antes -> 'palavras') then
      v_junto := v_orc.valor_por_arquivo
        and r.antes ->> 'servico' <> 'video'
        and r.dono_antes ->> 'servico' not in ('video', 'interpretacao', 'apostilamento')
        and (r.antes -> 'palavras') = (r.dono_antes -> 'palavras');
      if not v_junto and jsonb_typeof(r.depois -> 'palavras') = 'number' and jsonb_typeof(r.antes -> 'palavras') = 'number'
         and (r.depois ->> 'palavras')::numeric > (r.antes ->> 'palavras')::numeric then
        raise exception 'As palavras que ficam não podem passar das de hoje.';
      end if;
      if not (case
           when v_junto then (r.depois -> 'palavras') = (r.dono_depois -> 'palavras')
           when r.antes ->> 'servico' = 'video' then false
           when jsonb_typeof(r.depois -> 'palavras') = 'number' and jsonb_typeof(r.antes -> 'palavras') = 'number'
             then (r.depois ->> 'palavras')::numeric = trunc((r.depois ->> 'palavras')::numeric)
                  and (r.depois ->> 'palavras')::numeric >= 1
           else false end) then
        raise exception 'A retirada só tira: as palavras, a quantidade de arquivos e a duração dos vídeos do serviço seguem a conta do sistema.';
      end if;
    end if;
    if (r.desejado -> 'paginas') is distinct from (r.antes -> 'paginas') then
      if not coalesce(
           (r.antes ->> 'item_origem_de_id') is null
           and r.antes ->> 'servico' in ('simples', 'certificada')
           and r.antes ->> 'formatacao' in ('diagramacao', 'editoracao')
           and (r.antes ->> 'paginas')::numeric > 0
           and (r.antes -> 'paginas') = (r.dono_antes -> 'paginas')
           and r.dono_paginas < (r.antes ->> 'paginas')::numeric
           and (r.desejado ->> 'paginas')::integer = r.dono_paginas, false) then
        raise exception 'A retirada só tira: as páginas da formatação seguem as dos arquivos que ficam.';
      end if;
      update public.orcamento_itens set paginas = r.dono_paginas where id = r.id::uuid;
    end if;
  end loop;

  -- A mudança aguardando (sem proposta) recebe o valor novo; sem ela, nasce agora.
  if v_mud.id is null then
    insert into public.job_mudancas (job_id, valor_de, valor_para, moeda)
    values (v_job.id, v_valor_de, p_valor_para, 'BRL')
    returning * into v_mud;
  else
    update public.job_mudancas set valor_para = p_valor_para where id = v_mud.id
    returning * into v_mud;
  end if;

  insert into public.job_retiradas (job_id, mudanca_id, alvo, alvo_id, descricao, classe, motivo, etapas_removidas)
  select v_job.id, v_mud.id, (x ->> 'alvo')::public.alvo_retirada, (x ->> 'id')::uuid, x ->> 'descricao', v_classe,
         v_motivo, array(select (y #>> '{}')::uuid from jsonb_array_elements(x -> 'etapas') y)
  from jsonb_array_elements(v_registro) as x;

  -- M8: valor igual ao do job = nada para o cliente aprovar: a mudança já nasce aprovada (sem etapas novas).
  if p_valor_para = v_valor_de then
    perform public.job_aplicar_mudanca(v_mud.id);
    select * into v_mud from public.job_mudancas where id = v_mud.id;
  end if;

  -- 15. Avisos (sem dinheiro): cada executor com parte aberta nas etapas removidas ou que cobria o arquivo que saiu
  -- (13b), a coordenação e o comercial, menos quem tirou.
  select coalesce(array_agg(distinct u), '{}') into v_executores
  from (select unnest(v_executores) as u
        union
        select p.executor_id from public.job_etapa_partes p
        where p.etapa_id = any (v_etapas) and p.executor_id is not null and p.concluida_em is null) x;
  v_avisos := public.avisar(
    'servico_retirado', p_job_id := v_job.id, p_pessoas := v_executores, p_perfis := '{coordenacao,comercial}',
    p_sem_pessoa := v_eu, p_texto := 'Serviço retirado do job.'
  );

  return jsonb_build_object(
    'mudanca_id', v_mud.id,
    'situacao', v_mud.situacao,
    'valor_para', v_mud.valor_para,
    'etapas_removidas', to_jsonb(v_etapas),
    'avisos_criados', v_avisos,
    'orcamento_atualizado_em', (select o.atualizado_em from public.orcamentos o where o.id = v_orc.id),
    'job_atualizado_em', (select j.atualizado_em from public.jobs j where j.id = v_job.id)
  );
end $$;

comment on function public.retirar_do_job(uuid, jsonb, jsonb, numeric, text, timestamptz, timestamptz) is
  'T-162 B4 (revisões: 20261214250000 e 20261215010000): tira do pedido aprovado o arquivo, o idioma ou o serviço (com a versão dupla, os "+ idioma" e os seguintes '
  '"mesmo arquivo"). As etapas que só existiam por ele ficam removidas (nunca apagadas), a linha do pedido sai (exceção H '
  'da regra 7; a auditoria guarda), o histórico vai para job_retiradas e o valor só muda no "Cliente aprovou" (M8): a '
  'mudança aguardando nasce ou é atualizada, aprovada na hora quando o valor fica igual. Coordenação e comercial (42501); '
  'começado só a coordenação, com motivo; bloqueado (concluído, custo pago ou registrado, TJ, único da parte, parcial em '
  'uso, último serviço) recusa; baixa sem nota, nota ou recebimento com valor diferente recusa (M13). Nada financeiro é tocado. T-176: fora do valor por arquivo, aceita '
  'as palavras que ficam (inteiro de 1 até as de hoje). T-196: aceita também as dos serviços do job que usam o mesmo '
  'arquivo (outra etapa da versão dupla, "+ idioma" e "mesmo arquivo").';

revoke all on function public.retirar_do_job(uuid, jsonb, jsonb, numeric, text, timestamptz, timestamptz)
  from public, anon, authenticated, service_role;
grant execute on function public.retirar_do_job(uuid, jsonb, jsonb, numeric, text, timestamptz, timestamptz)
  to authenticated;
