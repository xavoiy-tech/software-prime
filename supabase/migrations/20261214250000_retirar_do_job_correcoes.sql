-- T-162 (parte B4, correção da revisão do PR #209) — Tirar do job. Regras: gestao/tarefas/T-162.md (Revisão B4, itens
-- 1 a 3; M8, M12), docs/14 §6 "Mudança no pedido". Espelho no domínio: src/domain/job/mudanca.ts (semArquivos,
-- estruturaDoJob). A 20261214210000 já está na homologação: esta recria, com a mesma assinatura e as mesmas permissões:
--   1. estrutura_do_job_para_mudanca: com o job marcado "Realizado" (pronto_em) ou com evento do serviço já acontecido
--      (data até hoje, em São Paulo), o serviço, os idiomas e os arquivos contam como concluídos. Assim interpretação e
--      apostilamento (sem etapas), cuja conta a pagar nasce do "Realizado", não saem pelo sistema (item 2).
--   2. retirar_do_job: no serviço que perdeu arquivo, a quantidade de arquivos passa a ser a dos que ficaram e, no
--      vídeo, as palavras são a estimativa da duração que fica; os minutos a legendar acompanham a duração e as
--      páginas da formatação podem baixar (item 1). Avisa também quem tem parte aberta que cobria o arquivo que saiu,
--      mesmo sem etapa removida (item 3).
-- Nenhuma tabela, coluna, política ou grant novos.

-- 1. estrutura_do_job_para_mudanca (mesma assinatura) ------------------------------------------------------------------------

create or replace function public.estrutura_do_job_para_mudanca(p_job_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_job public.jobs;
  v_res jsonb;
begin
  -- Perfil antes de qualquer leitura (M4, M19).
  if public.pessoa_atual_id() is null or not public.tem_perfil('{coordenacao,comercial}') then
    raise exception 'Só a coordenação e o comercial mudam o pedido do job.' using errcode = '42501';
  end if;
  select * into v_job from public.jobs where id = p_job_id;
  if v_job.id is null then
    raise exception 'Job não encontrado.';
  end if;

  with et as (
    select e.id, e.item_id, e.destino_id, e.cadeia, e.ordem,
           (e.origem <> 'correcao' and e.rodada <= 1) as trabalho
    from public.job_etapas e
    where e.job_id = v_job.id and e.removida_em is null and e.desfeita_em is null
  ),
  pt as (
    select p.id, et.item_id, et.destino_id, et.trabalho,
           (p.iniciada_em is not null or p.concluida_em is not null or p.palavras_contadas is not null
            or p.parcial_id is not null
            or exists (select 1 from public.parte_arquivo_palavras w where w.parte_id = p.id)
            or exists (select 1 from public.trabalho_eventos t where t.parte_id = p.id)) as comecou,
           (p.concluida_em is not null) as concluida,
           exists (
             select 1 from public.custos c join public.pagamentos_fornecedores pg on pg.id = c.pagamento_id
             where c.parte_id = p.id and pg.estornado_em is null
           ) as pago,
           coalesce((select array_agg(pa.arquivo_id) from public.parte_arquivos pa
                     where pa.parte_id = p.id and pa.arquivo_id is not null), '{}'::uuid[]) as arquivos,
           (select x.arquivo_id from public.job_parciais x where x.id = p.parcial_id) as parcial_arquivo
    from public.job_etapa_partes p join et on et.id = p.etapa_id
  ),
  itens as (
    select i.id, i.ordem, o.numero as opcao_numero,
           public.mudanca_bloco_do_item(v_job.orcamento_id, i.id) as bloco,
           -- Realizado (T-84) ou evento já acontecido: o serviço, os idiomas e os arquivos contam como concluídos,
           -- também os que não têm etapa (interpretação, apostilamento), cuja conta a pagar nasce do realizado.
           (v_job.pronto_em is not null or exists (
              select 1 from public.orcamento_item_eventos ev
              where ev.item_id = i.id and ev.data <= (now() at time zone 'America/Sao_Paulo')::date)) as feito
    from public.orcamento_itens i join public.orcamento_opcoes o on o.id = i.opcao_id
    where o.orcamento_id = v_job.orcamento_id
      and i.id::text in (
        select jsonb_array_elements_text(
          case when jsonb_typeof(v_job.orcamento_aprovado -> 'itens_aprovados') = 'array'
               then v_job.orcamento_aprovado -> 'itens_aprovados' else '[]'::jsonb end))
  ),
  custo_destinos as (
    select d.id
    from public.orcamento_item_destinos d join itens on itens.id = d.item_id
    where exists (select 1 from public.custos c where c.destino_id = d.id)
       or exists (select 1 from public.orcamento_destino_profissionais pr join public.custos c on c.profissional_id = pr.id
                  where pr.destino_id = d.id)
  ),
  tjs_ativos as (
    select t.item_id, t.destino_id from public.tjs t
    where t.orcamento_id = v_job.orcamento_id and t.removido_em is null
  )
  select jsonb_build_object(
    'maior_cadeia', (select coalesce(max(e.cadeia), 0) from public.job_etapas e where e.job_id = v_job.id),
    'nota_em_vigor', exists (
      select 1 from public.documento_fiscal_jobs v join public.documentos_fiscais d on d.id = v.documento_fiscal_id
      where v.job_id = v_job.id and d.estornado_em is null),
    'recebido_em_vigor', exists (
      select 1 from public.recebimentos r where r.job_id = v_job.id and r.estornado_em is null),
    'itens', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', it.id,
        'tem_etapa_viva', exists (select 1 from et where et.item_id = it.id),
        'cadeia', (select et.cadeia from et where et.item_id = it.id order by et.trabalho desc, et.ordem limit 1),
        'dividido_por_arquivo', exists (select 1 from pt where pt.item_id = it.id and cardinality(pt.arquivos) > 0),
        'comecado', exists (select 1 from pt where pt.item_id = it.id and pt.trabalho and pt.comecou),
        'concluido', it.feito or exists (select 1 from pt where pt.item_id = it.id and pt.trabalho and pt.concluida),
        'tem_custo_pago', exists (select 1 from pt where pt.item_id = it.id and pt.pago),
        'tem_custo_registrado', exists (
          select 1 from custo_destinos cd join public.orcamento_item_destinos d on d.id = cd.id where d.item_id = it.id),
        'tem_tj_ativo', exists (select 1 from tjs_ativos t where t.item_id = it.id),
        'destinos', (
          select coalesce(jsonb_agg(jsonb_build_object(
            'id', d.id,
            'tem_etapa_viva', exists (select 1 from et where et.item_id = it.id and et.destino_id = d.id),
            'comecado', exists (select 1 from pt where pt.item_id = it.id and pt.destino_id = d.id
                                  and pt.trabalho and pt.comecou),
            'concluido', it.feito or exists (select 1 from pt where pt.item_id = it.id and pt.destino_id = d.id
                                               and pt.trabalho and pt.concluida),
            'tem_custo_pago', exists (select 1 from pt where pt.item_id = it.id and pt.destino_id = d.id and pt.pago),
            'tem_custo_registrado', exists (select 1 from custo_destinos cd where cd.id = d.id),
            'tem_tj_ativo', exists (select 1 from tjs_ativos t where t.item_id = it.id and t.destino_id = d.id)
          ) order by d.ordem), '[]'::jsonb)
          from public.orcamento_item_destinos d where d.item_id = it.id),
        'arquivos', (
          select coalesce(jsonb_agg(jsonb_build_object(
            'id', a.id,
            'comecado', exists (select 1 from pt where pt.item_id = any (it.bloco) and pt.trabalho and pt.comecou
                                  and (cardinality(pt.arquivos) = 0 or a.id = any (pt.arquivos))),
            'concluido', it.feito or exists (select 1 from pt where pt.item_id = any (it.bloco) and pt.trabalho
                                               and pt.concluida
                                               and (cardinality(pt.arquivos) = 0 or a.id = any (pt.arquivos))),
            'tem_custo_pago', exists (select 1 from pt where pt.item_id = any (it.bloco) and pt.pago
                                        and (cardinality(pt.arquivos) = 0 or a.id = any (pt.arquivos))),
            'tem_custo_registrado', false,
            'tem_tj_ativo', exists (select 1 from tjs_ativos t where t.item_id = any (it.bloco)),
            'unico_da_parte', exists (select 1 from pt where pt.item_id = any (it.bloco) and pt.arquivos = array[a.id]),
            'tem_parcial_viva', exists (select 1 from pt where pt.parcial_arquivo = a.id)
          ) order by a.ordem), '[]'::jsonb)
          from public.orcamento_item_arquivos a where a.item_id = it.id)
      ) order by it.opcao_numero, it.ordem)
      from itens it), '[]'::jsonb)
  ) into v_res;
  return v_res;
end $$;

comment on function public.estrutura_do_job_para_mudanca(uuid) is
  'T-162 B3 e B4: fatos do trabalho por serviço, idioma e arquivo do job (começado, concluído, custo pago ou registrado, TJ, '
  'divisão por arquivo, parcial em uso; job realizado ou evento já acontecido = concluído) e do job (maior cadeia, nota e recebimento em vigor), só verdadeiro/falso: sem '
  'nomes de executor e sem valores. Coordenação e comercial; os demais 42501 antes de ler.';

revoke all on function public.estrutura_do_job_para_mudanca(uuid) from public, anon, authenticated, service_role;
grant execute on function public.estrutura_do_job_para_mudanca(uuid) to authenticated;

-- 2. retirar_do_job (mesma assinatura) ---------------------------------------------------------------------------------------
-- Igual à de 20261214210000, menos a conferência do serviço que perdeu arquivo (13c e o fim do passo 14) e os avisos
-- (13b e 15).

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
  v_ped        jsonb;
  v_desejado   jsonb := '{}';
  v_linha      public.orcamento_itens;
  v_seg        numeric;
  v_seg_antes  numeric;
  v_minutos    numeric;
  v_paginas    integer;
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

  -- 11. M13 (provisório, pergunta 1): mudar o valor de job com nota ou recebimento em vigor é recusado antes de tirar
  -- (senão a etapa sairia, o "Cliente aprovou" seria recusado e a liberação ficaria travada).
  if p_valor_para <> v_valor_de and (
       exists (select 1 from public.documento_fiscal_jobs v join public.documentos_fiscais d on d.id = v.documento_fiscal_id
               where v.job_id = v_job.id and d.estornado_em is null)
       or exists (select 1 from public.recebimentos rc where rc.job_id = v_job.id and rc.estornado_em is null)) then
    raise exception 'Este job já tem nota emitida ou pagamento registrado. Por enquanto, a mudança de valor desse job não é feita pelo sistema: fale com o financeiro.';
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
      continue when v_linha.id is null or not (v_linha.id = any (v_perdem));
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
  --   páginas da formatação: as de antes ou menos (nunca mais, nunca vazias).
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
    if (r.depois -> 'quantidade_arquivos') is distinct from to_jsonb(
         (select count(*)::integer from jsonb_each(v_depois -> 'arquivos') x where x.value ->> 'item_id' = r.id))
       or (r.depois -> 'videos_duracao_seg') is distinct from v_videos
       or (r.antes ->> 'servico' = 'video'
           and (r.depois -> 'palavras') is distinct from
               (case when v_seg > 0 then to_jsonb(round(v_seg * 8 / 3)::integer) else 'null'::jsonb end))
       or (r.antes ->> 'servico' <> 'video'
           and (r.depois -> 'palavras') is distinct from (r.antes -> 'palavras')
           and (r.depois -> 'palavras') is distinct from coalesce(to_jsonb(v_soma), 'null'::jsonb)) then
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
    v_paginas := (r.desejado ->> 'paginas')::integer;
    if (r.desejado -> 'paginas') is distinct from (r.antes -> 'paginas')
       and not (v_paginas > 0 and v_paginas < (r.antes ->> 'paginas')::integer) then
      raise exception 'A retirada só tira: as páginas da formatação não aumentam.';
    end if;
    if (r.desejado -> 'paginas') is distinct from (r.antes -> 'paginas')
       or (r.desejado -> 'minutos_legenda') is distinct from (r.antes -> 'minutos_legenda') then
      update public.orcamento_itens
      set paginas = v_paginas, minutos_legenda = (r.desejado ->> 'minutos_legenda')::numeric
      where id = r.id::uuid;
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
  'T-162 B4 (revisão: 20261214250000): tira do pedido aprovado o arquivo, o idioma ou o serviço (com a versão dupla, os "+ idioma" e os seguintes '
  '"mesmo arquivo"). As etapas que só existiam por ele ficam removidas (nunca apagadas), a linha do pedido sai (exceção H '
  'da regra 7; a auditoria guarda), o histórico vai para job_retiradas e o valor só muda no "Cliente aprovou" (M8): a '
  'mudança aguardando nasce ou é atualizada, aprovada na hora quando o valor fica igual. Coordenação e comercial (42501); '
  'começado só a coordenação, com motivo; bloqueado (concluído, custo pago ou registrado, TJ, único da parte, parcial em '
  'uso, último serviço) recusa; nota ou recebimento com valor diferente recusa (M13). Nada financeiro é tocado.';

revoke all on function public.retirar_do_job(uuid, jsonb, jsonb, numeric, text, timestamptz, timestamptz)
  from public, anon, authenticated, service_role;
grant execute on function public.retirar_do_job(uuid, jsonb, jsonb, numeric, text, timestamptz, timestamptz)
  to authenticated;
