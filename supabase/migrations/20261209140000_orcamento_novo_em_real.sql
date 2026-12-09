-- T-139: o US$ deixou de ser oferecido (decisão de 09/12/2026). Orçamento novo nasce sempre em real, mesmo que o
-- cliente (antigo) esteja gravado em US$: a tabela de preços e o valor mínimo em US$ não são aplicados e nada é
-- convertido (a tela mostra os avisos de hoje). Só redefine a função: mesma assinatura, mesmos grants (preservados
-- pelo create or replace) e mesmo search_path; nenhum dado é alterado.

create or replace function public.reservar_numero_orcamento(p_dados jsonb) returns jsonb
language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  v_cliente_id uuid;
  v_nome       text;
  v_tipo       public.tipo_cliente;
  v_sol_nome   text;
  v_consultor  uuid;
  v_recebido   date;
  v_cli        public.clientes;
  v_novo       jsonb;
  v_sol_id     uuid;
  v_orc        public.orcamentos;
  v_cons_tipo  public.tipo_pessoa;
  v_cons_ativo boolean;
begin
  if not public.tem_perfil('{coordenacao,comercial}') then
    raise exception 'Você não tem permissão para reservar número de orçamento.' using errcode = '42501';
  end if;
  if p_dados is null or jsonb_typeof(p_dados) <> 'object' then
    raise exception 'Dados inválidos (reserva de número).';
  end if;

  begin
    v_cliente_id := nullif(p_dados ->> 'cliente_id', '')::uuid;
    v_nome := btrim(regexp_replace(coalesce(p_dados ->> 'cliente_nome', ''), '[[:space:]]+', ' ', 'g'));
    v_tipo := nullif(p_dados ->> 'cliente_tipo', '')::public.tipo_cliente;
    v_sol_nome := nullif(btrim(regexp_replace(coalesce(p_dados ->> 'solicitante_nome', ''), '[[:space:]]+', ' ', 'g')), '');
    v_consultor := nullif(p_dados ->> 'consultor_id', '')::uuid;
    v_recebido := coalesce(
      nullif(p_dados ->> 'recebido_em', '')::date,
      (now() at time zone 'America/Sao_Paulo')::date
    );
  exception when invalid_text_representation or invalid_datetime_format or datetime_field_overflow then
    raise exception 'Dados inválidos (cliente, consultor ou data).';
  end;

  -- 1. Cliente: o escolhido, ou o digitado (acha o que já existe ou cria um pendente)
  if v_cliente_id is null then
    if v_nome = '' then
      raise exception 'Informe o cliente para reservar o número.';
    end if;
    v_novo := public.criar_cliente_pendente(v_nome, v_tipo, v_sol_nome);
    v_cliente_id := (v_novo ->> 'id')::uuid;
  end if;
  select * into v_cli from public.clientes where id = v_cliente_id and ativo;
  if not found then
    raise exception 'Cliente não encontrado ou desativado.';
  end if;

  -- 2. Solicitante (só empresa): o que já está no cadastro do cliente, senão o nome digitado
  if v_sol_nome is not null and v_cli.tipo <> 'pf' then
    select id into v_sol_id from public.cliente_solicitantes
    where cliente_id = v_cli.id and ativo and public.chave_de_nome(nome) = public.chave_de_nome(v_sol_nome)
    order by criado_em, id
    limit 1;
  else
    v_sol_nome := null;
  end if;

  -- 3. Consultor, se veio: da equipe interna e ativo (inexistente cai na chave estrangeira, abaixo)
  if v_consultor is not null then
    select tipo, ativo into v_cons_tipo, v_cons_ativo from public.pessoas where id = v_consultor;
    if found then
      if v_cons_tipo <> 'INT' then
        raise exception 'O consultor precisa ser da equipe interna.';
      end if;
      if not v_cons_ativo then
        raise exception 'O consultor está desativado.';
      end if;
    end if;
  end if;

  -- 4. Orçamento mínimo ("A completar"); o gatilho dá o número
  begin
    insert into public.orcamentos (cliente_id, solicitante_id, solicitante_nome, consultor_id, recebido_em, moeda)
    values (v_cli.id, v_sol_id, case when v_sol_id is null then v_sol_nome end, v_consultor, v_recebido, 'BRL')
    returning * into v_orc;
  exception when foreign_key_violation then
    raise exception 'Consultor não encontrado.';
  end;

  return jsonb_build_object(
    'id', v_orc.id,
    'numero', v_orc.numero,
    'cliente_id', v_cli.id,
    'cliente_nome', v_cli.nome,
    'cliente_criado', coalesce((v_novo ->> 'criado')::boolean, false),
    'solicitante_id', v_orc.solicitante_id,
    'atualizado_em', v_orc.atualizado_em
  );
end $$;

comment on function public.reservar_numero_orcamento(jsonb) is
  'T-52 R1/R2: cria o orçamento mínimo (só o cliente; cliente novo vira pendente) e devolve id, número e dados '
  'do cliente. A moeda do orçamento nasce sempre em BRL (T-139), mesmo com cliente antigo em USD. O número nasce '
  'no insert (gatilho) e volta se algo falhar. Coordenação e comercial.';
