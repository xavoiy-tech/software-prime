-- T-59 (N-27) — "Recebi o documento final" do orçamento prévio.
-- docs/04 "Orçamento prévio"; docs/14 §3.2 e §5; protótipo `salvaPed` l. 1821.
--
-- Uma função só grava o orçamento (por `salvar_orcamento`) e os marcos na MESMA transação: se qualquer parte
-- falha, nada muda. Os marcos (`documento_final_em`, `valor_revisto_*`, `enviado_em`) continuam sem grant:
-- ninguém os grava direto. O valor de antes e o de depois vêm da tela (a conta é do domínio); o banco confere
-- perfil, estado, versão e formato. Nada daqui lê nem grava `jobs`: depois de aprovado, o documento final é o do
-- job (`marcar_documento_final_recebido`, T-63). Nenhuma tabela nova.

create function public.receber_documento_final(
  p_orcamento_id uuid,
  p_dados jsonb,
  p_valor_antes numeric,
  p_valor_novo numeric,
  p_atualizado_em_esperado timestamptz default null
) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v            public.orcamentos;
  v_gravado    jsonb;
  v_mudou      boolean;
  v_reenviar   boolean;
  v_atualizado timestamptz;
begin
  -- 1. Perfil
  if not public.tem_perfil('{coordenacao,comercial}') then
    raise exception 'Você não tem permissão para registrar o documento final.' using errcode = '42501';
  end if;

  -- 2. Formato. NaN e infinito caem no limite superior (no numeric são maiores que qualquer número).
  if p_orcamento_id is null or p_dados is null or jsonb_typeof(p_dados) <> 'object'
     or lower(p_dados ->> 'id') is distinct from p_orcamento_id::text then
    raise exception 'Dados inválidos (orçamento).';
  end if;
  if p_valor_novo is null or p_valor_novo < 0 or p_valor_novo >= 1000000000000
     or p_valor_novo <> round(p_valor_novo, 2) then
    raise exception 'Dados inválidos (valor do orçamento).';
  end if;
  if p_valor_antes is not null
     and (p_valor_antes < 0 or p_valor_antes >= 1000000000000 or p_valor_antes <> round(p_valor_antes, 2)) then
    raise exception 'Dados inválidos (valor anterior).';
  end if;
  if coalesce(p_dados ->> 'previa', 'false') <> 'false'
     or jsonb_path_exists(p_dados, '$.opcoes[*].itens[*].paginas_previstas[*]') then
    raise exception 'Retire a prévia e as páginas previstas antes de confirmar o documento final.';
  end if;

  -- 3. Trava o orçamento. "Já registrado" vem antes da versão: no clique duplo, a segunda chamada recebe o
  -- motivo certo. Depois confere a versão (PT409), já com a linha travada.
  v := public.orcamento_travar(p_orcamento_id, null);
  if v.documento_final_em is not null then
    raise exception 'O documento final já foi registrado.';
  end if;
  v := public.orcamento_travar(p_orcamento_id, p_atualizado_em_esperado);

  -- 4. Estado
  if public.orcamento_tem_job(v.id) then
    raise exception 'Este orçamento já foi aprovado.';
  end if;
  if v.arquivado_em is not null then
    raise exception 'Este orçamento está arquivado. Reabra antes.';
  end if;
  if not v.previa then
    raise exception 'Este orçamento não é prévio.';
  end if;

  -- 5 e 6. Grava o orçamento (mesma transação) com o contexto na auditoria
  perform set_config('app.contexto',
    'documento final recebido: orçamento ' || coalesce(v.numero::text, v.numero_legado, '(sem número)'), true);
  v_gravado := public.salvar_orcamento(p_dados, p_atualizado_em_esperado);

  -- 7. Marcos. "Mudou" é qualquer diferença de centavo; sem valor de antes não há revisão. Se mudou e já estava
  -- enviado, volta a não enviado (status "Pronto para envio").
  v_mudou := p_valor_antes is not null and p_valor_antes <> p_valor_novo;
  v_reenviar := v_mudou and v.enviado_em is not null;
  update public.orcamentos set
    documento_final_em = now(),
    valor_revisto_de   = case when v_mudou then p_valor_antes else valor_revisto_de end,
    valor_revisto_para = case when v_mudou then p_valor_novo else valor_revisto_para end,
    valor_revisto_em   = case when v_mudou then now() else valor_revisto_em end,
    enviado_em         = case when v_reenviar then null else enviado_em end
  where id = v.id
  returning atualizado_em into v_atualizado;

  perform set_config('app.contexto', '', true);

  return jsonb_build_object(
    'id', v.id,
    'numero', v_gravado -> 'numero',
    'atualizado_em', v_atualizado,
    'valor_mudou', v_mudou,
    'reenviar', v_reenviar);
end $$;

comment on function public.receber_documento_final(uuid, jsonb, numeric, numeric, timestamptz) is
  'T-59: grava o orçamento sem a prévia (salvar_orcamento) e registra documento_final_em na mesma transação; '
  'se o valor mudou, grava valor_revisto_de/para/em e limpa enviado_em. Recusa não prévio, já registrado, com '
  'job, arquivado e versão velha (PT409). Coordenação e comercial.';

revoke all on function public.receber_documento_final(uuid, jsonb, numeric, numeric, timestamptz)
  from public, anon, service_role;
grant execute on function public.receber_documento_final(uuid, jsonb, numeric, numeric, timestamptz)
  to authenticated;
