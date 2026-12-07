-- T-63 (N-31) — Aprovação vira job: orcamento_copia (interna), aprovar_orcamento, desfazer_aprovacao,
-- confirmar_job_criado e marcar_documento_final_recebido. Regras: AGENTS.md (regras 2, 3, 5 e 7), docs/04
-- "Numeração", "Prazo" e "Fluxo e botões" (itens 3 a 5), docs/05 "Do orçamento ao job", docs/14 §3.2, §5, §6,
-- §7 e §12, gestao/tarefas/T-63.md (R1 a R22, D1 a D11).
--
-- Nenhuma tabela nova (nada de ativar_auditoria novo): jobs, job_etapas, job_etapa_partes, orcamentos, contadores
-- e numeros_livres já são auditadas com valores; as funções gravam app.contexto. avisos fica fora da auditoria.
--
-- O banco CONFERE fatos e grava; não recalcula (D1, regra 2): etapas (gerarEtapas), executor e prazo da cotação
-- (preencherPelaCotacao), prazo do job (prazoNaAprovacao) e valor aprovado (valorAprovado) vêm da tela,
-- montados por src/domain/job/aprovacao.ts (montarAprovacao). A cópia congelada o banco monta sozinho (D2).
--
-- Edição simultânea (T-60 C1 a C5): todas travam orçamento → job → linhas filhas → contador, nessa ordem; a trava
-- do orçamento espera no máximo 5 s (D10: lock_timeout da função; ocupada = 55P03); versão esperada diferente =
-- PT409. Quem pode (provisório até a rodada N-03; matriz em PERFIS_DA_APROVACAO, src/domain/job/aprovacao.ts):
-- coordenação e comercial; financeiro, executor, login desativado e sem login recebem 42501.

-- 1. Cópia congelada do orçamento (R10, D2; versão 1) -------------------------------------------------------------
-- Interna: ninguém de fora executa. Lê as próprias tabelas (não confia na tela) e guarda os ids de tudo, para o job
-- desfeito não perder as ligações se o orçamento remover algo depois. to_jsonb de cada linha: colunas novas entram
-- sem nova migração. Do cliente, só id, nome, tipo, moeda e mínimo (sem documento fiscal, regra 6).

create function public.orcamento_copia(p_orcamento_id uuid) returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'versao', 1,
    'orcamento', to_jsonb(o),
    'cliente', jsonb_build_object(
      'id', c.id, 'nome', c.nome, 'tipo', c.tipo, 'moeda', c.moeda, 'valor_minimo', c.valor_minimo
    ),
    'opcoes', coalesce((
      select jsonb_agg(to_jsonb(op) || jsonb_build_object('itens', coalesce((
        select jsonb_agg(to_jsonb(i) || jsonb_build_object(
          'destinos', coalesce((
            select jsonb_agg(to_jsonb(d) || jsonb_build_object('profissionais', coalesce((
              select jsonb_agg(to_jsonb(pr) order by pr.ordem, pr.id)
              from public.orcamento_destino_profissionais pr where pr.destino_id = d.id
            ), '[]'::jsonb)) order by d.ordem, d.id)
            from public.orcamento_item_destinos d where d.item_id = i.id
          ), '[]'::jsonb),
          'arquivos', coalesce((
            select jsonb_agg(to_jsonb(a) order by a.ordem, a.id)
            from public.orcamento_item_arquivos a where a.item_id = i.id
          ), '[]'::jsonb),
          'extras', coalesce((
            select jsonb_agg(to_jsonb(x) order by x.tipo)
            from public.orcamento_item_extras x where x.item_id = i.id
          ), '[]'::jsonb),
          'eventos', coalesce((
            select jsonb_agg(to_jsonb(ev) order by ev.ordem, ev.id)
            from public.orcamento_item_eventos ev where ev.item_id = i.id
          ), '[]'::jsonb),
          'paginas_previstas', coalesce((
            select jsonb_agg(to_jsonb(pp) order by pp.ordem, pp.id)
            from public.orcamento_item_paginas_previstas pp where pp.item_id = i.id
          ), '[]'::jsonb)
        ) order by i.ordem, i.id)
        from public.orcamento_itens i where i.opcao_id = op.id
      ), '[]'::jsonb)) order by op.numero)
      from public.orcamento_opcoes op where op.orcamento_id = o.id
    ), '[]'::jsonb)
  )
  from public.orcamentos o
  join public.clientes c on c.id = o.cliente_id
  where o.id = p_orcamento_id
$$;

comment on function public.orcamento_copia(uuid) is
  'T-63 (interna): cópia congelada do orçamento, versão 1 (cabeçalho, cliente sem documento fiscal, opções com '
  'itens, destinos e intérpretes, arquivos, extras, eventos e páginas previstas, com os ids). Ninguém executa de fora.';

revoke all on function public.orcamento_copia(uuid) from public, anon, authenticated, service_role;

-- 2. Aprovar (R1 a R11, R19, R20) ------------------------------------------------------------------------------------
-- p_etapas: [{ item_id, destino_id|null, cadeia, ordem, etapa_cod, executor_id|null, prazo|null }] (uma parte por
-- etapa, número 1). p_prazo: { prazo|null, prazo_hora|null, prazo_cliente|null }; o tipo vem do orçamento (job só
-- de interpretação: tipo data, como prazoSoInterpretacao). p_valor: valor aprovado (texto decimal, 2 casas).
-- Devolve { job_id, numero, aprovado_em, job_atualizado_em, orcamento_atualizado_em }.

create function public.aprovar_orcamento(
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

  -- 9. Número do job (fila oficial; erros 55P03 e "já está em uso" sobem como estão)
  v_rotulo := coalesce(v_orc.numero::text, v_orc.numero_legado);
  perform set_config('app.contexto', format('aprovação: orçamento %s', v_rotulo), true);
  v_numero := public.proximo_numero('job');
  perform set_config('app.contexto', format('aprovação: orçamento %s → job %s', v_rotulo, v_numero), true);

  -- 10. Mínimo do cliente congela (R9), só na mesma moeda. Sempre grava: o atualizado_em do orçamento muda e um
  -- formulário aberto em outra tela recebe "alterado por outra pessoa" (R19).
  v_minimo_antes := v_orc.valor_minimo;
  update public.orcamentos o
  set valor_minimo = coalesce(o.valor_minimo, case when c.moeda = o.moeda then c.valor_minimo end),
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
    orcamento_id, opcao_id, numero, aprovado_por, orcamento_aprovado, prazo_tipo, prazo, prazo_hora, prazo_cliente
  ) values (
    v_orc.id, v_opcao.id, v_numero, v_eu, v_copia, v_tipo, v_prazo, v_prazo_hora, v_prazo_cli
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

  return jsonb_build_object(
    'job_id', v_job.id,
    'numero', v_job.numero,
    'aprovado_em', v_job.aprovado_em,
    'job_atualizado_em', v_job.atualizado_em,
    'orcamento_atualizado_em', v_orc.atualizado_em
  );
end $$;

comment on function public.aprovar_orcamento(uuid, uuid, jsonb, jsonb, numeric, timestamptz) is
  'T-63 R1 a R11: cria o job numa transação só (número da fila, etapas conferidas com uma parte cada, executor só da '
  'cotação, prazo do job, cópia congelada com ids, mínimo do cliente congelado). Recusa orçamento com job, arquivado, '
  'sem consultor, opção de outro orçamento ou sem serviço, e etapas que não conferem. Coordenação e comercial.';

-- 3. Desfazer a aprovação (R14 a R17) --------------------------------------------------------------------------------
-- Nada se apaga: o job recebe aprovacao_desfeita_em/_por e número nulo ANTES das etapas (revisão da T-60 item 4);
-- as etapas recebem desfeita_em/_por; o mínimo volta ao de antes; o número volta à fila por último (contador por
-- último, C2). Avisos já enviados ficam. Devolve { orcamento_id, orcamento_atualizado_em, numero_liberado }.

create function public.desfazer_aprovacao(p_job_id uuid, p_atualizado_em_esperado timestamptz default null)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp set lock_timeout = '5s' as $$
declare
  v_eu        uuid := public.pessoa_atual_id();
  v_orc_id    uuid;
  v_orc       public.orcamentos;
  v_job       public.jobs;
  v_numero    integer;
  v_liberado  boolean;
  v_atualizado timestamptz;
begin
  if not public.tem_perfil('{coordenacao,comercial}') then
    raise exception 'Você não tem permissão para desfazer a aprovação.' using errcode = '42501';
  end if;

  -- Trava orçamento → job (C2): o orçamento do job é lido sem travar e travado primeiro.
  select orcamento_id into v_orc_id from public.jobs where id = p_job_id;
  if not found then
    raise exception 'Job não encontrado.';
  end if;
  begin
    v_orc := public.orcamento_travar(v_orc_id, null);
  exception when lock_not_available then
    raise exception 'O orçamento está sendo gravado por outra pessoa. Tente de novo.' using errcode = '55P03';
  end;
  v_job := public.job_travar(p_job_id, p_atualizado_em_esperado);

  -- Estado (R16). Parte iniciada e não concluída não impede (protótipo; pergunta 3). Financeiro: Fase 5 (N-52).
  if v_job.aprovacao_desfeita_em is not null then
    raise exception 'A aprovação deste job já foi desfeita.';
  end if;
  if v_job.cancelado_em is not null then
    raise exception 'Este job foi cancelado.';
  end if;
  if v_job.liberado_em is not null then
    raise exception 'Este job já foi liberado.';
  end if;
  if exists (
    select 1 from public.job_etapa_partes p join public.job_etapas e on e.id = p.etapa_id
    where e.job_id = v_job.id and e.desfeita_em is null and p.concluida_em is not null
  ) then
    raise exception 'Este job já tem etapa concluída e não pode voltar para orçamento.';
  end if;

  -- Quem (R15, D5): a coordenação sempre; o comercial só o que aprovou e com a janela "Job criado" aberta.
  if not public.eh_coordenacao()
     and (v_job.aprovado_por is distinct from v_eu or (v_job.arquivos_renomeados and v_job.pasta_transferida)) then
    raise exception 'Só a coordenação pode desfazer esta aprovação.' using errcode = '42501';
  end if;

  v_numero := v_job.numero;
  perform set_config('app.contexto', format('aprovação desfeita: job %s', v_numero), true);

  update public.jobs
  set aprovacao_desfeita_em = now(), aprovacao_desfeita_por = v_eu, numero = null
  where id = v_job.id;
  update public.job_etapas
  set desfeita_em = now(), desfeita_por = v_eu
  where job_id = v_job.id and desfeita_em is null;

  -- Mínimo de volta (R9): o valor de antes da aprovação, guardado na cópia. Job importado sem cópia: não mexe.
  update public.orcamentos
  set valor_minimo = case
        when v_job.orcamento_aprovado ? 'valor_minimo_antes'
          then (v_job.orcamento_aprovado ->> 'valor_minimo_antes')::numeric
        else valor_minimo
      end,
      atualizado_em = now()
  where id = v_orc.id
  returning atualizado_em into v_atualizado;

  v_liberado := v_numero is not null and public.liberar_numero('job', v_numero, 'aprovação desfeita');

  return jsonb_build_object(
    'orcamento_id', v_orc.id,
    'orcamento_atualizado_em', v_atualizado,
    'numero_liberado', case when v_liberado then v_numero end
  );
end $$;

comment on function public.desfazer_aprovacao(uuid, timestamptz) is
  'T-63 R14 a R16: marca o job e todas as etapas como desfeitos (nada se apaga), solta o número para a fila, volta o '
  'mínimo e devolve a edição do orçamento. Recusa job desfeito, cancelado, liberado ou com parte concluída. '
  'Coordenação sempre; comercial só o job que aprovou, com a janela "Job criado" aberta.';

-- 4. Janela "Job criado": Fechar / Alocar agora (R12, R13, D4, D11) ---------------------------------------------------
-- Grava as duas confirmações e as observações e, UMA VEZ por job, avisa o financeiro da aprovação com o valor e a
-- moeda (dados: só o número da opção quando há opções; nunca dinheiro em dados nem em texto; texto nulo: a tela
-- monta a frase). Devolve { job_atualizado_em, orcamento_atualizado_em, avisos_criados }.

create function public.confirmar_job_criado(
  p_job_id uuid,
  p_obs text default null,
  p_obs_faturamento text default null,
  p_atualizado_em_esperado timestamptz default null
) returns jsonb
language plpgsql security definer set search_path = public, pg_temp set lock_timeout = '5s' as $$
declare
  v_eu       uuid := public.pessoa_atual_id();
  v_obs      text := nullif(btrim(coalesce(p_obs, '')), '');
  v_obs_fat  text := nullif(btrim(coalesce(p_obs_faturamento, '')), '');
  v_orc_id   uuid;
  v_orc      public.orcamentos;
  v_job      public.jobs;
  v_copia    jsonb;
  v_criados  integer := 0;
  v_job_em   timestamptz;
  v_orc_em   timestamptz;
begin
  if not public.tem_perfil('{coordenacao,comercial}') then
    raise exception 'Você não tem permissão para confirmar o job criado.' using errcode = '42501';
  end if;

  select orcamento_id into v_orc_id from public.jobs where id = p_job_id;
  if not found then
    raise exception 'Job não encontrado.';
  end if;
  begin
    v_orc := public.orcamento_travar(v_orc_id, null);
  exception when lock_not_available then
    raise exception 'O orçamento está sendo gravado por outra pessoa. Tente de novo.' using errcode = '55P03';
  end;
  v_job := public.job_travar(p_job_id, p_atualizado_em_esperado);

  if v_job.aprovacao_desfeita_em is not null then
    raise exception 'A aprovação deste job foi desfeita.';
  end if;
  if v_job.cancelado_em is not null then
    raise exception 'Este job foi cancelado.';
  end if;
  if not public.eh_coordenacao() and v_job.arquivos_renomeados and v_job.pasta_transferida then
    raise exception 'Depois de fechada a janela, só a coordenação altera o job.' using errcode = '42501';
  end if;

  perform set_config('app.contexto', format('job criado: job %s', v_job.numero), true);

  update public.orcamentos
  set obs = v_obs, obs_faturamento = v_obs_fat
  where id = v_orc.id and (obs is distinct from v_obs or obs_faturamento is distinct from v_obs_fat);
  update public.jobs
  set arquivos_renomeados = true, pasta_transferida = true
  where id = v_job.id and not (arquivos_renomeados and pasta_transferida);

  -- Aviso ao financeiro uma vez só (a trava do job serializa dois cliques em "Fechar"). Job importado sem cópia:
  -- sem aviso (não há valor aprovado).
  v_copia := v_job.orcamento_aprovado;
  if v_copia ? 'valor' and not exists (select 1 from public.avisos a where a.job_id = v_job.id and a.tipo = 'aprovado') then
    v_criados := public.avisar(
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

  select atualizado_em into v_job_em from public.jobs where id = v_job.id;
  select atualizado_em into v_orc_em from public.orcamentos where id = v_orc.id;
  return jsonb_build_object(
    'job_atualizado_em', v_job_em,
    'orcamento_atualizado_em', v_orc_em,
    'avisos_criados', v_criados
  );
end $$;

comment on function public.confirmar_job_criado(uuid, text, text, timestamptz) is
  'T-63 R12/R13: "Fechar" da janela Job criado. Grava arquivos renomeados e pasta transferida, as observações do '
  'orçamento e, uma vez por job, o aviso "aprovado" a cada pessoa do financeiro com valor e moeda. Recusa job '
  'desfeito ou cancelado; comercial só com a janela aberta. Coordenação e comercial.';

-- 5. Documento final recebido no job (R18, D6) ----------------------------------------------------------------------
-- Só job de orçamento prévio, ativo, não cancelado, não liberado, uma vez. Não mexe em orcamentos.previa (D6):
-- "aguardando documento final" = prévia e esta data nula. Devolve a data gravada.

create function public.marcar_documento_final_recebido(
  p_job_id uuid,
  p_atualizado_em_esperado timestamptz default null
) returns timestamptz
language plpgsql security definer set search_path = public, pg_temp set lock_timeout = '5s' as $$
declare
  v_orc_id uuid;
  v_orc    public.orcamentos;
  v_job    public.jobs;
  v_em     timestamptz;
begin
  if not public.tem_perfil('{coordenacao,comercial}') then
    raise exception 'Você não tem permissão para registrar o documento final.' using errcode = '42501';
  end if;

  select orcamento_id into v_orc_id from public.jobs where id = p_job_id;
  if not found then
    raise exception 'Job não encontrado.';
  end if;
  begin
    v_orc := public.orcamento_travar(v_orc_id, null);
  exception when lock_not_available then
    raise exception 'O orçamento está sendo gravado por outra pessoa. Tente de novo.' using errcode = '55P03';
  end;
  v_job := public.job_travar(p_job_id, p_atualizado_em_esperado);

  if v_job.aprovacao_desfeita_em is not null then
    raise exception 'A aprovação deste job foi desfeita.';
  end if;
  if v_job.cancelado_em is not null then
    raise exception 'Este job foi cancelado.';
  end if;
  if v_job.liberado_em is not null then
    raise exception 'Este job já foi liberado.';
  end if;
  if not v_orc.previa then
    raise exception 'Este job não é de orçamento prévio.';
  end if;
  if v_job.documento_final_recebido_em is not null then
    raise exception 'O documento final já foi registrado.';
  end if;

  perform set_config('app.contexto', format('documento final recebido: job %s', v_job.numero), true);
  update public.jobs set documento_final_recebido_em = now() where id = v_job.id
  returning documento_final_recebido_em into v_em;
  return v_em;
end $$;

comment on function public.marcar_documento_final_recebido(uuid, timestamptz) is
  'T-63 R18: grava jobs.documento_final_recebido_em (uma vez) em job de orçamento prévio, ativo, não cancelado e não '
  'liberado. Não muda orcamentos.previa (D6). Devolve a data. Coordenação e comercial.';

-- 6. Permissões (Plano §5) -----------------------------------------------------------------------------------------------
-- As quatro: só authenticated executa; o perfil é conferido dentro (42501). Ninguém grava direto em jobs, etapas e
-- partes (T-60): estas funções são a única porta.

revoke all on function public.aprovar_orcamento(uuid, uuid, jsonb, jsonb, numeric, timestamptz)
  from public, anon, authenticated, service_role;
grant execute on function public.aprovar_orcamento(uuid, uuid, jsonb, jsonb, numeric, timestamptz) to authenticated;

revoke all on function public.desfazer_aprovacao(uuid, timestamptz) from public, anon, authenticated, service_role;
grant execute on function public.desfazer_aprovacao(uuid, timestamptz) to authenticated;

revoke all on function public.confirmar_job_criado(uuid, text, text, timestamptz)
  from public, anon, authenticated, service_role;
grant execute on function public.confirmar_job_criado(uuid, text, text, timestamptz) to authenticated;

revoke all on function public.marcar_documento_final_recebido(uuid, timestamptz)
  from public, anon, authenticated, service_role;
grant execute on function public.marcar_documento_final_recebido(uuid, timestamptz) to authenticated;
