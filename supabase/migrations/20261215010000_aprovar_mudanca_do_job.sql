-- T-162 (parte B5) — "Cliente aprovou": a mudança no pedido aguardando o cliente passa a valer. Regras: AGENTS.md (regras
-- 3, 4, 5 e 7), docs/05 ("Mudanças depois de aprovado"), docs/07 (parcelas), docs/14 (§3.2, §6 "Mudança no pedido"),
-- gestao/tarefas/T-162.md (M2, M3, M10, M11, M13 a M19; Plano, PR B5; revisões da B3 e da B4). Espelho no domínio:
-- src/domain/job/mudanca.ts (etapasDaMudanca, ondeEntraOArquivoNovo, mudancaDeValorPermitida, parcelasDepoisDaMudanca,
-- textoDoAvisoDaMudanca, paginasQueFicam) e src/domain/arquivos.ts (paginasSelecionadas).
--
-- O que esta migração faz (nenhuma tabela, coluna, política ou grant de tabela novos):
--   1. paginas_selecionadas (interna): a mesma conta de paginasSelecionadas ("1-3, 6" = 4 páginas), para o banco conferir
--      as páginas da formatação que sobram ao tirar um arquivo.
--   2. mudanca_recusa_do_valor (interna): ponto único da recusa de mudar o valor do job (mudancaDeValorPermitida):
--      com baixa sem nota em vigor (T-168), "Este job foi pago sem nota: desfaça a baixa sem nota antes de mudar o
--      valor." (decisão do gerente de 14/12, provisória); com nota ou recebimento em vigor, a frase da M13.
--   3. estrutura_do_job_para_mudanca (mesma assinatura): mais o fato pago_sem_nota, para a tela usar a mesma frase.
--   4. guardar_mudanca_do_job (mesma assinatura): a recusa do valor passa a ser a do item 2.
--   5. retirar_do_job (mesma assinatura): a recusa do valor passa a ser a do item 2; as páginas da formatação do serviço
--      que perdeu arquivo só podem ficar como estavam ou passar a ser exatamente a soma das páginas usadas dos arquivos
--      que ficaram, quando eram a soma de todos (revisão B4 (2), item 1; decisão do gerente de 14/12).
--   6. aprovar_mudanca_do_job: o "Cliente aprovou". Grava a proposta no pedido (orcamento_gravar, modo 'mudanca'),
--      confere M10 de novo (o trabalho pode ter começado depois de guardar), cria as etapas novas (M11, origem 'manual',
--      uma parte cada), refaz a última parcela combinada (M14), troca a cópia congelada do job (job_aplicar_mudanca, M15)
--      e avisa (job_valor_mudou).
--
-- Trava sempre na ordem orçamento → job → mudança → partes (C2 da T-63). Nada financeiro é criado, estornado ou alterado
-- além da troca da última parcela combinada (substituída, nunca editada; M14).

-- 1. paginas_selecionadas (interna) -----------------------------------------------------------------------------------------
-- Espelho de paginasSelecionadas (src/domain/arquivos.ts): vazio ou "todas" = o total do arquivo (nulo sem total);
-- "e" vale como vírgula; "página(s)"/"pág(s)." saem; cada trecho é "N" ou "N-M" (também "N – M", "N até M", "N a M");
-- trecho que não é número nem intervalo = seleção inválida (nulo). Intervalos fora de 1..total são cortados e as
-- sobreposições contam uma vez.

create function public.paginas_selecionadas(p_texto text, p_total integer) returns numeric
language plpgsql immutable set search_path = public, pg_temp as $$
declare
  v_t      text := lower(regexp_replace(coalesce(p_texto, ''), '^\s+|\s+$', '', 'g'));
  v_max    numeric := case when p_total > 0 then p_total end;
  v_trecho text;
  v_m      text[];
  v_a      numeric;
  v_b      numeric;
  v_ini    numeric[] := '{}';
  v_fim    numeric[] := '{}';
  v_soma   numeric := 0;
  v_ant    numeric := 0;
  v_inicio numeric;
  r        record;
begin
  if v_t = '' or v_t ~ '^tod' then
    return v_max;
  end if;
  v_t := regexp_replace(v_t, '\s+e\s+', ',', 'g');
  v_t := regexp_replace(v_t, 'p[áa]ginas?|p[áa]gs?\.?', '', 'g');
  for v_trecho in select regexp_replace(x, '^\s+|\s+$', '', 'g') from regexp_split_to_table(v_t, '[,;]+') as x loop
    continue when v_trecho = '';
    v_m := regexp_match(v_trecho, '^(\d+)\s*(?:-|–|até|a)\s*(\d+)$');
    if v_m is not null then
      v_a := least(v_m[1]::numeric, v_m[2]::numeric);
      v_b := greatest(v_m[1]::numeric, v_m[2]::numeric);
    elsif v_trecho ~ '^\d+$' then
      v_a := v_trecho::numeric;
      v_b := v_a;
    else
      return null;
    end if;
    v_a := greatest(v_a, 1);
    if v_max is not null then
      v_b := least(v_b, v_max);
    end if;
    if v_a <= v_b then
      v_ini := v_ini || v_a;
      v_fim := v_fim || v_b;
    end if;
  end loop;
  for r in select u.a, u.b from unnest(v_ini, v_fim) as u(a, b) order by u.a loop
    v_inicio := greatest(r.a, v_ant + 1);
    if r.b >= v_inicio then
      v_soma := v_soma + r.b - v_inicio + 1;
    end if;
    v_ant := greatest(v_ant, r.b);
  end loop;
  return v_soma;
end $$;

comment on function public.paginas_selecionadas(text, integer) is
  'T-162 B5 (interna): quantidade de páginas distintas de uma seleção ("1-3, 6", "págs. 2 a 5"); vazio ou "todas" = o '
  'total; nulo = seleção inválida. Espelho de paginasSelecionadas (src/domain/arquivos.ts).';

revoke all on function public.paginas_selecionadas(text, integer) from public, anon, authenticated, service_role;

-- 2. mudanca_recusa_do_valor (interna) ---------------------------------------------------------------------------------------
-- Nulo = pode mudar o valor (ou o valor não muda). Espelho de mudancaDeValorPermitida, na mesma ordem: a baixa sem nota
-- (T-168) tem a frase própria; nota ou recebimento em vigor, a frase da M13 (provisório, pergunta 1).

create function public.mudanca_recusa_do_valor(p_job_id uuid, p_valor_de numeric, p_valor_para numeric) returns text
language sql stable security definer set search_path = public, pg_temp as $$
  select case
    when p_valor_para = p_valor_de then null
    when exists (select 1 from public.baixas_sem_nota b where b.job_id = p_job_id and b.estornado_em is null)
      then 'Este job foi pago sem nota: desfaça a baixa sem nota antes de mudar o valor.'
    when exists (select 1 from public.documento_fiscal_jobs v join public.documentos_fiscais d on d.id = v.documento_fiscal_id
                 where v.job_id = p_job_id and d.estornado_em is null)
      or exists (select 1 from public.recebimentos rc where rc.job_id = p_job_id and rc.estornado_em is null)
      then 'Este job já tem nota emitida ou pagamento registrado. Por enquanto, a mudança de valor desse job não é feita pelo sistema: fale com o financeiro.'
  end
$$;

comment on function public.mudanca_recusa_do_valor(uuid, numeric, numeric) is
  'T-162 B5 (interna): por que o valor do job não pode mudar (baixa sem nota em vigor; nota ou recebimento em vigor, '
  'M13); nulo = pode, ou o valor não muda. Usada por guardar_mudanca_do_job, retirar_do_job e aprovar_mudanca_do_job.';

revoke all on function public.mudanca_recusa_do_valor(uuid, numeric, numeric) from public, anon, authenticated, service_role;

-- 3. estrutura_do_job_para_mudanca (mesma assinatura) ------------------------------------------------------------------------
-- Igual à de 20261214250000, mais o fato do job pago_sem_nota (baixa sem nota em vigor, T-168), para a tela dar a frase
-- própria antes de tentar mudar o valor (mudancaDeValorPermitida).

create or replace function public.estrutura_do_job_para_mudanca(p_job_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_job public.jobs;
  v_res jsonb;
begin
  -- Perfil antes de qualquer leitura (M4, M19).
  if public.pessoa_atual_id() is null or not public.tem_perfil('{coordenacao,comercial}') then
    raise exception 'Só a coordenação e o comercial mudam o pedido do job.' using errcode = '42501';
  end if;
  select * into v_job from public.jobs where id = p_job_id;
  if v_job.id is null then
    raise exception 'Job não encontrado.';
  end if;

  with et as (
    select e.id, e.item_id, e.destino_id, e.cadeia, e.ordem,
           (e.origem <> 'correcao' and e.rodada <= 1) as trabalho
    from public.job_etapas e
    where e.job_id = v_job.id and e.removida_em is null and e.desfeita_em is null
  ),
  pt as (
    select p.id, et.item_id, et.destino_id, et.trabalho,
           (p.iniciada_em is not null or p.concluida_em is not null or p.palavras_contadas is not null
            or p.parcial_id is not null
            or exists (select 1 from public.parte_arquivo_palavras w where w.parte_id = p.id)
            or exists (select 1 from public.trabalho_eventos t where t.parte_id = p.id)) as comecou,
           (p.concluida_em is not null) as concluida,
           exists (
             select 1 from public.custos c join public.pagamentos_fornecedores pg on pg.id = c.pagamento_id
             where c.parte_id = p.id and pg.estornado_em is null
           ) as pago,
           coalesce((select array_agg(pa.arquivo_id) from public.parte_arquivos pa
                     where pa.parte_id = p.id and pa.arquivo_id is not null), '{}'::uuid[]) as arquivos,
           (select x.arquivo_id from public.job_parciais x where x.id = p.parcial_id) as parcial_arquivo
    from public.job_etapa_partes p join et on et.id = p.etapa_id
  ),
  itens as (
    select i.id, i.ordem, o.numero as opcao_numero,
           public.mudanca_bloco_do_item(v_job.orcamento_id, i.id) as bloco,
           -- Realizado (T-84) ou evento já acontecido: o serviço, os idiomas e os arquivos contam como concluídos,
           -- também os que não têm etapa (interpretação, apostilamento), cuja conta a pagar nasce do realizado.
           (v_job.pronto_em is not null or exists (
              select 1 from public.orcamento_item_eventos ev
              where ev.item_id = i.id and ev.data <= (now() at time zone 'America/Sao_Paulo')::date)) as feito
    from public.orcamento_itens i join public.orcamento_opcoes o on o.id = i.opcao_id
    where o.orcamento_id = v_job.orcamento_id
      and i.id::text in (
        select jsonb_array_elements_text(
          case when jsonb_typeof(v_job.orcamento_aprovado -> 'itens_aprovados') = 'array'
               then v_job.orcamento_aprovado -> 'itens_aprovados' else '[]'::jsonb end))
  ),
  custo_destinos as (
    select d.id
    from public.orcamento_item_destinos d join itens on itens.id = d.item_id
    where exists (select 1 from public.custos c where c.destino_id = d.id)
       or exists (select 1 from public.orcamento_destino_profissionais pr join public.custos c on c.profissional_id = pr.id
                  where pr.destino_id = d.id)
  ),
  tjs_ativos as (
    select t.item_id, t.destino_id from public.tjs t
    where t.orcamento_id = v_job.orcamento_id and t.removido_em is null
  )
  select jsonb_build_object(
    'maior_cadeia', (select coalesce(max(e.cadeia), 0) from public.job_etapas e where e.job_id = v_job.id),
    'nota_em_vigor', exists (
      select 1 from public.documento_fiscal_jobs v join public.documentos_fiscais d on d.id = v.documento_fiscal_id
      where v.job_id = v_job.id and d.estornado_em is null),
    'recebido_em_vigor', exists (
      select 1 from public.recebimentos r where r.job_id = v_job.id and r.estornado_em is null),
    'pago_sem_nota', exists (
      select 1 from public.baixas_sem_nota b where b.job_id = v_job.id and b.estornado_em is null),
    'itens', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', it.id,
        'tem_etapa_viva', exists (select 1 from et where et.item_id = it.id),
        'cadeia', (select et.cadeia from et where et.item_id = it.id order by et.trabalho desc, et.ordem limit 1),
        'dividido_por_arquivo', exists (select 1 from pt where pt.item_id = it.id and cardinality(pt.arquivos) > 0),
        'comecado', exists (select 1 from pt where pt.item_id = it.id and pt.trabalho and pt.comecou),
        'concluido', it.feito or exists (select 1 from pt where pt.item_id = it.id and pt.trabalho and pt.concluida),
        'tem_custo_pago', exists (select 1 from pt where pt.item_id = it.id and pt.pago),
        'tem_custo_registrado', exists (
          select 1 from custo_destinos cd join public.orcamento_item_destinos d on d.id = cd.id where d.item_id = it.id),
        'tem_tj_ativo', exists (select 1 from tjs_ativos t where t.item_id = it.id),
        'destinos', (
          select coalesce(jsonb_agg(jsonb_build_object(
            'id', d.id,
            'tem_etapa_viva', exists (select 1 from et where et.item_id = it.id and et.destino_id = d.id),
            'comecado', exists (select 1 from pt where pt.item_id = it.id and pt.destino_id = d.id
                                  and pt.trabalho and pt.comecou),
            'concluido', it.feito or exists (select 1 from pt where pt.item_id = it.id and pt.destino_id = d.id
                                               and pt.trabalho and pt.concluida),
            'tem_custo_pago', exists (select 1 from pt where pt.item_id = it.id and pt.destino_id = d.id and pt.pago),
            'tem_custo_registrado', exists (select 1 from custo_destinos cd where cd.id = d.id),
            'tem_tj_ativo', exists (select 1 from tjs_ativos t where t.item_id = it.id and t.destino_id = d.id)
          ) order by d.ordem), '[]'::jsonb)
          from public.orcamento_item_destinos d where d.item_id = it.id),
        'arquivos', (
          select coalesce(jsonb_agg(jsonb_build_object(
            'id', a.id,
            'comecado', exists (select 1 from pt where pt.item_id = any (it.bloco) and pt.trabalho and pt.comecou
                                  and (cardinality(pt.arquivos) = 0 or a.id = any (pt.arquivos))),
            'concluido', it.feito or exists (select 1 from pt where pt.item_id = any (it.bloco) and pt.trabalho
                                               and pt.concluida
                                               and (cardinality(pt.arquivos) = 0 or a.id = any (pt.arquivos))),
            'tem_custo_pago', exists (select 1 from pt where pt.item_id = any (it.bloco) and pt.pago
                                        and (cardinality(pt.arquivos) = 0 or a.id = any (pt.arquivos))),
            'tem_custo_registrado', false,
            'tem_tj_ativo', exists (select 1 from tjs_ativos t where t.item_id = any (it.bloco)),
            'unico_da_parte', exists (select 1 from pt where pt.item_id = any (it.bloco) and pt.arquivos = array[a.id]),
            'tem_parcial_viva', exists (select 1 from pt where pt.parcial_arquivo = a.id)
          ) order by a.ordem), '[]'::jsonb)
          from public.orcamento_item_arquivos a where a.item_id = it.id)
      ) order by it.opcao_numero, it.ordem)
      from itens it), '[]'::jsonb)
  ) into v_res;
  return v_res;
end $$;

comment on function public.estrutura_do_job_para_mudanca(uuid) is
  'T-162 B3, B4 e B5: fatos do trabalho por serviço, idioma e arquivo do job (começado, concluído, custo pago ou registrado, TJ, '
  'divisão por arquivo, parcial em uso; job realizado ou evento já acontecido = concluído) e do job (maior cadeia, nota, recebimento e baixa sem nota em vigor), só verdadeiro/falso: sem '
  'nomes de executor e sem valores. Coordenação e comercial; os demais 42501 antes de ler.';

revoke all on function public.estrutura_do_job_para_mudanca(uuid) from public, anon, authenticated, service_role;
grant execute on function public.estrutura_do_job_para_mudanca(uuid) to authenticated;

-- 4. guardar_mudanca_do_job (mesma assinatura) --------------------------------------------------------------------------------
-- Igual à de 20261214210000, menos a recusa do valor, que passa a ser mudanca_recusa_do_valor (o job pago sem nota recebe
-- a frase própria).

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
  'T-162 B3, B4 e B5: guarda (ou troca) a proposta de arquivo, idioma ou serviço a mais aguardando o "Cliente aprovou" (M7). '
  'Não toca o pedido nem o job: a proposta é conferida num ensaio de orcamento_gravar (modo mudanca) desfeito na hora. '
  'Recusa: perfil (só coordenação e comercial, 42501), job desfeito, cancelado ou liberado, versão velha do pedido ou da '
  'mudança (PT409), proposta que tira linha, serviço a mais em pedido com opções, nada mudou, mudança de cliente, '
  'responsáveis, moeda, opções ou de linha fora dos serviços do job, cotação sem valor no que entra a mais, valor '
  'inválido, sem cobrança com valor, valor diferente com baixa sem nota, nota ou recebimento em vigor (M13). Trava orçamento → job → '
  'mudança.';

revoke all on function public.guardar_mudanca_do_job(uuid, jsonb, numeric, timestamptz, timestamptz)
  from public, anon, authenticated, service_role;
grant execute on function public.guardar_mudanca_do_job(uuid, jsonb, numeric, timestamptz, timestamptz) to authenticated;

-- 5. retirar_do_job (mesma assinatura) ---------------------------------------------------------------------------------------
-- Igual à de 20261214250000, menos a recusa do valor (passo 11, agora mudanca_recusa_do_valor) e a conferência das
-- páginas da formatação no serviço que perdeu arquivo.

create or replace function public.retirar_do_job(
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
  v_perdem     uuid[];
  v_ped        jsonb;
  v_desejado   jsonb := '{}';
  v_linha      public.orcamento_itens;
  v_seg        numeric;
  v_seg_antes  numeric;
  v_minutos    numeric;
  v_paginas    integer;
  v_pag_antes  numeric;
  v_pag_depois numeric;
  v_recusa     text;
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

  -- 11. Valor (provisório, pergunta 1; T-168, decisão de 14/12): com o valor mudando, pago sem nota, nota ou recebimento
  -- em vigor recusam antes de tirar (senão a etapa sairia, o "Cliente aprovou" seria recusado e a liberação ficaria
  -- travada).
  v_recusa := public.mudanca_recusa_do_valor(v_job.id, v_valor_de, p_valor_para);
  if v_recusa is not null then
    raise exception '%', v_recusa;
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

  -- 13b. Revisão B4, item 3: quem tem parte aberta numa etapa viva do bloco que cobre o arquivo que sai (sem divisão
  -- por arquivo, ou com o arquivo na divisão) também é avisado, mesmo sem etapa removida.
  select coalesce(array_agg(distinct p.executor_id), '{}') into v_executores
  from public.orcamento_item_arquivos arq
  join public.job_etapas e on e.job_id = v_job.id and e.removida_em is null and e.desfeita_em is null
   and e.item_id = any (public.mudanca_bloco_do_item(v_orc.id, arq.item_id))
  join public.job_etapa_partes p on p.etapa_id = e.id
  where arq.id = any (v_arquivos) and p.executor_id is not null and p.concluida_em is null
    and (not exists (select 1 from public.parte_arquivos pa where pa.parte_id = p.id and pa.arquivo_id is not null)
         or exists (select 1 from public.parte_arquivos pa where pa.parte_id = p.id and pa.arquivo_id = arq.id));

  -- 13c. Serviços que perdem arquivo: o envio leva as páginas da formatação e os minutos a legendar que o domínio
  -- recalculou; orcamento_gravar (modo retirada) grava com os de antes e eles são conferidos e gravados no fim.
  v_perdem := array(select distinct arq.item_id from public.orcamento_item_arquivos arq where arq.id = any (v_arquivos));
  v_ped := p_pedido;
  begin
    for r in
      select o.n - 1 as oi, i.n - 1 as ii, i.v as linha
      from jsonb_array_elements(case when jsonb_typeof(p_pedido -> 'opcoes') = 'array'
                                     then p_pedido -> 'opcoes' else '[]'::jsonb end) with ordinality as o(v, n)
      cross join lateral jsonb_array_elements(case when jsonb_typeof(o.v -> 'itens') = 'array'
                                                   then o.v -> 'itens' else '[]'::jsonb end) with ordinality as i(v, n)
    loop
      v_linha := jsonb_populate_record(null::public.orcamento_itens, r.linha);
      continue when v_linha.id is null or not (v_linha.id = any (v_perdem));
      v_desejado := v_desejado || jsonb_build_object(v_linha.id::text,
        jsonb_build_object('paginas', v_linha.paginas, 'minutos_legenda', v_linha.minutos_legenda));
      select x.paginas, x.minutos_legenda into v_linha.paginas, v_linha.minutos_legenda
      from public.orcamento_itens x where x.id = v_linha.id;
      v_ped := jsonb_set(jsonb_set(v_ped, array['opcoes', r.oi::text, 'itens', r.ii::text, 'paginas'],
                                   coalesce(to_jsonb(v_linha.paginas), 'null'::jsonb)),
                         array['opcoes', r.oi::text, 'itens', r.ii::text, 'minutos_legenda'],
                         coalesce(to_jsonb(v_linha.minutos_legenda), 'null'::jsonb));
    end loop;
  exception when others then
    raise exception 'Dados inválidos (pedido).';
  end;

  -- 14. Grava: etapas removidas (nunca apagadas), o pedido sem as linhas (as ligações das etapas removidas, parciais e
  -- arquivos das partes viram nulas pelo on delete set null), conferências, a mudança e o histórico.
  perform set_config('app.contexto', format('retirada: job %s', v_job.numero), true);
  if cardinality(v_etapas) > 0 then
    update public.job_etapas set removida_em = now() where id = any (v_etapas);
  end if;
  v_antes := public.orcamento_retrato(v_orc.id);
  perform public.orcamento_gravar(v_ped, p_orcamento_versao, 'retirada');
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

  -- No serviço que perdeu arquivo (revisão B4, item 1), a mesma conta do formulário (semArquivos no domínio):
  --   quantidade de arquivos = os que ficaram (taxa por arquivo, apostila, reconhecimento, cobrança por documento);
  --   vídeo: a duração de cada um que ficou, na ordem, e as palavras = a estimativa da duração que fica (160 por
  --     minuto; sem duração, vazio); os demais: palavras de antes ou a soma das palavras por arquivo que ficaram, e a
  --     duração igual;
  --   minutos a legendar (Simples): os de antes, ou, quando eram os da duração dos arquivos de áudio e vídeo, os da
  --     duração que fica (vazio sem nenhuma);
  --   páginas da formatação: as de antes ou, quando eram a soma das páginas usadas dos arquivos, exatamente a soma das
  --     dos arquivos que ficaram (paginasQueFicam; revisão B4 (2), item 1).
  for r in
    select d.key as id, d.value as depois, v_antes -> 'itens' -> d.key as antes,
           coalesce(v_desejado -> d.key, '{}'::jsonb) as desejado
    from jsonb_each(v_depois -> 'itens') d
    where exists (select 1 from jsonb_array_elements(v_arqs_antes) x
                  where x ->> 'item_id' = d.key and not ((v_depois -> 'arquivos') ? (x ->> 'id')))
  loop
    select sum((x.value ->> 'palavras')::bigint) into v_soma
    from jsonb_each(v_depois -> 'arquivos') x
    where x.value ->> 'item_id' = r.id and x.value ->> 'palavras' is not null;
    select case when r.antes ->> 'servico' = 'video' then coalesce((
             select jsonb_agg(coalesce(r.antes -> 'videos_duracao_seg' -> ((x ->> 'n')::integer - 1), 'null'::jsonb)
                              order by (x ->> 'n')::integer)
             from jsonb_array_elements(v_arqs_antes) x
             where x ->> 'item_id' = r.id and (v_depois -> 'arquivos') ? (x ->> 'id')), '[]'::jsonb)
           else r.antes -> 'videos_duracao_seg' end
    into v_videos;
    select coalesce(sum((v #>> '{}')::numeric), 0) into v_seg
    from jsonb_array_elements(v_videos) v where jsonb_typeof(v) = 'number';
    if (r.depois -> 'quantidade_arquivos') is distinct from to_jsonb(
         (select count(*)::integer from jsonb_each(v_depois -> 'arquivos') x where x.value ->> 'item_id' = r.id))
       or (r.depois -> 'videos_duracao_seg') is distinct from v_videos
       or (r.antes ->> 'servico' = 'video'
           and (r.depois -> 'palavras') is distinct from
               (case when v_seg > 0 then to_jsonb(round(v_seg * 8 / 3)::integer) else 'null'::jsonb end))
       or (r.antes ->> 'servico' <> 'video'
           and (r.depois -> 'palavras') is distinct from (r.antes -> 'palavras')
           and (r.depois -> 'palavras') is distinct from coalesce(to_jsonb(v_soma), 'null'::jsonb)) then
      raise exception 'A retirada só tira: as palavras, a quantidade de arquivos e a duração dos vídeos do serviço seguem a conta do sistema.';
    end if;

    -- Minutos a legendar: a duração dos arquivos de áudio e vídeo da lista, antes e depois.
    select coalesce(sum(greatest(coalesce((x.value ->> 'duracao_seg')::numeric, 0), 0)), 0) into v_seg_antes
    from jsonb_each(v_antes -> 'arquivos') x
    where x.value ->> 'item_id' = r.id
      and lower(substring(coalesce(x.value ->> 'nome', '') from '\.([^.]+)$'))
          ~ '^(mp4|mov|avi|mkv|wmv|m4v|webm|mpe?g|mp3|wav|m4a|aac|ogg|wma)$';
    select coalesce(sum(greatest(coalesce((x.value ->> 'duracao_seg')::numeric, 0), 0)), 0) into v_seg
    from jsonb_each(v_depois -> 'arquivos') x
    where x.value ->> 'item_id' = r.id
      and lower(substring(coalesce(x.value ->> 'nome', '') from '\.([^.]+)$'))
          ~ '^(mp4|mov|avi|mkv|wmv|m4v|webm|mpe?g|mp3|wav|m4a|aac|ogg|wma)$';
    v_minutos := (r.antes ->> 'minutos_legenda')::numeric;
    if r.antes ->> 'servico' = 'simples' and v_minutos is not null and v_seg_antes > 0
       and v_minutos = round(v_seg_antes * 5 / 3) / 100 then
      v_minutos := case when v_seg <= 0 then null
                        when (r.antes ->> 'legenda')::boolean then round(v_seg * 5 / 3) / 100
                        else v_minutos end;
    end if;
    if (r.desejado -> 'minutos_legenda') is distinct from (r.antes -> 'minutos_legenda')
       and (r.desejado ->> 'minutos_legenda')::numeric is distinct from v_minutos then
      raise exception 'A retirada só tira: os minutos a legendar seguem a duração dos arquivos que ficam.';
    end if;
    -- Páginas da formatação (revisão B4 (2), item 1; decisão do gerente de 14/12): as de antes ou, quando eram as
    -- consideradas dos arquivos (paginasQueFicam: formatação cobrada por página, fora do "+ idioma"), exatamente a soma
    -- das páginas usadas dos arquivos que ficaram (a seleção de páginas conta, pela mesma conta: paginas_selecionadas).
    v_paginas := (r.desejado ->> 'paginas')::integer;
    if (r.desejado -> 'paginas') is distinct from (r.antes -> 'paginas') then
      select coalesce(sum(case
               when coalesce(regexp_replace(x.value ->> 'selecao_paginas', '^\s+|\s+$', '', 'g'), '') <> ''
                 then coalesce(public.paginas_selecionadas(x.value ->> 'selecao_paginas', (x.value ->> 'paginas')::integer), 0)
               else coalesce((x.value ->> 'paginas')::numeric, 0) end), 0)
      into v_pag_antes
      from jsonb_each(v_antes -> 'arquivos') x where x.value ->> 'item_id' = r.id;
      select coalesce(sum(case
               when coalesce(regexp_replace(x.value ->> 'selecao_paginas', '^\s+|\s+$', '', 'g'), '') <> ''
                 then coalesce(public.paginas_selecionadas(x.value ->> 'selecao_paginas', (x.value ->> 'paginas')::integer), 0)
               else coalesce((x.value ->> 'paginas')::numeric, 0) end), 0)
      into v_pag_depois
      from jsonb_each(v_depois -> 'arquivos') x where x.value ->> 'item_id' = r.id;
      if not coalesce(
           (r.antes ->> 'item_origem_de_id') is null
           and r.antes ->> 'servico' in ('simples', 'certificada')
           and r.antes ->> 'formatacao' in ('diagramacao', 'editoracao')
           and (r.antes ->> 'paginas')::numeric > 0
           and (r.antes ->> 'paginas')::numeric = v_pag_antes
           and v_pag_depois > 0 and v_pag_depois < (r.antes ->> 'paginas')::numeric
           and v_paginas = v_pag_depois, false) then
        raise exception 'A retirada só tira: as páginas da formatação seguem as dos arquivos que ficam.';
      end if;
    end if;
    if (r.desejado -> 'paginas') is distinct from (r.antes -> 'paginas')
       or (r.desejado -> 'minutos_legenda') is distinct from (r.antes -> 'minutos_legenda') then
      update public.orcamento_itens
      set paginas = v_paginas, minutos_legenda = (r.desejado ->> 'minutos_legenda')::numeric
      where id = r.id::uuid;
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

  -- 15. Avisos (sem dinheiro): cada executor com parte aberta nas etapas removidas ou que cobria o arquivo que saiu
  -- (13b), a coordenação e o comercial, menos quem tirou.
  select coalesce(array_agg(distinct u), '{}') into v_executores
  from (select unnest(v_executores) as u
        union
        select p.executor_id from public.job_etapa_partes p
        where p.etapa_id = any (v_etapas) and p.executor_id is not null and p.concluida_em is null) x;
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
  'T-162 B4 (revisões: 20261214250000 e 20261215010000): tira do pedido aprovado o arquivo, o idioma ou o serviço (com a versão dupla, os "+ idioma" e os seguintes '
  '"mesmo arquivo"). As etapas que só existiam por ele ficam removidas (nunca apagadas), a linha do pedido sai (exceção H '
  'da regra 7; a auditoria guarda), o histórico vai para job_retiradas e o valor só muda no "Cliente aprovou" (M8): a '
  'mudança aguardando nasce ou é atualizada, aprovada na hora quando o valor fica igual. Coordenação e comercial (42501); '
  'começado só a coordenação, com motivo; bloqueado (concluído, custo pago ou registrado, TJ, único da parte, parcial em '
  'uso, último serviço) recusa; baixa sem nota, nota ou recebimento com valor diferente recusa (M13). Nada financeiro é tocado.';

revoke all on function public.retirar_do_job(uuid, jsonb, jsonb, numeric, text, timestamptz, timestamptz)
  from public, anon, authenticated, service_role;
grant execute on function public.retirar_do_job(uuid, jsonb, jsonb, numeric, text, timestamptz, timestamptz)
  to authenticated;

-- 6. "Cliente aprovou" ----------------------------------------------------------------------------------------------------
-- p_mudanca_id: a mudança aguardando o cliente.
-- p_etapas: as etapas novas, na ordem de etapasDaMudanca: [{item_id, destino_id, etapa_cod, cadeia, depois_do_item_id,
--   executor_id, prazo}] (vazio quando nada entra a mais ou a mudança é só de retirada).
-- p_valor_novo: o valor que a tela mostrou e o cliente aprovou; tem de ser o valor guardado na mudança (valor_para).
-- p_mudanca_versao: a versão da mudança (job_mudancas.atualizado_em) que a tela leu.
-- Devolve {mudanca_id, job_id, valor, etapas_criadas, avisos_criados, job_atualizado_em, orcamento_atualizado_em}.
--
-- Ordem: perfil (42501) → formato → trava orçamento → job → mudança → partes → situação da mudança (aprovada: "Esta
-- mudança já foi aprovada.", sem gravar; descartada: "Esta mudança foi descartada.") → versão (PT409) → job ativo (as
-- frases de cancelar_job; stand by não impede) → valor (só reais, >= 0, 2 casas, sem cobrança só 0, igual ao guardado,
-- e mudanca_recusa_do_valor) → proposta (versão do pedido, PT409; gravação; serviço novo só na opção do job; M10; cotação)
-- → etapas (M11) → parcelas (M14) → cópia (M15) → avisos.

create function public.aprovar_mudanca_do_job(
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
    if exists (select 1 from unnest(v_itens_novos) as u(id)
               where (v_depois -> 'itens' -> u.id::text ->> 'opcao_id')::uuid is distinct from v_job.opcao_id)
       or exists (select 1 from unnest(v_destinos_novos) as u(id)
                  where not ((v_depois -> 'destinos' -> u.id::text ->> 'item_id')::uuid = any (v_do_job))) then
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
  'T-162 B5: "Cliente aprovou". A proposta guardada entra no pedido (orcamento_gravar, modo mudanca), as etapas novas '
  'nascem (origem manual, uma parte cada, executor só da cotação; serviço novo no fim, idioma novo logo depois do serviço), '
  'a última parcela combinada absorve a diferença, a cópia congelada do job passa a ter o valor novo (job_aplicar_mudanca) '
  'e o financeiro, a coordenação e o comercial são avisados. Coordenação e comercial (42501). Recusa: mudança aprovada '
  'ou descartada, versão velha (PT409), job desfeito, cancelado ou liberado, valor inválido ou diferente do guardado, '
  'pago sem nota, nota ou recebimento em vigor com o valor mudando (M13), pedido mudado depois de guardar (PT409), '
  'arquivo novo em serviço já começado (M10), cotação sem valor, etapas que não conferem ou faltando, parcelas que '
  'passam do valor novo.';

revoke all on function public.aprovar_mudanca_do_job(uuid, jsonb, numeric, timestamptz)
  from public, anon, authenticated, service_role;
grant execute on function public.aprovar_mudanca_do_job(uuid, jsonb, numeric, timestamptz) to authenticated;
