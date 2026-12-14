-- T-162 (parte B5, revisão) — correções do "Cliente aprovou" (gestao/tarefas/T-162.md, "Revisão B5"). A migração
-- 20261215010000 já está na homologação e não muda; esta recria o que precisa e acrescenta a saída da pergunta 1.
-- Espelho no domínio: src/domain/job/mudanca.ts (CAMPOS_DE_PRECO_DO_PEDIDO, cabecalhoForaDoPreco,
-- MSG_VALOR_PAGO_SEM_NOTA, manterValorPermitido, PERFIS_QUE_MANTEM_O_VALOR).
--
--   1. (bloqueio) A mudança só troca, no cabeçalho do pedido, os campos que entram no preço (valor por arquivo,
--      urgência, desconto, mínimo e total digitado). Condição de pagamento, documento fiscal, forma de pagamento, BV,
--      solicitante, canal, prévia, prazos e o resto ficam como aprovados (a cobrança do job lê da cópia congelada).
--      Interna nova mudanca_cabecalho_fora_do_preco; recusa em guardar_mudanca_do_job e, de novo, no "Cliente aprovou".
--   2. A frase do job pago sem nota deixa de mandar desfazer a baixa (desfazer não destrava: a baixa tem sempre um
--      recebimento em vigor). Recriada só mudanca_recusa_do_valor, o ponto único de guardar, tirar e aprovar.
--   3. Serviço ou idioma novo aprovado tira o "Disponível para liberar" (pronto_em/_por) do job, também quando o
--      serviço novo não tem etapa (apostilamento, interpretação), como job_perde_o_disponivel. E a mesma etapa (serviço,
--      idioma e sigla) repetida no envio é recusada.
--   4. Decisão provisória do gerente (14/12/2026) para a pergunta 1: a coordenação fecha a mudança só de retirada
--      mantendo o valor de antes, com motivo, quando pagamento, nota ou baixa sem nota impedem o valor novo. Nada
--      financeiro muda (parcelas, notas, recebimentos); aviso ao financeiro. Coluna nova job_mudancas.valor_mantido_motivo
--      (a tabela já tem RLS, políticas e grants: nada muda neles). Função nova manter_valor_da_mudanca (botão na C2).
--
-- Trava sempre na ordem orçamento → job → mudança → partes (C2 da T-63).

-- 1. Motivo de manter o valor --------------------------------------------------------------------------------------------
alter table public.job_mudancas
  add column valor_mantido_motivo text,
  add constraint job_mudancas_valor_mantido check (
    valor_mantido_motivo is null
    or (situacao <> 'descartada' and valor_para = valor_de
        and btrim(valor_mantido_motivo) <> '' and char_length(valor_mantido_motivo) <= 500)
  );

comment on column public.job_mudancas.valor_mantido_motivo is
  'T-162 B5 (pergunta 1, provisório): preenchido quando a coordenação fechou a mudança mantendo o valor de antes '
  '(pagamento, nota ou baixa sem nota impediam o valor novo). A diferença é tratada por fora.';

-- 2. Cabeçalho fora do preço (interna) -----------------------------------------------------------------------------------
-- Verdadeiro quando algum campo do cabeçalho do retrato (orcamento_retrato -> 'cabecalho') muda fora dos de preço.
-- Ausente e nulo contam igual. A lista é a de CAMPOS_DE_PRECO_DO_PEDIDO.
create function public.mudanca_cabecalho_fora_do_preco(p_antes jsonb, p_depois jsonb) returns boolean
language sql immutable set search_path = public, pg_temp as $$
  select exists (
    select 1
    from (select jsonb_object_keys(coalesce(p_antes, '{}'::jsonb)) as k
          union
          select jsonb_object_keys(coalesce(p_depois, '{}'::jsonb))) c
    where c.k not in ('valor_por_arquivo', 'urgente', 'urgencia_pct', 'desconto_tipo', 'desconto_pct', 'desconto_valor',
                      'valor_minimo', 'dispensa_minimo', 'total_manual', 'atualizado_em')
      and coalesce(p_antes -> c.k, 'null'::jsonb) is distinct from coalesce(p_depois -> c.k, 'null'::jsonb))
$$;

comment on function public.mudanca_cabecalho_fora_do_preco(jsonb, jsonb) is
  'T-162 B5 (interna; revisão B5, item 1): a mudança no pedido troca algum campo do cabeçalho que não entra no preço? '
  'Espelho de cabecalhoForaDoPreco (src/domain/job/mudanca.ts).';

revoke all on function public.mudanca_cabecalho_fora_do_preco(jsonb, jsonb) from public, anon, authenticated, service_role;

-- 3. Recusa do valor (mesma assinatura): a frase do pago sem nota sem a instrução de desfazer a baixa ----------------------
create or replace function public.mudanca_recusa_do_valor(p_job_id uuid, p_valor_de numeric, p_valor_para numeric)
returns text
language sql stable security definer set search_path = public, pg_temp as $$
  select case
    when p_valor_para = p_valor_de then null
    when exists (select 1 from public.baixas_sem_nota b where b.job_id = p_job_id and b.estornado_em is null)
      then 'Este job foi pago sem nota. Por enquanto, a mudança de valor desse job não é feita pelo sistema: fale com o financeiro.'
    when exists (select 1 from public.documento_fiscal_jobs v join public.documentos_fiscais d on d.id = v.documento_fiscal_id
                 where v.job_id = p_job_id and d.estornado_em is null)
      or exists (select 1 from public.recebimentos rc where rc.job_id = p_job_id and rc.estornado_em is null)
      then 'Este job já tem nota emitida ou pagamento registrado. Por enquanto, a mudança de valor desse job não é feita pelo sistema: fale com o financeiro.'
  end
$$;

revoke all on function public.mudanca_recusa_do_valor(uuid, numeric, numeric) from public, anon, authenticated, service_role;

-- 4. guardar_mudanca_do_job (mesma assinatura) ------------------------------------------------------------------------------
-- Igual à de 20261215010000, mais a recusa do cabeçalho fora do preço (item 1).

create or replace function public.guardar_mudanca_do_job(
  p_job_id uuid,
  p_proposta jsonb,
  p_valor_para numeric,
  p_orcamento_versao timestamptz,
  p_mudanca_versao timestamptz default null
) returns jsonb
language plpgsql security definer set search_path = public, pg_temp set lock_timeout = '5s' as $$
declare
  v_eu         uuid := public.pessoa_atual_id();
  v_orc_id     uuid;
  v_orc        public.orcamentos;
  v_job        public.jobs;
  v_mud        public.job_mudancas;
  v_cab        public.orcamentos;
  v_valor_de   numeric;
  v_antes      jsonb;
  v_depois     jsonb;
  v_falta      boolean := false;
  v_ids        uuid[];
  v_do_job     uuid[];
  v_recusa     text;
begin
  -- Perfil antes de qualquer leitura (M4, M19).
  if v_eu is null or not public.tem_perfil('{coordenacao,comercial}') then
    raise exception 'Só a coordenação e o comercial mudam o pedido do job.' using errcode = '42501';
  end if;

  -- Trava: orçamento → job → mudança aguardando (C2 da T-63). O orçamento do job não muda (jobs_protege).
  select orcamento_id into v_orc_id from public.jobs where id = p_job_id;
  if v_orc_id is null then
    raise exception 'Job não encontrado.';
  end if;
  begin
    select * into v_orc from public.orcamentos where id = v_orc_id for update;
  exception when lock_not_available then
    raise exception 'O pedido está sendo gravado por outra pessoa. Tente de novo.' using errcode = '55P03';
  end;
  v_job := public.job_travar(p_job_id);
  select * into v_mud from public.job_mudancas m
  where m.job_id = v_job.id and m.situacao = 'aguardando' for update;

  -- Só job ativo (as frases de cancelar_job). Stand by não impede.
  if v_job.aprovacao_desfeita_em is not null then
    raise exception 'Este job não está mais ativo.';
  end if;
  if v_job.cancelado_em is not null then
    raise exception 'Este job foi cancelado.';
  end if;
  if v_job.liberado_em is not null then
    raise exception 'Este job já foi liberado ao cliente.';
  end if;

  -- Versões: a da mudança (clique repetido ou outra pessoa guardou antes) e a do pedido.
  if v_mud.id is null and p_mudanca_versao is not null then
    raise exception 'A mudança guardada já foi aprovada ou descartada. Feche e abra de novo.' using errcode = 'PT409';
  end if;
  if v_mud.id is not null and p_mudanca_versao is distinct from v_mud.atualizado_em then
    raise exception 'Há outra mudança guardada para este job. Feche e abra de novo.' using errcode = 'PT409';
  end if;
  if p_orcamento_versao is null then
    raise exception 'Dados inválidos (versão do pedido).';
  end if;
  if p_orcamento_versao is distinct from v_orc.atualizado_em then
    raise exception 'O pedido mudou depois que você abriu: feche e abra de novo.' using errcode = 'PT409';
  end if;

  -- Valor (M17, M18): só reais, >= 0, até 2 casas; sem cobrança, só zero.
  if coalesce(v_job.orcamento_aprovado ->> 'moeda', 'BRL') <> 'BRL' or v_orc.moeda <> 'BRL' then
    raise exception 'Por enquanto, só jobs em reais mudam o pedido pelo sistema.';
  end if;
  if p_valor_para is null or p_valor_para < 0 or p_valor_para <> round(p_valor_para, 2)
     or p_valor_para >= 1000000000000 then
    raise exception 'Dados inválidos (valor novo).';
  end if;
  if v_job.job_original_id is not null and p_valor_para <> 0 then
    raise exception 'Trabalho sem cobrança: o valor do job fica sempre R$ 0,00.';
  end if;
  begin
    v_valor_de := (v_job.orcamento_aprovado ->> 'valor')::numeric;
  exception when others then
    v_valor_de := null;
  end;
  if v_valor_de is null or v_valor_de < 0 then
    raise exception 'Dados inválidos (valor do job).';
  end if;
  -- Já ao guardar (provisório, pergunta 1; T-168, decisão de 14/12): com o valor mudando, pago sem nota, nota ou
  -- recebimento em vigor recusam (mudanca_recusa_do_valor).
  v_recusa := public.mudanca_recusa_do_valor(v_job.id, v_valor_de, p_valor_para);
  if v_recusa is not null then
    raise exception '%', v_recusa;
  end if;

  -- Proposta: objeto com o id do orçamento do job e em reais.
  if p_proposta is null or jsonb_typeof(p_proposta) <> 'object' then
    raise exception 'Dados inválidos (proposta).';
  end if;
  begin
    v_cab := jsonb_populate_record(null::public.orcamentos, p_proposta);
  exception when others then
    raise exception 'Dados inválidos (proposta).';
  end;
  if v_cab.id is distinct from v_orc.id then
    raise exception 'Dados inválidos (a proposta não é do pedido deste job).';
  end if;
  if coalesce(v_cab.moeda, 'BRL') <> 'BRL' then
    raise exception 'Por enquanto, só jobs em reais mudam o pedido pelo sistema.';
  end if;

  -- A proposta não tira serviço, idioma nem arquivo (tirar é por "Tirar do job", parte B4).
  begin
    v_ids := array(
      select (x #>> '{}')::uuid from jsonb_path_query(p_proposta, '$.opcoes[*].itens[*].id') x
      union all
      select (x #>> '{}')::uuid from jsonb_path_query(p_proposta, '$.opcoes[*].itens[*].destinos[*].id') x
      union all
      select (x #>> '{}')::uuid from jsonb_path_query(p_proposta, '$.opcoes[*].itens[*].arquivos[*].id') x);
  exception when others then
    raise exception 'Dados inválidos (proposta).';
  end;
  if array_position(v_ids, null) is not null then
    raise exception 'Dados inválidos (proposta).';
  end if;
  if exists (
       select 1 from public.orcamento_itens i join public.orcamento_opcoes o on o.id = i.opcao_id
       where o.orcamento_id = v_orc.id and i.id <> all (v_ids))
     or exists (
       select 1 from public.orcamento_item_destinos d join public.orcamento_itens i on i.id = d.item_id
       join public.orcamento_opcoes o on o.id = i.opcao_id
       where o.orcamento_id = v_orc.id and d.id <> all (v_ids))
     or exists (
       select 1 from public.orcamento_item_arquivos a join public.orcamento_itens i on i.id = a.item_id
       join public.orcamento_opcoes o on o.id = i.opcao_id
       where o.orcamento_id = v_orc.id and a.id <> all (v_ids)) then
    raise exception 'Para tirar um arquivo, use ''Tirar do job''.';
  end if;

  -- Pedido com opções (provisório, pergunta 7 do PR A): serviço a mais viraria outra opção, fora do job. Opção nova
  -- também (pedido com opções e um serviço só passaria a ter duas opções).
  begin
    v_ids := array(select (x #>> '{}')::uuid from jsonb_path_query(p_proposta, '$.opcoes[*].id') x);
  exception when others then
    raise exception 'Dados inválidos (proposta).';
  end;
  if exists (select 1 from unnest(v_ids) u(id)
             where u.id is null or not exists (select 1 from public.orcamento_opcoes o
                                               where o.id = u.id and o.orcamento_id = v_orc.id))
     or (v_orc.com_opcoes
         and (select count(*) from public.orcamento_itens i join public.orcamento_opcoes o on o.id = i.opcao_id
              where o.orcamento_id = v_orc.id) > 1
         and exists (
           select 1 from jsonb_path_query(p_proposta, '$.opcoes[*].itens[*].id') x
           where not exists (select 1 from public.orcamento_itens i where i.id = (x #>> '{}')::uuid))) then
    raise exception 'Pedido aprovado com opções: por enquanto, serviço a mais não entra pelo sistema.';
  end if;

  -- Ensaio: grava a proposta como o "Cliente aprovou" gravaria (orcamento_gravar, modo 'mudanca': recusa remoção, linha
  -- que muda de lugar e dado inválido), lê o resultado e desfaz tudo na hora (o pedido e o job não mudam; M7).
  v_antes := public.orcamento_retrato(v_orc.id);
  begin
    perform public.orcamento_gravar(p_proposta, v_orc.atualizado_em, 'mudanca');
    v_depois := public.orcamento_retrato(v_orc.id);
    v_falta := public.mudanca_falta_cotacao(v_orc.id, v_antes);
    raise exception 'ensaio desfeito' using errcode = 'PT162';
  exception when sqlstate 'PT162' then
    null;
  end;
  if v_depois is not distinct from v_antes then
    raise exception 'Nada mudou no pedido.';
  end if;
  -- Só arquivo, idioma, serviço e preço (revisão B3, item 1): o cabeçalho que decide cliente, responsáveis, moeda e
  -- opções fica igual, e as linhas que não são dos serviços do job (outras opções) não mudam, não entram e não saem.
  select coalesce(array_agg(i.id), '{}') into v_do_job
  from public.orcamento_itens i join public.orcamento_opcoes o on o.id = i.opcao_id
  where o.orcamento_id = v_orc.id
    and i.id::text in (
      select jsonb_array_elements_text(
        case when jsonb_typeof(v_job.orcamento_aprovado -> 'itens_aprovados') = 'array'
             then v_job.orcamento_aprovado -> 'itens_aprovados' else '[]'::jsonb end));
  if exists (
       select 1
       from unnest(array['cliente_id', 'consultor_id', 'coordenador_id', 'moeda', 'com_opcoes', 'opcoes_mesmos_arquivos',
                         'mesmo_servico_e_par']) as k(chave)
       where (v_depois -> 'cabecalho' -> k.chave) is distinct from (v_antes -> 'cabecalho' -> k.chave))
     or exists (
       select 1 from jsonb_each(v_antes -> 'opcoes') x
       where x.key is distinct from v_job.opcao_id::text
         and (v_depois -> 'opcoes' -> x.key) is distinct from x.value)
     or exists (
       select 1 from jsonb_each(v_antes -> 'itens') x
       where not (x.key::uuid = any (v_do_job))
         and (v_depois -> 'itens' -> x.key) is distinct from x.value)
     or exists (
       select 1
       from (values ('destinos'), ('arquivos'), ('extras'), ('eventos'), ('previstas'), ('interpretes')) as tab(nome)
       cross join lateral (
         select l.key, l.value from jsonb_each(v_antes -> tab.nome) l
         union all
         select l.key, l.value from jsonb_each(v_depois -> tab.nome) l
       ) l
       where coalesce(
               l.value ->> 'item_id',
               coalesce(v_antes -> 'destinos', '{}'::jsonb) -> (l.value ->> 'destino_id') ->> 'item_id',
               coalesce(v_depois -> 'destinos', '{}'::jsonb) -> (l.value ->> 'destino_id') ->> 'item_id'
             ) in (select x.key from jsonb_each(v_antes -> 'itens') x where not (x.key::uuid = any (v_do_job)))
         and (v_depois -> tab.nome -> l.key) is distinct from (v_antes -> tab.nome -> l.key))
     -- Revisão B5, item 1: no cabeçalho, só os campos que entram no preço.
     or public.mudanca_cabecalho_fora_do_preco(v_antes -> 'cabecalho', v_depois -> 'cabecalho') then
    raise exception 'Na mudança do pedido só entram arquivo, idioma, serviço e preço.';
  end if;
  if v_falta then
    raise exception 'Informe a cotação do fornecedor para o que entra a mais no pedido.';
  end if;

  perform set_config('app.contexto', format('mudança no pedido guardada: job %s', v_job.numero), true);
  if v_mud.id is null then
    insert into public.job_mudancas (job_id, proposta, orcamento_versao, valor_de, valor_para, moeda)
    values (v_job.id, p_proposta, v_orc.atualizado_em, v_valor_de, p_valor_para, 'BRL')
    returning * into v_mud;
  else
    update public.job_mudancas
    set proposta = p_proposta, orcamento_versao = v_orc.atualizado_em, valor_para = p_valor_para
    where id = v_mud.id
    returning * into v_mud;
  end if;

  return jsonb_build_object('mudanca_id', v_mud.id, 'atualizado_em', v_mud.atualizado_em);
end $$;

comment on function public.guardar_mudanca_do_job(uuid, jsonb, numeric, timestamptz, timestamptz) is
  'T-162 B3, B4 e B5 (revisão: 20261215020000): guarda (ou troca) a proposta de arquivo, idioma ou serviço a mais aguardando o "Cliente aprovou" (M7). '
  'Não toca o pedido nem o job: a proposta é conferida num ensaio de orcamento_gravar (modo mudanca) desfeito na hora. '
  'Recusa: perfil (só coordenação e comercial, 42501), job desfeito, cancelado ou liberado, versão velha do pedido ou da '
  'mudança (PT409), proposta que tira linha, serviço a mais em pedido com opções, nada mudou, mudança de cliente, '
  'responsáveis, moeda, opções, de campo do cabeçalho que não entra no preço ou de linha fora dos serviços do job, cotação sem valor no que entra a mais, valor '
  'inválido, sem cobrança com valor, valor diferente com baixa sem nota, nota ou recebimento em vigor (M13). Trava orçamento → job → '
  'mudança.';

revoke all on function public.guardar_mudanca_do_job(uuid, jsonb, numeric, timestamptz, timestamptz)
  from public, anon, authenticated, service_role;
grant execute on function public.guardar_mudanca_do_job(uuid, jsonb, numeric, timestamptz, timestamptz) to authenticated;

-- 5. aprovar_mudanca_do_job (mesma assinatura) ------------------------------------------------------------------------------
-- Igual à de 20261215010000, mais: a recusa do cabeçalho fora do preço (item 1), a etapa repetida recusada e o
-- "Disponível para liberar" desfeito quando entra serviço ou idioma novo (item 3).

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

comment on function public.aprovar_mudanca_do_job(uuid, jsonb, numeric, timestamptz) is
  'T-162 B5 (revisão: 20261215020000): "Cliente aprovou". A proposta guardada entra no pedido (orcamento_gravar, modo mudanca), as etapas novas '
  'nascem (origem manual, uma parte cada, executor só da cotação; serviço novo no fim, idioma novo logo depois do serviço), '
  'a última parcela combinada absorve a diferença, a cópia congelada do job passa a ter o valor novo (job_aplicar_mudanca) '
  'serviço ou idioma novo tira o "Disponível para liberar" e o financeiro, a coordenação e o comercial são avisados. Coordenação e comercial (42501). Recusa: mudança aprovada '
  'ou descartada, versão velha (PT409), job desfeito, cancelado ou liberado, valor inválido ou diferente do guardado, '
  'pago sem nota, nota ou recebimento em vigor com o valor mudando (M13), pedido mudado depois de guardar (PT409), '
  'arquivo novo em serviço já começado (M10), cabeçalho fora do preço, cotação sem valor, etapas que não conferem ou faltando, parcelas que '
  'passam do valor novo.';

revoke all on function public.aprovar_mudanca_do_job(uuid, jsonb, numeric, timestamptz)
  from public, anon, authenticated, service_role;
grant execute on function public.aprovar_mudanca_do_job(uuid, jsonb, numeric, timestamptz) to authenticated;

-- 6. Manter o valor (decisão provisória do gerente, 14/12/2026; pergunta 1) -----------------------------------------------
-- Retirada aguardando o cliente e, depois, pagamento, nota ou baixa sem nota: o "Cliente aprovou" é recusado (M13) e o
-- job não libera com a mudança aguardando (M16). A coordenação fecha a mudança mantendo o valor de antes: a mudança
-- fica aprovada com valor_para = valor da cópia, sem etapas, e a cópia passa a ser o pedido atual (job_aplicar_mudanca).
-- Nada financeiro muda. Devolve {mudanca_id, job_id, valor, avisos_criados, job_atualizado_em}.

create function public.manter_valor_da_mudanca(
  p_mudanca_id uuid,
  p_motivo text,
  p_mudanca_versao timestamptz
) returns jsonb
language plpgsql security definer set search_path = public, pg_temp set lock_timeout = '5s' as $$
declare
  v_eu       uuid := public.pessoa_atual_id();
  v_motivo   text := nullif(btrim(coalesce(p_motivo, '')), '');
  v_job_id   uuid;
  v_orc_id   uuid;
  v_job      public.jobs;
  v_mud      public.job_mudancas;
  v_valor    numeric;
  v_avisos   integer := 0;
begin
  -- Perfil antes de qualquer leitura (PERFIS_QUE_MANTEM_O_VALOR: só a coordenação).
  if v_eu is null or not public.tem_perfil('{coordenacao}') then
    raise exception 'Só a coordenação mantém o valor do job.' using errcode = '42501';
  end if;
  if v_motivo is null then
    raise exception 'Informe o motivo para manter o valor.';
  end if;
  if char_length(v_motivo) > 500 then
    raise exception 'O motivo pode ter até 500 caracteres.';
  end if;

  select m.job_id, j.orcamento_id into v_job_id, v_orc_id
  from public.job_mudancas m join public.jobs j on j.id = m.job_id
  where m.id = p_mudanca_id;
  if v_job_id is null then
    raise exception 'Mudança não encontrada.';
  end if;
  begin
    perform 1 from public.orcamentos where id = v_orc_id for update;
  exception when lock_not_available then
    raise exception 'O pedido está sendo gravado por outra pessoa. Tente de novo.' using errcode = '55P03';
  end;
  v_job := public.job_travar(v_job_id);
  begin
    select * into v_mud from public.job_mudancas where id = p_mudanca_id for update;
  exception when lock_not_available then
    raise exception 'O job está sendo gravado por outra pessoa. Tente de novo.' using errcode = '55P03';
  end;

  if v_mud.situacao = 'aprovada' then
    raise exception 'Esta mudança já foi aprovada.';
  end if;
  if v_mud.situacao = 'descartada' then
    raise exception 'Esta mudança foi descartada.';
  end if;
  if p_mudanca_versao is distinct from v_mud.atualizado_em then
    raise exception 'A mudança foi alterada por outra pessoa. Feche e abra de novo.' using errcode = 'PT409';
  end if;
  if v_job.aprovacao_desfeita_em is not null then
    raise exception 'Este job não está mais ativo.';
  end if;
  if v_job.cancelado_em is not null then
    raise exception 'Este job foi cancelado.';
  end if;
  if v_job.liberado_em is not null then
    raise exception 'Este job já foi liberado ao cliente.';
  end if;

  -- manterValorPermitido: sem arquivo a mais aguardando e só quando o valor novo é mesmo recusado.
  if v_mud.proposta is not null then
    raise exception 'Esta mudança tem arquivo a mais aguardando o cliente: descarte o arquivo a mais antes de manter o valor.';
  end if;
  begin
    v_valor := (v_job.orcamento_aprovado ->> 'valor')::numeric;
  exception when others then
    v_valor := null;
  end;
  if v_valor is null or v_valor < 0 then
    raise exception 'Dados inválidos (valor do job).';
  end if;
  if public.mudanca_recusa_do_valor(v_job.id, v_valor, v_mud.valor_para) is null then
    raise exception 'Nada impede o valor novo: marque ''Cliente aprovou''.';
  end if;

  perform set_config('app.contexto', format('valor mantido pela coordenação: job %s', v_job.numero), true);
  update public.job_mudancas set valor_para = v_valor, valor_mantido_motivo = v_motivo where id = v_mud.id;
  perform public.job_aplicar_mudanca(v_mud.id, '{}', 0);

  v_avisos := public.avisar(
    'job_valor_mudou', p_job_id := v_job.id, p_perfis := '{financeiro}', p_sem_pessoa := v_eu,
    p_texto := 'A coordenação fechou a mudança no pedido mantendo o valor do job (havia pagamento ou nota).'
               || ' Motivo: ' || v_motivo
  );

  return jsonb_build_object(
    'mudanca_id', v_mud.id,
    'job_id', v_job.id,
    'valor', round(v_valor, 2),
    'avisos_criados', v_avisos,
    'job_atualizado_em', (select j.atualizado_em from public.jobs j where j.id = v_job.id)
  );
end $$;

comment on function public.manter_valor_da_mudanca(uuid, text, timestamptz) is
  'T-162 B5 (pergunta 1, provisório): a coordenação fecha a mudança só de retirada mantendo o valor de antes, com '
  'motivo, quando pagamento, nota ou baixa sem nota impedem o valor novo (M13). Nada financeiro muda; aviso ao '
  'financeiro. Recusa: perfil (42501), sem motivo, mudança aprovada ou descartada, versão velha (PT409), job desfeito, '
  'cancelado ou liberado, arquivo a mais aguardando, nada impedindo o valor novo.';

revoke all on function public.manter_valor_da_mudanca(uuid, text, timestamptz) from public, anon, authenticated, service_role;
grant execute on function public.manter_valor_da_mudanca(uuid, text, timestamptz) to authenticated;
