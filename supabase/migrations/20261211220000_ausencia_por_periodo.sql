-- T-164 (rodada 4b, resposta 6 da Fernanda) — A ausência passa a ter período (de/até) e vale para qualquer funcionário.
-- Antes (T-156) era uma marca "Ausente" sem data (pessoas.ausente), só do comercial. Agora a coordenação marca as datas
-- (férias, viagem), de qualquer funcionário interno ativo; só vale dentro do período, no dia de São Paulo. Para o comercial
-- ausente a coordenação libera os jobs dele (job_e_da_coordenadora); para os demais perfis o efeito é só aparecer a
-- ausência (pergunta (c) da T-35 aberta, provisório). Regras: AGENTS.md (2, 5, 7 e 10), docs/03, docs/05, docs/14,
-- gestao/tarefas/T-164.md.
--
-- Nada está em produção: a coluna `pessoas.ausente` (T-156) só existe na homologação, sem dado real, e sai aqui. A marca
-- que alguém tenha ligado lá é perdida (a coordenação marca de novo, agora com as datas). Nenhuma tabela nova; grants e
-- políticas de `pessoas` não mudam (todo perfil logado lê, só a coordenação altera, a auditoria da tabela já registra).
--
-- Espelho de src/domain/ausencia.ts (ausenteNoDia, validarPeriodoDeAusencia): as frases e a conta são as mesmas.

-- 1. O período ---------------------------------------------------------------------------------------------------------
-- Os dois campos juntos ou nenhum; o fim não vem antes do início. Quem altera `pessoas` direto (a coordenação pode, pela
-- RLS) também é barrado pela restrição.

alter table public.pessoas
  add column ausente_de date,
  add column ausente_ate date,
  add constraint pessoas_ausencia_periodo check (
    (ausente_de is null and ausente_ate is null)
    or (ausente_de is not null and ausente_ate is not null and ausente_ate >= ausente_de)
  );

comment on column public.pessoas.ausente_de is
  'T-164: primeiro dia da ausência (férias, viagem), marcada pela coordenação (definir_ausencia). Junto com ausente_ate.';
comment on column public.pessoas.ausente_ate is
  'T-164: último dia da ausência, inclusive. Só vale entre ausente_de e ausente_ate no dia de São Paulo; some sozinha '
  'quando a pessoa é desativada. Do comercial ausente, a coordenação libera os jobs.';

-- 2. A ausência não fica presa em quem foi desativado (correção da revisão do PR #187, mantida) ---------------------------
-- O gatilho de 20261211180000 limpava a marca de quem deixava de ser comercial ativo. Agora a ausência vale para qualquer
-- funcionário interno ativo: desativar a limpa (reativar meses depois não traz a ausência de volta); mudar de perfil não
-- a limpa (é um fato da pessoa), e quem deixou de ser comercial não abre nada: `job_e_da_coordenadora` só conta o
-- comercial ativo.

create or replace function public.pessoas_limpa_ausencia() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  if not (new.tipo = 'INT' and new.ativo) then
    new.ausente_de := null;
    new.ausente_ate := null;
  end if;
  return new;
end $$;

comment on function public.pessoas_limpa_ausencia() is
  'T-164 (gatilho): a ausência (pessoas.ausente_de/ausente_ate) só existe em funcionário interno ativo; desativar limpa.';

-- 3. O que sai: a marca sem data --------------------------------------------------------------------------------------------
alter table public.pessoas drop column ausente;
drop function public.definir_ausencia(uuid, boolean);

-- 4. Quem libera: a ausência vale só dentro do período ----------------------------------------------------------------------
-- Mesma função, assinatura e permissões (internas). Só muda o critério (c): o comercial dono do job está ativo e o dia
-- de hoje em São Paulo cai entre o início e o fim da ausência. (a) e (b) ficam como estavam; a (a) sai na migração
-- seguinte. Nulo não casa com nulo.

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
          where k.id in (o.consultor_id, c.atendente_id) and k.perfil = 'comercial' and k.ativo
            and (now() at time zone 'America/Sao_Paulo')::date between k.ausente_de and k.ausente_ate
        )
      )
  )
$$;

comment on function public.job_e_da_coordenadora(uuid, uuid) is
  'T-164 (interna): o job é "da coordenação"? Sim se a pessoa é a consultora do orçamento (sai na próxima migração), ou '
  'o "Atendido por" do cliente, ou se o comercial dono do job (consultor ou atendente) está ausente hoje (São Paulo).';

-- 5. Marcar e retirar a ausência --------------------------------------------------------------------------------------------
-- definir_ausencia(pessoa, de, até): as duas datas juntas marcam; os dois nulos retiram. security invoker: a RLS de
-- `pessoas` já barra quem não é coordenação (o 42501 daqui só deixa a mensagem clara). Marcar exige pessoa interna ativa
-- e fim que não esteja no passado (a ausência de ontem já acabou). Retirar vale para qualquer pessoa. Repetir o mesmo
-- período não grava.

create function public.definir_ausencia(p_pessoa_id uuid, p_de date, p_ate date) returns jsonb
language plpgsql security invoker set search_path = public, pg_temp set lock_timeout = '5s' as $$
declare
  v_pessoa public.pessoas;
  v_hoje   date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if not public.eh_coordenacao() then
    raise exception 'Só a coordenação marca a ausência.' using errcode = '42501';
  end if;
  if (p_de is null) <> (p_ate is null) then
    raise exception 'Informe o primeiro e o último dia da ausência.';
  end if;
  if p_de is not null and p_ate < p_de then
    raise exception 'O último dia da ausência não pode vir antes do primeiro.';
  end if;

  select * into v_pessoa from public.pessoas where id = p_pessoa_id for update;
  if not found then
    raise exception 'Pessoa não encontrada.';
  end if;

  if p_de is not null then
    if not (v_pessoa.tipo = 'INT' and v_pessoa.ativo) then
      raise exception 'Só se marca ausência de quem é da equipe interna e está ativo.';
    end if;
    if p_ate < v_hoje then
      raise exception 'O último dia da ausência não pode estar no passado.';
    end if;
  end if;

  if v_pessoa.ausente_de is not distinct from p_de and v_pessoa.ausente_ate is not distinct from p_ate then
    return jsonb_build_object('ausente_de', v_pessoa.ausente_de, 'ausente_ate', v_pessoa.ausente_ate, 'mudou', false);
  end if;

  perform set_config(
    'app.contexto',
    format('equipe: ausência %s (pessoa %s)', case when p_de is not null then 'marcada' else 'retirada' end, v_pessoa.nome),
    true
  );
  update public.pessoas set ausente_de = p_de, ausente_ate = p_ate where id = v_pessoa.id;

  return jsonb_build_object('ausente_de', p_de, 'ausente_ate', p_ate, 'mudou', true);
end $$;

comment on function public.definir_ausencia(uuid, date, date) is
  'T-164: marca (de e até, inclusive) ou retira (os dois nulos) a ausência de um funcionário interno ativo. Só a '
  'coordenação; recusa datas pela metade, fim antes do início, fim no passado e pessoa que não é da equipe interna ativa '
  '(retirar vale para qualquer uma); repetir o mesmo período não grava.';

revoke all on function public.definir_ausencia(uuid, date, date) from public, anon, authenticated, service_role;
grant execute on function public.definir_ausencia(uuid, date, date) to authenticated;
