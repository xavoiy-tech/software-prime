-- T-161 (4ª rodada, pergunta 11): a coordenação pede ao comercial a mudança do prazo de entrega (interno) e ele autoriza ou
-- recusa, como já acontece com o prazo ao cliente. Regras: AGENTS.md (regras 4, 5 e 7), docs/03 (alteração de prazo),
-- docs/14 §3.2 e §6, gestao/tarefas/T-161.md (D1 a D10).
--
-- Um pedido muda um prazo só (a coluna "campo" do registro diz qual) e continua havendo um pedido pendente por job. O
-- desenho reaproveita a tabela prazo_historico e as funções do pedido existente:
--   prazo_pedir               (nova, interna, sem grant) o corpo do pedido, generalizado pelo campo (entrega ou cliente)
--   solicitar_prazo_cliente   (substitui, mesma assinatura e permissão) só confere o perfil e chama prazo_pedir
--   solicitar_prazo_entrega   (nova) a coordenação pede a mudança do prazo de entrega
--   responder_prazo_cliente   (substitui, mesma assinatura) passa a olhar o campo do pedido ao autorizar
--   alterar_prazo_entrega     (substitui, mesma assinatura) recusa com pedido de entrega pendente
-- Não mudam: cancelar_pedido_prazo, liberar_job, desfazer_aprovacao e prazo_encerrar_pedido (trabalham por job) nem
-- prorrogar_prazos (ambiguidade H: segue direto, provisório). A hora do prazo de entrega nunca muda e a data nova não
-- precisa ser dia útil (como na mudança direta do comercial). Nenhum valor em dinheiro entra nem sai.

-- 1. Tabela: o pedido pode ser de entrega (a única mudança de esquema) ---------------------------------------------------------
-- A restrição antiga (pedido só do prazo ao cliente) sai; no lugar, o pedido nunca é de uma parte. O pedido do prazo de entrega
-- não leva hora (de_hora e para_hora nulos), igual ao do prazo ao cliente. Leitura, grants e auditoria ficam como estão.

alter table public.prazo_historico drop constraint prazo_historico_pedido_cliente;
alter table public.prazo_historico
  add constraint prazo_historico_pedido_do_job check (origem <> 'pedido' or parte_id is null),
  add constraint prazo_historico_pedido_sem_hora check (origem <> 'pedido' or (de_hora is null and para_hora is null));

comment on table public.prazo_historico is
  'T-73/T-74/T-161: registro das mudanças de prazo que o usuário vê (stand by, prorrogação, mudança direta do comercial) '
  'e os pedidos da coordenação para mudar o prazo de entrega ou o prazo ao cliente (origem pedido: pendente, '
  'autorizado ou recusado; um pendente por job).';

-- 2. Interna: o pedido de mudança de um prazo (D3) ------------------------------------------------------------------------------
-- O perfil já foi conferido por quem chama. Mesmas conferências e frases do pedido do prazo ao cliente, por campo.

create function public.prazo_pedir(
  p_job_id uuid,
  p_campo public.prazo_campo,
  p_de date,
  p_para date,
  p_motivo text
) returns public.prazo_historico
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_motivo text := btrim(coalesce(p_motivo, ''), E' \t\r\n');
  v_eu     uuid := public.pessoa_atual_id();
  v_job    public.jobs;
  v_atual  date;
  v_pedido public.prazo_historico;
begin
  if v_motivo = '' then
    raise exception 'Informe o motivo.';
  end if;
  if p_para is null then
    raise exception 'Informe o novo prazo.';
  end if;

  v_job := public.job_para_prazo(p_job_id);

  select * into v_pedido from public.prazo_historico h where h.job_id = v_job.id and h.situacao = 'pendente';
  if v_pedido.id is not null then
    if v_pedido.campo = p_campo and v_pedido.para_data = p_para and v_pedido.de_data is not distinct from p_de
       and v_pedido.motivo = v_motivo then
      return v_pedido;                                               -- clique duplo: nada gravado
    end if;
    raise exception 'Já existe um pedido aguardando resposta do comercial.';
  end if;

  if p_campo = 'entrega' then
    if v_job.prazo is null then
      raise exception 'Este job não tem prazo de entrega.';
    end if;
    v_atual := v_job.prazo;
  else
    v_atual := v_job.prazo_cliente;
  end if;
  if v_atual is distinct from p_de then
    raise exception 'Os prazos deste job foram alterados por outra pessoa. Feche e abra de novo.' using errcode = 'PT409';
  end if;
  if p_para = p_de then
    raise exception 'O novo prazo é igual ao atual.';
  end if;

  if p_campo = 'entrega' then
    -- R3: a coordenação não altera o prazo ao cliente; se a entrega nova passa dele, pede-se antes a mudança do cliente.
    if v_job.prazo_cliente is not null and v_job.prazo_cliente < p_para then
      raise exception 'O prazo ao cliente (%) não pode ser anterior ao prazo de entrega (%). Peça antes a mudança do prazo ao cliente.',
        to_char(v_job.prazo_cliente, 'DD/MM'), to_char(p_para, 'DD/MM');
    end if;
  else
    perform public.prazo_conferir_cliente(v_job.prazo, p_para);
  end if;

  perform set_config('app.contexto',
    format('pedido de prazo %s do job %s', case p_campo when 'entrega' then 'de entrega' else 'ao cliente' end, v_job.numero), true);
  insert into public.prazo_historico
    (job_id, campo, de_data, para_data, motivo, origem, situacao, solicitado_por)
  values
    (v_job.id, p_campo, p_de, p_para, v_motivo, 'pedido', 'pendente', v_eu)
  returning * into v_pedido;

  perform public.avisar(
    'prazo_pedido', p_job_id := v_job.id, p_perfis := '{comercial}', p_sem_pessoa := v_eu,
    p_texto := 'do ' || case p_campo when 'entrega' then 'prazo de entrega' else 'prazo ao cliente' end
               || case when p_de is null then ' ' else ', do dia ' || to_char(p_de, 'DD/MM') || ' ' end
               || 'para ' || to_char(p_para, 'DD/MM') || ' · ' || v_motivo,
    p_dados := jsonb_build_object('campo', p_campo::text, 'pedido_id', v_pedido.id));
  return v_pedido;
end $$;

comment on function public.prazo_pedir(uuid, public.prazo_campo, date, date, text) is
  'T-161 (interna): grava o pedido de mudança de um prazo (entrega ou cliente) do job travado, com as conferências e o aviso '
  'ao comercial; repetir o mesmo pedido devolve o pendente. O perfil é conferido por quem chama.';

revoke all on function public.prazo_pedir(uuid, public.prazo_campo, date, date, text) from public, anon, authenticated, service_role;

-- 3. Coordenação pede a mudança do prazo ao cliente e do prazo de entrega (D4, D5) ------------------------------------------------
-- A função do prazo ao cliente é a mesma da T-74 (20261210150000), mesma assinatura e grants; só o corpo passou para prazo_pedir.

create or replace function public.solicitar_prazo_cliente(
  p_job_id uuid,
  p_de date,
  p_para date,
  p_motivo text
) returns public.prazo_historico
language plpgsql security definer set search_path = public, pg_temp set lock_timeout = '5s' as $$
begin
  if not public.tem_perfil('{coordenacao}') then
    raise exception 'Só a coordenação pede a mudança do prazo ao cliente.' using errcode = '42501';
  end if;
  return public.prazo_pedir(p_job_id, 'cliente', p_de, p_para, p_motivo);
end $$;

comment on function public.solicitar_prazo_cliente(uuid, date, date, text) is
  'T-74 R2: a coordenação pede ao comercial a mudança do prazo ao cliente (pedido pendente, um por job; repetir o '
  'mesmo pedido devolve o pendente). Avisa o comercial. Só a coordenação; recusa job desfeito, cancelado, liberado '
  'ou em stand by; prazo ao cliente anterior ao de entrega recusado (R3); conflito = PT409.';

create function public.solicitar_prazo_entrega(
  p_job_id uuid,
  p_de date,
  p_para date,
  p_motivo text
) returns public.prazo_historico
language plpgsql security definer set search_path = public, pg_temp set lock_timeout = '5s' as $$
begin
  if not public.tem_perfil('{coordenacao}') then
    raise exception 'Só a coordenação pede a mudança do prazo de entrega.' using errcode = '42501';
  end if;
  return public.prazo_pedir(p_job_id, 'entrega', p_de, p_para, p_motivo);
end $$;

comment on function public.solicitar_prazo_entrega(uuid, date, date, text) is
  'T-161 (4ª rodada, pergunta 11): a coordenação pede ao comercial a mudança do prazo de entrega (pedido pendente, um por '
  'job, de qualquer prazo; repetir o mesmo pedido devolve o pendente). Avisa o comercial. Só a coordenação; recusa job '
  'desfeito, cancelado, liberado ou em stand by, job sem prazo de entrega e nova entrega depois do prazo ao cliente (R3); '
  'conflito = PT409. A hora e o prazo ao cliente não mudam.';

revoke all on function public.solicitar_prazo_entrega(uuid, date, date, text) from public, anon, authenticated, service_role;
grant execute on function public.solicitar_prazo_entrega(uuid, date, date, text) to authenticated;

-- 4. Comercial responde ao pedido de qualquer prazo (D6) ----------------------------------------------------------------------------
-- Mesma função da T-74 (20261210150000), mesma assinatura e grants; autorizar passa a olhar o campo do pedido.

create or replace function public.responder_prazo_cliente(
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
    raise exception 'Só o comercial responde ao pedido de mudança de prazo.' using errcode = '42501';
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
    if v_pedido.campo = 'entrega' then
      if v_job.prazo is distinct from v_pedido.de_data then
        raise exception 'O prazo mudou desde o pedido. Recuse e peça de novo.' using errcode = 'PT409';
      end if;
      perform public.prazo_conferir_cliente(v_pedido.para_data, v_job.prazo_cliente);   -- R3 com o prazo ao cliente de agora
      update public.jobs set prazo = v_pedido.para_data where id = v_job.id;          -- a hora e o prazo ao cliente não mudam
    else
      if v_job.prazo_cliente is distinct from v_pedido.de_data then
        raise exception 'O prazo mudou desde o pedido. Recuse e peça de novo.' using errcode = 'PT409';
      end if;
      perform public.prazo_conferir_cliente(v_job.prazo, v_pedido.para_data);
      update public.jobs set prazo_cliente = v_pedido.para_data where id = v_job.id;
    end if;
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
    p_texto := 'Pedido de alteração do ' || case v_pedido.campo when 'entrega' then 'prazo de entrega' else 'prazo ao cliente' end
               || ' para ' || to_char(v_pedido.para_data, 'DD/MM')
               || case when p_autorizar then ' autorizado' else ' recusado' end
               || coalesce(' · ' || v_resp, ''),
    p_dados := jsonb_build_object('campo', v_pedido.campo::text, 'pedido_id', v_pedido.id, 'autorizado', p_autorizar));
  return v_pedido;
end $$;

comment on function public.responder_prazo_cliente(uuid, boolean, text) is
  'T-74 R2 e T-161: o comercial autoriza (aplica o prazo do pedido, de entrega ou ao cliente, se ele ainda é o que o '
  'pedido viu e R3 vale com o outro prazo de agora) ou recusa o pedido pendente (recusar vale em qualquer situação do '
  'job). Avisa quem pediu e a coordenação. Pedido já respondido = PT409.';

-- 5. Comercial muda o prazo de entrega na hora: não com pedido de entrega pendente (D8) --------------------------------------------
-- Mesma função da T-74 (20261211160000), mesma assinatura e grants; só entra a recusa com o pedido de entrega pendente. O
-- pedido pendente do prazo ao cliente continua não impedindo a mudança (a R3 na hora de autorizar protege).

create or replace function public.alterar_prazo_entrega(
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
    raise exception 'Só o comercial altera o prazo de entrega.' using errcode = '42501';
  end if;
  if v_motivo = '' then
    raise exception 'Informe o motivo.';
  end if;
  if p_para is null then
    raise exception 'Informe o novo prazo.';
  end if;

  v_job := public.job_para_prazo(p_job_id);

  if exists (
    select 1 from public.prazo_historico h
    where h.job_id = v_job.id and h.situacao = 'pendente' and h.campo = 'entrega'
  ) then
    raise exception 'Responda primeiro ao pedido da coordenação.';
  end if;
  if v_job.prazo is null then
    raise exception 'Este job não tem prazo de entrega.';
  end if;
  if v_job.prazo is distinct from p_de then
    raise exception 'Os prazos deste job foram alterados por outra pessoa. Feche e abra de novo.' using errcode = 'PT409';
  end if;
  if p_para = p_de then
    raise exception 'O novo prazo é igual ao atual.';
  end if;
  -- R3 (o novo prazo de entrega não passa do prazo ao cliente): quem muda os dois é o próprio comercial.
  if v_job.prazo_cliente is not null and v_job.prazo_cliente < p_para then
    raise exception 'O prazo ao cliente (%) não pode ser anterior ao prazo de entrega (%). Altere antes o prazo ao cliente.',
      to_char(v_job.prazo_cliente, 'DD/MM'), to_char(p_para, 'DD/MM');
  end if;

  perform set_config('app.contexto', format('prazo de entrega do job %s', v_job.numero), true);
  update public.jobs set prazo = p_para where id = v_job.id;
  insert into public.prazo_historico
    (job_id, campo, de_data, para_data, motivo, origem, situacao, solicitado_por)
  values
    (v_job.id, 'entrega', p_de, p_para, v_motivo, 'manual', 'aplicado', v_eu)
  returning * into v_linha;

  perform public.avisar(
    'prazo_resposta', p_job_id := v_job.id, p_perfis := '{coordenacao}', p_sem_pessoa := v_eu,
    p_texto := 'Prazo de entrega alterado de ' || to_char(p_de, 'DD/MM') || ' para ' || to_char(p_para, 'DD/MM')
               || ' · ' || v_motivo,
    p_dados := jsonb_build_object('campo', 'entrega'));
  return v_linha;
end $$;

comment on function public.alterar_prazo_entrega(uuid, date, date, text) is
  'T-74 R4 (4ª rodada) e T-161: o comercial muda o prazo de entrega na hora, com motivo; grava o registro e avisa a '
  'coordenação. Só o comercial; recusa com pedido de entrega pendente, job desfeito, cancelado, liberado ou em stand by, '
  'job sem prazo de entrega e novo prazo depois do prazo ao cliente (R3); a hora e o prazo ao cliente não mudam; '
  'conflito = PT409.';
