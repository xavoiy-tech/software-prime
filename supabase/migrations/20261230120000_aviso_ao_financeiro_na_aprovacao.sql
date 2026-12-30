-- T-194 (resposta de 30/12 à rodada 6, pergunta 4) — o financeiro é avisado na própria aprovação. O aviso saía só ao
-- fechar a janela "Job criado" (confirmar_job_criado); se ela era interrompida, o financeiro nunca sabia.
-- aprovar_orcamento é a mesma de 20261210140000_trabalho_sem_cobranca.sql, mesma assinatura e permissões (create or
-- replace mantém os grants); entra só o bloco 13. confirmar_job_criado não muda. Não altera nem apaga registro
-- lançado: quem já estava aprovado sem aviso continua como está.

create or replace function public.aprovar_orcamento(
  p_orcamento_id uuid,
  p_opcao_id uuid,
  p_etapas jsonb,
  p_prazo jsonb,
  p_valor numeric,
  p_atualizado_em_esperado timestamptz default null
) returns jsonb
language plpgsql security definer set search_path = public, pg_temp set lock_timeout = '5s' as $$
declare
  v_eu           uuid := public.pessoa_atual_id();
  v_orc          public.orcamentos;
  v_opcao        public.orcamento_opcoes;
  v_job          public.jobs;
  v_original     public.jobs;
  v_prazo        date;
  v_prazo_hora   time;
  v_prazo_cli    date;
  v_tipo         public.prazo_tipo;
  v_itens        uuid[];
  v_ligados      uuid[];
  v_job_itens    uuid[];
  v_qtd          integer;
  v_distintas    integer;
  v_min          integer;
  v_max          integer;
  v_falta        integer;
  v_so_interp    boolean;
  v_minimo_antes numeric(14,2);
  v_numero       integer;
  v_rotulo       text;
  v_copia        jsonb;
begin
  -- 1. Perfil (R2)
  if not public.tem_perfil('{coordenacao,comercial}') then
    raise exception 'Você não tem permissão para aprovar orçamentos.' using errcode = '42501';
  end if;

  -- 2. Formato (nada é gravado antes daqui)
  if p_etapas is null or jsonb_typeof(p_etapas) <> 'array' or p_prazo is null or jsonb_typeof(p_prazo) <> 'object'
     or exists (select 1 from jsonb_array_elements(p_etapas) e where jsonb_typeof(e) <> 'object') then
    raise exception 'Dados inválidos (aprovação).';
  end if;
  begin
    perform count(x.*)
    from jsonb_to_recordset(p_etapas) as x(
      item_id uuid, destino_id uuid, cadeia integer, ordem integer, etapa_cod text, executor_id uuid, prazo date
    );
    v_prazo := nullif(p_prazo ->> 'prazo', '')::date;
    v_prazo_hora := nullif(p_prazo ->> 'prazo_hora', '')::time;
    v_prazo_cli := nullif(p_prazo ->> 'prazo_cliente', '')::date;
  exception when invalid_text_representation or invalid_datetime_format or datetime_field_overflow
                 or numeric_value_out_of_range or invalid_parameter_value then
    raise exception 'Dados inválidos (aprovação).';
  end;
  if exists (
    select 1 from jsonb_to_recordset(p_etapas) as x(item_id uuid, cadeia integer, ordem integer, etapa_cod text)
    where x.item_id is null or x.cadeia is null or x.ordem is null or x.etapa_cod is null
       or x.cadeia not between 1 and 32767
  ) then
    raise exception 'Dados inválidos (aprovação).';
  end if;
  if p_valor is null or p_valor < 0 or p_valor <> round(p_valor, 2) or p_valor >= 1000000000000 then
    raise exception 'Valor aprovado inválido: informe um valor maior ou igual a zero, com até 2 casas.';
  end if;

  -- 3. Trava do orçamento (C2; D10)
  begin
    v_orc := public.orcamento_travar(p_orcamento_id, p_atualizado_em_esperado);
  exception when lock_not_available then
    raise exception 'O orçamento está sendo gravado por outra pessoa. Tente de novo.' using errcode = '55P03';
  end;

  -- 4. Estado (R3). Não exige "Enviado" nem confere "aguardando fornecedor" (bloqueio da tela, N-32).
  if public.orcamento_tem_job(v_orc.id) then
    raise exception 'Este orçamento já foi aprovado.';
  end if;
  if v_orc.arquivado_em is not null then
    raise exception 'Este orçamento está arquivado. Reabra antes de aprovar.';
  end if;
  if v_orc.consultor_id is null then
    raise exception 'Informe o consultor antes de aprovar.';
  end if;
  -- T-120: trabalho sem cobrança vale R$ 0,00, sempre.
  if v_orc.job_original_id is not null and p_valor <> 0 then
    raise exception 'O trabalho sem cobrança não tem valor: o valor aprovado é R$ 0,00.';
  end if;
  select * into v_opcao from public.orcamento_opcoes where id = p_opcao_id and orcamento_id = v_orc.id;
  if not found then
    raise exception 'Escolha a opção que o cliente aprovou.';
  end if;
  select array_agg(i.id order by i.ordem, i.id) into v_itens from public.orcamento_itens i where i.opcao_id = v_opcao.id;
  if v_itens is null then
    raise exception 'Acrescente pelo menos um serviço antes de aprovar.';
  end if;

  -- 5. Itens aprovados (R5): os da opção; as etapas podem trazer também os ligados a eles ("+ idioma" nos dois
  -- sentidos e a outra etapa da versão dupla), para a resposta da pergunta 1 não exigir migração.
  select array_agg(i.id) into v_ligados
  from public.orcamento_itens i
  join public.orcamento_opcoes o on o.id = i.opcao_id
  where o.orcamento_id = v_orc.id
    and (i.id = any (v_itens)
         or i.item_origem_de_id = any (v_itens)
         or i.id in (select x.item_origem_de_id from public.orcamento_itens x where x.id = any (v_itens))
         or i.dupla_grupo in (
           select x.dupla_grupo from public.orcamento_itens x where x.id = any (v_itens) and x.dupla_grupo is not null
         ));
  if exists (
    select 1 from jsonb_to_recordset(p_etapas) as x(item_id uuid) where not (x.item_id = any (v_ligados))
  ) then
    raise exception 'Etapa de serviço fora da opção aprovada.';
  end if;
  select array_agg(i.id order by i.ordem, i.id) into v_job_itens
  from public.orcamento_itens i
  where i.id = any (v_itens)
     or i.id in (select x.item_id from jsonb_to_recordset(p_etapas) as x(item_id uuid));

  -- 6. Etapas (R6): conferidas, nunca regeneradas aqui (bug 7)
  select count(*), count(distinct x.ordem), min(x.ordem), max(x.ordem)
    into v_qtd, v_distintas, v_min, v_max
  from jsonb_to_recordset(p_etapas) as x(ordem integer);
  if v_qtd > 0 and (v_distintas <> v_qtd or v_min <> 1 or v_max <> v_qtd) then
    raise exception 'A ordem das etapas precisa ser 1, 2, 3… sem pular nem repetir.';
  end if;
  if exists (
    select 1 from jsonb_to_recordset(p_etapas) as x(etapa_cod text)
    where not exists (select 1 from public.tipos_etapa t where t.codigo = x.etapa_cod)
  ) then
    raise exception 'Tipo de etapa não encontrado.';
  end if;
  if exists (
    select 1
    from jsonb_to_recordset(p_etapas) as x(item_id uuid, destino_id uuid, etapa_cod text)
    join public.tipos_etapa t on t.codigo = x.etapa_cod
    where case
      when t.preparacao then x.destino_id is not null
      when x.destino_id is not null then not exists (
        select 1 from public.orcamento_item_destinos d where d.id = x.destino_id and d.item_id = x.item_id
      )
      else exists (select 1 from public.orcamento_item_destinos d where d.item_id = x.item_id)
    end
  ) then
    raise exception 'Destino da etapa não confere com o serviço.';
  end if;
  select i.ordem + 1 into v_falta
  from public.orcamento_itens i
  where i.id = any (v_job_itens)
    and i.servico not in ('interpretacao', 'apostilamento')
    and not exists (select 1 from jsonb_to_recordset(p_etapas) as x(item_id uuid) where x.item_id = i.id)
  order by i.ordem, i.id
  limit 1;
  if found then
    raise exception 'Faltam as etapas do serviço %.', v_falta;
  end if;

  -- 7. Parte (R7, D3): executor só o fornecedor ativo da cotação do destino da etapa (comercial aprova, não aloca)
  if exists (
    select 1 from jsonb_to_recordset(p_etapas) as x(destino_id uuid, executor_id uuid)
    where x.executor_id is not null
      and not exists (
        select 1 from public.orcamento_item_destinos d join public.pessoas p on p.id = d.fornecedor_id
        where d.id = x.destino_id and d.fornecedor_id = x.executor_id and p.ativo
      )
  ) then
    raise exception 'O executor só pode vir da cotação do fornecedor.';
  end if;

  -- 8. Prazo (R8)
  v_so_interp := not exists (
    select 1 from public.orcamento_itens i where i.id = any (v_job_itens) and i.servico <> 'interpretacao'
  );
  if v_prazo is null and not v_so_interp then
    raise exception 'Informe o prazo do job.';
  end if;
  v_tipo := case
    when v_so_interp then case when v_prazo is not null then 'data'::public.prazo_tipo end
    else v_orc.prazo_tipo
  end;
  if v_prazo_hora is not null and (v_prazo is null or v_tipo is null or v_tipo not in ('fatal', 'data')) then
    raise exception 'O horário do prazo só vale para prazo fatal ou data.';
  end if;

  -- 9. Número do job (fila oficial; erros 55P03 e "já está em uso" sobem como estão). Trabalho sem cobrança (T-120,
  -- R10): usa o número do job original e não chama a fila; o original (comum e ativo) é travado depois do orçamento (C2).
  v_rotulo := coalesce(v_orc.numero::text, v_orc.numero_legado);
  if v_orc.job_original_id is not null then
    v_original := public.job_travar(v_orc.job_original_id);
    if v_original.job_original_id is not null then
      raise exception 'O trabalho sem cobrança se liga ao job original, nunca a outro trabalho sem cobrança.';
    end if;
    if v_original.cancelado_em is not null then
      raise exception 'O job original foi cancelado: não dá para aprovar o trabalho sem cobrança.';
    end if;
    if v_original.aprovacao_desfeita_em is not null or v_original.numero is null then
      raise exception 'A aprovação do job original foi desfeita: não dá para aprovar o trabalho sem cobrança.';
    end if;
    v_numero := v_original.numero;
    perform set_config('app.contexto', format('aprovação sem cobrança: orçamento %s → job %s', v_rotulo, v_numero), true);
  else
    perform set_config('app.contexto', format('aprovação: orçamento %s', v_rotulo), true);
    v_numero := public.proximo_numero('job');
    perform set_config('app.contexto', format('aprovação: orçamento %s → job %s', v_rotulo, v_numero), true);
  end if;

  -- 10. Mínimo do cliente congela (R9), só na mesma moeda (e não no trabalho sem cobrança). Sempre grava: o
  -- atualizado_em do orçamento muda e um formulário aberto em outra tela recebe "alterado por outra pessoa" (R19).
  v_minimo_antes := v_orc.valor_minimo;
  update public.orcamentos o
  set valor_minimo = case
        when o.job_original_id is not null then o.valor_minimo
        else coalesce(o.valor_minimo, case when c.moeda = o.moeda then c.valor_minimo end)
      end,
      atualizado_em = now()
  from public.clientes c
  where c.id = o.cliente_id and o.id = v_orc.id
  returning o.* into v_orc;

  -- 11. Cópia congelada (depois do mínimo) + o que foi aprovado. valor_minimo_antes: o que o desfazer devolve.
  v_copia := public.orcamento_copia(v_orc.id) || jsonb_build_object(
    'opcao_id', v_opcao.id,
    'opcao_numero', v_opcao.numero,
    'itens_aprovados', to_jsonb(v_job_itens),
    'valor', round(p_valor, 2)::text,
    'moeda', v_orc.moeda,
    'aprovado_em', now(),
    'valor_minimo_antes', v_minimo_antes
  );

  -- 12. Job, etapas e uma parte por etapa, na mesma transação (o gatilho adiado da T-60 exige a parte)
  insert into public.jobs (
    orcamento_id, opcao_id, numero, aprovado_por, orcamento_aprovado, prazo_tipo, prazo, prazo_hora, prazo_cliente,
    job_original_id
  ) values (
    v_orc.id, v_opcao.id, v_numero, v_eu, v_copia, v_tipo, v_prazo, v_prazo_hora, v_prazo_cli,
    v_orc.job_original_id
  )
  returning * into v_job;

  insert into public.job_etapas (job_id, item_id, destino_id, cadeia, ordem, etapa_cod, origem)
  select v_job.id, x.item_id, x.destino_id, x.cadeia, x.ordem, x.etapa_cod, 'gerada'
  from jsonb_to_recordset(p_etapas) as x(item_id uuid, destino_id uuid, cadeia integer, ordem integer, etapa_cod text)
  order by x.ordem;

  insert into public.job_etapa_partes (etapa_id, numero, executor_id, prazo)
  select e.id, 1, x.executor_id, x.prazo
  from jsonb_to_recordset(p_etapas) as x(ordem integer, executor_id uuid, prazo date)
  join public.job_etapas e on e.job_id = v_job.id and e.ordem = x.ordem;

  -- 13. Aviso ao financeiro já na aprovação (T-194; docs/04 "Fluxo e botões" 5): o mesmo aviso que confirmar_job_criado
  -- criava ao fechar a janela "Job criado". Lá o "not exists" continua, então fechar a janela não duplica.
  if v_copia ? 'valor' and not exists (select 1 from public.avisos a where a.job_id = v_job.id and a.tipo = 'aprovado') then
    perform public.avisar(
      'aprovado',
      p_job_id := v_job.id,
      p_perfis := '{financeiro}',
      p_sem_pessoa := v_eu,
      p_dados := case
        when jsonb_array_length(coalesce(v_copia -> 'opcoes', '[]'::jsonb)) > 1
          then jsonb_build_object('opcao', (v_copia ->> 'opcao_numero')::integer)
        else '{}'::jsonb
      end,
      p_valor := (v_copia ->> 'valor')::numeric,
      p_moeda := (v_copia ->> 'moeda')::public.moeda
    );
  end if;

  return jsonb_build_object(
    'job_id', v_job.id,
    'numero', v_job.numero,
    'aprovado_em', v_job.aprovado_em,
    'job_atualizado_em', v_job.atualizado_em,
    'orcamento_atualizado_em', v_orc.atualizado_em
  );
end $$;

comment on function public.aprovar_orcamento(uuid, uuid, jsonb, jsonb, numeric, timestamptz) is
  'T-63 R1 a R11, T-120 e T-194: cria o job numa transação só (número da fila, etapas conferidas com uma parte cada, '
  'executor só da cotação, prazo do job, cópia congelada com ids, mínimo do cliente congelado) e avisa cada pessoa do '
  'financeiro (aviso "aprovado", com valor e moeda). Recusa orçamento com job, arquivado, sem consultor, opção de outro '
  'orçamento ou sem serviço, e etapas que não conferem. Orçamento de trabalho sem cobrança: valor só 0, número do job '
  'original (a fila não anda), sem mínimo, job ligado ao original ativo. Coordenação e comercial.';
