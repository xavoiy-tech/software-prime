-- T-181 (PR A) — Desfazer a conclusão por engano (rodada 5, resposta 26 da Fernanda). Regras: gestao/tarefas/T-181.md
-- (R1 a R11), AGENTS.md (3, 5, 7 e 10), docs/05 "Desfazer a conclusão" e docs/14 (§3.2, §4.13, §11).
--
--   configuracao_empresa.janela_desfazer_conclusao_s   a duração, em segundos, em que o executor desfaz a própria
--                                                      conclusão (padrão 60; de 10 a 600). Fora do grant de update:
--                                                      só salvar_janela_desfazer_conclusao grava (coordenação).
--   salvar_janela_desfazer_conclusao                   nova: muda a duração, com a versão lida ao abrir e o "de → para"
--                                                      na auditoria.
--   segundos_para_desfazer_conclusao                   nova: a duração, para coordenação e executor (o executor não lê
--                                                      configuracao_empresa).
--   partes_fin_juntas, parte_seguinte_ja_comecou       internas (sem execute): o que o desfazer confere antes de gravar.
--   desfazer_conclusao                                 nova: o executor desfaz a própria conclusão dentro da duração; a
--                                                      coordenação, a qualquer momento. Nunca com efeito já acontecido.
--
-- Nenhuma tabela nova, nenhuma política nova e nada se apaga (AGENTS.md 7): a parte volta a "aberta" como em reabrir_parte
-- (T-72, D3), o evento `reabrir` e a auditoria da parte guardam quem fez e quando. reabrir_parte e salvar_conclusoes não mudam.
--
-- Espelho do domínio (src/domain/job/desfazerConclusao.ts; mudar um exige mudar o outro):
--   quemPodeDesfazer       → o passo 4 de desfazer_conclusao (dono da conclusão e janela)
--   bloqueiosDoDesfazer    → os passos 3 e 5 (com erros, pagamento, etapa seguinte, nota, aprovação marcada)
--   MSG_*                  → as mesmas frases desta função
--   PERFIS_DO_TRABALHO     → desfazer_conclusao (coordenação e executor)

-- 1. A duração -------------------------------------------------------------------------------------------------------------

alter table public.configuracao_empresa
  add column janela_desfazer_conclusao_s smallint not null default 60
    constraint configuracao_empresa_janela_desfazer check (janela_desfazer_conclusao_s between 10 and 600);

comment on column public.configuracao_empresa.janela_desfazer_conclusao_s is
  'T-181: segundos, contados de concluida_em, em que o executor desfaz a própria conclusão (de 10 a 600; padrão 60). A '
  'coordenação desfaz a qualquer momento. Grava só salvar_janela_desfazer_conclusao (coordenação).';

-- Sem privilégio de update na coluna: o app não a grava direto (o grant por coluna da tabela não a inclui).

-- 2. salvar_janela_desfazer_conclusao ---------------------------------------------------------------------------------------
-- p_segundos  a duração nova.
-- p_anterior  a que a tela mostrava ao abrir; diferente da gravada = PT409 (outra pessoa mudou antes).
-- Igual à gravada não grava (nada na auditoria). A auditoria da tabela é sem valores (CNPJ e Pix): o contexto leva o
-- "de → para", que não é dado sensível.

create function public.salvar_janela_desfazer_conclusao(p_segundos smallint, p_anterior smallint)
returns smallint
language plpgsql security definer set search_path = public, pg_temp set lock_timeout = '5s' as $$
declare
  v_atual smallint;
begin
  if public.pessoa_atual_id() is null or not public.eh_coordenacao() then
    raise exception 'Só a coordenação muda o tempo para desfazer uma conclusão.' using errcode = '42501';
  end if;
  if p_segundos is null then
    raise exception 'Informe o tempo para desfazer, em segundos.';
  end if;
  if p_segundos < 10 or p_segundos > 600 then
    raise exception 'O tempo para desfazer vai de 10 segundos a 10 minutos (600 segundos).';
  end if;

  select janela_desfazer_conclusao_s into v_atual from public.configuracao_empresa where id for update;
  if not found then
    raise exception 'A configuração da empresa não foi encontrada.';
  end if;
  if p_anterior is distinct from v_atual then
    raise exception 'O tempo foi alterado por outra pessoa. Feche e abra de novo.' using errcode = 'PT409';
  end if;

  if p_segundos <> v_atual then
    perform set_config('app.contexto',
      format('tempo para desfazer conclusão: %s s → %s s', v_atual, p_segundos), true);
    update public.configuracao_empresa set janela_desfazer_conclusao_s = p_segundos where id;
  end if;
  return p_segundos;
end $$;

comment on function public.salvar_janela_desfazer_conclusao(smallint, smallint) is
  'T-181 (R2): muda os segundos em que o executor desfaz a própria conclusão (10 a 600). Só a coordenação; '
  'p_anterior diferente do gravado = PT409; igual ao gravado não grava. Devolve o valor gravado.';

revoke all on function public.salvar_janela_desfazer_conclusao(smallint, smallint)
  from public, anon, authenticated, service_role;
grant execute on function public.salvar_janela_desfazer_conclusao(smallint, smallint) to authenticated;

-- 3. segundos_para_desfazer_conclusao ---------------------------------------------------------------------------------------
-- O executor não lê configuracao_empresa (a política só deixa coordenação, comercial e financeiro): recebe só o número.

create function public.segundos_para_desfazer_conclusao() returns integer
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if public.pessoa_atual_id() is null or not public.tem_perfil('{coordenacao,executor}') then
    raise exception 'Você não tem permissão para ver o tempo de desfazer a conclusão.' using errcode = '42501';
  end if;
  return (select janela_desfazer_conclusao_s::integer from public.configuracao_empresa where id);
end $$;

comment on function public.segundos_para_desfazer_conclusao() is
  'T-181 (R2): os segundos que o executor tem para desfazer a própria conclusão. Coordenação e executor; só o número.';

revoke all on function public.segundos_para_desfazer_conclusao() from public, anon, authenticated, service_role;
grant execute on function public.segundos_para_desfazer_conclusao() to authenticated;

-- 4. Internas ---------------------------------------------------------------------------------------------------------------

-- A FIN que a REV concluiu junto (R5): a parte é de uma REV "o revisor também finaliza" e as partes da FIN do mesmo item
-- têm a mesma conclusão (mesmo instante e mesma pessoa: concluir_parte usa now() na mesma transação). Vazio = nenhuma.
create function public.partes_fin_juntas(p_parte_id uuid) returns uuid[]
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_parte public.job_etapa_partes;
  v_etapa public.job_etapas;
  v_fin   uuid;
begin
  select * into v_parte from public.job_etapa_partes where id = p_parte_id;
  if v_parte.concluida_em is null then
    return '{}';
  end if;
  select * into v_etapa from public.job_etapas where id = v_parte.etapa_id;
  if v_etapa.etapa_cod <> 'REV' or not v_etapa.revisor_finaliza then
    return '{}';
  end if;
  v_fin := public.fin_do_revisor(v_etapa.id);
  if v_fin is null then
    return '{}';
  end if;
  return coalesce((
    select array_agg(p.id order by p.numero) from public.job_etapa_partes p
    where p.etapa_id = v_fin and p.concluida_em = v_parte.concluida_em
      and p.concluida_por is not distinct from v_parte.concluida_por
  ), '{}');
end $$;

comment on function public.partes_fin_juntas(uuid) is
  'T-181 R5 (interna): partes da FIN que foram concluídas junto com esta parte de REV (mesmo instante e mesma pessoa).';

-- A sigla da primeira etapa seguinte que já tem parte iniciada ou concluída; nulo = nada começou depois (R3). "Seguinte" =
-- etapa viva (nem removida nem desfeita) da mesma cadeia e de ordem maior; no mesmo serviço, o destino da seguinte é o
-- mesmo (a preparação, sem destino, vale para todos). Com arquivos na parte, só conta a parte seguinte que cobre algum
-- dos mesmos arquivos (ou que não tem arquivos, e cobre o serviço todo): o trabalho flui por documento (docs/05 "Avanço das
-- etapas"). Sem arquivos na parte, qualquer parte da etapa seguinte conta. A FIN concluída junto (R5) não conta.
create function public.parte_seguinte_ja_comecou(p_parte_id uuid) returns text
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_parte     public.job_etapa_partes;
  v_etapa     public.job_etapas;
  v_tem_arqs  boolean;
  v_juntas    uuid[] := public.partes_fin_juntas(p_parte_id);
  v_sigla     text;
begin
  select * into v_parte from public.job_etapa_partes where id = p_parte_id;
  select * into v_etapa from public.job_etapas where id = v_parte.etapa_id;
  v_tem_arqs := exists (
    select 1 from public.parte_arquivos pa where pa.parte_id = p_parte_id and pa.arquivo_id is not null
  );

  select e.etapa_cod into v_sigla
  from public.job_etapas e
  join public.job_etapa_partes q on q.etapa_id = e.id
  where e.job_id = v_etapa.job_id
    and e.cadeia = v_etapa.cadeia
    and e.ordem > v_etapa.ordem
    and e.removida_em is null and e.desfeita_em is null
    and (q.iniciada_em is not null or q.concluida_em is not null)
    and not (q.id = any (v_juntas))
    and not (e.item_id is not distinct from v_etapa.item_id
             and v_etapa.destino_id is not null and e.destino_id is not null and e.destino_id <> v_etapa.destino_id)
    and (
      not v_tem_arqs
      or not exists (select 1 from public.parte_arquivos qa where qa.parte_id = q.id and qa.arquivo_id is not null)
      or exists (
        select 1 from public.parte_arquivos qa
        join public.parte_arquivos pa on pa.arquivo_id = qa.arquivo_id and pa.parte_id = p_parte_id
        where qa.parte_id = q.id
      )
    )
  order by e.ordem, q.numero
  limit 1;
  return v_sigla;
end $$;

comment on function public.parte_seguinte_ja_comecou(uuid) is
  'T-181 R3 (interna): sigla da primeira etapa seguinte (mesma cadeia, viva) com parte iniciada ou concluída, olhando só as '
  'partes que cobrem os mesmos arquivos; a FIN concluída junto não conta. Nulo = nada começou depois.';

revoke all on function public.partes_fin_juntas(uuid) from public, anon, authenticated, service_role;
revoke all on function public.parte_seguinte_ja_comecou(uuid) from public, anon, authenticated, service_role;

-- 5. desfazer_conclusao -----------------------------------------------------------------------------------------------------
-- Ordem das conferências (a primeira que falha responde):
--   1. perfil: coordenação e executor (42501);
--   2. parte_para_trabalho: dono (executor só a sua), trava o job e a parte, recusa job desfeito, cancelado ou liberado e
--      etapa removida; parte que não está concluída volta sem gravar (clique repetido); versão (PT409);
--   3. job com nota emitida em vigor; etapa concluída "com erros" (é o "Desfazer correção");
--   4. executor: só a conclusão que ele mesmo fez e dentro da duração de Configurações, contada de concluida_em;
--   5. efeitos já acontecidos: pagamento ao fornecedor em vigor (inclusive o da FIN concluída junto), etapa seguinte
--      iniciada ou concluída, aprovação do pagamento marcada pelo consultor (o executor não desfaz; a coordenação, sim,
--      e a marcação é zerada junto).
-- Grava como reabrir_parte (T-72, D3), mais a FIN concluída junto (R5), o evento `reabrir` de cada uma, o "disponível para
-- liberar" do job desfeito e o aviso `conclusao_desfeita`. As palavras já passadas às etapas seguintes não voltam (R6).

create function public.desfazer_conclusao(p_parte_id uuid, p_atualizado_em timestamptz default null)
returns public.job_etapa_partes
language plpgsql security definer set search_path = public, pg_temp set lock_timeout = '5s' as $$
declare
  v_eu      uuid := public.pessoa_atual_id();
  v_coord   boolean := public.eh_coordenacao();
  v_parte   public.job_etapa_partes;
  v_etapa   public.job_etapas;
  v_job     public.jobs;
  v_janela  integer;
  v_seg     text;
  v_juntas  uuid[];
  v_ids     uuid[];
  v_pronto  boolean;
  v_dados   jsonb;
  v_id      uuid;
begin
  -- 1. Perfil
  if v_eu is null or not public.tem_perfil('{coordenacao,executor}') then
    raise exception 'Você não tem permissão para desfazer esta conclusão.' using errcode = '42501';
  end if;

  -- 2. Parte, dono, trava, versão
  v_parte := public.parte_para_trabalho(p_parte_id);
  select * into v_etapa from public.job_etapas where id = v_parte.etapa_id;
  select * into v_job from public.jobs where id = v_etapa.job_id;
  if v_parte.concluida_em is null then
    return v_parte;
  end if;
  perform public.parte_conferir_versao(v_parte, p_atualizado_em);

  -- 3. Nota e etapa com erros
  if exists (
    select 1 from public.documento_fiscal_jobs v
    join public.documentos_fiscais d on d.id = v.documento_fiscal_id
    where v.job_id = v_job.id and d.estornado_em is null
  ) then
    raise exception 'Este job já tem nota emitida: não dá para desfazer a conclusão.';
  end if;
  if v_etapa.com_erros then
    raise exception 'Esta etapa foi concluída com erros por um pedido de correção. Use "Desfazer correção" na janela do job.';
  end if;

  -- 4. Executor: a própria conclusão, dentro da duração
  if not v_coord then
    if v_parte.concluida_por is distinct from v_eu then
      raise exception 'Esta conclusão não foi feita por você. Peça à coordenação.';
    end if;
    select janela_desfazer_conclusao_s into v_janela from public.configuracao_empresa where id;
    if now() > v_parte.concluida_em + make_interval(secs => v_janela) then
      raise exception 'O tempo para desfazer acabou. Peça à coordenação.';
    end if;
  end if;

  -- 5. Efeitos já acontecidos
  v_juntas := public.partes_fin_juntas(v_parte.id);
  if public.custo_da_parte_esta_pago(v_parte.id)
     or exists (select 1 from unnest(v_juntas) j(id) where public.custo_da_parte_esta_pago(j.id)) then
    raise exception 'O pagamento desta parte já foi feito. Estorne o pagamento antes de desfazer a conclusão.';
  end if;
  v_seg := public.parte_seguinte_ja_comecou(v_parte.id);
  if v_seg is not null then
    raise exception 'A etapa seguinte (%) já foi iniciada ou concluída. Não dá para desfazer esta conclusão.', v_seg;
  end if;
  if not v_coord and exists (
    select 1 from public.parte_aprovacoes_pagamento a where a.parte_id = v_parte.id and a.aprovada_em is not null
  ) then
    raise exception 'O consultor já marcou que o cliente aprovou este serviço. Peça à coordenação.';
  end if;

  -- 6. Grava
  perform set_config('app.contexto',
    format('trabalho: desfazer conclusão %s (job %s)', v_etapa.etapa_cod, v_job.numero), true);
  v_pronto := v_job.pronto_em is not null;
  v_ids := array[v_parte.id] || v_juntas;

  update public.parte_aprovacoes_pagamento set aprovada_em = null, aprovada_por = null
  where parte_id = v_parte.id and aprovada_em is not null;

  update public.job_etapa_partes p
  set concluida_em = null,
      concluida_por = null,
      palavras_contadas = null,
      pausada = false,
      iniciada_em = coalesce(p.iniciada_em, case
        when exists (select 1 from public.parte_arquivo_palavras w where w.parte_id = p.id) then p.concluida_em
      end)
  where p.id = any (v_ids);
  foreach v_id in array v_ids loop
    perform public.registrar_evento(v_id, 'reabrir');
  end loop;
  select * into v_parte from public.job_etapa_partes where id = v_parte.id;

  update public.jobs set pronto_em = null, pronto_por = null where id = v_job.id and pronto_em is not null;

  -- 7. Aviso (R8): coordenação (menos quem desfez), o executor da parte quando foi a coordenação, e o comercial se o job
  -- estava "pronto para liberar". Sem dinheiro e sem dado sensível.
  v_dados := jsonb_strip_nulls(jsonb_build_object(
    'etapa', v_etapa.etapa_cod,
    'parte', public.parte_no_aviso(v_parte.id),
    'jobPronto', v_pronto
  ));
  perform public.avisar(
    'conclusao_desfeita',
    p_parte_id := v_parte.id,
    p_pessoas := case when v_coord and v_parte.executor_id is not null then array[v_parte.executor_id] else '{}'::uuid[] end,
    p_perfis := case when v_pronto then '{coordenacao,comercial}'::public.perfil[] else '{coordenacao}'::public.perfil[] end,
    p_sem_pessoa := v_eu,
    p_dados := v_dados
  );

  return v_parte;
end $$;

comment on function public.desfazer_conclusao(uuid, timestamptz) is
  'T-181: desfaz a conclusão de uma parte (e da FIN concluída junto). Executor: só a que ele concluiu, dentro de '
  'janela_desfazer_conclusao_s; coordenação: a qualquer momento. Recusa pagamento feito, etapa seguinte iniciada ou '
  'concluída, job liberado, cancelado ou com nota e etapa concluída com erros; aprovação marcada pelo consultor só a '
  'coordenação desfaz (e a marcação é zerada). Parte aberta volta sem gravar. Evento reabrir, aviso conclusao_desfeita.';

revoke all on function public.desfazer_conclusao(uuid, timestamptz) from public, anon, authenticated, service_role;
grant execute on function public.desfazer_conclusao(uuid, timestamptz) to authenticated;
