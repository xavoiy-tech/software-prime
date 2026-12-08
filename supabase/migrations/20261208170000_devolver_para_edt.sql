-- T-81 (N-49), parte B — "Devolver para EDT" no banco: quem confere a editoração e encontra erros devolve o serviço.
-- Regras: AGENTS.md (regras 2, 5 e 7), docs/03 (o executor só no que é dele), docs/05 "Correções", docs/14 §3.2 e §6,
-- gestao/tarefas/T-81.md (R1, R2, R4, R5, Plano §2).
--
-- Só uma função: nenhuma tabela, coluna, política ou grant de tabela novos, e nada se apaga. A rodada (conferência
-- concluída "com erros", EDT "2ª" e CONF EDT "2ª") é a de criar_rodada_de_correcao (T-76, 20261208150000), que também
-- recusa segunda rodada a partir da mesma conferência. O executor continua sem ler nem gravar nas tabelas do job.
--
-- Quem pode (PERFIS_DO_TRABALHO, src/domain/trabalho.ts): coordenação em qualquer conferência com executor; executor
-- só na própria, iniciada e não pausada. Comercial, financeiro, outro executor e login desativado: 42501; visitante sem
-- execute. Nenhum aviso é criado (nem "concluído" à coordenação; o "disponível" é registrado pela tela, T-80).
--
-- As conferências são as de podeDevolverParaEdt (src/domain/job/correcao.ts) e de acoesDaParte(...).concluir
-- (src/domain/trabalho.ts): mudar uma exige mudar a outra. A tela só oferece o botão com o serviço "em andamento";
-- como em concluir_parte, o banco não confere se a parte aguarda a etapa anterior.

create function public.devolver_para_edt(p_parte_id uuid, p_atualizado_em timestamptz default null)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp set lock_timeout = '5s' as $$
declare
  v_parte   public.job_etapa_partes;
  v_etapa   public.job_etapas;
  v_abertas uuid[];
  v_rodada  smallint;
begin
  if public.pessoa_atual_id() is null or not public.tem_perfil('{coordenacao,executor}') then
    raise exception 'Você não tem permissão para devolver para a editoração.' using errcode = '42501';
  end if;
  -- Dono (executor só a sua), trava do job e da parte, job e etapa ativos.
  v_parte := public.parte_para_trabalho(p_parte_id);
  select * into v_etapa from public.job_etapas where id = v_parte.etapa_id;

  -- Pedido repetido (a conferência já concluída "com erros" e a rodada viva) devolve a rodada sem gravar nada, antes
  -- de conferir a versão (D7 da T-78).
  if v_parte.concluida_em is not null then
    select array_agg(x.id order by x.ordem), max(x.rodada) into v_abertas, v_rodada
    from public.job_etapas x
    where x.correcao_de_id = v_etapa.id and x.removida_em is null and x.desfeita_em is null;
    if v_etapa.com_erros and v_etapa.etapa_cod = 'CONF EDT' and v_abertas is not null then
      return jsonb_build_object(
        'etapa_id', v_etapa.id,
        'parte_id', v_parte.id,
        'etapas', to_jsonb(v_abertas),
        'rodada', v_rodada,
        'criada', false
      );
    end if;
    raise exception 'Esta etapa já foi concluída.';
  end if;
  perform public.parte_conferir_versao(v_parte, p_atualizado_em);

  -- Outra etapa e conferência dividida são recusadas pela interna.
  if v_etapa.etapa_cod = 'CONF EDT' and not public.etapa_dividida(v_etapa.id) then
    if v_parte.executor_id is null then
      raise exception 'Esta parte está sem executor.';
    end if;
    if not public.eh_coordenacao() then
      if v_parte.iniciada_em is null then
        raise exception 'Clique em Iniciar antes de devolver para a editoração.';
      end if;
      if v_parte.pausada then
        raise exception 'Retome a parte antes de devolver para a editoração.';
      end if;
    end if;
  end if;
  if public.job_em_standby(v_etapa.job_id) then
    raise exception 'Job em stand by: não dá para devolver para a editoração.';
  end if;

  return public.criar_rodada_de_correcao(v_parte.id, 'edt');
end $$;

comment on function public.devolver_para_edt(uuid, timestamptz) is
  'T-81: na conferência da editoração (CONF EDT) aberta e sem divisão, conclui "com erros" e abre a nova editoração e a '
  'nova conferência. Coordenação, ou o executor dono com o serviço iniciado e não pausado; recusa com o job em stand '
  'by; pedido repetido devolve a mesma rodada sem gravar; nenhum aviso.';

revoke all on function public.devolver_para_edt(uuid, timestamptz) from public, anon, authenticated, service_role;
grant execute on function public.devolver_para_edt(uuid, timestamptz) to authenticated;
