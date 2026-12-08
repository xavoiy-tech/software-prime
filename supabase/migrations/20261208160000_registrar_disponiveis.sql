-- T-80 (N-48), parte B — Aviso "disponível para você" no banco: registrar_disponiveis. Regras: AGENTS.md (regras 3, 5 e
-- 6), docs/05 "Avanço das etapas", docs/14 §3.2 e §7, gestao/tarefas/T-80.md (R4, R5, R8, R9, D1, D2, D5, Plano §3).
--
-- Só uma função: nenhuma tabela, coluna, política ou grant de tabela novos.
--
-- O banco confere fatos simples e grava (D1): O QUE ficou disponível é calculado pela tela com src/domain/job/
-- disponiveis.ts (itensParaRegistrar), que manda [{parte_id, documento}]. Quem recebe é o executor LIDO DO BANCO, e
-- `avisar` deixa de fora quem não tem acesso (externo, inativo, login desativado) e quem chamou (R5). O texto livre não
-- entra: `documento` só aceita a posição do arquivo ("01") ou a parcial ("PC1"), e o aviso não leva valor (R9).
--
-- Quem pode: coordenação, e executor com alguma parte no job (aberta ou concluída). Comercial, financeiro, executor sem
-- parte no job e login desativado: 42501; visitante e chave de serviço sem execute.
--
-- Repetição (D5): a chave de cada serviço é etapa_id|documento (sem documento: etapa_id|parte_id) e fica em
-- avisos.dados.chaves. Não se avisa de novo o que a pessoa já tem num aviso "disp" não lido criado depois do último
-- stand by encerrado do job. A trava do job faz duas chamadas ao mesmo tempo passarem uma de cada vez. "Depois do stand
-- by" compara com o começo do período (standby_periodos.criado_em): com o job parado não nasce aviso "disp", e essa data
-- não muda se o período for corrigido depois.

create function public.registrar_disponiveis(p_job_id uuid, p_itens jsonb) returns integer
language plpgsql security definer set search_path = public, pg_temp set lock_timeout = '5s' as $$
declare
  v_eu      uuid := public.pessoa_atual_id();
  v_job     public.jobs;
  v_item    jsonb;
  v_desde   timestamptz;
  v_grupo   record;
  v_criados integer := 0;
begin
  if v_eu is null or not public.tem_perfil('{coordenacao,executor}') then
    raise exception 'Sem permissão.' using errcode = '42501';
  end if;
  v_job := public.job_travar(p_job_id);
  if not public.eh_coordenacao() and not exists (
    select 1
    from public.job_etapa_partes p join public.job_etapas e on e.id = p.etapa_id
    where e.job_id = v_job.id and p.executor_id = v_eu
  ) then
    raise exception 'Sem permissão.' using errcode = '42501';
  end if;

  -- Job parado, cancelado, liberado ou desfeito: não há o que avisar (R1).
  if v_job.aprovacao_desfeita_em is not null or v_job.cancelado_em is not null or v_job.liberado_em is not null
     or public.job_em_standby(v_job.id) then
    return 0;
  end if;

  -- Lista: até 200 objetos só com parte_id e documento (nulo, 2-3 dígitos ou PC + número).
  if jsonb_typeof(p_itens) is distinct from 'array' then
    raise exception 'Dados inválidos.';
  end if;
  if jsonb_array_length(p_itens) > 200 then
    raise exception 'Dados inválidos.';
  end if;
  for v_item in select i.value from jsonb_array_elements(p_itens) i loop
    if jsonb_typeof(v_item) <> 'object' then
      raise exception 'Dados inválidos.';
    end if;
    if v_item - 'parte_id' - 'documento' <> '{}'::jsonb
       or jsonb_typeof(v_item -> 'parte_id') is distinct from 'string'
       or (v_item ->> 'parte_id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       or coalesce(jsonb_typeof(v_item -> 'documento'), 'null') not in ('null', 'string')
       or coalesce((v_item ->> 'documento') !~ '^([0-9]{2,3}|PC[1-9][0-9]{0,3})$', false) then
      raise exception 'Dados inválidos.';
    end if;
  end loop;
  if exists (
    select 1
    from jsonb_array_elements(p_itens) i
    join public.job_etapa_partes p on p.id = (i.value ->> 'parte_id')::uuid
    join public.job_etapas e on e.id = p.etapa_id
    where e.job_id <> v_job.id
  ) then
    raise exception 'Dados inválidos.';
  end if;

  select max(s.criado_em) into v_desde
  from public.standby_periodos s
  where s.job_id = v_job.id and s.fim is not null;

  -- Um grupo por executor (R4). Parte que não existe mais, concluída, sem executor ou de etapa removida ou desfeita
  -- fica de fora.
  for v_grupo in
    with servicos as (
      select distinct p.executor_id, p.id as parte_id, e.ordem, e.etapa_cod, i.value ->> 'documento' as documento,
             e.id::text || '|' || coalesce(i.value ->> 'documento', p.id::text) as chave
      from jsonb_array_elements(p_itens) i
      join public.job_etapa_partes p on p.id = (i.value ->> 'parte_id')::uuid
      join public.job_etapas e on e.id = p.etapa_id
      where e.job_id = v_job.id and p.concluida_em is null and p.executor_id is not null
        and e.removida_em is null and e.desfeita_em is null
    ),
    novos as (
      select s.*
      from servicos s
      where not exists (
        select 1 from public.avisos a
        where a.pessoa_id = s.executor_id and a.job_id = v_job.id and a.tipo = 'disp' and a.lido_em is null
          and (v_desde is null or a.criado_em > v_desde)
          and (a.dados -> 'chaves') ? s.chave
      )
    )
    select n.executor_id,
           case when count(distinct n.parte_id) = 1 then (array_agg(n.parte_id))[1] end as parte_id,
           -- Siglas lidas do banco, sem repetir, na ordem das etapas.
           (select string_agg(x.etapa_cod, ', ' order by x.ordem)
            from (select m.etapa_cod, min(m.ordem) as ordem from novos m
                  where m.executor_id = n.executor_id group by m.etapa_cod) x) as etapas,
           (select coalesce(jsonb_agg(x.documento order by length(x.documento), x.documento), '[]'::jsonb)
            from (select distinct m.documento from novos m
                  where m.executor_id = n.executor_id and m.documento is not null) x) as documentos,
           jsonb_agg(distinct n.chave) as chaves
    from novos n
    group by n.executor_id
    order by n.executor_id
  loop
    v_criados := v_criados + public.avisar(
      'disp',
      p_job_id := v_job.id,
      p_parte_id := v_grupo.parte_id,
      p_pessoas := array[v_grupo.executor_id],
      p_sem_pessoa := v_eu,
      p_dados := jsonb_build_object(
        'etapa', v_grupo.etapas, 'documentos', v_grupo.documentos, 'chaves', v_grupo.chaves
      )
    );
  end loop;

  return v_criados;
end $$;

comment on function public.registrar_disponiveis(uuid, jsonb) is
  'T-80: cria o aviso "disponível para você" (um por executor por chamada) para os serviços [{parte_id, documento}] que '
  'a tela calculou como liberados; devolve quantos criou. Coordenação e executor com parte no job. Job parado, '
  'cancelado, liberado ou desfeito devolve 0; não repete o que a pessoa já tem em aviso não lido (D5). Sem valor.';

revoke all on function public.registrar_disponiveis(uuid, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.registrar_disponiveis(uuid, jsonb) to authenticated;
