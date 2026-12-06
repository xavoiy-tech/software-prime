-- T-60 (N-28) — Banco do job: jobs, etapas, parciais, partes, arquivos da parte, palavras por arquivo e eventos
-- de trabalho. Regras: AGENTS.md (regras 3, 4, 5, 7 e 10), docs/05, docs/03, docs/14 §1, §6, §7, §11 e §14,
-- gestao/tarefas/T-60.md (R1 a R14, D1 a D12, Plano §2 a §8). Funções da migração seguinte (20261206210100):
-- orcamento_tem_job redefinida, eh_consultor_do_job e job_travar.
--
-- O job guarda só FATOS (D-06): número, opção, marcos, prazos atuais e a cópia congelada do orçamento. Status, ALC,
-- "disponível" e situação financeira são calculados em src/domain (andamento.ts, fila.ts, financeiro.ts).
--
-- Quem grava (D1): NINGUÉM grava direto pelo app. `authenticated` só lê (pela RLS); as mudanças passam pelas
-- funções security definer das próximas tarefas (N-31 aprovar, N-38 alocar, N-40 concluir, N-44 correções, N-46
-- iniciar/pausar…), que conferem perfil, estado e versão (job_travar). A chave de serviço lê, insere e altera
-- (importação da Fase 7 e dados de teste). Ninguém apaga (regra 7), nem a chave de serviço.
--
-- Cancelar a aprovação (decisão do gerente, Registro da T-60): o job NÃO se apaga e as etapas também não. O job
-- recebe `aprovacao_desfeita_em/_por` e solta o número; cada etapa recebe `desfeita_em/_por` (exclusão lógica,
-- com quem e quando), na mesma transação. A partir daí o orçamento volta a ser editável e deixa de considerar
-- essas etapas: se a pessoa remover do orçamento um item, destino, arquivo ou opção que um job desfeito usava, a
-- ligação do job desfeito vira nula (`on delete set null` só nessas colunas) e a auditoria guarda o valor antigo.
-- Em job ATIVO essa ligação nunca vira nula: os gatilhos recusam (e salvar_orcamento já não remove nada com job).
-- A T-63 (N-31) grava as marcas; aqui só a estrutura e as travas.

-- 1. Enums (docs/14 §11; D4 e D5) ----------------------------------------------------------------------------

-- gerada: aprovação ou importação; manual: incluída pela coordenação (N-45); correcao: TRD de correção do
-- tradutor ("· correção"); rodada: nova REV, EDT ou CONF EDT criada por uma correção ("· 2ª").
create type public.origem_etapa as enum ('gerada', 'manual', 'correcao', 'rodada');
-- reabrir: a conclusão foi desfeita (N-40, reabrir_parte); a tabela é só inserção e não pode perder isso.
create type public.evento_trabalho as enum ('iniciar', 'pausar', 'retomar', 'concluir', 'reabrir');

-- 2. Marcas novas em tipos_etapa (R13; só por migração) ------------------------------------------------------
-- A coordenação continua alterando só nome, cor e ativo (grant por coluna de 20261206120100): nenhum grant novo.
-- Nenhuma sigla fica fixa em regra (AGENTS.md regra 10): etapas.ts e fila.ts recebem estas marcas por parâmetro.

alter table public.tipos_etapa
  add column preparacao        boolean not null default false,
  add column recebe_palavras   boolean not null default false,
  add column conta_como_tarefa boolean not null default false,
  add column mostra_imagens    boolean not null default false;

comment on column public.tipos_etapa.preparacao is
  'Etapa de preparação: criada uma vez por item, sem destino (protótipo PREPC l. 316).';
comment on column public.tipos_etapa.recebe_palavras is
  'Recebe as palavras contadas na preparação (protótipo propagaPal l. 574).';
comment on column public.tipos_etapa.conta_como_tarefa is
  'Na carga do executor conta 1 tarefa, não palavras (protótipo NAOPAL l. 643).';
comment on column public.tipos_etapa.mostra_imagens is
  'A fila mostra a quantidade de imagens do item (protótipo imgsX l. 279, prefixos PR, DGR e EDT).';

update public.tipos_etapa set
  preparacao        = codigo in ('TRN', 'PR JUR', 'PR SIM', 'DGR', 'MM'),
  recebe_palavras   = codigo in ('TRD', 'REV', 'FIN', 'TRN', 'MM', 'REV ORG'),
  conta_como_tarefa = codigo in ('PR JUR', 'PR SIM', 'DGR', 'EDT', 'LEG', 'CERT', 'ASS'),
  mostra_imagens    = codigo in ('PR JUR', 'PR SIM', 'DGR', 'EDT');

-- 3. Chaves auxiliares no orçamento (D7; não mudam dado) -----------------------------------------------------
-- Alvos das chaves estrangeiras compostas: opção do mesmo orçamento, destino e arquivo do mesmo item.

alter table public.orcamento_opcoes add constraint orcamento_opcoes_id_orcamento unique (id, orcamento_id);
alter table public.orcamento_item_destinos add constraint orcamento_item_destinos_id_item unique (id, item_id);
alter table public.orcamento_item_arquivos add constraint orcamento_item_arquivos_id_item unique (id, item_id);

-- 4. jobs (R1, R2, R12) ------------------------------------------------------------------------------------------

create table public.jobs (
  id                          uuid primary key default gen_random_uuid(),
  orcamento_id                uuid not null references public.orcamentos (id) on delete restrict,
  -- Nulo só em job com a aprovação desfeita cuja opção foi depois removida do orçamento.
  opcao_id                    uuid,
  numero                      integer unique,                   -- nulo depois de desfeita a aprovação (§12)
  aprovado_em                 timestamptz not null default now(),
  aprovado_por                uuid references public.pessoas (id) on delete restrict,
  orcamento_aprovado          jsonb,                            -- cópia congelada (ex-orcSnap); formato da N-31
  prazo_tipo                  public.prazo_tipo,
  prazo                       date,                             -- prazo ATUAL (o orçamento guarda o prometido)
  prazo_hora                  time,
  prazo_cliente               date,
  arquivos_renomeados         boolean not null default false,
  pasta_transferida           boolean not null default false,
  documento_final_recebido_em timestamptz,
  valor_revisto_em            timestamptz,
  pronto_em                   timestamptz,
  pronto_por                  uuid references public.pessoas (id) on delete restrict,
  liberado_em                 timestamptz,
  liberado_por                uuid references public.pessoas (id) on delete restrict,
  cancelado_em                timestamptz,
  motivo_cancelamento         text,
  aprovacao_desfeita_em       timestamptz,
  aprovacao_desfeita_por      uuid references public.pessoas (id) on delete restrict,
  imposto_pct                 numeric(6,2),                     -- nulo = padrão da empresa
  previsao_recebimento        date,                             -- só a manual (T-49)
  pedido_compra               text,
  id_legado                   text unique,
  origem                      public.origem_registro not null default 'sistema',
  criado_por                  uuid default public.pessoa_atual_id() references public.pessoas (id) on delete restrict,
  criado_em                   timestamptz not null default now(),
  atualizado_em               timestamptz not null default now(),
  constraint jobs_opcao foreign key (opcao_id, orcamento_id)
    references public.orcamento_opcoes (id, orcamento_id) on delete set null (opcao_id),
  constraint jobs_numero_valido check (numero is null or numero > 0),
  constraint jobs_numero_ou_desfeito check (numero is not null or aprovacao_desfeita_em is not null),
  constraint jobs_opcao_ou_desfeito check (opcao_id is not null or aprovacao_desfeita_em is not null),
  constraint jobs_orcamento_aprovado check (orcamento_aprovado is null or jsonb_typeof(orcamento_aprovado) = 'object'),
  constraint jobs_prazo_hora check (prazo_hora is null or prazo_tipo in ('fatal', 'data')),
  constraint jobs_pronto check (pronto_por is null or pronto_em is not null),
  constraint jobs_liberado check (liberado_por is null or liberado_em is not null),
  constraint jobs_aprovacao_desfeita check (aprovacao_desfeita_por is null or aprovacao_desfeita_em is not null),
  constraint jobs_cancelamento check (
    motivo_cancelamento is null or (cancelado_em is not null and btrim(motivo_cancelamento) <> '')
  ),
  constraint jobs_imposto check (imposto_pct is null or imposto_pct between 0 and 100),
  constraint jobs_pedido_compra check (pedido_compra is null or btrim(pedido_compra) <> '')
);

comment on table public.jobs is
  'Orçamento aprovado. Só fatos: número, opção, marcos, prazos atuais e a cópia congelada do orçamento; status '
  'calculado em src/domain. Um job ativo por orçamento; cancelar a aprovação não apaga (aprovacao_desfeita_em).';
comment on column public.jobs.numero is
  'Dado por proximo_numero(''job'') na aprovação (N-31); vira nulo ao desfazer a aprovação (liberar_numero).';
comment on column public.jobs.orcamento_aprovado is
  'Cópia congelada do orçamento aprovado (ex-orcSnap): tem valores, por isso o executor não lê jobs.';
comment on column public.jobs.aprovado_em is
  'Na importação, a data do protótipo ao meio-dia de São Paulo.';
comment on column public.jobs.valor_revisto_em is
  'D-21; o "de/para" do valor revisto continua no orçamento (valor_revisto_de/para/em).';

-- R2: um job ativo por orçamento (cancelado conta como ativo); serve também a orcamento_tem_job.
create unique index jobs_orcamento_ativo on public.jobs (orcamento_id) where aprovacao_desfeita_em is null;
create index jobs_orcamento on public.jobs (orcamento_id);
create index jobs_opcao on public.jobs (opcao_id);

-- 5. job_etapas (R3, R7, R8) --------------------------------------------------------------------------------------

create table public.job_etapas (
  id               uuid primary key default gen_random_uuid(),
  job_id           uuid not null references public.jobs (id) on delete restrict,
  -- Nulo só em etapa desfeita cujo item foi depois removido do orçamento (cabeçalho deste arquivo).
  item_id          uuid references public.orcamento_itens (id) on delete set null,
  destino_id       uuid,                                        -- nulo na preparação
  cadeia           smallint not null,
  ordem            smallint not null,
  etapa_cod        text not null references public.tipos_etapa (codigo) on update cascade on delete restrict,
  revisao_paralela boolean not null default false,
  revisor_finaliza boolean not null default false,
  com_erros        boolean not null default false,              -- REV/CONF EDT concluída "com erros" (R7)
  rodada           smallint not null default 1,
  origem           public.origem_etapa not null default 'gerada',
  correcao_de_id   uuid references public.job_etapas (id) on delete restrict,
  removida_em      timestamptz,
  desfeita_em      timestamptz,                                 -- aprovação desfeita (decisão do gerente)
  desfeita_por     uuid references public.pessoas (id) on delete restrict,
  criado_por       uuid default public.pessoa_atual_id() references public.pessoas (id) on delete restrict,
  criado_em        timestamptz not null default now(),
  atualizado_em    timestamptz not null default now(),
  constraint job_etapas_destino foreign key (destino_id, item_id)
    references public.orcamento_item_destinos (id, item_id) on delete set null (destino_id),
  constraint job_etapas_item_ou_desfeita check (item_id is not null or desfeita_em is not null),
  constraint job_etapas_cadeia check (cadeia >= 1),
  constraint job_etapas_ordem check (ordem >= 1),
  -- Adiada (D8): mover etapa ↑↓ e encaixar a correção renumeram numa transação só. Inclui as removidas.
  constraint job_etapas_ordem_unica unique (job_id, ordem) deferrable initially deferred,
  constraint job_etapas_rodada check (rodada >= 1),
  constraint job_etapas_correcao check ((origem in ('correcao', 'rodada')) = (correcao_de_id is not null)),
  constraint job_etapas_desfeita check (desfeita_por is null or desfeita_em is not null)
);

comment on table public.job_etapas is
  'Etapas do job, geradas uma vez na aprovação (nunca regeneradas por cima, bug 7). Executor, prazo e andamento '
  'moram nas partes (job_etapa_partes); toda etapa tem ao menos uma parte. Nunca se apagam: removida_em (N-44) '
  'e desfeita_em (aprovação desfeita).';
comment on column public.job_etapas.correcao_de_id is
  'A etapa que pediu a correção (obrigatória em origem correcao e rodada; proibida nas outras).';
comment on column public.job_etapas.desfeita_em is
  'Aprovação do job desfeita: a etapa sai de uso (exclusão lógica), com quem e quando. Não volta.';

create index job_etapas_item on public.job_etapas (item_id);
create index job_etapas_destino on public.job_etapas (destino_id);
create index job_etapas_correcao_de on public.job_etapas (correcao_de_id);

-- 6. job_parciais (R5) ---------------------------------------------------------------------------------------------
-- A parcial pertence a um arquivo do item e é compartilhada pelas etapas que a replicam. Sem unique em numero:
-- parciais refeitas criam linhas novas e as antigas ficam (nada se apaga).

create table public.job_parciais (
  id            uuid primary key default gen_random_uuid(),
  job_id        uuid not null references public.jobs (id) on delete restrict,
  item_id       uuid references public.orcamento_itens (id) on delete set null,   -- nulo só em job desfeito
  arquivo_id    uuid,                                                             -- idem
  numero        smallint not null,
  pagina_de     integer not null,
  pagina_ate    integer not null,
  criado_por    uuid default public.pessoa_atual_id() references public.pessoas (id) on delete restrict,
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  constraint job_parciais_arquivo foreign key (arquivo_id, item_id)
    references public.orcamento_item_arquivos (id, item_id) on delete set null (arquivo_id),
  constraint job_parciais_numero check (numero >= 1),
  -- Um intervalo contínuo por parcial (T-46 R8).
  constraint job_parciais_paginas check (pagina_de >= 1 and pagina_ate >= pagina_de)
);

comment on table public.job_parciais is
  'Entregas parciais (PC1, PC2…) de um arquivo do item, com o intervalo de páginas; usadas pelas partes.';

create index job_parciais_job_item on public.job_parciais (job_id, item_id);
create index job_parciais_arquivo on public.job_parciais (arquivo_id);

-- 7. job_etapa_partes (R4, R6, R8) -------------------------------------------------------------------------------

create table public.job_etapa_partes (
  id                uuid primary key default gen_random_uuid(),
  etapa_id          uuid not null references public.job_etapas (id) on delete restrict,
  numero            smallint not null,
  parcial_id        uuid references public.job_parciais (id) on delete restrict,
  executor_id       uuid references public.pessoas (id) on delete restrict,   -- interno ou externo (D12)
  prazo             date,
  prazo_hora        time,
  palavras          integer,                                   -- previstas na alocação (pal)
  palavras_contadas integer,                                   -- total informado ao concluir (palContadas)
  documentos        integer,                                   -- regra por documento (docs)
  priorizada_em     timestamptz,                               -- a mais recente passa na frente (R8)
  iniciada_em       timestamptz,
  pausada           boolean not null default false,
  concluida_em      timestamptz,
  concluida_por     uuid references public.pessoas (id) on delete restrict,
  criado_por        uuid default public.pessoa_atual_id() references public.pessoas (id) on delete restrict,
  criado_em         timestamptz not null default now(),
  atualizado_em     timestamptz not null default now(),
  constraint job_etapa_partes_numero check (numero >= 1),
  -- Adiada (D8): mover e dividir partes renumeram numa transação só.
  constraint job_etapa_partes_numero_unico unique (etapa_id, numero) deferrable initially deferred,
  constraint job_etapa_partes_prazo_hora check (prazo_hora is null or prazo is not null),
  constraint job_etapa_partes_quantidades check (
    (palavras is null or palavras >= 0) and (palavras_contadas is null or palavras_contadas >= 0)
    and (documentos is null or documentos >= 0)
  ),
  -- "Pausada" só existe em parte iniciada e ainda não concluída (T-48 Plano §1 item 5).
  constraint job_etapa_partes_pausa_iniciada check (not pausada or iniciada_em is not null),
  constraint job_etapa_partes_pausa_concluida check (not (pausada and concluida_em is not null)),
  constraint job_etapa_partes_concluida_por check (concluida_por is null or concluida_em is not null)
);

comment on table public.job_etapa_partes is
  'Partes de cada etapa (≥ 1; sem divisão = 1 parte sem arquivos e sem parcial). Executor, prazo, palavras, '
  'início, pausa, prioridade e conclusão moram aqui; o executor principal e o prazo da etapa são calculados.';
comment on column public.job_etapa_partes.palavras_contadas is
  'Total informado ao concluir (nulo = não informado; 0 é 0). Por arquivo: parte_arquivo_palavras.';

create index job_etapa_partes_executor_aberta on public.job_etapa_partes (executor_id) where concluida_em is null;
create index job_etapa_partes_parcial on public.job_etapa_partes (parcial_id);

-- 8. parte_arquivos (quais arquivos a parte cobre; vazio = parte sem divisão por arquivo) --------------------------
-- A ordem dos arquivos é a do item (orcamento_item_arquivos.ordem), não se grava.

create table public.parte_arquivos (
  id            uuid primary key default gen_random_uuid(),
  parte_id      uuid not null references public.job_etapa_partes (id) on delete restrict,
  arquivo_id    uuid references public.orcamento_item_arquivos (id) on delete set null,  -- nulo só em etapa desfeita
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  constraint parte_arquivos_unico unique (parte_id, arquivo_id)
);

comment on table public.parte_arquivos is 'Arquivos do item cobertos por cada parte (parte sem linha = sem divisão).';

create index parte_arquivos_arquivo on public.parte_arquivos (arquivo_id);

-- 9. parte_arquivo_palavras (D3; palavras de cada arquivo informadas ao concluir, palArqs) ---------------------------
-- Separada de parte_arquivos: a etapa sem divisão tem 1 parte SEM arquivos, mas a preparação concluída guarda as
-- palavras de cada arquivo (que depois servem para dividir "um por arquivo", palArqsDe l. 570).

create table public.parte_arquivo_palavras (
  id            uuid primary key default gen_random_uuid(),
  parte_id      uuid not null references public.job_etapa_partes (id) on delete restrict,
  arquivo_id    uuid references public.orcamento_item_arquivos (id) on delete set null,  -- nulo só em etapa desfeita
  palavras      integer not null,
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  constraint parte_arquivo_palavras_unico unique (parte_id, arquivo_id),
  constraint parte_arquivo_palavras_valor check (palavras >= 0)
);

comment on table public.parte_arquivo_palavras is
  'Palavras de cada arquivo informadas ao concluir a parte (palArqs). Contagem obrigatória e propagação: N-40.';

create index parte_arquivo_palavras_arquivo on public.parte_arquivo_palavras (arquivo_id);

-- 10. trabalho_eventos (R9; só inserção, D-03) ----------------------------------------------------------------------

create table public.trabalho_eventos (
  id        uuid primary key default gen_random_uuid(),
  parte_id  uuid not null references public.job_etapa_partes (id) on delete restrict,
  tipo      public.evento_trabalho not null,
  em        timestamptz not null default now(),   -- instante do evento; a importação grava o do protótipo
  por       uuid default public.pessoa_atual_id() references public.pessoas (id) on delete restrict,  -- nulo em script
  criado_em timestamptz not null default now()
);

comment on table public.trabalho_eventos is
  'Histórico de iniciar, pausar, retomar, concluir e reabrir cada parte, com hora. Só inserção (nunca muda). '
  'Na importação, conclusão só com data entra ao meio-dia de São Paulo.';

create index trabalho_eventos_parte_em on public.trabalho_eventos (parte_id, em);

-- 11. Gatilhos ------------------------------------------------------------------------------------------------------

create trigger jobs_atualizado_em before update on public.jobs
for each row execute function public.tocar_atualizado_em();
create trigger job_etapas_atualizado_em before update on public.job_etapas
for each row execute function public.tocar_atualizado_em();
create trigger job_parciais_atualizado_em before update on public.job_parciais
for each row execute function public.tocar_atualizado_em();
create trigger job_etapa_partes_atualizado_em before update on public.job_etapa_partes
for each row execute function public.tocar_atualizado_em();
create trigger parte_arquivos_atualizado_em before update on public.parte_arquivos
for each row execute function public.tocar_atualizado_em();
create trigger parte_arquivo_palavras_atualizado_em before update on public.parte_arquivo_palavras
for each row execute function public.tocar_atualizado_em();

-- Identidade do job (Plano §4): orçamento, aprovação, origem, criação e cópia congelada não mudam; a aprovação
-- desfeita não volta; o número só vira nulo, e só com a aprovação desfeita. A opção só vira nula (opção removida
-- do orçamento depois de desfeita a aprovação).
create function public.jobs_protege() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  if new.orcamento_id is distinct from old.orcamento_id
     or new.aprovado_em is distinct from old.aprovado_em
     or new.aprovado_por is distinct from old.aprovado_por then
    raise exception 'O orçamento e a aprovação de um job não podem ser alterados.';
  end if;
  if new.opcao_id is distinct from old.opcao_id
     and not (new.opcao_id is null and new.aprovacao_desfeita_em is not null) then
    raise exception 'A opção aprovada de um job não pode ser alterada.';
  end if;
  if new.origem is distinct from old.origem or new.criado_em is distinct from old.criado_em
     or new.criado_por is distinct from old.criado_por then
    raise exception 'A origem e a criação do job não podem ser alteradas.';
  end if;
  if old.orcamento_aprovado is not null and new.orcamento_aprovado is distinct from old.orcamento_aprovado then
    raise exception 'A cópia do orçamento aprovado não pode ser alterada.';
  end if;
  if old.id_legado is not null and new.id_legado is distinct from old.id_legado then
    raise exception 'A identificação de importação do job não pode ser alterada.';
  end if;
  if old.aprovacao_desfeita_em is not null
     and (new.aprovacao_desfeita_em is distinct from old.aprovacao_desfeita_em
          or new.aprovacao_desfeita_por is distinct from old.aprovacao_desfeita_por) then
    raise exception 'A aprovação desfeita não volta: aprove o orçamento de novo (outro job).';
  end if;
  if new.numero is distinct from old.numero
     and not (new.numero is null and new.aprovacao_desfeita_em is not null) then
    raise exception 'O número do job não pode ser alterado (só é liberado ao desfazer a aprovação).';
  end if;
  return new;
end $$;

create trigger jobs_protege before update on public.jobs
for each row execute function public.jobs_protege();

-- Ao fim da transação que desfaz a aprovação, todas as etapas do job estão desfeitas (decisão do gerente).
create function public.jobs_etapas_desfeitas() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.aprovacao_desfeita_em is not null
     and exists (select 1 from public.job_etapas e where e.job_id = new.id and e.desfeita_em is null) then
    raise exception 'Ao desfazer a aprovação, todas as etapas do job precisam ser marcadas como desfeitas.';
  end if;
  return null;
end $$;

create constraint trigger jobs_etapas_desfeitas
after update of aprovacao_desfeita_em on public.jobs
deferrable initially deferred
for each row execute function public.jobs_etapas_desfeitas();

-- Etapa (Plano §4): item do orçamento do job; correção do mesmo job e nunca ela mesma; job, origem, correção e
-- criação não mudam; item e destino só viram nulos em etapa desfeita (remoção no orçamento); desfeita só em job
-- com a aprovação desfeita, e não volta. security definer: lê jobs e usa orcamento_do_item (interna) também
-- quando quem insere é a chave de serviço.
create function public.job_etapas_valida() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_job        public.jobs;
  v_job_da_cor uuid;
begin
  select * into v_job from public.jobs where id = new.job_id;

  if tg_op = 'UPDATE' then
    if new.job_id is distinct from old.job_id or new.origem is distinct from old.origem
       or new.correcao_de_id is distinct from old.correcao_de_id
       or new.criado_em is distinct from old.criado_em or new.criado_por is distinct from old.criado_por then
      raise exception 'O job, a origem, a correção e a criação de uma etapa não podem ser alterados.';
    end if;
    if new.item_id is distinct from old.item_id and not (new.item_id is null and new.desfeita_em is not null) then
      raise exception 'O item de uma etapa não pode ser alterado.';
    end if;
    if new.destino_id is distinct from old.destino_id
       and not (new.destino_id is null and new.desfeita_em is not null) then
      raise exception 'O destino de uma etapa não pode ser alterado.';
    end if;
    if old.desfeita_em is not null
       and (new.desfeita_em is distinct from old.desfeita_em or new.desfeita_por is distinct from old.desfeita_por) then
      raise exception 'Etapa desfeita não volta.';
    end if;
  else
    if v_job.aprovacao_desfeita_em is not null then
      raise exception 'Não se acrescenta etapa a um job com a aprovação desfeita.';
    end if;
    if new.item_id is not null and public.orcamento_do_item(new.item_id) is distinct from v_job.orcamento_id then
      raise exception 'O item da etapa precisa ser do orçamento do job.';
    end if;
    if new.correcao_de_id is not null then
      if new.correcao_de_id = new.id then
        raise exception 'A etapa não pode ser correção dela mesma.';
      end if;
      select job_id into v_job_da_cor from public.job_etapas where id = new.correcao_de_id;
      if v_job_da_cor is distinct from new.job_id then
        raise exception 'A correção precisa apontar para uma etapa do mesmo job.';
      end if;
    end if;
  end if;

  if new.desfeita_em is not null and (tg_op = 'INSERT' or old.desfeita_em is null)
     and v_job.aprovacao_desfeita_em is null then
    raise exception 'Só se marca a etapa como desfeita quando a aprovação do job foi desfeita.';
  end if;
  return new;
end $$;

create trigger job_etapas_valida before insert or update on public.job_etapas
for each row execute function public.job_etapas_valida();

-- D9: toda etapa tem ao menos uma parte, conferido no fim da transação (partes nunca se apagam nem mudam de etapa).
create function public.job_etapas_tem_parte() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not exists (select 1 from public.job_etapa_partes p where p.etapa_id = new.id) then
    raise exception 'A etapa precisa ter pelo menos uma parte.';
  end if;
  return null;
end $$;

create constraint trigger job_etapas_tem_parte
after insert on public.job_etapas
deferrable initially deferred
for each row execute function public.job_etapas_tem_parte();

-- Parcial: item do orçamento do job; job não muda; item e arquivo só viram nulos em job desfeito.
create function public.job_parciais_valida() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_job public.jobs;
begin
  select * into v_job from public.jobs where id = new.job_id;
  if tg_op = 'UPDATE' then
    if new.job_id is distinct from old.job_id or new.criado_em is distinct from old.criado_em
       or new.criado_por is distinct from old.criado_por then
      raise exception 'O job e a criação de uma parcial não podem ser alterados.';
    end if;
    if new.item_id is distinct from old.item_id
       and not (new.item_id is null and v_job.aprovacao_desfeita_em is not null) then
      raise exception 'O item de uma parcial não pode ser alterado.';
    end if;
  elsif v_job.aprovacao_desfeita_em is not null then
    raise exception 'Não se acrescenta parcial a um job com a aprovação desfeita.';
  end if;
  if (new.item_id is null or new.arquivo_id is null) and v_job.aprovacao_desfeita_em is null then
    raise exception 'A parcial precisa de um arquivo do item.';
  end if;
  if new.item_id is not null and (tg_op = 'INSERT' or new.item_id is distinct from old.item_id)
     and public.orcamento_do_item(new.item_id) is distinct from v_job.orcamento_id then
    raise exception 'O item da parcial precisa ser do orçamento do job.';
  end if;
  return new;
end $$;

create trigger job_parciais_valida before insert or update on public.job_parciais
for each row execute function public.job_parciais_valida();

-- Parte: a etapa não muda; a parcial é do mesmo job e do mesmo item da etapa; não se acrescenta parte a etapa
-- desfeita.
create function public.job_etapa_partes_valida() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_etapa public.job_etapas;
  v_pc    public.job_parciais;
begin
  if tg_op = 'UPDATE' then
    if new.etapa_id is distinct from old.etapa_id then
      raise exception 'A parte não pode mudar de etapa.';
    end if;
    if new.criado_em is distinct from old.criado_em or new.criado_por is distinct from old.criado_por then
      raise exception 'A criação da parte não pode ser alterada.';
    end if;
  end if;
  select * into v_etapa from public.job_etapas where id = new.etapa_id;
  if tg_op = 'INSERT' and v_etapa.desfeita_em is not null then
    raise exception 'Não se acrescenta parte a uma etapa desfeita.';
  end if;
  if new.parcial_id is not null and (tg_op = 'INSERT' or new.parcial_id is distinct from old.parcial_id) then
    select * into v_pc from public.job_parciais where id = new.parcial_id;
    if v_pc.job_id is distinct from v_etapa.job_id or v_pc.item_id is distinct from v_etapa.item_id then
      raise exception 'A parcial precisa ser do mesmo job e do mesmo item da etapa.';
    end if;
  end if;
  return new;
end $$;

create trigger job_etapa_partes_valida before insert or update on public.job_etapa_partes
for each row execute function public.job_etapa_partes_valida();

-- Arquivo da parte e palavras por arquivo (mesma regra nas duas tabelas): a parte não muda; o arquivo é do item da
-- etapa da parte; arquivo nulo só em etapa desfeita (arquivo removido do orçamento depois).
create function public.parte_arquivo_valida() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_item     uuid;
  v_desfeita timestamptz;
begin
  if tg_op = 'UPDATE' and new.parte_id is distinct from old.parte_id then
    raise exception 'O arquivo não pode mudar de parte.';
  end if;
  select e.item_id, e.desfeita_em into v_item, v_desfeita
  from public.job_etapa_partes p join public.job_etapas e on e.id = p.etapa_id
  where p.id = new.parte_id;
  if new.arquivo_id is null then
    if v_desfeita is null then
      raise exception 'Informe o arquivo do item.';
    end if;
  elsif (tg_op = 'INSERT' or new.arquivo_id is distinct from old.arquivo_id)
        and not exists (select 1 from public.orcamento_item_arquivos a where a.id = new.arquivo_id and a.item_id = v_item) then
    raise exception 'O arquivo precisa ser do item da etapa.';
  end if;
  return new;
end $$;

create trigger parte_arquivos_valida before insert or update on public.parte_arquivos
for each row execute function public.parte_arquivo_valida();
create trigger parte_arquivo_palavras_valida before insert or update on public.parte_arquivo_palavras
for each row execute function public.parte_arquivo_valida();

-- trabalho_eventos é só inserção: ninguém altera, apaga ou esvazia, nem o dono do banco.
create function public.trabalho_eventos_imutavel() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  raise exception 'O histórico de trabalho não pode ser alterado nem apagado.';
end $$;

create trigger trabalho_eventos_imutavel before update or delete on public.trabalho_eventos
for each row execute function public.trabalho_eventos_imutavel();
create trigger trabalho_eventos_sem_truncate before truncate on public.trabalho_eventos
for each statement execute function public.trabalho_eventos_imutavel();

revoke all on function public.jobs_protege() from public, anon, authenticated, service_role;
revoke all on function public.jobs_etapas_desfeitas() from public, anon, authenticated, service_role;
revoke all on function public.job_etapas_valida() from public, anon, authenticated, service_role;
revoke all on function public.job_etapas_tem_parte() from public, anon, authenticated, service_role;
revoke all on function public.job_parciais_valida() from public, anon, authenticated, service_role;
revoke all on function public.job_etapa_partes_valida() from public, anon, authenticated, service_role;
revoke all on function public.parte_arquivo_valida() from public, anon, authenticated, service_role;
revoke all on function public.trabalho_eventos_imutavel() from public, anon, authenticated, service_role;

-- 12. Executor da parte (as políticas usam) ----------------------------------------------------------------------
-- security definer: a política de parte_arquivos, parte_arquivo_palavras e trabalho_eventos pergunta pela parte
-- sem depender da RLS de job_etapa_partes. Devolve só verdadeiro/falso.

create function public.eh_executor_da_parte(p_parte_id uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (
    select 1 from public.job_etapa_partes p
    where p.id = p_parte_id and p.executor_id = public.pessoa_atual_id()
  )
$$;

comment on function public.eh_executor_da_parte(uuid) is
  'T-60: a pessoa do login é a executora desta parte? Só verdadeiro/falso (sem login ou desativado: falso).';

revoke execute on function public.eh_executor_da_parte(uuid) from public, anon;
grant execute on function public.eh_executor_da_parte(uuid) to authenticated;

-- 13. Permissões (D1, D2; docs/14 §3.1 e §3.3) ---------------------------------------------------------------------

alter table public.jobs enable row level security;
alter table public.job_etapas enable row level security;
alter table public.job_parciais enable row level security;
alter table public.job_etapa_partes enable row level security;
alter table public.parte_arquivos enable row level security;
alter table public.parte_arquivo_palavras enable row level security;
alter table public.trabalho_eventos enable row level security;

-- Coordenação, comercial e financeiro (provisório, T-20 #10) leem o job inteiro. O executor NÃO lê jobs (a cópia
-- congelada tem valores), etapas nem parciais: o job sem valores chega pela minhas_tarefas() da N-46.
create policy jobs_leitura on public.jobs
for select to authenticated
using ((select public.tem_perfil('{coordenacao,comercial,financeiro}')));
create policy job_etapas_leitura on public.job_etapas
for select to authenticated
using ((select public.tem_perfil('{coordenacao,comercial,financeiro}')));
create policy job_parciais_leitura on public.job_parciais
for select to authenticated
using ((select public.tem_perfil('{coordenacao,comercial,financeiro}')));

-- O executor lê só as PRÓPRIAS partes, os arquivos e as palavras delas (a RLS filtra também o tempo real).
create policy job_etapa_partes_leitura on public.job_etapa_partes
for select to authenticated
using (
  (select public.tem_perfil('{coordenacao,comercial,financeiro}'))
  or executor_id = (select public.pessoa_atual_id())
);
create policy parte_arquivos_leitura on public.parte_arquivos
for select to authenticated
using ((select public.tem_perfil('{coordenacao,comercial,financeiro}')) or public.eh_executor_da_parte(parte_id));
create policy parte_arquivo_palavras_leitura on public.parte_arquivo_palavras
for select to authenticated
using ((select public.tem_perfil('{coordenacao,comercial,financeiro}')) or public.eh_executor_da_parte(parte_id));

-- Histórico de trabalho: a coordenação e o executor da parte (docs/14 §3.1).
create policy trabalho_eventos_leitura on public.trabalho_eventos
for select to authenticated
using ((select public.eh_coordenacao()) or public.eh_executor_da_parte(parte_id));

-- Nenhuma política de insert, update ou delete: gravação só pelas funções security definer das próximas tarefas.
revoke all on table
  public.jobs, public.job_etapas, public.job_parciais, public.job_etapa_partes, public.parte_arquivos,
  public.parte_arquivo_palavras, public.trabalho_eventos
  from public, anon, authenticated, service_role;
grant select on table
  public.jobs, public.job_etapas, public.job_parciais, public.job_etapa_partes, public.parte_arquivos,
  public.parte_arquivo_palavras, public.trabalho_eventos
  to authenticated;
-- Chave de serviço: importação da Fase 7 e dados de teste. Sem delete para ninguém.
grant select, insert, update on table
  public.jobs, public.job_etapas, public.job_parciais, public.job_etapa_partes, public.parte_arquivos,
  public.parte_arquivo_palavras
  to service_role;
grant select, insert on table public.trabalho_eventos to service_role;

-- 14. Auditoria (T-15): as 6 tabelas que mudam, com valores (nenhuma é sensível). trabalho_eventos fica fora
-- (histórico só de inserção, docs/14 §14; SEM_AUDITORIA em scripts/guardas.mjs).

select public.ativar_auditoria('public.jobs');
select public.ativar_auditoria('public.job_etapas');
select public.ativar_auditoria('public.job_parciais');
select public.ativar_auditoria('public.job_etapa_partes');
select public.ativar_auditoria('public.parte_arquivos');
select public.ativar_auditoria('public.parte_arquivo_palavras');

-- 15. Tempo real (D10): lista de Jobs e fila do executor se atualizam sozinhas; a RLS filtra o que cada um recebe.
-- Idempotente: só acrescenta a tabela se a publicação existe e se a tabela ainda não está nela.

do $$
declare
  v_tabela text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach v_tabela in array array['jobs', 'job_etapas', 'job_etapa_partes'] loop
      if not exists (
        select 1 from pg_publication_tables
        where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = v_tabela
      ) then
        execute format('alter publication supabase_realtime add table public.%I', v_tabela);
      end if;
    end loop;
  end if;
end $$;
