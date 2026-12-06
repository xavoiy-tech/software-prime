-- T-60 (N-28) — Funções do banco do job: orcamento_tem_job olhando jobs (R14), eh_consultor_do_job e a trava
-- job_travar (Plano §5 e §8). Tabelas na migração anterior (20261206210000_jobs.sql).
--
-- Edição simultânea (R11; Plano §8, para as funções das próximas tarefas):
--   C1 toda função que grava um job ou uma filha dele começa por job_travar(job_id, ...): duas gravações no mesmo
--      job esperam a vez (até 5 s); jobs diferentes andam em paralelo.
--   C2 ordem de travamento: orçamento (orcamento_travar) → job (job_travar) → linhas filhas → contador
--      (proximo_numero/liberar_numero). Nunca travar o job e depois o orçamento.
--   C3 versão por LINHA: jobs.atualizado_em muda só com as colunas do próprio job; etapas e partes têm o seu.
--      A janela do job manda o atualizado_em lido de cada linha que muda e recebe PT409 só se aquela linha mudou.

-- 1. O orçamento já virou job? (R14; contrato da T-51 e da T-52) ------------------------------------------------
-- Job do orçamento com a aprovação não desfeita; o cancelado conta (o orçamento continua aprovado). Mesma
-- assinatura e grants: a política de alteração do cabeçalho, salvar_orcamento e as transições da T-52 já a usam.

create or replace function public.orcamento_tem_job(p_orcamento_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.jobs j
    where j.orcamento_id = p_orcamento_id and j.aprovacao_desfeita_em is null
  )
$$;

comment on function public.orcamento_tem_job(uuid) is
  'T-60: o orçamento tem job com a aprovação não desfeita (cancelado incluído)? Só verdadeiro/falso.';

revoke execute on function public.orcamento_tem_job(uuid) from public, anon;
grant execute on function public.orcamento_tem_job(uuid) to authenticated;

-- 2. A pessoa do login é consultora do orçamento deste job? (docs/03 "Alteração de prazo"; usada pela N-42) -------
-- Job com a aprovação desfeita não é job: devolve falso.

create function public.eh_consultor_do_job(p_job_id uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (
    select 1 from public.jobs j
    join public.orcamentos o on o.id = j.orcamento_id
    where j.id = p_job_id and j.aprovacao_desfeita_em is null
      and o.consultor_id = public.pessoa_atual_id()
  )
$$;

comment on function public.eh_consultor_do_job(uuid) is
  'T-60: a pessoa do login é a consultora do orçamento deste job (aprovação não desfeita)? Só verdadeiro/falso.';

revoke execute on function public.eh_consultor_do_job(uuid) from public, anon;
grant execute on function public.eh_consultor_do_job(uuid) to authenticated;

-- 3. Trava do job (C1; base das funções das próximas tarefas) -------------------------------------------------------
-- Interna: só funções do banco chamam (como orcamento_travar). Espera no máximo 5 s pela trava; versão diferente
-- da esperada = PT409. Devolve a linha travada.

create function public.job_travar(p_job_id uuid, p_atualizado_em_esperado timestamptz default null)
returns public.jobs
language plpgsql security definer set search_path = public, pg_temp set lock_timeout = '5s' as $$
declare
  v public.jobs;
begin
  begin
    select * into v from public.jobs where id = p_job_id for update;
  exception when lock_not_available then
    raise exception 'O job está sendo gravado por outra pessoa. Tente de novo.' using errcode = '55P03';
  end;
  if v.id is null then
    raise exception 'Job não encontrado.';
  end if;
  if p_atualizado_em_esperado is not null and p_atualizado_em_esperado is distinct from v.atualizado_em then
    raise exception 'Este job foi alterado por outra pessoa. Feche e abra de novo.' using errcode = 'PT409';
  end if;
  return v;
end $$;

comment on function public.job_travar(uuid, timestamptz) is
  'T-60 (interna): trava o job até o fim da transação (espera até 5 s; ocupado = 55P03) e confere a versão '
  '(diferente = PT409). Toda função que grava o job ou uma filha começa por aqui (C1, C2).';

revoke all on function public.job_travar(uuid, timestamptz) from public, anon, authenticated, service_role;
