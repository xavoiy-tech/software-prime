-- T-18 — Clientes: cadastro, solicitantes, tabela de preço, documento fiscal e condições de pagamento.
-- Regras: AGENTS.md (regras 3, 5, 6, 7 e 10), docs/14 §4.11, §4.12 e §4.15 a §4.18, gestao/tarefas/T-18.md.
-- Reaproveita da T-16/T-17: enums `moeda`, `direcao`, `origem_registro`; `formas_pagamento` (semeia as do cliente
-- com `on conflict`); `idiomas`; `marca_desativacao()`; `tem_perfil()`; `pessoa_atual_id()`; a auditoria da T-15.
-- Nenhum dado real aqui: condições e formas de pagamento são as listas do protótipo (CPG e FORMAS).

-- 1. Enums (docs/14 §11) -----------------------------------------------------------------------

create type public.tipo_cliente as enum ('pf', 'pj', 'agencia', 'estrangeira');
create type public.documento_fiscal as enum ('nf', 'invoice', 'sem');
create type public.modo_cobranca as enum ('antecipado', 'nota', 'mensal');
-- B.V. do cliente (e, na Fase 2, desconto do orçamento): percentual ou valor.
create type public.tipo_valor as enum ('pct', 'valor');
create type public.servico_preco as enum ('simples', 'juramentada', 'revisao', 'diagramacao_pagina', 'imagem');
create type public.unidade as enum ('palavra', 'lauda', 'pagina', 'documento', 'imagem', 'minuto', 'hora');

-- 2. condicoes_pagamento (referência; docs/14 §4.11) ---------------------------------------------

create table public.condicoes_pagamento (
  codigo        text primary key,
  nome          text not null,
  modo          public.modo_cobranca not null,
  dias          integer,                                  -- nulo = informado no cliente (mensal, outro)
  fora_o_mes    boolean not null default false,           -- conta a partir do fim do mês da emissão
  ordem         smallint not null default 100,
  ativo         boolean not null default true,
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  constraint condicoes_pagamento_nome_preenchido check (btrim(nome) <> ''),
  constraint condicoes_pagamento_dias check (dias is null or dias >= 0)
);

comment on table public.condicoes_pagamento is
  'Condições de pagamento do cliente (CPG do protótipo). "30/60 dias" fica com 30; parcelas são da Fase 5.';

create trigger condicoes_pagamento_atualizado_em
before update on public.condicoes_pagamento
for each row execute function public.tocar_atualizado_em();

insert into public.condicoes_pagamento (codigo, nome, modo, dias, fora_o_mes, ordem) values
  ('avista', 'À vista',                                 'antecipado', 0,    false, 1),
  ('d14',    '14 dias após a entrega do serviço',       'nota',       14,   false, 2),
  ('d21',    '21 dias após a entrega do serviço',       'nota',       21,   false, 3),
  ('d28',    '28 dias após a entrega do serviço',       'nota',       28,   false, 4),
  ('d30',    '30 dias após a entrega do serviço',       'nota',       30,   false, 5),
  ('d3060',  '30/60 dias após a entrega do serviço',    'nota',       30,   false, 6),
  ('d60',    '60 dias após a entrega do serviço',       'nota',       60,   false, 7),
  ('d90',    '90 dias após a entrega do serviço',       'nota',       90,   false, 8),
  ('dfm30',  '30 dias fora o mês',                      'nota',       30,   true,  9),
  ('mensal', 'Faturamento mensal',                      'mensal',     null, false, 10),
  ('outro',  'Outro prazo (especificar)',               'nota',       null, false, 11);

-- 3. formas_pagamento: as do cliente (FORMAS) ----------------------------------------------------
-- "boleto" já existe (T-17, do fornecedor): passa a valer também para o cliente. A ordem do cliente
-- (2, 3, 6, 7, 8, 9) não mexe na do fornecedor (1 a 5).

insert into public.formas_pagamento (codigo, nome, uso_cliente, uso_fornecedor, ordem) values
  ('transferencia_pix', 'Transferência/Pix', true, false, 2),
  ('boleto',            'Boleto',            true, true,  3),
  ('cartao_credito',    'Cartão de crédito', true, false, 6),
  ('wire_swift',        'Wire/Swift',        true, false, 7),
  ('paypal',            'PayPal',            true, false, 8),
  ('dinheiro',          'Dinheiro',          true, false, 9)
on conflict (codigo) do update set uso_cliente = true;

-- 4. clientes (docs/14 §4.15) --------------------------------------------------------------------

create table public.clientes (
  id                          uuid primary key default gen_random_uuid(),
  nome                        text not null,
  tipo                        public.tipo_cliente not null default 'pf',
  email                       text,
  telefone                    text,
  cliente_desde               date,
  atendente_id                uuid references public.pessoas (id) on delete restrict,
  moeda                       public.moeda not null default 'BRL',  -- moeda de todos os valores e preços do cliente
  valor_minimo                numeric(14,2),                        -- nulo = sem mínimo
  urgencia_pct                numeric(6,2) not null default 0,
  bv_tipo                     public.tipo_valor not null default 'pct',
  bv_valor                    numeric(14,2),                        -- nulo = sem B.V.; % ou valor, conforme bv_tipo
  condicao_pagamento          text references public.condicoes_pagamento (codigo) on update cascade on delete restrict,
  condicao_dias               integer,                              -- dias efetivos, sempre gravados
  condicao_texto              text,                                 -- só "Outro prazo"
  documento_fiscal            public.documento_fiscal not null default 'nf',
  forma_pagamento             text references public.formas_pagamento (codigo) on update cascade on delete restrict,
  particularidades_trabalho   text,
  particularidades_financeiro text,
  obs                         text,
  follow_up_ultimo            date,
  follow_up_dias              integer not null default 30,
  pendente                    boolean not null default false,       -- criado a partir de nome digitado no orçamento
  ativo                       boolean not null default true,
  desativado_em               timestamptz,
  id_legado                   text unique,
  origem                      public.origem_registro not null default 'sistema',
  criado_por                  uuid default public.pessoa_atual_id() references public.pessoas (id) on delete restrict,
  criado_em                   timestamptz not null default now(),
  atualizado_em               timestamptz not null default now(),
  constraint clientes_nome_preenchido check (btrim(nome) <> ''),
  constraint clientes_valor_minimo check (valor_minimo is null or valor_minimo >= 0),
  constraint clientes_urgencia check (urgencia_pct >= 0),
  constraint clientes_bv_valor check (
    bv_valor is null or (bv_valor >= 0 and (bv_tipo = 'valor' or bv_valor <= 100))
  ),
  constraint clientes_condicao_dias check (condicao_dias is null or condicao_dias >= 0),
  constraint clientes_condicao_texto check (condicao_texto is null or condicao_pagamento = 'outro'),
  constraint clientes_follow_up_dias check (follow_up_dias >= 1),
  constraint clientes_desativacao check (
    (ativo and desativado_em is null) or (not ativo and desativado_em is not null)
  )
);

comment on table public.clientes is
  'Cadastro de clientes e condições comerciais. Nunca se apaga: ativo = false (desativado_em acompanha).';
comment on column public.clientes.pendente is 'Criado a partir de um orçamento com nome digitado; some ao salvar o cadastro.';

create index clientes_atendente on public.clientes (atendente_id);

create trigger clientes_atualizado_em
before update on public.clientes
for each row execute function public.tocar_atualizado_em();

create trigger clientes_desativacao
before insert or update on public.clientes
for each row execute function public.marca_desativacao();

-- 5. cliente_solicitantes (docs/14 §4.16) --------------------------------------------------------

create table public.cliente_solicitantes (
  id            uuid primary key default gen_random_uuid(),
  cliente_id    uuid not null references public.clientes (id) on delete restrict,
  nome          text not null,
  email         text,
  telefone      text,                                      -- a tela não mostra (T-18, pergunta 7)
  ativo         boolean not null default true,             -- removido = desativado
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  constraint cliente_solicitantes_nome_preenchido check (btrim(nome) <> '')
);

comment on table public.cliente_solicitantes is 'Contatos (solicitantes) do cliente. Removido = ativo false.';

create index cliente_solicitantes_cliente on public.cliente_solicitantes (cliente_id);

create trigger cliente_solicitantes_atualizado_em
before update on public.cliente_solicitantes
for each row execute function public.tocar_atualizado_em();

-- 6. cliente_precos (docs/14 §4.17) --------------------------------------------------------------

create table public.cliente_precos (
  id             uuid primary key default gen_random_uuid(),
  cliente_id     uuid not null references public.clientes (id) on delete restrict,
  servico        public.servico_preco not null,
  direcao        public.direcao,                            -- nula em revisão, diagramação e imagem
  idioma_origem  text references public.idiomas (codigo) on update cascade on delete restrict,
  idioma_destino text references public.idiomas (codigo) on update cascade on delete restrict,
  unidade        public.unidade not null,
  valor          numeric(14,4),                             -- nulo = sem preço; zero é preço válido
  moeda          public.moeda not null,                     -- sempre a do cliente (salvar_cliente grava junto)
  ativo          boolean not null default true,
  criado_em      timestamptz not null default now(),
  atualizado_em  timestamptz not null default now(),
  constraint cliente_precos_chave unique nulls not distinct
    (cliente_id, servico, direcao, idioma_origem, idioma_destino),
  constraint cliente_precos_valor check (valor is null or valor >= 0),
  constraint cliente_precos_coerencia check (
    (servico in ('simples', 'juramentada') and direcao is not null and unidade in ('lauda', 'palavra'))
    or (servico = 'revisao' and direcao is null and unidade in ('lauda', 'palavra'))
    or (servico = 'diagramacao_pagina' and direcao is null and unidade = 'pagina')
    or (servico = 'imagem' and direcao is null and unidade = 'imagem')
  )
);

comment on table public.cliente_precos is
  'Tabela de preço do cliente por serviço e direção (par de idiomas opcional, nulo hoje). "Sem preço" = valor nulo.';

create trigger cliente_precos_atualizado_em
before update on public.cliente_precos
for each row execute function public.tocar_atualizado_em();

-- 7. cliente_dados_fiscais (1:1; docs/14 §4.18) --------------------------------------------------

create table public.cliente_dados_fiscais (
  cliente_id    uuid primary key references public.clientes (id) on delete restrict,
  documento     text,                                       -- CPF, CNPJ ou Tax ID, como digitado (aparado)
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

comment on table public.cliente_dados_fiscais is
  'CPF/CNPJ/Tax ID do cliente: lido por coordenação, comercial e financeiro; nunca por executor. A auditoria não copia o valor.';

create trigger cliente_dados_fiscais_atualizado_em
before update on public.cliente_dados_fiscais
for each row execute function public.tocar_atualizado_em();

-- 8. Permissões ----------------------------------------------------------------------------------

alter table public.condicoes_pagamento enable row level security;
alter table public.clientes enable row level security;
alter table public.cliente_solicitantes enable row level security;
alter table public.cliente_precos enable row level security;
alter table public.cliente_dados_fiscais enable row level security;

-- Referência: qualquer perfil ativo lê; só a coordenação grava. Sem tela de edição nesta tarefa.
create policy condicoes_pagamento_leitura on public.condicoes_pagamento
for select to authenticated using (public.perfil_atual() is not null);
create policy condicoes_pagamento_insercao on public.condicoes_pagamento
for insert to authenticated with check (public.eh_coordenacao());
create policy condicoes_pagamento_alteracao on public.condicoes_pagamento
for update to authenticated using (public.eh_coordenacao()) with check (public.eh_coordenacao());

-- Cliente, solicitantes, preços e documento: coordenação, comercial e financeiro leem e gravam
-- (financeiro provisório, T-20 #10). Executor e sem login não leem nem gravam. Ninguém apaga.
create policy clientes_leitura on public.clientes
for select to authenticated
using (public.tem_perfil(array['coordenacao', 'comercial', 'financeiro']::public.perfil[]));
create policy clientes_insercao on public.clientes
for insert to authenticated
with check (public.tem_perfil(array['coordenacao', 'comercial', 'financeiro']::public.perfil[]));
create policy clientes_alteracao on public.clientes
for update to authenticated
using (public.tem_perfil(array['coordenacao', 'comercial', 'financeiro']::public.perfil[]))
with check (public.tem_perfil(array['coordenacao', 'comercial', 'financeiro']::public.perfil[]));

create policy cliente_solicitantes_leitura on public.cliente_solicitantes
for select to authenticated
using (public.tem_perfil(array['coordenacao', 'comercial', 'financeiro']::public.perfil[]));
create policy cliente_solicitantes_insercao on public.cliente_solicitantes
for insert to authenticated
with check (public.tem_perfil(array['coordenacao', 'comercial', 'financeiro']::public.perfil[]));
create policy cliente_solicitantes_alteracao on public.cliente_solicitantes
for update to authenticated
using (public.tem_perfil(array['coordenacao', 'comercial', 'financeiro']::public.perfil[]))
with check (public.tem_perfil(array['coordenacao', 'comercial', 'financeiro']::public.perfil[]));

create policy cliente_precos_leitura on public.cliente_precos
for select to authenticated
using (public.tem_perfil(array['coordenacao', 'comercial', 'financeiro']::public.perfil[]));
create policy cliente_precos_insercao on public.cliente_precos
for insert to authenticated
with check (public.tem_perfil(array['coordenacao', 'comercial', 'financeiro']::public.perfil[]));
create policy cliente_precos_alteracao on public.cliente_precos
for update to authenticated
using (public.tem_perfil(array['coordenacao', 'comercial', 'financeiro']::public.perfil[]))
with check (public.tem_perfil(array['coordenacao', 'comercial', 'financeiro']::public.perfil[]));

-- O comercial também lê o documento do cliente (emite a nota); executor nunca (docs/14 §13, D16).
create policy cliente_dados_fiscais_leitura on public.cliente_dados_fiscais
for select to authenticated
using (public.tem_perfil(array['coordenacao', 'comercial', 'financeiro']::public.perfil[]));
create policy cliente_dados_fiscais_insercao on public.cliente_dados_fiscais
for insert to authenticated
with check (public.tem_perfil(array['coordenacao', 'comercial', 'financeiro']::public.perfil[]));
create policy cliente_dados_fiscais_alteracao on public.cliente_dados_fiscais
for update to authenticated
using (public.tem_perfil(array['coordenacao', 'comercial', 'financeiro']::public.perfil[]))
with check (public.tem_perfil(array['coordenacao', 'comercial', 'financeiro']::public.perfil[]));

-- Privilégios explícitos (docs/14 §1.8): nada para anon; ninguém apaga, nem a chave de serviço (importação T-23).
revoke all on table
  public.condicoes_pagamento, public.clientes, public.cliente_solicitantes, public.cliente_precos,
  public.cliente_dados_fiscais
  from public, anon, authenticated, service_role;
grant select, insert, update on table
  public.condicoes_pagamento, public.clientes, public.cliente_solicitantes, public.cliente_precos,
  public.cliente_dados_fiscais
  to authenticated, service_role;

-- 9. salvar_cliente ------------------------------------------------------------------------------
-- Grava cliente, documento, solicitantes e preços numa única transação. security invoker: a RLS vale.
-- dados: { id?, nome, tipo, email, telefone, cliente_desde, atendente_id, moeda, valor_minimo, urgencia_pct,
--          bv_tipo, bv_valor, condicao_pagamento, condicao_dias, condicao_texto, documento_fiscal,
--          forma_pagamento, particularidades_trabalho, particularidades_financeiro, obs,
--          follow_up_ultimo, follow_up_dias,
--          documento?,                                   (ausente = não mexe)
--          solicitantes: [{ id?, nome, email, telefone? }],   (o conjunto ativo; os que não vierem são desativados)
--          precos: [{ servico, direcao, idioma_origem, idioma_destino, unidade, valor }] }
-- atualizado_em_esperado: o `atualizado_em` lido ao abrir a janela; se outra pessoa salvou depois, recusa.
-- Valores numéricos vêm como texto decimal ("0.0850"), nunca como número de ponto flutuante.
create function public.salvar_cliente(dados jsonb, atualizado_em_esperado timestamptz default null)
returns uuid
language plpgsql security invoker set search_path = public as $$
declare
  v_id         uuid;
  v_nome       text;
  v_moeda      public.moeda;
  v_atual      timestamptz;
  v_doc        text;
  v_sol        jsonb;
  v_sol_id     uuid;
  v_sol_ids    uuid[] := '{}';
  v_preco      jsonb;
  v_constraint text;
begin
  if not public.tem_perfil(array['coordenacao', 'comercial', 'financeiro']::public.perfil[]) then
    raise exception 'Você não tem permissão para alterar clientes.' using errcode = '42501';
  end if;
  if dados is null or jsonb_typeof(dados) <> 'object' then
    raise exception 'Dados inválidos (cliente).';
  end if;
  if jsonb_typeof(coalesce(dados -> 'solicitantes', '[]'::jsonb)) <> 'array'
     or jsonb_typeof(coalesce(dados -> 'precos', '[]'::jsonb)) <> 'array' then
    raise exception 'Dados inválidos (solicitantes ou preços).';
  end if;

  v_nome := btrim(coalesce(dados ->> 'nome', ''));
  if v_nome = '' then
    raise exception 'Informe o nome do cliente';
  end if;

  begin
    v_id := nullif(dados ->> 'id', '')::uuid;
    v_moeda := coalesce(nullif(dados ->> 'moeda', ''), 'BRL')::public.moeda;
  exception when invalid_text_representation then
    raise exception 'Dados inválidos (cliente ou moeda).';
  end;

  begin
    -- 1. Cliente: trava a linha, confere se ninguém salvou antes e grava (inserção ou alteração)
    if v_id is not null then
      select atualizado_em into v_atual from public.clientes where id = v_id for update;
      if not found then
        raise exception 'Cliente não encontrado.';
      end if;
      if atualizado_em_esperado is not null and atualizado_em_esperado is distinct from v_atual then
        raise exception 'Este cliente foi alterado por outra pessoa. Feche e abra de novo.' using errcode = 'PT409';
      end if;
    end if;

    insert into public.clientes (
      id, nome, tipo, email, telefone, cliente_desde, atendente_id, moeda, valor_minimo, urgencia_pct,
      bv_tipo, bv_valor, condicao_pagamento, condicao_dias, condicao_texto, documento_fiscal, forma_pagamento,
      particularidades_trabalho, particularidades_financeiro, obs, follow_up_ultimo, follow_up_dias,
      pendente, criado_por
    ) values (
      coalesce(v_id, gen_random_uuid()),
      v_nome,
      coalesce(nullif(dados ->> 'tipo', ''), 'pf')::public.tipo_cliente,
      nullif(btrim(coalesce(dados ->> 'email', '')), ''),
      nullif(btrim(coalesce(dados ->> 'telefone', '')), ''),
      nullif(dados ->> 'cliente_desde', '')::date,
      nullif(dados ->> 'atendente_id', '')::uuid,
      v_moeda,
      nullif(dados ->> 'valor_minimo', '')::numeric,
      coalesce(nullif(dados ->> 'urgencia_pct', '')::numeric, 0),
      coalesce(nullif(dados ->> 'bv_tipo', ''), 'pct')::public.tipo_valor,
      nullif(dados ->> 'bv_valor', '')::numeric,
      nullif(dados ->> 'condicao_pagamento', ''),
      nullif(dados ->> 'condicao_dias', '')::integer,
      nullif(btrim(coalesce(dados ->> 'condicao_texto', '')), ''),
      coalesce(nullif(dados ->> 'documento_fiscal', ''), 'nf')::public.documento_fiscal,
      nullif(dados ->> 'forma_pagamento', ''),
      nullif(btrim(coalesce(dados ->> 'particularidades_trabalho', '')), ''),
      nullif(btrim(coalesce(dados ->> 'particularidades_financeiro', '')), ''),
      nullif(btrim(coalesce(dados ->> 'obs', '')), ''),
      nullif(dados ->> 'follow_up_ultimo', '')::date,
      coalesce(nullif(dados ->> 'follow_up_dias', '')::integer, 30),
      false,
      public.pessoa_atual_id()
    )
    on conflict (id) do update
    set nome = excluded.nome, tipo = excluded.tipo, email = excluded.email, telefone = excluded.telefone,
        cliente_desde = excluded.cliente_desde, atendente_id = excluded.atendente_id, moeda = excluded.moeda,
        valor_minimo = excluded.valor_minimo, urgencia_pct = excluded.urgencia_pct, bv_tipo = excluded.bv_tipo,
        bv_valor = excluded.bv_valor, condicao_pagamento = excluded.condicao_pagamento,
        condicao_dias = excluded.condicao_dias, condicao_texto = excluded.condicao_texto,
        documento_fiscal = excluded.documento_fiscal, forma_pagamento = excluded.forma_pagamento,
        particularidades_trabalho = excluded.particularidades_trabalho,
        particularidades_financeiro = excluded.particularidades_financeiro, obs = excluded.obs,
        follow_up_ultimo = excluded.follow_up_ultimo, follow_up_dias = excluded.follow_up_dias,
        pendente = false
    returning id into v_id;

    -- 2. Documento fiscal (só se vier; ausente = não mexe)
    if dados ? 'documento' then
      v_doc := nullif(btrim(coalesce(dados ->> 'documento', '')), '');
      insert into public.cliente_dados_fiscais (cliente_id, documento)
      values (v_id, v_doc)
      on conflict (cliente_id) do update set documento = excluded.documento;
    end if;

    -- 3. Solicitantes: a lista recebida é o conjunto ativo; os que não vieram são desativados
    for v_sol in select * from jsonb_array_elements(coalesce(dados -> 'solicitantes', '[]'::jsonb)) loop
      v_sol_id := nullif(v_sol ->> 'id', '')::uuid;
      if v_sol_id is not null then
        update public.cliente_solicitantes
        set nome = btrim(coalesce(v_sol ->> 'nome', '')),
            email = nullif(btrim(coalesce(v_sol ->> 'email', '')), ''),
            ativo = true
        where id = v_sol_id and cliente_id = v_id;
        if not found then
          raise exception 'Solicitante não encontrado neste cliente.';
        end if;
      else
        insert into public.cliente_solicitantes (cliente_id, nome, email, telefone)
        values (v_id,
                btrim(coalesce(v_sol ->> 'nome', '')),
                nullif(btrim(coalesce(v_sol ->> 'email', '')), ''),
                nullif(btrim(coalesce(v_sol ->> 'telefone', '')), ''))
        returning id into v_sol_id;
      end if;
      v_sol_ids := v_sol_ids || v_sol_id;
    end loop;
    update public.cliente_solicitantes
    set ativo = false
    where cliente_id = v_id and ativo and not (id = any (v_sol_ids));

    -- 4. Preços: upsert pela chave; serviço vazio grava valor nulo (não apaga a linha). Moeda = a do cliente.
    for v_preco in select * from jsonb_array_elements(coalesce(dados -> 'precos', '[]'::jsonb)) loop
      insert into public.cliente_precos (cliente_id, servico, direcao, idioma_origem, idioma_destino, unidade, valor, moeda)
      values (v_id,
              (v_preco ->> 'servico')::public.servico_preco,
              nullif(v_preco ->> 'direcao', '')::public.direcao,
              nullif(v_preco ->> 'idioma_origem', ''),
              nullif(v_preco ->> 'idioma_destino', ''),
              (v_preco ->> 'unidade')::public.unidade,
              nullif(v_preco ->> 'valor', '')::numeric,
              v_moeda)
      on conflict on constraint cliente_precos_chave do update
      set unidade = excluded.unidade, valor = excluded.valor, moeda = excluded.moeda, ativo = true;
    end loop;
    -- Se a moeda do cliente mudou, as linhas que não vieram (ex.: preço por par) acompanham.
    update public.cliente_precos set moeda = v_moeda where cliente_id = v_id and moeda <> v_moeda;
  exception
    when unique_violation then
      raise exception 'Cadastro repetido (solicitante ou preço duplicado).';
    when check_violation then
      get stacked diagnostics v_constraint = constraint_name;
      raise exception 'Algum dado foi recusado: confira os valores, o B.V., a urgência, os dias e a tabela de preço.'
        using detail = v_constraint;
    when foreign_key_violation then
      raise exception 'Atendente, condição de pagamento, forma de pagamento ou idioma inexistente.';
    when invalid_text_representation or numeric_value_out_of_range or invalid_datetime_format
         or datetime_field_overflow or datatype_mismatch then
      raise exception 'Dados inválidos (valores, datas ou opções).';
  end;

  return v_id;
end $$;

revoke execute on function public.salvar_cliente(jsonb, timestamptz) from public, anon;
grant execute on function public.salvar_cliente(jsonb, timestamptz) to authenticated;

-- 10. Auditoria (T-15) ---------------------------------------------------------------------------
select public.ativar_auditoria('public.condicoes_pagamento', 'codigo');
select public.ativar_auditoria('public.clientes');
select public.ativar_auditoria('public.cliente_solicitantes');
select public.ativar_auditoria('public.cliente_precos');
-- CPF/CNPJ/Tax ID não vão para o histórico: modo sem valores (só os nomes dos campos).
select public.ativar_auditoria('public.cliente_dados_fiscais', 'cliente_id', true);
