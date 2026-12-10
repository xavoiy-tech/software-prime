-- T-74 (N-42), parte B: prazos do job no banco. O prazo ao cliente só muda pelo comercial (direto, ou autorizando o
-- pedido da coordenação) e coordenação e comercial prorrogam os dois prazos em dias úteis. Regras: AGENTS.md (regras
-- 4, 5 e 7), docs/03 (alteração de prazo), docs/05 "Stand by", docs/12 §5 bug 8, docs/14 §3.2, §6, §14 e §15.7,
-- gestao/tarefas/T-74.md (R1 a R12, D1 a D6, Plano §3 e Revisão do PR #133).
--
-- Cinco funções (a "alterar_prazo_entrega" fica de fora: depende da pergunta aberta 1 da spec):
--   solicitar_prazo_cliente   coordenação pede a mudança do prazo ao cliente (pedido pendente, um por job)
--   alterar_prazo_cliente     comercial muda o prazo ao cliente na hora
--   responder_prazo_cliente   comercial autoriza (aplica) ou recusa o pedido pendente
--   cancelar_pedido_prazo     coordenação cancela o pedido pendente
--   prorrogar_prazos          coordenação ou comercial adiam os dois prazos N dias úteis (R5)
--
-- O banco confere, não calcula (D1): os dias úteis e as datas novas vêm da tela (src/domain/job/prazos.ts); o
-- "de" precisa ser o gravado (senão PT409) e "para - de" em dias corridos precisa ser pelo menos N. Com o job em
-- stand by nada grava (R6), para o desconto dos dias já prorrogados na saída do stand by nunca ficar errado.
-- A hora do prazo nunca muda.

-- 1. Campo do prazo e colunas novas do histórico (D2) -----------------------------------------------------------------

create type public.prazo_campo as enum ('entrega', 'cliente');

alter table public.prazo_historico
  add column campo public.prazo_campo not null default 'entrega',      -- as linhas da T-73 são todas de entrega
  add column motivo_resposta text;

comment on column public.prazo_historico.campo is
  'T-74: prazo que mudou ou que o pedido quer mudar (entrega = interno; cliente = o prometido ao cliente).';
comment on column public.prazo_historico.motivo_resposta is
  'T-74: motivo de quem recusou (opcional) ou texto do cancelamento pela coordenação; nulo nas demais linhas.';
comment on table public.prazo_historico is
  'T-73/T-74: registro das mudanças de prazo que o usuário vê (stand by, prorrogação, mudança direta do comercial) '
  'e os pedidos da coordenação (origem pedido: pendente, autorizado ou recusado).';

alter table public.prazo_historico
  add constraint prazo_historico_motivo_resposta check (motivo_resposta is null or btrim(motivo_resposta) <> ''),
  -- O prazo ao cliente não tem hora nem parte (só o prazo de entrega do job e o das partes têm).
  add constraint prazo_historico_cliente check (
    campo <> 'cliente' or (parte_id is null and de_hora is null and para_hora is null)
  ),
  -- Pedido: só do prazo ao cliente (o pedido do prazo de entrega, se vier, relaxa esta regra numa migração própria).
  add constraint prazo_historico_pedido_cliente check (origem <> 'pedido' or campo = 'cliente'),
  -- Só o pedido tem situação diferente de "aplicado".
  add constraint prazo_historico_pedido_situacao check ((origem = 'pedido') = (situacao <> 'aplicado')),
  add constraint prazo_historico_pendente check (
    situacao <> 'pendente' or (respondido_por is null and respondido_em is null)
  ),
  add constraint prazo_historico_respondido check (
    situacao not in ('autorizado', 'recusado') or (respondido_por is not null and respondido_em is not null)
  );

-- Um pedido pendente por job (R2).
create unique index prazo_historico_um_pedido on public.prazo_historico (job_id) where situacao = 'pendente';

-- A resposta ao pedido altera linha: a tabela passa a ser auditada (R8, D4). Leitura e grants ficam como estão
-- (coordenação, comercial e financeiro leem; ninguém grava direto pelo app; ninguém apaga). Sai de SEM_AUDITORIA.
select public.ativar_auditoria('public.prazo_historico');

-- 2. Internas (sem grant) -------------------------------------------------------------------------------------------

-- R3: o prazo ao cliente nunca é anterior ao prazo de entrega (mesmo dia vale; vazio não gera erro).
create function public.prazo_conferir_cliente(p_entrega date, p_cliente date) returns void
language plpgsql immutable set search_path = public, pg_temp as $$
begin
  if p_entrega is not null and p_cliente is not null and p_cliente < p_entrega then
    raise exception 'O prazo ao cliente (%) não pode ser anterior ao prazo de entrega (%).',
      to_char(p_cliente, 'DD/MM'), to_char(p_entrega, 'DD/MM');
  end if;
end $$;

comment on function public.prazo_conferir_cliente(date, date) is
  'T-74 R3 (interna): recusa o prazo ao cliente anterior ao prazo de entrega.';

-- R6: o job precisa estar ativo, não liberado e fora do stand by (mesmas frases da T-73). Recebe o id (e não a linha:
-- função que recebe a linha de jobs vira "campo calculado" nos tipos gerados do banco).
create function public.prazo_exigir_job_aberto(p_job_id uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_job public.jobs;
begin
  select * into v_job from public.jobs where id = p_job_id;
  if v_job.aprovacao_desfeita_em is not null then
    raise exception 'Este job não está mais ativo.';
  end if;
  if v_job.cancelado_em is not null then
    raise exception 'Este job foi cancelado.';
  end if;
  if v_job.liberado_em is not null then
    raise exception 'Este job já foi liberado ao cliente.';
  end if;
  if public.job_em_standby(p_job_id) then
    raise exception 'Este job está em stand by. Tire do stand by antes de mudar os prazos.';
  end if;
end $$;

comment on function public.prazo_exigir_job_aberto(uuid) is
  'T-74 R6 (interna): recusa o job desfeito, cancelado, liberado ou em stand by (o job já vem travado).';

-- Trava o job (job_travar) e exige que esteja aberto para mudar prazo.
create function public.job_para_prazo(p_job_id uuid) returns public.jobs
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_job public.jobs;
begin
  v_job := public.job_travar(p_job_id);
  perform public.prazo_exigir_job_aberto(v_job.id);
  return v_job;
end $$;

comment on function public.job_para_prazo(uuid) is
  'T-74 (interna): trava o job (job_travar) e recusa o desfeito, cancelado, liberado ou em stand by. Devolve a linha.';

revoke all on function public.prazo_conferir_cliente(date, date) from public, anon, authenticated, service_role;
revoke all on function public.prazo_exigir_job_aberto(uuid) from public, anon, authenticated, service_role;
revoke all on function public.job_para_prazo(uuid) from public, anon, authenticated, service_role;

-- 3. Coordenação pede a mudança do prazo ao cliente (R2) -------------------------------------------------------------

create function public.solicitar_prazo_cliente(
  p_job_id uuid,
  p_de date,
  p_para date,
  p_motivo text
) returns public.prazo_historico
language plpgsql security definer set search_path = public, pg_temp set lock_timeout = '5s' as $$
declare
  v_motivo  text := btrim(coalesce(p_motivo, ''), E' \t\r\n');
  v_eu      uuid := public.pessoa_atual_id();
  v_job     public.jobs;
  v_pedido  public.prazo_historico;
begin
  if not public.tem_perfil('{coordenacao}') then
    raise exception 'Só a coordenação pede a mudança do prazo ao cliente.' using errcode = '42501';
  end if;
  if v_motivo = '' then
    raise exception 'Informe o motivo.';
  end if;
  if p_para is null then
    raise exception 'Informe o novo prazo.';
  end if;

  v_job := public.job_para_prazo(p_job_id);

  select * into v_pedido from public.prazo_historico h where h.job_id = v_job.id and h.situacao = 'pendente';
  if v_pedido.id is not null then
    if v_pedido.campo = 'cliente' and v_pedido.para_data = p_para and v_pedido.de_data is not distinct from p_de
       and v_pedido.motivo = v_motivo then
      return v_pedido;                                               -- clique duplo: nada gravado
    end if;
    raise exception 'Já existe um pedido aguardando resposta do comercial.';
  end if;

  if v_job.prazo_cliente is distinct from p_de then
    raise exception 'Os prazos deste job foram alterados por outra pessoa. Feche e abra de novo.' using errcode = 'PT409';
  end if;
  if p_para = p_de then
    raise exception 'O novo prazo é igual ao atual.';
  end if;
  perform public.prazo_conferir_cliente(v_job.prazo, p_para);

  perform set_config('app.contexto', format('pedido de prazo ao cliente do job %s', v_job.numero), true);
  insert into public.prazo_historico
    (job_id, campo, de_data, para_data, motivo, origem, situacao, solicitado_por)
  values
    (v_job.id, 'cliente', p_de, p_para, v_motivo, 'pedido', 'pendente', v_eu)
  returning * into v_pedido;

  perform public.avisar(
    'prazo_pedido', p_job_id := v_job.id, p_perfis := '{comercial}', p_sem_pessoa := v_eu,
    p_texto := case when p_de is null then '' else 'do dia ' || to_char(p_de, 'DD/MM') || ' ' end
               || 'para ' || to_char(p_para, 'DD/MM') || ' · ' || v_motivo,
    p_dados := jsonb_build_object('campo', 'cliente', 'pedido_id', v_pedido.id));
  return v_pedido;
end $$;

comment on function public.solicitar_prazo_cliente(uuid, date, date, text) is
  'T-74 R2: a coordenação pede ao comercial a mudança do prazo ao cliente (pedido pendente, um por job; repetir o '
  'mesmo pedido devolve o pendente). Avisa o comercial. Só a coordenação; recusa job desfeito, cancelado, liberado '
  'ou em stand by; prazo ao cliente anterior ao de entrega recusado (R3); conflito = PT409.';

-- 4. Comercial muda o prazo ao cliente na hora (R1) ---------------------------------------------------------------------

create function public.alterar_prazo_cliente(
  p_job_id uuid,
  p_de date,
  p_para date,
  p_motivo text
) returns public.prazo_historico
language plpgsql security definer set search_path = public, pg_temp set lock_timeout = '5s' as $$
declare
  v_motivo text := btrim(coalesce(p_motivo, ''), E' \t\r\n');
  v_eu     uuid := public.pessoa_atual_id();
  v_job    public.jobs;
  v_linha  public.prazo_historico;
begin
  if not public.tem_perfil('{comercial}') then
    raise exception 'Só o comercial altera o prazo ao cliente.' using errcode = '42501';
  end if;
  if v_motivo = '' then
    raise exception 'Informe o motivo.';
  end if;
  if p_para is null then
    raise exception 'Informe o novo prazo.';
  end if;

  v_job := public.job_para_prazo(p_job_id);

  if exists (select 1 from public.prazo_historico h where h.job_id = v_job.id and h.situacao = 'pendente') then
    raise exception 'Responda primeiro ao pedido da coordenação.';
  end if;
  if v_job.prazo_cliente is distinct from p_de then
    raise exception 'Os prazos deste job foram alterados por outra pessoa. Feche e abra de novo.' using errcode = 'PT409';
  end if;
  if p_para = p_de then
    raise exception 'O novo prazo é igual ao atual.';
  end if;
  perform public.prazo_conferir_cliente(v_job.prazo, p_para);

  perform set_config('app.contexto', format('prazo ao cliente do job %s', v_job.numero), true);
  update public.jobs set prazo_cliente = p_para where id = v_job.id;
  insert into public.prazo_historico
    (job_id, campo, de_data, para_data, motivo, origem, situacao, solicitado_por)
  values
    (v_job.id, 'cliente', p_de, p_para, v_motivo, 'manual', 'aplicado', v_eu)
  returning * into v_linha;

  perform public.avisar(
    'prazo_resposta', p_job_id := v_job.id, p_perfis := '{coordenacao}', p_sem_pessoa := v_eu,
    p_texto := 'Prazo ao cliente alterado de ' || coalesce(to_char(p_de, 'DD/MM'), '—') || ' para '
               || to_char(p_para, 'DD/MM') || ' · ' || v_motivo,
    p_dados := jsonb_build_object('campo', 'cliente'));
  return v_linha;
end $$;

comment on function public.alterar_prazo_cliente(uuid, date, date, text) is
  'T-74 R1: o comercial muda o prazo ao cliente na hora, com motivo; grava o registro e avisa a coordenação. Só o '
  'comercial; recusa com pedido pendente, job desfeito, cancelado, liberado ou em stand by; R3; conflito = PT409.';

-- 5. Comercial responde ao pedido (R2) -----------------------------------------------------------------------------------

create function public.responder_prazo_cliente(
  p_pedido_id uuid,
  p_autorizar boolean,
  p_motivo_resposta text default null
) returns public.prazo_historico
language plpgsql security definer set search_path = public, pg_temp set lock_timeout = '5s' as $$
declare
  v_resp   text := nullif(btrim(coalesce(p_motivo_resposta, ''), E' \t\r\n'), '');
  v_eu     uuid := public.pessoa_atual_id();
  v_job_id uuid;
  v_job    public.jobs;
  v_pedido public.prazo_historico;
begin
  if not public.tem_perfil('{comercial}') then
    raise exception 'Só o comercial responde ao pedido de mudança do prazo ao cliente.' using errcode = '42501';
  end if;
  if p_autorizar is null then
    raise exception 'Informe se autoriza ou recusa.';
  end if;

  select h.job_id into v_job_id from public.prazo_historico h where h.id = p_pedido_id and h.origem = 'pedido';
  if v_job_id is null then
    raise exception 'Pedido não encontrado.';
  end if;

  v_job := public.job_travar(v_job_id);
  select * into v_pedido from public.prazo_historico h where h.id = p_pedido_id for update;
  if v_pedido.situacao <> 'pendente' then
    raise exception 'Este pedido já foi respondido.' using errcode = 'PT409';
  end if;

  perform set_config('app.contexto', format('resposta ao pedido de prazo do job %s', v_job.numero), true);
  if p_autorizar then
    perform public.prazo_exigir_job_aberto(v_job.id);
    if v_job.prazo_cliente is distinct from v_pedido.de_data then
      raise exception 'O prazo mudou desde o pedido. Recuse e peça de novo.' using errcode = 'PT409';
    end if;
    perform public.prazo_conferir_cliente(v_job.prazo, v_pedido.para_data);
    update public.jobs set prazo_cliente = v_pedido.para_data where id = v_job.id;
  end if;

  update public.prazo_historico
  set situacao = case when p_autorizar then 'autorizado'::public.prazo_situacao else 'recusado'::public.prazo_situacao end,
      respondido_por = v_eu, respondido_em = now(), motivo_resposta = v_resp
  where id = v_pedido.id
  returning * into v_pedido;

  -- Quem pediu e a coordenação toda recebem o resultado (nunca quem respondeu).
  perform public.avisar(
    'prazo_resposta', p_job_id := v_job.id, p_pessoas := array[v_pedido.solicitado_por], p_perfis := '{coordenacao}',
    p_sem_pessoa := v_eu,
    p_texto := 'Pedido de alteração do prazo ao cliente para ' || to_char(v_pedido.para_data, 'DD/MM')
               || case when p_autorizar then ' autorizado' else ' recusado' end
               || coalesce(' · ' || v_resp, ''),
    p_dados := jsonb_build_object('campo', 'cliente', 'pedido_id', v_pedido.id, 'autorizado', p_autorizar));
  return v_pedido;
end $$;

comment on function public.responder_prazo_cliente(uuid, boolean, text) is
  'T-74 R2: o comercial autoriza (aplica o prazo ao cliente se ele ainda é o que o pedido viu e R3 vale) ou recusa o '
  'pedido pendente (recusar vale em qualquer situação do job). Avisa quem pediu e a coordenação. Pedido já '
  'respondido = PT409.';

-- 6. Coordenação cancela o pedido pendente (D5) --------------------------------------------------------------------------

create function public.cancelar_pedido_prazo(p_pedido_id uuid) returns public.prazo_historico
language plpgsql security definer set search_path = public, pg_temp set lock_timeout = '5s' as $$
declare
  v_job_id uuid;
  v_pedido public.prazo_historico;
begin
  if not public.tem_perfil('{coordenacao}') then
    raise exception 'Só a coordenação cancela o pedido de mudança do prazo ao cliente.' using errcode = '42501';
  end if;

  select h.job_id into v_job_id from public.prazo_historico h where h.id = p_pedido_id and h.origem = 'pedido';
  if v_job_id is null then
    raise exception 'Pedido não encontrado.';
  end if;

  perform public.job_travar(v_job_id);
  select * into v_pedido from public.prazo_historico h where h.id = p_pedido_id for update;
  if v_pedido.situacao <> 'pendente' then
    raise exception 'Este pedido já foi respondido.' using errcode = 'PT409';
  end if;

  perform set_config('app.contexto', 'cancelamento do pedido de prazo', true);
  update public.prazo_historico
  set situacao = 'recusado', respondido_por = public.pessoa_atual_id(), respondido_em = now(),
      motivo_resposta = 'Pedido cancelado por quem pediu.'
  where id = v_pedido.id
  returning * into v_pedido;
  return v_pedido;
end $$;

comment on function public.cancelar_pedido_prazo(uuid) is
  'T-74 D5: a coordenação cancela o pedido pendente (vira recusado com o texto "Pedido cancelado por quem pediu." e '
  'quem cancelou em respondido_por). Qualquer pessoa da coordenação; sem aviso; vale em qualquer situação do job.';

-- 7. Prorrogar os dois prazos em dias úteis (R5) -----------------------------------------------------------------------
-- A hora do prazo e as etapas não mudam. As duas linhas do histórico (entrega e cliente) não levam hora: o texto do
-- registro fica "de 10/12 para 14/12". Prazo ao cliente vazio continua vazio (os dois "cliente" nulos).
-- R3 só recusa quando a prorrogação PIORA a relação (Revisão do PR #133, item 1): job antigo com o prazo ao cliente
-- já antes do de entrega anda normalmente, para não travar ninguém.

create function public.prorrogar_prazos(
  p_job_id uuid,
  p_dias integer,
  p_entrega_de date,
  p_entrega_para date,
  p_cliente_de date,
  p_cliente_para date
) returns jsonb
language plpgsql security definer set search_path = public, pg_temp set lock_timeout = '5s' as $$
declare
  v_eu     uuid := public.pessoa_atual_id();
  v_job    public.jobs;
  v_motivo text;
  v_aviso  public.perfil[];
begin
  if not public.tem_perfil('{coordenacao,comercial}') then
    raise exception 'Só a coordenação e o comercial prorrogam os prazos.' using errcode = '42501';
  end if;

  v_job := public.job_para_prazo(p_job_id);

  if v_job.prazo is distinct from p_entrega_de or v_job.prazo_cliente is distinct from p_cliente_de then
    raise exception 'Os prazos deste job foram alterados por outra pessoa. Feche e abra de novo.' using errcode = 'PT409';
  end if;
  if p_dias is null or p_dias < 1 or p_dias > 120 then
    raise exception 'Informe um número inteiro de 1 a 120 dias úteis.';
  end if;
  if p_entrega_de is null then
    raise exception 'Este job não tem prazo de entrega.';
  end if;
  if p_entrega_para is null or p_entrega_para - p_entrega_de < p_dias
     or (p_cliente_de is null) <> (p_cliente_para is null)
     or p_cliente_para - p_cliente_de < p_dias then
    raise exception 'Dados inválidos (prazos).';
  end if;
  if exists (select 1 from public.prazo_historico h where h.job_id = v_job.id and h.situacao = 'pendente') then
    raise exception 'Responda ou cancele o pedido de mudança do prazo ao cliente antes de prorrogar.';
  end if;
  if p_cliente_de >= p_entrega_de then                                 -- estava em ordem: continua em ordem
    perform public.prazo_conferir_cliente(p_entrega_para, p_cliente_para);
  end if;

  v_motivo := 'prorrogado em ' || case when p_dias = 1 then '1 dia útil' else p_dias || ' dias úteis' end;
  perform set_config('app.contexto', format('prorrogação de prazos do job %s', v_job.numero), true);
  update public.jobs set prazo = p_entrega_para, prazo_cliente = p_cliente_para where id = v_job.id;
  insert into public.prazo_historico
    (job_id, campo, de_data, para_data, motivo, origem, situacao, solicitado_por)
  values
    (v_job.id, 'entrega', p_entrega_de, p_entrega_para, v_motivo, 'manual', 'aplicado', v_eu);
  if p_cliente_de is not null then
    insert into public.prazo_historico
      (job_id, campo, de_data, para_data, motivo, origem, situacao, solicitado_por)
    values
      (v_job.id, 'cliente', p_cliente_de, p_cliente_para, v_motivo, 'manual', 'aplicado', v_eu);
  end if;

  -- A outra parte fica sabendo (R7): a coordenação prorrogou, avisa o comercial; o comercial prorrogou, a coordenação.
  v_aviso := case when public.perfil_atual() = 'coordenacao' then '{comercial}'::public.perfil[]
                  else '{coordenacao}'::public.perfil[] end;
  perform public.avisar(
    'prazo_resposta', p_job_id := v_job.id, p_perfis := v_aviso, p_sem_pessoa := v_eu,
    p_texto := 'Prazos prorrogados em ' || case when p_dias = 1 then '1 dia útil' else p_dias || ' dias úteis' end
               || ': entrega ' || to_char(p_entrega_de, 'DD/MM') || ' → ' || to_char(p_entrega_para, 'DD/MM')
               || case when p_cliente_de is null then ''
                       else ' · cliente ' || to_char(p_cliente_de, 'DD/MM') || ' → ' || to_char(p_cliente_para, 'DD/MM')
                  end,
    p_dados := jsonb_build_object('dias', p_dias));
  return jsonb_build_object('prazo', p_entrega_para, 'prazo_cliente', p_cliente_para);
end $$;

comment on function public.prorrogar_prazos(uuid, integer, date, date, date, date) is
  'T-74 R5: adia o prazo de entrega e o prazo ao cliente N dias úteis (datas calculadas na tela; o banco confere o '
  '"de" e que andou pelo menos N dias corridos), grava duas linhas de histórico na mesma transação e avisa a outra '
  'parte. Coordenação ou comercial; recusa com pedido pendente, job desfeito, cancelado, liberado ou em stand by.';

revoke all on function public.solicitar_prazo_cliente(uuid, date, date, text) from public, anon, authenticated, service_role;
grant execute on function public.solicitar_prazo_cliente(uuid, date, date, text) to authenticated;
revoke all on function public.alterar_prazo_cliente(uuid, date, date, text) from public, anon, authenticated, service_role;
grant execute on function public.alterar_prazo_cliente(uuid, date, date, text) to authenticated;
revoke all on function public.responder_prazo_cliente(uuid, boolean, text) from public, anon, authenticated, service_role;
grant execute on function public.responder_prazo_cliente(uuid, boolean, text) to authenticated;
revoke all on function public.cancelar_pedido_prazo(uuid) from public, anon, authenticated, service_role;
grant execute on function public.cancelar_pedido_prazo(uuid) to authenticated;
revoke all on function public.prorrogar_prazos(uuid, integer, date, date, date, date)
  from public, anon, authenticated, service_role;
grant execute on function public.prorrogar_prazos(uuid, integer, date, date, date, date) to authenticated;
