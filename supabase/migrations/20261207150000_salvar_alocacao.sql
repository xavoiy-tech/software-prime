-- T-70 (N-38) — Janela do job: gravação da alocação (executor, prazo e hora de cada parte; ordem das etapas; "o
-- revisor também finaliza" e "revisão em paralelo"). Regras: AGENTS.md (regras 2, 5 e 7), docs/05 "Janela do job
-- (alocação)", docs/03, docs/12 §1 (o último a salvar vence: não reproduzir), docs/14 §3.2, gestao/tarefas/T-70.md
-- (R14, R15, D1 a D8, Plano §3).
--
-- Nenhuma tabela, coluna, política ou grant de tabela novos: só a função salvar_alocacao.
--
-- Quem pode (PERFIS_DA_ALOCACAO, src/domain/job/alocacao.ts): só a coordenação; comercial, financeiro, executor,
-- login desativado: 42501; visitante sem execute.
--
-- Gravação sem "o último vence" (R14; T-60 C1 a C3; D2, D3): a tela manda só as linhas que mudaram, com o valor
-- final completo de cada uma e o atualizado_em que leu (mudancasDaAlocacao). A função trava o job (job_travar) e
-- depois as linhas enviadas; linha igual ao banco é ignorada (nem gravada nem conferida); nas demais, versão
-- diferente = PT409 "A alocação deste job foi alterada por outra pessoa. Feche e abra de novo.". Um executor que
-- inicia a parte dele não derruba a gravação da coordenação em outra parte.
--
-- O banco confere só fatos simples (R15; D5 a D7; T-32 D-06):
--   - job ativo: aprovação não desfeita, não cancelado, não liberado (D7: job liberado ou cancelado é só leitura);
--   - etapa e parte do job, etapa não removida nem desfeita;
--   - ordem nova = troca das ordens entre etapas enviadas do MESMO item (D5);
--   - as duas caixas só na REV e não mudam em etapa já concluída;
--   - executor NOVO (diferente do atual) ativo e capaz: interno não administrativo, com capacidade ativa na etapa
--     (ou etapa de "qualquer executor"), nunca na assinatura; externo só na TRD, na assinatura se for juramentado,
--     ou se for o fornecedor cotado do destino da etapa. Par, par raro e prioridade ficam na lista da tela (D6).
--     Manter o executor atual é sempre aceito ("Atual", T-47 R7; importação de executores desativados).
--   - FIN do revisor (revisão do PR #62, detalhe 4): a tela copia o executor principal da REV para a FIN seguinte
--     quando "o revisor também finaliza" está marcado (aplicarRevisorFinaliza, D4). Essa escolha é da REV, não da
--     FIN: a parte da FIN cujo executor novo é o principal da REV marcada (fin_do_revisor e
--     executor_principal_da_etapa, com os valores já gravados nesta chamada) não passa pela conferência de
--     capacidade nem de pessoa ativa. É o mesmo que concluir_parte (T-78 R9) faz ao concluir a FIN pela REV.
--     Por isso a conferência do executor roda depois dos updates, na mesma transação (qualquer recusa desfaz tudo).
--
-- Nada mais muda: status, ALC e "disponível" são calculados (andamento.ts); nenhum aviso nesta tarefa.
-- Extensões (Plano §6): a T-71 (partes, arquivos, parciais) e as seguintes estendem com create or replace em
-- migração nova ou criam função própria.

create function public.salvar_alocacao(
  p_job_id uuid,
  p_etapas jsonb default '[]'::jsonb,
  p_partes jsonb default '[]'::jsonb
) returns jsonb
language plpgsql security definer set search_path = public, pg_temp set lock_timeout = '5s' as $$
declare
  v_etapas jsonb := coalesce(p_etapas, '[]'::jsonb);
  v_partes jsonb := coalesce(p_partes, '[]'::jsonb);
  v_job    public.jobs;
  v_mud_e  uuid[] := '{}';
  v_mud_p  uuid[] := '{}';
  v_exec_p uuid[] := '{}';
  v_ret_e  jsonb;
  v_ret_p  jsonb;
  r        record;
begin
  -- 1. Perfil, antes de qualquer leitura (T-78 D11)
  if not public.tem_perfil('{coordenacao}') then
    raise exception 'Só a coordenação altera a alocação do job.' using errcode = '42501';
  end if;

  -- 2. Formato (nada é lido nem gravado antes). Etapa: exatamente id, atualizado_em, ordem, revisor_finaliza,
  -- revisao_paralela. Parte: exatamente id, atualizado_em, executor_id, prazo, prazo_hora (os três podem ser nulos).
  if jsonb_typeof(v_etapas) <> 'array' or jsonb_typeof(v_partes) <> 'array' then
    raise exception 'Dados inválidos (alocação).';
  end if;
  if exists (
       select 1 from jsonb_array_elements(v_etapas) x
       where case
               when jsonb_typeof(x) <> 'object' then true
               else (select count(*) <> 5
                            or not (array_agg(k) <@ array['id', 'atualizado_em', 'ordem', 'revisor_finaliza', 'revisao_paralela'])
                     from jsonb_object_keys(x) k)
                    or jsonb_typeof(x -> 'id') <> 'string'
                    or jsonb_typeof(x -> 'atualizado_em') <> 'string'
                    or jsonb_typeof(x -> 'ordem') <> 'number'
                    or jsonb_typeof(x -> 'revisor_finaliza') <> 'boolean'
                    or jsonb_typeof(x -> 'revisao_paralela') <> 'boolean'
             end
     ) or exists (
       select 1 from jsonb_array_elements(v_partes) x
       where case
               when jsonb_typeof(x) <> 'object' then true
               else (select count(*) <> 5
                            or not (array_agg(k) <@ array['id', 'atualizado_em', 'executor_id', 'prazo', 'prazo_hora'])
                     from jsonb_object_keys(x) k)
                    or jsonb_typeof(x -> 'id') <> 'string'
                    or jsonb_typeof(x -> 'atualizado_em') <> 'string'
                    or jsonb_typeof(x -> 'executor_id') not in ('string', 'null')
                    or jsonb_typeof(x -> 'prazo') not in ('string', 'null')
                    or jsonb_typeof(x -> 'prazo_hora') not in ('string', 'null')
             end
     ) then
    raise exception 'Dados inválidos (alocação).';
  end if;
  begin
    perform count(x.*) from jsonb_to_recordset(v_etapas)
      as x(id uuid, atualizado_em timestamptz, ordem smallint, revisor_finaliza boolean, revisao_paralela boolean);
    perform count(x.*) from jsonb_to_recordset(v_partes)
      as x(id uuid, atualizado_em timestamptz, executor_id uuid, prazo date, prazo_hora time);
  exception when data_exception then
    raise exception 'Dados inválidos (alocação).';
  end;
  if (select count(*) <> count(distinct x.id) from jsonb_to_recordset(v_etapas) as x(id uuid))
     or (select count(*) <> count(distinct x.id) from jsonb_to_recordset(v_partes) as x(id uuid)) then
    raise exception 'Dados inválidos (alocação).';
  end if;

  -- 3. Trava do job (C1): ocupada = 55P03; inexistente = "Job não encontrado."
  v_job := public.job_travar(p_job_id);

  -- 4. Estado do job (mesmas frases da T-78)
  if v_job.aprovacao_desfeita_em is not null then
    raise exception 'Este job não está mais ativo.';
  end if;
  if v_job.cancelado_em is not null then
    raise exception 'Este job foi cancelado.';
  end if;
  if v_job.liberado_em is not null then
    raise exception 'Este job já foi liberado ao cliente.';
  end if;

  -- Nada enviado: devolve sem gravar (depois da trava e do estado, para a tela saber que o job não aceita mais).
  if jsonb_array_length(v_etapas) = 0 and jsonb_array_length(v_partes) = 0 then
    return jsonb_build_object('etapas', '[]'::jsonb, 'partes', '[]'::jsonb);
  end if;

  -- Linhas enviadas travadas (depois do job, C2), sempre na mesma ordem.
  begin
    perform 1 from public.job_etapas e
    where e.id in (select x.id from jsonb_to_recordset(v_etapas) as x(id uuid))
    order by e.id
    for update;
    perform 1 from public.job_etapa_partes p
    where p.id in (select x.id from jsonb_to_recordset(v_partes) as x(id uuid))
    order by p.id
    for update;
  exception when lock_not_available then
    raise exception 'O job está sendo gravado por outra pessoa. Tente de novo.' using errcode = '55P03';
  end;

  -- 5. Etapas enviadas
  for r in
    select x.id, x.atualizado_em as lida, x.ordem, x.revisor_finaliza as rf, x.revisao_paralela as rp,
           e.id as achada, e.job_id, e.etapa_cod, e.removida_em, e.desfeita_em, e.atualizado_em as versao,
           e.ordem as ordem_atual, e.revisor_finaliza as rf_atual, e.revisao_paralela as rp_atual
    from jsonb_to_recordset(v_etapas)
      as x(id uuid, atualizado_em timestamptz, ordem smallint, revisor_finaliza boolean, revisao_paralela boolean)
    left join public.job_etapas e on e.id = x.id
    order by x.id
  loop
    if r.achada is null or r.job_id is distinct from p_job_id then
      raise exception 'Etapa não encontrada neste job.';
    end if;
    if r.removida_em is not null or r.desfeita_em is not null then
      raise exception 'Esta etapa foi removida do job.';
    end if;
    continue when r.ordem = r.ordem_atual and r.rf = r.rf_atual and r.rp = r.rp_atual;   -- igual: ignora (D3)
    if r.lida is distinct from r.versao then
      raise exception 'A alocação deste job foi alterada por outra pessoa. Feche e abra de novo.' using errcode = 'PT409';
    end if;
    if ((r.rf and not r.rf_atual) or (r.rp and not r.rp_atual)) and r.etapa_cod <> 'REV' then
      raise exception 'Só a revisão tem essa opção.';
    end if;
    if (r.rf <> r.rf_atual or r.rp <> r.rp_atual)
       and not exists (select 1 from public.job_etapa_partes p where p.etapa_id = r.id and p.concluida_em is null) then
      raise exception 'Esta etapa já foi concluída.';
    end if;
    v_mud_e := v_mud_e || r.id;
  end loop;

  -- Ordem (D5): por item, as ordens novas das etapas que mudaram são as antigas delas, trocadas.
  if exists (
    select 1
    from jsonb_to_recordset(v_etapas) as x(id uuid, ordem smallint)
    join public.job_etapas e on e.id = x.id
    where x.id = any (v_mud_e)
    group by e.item_id
    having array_agg(x.ordem order by x.ordem) <> array_agg(e.ordem order by e.ordem)
  ) then
    raise exception 'Ordem das etapas inválida.';
  end if;

  -- 6. Partes enviadas
  for r in
    select x.id, x.atualizado_em as lida, x.executor_id, x.prazo, x.prazo_hora,
           p.id as achada, p.executor_id as exec_atual, p.prazo as prazo_atual, p.prazo_hora as hora_atual,
           p.atualizado_em as versao, e.job_id, e.removida_em, e.desfeita_em
    from jsonb_to_recordset(v_partes)
      as x(id uuid, atualizado_em timestamptz, executor_id uuid, prazo date, prazo_hora time)
    left join public.job_etapa_partes p on p.id = x.id
    left join public.job_etapas e on e.id = p.etapa_id
    order by x.id
  loop
    if r.achada is null or r.job_id is distinct from p_job_id then
      raise exception 'Parte não encontrada neste job.';
    end if;
    if r.removida_em is not null or r.desfeita_em is not null then
      raise exception 'Esta etapa foi removida do job.';
    end if;
    continue when r.executor_id is not distinct from r.exec_atual and r.prazo is not distinct from r.prazo_atual
                  and r.prazo_hora is not distinct from r.hora_atual;                    -- igual: ignora (D3)
    if r.lida is distinct from r.versao then
      raise exception 'A alocação deste job foi alterada por outra pessoa. Feche e abra de novo.' using errcode = 'PT409';
    end if;
    if r.prazo_hora is not null and r.prazo is null then
      raise exception 'Informe o prazo antes da hora.';
    end if;
    if r.executor_id is not null and r.executor_id is distinct from r.exec_atual then
      if not exists (select 1 from public.pessoas pe where pe.id = r.executor_id) then
        raise exception 'Este executor não está mais ativo.';
      end if;
      v_exec_p := v_exec_p || r.id;   -- conferido depois de gravar (FIN do revisor)
    end if;
    v_mud_p := v_mud_p || r.id;
  end loop;

  -- 7. Grava só o que mudou
  perform set_config('app.contexto', format('alocação do job %s', v_job.numero), true);

  with u as (
    update public.job_etapas e
    set ordem = x.ordem, revisor_finaliza = x.revisor_finaliza, revisao_paralela = x.revisao_paralela
    from jsonb_to_recordset(v_etapas) as x(id uuid, ordem smallint, revisor_finaliza boolean, revisao_paralela boolean)
    where e.id = x.id and e.id = any (v_mud_e)
    returning e.id, e.atualizado_em
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', u.id, 'atualizado_em', u.atualizado_em) order by u.id), '[]'::jsonb)
  into v_ret_e from u;

  with u as (
    update public.job_etapa_partes p
    set executor_id = x.executor_id, prazo = x.prazo, prazo_hora = x.prazo_hora
    from jsonb_to_recordset(v_partes) as x(id uuid, executor_id uuid, prazo date, prazo_hora time)
    where p.id = x.id and p.id = any (v_mud_p)
    returning p.id, p.atualizado_em
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', u.id, 'atualizado_em', u.atualizado_em) order by u.id), '[]'::jsonb)
  into v_ret_p from u;

  -- Executor novo (D6), com os valores já gravados: a FIN do revisor é a escolha feita na REV.
  for r in
    select p.id, p.executor_id, e.id as etapa_id, e.etapa_cod, e.destino_id, t.regra_executor,
           pe.tipo, pe.ativo, coalesce(f.administrativa, false) as adm, coalesce(ex.juramentado, false) as juramentado
    from public.job_etapa_partes p
    join public.job_etapas e on e.id = p.etapa_id
    join public.tipos_etapa t on t.codigo = e.etapa_cod
    join public.pessoas pe on pe.id = p.executor_id
    left join public.funcoes f on f.nome = pe.funcao
    left join public.externos ex on ex.pessoa_id = pe.id
    where p.id = any (v_exec_p)
    order by p.id
  loop
    continue when r.etapa_cod = 'FIN' and exists (
      select 1 from public.job_etapas rv
      where rv.job_id = p_job_id and rv.etapa_cod = 'REV' and rv.revisor_finaliza
        and rv.removida_em is null and rv.desfeita_em is null
        and public.fin_do_revisor(rv.id) = r.etapa_id
        and public.executor_principal_da_etapa(rv.id) = r.executor_id
    );
    if not r.ativo then
      raise exception 'Este executor não está mais ativo.';
    end if;
    if r.tipo = 'INT' then
      if r.adm then
        raise exception 'Função administrativa não recebe etapas.';
      end if;
      if r.regra_executor = 'juramentado_do_par'
         or (r.regra_executor = 'capacidade' and not exists (
               select 1 from public.pessoa_capacidades c
               where c.pessoa_id = r.executor_id and c.etapa_cod = r.etapa_cod and c.ativo
             )) then
        raise exception 'Essa pessoa não faz a etapa %.', r.etapa_cod;
      end if;
    elsif not (
      r.etapa_cod = 'TRD'
      or (r.regra_executor = 'juramentado_do_par' and r.juramentado)
      or exists (
        select 1 from public.orcamento_item_destinos d where d.id = r.destino_id and d.fornecedor_id = r.executor_id
      )
    ) then
      raise exception 'Essa pessoa não faz a etapa %.', r.etapa_cod;
    end if;
  end loop;

  -- 8. Devolve as versões novas das linhas gravadas
  return jsonb_build_object('etapas', v_ret_e, 'partes', v_ret_p);
end $$;

comment on function public.salvar_alocacao(uuid, jsonb, jsonb) is
  'T-70 R14/R15: grava a alocação do job (ordem e caixas das etapas; executor, prazo e hora das partes), só das '
  'linhas que mudaram, com versão por linha (PT409). Só a coordenação; recusa job desfeito, cancelado ou liberado, '
  'etapa removida, ordem que não seja troca dentro do item, caixas fora da REV ou em etapa concluída e executor novo '
  'inativo ou incapaz (a FIN do revisor segue o executor da REV). Devolve {etapas, partes} com id e atualizado_em.';

revoke all on function public.salvar_alocacao(uuid, jsonb, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.salvar_alocacao(uuid, jsonb, jsonb) to authenticated;
