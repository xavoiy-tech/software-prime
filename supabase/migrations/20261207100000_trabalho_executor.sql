-- T-78 (N-46) — Trabalho de cada parte no banco: iniciar, pausar, retomar, passar na frente, tirar prioridade e
-- concluir (com palavras, propagação, FIN do revisor e aviso à coordenação). Regras: AGENTS.md (regras 2, 5 e 7),
-- docs/05 "Processo", "Avanço das etapas", "Palavras obrigatórias" e "Aba Executores", docs/03, docs/14 §3.2, §3.3,
-- §6 e §7, gestao/tarefas/T-78.md (R1 a R17, D1 a D11, Plano §3 e §5). A leitura (minhas_tarefas, meu_historico)
-- fica na migração seguinte (20261207100100_minhas_tarefas.sql).
--
-- Nenhuma tabela nova e nenhuma política nova (D1): tudo o que muda é fato em job_etapa_partes, parte_arquivos,
-- parte_arquivo_palavras (auditadas com valores, T-60), trabalho_eventos (só inserção) e avisos (função avisar).
--
-- Quem pode (Plano §5; provisório até a rodada N-03; matriz em PERFIS_DO_TRABALHO, src/domain/trabalho.ts):
--   iniciar_parte, retomar_parte, concluir_parte   coordenação (qualquer parte com executor) e o executor da parte
--   pausar_parte, priorizar_parte, tirar_prioridade só a coordenação
--   comercial, financeiro, login desativado e visitante: 42501
-- Ordem das conferências (D11): sem pessoa atual ou perfil fora → 42501; parte inexistente → P0001 "Parte não
-- encontrada."; executor em parte de outra pessoa → 42501; depois o estado.
--
-- Edição simultânea (T-60 C1 a C3; D7): cada transição trava o job (job_travar) e depois a linha da parte. Ação
-- repetida (já iniciada, já pausada, já retomada, já priorizada, sem prioridade, já concluída) devolve a parte sem
-- gravar nada, sem evento e sem aviso; só depois confere a versão da parte (p_atualizado_em diferente = PT409).
--
-- O banco confere só fatos simples (D-06 da T-32): não confere se a parte "aguarda" a etapa anterior.
--
-- Regras espelhadas em src/domain/trabalho.ts e src/domain/andamento.ts/partes.ts (D6; mudar uma exige mudar a
-- outra): fin_do_revisor = finalizacaoSeguinte, executor_principal_da_etapa = executorPrincipal,
-- arquivos_para_contar = arquivosParaContar, etapa_dividida = etapaDividida, rotulo_da_parte = rotuloDaParte e as
-- conferências de cada transição = acoesDaParte e conferirPalavrasDaConclusao.

-- 1. Stand by provisório (D3) --------------------------------------------------------------------------------------
-- Provisórias até a T-73 (N-41), que as redefine com a mesma assinatura quando criar standby_periodos.

create function public.job_em_standby(p_job_id uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select false
$$;

comment on function public.job_em_standby(uuid) is
  'T-78 (interna; provisória até a T-73): o job está em stand by? Hoje sempre falso.';

create function public.job_motivo_standby(p_job_id uuid) returns text
language sql stable security definer set search_path = public, pg_temp as $$
  select null::text
$$;

comment on function public.job_motivo_standby(uuid) is
  'T-78 (interna; provisória até a T-73): motivo do stand by aberto do job. Hoje sempre nulo.';

-- 2. Funções internas (sem execute para papel nenhum) ----------------------------------------------------------------

-- Acha a parte, confere o dono (D11), trava o job (C1) e depois a linha da parte, e recusa job com a aprovação
-- desfeita, cancelado ou liberado e etapa removida ou desfeita. Não confere versão nem stand by (cada transição
-- decide). Devolve a linha travada.
create function public.parte_para_trabalho(p_parte_id uuid) returns public.job_etapa_partes
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_job_id uuid;
  v_exec   uuid;
  v_coord  boolean := public.eh_coordenacao();
  v_eu     uuid := public.pessoa_atual_id();
  v_job    public.jobs;
  v_etapa  public.job_etapas;
  v_parte  public.job_etapa_partes;
begin
  select e.job_id, p.executor_id into v_job_id, v_exec
  from public.job_etapa_partes p join public.job_etapas e on e.id = p.etapa_id
  where p.id = p_parte_id;
  if v_job_id is null then
    raise exception 'Parte não encontrada.';
  end if;
  if not v_coord and v_exec is distinct from v_eu then
    raise exception 'Esta parte é de outra pessoa.' using errcode = '42501';
  end if;

  v_job := public.job_travar(v_job_id);
  select * into v_parte from public.job_etapa_partes where id = p_parte_id for update;
  if not v_coord and v_parte.executor_id is distinct from v_eu then
    raise exception 'Esta parte é de outra pessoa.' using errcode = '42501';
  end if;
  select * into v_etapa from public.job_etapas where id = v_parte.etapa_id;

  if v_job.aprovacao_desfeita_em is not null then
    raise exception 'Este job não está mais ativo.';
  end if;
  if v_job.cancelado_em is not null then
    raise exception 'Este job foi cancelado.';
  end if;
  if v_job.liberado_em is not null then
    raise exception 'Este job já foi liberado ao cliente.';
  end if;
  if v_etapa.removida_em is not null or v_etapa.desfeita_em is not null then
    raise exception 'Esta etapa foi removida do job.';
  end if;
  return v_parte;
end $$;

comment on function public.parte_para_trabalho(uuid) is
  'T-78 (interna): acha a parte, confere o dono (executor só a sua), trava o job e a parte e recusa job desfeito, '
  'cancelado ou liberado e etapa removida ou desfeita. Devolve a linha travada.';

-- Versão da parte (C3): esperada diferente da gravada = PT409.
create function public.parte_conferir_versao(p_parte public.job_etapa_partes, p_esperado timestamptz)
returns void
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if p_esperado is not null and p_esperado is distinct from p_parte.atualizado_em then
    raise exception 'Esta parte foi alterada por outra pessoa. Atualize a lista e tente de novo.'
      using errcode = 'PT409';
  end if;
end $$;

comment on function public.parte_conferir_versao(public.job_etapa_partes, timestamptz) is
  'T-78 (interna): versão esperada da parte diferente da gravada = PT409.';

-- Etapa dividida = qualquer coisa diferente de "1 parte, sem arquivos, sem parcial" (etapaDividida, trabalho.ts).
create function public.etapa_dividida(p_etapa_id uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select (select count(*) from public.job_etapa_partes p where p.etapa_id = p_etapa_id) <> 1
      or exists (
           select 1 from public.job_etapa_partes p
           where p.etapa_id = p_etapa_id
             and (p.parcial_id is not null
                  or exists (select 1 from public.parte_arquivos pa where pa.parte_id = p.id and pa.arquivo_id is not null))
         )
$$;

comment on function public.etapa_dividida(uuid) is
  'T-78 (interna): a etapa tem mais de uma parte, ou a parte tem arquivos ou parcial? Espelho de etapaDividida.';

-- Posição dos arquivos da parte na lista do item, escrita como "01", "01-03" ou "01-03, 05" (rotuloDaParte e
-- escreverRotuloDeArquivos, partes.ts). Parcial: "PC1". Sem arquivos: ''.
create function public.rotulo_da_parte(p_parte_id uuid) returns text
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_parte public.job_etapa_partes;
  v_item  uuid;
  v_pc    smallint;
  v_txt   text;
begin
  select * into v_parte from public.job_etapa_partes where id = p_parte_id;
  if v_parte.parcial_id is not null then
    select numero into v_pc from public.job_parciais where id = v_parte.parcial_id;
    return 'PC' || v_pc;
  end if;
  select item_id into v_item from public.job_etapas where id = v_parte.etapa_id;
  with posicoes as (
    select x.n
    from (
      select a.id, row_number() over (order by a.ordem, a.id) as n
      from public.orcamento_item_arquivos a where a.item_id = v_item
    ) x
    where exists (select 1 from public.parte_arquivos pa where pa.parte_id = p_parte_id and pa.arquivo_id = x.id)
  ), grupos as (
    select n, n - row_number() over (order by n) as g from posicoes
  ), trechos as (
    select min(n) as de, max(n) as ate from grupos group by g
  )
  select string_agg(
           case when de = ate then case when de < 10 then '0' || de else de::text end
                else (case when de < 10 then '0' || de else de::text end) || '-'
                     || (case when ate < 10 then '0' || ate else ate::text end)
           end, ', ' order by de)
    into v_txt
  from trechos;
  return coalesce(v_txt, '');
end $$;

comment on function public.rotulo_da_parte(uuid) is
  'T-78 (interna): "PC1" na parcial; senão as posições dos arquivos da parte no item ("01-03, 05"); vazio sem '
  'arquivos. Espelho de rotuloDaParte (partes.ts).';

-- Rótulo da parte nos dados dos avisos (doConcluir l. 559): só em etapa dividida; "PC1", "doc. 01-03" ou
-- "parte 2". Nulo na etapa sem divisão.
create function public.parte_no_aviso(p_parte_id uuid) returns text
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_parte  public.job_etapa_partes;
  v_rotulo text;
begin
  select * into v_parte from public.job_etapa_partes where id = p_parte_id;
  if not public.etapa_dividida(v_parte.etapa_id) then
    return null;
  end if;
  v_rotulo := public.rotulo_da_parte(p_parte_id);
  if v_parte.parcial_id is not null then
    return v_rotulo;
  end if;
  if v_rotulo <> '' then
    return 'doc. ' || v_rotulo;
  end if;
  return 'parte ' || v_parte.numero;
end $$;

comment on function public.parte_no_aviso(uuid) is
  'T-78 (interna): rótulo da parte em dados.parte dos avisos ("PC1", "doc. 01-03", "parte 2"); nulo sem divisão.';

-- Texto da parte nas frases de "prio" e "pausa" (uSet l. 1786): "TRD", "TRD · Doc. 02" ou "TRD · PC1".
create function public.texto_da_parte(p_parte_id uuid) returns text
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_parte  public.job_etapa_partes;
  v_cod    text;
  v_rotulo text := public.rotulo_da_parte(p_parte_id);
begin
  select * into v_parte from public.job_etapa_partes where id = p_parte_id;
  select etapa_cod into v_cod from public.job_etapas where id = v_parte.etapa_id;
  if v_parte.parcial_id is not null then
    return v_cod || ' · ' || v_rotulo;
  end if;
  if v_rotulo <> '' then
    return v_cod || ' · Doc. ' || v_rotulo;
  end if;
  return v_cod;
end $$;

comment on function public.texto_da_parte(uuid) is
  'T-78 (interna): "TRD", "TRD · Doc. 02" ou "TRD · PC1", para os textos dos avisos prio e pausa.';

-- A FIN que o revisor finaliza (finalizacaoSeguinte, andamento.ts): a primeira FIN depois da etapa, do mesmo item e
-- destino, ignorando etapas removidas, desfeitas e de outro grupo; nenhuma se antes aparecer REV ou TRD do grupo.
create function public.fin_do_revisor(p_etapa_id uuid) returns uuid
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_etapa public.job_etapas;
  r       record;
begin
  select * into v_etapa from public.job_etapas where id = p_etapa_id;
  for r in
    select e.id, e.etapa_cod
    from public.job_etapas e
    where e.job_id = v_etapa.job_id and e.ordem > v_etapa.ordem
      and e.removida_em is null and e.desfeita_em is null
      and e.item_id is not distinct from v_etapa.item_id
      and e.destino_id is not distinct from v_etapa.destino_id
    order by e.ordem
  loop
    if r.etapa_cod = 'FIN' then
      return r.id;
    end if;
    if r.etapa_cod in ('REV', 'TRD') then
      return null;
    end if;
  end loop;
  return null;
end $$;

comment on function public.fin_do_revisor(uuid) is
  'T-78 (interna): a FIN seguinte do mesmo item e destino (nula se antes vier REV ou TRD). Espelho de '
  'finalizacaoSeguinte (andamento.ts).';

-- Executor principal (executorPrincipal, partes.ts): o que aparece em mais partes; empate, o da menor parte.
create function public.executor_principal_da_etapa(p_etapa_id uuid) returns uuid
language sql stable security definer set search_path = public, pg_temp as $$
  select p.executor_id
  from public.job_etapa_partes p
  where p.etapa_id = p_etapa_id and p.executor_id is not null
  group by p.executor_id
  order by count(*) desc, min(p.numero)
  limit 1
$$;

comment on function public.executor_principal_da_etapa(uuid) is
  'T-78 (interna): executor que aparece em mais partes da etapa (empate: o da menor parte). Espelho de '
  'executorPrincipal (partes.ts).';

-- Arquivos que pedem palavras ao concluir (arquivosParaContar, trabalho.ts; R7), na ordem do item: parcial →
-- nenhum; parte com arquivos → os dela; parte única sem divisão → todos os do item; parte sem arquivos de etapa
-- dividida ou item sem arquivos → nenhum (um total só).
create function public.arquivos_para_contar(p_parte_id uuid) returns uuid[]
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_parte public.job_etapa_partes;
  v_item  uuid;
  v_arqs  uuid[];
begin
  select * into v_parte from public.job_etapa_partes where id = p_parte_id;
  if v_parte.parcial_id is not null then
    return '{}';
  end if;
  select array_agg(a.id order by a.ordem, a.id) into v_arqs
  from public.parte_arquivos pa join public.orcamento_item_arquivos a on a.id = pa.arquivo_id
  where pa.parte_id = p_parte_id;
  if v_arqs is not null then
    return v_arqs;
  end if;
  if public.etapa_dividida(v_parte.etapa_id) then
    return '{}';
  end if;
  select item_id into v_item from public.job_etapas where id = v_parte.etapa_id;
  select array_agg(a.id order by a.ordem, a.id) into v_arqs
  from public.orcamento_item_arquivos a where a.item_id = v_item;
  return coalesce(v_arqs, '{}');
end $$;

comment on function public.arquivos_para_contar(uuid) is
  'T-78 (interna): arquivos que pedem um valor de palavras ao concluir a parte, na ordem do item. Espelho de '
  'arquivosParaContar (trabalho.ts).';

create function public.registrar_evento(p_parte_id uuid, p_tipo public.evento_trabalho) returns void
language sql security definer set search_path = public, pg_temp as $$
  insert into public.trabalho_eventos (parte_id, tipo) values (p_parte_id, p_tipo)
$$;

comment on function public.registrar_evento(uuid, public.evento_trabalho) is
  'T-78 (interna): grava um evento de trabalho (hora e quem pelos padrões da tabela).';

revoke all on function public.job_em_standby(uuid) from public, anon, authenticated, service_role;
revoke all on function public.job_motivo_standby(uuid) from public, anon, authenticated, service_role;
revoke all on function public.parte_para_trabalho(uuid) from public, anon, authenticated, service_role;
revoke all on function public.parte_conferir_versao(public.job_etapa_partes, timestamptz)
  from public, anon, authenticated, service_role;
revoke all on function public.etapa_dividida(uuid) from public, anon, authenticated, service_role;
revoke all on function public.rotulo_da_parte(uuid) from public, anon, authenticated, service_role;
revoke all on function public.parte_no_aviso(uuid) from public, anon, authenticated, service_role;
revoke all on function public.texto_da_parte(uuid) from public, anon, authenticated, service_role;
revoke all on function public.fin_do_revisor(uuid) from public, anon, authenticated, service_role;
revoke all on function public.executor_principal_da_etapa(uuid) from public, anon, authenticated, service_role;
revoke all on function public.arquivos_para_contar(uuid) from public, anon, authenticated, service_role;
revoke all on function public.registrar_evento(uuid, public.evento_trabalho)
  from public, anon, authenticated, service_role;

-- 3. Iniciar (R1, R2, D4) --------------------------------------------------------------------------------------------
-- Sem p_arquivo_id: inicia a parte. Com p_arquivo_id: a etapa ainda não dividida é dividida "um por arquivo" com a
-- lista p_divisao = [{arquivo_id, palavras}] calculada na tela (divisaoParaIniciar) e conferida aqui; a parte
-- original fica com o 1º arquivo (na ordem do item) e mantém o id; as outras herdam executor, prazo, hora e
-- prioridade da original (não da tela); só a parte do arquivo escolhido é iniciada. Devolve a parte iniciada.

create function public.iniciar_parte(
  p_parte_id uuid,
  p_atualizado_em timestamptz default null,
  p_arquivo_id uuid default null,
  p_divisao jsonb default null
) returns public.job_etapa_partes
language plpgsql security definer set search_path = public, pg_temp set lock_timeout = '5s' as $$
declare
  v_eu      uuid := public.pessoa_atual_id();
  v_parte   public.job_etapa_partes;
  v_etapa   public.job_etapas;
  v_job     public.jobs;
  v_qtd     integer;
  v_id      uuid;
  v_alvo    uuid;
  r         record;
begin
  if v_eu is null or not public.tem_perfil('{coordenacao,executor}') then
    raise exception 'Você não tem permissão para iniciar esta parte.' using errcode = '42501';
  end if;
  if p_arquivo_id is null and p_divisao is not null then
    raise exception 'Dados inválidos (divisão).';
  end if;

  v_parte := public.parte_para_trabalho(p_parte_id);
  select * into v_etapa from public.job_etapas where id = v_parte.etapa_id;
  select * into v_job from public.jobs where id = v_etapa.job_id;

  if v_parte.concluida_em is not null then
    raise exception 'Esta parte já foi concluída.';
  end if;

  -- Ação repetida (D7): já iniciada e não pausada. Com divisão, a parte do arquivo escolhido já iniciada (o
  -- segundo clique chega com o id da parte original, que agora é a do 1º arquivo).
  if p_arquivo_id is null then
    if v_parte.iniciada_em is not null and not v_parte.pausada then
      return v_parte;
    end if;
  elsif public.etapa_dividida(v_etapa.id) or v_parte.iniciada_em is not null then
    select p.* into v_parte
    from public.job_etapa_partes p
    where p.etapa_id = v_etapa.id and p.concluida_em is null and p.iniciada_em is not null and not p.pausada
      and exists (select 1 from public.parte_arquivos pa where pa.parte_id = p.id and pa.arquivo_id = p_arquivo_id)
      and not exists (
        select 1 from public.parte_arquivos pa where pa.parte_id = p.id and pa.arquivo_id is distinct from p_arquivo_id
      );
    if found then
      return v_parte;
    end if;
    raise exception 'Esta etapa já foi dividida ou iniciada: atualize a lista.';
  end if;

  perform public.parte_conferir_versao(v_parte, p_atualizado_em);

  if v_parte.executor_id is null then
    raise exception 'Esta parte está sem executor.';
  end if;
  if v_parte.pausada then
    raise exception 'Esta parte está pausada: use Retomar.';
  end if;
  if public.job_em_standby(v_job.id) then
    raise exception 'Job em stand by: não dá para iniciar.';
  end if;

  perform set_config('app.contexto', format('trabalho: iniciar %s (job %s)', v_etapa.etapa_cod, v_job.numero), true);
  v_alvo := v_parte.id;

  if p_arquivo_id is not null then
    -- Formato: lista não vazia de {arquivo_id, palavras (inteiro >= 0 ou nulo)}, sem outras chaves.
    if p_divisao is null or jsonb_typeof(p_divisao) <> 'array' or jsonb_array_length(p_divisao) = 0
       or exists (
         select 1 from jsonb_array_elements(p_divisao) x
         where jsonb_typeof(x) <> 'object'
            or exists (select 1 from jsonb_object_keys(x) k where k not in ('arquivo_id', 'palavras'))
       ) then
      raise exception 'Dados inválidos (divisão).';
    end if;
    begin
      perform count(x.*) from jsonb_to_recordset(p_divisao) as x(arquivo_id uuid, palavras integer);
    exception when invalid_text_representation or numeric_value_out_of_range then
      raise exception 'Dados inválidos (divisão).';
    end;
    if exists (
      select 1 from jsonb_to_recordset(p_divisao) as x(arquivo_id uuid, palavras integer)
      where x.arquivo_id is null or x.palavras < 0
    ) then
      raise exception 'Dados inválidos (divisão).';
    end if;
    if (select count(*) <> count(distinct x.arquivo_id) from jsonb_to_recordset(p_divisao) as x(arquivo_id uuid)) then
      raise exception 'Arquivo repetido na divisão.';
    end if;
    if exists (
      select 1 from jsonb_to_recordset(p_divisao) as x(arquivo_id uuid)
      where not exists (
        select 1 from public.orcamento_item_arquivos a where a.id = x.arquivo_id and a.item_id = v_etapa.item_id
      )
    ) then
      raise exception 'Arquivo de outro serviço na divisão.';
    end if;
    if not exists (
      select 1 from jsonb_to_recordset(p_divisao) as x(arquivo_id uuid) where x.arquivo_id = p_arquivo_id
    ) then
      raise exception 'O arquivo escolhido não está na divisão.';
    end if;

    -- Etapa ainda inteira (uma parte, sem arquivos, sem parcial, sem andamento).
    select count(*) into v_qtd from public.job_etapa_partes where etapa_id = v_etapa.id;
    if v_qtd <> 1 or v_parte.parcial_id is not null or v_parte.iniciada_em is not null
       or exists (select 1 from public.parte_arquivos pa where pa.parte_id = v_parte.id) then
      raise exception 'Esta etapa já foi dividida ou iniciada: atualize a lista.';
    end if;

    for r in
      select x.arquivo_id, x.palavras, row_number() over (order by a.ordem, a.id) as n
      from jsonb_to_recordset(p_divisao) as x(arquivo_id uuid, palavras integer)
      join public.orcamento_item_arquivos a on a.id = x.arquivo_id
      order by a.ordem, a.id
    loop
      if r.n = 1 then
        update public.job_etapa_partes set palavras = r.palavras where id = v_parte.id;
        v_id := v_parte.id;
      else
        insert into public.job_etapa_partes (etapa_id, numero, executor_id, prazo, prazo_hora, priorizada_em, palavras)
        values (v_etapa.id, r.n, v_parte.executor_id, v_parte.prazo, v_parte.prazo_hora, v_parte.priorizada_em,
                r.palavras)
        returning id into v_id;
      end if;
      insert into public.parte_arquivos (parte_id, arquivo_id) values (v_id, r.arquivo_id);
      if r.arquivo_id = p_arquivo_id then
        v_alvo := v_id;
      end if;
    end loop;
  end if;

  update public.job_etapa_partes set iniciada_em = now(), pausada = false where id = v_alvo
  returning * into v_parte;
  perform public.registrar_evento(v_alvo, 'iniciar');
  return v_parte;
end $$;

comment on function public.iniciar_parte(uuid, timestamptz, uuid, jsonb) is
  'T-78 R1/R2: grava o início da parte (evento iniciar). Com p_arquivo_id, divide a etapa inteira "um por arquivo" '
  '(p_divisao da tela, conferida) e inicia só aquele documento. Coordenação (parte com executor) e o executor da '
  'parte; recusa parte concluída, pausada, sem executor, job em stand by, desfeito, cancelado ou liberado.';

-- 4. Pausar (R3, R11) --------------------------------------------------------------------------------------------------

create function public.pausar_parte(p_parte_id uuid, p_atualizado_em timestamptz default null)
returns public.job_etapa_partes
language plpgsql security definer set search_path = public, pg_temp set lock_timeout = '5s' as $$
declare
  v_eu    uuid := public.pessoa_atual_id();
  v_parte public.job_etapa_partes;
  v_etapa public.job_etapas;
  v_job   public.jobs;
begin
  if v_eu is null or not public.eh_coordenacao() then
    raise exception 'Só a coordenação pausa uma parte.' using errcode = '42501';
  end if;
  v_parte := public.parte_para_trabalho(p_parte_id);
  select * into v_etapa from public.job_etapas where id = v_parte.etapa_id;
  select * into v_job from public.jobs where id = v_etapa.job_id;

  if v_parte.concluida_em is not null then
    raise exception 'Esta parte já foi concluída.';
  end if;
  if v_parte.pausada then
    return v_parte;
  end if;
  perform public.parte_conferir_versao(v_parte, p_atualizado_em);
  if v_parte.iniciada_em is null then
    raise exception 'Só dá para pausar uma parte já iniciada.';
  end if;

  perform set_config('app.contexto', format('trabalho: pausar %s (job %s)', v_etapa.etapa_cod, v_job.numero), true);
  update public.job_etapa_partes set pausada = true where id = v_parte.id returning * into v_parte;
  perform public.registrar_evento(v_parte.id, 'pausar');
  perform public.avisar(
    'pausa',
    p_parte_id := v_parte.id,
    p_pessoas := array[v_parte.executor_id],
    p_sem_pessoa := v_eu,
    p_texto := public.texto_da_parte(v_parte.id) || ' foi pausado pela coordenação',
    p_dados := jsonb_strip_nulls(jsonb_build_object('etapa', v_etapa.etapa_cod, 'parte', public.parte_no_aviso(v_parte.id)))
  );
  return v_parte;
end $$;

comment on function public.pausar_parte(uuid, timestamptz) is
  'T-78 R3: pausa a parte iniciada (evento pausar) e avisa o executor interno. Só a coordenação; vale também com o '
  'job em stand by.';

-- 5. Retomar (R4) -------------------------------------------------------------------------------------------------------

create function public.retomar_parte(p_parte_id uuid, p_atualizado_em timestamptz default null)
returns public.job_etapa_partes
language plpgsql security definer set search_path = public, pg_temp set lock_timeout = '5s' as $$
declare
  v_eu    uuid := public.pessoa_atual_id();
  v_parte public.job_etapa_partes;
  v_etapa public.job_etapas;
  v_job   public.jobs;
begin
  if v_eu is null or not public.tem_perfil('{coordenacao,executor}') then
    raise exception 'Você não tem permissão para retomar esta parte.' using errcode = '42501';
  end if;
  v_parte := public.parte_para_trabalho(p_parte_id);
  select * into v_etapa from public.job_etapas where id = v_parte.etapa_id;
  select * into v_job from public.jobs where id = v_etapa.job_id;

  if v_parte.concluida_em is not null then
    raise exception 'Esta parte já foi concluída.';
  end if;
  if v_parte.iniciada_em is not null and not v_parte.pausada then
    return v_parte;
  end if;
  perform public.parte_conferir_versao(v_parte, p_atualizado_em);
  if not v_parte.pausada then
    raise exception 'Esta parte não está pausada.';
  end if;
  if v_parte.executor_id is null then
    raise exception 'Esta parte está sem executor.';
  end if;
  if public.job_em_standby(v_job.id) then
    raise exception 'Job em stand by: não dá para retomar.';
  end if;

  perform set_config('app.contexto', format('trabalho: retomar %s (job %s)', v_etapa.etapa_cod, v_job.numero), true);
  update public.job_etapa_partes set pausada = false where id = v_parte.id returning * into v_parte;
  perform public.registrar_evento(v_parte.id, 'retomar');
  return v_parte;
end $$;

comment on function public.retomar_parte(uuid, timestamptz) is
  'T-78 R4: retoma a parte pausada (evento retomar, sem aviso). Coordenação e o executor da parte; recusa job em '
  'stand by.';

-- 6. Passar na frente / Tirar prioridade (R5, R11) ---------------------------------------------------------------------
-- Sem evento de trabalho (o enum não tem prioridade): a auditoria de job_etapa_partes guarda quem e quando.

create function public.priorizar_parte(p_parte_id uuid, p_atualizado_em timestamptz default null)
returns public.job_etapa_partes
language plpgsql security definer set search_path = public, pg_temp set lock_timeout = '5s' as $$
declare
  v_eu    uuid := public.pessoa_atual_id();
  v_parte public.job_etapa_partes;
  v_etapa public.job_etapas;
  v_job   public.jobs;
  v_texto text;
begin
  if v_eu is null or not public.eh_coordenacao() then
    raise exception 'Só a coordenação passa uma parte na frente.' using errcode = '42501';
  end if;
  v_parte := public.parte_para_trabalho(p_parte_id);
  select * into v_etapa from public.job_etapas where id = v_parte.etapa_id;
  select * into v_job from public.jobs where id = v_etapa.job_id;

  if v_parte.concluida_em is not null then
    raise exception 'Esta parte já foi concluída.';
  end if;
  if v_parte.priorizada_em is not null then
    return v_parte;
  end if;
  perform public.parte_conferir_versao(v_parte, p_atualizado_em);
  if v_parte.executor_id is null then
    raise exception 'Esta parte está sem executor.';
  end if;

  perform set_config('app.contexto', format('trabalho: passar na frente %s (job %s)', v_etapa.etapa_cod, v_job.numero), true);
  update public.job_etapa_partes set priorizada_em = now() where id = v_parte.id returning * into v_parte;
  v_texto := 'PRIORIDADE: ' || public.texto_da_parte(v_parte.id) || ' — passe na frente do que estiver fazendo';
  perform public.avisar(
    'prio',
    p_parte_id := v_parte.id,
    p_pessoas := array[v_parte.executor_id],
    p_sem_pessoa := v_eu,
    p_texto := v_texto,
    p_dados := jsonb_strip_nulls(jsonb_build_object('etapa', v_etapa.etapa_cod, 'parte', public.parte_no_aviso(v_parte.id)))
  );
  return v_parte;
end $$;

comment on function public.priorizar_parte(uuid, timestamptz) is
  'T-78 R5: "Passar na frente" (priorizada_em = agora) e aviso prio ao executor interno. Só a coordenação; parte não '
  'concluída e com executor, iniciada ou não, pausada ou não, também com o job em stand by.';

create function public.tirar_prioridade(p_parte_id uuid, p_atualizado_em timestamptz default null)
returns public.job_etapa_partes
language plpgsql security definer set search_path = public, pg_temp set lock_timeout = '5s' as $$
declare
  v_eu    uuid := public.pessoa_atual_id();
  v_parte public.job_etapa_partes;
  v_etapa public.job_etapas;
  v_job   public.jobs;
begin
  if v_eu is null or not public.eh_coordenacao() then
    raise exception 'Só a coordenação tira a prioridade de uma parte.' using errcode = '42501';
  end if;
  v_parte := public.parte_para_trabalho(p_parte_id);
  select * into v_etapa from public.job_etapas where id = v_parte.etapa_id;
  select * into v_job from public.jobs where id = v_etapa.job_id;

  if v_parte.concluida_em is not null then
    raise exception 'Esta parte já foi concluída.';
  end if;
  if v_parte.priorizada_em is null then
    return v_parte;
  end if;
  perform public.parte_conferir_versao(v_parte, p_atualizado_em);

  perform set_config('app.contexto', format('trabalho: tirar prioridade %s (job %s)', v_etapa.etapa_cod, v_job.numero), true);
  update public.job_etapa_partes set priorizada_em = null where id = v_parte.id returning * into v_parte;
  return v_parte;
end $$;

comment on function public.tirar_prioridade(uuid, timestamptz) is
  'T-78 R5: tira a prioridade da parte (sem aviso). Só a coordenação.';

-- 7. Concluir (R6 a R10; Plano §3.3) ------------------------------------------------------------------------------------
-- p_palavras: total; p_palavras_arquivos: [{arquivo_id, palavras}] (um por arquivo de arquivos_para_contar);
-- p_proximas: ids das etapas atuais depois da conclusão (proximasDepoisDeConcluir, trabalho.ts), usados só no aviso
-- (ids que não são etapas abertas do mesmo job são ignorados, D5). Devolve a parte concluída.

create function public.concluir_parte(
  p_parte_id uuid,
  p_palavras integer default null,
  p_palavras_arquivos jsonb default null,
  p_proximas uuid[] default null,
  p_atualizado_em timestamptz default null
) returns public.job_etapa_partes
language plpgsql security definer set search_path = public, pg_temp set lock_timeout = '5s' as $$
declare
  v_eu        uuid := public.pessoa_atual_id();
  v_coord     boolean := public.eh_coordenacao();
  v_parte     public.job_etapa_partes;
  v_etapa     public.job_etapas;
  v_job       public.jobs;
  v_exige     boolean;
  v_arqs      uuid[];
  v_pa        jsonb;
  v_total     integer;
  v_qtd       integer;
  v_dividida  boolean;
  v_etapa_tot integer;
  v_fin       uuid;
  v_principal uuid;
  v_fin_ok    boolean := false;
  v_faltam    integer;
  v_pronto    boolean;
  v_proximas  jsonb := '[]';
  v_prox      text;
  v_aviso_pt  text;
  r           record;
begin
  if v_eu is null or not public.tem_perfil('{coordenacao,executor}') then
    raise exception 'Você não tem permissão para concluir esta parte.' using errcode = '42501';
  end if;
  v_parte := public.parte_para_trabalho(p_parte_id);
  select * into v_etapa from public.job_etapas where id = v_parte.etapa_id;
  select * into v_job from public.jobs where id = v_etapa.job_id;

  if v_parte.concluida_em is not null then
    return v_parte;
  end if;
  perform public.parte_conferir_versao(v_parte, p_atualizado_em);
  if v_parte.executor_id is null then
    raise exception 'Esta parte está sem executor.';
  end if;
  if not v_coord then
    if v_parte.iniciada_em is null then
      raise exception 'Clique em Iniciar antes de concluir.';
    end if;
    if v_parte.pausada then
      raise exception 'Retome a parte antes de concluir.';
    end if;
  end if;
  if public.job_em_standby(v_job.id) then
    raise exception 'Job em stand by: não dá para concluir.';
  end if;

  -- 1. Palavras (R7; espelho de conferirPalavrasDaConclusao). Lista vazia vale como não informada.
  select t.exige_palavras into v_exige from public.tipos_etapa t where t.codigo = v_etapa.etapa_cod;
  v_arqs := public.arquivos_para_contar(v_parte.id);
  v_pa := case when p_palavras_arquivos is null or p_palavras_arquivos = '[]'::jsonb then null else p_palavras_arquivos end;
  if v_pa is not null and jsonb_typeof(v_pa) <> 'array' then
    raise exception 'Dados inválidos (palavras).';
  end if;
  if not coalesce(v_exige, false) then
    if v_pa is not null then
      raise exception 'Esta etapa não recebe palavras por arquivo.';
    end if;
    if p_palavras is not null and p_palavras <= 0 then
      raise exception 'As palavras precisam ser um número inteiro maior que zero.';
    end if;
    v_total := p_palavras;
  elsif coalesce(array_length(v_arqs, 1), 0) = 0 then
    if v_pa is not null then
      raise exception 'Esta parte recebe só o total de palavras.';
    end if;
    if p_palavras is null or p_palavras <= 0 then
      raise exception 'Informe as palavras (maior que zero).';
    end if;
    v_total := p_palavras;
  else
    if v_pa is null or exists (
      select 1 from jsonb_array_elements(v_pa) x
      where jsonb_typeof(x) <> 'object'
         or exists (select 1 from jsonb_object_keys(x) k where k not in ('arquivo_id', 'palavras'))
    ) then
      raise exception 'Informe as palavras de cada arquivo (maior que zero).';
    end if;
    begin
      perform count(x.*) from jsonb_to_recordset(v_pa) as x(arquivo_id uuid, palavras integer);
    exception when invalid_text_representation or numeric_value_out_of_range then
      raise exception 'Informe as palavras de cada arquivo (maior que zero).';
    end;
    if exists (
      select 1 from jsonb_to_recordset(v_pa) as x(palavras integer) where x.palavras is null or x.palavras <= 0
    ) then
      raise exception 'Informe as palavras de cada arquivo (maior que zero).';
    end if;
    select count(*) into v_qtd from jsonb_to_recordset(v_pa) as x(arquivo_id uuid);
    if v_qtd <> cardinality(v_arqs)
       or (select count(distinct x.arquivo_id) from jsonb_to_recordset(v_pa) as x(arquivo_id uuid)) <> v_qtd
       or exists (
         select 1 from jsonb_to_recordset(v_pa) as x(arquivo_id uuid)
         where x.arquivo_id is null or not (x.arquivo_id = any (v_arqs))
       ) then
      raise exception 'As palavras precisam ser de cada arquivo da parte, uma vez cada.';
    end if;
    select sum(x.palavras) into v_total from jsonb_to_recordset(v_pa) as x(palavras integer);
    if p_palavras is not null and p_palavras <> v_total then
      raise exception 'O total de palavras não confere com a soma dos arquivos.';
    end if;
  end if;

  perform set_config('app.contexto', format('trabalho: concluir %s (job %s)', v_etapa.etapa_cod, v_job.numero), true);

  -- 2. A parte (a pausa é desfeita junto: a coordenação conclui direto)
  update public.job_etapa_partes
  set concluida_em = now(), concluida_por = v_eu, pausada = false, palavras_contadas = v_total
  where id = v_parte.id
  returning * into v_parte;
  if v_pa is not null then
    insert into public.parte_arquivo_palavras (parte_id, arquivo_id, palavras)
    select v_parte.id, x.arquivo_id, x.palavras from jsonb_to_recordset(v_pa) as x(arquivo_id uuid, palavras integer)
    on conflict (parte_id, arquivo_id) do update set palavras = excluded.palavras
      where public.parte_arquivo_palavras.palavras is distinct from excluded.palavras;
  end if;
  perform public.registrar_evento(v_parte.id, 'concluir');

  -- 3. Palavras para as etapas seguintes (R8; propagaPal l. 574), só quando a etapa exige palavras
  v_dividida := public.etapa_dividida(v_etapa.id);
  if coalesce(v_exige, false) then
    if not v_dividida then
      v_etapa_tot := v_total;
    elsif not exists (select 1 from public.job_etapa_partes p where p.etapa_id = v_etapa.id and p.concluida_em is null) then
      select coalesce(sum(p.palavras_contadas), 0) into v_etapa_tot from public.job_etapa_partes p where p.etapa_id = v_etapa.id;
    end if;
    if v_etapa_tot > 0 then
      update public.job_etapa_partes p
      set palavras = v_etapa_tot
      from public.job_etapas e
      join public.tipos_etapa t on t.codigo = e.etapa_cod
      where p.etapa_id = e.id
        and e.job_id = v_job.id and e.item_id = v_etapa.item_id and e.ordem > v_etapa.ordem
        and e.removida_em is null and e.desfeita_em is null and t.recebe_palavras
        and p.concluida_em is null and p.palavras is null
        and not public.etapa_dividida(e.id);
    end if;
  end if;

  -- 4. Revisor finaliza (R9): a REV ficou concluída → a FIN seguinte do grupo conclui no mesmo instante
  if v_etapa.etapa_cod = 'REV' and v_etapa.revisor_finaliza
     and not exists (select 1 from public.job_etapa_partes p where p.etapa_id = v_etapa.id and p.concluida_em is null) then
    v_fin := public.fin_do_revisor(v_etapa.id);
    if v_fin is not null then
      v_principal := public.executor_principal_da_etapa(v_etapa.id);
      for r in
        update public.job_etapa_partes
        set executor_id = coalesce(executor_id, v_principal), concluida_em = now(), concluida_por = v_eu, pausada = false
        where etapa_id = v_fin and concluida_em is null
        returning id
      loop
        perform public.registrar_evento(r.id, 'concluir');
        v_fin_ok := true;
      end loop;
    end if;
  end if;

  -- 5. Aviso "concluído" à coordenação (R10), só quando quem conclui não é da coordenação
  if not v_coord then
    select count(*) into v_faltam
    from public.job_etapa_partes p where p.etapa_id = v_etapa.id and p.concluida_em is null;
    v_pronto := not exists (
      select 1 from public.job_etapa_partes p join public.job_etapas e on e.id = p.etapa_id
      where e.job_id = v_job.id and e.removida_em is null and e.desfeita_em is null and p.concluida_em is null
    );
    if v_faltam = 0 and not v_pronto then
      select coalesce(jsonb_agg(jsonb_build_object(
               'etapaId', e.id,
               'etapa', e.etapa_cod,
               'executorIds', coalesce((
                 select jsonb_agg(x.executor_id order by x.primeira)
                 from (
                   select p.executor_id, min(p.numero) as primeira
                   from public.job_etapa_partes p
                   where p.etapa_id = e.id and p.executor_id is not null
                   group by p.executor_id
                 ) x
               ), '[]'::jsonb),
               'semExecutor', exists (
                 select 1 from public.job_etapa_partes p
                 where p.etapa_id = e.id and p.concluida_em is null and p.executor_id is null
               )
             ) order by e.ordem), '[]'::jsonb)
        into v_proximas
      from public.job_etapas e
      where e.id = any (coalesce(p_proximas, '{}')) and e.job_id = v_job.id
        and e.removida_em is null and e.desfeita_em is null
        and exists (select 1 from public.job_etapa_partes p where p.etapa_id = e.id and p.concluida_em is null);
    end if;
    v_prox := case
      when v_faltam > 0 then format('faltam %s parte(s) de %s', v_faltam, v_etapa.etapa_cod)
      when v_pronto then 'pronto para liberar'
      when jsonb_array_length(v_proximas) > 0 then (
        select 'próximo: ' || string_agg(
                 case
                   when (x.v ->> 'semExecutor')::boolean then (x.v ->> 'etapa') || ' — sem executor, alocar'
                   else (x.v ->> 'etapa') || coalesce(' (' || (
                     select string_agg(pe.nome, ', ' order by i.n)
                     from jsonb_array_elements_text(x.v -> 'executorIds') with ordinality as i(id, n)
                     join public.pessoas pe on pe.id = i.id::uuid
                   ) || ')', '')
                 end, ', ' order by x.n)
        from jsonb_array_elements(v_proximas) with ordinality as x(v, n)
      )
    end;
    v_aviso_pt := public.parte_no_aviso(v_parte.id);
    perform public.avisar(
      'concluido',
      p_parte_id := v_parte.id,
      p_perfis := '{coordenacao}',
      p_sem_pessoa := v_eu,
      p_dados := jsonb_strip_nulls(jsonb_build_object(
        'etapa', v_etapa.etapa_cod,
        'parte', v_aviso_pt,
        'palavras', v_total,
        'prox', v_prox,
        'precisaAlocar', exists (
          select 1 from jsonb_array_elements(v_proximas) x where (x ->> 'semExecutor')::boolean
        ),
        'faltamPartes', v_faltam,
        'pronto', v_pronto,
        'finConcluida', v_fin_ok,
        'proximas', v_proximas
      ))
    );
  end if;

  return v_parte;
end $$;

comment on function public.concluir_parte(uuid, integer, jsonb, uuid[], timestamptz) is
  'T-78 R6 a R10: conclui a parte (evento concluir), grava as palavras (por arquivo quando a etapa exige), passa as '
  'palavras às etapas seguintes sem divisão, conclui a FIN quando o revisor finaliza e avisa a coordenação quando '
  'quem conclui não é dela. Coordenação (qualquer parte com executor) e o executor da parte (iniciada, não pausada).';

-- 8. Permissões (Plano §5) -----------------------------------------------------------------------------------------------
-- As seis: só authenticated executa; perfil e dono conferidos dentro (42501). Ninguém grava direto nas tabelas do job.

revoke all on function public.iniciar_parte(uuid, timestamptz, uuid, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.iniciar_parte(uuid, timestamptz, uuid, jsonb) to authenticated;
revoke all on function public.pausar_parte(uuid, timestamptz) from public, anon, authenticated, service_role;
grant execute on function public.pausar_parte(uuid, timestamptz) to authenticated;
revoke all on function public.retomar_parte(uuid, timestamptz) from public, anon, authenticated, service_role;
grant execute on function public.retomar_parte(uuid, timestamptz) to authenticated;
revoke all on function public.priorizar_parte(uuid, timestamptz) from public, anon, authenticated, service_role;
grant execute on function public.priorizar_parte(uuid, timestamptz) to authenticated;
revoke all on function public.tirar_prioridade(uuid, timestamptz) from public, anon, authenticated, service_role;
grant execute on function public.tirar_prioridade(uuid, timestamptz) to authenticated;
revoke all on function public.concluir_parte(uuid, integer, jsonb, uuid[], timestamptz)
  from public, anon, authenticated, service_role;
grant execute on function public.concluir_parte(uuid, integer, jsonb, uuid[], timestamptz) to authenticated;
