-- T-162 (parte C1, revisão C1, item 1) — serviço a mais em pedido respondido com "Sim" ("Todos os arquivos terão o mesmo
-- serviço e o mesmo par de idiomas?"; gestao/tarefas/T-162.md, "Revisão C1"). A migração 20261215030000 já está na
-- homologação e não muda; esta recria o que precisa.
--
-- Todo pedido de um serviço só responde "Sim", e no "Sim" o formulário troca o serviço em vez de acrescentar. Para o
-- serviço a mais (M7) entrar, a mudança aceita que mesmo_servico_e_par passe de "Sim" (ou vazio) para "Não", só nessa
-- direção. As linhas aprovadas e o valor delas continuam conferidos como antes.
--   - mudanca_cabecalho_fora_do_preco (mesma assinatura): mesmo_servico_e_par mudando só passa quando vai para false.
--     Ela é a conferência do cabeçalho de guardar_mudanca_do_job e de aprovar_mudanca_do_job.
--   - guardar_mudanca_do_job (mesma assinatura): sai mesmo_servico_e_par da lista fixa do cabeçalho (fica com a função
--     acima). Igual à de 20261215020000 no resto.
--   - job_aplicar_mudanca (mesma assinatura): a cópia nova do job leva a resposta do pedido (o "Não"), e não a da cópia
--     anterior, como os campos de preço. Igual à de 20261215030000 no resto.
-- Espelho no domínio: cabecalhoForaDoPreco (src/domain/job/mudanca.ts) e comCabecalhoDoPedido
-- (src/domain/job/mudancaNoFormulario.ts). Mesmas permissões (nenhum grant novo).

-- 1. Cabeçalho fora do preço -------------------------------------------------------------------------------------------------
create or replace function public.mudanca_cabecalho_fora_do_preco(p_antes jsonb, p_depois jsonb) returns boolean
language sql immutable set search_path = public, pg_temp as $$
  select exists (
    select 1
    from (select jsonb_object_keys(coalesce(p_antes, '{}'::jsonb)) as k
          union
          select jsonb_object_keys(coalesce(p_depois, '{}'::jsonb))) c
    where c.k not in ('valor_por_arquivo', 'urgente', 'urgencia_pct', 'desconto_tipo', 'desconto_pct', 'desconto_valor',
                      'valor_minimo', 'dispensa_minimo', 'total_manual', 'atualizado_em')
      and coalesce(p_antes -> c.k, 'null'::jsonb) is distinct from coalesce(p_depois -> c.k, 'null'::jsonb)
      -- "Mesmo serviço e par": só a passagem para "Não" (revisão C1, item 1).
      and not (c.k = 'mesmo_servico_e_par' and coalesce(p_depois -> c.k, 'null'::jsonb) = 'false'::jsonb))
$$;

comment on function public.mudanca_cabecalho_fora_do_preco(jsonb, jsonb) is
  'T-162 B5 (interna; revisão B5, item 1; revisão C1, item 1): a mudança no pedido troca algum campo do cabeçalho que '
  'não entra no preço? A resposta "mesmo serviço e par" pode ir para "Não" (serviço a mais), nunca voltar. '
  'Espelho de cabecalhoForaDoPreco (src/domain/job/mudanca.ts).';

revoke all on function public.mudanca_cabecalho_fora_do_preco(jsonb, jsonb) from public, anon, authenticated, service_role;

-- 2. guardar_mudanca_do_job (mesma assinatura) --------------------------------------------------------------------------------
-- Igual à de 20261215020000, sem mesmo_servico_e_par na lista fixa do cabeçalho.

create or replace function public.guardar_mudanca_do_job(
  p_job_id uuid,
  p_proposta jsonb,
  p_valor_para numeric,
  p_orcamento_versao timestamptz,
  p_mudanca_versao timestamptz default null
) returns jsonb
language plpgsql security definer set search_path = public, pg_temp set lock_timeout = '5s' as $$
declare
  v_eu         uuid := public.pessoa_atual_id();
  v_orc_id     uuid;
  v_orc        public.orcamentos;
  v_job        public.jobs;
  v_mud        public.job_mudancas;
  v_cab        public.orcamentos;
  v_valor_de   numeric;
  v_antes      jsonb;
  v_depois     jsonb;
  v_falta      boolean := false;
  v_ids        uuid[];
  v_do_job     uuid[];
  v_recusa     text;
begin
  -- Perfil antes de qualquer leitura (M4, M19).
  if v_eu is null or not public.tem_perfil('{coordenacao,comercial}') then
    raise exception 'Só a coordenação e o comercial mudam o pedido do job.' using errcode = '42501';
  end if;

  -- Trava: orçamento → job → mudança aguardando (C2 da T-63). O orçamento do job não muda (jobs_protege).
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

  -- Só job ativo (as frases de cancelar_job). Stand by não impede.
  if v_job.aprovacao_desfeita_em is not null then
    raise exception 'Este job não está mais ativo.';
  end if;
  if v_job.cancelado_em is not null then
    raise exception 'Este job foi cancelado.';
  end if;
  if v_job.liberado_em is not null then
    raise exception 'Este job já foi liberado ao cliente.';
  end if;

  -- Versões: a da mudança (clique repetido ou outra pessoa guardou antes) e a do pedido.
  if v_mud.id is null and p_mudanca_versao is not null then
    raise exception 'A mudança guardada já foi aprovada ou descartada. Feche e abra de novo.' using errcode = 'PT409';
  end if;
  if v_mud.id is not null and p_mudanca_versao is distinct from v_mud.atualizado_em then
    raise exception 'Há outra mudança guardada para este job. Feche e abra de novo.' using errcode = 'PT409';
  end if;
  if p_orcamento_versao is null then
    raise exception 'Dados inválidos (versão do pedido).';
  end if;
  if p_orcamento_versao is distinct from v_orc.atualizado_em then
    raise exception 'O pedido mudou depois que você abriu: feche e abra de novo.' using errcode = 'PT409';
  end if;

  -- Valor (M17, M18): só reais, >= 0, até 2 casas; sem cobrança, só zero.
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
  -- Já ao guardar (provisório, pergunta 1; T-168, decisão de 14/12): com o valor mudando, pago sem nota, nota ou
  -- recebimento em vigor recusam (mudanca_recusa_do_valor).
  v_recusa := public.mudanca_recusa_do_valor(v_job.id, v_valor_de, p_valor_para);
  if v_recusa is not null then
    raise exception '%', v_recusa;
  end if;

  -- Proposta: objeto com o id do orçamento do job e em reais.
  if p_proposta is null or jsonb_typeof(p_proposta) <> 'object' then
    raise exception 'Dados inválidos (proposta).';
  end if;
  begin
    v_cab := jsonb_populate_record(null::public.orcamentos, p_proposta);
  exception when others then
    raise exception 'Dados inválidos (proposta).';
  end;
  if v_cab.id is distinct from v_orc.id then
    raise exception 'Dados inválidos (a proposta não é do pedido deste job).';
  end if;
  if coalesce(v_cab.moeda, 'BRL') <> 'BRL' then
    raise exception 'Por enquanto, só jobs em reais mudam o pedido pelo sistema.';
  end if;

  -- A proposta não tira serviço, idioma nem arquivo (tirar é por "Tirar do job", parte B4).
  begin
    v_ids := array(
      select (x #>> '{}')::uuid from jsonb_path_query(p_proposta, '$.opcoes[*].itens[*].id') x
      union all
      select (x #>> '{}')::uuid from jsonb_path_query(p_proposta, '$.opcoes[*].itens[*].destinos[*].id') x
      union all
      select (x #>> '{}')::uuid from jsonb_path_query(p_proposta, '$.opcoes[*].itens[*].arquivos[*].id') x);
  exception when others then
    raise exception 'Dados inválidos (proposta).';
  end;
  if array_position(v_ids, null) is not null then
    raise exception 'Dados inválidos (proposta).';
  end if;
  if exists (
       select 1 from public.orcamento_itens i join public.orcamento_opcoes o on o.id = i.opcao_id
       where o.orcamento_id = v_orc.id and i.id <> all (v_ids))
     or exists (
       select 1 from public.orcamento_item_destinos d join public.orcamento_itens i on i.id = d.item_id
       join public.orcamento_opcoes o on o.id = i.opcao_id
       where o.orcamento_id = v_orc.id and d.id <> all (v_ids))
     or exists (
       select 1 from public.orcamento_item_arquivos a join public.orcamento_itens i on i.id = a.item_id
       join public.orcamento_opcoes o on o.id = i.opcao_id
       where o.orcamento_id = v_orc.id and a.id <> all (v_ids)) then
    raise exception 'Para tirar um arquivo, use ''Tirar do job''.';
  end if;

  -- Pedido com opções (provisório, pergunta 7 do PR A): serviço a mais viraria outra opção, fora do job. Opção nova
  -- também (pedido com opções e um serviço só passaria a ter duas opções).
  begin
    v_ids := array(select (x #>> '{}')::uuid from jsonb_path_query(p_proposta, '$.opcoes[*].id') x);
  exception when others then
    raise exception 'Dados inválidos (proposta).';
  end;
  if exists (select 1 from unnest(v_ids) u(id)
             where u.id is null or not exists (select 1 from public.orcamento_opcoes o
                                               where o.id = u.id and o.orcamento_id = v_orc.id))
     or (v_orc.com_opcoes
         and (select count(*) from public.orcamento_itens i join public.orcamento_opcoes o on o.id = i.opcao_id
              where o.orcamento_id = v_orc.id) > 1
         and exists (
           select 1 from jsonb_path_query(p_proposta, '$.opcoes[*].itens[*].id') x
           where not exists (select 1 from public.orcamento_itens i where i.id = (x #>> '{}')::uuid))) then
    raise exception 'Pedido aprovado com opções: por enquanto, serviço a mais não entra pelo sistema.';
  end if;

  -- Ensaio: grava a proposta como o "Cliente aprovou" gravaria (orcamento_gravar, modo 'mudanca': recusa remoção, linha
  -- que muda de lugar e dado inválido), lê o resultado e desfaz tudo na hora (o pedido e o job não mudam; M7).
  v_antes := public.orcamento_retrato(v_orc.id);
  begin
    perform public.orcamento_gravar(p_proposta, v_orc.atualizado_em, 'mudanca');
    v_depois := public.orcamento_retrato(v_orc.id);
    v_falta := public.mudanca_falta_cotacao(v_orc.id, v_antes);
    raise exception 'ensaio desfeito' using errcode = 'PT162';
  exception when sqlstate 'PT162' then
    null;
  end;
  if v_depois is not distinct from v_antes then
    raise exception 'Nada mudou no pedido.';
  end if;
  -- Só arquivo, idioma, serviço e preço (revisão B3, item 1): o cabeçalho que decide cliente, responsáveis, moeda e
  -- opções fica igual, e as linhas que não são dos serviços do job (outras opções) não mudam, não entram e não saem.
  select coalesce(array_agg(i.id), '{}') into v_do_job
  from public.orcamento_itens i join public.orcamento_opcoes o on o.id = i.opcao_id
  where o.orcamento_id = v_orc.id
    and i.id::text in (
      select jsonb_array_elements_text(
        case when jsonb_typeof(v_job.orcamento_aprovado -> 'itens_aprovados') = 'array'
             then v_job.orcamento_aprovado -> 'itens_aprovados' else '[]'::jsonb end));
  if exists (
       select 1
       from unnest(array['cliente_id', 'consultor_id', 'coordenador_id', 'moeda', 'com_opcoes', 'opcoes_mesmos_arquivos'])
         as k(chave)
       where (v_depois -> 'cabecalho' -> k.chave) is distinct from (v_antes -> 'cabecalho' -> k.chave))
     or exists (
       select 1 from jsonb_each(v_antes -> 'opcoes') x
       where x.key is distinct from v_job.opcao_id::text
         and (v_depois -> 'opcoes' -> x.key) is distinct from x.value)
     or exists (
       select 1 from jsonb_each(v_antes -> 'itens') x
       where not (x.key::uuid = any (v_do_job))
         and (v_depois -> 'itens' -> x.key) is distinct from x.value)
     or exists (
       select 1
       from (values ('destinos'), ('arquivos'), ('extras'), ('eventos'), ('previstas'), ('interpretes')) as tab(nome)
       cross join lateral (
         select l.key, l.value from jsonb_each(v_antes -> tab.nome) l
         union all
         select l.key, l.value from jsonb_each(v_depois -> tab.nome) l
       ) l
       where coalesce(
               l.value ->> 'item_id',
               coalesce(v_antes -> 'destinos', '{}'::jsonb) -> (l.value ->> 'destino_id') ->> 'item_id',
               coalesce(v_depois -> 'destinos', '{}'::jsonb) -> (l.value ->> 'destino_id') ->> 'item_id'
             ) in (select x.key from jsonb_each(v_antes -> 'itens') x where not (x.key::uuid = any (v_do_job)))
         and (v_depois -> tab.nome -> l.key) is distinct from (v_antes -> tab.nome -> l.key))
     -- Revisão B5, item 1: no cabeçalho, só os campos que entram no preço (e o "Não" da revisão C1, item 1).
     or public.mudanca_cabecalho_fora_do_preco(v_antes -> 'cabecalho', v_depois -> 'cabecalho') then
    raise exception 'Na mudança do pedido só entram arquivo, idioma, serviço e preço.';
  end if;
  if v_falta then
    raise exception 'Informe a cotação do fornecedor para o que entra a mais no pedido.';
  end if;

  perform set_config('app.contexto', format('mudança no pedido guardada: job %s', v_job.numero), true);
  if v_mud.id is null then
    insert into public.job_mudancas (job_id, proposta, orcamento_versao, valor_de, valor_para, moeda)
    values (v_job.id, p_proposta, v_orc.atualizado_em, v_valor_de, p_valor_para, 'BRL')
    returning * into v_mud;
  else
    update public.job_mudancas
    set proposta = p_proposta, orcamento_versao = v_orc.atualizado_em, valor_para = p_valor_para
    where id = v_mud.id
    returning * into v_mud;
  end if;

  return jsonb_build_object('mudanca_id', v_mud.id, 'atualizado_em', v_mud.atualizado_em);
end $$;

comment on function public.guardar_mudanca_do_job(uuid, jsonb, numeric, timestamptz, timestamptz) is
  'T-162 B3, B4 e B5 (revisões: 20261215020000 e 20261215040000): guarda (ou troca) a proposta de arquivo, idioma ou serviço a mais aguardando o "Cliente aprovou" (M7). '
  'Não toca o pedido nem o job: a proposta é conferida num ensaio de orcamento_gravar (modo mudanca) desfeito na hora. '
  'Recusa: perfil (só coordenação e comercial, 42501), job desfeito, cancelado ou liberado, versão velha do pedido ou da '
  'mudança (PT409), proposta que tira linha, serviço a mais em pedido com opções, nada mudou, mudança de cliente, '
  'responsáveis, moeda, opções, de campo do cabeçalho que não entra no preço ou de linha fora dos serviços do job, cotação sem valor no que entra a mais, valor '
  'inválido, sem cobrança com valor, valor diferente com baixa sem nota, nota ou recebimento em vigor (M13). Trava orçamento → job → '
  'mudança.';

revoke all on function public.guardar_mudanca_do_job(uuid, jsonb, numeric, timestamptz, timestamptz)
  from public, anon, authenticated, service_role;
grant execute on function public.guardar_mudanca_do_job(uuid, jsonb, numeric, timestamptz, timestamptz) to authenticated;

-- 3. job_aplicar_mudanca (mesma assinatura) ------------------------------------------------------------------------------------
-- Igual à de 20261215030000, com mesmo_servico_e_par vindo do pedido.

create or replace function public.job_aplicar_mudanca(
  p_mudanca_id uuid,
  p_itens_novos uuid[] default '{}',
  p_etapas_criadas integer default 0
) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_mud   public.job_mudancas;
  v_job   public.jobs;
  v_velha jsonb;
  v_nova  jsonb;
  v_itens jsonb;
  v_cab   jsonb;
begin
  select * into v_mud from public.job_mudancas where id = p_mudanca_id;
  if v_mud.id is null or v_mud.situacao <> 'aguardando' then
    raise exception 'Mudança no pedido não encontrada ou já resolvida.';
  end if;
  select * into v_job from public.jobs where id = v_mud.job_id;
  v_velha := v_job.orcamento_aprovado;
  if v_velha is null or jsonb_typeof(v_velha) <> 'object' then
    raise exception 'Dados inválidos (cópia do job).';
  end if;

  select coalesce(jsonb_agg(to_jsonb(i.id) order by i.ordem, i.id), '[]'::jsonb) into v_itens
  from public.orcamento_itens i join public.orcamento_opcoes o on o.id = i.opcao_id
  where o.orcamento_id = v_job.orcamento_id
    and (i.id = any (coalesce(p_itens_novos, '{}'))
         or i.id::text in (
           select jsonb_array_elements_text(
             case when jsonb_typeof(v_velha -> 'itens_aprovados') = 'array'
                  then v_velha -> 'itens_aprovados' else '[]'::jsonb end)));

  v_nova := public.orcamento_copia(v_job.orcamento_id);

  -- Cabeçalho: do pedido atual só os campos de preço (e a versão) e a resposta "mesmo serviço e par" (o "Não" que deixou
  -- entrar o serviço a mais; revisão C1, item 1); o resto, da cópia anterior.
  v_cab := coalesce(v_nova -> 'orcamento', '{}'::jsonb);
  if jsonb_typeof(v_velha -> 'orcamento') = 'object' then
    v_cab := v_cab || ((v_velha -> 'orcamento')
      - array['valor_por_arquivo', 'urgente', 'urgencia_pct', 'desconto_tipo', 'desconto_pct', 'desconto_valor',
              'valor_minimo', 'dispensa_minimo', 'total_manual', 'atualizado_em', 'mesmo_servico_e_par']);
  end if;

  v_nova := v_nova
    || jsonb_build_object('orcamento', v_cab, 'itens_aprovados', v_itens, 'valor', round(v_mud.valor_para, 2)::text,
                          'mudanca_id', v_mud.id, 'mudanca_em', now())
    || coalesce((
         select jsonb_object_agg(k.chave, v_velha -> k.chave)
         from unnest(array['opcao_id', 'opcao_numero', 'moeda', 'aprovado_em', 'valor_minimo_antes', 'cliente',
                           'parcelas']) as k(chave)
         where v_velha ? k.chave), '{}'::jsonb);

  update public.job_mudancas
  set situacao = 'aprovada', aprovada_em = now(), aprovada_por = public.pessoa_atual_id(),
      copia_anterior = v_velha, etapas_criadas = coalesce(p_etapas_criadas, 0)
  where id = v_mud.id
  returning * into v_mud;
  update public.jobs set orcamento_aprovado = v_nova where id = v_job.id
  returning * into v_job;

  return jsonb_build_object('mudanca_id', v_mud.id, 'valor', v_mud.valor_para, 'job_atualizado_em', v_job.atualizado_em);
end $$;

comment on function public.job_aplicar_mudanca(uuid, uuid[], integer) is
  'T-162 B4 e C1 (interna): aprova a mudança aguardando e troca a cópia congelada do job pela cópia do pedido atual, com '
  'o valor da mudança e as chaves da aprovação original preservadas (M15). Do cabeçalho, só os campos de preço e a '
  'resposta "mesmo serviço e par" vêm do pedido; a condição de pagamento, o documento fiscal, o resto do cabeçalho, o cliente e as parcelas ficam os da cópia '
  'anterior (revisão B5 (2), item 1). Quem chama trava e confere antes.';

revoke all on function public.job_aplicar_mudanca(uuid, uuid[], integer) from public, anon, authenticated, service_role;
