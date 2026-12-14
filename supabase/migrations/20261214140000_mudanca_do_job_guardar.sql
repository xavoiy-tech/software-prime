-- T-162 (parte B3) — Mudança no pedido depois de aprovado: guardar e descartar a mudança; leitura da estrutura do job.
-- Regras: AGENTS.md (regras 3, 5 e 7), docs/14 (§3.2, §6 "Mudança no pedido"), gestao/tarefas/T-162.md (M4, M7, M8,
-- M10, M12, M13, M16 a M19; Plano, PR B3; revisões do PR A e da B1). Espelho no domínio: src/domain/job/mudanca.ts.
--
-- O que esta migração faz:
--   1. mudanca_bloco_do_item (interna): os serviços que usam os arquivos de um serviço (ele, a outra etapa da versão
--      dupla e os seguintes "mesmo arquivo"), a mesma conta de itensQueUsamOsArquivos.
--   2. estrutura_do_job_para_mudanca: os FATOS do trabalho por serviço, idioma e arquivo do job (começado, concluído,
--      custo pago ou registrado, TJ, divisão por arquivo, parcial em uso), sem nomes nem valores. O comercial não lê as
--      etapas (T-125 D) e precisa classificar o que pode tirar (classificarRetirada).
--   3. mudanca_falta_cotacao (interna): o que entra a mais e vai para fornecedor está sem o valor do fornecedor (a mesma
--      regra de faltaCotacaoNaMudanca; revisão 2 do PR A, item 2).
--   4. guardar_mudanca_do_job: guarda (ou troca) a proposta aguardando o cliente. NÃO toca o pedido nem o job (M7):
--      a proposta é conferida gravando-a num ensaio que é desfeito na hora (a mesma orcamento_gravar, modo 'mudanca',
--      que o "Cliente aprovou" da B5 vai usar), para recusar já ao guardar o que a aprovação recusaria.
--   5. descartar_mudanca_do_job: limpa a proposta. Sem retirada, a mudança fica descartada; com retirada, continua
--      aguardando o cliente com o valor recalculado pela tela sobre o pedido atual (situacaoDepoisDeDescartar).
--
-- Trava na ordem orçamento → job → mudança (C2 da T-63; revisão B1, item 3: o job é travado ANTES de gravar
-- job_mudancas, para guardar e liberar não correrem juntos). Nenhuma tabela, coluna, política ou grant de tabela novos.

-- 1. Bloco dos arquivos de um serviço (interna) ---------------------------------------------------------------------------
-- Percorre o pedido na ordem (opção, item) uma vez, como o domínio: entra a outra etapa da versão dupla (mesmo grupo) e
-- o item "mesmo arquivo" cujo anterior já está no bloco.

create function public.mudanca_bloco_do_item(p_orcamento_id uuid, p_item_id uuid) returns uuid[]
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_grupo    uuid;
  v_ids      uuid[];
  v_anterior uuid;
  r          record;
begin
  select i.dupla_grupo into v_grupo
  from public.orcamento_itens i join public.orcamento_opcoes o on o.id = i.opcao_id
  where i.id = p_item_id and o.orcamento_id = p_orcamento_id;
  if not found then
    return '{}';
  end if;
  v_ids := array[p_item_id];
  for r in
    select i.id, i.dupla_grupo, i.mesmo_arquivo_anterior
    from public.orcamento_itens i join public.orcamento_opcoes o on o.id = i.opcao_id
    where o.orcamento_id = p_orcamento_id
    order by o.numero, i.ordem
  loop
    if not (r.id = any (v_ids))
       and ((v_grupo is not null and r.dupla_grupo = v_grupo)
            or (v_anterior is not null and r.mesmo_arquivo_anterior and v_anterior = any (v_ids))) then
      v_ids := v_ids || r.id;
    end if;
    v_anterior := r.id;
  end loop;
  return v_ids;
end $$;

revoke all on function public.mudanca_bloco_do_item(uuid, uuid) from public, anon, authenticated, service_role;

-- 2. Estrutura do job para a mudança -------------------------------------------------------------------------------------
-- Só os serviços do job (itens_aprovados da cópia congelada) que ainda estão no pedido, na ordem do pedido. Etapa viva =
-- nem removida nem desfeita. "Trabalho" = etapa que não é de correção nem de rodada seguinte (M12). Parte começada =
-- iniciada, concluída, com palavras contadas, palavras por arquivo, evento de trabalho ou parcial. Custo pago = custo da
-- parte com pagamento não estornado. Custo registrado = custo do destino ou de um intérprete dele (qualquer, pago ou não:
-- as chaves são restrict). TJ ativo = não removido. Arquivo: as partes do bloco que o cobrem (sem divisão por arquivo,
-- a parte cobre todos); TJ ativo em qualquer serviço do bloco bloqueia (a posição do TJ é a do arquivo).

create function public.estrutura_do_job_para_mudanca(p_job_id uuid) returns jsonb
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
           public.mudanca_bloco_do_item(v_job.orcamento_id, i.id) as bloco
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
    'itens', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', it.id,
        'tem_etapa_viva', exists (select 1 from et where et.item_id = it.id),
        'cadeia', (select et.cadeia from et where et.item_id = it.id order by et.trabalho desc, et.ordem limit 1),
        'dividido_por_arquivo', exists (select 1 from pt where pt.item_id = it.id and cardinality(pt.arquivos) > 0),
        'comecado', exists (select 1 from pt where pt.item_id = it.id and pt.trabalho and pt.comecou),
        'concluido', exists (select 1 from pt where pt.item_id = it.id and pt.trabalho and pt.concluida),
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
            'concluido', exists (select 1 from pt where pt.item_id = it.id and pt.destino_id = d.id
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
            'concluido', exists (select 1 from pt where pt.item_id = any (it.bloco) and pt.trabalho and pt.concluida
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
  'T-162 B3: fatos do trabalho por serviço, idioma e arquivo do job (começado, concluído, custo pago ou registrado, TJ, '
  'divisão por arquivo, parcial em uso) e do job (maior cadeia, nota e recebimento em vigor), só verdadeiro/falso: sem '
  'nomes de executor e sem valores. Coordenação e comercial; os demais 42501 antes de ler.';

revoke all on function public.estrutura_do_job_para_mudanca(uuid) from public, anon, authenticated, service_role;
grant execute on function public.estrutura_do_job_para_mudanca(uuid) to authenticated;

-- 3. Cotação sem valor no que entra a mais (interna) ----------------------------------------------------------------------
-- Lê o pedido como está gravado (no ensaio de guardar_mudanca_do_job, já com a proposta) e compara com o retrato de antes
-- (orcamento_retrato): "novo" = serviço ou idioma cujo id não estava no pedido. Mesma regra do domínio
-- (faltaCotacaoNaMudanca → aguardaFornecedor/precisaDeFornecedor, src/domain/orcamento/item.ts e status.ts):
--   alvos (R9): serviço com par e dois ou mais idiomas = um alvo por idioma; senão um alvo só, o primeiro idioma;
--   vai para cotação: interpretação sempre; apostilamento ou sem origem, nunca; origem que não é orçada na hora, sim;
--     serviço sem par, não; com par, se o destino não é orçado na hora ou o par é sem português caso a caso (T-167);
--   o valor da equipe resolve (T-167): cotação sem fornecedor nem valor de fornecedor, com valor final > 0, fora da
--     interpretação, num alvo cujos idiomas são orçados na hora ou de valor fechado, com algum de valor fechado ou par
--     caso a caso;
--   senão falta o valor do fornecedor (na interpretação, a soma dos intérpretes, todos com valor);
--   juramentada nova (que não é "+ idioma") que precisa de envio, sem o valor do envio.
-- O "+ idioma" de origem herda serviço e entrega do principal.

create function public.mudanca_falta_cotacao(p_orcamento_id uuid, p_antes jsonb) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  with itens as (
    select i.id, i.idioma_origem as de, i.item_origem_de_id,
           coalesce(pr.servico, i.servico) as servico,
           coalesce(pr.entrega, i.entrega) as entrega,
           not coalesce((p_antes -> 'itens') ? i.id::text, false) as novo,
           coalesce(pr.servico, i.servico) not in ('revisao', 'transcricao', 'apostilamento') as tem_par
    from public.orcamento_itens i
    join public.orcamento_opcoes o on o.id = i.opcao_id
    left join public.orcamento_itens pr on pr.id = i.item_origem_de_id
    where o.orcamento_id = p_orcamento_id
  ),
  destinos as (
    select d.id, d.item_id, d.idioma_destino, d.fornecedor_id, d.fornecedor_valor, d.fornecedor_moeda,
           d.valor_cliente_manual,
           row_number() over (partition by d.item_id order by d.ordem) - 1 as indice,
           count(*) over (partition by d.item_id) as total
    from public.orcamento_item_destinos d join itens on itens.id = d.item_id
  ),
  alvos as (
    select it.*, d.id as destino_id, d.fornecedor_id, d.fornecedor_valor, d.fornecedor_moeda, d.valor_cliente_manual,
           case
             when not it.tem_par then null
             when d.total > 1 then d.idioma_destino
             else (select x.idioma_destino from public.orcamento_item_destinos x
                   where x.item_id = it.id and x.idioma_destino is not null order by x.ordem limit 1)
           end as para
    from itens it
    left join destinos d on d.item_id = it.id and (d.indice = 0 or (it.tem_par and d.total > 1))
  ),
  idiomas_do_alvo as (
    select a.*,
           coalesce((select l.orca_interno from public.idiomas l where l.codigo = a.de), false) as de_interno,
           coalesce((select l.orca_interno from public.idiomas l where l.codigo = a.para), false) as para_interno,
           coalesce((select l.valor_fechado from public.idiomas l where l.codigo = a.de), false) as de_fechado,
           coalesce((select l.valor_fechado from public.idiomas l where l.codigo = a.para), false) as para_fechado,
           coalesce((select l.caso_a_caso_sem_pt from public.idiomas l where l.codigo = a.de), false) as de_caso,
           coalesce((select l.caso_a_caso_sem_pt from public.idiomas l where l.codigo = a.para), false) as para_caso
    from alvos a
  ),
  regras as (
    select x.*,
           (x.de is not null and x.para is not null and x.de <> 'pt' and x.para <> 'pt' and x.de <> x.para
            and x.de_interno and x.para_interno and (x.de_caso or x.para_caso)) as caso_a_caso
    from idiomas_do_alvo x
  ),
  cotacao as (
    select r.*,
           case
             when r.servico = 'interpretacao' then true
             when r.servico = 'apostilamento' or r.de is null then false
             when not r.de_interno then true
             when not r.tem_par then false
             when r.para is null then false
             else not r.para_interno or r.caso_a_caso
           end as vai,
           case
             when r.fornecedor_moeda is null then null
             when r.servico = 'interpretacao' then (
               select case when count(*) = 0 or bool_or(p.valor is null) then null else sum(p.valor) end
               from public.orcamento_destino_profissionais p where p.destino_id = r.destino_id)
             else r.fornecedor_valor
           end as valor_fornecedor
    from regras r
  )
  select exists (
    select 1 from cotacao c
    where (c.novo or c.destino_id is null or not coalesce((p_antes -> 'destinos') ? c.destino_id::text, false))
      and c.vai
      and c.valor_fornecedor is null
      and not (
        -- o valor final da equipe resolve
        c.fornecedor_moeda is not null and c.fornecedor_id is null and coalesce(c.valor_cliente_manual, 0) > 0
        and c.servico <> 'interpretacao' and c.de is not null and (not c.tem_par or c.para is not null)
        and (c.de_interno or c.de_fechado)
        and (not c.tem_par or c.para_interno or c.para_fechado)
        and (c.de_fechado or (c.tem_par and (c.para_fechado or c.caso_a_caso)))
      )
  ) or exists (
    select 1 from itens it
    where it.novo and it.item_origem_de_id is null and it.servico = 'juramentada'
      and (it.entrega = 'fisico'
           or (it.entrega = 'digital' and exists (
             select 1 from public.orcamento_item_extras x
             where x.item_id = it.id and x.tipo in ('cdt', 'apostila', 'reconhecimento_firma'))))
      and not exists (
        select 1 from public.orcamento_item_extras x where x.item_id = it.id and x.tipo = 'envio' and x.valor is not null)
  )
$$;

revoke all on function public.mudanca_falta_cotacao(uuid, jsonb) from public, anon, authenticated, service_role;

-- 4. Guardar a mudança ----------------------------------------------------------------------------------------------------
-- p_proposta: o envio inteiro do formulário (formato de salvar_orcamento), com o id do orçamento do job.
-- p_valor_para: o valor do job depois que o cliente aprovar, calculado pela tela (valorNovoDoJob; o valor fechado
--   digitado pela equipe vale, T-167): >= 0, até 2 casas; trabalho sem cobrança, só 0 (M17).
-- p_orcamento_versao: a versão do pedido (orcamentos.atualizado_em) quando a tela abriu (PT409 se mudou).
-- p_mudanca_versao: nula para criar; a versão (job_mudancas.atualizado_em) da mudança aguardando para trocar a proposta.
-- Devolve {mudanca_id, atualizado_em}. Nada de aviso.

create function public.guardar_mudanca_do_job(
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
  'T-162 B3: guarda (ou troca) a proposta de arquivo, idioma ou serviço a mais aguardando o "Cliente aprovou" (M7). Não '
  'toca o pedido nem o job: a proposta é conferida num ensaio de orcamento_gravar (modo mudanca) desfeito na hora. '
  'Recusa: perfil (só coordenação e comercial, 42501), job desfeito, cancelado ou liberado, versão velha do pedido ou da '
  'mudança (PT409), proposta que tira linha, serviço a mais em pedido com opções, nada mudou, cotação sem valor no que '
  'entra a mais, valor inválido, sem cobrança com valor. Trava orçamento → job → mudança.';

revoke all on function public.guardar_mudanca_do_job(uuid, jsonb, numeric, timestamptz, timestamptz)
  from public, anon, authenticated, service_role;
grant execute on function public.guardar_mudanca_do_job(uuid, jsonb, numeric, timestamptz, timestamptz) to authenticated;

-- 5. Descartar a mudança ---------------------------------------------------------------------------------------------------
-- Limpa a proposta. Sem retirada (job_retiradas da mudança), a mudança fica descartada. Com retirada, o valor ainda
-- espera o cliente (M8): continua aguardando, com p_valor_para = o valor do job pelo pedido atual, já sem as linhas
-- tiradas e sem a proposta (situacaoDepoisDeDescartar; revisão 1 do PR A, item 5). Com retirada e esse valor igual ao
-- do job, o domínio pede "aprovada" sem etapas novas: isso exige trocar a cópia do job (helper da parte B4), e até lá a
-- mudança continua aguardando o "Cliente aprovou" (nenhuma retirada existe antes da B4).
-- Repetir: "Esta mudança já foi descartada." sem gravar.

create function public.descartar_mudanca_do_job(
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
  end if;

  return jsonb_build_object('mudanca_id', v_mud.id, 'situacao', v_mud.situacao, 'valor_para', v_mud.valor_para,
    'atualizado_em', v_mud.atualizado_em);
end $$;

comment on function public.descartar_mudanca_do_job(uuid, timestamptz, numeric) is
  'T-162 B3: descarta a proposta guardada. Sem retirada, a mudança fica descartada; com retirada, continua aguardando o '
  'cliente com o valor recalculado pela tela (p_valor_para). Não toca o pedido nem o job. Só coordenação e comercial '
  '(42501); versão velha PT409; repetir: "Esta mudança já foi descartada." sem gravar.';

revoke all on function public.descartar_mudanca_do_job(uuid, timestamptz, numeric)
  from public, anon, authenticated, service_role;
grant execute on function public.descartar_mudanca_do_job(uuid, timestamptz, numeric) to authenticated;
