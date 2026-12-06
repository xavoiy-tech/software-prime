-- T-17 — Executores externos: categorias, pares de idioma, regras de cobrança, pagamento e dados bancários.
-- Regras: AGENTS.md (regras 3, 5, 6 e 7), docs/06, docs/14 §4.4 a §4.7 e §11, gestao/tarefas/T-17.md.
-- Nomes dos enums seguem docs/14 §11 (direcao, unidade_regra, pagamento_fornecedor_modo).
-- Nenhum dado de pessoa aqui: os cadastros entram pela tela ou pela importação (T-23).

-- 1. Enums ---------------------------------------------------------------------------------------

create type public.categoria_externo as enum ('simples', 'juramentada', 'interpretacao');
-- 'antecipado' e 'combinado' são legados (docs/06) aceitos para a importação; o formulário oferece os demais.
create type public.pagamento_fornecedor_modo as enum ('aprovacao', 'dias', 'mes20', 'outro', 'antecipado', 'combinado');
-- tradução = estrangeiro → português; versão = português → estrangeiro; nulo (na regra) = ambas.
create type public.direcao as enum ('traducao', 'versao');
create type public.unidade_regra as enum ('lauda', 'palavra', 'pagina', 'fixo', 'manual');

-- 2. Funções de apoio ----------------------------------------------------------------------------

-- Faixas de preço por página, em centavos inteiros (docs/14 §4.6): objeto com `patamares` e `acrescimos`,
-- ao menos um elemento no total, `ate` inteiro > 0 e crescente (patamares, depois acréscimos), valores
-- inteiros >= 0, `ate` nulo só no último acréscimo, e o primeiro acréscimo vai além do último patamar.
create function public.faixas_validas(f jsonb) returns boolean
language plpgsql immutable set search_path = public as $$
declare
  patamares jsonb;
  acrescimos jsonb;
  el jsonb;
  v numeric;
  limite numeric := 0;
  n integer;
  i integer;
begin
  if f is null or jsonb_typeof(f) is distinct from 'object' then
    return false;
  end if;
  patamares := f -> 'patamares';
  acrescimos := f -> 'acrescimos';
  if jsonb_typeof(patamares) is distinct from 'array' or jsonb_typeof(acrescimos) is distinct from 'array' then
    return false;
  end if;
  if jsonb_array_length(patamares) + jsonb_array_length(acrescimos) = 0 then
    return false;
  end if;

  for el in select value from jsonb_array_elements(patamares) loop
    if jsonb_typeof(el) is distinct from 'object'
       or jsonb_typeof(el -> 'ate') is distinct from 'number'
       or jsonb_typeof(el -> 'valor_centavos') is distinct from 'number' then
      return false;
    end if;
    v := (el ->> 'ate')::numeric;
    if v <> trunc(v) or v <= limite or v >= 100000 then
      return false;
    end if;
    limite := v;
    v := (el ->> 'valor_centavos')::numeric;
    if v <> trunc(v) or v < 0 or v >= 100000000000000 then
      return false;
    end if;
  end loop;

  n := jsonb_array_length(acrescimos);
  for i in 0 .. n - 1 loop
    el := acrescimos -> i;
    if jsonb_typeof(el) is distinct from 'object'
       or jsonb_typeof(el -> 'por_pagina_centavos') is distinct from 'number' then
      return false;
    end if;
    v := (el ->> 'por_pagina_centavos')::numeric;
    if v <> trunc(v) or v < 0 or v >= 100000000000000 then
      return false;
    end if;
    if el -> 'ate' is null or jsonb_typeof(el -> 'ate') = 'null' then
      if i <> n - 1 then
        return false;
      end if;
    elsif jsonb_typeof(el -> 'ate') = 'number' then
      v := (el ->> 'ate')::numeric;
      if v <> trunc(v) or v <= limite or v >= 100000 then
        return false;
      end if;
      limite := v;
    else
      return false;
    end if;
  end loop;
  return true;
end $$;

-- desativado_em acompanha ativo (pessoa_pares e regras_cobranca); ninguém grava a data à mão.
create function public.marca_desativacao() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'INSERT' or new.ativo is distinct from old.ativo then
    new.desativado_em := case when new.ativo then null else now() end;
  else
    new.desativado_em := old.desativado_em;
  end if;
  return new;
end $$;

-- 3. externos (1:1 com pessoas) ------------------------------------------------------------------

create table public.externos (
  pessoa_id       uuid primary key references public.pessoas (id) on delete restrict,
  categorias      public.categoria_externo[] not null,
  juramentado     boolean generated always as ('juramentada' = any (categorias)) stored,
  variante        text,
  forma_pagamento text references public.formas_pagamento (codigo) on update cascade on delete restrict,
  pagamento_modo  public.pagamento_fornecedor_modo not null default 'dias',
  pagamento_dias  smallint default 30,
  pagamento_texto text,
  criado_por      uuid default public.pessoa_atual_id() references public.pessoas (id) on delete restrict,
  criado_em       timestamptz not null default now(),
  atualizado_em   timestamptz not null default now(),
  constraint externos_categorias_nao_vazia check (cardinality(categorias) >= 1),
  constraint externos_variante_preenchida check (variante is null or btrim(variante) <> ''),
  constraint externos_pagamento_dias check (
    (pagamento_modo = 'dias' and coalesce(pagamento_dias, 0) > 0)
    or (pagamento_modo <> 'dias' and pagamento_dias is null)
  ),
  constraint externos_pagamento_texto check (
    pagamento_modo <> 'outro' or btrim(coalesce(pagamento_texto, '')) <> ''
  )
);

comment on table public.externos is
  'Dados do fornecedor externo (1:1 com pessoas de tipo EXT): categorias, variante, como e quando recebe.';
comment on column public.externos.juramentado is 'Gerada: categoria Tradutor Juramentado marcada.';

create trigger externos_atualizado_em
before update on public.externos
for each row execute function public.tocar_atualizado_em();

-- Só pessoa de tipo EXT tem linha em externos. security definer: lê pessoas qualquer que seja a RLS.
create function public.externos_exige_ext() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.pessoas where id = new.pessoa_id and tipo = 'EXT') then
    raise exception 'Só executor externo tem dados de fornecedor.';
  end if;
  return new;
end $$;

create trigger externos_exige_ext
before insert or update of pessoa_id on public.externos
for each row execute function public.externos_exige_ext();

-- 4. pessoa_pares --------------------------------------------------------------------------------

create table public.pessoa_pares (
  id              uuid primary key default gen_random_uuid(),
  pessoa_id       uuid not null references public.pessoas (id) on delete restrict,
  idioma_origem   text not null references public.idiomas (codigo) on update cascade on delete restrict,
  idioma_destino  text not null references public.idiomas (codigo) on update cascade on delete restrict,
  ativo           boolean not null default true,
  desativado_em   timestamptz,
  criado_por      uuid default public.pessoa_atual_id() references public.pessoas (id) on delete restrict,
  criado_em       timestamptz not null default now(),
  atualizado_em   timestamptz not null default now(),
  constraint pessoa_pares_unico unique (pessoa_id, idioma_origem, idioma_destino),
  constraint pessoa_pares_idiomas_diferentes check (idioma_origem <> idioma_destino)
);

comment on table public.pessoa_pares is
  'Pares de idioma orientados (origem → destino) de cada externo. Remover = ativo false; adicionar de novo = reativar.';

create index pessoa_pares_por_par on public.pessoa_pares (idioma_origem, idioma_destino) where ativo;

create trigger pessoa_pares_atualizado_em
before update on public.pessoa_pares
for each row execute function public.tocar_atualizado_em();

create trigger pessoa_pares_desativacao
before insert or update on public.pessoa_pares
for each row execute function public.marca_desativacao();

-- 5. regras_cobranca -----------------------------------------------------------------------------

create table public.regras_cobranca (
  id                 uuid primary key default gen_random_uuid(),
  pessoa_id          uuid not null references public.pessoas (id) on delete restrict,
  etapa_cod          text references public.tipos_etapa (codigo) on update cascade on delete restrict,
  direcao            public.direcao,
  unidade            public.unidade_regra not null,
  valor              numeric(14,4),
  moeda              public.moeda not null default 'BRL',
  palavras_por_lauda smallint not null default 180,
  faixas_digital     jsonb,
  faixas_fisico      jsonb,
  vigente_desde      date,
  vigente_ate        date,
  ativo              boolean not null default true,
  desativado_em      timestamptz,
  criado_por         uuid default public.pessoa_atual_id() references public.pessoas (id) on delete restrict,
  criado_em          timestamptz not null default now(),
  atualizado_em      timestamptz not null default now(),
  constraint regras_cobranca_valor check (valor is null or valor >= 0),
  constraint regras_cobranca_valor_por_unidade check (
    (unidade in ('lauda', 'palavra', 'fixo') and valor is not null)
    or (unidade = 'manual' and valor is null)
    or (unidade = 'pagina' and (valor is not null or faixas_digital is not null))
  ),
  constraint regras_cobranca_palavras_por_lauda check (palavras_por_lauda > 0),
  constraint regras_cobranca_faixas_digital check (
    faixas_digital is null or (unidade = 'pagina' and public.faixas_validas(faixas_digital))
  ),
  constraint regras_cobranca_faixas_fisico check (
    faixas_fisico is null
    or (unidade = 'pagina' and faixas_digital is not null and public.faixas_validas(faixas_fisico))
  ),
  constraint regras_cobranca_vigencia check (vigente_desde is null or vigente_ate is null or vigente_desde <= vigente_ate)
);

comment on table public.regras_cobranca is
  'Como cada fornecedor cobra, por serviço (etapa e direção). Unidade preservada exatamente (bug 14 do protótipo). Faixas em centavos inteiros.';

-- Uma regra aberta (sem fim de vigência) por serviço e direção. A direção entra como texto fixo
-- porque a conversão do enum para text não é imutável (não vale em índice).
create unique index regras_cobranca_aberta on public.regras_cobranca (
  pessoa_id,
  coalesce(etapa_cod, '*'),
  (case direcao when 'traducao' then 't' when 'versao' then 'v' else '' end)
) where ativo and vigente_ate is null;

create index regras_cobranca_pessoa on public.regras_cobranca (pessoa_id);

create trigger regras_cobranca_atualizado_em
before update on public.regras_cobranca
for each row execute function public.tocar_atualizado_em();

create trigger regras_cobranca_desativacao
before insert or update on public.regras_cobranca
for each row execute function public.marca_desativacao();

-- 6. pessoas_dados_sensiveis (1:1; AGENTS.md regra 6) --------------------------------------------

create table public.pessoas_dados_sensiveis (
  pessoa_id       uuid primary key references public.pessoas (id) on delete restrict,
  documento       text,
  titular         text,
  dados_pagamento text,
  contas          jsonb not null default '[]'::jsonb,
  criado_por      uuid default public.pessoa_atual_id() references public.pessoas (id) on delete restrict,
  criado_em       timestamptz not null default now(),
  atualizado_em   timestamptz not null default now(),
  constraint pessoas_dados_sensiveis_documento check (documento is null or documento ~ '^([0-9]{11}|[0-9]{14})$'),
  constraint pessoas_dados_sensiveis_contas check (jsonb_typeof(contas) = 'array')
);

comment on table public.pessoas_dados_sensiveis is
  'CPF/CNPJ e dados para pagamento de pessoas: lidos só por coordenação e financeiro; a auditoria não copia os valores.';

create trigger pessoas_dados_sensiveis_atualizado_em
before update on public.pessoas_dados_sensiveis
for each row execute function public.tocar_atualizado_em();

-- 7. Permissões ----------------------------------------------------------------------------------

alter table public.externos enable row level security;
alter table public.pessoa_pares enable row level security;
alter table public.regras_cobranca enable row level security;
alter table public.pessoas_dados_sensiveis enable row level security;

-- externos e pessoa_pares: coordenação, comercial (cotação, Fase 2) e financeiro leem; só a coordenação grava.
create policy externos_leitura on public.externos
for select to authenticated
using (public.tem_perfil(array['coordenacao', 'comercial', 'financeiro']::public.perfil[]));
create policy externos_insercao on public.externos
for insert to authenticated with check (public.eh_coordenacao());
create policy externos_alteracao on public.externos
for update to authenticated using (public.eh_coordenacao()) with check (public.eh_coordenacao());

create policy pessoa_pares_leitura on public.pessoa_pares
for select to authenticated
using (public.tem_perfil(array['coordenacao', 'comercial', 'financeiro']::public.perfil[]));
create policy pessoa_pares_insercao on public.pessoa_pares
for insert to authenticated with check (public.eh_coordenacao());
create policy pessoa_pares_alteracao on public.pessoa_pares
for update to authenticated using (public.eh_coordenacao()) with check (public.eh_coordenacao());

-- regras_cobranca e pessoas_dados_sensiveis: só coordenação e financeiro leem; só a coordenação grava
-- (provisório: T-20 #10 decide se o financeiro também grava).
create policy regras_cobranca_leitura on public.regras_cobranca
for select to authenticated
using (public.tem_perfil(array['coordenacao', 'financeiro']::public.perfil[]));
create policy regras_cobranca_insercao on public.regras_cobranca
for insert to authenticated with check (public.eh_coordenacao());
create policy regras_cobranca_alteracao on public.regras_cobranca
for update to authenticated using (public.eh_coordenacao()) with check (public.eh_coordenacao());

create policy pessoas_dados_sensiveis_leitura on public.pessoas_dados_sensiveis
for select to authenticated
using (public.tem_perfil(array['coordenacao', 'financeiro']::public.perfil[]));
create policy pessoas_dados_sensiveis_insercao on public.pessoas_dados_sensiveis
for insert to authenticated with check (public.eh_coordenacao());
create policy pessoas_dados_sensiveis_alteracao on public.pessoas_dados_sensiveis
for update to authenticated using (public.eh_coordenacao()) with check (public.eh_coordenacao());

-- Sem política de delete em nenhuma tabela: ninguém apaga (ativo = false).

-- Privilégios explícitos (docs/14 §1.8): nada para anon; ninguém apaga, nem a chave de serviço (importação T-23).
revoke all on table public.externos, public.pessoa_pares, public.regras_cobranca, public.pessoas_dados_sensiveis
  from public, anon, authenticated, service_role;
grant select, insert, update on table
  public.externos, public.pessoa_pares, public.regras_cobranca, public.pessoas_dados_sensiveis
  to authenticated, service_role;

revoke execute on function public.faixas_validas(jsonb) from public, anon;
grant execute on function public.faixas_validas(jsonb) to authenticated, service_role;
revoke execute on function public.marca_desativacao() from public, anon, authenticated;
revoke execute on function public.externos_exige_ext() from public, anon, authenticated;

-- 8. salvar_pessoa_externa -----------------------------------------------------------------------
-- Grava pessoa, externo, pares, regras, "mais comuns" (ASS/TRD) e dados sensíveis numa única transação.
-- security invoker: a RLS vale (só a coordenação grava). Não toca usuario, user_id, id_legado nem origem.
-- p_pessoa:   { id?, atualizado_em_lido?, num, nome, email, telefone, obs }
-- p_externo:  { categorias[], variante, forma_pagamento, pagamento_modo, pagamento_dias, pagamento_texto }
-- p_pares:    [{ origem, destino }]            (o conjunto ativo; os que não vierem são desativados)
-- p_regras:   [{ id?, etapa_cod, direcao, unidade, valor, moeda, palavras_por_lauda,
--                faixas_digital, faixas_fisico, vigente_desde, vigente_ate }]
-- p_prioridades: { assinatura, traducao }      ("mais comuns" em pessoa_capacidades, ASS e TRD)
-- p_dados_sensiveis: { documento, titular, dados_pagamento } ou nulo (não mexe)
create function public.salvar_pessoa_externa(
  p_pessoa jsonb,
  p_externo jsonb,
  p_pares jsonb default '[]'::jsonb,
  p_regras jsonb default '[]'::jsonb,
  p_prioridades jsonb default '{}'::jsonb,
  p_dados_sensiveis jsonb default null
) returns uuid
language plpgsql security invoker set search_path = public as $$
declare
  v_id         uuid;
  v_nome       text := btrim(coalesce(p_pessoa ->> 'nome', ''));
  v_num        text := nullif(btrim(coalesce(p_pessoa ->> 'num', '')), '');
  v_email      text := nullif(btrim(coalesce(p_pessoa ->> 'email', '')), '');
  v_telefone   text := nullif(btrim(coalesce(p_pessoa ->> 'telefone', '')), '');
  v_obs        text := nullif(btrim(coalesce(p_pessoa ->> 'obs', '')), '');
  v_lido       timestamptz;
  v_tipo       public.tipo_pessoa;
  v_atual      timestamptz;
  v_categorias public.categoria_externo[];
  v_juramentado boolean;
  v_funcao     text;
  v_modo       public.pagamento_fornecedor_modo;
  v_dias       smallint;
  v_texto      text := nullif(btrim(coalesce(p_externo ->> 'pagamento_texto', '')), '');
  v_regra      jsonb;
  v_regra_id   uuid;
  v_ids        uuid[] := '{}';
  v_doc        text;
  v_constraint text;
begin
  if not public.eh_coordenacao() then
    raise exception 'Só a coordenação pode alterar os executores externos.' using errcode = '42501';
  end if;

  if jsonb_typeof(coalesce(p_pares, '[]'::jsonb)) <> 'array' or jsonb_typeof(coalesce(p_regras, '[]'::jsonb)) <> 'array' then
    raise exception 'Dados inválidos (pares ou valores).';
  end if;
  p_pares := coalesce(p_pares, '[]'::jsonb);
  p_regras := coalesce(p_regras, '[]'::jsonb);

  begin
    v_id := nullif(p_pessoa ->> 'id', '')::uuid;
    v_lido := nullif(p_pessoa ->> 'atualizado_em_lido', '')::timestamptz;
    v_categorias := array(select jsonb_array_elements_text(coalesce(p_externo -> 'categorias', '[]'::jsonb)))::public.categoria_externo[];
    v_modo := coalesce(nullif(p_externo ->> 'pagamento_modo', ''), 'dias')::public.pagamento_fornecedor_modo;
    v_dias := nullif(p_externo ->> 'pagamento_dias', '')::smallint;
  exception when invalid_text_representation or numeric_value_out_of_range then
    raise exception 'Dados inválidos (categoria, pagamento ou cadastro).';
  end;

  if v_nome = '' then
    raise exception 'Informe o nome';
  end if;
  if cardinality(v_categorias) = 0 then
    raise exception 'Marque pelo menos uma categoria';
  end if;
  if v_modo = 'dias' and coalesce(v_dias, 0) <= 0 then
    raise exception 'Informe quantos dias após a entrega';
  end if;
  if v_modo = 'outro' and v_texto is null then
    raise exception 'Descreva a forma de pagamento';
  end if;
  if v_modo <> 'dias' then
    v_dias := null;
  end if;
  if v_modo <> 'outro' then
    v_texto := null;
  end if;
  if v_num is not null and v_num !~ '^[0-9]+$' then
    raise exception 'O nº deve ter só números';
  end if;
  if v_num is not null and exists (
    select 1 from public.pessoas
    where (v_id is null or id <> v_id) and num ~ '^[0-9]+$' and num::numeric = v_num::numeric
  ) then
    raise exception 'Nº já usado por outra pessoa';
  end if;

  v_juramentado := 'juramentada' = any (v_categorias);
  v_funcao := case when v_categorias = array['interpretacao']::public.categoria_externo[]
                   then 'Intérprete' else 'Tradutor externo' end;

  if coalesce((p_prioridades ->> 'assinatura')::boolean, false) and not v_juramentado then
    raise exception 'A marca de assinatura só vale para Tradutor Juramentado.';
  end if;

  begin
    -- 1. Pessoa
    if v_id is null then
      insert into public.pessoas (num, nome, tipo, funcao, perfil, email, telefone, obs, pendente)
      values (v_num, v_nome, 'EXT', v_funcao, null, v_email, v_telefone, v_obs, false)
      returning id into v_id;
    else
      select tipo, atualizado_em into v_tipo, v_atual from public.pessoas where id = v_id for update;
      if not found then
        raise exception 'Pessoa não encontrada.';
      end if;
      if v_tipo <> 'EXT' then
        raise exception 'Esta pessoa é da equipe interna.';
      end if;
      if v_lido is distinct from v_atual then
        raise exception 'Este cadastro foi alterado por outra pessoa. Feche e abra de novo.' using errcode = 'PT409';
      end if;
      update public.pessoas
      set num = v_num, nome = v_nome, funcao = v_funcao, email = v_email, telefone = v_telefone,
          obs = v_obs, pendente = false
      where id = v_id;
    end if;

    -- 2. Dados do fornecedor
    insert into public.externos (pessoa_id, categorias, variante, forma_pagamento,
                                 pagamento_modo, pagamento_dias, pagamento_texto)
    values (v_id, v_categorias, nullif(btrim(coalesce(p_externo ->> 'variante', '')), ''),
            nullif(btrim(coalesce(p_externo ->> 'forma_pagamento', '')), ''), v_modo, v_dias, v_texto)
    on conflict (pessoa_id) do update
    set categorias = excluded.categorias, variante = excluded.variante,
        forma_pagamento = excluded.forma_pagamento, pagamento_modo = excluded.pagamento_modo,
        pagamento_dias = excluded.pagamento_dias, pagamento_texto = excluded.pagamento_texto;

    -- 3. Pares: a lista recebida é o conjunto ativo
    update public.pessoa_pares p
    set ativo = false
    where p.pessoa_id = v_id and p.ativo and not exists (
      select 1 from jsonb_to_recordset(p_pares) as x (origem text, destino text)
      where x.origem = p.idioma_origem and x.destino = p.idioma_destino
    );
    insert into public.pessoa_pares (pessoa_id, idioma_origem, idioma_destino)
    select distinct v_id, x.origem, x.destino
    from jsonb_to_recordset(p_pares) as x (origem text, destino text)
    on conflict (pessoa_id, idioma_origem, idioma_destino) do update set ativo = true;

    -- 4. Regras de cobrança: as ativas que não vieram são desativadas antes, para liberar o serviço
    for v_regra in select * from jsonb_array_elements(p_regras) loop
      v_regra_id := nullif(v_regra ->> 'id', '')::uuid;
      if v_regra_id is not null then
        v_ids := v_ids || v_regra_id;
      end if;
    end loop;
    update public.regras_cobranca
    set ativo = false
    where pessoa_id = v_id and ativo and not (id = any (v_ids));

    for v_regra in select * from jsonb_array_elements(p_regras) loop
      v_regra_id := nullif(v_regra ->> 'id', '')::uuid;
      if v_regra_id is not null then
        update public.regras_cobranca
        set etapa_cod = nullif(v_regra ->> 'etapa_cod', ''),
            direcao = nullif(v_regra ->> 'direcao', '')::public.direcao,
            unidade = (v_regra ->> 'unidade')::public.unidade_regra,
            valor = nullif(v_regra ->> 'valor', '')::numeric,
            moeda = coalesce(nullif(v_regra ->> 'moeda', ''), 'BRL')::public.moeda,
            palavras_por_lauda = coalesce(nullif(v_regra ->> 'palavras_por_lauda', '')::smallint, 180),
            faixas_digital = nullif(v_regra -> 'faixas_digital', 'null'::jsonb),
            faixas_fisico = nullif(v_regra -> 'faixas_fisico', 'null'::jsonb),
            vigente_desde = nullif(v_regra ->> 'vigente_desde', '')::date,
            vigente_ate = nullif(v_regra ->> 'vigente_ate', '')::date,
            ativo = true
        where id = v_regra_id and pessoa_id = v_id;
        if not found then
          raise exception 'Valor não encontrado neste cadastro.';
        end if;
      else
        insert into public.regras_cobranca (pessoa_id, etapa_cod, direcao, unidade, valor, moeda,
                                            palavras_por_lauda, faixas_digital, faixas_fisico,
                                            vigente_desde, vigente_ate)
        values (v_id,
                nullif(v_regra ->> 'etapa_cod', ''),
                nullif(v_regra ->> 'direcao', '')::public.direcao,
                (v_regra ->> 'unidade')::public.unidade_regra,
                nullif(v_regra ->> 'valor', '')::numeric,
                coalesce(nullif(v_regra ->> 'moeda', ''), 'BRL')::public.moeda,
                coalesce(nullif(v_regra ->> 'palavras_por_lauda', '')::smallint, 180),
                nullif(v_regra -> 'faixas_digital', 'null'::jsonb),
                nullif(v_regra -> 'faixas_fisico', 'null'::jsonb),
                nullif(v_regra ->> 'vigente_desde', '')::date,
                nullif(v_regra ->> 'vigente_ate', '')::date);
      end if;
    end loop;

    -- 5. "Mais comuns" na lista de executores: só as linhas ASS e TRD desta pessoa
    if coalesce((p_prioridades ->> 'assinatura')::boolean, false) then
      insert into public.pessoa_capacidades (pessoa_id, etapa_cod, prioridade, par_raro, ativo)
      values (v_id, 'ASS', 1, false, true)
      on conflict (pessoa_id, etapa_cod) do update set prioridade = 1, par_raro = false, ativo = true;
    else
      update public.pessoa_capacidades set ativo = false where pessoa_id = v_id and etapa_cod = 'ASS' and ativo;
    end if;
    if coalesce((p_prioridades ->> 'traducao')::boolean, false) then
      insert into public.pessoa_capacidades (pessoa_id, etapa_cod, prioridade, par_raro, ativo)
      values (v_id, 'TRD', 1, false, true)
      on conflict (pessoa_id, etapa_cod) do update set prioridade = 1, par_raro = false, ativo = true;
    else
      update public.pessoa_capacidades set ativo = false where pessoa_id = v_id and etapa_cod = 'TRD' and ativo;
    end if;

    -- 6. Dados sensíveis (só se vieram)
    if p_dados_sensiveis is not null and jsonb_typeof(p_dados_sensiveis) = 'object' then
      v_doc := nullif(regexp_replace(coalesce(p_dados_sensiveis ->> 'documento', ''), '\D', '', 'g'), '');
      if v_doc is not null and length(v_doc) not in (11, 14) then
        raise exception 'CPF ou CNPJ inválido';
      end if;
      insert into public.pessoas_dados_sensiveis (pessoa_id, documento, titular, dados_pagamento)
      values (v_id, v_doc,
              nullif(btrim(coalesce(p_dados_sensiveis ->> 'titular', '')), ''),
              nullif(btrim(coalesce(p_dados_sensiveis ->> 'dados_pagamento', '')), ''))
      on conflict (pessoa_id) do update
      set documento = excluded.documento, titular = excluded.titular, dados_pagamento = excluded.dados_pagamento;
    end if;
  exception
    when unique_violation then
      get stacked diagnostics v_constraint = constraint_name;
      if v_constraint = 'pessoas_num_key' then
        raise exception 'Nº já usado por outra pessoa';
      elsif v_constraint = 'regras_cobranca_aberta' then
        raise exception 'Há dois valores abertos para o mesmo serviço.';
      end if;
      raise exception 'Cadastro repetido.';
    when check_violation then
      get stacked diagnostics v_constraint = constraint_name;
      raise exception 'Algum dado foi recusado: confira os valores, as faixas e os dados para pagamento.'
        using detail = v_constraint;
    when foreign_key_violation then
      raise exception 'Idioma, etapa ou forma de pagamento inexistente.';
    when invalid_text_representation or numeric_value_out_of_range or invalid_datetime_format or datetime_field_overflow then
      raise exception 'Dados inválidos (valores, datas ou idiomas).';
  end;

  return v_id;
end $$;

revoke execute on function public.salvar_pessoa_externa(jsonb, jsonb, jsonb, jsonb, jsonb, jsonb) from public, anon;
grant execute on function public.salvar_pessoa_externa(jsonb, jsonb, jsonb, jsonb, jsonb, jsonb) to authenticated;

-- 9. Auditoria (T-15) ----------------------------------------------------------------------------
select public.ativar_auditoria('public.externos', 'pessoa_id');
select public.ativar_auditoria('public.pessoa_pares');
select public.ativar_auditoria('public.regras_cobranca');
-- CPF/CNPJ e dados para pagamento não vão para o histórico: modo sem valores (só os nomes dos campos).
select public.ativar_auditoria('public.pessoas_dados_sensiveis', 'pessoa_id', true);
