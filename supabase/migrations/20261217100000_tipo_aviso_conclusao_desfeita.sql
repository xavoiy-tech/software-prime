-- T-181 (PR A) — Novo tipo de aviso: a conclusão de um serviço foi desfeita (R8). Só o valor novo do enum; a função
-- `desfazer_conclusao`, que o usa, fica na migração seguinte (20261217100100_desfazer_conclusao.sql), porque um valor de
-- enum recém-criado não pode ser usado na mesma transação em que nasce. Nenhuma tabela, coluna, política nem grant novos.

alter type public.tipo_aviso add value if not exists 'conclusao_desfeita';
