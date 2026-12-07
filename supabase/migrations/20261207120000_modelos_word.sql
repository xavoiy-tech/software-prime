-- T-66 (parte A) — Word do orçamento: modelos no banco e no Storage, imagem da assinatura e registro de cada
-- documento gerado. Regras: AGENTS.md (regras 5, 7 e 10), docs/14 §2.1, §4.13, §11, §13 e §14 (D23),
-- gestao/tarefas/T-66.md (R2, R4, R16; Plano, passo 1).
-- Nenhum arquivo nem dado real aqui: os dois modelos nascem sem arquivo e a coordenação os envia em Configurações.

-- 1. Enum ---------------------------------------------------------------------------------------------------------

create type public.tipo_documento_gerado as enum ('docx', 'pdf');

-- 2. modelos_documento (referência, D7) ----------------------------------------------------------------------------
-- Uma linha por layout que o preenchimento conhece. O arquivo fica no bucket privado `modelos`; cada envio é um
-- objeto novo (word/<codigo>/<uuid>.docx) e o antigo fica guardado (nunca apagar).

create table public.modelos_documento (
  id            uuid primary key default gen_random_uuid(),
  codigo        text not null unique,
  nome          text not null,
  arquivo_path  text,
  nome_arquivo  text,
  enviado_em    timestamptz,
  enviado_por   uuid references public.pessoas (id) on delete restrict,
  ativo         boolean not null default true,
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  constraint modelos_documento_codigo check (codigo in ('padrao', 'coordenacao')),
  constraint modelos_documento_nome check (btrim(nome) <> ''),
  constraint modelos_documento_arquivo check (arquivo_path is null or arquivo_path like 'word/%'),
  constraint modelos_documento_nome_arquivo check (nome_arquivo is null or btrim(nome_arquivo) <> '')
);

comment on table public.modelos_documento is
  'Modelos de Word do orçamento (um por layout). arquivo_path = chave do objeto no bucket privado "modelos".';
comment on column public.modelos_documento.codigo is
  'Layout que o preenchimento conhece (padrao, coordenacao). assinaturas_consultores.modelo_word aponta para cá.';

create trigger modelos_documento_atualizado_em
before update on public.modelos_documento
for each row execute function public.tocar_atualizado_em();

-- Quem enviou e quando: o banco preenche sempre que o arquivo muda (ninguém grava essas colunas direto).
create function public.modelos_documento_envio() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  if new.arquivo_path is distinct from old.arquivo_path then
    new.enviado_em := now();
    new.enviado_por := public.pessoa_atual_id();
  end if;
  return new;
end $$;

create trigger modelos_documento_envio
before update on public.modelos_documento
for each row execute function public.modelos_documento_envio();

revoke all on function public.modelos_documento_envio() from public, anon, authenticated, service_role;

insert into public.modelos_documento (codigo, nome) values
  ('padrao', 'Padrão'),
  ('coordenacao', 'Coordenação');

-- 3. assinaturas_consultores: imagem da assinatura e modelo ligado à tabela de modelos -----------------------------

alter table public.assinaturas_consultores
  add column imagem_assinatura_path text,
  add constraint assinaturas_consultores_imagem check (
    imagem_assinatura_path is null or imagem_assinatura_path like 'assinaturas/%'
  ),
  add constraint assinaturas_consultores_modelo_fk foreign key (modelo_word)
    references public.modelos_documento (codigo) on update cascade on delete restrict;

comment on column public.assinaturas_consultores.imagem_assinatura_path is
  'Chave do objeto da imagem da assinatura no bucket "modelos" (assinaturas/<pessoa_id>/<uuid>.png|jpg). '
  'Remover = nulo; o arquivo fica.';
-- O grant de tabela (select, insert, update) da T-14 já cobre a coluna nova; as políticas também.

-- 4. orcamento_documentos (D23) --------------------------------------------------------------------------------------
-- Histórico só de inserção: cada Word/PDF gerado registra o número impresso, o nome do arquivo, o modelo, quem e
-- quando. Só pela função registrar_documento_orcamento; ninguém altera nem apaga (gatilho, até o dono do banco).

create table public.orcamento_documentos (
  id              uuid primary key default gen_random_uuid(),
  orcamento_id    uuid not null references public.orcamentos (id) on delete restrict,
  tipo            public.tipo_documento_gerado not null,
  modelo_codigo   text references public.modelos_documento (codigo) on update cascade on delete restrict,
  numero_impresso text not null,
  nome_arquivo    text not null,
  path            text,
  gerado_em       timestamptz not null default now(),
  gerado_por      uuid default public.pessoa_atual_id() references public.pessoas (id) on delete restrict,
  constraint orcamento_documentos_numero check (btrim(numero_impresso) <> ''),
  constraint orcamento_documentos_nome_arquivo check (btrim(nome_arquivo) <> ''),
  constraint orcamento_documentos_modelo_do_word check (tipo <> 'docx' or modelo_codigo is not null)
);

comment on table public.orcamento_documentos is
  'Registro de cada Word/PDF de orçamento gerado (D23). O arquivo não é guardado (path nulo, T-66 pergunta 8).';

create index orcamento_documentos_orcamento on public.orcamento_documentos (orcamento_id, gerado_em desc);

-- O número impresso tem de ser o do orçamento (docs/12 §4: o protótipo chegou a imprimir outro número).
create function public.orcamento_documentos_confere() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_numero text;
begin
  select coalesce(o.numero::text, o.numero_legado) into v_numero
  from public.orcamentos o where o.id = new.orcamento_id;
  if not found then
    raise exception 'Orçamento não encontrado.';
  end if;
  if v_numero is null or new.numero_impresso is distinct from v_numero then
    raise exception 'O número impresso no documento não é o número do orçamento.';
  end if;
  return new;
end $$;

create trigger orcamento_documentos_confere
before insert on public.orcamento_documentos
for each row execute function public.orcamento_documentos_confere();

create function public.orcamento_documentos_imutavel() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  raise exception 'O registro de documento gerado não pode ser alterado nem apagado.';
end $$;

create trigger orcamento_documentos_imutavel before update or delete on public.orcamento_documentos
for each row execute function public.orcamento_documentos_imutavel();
create trigger orcamento_documentos_sem_truncate before truncate on public.orcamento_documentos
for each statement execute function public.orcamento_documentos_imutavel();

revoke all on function public.orcamento_documentos_confere() from public, anon, authenticated, service_role;
revoke all on function public.orcamento_documentos_imutavel() from public, anon, authenticated, service_role;

-- 5. Registrar um documento gerado (R16) -----------------------------------------------------------------------------

create function public.registrar_documento_orcamento(
  p_orcamento_id    uuid,
  p_tipo            public.tipo_documento_gerado,
  p_modelo          text,
  p_numero_impresso text,
  p_nome_arquivo    text
) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_id uuid;
begin
  if not public.tem_perfil('{coordenacao,comercial}') then
    raise exception 'Você não tem permissão para gerar documentos do orçamento.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.orcamentos where id = p_orcamento_id) then
    raise exception 'Orçamento não encontrado.';
  end if;
  if p_tipo is null then
    raise exception 'Informe o tipo do documento.';
  end if;
  if p_nome_arquivo is null or btrim(p_nome_arquivo) = '' then
    raise exception 'Informe o nome do arquivo.';
  end if;
  if p_tipo = 'docx' and not exists (select 1 from public.modelos_documento where codigo = p_modelo) then
    raise exception 'Modelo de Word desconhecido.';
  end if;
  -- O gatilho orcamento_documentos_confere recusa número impresso diferente do número do orçamento.
  insert into public.orcamento_documentos (orcamento_id, tipo, modelo_codigo, numero_impresso, nome_arquivo, gerado_por)
  values (p_orcamento_id, p_tipo, p_modelo, coalesce(p_numero_impresso, ''), p_nome_arquivo, public.pessoa_atual_id())
  returning id into v_id;
  return v_id;
end $$;

comment on function public.registrar_documento_orcamento(uuid, public.tipo_documento_gerado, text, text, text) is
  'T-66 R16: registra um Word/PDF gerado. Coordenação e comercial. Recusa número impresso diferente do orçamento.';

revoke execute on function public.registrar_documento_orcamento(uuid, public.tipo_documento_gerado, text, text, text)
  from public, anon;
grant execute on function public.registrar_documento_orcamento(uuid, public.tipo_documento_gerado, text, text, text)
  to authenticated;

-- 6. Permissões das tabelas ------------------------------------------------------------------------------------------

alter table public.modelos_documento enable row level security;
alter table public.orcamento_documentos enable row level security;

-- Modelos: coordenação e comercial leem (o comercial gera o Word); só a coordenação troca o arquivo.
create policy modelos_documento_leitura on public.modelos_documento
for select to authenticated
using (public.tem_perfil(array['coordenacao', 'comercial']::public.perfil[]));

create policy modelos_documento_alteracao on public.modelos_documento
for update to authenticated
using (public.eh_coordenacao())
with check (public.eh_coordenacao());

-- Documentos gerados: coordenação, comercial e financeiro leem. Sem política de escrita (só pela função).
create policy orcamento_documentos_leitura on public.orcamento_documentos
for select to authenticated
using (public.tem_perfil(array['coordenacao', 'comercial', 'financeiro']::public.perfil[]));

-- Privilégios explícitos (docs/14 §1.8). Ninguém insere modelo nem apaga nada.
revoke all on table public.modelos_documento, public.orcamento_documentos
  from public, anon, authenticated, service_role;
grant select on table public.modelos_documento to authenticated;
grant update (arquivo_path, nome_arquivo) on table public.modelos_documento to authenticated;
grant select on table public.orcamento_documentos to authenticated;
-- Funções do servidor (geração de documentos, se um dia rodar fora do navegador) leem com a chave de serviço.
grant select on table public.modelos_documento to service_role;
grant select on table public.orcamento_documentos to service_role;

-- 7. Storage: bucket privado `modelos` (docs/14 §13) ----------------------------------------------------------------
-- Até 5 MB; só .docx, PNG e JPEG. Sem update nem delete: cada envio é um objeto novo e o antigo fica.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'modelos',
  'modelos',
  false,
  5242880,
  array[
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'image/png',
    'image/jpeg'
  ]
)
on conflict (id) do nothing;

create policy modelos_leitura on storage.objects
for select to authenticated
using (
  bucket_id = 'modelos'
  and public.tem_perfil(array['coordenacao', 'comercial']::public.perfil[])
);

create policy modelos_envio on storage.objects
for insert to authenticated
with check (
  bucket_id = 'modelos'
  and public.eh_coordenacao()
  and (name like 'word/%' or name like 'assinaturas/%')
);

-- 8. Auditoria (T-15) ------------------------------------------------------------------------------------------------
-- orcamento_documentos fica fora (histórico só de inserção, docs/14 §14; SEM_AUDITORIA em scripts/guardas.mjs).
select public.ativar_auditoria('public.modelos_documento', 'id');
