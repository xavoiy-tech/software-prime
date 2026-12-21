-- T-182 (Parte 1) — Novo tipo de aviso: um admin mudou o e-mail de recuperação da senha da pessoa. Só o valor novo do
-- enum; a função que o usa (`login_definir_email`) fica na migração seguinte (20261221100100_admin_e_email_login.sql),
-- porque um valor de enum recém-criado não pode ser usado na mesma transação em que nasce. Nenhuma tabela, coluna,
-- política nem grant novos.

alter type public.tipo_aviso add value if not exists 'email_login_alterado';
