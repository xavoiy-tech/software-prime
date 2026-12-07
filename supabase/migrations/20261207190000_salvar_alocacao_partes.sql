-- T-71 (N-39) parte B — salvar_alocacao passa a gravar a divisão das etapas (partes, arquivos de cada parte e
-- parciais PC1, PC2…) junto com a alocação, numa transação só. Regras: AGENTS.md (regras 2, 5 e 7), docs/05
-- "Processo" e "Janela do job", docs/12 §1 e §2, docs/14 §1.10 (exceção F), §3.2 e §6, gestao/tarefas/T-71.md
-- (R9 a R14, D1 a D7, Plano §3).
--
-- Nenhuma tabela, coluna, política ou grant de tabela novos; ninguém ganha delete.
--   salvar_alocacao              recriada com um 4º argumento, p_divisoes jsonb default '{}' (D1). A assinatura de 3
--                                argumentos sai (drop) para não haver duas versões; a chamada de hoje, com p_job_id,
--                                p_etapas e p_partes, continua funcionando igual.
--   conferir_executor_da_parte   (interna, sem execute) a conferência do executor novo da T-70 D6, extraída.
--   avisos.parte_id              passa a "on delete set null" e avisos_protege aceita só essa mudança (D5).
--
-- p_divisoes (formato em mudancasDaAlocacao, src/domain/job/alocacao.ts; chaves exatas; '{}' = nada):
--   parciais: [{chave, item_id, arquivo_id, numero, pagina_de, pagina_ate}]   parciais novas (várias etapas podem
--             apontar a mesma chave); toda parcial nova precisa ser usada.
--   etapas:   [{etapa_id, lidas: [{id, atualizado_em}], partes: [{id|null, executor_id, prazo, prazo_hora, palavras,
--             arquivo_ids, parcial_id|null, parcial_chave|null}]}]; a posição na lista é o número da parte.
--
-- D2 (sem "o último vence"): a etapa com mudança de estrutura vai inteira, com a versão de TODAS as partes lidas.
-- Conjunto de partes ou versão diferente do banco = PT409. Assim o executor que iniciou, ou outra aba que dividiu,
-- no meio do caminho derruba a gravação da coordenação (e vice-versa: depois dela a versão da parte mudou).
--
-- D4 (confirmada pelo desenvolvedor em 07/12/2026; exceção F à regra 7 em docs/14 §1.10): parte que sai da lista
-- é APAGADA, mas só se nunca foi trabalhada: sem início, sem conclusão, sem palavras contadas, sem evento de
-- trabalho, sem palavras por arquivo e sem histórico de prazo. As linhas de parte_arquivos trocadas também se apagam.
-- A auditoria guarda a linha inteira (auditar() em delete grava todas as colunas). job_parciais nunca se apaga.
--
-- R9 (andamento não se perde): com alguma parte iniciada ou concluída, a etapa não aceita parte nova, e a parte
-- iniciada ou concluída precisa continuar, com os mesmos arquivos e a mesma parcial. Executor, prazo, hora, palavras
-- previstas e ordem podem mudar; parte não começada pode sair.
--
-- R13: a "revisão em paralelo" que passa a verdadeira precisa de uma TRD viva antes, no mesmo item e destino.

-- 1. Avisos de parte apagada (D5) ---------------------------------------------------------------------------------
-- Um aviso de prioridade (ou o futuro "disponível", T-80) numa parte não começada não pode impedir que ela saia: o
-- aviso fica, sem a parte.

alter table public.avisos
  drop constraint avisos_parte_id_fkey,
  add constraint avisos_parte_id_fkey foreign key (parte_id)
    references public.job_etapa_partes (id) on delete set null;

create or replace function public.avisos_protege() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  if tg_op <> 'UPDATE' then
    raise exception 'Um aviso não pode ser apagado.';
  end if;
  -- T-71 D5: a parte do aviso foi apagada (on delete set null). Só parte_id muda, e só para nulo.
  if old.parte_id is not null and new.parte_id is null
     and to_jsonb(new) - 'parte_id' is not distinct from to_jsonb(old) - 'parte_id'
     and not exists (select 1 from public.job_etapa_partes p where p.id = old.parte_id) then
    return new;
  end if;
  if new.lido_em is null or old.lido_em is not null then
    raise exception 'Um aviso só pode ser marcado como lido, uma vez.';
  end if;
  if to_jsonb(new) - 'lido_em' is distinct from to_jsonb(old) - 'lido_em' then
    raise exception 'Um aviso não pode ser alterado depois de criado; só marcado como lido.';
  end if;
  return new;
end $$;

-- 2. Conferência do executor novo (T-70 D6), interna -----------------------------------------------------------------
-- Pessoa ativa e capaz: interno não administrativo, com capacidade ativa na etapa (ou etapa de "qualquer executor"),
-- nunca na assinatura; externo só na TRD, na assinatura se for juramentado, ou se for o fornecedor cotado do destino.
-- A FIN do revisor (executor igual ao principal da REV marcada "o revisor também finaliza") não é conferida: a
-- escolha é a da REV. Chamada depois das gravações, na mesma transação. Parte sem executor: nada a conferir.

create function public.conferir_executor_da_parte(p_parte_id uuid) returns void
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  r record;
begin
  select p.id, p.executor_id, e.id as etapa_id, e.job_id, e.etapa_cod, e.destino_id, t.regra_executor,
         pe.tipo, pe.ativo, coalesce(f.administrativa, false) as adm, coalesce(ex.juramentado, false) as juramentado
  into r
  from public.job_etapa_partes p
  join public.job_etapas e on e.id = p.etapa_id
  join public.tipos_etapa t on t.codigo = e.etapa_cod
  join public.pessoas pe on pe.id = p.executor_id
  left join public.funcoes f on f.nome = pe.funcao
  left join public.externos ex on ex.pessoa_id = pe.id
  where p.id = p_parte_id;
  if not found then
    return;
  end if;
  if r.etapa_cod = 'FIN' and exists (
    select 1 from public.job_etapas rv
    where rv.job_id = r.job_id and rv.etapa_cod = 'REV' and rv.revisor_finaliza
      and rv.removida_em is null and rv.desfeita_em is null
      and public.fin_do_revisor(rv.id) = r.etapa_id
      and public.executor_principal_da_etapa(rv.id) = r.executor_id
  ) then
    return;
  end if;
  if not r.ativo then
    raise exception 'Este executor não está mais ativo.';
  end if;
  if r.tipo = 'INT' then
    if r.adm then
      raise exception 'Função administrativa não recebe etapas.';
    end if;
    if r.regra_executor = 'juramentado_do_par'
       or (r.regra_executor = 'capacidade' and not exists (
             select 1 from public.pessoa_capacidades c
             where c.pessoa_id = r.executor_id and c.etapa_cod = r.etapa_cod and c.ativo
           )) then
      raise exception 'Essa pessoa não faz a etapa %.', r.etapa_cod;
    end if;
  elsif not (
    r.etapa_cod = 'TRD'
    or (r.regra_executor = 'juramentado_do_par' and r.juramentado)
    or exists (
      select 1 from public.orcamento_item_destinos d where d.id = r.destino_id and d.fornecedor_id = r.executor_id
    )
  ) then
    raise exception 'Essa pessoa não faz a etapa %.', r.etapa_cod;
  end if;
end $$;

comment on function public.conferir_executor_da_parte(uuid) is
  'T-71 (interna; antes dentro de salvar_alocacao, T-70 D6): recusa executor inativo ou incapaz para a etapa da '
  'parte; a FIN do revisor segue o executor da REV marcada.';

revoke all on function public.conferir_executor_da_parte(uuid) from public, anon, authenticated, service_role;

-- 3. salvar_alocacao com a divisão (D1) ----------------------------------------------------------------------------

drop function public.salvar_alocacao(uuid, jsonb, jsonb);

create function public.salvar_alocacao(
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
                              where pa.parte_id = q.id), '{}')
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
                     where pa.parte_id = f.id and (pa.arquivo_id is null or pa.arquivo_id <> all (v_arqs))
                   )
                   or exists (
                     select 1 from unnest(v_arqs) a
                     where not exists (select 1 from public.parte_arquivos pa where pa.parte_id = f.id and pa.arquivo_id = a)
                   );
        if v_mudou then
          delete from public.parte_arquivos pa
          where pa.parte_id = f.id and (pa.arquivo_id is null or pa.arquivo_id <> all (v_arqs));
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
