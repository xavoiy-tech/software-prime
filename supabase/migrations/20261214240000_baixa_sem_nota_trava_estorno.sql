-- T-168 parte 3, ajuste da revisão do PR #208 (a 20261214230000 já está aplicada na homologação, então o ajuste vem em
-- migração nova). Regra provisória, decidida pelo gerente em 14/12 (vai para a rodada 5 com a Fernanda): enquanto a baixa
-- sem nota valer, NENHUM pagamento do job se estorna, nem o gravado pela baixa nem os de antes (baixa que só pôs a marca).
-- Senão o job ficaria "Pago sem nota" devendo o valor e sem poder receber nota. Desfeita a baixa
-- (estornar_baixa_sem_nota, que estorna a baixa antes do pagamento dela), os pagamentos voltam a se estornar normalmente.
--
-- Só recria a função do gatilho `recebimentos_da_baixa`, criada na 20261214230000 (mesmo nome, mesmo gatilho, mesmas
-- permissões). Nenhuma outra função, tabela, política ou grant muda; estornar_recebimento não é recriada.

create or replace function public.recebimentos_da_baixa() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if old.estornado_em is null and new.estornado_em is not null and exists (
    select 1 from public.baixas_sem_nota b where b.job_id = old.job_id and b.estornado_em is null
  ) then
    raise exception 'Desfaça a baixa sem nota antes de estornar o pagamento.';
  end if;
  return new;
end $$;

comment on function public.recebimentos_da_baixa() is
  'T-168 (interna; regra provisória de 14/12): com baixa sem nota em vigor no job, nenhum pagamento dele se estorna; '
  'desfaça a baixa antes (estornar_baixa_sem_nota estorna a baixa e o pagamento que ela gravou).';

revoke all on function public.recebimentos_da_baixa() from public, anon, authenticated, service_role;
