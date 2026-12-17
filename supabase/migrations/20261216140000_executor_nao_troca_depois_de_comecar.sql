-- T-176 (fatia 1, resposta 34 da Fernanda): o tradutor de um serviço que já começou ou foi concluído não se troca.
--
-- Regra (P-176-01): a parte tem executor e já foi iniciada ou concluída (mesmo reaberta depois, quando `iniciada_em` ou
-- `concluida_em` seguem preenchidos). Vale por parte: em etapa dividida por documento, a parte que ninguém começou ainda
-- troca. Só a TROCA é recusada (de uma pessoa para outra ou para "sem executor"); preencher parte sem executor continua
-- permitido (a coordenação conclui parte sem executor e `concluir_parte` usa coalesce(executor_id, principal)).
--
-- Gatilho na tabela: vale para `salvar_alocacao`, para a divisão e para qualquer função futura. Convive com o gatilho
-- `job_etapa_partes_custo_executor` (parte já paga ao fornecedor), que dispara antes por ordem de nome e mantém a frase dele.
-- Sem tabela, política nem grant novos.

create function public.job_etapa_partes_executor_travado() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if old.concluida_em is not null then
    raise exception 'Este serviço já foi concluído: o tradutor não pode ser trocado.';
  end if;
  raise exception 'Este serviço já foi começado: o tradutor não pode ser trocado.';
end $$;

create trigger job_etapa_partes_executor_travado before update of executor_id on public.job_etapa_partes
for each row when (
  old.executor_id is not null
  and old.executor_id is distinct from new.executor_id
  and (old.iniciada_em is not null or old.concluida_em is not null)
)
execute function public.job_etapa_partes_executor_travado();

revoke all on function public.job_etapa_partes_executor_travado() from public, anon, authenticated, service_role;
