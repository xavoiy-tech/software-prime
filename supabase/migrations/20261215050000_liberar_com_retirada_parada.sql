-- T-162 C2 (revisão C2, item 2): liberar com uma mudança só de retirada parada por pagamento, nota ou baixa sem nota.
-- Nesse caso "Cliente aprovou" é recusado (M13) e a retirada não se descarta: quem destrava é a coordenação, com
-- "Manter o valor". A frase de liberar passa a dizer isso. Nada mais muda no gatilho (cancelar e desfazer a aprovação
-- continuam descartando a mudança aguardando). Mesma frase em src/domain/job/mudanca.ts
-- (MSG_LIBERAR_COM_RETIRADA_PARADA). Sem tabela nova e sem função executável nova: grants e políticas não mudam.

create or replace function public.jobs_mudanca_pendente() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_motivo text;
  v_mud public.job_mudancas;
  v_valor numeric;
begin
  if new.liberado_em is not null and old.liberado_em is null then
    select * into v_mud from public.job_mudancas m where m.job_id = new.id and m.situacao = 'aguardando' limit 1;
    if v_mud.id is not null then
      begin
        v_valor := (old.orcamento_aprovado ->> 'valor')::numeric;
      exception when others then
        v_valor := null;
      end;
      if v_mud.proposta is null and v_valor is not null
         and public.mudanca_recusa_do_valor(new.id, v_valor, v_mud.valor_para) is not null then
        raise exception 'Há uma mudança no pedido que tirou algo do job e o valor novo não pode valer (pagamento ou nota): peça à coordenação para manter o valor antes de liberar.';
      end if;
      raise exception 'Há uma mudança no pedido aguardando o cliente: marque ''Cliente aprovou'' ou descarte a mudança antes de liberar.';
    end if;
  end if;
  if new.aprovacao_desfeita_em is not null and old.aprovacao_desfeita_em is null then
    v_motivo := 'Aprovação desfeita.';
  elsif new.cancelado_em is not null and old.cancelado_em is null then
    v_motivo := 'Job cancelado.';
  end if;
  if v_motivo is not null then
    update public.job_mudancas
    set situacao = 'descartada', descartada_em = now(), descartada_por = public.pessoa_atual_id(),
        motivo_descarte = v_motivo
    where job_id = new.id and situacao = 'aguardando';
  end if;
  return new;
end $$;

revoke all on function public.jobs_mudanca_pendente() from public, anon, authenticated, service_role;
