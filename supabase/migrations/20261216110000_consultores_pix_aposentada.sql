-- T-175 (R3) — Aposenta a chave Pix por consultor (T-121, parte B): o Pix de todo documento é o da Prime
-- (`configuracao_empresa`). Regras: AGENTS.md (regras 5, 6 e 7), docs/14 §4.13 e §13, gestao/tarefas/T-175.md.
--
-- A tabela `consultores_pix` FICA, sem uso, com as linhas que já tiver (nunca se apaga dado real; pode haver chave
-- real em produção e dá para recuperar). A migração só fecha o acesso a uma chave pessoal que o sistema não usa mais:
-- ninguém grava e só a coordenação ainda lê, para conferir o que foi cadastrado. Gatilhos, constraints e auditoria
-- ficam como estão.

drop policy consultores_pix_leitura on public.consultores_pix;
drop policy consultores_pix_insercao on public.consultores_pix;
drop policy consultores_pix_alteracao on public.consultores_pix;

-- Só a coordenação lê; sem política de escrita (insert e update ficam negados pela RLS e, abaixo, pelos privilégios).
create policy consultores_pix_leitura on public.consultores_pix
for select to authenticated
using (public.eh_coordenacao());

revoke insert, update on table public.consultores_pix from authenticated;

comment on table public.consultores_pix is
  'APOSENTADA na T-175: sem uso (o Pix de todo documento é o da empresa, em configuracao_empresa). Dado guardado, só a coordenação lê e ninguém grava. Foi a chave Pix própria do consultor (T-121).';
