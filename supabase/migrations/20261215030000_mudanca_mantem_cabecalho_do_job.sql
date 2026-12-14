-- T-162 (parte C1, revisão B5 (2), item 1) — a mudança no pedido só leva para o job o que ela mudou
-- (gestao/tarefas/T-162.md, "Revisão B5 (2)").
--
-- job_aplicar_mudanca (B4, 20261214210000) montava a cópia nova do job com todo o pedido atual (orcamento_copia). Depois
-- de aprovado, a coordenação ainda pode gravar o cabeçalho do pedido por salvar_orcamento (sem efeito no job na hora), e
-- o cadastro do cliente pode mudar: na próxima mudança aplicada (retirada de mesmo valor, "Cliente aprovou" ou "manter o
-- valor"), a condição de pagamento, o documento fiscal e os dados do cliente entravam na cópia sem aviso, e a cobrança do
-- job (job_cobranca, job_parcelas_efetivas) lê da cópia.
--
-- Agora a cópia nova mantém da cópia anterior:
--   - no cabeçalho ('orcamento'), tudo o que não entra no preço (a lista de CAMPOS_DE_PRECO_DO_PEDIDO e de
--     mudanca_cabecalho_fora_do_preco: valor por arquivo, urgência, desconto, mínimo e total digitado); o resto vem da
--     cópia anterior quando ela tem a chave (coluna criada depois da aprovação vem do pedido);
--   - 'cliente' e 'parcelas' inteiros (as parcelas do job mudam só no Financeiro do job ou pela M14, em job_parcelas).
-- O resto (opções, serviços, idiomas, arquivos, valor e as chaves da aprovação original) segue como na B4.
-- Mesma assinatura e as mesmas permissões (interna, ninguém executa de fora).

create or replace function public.job_aplicar_mudanca(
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
  v_cab   jsonb;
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

  v_nova := public.orcamento_copia(v_job.orcamento_id);

  -- Cabeçalho: do pedido atual só os campos de preço (e a versão); o resto, da cópia anterior.
  v_cab := coalesce(v_nova -> 'orcamento', '{}'::jsonb);
  if jsonb_typeof(v_velha -> 'orcamento') = 'object' then
    v_cab := v_cab || ((v_velha -> 'orcamento')
      - array['valor_por_arquivo', 'urgente', 'urgencia_pct', 'desconto_tipo', 'desconto_pct', 'desconto_valor',
              'valor_minimo', 'dispensa_minimo', 'total_manual', 'atualizado_em']);
  end if;

  v_nova := v_nova
    || jsonb_build_object('orcamento', v_cab, 'itens_aprovados', v_itens, 'valor', round(v_mud.valor_para, 2)::text,
                          'mudanca_id', v_mud.id, 'mudanca_em', now())
    || coalesce((
         select jsonb_object_agg(k.chave, v_velha -> k.chave)
         from unnest(array['opcao_id', 'opcao_numero', 'moeda', 'aprovado_em', 'valor_minimo_antes', 'cliente',
                           'parcelas']) as k(chave)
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
  'T-162 B4 e C1 (interna): aprova a mudança aguardando e troca a cópia congelada do job pela cópia do pedido atual, com '
  'o valor da mudança e as chaves da aprovação original preservadas (M15). Do cabeçalho, só os campos de preço vêm do '
  'pedido; a condição de pagamento, o documento fiscal, o resto do cabeçalho, o cliente e as parcelas ficam os da cópia '
  'anterior (revisão B5 (2), item 1). Quem chama trava e confere antes.';

revoke all on function public.job_aplicar_mudanca(uuid, uuid[], integer) from public, anon, authenticated, service_role;
