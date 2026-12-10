-- T-141: fila única dos testes de homologação no CI (jobs `rls` e `e2e`).
-- Vários PRs rodam esses testes ao mesmo tempo contra a MESMA homologação e os MESMOS logins `rls.*`; um "Sair" ou
-- uma gravação de um atrapalha o outro (falsos vermelhos). Cada job entra na fila no começo e sai no fim; só quem
-- está na frente executa. O GitHub não garante fila (guarda uma só pendente por grupo e cancela as outras).
-- Só a coordenação (o login de teste) chama as duas funções; a tabela não tem acesso direto para ninguém. Nada é
-- apagado: cada vaga fica registrada com a hora em que acabou. Sem dado de pessoa nem de cliente.

-- 1. Tabela ----------------------------------------------------------------------------------------------------

create table public.ci_fila (
  id          bigint generated always as identity primary key,
  execucao    text not null unique,
  entrou_em   timestamptz not null default now(),
  visto_em    timestamptz not null default now(), -- último sinal de vida de quem espera
  iniciou_em  timestamptz,                         -- quando chegou a vez
  terminou_em timestamptz,                         -- quando saiu (ou quando a vaga expirou)
  constraint ci_fila_execucao check (btrim(execucao) <> '' and char_length(execucao) <= 120)
);

comment on table public.ci_fila is
  'Fila dos testes de homologação no CI (T-141). Sem acesso direto: só pelas funções ci_fila_vez e ci_fila_sair.';

create index ci_fila_abertas_idx on public.ci_fila (entrou_em, id) where terminou_em is null;

-- 2. Permissões (AGENTS.md regra 5): ninguém lê nem grava direto ------------------------------------------------

alter table public.ci_fila enable row level security;

-- Política explícita de recusa: nenhum perfil lê nem grava direto (as funções abaixo rodam como dono do banco).
create policy ci_fila_sem_acesso on public.ci_fila
for all to authenticated
using (false)
with check (false);

revoke all on table public.ci_fila from public, anon, authenticated, service_role;
-- Nenhum grant: nem a chave de serviço precisa ler a tabela (o CI usa só a chave pública e o login de teste).

-- 3. Pedir a vez ----------------------------------------------------------------------------------------------------

-- Idempotente: a primeira chamada entra no fim da fila; as seguintes só renovam o sinal de vida. Devolve quantos
-- estão na frente (0 = chegou a vez; dali em diante a vaga é sua até chamar ci_fila_sair ou expirar).
-- Expiração (para o caso de o job morrer): quem espera sem sinal por 3 minutos sai da fila; quem executa há mais
-- de 25 minutos perde a vaga (os testes têm limite próprio, bem menor).
create function public.ci_fila_vez(p_execucao text) returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_vaga   public.ci_fila%rowtype;
  v_frente integer;
begin
  if not (select public.eh_coordenacao()) then
    raise exception 'Sem permissão para usar a fila de testes.' using errcode = '42501';
  end if;
  if p_execucao is null or btrim(p_execucao) = '' or char_length(btrim(p_execucao)) > 120 then
    raise exception 'Identificação da execução inválida.';
  end if;

  -- Uma chamada por vez (e o relógio é lido depois de pegar a vez, não no começo da transação): a ordem da fila não depende de quem chega primeiro ao banco.
  perform pg_advisory_xact_lock(hashtextextended('ci_fila', 0));

  update public.ci_fila
     set terminou_em = clock_timestamp()
   where terminou_em is null
     and ((iniciou_em is null and visto_em < clock_timestamp() - interval '3 minutes')
       or (iniciou_em is not null and iniciou_em < clock_timestamp() - interval '25 minutes'));

  select * into v_vaga from public.ci_fila where execucao = btrim(p_execucao);
  if not found then
    insert into public.ci_fila (execucao, entrou_em, visto_em)
    values (btrim(p_execucao), clock_timestamp(), clock_timestamp()) returning * into v_vaga;
  elsif v_vaga.terminou_em is not null then
    -- A vaga já tinha saído (ou expirado) e o mesmo pedido volta: entra de novo, no fim da fila.
    update public.ci_fila
       set entrou_em = clock_timestamp(), visto_em = clock_timestamp(), iniciou_em = null, terminou_em = null
     where id = v_vaga.id
    returning * into v_vaga;
  else
    update public.ci_fila set visto_em = clock_timestamp() where id = v_vaga.id;
  end if;

  if v_vaga.iniciou_em is not null then
    return 0;
  end if;

  select count(*) into v_frente
    from public.ci_fila o
   where o.terminou_em is null
     and o.id <> v_vaga.id
     and (o.iniciou_em is not null or (o.entrou_em, o.id) < (v_vaga.entrou_em, v_vaga.id));

  if v_frente = 0 then
    update public.ci_fila set iniciou_em = clock_timestamp() where id = v_vaga.id;
  end if;
  return v_frente;
end $$;

-- 4. Sair da fila ---------------------------------------------------------------------------------------------------

-- Libera a vaga (ou desiste da espera). Sem erro se a vaga não existe ou já saiu.
create function public.ci_fila_sair(p_execucao text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not (select public.eh_coordenacao()) then
    raise exception 'Sem permissão para usar a fila de testes.' using errcode = '42501';
  end if;
  if p_execucao is null or btrim(p_execucao) = '' or char_length(btrim(p_execucao)) > 120 then
    raise exception 'Identificação da execução inválida.';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('ci_fila', 0));
  update public.ci_fila set terminou_em = clock_timestamp()
   where execucao = btrim(p_execucao) and terminou_em is null;
end $$;

revoke all on function public.ci_fila_vez(text) from public, anon, authenticated, service_role;
revoke all on function public.ci_fila_sair(text) from public, anon, authenticated, service_role;
grant execute on function public.ci_fila_vez(text) to authenticated;
grant execute on function public.ci_fila_sair(text) to authenticated;
