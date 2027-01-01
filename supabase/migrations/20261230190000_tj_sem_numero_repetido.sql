-- T-198 (PR 1), resposta 13 de 30/12: número de TJ não repete no mesmo idioma e no mesmo livro. Regras: docs/05 "TJ
-- (termo da juramentada)", docs/14, gestao/tarefas/T-198.md.
--
-- Nenhuma linha é alterada nem apagada e não há índice único: repetidos antigos continuam gravados. A conferência é
-- dentro de salvar_tj e vale só para o que ENTRA agora (número e livro que o bloco ainda não tinha). TJ de trabalho
-- cancelado fica livre; aprovação desfeita não é cancelamento. Sem livro não se compara; linha sem serviço (destino
-- removido do orçamento) não tem idioma e não impede.
--
-- Mudam: duas funções internas novas (ninguém de fora executa) e salvar_tj (cópia da 20261208120000, mais a trava
-- própria do TJ, a leitura do que cada bloco tinha e a recusa no fim). Mesma assinatura e mesmos privilégios.

-- 1. Mesmo livro: espelho de chaveDoLivro (src/domain/job/tj.ts): sem "Liv" no começo, acentos, maiúsculas e espaços.
create function public.tj_chave_do_livro(p_livro text) returns text
language sql immutable set search_path = public, pg_temp as $$
  select regexp_replace(
    lower(regexp_replace(
      normalize(
        regexp_replace(
          regexp_replace(replace(coalesce(p_livro, ''), chr(160), ' '), '^\s+', ''),
          '^liv(ro)?(?![[:alpha:]])\.?', '', 'i'),
        NFD),
      '[\u0300-\u036f]', '', 'g')),
    '\s+', '', 'g')
$$;

revoke all on function public.tj_chave_do_livro(text) from public, anon, authenticated, service_role;

-- 2. Idioma do TJ de um serviço: o estrangeiro (destino quando a origem é português; senão, a origem), com a herança do
-- "+ idioma" que salvar_tj usa. Nulo sem item ou destino.
create function public.tj_idioma(p_item_id uuid, p_destino_id uuid) returns text
language sql stable set search_path = public, pg_temp as $$
  select case
    when i.idioma_origem = 'pt' then case when pr.id is null then d.idioma_destino else pd.idioma_destino end
    else i.idioma_origem
  end
  from public.orcamento_itens i
  join public.orcamento_item_destinos d on d.item_id = i.id and d.id = p_destino_id
  left join public.orcamento_itens pr on pr.id = i.item_origem_de_id
  left join public.orcamento_item_destinos pd on pd.item_id = pr.id and pd.ordem = d.ordem
  where i.id = p_item_id
$$;

revoke all on function public.tj_idioma(uuid, uuid) from public, anon, authenticated, service_role;

-- 3. salvar_tj --------------------------------------------------------------------------------------------------------

create or replace function public.salvar_tj(p_job_id uuid, p_blocos jsonb) returns void
language plpgsql security definer set search_path = public, pg_temp set lock_timeout = '5s' as $$
declare
  v_eu          uuid := public.pessoa_atual_id();
  v_job         public.jobs;
  v_bloco       jsonb;
  v_linha       jsonb;
  v_item        uuid;
  v_destino     uuid;
  v_servico     public.servico;
  v_origem      text;
  v_idioma      text;
  v_juramentado uuid;
  v_qtd         integer;
  v_destinos    uuid[];
  v_antes       text[];
  v_rep         record;
begin
  -- 1. Perfil, antes de qualquer leitura
  if not public.tem_perfil('{coordenacao}') then
    raise exception 'Só a coordenação registra o TJ.' using errcode = '42501';
  end if;

  -- 2. Formato (nada é lido nem gravado antes)
  if p_blocos is null or jsonb_typeof(p_blocos) <> 'array' then
    raise exception 'Dados inválidos (TJ).';
  end if;
  if jsonb_array_length(p_blocos) not between 1 and 200 then
    raise exception 'Dados inválidos (TJ).';
  end if;
  for v_bloco in select x.value from jsonb_array_elements(p_blocos) x loop
    if jsonb_typeof(v_bloco) <> 'object' then
      raise exception 'Dados inválidos (TJ).';
    end if;
    if (select count(*) <> 4 or not (array_agg(k) <@ array['item_id', 'destino_id', 'esperado', 'tjs'])
        from jsonb_object_keys(v_bloco) k) then
      raise exception 'Dados inválidos (TJ).';
    end if;
    if jsonb_typeof(v_bloco -> 'item_id') <> 'string' or jsonb_typeof(v_bloco -> 'destino_id') <> 'string'
       or jsonb_typeof(v_bloco -> 'esperado') <> 'array' or jsonb_typeof(v_bloco -> 'tjs') <> 'array' then
      raise exception 'Dados inválidos (TJ).';
    end if;
    if jsonb_array_length(v_bloco -> 'tjs') > 1000 or jsonb_array_length(v_bloco -> 'esperado') > 1000 then
      raise exception 'Dados inválidos (TJ).';
    end if;
    for v_linha in select x.value from jsonb_array_elements(v_bloco -> 'esperado') x loop
      if jsonb_typeof(v_linha) <> 'object' then
        raise exception 'Dados inválidos (TJ).';
      end if;
      if (select count(*) <> 2 or not (array_agg(k) <@ array['id', 'atualizado_em'])
          from jsonb_object_keys(v_linha) k) then
        raise exception 'Dados inválidos (TJ).';
      end if;
      if jsonb_typeof(v_linha -> 'id') <> 'string' or jsonb_typeof(v_linha -> 'atualizado_em') <> 'string' then
        raise exception 'Dados inválidos (TJ).';
      end if;
    end loop;
    for v_linha in select x.value from jsonb_array_elements(v_bloco -> 'tjs') x loop
      if jsonb_typeof(v_linha) <> 'object' then
        raise exception 'Dados inválidos (TJ).';
      end if;
      if (select count(*) <> 4 or not (array_agg(k) <@ array['numero', 'livro', 'folha_inicial', 'folha_final'])
          from jsonb_object_keys(v_linha) k) then
        raise exception 'Dados inválidos (TJ).';
      end if;
      if jsonb_typeof(v_linha -> 'numero') <> 'number' or jsonb_typeof(v_linha -> 'livro') not in ('string', 'null')
         or jsonb_typeof(v_linha -> 'folha_inicial') not in ('number', 'null')
         or jsonb_typeof(v_linha -> 'folha_final') not in ('number', 'null') then
        raise exception 'Dados inválidos (TJ).';
      end if;
    end loop;
    begin
      v_item := (v_bloco ->> 'item_id')::uuid;
      v_destino := (v_bloco ->> 'destino_id')::uuid;
      perform count(x.*) from jsonb_to_recordset(v_bloco -> 'esperado') as x(id uuid, atualizado_em timestamptz);
      perform count(x.*) from jsonb_to_recordset(v_bloco -> 'tjs')
        as x(numero integer, folha_inicial integer, folha_final integer);
    exception when data_exception then
      raise exception 'Dados inválidos (TJ).';
    end;
    if exists (
      select 1 from jsonb_to_recordset(v_bloco -> 'tjs') as x(numero integer) where x.numero <= 0
    ) then
      raise exception 'O número do TJ precisa ser um número inteiro maior que zero.';
    end if;
    if exists (
      select 1 from jsonb_to_recordset(v_bloco -> 'tjs') as x(folha_inicial integer, folha_final integer)
      where x.folha_inicial <= 0 or x.folha_final <= 0
    ) then
      raise exception 'A folha precisa ser um número inteiro maior que zero.';
    end if;
    if exists (
      select 1 from jsonb_to_recordset(v_bloco -> 'tjs') as x(folha_inicial integer, folha_final integer)
      where x.folha_final < x.folha_inicial
    ) then
      raise exception 'A folha final não pode ser menor que a inicial.';
    end if;
  end loop;
  if (select count(*) <> count(distinct (x.value ->> 'destino_id')::uuid) from jsonb_array_elements(p_blocos) x) then
    raise exception 'Dados inválidos (TJ).';
  end if;

  -- 3. Trava e estado do job (liberado passa, R12)
  v_job := public.job_travar(p_job_id);
  if v_job.aprovacao_desfeita_em is not null then
    raise exception 'Este job não está mais ativo.';
  end if;
  if v_job.cancelado_em is not null then
    raise exception 'Este job foi cancelado.';
  end if;

  -- T-198: um Salvar de TJ por vez (dois jobs não gravam o mesmo número ao mesmo tempo; vale até o fim da transação) e,
  -- antes de gravar, os pares número e livro que cada bloco já tinha.
  begin
    perform pg_advisory_xact_lock(hashtextextended('tj_numero', 0));
  exception when lock_not_available then
    raise exception 'Outro TJ está sendo gravado agora. Tente de novo.' using errcode = '55P03';
  end;
  v_destinos := array(select (x.value ->> 'destino_id')::uuid from jsonb_array_elements(p_blocos) x);
  v_antes := array(
    select concat_ws('|', t.destino_id, t.numero, public.tj_chave_do_livro(t.livro))
    from public.tjs t
    where t.destino_id = any (v_destinos) and t.removido_em is null
  );

  -- 4. Bloco a bloco (qualquer recusa desfaz o que os anteriores gravaram)
  for v_bloco in
    select x.value from jsonb_array_elements(p_blocos) x order by (x.value ->> 'destino_id')::uuid
  loop
    v_item := (v_bloco ->> 'item_id')::uuid;
    v_destino := (v_bloco ->> 'destino_id')::uuid;

    -- Item da opção aprovada e destino dele. No "+ idioma" de origem, o serviço e o idioma de destino são os do
    -- item principal, na mesma posição (aplicarHeranca, src/domain/orcamento/item.ts).
    select coalesce(pr.servico, i.servico), i.idioma_origem,
           case when pr.id is null then d.idioma_destino else pd.idioma_destino end
    into v_servico, v_origem, v_idioma
    from public.orcamento_itens i
    join public.orcamento_item_destinos d on d.item_id = i.id and d.id = v_destino
    left join public.orcamento_itens pr on pr.id = i.item_origem_de_id
    left join public.orcamento_item_destinos pd on pd.item_id = pr.id and pd.ordem = d.ordem
    where i.id = v_item and i.opcao_id = v_job.opcao_id;
    if not found then
      raise exception 'Este serviço não é deste job.';
    end if;
    -- R1: o idioma estrangeiro é o destino quando a origem é português; senão, a origem.
    if v_servico <> 'juramentada' or not exists (
      select 1 from public.idiomas l
      where l.exige_tj and l.codigo = case when v_origem = 'pt' then v_idioma else v_origem end
    ) then
      raise exception 'Este serviço não pede TJ.';
    end if;

    -- As linhas ativas precisam ser exatamente as que a tela leu.
    if exists (
      (select t.id, t.atualizado_em from public.tjs t where t.destino_id = v_destino and t.removido_em is null
       except
       select x.id, x.atualizado_em from jsonb_to_recordset(v_bloco -> 'esperado')
         as x(id uuid, atualizado_em timestamptz))
      union all
      (select x.id, x.atualizado_em from jsonb_to_recordset(v_bloco -> 'esperado')
         as x(id uuid, atualizado_em timestamptz)
       except
       select t.id, t.atualizado_em from public.tjs t where t.destino_id = v_destino and t.removido_em is null)
    ) then
      raise exception 'O TJ foi alterado por outra pessoa. Feche e abra de novo.' using errcode = 'PT409';
    end if;

    -- D2: quem assina o destino (espelho de juramentadoDoBloco).
    select case when count(distinct p.executor_id) = 1 then (array_agg(p.executor_id))[1] end
    into v_juramentado
    from public.job_etapas e
    join public.job_etapa_partes p on p.etapa_id = e.id
    where e.job_id = v_job.id and e.item_id = v_item and e.destino_id = v_destino and e.etapa_cod = 'ASS'
      and e.removida_em is null and e.desfeita_em is null and p.executor_id is not null;

    perform set_config('app.contexto', format('TJ do job %s', v_job.numero), true);
    v_qtd := jsonb_array_length(v_bloco -> 'tjs');

    update public.tjs t set removido_em = now(), removido_por = v_eu
    where t.destino_id = v_destino and t.removido_em is null and t.ordem > v_qtd;

    -- Altera só o que mudou; o juramentado já gravado não se perde se a ASS ficar sem executor.
    update public.tjs t
    set numero = n.numero, livro = n.livro, folha_inicial = n.folha_inicial, folha_final = n.folha_final,
        juramentado_id = coalesce(v_juramentado, t.juramentado_id)
    from (
      select x.ordem::smallint as ordem, (x.value ->> 'numero')::integer as numero,
             nullif(btrim(x.value ->> 'livro', E' \t\r\n'), '') as livro,
             (x.value ->> 'folha_inicial')::integer as folha_inicial,
             (x.value ->> 'folha_final')::integer as folha_final
      from jsonb_array_elements(v_bloco -> 'tjs') with ordinality as x(value, ordem)
    ) n
    where t.destino_id = v_destino and t.removido_em is null and t.ordem = n.ordem
      and (t.numero, t.livro, t.folha_inicial, t.folha_final, t.juramentado_id)
          is distinct from
          (n.numero, n.livro, n.folha_inicial, n.folha_final, coalesce(v_juramentado, t.juramentado_id));

    insert into public.tjs (
      orcamento_id, item_id, destino_id, ordem, numero, livro, folha_inicial, folha_final, juramentado_id, criado_por
    )
    select v_job.orcamento_id, v_item, v_destino, x.ordem::smallint, (x.value ->> 'numero')::integer,
           nullif(btrim(x.value ->> 'livro', E' \t\r\n'), ''), (x.value ->> 'folha_inicial')::integer,
           (x.value ->> 'folha_final')::integer, v_juramentado, v_eu
    from jsonb_array_elements(v_bloco -> 'tjs') with ordinality as x(value, ordem)
    where not exists (
      select 1 from public.tjs t where t.destino_id = v_destino and t.removido_em is null and t.ordem = x.ordem
    );
  end loop;

  -- 5. T-198: o que entrou agora não pode existir em outro serviço do mesmo idioma e livro. Conferido depois de todos os
  -- blocos (um número pode passar de um bloco para outro no mesmo Salvar); a recusa desfaz tudo.
  select n.numero, n.livro, coalesce(
           (select j.numero from public.jobs j
            where j.orcamento_id = t.orcamento_id and j.aprovacao_desfeita_em is null),
           (select max(j.numero) from public.jobs j where j.orcamento_id = t.orcamento_id)
         ) as job_numero
  into v_rep
  from public.tjs n
  join public.tjs t on t.numero = n.numero and t.removido_em is null and t.destino_id <> n.destino_id
  where n.destino_id = any (v_destinos) and n.removido_em is null
    and public.tj_chave_do_livro(n.livro) <> ''
    and concat_ws('|', n.destino_id, n.numero, public.tj_chave_do_livro(n.livro)) <> all (v_antes)
    and public.tj_chave_do_livro(t.livro) = public.tj_chave_do_livro(n.livro)
    and public.tj_idioma(t.item_id, t.destino_id) = public.tj_idioma(n.item_id, n.destino_id)
    and not exists (
      select 1 from public.jobs j
      where j.orcamento_id = t.orcamento_id and j.aprovacao_desfeita_em is null and j.cancelado_em is not null
    )
  order by n.numero, job_numero
  limit 1;
  if found then
    raise exception 'O TJ % do livro % já está %. No mesmo idioma e livro o número não pode repetir.',
      lpad(v_rep.numero::text, greatest(4, length(v_rep.numero::text)), '0'), v_rep.livro,
      coalesce('no job ' || v_rep.job_numero, 'em outro serviço');
  end if;
end $$;

comment on function public.salvar_tj(uuid, jsonb) is
  'T-75 D4: grava, altera e retira (lógico) os TJs dos blocos de um job, tudo ou nada. Só a coordenação; recusa job '
  'cancelado ou com a aprovação desfeita (liberado aceita); linhas mudadas por outra pessoa = PT409. T-198: recusa '
  'número que entra agora e já existe no mesmo idioma e livro (TJ de trabalho cancelado fica livre).';

comment on table public.tjs is
  'T-75: um número de TJ (termo da juramentada) por linha, ligado ao orçamento, item e destino. Nunca se apaga '
  '(removido_em). T-198: o número não se repete no mesmo idioma e livro; quem confere é salvar_tj (sem índice único: '
  'repetidos antigos continuam).';
