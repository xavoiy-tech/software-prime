-- T-72 (N-40) — Concluir e desmarcar etapas pela janela do job. Regras: AGENTS.md (regras 2, 5 e 7), docs/05
-- "Processo", "Avanço das etapas", "Palavras obrigatórias" e "Janela do job", docs/03, docs/12 §5 item 3, docs/14
-- §3.2 e §6, gestao/tarefas/T-72.md (R6 a R13, D1 a D5, Plano §3).
--
-- Nenhuma tabela, coluna, política ou grant de tabela novos, e nada se apaga: só funções.
--   concluir_parte           redefinida (mesma assinatura e grants): a conferência das palavras passa para a interna
--                            conferir_palavras_da_parte, com as mesmas mensagens, e o repasse às etapas seguintes
--                            para a interna passar_palavras_adiante. O comportamento não muda.
--   reabrir_parte            desmarca uma parte concluída (evento reabrir). Só a coordenação.
--   corrigir_palavras_da_parte (interna) corrige a contagem de uma parte concluída.
--   salvar_conclusoes        o "Salvar" da janela: várias ações numa transação, tudo ou nada. Só a coordenação.
--
-- Quem pode (PERFIS_DO_TRABALHO, src/domain/trabalho.ts): reabrir_parte e salvar_conclusoes só a coordenação, em
-- qualquer parte (D5: o limite "externos e as minhas" fica na tela e em src/domain/job/conclusao.ts); comercial,
-- financeiro, executor e login desativado: 42501; visitante sem execute. As internas não têm grant.
--
-- Por que um lote (D1, D2): concluir uma preparação grava palavras nas etapas seguintes e a revisão conclui a FIN, o
-- que muda a versão de outras linhas. As versões são conferidas todas antes de gravar; depois concluir_parte é
-- chamada sem versão.

-- 1. Conferência das palavras (o passo 1 de concluir_parte; espelho de conferirPalavrasDaConclusao) -------------------
-- Devolve o total a gravar. Lista vazia vale como não informada. Não grava nada.

create function public.conferir_palavras_da_parte(p_parte_id uuid, p_palavras integer, p_palavras_arquivos jsonb)
returns integer
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_exige boolean;
  v_arqs  uuid[];
  v_pa    jsonb;
  v_total integer;
  v_qtd   integer;
begin
  select t.exige_palavras into v_exige
  from public.job_etapa_partes p
  join public.job_etapas e on e.id = p.etapa_id
  join public.tipos_etapa t on t.codigo = e.etapa_cod
  where p.id = p_parte_id;
  v_arqs := public.arquivos_para_contar(p_parte_id);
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
  return v_total;
end $$;

comment on function public.conferir_palavras_da_parte(uuid, integer, jsonb) is
  'T-72 (interna): confere as palavras de uma parte (por arquivo quando a etapa exige) e devolve o total. Espelho de '
  'conferirPalavrasDaConclusao. Usada por concluir_parte e corrigir_palavras_da_parte.';

revoke all on function public.conferir_palavras_da_parte(uuid, integer, jsonb)
  from public, anon, authenticated, service_role;

-- Palavras para as etapas seguintes (o passo 3 de concluir_parte; protótipo propagaPal l. 574): o total vai para as
-- partes abertas e ainda sem número das etapas seguintes do mesmo item que recebem palavras e não estão divididas.
-- Nunca sobrescreve um número já informado.

create function public.passar_palavras_adiante(p_etapa_id uuid, p_total integer) returns void
language sql security definer set search_path = public, pg_temp as $$
  update public.job_etapa_partes p
  set palavras = p_total
  from public.job_etapas origem
  join public.job_etapas e
    on e.job_id = origem.job_id and e.item_id = origem.item_id and e.ordem > origem.ordem
  join public.tipos_etapa t on t.codigo = e.etapa_cod
  where origem.id = p_etapa_id and p_total > 0
    and p.etapa_id = e.id
    and e.removida_em is null and e.desfeita_em is null and t.recebe_palavras
    and p.concluida_em is null and p.palavras is null
    and not public.etapa_dividida(e.id)
$$;

comment on function public.passar_palavras_adiante(uuid, integer) is
  'T-72 (interna): passa o total de palavras de uma preparação às partes abertas e sem número das etapas seguintes. '
  'Usada por concluir_parte e corrigir_palavras_da_parte.';

revoke all on function public.passar_palavras_adiante(uuid, integer) from public, anon, authenticated, service_role;

-- 2. concluir_parte: mesma assinatura, grants e comentário da T-78; os passos 1 e 3 passaram para as internas ---------

create or replace function public.concluir_parte(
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
  v_pa        jsonb;
  v_total     integer;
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

  -- 1. Palavras (R7)
  select t.exige_palavras into v_exige from public.tipos_etapa t where t.codigo = v_etapa.etapa_cod;
  v_total := public.conferir_palavras_da_parte(v_parte.id, p_palavras, p_palavras_arquivos);
  v_pa := case when p_palavras_arquivos is null or p_palavras_arquivos = '[]'::jsonb then null else p_palavras_arquivos end;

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
    perform public.passar_palavras_adiante(v_etapa.id, v_etapa_tot);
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

-- 3. Desmarcar (R10, D3, D4) -------------------------------------------------------------------------------------------
-- Só aquela parte: a FIN concluída junto, as palavras já passadas adiante e a contagem por arquivo ficam. Não confere
-- stand by (R11). Parte não concluída (ação repetida) volta sem gravar nada. D3: parte com contagem por arquivo e sem
-- início passa a ter iniciada_em = a antiga conclusão, para a etapa não ser dividida de novo deixando contagens de
-- outros arquivos na parte.

create function public.reabrir_parte(p_parte_id uuid, p_atualizado_em timestamptz default null)
returns public.job_etapa_partes
language plpgsql security definer set search_path = public, pg_temp set lock_timeout = '5s' as $$
declare
  v_parte public.job_etapa_partes;
  v_etapa public.job_etapas;
  v_job   public.jobs;
begin
  if public.pessoa_atual_id() is null or not public.eh_coordenacao() then
    raise exception 'Só a coordenação desmarca uma parte concluída.' using errcode = '42501';
  end if;
  v_parte := public.parte_para_trabalho(p_parte_id);
  select * into v_etapa from public.job_etapas where id = v_parte.etapa_id;
  select * into v_job from public.jobs where id = v_etapa.job_id;

  if v_parte.concluida_em is null then
    return v_parte;
  end if;
  perform public.parte_conferir_versao(v_parte, p_atualizado_em);

  perform set_config('app.contexto', format('trabalho: reabrir %s (job %s)', v_etapa.etapa_cod, v_job.numero), true);
  update public.job_etapa_partes p
  set concluida_em = null,
      concluida_por = null,
      palavras_contadas = null,
      pausada = false,
      iniciada_em = coalesce(p.iniciada_em, case
        when exists (select 1 from public.parte_arquivo_palavras w where w.parte_id = p.id) then p.concluida_em
      end)
  where p.id = v_parte.id
  returning * into v_parte;
  perform public.registrar_evento(v_parte.id, 'reabrir');
  -- O job deixa de estar disponível para liberar.
  update public.jobs set pronto_em = null, pronto_por = null
  where id = v_job.id and pronto_em is not null;

  return v_parte;
end $$;

comment on function public.reabrir_parte(uuid, timestamptz) is
  'T-72 R10: desmarca uma parte concluída (evento reabrir), limpa a conclusão e o total contado e tira o "disponível '
  'para liberar" do job. Não apaga a contagem por arquivo, não mexe em outras partes nem em pagamento. Só a '
  'coordenação; vale também com o job em stand by; recusa job desfeito, cancelado ou liberado.';

-- 4. Corrigir a contagem de uma parte concluída (R8, R13) --------------------------------------------------------------
-- Não muda a data nem quem concluiu e não sobrescreve palavras já passadas às etapas seguintes. Como no protótipo
-- (syncQ l. 1576), na etapa sem divisão o total informado ou alterado depois vai para as seguintes que continuam sem
-- número (passar_palavras_adiante); na etapa dividida a correção não passa nada. Sem evento (a auditoria guarda). O
-- update da parte sempre acontece, para a versão dela mudar mesmo quando o total é o mesmo.

create function public.corrigir_palavras_da_parte(p_parte_id uuid, p_palavras integer, p_palavras_arquivos jsonb)
returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_parte public.job_etapa_partes;
  v_etapa public.job_etapas;
  v_job   public.jobs;
  v_total integer;
begin
  v_parte := public.parte_para_trabalho(p_parte_id);
  select * into v_etapa from public.job_etapas where id = v_parte.etapa_id;
  select * into v_job from public.jobs where id = v_etapa.job_id;

  if v_parte.concluida_em is null then
    raise exception 'Só dá para corrigir as palavras de uma parte concluída.';
  end if;
  if not exists (select 1 from public.tipos_etapa t where t.codigo = v_etapa.etapa_cod and t.exige_palavras) then
    raise exception 'Esta etapa não tem contagem de palavras para corrigir.';
  end if;
  v_total := public.conferir_palavras_da_parte(v_parte.id, p_palavras, p_palavras_arquivos);

  perform set_config('app.contexto', format('trabalho: corrigir palavras %s (job %s)', v_etapa.etapa_cod, v_job.numero), true);
  update public.job_etapa_partes set palavras_contadas = v_total where id = v_parte.id;
  if p_palavras_arquivos is not null and p_palavras_arquivos <> '[]'::jsonb then
    insert into public.parte_arquivo_palavras (parte_id, arquivo_id, palavras)
    select v_parte.id, x.arquivo_id, x.palavras
    from jsonb_to_recordset(p_palavras_arquivos) as x(arquivo_id uuid, palavras integer)
    on conflict (parte_id, arquivo_id) do update set palavras = excluded.palavras
      where public.parte_arquivo_palavras.palavras is distinct from excluded.palavras;
  end if;
  -- v_parte ainda tem o total antigo: só passa adiante quando ele muda.
  if v_total is distinct from v_parte.palavras_contadas and not public.etapa_dividida(v_etapa.id) then
    perform public.passar_palavras_adiante(v_etapa.id, v_total);
  end if;
end $$;

comment on function public.corrigir_palavras_da_parte(uuid, integer, jsonb) is
  'T-72 R8 (interna): corrige a contagem de uma parte concluída de etapa que exige palavras, sem mudar a conclusão. '
  'Na etapa sem divisão, o total novo vai para as seguintes ainda sem número. Chamada só por salvar_conclusoes.';

revoke all on function public.corrigir_palavras_da_parte(uuid, integer, jsonb)
  from public, anon, authenticated, service_role;

-- 5. O "Salvar" da janela (D1, D2) -------------------------------------------------------------------------------------
-- p_acoes: lista de 1 a 200 objetos com exatamente parte_id, acao ('concluir', 'reabrir' ou 'palavras'),
-- atualizado_em, palavras e palavras_arquivos; sem parte repetida. Ação já atendida (concluir parte concluída,
-- reabrir parte aberta, palavras iguais às gravadas) é ignorada: nem confere a versão nem grava. Ordem de execução:
-- reaberturas (da última etapa para a primeira), correções (para a soma passada adiante já usar o número corrigido)
-- e conclusões (na ordem das etapas e das partes). Qualquer recusa desfaz tudo. Nenhum aviso (quem conclui é a
-- coordenação). Devolve {concluidas, reabertas, corrigidas}.

create function public.salvar_conclusoes(p_job_id uuid, p_acoes jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp set lock_timeout = '5s' as $$
declare
  v_job        public.jobs;
  v_parte      public.job_etapa_partes;
  v_fazer      uuid[] := '{}';
  v_atendida   boolean;
  v_concluidas integer := 0;
  v_reabertas  integer := 0;
  v_corrigidas integer := 0;
  r            record;
begin
  -- 1. Perfil, antes de qualquer leitura
  if public.pessoa_atual_id() is null or not public.eh_coordenacao() then
    raise exception 'Só a coordenação marca as conclusões pela janela do job.' using errcode = '42501';
  end if;

  -- 2. Formato (nada é lido nem gravado antes)
  if p_acoes is null or jsonb_typeof(p_acoes) <> 'array' then
    raise exception 'Dados inválidos (conclusões).';
  end if;
  if jsonb_array_length(p_acoes) not between 1 and 200
     or exists (
       select 1 from jsonb_array_elements(p_acoes) x
       where case
               when jsonb_typeof(x) <> 'object' then true
               else (select count(*) <> 5
                            or not (array_agg(k) <@ array['parte_id', 'acao', 'atualizado_em', 'palavras', 'palavras_arquivos'])
                     from jsonb_object_keys(x) k)
                    or jsonb_typeof(x -> 'parte_id') <> 'string'
                    or jsonb_typeof(x -> 'acao') <> 'string'
                    or coalesce(x ->> 'acao', '') not in ('concluir', 'reabrir', 'palavras')
                    or jsonb_typeof(x -> 'atualizado_em') <> 'string'
                    or jsonb_typeof(x -> 'palavras') not in ('number', 'null')
                    or jsonb_typeof(x -> 'palavras_arquivos') not in ('array', 'null')
             end
     ) then
    raise exception 'Dados inválidos (conclusões).';
  end if;
  begin
    perform count(x.*) from jsonb_to_recordset(p_acoes)
      as x(parte_id uuid, atualizado_em timestamptz, palavras integer);
  exception when data_exception then
    raise exception 'Dados inválidos (conclusões).';
  end;
  if (select count(*) <> count(distinct x.parte_id) from jsonb_to_recordset(p_acoes) as x(parte_id uuid)) then
    raise exception 'Dados inválidos (conclusões).';
  end if;

  -- 3. Trava e estado do job (mesmas frases da T-78)
  v_job := public.job_travar(p_job_id);
  if v_job.aprovacao_desfeita_em is not null then
    raise exception 'Este job não está mais ativo.';
  end if;
  if v_job.cancelado_em is not null then
    raise exception 'Este job foi cancelado.';
  end if;
  if v_job.liberado_em is not null then
    raise exception 'Este job já foi liberado ao cliente.';
  end if;

  -- 4. Toda parte é deste job; linhas travadas sempre na mesma ordem
  if exists (
    select 1 from jsonb_to_recordset(p_acoes) as x(parte_id uuid)
    where not exists (
      select 1 from public.job_etapa_partes p join public.job_etapas e on e.id = p.etapa_id
      where p.id = x.parte_id and e.job_id = p_job_id
    )
  ) then
    raise exception 'Parte não encontrada neste job.';
  end if;
  begin
    perform 1 from public.job_etapa_partes p
    where p.id in (select x.parte_id from jsonb_to_recordset(p_acoes) as x(parte_id uuid))
    order by p.id
    for update;
  exception when lock_not_available then
    raise exception 'O job está sendo gravado por outra pessoa. Tente de novo.' using errcode = '55P03';
  end;

  -- 5. O que falta fazer e as versões, tudo antes de gravar (D2)
  for r in
    select x.* from jsonb_to_recordset(p_acoes)
      as x(parte_id uuid, acao text, atualizado_em timestamptz, palavras integer, palavras_arquivos jsonb)
    order by x.parte_id
  loop
    select * into v_parte from public.job_etapa_partes where id = r.parte_id;
    v_atendida := case r.acao
      when 'concluir' then v_parte.concluida_em is not null
      when 'reabrir' then v_parte.concluida_em is null
      else false
    end;
    if r.acao = 'palavras' and v_parte.concluida_em is not null then
      -- Confere antes de comparar: lista malformada é recusada aqui.
      v_atendida := v_parte.palavras_contadas is not distinct from
        public.conferir_palavras_da_parte(r.parte_id, r.palavras, nullif(r.palavras_arquivos, 'null'::jsonb));
      if v_atendida and jsonb_typeof(r.palavras_arquivos) = 'array' then
        v_atendida := not exists (
          select 1 from jsonb_to_recordset(r.palavras_arquivos) as n(arquivo_id uuid, palavras integer)
          where not exists (
            select 1 from public.parte_arquivo_palavras w
            where w.parte_id = r.parte_id and w.arquivo_id = n.arquivo_id and w.palavras = n.palavras
          )
        );
      end if;
    end if;
    if not v_atendida then
      perform public.parte_conferir_versao(v_parte, r.atualizado_em);
      v_fazer := v_fazer || r.parte_id;
    end if;
  end loop;

  -- 6. Execução
  for r in
    select x.parte_id, x.acao, x.palavras, nullif(x.palavras_arquivos, 'null'::jsonb) as palavras_arquivos
    from jsonb_to_recordset(p_acoes)
      as x(parte_id uuid, acao text, palavras integer, palavras_arquivos jsonb)
    join public.job_etapa_partes p on p.id = x.parte_id
    join public.job_etapas e on e.id = p.etapa_id
    where x.parte_id = any (v_fazer)
    order by case x.acao when 'reabrir' then 1 when 'palavras' then 2 else 3 end,
             case when x.acao = 'reabrir' then -e.ordem else e.ordem end,
             p.numero
  loop
    if r.acao = 'reabrir' then
      perform public.reabrir_parte(r.parte_id);
      v_reabertas := v_reabertas + 1;
    elsif r.acao = 'palavras' then
      perform public.corrigir_palavras_da_parte(r.parte_id, r.palavras, r.palavras_arquivos);
      v_corrigidas := v_corrigidas + 1;
    else
      perform public.concluir_parte(r.parte_id, r.palavras, r.palavras_arquivos);
      v_concluidas := v_concluidas + 1;
    end if;
  end loop;

  return jsonb_build_object('concluidas', v_concluidas, 'reabertas', v_reabertas, 'corrigidas', v_corrigidas);
end $$;

comment on function public.salvar_conclusoes(uuid, jsonb) is
  'T-72 (N-40): grava de uma vez o que a coordenação marcou, desmarcou e corrigiu na janela do job (tudo ou nada). '
  'Versões conferidas antes de gravar (PT409); ação já atendida é ignorada.';

-- 6. Permissões -------------------------------------------------------------------------------------------------------

revoke all on function public.reabrir_parte(uuid, timestamptz) from public, anon, authenticated, service_role;
grant execute on function public.reabrir_parte(uuid, timestamptz) to authenticated;
revoke all on function public.salvar_conclusoes(uuid, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.salvar_conclusoes(uuid, jsonb) to authenticated;
