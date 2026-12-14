-- T-162 (parte B4) — Tirar do job: arquivo, idioma ou serviço que sai do pedido aprovado. Regras: AGENTS.md (regras 3,
-- 5 e 7), docs/14 (§1.10 H, §3.2, §6 "Mudança no pedido"), gestao/tarefas/T-162.md (M5, M8, M9, M12, M13, M16 a M19;
-- Plano, PR B4; revisões do PR A, da B1, da B2 e da B3). Espelho no domínio: src/domain/job/mudanca.ts
-- (classificarRetirada, podeRetirar, retiradaDoPedido, situacaoDepoisDeDescartar).
--
-- O que esta migração faz (nenhuma tabela, coluna, política ou grant de tabela novos):
--   1. jobs_protege (mesma assinatura): a cópia nova do job também precisa ter o valor que a mudança aprovou, a mesma
--      moeda e, no trabalho sem cobrança, R$ 0,00 (revisão B1, detalhe 2).
--   2. job_aplicar_mudanca (interna): aprova a mudança aguardando e troca a cópia congelada do job (M15), preservando as
--      chaves da aprovação original. Usada aqui (retirada ou descarte com o valor igual, M8) e pelo "Cliente aprovou"
--      (parte B5).
--   3. Leituras que passam a ignorar o arquivo que saiu do pedido (arquivo_id nulo em parte_arquivos; pendência da B1):
--      iniciar_parte, salvar_alocacao e job_cortado_para_executor, recriadas com a mesma assinatura e as mesmas
--      permissões; a única mudança em cada uma é ignorar a linha nula. As demais leituras já ignoravam (etapa_dividida,
--      rotulo_da_parte, arquivos_para_contar, divisao_esperada, partes_externas_dos_jobs e o domínio).
--   4. retirar_do_job: tira do pedido aprovado o arquivo, o idioma ou o serviço (com a versão dupla, os "+ idioma" e os
--      seguintes "mesmo arquivo"), na hora; as etapas que só existiam por ele ficam com removida_em (nunca se apagam);
--      a linha do pedido sai (exceção H da regra 7; a auditoria guarda a linha inteira); o valor só muda no "Cliente
--      aprovou" (M8): a mudança aguardando nasce ou é atualizada, e já nasce aprovada quando o valor fica igual.
--   5. descartar_mudanca_do_job (mesma assinatura): com retirada e o valor do pedido atual igual ao do job, a mudança
--      fica aprovada, como a retirada que já nasce com o valor igual (revisão B3, item 4).
--   6. guardar_mudanca_do_job (mesma assinatura): a proposta não troca cliente, consultor, coordenador, moeda, opções
--      nem nada fora do serviço do job; e a mudança que muda o valor de job com nota ou recebimento em vigor é recusada
--      já ao guardar (revisão B3, itens 1 e 2).
--
-- Trava sempre na ordem orçamento → job → mudança → partes (C2 da T-63). Nada financeiro é criado, estornado ou
-- alterado: custos, pagamentos, notas e recebimentos ficam como estão.

-- 1. jobs_protege ----------------------------------------------------------------------------------------------------------
-- Igual à de 20261214110000, mais: a cópia nova tem o valor que a mudança aprovou (valor_para), a mesma moeda da cópia
-- velha e, no trabalho sem cobrança (T-120, M17), valor zero.

create or replace function public.jobs_protege() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_mud   public.job_mudancas;
  v_valor numeric;
begin
  if new.orcamento_id is distinct from old.orcamento_id
     or new.aprovado_em is distinct from old.aprovado_em
     or new.aprovado_por is distinct from old.aprovado_por then
    raise exception 'O orçamento e a aprovação de um job não podem ser alterados.';
  end if;
  if new.opcao_id is distinct from old.opcao_id
     and not (new.opcao_id is null and new.aprovacao_desfeita_em is not null) then
    raise exception 'A opção aprovada de um job não pode ser alterada.';
  end if;
  if new.origem is distinct from old.origem or new.criado_em is distinct from old.criado_em
     or new.criado_por is distinct from old.criado_por then
    raise exception 'A origem e a criação do job não podem ser alteradas.';
  end if;
  if old.orcamento_aprovado is not null and new.orcamento_aprovado is distinct from old.orcamento_aprovado then
    select m.* into v_mud from public.job_mudancas m
    where m.job_id = new.id and m.situacao = 'aprovada' and m.aprovada_em = now()
      and m.copia_anterior = old.orcamento_aprovado
      and (new.orcamento_aprovado ->> 'mudanca_id') = m.id::text
    limit 1;
    if v_mud.id is null then
      raise exception 'A cópia do orçamento aprovado só muda pelo "Cliente aprovou" de uma mudança no pedido.';
    end if;
    if (new.orcamento_aprovado -> 'aprovado_em') is distinct from (old.orcamento_aprovado -> 'aprovado_em')
       or (new.orcamento_aprovado -> 'opcao_id') is distinct from (old.orcamento_aprovado -> 'opcao_id')
       or (new.orcamento_aprovado -> 'opcao_numero') is distinct from (old.orcamento_aprovado -> 'opcao_numero')
       or (new.orcamento_aprovado -> 'valor_minimo_antes') is distinct from (old.orcamento_aprovado -> 'valor_minimo_antes') then
      raise exception 'A mudança no pedido não pode alterar a data, a opção e o mínimo de antes da aprovação original.';
    end if;
    begin
      v_valor := (new.orcamento_aprovado ->> 'valor')::numeric;
    exception when others then
      v_valor := null;
    end;
    if v_valor is distinct from v_mud.valor_para
       or (new.orcamento_aprovado -> 'moeda') is distinct from (old.orcamento_aprovado -> 'moeda')
       or (new.job_original_id is not null and v_mud.valor_para <> 0) then
      raise exception 'A cópia nova do job precisa ter o valor aprovado pelo cliente, na mesma moeda.';
    end if;
  end if;
  if old.id_legado is not null and new.id_legado is distinct from old.id_legado then
    raise exception 'A identificação de importação do job não pode ser alterada.';
  end if;
  if old.aprovacao_desfeita_em is not null
     and (new.aprovacao_desfeita_em is distinct from old.aprovacao_desfeita_em
          or new.aprovacao_desfeita_por is distinct from old.aprovacao_desfeita_por) then
    raise exception 'A aprovação desfeita não volta: aprove o orçamento de novo (outro job).';
  end if;
  if new.numero is distinct from old.numero
     and not (new.numero is null and new.aprovacao_desfeita_em is not null) then
    raise exception 'O número do job não pode ser alterado (só é liberado ao desfazer a aprovação).';
  end if;
  return new;
end $$;

revoke all on function public.jobs_protege() from public, anon, authenticated, service_role;

-- 2. job_aplicar_mudanca (interna) -----------------------------------------------------------------------------------------
-- Aprova a mudança aguardando (por quem chama, agora) e troca a cópia congelada do job pela cópia do pedido como está
-- gravado (orcamento_copia), com o valor da mudança, os serviços do job que continuam no pedido (mais p_itens_novos, para
-- o "Cliente aprovou" da B5) e as chaves da aprovação original copiadas da cópia velha (opcao_id, opcao_numero, moeda,
-- aprovado_em, valor_minimo_antes; o desfazer usa o mínimo). A cópia velha vai inteira para copia_anterior. Quem chama
-- já travou o orçamento, o job e a mudança e conferiu perfil, situação e valor.

create function public.job_aplicar_mudanca(
  p_mudanca_id uuid,
  p_itens_novos uuid[] default '{}',
  p_etapas_criadas integer default 0
) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_mud   public.job_mudancas;
  v_job   public.jobs;
  v_velha jsonb;
  v_nova  jsonb;
  v_itens jsonb;
begin
  select * into v_mud from public.job_mudancas where id = p_mudanca_id;
  if v_mud.id is null or v_mud.situacao <> 'aguardando' then
    raise exception 'Mudança no pedido não encontrada ou já resolvida.';
  end if;
  select * into v_job from public.jobs where id = v_mud.job_id;
  v_velha := v_job.orcamento_aprovado;
  if v_velha is null or jsonb_typeof(v_velha) <> 'object' then
    raise exception 'Dados inválidos (cópia do job).';
  end if;

  select coalesce(jsonb_agg(to_jsonb(i.id) order by i.ordem, i.id), '[]'::jsonb) into v_itens
  from public.orcamento_itens i join public.orcamento_opcoes o on o.id = i.opcao_id
  where o.orcamento_id = v_job.orcamento_id
    and (i.id = any (coalesce(p_itens_novos, '{}'))
         or i.id::text in (
           select jsonb_array_elements_text(
             case when jsonb_typeof(v_velha -> 'itens_aprovados') = 'array'
                  then v_velha -> 'itens_aprovados' else '[]'::jsonb end)));

  v_nova := public.orcamento_copia(v_job.orcamento_id)
    || jsonb_build_object('itens_aprovados', v_itens, 'valor', round(v_mud.valor_para, 2)::text,
                          'mudanca_id', v_mud.id, 'mudanca_em', now())
    || coalesce((
         select jsonb_object_agg(k.chave, v_velha -> k.chave)
         from unnest(array['opcao_id', 'opcao_numero', 'moeda', 'aprovado_em', 'valor_minimo_antes']) as k(chave)
         where v_velha ? k.chave), '{}'::jsonb);

  update public.job_mudancas
  set situacao = 'aprovada', aprovada_em = now(), aprovada_por = public.pessoa_atual_id(),
      copia_anterior = v_velha, etapas_criadas = coalesce(p_etapas_criadas, 0)
  where id = v_mud.id
  returning * into v_mud;
  update public.jobs set orcamento_aprovado = v_nova where id = v_job.id
  returning * into v_job;

  return jsonb_build_object('mudanca_id', v_mud.id, 'valor', v_mud.valor_para, 'job_atualizado_em', v_job.atualizado_em);
end $$;

comment on function public.job_aplicar_mudanca(uuid, uuid[], integer) is
  'T-162 B4 (interna): aprova a mudança aguardando e troca a cópia congelada do job pela cópia do pedido atual, com o '
  'valor da mudança e as chaves da aprovação original preservadas (M15). Quem chama trava e confere antes.';

revoke all on function public.job_aplicar_mudanca(uuid, uuid[], integer) from public, anon, authenticated, service_role;

-- 3. Leituras que ignoram o arquivo que saiu do pedido ----------------------------------------------------------------------
-- Pendência da B1 (docs/14 §6): numa etapa viva, a parte dividida por arquivo pode ficar com uma linha de parte_arquivos
-- sem arquivo (o arquivo saiu do pedido; a linha nunca se apaga). Ela não conta como arquivo da parte.

-- 3a. iniciar_parte: igual à de 20261207110000, menos a linha sem arquivo, que não conta como "outro arquivo" da parte
-- (ação repetida) nem como divisão já feita (etapa ainda inteira).

create or replace function public.iniciar_parte(
  p_parte_id uuid,
  p_atualizado_em timestamptz default null,
  p_arquivo_id uuid default null,
  p_divisao jsonb default null
) returns public.job_etapa_partes
language plpgsql security definer set search_path = public, pg_temp set lock_timeout = '5s' as $$
declare
  v_eu       uuid := public.pessoa_atual_id();
  v_coord    boolean := public.eh_coordenacao();
  v_parte    public.job_etapa_partes;
  v_etapa    public.job_etapas;
  v_job      public.jobs;
  v_qtd      integer;
  v_id       uuid;
  v_alvo     uuid;
  v_esperada uuid[];
  r          record;
begin
  if v_eu is null or not public.tem_perfil('{coordenacao,executor}') then
    raise exception 'Você não tem permissão para iniciar esta parte.' using errcode = '42501';
  end if;
  if p_arquivo_id is null and p_divisao is not null then
    raise exception 'Dados inválidos (divisão).';
  end if;

  v_parte := public.parte_para_trabalho(p_parte_id);
  select * into v_etapa from public.job_etapas where id = v_parte.etapa_id;
  select * into v_job from public.jobs where id = v_etapa.job_id;

  if v_parte.concluida_em is not null then
    raise exception 'Esta parte já foi concluída.';
  end if;

  -- Ação repetida (D7): já iniciada e não pausada. Com divisão, a parte do arquivo escolhido já iniciada (o
  -- segundo clique chega com o id da parte original, que agora é a do 1º arquivo), e do executor que chama.
  if p_arquivo_id is null then
    if v_parte.iniciada_em is not null and not v_parte.pausada then
      return v_parte;
    end if;
  elsif public.etapa_dividida(v_etapa.id) or v_parte.iniciada_em is not null then
    select p.* into v_parte
    from public.job_etapa_partes p
    where p.etapa_id = v_etapa.id and p.concluida_em is null and p.iniciada_em is not null and not p.pausada
      and (v_coord or p.executor_id = v_eu)
      and exists (select 1 from public.parte_arquivos pa where pa.parte_id = p.id and pa.arquivo_id = p_arquivo_id)
      and not exists (
        select 1 from public.parte_arquivos pa
        where pa.parte_id = p.id and pa.arquivo_id is not null and pa.arquivo_id <> p_arquivo_id
      );
    if found then
      return v_parte;
    end if;
    raise exception 'Esta etapa já foi dividida ou iniciada: atualize a lista.';
  end if;

  perform public.parte_conferir_versao(v_parte, p_atualizado_em);

  if v_parte.executor_id is null then
    raise exception 'Esta parte está sem executor.';
  end if;
  if v_parte.pausada then
    raise exception 'Esta parte está pausada: use Retomar.';
  end if;
  if public.job_em_standby(v_job.id) then
    raise exception 'Job em stand by: não dá para iniciar.';
  end if;

  perform set_config('app.contexto', format('trabalho: iniciar %s (job %s)', v_etapa.etapa_cod, v_job.numero), true);
  v_alvo := v_parte.id;

  if p_arquivo_id is not null then
    -- Formato: lista não vazia de {arquivo_id, palavras (inteiro >= 0 ou nulo)}, sem outras chaves.
    if p_divisao is null or jsonb_typeof(p_divisao) <> 'array' or jsonb_array_length(p_divisao) = 0
       or exists (
         select 1 from jsonb_array_elements(p_divisao) x
         where jsonb_typeof(x) <> 'object'
            or exists (select 1 from jsonb_object_keys(x) k where k not in ('arquivo_id', 'palavras'))
       ) then
      raise exception 'Dados inválidos (divisão).';
    end if;
    begin
      perform count(x.*) from jsonb_to_recordset(p_divisao) as x(arquivo_id uuid, palavras integer);
    exception when invalid_text_representation or numeric_value_out_of_range then
      raise exception 'Dados inválidos (divisão).';
    end;
    if exists (
      select 1 from jsonb_to_recordset(p_divisao) as x(arquivo_id uuid, palavras integer)
      where x.arquivo_id is null or x.palavras < 0
    ) then
      raise exception 'Dados inválidos (divisão).';
    end if;
    if (select count(*) <> count(distinct x.arquivo_id) from jsonb_to_recordset(p_divisao) as x(arquivo_id uuid)) then
      raise exception 'Arquivo repetido na divisão.';
    end if;
    if exists (
      select 1 from jsonb_to_recordset(p_divisao) as x(arquivo_id uuid)
      where not exists (
        select 1 from public.orcamento_item_arquivos a where a.id = x.arquivo_id and a.item_id = v_etapa.item_id
      )
    ) then
      raise exception 'Arquivo de outro serviço na divisão.';
    end if;
    if not exists (
      select 1 from jsonb_to_recordset(p_divisao) as x(arquivo_id uuid) where x.arquivo_id = p_arquivo_id
    ) then
      raise exception 'O arquivo escolhido não está na divisão.';
    end if;

    -- Etapa ainda inteira (uma parte, sem arquivos, sem parcial, sem andamento).
    select count(*) into v_qtd from public.job_etapa_partes where etapa_id = v_etapa.id;
    if v_qtd <> 1 or v_parte.parcial_id is not null or v_parte.iniciada_em is not null
       or exists (select 1 from public.parte_arquivos pa where pa.parte_id = v_parte.id and pa.arquivo_id is not null) then
      raise exception 'Esta etapa já foi dividida ou iniciada: atualize a lista.';
    end if;

    -- Lista completa (divisaoParaIniciar): item com 2 ou mais arquivos e exatamente os arquivos esperados.
    if (select count(*) from public.orcamento_item_arquivos a where a.item_id = v_etapa.item_id) < 2 then
      raise exception 'Este serviço não tem arquivos para dividir.';
    end if;
    v_esperada := public.divisao_esperada(v_etapa.id);
    if exists (
         select unnest(v_esperada)
         except select x.arquivo_id from jsonb_to_recordset(p_divisao) as x(arquivo_id uuid)
       ) or exists (
         select x.arquivo_id from jsonb_to_recordset(p_divisao) as x(arquivo_id uuid)
         except select unnest(v_esperada)
       ) then
      raise exception 'A divisão precisa ter todos os documentos do serviço: atualize a lista.';
    end if;

    for r in
      select x.arquivo_id, x.palavras, row_number() over (order by a.ordem, a.id) as n
      from jsonb_to_recordset(p_divisao) as x(arquivo_id uuid, palavras integer)
      join public.orcamento_item_arquivos a on a.id = x.arquivo_id
      order by a.ordem, a.id
    loop
      if r.n = 1 then
        update public.job_etapa_partes set palavras = r.palavras, numero = 1 where id = v_parte.id;
        v_id := v_parte.id;
      else
        insert into public.job_etapa_partes (etapa_id, numero, executor_id, prazo, prazo_hora, priorizada_em, palavras)
        values (v_etapa.id, r.n, v_parte.executor_id, v_parte.prazo, v_parte.prazo_hora, v_parte.priorizada_em,
                r.palavras)
        returning id into v_id;
      end if;
      insert into public.parte_arquivos (parte_id, arquivo_id) values (v_id, r.arquivo_id);
      if r.arquivo_id = p_arquivo_id then
        v_alvo := v_id;
      end if;
    end loop;
  end if;

  update public.job_etapa_partes set iniciada_em = now(), pausada = false where id = v_alvo
  returning * into v_parte;
  perform public.registrar_evento(v_alvo, 'iniciar');
  return v_parte;
end $$;

comment on function public.iniciar_parte(uuid, timestamptz, uuid, jsonb) is
  'T-78 R1/R2: grava o início da parte (evento iniciar). Com p_arquivo_id, divide a etapa inteira "um por arquivo" '
  '(p_divisao da tela, conferida: exatamente os documentos esperados, divisao_esperada) e inicia só aquele documento. '
  'Coordenação (parte com executor) e o executor da parte; recusa parte concluída, pausada, sem executor, job em '
  'stand by, desfeito, cancelado ou liberado.';

-- 3b. salvar_alocacao: igual à de 20261207190000, menos a linha sem arquivo, que não entra na comparação dos arquivos
-- da parte com andamento (R9) nem conta como arquivo trocado (a linha fica, como as palavras por arquivo).

create or replace function public.salvar_alocacao(
  p_job_id uuid,
  p_etapas jsonb default '[]'::jsonb,
  p_partes jsonb default '[]'::jsonb,
  p_divisoes jsonb default '{}'::jsonb
) returns jsonb
language plpgsql security definer set search_path = public, pg_temp set lock_timeout = '5s' as $$
declare
  v_etapas  jsonb := coalesce(p_etapas, '[]'::jsonb);
  v_partes  jsonb := coalesce(p_partes, '[]'::jsonb);
  v_div     jsonb := coalesce(p_divisoes, '{}'::jsonb);
  v_pcs     jsonb;
  v_dets    jsonb;
  v_job     public.jobs;
  v_mud_e   uuid[] := '{}';
  v_mud_p   uuid[] := '{}';
  v_exec_p  uuid[] := '{}';
  v_rp_nova uuid[] := '{}';
  v_div_ids uuid[] := '{}';
  v_permit  text[] := '{}';
  v_mapa    jsonb := '{}'::jsonb;
  v_ret_e   jsonb;
  v_ret_p   jsonb;
  v_ret_d   jsonb := '[]'::jsonb;
  v_ret_pc  jsonb := '[]'::jsonb;
  v_and     boolean;
  v_todas   boolean;
  v_prio    timestamptz;
  v_sai     uuid[];
  v_arqs    uuid[];
  v_pc      uuid;
  v_id      uuid;
  v_mudou   boolean;
  r         record;
  d         record;
  f         record;
begin
  -- 1. Perfil, antes de qualquer leitura (T-78 D11)
  if not public.tem_perfil('{coordenacao}') then
    raise exception 'Só a coordenação altera a alocação do job.' using errcode = '42501';
  end if;

  -- 2. Formato (nada é lido nem gravado antes). Etapa: exatamente id, atualizado_em, ordem, revisor_finaliza,
  -- revisao_paralela. Parte: exatamente id, atualizado_em, executor_id, prazo, prazo_hora (os três podem ser nulos).
  if jsonb_typeof(v_etapas) <> 'array' or jsonb_typeof(v_partes) <> 'array' or jsonb_typeof(v_div) <> 'object'
     or exists (select 1 from jsonb_object_keys(v_div) k where k not in ('parciais', 'etapas')) then
    raise exception 'Dados inválidos (alocação).';
  end if;
  v_pcs := coalesce(v_div -> 'parciais', '[]'::jsonb);
  v_dets := coalesce(v_div -> 'etapas', '[]'::jsonb);
  if jsonb_typeof(v_pcs) <> 'array' or jsonb_typeof(v_dets) <> 'array' then
    raise exception 'Dados inválidos (alocação).';
  end if;
  if exists (
       select 1 from jsonb_array_elements(v_etapas) x
       where case
               when jsonb_typeof(x) <> 'object' then true
               else (select count(*) <> 5
                            or not (array_agg(k) <@ array['id', 'atualizado_em', 'ordem', 'revisor_finaliza', 'revisao_paralela'])
                     from jsonb_object_keys(x) k)
                    or jsonb_typeof(x -> 'id') <> 'string'
                    or jsonb_typeof(x -> 'atualizado_em') <> 'string'
                    or jsonb_typeof(x -> 'ordem') <> 'number'
                    or jsonb_typeof(x -> 'revisor_finaliza') <> 'boolean'
                    or jsonb_typeof(x -> 'revisao_paralela') <> 'boolean'
             end
     ) or exists (
       select 1 from jsonb_array_elements(v_partes) x
       where case
               when jsonb_typeof(x) <> 'object' then true
               else (select count(*) <> 5
                            or not (array_agg(k) <@ array['id', 'atualizado_em', 'executor_id', 'prazo', 'prazo_hora'])
                     from jsonb_object_keys(x) k)
                    or jsonb_typeof(x -> 'id') <> 'string'
                    or jsonb_typeof(x -> 'atualizado_em') <> 'string'
                    or jsonb_typeof(x -> 'executor_id') not in ('string', 'null')
                    or jsonb_typeof(x -> 'prazo') not in ('string', 'null')
                    or jsonb_typeof(x -> 'prazo_hora') not in ('string', 'null')
             end
     ) then
    raise exception 'Dados inválidos (alocação).';
  end if;
  -- Divisões: parcial nova com exatamente as 6 chaves; etapa com etapa_id, lidas e partes (1 a 200); lida com id e
  -- atualizado_em; parte com as 8 chaves, arquivo_ids lista de textos.
  if jsonb_array_length(v_pcs) > 200
     or exists (
       select 1 from jsonb_array_elements(v_pcs) x
       where case
               when jsonb_typeof(x) <> 'object' then true
               else (select count(*) <> 6
                            or not (array_agg(k) <@ array['chave', 'item_id', 'arquivo_id', 'numero', 'pagina_de', 'pagina_ate'])
                     from jsonb_object_keys(x) k)
                    or jsonb_typeof(x -> 'chave') <> 'string' or btrim(x ->> 'chave') = ''
                    or jsonb_typeof(x -> 'item_id') <> 'string'
                    or jsonb_typeof(x -> 'arquivo_id') <> 'string'
                    or jsonb_typeof(x -> 'numero') <> 'number'
                    or jsonb_typeof(x -> 'pagina_de') <> 'number'
                    or jsonb_typeof(x -> 'pagina_ate') <> 'number'
             end
     ) or exists (
       select 1 from jsonb_array_elements(v_dets) x
       where case
               when jsonb_typeof(x) <> 'object' then true
               else (select count(*) <> 3 or not (array_agg(k) <@ array['etapa_id', 'lidas', 'partes'])
                     from jsonb_object_keys(x) k)
                    or jsonb_typeof(x -> 'etapa_id') <> 'string'
                    or jsonb_typeof(x -> 'lidas') <> 'array'
                    or jsonb_typeof(x -> 'partes') <> 'array'
             end
     ) then
    raise exception 'Dados inválidos (alocação).';
  end if;
  if exists (
       select 1 from jsonb_array_elements(v_dets) x
       where jsonb_array_length(x -> 'partes') not between 1 and 200
     ) or exists (
       select 1 from jsonb_array_elements(v_dets) x, jsonb_array_elements(x -> 'lidas') l
       where case
               when jsonb_typeof(l) <> 'object' then true
               else (select count(*) <> 2 or not (array_agg(k) <@ array['id', 'atualizado_em'])
                     from jsonb_object_keys(l) k)
                    or jsonb_typeof(l -> 'id') <> 'string'
                    or jsonb_typeof(l -> 'atualizado_em') <> 'string'
             end
     ) or exists (
       select 1 from jsonb_array_elements(v_dets) x, jsonb_array_elements(x -> 'partes') p
       where case
               when jsonb_typeof(p) <> 'object' then true
               else (select count(*) <> 8
                            or not (array_agg(k) <@ array['id', 'executor_id', 'prazo', 'prazo_hora', 'palavras',
                                                          'arquivo_ids', 'parcial_id', 'parcial_chave'])
                     from jsonb_object_keys(p) k)
                    or jsonb_typeof(p -> 'id') not in ('string', 'null')
                    or jsonb_typeof(p -> 'executor_id') not in ('string', 'null')
                    or jsonb_typeof(p -> 'prazo') not in ('string', 'null')
                    or jsonb_typeof(p -> 'prazo_hora') not in ('string', 'null')
                    or jsonb_typeof(p -> 'palavras') not in ('number', 'null')
                    or jsonb_typeof(p -> 'parcial_id') not in ('string', 'null')
                    or jsonb_typeof(p -> 'parcial_chave') not in ('string', 'null')
                    or case
                         when jsonb_typeof(p -> 'arquivo_ids') <> 'array' then true
                         else exists (
                           select 1 from jsonb_array_elements(p -> 'arquivo_ids') a where jsonb_typeof(a) <> 'string'
                         )
                       end
             end
     ) then
    raise exception 'Dados inválidos (alocação).';
  end if;
  begin
    perform count(x.*) from jsonb_to_recordset(v_etapas)
      as x(id uuid, atualizado_em timestamptz, ordem smallint, revisor_finaliza boolean, revisao_paralela boolean);
    perform count(x.*) from jsonb_to_recordset(v_partes)
      as x(id uuid, atualizado_em timestamptz, executor_id uuid, prazo date, prazo_hora time);
    perform count(x.*) from jsonb_to_recordset(v_pcs)
      as x(chave text, item_id uuid, arquivo_id uuid, numero smallint, pagina_de integer, pagina_ate integer);
    perform count(x.*) from jsonb_to_recordset(v_dets) as x(etapa_id uuid);
    perform count(l.*) from jsonb_array_elements(v_dets) x,
      jsonb_to_recordset(x -> 'lidas') as l(id uuid, atualizado_em timestamptz);
    perform count(p.*) from jsonb_array_elements(v_dets) x,
      jsonb_to_recordset(x -> 'partes')
        as p(id uuid, executor_id uuid, prazo date, prazo_hora time, palavras integer, parcial_id uuid, parcial_chave text);
    perform count(a::uuid) from jsonb_array_elements(v_dets) x, jsonb_array_elements(x -> 'partes') p,
      jsonb_array_elements_text(p -> 'arquivo_ids') a;
  exception when data_exception then
    raise exception 'Dados inválidos (alocação).';
  end;
  if (select count(*) <> count(distinct x.id) from jsonb_to_recordset(v_etapas) as x(id uuid))
     or (select count(*) <> count(distinct x.id) from jsonb_to_recordset(v_partes) as x(id uuid)) then
    raise exception 'Dados inválidos (alocação).';
  end if;
  -- Divisões, sem ler o banco: parcial com número e páginas válidos e chave única, e toda usada; etapa sem repetir;
  -- lidas sem repetir; parte existente uma vez só, e entre as lidas da sua etapa; parcial_id e parcial_chave nunca
  -- juntos; chave que existe; palavras >= 0; arquivo repetido na parte.
  if exists (
       select 1 from jsonb_to_recordset(v_pcs) as x(numero smallint, pagina_de integer, pagina_ate integer)
       where x.numero < 1 or x.pagina_de < 1 or x.pagina_ate < x.pagina_de
     )
     or (select count(*) <> count(distinct x.chave) from jsonb_to_recordset(v_pcs) as x(chave text))
     or (select count(*) <> count(distinct x.etapa_id) from jsonb_to_recordset(v_dets) as x(etapa_id uuid))
     or exists (
       select 1 from jsonb_array_elements(v_dets) x
       where (select count(*) <> count(distinct l.id) from jsonb_to_recordset(x -> 'lidas') as l(id uuid))
          or exists (
               select 1 from jsonb_to_recordset(x -> 'partes') as p(id uuid)
               where p.id is not null
                 and not exists (select 1 from jsonb_to_recordset(x -> 'lidas') as l(id uuid) where l.id = p.id)
             )
     )
     or (select count(p.id) <> count(distinct p.id)
         from jsonb_array_elements(v_dets) x, jsonb_to_recordset(x -> 'partes') as p(id uuid))
     or exists (
       select 1 from jsonb_array_elements(v_dets) x,
         jsonb_to_recordset(x -> 'partes') as p(palavras integer, parcial_id uuid, parcial_chave text)
       where (p.parcial_id is not null and p.parcial_chave is not null)
          or p.palavras < 0
          or (p.parcial_chave is not null
              and not exists (select 1 from jsonb_to_recordset(v_pcs) as c(chave text) where c.chave = p.parcial_chave))
     )
     or exists (
       select 1 from jsonb_to_recordset(v_pcs) as c(chave text)
       where not exists (
         select 1 from jsonb_array_elements(v_dets) x, jsonb_to_recordset(x -> 'partes') as p(parcial_chave text)
         where p.parcial_chave = c.chave
       )
     ) then
    raise exception 'Dados inválidos (alocação).';
  end if;
  if exists (
    select 1 from jsonb_array_elements(v_dets) x, jsonb_array_elements(x -> 'partes') p
    where (select count(*) <> count(distinct a::uuid) from jsonb_array_elements_text(p -> 'arquivo_ids') a)
  ) then
    raise exception 'Arquivo repetido na parte.';
  end if;
  select coalesce(array_agg(x.etapa_id), '{}') into v_div_ids from jsonb_to_recordset(v_dets) as x(etapa_id uuid);

  -- 3. Trava do job (C1): ocupada = 55P03; inexistente = "Job não encontrado."
  v_job := public.job_travar(p_job_id);

  -- 4. Estado do job (mesmas frases da T-78)
  if v_job.aprovacao_desfeita_em is not null then
    raise exception 'Este job não está mais ativo.';
  end if;
  if v_job.cancelado_em is not null then
    raise exception 'Este job foi cancelado.';
  end if;
  if v_job.liberado_em is not null then
    raise exception 'Este job já foi liberado ao cliente.';
  end if;

  -- Nada enviado: devolve sem gravar (depois da trava e do estado, para a tela saber que o job não aceita mais).
  if jsonb_array_length(v_etapas) = 0 and jsonb_array_length(v_partes) = 0 and jsonb_array_length(v_dets) = 0 then
    return jsonb_build_object('etapas', '[]'::jsonb, 'partes', '[]'::jsonb, 'divisoes', '[]'::jsonb,
                              'parciais', '[]'::jsonb);
  end if;

  -- Linhas enviadas travadas (depois do job, C2), sempre na mesma ordem: as etapas e as partes enviadas e todas as
  -- partes das etapas com divisão.
  begin
    perform 1 from public.job_etapas e
    where e.id in (select x.id from jsonb_to_recordset(v_etapas) as x(id uuid)) or e.id = any (v_div_ids)
    order by e.id
    for update;
    perform 1 from public.job_etapa_partes p
    where p.id in (select x.id from jsonb_to_recordset(v_partes) as x(id uuid)) or p.etapa_id = any (v_div_ids)
    order by p.id
    for update;
  exception when lock_not_available then
    raise exception 'O job está sendo gravado por outra pessoa. Tente de novo.' using errcode = '55P03';
  end;

  -- 5. Etapas enviadas
  for r in
    select x.id, x.atualizado_em as lida, x.ordem, x.revisor_finaliza as rf, x.revisao_paralela as rp,
           e.id as achada, e.job_id, e.etapa_cod, e.removida_em, e.desfeita_em, e.atualizado_em as versao,
           e.ordem as ordem_atual, e.revisor_finaliza as rf_atual, e.revisao_paralela as rp_atual
    from jsonb_to_recordset(v_etapas)
      as x(id uuid, atualizado_em timestamptz, ordem smallint, revisor_finaliza boolean, revisao_paralela boolean)
    left join public.job_etapas e on e.id = x.id
    order by x.id
  loop
    if r.achada is null or r.job_id is distinct from p_job_id then
      raise exception 'Etapa não encontrada neste job.';
    end if;
    if r.removida_em is not null or r.desfeita_em is not null then
      raise exception 'Esta etapa foi removida do job.';
    end if;
    continue when r.ordem = r.ordem_atual and r.rf = r.rf_atual and r.rp = r.rp_atual;   -- igual: ignora (D3)
    if r.lida is distinct from r.versao then
      raise exception 'A alocação deste job foi alterada por outra pessoa. Feche e abra de novo.' using errcode = 'PT409';
    end if;
    if ((r.rf and not r.rf_atual) or (r.rp and not r.rp_atual)) and r.etapa_cod <> 'REV' then
      raise exception 'Só a revisão tem essa opção.';
    end if;
    if (r.rf <> r.rf_atual or r.rp <> r.rp_atual)
       and not exists (select 1 from public.job_etapa_partes p where p.etapa_id = r.id and p.concluida_em is null) then
      raise exception 'Esta etapa já foi concluída.';
    end if;
    if r.rp and not r.rp_atual then
      v_rp_nova := v_rp_nova || r.id;   -- R13, conferida com as ordens já gravadas
    end if;
    v_mud_e := v_mud_e || r.id;
  end loop;

  -- Ordem (D5): por item, as ordens novas das etapas que mudaram são as antigas delas, trocadas.
  if exists (
    select 1
    from jsonb_to_recordset(v_etapas) as x(id uuid, ordem smallint)
    join public.job_etapas e on e.id = x.id
    where x.id = any (v_mud_e)
    group by e.item_id
    having array_agg(x.ordem order by x.ordem) <> array_agg(e.ordem order by e.ordem)
  ) then
    raise exception 'Ordem das etapas inválida.';
  end if;

  -- 6. Partes enviadas (só de etapas sem divisão nesta chamada)
  for r in
    select x.id, x.atualizado_em as lida, x.executor_id, x.prazo, x.prazo_hora,
           p.id as achada, p.etapa_id, p.executor_id as exec_atual, p.prazo as prazo_atual, p.prazo_hora as hora_atual,
           p.atualizado_em as versao, e.job_id, e.removida_em, e.desfeita_em
    from jsonb_to_recordset(v_partes)
      as x(id uuid, atualizado_em timestamptz, executor_id uuid, prazo date, prazo_hora time)
    left join public.job_etapa_partes p on p.id = x.id
    left join public.job_etapas e on e.id = p.etapa_id
    order by x.id
  loop
    if r.achada is null or r.job_id is distinct from p_job_id then
      raise exception 'Parte não encontrada neste job.';
    end if;
    if r.etapa_id = any (v_div_ids) then
      raise exception 'Dados inválidos (alocação).';   -- a etapa com divisão vai inteira em p_divisoes (D2)
    end if;
    if r.removida_em is not null or r.desfeita_em is not null then
      raise exception 'Esta etapa foi removida do job.';
    end if;
    continue when r.executor_id is not distinct from r.exec_atual and r.prazo is not distinct from r.prazo_atual
                  and r.prazo_hora is not distinct from r.hora_atual;                    -- igual: ignora (D3)
    if r.lida is distinct from r.versao then
      raise exception 'A alocação deste job foi alterada por outra pessoa. Feche e abra de novo.' using errcode = 'PT409';
    end if;
    if r.prazo_hora is not null and r.prazo is null then
      raise exception 'Informe o prazo antes da hora.';
    end if;
    -- Executor novo: diferente do atual e de quem já é executor de alguma parte da etapa (T-71 Plano §3 item 6).
    if r.executor_id is not null and r.executor_id is distinct from r.exec_atual
       and not exists (
         select 1 from public.job_etapa_partes q where q.etapa_id = r.etapa_id and q.executor_id = r.executor_id
       ) then
      if not exists (select 1 from public.pessoas pe where pe.id = r.executor_id) then
        raise exception 'Este executor não está mais ativo.';
      end if;
      v_exec_p := v_exec_p || r.id;   -- conferido depois de gravar (FIN do revisor)
    end if;
    v_mud_p := v_mud_p || r.id;
  end loop;

  -- 7. Etapas com divisão (Plano §3 itens 1 a 4)
  for d in
    select x.etapa_id, x.lidas, x.partes, e.id as achada, e.job_id, e.item_id, e.removida_em, e.desfeita_em
    from jsonb_to_recordset(v_dets) as x(etapa_id uuid, lidas jsonb, partes jsonb)
    left join public.job_etapas e on e.id = x.etapa_id
    order by x.etapa_id
  loop
    if d.achada is null or d.job_id is distinct from p_job_id then
      raise exception 'Etapa não encontrada neste job.';
    end if;
    if d.removida_em is not null or d.desfeita_em is not null then
      raise exception 'Esta etapa foi removida do job.';
    end if;
    -- D2: as lidas são exatamente as partes de hoje, com a mesma versão.
    if (select count(*) from public.job_etapa_partes p where p.etapa_id = d.etapa_id) <> jsonb_array_length(d.lidas)
       or exists (
         select 1 from jsonb_to_recordset(d.lidas) as l(id uuid, atualizado_em timestamptz)
         left join public.job_etapa_partes p on p.id = l.id and p.etapa_id = d.etapa_id
         where p.id is null or p.atualizado_em is distinct from l.atualizado_em
       ) then
      raise exception 'A alocação deste job foi alterada por outra pessoa. Feche e abra de novo.' using errcode = 'PT409';
    end if;
    -- Arquivos e parciais do item da etapa.
    if exists (
      select 1 from jsonb_array_elements(d.partes) p, jsonb_array_elements_text(p -> 'arquivo_ids') a
      where not exists (
        select 1 from public.orcamento_item_arquivos ia where ia.id = a::uuid and ia.item_id = d.item_id
      )
    ) then
      raise exception 'O arquivo precisa ser do item da etapa.';
    end if;
    if exists (
      select 1 from jsonb_to_recordset(d.partes) as p(parcial_id uuid, parcial_chave text)
      where (p.parcial_id is not null and not exists (
               select 1 from public.job_parciais pc
               where pc.id = p.parcial_id and pc.job_id = p_job_id and pc.item_id = d.item_id
             ))
         or (p.parcial_chave is not null and not exists (
               select 1 from jsonb_to_recordset(v_pcs) as c(chave text, item_id uuid)
               where c.chave = p.parcial_chave and c.item_id = d.item_id
             ))
    ) then
      raise exception 'A parcial precisa ser do mesmo job e do mesmo item da etapa.';
    end if;
    if exists (
      select 1
      from jsonb_array_elements(d.partes) p
      left join public.job_parciais pc on pc.id = (p ->> 'parcial_id')::uuid
      left join jsonb_to_recordset(v_pcs) as c(chave text, arquivo_id uuid) on c.chave = p ->> 'parcial_chave'
      cross join lateral jsonb_array_elements_text(p -> 'arquivo_ids') a
      where coalesce(pc.arquivo_id, c.arquivo_id) is not null
        and a::uuid is distinct from coalesce(pc.arquivo_id, c.arquivo_id)
    ) then
      raise exception 'O arquivo da parte precisa ser o da parcial.';
    end if;
    if exists (
      select 1 from jsonb_to_recordset(d.partes) as p(prazo date, prazo_hora time)
      where p.prazo_hora is not null and p.prazo is null
    ) then
      raise exception 'Informe o prazo antes da hora.';
    end if;
    if exists (
      select 1 from jsonb_to_recordset(d.partes) as p(executor_id uuid)
      where p.executor_id is not null and not exists (select 1 from public.pessoas pe where pe.id = p.executor_id)
    ) then
      raise exception 'Este executor não está mais ativo.';
    end if;

    -- R9: andamento não se perde.
    select bool_or(p.iniciada_em is not null or p.concluida_em is not null), bool_and(p.concluida_em is not null)
    into v_and, v_todas
    from public.job_etapa_partes p where p.etapa_id = d.etapa_id;
    if v_todas then
      raise exception 'Esta etapa já foi concluída.';
    end if;
    if v_and and (
      exists (select 1 from jsonb_to_recordset(d.partes) as p(id uuid) where p.id is null)
      or exists (
        select 1 from public.job_etapa_partes q
        where q.etapa_id = d.etapa_id and (q.iniciada_em is not null or q.concluida_em is not null)
          and not exists (
            select 1 from jsonb_array_elements(d.partes) p
            where (p ->> 'id')::uuid = q.id
              and p ->> 'parcial_chave' is null
              and (p ->> 'parcial_id')::uuid is not distinct from q.parcial_id
              and coalesce((select array_agg(a::uuid order by a::uuid) from jsonb_array_elements_text(p -> 'arquivo_ids') a), '{}')
                  = coalesce((select array_agg(pa.arquivo_id order by pa.arquivo_id) from public.parte_arquivos pa
                              where pa.parte_id = q.id and pa.arquivo_id is not null), '{}')
          )
      )
    ) then
      raise exception 'Esta etapa já tem parte iniciada ou concluída: atualize a janela.';
    end if;

    -- D4: parte que sai só se nunca foi trabalhada.
    if exists (
      select 1 from public.job_etapa_partes q
      where q.etapa_id = d.etapa_id
        and not exists (select 1 from jsonb_to_recordset(d.partes) as p(id uuid) where p.id = q.id)
        and (q.iniciada_em is not null or q.concluida_em is not null or q.palavras_contadas is not null
             or exists (select 1 from public.trabalho_eventos t where t.parte_id = q.id)
             or exists (select 1 from public.parte_arquivo_palavras w where w.parte_id = q.id)
             or exists (select 1 from public.prazo_historico h where h.parte_id = q.id))
    ) then
      raise exception 'Esta parte já tem histórico e não pode ser removida.';
    end if;

    -- Executores que já estão na etapa (item 6): aceitos nas partes dela sem nova conferência.
    v_permit := v_permit || array(
      select d.etapa_id::text || ':' || p.executor_id::text
      from public.job_etapa_partes p where p.etapa_id = d.etapa_id and p.executor_id is not null
    );
  end loop;

  -- 8. Grava (itens 5 e 6)
  perform set_config('app.contexto', format('alocação do job %s', v_job.numero), true);

  with u as (
    update public.job_etapas e
    set ordem = x.ordem, revisor_finaliza = x.revisor_finaliza, revisao_paralela = x.revisao_paralela
    from jsonb_to_recordset(v_etapas) as x(id uuid, ordem smallint, revisor_finaliza boolean, revisao_paralela boolean)
    where e.id = x.id and e.id = any (v_mud_e)
    returning e.id, e.atualizado_em
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', u.id, 'atualizado_em', u.atualizado_em) order by u.id), '[]'::jsonb)
  into v_ret_e from u;

  -- R13: revisão em paralelo que passa a verdadeira precisa de TRD viva antes, no mesmo item e destino.
  if exists (
    select 1 from public.job_etapas rv
    where rv.id = any (v_rp_nova)
      and not exists (
        select 1 from public.job_etapas t
        where t.job_id = rv.job_id and t.etapa_cod = 'TRD' and t.removida_em is null and t.desfeita_em is null
          and t.item_id is not distinct from rv.item_id and t.destino_id is not distinct from rv.destino_id
          and t.ordem < rv.ordem
      )
  ) then
    raise exception 'A revisão em paralelo precisa de uma tradução antes dela.';
  end if;

  with u as (
    update public.job_etapa_partes p
    set executor_id = x.executor_id, prazo = x.prazo, prazo_hora = x.prazo_hora
    from jsonb_to_recordset(v_partes) as x(id uuid, executor_id uuid, prazo date, prazo_hora time)
    where p.id = x.id and p.id = any (v_mud_p)
    returning p.id, p.atualizado_em
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', u.id, 'atualizado_em', u.atualizado_em) order by u.id), '[]'::jsonb)
  into v_ret_p from u;

  -- Parciais novas (nunca se apagam; refazer cria linhas novas, R11).
  for r in
    select x.chave, x.item_id, x.arquivo_id, x.numero, x.pagina_de, x.pagina_ate
    from jsonb_to_recordset(v_pcs)
      as x(chave text, item_id uuid, arquivo_id uuid, numero smallint, pagina_de integer, pagina_ate integer)
    order by x.numero, x.chave
  loop
    if not exists (
      select 1 from public.orcamento_item_arquivos ia where ia.id = r.arquivo_id and ia.item_id = r.item_id
    ) then
      raise exception 'A parcial precisa de um arquivo do item.';
    end if;
    insert into public.job_parciais (job_id, item_id, arquivo_id, numero, pagina_de, pagina_ate)
    values (p_job_id, r.item_id, r.arquivo_id, r.numero, r.pagina_de, r.pagina_ate)
    returning id into v_id;
    v_mapa := v_mapa || jsonb_build_object(r.chave, v_id);
    v_ret_pc := v_ret_pc || jsonb_build_array(jsonb_build_object('chave', r.chave, 'id', v_id));
  end loop;

  for d in
    select x.etapa_id, x.lidas, x.partes
    from jsonb_to_recordset(v_dets) as x(etapa_id uuid, lidas jsonb, partes jsonb)
    order by x.etapa_id
  loop
    -- Parte nova de etapa que tinha 1 parte herda a prioridade dela (como iniciar_parte, T-78 D4).
    select case when count(*) = 1 then max(p.priorizada_em) end into v_prio
    from public.job_etapa_partes p where p.etapa_id = d.etapa_id;

    -- Saem (D4, já conferidas): primeiro os arquivos, depois a parte; os avisos dela ficam sem parte (D5).
    select coalesce(array_agg(q.id), '{}') into v_sai
    from public.job_etapa_partes q
    where q.etapa_id = d.etapa_id
      and not exists (select 1 from jsonb_to_recordset(d.partes) as p(id uuid) where p.id = q.id);
    delete from public.parte_arquivos where parte_id = any (v_sai);
    delete from public.job_etapa_partes where id = any (v_sai);

    for f in
      select (x.v ->> 'id')::uuid as id, (x.v ->> 'executor_id')::uuid as executor_id, (x.v ->> 'prazo')::date as prazo,
             (x.v ->> 'prazo_hora')::time as prazo_hora, (x.v ->> 'palavras')::integer as palavras,
             (x.v ->> 'parcial_id')::uuid as parcial_id, x.v ->> 'parcial_chave' as parcial_chave,
             x.v -> 'arquivo_ids' as arquivo_ids, x.n::smallint as numero
      from jsonb_array_elements(d.partes) with ordinality as x(v, n)
      order by x.n
    loop
      v_pc := coalesce(f.parcial_id, (v_mapa ->> f.parcial_chave)::uuid);
      select coalesce(array_agg(a::uuid), '{}') into v_arqs from jsonb_array_elements_text(f.arquivo_ids) a;
      if f.id is null then
        insert into public.job_etapa_partes
          (etapa_id, numero, parcial_id, executor_id, prazo, prazo_hora, palavras, priorizada_em)
        values (d.etapa_id, f.numero, v_pc, f.executor_id, f.prazo, f.prazo_hora, f.palavras, v_prio)
        returning id into v_id;
        insert into public.parte_arquivos (parte_id, arquivo_id) select v_id, a from unnest(v_arqs) a;
      else
        -- Arquivos: troca só os que mudaram; a linha da parte é tocada para a versão mudar.
        v_mudou := exists (
                     select 1 from public.parte_arquivos pa
                     where pa.parte_id = f.id and pa.arquivo_id <> all (v_arqs)
                   )
                   or exists (
                     select 1 from unnest(v_arqs) a
                     where not exists (select 1 from public.parte_arquivos pa where pa.parte_id = f.id and pa.arquivo_id = a)
                   );
        if v_mudou then
          delete from public.parte_arquivos pa
          where pa.parte_id = f.id and pa.arquivo_id <> all (v_arqs);
          insert into public.parte_arquivos (parte_id, arquivo_id)
          select f.id, a from unnest(v_arqs) a
          where not exists (select 1 from public.parte_arquivos pa where pa.parte_id = f.id and pa.arquivo_id = a);
        end if;
        update public.job_etapa_partes p
        set numero = f.numero, parcial_id = v_pc, executor_id = f.executor_id, prazo = f.prazo,
            prazo_hora = f.prazo_hora, palavras = f.palavras
        where p.id = f.id
          and (v_mudou or (p.numero, p.parcial_id, p.executor_id, p.prazo, p.prazo_hora, p.palavras)
                          is distinct from (f.numero, v_pc, f.executor_id, f.prazo, f.prazo_hora, f.palavras));
      end if;
    end loop;

    v_ret_d := v_ret_d || jsonb_build_array(jsonb_build_object(
      'etapa_id', d.etapa_id,
      'partes', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'atualizado_em', p.atualizado_em)
                                           order by p.numero), '[]'::jsonb)
                 from public.job_etapa_partes p where p.etapa_id = d.etapa_id)
    ));
  end loop;

  -- Executor novo (T-70 D6), com os valores já gravados: a FIN do revisor é a escolha feita na REV. Nas etapas com
  -- divisão, quem já era executor de alguma parte da etapa não é conferido de novo.
  for r in
    select p.id
    from public.job_etapa_partes p
    where p.id = any (v_exec_p)
       or (p.etapa_id = any (v_div_ids) and p.executor_id is not null
           and (p.etapa_id::text || ':' || p.executor_id::text) <> all (v_permit))
    order by p.id
  loop
    perform public.conferir_executor_da_parte(r.id);
  end loop;

  -- 9. Devolve as versões novas das linhas gravadas
  return jsonb_build_object('etapas', v_ret_e, 'partes', v_ret_p, 'divisoes', v_ret_d, 'parciais', v_ret_pc);
end $$;

comment on function public.salvar_alocacao(uuid, jsonb, jsonb, jsonb) is
  'T-70 R14/R15 e T-71 (partes e parciais): grava a alocação do job (ordem e caixas das etapas; executor, prazo e '
  'hora das partes; divisão das etapas em partes, arquivos e parciais), numa transação, com versão por linha e, na '
  'etapa com divisão, de todas as partes lidas (PT409). Só a coordenação; recusa job desfeito, cancelado ou liberado, '
  'etapa removida, ordem que não seja troca dentro do item, caixas fora da REV ou em etapa concluída, revisão em '
  'paralelo sem tradução antes, executor novo inativo ou incapaz, parte nova ou troca de arquivos e parcial em etapa '
  'com andamento e remoção de parte com histórico. Parte nunca trabalhada que sai é apagada (auditoria guarda a '
  'linha). Devolve {etapas, partes, divisoes, parciais}.';

revoke all on function public.salvar_alocacao(uuid, jsonb, jsonb, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.salvar_alocacao(uuid, jsonb, jsonb, jsonb) to authenticated;

-- 3c. job_cortado_para_executor: igual à de 20261211140000, menos as linhas sem arquivo na lista parte_arquivos.

create or replace function public.job_cortado_para_executor(p_job_id uuid, p_pessoa_id uuid) returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  with
  fonte as (select f.item_id, f.fonte_id from public.fonte_dos_arquivos_do_job(p_job_id) f),
  -- Partes da pessoa em etapa viva (não removida nem desfeita), com o serviço da etapa (D4).
  parte_viva as (
    select p.id, p.parcial_id, e.item_id
    from public.job_etapa_partes p join public.job_etapas e on e.id = p.etapa_id
    where e.job_id = p_job_id and p.executor_id = p_pessoa_id and e.removida_em is null and e.desfeita_em is null
  ),
  -- Serviços em que ela tem parte; "todos" = alguma parte sem arquivos nem parcial (etapa sem divisão).
  item_dela as (
    select pv.item_id,
           bool_or(pv.parcial_id is null and not exists (
             select 1 from public.parte_arquivos pa where pa.parte_id = pv.id and pa.arquivo_id is not null
           )) as todos
    from parte_viva pv where pv.item_id is not null
    group by pv.item_id
  ),
  -- Arquivos dela: os do bloco de onde o serviço tira os arquivos; todos, ou só os das partes e parciais dela.
  arquivo_dela as (
    select distinct a.id
    from item_dela d
    join fonte f on f.item_id = d.item_id
    join public.orcamento_item_arquivos a on a.item_id = f.fonte_id
    where d.todos
       or a.id in (
         select pa.arquivo_id from parte_viva pv join public.parte_arquivos pa on pa.parte_id = pv.id
         where pv.item_id = d.item_id
         union
         select pc.arquivo_id from parte_viva pv join public.job_parciais pc on pc.id = pv.parcial_id
         where pv.item_id = d.item_id
       )
  ),
  -- Serviços dela em que TODOS os arquivos do bloco de onde vêm são dela (ou o bloco não tem arquivo): só nesses os
  -- totais do serviço (palavras, páginas) saem; nos outros, o total menos os arquivos dela diria o tamanho
  -- dos arquivos dos colegas (revisão do PR 173).
  item_completo as (
    select d.item_id
    from item_dela d join fonte f on f.item_id = d.item_id
    where not exists (
      select 1 from public.orcamento_item_arquivos a
      where a.item_id = f.fonte_id and a.id not in (select ad.id from arquivo_dela ad)
    )
  ),
  -- Todas as partes dela no job (também em etapa removida): saem inteiras, como hoje.
  parte_dela as (
    select p.id, p.parcial_id
    from public.job_etapa_partes p join public.job_etapas e on e.id = p.etapa_id
    where e.job_id = p_job_id and p.executor_id = p_pessoa_id
  ),
  -- Apelido de quem não é a pessoa (D2): 'outro-N' por job, na ordem do uuid (que não diz nada).
  apelido as (
    select x.executor_id, 'outro-' || dense_rank() over (order by x.executor_id) as nome
    from (
      select distinct p.executor_id
      from public.job_etapa_partes p join public.job_etapas e on e.id = p.etapa_id
      where e.job_id = p_job_id and p.executor_id is not null and p.executor_id <> p_pessoa_id
    ) x
  ),
  -- Chave opaca do nome do arquivo (revisão do PR 165): número igual para nomes iguais no job, na ordem da primeira
  -- aparição (serviço, arquivo); nula sem nome. Só serve para numerar os arquivos ORG.
  arquivo_do_job as (
    select a.id, a.nome, row_number() over (order by i.ordem, i.id, a.ordem, a.id) as pos
    from public.orcamento_item_arquivos a join public.orcamento_itens i on i.id = a.item_id
    where i.id in (select e.item_id from public.job_etapas e where e.job_id = p_job_id)
  ),
  chave_do_nome as (
    select n.nome, row_number() over (order by n.primeira) as chave
    from (select x.nome, min(x.pos) as primeira from arquivo_do_job x where x.nome is not null group by x.nome) n
  )
  select jsonb_build_object(
    'id', j.id,
    'numero', j.numero,
    'orcamento_numero', o.numero,
    'orcamento_numero_legado', o.numero_legado,
    'cliente_nome', c.nome,
    'aprovado_em', j.aprovado_em,
    'prazo_tipo', j.prazo_tipo,
    'prazo', j.prazo,
    'prazo_hora', j.prazo_hora,
    'previa', o.previa,
    'documento_final_recebido_em', j.documento_final_recebido_em,
    'obs', o.obs,
    'liberado_em', j.liberado_em,
    'cancelado_em', j.cancelado_em,
    'aprovacao_desfeita_em', j.aprovacao_desfeita_em,
    'em_standby', public.job_em_standby(j.id),
    'motivo_standby', public.job_motivo_standby(j.id),
    'atualizado_em', j.atualizado_em,
    'itens', coalesce((
      select jsonb_agg(
        case when d.item_id is not null then jsonb_build_object(
          'id', i.id,
          'ordem', i.ordem,
          'servico', i.servico,
          'idioma_origem', i.idioma_origem,
          'destinos', coalesce((
            select jsonb_agg(jsonb_build_object('id', de.id, 'ordem', de.ordem, 'idioma_destino', de.idioma_destino)
                             order by de.ordem, de.id)
            from public.orcamento_item_destinos de where de.item_id = i.id
          ), '[]'::jsonb),
          'palavras', case when ic.item_id is not null then i.palavras end,
          'formatacao', i.formatacao,
          'imagens', i.imagens,
          'paginas', case when ic.item_id is not null then i.paginas end,
          'entrega', i.entrega,
          'legenda', i.legenda,
          'legendagem', i.legendagem,
          'legenda_antes', i.legenda_antes,
          'mesmo_arquivo_anterior', i.mesmo_arquivo_anterior,
          'dupla_grupo', i.dupla_grupo,
          'dupla_etapa', i.dupla_etapa,
          'item_origem_de_id', i.item_origem_de_id,
          'arquivos', arq.lista
        ) else jsonb_build_object(
          'id', i.id,
          'ordem', i.ordem,
          'servico', null,
          'idioma_origem', null,
          'destinos', coalesce((
            select jsonb_agg(jsonb_build_object('id', de.id, 'ordem', de.ordem, 'idioma_destino', null)
                             order by de.ordem, de.id)
            from public.orcamento_item_destinos de where de.item_id = i.id
          ), '[]'::jsonb),
          'palavras', null,
          'formatacao', null,
          'imagens', null,
          'paginas', null,
          'entrega', null,
          'legenda', null,
          'legendagem', null,
          'legenda_antes', i.legenda_antes,
          'mesmo_arquivo_anterior', i.mesmo_arquivo_anterior,
          'dupla_grupo', i.dupla_grupo,
          'dupla_etapa', i.dupla_etapa,
          'item_origem_de_id', i.item_origem_de_id,
          'arquivos', arq.lista
        ) end
        order by i.ordem, i.id)
      from public.orcamento_itens i
      left join item_dela d on d.item_id = i.id
      left join item_completo ic on ic.item_id = i.id
      cross join lateral (
        select coalesce(jsonb_agg(
          case when a.id in (select ad.id from arquivo_dela ad) then jsonb_build_object(
            'id', a.id, 'ordem', a.ordem, 'nome', a.nome, 'nome_chave', k.chave, 'paginas', a.paginas,
            'imagens', a.imagens, 'palavras', a.palavras, 'palavras_word', a.palavras_word,
            'duracao_seg', a.duracao_seg, 'selecao_paginas', a.selecao_paginas
          ) else jsonb_build_object(
            'id', a.id, 'ordem', a.ordem, 'nome', null, 'nome_chave', k.chave, 'paginas', null, 'imagens', null,
            'palavras', null, 'palavras_word', null, 'duracao_seg', null, 'selecao_paginas', null
          ) end
          order by a.ordem, a.id), '[]'::jsonb) as lista
        from public.orcamento_item_arquivos a
        left join chave_do_nome k on k.nome = a.nome
        where a.item_id = i.id
      ) arq
      where i.id in (select e.item_id from public.job_etapas e where e.job_id = j.id)
    ), '[]'::jsonb),
    'etapas', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', e.id, 'job_id', e.job_id, 'item_id', e.item_id, 'destino_id', e.destino_id, 'etapa_cod', e.etapa_cod,
        'cadeia', e.cadeia, 'ordem', e.ordem, 'revisao_paralela', e.revisao_paralela,
        'revisor_finaliza', e.revisor_finaliza, 'com_erros', e.com_erros, 'rodada', e.rodada, 'origem', e.origem,
        'correcao_de_id', e.correcao_de_id, 'removida_em', e.removida_em, 'desfeita_em', e.desfeita_em
      ) order by e.ordem, e.id)
      from public.job_etapas e where e.job_id = j.id
    ), '[]'::jsonb),
    'partes', coalesce((
      select jsonb_agg(
        case when p.executor_id = p_pessoa_id then jsonb_build_object(
          'id', p.id, 'etapa_id', p.etapa_id, 'numero', p.numero, 'parcial_id', p.parcial_id,
          'executor_id', p.executor_id, 'prazo', p.prazo, 'prazo_hora', p.prazo_hora, 'palavras', p.palavras,
          'palavras_contadas', p.palavras_contadas, 'documentos', p.documentos, 'priorizada_em', p.priorizada_em,
          'iniciada_em', p.iniciada_em, 'pausada', p.pausada, 'concluida_em', p.concluida_em,
          'concluida_por', p.concluida_por, 'atualizado_em', p.atualizado_em
        ) else jsonb_build_object(
          'id', p.id, 'etapa_id', p.etapa_id, 'numero', p.numero, 'parcial_id', p.parcial_id,
          'executor_id', ap.nome, 'iniciada', p.iniciada_em is not null, 'pausada', p.pausada,
          'concluida', p.concluida_em is not null
        ) end
        order by e.ordem, p.numero, p.id)
      from public.job_etapa_partes p
      join public.job_etapas e on e.id = p.etapa_id
      left join apelido ap on ap.executor_id = p.executor_id
      where e.job_id = j.id
    ), '[]'::jsonb),
    'parte_arquivos', coalesce((
      select jsonb_agg(jsonb_build_object('parte_id', pa.parte_id, 'arquivo_id', pa.arquivo_id)
                       order by pa.parte_id, pa.arquivo_id)
      from public.parte_arquivos pa
      join public.job_etapa_partes p on p.id = pa.parte_id
      join public.job_etapas e on e.id = p.etapa_id
      where e.job_id = j.id and pa.arquivo_id is not null
    ), '[]'::jsonb),
    'parte_arquivo_palavras', coalesce((
      select jsonb_agg(jsonb_build_object('parte_id', pw.parte_id, 'arquivo_id', pw.arquivo_id, 'palavras', pw.palavras)
                       order by pw.parte_id, pw.arquivo_id)
      from public.parte_arquivo_palavras pw
      where pw.parte_id in (select pd.id from parte_dela pd)
        and (pw.arquivo_id is null or pw.arquivo_id in (select ad.id from arquivo_dela ad))
    ), '[]'::jsonb),
    'parciais', coalesce((
      select jsonb_agg(
        case when pc.id in (select pd.parcial_id from parte_dela pd where pd.parcial_id is not null)
          then jsonb_build_object(
            'id', pc.id, 'job_id', pc.job_id, 'item_id', pc.item_id, 'arquivo_id', pc.arquivo_id, 'numero', pc.numero,
            'pagina_de', pc.pagina_de, 'pagina_ate', pc.pagina_ate)
          else jsonb_build_object(
            'id', pc.id, 'job_id', pc.job_id, 'item_id', pc.item_id, 'arquivo_id', pc.arquivo_id, 'numero', pc.numero)
        end
        order by pc.numero, pc.id)
      from public.job_parciais pc where pc.job_id = j.id
    ), '[]'::jsonb)
  )
  from public.jobs j
  join public.orcamentos o on o.id = j.orcamento_id
  join public.clientes c on c.id = o.cliente_id
  where j.id = p_job_id
$$;

comment on function public.job_cortado_para_executor(uuid, uuid) is
  'T-124 (interna): o job recortado para a pessoa: sem prazo ao cliente nem pedido de compra; partes dos outros só '
  'com apelido outro-N e marcas; arquivos e serviços que não são dela sem nome, páginas e palavras; totais do serviço (palavras, páginas) só quando todos os arquivos dele são dela; imagens do serviço sempre; sem valores.';

revoke all on function public.job_cortado_para_executor(uuid, uuid) from public, anon, authenticated, service_role;

-- 4. Tirar do job ------------------------------------------------------------------------------------------------------------

-- 4a. Os serviços que saem junto (interna): a outra etapa da versão dupla, os "+ idioma" de origem e os seguintes "mesmo
-- arquivo", só os do job (p_do_job), até não entrar mais nenhum. A mesma conta de itensQueSaemJunto (domínio).
create function public.retirada_itens_junto(p_orcamento_id uuid, p_do_job uuid[], p_ids uuid[]) returns uuid[]
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_saem     uuid[] := coalesce(p_ids, '{}');
  v_mudou    boolean := true;
  v_anterior uuid;
  r          record;
begin
  while v_mudou loop
    v_mudou := false;
    v_anterior := null;
    for r in
      select i.id, i.dupla_grupo, i.item_origem_de_id, i.mesmo_arquivo_anterior
      from public.orcamento_itens i join public.orcamento_opcoes o on o.id = i.opcao_id
      where o.orcamento_id = p_orcamento_id
      order by o.numero, i.ordem, i.id
    loop
      if not (r.id = any (v_saem)) and r.id = any (coalesce(p_do_job, '{}')) and (
           (r.dupla_grupo is not null and exists (
              select 1 from public.orcamento_itens x where x.id = any (v_saem) and x.dupla_grupo = r.dupla_grupo))
           or (r.item_origem_de_id is not null and r.item_origem_de_id = any (v_saem))
           or (r.mesmo_arquivo_anterior and v_anterior is not null and v_anterior = any (v_saem))) then
        v_saem := v_saem || r.id;
        v_mudou := true;
      end if;
      v_anterior := r.id;
    end loop;
  end loop;
  return array(select distinct u from unnest(v_saem) as u);
end $$;

revoke all on function public.retirada_itens_junto(uuid, uuid[], uuid[]) from public, anon, authenticated, service_role;

-- 4b. Descrição do que sai (interna), montada antes de apagar: "Doc. 03 · contrato.pdf · Serviço 1 · Tradução
-- juramentada EN>PT", "Idioma ES · Serviço 2 · Tradução simples EN>ES, FR" ou "Serviço 1 · Revisão PT".
create function public.retirada_descricao(p_alvo public.alvo_retirada, p_id uuid) returns text
language sql stable security definer set search_path = public, pg_temp as $$
  with item as (
    select i.id, i.ordem, i.servico, i.idioma_origem
    from public.orcamento_itens i
    where i.id = case p_alvo
      when 'item' then p_id
      when 'destino' then (select d.item_id from public.orcamento_item_destinos d where d.id = p_id)
      else (select a.item_id from public.orcamento_item_arquivos a where a.id = p_id)
    end
  ),
  servico as (
    select concat_ws(' ', format('Serviço %s ·', it.ordem + 1),
      case it.servico
        when 'simples' then 'Tradução simples' when 'juramentada' then 'Tradução juramentada'
        when 'certificada' then 'Tradução certificada' when 'revisao' then 'Revisão' when 'video' then 'Vídeo'
        when 'transcricao' then 'Transcrição' when 'interpretacao' then 'Interpretação'
        when 'apostilamento' then 'Apostilamento' else it.servico::text
      end,
      upper(it.idioma_origem) || coalesce('>' || (
        select string_agg(upper(d.idioma_destino), ', ' order by d.ordem, d.id)
        from public.orcamento_item_destinos d where d.item_id = it.id and d.idioma_destino is not null), '')) as texto
    from item it
  )
  select case p_alvo
    when 'item' then (select s.texto from servico s)
    when 'destino' then (
      select concat_ws(' · ', 'Idioma ' || coalesce(upper(d.idioma_destino), 'sem idioma'), (select s.texto from servico s))
      from public.orcamento_item_destinos d where d.id = p_id)
    else (
      select concat_ws(' · ', format('Doc. %s', lpad(x.n::text, 2, '0')), coalesce(nullif(btrim(x.nome), ''), 'sem nome'),
                       (select s.texto from servico s))
      from (select a.id, a.nome, row_number() over (order by a.ordem, a.id) as n
            from public.orcamento_item_arquivos a where a.item_id = (select it.id from item it)) x
      where x.id = p_id)
  end
$$;

revoke all on function public.retirada_descricao(public.alvo_retirada, uuid) from public, anon, authenticated, service_role;

-- 4c. retirar_do_job ---------------------------------------------------------------------------------------------------------
-- p_alvos: [{alvo: 'arquivo'|'destino'|'item', id}] (o que a pessoa escolheu tirar).
-- p_pedido: o envio inteiro do pedido sem as linhas que saem, com os totais recalculados (retiradaDoPedido + paraEnvio).
-- p_valor_para: o valor do job depois que o cliente aprovar (retiradaDoPedido.valorPara): >= 0, até 2 casas; trabalho
--   sem cobrança, só 0.
-- p_motivo: obrigatório quando alguém já começou (só a coordenação tira; M5).
-- p_orcamento_versao: a versão do pedido quando a tela abriu (PT409 se mudou). p_job_versao: a do job, opcional.
-- Devolve {mudanca_id, situacao, valor_para, etapas_removidas, avisos_criados, orcamento_atualizado_em,
-- job_atualizado_em}.
--
-- O que sai é calculado AQUI, a partir do pedido atual (a mesma conta de juntarOQueSai e classificarRetirada; revisão 2
-- do PR A, item 1: o último serviço olha o pedido atual, não a cópia). O pedido enviado precisa tirar exatamente isso:
-- nem uma linha a mais, nem a menos; no serviço que perdeu arquivo, só as palavras, a quantidade de arquivos e a
-- duração dos vídeos podem mudar, e só pela conta do sistema (revisão B2 (2), item 1). Nada mais muda no pedido
-- (orcamento_gravar, modo retirada).

create function public.retirar_do_job(
  p_job_id uuid,
  p_alvos jsonb,
  p_pedido jsonb,
  p_valor_para numeric,
  p_motivo text,
  p_orcamento_versao timestamptz,
  p_job_versao timestamptz default null
) returns jsonb
language plpgsql security definer set search_path = public, pg_temp set lock_timeout = '5s' as $$
declare
  v_eu         uuid := public.pessoa_atual_id();
  v_motivo     text := nullif(btrim(coalesce(p_motivo, ''), E' \t\r\n'), '');
  v_orc_id     uuid;
  v_orc        public.orcamentos;
  v_job        public.jobs;
  v_mud        public.job_mudancas;
  v_cab        public.orcamentos;
  v_alvos      jsonb;
  v_valor_de   numeric;
  v_do_job     uuid[];
  v_itens      uuid[] := '{}';
  v_destinos   uuid[] := '{}';
  v_arquivos   uuid[] := '{}';
  v_inteiros   uuid[];
  v_item       uuid;
  v_mudou      boolean;
  v_est        jsonb;
  v_fatos      jsonb;
  v_bloqueio   text;
  v_classe     public.classe_retirada;
  v_etapas     uuid[];
  v_escopo_i   uuid[];
  v_escopo_d   uuid[];
  v_registro   jsonb := '[]';
  v_arqs_antes jsonb;
  v_antes      jsonb;
  v_depois     jsonb;
  v_soma       bigint;
  v_videos     jsonb;
  v_executores uuid[];
  v_avisos     integer := 0;
  a            record;
  r            record;
begin
  -- 1. Perfil antes de qualquer leitura (M4, M19).
  if v_eu is null or not public.tem_perfil('{coordenacao,comercial}') then
    raise exception 'Só a coordenação e o comercial mudam o pedido do job.' using errcode = '42501';
  end if;

  -- 2. Formato do que sai: [{alvo, id}], ao menos um.
  if p_alvos is null or jsonb_typeof(p_alvos) <> 'array' then
    raise exception 'Dados inválidos (o que sai).';
  end if;
  if jsonb_array_length(p_alvos) = 0 then
    raise exception 'Escolha o que tirar do job.';
  end if;
  begin
    select jsonb_agg(jsonb_build_object('alvo', (e ->> 'alvo')::public.alvo_retirada, 'id', (e ->> 'id')::uuid)
                     order by t.n)
    into v_alvos
    from jsonb_array_elements(p_alvos) with ordinality as t(e, n);
  exception when others then
    raise exception 'Dados inválidos (o que sai).';
  end;
  if exists (select 1 from jsonb_array_elements(v_alvos) e
             where jsonb_typeof(e -> 'alvo') <> 'string' or jsonb_typeof(e -> 'id') <> 'string') then
    raise exception 'Dados inválidos (o que sai).';
  end if;

  -- 3. Trava: orçamento → job → mudança aguardando → partes das etapas do job (C2 da T-63). O job é travado sem
  -- conferir a versão ainda: o segundo clique recebe "já saiu do pedido", não o aviso de versão.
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
  begin
    perform 1 from public.job_etapa_partes p join public.job_etapas e on e.id = p.etapa_id
    where e.job_id = v_job.id for update of p;
  exception when lock_not_available then
    raise exception 'O job está sendo gravado por outra pessoa. Tente de novo.' using errcode = '55P03';
  end;

  -- 4. Só job ativo (as frases de cancelar_job). Stand by não impede.
  if v_job.aprovacao_desfeita_em is not null then
    raise exception 'Este job não está mais ativo.';
  end if;
  if v_job.cancelado_em is not null then
    raise exception 'Este job foi cancelado.';
  end if;
  if v_job.liberado_em is not null then
    raise exception 'Este job já foi liberado ao cliente.';
  end if;

  -- 5. O que sai, alvo a alvo (oQueSai). Os serviços do job são os da cópia que ainda estão no pedido.
  select coalesce(array_agg(i.id), '{}') into v_do_job
  from public.orcamento_itens i join public.orcamento_opcoes o on o.id = i.opcao_id
  where o.orcamento_id = v_orc.id
    and i.id::text in (
      select jsonb_array_elements_text(
        case when jsonb_typeof(v_job.orcamento_aprovado -> 'itens_aprovados') = 'array'
             then v_job.orcamento_aprovado -> 'itens_aprovados' else '[]'::jsonb end));

  for a in
    select (e ->> 'alvo')::public.alvo_retirada as alvo, (e ->> 'id')::uuid as id
    from jsonb_array_elements(v_alvos) with ordinality as t(e, n)
    order by t.n
  loop
    v_item := null;
    if a.alvo = 'item' then
      select i.id into v_item
      from public.orcamento_itens i join public.orcamento_opcoes o on o.id = i.opcao_id
      where i.id = a.id and o.orcamento_id = v_orc.id;
      if v_item is null then
        raise exception 'Este serviço já saiu do pedido.';
      end if;
    elsif a.alvo = 'arquivo' then
      select x.item_id into v_item
      from public.orcamento_item_arquivos x join public.orcamento_itens i on i.id = x.item_id
      join public.orcamento_opcoes o on o.id = i.opcao_id
      where x.id = a.id and o.orcamento_id = v_orc.id;
      if v_item is null then
        raise exception 'Este arquivo já saiu do pedido.';
      end if;
    else
      select x.item_id into v_item
      from public.orcamento_item_destinos x join public.orcamento_itens i on i.id = x.item_id
      join public.orcamento_opcoes o on o.id = i.opcao_id
      where x.id = a.id and o.orcamento_id = v_orc.id;
      if v_item is null then
        raise exception 'Este idioma já saiu do pedido.';
      end if;
    end if;
    if not (v_item = any (v_do_job)) then
      raise exception 'Este serviço não faz parte do job.';
    end if;

    if a.alvo = 'item'
       or (a.alvo = 'arquivo' and (select count(*) from public.orcamento_item_arquivos x where x.item_id = v_item) = 1)
       or (a.alvo = 'destino' and (select count(*) from public.orcamento_item_destinos x where x.item_id = v_item) = 1) then
      -- Serviço inteiro (arquivo único ou idioma único do serviço = tirar o serviço).
      v_itens := v_itens || public.retirada_itens_junto(v_orc.id, v_do_job, array[v_item]);
    elsif a.alvo = 'arquivo' then
      v_arquivos := v_arquivos || a.id;
    else
      -- Idioma: sai também dos "+ idioma" de origem (o mesmo idioma); o filho que só tinha esse idioma sai inteiro.
      v_destinos := v_destinos || a.id;
      v_inteiros := '{}';
      for r in
        select f.id as filho,
               (select count(*) from public.orcamento_item_destinos d2 where d2.item_id = f.id) as qtd,
               (select d2.id from public.orcamento_item_destinos d2
                where d2.item_id = f.id
                  and d2.idioma_destino = (select d.idioma_destino from public.orcamento_item_destinos d where d.id = a.id)
                order by d2.ordem, d2.id limit 1) as igual
        from public.orcamento_itens f
        where f.item_origem_de_id = v_item and f.id = any (v_do_job)
      loop
        continue when r.igual is null;
        if r.qtd = 1 then
          v_inteiros := v_inteiros || r.filho;
        else
          v_destinos := v_destinos || r.igual;
        end if;
      end loop;
      if cardinality(v_inteiros) > 0 then
        v_itens := v_itens || public.retirada_itens_junto(v_orc.id, v_do_job, v_inteiros);
      end if;
    end if;
  end loop;

  -- 6. Versões: a do pedido (obrigatória) e a do job (quando a tela manda).
  if p_orcamento_versao is null then
    raise exception 'Dados inválidos (versão do pedido).';
  end if;
  if p_orcamento_versao is distinct from v_orc.atualizado_em then
    raise exception 'O pedido mudou depois que você abriu: feche e abra de novo.' using errcode = 'PT409';
  end if;
  if p_job_versao is not null and p_job_versao is distinct from v_job.atualizado_em then
    raise exception 'Este job foi alterado por outra pessoa. Feche e abra de novo.' using errcode = 'PT409';
  end if;

  -- 7. Proposta guardada aguardando o cliente: tirar agora deixaria a proposta trazer de volta o que saiu (provisório).
  if v_mud.id is not null and v_mud.proposta is not null then
    raise exception 'Há arquivos a mais aguardando o cliente: marque ''Cliente aprovou'' ou descarte a mudança antes de tirar.';
  end if;

  -- 8. Valor (M17, M18): só reais, >= 0, até 2 casas; sem cobrança, só zero.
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

  -- 9. Junta (juntarOQueSai): o serviço que ficaria sem nenhum arquivo ou sem nenhum idioma sai inteiro; depois, precisa
  -- sobrar algum serviço do job no pedido.
  v_mudou := true;
  while v_mudou loop
    v_mudou := false;
    for r in
      select i.id
      from public.orcamento_itens i join public.orcamento_opcoes o on o.id = i.opcao_id
      where o.orcamento_id = v_orc.id and i.id = any (v_do_job)
      order by o.numero, i.ordem, i.id
    loop
      continue when r.id = any (v_itens);
      if (exists (select 1 from public.orcamento_item_arquivos x where x.item_id = r.id)
          and not exists (select 1 from public.orcamento_item_arquivos x
                          where x.item_id = r.id and not (x.id = any (v_arquivos))))
         or (exists (select 1 from public.orcamento_item_destinos x where x.item_id = r.id)
             and not exists (select 1 from public.orcamento_item_destinos x
                             where x.item_id = r.id and not (x.id = any (v_destinos)))) then
        v_itens := v_itens || public.retirada_itens_junto(v_orc.id, v_do_job, array[r.id]);
        v_mudou := true;
      end if;
    end loop;
  end loop;
  v_itens := array(select distinct u from unnest(v_itens) as u);
  if not exists (select 1 from unnest(v_do_job) as u where not (u = any (v_itens))) then
    raise exception 'Para tirar tudo, cancele o job.';
  end if;
  v_destinos := array(select distinct d.id from public.orcamento_item_destinos d
                      where d.id = any (v_destinos) and not (d.item_id = any (v_itens)));
  v_arquivos := array(select distinct x.id from public.orcamento_item_arquivos x
                      where x.id = any (v_arquivos) and not (x.item_id = any (v_itens)));

  -- 10. Classifica (classificarRetirada) pelos fatos do trabalho de estrutura_do_job_para_mudanca: bloqueado sempre
  -- recusa; começado só a coordenação, com motivo (podeRetirar).
  v_est := public.estrutura_do_job_para_mudanca(v_job.id);
  select coalesce(jsonb_agg(f.fato), '[]'::jsonb) into v_fatos
  from (
    select it.v as fato from jsonb_array_elements(v_est -> 'itens') as it(v)
    where (it.v ->> 'id')::uuid = any (v_itens)
    union all
    select d.v from jsonb_array_elements(v_est -> 'itens') as it(v), jsonb_array_elements(it.v -> 'destinos') as d(v)
    where (d.v ->> 'id')::uuid = any (v_destinos)
    union all
    select x.v from jsonb_array_elements(v_est -> 'itens') as it(v), jsonb_array_elements(it.v -> 'arquivos') as x(v)
    where (x.v ->> 'id')::uuid = any (v_arquivos)
  ) f;
  v_bloqueio := case
    when exists (select 1 from jsonb_array_elements(v_fatos) f where f -> 'concluido' = 'true'::jsonb)
      then 'Este trabalho já foi concluído: por enquanto, não sai pelo sistema.'
    when exists (select 1 from jsonb_array_elements(v_fatos) f where f -> 'tem_custo_pago' = 'true'::jsonb)
      then 'Este trabalho já foi pago ao fornecedor: não sai pelo sistema.'
    when exists (select 1 from jsonb_array_elements(v_fatos) f where f -> 'tem_custo_registrado' = 'true'::jsonb)
      then 'Este serviço já tem custo registrado: não sai pelo sistema.'
    when exists (select 1 from jsonb_array_elements(v_fatos) f where f -> 'tem_tj_ativo' = 'true'::jsonb)
      then 'Este serviço já tem TJ preenchido: não sai pelo sistema.'
    when exists (select 1 from jsonb_array_elements(v_fatos) f where f -> 'unico_da_parte' = 'true'::jsonb)
      then 'Este arquivo é o único de uma parte da divisão por arquivo: mude a divisão antes de tirá-lo.'
    when exists (select 1 from jsonb_array_elements(v_fatos) f where f -> 'tem_parcial_viva' = 'true'::jsonb)
      then 'Este arquivo tem entrega parcial numa etapa em andamento: não pode sair do pedido.'
  end;
  if v_bloqueio is not null then
    raise exception '%', v_bloqueio;
  end if;
  v_classe := case when exists (select 1 from jsonb_array_elements(v_fatos) f where f -> 'comecado' = 'true'::jsonb)
                   then 'comecada' else 'livre' end;
  if v_classe = 'comecada' then
    if not public.eh_coordenacao() then
      raise exception 'Este trabalho já foi começado: peça à coordenação.';
    end if;
    if v_motivo is null then
      raise exception 'Informe o motivo: este trabalho já foi começado.';
    end if;
  end if;

  -- 11. M13 (provisório, pergunta 1): mudar o valor de job com nota ou recebimento em vigor é recusado antes de tirar
  -- (senão a etapa sairia, o "Cliente aprovou" seria recusado e a liberação ficaria travada).
  if p_valor_para <> v_valor_de and (
       exists (select 1 from public.documento_fiscal_jobs v join public.documentos_fiscais d on d.id = v.documento_fiscal_id
               where v.job_id = v_job.id and d.estornado_em is null)
       or exists (select 1 from public.recebimentos rc where rc.job_id = v_job.id and rc.estornado_em is null)) then
    raise exception 'Este job já tem nota emitida ou pagamento registrado. Por enquanto, a mudança de valor desse job não é feita pelo sistema: fale com o financeiro.';
  end if;

  -- 12. O pedido enviado é deste job.
  if p_pedido is null or jsonb_typeof(p_pedido) <> 'object' then
    raise exception 'Dados inválidos (pedido).';
  end if;
  begin
    v_cab := jsonb_populate_record(null::public.orcamentos, p_pedido);
  exception when others then
    raise exception 'Dados inválidos (pedido).';
  end;
  if v_cab.id is distinct from v_orc.id then
    raise exception 'Dados inválidos (o pedido não é deste job).';
  end if;

  -- 13. Antes de apagar: as etapas vivas que só existiam pelo que sai (serviço: todas as dele; idioma: as do idioma;
  -- arquivo: nenhuma, a etapa segue com os outros arquivos), a descrição e as etapas de cada alvo, e a ordem dos
  -- arquivos de cada serviço (para a duração dos vídeos).
  select coalesce(array_agg(e.id order by e.ordem), '{}') into v_etapas
  from public.job_etapas e
  where e.job_id = v_job.id and e.removida_em is null and e.desfeita_em is null
    and (e.item_id = any (v_itens) or e.destino_id = any (v_destinos));

  for a in
    select y.alvo, y.id
    from (select distinct on (x.id) x.alvo, x.id, x.n
          from (select (e ->> 'alvo')::public.alvo_retirada as alvo, (e ->> 'id')::uuid as id, t.n
                from jsonb_array_elements(v_alvos) with ordinality as t(e, n)) x
          order by x.id, x.n) y
    order by y.n
  loop
    v_item := case a.alvo
      when 'item' then a.id
      when 'destino' then (select d.item_id from public.orcamento_item_destinos d where d.id = a.id)
      else (select x.item_id from public.orcamento_item_arquivos x where x.id = a.id)
    end;
    v_escopo_i := '{}';
    v_escopo_d := '{}';
    if v_item = any (v_itens) then
      v_escopo_i := public.retirada_itens_junto(v_orc.id, v_do_job, array[v_item]);
    elsif a.alvo = 'destino' then
      v_escopo_d := array[a.id] || array(
        select d2.id from public.orcamento_item_destinos d2 join public.orcamento_itens f on f.id = d2.item_id
        where f.item_origem_de_id = v_item and d2.id = any (v_destinos)
          and d2.idioma_destino = (select d.idioma_destino from public.orcamento_item_destinos d where d.id = a.id));
      v_escopo_i := array(select f.id from public.orcamento_itens f
                          where f.item_origem_de_id = v_item and f.id = any (v_itens));
      if cardinality(v_escopo_i) > 0 then
        v_escopo_i := public.retirada_itens_junto(v_orc.id, v_do_job, v_escopo_i);
      end if;
    end if;
    v_registro := v_registro || jsonb_build_array(jsonb_build_object(
      'alvo', a.alvo, 'id', a.id, 'descricao', public.retirada_descricao(a.alvo, a.id),
      'etapas', to_jsonb(array(
        select e.id from public.job_etapas e
        where e.id = any (v_etapas) and (e.item_id = any (v_escopo_i) or e.destino_id = any (v_escopo_d))
        order by e.ordem))));
  end loop;

  select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'item_id', x.item_id, 'n', x.n)), '[]'::jsonb)
  into v_arqs_antes
  from (select a2.id, a2.item_id, row_number() over (partition by a2.item_id order by a2.ordem, a2.id) as n
        from public.orcamento_item_arquivos a2 join public.orcamento_itens i on i.id = a2.item_id
        join public.orcamento_opcoes o on o.id = i.opcao_id
        where o.orcamento_id = v_orc.id) x;

  -- 14. Grava: etapas removidas (nunca apagadas), o pedido sem as linhas (as ligações das etapas removidas, parciais e
  -- arquivos das partes viram nulas pelo on delete set null), conferências, a mudança e o histórico.
  perform set_config('app.contexto', format('retirada: job %s', v_job.numero), true);
  if cardinality(v_etapas) > 0 then
    update public.job_etapas set removida_em = now() where id = any (v_etapas);
  end if;
  v_antes := public.orcamento_retrato(v_orc.id);
  perform public.orcamento_gravar(p_pedido, p_orcamento_versao, 'retirada');
  v_depois := public.orcamento_retrato(v_orc.id);

  -- Saiu exatamente o que sai: o serviço com tudo dele; o idioma com os intérpretes; o arquivo. Nenhuma opção sai.
  if exists (
       select 1
       from (values ('itens'), ('destinos'), ('interpretes'), ('arquivos'), ('extras'), ('eventos'), ('previstas'),
                    ('opcoes')) as tab(nome)
       cross join lateral jsonb_each(v_antes -> tab.nome) l
       where not ((v_depois -> tab.nome) ? l.key)
         and not coalesce(case tab.nome
           when 'itens' then l.key::uuid = any (v_itens)
           when 'destinos' then l.key::uuid = any (v_destinos) or (l.value ->> 'item_id')::uuid = any (v_itens)
           when 'arquivos' then l.key::uuid = any (v_arquivos) or (l.value ->> 'item_id')::uuid = any (v_itens)
           when 'interpretes' then (l.value ->> 'destino_id')::uuid = any (v_destinos)
             or (v_antes -> 'destinos' -> (l.value ->> 'destino_id') ->> 'item_id')::uuid = any (v_itens)
           when 'opcoes' then false
           else (l.value ->> 'item_id')::uuid = any (v_itens)
         end, false))
     or exists (select 1 from unnest(v_itens) as u where (v_depois -> 'itens') ? u::text)
     or exists (select 1 from unnest(v_destinos) as u where (v_depois -> 'destinos') ? u::text)
     or exists (select 1 from unnest(v_arquivos) as u where (v_depois -> 'arquivos') ? u::text) then
    raise exception 'O pedido enviado não confere com o que sai do job: feche e abra de novo.';
  end if;

  -- No serviço que perdeu arquivo: palavras = as de antes ou a soma das palavras dos arquivos que ficaram; quantidade
  -- de arquivos igual; duração dos vídeos = a de antes sem a dos arquivos que saíram (vídeo) ou igual (os demais).
  for r in
    select d.key as id, d.value as depois, v_antes -> 'itens' -> d.key as antes
    from jsonb_each(v_depois -> 'itens') d
    where exists (select 1 from jsonb_array_elements(v_arqs_antes) x
                  where x ->> 'item_id' = d.key and not ((v_depois -> 'arquivos') ? (x ->> 'id')))
  loop
    select sum((x.value ->> 'palavras')::bigint) into v_soma
    from jsonb_each(v_depois -> 'arquivos') x
    where x.value ->> 'item_id' = r.id and x.value ->> 'palavras' is not null;
    select case when r.antes ->> 'servico' = 'video' then coalesce((
             select jsonb_agg(r.antes -> 'videos_duracao_seg' -> ((x ->> 'n')::integer - 1) order by (x ->> 'n')::integer)
             from jsonb_array_elements(v_arqs_antes) x
             where x ->> 'item_id' = r.id and (v_depois -> 'arquivos') ? (x ->> 'id')
               and (x ->> 'n')::integer <= jsonb_array_length(r.antes -> 'videos_duracao_seg')), '[]'::jsonb)
           else r.antes -> 'videos_duracao_seg' end
    into v_videos;
    if ((r.depois -> 'palavras') is distinct from (r.antes -> 'palavras')
        and (r.depois -> 'palavras') is distinct from coalesce(to_jsonb(v_soma), 'null'::jsonb))
       or (r.depois -> 'quantidade_arquivos') is distinct from (r.antes -> 'quantidade_arquivos')
       or (r.depois -> 'videos_duracao_seg') is distinct from v_videos then
      raise exception 'A retirada só tira: as palavras, a quantidade de arquivos e a duração dos vídeos do serviço seguem a conta do sistema.';
    end if;
  end loop;

  -- A mudança aguardando (sem proposta) recebe o valor novo; sem ela, nasce agora.
  if v_mud.id is null then
    insert into public.job_mudancas (job_id, valor_de, valor_para, moeda)
    values (v_job.id, v_valor_de, p_valor_para, 'BRL')
    returning * into v_mud;
  else
    update public.job_mudancas set valor_para = p_valor_para where id = v_mud.id
    returning * into v_mud;
  end if;

  insert into public.job_retiradas (job_id, mudanca_id, alvo, alvo_id, descricao, classe, motivo, etapas_removidas)
  select v_job.id, v_mud.id, (x ->> 'alvo')::public.alvo_retirada, (x ->> 'id')::uuid, x ->> 'descricao', v_classe,
         v_motivo, array(select (y #>> '{}')::uuid from jsonb_array_elements(x -> 'etapas') y)
  from jsonb_array_elements(v_registro) as x;

  -- M8: valor igual ao do job = nada para o cliente aprovar: a mudança já nasce aprovada (sem etapas novas).
  if p_valor_para = v_valor_de then
    perform public.job_aplicar_mudanca(v_mud.id);
    select * into v_mud from public.job_mudancas where id = v_mud.id;
  end if;

  -- 15. Avisos (sem dinheiro): cada executor com parte aberta nas etapas removidas, a coordenação e o comercial, menos
  -- quem tirou.
  select coalesce(array_agg(distinct p.executor_id), '{}') into v_executores
  from public.job_etapa_partes p
  where p.etapa_id = any (v_etapas) and p.executor_id is not null and p.concluida_em is null;
  v_avisos := public.avisar(
    'servico_retirado', p_job_id := v_job.id, p_pessoas := v_executores, p_perfis := '{coordenacao,comercial}',
    p_sem_pessoa := v_eu, p_texto := 'Serviço retirado do job.'
  );

  return jsonb_build_object(
    'mudanca_id', v_mud.id,
    'situacao', v_mud.situacao,
    'valor_para', v_mud.valor_para,
    'etapas_removidas', to_jsonb(v_etapas),
    'avisos_criados', v_avisos,
    'orcamento_atualizado_em', (select o.atualizado_em from public.orcamentos o where o.id = v_orc.id),
    'job_atualizado_em', (select j.atualizado_em from public.jobs j where j.id = v_job.id)
  );
end $$;

comment on function public.retirar_do_job(uuid, jsonb, jsonb, numeric, text, timestamptz, timestamptz) is
  'T-162 B4: tira do pedido aprovado o arquivo, o idioma ou o serviço (com a versão dupla, os "+ idioma" e os seguintes '
  '"mesmo arquivo"). As etapas que só existiam por ele ficam removidas (nunca apagadas), a linha do pedido sai (exceção H '
  'da regra 7; a auditoria guarda), o histórico vai para job_retiradas e o valor só muda no "Cliente aprovou" (M8): a '
  'mudança aguardando nasce ou é atualizada, aprovada na hora quando o valor fica igual. Coordenação e comercial (42501); '
  'começado só a coordenação, com motivo; bloqueado (concluído, custo pago ou registrado, TJ, único da parte, parcial em '
  'uso, último serviço) recusa; nota ou recebimento com valor diferente recusa (M13). Nada financeiro é tocado.';

revoke all on function public.retirar_do_job(uuid, jsonb, jsonb, numeric, text, timestamptz, timestamptz)
  from public, anon, authenticated, service_role;
grant execute on function public.retirar_do_job(uuid, jsonb, jsonb, numeric, text, timestamptz, timestamptz)
  to authenticated;

-- 5. Descartar a mudança (mesma assinatura) --------------------------------------------------------------------------------
-- Igual à de 20261214140000, menos o fim: com retirada e o valor do pedido atual igual ao do job, não há o que o cliente
-- aprovar e a mudança fica aprovada, sem etapas novas (situacaoDepoisDeDescartar; M8; revisão B3, item 4), pelo mesmo
-- caminho da retirada (job_aplicar_mudanca). Senão, como antes: sem retirada, descartada; com retirada, continua
-- aguardando o cliente com o valor recalculado pela tela. Repetir: "Esta mudança já foi descartada." sem gravar.

create or replace function public.descartar_mudanca_do_job(
  p_mudanca_id uuid,
  p_atualizado_em timestamptz,
  p_valor_para numeric default null
) returns jsonb
language plpgsql security definer set search_path = public, pg_temp set lock_timeout = '5s' as $$
declare
  v_eu       uuid := public.pessoa_atual_id();
  v_job_id   uuid;
  v_orc_id   uuid;
  v_job      public.jobs;
  v_mud      public.job_mudancas;
  v_retirada boolean;
begin
  if v_eu is null or not public.tem_perfil('{coordenacao,comercial}') then
    raise exception 'Só a coordenação e o comercial mudam o pedido do job.' using errcode = '42501';
  end if;

  select m.job_id, j.orcamento_id into v_job_id, v_orc_id
  from public.job_mudancas m join public.jobs j on j.id = m.job_id where m.id = p_mudanca_id;
  if v_job_id is null then
    raise exception 'Mudança não encontrada.';
  end if;
  -- Trava: orçamento → job → mudança.
  begin
    perform 1 from public.orcamentos where id = v_orc_id for update;
  exception when lock_not_available then
    raise exception 'O pedido está sendo gravado por outra pessoa. Tente de novo.' using errcode = '55P03';
  end;
  v_job := public.job_travar(v_job_id);
  select * into v_mud from public.job_mudancas where id = p_mudanca_id for update;

  -- Situação antes da versão: o segundo clique recebe a frase, não o aviso de versão.
  if v_mud.situacao = 'descartada' or (v_mud.situacao = 'aguardando' and v_mud.proposta is null) then
    raise exception 'Esta mudança já foi descartada.';
  end if;
  if v_mud.situacao = 'aprovada' then
    raise exception 'Esta mudança já foi aprovada.';
  end if;
  if p_atualizado_em is distinct from v_mud.atualizado_em then
    raise exception 'A mudança foi alterada por outra pessoa. Feche e abra de novo.' using errcode = 'PT409';
  end if;

  v_retirada := exists (select 1 from public.job_retiradas r where r.mudanca_id = v_mud.id);
  perform set_config('app.contexto', format('mudança no pedido descartada: job %s', v_job.numero), true);
  if not v_retirada then
    update public.job_mudancas
    set situacao = 'descartada', descartada_em = now(), descartada_por = v_eu
    where id = v_mud.id
    returning * into v_mud;
  else
    if p_valor_para is null or p_valor_para < 0 or p_valor_para <> round(p_valor_para, 2)
       or p_valor_para >= 1000000000000 then
      raise exception 'Dados inválidos (valor do job sem a mudança).';
    end if;
    if v_job.job_original_id is not null and p_valor_para <> 0 then
      raise exception 'Trabalho sem cobrança: o valor do job fica sempre R$ 0,00.';
    end if;
    update public.job_mudancas
    set proposta = null, orcamento_versao = null, valor_para = p_valor_para
    where id = v_mud.id
    returning * into v_mud;
    -- Com o valor igual ao do job, nada aguarda o cliente: aprovada na hora (a cópia do job é trocada).
    if p_valor_para = v_mud.valor_de then
      perform public.job_aplicar_mudanca(v_mud.id);
      select * into v_mud from public.job_mudancas where id = v_mud.id;
    end if;
  end if;

  return jsonb_build_object('mudanca_id', v_mud.id, 'situacao', v_mud.situacao, 'valor_para', v_mud.valor_para,
    'atualizado_em', v_mud.atualizado_em);
end $$;

comment on function public.descartar_mudanca_do_job(uuid, timestamptz, numeric) is
  'T-162 B3 e B4: descarta a proposta guardada. Sem retirada, a mudança fica descartada; com retirada, continua aguardando '
  'o cliente com o valor recalculado pela tela (p_valor_para), ou fica aprovada quando esse valor é o do job (M8). Não '
  'toca o pedido. Só coordenação e comercial (42501); versão velha PT409; repetir: "Esta mudança já foi descartada." sem '
  'gravar.';

revoke all on function public.descartar_mudanca_do_job(uuid, timestamptz, numeric)
  from public, anon, authenticated, service_role;
grant execute on function public.descartar_mudanca_do_job(uuid, timestamptz, numeric) to authenticated;

-- 6. Guardar a mudança (mesma assinatura) ----------------------------------------------------------------------------------
-- Igual à de 20261214140000, mais duas recusas (revisão B3, itens 1 e 2):
--   a. M13 já ao guardar: a mudança que muda o valor de job com nota emitida ou dinheiro recebido em vigor é recusada
--      (a mesma frase do "Cliente aprovou"; senão a equipe prometeria ao cliente o que o sistema não deixa aprovar).
--   b. Na proposta só entram arquivo, idioma, serviço e preço (M7; docs/03 l. 24): cliente, consultor, coordenador,
--      moeda, "com opções", "opções com os mesmos arquivos" e "mesmo serviço e par" não mudam, e nenhuma linha fora dos
--      serviços do job (as opções que o cliente não escolheu e os serviços delas) muda, entra ou sai. Conferido no
--      retrato do ensaio, com tudo já convertido pela gravação.
-- p_proposta: o envio inteiro do formulário (formato de salvar_orcamento), com o id do orçamento do job.
-- p_valor_para: o valor do job depois que o cliente aprovar, calculado pela tela (valorNovoDoJob; o valor fechado
--   digitado pela equipe vale, T-167): >= 0, até 2 casas; trabalho sem cobrança, só 0 (M17).
-- p_orcamento_versao: a versão do pedido (orcamentos.atualizado_em) quando a tela abriu (PT409 se mudou).
-- p_mudanca_versao: nula para criar; a versão (job_mudancas.atualizado_em) da mudança aguardando para trocar a proposta.
-- Devolve {mudanca_id, atualizado_em}. Nada de aviso.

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
  -- M13 (provisório, pergunta 1) já ao guardar: mudar o valor de job com nota ou recebimento em vigor é recusado.
  if p_valor_para <> v_valor_de and (
       exists (select 1 from public.documento_fiscal_jobs v join public.documentos_fiscais d on d.id = v.documento_fiscal_id
               where v.job_id = v_job.id and d.estornado_em is null)
       or exists (select 1 from public.recebimentos rc where rc.job_id = v_job.id and rc.estornado_em is null)) then
    raise exception 'Este job já tem nota emitida ou pagamento registrado. Por enquanto, a mudança de valor desse job não é feita pelo sistema: fale com o financeiro.';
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
         and (v_depois -> tab.nome -> l.key) is distinct from (v_antes -> tab.nome -> l.key)) then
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
  'T-162 B3 e B4: guarda (ou troca) a proposta de arquivo, idioma ou serviço a mais aguardando o "Cliente aprovou" (M7). '
  'Não toca o pedido nem o job: a proposta é conferida num ensaio de orcamento_gravar (modo mudanca) desfeito na hora. '
  'Recusa: perfil (só coordenação e comercial, 42501), job desfeito, cancelado ou liberado, versão velha do pedido ou da '
  'mudança (PT409), proposta que tira linha, serviço a mais em pedido com opções, nada mudou, mudança de cliente, '
  'responsáveis, moeda, opções ou de linha fora dos serviços do job, cotação sem valor no que entra a mais, valor '
  'inválido, sem cobrança com valor, valor diferente com nota ou recebimento em vigor (M13). Trava orçamento → job → '
  'mudança.';

revoke all on function public.guardar_mudanca_do_job(uuid, jsonb, numeric, timestamptz, timestamptz)
  from public, anon, authenticated, service_role;
grant execute on function public.guardar_mudanca_do_job(uuid, jsonb, numeric, timestamptz, timestamptz) to authenticated;
