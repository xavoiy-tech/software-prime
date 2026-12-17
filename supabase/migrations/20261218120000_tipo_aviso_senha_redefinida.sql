-- T-152 (Parte C1/C2) — Novo tipo de aviso: a coordenação trocou a senha da pessoa (achado A-03). Só o valor novo do
-- enum; a função que o usa (`login_avisar_senha_redefinida`) fica na migração seguinte
-- (20261218120100_senha_trocada.sql), porque um valor de enum recém-criado não pode ser usado na mesma transação em
-- que nasce. Nenhuma tabela, coluna, política nem grant novos.

alter type public.tipo_aviso add value if not exists 'senha_redefinida';
