-- T-63 (N-31) — Job com a aprovação desfeita não guarda o número (R17; revisão da T-60, detalhe 3).
-- Com a regra que já existe (jobs_numero_ou_desfeito: número nulo só com a aprovação desfeita), fica:
-- número nulo ⇔ aprovação desfeita. O número volta à fila por liberar_numero na mesma transação
-- (desfazer_aprovacao, migração seguinte); um job desfeito que mantivesse o número o prenderia para sempre.
-- Conferido antes na homologação: nenhum job desfeito tem número (produção não tem jobs).

alter table public.jobs
  add constraint jobs_desfeito_sem_numero check (aprovacao_desfeita_em is null or numero is null);

comment on constraint jobs_desfeito_sem_numero on public.jobs is
  'T-63 R17: job com a aprovação desfeita não guarda o número (ele volta à fila por liberar_numero).';
