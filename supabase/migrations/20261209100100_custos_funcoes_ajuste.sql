-- T-85 (N-53, parte B) — ajuste de custos_valida (20261209100000): a conferência do fornecedor da origem só vale com
-- exatamente uma origem; com zero ou duas, quem recusa continua sendo o check custos_origem (a mensagem de sempre).
-- Migração nova porque a anterior já foi aplicada na homologação.

create or replace function public.custos_valida() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_orcamento uuid;
  v_ok        boolean;
  v_forn      uuid;
begin
  if tg_op = 'UPDATE' then
    if old.pagamento_id is not null and exists (
      select 1 from public.pagamentos_fornecedores p where p.id = old.pagamento_id and p.estornado_em is null
    ) and (to_jsonb(old) - 'atualizado_em') is distinct from (to_jsonb(new) - 'atualizado_em') then
      raise exception 'Custo já pago não se altera.';
    end if;
    if (new.job_id, new.parte_id, new.destino_id, new.profissional_id, new.criado_por, new.criado_em)
       is distinct from (old.job_id, old.parte_id, old.destino_id, old.profissional_id, old.criado_por, old.criado_em) then
      raise exception 'O job e a origem do custo não mudam.';
    end if;
  else
    perform 1 from public.financeiro_job(new.job_id);
  end if;

  if not exists (select 1 from public.pessoas p where p.id = new.fornecedor_id and p.tipo = 'EXT') then
    raise exception 'O custo é de fornecedor externo.';
  end if;

  if tg_op = 'INSERT' then
    select j.orcamento_id into v_orcamento from public.jobs j where j.id = new.job_id;
    if new.parte_id is not null then
      v_ok := exists (
        select 1 from public.job_etapa_partes pt join public.job_etapas e on e.id = pt.etapa_id
        where pt.id = new.parte_id and e.job_id = new.job_id
      );
    elsif new.destino_id is not null then
      v_ok := exists (
        select 1 from public.orcamento_item_destinos d
        where d.id = new.destino_id and public.orcamento_do_item(d.item_id) = v_orcamento
      );
    elsif new.profissional_id is not null then
      v_ok := exists (
        select 1 from public.orcamento_destino_profissionais pr
        join public.orcamento_item_destinos d on d.id = pr.destino_id
        where pr.id = new.profissional_id and public.orcamento_do_item(d.item_id) = v_orcamento
      );
    else
      v_ok := true;  -- o check custos_origem recusa
    end if;
    if not v_ok then
      raise exception 'A origem do custo precisa ser deste job.';
    end if;
  end if;

  -- T-85 (revisão da T-83): o fornecedor é o da origem.
  -- (origem que não é exatamente uma fica para o check custos_origem)
  if num_nonnulls(new.parte_id, new.destino_id, new.profissional_id) = 1
     and (tg_op = 'INSERT' or new.fornecedor_id is distinct from old.fornecedor_id) then
    select o.fornecedor_id into v_forn from public.custo_origem(new.parte_id, new.destino_id, new.profissional_id) o;
    if v_forn is distinct from new.fornecedor_id then
      raise exception 'O fornecedor do custo precisa ser o executor da parte (ou o fornecedor do serviço).';
    end if;
  end if;

  if new.pagamento_id is not null and (tg_op = 'INSERT' or new.pagamento_id is distinct from old.pagamento_id)
     and exists (select 1 from public.pagamentos_fornecedores p where p.id = new.pagamento_id and p.estornado_em is not null) then
    raise exception 'Este pagamento foi estornado.';
  end if;
  return new;
end $$;
