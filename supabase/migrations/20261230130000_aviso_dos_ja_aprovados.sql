-- T-194 (resposta de 30/12 à rodada 7, pergunta 1) — mandar uma única vez ao financeiro o aviso "aprovado" dos jobs
-- já aprovados que ficaram sem ele (a janela "Job criado" nunca foi respondida), inclusive os já entregues
-- (liberados): sempre que um job é aprovado o financeiro precisa saber.
-- Só INSERE avisos, pela função avisar e com os mesmos dados de aprovar_orcamento: nenhum update nem delete em
-- registro lançado (as marcas da janela continuam falsas). Quem avisou fica vazio. Ficam de fora: job cancelado, com a aprovação desfeita, sem valor na cópia do aprovado ou que já tenha aviso "aprovado" (rodar de
-- novo não repete). O "for update" só trava o job até o fim, para uma resposta simultânea da janela não duplicar.
-- Teste: scripts/testes-banco/aviso-dos-aprovados.sql.

do $$
declare
  r        record;
  v_novos  integer;
  v_jobs   integer := 0;
  v_avisos integer := 0;
begin
  perform set_config('lock_timeout', '5s', true);

  for r in
    select j.id, j.aprovado_por, j.orcamento_aprovado as copia
    from public.jobs j
    where j.orcamento_aprovado ? 'valor'
      and j.cancelado_em is null
      and j.aprovacao_desfeita_em is null
      and not (j.arquivos_renomeados and j.pasta_transferida)
    order by j.aprovado_em, j.id
    for update
  loop
    -- Comando à parte, depois da trava: enxerga o aviso gravado por outra sessão enquanto esta esperava.
    if not exists (select 1 from public.avisos a where a.job_id = r.id and a.tipo = 'aprovado') then
      v_novos := public.avisar(
        'aprovado',
        p_job_id := r.id,
        p_perfis := '{financeiro}',
        p_sem_pessoa := r.aprovado_por,
        p_dados := case
          when jsonb_array_length(coalesce(r.copia -> 'opcoes', '[]'::jsonb)) > 1
            then jsonb_build_object('opcao', (r.copia ->> 'opcao_numero')::integer)
          else '{}'::jsonb
        end,
        p_valor := (r.copia ->> 'valor')::numeric,
        p_moeda := (r.copia ->> 'moeda')::public.moeda
      );
      v_avisos := v_avisos + v_novos;
      if v_novos > 0 then
        v_jobs := v_jobs + 1;
      end if;
    end if;
  end loop;

  -- Só contagens (a homologação e a produção têm dados reais).
  raise notice 'T-194: % aviso(s) criado(s) para % job(s) já aprovado(s).', v_avisos, v_jobs;
end $$;
