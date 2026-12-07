-- T-78 (revisão do PR #58) — Divisão para iniciar um documento: o banco passa a exigir a lista completa.
-- A migração 20261207100000_trabalho_executor.sql (já aplicada na homologação) aceitava qualquer subconjunto dos
-- arquivos do item em p_divisao; uma chamada com só um documento deixava os outros sem parte (e sem tradução), e o
-- job seguia para revisão e liberação sem eles. Agora a lista precisa ser exatamente a que dividirUmPorArquivo
-- (src/domain/partes.ts, via divisaoParaIniciar e palavrasDaPreparacao em src/domain/trabalho.ts) produziria:
--   - os arquivos com palavras por arquivo na preparação anterior do mesmo item (a etapa mais próxima, antes desta,
--     que exige palavras e tem contagem por arquivo em todas as partes); sem ela, todos os arquivos do item;
--   - item com pelo menos 2 arquivos.
-- Mais dois ajustes da revisão: a parte original recebe numero = 1 na divisão (D4), e o clique repetido com divisão
-- só devolve a parte do documento ao executor se ela ainda for dele.
-- Nenhuma tabela, política ou grant novo: iniciar_parte mantém assinatura e grants (create or replace);
-- divisao_esperada é interna, sem execute para papel nenhum.

create function public.divisao_esperada(p_etapa_id uuid) returns uuid[]
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_etapa public.job_etapas;
  v_todos uuid[];
  v_prep  uuid[];
  r       record;
begin
  select * into v_etapa from public.job_etapas where id = p_etapa_id;
  select coalesce(array_agg(a.id order by a.ordem, a.id), '{}') into v_todos
  from public.orcamento_item_arquivos a where a.item_id = v_etapa.item_id;

  -- palavrasDaPreparacao: da etapa anterior mais próxima do mesmo item que exige palavras, a primeira com contagem
  -- por arquivo em todas as partes (as incompletas são puladas).
  for r in
    select y.id
    from public.job_etapas y join public.tipos_etapa t on t.codigo = y.etapa_cod
    where y.job_id = v_etapa.job_id and y.item_id = v_etapa.item_id
      and y.removida_em is null and y.desfeita_em is null and t.exige_palavras
      and (y.ordem, y.id) < (v_etapa.ordem, v_etapa.id)
    order by y.ordem desc, y.id desc
  loop
    if exists (select 1 from public.job_etapa_partes p where p.etapa_id = r.id)
       and not exists (
         select 1 from public.job_etapa_partes p
         where p.etapa_id = r.id
           and not exists (
             select 1 from public.parte_arquivo_palavras w where w.parte_id = p.id and w.arquivo_id is not null
           )
       ) then
      select coalesce(array_agg(a.id order by a.ordem, a.id), '{}') into v_prep
      from public.orcamento_item_arquivos a
      where a.item_id = v_etapa.item_id
        and exists (
          select 1 from public.parte_arquivo_palavras w join public.job_etapa_partes p on p.id = w.parte_id
          where p.etapa_id = r.id and w.arquivo_id = a.id
        );
      -- dividirUmPorArquivo: contagem que não bate com nenhum arquivo do item vale como sem preparação.
      return case when cardinality(v_prep) > 0 then v_prep else v_todos end;
    end if;
  end loop;
  return v_todos;
end $$;

comment on function public.divisao_esperada(uuid) is
  'T-78 (interna): arquivos que a divisão "um por arquivo" da etapa precisa ter, na ordem do item (os contados na '
  'preparação anterior do mesmo item ou, sem ela, todos). Espelho de divisaoParaIniciar/dividirUmPorArquivo.';

revoke all on function public.divisao_esperada(uuid) from public, anon, authenticated, service_role;

create or replace function public.iniciar_parte(
  p_parte_id uuid,
  p_atualizado_em timestamptz default null,
  p_arquivo_id uuid default null,
  p_divisao jsonb default null
) returns public.job_etapa_partes
language plpgsql security definer set search_path = public, pg_temp set lock_timeout = '5s' as $$
declare
  v_eu       uuid := public.pessoa_atual_id();
  v_coord    boolean := public.eh_coordenacao();
  v_parte    public.job_etapa_partes;
  v_etapa    public.job_etapas;
  v_job      public.jobs;
  v_qtd      integer;
  v_id       uuid;
  v_alvo     uuid;
  v_esperada uuid[];
  r          record;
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
  -- segundo clique chega com o id da parte original, que agora é a do 1º arquivo), e do executor que chama.
  if p_arquivo_id is null then
    if v_parte.iniciada_em is not null and not v_parte.pausada then
      return v_parte;
    end if;
  elsif public.etapa_dividida(v_etapa.id) or v_parte.iniciada_em is not null then
    select p.* into v_parte
    from public.job_etapa_partes p
    where p.etapa_id = v_etapa.id and p.concluida_em is null and p.iniciada_em is not null and not p.pausada
      and (v_coord or p.executor_id = v_eu)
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

    -- Lista completa (divisaoParaIniciar): item com 2 ou mais arquivos e exatamente os arquivos esperados.
    if (select count(*) from public.orcamento_item_arquivos a where a.item_id = v_etapa.item_id) < 2 then
      raise exception 'Este serviço não tem arquivos para dividir.';
    end if;
    v_esperada := public.divisao_esperada(v_etapa.id);
    if exists (
         select unnest(v_esperada)
         except select x.arquivo_id from jsonb_to_recordset(p_divisao) as x(arquivo_id uuid)
       ) or exists (
         select x.arquivo_id from jsonb_to_recordset(p_divisao) as x(arquivo_id uuid)
         except select unnest(v_esperada)
       ) then
      raise exception 'A divisão precisa ter todos os documentos do serviço: atualize a lista.';
    end if;

    for r in
      select x.arquivo_id, x.palavras, row_number() over (order by a.ordem, a.id) as n
      from jsonb_to_recordset(p_divisao) as x(arquivo_id uuid, palavras integer)
      join public.orcamento_item_arquivos a on a.id = x.arquivo_id
      order by a.ordem, a.id
    loop
      if r.n = 1 then
        update public.job_etapa_partes set palavras = r.palavras, numero = 1 where id = v_parte.id;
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
  '(p_divisao da tela, conferida: exatamente os documentos esperados, divisao_esperada) e inicia só aquele documento. '
  'Coordenação (parte com executor) e o executor da parte; recusa parte concluída, pausada, sem executor, job em '
  'stand by, desfeito, cancelado ou liberado.';
