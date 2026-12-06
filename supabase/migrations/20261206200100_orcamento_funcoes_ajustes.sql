-- T-52 (revisão do PR #42, detalhes 3, 6 e 7) — ajustes nas funções do orçamento.
-- A migração 20261206200000 já está na homologação e não se edita: as funções são redefinidas aqui
-- (`create or replace`, mesma assinatura, grants e comentários mantidos).
--   * criar_externo_pendente: pessoa de mesmo nome só é reaproveitada se estiver ATIVA. Se o único homônimo
--     está desativado, a função recusa (antes devolvia o cadastro desativado como se servisse). Passa a devolver
--     também `tipo` (EXT ou INT) e `ativo`, para a tela avisar quando o nome é de alguém da equipe.
--   * reservar_numero_orcamento: consultor desativado não reserva número.
--   * comentários das funções de situação: a data devolvida é a que a tela usa como próxima versão esperada.

create or replace function public.criar_externo_pendente(
  p_nome text,
  p_categoria public.categoria_externo,
  p_origem text default null,
  p_destino text default null
) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_nome    text := btrim(regexp_replace(coalesce(p_nome, ''), '[[:space:]]+', ' ', 'g'));
  v_origem  text := nullif(btrim(coalesce(p_origem, '')), '');
  v_destino text := nullif(btrim(coalesce(p_destino, '')), '');
  v_chave   text;
  v_interp  boolean := p_categoria = 'interpretacao';
  v_id      uuid;
  v_existe  record;
begin
  if not public.tem_perfil('{coordenacao,comercial}') then
    raise exception 'Você não tem permissão para cadastrar fornecedores pelo orçamento.' using errcode = '42501';
  end if;
  if v_nome = '' then
    raise exception 'Informe o nome do fornecedor.';
  end if;
  if p_categoria is null then
    raise exception 'Informe a categoria do fornecedor.';
  end if;
  if not v_interp and ((v_origem is null) <> (v_destino is null)) then
    raise exception 'Informe os dois idiomas do par.';
  end if;
  if not v_interp and v_origem is not null then
    if v_origem = v_destino then
      raise exception 'Os idiomas do par precisam ser diferentes.';
    end if;
    if (select count(*) from public.idiomas where codigo in (v_origem, v_destino)) <> 2 then
      raise exception 'Idioma não encontrado.';
    end if;
  end if;
  v_chave := public.chave_de_nome(v_nome);

  perform pg_advisory_xact_lock(hashtextextended('pessoa:' || v_chave, 0));

  select id, nome, tipo into v_existe from public.pessoas
  where ativo and public.chave_de_nome(nome) = v_chave
  order by criado_em, id
  limit 1;
  if found then
    return jsonb_build_object('id', v_existe.id, 'nome', v_existe.nome, 'criado', false,
                              'tipo', v_existe.tipo, 'ativo', true);
  end if;
  if exists (select 1 from public.pessoas where not ativo and public.chave_de_nome(nome) = v_chave) then
    raise exception 'Já existe um cadastro desativado com este nome. Peça à coordenação para reativá-lo ou use outro nome.';
  end if;

  insert into public.pessoas (nome, tipo, funcao, perfil, pendente)
  values (v_nome, 'EXT', case when v_interp then 'Intérprete' else 'Tradutor externo' end, null, true)
  returning id into v_id;

  -- Paga 30 dias após a entrega (padrão do protótipo `salvaPed` l. 1816); a coordenação corrige no cadastro.
  insert into public.externos (pessoa_id, categorias, pagamento_modo, pagamento_dias)
  values (v_id, array[p_categoria], 'dias', 30);

  if not v_interp and v_origem is not null then
    insert into public.pessoa_pares (pessoa_id, idioma_origem, idioma_destino) values (v_id, v_origem, v_destino);
  end if;

  -- Regra de cobrança manual (sem valor): o valor vem da cotação, digitado à mão.
  insert into public.regras_cobranca (pessoa_id, etapa_cod, unidade, valor, moeda, palavras_por_lauda)
  values (v_id, case when v_interp then null else 'TRD' end, 'manual', null, 'BRL', 180);

  return jsonb_build_object('id', v_id, 'nome', v_nome, 'criado', true, 'tipo', 'EXT', 'ativo', true);
end $$;

comment on function public.criar_externo_pendente(text, public.categoria_externo, text, text) is
  'T-52 R5: acha a pessoa ATIVA de mesmo nome (sem diferença de maiúscula) e devolve id, nome, criado = false, tipo '
  'e ativo (a tela avisa se for da equipe interna); se só existe homônimo desativado, recusa; senão cria um externo '
  'pendente: tradutor (ou intérprete), par de idiomas (não para intérprete), cobrança manual, pagamento 30 dias '
  'após a entrega. Coordenação e comercial.';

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
    values (v_cli.id, v_sol_id, case when v_sol_id is null then v_sol_nome end, v_consultor, v_recebido, v_cli.moeda)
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

-- A data devolvida por marcar_enviado, arquivar_orcamento e descartar_orcamento é a do marco (enviado_em ou
-- arquivado_em); a de reabrir_orcamento é atualizado_em. As duas coincidem só porque now() é o mesmo dentro da
-- transação e o gatilho grava atualizado_em := now(): a tela usa o valor devolvido como a próxima versão esperada
-- (atualizado_em_esperado) e não deve depender dessa coincidência.
comment on function public.marcar_enviado(uuid, timestamptz) is
  'T-52 R6: grava enviado_em e devolve essa data (igual ao novo atualizado_em, pois now() é o mesmo na transação: '
  'a tela a usa como a próxima versão esperada). Recusa arquivado, já enviado, com job, sem consultor ou sem '
  'serviço. "Completo" e "sem fornecedor pendente" são regra do domínio (R12). Coordenação e comercial.';
comment on function public.arquivar_orcamento(uuid, text, timestamptz) is
  'T-52 R7: arquiva com motivo (recusado ou sem_resposta) um orçamento enviado, sem job e ainda não arquivado. '
  'Devolve arquivado_em (igual ao novo atualizado_em, pois now() é o mesmo na transação: a tela a usa como a '
  'próxima versão esperada). Coordenação e comercial.';
comment on function public.descartar_orcamento(uuid, timestamptz) is
  'T-52 R9: arquiva com o motivo descartado um orçamento ainda não enviado. Não chama liberar_numero: o número '
  'fica com o orçamento (a sequência pode ter buracos). Devolve arquivado_em (igual ao novo atualizado_em, pois '
  'now() é o mesmo na transação: a tela a usa como a próxima versão esperada). Coordenação e comercial.';
comment on function public.reabrir_orcamento(uuid, timestamptz) is
  'T-52 R8: limpa arquivado_em e o motivo (inclusive descartado); não mexe em enviado_em. Devolve o novo '
  'atualizado_em, que a tela usa como a próxima versão esperada. Coordenação e comercial.';
