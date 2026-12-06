-- T-13 — Privilégios explícitos de feriados_extras.
-- A homologação não concede privilégios automáticos às tabelas novas (sem eles, até a coordenação
-- recebia "permission denied"). Deixamos explícito para valer igual em qualquer projeto.
-- O que cada perfil pode fazer continua decidido pelas políticas RLS da migração anterior;
-- delete não é concedido a ninguém (exclusão lógica com ativo = false).

revoke all on table public.feriados_extras from anon, authenticated;
grant select, insert, update on table public.feriados_extras to authenticated;
