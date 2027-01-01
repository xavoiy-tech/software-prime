-- T-195 (respostas de 30/12: rodada 8 e rodada única, pergunta 11) — o financeiro é avisado quando alguém digita ou
-- muda o valor a pagar a um tradutor de fora ou outro fornecedor ('custo_informado', também o valor cotado no orçamento,
-- na aprovação e no "Cliente aprovou") e quando mudam as parcelas ou a forma de o cliente pagar de um job aprovado
-- ('cobranca_mudou'). Só o perfil financeiro, menos quem fez; o dinheiro vai só em valor e moeda, nunca em dados.
--
-- Três funções internas novas (sem execute para ninguém) e seis recriadas com a mesma assinatura e as mesmas permissões
-- (create or replace mantém os grants): cada uma é a cópia da última versão mais o trecho marcado "T-195".
--   aprovar_orcamento       20261230150000_aprovar_opcao_inteira.sql
--   aprovar_mudanca_do_job  20261215020000_cliente_aprovou_correcoes.sql
--   informar_custo e limpar_custo_manual  20261209100000_custos_funcoes.sql
--   salvar_cobranca_job     20261210130000_financeiro_do_job.sql
--   salvar_financeiro_job   20261214200000_imposto_padrao_fixo.sql
-- Não altera nem apaga registro lançado, e nada é retroativo. Teste: scripts/testes-banco/avisos-ao-financeiro.sql.

-- 1. Internas ------------------------------------------------------------------------------------------------------------

-- O aviso do valor a pagar a um fornecedor. Zero vale. p_mudou = já havia valor do mesmo fornecedor.
create function public.avisar_custo_informado(
  p_job_id uuid, p_parte_id uuid, p_fornecedor_id uuid, p_valor numeric, p_moeda public.moeda, p_mudou boolean
) returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  return public.avisar(
    'custo_informado',
    p_job_id := p_job_id,
    p_parte_id := p_parte_id,
    p_perfis := '{financeiro}',
    p_sem_pessoa := public.pessoa_atual_id(),
    p_dados := jsonb_build_object(
      'fornecedor_nome', (select pe.nome from public.pessoas pe where pe.id = p_fornecedor_id), 'mudou', p_mudou),
    p_valor := p_valor,
    p_moeda := p_moeda
  );
end $$;

comment on function public.avisar_custo_informado(uuid, uuid, uuid, numeric, public.moeda, boolean) is
  'T-195 (interna): aviso "custo_informado" a cada pessoa do financeiro, menos quem fez; valor e moeda nos campos '
  'próprios, dados = {fornecedor_nome, mudou}.';

revoke all on function public.avisar_custo_informado(uuid, uuid, uuid, numeric, public.moeda, boolean)
  from public, anon, authenticated, service_role;

-- O que a cópia congelada de um job diz que se paga a cada fornecedor, só nos serviços aprovados: por destino, a soma de
-- cada intérprete; sem intérpretes, a cotação do fornecedor. Só quem tem valor. Cópia nula: nenhuma linha.
create function public.copia_custos_cotados(p_copia jsonb)
returns table (destino_id uuid, servico text, fornecedor_id uuid, valor numeric, moeda public.moeda)
language sql stable set search_path = public, pg_temp as $$
  with destinos as (
    select i.item ->> 'servico' as servico, d.destino,
      case when jsonb_typeof(d.destino -> 'profissionais') = 'array' then d.destino -> 'profissionais'
           else '[]'::jsonb end as profissionais
    from jsonb_array_elements(coalesce(p_copia -> 'opcoes', '[]'::jsonb)) as o(opcao)
    cross join jsonb_array_elements(coalesce(o.opcao -> 'itens', '[]'::jsonb)) as i(item)
    cross join jsonb_array_elements(coalesce(i.item -> 'destinos', '[]'::jsonb)) as d(destino)
    where coalesce(p_copia -> 'itens_aprovados', '[]'::jsonb) ? (i.item ->> 'id')
  )
  select (x.destino ->> 'id')::uuid, x.servico, (pr.p ->> 'pessoa_id')::uuid, sum((pr.p ->> 'valor')::numeric),
    (x.destino ->> 'fornecedor_moeda')::public.moeda
  from destinos x cross join jsonb_array_elements(x.profissionais) as pr(p)
  where pr.p ->> 'pessoa_id' is not null and pr.p ->> 'valor' is not null
  group by 1, 2, 3, 5
  union all
  select (x.destino ->> 'id')::uuid, x.servico, (x.destino ->> 'fornecedor_id')::uuid,
    (x.destino ->> 'fornecedor_valor')::numeric, (x.destino ->> 'fornecedor_moeda')::public.moeda
  from destinos x
  where jsonb_array_length(x.profissionais) = 0
    and x.destino ->> 'fornecedor_id' is not null and x.destino ->> 'fornecedor_valor' is not null
$$;

comment on function public.copia_custos_cotados(jsonb) is
  'T-195 (interna): (destino, serviço, fornecedor, valor, moeda) da cópia congelada, só dos serviços aprovados; '
  'intérpretes somados por pessoa.';

revoke all on function public.copia_custos_cotados(jsonb) from public, anon, authenticated, service_role;

-- Um aviso por fornecedor de fora e destino cujo valor cotado é novo ou diferente entre as duas cópias (p_velha nula:
-- todos, na aprovação). A cotação paga a TRD (a REV na revisão e na transcrição), como em custoDaParte, e a etapa vai no
-- aviso quando essa parte é do fornecedor. Fica de fora: o que já tem valor informado à mão ou pago (vale esse, não a
-- cotação) e o fornecedor que já foi trocado na alocação (essa parte está com outra pessoa).
create function public.avisar_custos_cotados(p_job_id uuid, p_velha jsonb, p_nova jsonb) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  r       record;
  v_parte uuid;
begin
  for r in
    select n.destino_id, n.servico, n.fornecedor_id, n.valor, n.moeda, (v.valor is not null) as mudou
    from public.copia_custos_cotados(p_nova) n
    join public.pessoas pe on pe.id = n.fornecedor_id and pe.tipo = 'EXT'
    left join public.copia_custos_cotados(p_velha) v
      on v.destino_id = n.destino_id and v.fornecedor_id = n.fornecedor_id
    where v.valor is distinct from n.valor
      and not exists (
        select 1
        from public.custos c
        left join public.job_etapa_partes pt on pt.id = c.parte_id
        left join public.job_etapas e on e.id = pt.etapa_id
        left join public.orcamento_destino_profissionais op on op.id = c.profissional_id
        where c.job_id = p_job_id and c.fornecedor_id = n.fornecedor_id
          and (c.destino_id = n.destino_id or op.destino_id = n.destino_id
            or (e.destino_id = n.destino_id
              and (e.etapa_cod = 'TRD' or (e.etapa_cod = 'REV' and n.servico in ('revisao', 'transcricao')))))
          and (c.valor_manual is not null or exists (
            select 1 from public.pagamentos_fornecedores pg where pg.id = c.pagamento_id and pg.estornado_em is null))
      )
    order by pe.nome, n.destino_id
  loop
    select p.id into v_parte
    from public.job_etapas e join public.job_etapa_partes p on p.etapa_id = e.id
    where e.job_id = p_job_id and e.destino_id = r.destino_id and e.removida_em is null and e.desfeita_em is null
      and p.executor_id = r.fornecedor_id
      and (e.etapa_cod = 'TRD' or (e.etapa_cod = 'REV' and r.servico in ('revisao', 'transcricao')))
    order by e.ordem, p.numero
    limit 1;
    -- Nenhuma parte dele, mas a etapa que a cotação paga está com outra pessoa: foi trocado, não há o que pagar a ele.
    if v_parte is null and exists (
      select 1
      from public.job_etapas e join public.job_etapa_partes p on p.etapa_id = e.id
      where e.job_id = p_job_id and e.destino_id = r.destino_id and e.removida_em is null and e.desfeita_em is null
        and p.executor_id is not null
        and (e.etapa_cod = 'TRD' or (e.etapa_cod = 'REV' and r.servico in ('revisao', 'transcricao')))
    ) then
      continue;
    end if;
    perform public.avisar_custo_informado(p_job_id, v_parte, r.fornecedor_id, r.valor, r.moeda, r.mudou);
  end loop;
end $$;

comment on function public.avisar_custos_cotados(uuid, jsonb, jsonb) is
  'T-195 (interna): avisa o financeiro do valor cotado de cada fornecedor de fora (ou intérprete) novo ou diferente '
  'entre duas cópias do job; usada por aprovar_orcamento (cópia anterior nula) e aprovar_mudanca_do_job.';

revoke all on function public.avisar_custos_cotados(uuid, jsonb, jsonb) from public, anon, authenticated, service_role;

-- 2. aprovar_orcamento -----------------------------------------------------------------------------------------------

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

  -- 5. Itens aprovados (R5, T-196): todos os da opção, e só eles. Serviço ligado ("+ idioma" nos dois sentidos ou a
  -- outra etapa da versão dupla) gravado em outra opção = orçamento salvo no formato antigo: o valor seria o de uma
  -- parte só.
  if exists (
    select 1
    from public.orcamento_itens fora
    join public.orcamento_opcoes o on o.id = fora.opcao_id
    join public.orcamento_itens i on i.id = any (v_itens)
    where o.orcamento_id = v_orc.id
      and fora.opcao_id <> v_opcao.id
      and (fora.item_origem_de_id = i.id or i.item_origem_de_id = fora.id or fora.dupla_grupo = i.dupla_grupo)
  ) then
    raise exception 'Este orçamento foi salvo antes de as etapas e os idiomas ficarem na mesma opção: abra, confira o valor e salve de novo antes de aprovar.';
  end if;
  if exists (
    select 1 from jsonb_to_recordset(p_etapas) as x(item_id uuid) where not (x.item_id = any (v_itens))
  ) then
    raise exception 'Etapa de serviço fora da opção aprovada.';
  end if;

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
  where i.id = any (v_itens)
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
    select 1 from public.orcamento_itens i where i.id = any (v_itens) and i.servico <> 'interpretacao'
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
    'itens_aprovados', to_jsonb(v_itens),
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

  -- 14. O valor de cada fornecedor de fora cotado (ou intérprete) já digitado no orçamento (T-195, passo 9).
  perform public.avisar_custos_cotados(v_job.id, null, v_copia);

  return jsonb_build_object(
    'job_id', v_job.id,
    'numero', v_job.numero,
    'aprovado_em', v_job.aprovado_em,
    'job_atualizado_em', v_job.atualizado_em,
    'orcamento_atualizado_em', v_orc.atualizado_em
  );
end $$;

-- 3. aprovar_mudanca_do_job ("Cliente aprovou") ----------------------------------------------------------------------

create or replace function public.aprovar_mudanca_do_job(
  p_mudanca_id uuid,
  p_etapas jsonb,
  p_valor_novo numeric,
  p_mudanca_versao timestamptz
) returns jsonb
language plpgsql security definer set search_path = public, pg_temp set lock_timeout = '5s' as $$
declare
  v_eu             uuid := public.pessoa_atual_id();
  v_job_id         uuid;
  v_orc_id         uuid;
  v_orc            public.orcamentos;
  v_job            public.jobs;
  v_mud            public.job_mudancas;
  v_valor_de       numeric;
  v_recusa         text;
  v_do_job         uuid[] := '{}';
  v_est            jsonb;
  v_antes          jsonb;
  v_depois         jsonb;
  v_itens_novos    uuid[] := '{}';
  v_destinos_novos uuid[] := '{}';
  v_bloco          uuid[];
  v_av_antes       boolean;
  v_av_depois      boolean;
  v_so_antes       boolean;
  v_so_depois      boolean;
  v_maior_cadeia   integer;
  v_falta          integer;
  v_pos            integer;
  v_etapa          uuid;
  v_qtd            integer := 0;
  v_ultima         public.job_parcelas;
  v_anteriores     numeric;
  v_nova_ultima    numeric;
  v_avisos         integer := 0;
  r                record;
begin
  -- 1. Perfil antes de qualquer leitura (M4, M19).
  if v_eu is null or not public.tem_perfil('{coordenacao,comercial}') then
    raise exception 'Só a coordenação e o comercial mudam o pedido do job.' using errcode = '42501';
  end if;

  -- 2. Formato das etapas (nada é gravado antes daqui).
  if p_etapas is null or jsonb_typeof(p_etapas) <> 'array'
     or exists (select 1 from jsonb_array_elements(p_etapas) x where jsonb_typeof(x) <> 'object') then
    raise exception 'Dados inválidos (etapas).';
  end if;
  begin
    perform count(*)
    from jsonb_to_recordset(p_etapas) as x(
      item_id uuid, destino_id uuid, etapa_cod text, cadeia integer, depois_do_item_id uuid, executor_id uuid, prazo date
    );
  exception when others then
    raise exception 'Dados inválidos (etapas).';
  end;
  if exists (
    select 1 from jsonb_to_recordset(p_etapas) as x(item_id uuid, etapa_cod text, cadeia integer, depois_do_item_id uuid)
    where x.item_id is null or x.etapa_cod is null or x.cadeia is null or x.cadeia not between 1 and 32767
       or (x.depois_do_item_id is not null and x.depois_do_item_id <> x.item_id)
  ) then
    raise exception 'Dados inválidos (etapas).';
  end if;
  -- A mesma etapa (serviço, idioma e sigla) uma vez só (revisão B5, detalhe 5).
  if exists (
    select 1 from jsonb_to_recordset(p_etapas) as x(item_id uuid, destino_id uuid, etapa_cod text)
    group by x.item_id, x.destino_id, x.etapa_cod having count(*) > 1
  ) then
    raise exception 'Dados inválidos (etapas).';
  end if;

  -- 3. Trava: orçamento → job → mudança → partes das etapas do job (C2 da T-63). O job é travado sem conferir a versão:
  -- o clique repetido recebe "já foi aprovada", não o aviso de versão.
  select m.job_id, j.orcamento_id into v_job_id, v_orc_id
  from public.job_mudancas m join public.jobs j on j.id = m.job_id
  where m.id = p_mudanca_id;
  if v_job_id is null then
    raise exception 'Mudança não encontrada.';
  end if;
  begin
    select * into v_orc from public.orcamentos where id = v_orc_id for update;
  exception when lock_not_available then
    raise exception 'O pedido está sendo gravado por outra pessoa. Tente de novo.' using errcode = '55P03';
  end;
  v_job := public.job_travar(v_job_id);
  begin
    select * into v_mud from public.job_mudancas where id = p_mudanca_id for update;
    perform 1 from public.job_etapa_partes p join public.job_etapas e on e.id = p.etapa_id
    where e.job_id = v_job.id for update of p;
  exception when lock_not_available then
    raise exception 'O job está sendo gravado por outra pessoa. Tente de novo.' using errcode = '55P03';
  end;

  -- 4. Situação da mudança e versão.
  if v_mud.situacao = 'aprovada' then
    raise exception 'Esta mudança já foi aprovada.';
  end if;
  if v_mud.situacao = 'descartada' then
    raise exception 'Esta mudança foi descartada.';
  end if;
  if p_mudanca_versao is distinct from v_mud.atualizado_em then
    raise exception 'A mudança foi alterada por outra pessoa. Feche e abra de novo.' using errcode = 'PT409';
  end if;

  -- 5. Só job ativo (as frases de cancelar_job). Stand by não impede (M16).
  if v_job.aprovacao_desfeita_em is not null then
    raise exception 'Este job não está mais ativo.';
  end if;
  if v_job.cancelado_em is not null then
    raise exception 'Este job foi cancelado.';
  end if;
  if v_job.liberado_em is not null then
    raise exception 'Este job já foi liberado ao cliente.';
  end if;

  -- 6. Valor (M13, M17, M18): só reais, >= 0, até 2 casas; sem cobrança, só zero; o que o cliente aprovou é o valor
  -- guardado na mudança (a tela que calculou outro está desatualizada).
  if coalesce(v_job.orcamento_aprovado ->> 'moeda', 'BRL') <> 'BRL' or v_orc.moeda <> 'BRL' then
    raise exception 'Por enquanto, só jobs em reais mudam o pedido pelo sistema.';
  end if;
  if p_valor_novo is null or p_valor_novo < 0 or p_valor_novo <> round(p_valor_novo, 2)
     or p_valor_novo >= 1000000000000 then
    raise exception 'Dados inválidos (valor novo).';
  end if;
  if v_job.job_original_id is not null and p_valor_novo <> 0 then
    raise exception 'Trabalho sem cobrança: o valor do job fica sempre R$ 0,00.';
  end if;
  if p_valor_novo <> v_mud.valor_para then
    raise exception 'O valor aprovado não é o da mudança guardada: feche e abra de novo.' using errcode = 'PT409';
  end if;
  begin
    v_valor_de := (v_job.orcamento_aprovado ->> 'valor')::numeric;
  exception when others then
    v_valor_de := null;
  end;
  if v_valor_de is null or v_valor_de < 0 then
    raise exception 'Dados inválidos (valor do job).';
  end if;
  -- Provisório (pergunta 1; T-168, decisão de 14/12): pago sem nota, nota ou recebimento em vigor não mudam de valor.
  v_recusa := public.mudanca_recusa_do_valor(v_job.id, v_valor_de, p_valor_novo);
  if v_recusa is not null then
    raise exception '%', v_recusa;
  end if;

  perform set_config('app.contexto', format('mudança aprovada pelo cliente: job %s', v_job.numero), true);

  -- 7. Sem proposta (só retirada): nada entra a mais, só o valor muda.
  if v_mud.proposta is null then
    if jsonb_array_length(p_etapas) > 0 then
      raise exception 'Esta mudança não traz arquivo a mais: não há etapas novas.';
    end if;
  else
    -- 8. A proposta entra no pedido. Ela foi conferida ao guardar contra esta mesma versão do pedido.
    if v_mud.orcamento_versao is distinct from v_orc.atualizado_em then
      raise exception 'O pedido mudou depois de guardar a mudança: abra e guarde de novo.' using errcode = 'PT409';
    end if;
    -- Antes de gravar: os serviços do job que estão no pedido e os fatos do trabalho (M10).
    select coalesce(array_agg(i.id), '{}') into v_do_job
    from public.orcamento_itens i join public.orcamento_opcoes o on o.id = i.opcao_id
    where o.orcamento_id = v_orc.id
      and i.id::text in (
        select jsonb_array_elements_text(
          case when jsonb_typeof(v_job.orcamento_aprovado -> 'itens_aprovados') = 'array'
               then v_job.orcamento_aprovado -> 'itens_aprovados' else '[]'::jsonb end));
    v_est := public.estrutura_do_job_para_mudanca(v_job.id);
    v_antes := public.orcamento_retrato(v_orc.id);

    perform public.orcamento_gravar(v_mud.proposta, v_mud.orcamento_versao, 'mudanca');
    v_depois := public.orcamento_retrato(v_orc.id);

    -- O que entrou: serviços novos (só na opção do job: com opções, o serviço de outra opção ficaria fora do job) e
    -- idiomas novos em serviços do job.
    v_itens_novos := array(
      select k.key::uuid from jsonb_each(v_depois -> 'itens') k where not ((v_antes -> 'itens') ? k.key));
    v_destinos_novos := array(
      select k.key::uuid from jsonb_each(v_depois -> 'destinos') k
      where not ((v_antes -> 'destinos') ? k.key) and not ((k.value ->> 'item_id')::uuid = any (v_itens_novos)));
    -- No cabeçalho, só os campos que entram no preço (revisão B5, item 1; a mesma recusa de guardar, de novo aqui).
    if exists (select 1 from unnest(v_itens_novos) as u(id)
               where (v_depois -> 'itens' -> u.id::text ->> 'opcao_id')::uuid is distinct from v_job.opcao_id)
       or exists (select 1 from unnest(v_destinos_novos) as u(id)
                  where not ((v_depois -> 'destinos' -> u.id::text ->> 'item_id')::uuid = any (v_do_job)))
       or public.mudanca_cabecalho_fora_do_preco(v_antes -> 'cabecalho', v_depois -> 'cabecalho') then
      raise exception 'Na mudança do pedido só entram arquivo, idioma, serviço e preço.';
    end if;

    -- M10 conferido de novo (o trabalho pode ter começado depois de guardar): arquivo novo num serviço do job só se
    -- nenhum serviço do bloco dele (ele, a versão dupla e os "mesmo arquivo") começou, terminou, está dividido por
    -- arquivo ou tem custo pago, e se o arquivo não muda as etapas do serviço (áudio ou vídeo; ondeEntraOArquivoNovo).
    for r in
      select distinct (k.value ->> 'item_id')::uuid as item_id
      from jsonb_each(v_depois -> 'arquivos') k
      where not ((v_antes -> 'arquivos') ? k.key) and not ((k.value ->> 'item_id')::uuid = any (v_itens_novos))
    loop
      if not (r.item_id = any (v_do_job)) then
        raise exception 'Na mudança do pedido só entram arquivo, idioma, serviço e preço.';
      end if;
      v_bloco := public.mudanca_bloco_do_item(v_orc.id, r.item_id);
      if exists (
        select 1 from jsonb_array_elements(v_est -> 'itens') it
        where (it ->> 'id')::uuid = any (v_bloco)
          and (it -> 'comecado' = 'true'::jsonb or it -> 'concluido' = 'true'::jsonb
               or it -> 'dividido_por_arquivo' = 'true'::jsonb or it -> 'tem_custo_pago' = 'true'::jsonb)) then
        raise exception 'O serviço % já começou: o arquivo novo entra como serviço novo.',
          (select i.ordem + 1 from public.orcamento_itens i where i.id = r.item_id);
      end if;
      select coalesce(bool_or(x.av), false), coalesce(bool_and(x.av), false) into v_av_antes, v_so_antes
      from (select lower(substring(coalesce(k.value ->> 'nome', '') from '\.([^.]+)$'))
                     ~ '^(mp4|mov|avi|mkv|wmv|m4v|webm|mpe?g|mp3|wav|m4a|aac|ogg|wma)$' as av
            from jsonb_each(v_antes -> 'arquivos') k where (k.value ->> 'item_id')::uuid = r.item_id) x;
      select coalesce(bool_or(x.av), false), coalesce(bool_and(x.av), false) into v_av_depois, v_so_depois
      from (select lower(substring(coalesce(k.value ->> 'nome', '') from '\.([^.]+)$'))
                     ~ '^(mp4|mov|avi|mkv|wmv|m4v|webm|mpe?g|mp3|wav|m4a|aac|ogg|wma)$' as av
            from jsonb_each(v_depois -> 'arquivos') k where (k.value ->> 'item_id')::uuid = r.item_id) x;
      -- Vídeo tem sempre as etapas de mídia; nos demais, áudio ou vídeo a mais (TRN) ou o primeiro arquivo que não é
      -- de mídia num serviço só de mídia (preparação) mudam as etapas.
      if (v_antes -> 'itens' -> r.item_id::text ->> 'servico') <> 'video'
         and (v_av_antes <> v_av_depois or v_so_antes <> v_so_depois) then
        raise exception 'O arquivo novo muda as etapas do serviço %: ele entra como serviço novo.',
          (select i.ordem + 1 from public.orcamento_itens i where i.id = r.item_id);
      end if;
    end loop;

    -- O que entra a mais e vai para fornecedor de fora tem o valor do fornecedor (revisão 2 do PR A, item 2).
    if public.mudanca_falta_cotacao(v_orc.id, v_antes) then
      raise exception 'Informe a cotação do fornecedor para o que entra a mais no pedido.';
    end if;
  end if;

  -- 9. Etapas novas (M11), conferidas e nunca por cima do que existe (bug 7): de serviço novo (qualquer etapa) ou de idioma
  -- novo num serviço do job (as que não são de preparação). Tipo existente; destino que confere com o serviço (a mesma
  -- conferência de aprovar_orcamento); executor só o fornecedor ativo da cotação; cadeia nova (maior que todas as do job)
  -- no fim, ou a cadeia de uma etapa viva do serviço, logo depois da última etapa viva dele.
  if jsonb_array_length(p_etapas) > 0 then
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
      where not (x.item_id = any (v_itens_novos)
                 or (x.destino_id = any (v_destinos_novos) and not t.preparacao
                     and exists (select 1 from public.orcamento_item_destinos d
                                 where d.id = x.destino_id and d.item_id = x.item_id)))
    ) then
      raise exception 'Etapa fora do que entrou na mudança.';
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
    select coalesce(max(e.cadeia), 0) into v_maior_cadeia from public.job_etapas e where e.job_id = v_job.id;
    if exists (
      select 1 from jsonb_to_recordset(p_etapas) as x(item_id uuid, cadeia integer, depois_do_item_id uuid)
      where case
        when x.depois_do_item_id is null then x.cadeia <= v_maior_cadeia
        else not exists (
          select 1 from public.job_etapas e
          where e.job_id = v_job.id and e.item_id = x.item_id and e.cadeia = x.cadeia
            and e.removida_em is null and e.desfeita_em is null)
      end
    ) then
      raise exception 'Dados inválidos (etapas).';
    end if;
  end if;

  -- Falta etapa: serviço novo que tem etapas (fora interpretação e apostilamento) ou idioma novo num serviço com par que
  -- tem etapas por idioma (fora revisão, transcrição, apostilamento e interpretação).
  select x.ordem + 1 into v_falta
  from (
    select i.ordem, i.id as item_id, null::uuid as destino_id
    from public.orcamento_itens i
    where i.id = any (v_itens_novos) and i.servico not in ('interpretacao', 'apostilamento')
    union all
    select i.ordem, i.id, d.id
    from public.orcamento_item_destinos d join public.orcamento_itens i on i.id = d.item_id
    where d.id = any (v_destinos_novos)
      and i.servico not in ('revisao', 'transcricao', 'apostilamento', 'interpretacao')
  ) x
  where not exists (
    select 1 from jsonb_to_recordset(p_etapas) as y(item_id uuid, destino_id uuid)
    where y.item_id = x.item_id and (x.destino_id is null or y.destino_id = x.destino_id))
  order by x.ordem
  limit 1;
  if found then
    raise exception 'Faltam as etapas do serviço %.', v_falta;
  end if;

  -- Grava as etapas, na ordem recebida, com uma parte cada (origem 'manual'). O prazo do job não muda.
  for r in
    select x.*
    from jsonb_array_elements(p_etapas) with ordinality as t(v, n),
         jsonb_to_record(t.v) as x(item_id uuid, destino_id uuid, etapa_cod text, cadeia integer, depois_do_item_id uuid,
                                   executor_id uuid, prazo date)
    order by t.n
  loop
    if r.depois_do_item_id is not null then
      select max(e.ordem) into v_pos
      from public.job_etapas e
      where e.job_id = v_job.id and e.item_id = r.item_id and e.removida_em is null and e.desfeita_em is null;
      -- Abre o lugar logo depois dela (vão junto as removidas; a unicidade de (job_id, ordem) é adiada).
      update public.job_etapas set ordem = ordem + 1 where job_id = v_job.id and ordem > v_pos;
      v_pos := v_pos + 1;
    else
      select coalesce(max(e.ordem), 0) + 1 into v_pos from public.job_etapas e where e.job_id = v_job.id;
    end if;
    insert into public.job_etapas (job_id, item_id, destino_id, cadeia, ordem, etapa_cod, origem)
    values (v_job.id, r.item_id, r.destino_id, r.cadeia, v_pos, r.etapa_cod, 'manual')
    returning id into v_etapa;
    insert into public.job_etapa_partes (etapa_id, numero, executor_id, prazo)
    values (v_etapa, 1, r.executor_id, r.prazo);
    v_qtd := v_qtd + 1;
  end loop;

  -- Serviço ou idioma novo: o job deixa de estar "Disponível para liberar", também quando o serviço novo não tem etapa
  -- (apostilamento, interpretação), como job_perde_o_disponivel (revisão B5, item 3).
  if cardinality(v_itens_novos) > 0 or cardinality(v_destinos_novos) > 0 then
    update public.jobs set pronto_em = null, pronto_por = null
    where id = v_job.id and pronto_em is not null and liberado_em is null;
  end if;

  -- 10. Parcelas combinadas (M14): com o valor mudando, a última vigente vira valor novo − soma das anteriores
  -- (substituída, nunca editada); precisa sobrar ao menos R$ 0,01. Sem parcelas gravadas, nada a fazer.
  if p_valor_novo <> v_valor_de then
    select * into v_ultima from public.job_parcelas p
    where p.job_id = v_job.id and p.substituida_em is null
    order by p.numero desc limit 1;
    if v_ultima.id is not null then
      select coalesce(sum(p.valor), 0) into v_anteriores from public.job_parcelas p
      where p.job_id = v_job.id and p.substituida_em is null and p.id <> v_ultima.id;
      v_nova_ultima := p_valor_novo - v_anteriores;
      if v_nova_ultima < 0.01 then
        raise exception 'As parcelas combinadas passam do valor novo: corrija as parcelas no Financeiro do job.';
      end if;
      if v_nova_ultima <> v_ultima.valor then
        update public.job_parcelas set substituida_em = now(), substituida_por = v_eu where id = v_ultima.id;
        insert into public.job_parcelas (job_id, numero, dias, valor, moeda)
        values (v_job.id, v_ultima.numero, v_ultima.dias, v_nova_ultima, 'BRL');
      end if;
    end if;
  end if;

  -- 11. Cópia congelada (M15): a mudança fica aprovada (por, em, etapas criadas, cópia anterior) e a cópia do job passa a
  -- ser a do pedido novo, com o valor aprovado, os serviços novos e as chaves da aprovação original (jobs_protege confere).
  perform public.job_aplicar_mudanca(v_mud.id, v_itens_novos, v_qtd);
  select * into v_mud from public.job_mudancas where id = v_mud.id;

  -- T-195: valor de fornecedor cotado (ou intérprete) novo ou diferente na cópia do job: avisa o financeiro.
  -- v_job ainda é a linha lida na trava, com a cópia de antes.
  perform public.avisar_custos_cotados(v_job.id, v_job.orcamento_aprovado,
    (select j.orcamento_aprovado from public.jobs j where j.id = v_job.id));

  -- 12. Avisos (textoDoAvisoDaMudanca; o valor no campo valor, nunca a executor): valor mudou → financeiro, coordenação e
  -- comercial; só etapas novas → coordenação. Menos quem marcou.
  if p_valor_novo <> v_valor_de then
    v_avisos := public.avisar(
      'job_valor_mudou', p_job_id := v_job.id, p_perfis := '{financeiro,coordenacao,comercial}', p_sem_pessoa := v_eu,
      p_texto := case when v_qtd > 0
                      then 'O cliente aprovou a mudança no pedido: o valor do job mudou e há etapas novas a alocar.'
                      else 'O cliente aprovou a mudança no pedido: o valor do job mudou.' end,
      p_valor := p_valor_novo, p_moeda := 'BRL'
    );
  elsif v_qtd > 0 then
    v_avisos := public.avisar(
      'job_valor_mudou', p_job_id := v_job.id, p_perfis := '{coordenacao}', p_sem_pessoa := v_eu,
      p_texto := 'Arquivo a mais no job: etapas novas a alocar.'
    );
  end if;

  return jsonb_build_object(
    'mudanca_id', v_mud.id,
    'job_id', v_job.id,
    'valor', v_mud.valor_para,
    'etapas_criadas', v_qtd,
    'avisos_criados', v_avisos,
    'job_atualizado_em', (select j.atualizado_em from public.jobs j where j.id = v_job.id),
    'orcamento_atualizado_em', (select o.atualizado_em from public.orcamentos o where o.id = v_orc.id)
  );
end $$;

-- 4. informar_custo --------------------------------------------------------------------------------------------------

create or replace function public.informar_custo(
  p_parte_id uuid default null,
  p_destino_id uuid default null,
  p_profissional_id uuid default null,
  p_valor numeric default null,
  p_moeda public.moeda default null
) returns public.custos
language plpgsql security definer set search_path = public, pg_temp set lock_timeout = '5s' as $$
declare
  v_job_id uuid;
  v_forn   uuid;
  v_job    public.jobs;
  v_c      public.custos;
  v_etapa  public.job_etapas;
  -- T-195: o que estava gravado antes, para avisar só quando muda.
  v_havia        boolean;
  v_forn_antes   uuid;
  v_valor_antes  numeric;
begin
  -- Perfil, antes de qualquer leitura.
  if not public.tem_perfil('{coordenacao,financeiro}') then
    raise exception 'Só a coordenação e o financeiro informam o custo.' using errcode = '42501';
  end if;
  if num_nonnulls(p_parte_id, p_destino_id, p_profissional_id) <> 1 then
    raise exception 'Informe uma só origem do custo.';
  end if;
  if p_valor is null or p_valor < 0 or p_valor <> round(p_valor, 2) then
    raise exception 'Informe um valor maior ou igual a zero, com até duas casas decimais.';
  end if;
  if p_moeda is null then
    raise exception 'Escolha a moeda do custo.';
  end if;

  -- Trava do job (PT409/55P03 como nas outras funções); depois lê de novo a origem, já travada.
  select o.job_id into v_job_id from public.custo_origem(p_parte_id, p_destino_id, p_profissional_id) o;
  v_job := public.job_travar(v_job_id);
  select o.job_id, o.fornecedor_id into v_job_id, v_forn
  from public.custo_origem(p_parte_id, p_destino_id, p_profissional_id) o;
  if v_job_id is distinct from v_job.id then
    raise exception 'A alocação deste job foi alterada por outra pessoa. Feche e abra de novo.' using errcode = 'PT409';
  end if;
  if v_job.aprovacao_desfeita_em is not null then
    raise exception 'Este job não está mais ativo.';
  end if;

  if p_parte_id is not null then
    select e.* into v_etapa
    from public.job_etapa_partes p join public.job_etapas e on e.id = p.etapa_id where p.id = p_parte_id;
    if v_etapa.removida_em is not null or v_etapa.desfeita_em is not null then
      raise exception 'Esta etapa foi removida do job.';
    end if;
    if v_forn is null then
      raise exception 'Esta parte não tem executor.';
    end if;
  elsif p_destino_id is not null then
    if v_forn is null then
      raise exception 'Este serviço não tem fornecedor externo.';
    end if;
    if v_job.pronto_em is null then
      raise exception 'O custo deste serviço só se informa depois de marcado como realizado.';
    end if;
    if exists (
      select 1 from public.job_etapas e
      where e.job_id = v_job.id and e.destino_id = p_destino_id and e.removida_em is null and e.desfeita_em is null
    ) then
      raise exception 'Este serviço tem etapas: o custo é de cada parte.';
    end if;
    if exists (select 1 from public.orcamento_destino_profissionais pr where pr.destino_id = p_destino_id) then
      raise exception 'Este serviço tem intérpretes: o custo é de cada um.';
    end if;
  else
    if v_forn is null then
      raise exception 'Este intérprete ainda não foi escolhido.';
    end if;
    if v_job.pronto_em is null then
      raise exception 'O custo do intérprete só se informa depois de o serviço ser marcado como realizado.';
    end if;
  end if;
  if not exists (select 1 from public.pessoas pe where pe.id = v_forn and pe.tipo = 'EXT') then
    raise exception 'O custo é só de fornecedor externo.';
  end if;

  perform set_config('app.contexto', format('custo informado (job %s)', v_job.numero), true);

  select * into v_c from public.custos c
  where c.parte_id is not distinct from p_parte_id and c.destino_id is not distinct from p_destino_id
    and c.profissional_id is not distinct from p_profissional_id
  for update;
  v_havia := found;
  v_forn_antes := v_c.fornecedor_id;
  v_valor_antes := v_c.valor_final;

  if v_havia then
    if v_c.pagamento_id is not null and exists (
      select 1 from public.pagamentos_fornecedores pg where pg.id = v_c.pagamento_id and pg.estornado_em is null
    ) then
      raise exception 'Custo já pago não se altera.';
    end if;
    -- Troca de fornecedor sem pagamento: o que foi calculado para o anterior não vale para o novo. Pagamento
    -- estornado: o vínculo sai (o custo volta a ser "a pagar" e a chave exige o mesmo fornecedor e a mesma moeda).
    update public.custos c
    set fornecedor_id = v_forn,
        valor_manual = p_valor,
        valor_final = p_valor,
        moeda = p_moeda,
        pagamento_id = null,
        valor_calculado = case when c.fornecedor_id = v_forn then c.valor_calculado end,
        regra_id = case when c.fornecedor_id = v_forn then c.regra_id end,
        calculado_em = case when c.fornecedor_id = v_forn then c.calculado_em end
    where c.id = v_c.id
    returning * into v_c;
  else
    insert into public.custos (job_id, parte_id, destino_id, profissional_id, fornecedor_id, valor_manual, valor_final, moeda)
    values (v_job.id, p_parte_id, p_destino_id, p_profissional_id, v_forn, p_valor, p_valor, p_moeda)
    returning * into v_c;
  end if;
  -- T-195: aviso ao financeiro no primeiro valor gravado e quando o valor ou o fornecedor muda.
  if not v_havia or v_valor_antes is distinct from v_c.valor_final or v_forn_antes is distinct from v_c.fornecedor_id then
    perform public.avisar_custo_informado(v_job.id, p_parte_id, v_c.fornecedor_id, v_c.valor_final, v_c.moeda,
      v_havia and v_forn_antes is not distinct from v_c.fornecedor_id);
  end if;
  return v_c;
end $$;

-- 5. limpar_custo_manual ---------------------------------------------------------------------------------------------

create or replace function public.limpar_custo_manual(
  p_parte_id uuid default null,
  p_destino_id uuid default null,
  p_profissional_id uuid default null,
  p_valor_calculado numeric default null,
  p_regra_id uuid default null
) returns public.custos
language plpgsql security definer set search_path = public, pg_temp set lock_timeout = '5s' as $$
declare
  v_job_id uuid;
  v_forn   uuid;
  v_job    public.jobs;
  v_c      public.custos;
  v_moeda  public.moeda;
  v_cot_v  numeric;
  v_cot_m  public.moeda;
  v_cot_f  uuid;
  r        record;
  v_forn_antes   uuid;     -- T-195
  v_valor_antes  numeric;  -- T-195
begin
  if not public.tem_perfil('{coordenacao,financeiro}') then
    raise exception 'Só a coordenação e o financeiro informam o custo.' using errcode = '42501';
  end if;
  if num_nonnulls(p_parte_id, p_destino_id, p_profissional_id) <> 1 then
    raise exception 'Informe uma só origem do custo.';
  end if;
  if p_valor_calculado is null or p_valor_calculado < 0 or p_valor_calculado <> round(p_valor_calculado, 2) then
    raise exception 'Sem valor calculado: não há para onde voltar.';
  end if;

  select o.job_id into v_job_id from public.custo_origem(p_parte_id, p_destino_id, p_profissional_id) o;
  v_job := public.job_travar(v_job_id);
  select o.job_id, o.fornecedor_id into v_job_id, v_forn
  from public.custo_origem(p_parte_id, p_destino_id, p_profissional_id) o;
  if v_job_id is distinct from v_job.id then
    raise exception 'A alocação deste job foi alterada por outra pessoa. Feche e abra de novo.' using errcode = 'PT409';
  end if;
  if v_job.aprovacao_desfeita_em is not null then
    raise exception 'Este job não está mais ativo.';
  end if;

  select * into v_c from public.custos c
  where c.parte_id is not distinct from p_parte_id and c.destino_id is not distinct from p_destino_id
    and c.profissional_id is not distinct from p_profissional_id
  for update;
  if not found then
    raise exception 'Não há custo informado para voltar ao calculado.';
  end if;
  if v_c.pagamento_id is not null and exists (
    select 1 from public.pagamentos_fornecedores pg where pg.id = v_c.pagamento_id and pg.estornado_em is null
  ) then
    raise exception 'Custo já pago não se altera.';
  end if;
  if v_forn is null or not exists (select 1 from public.pessoas pe where pe.id = v_forn and pe.tipo = 'EXT') then
    raise exception 'O custo é só de fornecedor externo.';
  end if;
  if v_c.valor_manual is null then
    return v_c;   -- já está no calculado (ação repetida): nada a gravar
  end if;

  -- De onde vem o valor calculado (e a moeda dele).
  if p_parte_id is not null then
    if p_regra_id is not null then
      select rc.moeda into v_moeda from public.regras_cobranca rc where rc.id = p_regra_id and rc.pessoa_id = v_forn;
      if v_moeda is null then
        raise exception 'Esta regra de cobrança não é do fornecedor da parte.';
      end if;
    else
      select d.fornecedor_valor, d.fornecedor_moeda, d.fornecedor_id into v_cot_v, v_cot_m, v_cot_f
      from public.job_etapa_partes p
      join public.job_etapas e on e.id = p.etapa_id
      join public.orcamento_item_destinos d on d.id = e.destino_id
      where p.id = p_parte_id;
      if v_cot_f is distinct from v_forn or v_cot_m is null or v_cot_v is distinct from p_valor_calculado then
        raise exception 'Sem regra nem cotação deste fornecedor com esse valor: não há valor calculado.';
      end if;
      v_moeda := v_cot_m;
    end if;
  else
    if p_regra_id is not null then
      raise exception 'Este custo vem do orçamento, não de regra de cobrança.';
    end if;
    if p_destino_id is not null then
      select d.fornecedor_valor, d.fornecedor_moeda into v_cot_v, v_cot_m
      from public.orcamento_item_destinos d where d.id = p_destino_id;
    else
      select pr.valor, pr.moeda into v_cot_v, v_cot_m
      from public.orcamento_destino_profissionais pr where pr.id = p_profissional_id;
    end if;
    if v_cot_v is null or v_cot_m is null or v_cot_v is distinct from p_valor_calculado then
      raise exception 'Sem valor no orçamento: não há valor calculado.';
    end if;
    v_moeda := v_cot_m;
  end if;

  v_forn_antes := v_c.fornecedor_id;
  v_valor_antes := v_c.valor_final;
  perform set_config('app.contexto', format('custo voltou ao calculado (job %s)', v_job.numero), true);
  update public.custos c
  set fornecedor_id = v_forn, valor_manual = null, valor_calculado = p_valor_calculado,
      valor_final = p_valor_calculado, regra_id = p_regra_id, moeda = v_moeda, pagamento_id = null,
      calculado_em = now()
  where c.id = v_c.id
  returning * into v_c;
  -- T-195: "Voltar ao calculado" avisa o financeiro só se o valor mudar.
  if v_valor_antes is distinct from v_c.valor_final or v_forn_antes is distinct from v_c.fornecedor_id then
    perform public.avisar_custo_informado(v_job.id, p_parte_id, v_c.fornecedor_id, v_c.valor_final, v_c.moeda,
      v_forn_antes is not distinct from v_c.fornecedor_id);
  end if;
  return v_c;
end $$;

-- 6. salvar_cobranca_job ---------------------------------------------------------------------------------------------

create or replace function public.salvar_cobranca_job(
  p_job_id           uuid,
  p_vencimento_base  public.base_vencimento,
  p_parcelas         jsonb,
  p_versao_esperada  text
) returns jsonb
language plpgsql security definer set search_path = public, pg_temp set lock_timeout = '5s' as $$
declare
  v_eu      uuid := public.pessoa_atual_id();
  v_job     public.jobs;
  v_c       record;
  v_total   bigint;
  v_item    jsonb;
  v_pos     bigint;
  v_dias_t  text;
  v_valor_t text;
  v_dias    integer;
  v_valor   numeric;
  v_ant     integer;
  v_soma    numeric := 0;
  v_novas   jsonb := '[]';
  v_atuais  jsonb;
  v_qtd     integer;
  v_trocou  boolean := false;
  -- T-195: o que vale antes e depois (parcelas efetivas e base do vencimento), para avisar o financeiro.
  v_base_antes    public.base_vencimento;
  v_base_depois   public.base_vencimento;
  v_efet_antes    jsonb;
  v_efet_depois   jsonb;
  v_dados         jsonb := '{}';
begin
  if v_eu is null or not public.tem_perfil('{coordenacao,comercial,financeiro}') then
    raise exception 'Você não tem permissão para mudar a cobrança do job.' using errcode = '42501';
  end if;
  if p_job_id is null then
    raise exception 'Job não encontrado.';
  end if;
  v_job := public.job_travar(p_job_id);
  if v_job.aprovacao_desfeita_em is not null then
    raise exception 'Este job não está mais ativo.';
  end if;
  if v_job.cancelado_em is not null then
    raise exception 'Este job foi cancelado.';
  end if;
  perform 1 from public.financeiro_job(p_job_id);   -- recusa job sem a cópia congelada
  if exists (
    select 1 from public.documento_fiscal_jobs v
    join public.documentos_fiscais d on d.id = v.documento_fiscal_id
    where v.job_id = p_job_id and d.estornado_em is null
  ) then
    raise exception 'Este job já tem nota emitida: estorne a nota antes de mudar a cobrança.';
  end if;
  if p_versao_esperada is null then
    raise exception 'Informe a versão da cobrança que a tela mostrava.';
  end if;
  if p_versao_esperada is distinct from public.job_cobranca_versao(p_job_id) then
    raise exception 'A cobrança deste job foi alterada por outra pessoa. Feche e abra de novo.' using errcode = 'PT409';
  end if;

  -- Parcelas (espelho de lerParcelas, mesma ordem das conferências e as mesmas frases).
  if p_parcelas is not null and jsonb_typeof(p_parcelas) not in ('array', 'null') then
    raise exception 'Informe as parcelas numa lista.';
  end if;
  v_qtd := case when jsonb_typeof(p_parcelas) = 'array' then jsonb_array_length(p_parcelas) else 0 end;
  if v_qtd > 0 then
    select * into v_c from public.job_cobranca(p_job_id);
    v_total := round(coalesce(v_c.cc_valor, 0) * 100)::bigint;
    if v_total <= 0 then
      raise exception 'Trabalho sem cobrança não tem parcelas.';
    end if;
    if v_c.cc_modo <> 'nota' or v_c.cc_pessoa_fisica then
      raise exception 'Parcelas só valem para nota por job.';
    end if;
    if v_qtd > 12 then
      raise exception 'No máximo 12 parcelas.';
    end if;
    for v_item, v_pos in select e.valor, e.ordem from jsonb_array_elements(p_parcelas) with ordinality as e(valor, ordem) loop
      v_dias_t := btrim(coalesce(case when jsonb_typeof(v_item) = 'object' then v_item ->> 'dias' end, ''));
      v_valor_t := btrim(coalesce(case when jsonb_typeof(v_item) = 'object' then v_item ->> 'valor' end, ''));
      if v_dias_t !~ '^[0-9]+$' then
        raise exception 'Informe os dias de cada parcela.';
      end if;
      if length(ltrim(v_dias_t, '0')) > 4 then
        raise exception 'Os dias de cada parcela vão até 9999.';
      end if;
      v_dias := v_dias_t::integer;
      if v_ant is not null and v_dias <= v_ant then
        raise exception 'Os dias das parcelas precisam ser crescentes.';
      end if;
      v_ant := v_dias;
      if v_valor_t = '' then
        raise exception 'Informe o valor de cada parcela.';
      end if;
      if v_valor_t ~ '^-' then
        raise exception 'O valor de cada parcela precisa ser maior que zero.';
      end if;
      if v_valor_t ~ '^[0-9]+\.[0-9]{3,}$' then
        raise exception 'Use no máximo 2 casas decimais no valor de cada parcela.';
      end if;
      if v_valor_t !~ '^[0-9]+(\.[0-9]{1,2})?$' then
        raise exception 'O valor de cada parcela é inválido.';
      end if;
      if length(split_part(ltrim(v_valor_t, '0'), '.', 1)) > 12 then
        raise exception 'O valor de cada parcela é grande demais.';
      end if;
      v_valor := round(v_valor_t::numeric, 2);
      if v_valor <= 0 then
        raise exception 'O valor de cada parcela precisa ser maior que zero.';
      end if;
      v_soma := v_soma + v_valor;
      v_novas := v_novas || jsonb_build_object('numero', v_pos, 'dias', v_dias, 'valor', v_valor);
    end loop;
    if round(v_soma * 100)::bigint <> v_total then
      raise exception 'A soma das parcelas (%) precisa ser igual ao valor do job (%).',
        'R$ ' || translate(to_char(v_soma, 'FM999,999,999,999,990.00'), ',.', '.,'),
        'R$ ' || translate(to_char(v_total::numeric / 100, 'FM999,999,999,999,990.00'), ',.', '.,');
    end if;
  end if;

  select coalesce(v_job.vencimento_base, c.vencimento_base) into v_base_antes
  from public.orcamentos o join public.clientes c on c.id = o.cliente_id
  where o.id = v_job.orcamento_id;
  select coalesce(jsonb_agg(jsonb_build_object('numero', e.numero, 'dias', e.dias, 'valor', e.valor) order by e.numero), '[]')
    into v_efet_antes
  from public.job_parcelas_efetivas(p_job_id) e;

  perform set_config('app.contexto', format('cobrança do job %s', coalesce(v_job.numero::text, '?')), true);

  -- Troca as parcelas só se mudaram (gravar o mesmo não substitui nada).
  select coalesce(jsonb_agg(jsonb_build_object('numero', p.numero, 'dias', p.dias, 'valor', p.valor) order by p.numero), '[]')
    into v_atuais
  from public.job_parcelas p where p.job_id = p_job_id and p.substituida_em is null;
  if v_atuais is distinct from v_novas then
    update public.job_parcelas set substituida_em = now(), substituida_por = v_eu
    where job_id = p_job_id and substituida_em is null;
    insert into public.job_parcelas (job_id, numero, dias, valor, moeda)
    select p_job_id, (x ->> 'numero')::smallint, (x ->> 'dias')::integer, (x ->> 'valor')::numeric, 'BRL'
    from jsonb_array_elements(v_novas) as x;
    v_trocou := true;
  end if;
  if v_job.vencimento_base is distinct from p_vencimento_base then
    update public.jobs set vencimento_base = p_vencimento_base where id = p_job_id;
  end if;

  -- T-195: um aviso só ao financeiro, e só se o que vale mudou (gravar igual ao padrão ou a base do cliente não conta).
  select coalesce(p_vencimento_base, c.vencimento_base) into v_base_depois
  from public.orcamentos o join public.clientes c on c.id = o.cliente_id
  where o.id = v_job.orcamento_id;
  select coalesce(jsonb_agg(jsonb_build_object('numero', e.numero, 'dias', e.dias, 'valor', e.valor) order by e.numero), '[]')
    into v_efet_depois
  from public.job_parcelas_efetivas(p_job_id) e;
  if v_efet_antes is distinct from v_efet_depois then
    v_dados := v_dados || jsonb_build_object('parcelas',
      (select coalesce(jsonb_agg(x.p -> 'dias' order by x.n), '[]')
       from jsonb_array_elements(v_efet_depois) with ordinality as x(p, n)));
  end if;
  if v_base_antes is distinct from v_base_depois then
    v_dados := v_dados || jsonb_build_object('vencimento', v_base_depois);
  end if;
  if v_dados <> '{}'::jsonb then
    perform public.avisar('cobranca_mudou', p_job_id := p_job_id, p_perfis := '{financeiro}', p_sem_pessoa := v_eu,
      p_dados := v_dados);
  end if;

  return jsonb_build_object(
    'job_id', p_job_id,
    'vencimento_base', p_vencimento_base,
    'parcelas_trocadas', v_trocou,
    'versao', public.job_cobranca_versao(p_job_id),
    'parcelas', coalesce((
      select jsonb_agg(jsonb_build_object('numero', e.numero, 'dias', e.dias, 'valor', e.valor, 'parcela_id', e.parcela_id)
        order by e.numero)
      from public.job_parcelas_efetivas(p_job_id) e
    ), '[]')
  );
end $$;

-- 7. salvar_financeiro_job -------------------------------------------------------------------------------------------

create or replace function public.salvar_financeiro_job(
  p_job_id                 uuid,
  p_previsao_recebimento   date,
  p_pedido_compra          text,
  p_faturamento_mensal     boolean,
  p_obs_faturamento        text,
  p_comprovante_path       text,
  p_atualizado_em_esperado timestamptz default null
) returns jsonb
language plpgsql security definer set search_path = public, pg_temp set lock_timeout = '5s' as $$
declare
  v_eu      uuid := public.pessoa_atual_id();
  v_job     public.jobs;
  v_pedido  text := nullif(btrim(coalesce(p_pedido_compra, '')), '');
  v_obs     text := nullif(btrim(coalesce(p_obs_faturamento, '')), '');
  v_comp    text := nullif(btrim(coalesce(p_comprovante_path, '')), '');
  v_modo    public.modo_cobranca;
  v_antes   public.modo_cobranca;
  v_depois  public.modo_cobranca;
begin
  if v_eu is null or not public.tem_perfil('{coordenacao,comercial,financeiro}') then
    raise exception 'Você não tem permissão para mudar o financeiro do job.' using errcode = '42501';
  end if;
  if p_job_id is null then
    raise exception 'Job não encontrado.';
  end if;
  v_job := public.job_travar(p_job_id, p_atualizado_em_esperado);
  if v_job.aprovacao_desfeita_em is not null then
    raise exception 'Este job não está mais ativo.';
  end if;
  if v_job.cancelado_em is not null then
    raise exception 'Este job foi cancelado.';
  end if;
  perform 1 from public.financeiro_job(p_job_id);   -- recusa job sem a cópia congelada

  -- Modo de cobrança: o da condição e o que a marca do job faz com ele.
  select coalesce(c.modo, 'nota') into v_modo
  from (select 1) x
  left join public.condicoes_pagamento c on c.codigo = v_job.orcamento_aprovado #>> '{orcamento,condicao_pagamento}';
  if p_faturamento_mensal is true and v_modo = 'antecipado' then
    raise exception 'Cliente que paga antes não entra na nota do mês.';
  end if;
  v_antes := public.job_modo_cobranca(v_modo, v_job.faturamento_mensal);
  v_depois := public.job_modo_cobranca(v_modo, p_faturamento_mensal);
  if v_antes is distinct from v_depois then
    if exists (
      select 1 from public.documento_fiscal_jobs v
      join public.documentos_fiscais d on d.id = v.documento_fiscal_id
      where v.job_id = p_job_id and d.estornado_em is null
    ) then
      raise exception 'Este job já tem nota emitida: estorne a nota antes de mudar entre nota individual e cliente mensal.';
    end if;
    if v_depois <> 'nota' and exists (
      select 1 from public.job_parcelas p where p.job_id = p_job_id and p.substituida_em is null
    ) then
      raise exception 'Este job tem parcelas ajustadas: volte ao padrão da condição, na cobrança, antes de passar para cliente mensal.';
    end if;
  end if;

  -- Comprovante do cliente (R6): só antecipado e só no formato do bucket; tirar a ligação sempre pode.
  if v_comp is distinct from v_job.comprovante_path and v_comp is not null then
    if v_depois <> 'antecipado' then
      raise exception 'O comprovante de pagamento é só de cliente que paga antes.';
    end if;
    if v_comp !~* '^([A-Za-z0-9_-]+/)*[A-Za-z0-9_-]+\.(pdf|png|jpe?g)$' then
      raise exception 'O comprovante precisa ser um PDF ou uma imagem (PNG ou JPEG).';
    end if;
  end if;

  perform set_config('app.contexto', format('financeiro do job %s', coalesce(v_job.numero::text, '?')), true);

  if (v_job.previsao_recebimento, v_job.pedido_compra, v_job.faturamento_mensal, v_job.comprovante_path)
     is distinct from (p_previsao_recebimento, v_pedido, p_faturamento_mensal, v_comp) then
    update public.jobs set
      previsao_recebimento = p_previsao_recebimento,
      pedido_compra = v_pedido,
      faturamento_mensal = p_faturamento_mensal,
      comprovante_path = v_comp
    where id = p_job_id;
  end if;
  -- T-195: mudou entre nota individual e cliente mensal: o financeiro é avisado.
  if v_antes is distinct from v_depois then
    perform public.avisar('cobranca_mudou', p_job_id := p_job_id, p_perfis := '{financeiro}', p_sem_pessoa := v_eu,
      p_dados := jsonb_build_object('faturamento', case when v_depois = 'mensal' then 'mensal' else 'nota' end));
  end if;
  -- Só a observação do orçamento; o resto do orçamento não é tocado.
  if v_obs is distinct from (select o.obs_faturamento from public.orcamentos o where o.id = v_job.orcamento_id) then
    update public.orcamentos set obs_faturamento = v_obs where id = v_job.orcamento_id;
  end if;

  return (
    select jsonb_build_object(
      'job_id', j.id,
      'previsao_recebimento', j.previsao_recebimento,
      'pedido_compra', j.pedido_compra,
      'faturamento_mensal', j.faturamento_mensal,
      'obs_faturamento', o.obs_faturamento,
      'comprovante_path', j.comprovante_path,
      'atualizado_em', j.atualizado_em
    )
    from public.jobs j join public.orcamentos o on o.id = j.orcamento_id
    where j.id = p_job_id
  );
end $$;
