-- T-86 (N-54, parte B) — Banco do faturamento: registrar a emissão da nota fiscal ou invoice, registrar e resolver a
-- pendência que impede a emissão, estornar a nota lançada com erro e anexar o PDF depois. Regras: AGENTS.md (regras
-- 3, 5 e 7), docs/03, docs/07 "Situação financeira", docs/14 §3.1, §7 e §8, gestao/tarefas/T-86.md (R1 a R13, D1 a D3,
-- Plano §3 e a Revisão) e T-83 (D3, D4, D9, D10, D12).
--
-- Só acrescenta (a versão publicada, que não conhece estas funções, continua funcionando): nenhuma tabela, coluna,
-- política ou grant de tabela novos; ninguém ganha delete. As tabelas e os gatilhos de integridade são os da T-83.
--   registrar_emissao     cria a nota e os vínculos com os jobs, liga os recebimentos que estavam sem nota (R8) e avisa
--                         o financeiro quando quem emitiu não é do financeiro (R9).
--   registrar_pendencia   uma pendência aberta por job; a nova substitui a aberta (D2, provisório).
--   resolver_pendencia    "Pendência resolvida".
--   estornar_nota         a nota deixa de valer e o job volta a "A faturar".
--   anexar_pdf_nota       anexa ou troca o PDF depois da emissão (T-83 D4).
--   faturamento_job       (interna, sem execute) o que a emissão lê da cópia congelada do job.
--
-- Quem pode (espelho de src/domain/faturamento.ts e estorno.ts; mudar um exige mudar o outro): emitir, anexar o PDF e
-- registrar ou resolver pendência, coordenação, comercial e financeiro (PERFIS_DA_EMISSAO); estornar, coordenação e
-- financeiro (PERFIS_DO_ESTORNO). Os demais e o login desativado: 42501, antes de qualquer leitura; visitante e chave
-- de serviço sem execute.
--
-- Todas travam os jobs em ordem de id com job_travar (padrão da T-83 D12). Mensagens em português (P0001), as da
-- tela (MSG_EMISSAO) iguais às do domínio.
--
-- Vencimento: um só por nota (R13; parcelas esperam a pergunta 12). O dia útil (R5) é sugerido pela tela; a função
-- grava a data que recebe (a leitura, financeiro.ts, já passa a data da nota ao próximo dia útil).

-- 1. Interna: o que a emissão lê do job --------------------------------------------------------------------------------
-- Cliente e moeda como o gatilho do vínculo (financeiro_job: recusa job desfeito ou sem cópia congelada); valor,
-- documento fiscal, tipo do cliente e condição, da cópia congelada (como liberar_job e o Arquivo leem).

create function public.faturamento_job(p_job_id uuid)
returns table (
  fj_cliente_id uuid, fj_moeda public.moeda, fj_valor numeric, fj_documento text,
  fj_pessoa_fisica boolean, fj_antecipado boolean
)
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_cliente uuid;
  v_moeda   public.moeda;
  v_copia   jsonb;
  v_valor   numeric;
  v_doc     text;
  v_modo    public.modo_cobranca;
begin
  select f.job_moeda, f.job_cliente_id into v_moeda, v_cliente from public.financeiro_job(p_job_id) f;
  select j.orcamento_aprovado into v_copia from public.jobs j where j.id = p_job_id;
  v_valor := case
    when (v_copia ->> 'valor') ~ '^[0-9]+(\.[0-9]+)?$' then round((v_copia ->> 'valor')::numeric, 2)
  end;
  v_doc := case coalesce(v_copia #>> '{orcamento,documento_fiscal}', 'nf')
    when 'sem' then 'sem'
    when 'invoice' then 'invoice'
    else 'nf'
  end;
  select c.modo into v_modo from public.condicoes_pagamento c
  where c.codigo = v_copia #>> '{orcamento,condicao_pagamento}';
  return query select
    v_cliente, v_moeda, v_valor, v_doc,
    (v_copia #>> '{cliente,tipo}') is not distinct from 'pf',
    v_modo is not distinct from 'antecipado';
end $$;

comment on function public.faturamento_job(uuid) is
  'T-86 (interna): cliente, moeda, valor, documento fiscal (nf, invoice ou sem), se o cliente é pessoa física e se a '
  'condição é antecipada, lidos da cópia congelada do job. Recusa job inexistente, desfeito ou sem cópia.';

revoke all on function public.faturamento_job(uuid) from public, anon, authenticated, service_role;

-- 2. registrar_emissao -------------------------------------------------------------------------------------------------
-- R4: todos os jobs do mesmo cliente e da mesma moeda; valor de cada job na nota = valor do job (cópia congelada);
-- valor da nota = soma. R1: o job precisa estar "A faturar": não é pessoa física nem "sem emissão", tem valor, não tem
-- nota em vigor e está liberado (antecipado: com recebimento em vigor). R6: pendência aberta recusa. O tipo da nota é
-- o documento do job (invoice ou nota fiscal): uma nota tem um tipo só.

create function public.registrar_emissao(
  p_job_ids    uuid[],
  p_tipo       public.tipo_nota,
  p_numero     text,
  p_emissao    date,
  p_vencimento date default null,
  p_descricao  text default null,
  p_pdf_path   text default null
) returns jsonb
language plpgsql security definer set search_path = public, pg_temp set lock_timeout = '5s' as $$
declare
  v_eu      uuid := public.pessoa_atual_id();
  v_ids     uuid[];
  v_id      uuid;
  v_job     public.jobs;
  v_f       record;
  v_numero  text := btrim(coalesce(p_numero, ''));
  v_desc    text := nullif(btrim(coalesce(p_descricao, '')), '');
  v_pdf     text := nullif(btrim(coalesce(p_pdf_path, '')), '');
  v_cliente uuid;
  v_moeda   public.moeda;
  v_total   numeric(14,2) := 0;
  v_nota    public.documentos_fiscais;
  v_ligados integer;
  v_avisos  integer := 0;
  v_texto   text;
begin
  if v_eu is null or not public.tem_perfil('{coordenacao,comercial,financeiro}') then
    raise exception 'Você não tem permissão para emitir nota fiscal ou invoice.' using errcode = '42501';
  end if;
  if coalesce(cardinality(p_job_ids), 0) = 0 then
    raise exception 'Escolha ao menos um job para a nota.';
  end if;
  if array_position(p_job_ids, null) is not null then
    raise exception 'Job não encontrado.';
  end if;
  if p_tipo is null then
    raise exception 'Escolha se é nota fiscal ou invoice.';
  end if;
  if v_numero = '' then
    raise exception 'Informe o número da nota/fatura';
  end if;
  if p_emissao is null then
    raise exception 'Informe a data de emissão';
  end if;

  -- Sem repetidos e em ordem de id: a mesma ordem de trava de todas as funções do financeiro.
  select coalesce(array_agg(x.id order by x.id), '{}') into v_ids from (select distinct unnest(p_job_ids) as id) x;
  foreach v_id in array v_ids loop
    v_job := public.job_travar(v_id);
    if v_job.aprovacao_desfeita_em is not null then
      raise exception 'Este job não está mais ativo.';
    end if;
    if v_job.cancelado_em is not null then
      raise exception 'Este job foi cancelado.';
    end if;
    perform 1 from public.faturamento_job(v_id);   -- recusa job sem a cópia congelada
  end loop;

  if exists (select 1 from public.pendencias_faturamento p where p.job_id = any (v_ids) and p.resolvida_em is null) then
    raise exception 'Há pendência registrada: clique em “Pendência resolvida” antes de emitir';
  end if;
  select count(distinct f.fj_cliente_id) as n_clientes, count(distinct f.fj_moeda) as n_moedas,
         min(f.fj_cliente_id::text) as um_cliente, min(f.fj_moeda::text) as uma_moeda
    into v_f
  from unnest(v_ids) as i(id), lateral public.faturamento_job(i.id) f;
  if v_f.n_clientes > 1 then
    raise exception 'Jobs de clientes diferentes não entram na mesma nota';
  end if;
  if v_f.n_moedas > 1 then
    raise exception 'Jobs em moedas diferentes não entram na mesma nota';
  end if;
  v_cliente := v_f.um_cliente::uuid;
  v_moeda := v_f.uma_moeda::public.moeda;
  if exists (
    select 1 from public.documento_fiscal_jobs v
    join public.documentos_fiscais d on d.id = v.documento_fiscal_id
    where v.job_id = any (v_ids) and d.estornado_em is null
  ) then
    raise exception 'Este job já tem nota emitida';
  end if;

  -- R1: o que precisa valer para o job pedir nota.
  foreach v_id in array v_ids loop
    select * into v_f from public.faturamento_job(v_id);
    if v_f.fj_pessoa_fisica then
      raise exception 'Pessoa física não tem emissão de nota fiscal ou invoice.';
    end if;
    if v_f.fj_documento = 'sem' then
      raise exception 'Este job é sem emissão de nota fiscal ou invoice.';
    end if;
    if v_f.fj_valor is null or v_f.fj_valor <= 0 then
      raise exception 'Este job não tem valor a faturar.';
    end if;
    if v_f.fj_documento::text <> (case p_tipo when 'invoice' then 'invoice' else 'nf' end) then
      raise exception 'O tipo da nota não confere com o documento fiscal do job.';
    end if;
    if v_f.fj_antecipado then
      if not exists (select 1 from public.recebimentos r where r.job_id = v_id and r.estornado_em is null) then
        raise exception 'A empresa que paga adiantado só recebe a nota depois do primeiro pagamento.';
      end if;
    elsif (select j.liberado_em from public.jobs j where j.id = v_id) is null then
      raise exception 'Este job ainda não foi liberado ao cliente.';
    end if;
    v_total := v_total + v_f.fj_valor;
  end loop;

  if exists (select 1 from public.documentos_fiscais d where d.tipo = p_tipo and d.numero = v_numero and d.estornado_em is null) then
    raise exception 'Já existe nota com este número.';
  end if;

  perform set_config('app.contexto', format('faturamento: nota %s emitida', v_numero), true);
  begin
    insert into public.documentos_fiscais (cliente_id, tipo, numero, emissao, vencimento, valor, moeda, descricao, pdf_path)
    values (v_cliente, p_tipo, v_numero, p_emissao, p_vencimento, v_total, v_moeda, v_desc, v_pdf)
    returning * into v_nota;
  exception when unique_violation then
    raise exception 'Já existe nota com este número.';
  end;

  insert into public.documento_fiscal_jobs (documento_fiscal_id, job_id, valor, moeda)
  select v_nota.id, i.id, f.fj_valor, v_moeda
  from unnest(v_ids) as i(id), lateral public.faturamento_job(i.id) f;
  if (select sum(v.valor) from public.documento_fiscal_jobs v where v.documento_fiscal_id = v_nota.id) is distinct from v_nota.valor then
    raise exception 'A soma dos jobs não confere com o valor da nota.';
  end if;

  -- R8: o dinheiro que entrou antes da nota passa a apontar para ela.
  update public.recebimentos r set documento_fiscal_id = v_nota.id
  where r.job_id = any (v_ids) and r.documento_fiscal_id is null and r.estornado_em is null;
  get diagnostics v_ligados = row_count;

  -- R9: quem não é do financeiro avisa o financeiro (um aviso por nota; o do primeiro job da lista).
  if not public.tem_perfil('{financeiro}') then
    v_texto := format('Nota %s emitida', v_numero)
      || case when p_vencimento is not null then ' · vencimento ' || to_char(p_vencimento, 'DD/MM/YYYY') else '' end;
    v_avisos := public.avisar(
      'nota',
      p_job_id := p_job_ids[1],
      p_perfis := '{financeiro}',
      p_sem_pessoa := v_eu,
      p_texto := v_texto,
      p_dados := jsonb_build_object('documento_fiscal_id', v_nota.id, 'numero', v_numero, 'job_ids', to_jsonb(v_ids))
    );
  end if;

  return jsonb_build_object(
    'documento_fiscal_id', v_nota.id, 'valor', v_nota.valor, 'moeda', v_nota.moeda,
    'recebimentos_ligados', v_ligados, 'avisos_criados', v_avisos
  );
end $$;

comment on function public.registrar_emissao(uuid[], public.tipo_nota, text, date, date, text, text) is
  'T-86 R1, R4, R6 a R9: registra a nota ou invoice dos jobs (mesmo cliente, mesma moeda, "A faturar", sem pendência '
  'aberta nem nota em vigor), com o valor de cada job (cópia congelada) e a soma na nota; liga os recebimentos sem '
  'nota e avisa o financeiro quando quem emite não é dele. Coordenação, comercial e financeiro. Número repetido entre '
  'as não estornadas do mesmo tipo é recusado.';

-- 3. registrar_pendencia / resolver_pendencia ----------------------------------------------------------------------------
-- D2 (provisório): a nova pendência substitui a aberta do job (resolve a antiga e abre a nova na mesma transação). Igual
-- à aberta (mesmo tipo e mesmo texto): nada muda.

create function public.registrar_pendencia(
  p_job_ids uuid[],
  p_tipo    public.pendencia_faturamento,
  p_texto   text default null
) returns jsonb
language plpgsql security definer set search_path = public, pg_temp set lock_timeout = '5s' as $$
declare
  v_eu     uuid := public.pessoa_atual_id();
  v_ids    uuid[];
  v_id     uuid;
  v_job    public.jobs;
  v_texto  text := nullif(btrim(coalesce(p_texto, '')), '');
  v_aberta public.pendencias_faturamento;
  v_novas  integer := 0;
begin
  if v_eu is null or not public.tem_perfil('{coordenacao,comercial,financeiro}') then
    raise exception 'Você não tem permissão para registrar pendência de faturamento.' using errcode = '42501';
  end if;
  if coalesce(cardinality(p_job_ids), 0) = 0 then
    raise exception 'Escolha ao menos um job.';
  end if;
  if array_position(p_job_ids, null) is not null then
    raise exception 'Job não encontrado.';
  end if;
  if p_tipo is null then
    raise exception 'Escolha o tipo da pendência.';
  end if;

  select coalesce(array_agg(x.id order by x.id), '{}') into v_ids from (select distinct unnest(p_job_ids) as id) x;
  foreach v_id in array v_ids loop
    v_job := public.job_travar(v_id);
    if v_job.aprovacao_desfeita_em is not null then
      raise exception 'Este job não está mais ativo.';
    end if;
    if v_job.cancelado_em is not null then
      raise exception 'Este job foi cancelado.';
    end if;
    perform 1 from public.faturamento_job(v_id);
    if exists (
      select 1 from public.documento_fiscal_jobs v
      join public.documentos_fiscais d on d.id = v.documento_fiscal_id
      where v.job_id = v_id and d.estornado_em is null
    ) then
      raise exception 'Este job já tem nota emitida';
    end if;
  end loop;

  perform set_config('app.contexto', 'faturamento: pendência registrada', true);
  foreach v_id in array v_ids loop
    select * into v_aberta from public.pendencias_faturamento p where p.job_id = v_id and p.resolvida_em is null for update;
    if found then
      if v_aberta.tipo = p_tipo and v_aberta.texto is not distinct from v_texto then
        continue;
      end if;
      update public.pendencias_faturamento set resolvida_em = now(), resolvida_por = v_eu where id = v_aberta.id;
    end if;
    insert into public.pendencias_faturamento (job_id, tipo, texto) values (v_id, p_tipo, v_texto);
    v_novas := v_novas + 1;
  end loop;

  return jsonb_build_object('registradas', v_novas);
end $$;

comment on function public.registrar_pendencia(uuid[], public.pendencia_faturamento, text) is
  'T-86 R6 e D2 (provisório): registra a pendência que impede a emissão (pedido de compra, dados do cliente, aprovação '
  'da medição, outro) em cada job; a nova substitui a aberta; igual à aberta, nada muda. Recusa job desfeito, cancelado '
  'ou já com nota em vigor. Coordenação, comercial e financeiro.';

create function public.resolver_pendencia(p_job_ids uuid[]) returns jsonb
language plpgsql security definer set search_path = public, pg_temp set lock_timeout = '5s' as $$
declare
  v_eu        uuid := public.pessoa_atual_id();
  v_ids       uuid[];
  v_id        uuid;
  v_n         integer;
begin
  if v_eu is null or not public.tem_perfil('{coordenacao,comercial,financeiro}') then
    raise exception 'Você não tem permissão para resolver pendência de faturamento.' using errcode = '42501';
  end if;
  if coalesce(cardinality(p_job_ids), 0) = 0 then
    raise exception 'Escolha ao menos um job.';
  end if;
  if array_position(p_job_ids, null) is not null then
    raise exception 'Job não encontrado.';
  end if;

  select coalesce(array_agg(x.id order by x.id), '{}') into v_ids from (select distinct unnest(p_job_ids) as id) x;
  foreach v_id in array v_ids loop
    perform public.job_travar(v_id);
  end loop;

  perform set_config('app.contexto', 'faturamento: pendência resolvida', true);
  update public.pendencias_faturamento set resolvida_em = now(), resolvida_por = v_eu
  where job_id = any (v_ids) and resolvida_em is null;
  get diagnostics v_n = row_count;
  return jsonb_build_object('resolvidas', v_n);
end $$;

comment on function public.resolver_pendencia(uuid[]) is
  'T-86 R6: "Pendência resolvida": fecha a pendência aberta de cada job (não apaga: resolvida_em/_por). Sem pendência '
  'aberta, nada muda. Coordenação, comercial e financeiro.';

-- 4. estornar_nota -----------------------------------------------------------------------------------------------------
-- R7, T-83 D3: a nota deixa de valer (motivo obrigatório); o job volta a "A faturar" porque a leitura só olha a nota em
-- vigor. Recebimento que apontava para ela continua apontando (T-86 D3).

create function public.estornar_nota(p_nota_id uuid, p_motivo text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp set lock_timeout = '5s' as $$
declare
  v_eu     uuid := public.pessoa_atual_id();
  v_motivo text := btrim(coalesce(p_motivo, ''));
  v_nota   public.documentos_fiscais;
  v_id     uuid;
begin
  if v_eu is null or not public.tem_perfil('{coordenacao,financeiro}') then
    raise exception 'Só a coordenação e o financeiro estornam a nota.' using errcode = '42501';
  end if;
  if v_motivo = '' then
    raise exception 'Informe o motivo do estorno.';
  end if;
  if p_nota_id is null or not exists (select 1 from public.documentos_fiscais d where d.id = p_nota_id) then
    raise exception 'Nota não encontrada.';
  end if;

  -- Jobs da nota em ordem de id; depois a nota.
  for v_id in
    select v.job_id from public.documento_fiscal_jobs v where v.documento_fiscal_id = p_nota_id order by v.job_id
  loop
    perform public.job_travar(v_id);
  end loop;
  begin
    select * into v_nota from public.documentos_fiscais d where d.id = p_nota_id for update;
  exception when lock_not_available then
    raise exception 'A nota está sendo gravada por outra pessoa. Tente de novo.' using errcode = '55P03';
  end;
  if v_nota.estornado_em is not null then
    raise exception 'Esta nota já foi estornada.';
  end if;

  perform set_config('app.contexto', format('faturamento: nota %s estornada', v_nota.numero), true);
  update public.documentos_fiscais
  set estornado_em = now(), estornado_por = v_eu, motivo_estorno = v_motivo
  where id = v_nota.id
  returning * into v_nota;

  return jsonb_build_object('documento_fiscal_id', v_nota.id, 'estornado_em', v_nota.estornado_em);
end $$;

comment on function public.estornar_nota(uuid, text) is
  'T-86 R7 e T-83 D3: estorna a nota ou invoice (motivo obrigatório); ela deixa de valer e o job volta a "A faturar". '
  'Só coordenação e financeiro. Nada se apaga; recebimento ligado a ela continua apontando para ela.';

-- 5. anexar_pdf_nota ---------------------------------------------------------------------------------------------------
-- T-83 D4: o PDF pode vir depois da emissão, ou ser trocado; só a chave do objeto no bucket "notas" (R12).

create function public.anexar_pdf_nota(p_nota_id uuid, p_pdf_path text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp set lock_timeout = '5s' as $$
declare
  v_pdf  text := nullif(btrim(coalesce(p_pdf_path, '')), '');
  v_nota public.documentos_fiscais;
begin
  if public.pessoa_atual_id() is null or not public.tem_perfil('{coordenacao,comercial,financeiro}') then
    raise exception 'Você não tem permissão para anexar o PDF da nota.' using errcode = '42501';
  end if;
  if v_pdf is null then
    raise exception 'Informe o PDF da nota.';
  end if;
  begin
    select * into v_nota from public.documentos_fiscais d where d.id = p_nota_id for update;
  exception when lock_not_available then
    raise exception 'A nota está sendo gravada por outra pessoa. Tente de novo.' using errcode = '55P03';
  end;
  if v_nota.id is null then
    raise exception 'Nota não encontrada.';
  end if;
  if v_nota.estornado_em is not null then
    raise exception 'Esta nota foi estornada.';
  end if;

  perform set_config('app.contexto', format('faturamento: PDF da nota %s', v_nota.numero), true);
  update public.documentos_fiscais set pdf_path = v_pdf where id = v_nota.id returning * into v_nota;
  return jsonb_build_object('documento_fiscal_id', v_nota.id, 'pdf_path', v_nota.pdf_path);
end $$;

comment on function public.anexar_pdf_nota(uuid, text) is
  'T-86 e T-83 D4: anexa ou troca o PDF (chave no bucket "notas") de uma nota em vigor. Coordenação, comercial e '
  'financeiro. Recusa nota inexistente ou estornada.';

-- 6. Permissões ----------------------------------------------------------------------------------------------------------

revoke all on function public.registrar_emissao(uuid[], public.tipo_nota, text, date, date, text, text)
  from public, anon, authenticated, service_role;
grant execute on function public.registrar_emissao(uuid[], public.tipo_nota, text, date, date, text, text) to authenticated;
revoke all on function public.registrar_pendencia(uuid[], public.pendencia_faturamento, text)
  from public, anon, authenticated, service_role;
grant execute on function public.registrar_pendencia(uuid[], public.pendencia_faturamento, text) to authenticated;
revoke all on function public.resolver_pendencia(uuid[]) from public, anon, authenticated, service_role;
grant execute on function public.resolver_pendencia(uuid[]) to authenticated;
revoke all on function public.estornar_nota(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.estornar_nota(uuid, text) to authenticated;
revoke all on function public.anexar_pdf_nota(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.anexar_pdf_nota(uuid, text) to authenticated;
