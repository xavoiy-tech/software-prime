-- T-52 (N-20) — Funções do orçamento: reservar número, enviar, arquivar, reabrir, descartar, cadastros
-- pendentes (cliente, solicitante, fornecedor) e padrão do cartório.
-- Regras: AGENTS.md (regras 3, 5, 7 e 10), docs/04 "Fluxo" e "Numeração", docs/14 §1.8, §3.2, §5 e §12,
-- gestao/tarefas/T-52.md (R1 a R14).
--
-- Nenhuma tabela nova (nada de ativar_auditoria novo): orcamentos, clientes, cliente_solicitantes, pessoas,
-- externos, pessoa_pares, regras_cobranca e configuracao_empresa já são auditadas.
-- Os marcos do orçamento (enviado_em, arquivado_em, motivo_arquivamento) não têm grant de gravação para
-- ninguém desde a T-51: as funções security definer abaixo são a única porta.
-- Quem pode (R13, provisório até a rodada N-03): coordenação e comercial em todas; financeiro, executor,
-- desativado e sem login em nenhuma (42501).
-- Status só em src/domain (D-06, D-18, D-19): o banco confere fatos simples (arquivado? enviado? tem job? tem
-- consultor? tem serviço?) e NÃO recalcula "completo" nem "aguardando fornecedor". Risco aceito na D-06:
-- por chamada direta alguém poderia marcar como enviado um orçamento ainda incompleto; não expõe dado nem valor.
--
-- Decisões registradas aqui (a Fernanda confirma na rodada T-35):
--   1. "Descartar" arquiva com o motivo `descartado` e NÃO devolve o número (nada se apaga; a sequência pode ter
--      buracos). O "Excluir" do protótipo (`delPed` l. 1823) apagava e devolvia: não se reproduz.
--   2. Cliente novo de empresa (PJ, agência, estrangeira) nasce SEM condição de pagamento: o protótipo gravava
--      "nota, 0 dias", que não existe na lista de condições. Pessoa física nasce "À vista" (antecipado).

-- 1. Chave de nome ---------------------------------------------------------------------------------------
-- Mesma regra de chaveDeNome (src/domain/orcamento/transicoes.ts): espaços juntos e aparados, sem diferença
-- de maiúscula; acento diferente continua diferente (protótipo `cliPorNome` l. 395).

create function public.chave_de_nome(p_texto text) returns text
language sql immutable parallel safe set search_path = public, pg_temp as $$
  select lower(btrim(regexp_replace(coalesce(p_texto, ''), '[[:space:]]+', ' ', 'g')))
$$;

revoke execute on function public.chave_de_nome(text) from public, anon;
grant execute on function public.chave_de_nome(text) to authenticated;

-- 2. Cliente pendente (R2, R3, R14) ------------------------------------------------------------------------
-- Invoker: a RLS e os grants de `clientes` e `cliente_solicitantes` valem (coordenação e comercial gravam).
-- Procura primeiro um cliente ativo de mesmo nome; só cria se não existe (aí o tipo é obrigatório).

create function public.criar_cliente_pendente(
  p_nome text,
  p_tipo public.tipo_cliente default null,
  p_solicitante text default null
) returns jsonb
language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  v_nome  text := btrim(regexp_replace(coalesce(p_nome, ''), '[[:space:]]+', ' ', 'g'));
  v_sol   text := nullif(btrim(regexp_replace(coalesce(p_solicitante, ''), '[[:space:]]+', ' ', 'g')), '');
  v_chave text;
  v_cli   public.clientes;
begin
  if not public.tem_perfil('{coordenacao,comercial}') then
    raise exception 'Você não tem permissão para cadastrar clientes pelo orçamento.' using errcode = '42501';
  end if;
  if v_nome = '' then
    raise exception 'Informe o nome do cliente.';
  end if;
  v_chave := public.chave_de_nome(v_nome);

  -- Duas pessoas digitando o mesmo cliente novo ao mesmo tempo: a segunda espera a primeira terminar e acha o dela.
  perform pg_advisory_xact_lock(hashtextextended('cliente:' || v_chave, 0));

  select * into v_cli from public.clientes
  where ativo and public.chave_de_nome(nome) = v_chave
  order by criado_em, id
  limit 1;
  if found then
    return jsonb_build_object('id', v_cli.id, 'nome', v_cli.nome, 'tipo', v_cli.tipo, 'criado', false);
  end if;

  if p_tipo is null then
    raise exception 'Cliente novo: informe se é pessoa física ou jurídica.';
  end if;

  insert into public.clientes (nome, tipo, moeda, condicao_pagamento, condicao_dias, pendente)
  values (
    v_nome, p_tipo, 'BRL',
    case when p_tipo = 'pf' then 'avista' end,
    case when p_tipo = 'pf' then 0 end,
    true
  )
  returning * into v_cli;

  if v_sol is not null and p_tipo <> 'pf' then
    insert into public.cliente_solicitantes (cliente_id, nome) values (v_cli.id, v_sol);
  end if;

  return jsonb_build_object('id', v_cli.id, 'nome', v_cli.nome, 'tipo', v_cli.tipo, 'criado', true);
end $$;

comment on function public.criar_cliente_pendente(text, public.tipo_cliente, text) is
  'T-52 R2/R3: acha o cliente ativo de mesmo nome (sem diferença de maiúscula) ou cria um cliente pendente '
  '(BRL; PF = À vista; demais tipos sem condição de pagamento; solicitante informado, se não for PF). '
  'Coordenação e comercial.';

revoke execute on function public.criar_cliente_pendente(text, public.tipo_cliente, text) from public, anon;
grant execute on function public.criar_cliente_pendente(text, public.tipo_cliente, text) to authenticated;

-- 3. Solicitante novo (R4) -----------------------------------------------------------------------------------

create function public.acrescentar_solicitante(
  p_cliente_id uuid,
  p_nome text,
  p_email text default null
) returns uuid
language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  v_nome  text := btrim(regexp_replace(coalesce(p_nome, ''), '[[:space:]]+', ' ', 'g'));
  v_email text := nullif(btrim(coalesce(p_email, '')), '');
  v_chave text;
  v_tipo  public.tipo_cliente;
  v_ativo boolean;
  v_sol   public.cliente_solicitantes;
begin
  if not public.tem_perfil('{coordenacao,comercial}') then
    raise exception 'Você não tem permissão para cadastrar solicitantes pelo orçamento.' using errcode = '42501';
  end if;
  if v_nome = '' then
    raise exception 'Informe o nome do solicitante.';
  end if;
  v_chave := public.chave_de_nome(v_nome);

  -- Trava o cliente: duas pessoas acrescentando o mesmo nome ao mesmo tempo viram um só solicitante.
  select tipo, ativo into v_tipo, v_ativo from public.clientes where id = p_cliente_id for update;
  if not found or not v_ativo then
    raise exception 'Cliente não encontrado ou desativado.';
  end if;
  if v_tipo = 'pf' then
    raise exception 'Cliente pessoa física não tem solicitante.';
  end if;

  select * into v_sol from public.cliente_solicitantes
  where cliente_id = p_cliente_id and ativo and public.chave_de_nome(nome) = v_chave
  order by criado_em, id
  limit 1;
  if found then
    return v_sol.id;
  end if;

  select * into v_sol from public.cliente_solicitantes
  where cliente_id = p_cliente_id and not ativo and public.chave_de_nome(nome) = v_chave
  order by criado_em, id
  limit 1;
  if found then
    update public.cliente_solicitantes
    set ativo = true, email = coalesce(v_email, email)
    where id = v_sol.id;
  else
    insert into public.cliente_solicitantes (cliente_id, nome, email)
    values (p_cliente_id, v_nome, v_email)
    returning * into v_sol;
  end if;

  -- A janela do cliente aberta em outra tela percebe a mudança (trava de salvar_cliente).
  update public.clientes set atualizado_em = now() where id = p_cliente_id;
  return v_sol.id;
end $$;

comment on function public.acrescentar_solicitante(uuid, text, text) is
  'T-52 R4: acrescenta o solicitante ao cliente que não é pessoa física (mesmo nome ativo: devolve o dele; '
  'desativado: reativa). Coordenação e comercial.';

revoke execute on function public.acrescentar_solicitante(uuid, text, text) from public, anon;
grant execute on function public.acrescentar_solicitante(uuid, text, text) to authenticated;

-- 4. Fornecedor ou intérprete novo (R5) --------------------------------------------------------------------
-- Security definer: o comercial não grava em pessoas, externos, pares nem regras de cobrança. A função só cria
-- o cadastro pendente com valores fixos (nada vem de fora além do nome, da categoria e do par).

create function public.criar_externo_pendente(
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

  select id, nome, ativo into v_existe from public.pessoas
  where public.chave_de_nome(nome) = v_chave
  order by ativo desc, criado_em, id
  limit 1;
  if found then
    return jsonb_build_object('id', v_existe.id, 'nome', v_existe.nome, 'criado', false);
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

  return jsonb_build_object('id', v_id, 'nome', v_nome, 'criado', true);
end $$;

comment on function public.criar_externo_pendente(text, public.categoria_externo, text, text) is
  'T-52 R5: acha a pessoa de mesmo nome (sem diferença de maiúscula) ou cria um externo pendente: tradutor '
  '(ou intérprete), par de idiomas (não para intérprete), cobrança manual, pagamento 30 dias após a entrega. '
  'Coordenação e comercial.';

revoke execute on function public.criar_externo_pendente(text, public.categoria_externo, text, text) from public, anon;
grant execute on function public.criar_externo_pendente(text, public.categoria_externo, text, text) to authenticated;

-- 5. Auxiliar das transições: trava o orçamento e confere a versão (R14) -------------------------------------
-- Só funções do banco chamam; ninguém do app tem execute.

create function public.orcamento_travar(p_orcamento_id uuid, p_atualizado_em_esperado timestamptz)
returns public.orcamentos
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v public.orcamentos;
begin
  select * into v from public.orcamentos where id = p_orcamento_id for update;
  if not found then
    raise exception 'Orçamento não encontrado.';
  end if;
  if p_atualizado_em_esperado is not null and p_atualizado_em_esperado is distinct from v.atualizado_em then
    raise exception 'Este orçamento foi alterado por outra pessoa. Feche e abra de novo.' using errcode = 'PT409';
  end if;
  return v;
end $$;

revoke all on function public.orcamento_travar(uuid, timestamptz) from public, anon, authenticated, service_role;

-- 6. Reservar o número (R1, R2) ---------------------------------------------------------------------------
-- Invoker: o insert vale pela política e pelo grant por coluna do cabeçalho; o gatilho `orcamentos_numero`
-- (definer) dá o número na mesma transação. Se qualquer passo falha, o número volta junto.
-- p_dados: { cliente_id? | cliente_nome + cliente_tipo, solicitante_nome?, consultor_id?, recebido_em? }

create function public.reservar_numero_orcamento(p_dados jsonb) returns jsonb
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

  -- 3. Consultor, se veio: da equipe interna
  if v_consultor is not null
     and exists (select 1 from public.pessoas where id = v_consultor and tipo <> 'INT') then
    raise exception 'O consultor precisa ser da equipe interna.';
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

comment on function public.reservar_numero_orcamento(jsonb) is
  'T-52 R1/R2: cria o orçamento mínimo (só o cliente; cliente novo vira pendente) e devolve id, número e dados '
  'do cliente. O número nasce no insert (gatilho) e volta se algo falhar. Coordenação e comercial.';

revoke execute on function public.reservar_numero_orcamento(jsonb) from public, anon;
grant execute on function public.reservar_numero_orcamento(jsonb) to authenticated;

-- 7. Enviado (R6) ---------------------------------------------------------------------------------------------
-- Devolve a data gravada. O banco não recalcula "completo" nem "fornecedor pendente" (R12, D-06).

create function public.marcar_enviado(p_orcamento_id uuid, p_atualizado_em_esperado timestamptz default null)
returns timestamptz
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v    public.orcamentos;
  v_em timestamptz;
begin
  if not public.tem_perfil('{coordenacao,comercial}') then
    raise exception 'Você não tem permissão para marcar o orçamento como enviado.' using errcode = '42501';
  end if;
  v := public.orcamento_travar(p_orcamento_id, p_atualizado_em_esperado);
  if public.orcamento_tem_job(v.id) then
    raise exception 'Este orçamento já foi aprovado.';
  end if;
  if v.arquivado_em is not null then
    raise exception 'Este orçamento está arquivado.';
  end if;
  if v.enviado_em is not null then
    raise exception 'Este orçamento já foi enviado.';
  end if;
  -- cliente_id é obrigatório na tabela: não precisa conferir aqui.
  if v.consultor_id is null then
    raise exception 'Informe o consultor antes de marcar como enviado.';
  end if;
  if not exists (
    select 1 from public.orcamento_opcoes o join public.orcamento_itens i on i.opcao_id = o.id
    where o.orcamento_id = v.id
  ) then
    raise exception 'Acrescente pelo menos um serviço antes de marcar como enviado.';
  end if;

  update public.orcamentos set enviado_em = now() where id = v.id returning enviado_em into v_em;
  return v_em;
end $$;

comment on function public.marcar_enviado(uuid, timestamptz) is
  'T-52 R6: grava enviado_em. Recusa arquivado, já enviado, com job, sem consultor ou sem serviço. "Completo" e '
  '"sem fornecedor pendente" são regra do domínio (R12). Coordenação e comercial.';

revoke execute on function public.marcar_enviado(uuid, timestamptz) from public, anon;
grant execute on function public.marcar_enviado(uuid, timestamptz) to authenticated;

-- 8. Arquivar (R7) ---------------------------------------------------------------------------------------------
-- Só depois de enviado; motivo "recusado" ou "sem_resposta". "descartado" só pela função própria.

create function public.arquivar_orcamento(
  p_orcamento_id uuid,
  p_motivo text,
  p_atualizado_em_esperado timestamptz default null
) returns timestamptz
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v    public.orcamentos;
  v_em timestamptz;
begin
  if not public.tem_perfil('{coordenacao,comercial}') then
    raise exception 'Você não tem permissão para arquivar o orçamento.' using errcode = '42501';
  end if;
  if p_motivo is null or p_motivo not in ('recusado', 'sem_resposta') then
    raise exception 'Escolha o motivo: o cliente recusou ou o cliente não respondeu.';
  end if;
  v := public.orcamento_travar(p_orcamento_id, p_atualizado_em_esperado);
  if public.orcamento_tem_job(v.id) then
    raise exception 'Este orçamento já foi aprovado.';
  end if;
  if v.arquivado_em is not null then
    raise exception 'Este orçamento já está arquivado.';
  end if;
  if v.enviado_em is null then
    raise exception 'Só se arquiva um orçamento que já foi enviado.';
  end if;

  update public.orcamentos
  set arquivado_em = now(), motivo_arquivamento = p_motivo::public.motivo_arquivamento
  where id = v.id
  returning arquivado_em into v_em;
  return v_em;
end $$;

comment on function public.arquivar_orcamento(uuid, text, timestamptz) is
  'T-52 R7: arquiva com motivo (recusado ou sem_resposta) um orçamento enviado, sem job e ainda não arquivado. '
  'Devolve a data gravada. Coordenação e comercial.';

revoke execute on function public.arquivar_orcamento(uuid, text, timestamptz) from public, anon;
grant execute on function public.arquivar_orcamento(uuid, text, timestamptz) to authenticated;

-- 9. Reabrir (R8) -------------------------------------------------------------------------------------------------
-- Limpa o arquivamento (data e motivo, inclusive o descartado); o envio continua gravado. Devolve atualizado_em.

create function public.reabrir_orcamento(p_orcamento_id uuid, p_atualizado_em_esperado timestamptz default null)
returns timestamptz
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v           public.orcamentos;
  v_atualizado timestamptz;
begin
  if not public.tem_perfil('{coordenacao,comercial}') then
    raise exception 'Você não tem permissão para reabrir o orçamento.' using errcode = '42501';
  end if;
  v := public.orcamento_travar(p_orcamento_id, p_atualizado_em_esperado);
  if public.orcamento_tem_job(v.id) then
    raise exception 'Este orçamento já foi aprovado.';
  end if;
  if v.arquivado_em is null then
    raise exception 'Este orçamento não está arquivado.';
  end if;

  update public.orcamentos
  set arquivado_em = null, motivo_arquivamento = null
  where id = v.id
  returning atualizado_em into v_atualizado;
  return v_atualizado;
end $$;

comment on function public.reabrir_orcamento(uuid, timestamptz) is
  'T-52 R8: limpa arquivado_em e o motivo (inclusive descartado); não mexe em enviado_em. Devolve atualizado_em. '
  'Coordenação e comercial.';

revoke execute on function public.reabrir_orcamento(uuid, timestamptz) from public, anon;
grant execute on function public.reabrir_orcamento(uuid, timestamptz) to authenticated;

-- 10. Descartar (R9) -------------------------------------------------------------------------------------------------
-- Substitui o "Excluir": arquiva com o motivo "descartado" e NÃO devolve o número (nada se apaga).

create function public.descartar_orcamento(p_orcamento_id uuid, p_atualizado_em_esperado timestamptz default null)
returns timestamptz
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v    public.orcamentos;
  v_em timestamptz;
begin
  if not public.tem_perfil('{coordenacao,comercial}') then
    raise exception 'Você não tem permissão para descartar o orçamento.' using errcode = '42501';
  end if;
  v := public.orcamento_travar(p_orcamento_id, p_atualizado_em_esperado);
  if public.orcamento_tem_job(v.id) then
    raise exception 'Este orçamento já foi aprovado.';
  end if;
  if v.arquivado_em is not null then
    raise exception 'Este orçamento já está arquivado.';
  end if;
  if v.enviado_em is not null then
    raise exception 'Depois de enviado, use Arquivar em vez de Descartar.';
  end if;

  update public.orcamentos
  set arquivado_em = now(), motivo_arquivamento = 'descartado'
  where id = v.id
  returning arquivado_em into v_em;
  return v_em;
end $$;

comment on function public.descartar_orcamento(uuid, timestamptz) is
  'T-52 R9: arquiva com o motivo descartado um orçamento ainda não enviado. Não chama liberar_numero: o número '
  'fica com o orçamento (a sequência pode ter buracos). Devolve a data gravada. Coordenação e comercial.';

revoke execute on function public.descartar_orcamento(uuid, timestamptz) from public, anon;
grant execute on function public.descartar_orcamento(uuid, timestamptz) to authenticated;

-- 11. Padrão do cartório (R10) ---------------------------------------------------------------------------------------
-- Altera só preco_apostila e preco_reconhecimento_firma da linha única. Coordenação e comercial (o comercial não
-- altera configuracao_empresa de outro jeito). A auditoria da tabela é sem valores (T-14): registra quem, quando
-- e qual campo. Valor igual ao atual: não faz nada (e não deixa linha na auditoria). Devolve se alterou algo.

create function public.salvar_padrao_cartorio(
  p_apostila numeric default null,
  p_reconhecimento_firma numeric default null
) returns boolean
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_linhas integer;
begin
  if not public.tem_perfil('{coordenacao,comercial}') then
    raise exception 'Você não tem permissão para alterar o valor padrão do cartório.' using errcode = '42501';
  end if;
  if p_apostila is null and p_reconhecimento_firma is null then
    raise exception 'Informe o valor da apostila ou do reconhecimento de firma.';
  end if;
  if coalesce(p_apostila, 1) <= 0 or coalesce(p_reconhecimento_firma, 1) <= 0 then
    raise exception 'O valor precisa ser maior que zero.';
  end if;
  if coalesce(p_apostila, 0) <> round(coalesce(p_apostila, 0), 2)
     or coalesce(p_reconhecimento_firma, 0) <> round(coalesce(p_reconhecimento_firma, 0), 2) then
    raise exception 'Use no máximo 2 casas decimais.';
  end if;
  if coalesce(p_apostila, 0) >= 1000000000000 or coalesce(p_reconhecimento_firma, 0) >= 1000000000000 then
    raise exception 'Valor grande demais.';
  end if;

  perform 1 from public.configuracao_empresa where id for update;
  if not found then
    raise exception 'A configuração da empresa não foi encontrada.';
  end if;

  update public.configuracao_empresa
  set preco_apostila = coalesce(p_apostila, preco_apostila),
      preco_reconhecimento_firma = coalesce(p_reconhecimento_firma, preco_reconhecimento_firma)
  where id
    and ((p_apostila is not null and preco_apostila is distinct from p_apostila)
      or (p_reconhecimento_firma is not null and preco_reconhecimento_firma is distinct from p_reconhecimento_firma));
  get diagnostics v_linhas = row_count;
  return v_linhas > 0;
end $$;

comment on function public.salvar_padrao_cartorio(numeric, numeric) is
  'T-52 R10: altera só o valor padrão da apostila e/ou do reconhecimento de firma (maior que zero, até 2 casas). '
  'Coordenação e comercial; auditoria sem valores. Devolve se alterou algo.';

revoke execute on function public.salvar_padrao_cartorio(numeric, numeric) from public, anon;
grant execute on function public.salvar_padrao_cartorio(numeric, numeric) to authenticated;
