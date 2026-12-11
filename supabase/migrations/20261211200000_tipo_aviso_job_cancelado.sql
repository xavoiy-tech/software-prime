-- T-77 (B1) — Novo tipo de aviso: o job foi cancelado (R9). Só o valor novo do enum; a função `cancelar_job`, que o usa,
-- fica na migração seguinte (20261211200100_cancelar_job.sql), porque um valor de enum recém-criado não pode ser usado
-- na mesma transação em que nasce. Nenhuma tabela, coluna, política nem grant novos.

alter type public.tipo_aviso add value if not exists 'job_cancelado';
