-- T-16 — Ajustes de privilégios pedidos na revisão (docs/14 §1.8 e §4.10).
-- 1. service_role: começa do zero e recebe só select, insert e update. Ninguém apaga, nem os
--    scripts com a chave de serviço (em produção a service_role tinha todos os privilégios).
-- 2. tipos_etapa: a coordenação só altera nome, cor e ativo; código, ordem e regras mudam só
--    por migração. Quem pode alterar continua decidido pela política tipos_etapa_alteracao.

revoke all on table public.pessoas, public.funcoes, public.tipos_etapa, public.pessoa_capacidades
  from service_role;
grant select, insert, update on table public.pessoas, public.funcoes, public.tipos_etapa, public.pessoa_capacidades
  to service_role;

revoke update on table public.tipos_etapa from authenticated;
grant update (nome, cor, ativo) on table public.tipos_etapa to authenticated;
