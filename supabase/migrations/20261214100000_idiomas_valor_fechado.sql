-- T-167 — Italiano e alemão prontos na hora e pares de idiomas sem português.
-- Só duas marcas novas em `idiomas` (dado, não lista fixa no código). Sem tabela nem função nova: as políticas e os
-- grants de `idiomas` já valem para as colunas (grant é na tabela inteira).

alter table public.idiomas
  add column valor_fechado       boolean not null default false,
  add column caso_a_caso_sem_pt  boolean not null default false;

comment on column public.idiomas.valor_fechado is
  'A equipe faz com o valor final digitado pelo consultor, sem preço automático; também pode ser cotado fora (T-167).';
comment on column public.idiomas.caso_a_caso_sem_pt is
  'Par sem português com este idioma é avaliado caso a caso: valor final digitado ou fornecedor (T-167).';

update public.idiomas set valor_fechado = true where codigo in ('it', 'de');
update public.idiomas set caso_a_caso_sem_pt = true where codigo = 'fr';
