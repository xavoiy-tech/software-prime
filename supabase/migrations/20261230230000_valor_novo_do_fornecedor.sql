-- T-196, entrega C: o valor novo do fornecedor ao tirar arquivo de etapa ou idioma de preço fechado (D7 e D8; resposta 3 da
-- Fernanda de 30/12/2026).
--   1. job_valores_pendentes: o valor do fornecedor que ficou provisório, até alguém confirmar ou atualizar.
--   2. Gatilho em orcamento_item_destinos: valor trocado fecha a pendência como "atualizado"; idioma que sai, como "saiu".
--   3. retirar_do_job ganha p_cotacoes: o valor novo de cada idioma de preço fechado, ou "pendente".
--   4. confirmar_valor_do_fornecedor: "O valor continua o mesmo".
-- Nenhum dado já lançado muda: a tabela nasce vazia e nada é criado para trás. Partiu de 20261230180000 (retirar_do_job).

-- 1. job_valores_pendentes -----------------------------------------------------------------------------------------------

create type public.resolucao_valor_pendente as enum ('confirmado', 'atualizado', 'saiu');

create table public.job_valores_pendentes (
  id            uuid primary key default gen_random_uuid(),
  job_id        uuid not null references public.jobs (id) on delete restrict,
  mudanca_id    uuid not null,
  destino_id    uuid not null,                                 -- sem chave estrangeira: o idioma pode sair do pedido
  valor_mantido numeric(14,2) not null,
  moeda         public.moeda not null default 'BRL',
  da_equipe     boolean not null default false,                -- valor digitado pela equipe, sem fornecedor (T-167)
  criada_por    uuid default public.pessoa_atual_id() references public.pessoas (id) on delete restrict,
  criada_em     timestamptz not null default now(),
  resolucao     public.resolucao_valor_pendente,
  resolvida_por uuid references public.pessoas (id) on delete restrict,
  resolvida_em  timestamptz,
  constraint job_valores_pendentes_mudanca foreign key (mudanca_id, job_id)
    references public.job_mudancas (id, job_id) on delete restrict,
  constraint job_valores_pendentes_somente_reais check (moeda = 'BRL'),
  constraint job_valores_pendentes_valor check (valor_mantido > 0),
  constraint job_valores_pendentes_resolvida check ((resolucao is null) = (resolvida_em is null)),
  constraint job_valores_pendentes_resolvida_por check (resolvida_por is null or resolvida_em is not null)
);

comment on table public.job_valores_pendentes is
  'T-196 (D8): valor do fornecedor (ou da equipe) mantido provisoriamente quando um arquivo saiu e o valor novo ainda não '
  'existia. Uma em aberto por job e idioma. Só avisa: nunca impede aprovar nem liberar. Nunca se apaga.';

create unique index job_valores_pendentes_uma_aberta on public.job_valores_pendentes (job_id, destino_id)
  where resolvida_em is null;
create index job_valores_pendentes_destino on public.job_valores_pendentes (destino_id) where resolvida_em is null;
create index job_valores_pendentes_job on public.job_valores_pendentes (job_id);
create index job_valores_pendentes_mudanca on public.job_valores_pendentes (mudanca_id);

-- Integridade (vale também para o dono do banco): só a aberta muda, e só para ser resolvida; nunca se apaga (regra 7).
create function public.job_valores_pendentes_valida() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  if old.resolvida_em is not null then
    raise exception 'Esta pendência já foi resolvida.';
  end if;
  if (to_jsonb(new) - array['resolucao', 'resolvida_por', 'resolvida_em'])
     is distinct from (to_jsonb(old) - array['resolucao', 'resolvida_por', 'resolvida_em']) then
    raise exception 'O valor mantido e a criação de uma pendência não podem ser alterados.';
  end if;
  return new;
end $$;

create trigger job_valores_pendentes_valida before update on public.job_valores_pendentes
for each row execute function public.job_valores_pendentes_valida();

create function public.job_valores_pendentes_sem_apagar() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  raise exception 'Pendência de valor não se apaga.';
end $$;

create trigger job_valores_pendentes_sem_apagar before delete on public.job_valores_pendentes
for each row execute function public.job_valores_pendentes_sem_apagar();
create trigger job_valores_pendentes_sem_truncate before truncate on public.job_valores_pendentes
for each statement execute function public.job_valores_pendentes_sem_apagar();

-- Leitura como job_mudancas (tem valor): coordenação, comercial e financeiro; o executor não. Gravar, só as funções.
alter table public.job_valores_pendentes enable row level security;

create policy job_valores_pendentes_leitura on public.job_valores_pendentes
  for select to authenticated using ((select public.tem_perfil('{coordenacao,comercial,financeiro}')));

revoke all on table public.job_valores_pendentes from public, anon, authenticated, service_role;
grant select on table public.job_valores_pendentes to authenticated;
grant select on table public.job_valores_pendentes to service_role;

select public.ativar_auditoria('public.job_valores_pendentes');

-- 2. O pedido fecha a pendência --------------------------------------------------------------------------------------------
-- Vale para toda gravação do pedido ("Cliente aprovou", "Tirar do job", correção da coordenação). security definer: ninguém
-- grava a tabela direto.

create function public.job_valores_pendentes_pelo_pedido() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if tg_op = 'UPDATE' and new.fornecedor_valor is not distinct from old.fornecedor_valor
     and (new.valor_cliente_manual is not distinct from old.valor_cliente_manual
          or (new.fornecedor_id is not null or new.fornecedor_valor is not null)) then
    return null;
  end if;
  update public.job_valores_pendentes
  set resolucao = case when tg_op = 'DELETE' then 'saiu' else 'atualizado' end::public.resolucao_valor_pendente,
      resolvida_por = public.pessoa_atual_id(), resolvida_em = now()
  where destino_id = old.id and resolvida_em is null;
  return null;
end $$;

create trigger orcamento_item_destinos_valor_pendente
after delete or update of fornecedor_id, fornecedor_valor, valor_cliente_manual on public.orcamento_item_destinos
for each row execute function public.job_valores_pendentes_pelo_pedido();

revoke all on function public.job_valores_pendentes_valida() from public, anon, authenticated, service_role;
revoke all on function public.job_valores_pendentes_sem_apagar() from public, anon, authenticated, service_role;
revoke all on function public.job_valores_pendentes_pelo_pedido() from public, anon, authenticated, service_role;

-- 3. retirar_do_job ----------------------------------------------------------------------------------------------------------
-- Um parâmetro a mais: a versão antiga sai, para não ficarem duas.

drop function public.retirar_do_job(uuid, jsonb, jsonb, numeric, text, timestamptz, timestamptz);

create function public.retirar_do_job(
  p_job_id uuid,
  p_alvos jsonb,
  p_pedido jsonb,
  p_valor_para numeric,
  p_motivo text,
  p_orcamento_versao timestamptz,
  p_job_versao timestamptz default null,
  p_cotacoes jsonb default null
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
  v_cot        jsonb := '{}';
  v_fechados   jsonb := '{}';
  v_enviado    numeric;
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

  -- 2b. T-196 (D7, D8): o valor novo de cada idioma de preço fechado: [{destino_id, valor}] ou [{destino_id, pendente: true}],
  -- cada idioma uma vez; valor maior que zero, até 2 casas. Nulo = tela aberta antes desta versão (tudo vira pendência).
  if p_cotacoes is not null then
    if jsonb_typeof(p_cotacoes) <> 'array' then
      raise exception 'Dados inválidos (valor novo do fornecedor).';
    end if;
    begin
      for r in select e as linha from jsonb_array_elements(p_cotacoes) as t(e) loop
        if jsonb_typeof(r.linha) <> 'object' or r.linha ->> 'destino_id' is null
           or v_cot ? ((r.linha ->> 'destino_id')::uuid)::text
           or (coalesce(r.linha -> 'pendente', 'false'::jsonb) = 'true'::jsonb) = (r.linha ->> 'valor' is not null) then
          raise exception 'formato';
        end if;
        v_cot := v_cot || jsonb_build_object(((r.linha ->> 'destino_id')::uuid)::text, (r.linha ->> 'valor')::numeric);
      end loop;
    exception when others then
      raise exception 'Dados inválidos (valor novo do fornecedor).';
    end;
    if exists (select 1 from jsonb_each(v_cot) c
               where c.value <> 'null'::jsonb
                 and case when jsonb_typeof(c.value) = 'number'
                          then (c.value #>> '{}')::numeric <> round((c.value #>> '{}')::numeric, 2)
                               or (c.value #>> '{}')::numeric >= 1000000000000
                          else true end) then
      raise exception 'Dados inválidos (valor novo do fornecedor).';
    end if;
    if exists (select 1 from jsonb_each(v_cot) c
               where jsonb_typeof(c.value) = 'number' and (c.value #>> '{}')::numeric <= 0) then
      raise exception 'O valor novo do fornecedor precisa ser maior que zero.';
    end if;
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
  -- 13d. T-196 (D7, D8): os idiomas de preço fechado que ficam nesses serviços, com o valor de hoje (o do fornecedor ou,
  -- sem fornecedor, o da equipe; etapasDePrecoFechado no domínio). Só neles o valor pode mudar junto com a retirada.
  select coalesce(jsonb_object_agg(d.id, jsonb_build_object('valor', x.valor, 'da_equipe', x.da_equipe)), '{}'::jsonb)
  into v_fechados
  from public.orcamento_item_destinos d join public.orcamento_itens i on i.id = d.item_id
  cross join lateral (
    select case when d.fornecedor_id is null and d.fornecedor_valor is null then d.valor_cliente_manual
                else d.fornecedor_valor end as valor,
           d.fornecedor_id is null and d.fornecedor_valor is null as da_equipe) x
  where (i.id = any (v_perdem) or v_ligados ? i.id::text) and not (i.id = any (v_itens)) and not (d.id = any (v_destinos))
    and i.servico not in ('interpretacao', 'apostilamento')
    and d.fornecedor_moeda is not null and x.valor > 0;
  if exists (select 1 from jsonb_object_keys(v_cot) c where not (v_fechados ? c)) then
    raise exception 'O valor do fornecedor só muda no idioma de preço fechado que perdeu o arquivo.';
  end if;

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
    -- O valor novo de cada idioma informado: o pedido enviado traz o mesmo valor informado; orcamento_gravar grava com o de
    -- hoje (e recusa qualquer outra mudança) e o valor novo entra depois.
    for r in
      select o.n - 1 as oi, i.n - 1 as ii, d.n - 1 as di, d.v as linha, c.value as novo, v_fechados -> c.key as hoje,
             case when (v_fechados -> c.key -> 'da_equipe') = 'true'::jsonb then 'valor_cliente_manual'
                  else 'fornecedor_valor' end as campo
      from jsonb_array_elements(case when jsonb_typeof(p_pedido -> 'opcoes') = 'array'
                                     then p_pedido -> 'opcoes' else '[]'::jsonb end) with ordinality as o(v, n)
      cross join lateral jsonb_array_elements(case when jsonb_typeof(o.v -> 'itens') = 'array'
                                                   then o.v -> 'itens' else '[]'::jsonb end) with ordinality as i(v, n)
      cross join lateral jsonb_array_elements(case when jsonb_typeof(i.v -> 'destinos') = 'array'
                                                   then i.v -> 'destinos' else '[]'::jsonb end) with ordinality as d(v, n)
      join jsonb_each(v_cot) c on c.key = lower(d.v ->> 'id') and jsonb_typeof(c.value) = 'number'
    loop
      v_enviado := (r.linha ->> r.campo)::numeric;
      if v_enviado is distinct from (r.novo #>> '{}')::numeric then
        raise exception 'valor';
      end if;
      v_ped := jsonb_set(v_ped, array['opcoes', r.oi::text, 'itens', r.ii::text, 'destinos', r.di::text, r.campo],
                         r.hoje -> 'valor');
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

  -- T-196 (D7): o valor novo do fornecedor (ou da equipe). O gatilho do pedido fecha a pendência aberta do idioma.
  for r in
    select c.key::uuid as id, (c.value #>> '{}')::numeric as novo, (v_fechados -> c.key -> 'da_equipe') = 'true'::jsonb as da_equipe,
           (v_fechados -> c.key ->> 'valor')::numeric as hoje
    from jsonb_each(v_cot) c where jsonb_typeof(c.value) = 'number'
  loop
    if r.novo = r.hoje then
      -- O mesmo valor de hoje é confirmação: nada muda no pedido e a pendência que houver fecha.
      update public.job_valores_pendentes
      set resolucao = 'confirmado', resolvida_por = v_eu, resolvida_em = now()
      where job_id = v_job.id and destino_id = r.id and resolvida_em is null;
    elsif r.da_equipe then
      update public.orcamento_item_destinos set valor_cliente_manual = r.novo where id = r.id;
    else
      update public.orcamento_item_destinos set fornecedor_valor = r.novo where id = r.id;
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

  -- T-196 (D8): idioma de preço fechado sem o valor novo (marcado na janela, ou tela antiga que não perguntou): o valor de
  -- hoje fica provisório e a pendência aparece. A que já estava aberta continua.
  insert into public.job_valores_pendentes (job_id, mudanca_id, destino_id, valor_mantido, moeda, da_equipe)
  select v_job.id, v_mud.id, f.key::uuid, (f.value ->> 'valor')::numeric, 'BRL', (f.value -> 'da_equipe') = 'true'::jsonb
  from jsonb_each(v_fechados) f
  where coalesce(jsonb_typeof(v_cot -> f.key), 'null') <> 'number'
  on conflict (job_id, destino_id) where resolvida_em is null do nothing;

  -- M8: valor igual ao do job = nada para o cliente aprovar: a mudança já nasce aprovada (sem etapas novas).
  if p_valor_para = v_valor_de then
    perform public.job_aplicar_mudanca(v_mud.id);
    select * into v_mud from public.job_mudancas where id = v_mud.id;
    -- T-195: sem "Cliente aprovou" depois, o valor novo do fornecedor avisa o financeiro aqui (v_job tem a cópia de antes).
    perform public.avisar_custos_cotados(v_job.id, v_job.orcamento_aprovado,
      (select j.orcamento_aprovado from public.jobs j where j.id = v_job.id));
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

comment on function public.retirar_do_job(uuid, jsonb, jsonb, numeric, text, timestamptz, timestamptz, jsonb) is
  'T-162 B4, T-176 e T-196: tira do pedido aprovado o arquivo, o idioma ou o serviço. As etapas que só existiam por ele '
  'ficam removidas (nunca apagadas), a linha do pedido sai (exceção H da regra 7), o histórico vai para job_retiradas e o '
  'valor do job só muda no "Cliente aprovou" (M8; valor igual fecha na hora). Coordenação e comercial (42501); começado só a '
  'coordenação, com motivo; bloqueado recusa; nota, recebimento ou baixa sem nota com valor diferente recusa (M13). Aceita '
  'as palavras que ficam em quem usa o arquivo. p_cotacoes (T-196 C): o valor novo de cada idioma de preço fechado, maior '
  'que zero, ou pendente; o que não veio informado vira pendência em job_valores_pendentes.';

revoke all on function public.retirar_do_job(uuid, jsonb, jsonb, numeric, text, timestamptz, timestamptz, jsonb)
  from public, anon, authenticated, service_role;
grant execute on function public.retirar_do_job(uuid, jsonb, jsonb, numeric, text, timestamptz, timestamptz, jsonb)
  to authenticated;

-- 4. confirmar_valor_do_fornecedor ("O valor continua o mesmo") ----------------------------------------------------------
-- Vale também com o job liberado: o fornecedor ainda será pago, e a pendência precisa poder fechar.

create function public.confirmar_valor_do_fornecedor(p_pendencia_id uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp set lock_timeout = '5s' as $$
declare
  v_pend public.job_valores_pendentes;
  v_job  public.jobs;
begin
  if public.pessoa_atual_id() is null or not public.tem_perfil('{coordenacao,comercial}') then
    raise exception 'Só a coordenação e o comercial confirmam o valor do fornecedor.' using errcode = '42501';
  end if;
  begin
    select * into v_pend from public.job_valores_pendentes where id = p_pendencia_id for update;
  exception when lock_not_available then
    raise exception 'O pedido está sendo gravado por outra pessoa. Tente de novo.' using errcode = '55P03';
  end;
  if v_pend.id is null then
    raise exception 'Pendência não encontrada.';
  end if;
  if v_pend.resolvida_em is not null then
    raise exception 'O valor do fornecedor já foi confirmado ou atualizado.';
  end if;
  select * into v_job from public.jobs where id = v_pend.job_id;
  if v_job.aprovacao_desfeita_em is not null then
    raise exception 'Este job não está mais ativo.';
  end if;
  if v_job.cancelado_em is not null then
    raise exception 'Este job foi cancelado.';
  end if;
  perform set_config('app.contexto', format('valor do fornecedor confirmado: job %s', v_job.numero), true);
  update public.job_valores_pendentes
  set resolucao = 'confirmado', resolvida_por = public.pessoa_atual_id(), resolvida_em = now()
  where id = v_pend.id;
  return jsonb_build_object('pendencia_id', v_pend.id, 'job_id', v_pend.job_id, 'resolucao', 'confirmado');
end $$;

comment on function public.confirmar_valor_do_fornecedor(uuid) is
  'T-196 (D8): "O valor continua o mesmo": fecha a pendência do valor do fornecedor sem mudar valor nenhum. Coordenação e '
  'comercial (42501); já resolvida, job cancelado ou com a aprovação desfeita recusam.';

revoke all on function public.confirmar_valor_do_fornecedor(uuid) from public, anon, authenticated, service_role;
grant execute on function public.confirmar_valor_do_fornecedor(uuid) to authenticated;
