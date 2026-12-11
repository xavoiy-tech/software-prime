-- T-156 (rodada 4, pergunta 12) — Cliente atendido por e liberação: a coordenação libera os jobs em que é a consultora
-- do orçamento, os dos clientes em que é o "Atendido por" (clientes.atendente_id, que já existe) e os do comercial
-- ausente. Regras: AGENTS.md (regras 2, 5, 7 e 10), docs/03, docs/05 "Liberação ao cliente", docs/14,
-- gestao/tarefas/T-156.md (D1 a D7).
--
-- Só acrescenta e reescreve uma função interna: nenhuma tabela nova, nada se apaga, o sistema publicado continua
-- funcionando (a coluna nova tem valor padrão e a função mantém a assinatura).
--
-- Espelho de src/domain/job/liberacao.ts (ehJobDaCoordenacao, comercialDoJobAusente, PERFIS_DA_AUSENCIA): mudar um
-- exige mudar o outro. D2 e D3 são provisórios (rodada 5, perguntas 3 e 4): as três condições (a), (b) e (c) estão
-- ligadas por `or` num só lugar; trocar por "(a) e (b)" é mudar essa linha aqui e `ehJobDaCoordenacao` no domínio.

-- 1. A marca "Ausente" (D4) -------------------------------------------------------------------------------------------
-- Sem data de volta e sem aviso. Grants e RLS de `pessoas` não mudam: todo perfil logado lê, só a coordenação altera, e
-- a auditoria da tabela já registra a mudança. A regra "só comercial" fica na função que grava.

alter table public.pessoas add column ausente boolean not null default false;

comment on column public.pessoas.ausente is
  'T-156: marca "Ausente" do comercial, ligada pela coordenação (definir_ausencia). Enquanto marcada, a coordenação '
  'libera também os jobs dele. Sem data de volta; só vale para perfil comercial ativo.';

-- 2. Quais jobs são "da coordenação" (D1 a D3) ------------------------------------------------------------------------
-- (a) a pessoa é a consultora do orçamento; (b) a pessoa é o "Atendido por" do cliente do orçamento; (c) o comercial
-- dono do job (consultor do orçamento ou "Atendido por" do cliente, de perfil comercial) está ativo e ausente.
-- Nulo não casa com nulo: orçamento sem consultor ou cliente sem atendente não vira "da coordenação" por engano.
-- Usada por liberar_job (quem pode liberar) e marcar_disponivel_para_liberar (quem recebe o aviso "pronto"): as duas
-- passam a valer para (a), (b) e (c) sem serem recriadas.

create or replace function public.job_e_da_coordenadora(p_job_id uuid, p_pessoa_id uuid default public.pessoa_atual_id())
returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (
    select 1
    from public.jobs j
    join public.orcamentos o on o.id = j.orcamento_id
    left join public.clientes c on c.id = o.cliente_id
    where j.id = p_job_id
      and (
        p_pessoa_id in (o.consultor_id, c.atendente_id)
        or exists (
          select 1 from public.pessoas k
          where k.id in (o.consultor_id, c.atendente_id) and k.perfil = 'comercial' and k.ativo and k.ausente
        )
      )
  )
$$;

comment on function public.job_e_da_coordenadora(uuid, uuid) is
  'T-156 D2 e D3 (interna, provisória): o job é "da coordenação"? Sim se a pessoa é a consultora do orçamento, ou o '
  '"Atendido por" do cliente, ou se o comercial dono do job (consultor ou atendente) está ausente.';

revoke all on function public.job_e_da_coordenadora(uuid, uuid) from public, anon, authenticated, service_role;

-- 3. Marcar e desmarcar a ausência (D4, D5) ---------------------------------------------------------------------------
-- security invoker: a RLS de `pessoas` já barra quem não é coordenação (o 42501 daqui só deixa a mensagem clara). A
-- ausência só acrescenta quem pode liberar: o comercial ausente continua liberando normalmente. Repetir o mesmo valor
-- não grava. Quem deixou de ser comercial ativo com a marca ligada ainda pode ter a marca retirada.

create function public.definir_ausencia(p_pessoa_id uuid, p_ausente boolean) returns jsonb
language plpgsql security invoker set search_path = public, pg_temp set lock_timeout = '5s' as $$
declare
  v_pessoa public.pessoas;
begin
  if p_ausente is null then
    raise exception 'Dados inválidos (ausência).';
  end if;
  if not public.eh_coordenacao() then
    raise exception 'Só a coordenação marca a ausência.' using errcode = '42501';
  end if;

  select * into v_pessoa from public.pessoas where id = p_pessoa_id for update;
  if not found then
    raise exception 'Pessoa não encontrada.';
  end if;

  if (p_ausente or not v_pessoa.ausente)
     and not (v_pessoa.tipo = 'INT' and v_pessoa.ativo and v_pessoa.perfil = 'comercial') then
    raise exception 'Só se marca ausência de quem é do comercial.';
  end if;

  if v_pessoa.ausente = p_ausente then
    return jsonb_build_object('ausente', v_pessoa.ausente, 'mudou', false);
  end if;

  perform set_config(
    'app.contexto',
    format('equipe: ausência %s (pessoa %s)', case when p_ausente then 'marcada' else 'retirada' end, v_pessoa.nome),
    true
  );
  update public.pessoas set ausente = p_ausente where id = v_pessoa.id;

  return jsonb_build_object('ausente', p_ausente, 'mudou', true);
end $$;

comment on function public.definir_ausencia(uuid, boolean) is
  'T-156 D4: liga ou desliga pessoas.ausente do comercial interno ativo. Só a coordenação; recusa pessoa inexistente '
  'ou que não é do comercial; repetir o mesmo valor não grava.';

revoke all on function public.definir_ausencia(uuid, boolean) from public, anon, authenticated, service_role;
grant execute on function public.definir_ausencia(uuid, boolean) to authenticated;
