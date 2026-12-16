-- T-169 (parte C) — Tradutor "mediante aprovação": o pagamento só vence depois que o consultor marca que o cliente
-- aprovou o trabalho dele (Fernanda, rodada 5, resposta 30). Vence no dia da marcação (a tela e o domínio contam o dia
-- de São Paulo e passam ao próximo dia útil). Os outros modos de pagar não mudam e contam da conclusão.
-- Regras: AGENTS.md (3, 5, 7), docs/06 "Quando o fornecedor recebe", docs/14 (nova seção), gestao/tarefas/T-169.md.
--
-- Tabela própria, e não coluna de job_etapa_partes, porque o executor lê as próprias partes e não pode ver dado de
-- pagamento (mesmo raciocínio das tabelas que a Fase 5 criou). Uma linha por parte, nunca apagada: desmarcar põe
-- `aprovada_em` e `aprovada_por` em nulo, e a auditoria guarda quem marcou e quem desmarcou, e quando.
-- Gravação só pela função `marcar_aprovacao_pagamento` (coordenação e comercial). Financeiro só lê.

create table public.parte_aprovacoes_pagamento (
  parte_id      uuid primary key references public.job_etapa_partes (id) on delete restrict,
  aprovada_em   timestamptz,
  aprovada_por  uuid references public.pessoas (id) on delete restrict,
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  -- Marcada tem data e quem marcou; desmarcada não tem nenhum dos dois.
  constraint parte_aprovacoes_pagamento_par check ((aprovada_em is null) = (aprovada_por is null))
);

comment on table public.parte_aprovacoes_pagamento is
  'T-169 C: o consultor marcou que o cliente aprovou o trabalho desta parte; o pagamento do tradutor "mediante aprovação" vence do dia da marcação. Nula = desmarcada ou ainda não marcada. Nunca se apaga. Só coordenação, comercial e financeiro leem.';
comment on column public.parte_aprovacoes_pagamento.aprovada_em is
  'Instante da marcação (a tela usa o dia de São Paulo). Marcação mais antiga que a conclusão da parte (conclusão desfeita e refeita) não vale.';

create trigger parte_aprovacoes_pagamento_atualizado_em
before update on public.parte_aprovacoes_pagamento
for each row execute function public.tocar_atualizado_em();

-- Permissões ------------------------------------------------------------------------------------
alter table public.parte_aprovacoes_pagamento enable row level security;

-- Leem coordenação, comercial e financeiro (o comercial marca; o financeiro precisa ver a data). Executor e visitante
-- nada. Nenhuma política de escrita: a gravação é só pela função.
create policy parte_aprovacoes_pagamento_leitura on public.parte_aprovacoes_pagamento
for select to authenticated
using (public.tem_perfil(array['coordenacao', 'comercial', 'financeiro']::public.perfil[]));

revoke all on table public.parte_aprovacoes_pagamento from public, anon, authenticated, service_role;
grant select on table public.parte_aprovacoes_pagamento to authenticated;
-- Importação e dados de teste (chave de serviço); ninguém apaga.
grant select, insert, update on table public.parte_aprovacoes_pagamento to service_role;

-- Auditoria (T-15): quem e quando marcou e desmarcou. Nada sensível aqui.
select public.ativar_auditoria('public.parte_aprovacoes_pagamento', 'parte_id');

-- Função ----------------------------------------------------------------------------------------
create function public.marcar_aprovacao_pagamento(p_parte_ids uuid[], p_aprovada boolean)
returns integer
language plpgsql security definer set search_path = public, pg_temp set lock_timeout = '5s' as $$
declare
  v_eu       uuid := public.pessoa_atual_id();
  v_ids      uuid[];
  v_id       uuid;
  v_jobs     uuid[];
  v_job_id   uuid;
  v_job      public.jobs;
  v_parte    record;
  v_nome     text;
  v_modo     public.pagamento_fornecedor_modo;
  v_rotulo   text;
  v_atual    timestamptz;
  v_mudou    integer := 0;
begin
  if v_eu is null or not public.tem_perfil('{coordenacao,comercial}') then
    raise exception 'Só a coordenação e o comercial marcam que o cliente aprovou.' using errcode = '42501';
  end if;
  if p_aprovada is null then
    raise exception 'Informe se o cliente aprovou ou não.';
  end if;
  if p_parte_ids is null or coalesce(array_length(p_parte_ids, 1), 0) = 0 then
    raise exception 'Escolha ao menos uma parte.';
  end if;
  if array_length(p_parte_ids, 1) > 200 then
    raise exception 'Partes demais de uma vez.';
  end if;
  if array_position(p_parte_ids, null) is not null then
    raise exception 'Parte não encontrada.';
  end if;

  select coalesce(array_agg(distinct x order by x), '{}') into v_ids from unnest(p_parte_ids) x;

  -- Trava os jobs em ordem de id (padrão da T-83 D12) antes de conferir qualquer parte.
  select coalesce(array_agg(distinct e.job_id order by e.job_id), '{}') into v_jobs
  from public.job_etapa_partes p join public.job_etapas e on e.id = p.etapa_id
  where p.id = any (v_ids);
  if coalesce(array_length(v_jobs, 1), 0) = 0 then
    raise exception 'Parte não encontrada.';
  end if;
  foreach v_job_id in array v_jobs loop
    perform public.job_travar(v_job_id);
  end loop;

  foreach v_id in array v_ids loop
    select p.id, p.concluida_em, p.executor_id, e.job_id, e.etapa_cod, e.removida_em, e.desfeita_em
    into v_parte
    from public.job_etapa_partes p join public.job_etapas e on e.id = p.etapa_id
    where p.id = v_id;
    if v_parte.id is null then
      raise exception 'Parte não encontrada.';
    end if;

    select * into v_job from public.jobs where id = v_parte.job_id;
    select nome into v_nome from public.pessoas where id = v_parte.executor_id;
    v_rotulo := format('%s (%s do job %s)', coalesce(v_nome, 'Parte sem tradutor'), v_parte.etapa_cod, v_job.numero);

    if v_job.aprovacao_desfeita_em is not null or v_job.cancelado_em is not null then
      raise exception '%: o job não está mais ativo.', v_rotulo;
    end if;
    if v_parte.removida_em is not null or v_parte.desfeita_em is not null then
      raise exception '%: esta parte não está mais no job.', v_rotulo;
    end if;

    -- Pagamento em vigor: para mexer na aprovação, estorna o pagamento antes.
    if exists (
      select 1 from public.custos c
      join public.pagamentos_fornecedores pg on pg.id = c.pagamento_id and pg.estornado_em is null
      where c.parte_id = v_id
    ) then
      raise exception '%: o pagamento já foi feito. Estorne o pagamento antes de mudar a aprovação.', v_rotulo;
    end if;

    if p_aprovada then
      if v_parte.concluida_em is null then
        raise exception '%: o tradutor ainda não concluiu esta parte.', v_rotulo;
      end if;
      select x.pagamento_modo into v_modo
      from public.pessoas ps join public.externos x on x.pessoa_id = ps.id
      where ps.id = v_parte.executor_id and ps.tipo = 'EXT';
      if v_modo is distinct from 'aprovacao' then
        raise exception '%: o pagamento deste tradutor não é "mediante aprovação".', v_rotulo;
      end if;

      select a.aprovada_em into v_atual from public.parte_aprovacoes_pagamento a where a.parte_id = v_id;
      -- Já marcada depois da conclusão: não muda a data (idempotente). Marcação anterior à conclusão não vale.
      if v_atual is not null and v_atual >= v_parte.concluida_em then
        continue;
      end if;
      perform set_config('app.contexto', 'aprovação do cliente: marcada', true);
      insert into public.parte_aprovacoes_pagamento (parte_id, aprovada_em, aprovada_por)
      values (v_id, now(), v_eu)
      on conflict (parte_id) do update set aprovada_em = now(), aprovada_por = v_eu;
      v_mudou := v_mudou + 1;
    else
      perform set_config('app.contexto', 'aprovação do cliente: desfeita', true);
      update public.parte_aprovacoes_pagamento a
      set aprovada_em = null, aprovada_por = null
      where a.parte_id = v_id and a.aprovada_em is not null;
      if found then
        v_mudou := v_mudou + 1;
      end if;
    end if;
  end loop;

  return v_mudou;
end $$;

comment on function public.marcar_aprovacao_pagamento(uuid[], boolean) is
  'T-169 C: coordenação e comercial marcam (ou desfazem) que o cliente aprovou o trabalho de partes de tradutor "mediante aprovação". Marcar exige parte concluída, job ativo e pagamento ainda não feito; desfazer, pagamento ainda não feito. Tudo ou nada; devolve quantas partes mudaram.';

revoke execute on function public.marcar_aprovacao_pagamento(uuid[], boolean) from public, anon, service_role;
grant execute on function public.marcar_aprovacao_pagamento(uuid[], boolean) to authenticated;
