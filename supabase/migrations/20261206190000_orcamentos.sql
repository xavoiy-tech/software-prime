-- T-51 (N-19) — Banco do orçamento: 9 tabelas, parâmetros da Fase 2, número no primeiro salvamento e permissões.
-- Regras: AGENTS.md (regras 3, 4, 5, 7 e 10), docs/14 §1, §5, §11 e §12, gestao/tarefas/T-51.md (Plano §2).
-- A gravação do orçamento inteiro (salvar_orcamento) fica na migração seguinte, 20261206190100.
--
-- Quem grava o quê (D1): no cabeçalho `orcamentos` o app insere e altera só as colunas editáveis (grant por
-- coluna); os marcos (número, enviado, arquivado, documento final, valor revisto, mínimo) só por funções
-- security definer (T-52, N-27, N-31). As 8 tabelas filhas só se gravam por salvar_orcamento. Ninguém apaga
-- pelo app; a única exceção (R13) é a remoção de partes dentro de salvar_orcamento, antes da aprovação.
--
-- Moeda (D2): toda linha com valor tem `moeda`, igual à do orçamento, garantida por chave estrangeira composta
-- (pai_id, moeda) -> pai(id, moeda) com `on update cascade` em cadeia: trocar a moeda do orçamento muda a de
-- todas as filhas. A cotação guarda a moeda do fornecedor (`fornecedor_moeda`), que os intérpretes seguem.

-- 1. Enums (docs/14 §11) -----------------------------------------------------------------------------

create type public.servico as enum (
  'simples', 'juramentada', 'certificada', 'revisao', 'video', 'transcricao', 'interpretacao', 'apostilamento'
);
create type public.formatacao as enum (
  'nao_aplicavel', 'diagramacao', 'imagens_diagramadas', 'imagens_texto_corrido', 'texto_corrido', 'editoracao'
);
create type public.entrega as enum ('digital', 'fisico');
create type public.extra_tipo as enum ('cdt', 'apostila', 'reconhecimento_firma', 'etiqueta', 'taxa_servico', 'envio');
-- "Sedex" do protótipo vira Correios na importação (R31).
create type public.meio_envio as enum ('correios', 'motoboy');
create type public.legendagem as enum ('srt', 'queimada');
create type public.prazo_tipo as enum ('ideal', 'fatal', 'data');
-- "Excluir orçamento" vira "Descartar" (contrato T-52, item 1).
create type public.motivo_arquivamento as enum ('recusado', 'sem_resposta', 'descartado');

-- 2. configuracao_empresa: parâmetros da Fase 2 (docs/14 §4.13; padrões do protótipo) ----------------

alter table public.configuracao_empresa
  add column acrescimo_cartorio_pct numeric(6,2) not null default 100,
  add column acrescimo_cotacao_pct  numeric(6,2) not null default 100,
  add column folga_fornecedor_du    smallint not null default 3,
  add column folga_prazo_cliente_du smallint not null default 1,
  add column hora_padrao_fatal      time not null default '18:00',
  add column palavras_por_minuto    smallint not null default 160,
  add column laudas_por_dia         smallint not null default 20,
  add column paginas_por_dia        smallint not null default 30,
  add column minutos_por_dia        smallint not null default 5,
  add column sem_resposta_dias      smallint not null default 30,
  add constraint configuracao_empresa_acrescimos check (
    acrescimo_cartorio_pct between 0 and 999.99 and acrescimo_cotacao_pct between 0 and 999.99
  ),
  add constraint configuracao_empresa_folgas check (
    folga_fornecedor_du >= 0 and folga_prazo_cliente_du >= 0 and sem_resposta_dias >= 0
  ),
  add constraint configuracao_empresa_ritmos check (
    palavras_por_minuto >= 1 and laudas_por_dia >= 1 and paginas_por_dia >= 1 and minutos_por_dia >= 1
  );

comment on column public.configuracao_empresa.acrescimo_cartorio_pct is 'Acréscimo padrão dos extras de cartório (100 = 100%).';
comment on column public.configuracao_empresa.acrescimo_cotacao_pct is 'Acréscimo padrão sobre a cotação externa (100 = 100%).';
comment on column public.configuracao_empresa.folga_fornecedor_du is 'Folga em dias úteis sobre o prazo do fornecedor (contradição #4).';
comment on column public.configuracao_empresa.folga_prazo_cliente_du is 'Prazo ao cliente = prazo ideal + esta folga em dias úteis.';

-- A política existente (configuracao_empresa_alteracao) já limita a alteração à coordenação.
grant update (acrescimo_cartorio_pct, acrescimo_cotacao_pct, folga_fornecedor_du, folga_prazo_cliente_du,
              hora_padrao_fatal, palavras_por_minuto, laudas_por_dia, paginas_por_dia, minutos_por_dia,
              sem_resposta_dias)
  on table public.configuracao_empresa to authenticated;

-- 3. Auxiliar: o orçamento já virou job? (D10) ---------------------------------------------------------
-- Aqui não existe job (T-32 D-01): devolve sempre falso. A N-28 (T-60) redefine com `create or replace`
-- olhando `jobs` (aprovação não desfeita); a T-52 reaproveita, não recria. `execute` para authenticated porque
-- a política de alteração do cabeçalho a chama com o papel de quem está logado; devolve só verdadeiro/falso.

create function public.orcamento_tem_job(p_orcamento_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  -- A N-28 redefine olhando jobs (p_orcamento_id); a T-52 reaproveita.
  select false
$$;

revoke execute on function public.orcamento_tem_job(uuid) from public, anon;
grant execute on function public.orcamento_tem_job(uuid) to authenticated;

-- 4. orcamentos (cabeçalho; docs/14 §5) ---------------------------------------------------------------

create table public.orcamentos (
  id                     uuid primary key default gen_random_uuid(),
  numero                 integer unique,                       -- dado pelo gatilho no primeiro salvamento
  numero_legado          text unique,                          -- orçamentos antigos com "U"
  cliente_id             uuid not null references public.clientes (id) on delete restrict,
  solicitante_id         uuid references public.cliente_solicitantes (id) on delete restrict,
  solicitante_nome       text,                                 -- nome digitado sem cadastro
  consultor_id           uuid references public.pessoas (id) on delete restrict,
  coordenador_id         uuid references public.pessoas (id) on delete restrict,
  canal                  text,                                 -- sem tela por ora (G-8 provisório)
  recebido_em            date not null default (now() at time zone 'America/Sao_Paulo')::date,
  moeda                  public.moeda not null default 'BRL',
  mesmo_servico_e_par    boolean,                              -- nulo = pergunta ainda não respondida
  com_opcoes             boolean not null default false,       -- "o cliente vai escolher"
  opcoes_mesmos_arquivos boolean not null default true,
  valor_por_arquivo      boolean not null default false,
  urgente                boolean not null default false,
  urgencia_pct           numeric(6,2) not null default 0,
  desconto_tipo          public.tipo_valor not null default 'pct',
  desconto_pct           numeric(6,2),
  desconto_valor         numeric(14,2),
  bv_tipo                public.tipo_valor not null default 'pct',
  bv_valor               numeric(14,2),                        -- nulo = sem B.V.; % ou valor, conforme bv_tipo
  valor_minimo           numeric(14,2),                        -- nulo até a aprovação (N-31 congela)
  dispensa_minimo        boolean not null default false,
  total_manual           numeric(14,2),                        -- total digitado (D4)
  condicao_pagamento     text references public.condicoes_pagamento (codigo) on update cascade on delete restrict,
  condicao_dias          integer,
  condicao_texto         text,
  documento_fiscal       public.documento_fiscal not null default 'nf',
  forma_pagamento        text references public.formas_pagamento (codigo) on update cascade on delete restrict,
  prazo_tipo             public.prazo_tipo,
  prazo                  date,
  prazo_hora             time,                                 -- só fatal/data; nulo = sem horário definido
  prazo_dias             smallint,
  prazo_cliente          date,
  prazo_cliente_dias     smallint,
  prazo_manual           boolean not null default false,
  previa                 boolean not null default false,
  documento_final_em     timestamptz,                          -- só a função da N-27 grava
  valor_revisto_de       numeric(14,2),
  valor_revisto_para     numeric(14,2),
  valor_revisto_em       timestamptz,
  obs                    text,
  obs_faturamento        text,
  enviado_em             timestamptz,                          -- só as funções da T-52 (e a da N-27) gravam
  arquivado_em           timestamptz,                          -- só a T-52 grava
  motivo_arquivamento    public.motivo_arquivamento,
  id_legado              text unique,
  origem                 public.origem_registro not null default 'sistema',
  criado_por             uuid default public.pessoa_atual_id() references public.pessoas (id) on delete restrict,
  criado_em              timestamptz not null default now(),
  atualizado_em          timestamptz not null default now(),
  constraint orcamentos_id_moeda unique (id, moeda),
  constraint orcamentos_numero_ou_legado check (numero is not null or numero_legado is not null),
  constraint orcamentos_numero_valido check (numero is null or numero > 0),
  constraint orcamentos_numero_legado_preenchido check (numero_legado is null or btrim(numero_legado) <> ''),
  constraint orcamentos_solicitante_nome check (solicitante_nome is null or btrim(solicitante_nome) <> ''),
  constraint orcamentos_urgencia check (urgencia_pct between 0 and 999.99),
  constraint orcamentos_desconto_pct check (desconto_pct is null or desconto_pct between 0 and 100),
  constraint orcamentos_desconto_valor check (desconto_valor is null or desconto_valor >= 0),
  constraint orcamentos_bv_valor check (
    bv_valor is null or (bv_valor >= 0 and (bv_tipo = 'valor' or bv_valor <= 100))
  ),
  constraint orcamentos_valor_minimo check (valor_minimo is null or valor_minimo >= 0),
  constraint orcamentos_total_manual check (total_manual is null or total_manual >= 0),
  constraint orcamentos_condicao_dias check (condicao_dias is null or condicao_dias >= 0),
  constraint orcamentos_condicao_texto check (condicao_texto is null or condicao_pagamento = 'outro'),
  constraint orcamentos_prazo_hora check (prazo_hora is null or prazo_tipo in ('fatal', 'data')),
  constraint orcamentos_prazo_dias check (
    (prazo_dias is null or prazo_dias >= 0) and (prazo_cliente_dias is null or prazo_cliente_dias >= 0)
  ),
  constraint orcamentos_valor_revisto check (
    (valor_revisto_de is null and valor_revisto_para is null and valor_revisto_em is null)
    or (valor_revisto_de is not null and valor_revisto_para is not null and valor_revisto_em is not null
        and valor_revisto_de >= 0 and valor_revisto_para >= 0)
  ),
  constraint orcamentos_arquivamento check ((arquivado_em is null) = (motivo_arquivamento is null))
);

comment on table public.orcamentos is
  'Cabeçalho do orçamento. Número pelo gatilho no primeiro salvamento; status calculado em src/domain. '
  'Nunca se apaga: arquivar (com motivo) é função da T-52.';
comment on column public.orcamentos.numero is 'Dado por proximo_numero(''orcamento'') no primeiro salvamento; não muda depois.';
comment on column public.orcamentos.valor_minimo is 'Mínimo do cliente congelado na aprovação (N-31); nulo enquanto é orçamento (lido do cadastro).';

create index orcamentos_cliente on public.orcamentos (cliente_id);
create index orcamentos_consultor on public.orcamentos (consultor_id);
create index orcamentos_arquivado on public.orcamentos (arquivado_em);
create index orcamentos_enviado on public.orcamentos (enviado_em);

-- 5. orcamento_opcoes (≥ 1 quando há itens; docs/14 §5) ------------------------------------------------

create table public.orcamento_opcoes (
  id                 uuid primary key default gen_random_uuid(),
  orcamento_id       uuid not null,
  moeda              public.moeda not null,
  numero             smallint not null,
  total_sistema      numeric(14,2),                            -- total calculado da opção (D3)
  prazo_dias         smallint,
  prazo              date,
  prazo_cliente_dias smallint,
  prazo_manual       boolean not null default false,
  criado_em          timestamptz not null default now(),
  atualizado_em      timestamptz not null default now(),
  constraint orcamento_opcoes_orcamento foreign key (orcamento_id, moeda)
    references public.orcamentos (id, moeda) on update cascade on delete restrict,
  constraint orcamento_opcoes_id_moeda unique (id, moeda),
  -- Adiada: a gravação renumera as opções (ligar e desligar opções) sem colidir no meio do caminho.
  constraint orcamento_opcoes_numero_unico unique (orcamento_id, numero) deferrable initially deferred,
  constraint orcamento_opcoes_numero check (numero >= 1),
  constraint orcamento_opcoes_total check (total_sistema is null or total_sistema >= 0),
  constraint orcamento_opcoes_prazo_dias check (
    (prazo_dias is null or prazo_dias >= 0) and (prazo_cliente_dias is null or prazo_cliente_dias >= 0)
  )
);

comment on table public.orcamento_opcoes is
  'Opções do orçamento. Sem opções = 1 opção com todos os itens; com opções ativas, cada item é uma opção.';

create index orcamento_opcoes_orcamento on public.orcamento_opcoes (orcamento_id);

-- 6. orcamento_itens (blocos de serviço) ---------------------------------------------------------------

create table public.orcamento_itens (
  id                        uuid primary key default gen_random_uuid(),
  opcao_id                  uuid not null,
  moeda                     public.moeda not null,
  ordem                     smallint not null,
  servico                   public.servico not null,
  idioma_origem             text references public.idiomas (codigo) on update cascade on delete restrict,
  item_origem_de_id         uuid references public.orcamento_itens (id) on delete restrict,  -- "+ idioma" de origem
  dupla_grupo               uuid,
  dupla_etapa               smallint,
  dupla_direta              boolean not null default false,
  mesmo_arquivo_anterior    boolean not null default false,
  palavras                  integer,
  quantidade_arquivos       integer,
  unidade                   public.unidade not null default 'palavra',
  quantidade_manual         numeric(12,2),
  preco_sugerido            numeric(14,4),
  unidade_video             public.unidade not null default 'lauda',
  videos_duracao_seg        integer[] not null default '{}',   -- duração de cada vídeo (nulo = sem duração)
  formatacao                public.formatacao,
  formatacao_preco_unitario numeric(14,4),
  formatacao_todos_arquivos boolean not null default true,
  formatacao_qtd_arquivos   integer,
  formatacao_conferida      boolean not null default false,
  paginas                   integer,
  imagens                   integer,
  paginas_parciais          boolean not null default false,
  entrega                   public.entrega,
  sem_taxa_arquivo          boolean not null default false,
  legenda                   boolean not null default false,
  legendagem                public.legendagem,
  legenda_antes             boolean not null default false,
  minutos_legenda           numeric(8,2),
  criado_em                 timestamptz not null default now(),
  atualizado_em             timestamptz not null default now(),
  constraint orcamento_itens_opcao foreign key (opcao_id, moeda)
    references public.orcamento_opcoes (id, moeda) on update cascade on delete restrict,
  constraint orcamento_itens_id_moeda unique (id, moeda),
  constraint orcamento_itens_ordem check (ordem >= 0),
  constraint orcamento_itens_origem_propria check (item_origem_de_id <> id),
  constraint orcamento_itens_dupla check (
    (dupla_grupo is null and dupla_etapa is null) or (dupla_grupo is not null and dupla_etapa in (1, 2))
  ),
  -- "Mesmo arquivo do bloco anterior" nunca em juramentada; a etapa 2 da dupla se liga pelo grupo (R25).
  constraint orcamento_itens_mesmo_arquivo check (not (mesmo_arquivo_anterior and servico = 'juramentada')),
  constraint orcamento_itens_quantidades check (
    (palavras is null or palavras >= 0) and (quantidade_arquivos is null or quantidade_arquivos >= 0)
    and (paginas is null or paginas >= 0) and (imagens is null or imagens >= 0)
    and (formatacao_qtd_arquivos is null or formatacao_qtd_arquivos >= 0)
    and (quantidade_manual is null or quantidade_manual >= 0)
    and (minutos_legenda is null or minutos_legenda >= 0)
  ),
  constraint orcamento_itens_precos check (
    (preco_sugerido is null or preco_sugerido >= 0)
    and (formatacao_preco_unitario is null or formatacao_preco_unitario >= 0)
  ),
  constraint orcamento_itens_unidade_video check (unidade_video in ('lauda', 'palavra')),
  constraint orcamento_itens_videos check (0 <= all (videos_duracao_seg)),
  constraint orcamento_itens_entrega check (entrega is null or servico = 'juramentada'),
  constraint orcamento_itens_legendagem check (legendagem is null or legenda)
);

comment on table public.orcamento_itens is
  'Blocos de serviço do orçamento; o mesmo registro é usado pelo job (sem cópia). Subtotais são calculados.';
comment on column public.orcamento_itens.dupla_grupo is 'Versão dupla: as etapas 1 e 2 têm o mesmo grupo.';

create index orcamento_itens_opcao on public.orcamento_itens (opcao_id);
create index orcamento_itens_origem_de on public.orcamento_itens (item_origem_de_id);

-- 7. orcamento_item_destinos (preço e cotação por destino) --------------------------------------------

create table public.orcamento_item_destinos (
  id                   uuid primary key default gen_random_uuid(),
  item_id              uuid not null,
  moeda                public.moeda not null,                  -- a do orçamento (preços e valor ao cliente)
  ordem                smallint not null,
  idioma_destino       text references public.idiomas (codigo) on update cascade on delete restrict,
  preco_unitario       numeric(14,4),
  preco_video          numeric(14,4),
  preco_legenda_minuto numeric(14,4),
  -- Cotação (D6): existe se e só se fornecedor_moeda está preenchida.
  fornecedor_id        uuid references public.pessoas (id) on delete restrict,
  fornecedor_valor     numeric(14,2),                          -- na moeda do fornecedor
  fornecedor_moeda     public.moeda,
  fornecedor_prazo_du  smallint,
  acrescimo_pct        numeric(6,2),                           -- nulo = padrão da configuração
  valor_cliente_manual numeric(14,2),                          -- na moeda do orçamento (R23)
  estimada             boolean not null default false,
  criado_em            timestamptz not null default now(),
  atualizado_em        timestamptz not null default now(),
  constraint orcamento_item_destinos_item foreign key (item_id, moeda)
    references public.orcamento_itens (id, moeda) on update cascade on delete restrict,
  constraint orcamento_item_destinos_id_fornecedor_moeda unique (id, fornecedor_moeda),
  constraint orcamento_item_destinos_ordem check (ordem >= 0),
  constraint orcamento_item_destinos_precos check (
    (preco_unitario is null or preco_unitario >= 0) and (preco_video is null or preco_video >= 0)
    and (preco_legenda_minuto is null or preco_legenda_minuto >= 0)
  ),
  constraint orcamento_item_destinos_cotacao_valores check (
    (fornecedor_valor is null or fornecedor_valor >= 0)
    and (fornecedor_prazo_du is null or fornecedor_prazo_du >= 0)
    and (acrescimo_pct is null or acrescimo_pct between 0 and 999.99)
    and (valor_cliente_manual is null or valor_cliente_manual >= 0)
  ),
  constraint orcamento_item_destinos_sem_cotacao check (
    fornecedor_moeda is not null
    or (fornecedor_id is null and fornecedor_valor is null and fornecedor_prazo_du is null
        and acrescimo_pct is null and valor_cliente_manual is null and not estimada)
  )
);

comment on table public.orcamento_item_destinos is
  'Destinos do item com preço e cotação. A cotação tem a moeda própria do fornecedor (fornecedor_moeda).';

create index orcamento_item_destinos_item on public.orcamento_item_destinos (item_id);
create index orcamento_item_destinos_fornecedor on public.orcamento_item_destinos (fornecedor_id);

-- 8. orcamento_destino_profissionais (intérpretes; R17, D7) -------------------------------------------

create table public.orcamento_destino_profissionais (
  id            uuid primary key default gen_random_uuid(),
  destino_id    uuid not null,
  moeda         public.moeda not null,                         -- a do fornecedor do destino
  ordem         smallint not null,
  pessoa_id     uuid references public.pessoas (id) on delete restrict,  -- nulo até escolher
  valor         numeric(14,2),                                 -- nulo = sem valor
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  constraint orcamento_destino_profissionais_destino foreign key (destino_id, moeda)
    references public.orcamento_item_destinos (id, fornecedor_moeda) on update cascade on delete restrict,
  constraint orcamento_destino_profissionais_ordem check (ordem >= 0),
  constraint orcamento_destino_profissionais_valor check (valor is null or valor >= 0)
);

comment on table public.orcamento_destino_profissionais is
  'Intérpretes de um destino de interpretação, cada um com valor; o valor do fornecedor é a soma deles.';

create index orcamento_destino_profissionais_destino on public.orcamento_destino_profissionais (destino_id);
create index orcamento_destino_profissionais_pessoa on public.orcamento_destino_profissionais (pessoa_id);

-- 9. orcamento_item_arquivos (R19) ---------------------------------------------------------------------

create table public.orcamento_item_arquivos (
  id              uuid primary key default gen_random_uuid(),
  item_id         uuid not null references public.orcamento_itens (id) on delete restrict,
  ordem           smallint not null,
  nome            text,
  paginas         integer,
  imagens         integer,
  palavras        integer,                                     -- digitadas pela pessoa
  palavras_word   integer,                                     -- contadas no Word
  duracao_seg     integer,
  digitalizado    boolean,                                     -- nulo = desconhecido
  selecao_paginas text,                                        -- "1-3, 6"
  criado_em       timestamptz not null default now(),
  atualizado_em   timestamptz not null default now(),
  constraint orcamento_item_arquivos_ordem check (ordem >= 0),
  constraint orcamento_item_arquivos_nome check (nome is null or btrim(nome) <> ''),
  constraint orcamento_item_arquivos_quantidades check (
    (paginas is null or paginas >= 0) and (imagens is null or imagens >= 0)
    and (palavras is null or palavras >= 0) and (palavras_word is null or palavras_word >= 0)
    and (duracao_seg is null or duracao_seg >= 0)
  )
);

comment on table public.orcamento_item_arquivos is 'Arquivos do cliente em cada item; o mesmo registro é usado pelo job.';

create index orcamento_item_arquivos_item on public.orcamento_item_arquivos (item_id);

-- 10. orcamento_item_extras (R22) ----------------------------------------------------------------------

create table public.orcamento_item_extras (
  id            uuid primary key default gen_random_uuid(),
  item_id       uuid not null,
  moeda         public.moeda not null,
  tipo          public.extra_tipo not null,
  quantidade    integer,                                       -- só apostilamento avulso: nº de apostilas
  valor         numeric(14,2),                                 -- apostila/reconhecimento: por unidade (nulo = padrão)
  acrescimo_pct numeric(6,2),                                  -- nulo = padrão da configuração
  dias_uteis    smallint,                                      -- "+ dias úteis"
  meio_envio    public.meio_envio,
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  constraint orcamento_item_extras_item foreign key (item_id, moeda)
    references public.orcamento_itens (id, moeda) on update cascade on delete restrict,
  constraint orcamento_item_extras_tipo_unico unique (item_id, tipo),
  constraint orcamento_item_extras_valores check (
    (quantidade is null or quantidade >= 0) and (valor is null or valor >= 0)
    and (acrescimo_pct is null or acrescimo_pct between 0 and 999.99)
    and (dias_uteis is null or dias_uteis >= 0)
  ),
  constraint orcamento_item_extras_meio_envio check (meio_envio is null or tipo = 'envio')
);

comment on table public.orcamento_item_extras is
  'Extras do item (CDT, apostila, reconhecimento, etiqueta, taxa de serviço, envio). O apostilamento avulso '
  'usa as linhas apostila e taxa_servico.';

-- 11. orcamento_item_eventos (interpretação; R30) ------------------------------------------------------

create table public.orcamento_item_eventos (
  id            uuid primary key default gen_random_uuid(),
  item_id       uuid not null references public.orcamento_itens (id) on delete restrict,
  ordem         smallint not null,
  data          date,
  inicio        time,
  fim           time,
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  constraint orcamento_item_eventos_ordem check (ordem >= 0)
);

comment on table public.orcamento_item_eventos is 'Dias do evento de interpretação (data, início e fim; rascunho aceita vazios).';

create index orcamento_item_eventos_item on public.orcamento_item_eventos (item_id);

-- 12. orcamento_item_paginas_previstas (prévia; R16) ---------------------------------------------------

create table public.orcamento_item_paginas_previstas (
  id            uuid primary key default gen_random_uuid(),
  item_id       uuid not null references public.orcamento_itens (id) on delete restrict,
  ordem         smallint not null,
  descricao     text,
  paginas       integer,
  palavras      integer,
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  constraint orcamento_item_paginas_previstas_ordem check (ordem >= 0),
  constraint orcamento_item_paginas_previstas_quantidades check (
    (paginas is null or paginas >= 0) and (palavras is null or palavras >= 0)
  )
);

comment on table public.orcamento_item_paginas_previstas is
  'Páginas previstas da prévia (ainda não recebidas); entram no valor do item.';

create index orcamento_item_paginas_previstas_item on public.orcamento_item_paginas_previstas (item_id);

-- 13. Gatilhos -----------------------------------------------------------------------------------------

create trigger orcamentos_atualizado_em before update on public.orcamentos
for each row execute function public.tocar_atualizado_em();
create trigger orcamento_opcoes_atualizado_em before update on public.orcamento_opcoes
for each row execute function public.tocar_atualizado_em();
create trigger orcamento_itens_atualizado_em before update on public.orcamento_itens
for each row execute function public.tocar_atualizado_em();
create trigger orcamento_item_destinos_atualizado_em before update on public.orcamento_item_destinos
for each row execute function public.tocar_atualizado_em();
create trigger orcamento_destino_profissionais_atualizado_em before update on public.orcamento_destino_profissionais
for each row execute function public.tocar_atualizado_em();
create trigger orcamento_item_arquivos_atualizado_em before update on public.orcamento_item_arquivos
for each row execute function public.tocar_atualizado_em();
create trigger orcamento_item_extras_atualizado_em before update on public.orcamento_item_extras
for each row execute function public.tocar_atualizado_em();
create trigger orcamento_item_eventos_atualizado_em before update on public.orcamento_item_eventos
for each row execute function public.tocar_atualizado_em();
create trigger orcamento_item_paginas_previstas_atualizado_em before update on public.orcamento_item_paginas_previstas
for each row execute function public.tocar_atualizado_em();

-- Número no primeiro salvamento (contrato da T-42 §7). security definer: o app não executa proximo_numero.
-- Importação com número (ou número legado) não consome o contador. Quem não pode gravar orçamento não gera
-- número: o gatilho deixa passar e a política de inserção recusa (42501), sem tocar no contador.
create function public.orcamentos_numero() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.numero is null and new.numero_legado is null then
    if auth.uid() is not null and not public.tem_perfil('{coordenacao,comercial}') then
      return new;
    end if;
    new.numero := public.proximo_numero('orcamento');
  end if;
  return new;
end $$;

create trigger orcamentos_numero before insert on public.orcamentos
for each row execute function public.orcamentos_numero();

-- Identidade do orçamento não muda depois de criada. id_legado só de vazio para preenchido (importação e
-- dados de teste marcam depois de salvar).
create function public.orcamentos_protege() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.numero is distinct from old.numero or new.numero_legado is distinct from old.numero_legado then
    raise exception 'O número do orçamento não pode ser alterado.';
  end if;
  if new.origem is distinct from old.origem or new.criado_em is distinct from old.criado_em
     or new.criado_por is distinct from old.criado_por then
    raise exception 'A origem e a criação do orçamento não podem ser alteradas.';
  end if;
  if old.id_legado is not null and new.id_legado is distinct from old.id_legado then
    raise exception 'A identificação de importação do orçamento não pode ser alterada.';
  end if;
  return new;
end $$;

create trigger orcamentos_protege before update on public.orcamentos
for each row execute function public.orcamentos_protege();

revoke all on function public.orcamentos_numero() from public, anon, authenticated, service_role;
revoke all on function public.orcamentos_protege() from public, anon, authenticated, service_role;

-- 14. Permissões (D1; docs/14 §1.8 e §3) ---------------------------------------------------------------

alter table public.orcamentos enable row level security;
alter table public.orcamento_opcoes enable row level security;
alter table public.orcamento_itens enable row level security;
alter table public.orcamento_item_destinos enable row level security;
alter table public.orcamento_destino_profissionais enable row level security;
alter table public.orcamento_item_arquivos enable row level security;
alter table public.orcamento_item_extras enable row level security;
alter table public.orcamento_item_eventos enable row level security;
alter table public.orcamento_item_paginas_previstas enable row level security;

-- Leitura: coordenação, comercial e financeiro. Executor e sem login não leem nada do orçamento.
create policy orcamentos_leitura on public.orcamentos
for select to authenticated
using (public.tem_perfil(array['coordenacao', 'comercial', 'financeiro']::public.perfil[]));
create policy orcamento_opcoes_leitura on public.orcamento_opcoes
for select to authenticated
using (public.tem_perfil(array['coordenacao', 'comercial', 'financeiro']::public.perfil[]));
create policy orcamento_itens_leitura on public.orcamento_itens
for select to authenticated
using (public.tem_perfil(array['coordenacao', 'comercial', 'financeiro']::public.perfil[]));
create policy orcamento_item_destinos_leitura on public.orcamento_item_destinos
for select to authenticated
using (public.tem_perfil(array['coordenacao', 'comercial', 'financeiro']::public.perfil[]));
create policy orcamento_destino_profissionais_leitura on public.orcamento_destino_profissionais
for select to authenticated
using (public.tem_perfil(array['coordenacao', 'comercial', 'financeiro']::public.perfil[]));
create policy orcamento_item_arquivos_leitura on public.orcamento_item_arquivos
for select to authenticated
using (public.tem_perfil(array['coordenacao', 'comercial', 'financeiro']::public.perfil[]));
create policy orcamento_item_extras_leitura on public.orcamento_item_extras
for select to authenticated
using (public.tem_perfil(array['coordenacao', 'comercial', 'financeiro']::public.perfil[]));
create policy orcamento_item_eventos_leitura on public.orcamento_item_eventos
for select to authenticated
using (public.tem_perfil(array['coordenacao', 'comercial', 'financeiro']::public.perfil[]));
create policy orcamento_item_paginas_previstas_leitura on public.orcamento_item_paginas_previstas
for select to authenticated
using (public.tem_perfil(array['coordenacao', 'comercial', 'financeiro']::public.perfil[]));

-- Gravação direta só no cabeçalho (caminho da T-52: reservar número, cadastros pendentes). Depois de
-- aprovado, só a coordenação altera (R9). As filhas não têm política de gravação: só salvar_orcamento.
create policy orcamentos_insercao on public.orcamentos
for insert to authenticated
with check (public.tem_perfil('{coordenacao,comercial}'));
create policy orcamentos_alteracao on public.orcamentos
for update to authenticated
using (public.tem_perfil('{coordenacao,comercial}') and (not public.orcamento_tem_job(id) or public.eh_coordenacao()))
with check (public.tem_perfil('{coordenacao,comercial}') and (not public.orcamento_tem_job(id) or public.eh_coordenacao()));

-- Privilégios explícitos: nada para anon; ninguém apaga, nem a chave de serviço (importação da Fase 7).
revoke all on table
  public.orcamentos, public.orcamento_opcoes, public.orcamento_itens, public.orcamento_item_destinos,
  public.orcamento_destino_profissionais, public.orcamento_item_arquivos, public.orcamento_item_extras,
  public.orcamento_item_eventos, public.orcamento_item_paginas_previstas
  from public, anon, authenticated, service_role;
grant select on table
  public.orcamentos, public.orcamento_opcoes, public.orcamento_itens, public.orcamento_item_destinos,
  public.orcamento_destino_profissionais, public.orcamento_item_arquivos, public.orcamento_item_extras,
  public.orcamento_item_eventos, public.orcamento_item_paginas_previstas
  to authenticated;
grant select, insert, update on table
  public.orcamentos, public.orcamento_opcoes, public.orcamento_itens, public.orcamento_item_destinos,
  public.orcamento_destino_profissionais, public.orcamento_item_arquivos, public.orcamento_item_extras,
  public.orcamento_item_eventos, public.orcamento_item_paginas_previstas
  to service_role;

-- Cabeçalho: o app insere e altera só as colunas editáveis (contrato T-52, item 2). Fora: id, numero,
-- numero_legado, valor_minimo, enviado_em, arquivado_em, motivo_arquivamento, documento_final_em,
-- valor_revisto_de/para/em, id_legado, origem, criado_por, criado_em, atualizado_em.
grant insert (
  cliente_id, solicitante_id, solicitante_nome, consultor_id, coordenador_id, canal, recebido_em, moeda,
  mesmo_servico_e_par, com_opcoes, opcoes_mesmos_arquivos, valor_por_arquivo, urgente, urgencia_pct,
  desconto_tipo, desconto_pct, desconto_valor, bv_tipo, bv_valor, dispensa_minimo, total_manual,
  condicao_pagamento, condicao_dias, condicao_texto, documento_fiscal, forma_pagamento, prazo_tipo, prazo,
  prazo_hora, prazo_dias, prazo_cliente, prazo_cliente_dias, prazo_manual, previa, obs, obs_faturamento
), update (
  cliente_id, solicitante_id, solicitante_nome, consultor_id, coordenador_id, canal, recebido_em, moeda,
  mesmo_servico_e_par, com_opcoes, opcoes_mesmos_arquivos, valor_por_arquivo, urgente, urgencia_pct,
  desconto_tipo, desconto_pct, desconto_valor, bv_tipo, bv_valor, dispensa_minimo, total_manual,
  condicao_pagamento, condicao_dias, condicao_texto, documento_fiscal, forma_pagamento, prazo_tipo, prazo,
  prazo_hora, prazo_dias, prazo_cliente, prazo_cliente_dias, prazo_manual, previa, obs, obs_faturamento
) on table public.orcamentos to authenticated;

-- 15. Auditoria (T-15): todas com valores (nenhuma é sensível); a remoção guarda a linha inteira ---------

select public.ativar_auditoria('public.orcamentos');
select public.ativar_auditoria('public.orcamento_opcoes');
select public.ativar_auditoria('public.orcamento_itens');
select public.ativar_auditoria('public.orcamento_item_destinos');
select public.ativar_auditoria('public.orcamento_destino_profissionais');
select public.ativar_auditoria('public.orcamento_item_arquivos');
select public.ativar_auditoria('public.orcamento_item_extras');
select public.ativar_auditoria('public.orcamento_item_eventos');
select public.ativar_auditoria('public.orcamento_item_paginas_previstas');
