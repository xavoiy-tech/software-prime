-- T-79 parte B: marca, na função da equipe, de quem vê os números de hoje, amanhã e da semana em "Meus serviços".
-- Protótipo vExec l. 738: quem tem "Preparador" em qualquer parte do nome da função não vê os números. A marca é
-- dado (regra 10): a tela só a lê, sem olhar o nome da função nem a pessoa.
-- Permissões sem mudança: todos com perfil leem funcoes; só a coordenação altera.

alter table public.funcoes add column ve_indicadores_de_carga boolean not null default true;

comment on column public.funcoes.ve_indicadores_de_carga is
  'Quem tem a função vê os números de hoje, amanhã e da semana em "Meus serviços" (protótipo vExec: Preparador não vê).';

update public.funcoes set ve_indicadores_de_carga = false where nome ilike '%preparador%';
