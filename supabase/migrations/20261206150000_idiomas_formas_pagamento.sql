-- T-17 (Banco 0) — Tabelas de referência que os externos usam: idiomas, taxa por arquivo e formas de pagamento.
-- Regras: AGENTS.md (regras 3, 5 e 7), docs/14 §1.2, §4.8, §4.9 e §4.12, gestao/tarefas/T-17.md.
-- A T-18 reaproveita `moeda` e `formas_pagamento` (semeia as do cliente com `on conflict (codigo)`).
-- Valores iniciais são os do protótipo (provisórios; T-20 #1 e #2 podem mudar valores, não estrutura).

-- 1. Enum de moeda (docs/14 §11) -----------------------------------------------------------------

create type public.moeda as enum ('BRL', 'USD');

-- 2. idiomas -------------------------------------------------------------------------------------

create table public.idiomas (
  codigo           text primary key,                  -- ISO 639-1 minúsculo (pt, en, es…)
  nome             text not null unique,
  sigla            text,                              -- curta (EN, ES…); nula = 3 primeiras letras do nome
  ordem            smallint not null default 100,
  mais_comum       boolean not null default false,    -- grupo "Mais comuns" no topo das listas
  ativo            boolean not null default true,
  alfabeto_latino  boolean,                           -- falso = sem preparação na simples (NLAT)
  conta_palavras   boolean not null default false,    -- contagem automática na origem (PAL_CONTA)
  orca_interno     boolean not null default false,    -- a empresa orça na hora, sem cotação externa (LINT)
  raro_juramentada boolean not null default true,     -- na juramentada, externo faz preparação e tradução
  raro_simples     boolean not null default true,     -- na simples, só externos do par e quem tem par_raro
  exige_tj         boolean not null default false,    -- juramentada exige número de TJ (tjReq)
  criado_em        timestamptz not null default now(),
  atualizado_em    timestamptz not null default now(),
  constraint idiomas_codigo_minusculo check (codigo = lower(codigo) and btrim(codigo) <> ''),
  constraint idiomas_nome_preenchido check (btrim(nome) <> '')
);

comment on table public.idiomas is
  'Idiomas atendidos e as suas marcas (orçamento, contagem de palavras, par raro, TJ). Uma linha "Chinês"; Mandarim não existe.';

create trigger idiomas_atualizado_em
before update on public.idiomas
for each row execute function public.tocar_atualizado_em();

-- Os 40 idiomas do protótipo (IDIOMAS, l. 365) sem "Mandarim" (a importação converte em Chinês, bug 17).
-- Ordem: os quatro mais comuns primeiro, depois alfabética, como o protótipo.
insert into public.idiomas (codigo, nome, sigla, ordem, mais_comum, alfabeto_latino,
                            conta_palavras, orca_interno, raro_juramentada, raro_simples, exige_tj)
select
  v.codigo, v.nome, v.sigla, v.ordem, v.ordem <= 4,
  v.codigo not in ('zh', 'ja', 'ko', 'ar', 'he', 'fa', 'ru', 'uk', 'bg', 'el', 'th', 'sr'),  -- NLAT
  v.codigo in ('pt', 'en', 'es', 'fr', 'it', 'de'),                                          -- PAL_CONTA
  v.codigo in ('pt', 'en', 'es', 'fr'),                                                      -- LINT
  v.codigo not in ('pt', 'en', 'es', 'fr', 'it'),                                            -- CASA5
  v.codigo not in ('pt', 'en', 'es', 'fr', 'it'),                                            -- CASA5
  v.codigo in ('en', 'es', 'fr')                                                             -- tjReq
from (values
  ('en',  'Inglês',           'EN', 1),
  ('pt',  'Português',        'PT', 2),
  ('es',  'Espanhol',         'ES', 3),
  ('fr',  'Francês',          'FR', 4),
  ('de',  'Alemão',           'DE', 10),
  ('ar',  'Árabe',            'AR', 11),
  ('bg',  'Búlgaro',          null, 12),
  ('ca',  'Catalão',          null, 13),
  ('zh',  'Chinês',           'ZH', 14),
  ('ko',  'Coreano',          'KO', 15),
  ('ht',  'Crioulo haitiano', null, 16),
  ('hr',  'Croata',           null, 17),
  ('da',  'Dinamarquês',      null, 18),
  ('sk',  'Eslovaco',         null, 19),
  ('sl',  'Esloveno',         null, 20),
  ('et',  'Estoniano',        null, 21),
  ('fil', 'Filipino',         null, 22),
  ('fi',  'Finlandês',        null, 23),
  ('el',  'Grego',            'EL', 24),
  ('he',  'Hebraico',         'HE', 25),
  ('nl',  'Holandês',         'NL', 26),
  ('hu',  'Húngaro',          null, 27),
  ('id',  'Indonésio',        null, 28),
  ('it',  'Italiano',         'IT', 29),
  ('ja',  'Japonês',          'JA', 30),
  ('la',  'Latim',            null, 31),
  ('lv',  'Letão',            null, 32),
  ('lt',  'Lituano',          null, 33),
  ('no',  'Norueguês',        null, 34),
  ('fa',  'Persa',            null, 35),
  ('pl',  'Polonês',          'PL', 36),
  ('ro',  'Romeno',           null, 37),
  ('ru',  'Russo',            'RU', 38),
  ('sr',  'Sérvio',           null, 39),
  ('sv',  'Sueco',            'SV', 40),
  ('th',  'Tailandês',        null, 41),
  ('cs',  'Tcheco',           null, 42),
  ('tr',  'Turco',            'TR', 43),
  ('uk',  'Ucraniano',        null, 44),
  ('vi',  'Vietnamita',       null, 45)
) as v (codigo, nome, sigla, ordem);

-- 3. taxas_arquivo (docs/14 §4.9) ---------------------------------------------------------------

create table public.taxas_arquivo (
  idioma_codigo text primary key references public.idiomas (codigo) on update cascade on delete restrict,
  valor         numeric(14,2) not null,
  moeda         public.moeda not null default 'BRL',
  ativo         boolean not null default true,
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  constraint taxas_arquivo_valor check (valor >= 0)
);

comment on table public.taxas_arquivo is
  'Taxa por arquivo da juramentada, por idioma estrangeiro do par com português (TAXA_ARQ do protótipo).';

create trigger taxas_arquivo_atualizado_em
before update on public.taxas_arquivo
for each row execute function public.tocar_atualizado_em();

insert into public.taxas_arquivo (idioma_codigo, valor) values ('en', 12), ('es', 15);

-- 4. formas_pagamento (estrutura da T-18) -------------------------------------------------------

create table public.formas_pagamento (
  codigo         text primary key,
  nome           text not null,
  uso_cliente    boolean not null default true,
  uso_fornecedor boolean not null default false,
  ordem          smallint not null default 100,
  ativo          boolean not null default true,
  criado_em      timestamptz not null default now(),
  atualizado_em  timestamptz not null default now(),
  constraint formas_pagamento_nome_preenchido check (btrim(nome) <> '')
);

comment on table public.formas_pagamento is
  'Formas de pagamento: lista do cliente (FORMAS) e do fornecedor (FPAG). A T-18 acrescenta as do cliente com on conflict.';

create trigger formas_pagamento_atualizado_em
before update on public.formas_pagamento
for each row execute function public.tocar_atualizado_em();

-- As do fornecedor (FPAG). Boleto também é do cliente; a T-18 semeia as demais do cliente.
insert into public.formas_pagamento (codigo, nome, uso_cliente, uso_fornecedor, ordem) values
  ('pix',           'Pix',                   false, true, 1),
  ('transferencia', 'Transferência bancária', false, true, 2),
  ('boleto',        'Boleto',                true,  true, 3),
  ('deposito',      'Depósito',              false, true, 4),
  ('outro',         'Outro',                 false, true, 5)
on conflict (codigo) do update set uso_fornecedor = true;

-- 5. Permissões ----------------------------------------------------------------------------------

alter table public.idiomas enable row level security;
alter table public.taxas_arquivo enable row level security;
alter table public.formas_pagamento enable row level security;

-- Todos os logados leem (listas de seleção); só a coordenação grava; ninguém apaga.
create policy idiomas_leitura on public.idiomas
for select to authenticated using (public.perfil_atual() is not null);
create policy idiomas_insercao on public.idiomas
for insert to authenticated with check (public.eh_coordenacao());
create policy idiomas_alteracao on public.idiomas
for update to authenticated using (public.eh_coordenacao()) with check (public.eh_coordenacao());

create policy taxas_arquivo_leitura on public.taxas_arquivo
for select to authenticated using (public.perfil_atual() is not null);
create policy taxas_arquivo_insercao on public.taxas_arquivo
for insert to authenticated with check (public.eh_coordenacao());
create policy taxas_arquivo_alteracao on public.taxas_arquivo
for update to authenticated using (public.eh_coordenacao()) with check (public.eh_coordenacao());

create policy formas_pagamento_leitura on public.formas_pagamento
for select to authenticated using (public.perfil_atual() is not null);
create policy formas_pagamento_insercao on public.formas_pagamento
for insert to authenticated with check (public.eh_coordenacao());
create policy formas_pagamento_alteracao on public.formas_pagamento
for update to authenticated using (public.eh_coordenacao()) with check (public.eh_coordenacao());

-- Privilégios explícitos (docs/14 §1.8): nada para anon; ninguém apaga, nem a chave de serviço.
revoke all on table public.idiomas, public.taxas_arquivo, public.formas_pagamento
  from public, anon, authenticated, service_role;
grant select, insert, update on table public.idiomas, public.taxas_arquivo, public.formas_pagamento
  to authenticated, service_role;

-- 6. Auditoria (T-15) ----------------------------------------------------------------------------
select public.ativar_auditoria('public.idiomas', 'codigo');
select public.ativar_auditoria('public.taxas_arquivo', 'idioma_codigo');
select public.ativar_auditoria('public.formas_pagamento', 'codigo');
