-- T-162 (parte B1) — Mudança no pedido depois de aprovado: estrutura. Regras: AGENTS.md (regras 3, 5 e 7), docs/14
-- (§1.5, §1.10 H, §6, §11), gestao/tarefas/T-162.md (M7 a M19; Plano, PR B1).
--
-- O que esta migração faz (só estrutura; as funções que gravam vêm nas partes B2 a B5):
--   1. Enums novos e dois tipos de aviso (ainda não usados aqui: um valor de enum recém-criado não pode ser usado na
--      mesma transação em que nasce).
--   2. job_mudancas: a mudança no pedido aguardando o "Cliente aprovou" (M7, M8, M16). Uma aguardando por job.
--   3. job_retiradas: histórico de cada arquivo, idioma ou serviço tirado do job (a linha do pedido deixa de existir,
--      M9; decisão D2 aceita pelo desenvolvedor em 11/12/2026). Só inserção.
--   4. RLS, grants e auditoria das duas: lê coordenação, comercial e financeiro; ninguém grava direto.
--   5. Gatilhos relaxados (mesma assinatura): etapa REMOVIDA também pode perder o item e o destino, a parcial e o
--      arquivo da parte podem perder o arquivo, sempre e só quando a linha do pedido deixou de existir; a cópia
--      congelada do job passa a ter versão vigente, trocada só pelo "Cliente aprovou" (M15).
--   6. Gatilho novo em jobs: liberar com mudança aguardando é recusado; cancelar ou desfazer a aprovação descarta a
--      mudança aguardando (M16). Assim liberar_job, cancelar_job e desfazer_aprovacao não precisam ser recriadas.
--
-- Nenhuma tela usa isto ainda e nenhum dado existente muda: os checks novos só afrouxam os antigos, e hoje nenhuma
-- linha do pedido de job ativo pode ser apagada (salvar_orcamento recusa remover com job).

-- 1. Enums (docs/14 §11) ------------------------------------------------------------------------------------------------

-- aguardando: guardada, esperando o cliente; aprovada: "Cliente aprovou" (vale no job); descartada: desistência,
-- cancelamento do job ou aprovação desfeita. Aprovada e descartada não voltam.
create type public.situacao_mudanca as enum ('aguardando', 'aprovada', 'descartada');
-- O que saiu do pedido: um arquivo, um idioma (destino) ou um serviço (item) inteiro.
create type public.alvo_retirada as enum ('arquivo', 'destino', 'item');
-- livre: ninguém começou; comecada: alguém começou (só a coordenação tira, com motivo). O bloqueado nunca sai (M12).
create type public.classe_retirada as enum ('livre', 'comecada');

-- Avisos das partes B4 e B5 (usados só nas próximas migrações).
alter type public.tipo_aviso add value if not exists 'job_valor_mudou';
alter type public.tipo_aviso add value if not exists 'servico_retirado';

-- 2. job_mudancas (M7, M8, M13 a M16, M18) ------------------------------------------------------------------------------

create table public.job_mudancas (
  id               uuid primary key default gen_random_uuid(),
  job_id           uuid not null references public.jobs (id) on delete restrict,
  situacao         public.situacao_mudanca not null default 'aguardando',
  -- O envio inteiro do formulário (formato de salvar_orcamento); nulo quando a mudança é só de retirada.
  proposta         jsonb,
  -- A versão do pedido (orcamentos.atualizado_em) quando a proposta foi guardada.
  orcamento_versao timestamptz,
  valor_de         numeric(14,2) not null,                     -- valor do job quando a mudança nasceu
  valor_para       numeric(14,2) not null,                     -- valor novo, que o cliente aprova
  moeda            public.moeda not null default 'BRL',
  -- A cópia congelada do job antes do "Cliente aprovou" (inteira); preenchida só na aprovação.
  copia_anterior   jsonb,
  etapas_criadas   smallint not null default 0,
  criada_por       uuid default public.pessoa_atual_id() references public.pessoas (id) on delete restrict,
  criada_em        timestamptz not null default now(),
  aprovada_por     uuid references public.pessoas (id) on delete restrict,
  aprovada_em      timestamptz,
  descartada_por   uuid references public.pessoas (id) on delete restrict,
  descartada_em    timestamptz,
  motivo_descarte  text,
  atualizado_em    timestamptz not null default now(),
  -- Alvo da chave composta de job_retiradas (a retirada é sempre do mesmo job da mudança).
  constraint job_mudancas_id_job unique (id, job_id),
  constraint job_mudancas_somente_reais check (moeda = 'BRL'),
  constraint job_mudancas_valores check (valor_de >= 0 and valor_para >= 0),
  constraint job_mudancas_proposta check (proposta is null or jsonb_typeof(proposta) = 'object'),
  constraint job_mudancas_proposta_versao check (proposta is null or orcamento_versao is not null),
  constraint job_mudancas_copia check (copia_anterior is null or jsonb_typeof(copia_anterior) = 'object'),
  constraint job_mudancas_etapas_criadas check (etapas_criadas >= 0 and (etapas_criadas = 0 or situacao = 'aprovada')),
  -- aprovada ⇔ aprovada_em e copia_anterior preenchidas; descartada ⇔ descartada_em.
  constraint job_mudancas_aprovada check (
    (situacao = 'aprovada') = (aprovada_em is not null)
    and (situacao = 'aprovada') = (copia_anterior is not null)
  ),
  constraint job_mudancas_aprovada_por check (aprovada_por is null or aprovada_em is not null),
  constraint job_mudancas_descartada check ((situacao = 'descartada') = (descartada_em is not null)),
  constraint job_mudancas_descartada_por check (descartada_por is null or descartada_em is not null),
  constraint job_mudancas_motivo_descarte check (
    motivo_descarte is null or (descartada_em is not null and btrim(motivo_descarte) <> '')
  )
);

comment on table public.job_mudancas is
  'T-162: mudança no pedido depois de aprovado. Nada da proposta toca o pedido nem a produção antes do "Cliente '
  'aprovou" (M7); o valor do job só muda nesse momento (M8). Uma aguardando por job. Nunca se apaga.';
comment on column public.job_mudancas.proposta is
  'Envio inteiro do formulário do pedido (formato de salvar_orcamento); nulo quando a mudança é só de retirada.';
comment on column public.job_mudancas.copia_anterior is
  'Cópia congelada do job (jobs.orcamento_aprovado) antes do "Cliente aprovou"; jobs_protege só aceita trocar a '
  'cópia com esta linha aprovada na mesma transação.';

-- M16: uma mudança aguardando por job.
create unique index job_mudancas_uma_aguardando on public.job_mudancas (job_id) where situacao = 'aguardando';
create index job_mudancas_job on public.job_mudancas (job_id);

create trigger job_mudancas_atualizado_em before update on public.job_mudancas
for each row execute function public.tocar_atualizado_em();

-- Integridade (vale também para a chave de serviço e o dono do banco): o job, o valor de antes, a moeda e a criação
-- não mudam; só a mudança aguardando muda, e aprovada ou descartada não volta. Mudança aguardando só nasce em job
-- ativo (não liberado, não cancelado, com a aprovação em vigor). security definer: lê jobs sem depender da RLS.
create function public.job_mudancas_valida() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_job public.jobs;
begin
  if tg_op = 'UPDATE' then
    if new.job_id is distinct from old.job_id or new.valor_de is distinct from old.valor_de
       or new.moeda is distinct from old.moeda
       or new.criada_em is distinct from old.criada_em or new.criada_por is distinct from old.criada_por then
      raise exception 'O job, o valor de antes e a criação de uma mudança no pedido não podem ser alterados.';
    end if;
    if old.situacao <> 'aguardando' then
      raise exception 'Mudança no pedido já aprovada ou descartada não muda mais.';
    end if;
    return new;
  end if;

  if new.situacao = 'aguardando' then
    select * into v_job from public.jobs where id = new.job_id;
    if v_job.aprovacao_desfeita_em is not null then
      raise exception 'Este job não está mais ativo.';
    end if;
    if v_job.cancelado_em is not null then
      raise exception 'Este job foi cancelado.';
    end if;
    if v_job.liberado_em is not null then
      raise exception 'Este job já foi liberado ao cliente.';
    end if;
  end if;
  return new;
end $$;

create trigger job_mudancas_valida before insert or update on public.job_mudancas
for each row execute function public.job_mudancas_valida();

-- Nunca se apaga (regra 7), nem pelo dono do banco.
create function public.job_mudancas_sem_apagar() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  raise exception 'Mudança no pedido não se apaga.';
end $$;

create trigger job_mudancas_sem_apagar before delete on public.job_mudancas
for each row execute function public.job_mudancas_sem_apagar();
create trigger job_mudancas_sem_truncate before truncate on public.job_mudancas
for each statement execute function public.job_mudancas_sem_apagar();

-- 3. job_retiradas (M9, M12; só inserção) --------------------------------------------------------------------------------
-- A linha do pedido que saiu já não existe (a auditoria do pedido guarda a linha inteira): por isso alvo_id não tem
-- chave estrangeira e a descrição é montada pelo banco antes de apagar. A mudança nasce antes das retiradas.

create table public.job_retiradas (
  id               uuid primary key default gen_random_uuid(),
  job_id           uuid not null references public.jobs (id) on delete restrict,
  mudanca_id       uuid not null,
  alvo             public.alvo_retirada not null,
  alvo_id          uuid not null,                              -- sem chave estrangeira: a linha saiu do pedido
  descricao        text not null,                              -- ex.: "Doc. 03 · contrato.pdf · Tradução juramentada EN>PT"
  classe           public.classe_retirada not null,
  motivo           text,                                       -- obrigatório quando alguém já tinha começado
  etapas_removidas uuid[] not null default '{}',
  feita_por        uuid default public.pessoa_atual_id() references public.pessoas (id) on delete restrict,
  feita_em         timestamptz not null default now(),
  constraint job_retiradas_mudanca foreign key (mudanca_id, job_id)
    references public.job_mudancas (id, job_id) on delete restrict,
  constraint job_retiradas_descricao check (btrim(descricao) <> ''),
  constraint job_retiradas_motivo check (motivo is null or btrim(motivo) <> ''),
  constraint job_retiradas_motivo_comecada check (classe <> 'comecada' or motivo is not null)
);

comment on table public.job_retiradas is
  'T-162: o que foi tirado do job depois de aprovado (arquivo, idioma ou serviço), com quem, quando, a classe e o '
  'motivo. Só inserção: o gatilho recusa alterar e apagar. Etapas, partes e trabalho nunca se apagam (removida_em).';

create index job_retiradas_job on public.job_retiradas (job_id);
create index job_retiradas_mudanca on public.job_retiradas (mudanca_id);

-- As etapas removidas são etapas deste job, já marcadas como removidas.
create function public.job_retiradas_valida() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if exists (
    select 1 from unnest(new.etapas_removidas) as x(id)
    where not exists (
      select 1 from public.job_etapas e where e.id = x.id and e.job_id = new.job_id and e.removida_em is not null
    )
  ) then
    raise exception 'As etapas removidas precisam ser etapas deste job já marcadas como removidas.';
  end if;
  return new;
end $$;

create trigger job_retiradas_valida before insert on public.job_retiradas
for each row execute function public.job_retiradas_valida();

create function public.job_retiradas_imutavel() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  raise exception 'O histórico do que saiu do job não pode ser alterado nem apagado.';
end $$;

create trigger job_retiradas_imutavel before update or delete on public.job_retiradas
for each row execute function public.job_retiradas_imutavel();
create trigger job_retiradas_sem_truncate before truncate on public.job_retiradas
for each statement execute function public.job_retiradas_imutavel();

-- 4. Permissões e auditoria (regra 5; docs/14 §3.1) ----------------------------------------------------------------------
-- Coordenação, comercial e financeiro leem (como jobs); o executor e o visitante não leem nada (a proposta e a cópia
-- têm valores). Ninguém insere, altera nem apaga direto: só as funções das partes B3 a B5 (security definer).

alter table public.job_mudancas enable row level security;
alter table public.job_retiradas enable row level security;

create policy job_mudancas_leitura on public.job_mudancas
for select to authenticated
using ((select public.tem_perfil('{coordenacao,comercial,financeiro}')));
create policy job_retiradas_leitura on public.job_retiradas
for select to authenticated
using ((select public.tem_perfil('{coordenacao,comercial,financeiro}')));

revoke all on table public.job_mudancas, public.job_retiradas from public, anon, authenticated, service_role;
grant select on table public.job_mudancas, public.job_retiradas to authenticated;
grant select on table public.job_mudancas, public.job_retiradas to service_role;

-- Com valores (nenhuma das duas tem dado sensível; a cópia anterior tem valores, como jobs).
select public.ativar_auditoria('public.job_mudancas');
select public.ativar_auditoria('public.job_retiradas');

-- 5. Gatilhos relaxados (M9, M15; recriados com a mesma assinatura) --------------------------------------------------------

-- 5a. Etapa removida ("Tirar do job") pode ficar sem item: o item saiu do pedido.
alter table public.job_etapas drop constraint job_etapas_item_ou_desfeita;
alter table public.job_etapas add constraint job_etapas_item_ou_desfeita
  check (item_id is not null or desfeita_em is not null or removida_em is not null);

-- 5b. Etapa: igual à de 20261206210000, menos item e destino, que agora viram nulos em etapa desfeita OU removida, e só
-- quando a linha do pedido deixou de existir (o on delete set null da remoção no pedido). Etapa viva nunca perde.
create or replace function public.job_etapas_valida() returns trigger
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
    if new.item_id is distinct from old.item_id
       and not (new.item_id is null and (new.desfeita_em is not null or new.removida_em is not null)
                and not exists (select 1 from public.orcamento_itens i where i.id = old.item_id)) then
      raise exception 'O item de uma etapa não pode ser alterado.';
    end if;
    if new.destino_id is distinct from old.destino_id
       and not (new.destino_id is null and (new.desfeita_em is not null or new.removida_em is not null)
                and not exists (select 1 from public.orcamento_item_destinos d where d.id = old.destino_id)) then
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

-- 5c. Parcial: item e arquivo viram nulos em job desfeito (como antes) ou, em job ativo, quando a linha do pedido
-- deixou de existir E nenhuma parte de etapa viva usa a parcial (senão a parte ficaria com páginas de um arquivo que
-- não existe mais).
create or replace function public.job_parciais_valida() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_job          public.jobs;
  v_item_saiu    boolean := false;
  v_arquivo_saiu boolean := false;
begin
  select * into v_job from public.jobs where id = new.job_id;
  if tg_op = 'UPDATE' then
    if new.job_id is distinct from old.job_id or new.criado_em is distinct from old.criado_em
       or new.criado_por is distinct from old.criado_por then
      raise exception 'O job e a criação de uma parcial não podem ser alterados.';
    end if;
    v_item_saiu := new.item_id is null
      and (old.item_id is null or not exists (select 1 from public.orcamento_itens i where i.id = old.item_id));
    v_arquivo_saiu := new.arquivo_id is null
      and (old.arquivo_id is null
           or not exists (select 1 from public.orcamento_item_arquivos a where a.id = old.arquivo_id));
    if new.item_id is distinct from old.item_id
       and not (new.item_id is null and (v_job.aprovacao_desfeita_em is not null or v_item_saiu)) then
      raise exception 'O item de uma parcial não pode ser alterado.';
    end if;
  elsif v_job.aprovacao_desfeita_em is not null then
    raise exception 'Não se acrescenta parcial a um job com a aprovação desfeita.';
  end if;
  if (new.item_id is null or new.arquivo_id is null) and v_job.aprovacao_desfeita_em is null then
    if tg_op = 'INSERT' or (new.item_id is null and not v_item_saiu)
       or (new.arquivo_id is null and not v_arquivo_saiu) then
      raise exception 'A parcial precisa de um arquivo do item.';
    end if;
    if exists (
      select 1 from public.job_etapa_partes p join public.job_etapas e on e.id = p.etapa_id
      where p.parcial_id = new.id and e.desfeita_em is null and e.removida_em is null
    ) then
      raise exception 'Este arquivo tem entrega parcial numa etapa em andamento: não pode sair do pedido.';
    end if;
  end if;
  if new.item_id is not null and (tg_op = 'INSERT' or new.item_id is distinct from old.item_id)
     and public.orcamento_do_item(new.item_id) is distinct from v_job.orcamento_id then
    raise exception 'O item da parcial precisa ser do orçamento do job.';
  end if;
  return new;
end $$;

-- 5d. Arquivo da parte e palavras por arquivo: o arquivo vira nulo em etapa desfeita (como antes) ou quando o arquivo
-- deixou de existir no pedido. Numa etapa viva, a parte dividida por arquivo não pode ficar sem nenhum arquivo do
-- pedido (passaria a valer para todos os arquivos, M12 "bloqueado").
create or replace function public.parte_arquivo_valida() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_item     uuid;
  v_desfeita timestamptz;
  v_removida timestamptz;
begin
  if tg_op = 'UPDATE' and new.parte_id is distinct from old.parte_id then
    raise exception 'O arquivo não pode mudar de parte.';
  end if;
  select e.item_id, e.desfeita_em, e.removida_em into v_item, v_desfeita, v_removida
  from public.job_etapa_partes p join public.job_etapas e on e.id = p.etapa_id
  where p.id = new.parte_id;
  if new.arquivo_id is null then
    if v_desfeita is null
       and not (tg_op = 'UPDATE'
                and (old.arquivo_id is null
                     or not exists (select 1 from public.orcamento_item_arquivos a where a.id = old.arquivo_id))) then
      raise exception 'Informe o arquivo do item.';
    end if;
    if tg_table_name = 'parte_arquivos' and tg_op = 'UPDATE' and old.arquivo_id is not null
       and v_desfeita is null and v_removida is null
       and not exists (
         select 1 from public.parte_arquivos pa
         join public.orcamento_item_arquivos a on a.id = pa.arquivo_id
         where pa.parte_id = new.parte_id and pa.id <> new.id
       ) then
      raise exception 'Este arquivo é o único de uma parte dividida por arquivo: não pode sair do pedido.';
    end if;
  elsif (tg_op = 'INSERT' or new.arquivo_id is distinct from old.arquivo_id)
        and not exists (select 1 from public.orcamento_item_arquivos a where a.id = new.arquivo_id and a.item_id = v_item) then
    raise exception 'O arquivo precisa ser do item da etapa.';
  end if;
  return new;
end $$;

-- 5e. Identidade do job: igual à de 20261206210000, menos a cópia congelada, que passa a ter versão vigente (M15). Ela
-- só muda pelo "Cliente aprovou": precisa existir mudança do job aprovada NESTA transação (aprovada_em = now()), com
-- copia_anterior igual à cópia que sai e cujo id a cópia nova traz em mudanca_id; e a cópia nova preserva as chaves
-- da aprovação original (aprovado_em, opcao_id, opcao_numero e valor_minimo_antes, que o desfazer usa).
-- security definer: lê job_mudancas sem depender da RLS de quem grava.
create or replace function public.jobs_protege() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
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
    if not exists (
      select 1 from public.job_mudancas m
      where m.job_id = new.id and m.situacao = 'aprovada' and m.aprovada_em = now()
        and m.copia_anterior = old.orcamento_aprovado
        and (new.orcamento_aprovado ->> 'mudanca_id') = m.id::text
    ) then
      raise exception 'A cópia do orçamento aprovado só muda pelo "Cliente aprovou" de uma mudança no pedido.';
    end if;
    if (new.orcamento_aprovado -> 'aprovado_em') is distinct from (old.orcamento_aprovado -> 'aprovado_em')
       or (new.orcamento_aprovado -> 'opcao_id') is distinct from (old.orcamento_aprovado -> 'opcao_id')
       or (new.orcamento_aprovado -> 'opcao_numero') is distinct from (old.orcamento_aprovado -> 'opcao_numero')
       or (new.orcamento_aprovado -> 'valor_minimo_antes') is distinct from (old.orcamento_aprovado -> 'valor_minimo_antes') then
      raise exception 'A mudança no pedido não pode alterar a data, a opção e o mínimo de antes da aprovação original.';
    end if;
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

-- 6. Mudança aguardando × liberar, cancelar e desfazer (M16) ----------------------------------------------------------------
-- Liberar ao cliente com mudança aguardando é recusado (provisório, pergunta 6). Cancelar o job ou desfazer a aprovação
-- descarta a mudança aguardando, com o motivo, na mesma transação (a proposta fica guardada no histórico). Stand by não
-- impede nada. security definer: grava job_mudancas, que ninguém grava direto.
create function public.jobs_mudanca_pendente() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_motivo text;
begin
  if new.liberado_em is not null and old.liberado_em is null
     and exists (select 1 from public.job_mudancas m where m.job_id = new.id and m.situacao = 'aguardando') then
    raise exception 'Há uma mudança no pedido aguardando o cliente: marque ''Cliente aprovou'' ou descarte a mudança antes de liberar.';
  end if;
  if new.aprovacao_desfeita_em is not null and old.aprovacao_desfeita_em is null then
    v_motivo := 'Aprovação desfeita.';
  elsif new.cancelado_em is not null and old.cancelado_em is null then
    v_motivo := 'Job cancelado.';
  end if;
  if v_motivo is not null then
    update public.job_mudancas
    set situacao = 'descartada', descartada_em = now(), descartada_por = public.pessoa_atual_id(),
        motivo_descarte = v_motivo
    where job_id = new.id and situacao = 'aguardando';
  end if;
  return new;
end $$;

create trigger jobs_mudanca_pendente before update of liberado_em, cancelado_em, aprovacao_desfeita_em on public.jobs
for each row execute function public.jobs_mudanca_pendente();

revoke all on function public.job_mudancas_valida() from public, anon, authenticated, service_role;
revoke all on function public.job_mudancas_sem_apagar() from public, anon, authenticated, service_role;
revoke all on function public.job_retiradas_valida() from public, anon, authenticated, service_role;
revoke all on function public.job_retiradas_imutavel() from public, anon, authenticated, service_role;
revoke all on function public.jobs_mudanca_pendente() from public, anon, authenticated, service_role;
revoke all on function public.job_etapas_valida() from public, anon, authenticated, service_role;
revoke all on function public.job_parciais_valida() from public, anon, authenticated, service_role;
revoke all on function public.parte_arquivo_valida() from public, anon, authenticated, service_role;
revoke all on function public.jobs_protege() from public, anon, authenticated, service_role;
