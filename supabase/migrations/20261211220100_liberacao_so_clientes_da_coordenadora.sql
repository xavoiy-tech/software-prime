-- T-164 (rodada 4b, resposta 6 da Fernanda) — A coordenação libera só os jobs dos clientes marcados como dela e os do
-- comercial ausente. Sai o critério "consultora do orçamento" da T-156: a Fernanda disse que orçamento feito por ela de
-- cliente que não é marcado como dela NÃO é dela liberar. Ficam:
--   (b) a pessoa é o "Atendido por" (clientes.atendente_id) do cliente do orçamento;
--   (c) o comercial dono do job (consultor do orçamento ou "Atendido por" do cliente, de perfil comercial) está ativo e
--       ausente hoje (período de pessoas.ausente_de/ausente_ate, dia de São Paulo; migração 20261211220000).
-- Nulo não casa com nulo: orçamento sem consultor ou cliente sem atendente não vira "da coordenação" por engano.
--
-- Mesma função, assinatura e permissões (interna, sem grant). Usada por liberar_job (quem pode liberar) e por
-- marcar_disponivel_para_liberar (quem recebe o aviso "pronto"): as duas mudam sem serem recriadas. Nenhuma tabela,
-- coluna, política ou grant novo. Espelho: src/domain/job/liberacao.ts (`ehJobDaCoordenacao`).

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
        p_pessoa_id = c.atendente_id
        or exists (
          select 1 from public.pessoas k
          where k.id in (o.consultor_id, c.atendente_id) and k.perfil = 'comercial' and k.ativo
            and (now() at time zone 'America/Sao_Paulo')::date between k.ausente_de and k.ausente_ate
        )
      )
  )
$$;

comment on function public.job_e_da_coordenadora(uuid, uuid) is
  'T-164 (interna): o job é "da coordenação"? Sim se a pessoa é o "Atendido por" do cliente do orçamento, ou se o '
  'comercial dono do job (consultor do orçamento ou atendente do cliente) está ausente hoje (São Paulo). Ser a consultora '
  'do orçamento não basta.';

revoke all on function public.job_e_da_coordenadora(uuid, uuid) from public, anon, authenticated, service_role;
