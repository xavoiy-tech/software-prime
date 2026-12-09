-- T-123 (parte 1): tabela de preços padrão da Prime, por serviço, direção, par de idiomas e tipo de cliente.
-- Decisão da Fernanda (09/12, T-35, 3ª rodada): cada cliente tem os seus preços; a tabela padrão só entra para o
-- serviço em que o cliente não tem preço. Tudo em reais, sem faixas por idioma. Regras: AGENTS.md (2, 3, 5, 7 e 10),
-- docs/14 §4.17a, gestao/tarefas/T-123.md. Reaproveita os enums `servico_preco`, `direcao`, `tipo_cliente`, `unidade`
-- e `moeda` e a tabela `idiomas`. O mínimo de R$ 180,00 da juramentada em francês é a parte 2 (outra migração).

-- 1. Tabela ------------------------------------------------------------------------------------------------------

create table public.precos_padrao (
  id             uuid primary key default gen_random_uuid(),
  servico        public.servico_preco not null,
  direcao        public.direcao,                            -- nula na revisão
  idioma_origem  text not null references public.idiomas (codigo) on update cascade on delete restrict,
  idioma_destino text references public.idiomas (codigo) on update cascade on delete restrict,  -- nulo na revisão
  tipo_cliente   public.tipo_cliente not null,
  unidade        public.unidade not null default 'lauda',
  valor          numeric(14,4) not null,                    -- por unidade; zero é preço válido
  moeda          public.moeda not null default 'BRL',
  ativo          boolean not null default true,
  criado_em      timestamptz not null default now(),
  atualizado_em  timestamptz not null default now(),
  constraint precos_padrao_chave unique nulls not distinct
    (servico, direcao, idioma_origem, idioma_destino, tipo_cliente),
  constraint precos_padrao_valor check (valor >= 0),
  -- Só pessoa jurídica e pessoa física: agência e empresa estrangeira seguem a pessoa jurídica (no domínio).
  constraint precos_padrao_tipo check (tipo_cliente in ('pf', 'pj')),
  constraint precos_padrao_unidade check (unidade in ('lauda', 'palavra')),
  constraint precos_padrao_coerencia check (
    (servico in ('simples', 'juramentada') and direcao is not null and idioma_destino is not null
       and idioma_destino <> idioma_origem)
    or (servico = 'revisao' and direcao is null and idioma_destino is null)
  )
);

comment on table public.precos_padrao is
  'Preço padrão por unidade (lauda ou palavra) usado só quando o cliente não tem preço próprio do serviço. Valor novo não altera orçamento já salvo (o orçamento guarda o preço). Nunca se apaga: ativo = false.';
comment on column public.precos_padrao.direcao is
  'traducao = destino português; versao = origem português. Nula só na revisão.';

create trigger precos_padrao_atualizado_em
before update on public.precos_padrao
for each row execute function public.tocar_atualizado_em();

-- 2. Carga inicial (valores informados pela Fernanda; a coordenação os altera na tela) --------------------------
-- Simples: PT>EN, PT>ES, EN>PT, ES>PT = 20,00 (PJ) e 25,00 (PF); francês (FR>PT, PT>FR) = 27,00 e 30,00.
-- Juramentada: tradução EN>PT e ES>PT = 32,00 e 40,00; versão PT>EN e PT>ES = 34,00 e 40,00;
--              francês (FR>PT, PT>FR) = 40,00 e 50,00. A direção sai do par: origem português = versão.

insert into public.precos_padrao (servico, direcao, idioma_origem, idioma_destino, tipo_cliente, unidade, valor)
select
  v.servico::public.servico_preco,
  case when v.origem = 'pt' then 'versao'::public.direcao else 'traducao'::public.direcao end,
  v.origem, v.destino, t.tipo::public.tipo_cliente, 'lauda'::public.unidade,
  case t.tipo when 'pj' then v.pj else v.pf end
from (values
  ('simples',     'pt', 'en', 20.00, 25.00),
  ('simples',     'pt', 'es', 20.00, 25.00),
  ('simples',     'en', 'pt', 20.00, 25.00),
  ('simples',     'es', 'pt', 20.00, 25.00),
  ('simples',     'fr', 'pt', 27.00, 30.00),
  ('simples',     'pt', 'fr', 27.00, 30.00),
  ('juramentada', 'en', 'pt', 32.00, 40.00),
  ('juramentada', 'es', 'pt', 32.00, 40.00),
  ('juramentada', 'pt', 'en', 34.00, 40.00),
  ('juramentada', 'pt', 'es', 34.00, 40.00),
  ('juramentada', 'fr', 'pt', 40.00, 50.00),
  ('juramentada', 'pt', 'fr', 40.00, 50.00)
) as v (servico, origem, destino, pj, pf)
cross join (values ('pj'), ('pf')) as t (tipo);

-- Revisão (decisão provisória da T-123, pergunta 1 da spec ainda aberta com a Fernanda): metade da lauda da tradução
-- simples do idioma do texto, para pessoa jurídica e física; o consultor ajusta no orçamento. Inglês, espanhol e
-- português = 10,00 e 12,50; francês = 13,50 e 15,00. Se a resposta for outra, a coordenação corrige na tela.
insert into public.precos_padrao (servico, direcao, idioma_origem, idioma_destino, tipo_cliente, unidade, valor)
select 'revisao'::public.servico_preco, null::public.direcao, v.idioma, null::text, t.tipo::public.tipo_cliente,
  'lauda'::public.unidade,
  case t.tipo when 'pj' then v.pj else v.pf end
from (values
  ('en', 10.00, 12.50),
  ('es', 10.00, 12.50),
  ('pt', 10.00, 12.50),
  ('fr', 13.50, 15.00)
) as v (idioma, pj, pf)
cross join (values ('pj'), ('pf')) as t (tipo);

-- 3. Permissões (AGENTS.md regra 5; docs/14 §3.1) ----------------------------------------------------------------
-- Coordenação, comercial e financeiro leem (o formulário do orçamento sugere o preço); só a coordenação altera.
-- Executor e sem login não leem. Ninguém apaga.

alter table public.precos_padrao enable row level security;

create policy precos_padrao_leitura on public.precos_padrao
for select to authenticated
using (public.tem_perfil(array['coordenacao', 'comercial', 'financeiro']::public.perfil[]));

create policy precos_padrao_insercao on public.precos_padrao
for insert to authenticated
with check ((select public.eh_coordenacao()));

create policy precos_padrao_alteracao on public.precos_padrao
for update to authenticated
using ((select public.eh_coordenacao()))
with check ((select public.eh_coordenacao()));

revoke all on table public.precos_padrao from public, anon, authenticated, service_role;
grant select, insert, update on table public.precos_padrao to authenticated, service_role;

-- 4. Auditoria (T-15) --------------------------------------------------------------------------------------------
select public.ativar_auditoria('public.precos_padrao');
