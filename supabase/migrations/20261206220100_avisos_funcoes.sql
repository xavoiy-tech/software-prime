-- T-61 (N-29) — Funções dos avisos: pessoas_por_perfil (interna), avisar (interna), marcar_avisos_lidos e
-- meus_avisos. Regras: AGENTS.md (regras 3 e 5), docs/14 §3.2 e §7, gestao/tarefas/T-61.md (R2, R3, R6, R7, R9, D3
-- a D6). A tabela e a política ficam em 20261206220000_avisos.sql.
--
-- Quem executa (função criada em public nasce executável por anon e authenticated; vale só o que está escrito):
--   pessoas_por_perfil  ninguém (só funções do banco)
--   avisar              só a chave de serviço (R3); as funções das outras tarefas a chamam por dentro, como
--                       security definer. Os nomes dos parâmetros são o contrato dessas tarefas (docs/14 §3.2).
--   marcar_avisos_lidos e meus_avisos  authenticated (cada um só enxerga e marca os seus)

-- 1. pessoas_por_perfil (D3) ---------------------------------------------------------------------------------------
-- "Coordenação", "comercial" e "financeiro" são perfis (docs/14 §3). Só quem pode entrar: ativo e sem login
-- desativado. Quem ainda não tem login (user_id vazio) entra: o aviso espera até a pessoa entrar (D4).

create function public.pessoas_por_perfil(p_perfis public.perfil[]) returns uuid[]
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(array_agg(p.id order by p.id), '{}')
  from public.pessoas p
  where p.ativo and p.login_desativado_em is null and p.perfil = any (coalesce(p_perfis, '{}'))
$$;

comment on function public.pessoas_por_perfil(public.perfil[]) is
  'T-61: ids das pessoas ativas, com acesso não desativado, que têm um dos perfis. Interna: ninguém chama pela API.';

revoke all on function public.pessoas_por_perfil(public.perfil[]) from public, anon, authenticated, service_role;

-- 2. avisar (R1, R3, R6, R7; D4, D5) ---------------------------------------------------------------------------------
-- Cria uma linha por pessoa destinatária e devolve quantas criou (0 sem erro quando ninguém sobra).
-- Destinatários = p_pessoas + todas as pessoas dos perfis de p_perfis, sem repetir, sem p_sem_pessoa (quem fez a
-- ação) e só quem é ativo, tem perfil (externos nunca) e não está com o login desativado: o filtro NÃO depende do
-- chamador. Valor nunca vai para quem tem perfil de executor: recusa tudo, antes de gravar qualquer linha.
-- Exemplo (dentro de outra função security definer):
--   perform public.avisar('aprovado', p_job_id := v_job, p_perfis := '{financeiro}', p_sem_pessoa := v_eu,
--                         p_valor := v_total, p_moeda := v_moeda, p_dados := '{"opcao": 1}');

create function public.avisar(
  p_tipo       public.tipo_aviso,
  p_job_id     uuid default null,
  p_parte_id   uuid default null,
  p_pessoas    uuid[] default '{}',
  p_perfis     public.perfil[] default '{}',
  p_sem_pessoa uuid default null,
  p_texto      text default null,
  p_dados      jsonb default '{}',
  p_valor      numeric default null,
  p_moeda      public.moeda default null
) returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_job     uuid := p_job_id;
  v_job_da_parte uuid;
  v_dados   jsonb := coalesce(p_dados, '{}');
  v_valor   numeric(14,2);
  v_alvo    uuid[];
  v_criados integer;
begin
  if p_tipo is null then
    raise exception 'Informe o tipo do aviso.';
  end if;

  -- Job e parte: a parte precisa ser do job; sem job, vale o da parte.
  if p_parte_id is not null then
    select e.job_id into v_job_da_parte
    from public.job_etapa_partes p join public.job_etapas e on e.id = p.etapa_id
    where p.id = p_parte_id;
    if v_job_da_parte is null then
      raise exception 'Parte do job não encontrada.';
    end if;
    if v_job is not null and v_job <> v_job_da_parte then
      raise exception 'A parte informada é de outro job.';
    end if;
    v_job := v_job_da_parte;
  end if;
  if v_job is not null and not exists (select 1 from public.jobs where id = v_job) then
    raise exception 'Job não encontrado.';
  end if;

  if p_texto is not null and btrim(p_texto) = '' then
    raise exception 'O texto do aviso não pode ficar em branco.';
  end if;
  if jsonb_typeof(v_dados) is distinct from 'object' then
    raise exception 'Os dados do aviso precisam ser um objeto.';
  end if;
  if (p_valor is null) <> (p_moeda is null) then
    raise exception 'Informe o valor e a moeda do aviso juntos.';
  end if;
  if p_valor is not null then
    if p_valor < 0 then
      raise exception 'O valor do aviso não pode ser negativo.';
    end if;
    v_valor := round(p_valor, 2);
  end if;

  -- Destinatários: sem repetidos, sem quem agiu, só quem tem acesso (externos e inativos saem aqui).
  select coalesce(array_agg(p.id order by p.id), '{}') into v_alvo
  from public.pessoas p
  where p.id = any (coalesce(p_pessoas, '{}') || public.pessoas_por_perfil(p_perfis))
    and p.ativo and p.login_desativado_em is null and p.perfil is not null
    and p.id is distinct from p_sem_pessoa;

  if coalesce(array_length(v_alvo, 1), 0) = 0 then
    return 0;
  end if;

  -- Executor não vê dinheiro: nada é gravado, nem para os outros destinatários da chamada.
  if v_valor is not null
     and exists (select 1 from public.pessoas p where p.id = any (v_alvo) and p.perfil = 'executor') then
    raise exception 'Aviso com valor não pode ir para quem tem perfil de executor.';
  end if;

  insert into public.avisos (pessoa_id, tipo, job_id, parte_id, texto, dados, valor, moeda, criado_por)
  select a, p_tipo, v_job, p_parte_id, p_texto, v_dados, v_valor, p_moeda, public.pessoa_atual_id()
  from unnest(v_alvo) as a;
  get diagnostics v_criados = row_count;
  return v_criados;
end $$;

comment on function public.avisar(public.tipo_aviso, uuid, uuid, uuid[], public.perfil[], uuid, text, jsonb, numeric, public.moeda) is
  'T-61: cria um aviso por pessoa destinatária e devolve quantos criou. Só a chave de serviço e as funções do banco '
  'chamam. Pula externos, inativos e login desativado; recusa valor para executor e parte de outro job.';

revoke all on function public.avisar(
  public.tipo_aviso, uuid, uuid, uuid[], public.perfil[], uuid, text, jsonb, numeric, public.moeda
) from public, anon, authenticated, service_role;
grant execute on function public.avisar(
  public.tipo_aviso, uuid, uuid, uuid[], public.perfil[], uuid, text, jsonb, numeric, public.moeda
) to service_role;

-- 3. marcar_avisos_lidos (R2, R3) -------------------------------------------------------------------------------------
-- Marca só os avisos de quem chama que ainda não foram lidos; ids de outras pessoas são ignorados sem erro e sem
-- efeito. p_ids nulo = todos os seus. Repetível: a segunda chamada devolve 0.

create function public.marcar_avisos_lidos(p_ids uuid[] default null) returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_eu      uuid := public.pessoa_atual_id();
  v_marcados integer;
begin
  if v_eu is null then
    raise exception 'Sem permissão.' using errcode = '42501';
  end if;
  update public.avisos a set lido_em = now()
  where a.pessoa_id = v_eu and a.lido_em is null and (p_ids is null or a.id = any (p_ids));
  get diagnostics v_marcados = row_count;
  return v_marcados;
end $$;

comment on function public.marcar_avisos_lidos(uuid[]) is
  'T-61: marca como lidos os avisos de quem chama (todos, ou só os ids dados). Devolve quantos marcou.';

revoke all on function public.marcar_avisos_lidos(uuid[]) from public, anon, authenticated, service_role;
grant execute on function public.marcar_avisos_lidos(uuid[]) to authenticated;

-- 4. meus_avisos (R9; D6) -----------------------------------------------------------------------------------------------
-- A lista (80 por padrão; pedir mais de 200 devolve 200, e menos de 1 devolve 1) do mais novo para o mais antigo, já com os rótulos do job e do cliente: o
-- executor não lê jobs nem orçamentos, e recebe só os rótulos, sem valor. p_pessoa_id de outra pessoa: só a
-- coordenação ("Ver como", N-70). Não devolve CPF, CNPJ, dados bancários nem valores fora de `valor`.

create function public.meus_avisos(p_limite integer default 80, p_pessoa_id uuid default null)
returns table (
  id               uuid,
  tipo             public.tipo_aviso,
  job_id           uuid,
  job_numero       integer,
  orcamento_numero integer,
  cliente_nome     text,
  parte_id         uuid,
  etapa_cod        text,
  texto            text,
  dados            jsonb,
  valor            numeric,
  moeda            public.moeda,
  criado_por       uuid,
  criado_por_nome  text,
  criado_em        timestamptz,
  lido_em          timestamptz
)
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_eu      uuid := public.pessoa_atual_id();
  v_alvo    uuid;
  v_limite  integer;
  v_executor boolean;
begin
  if v_eu is null then
    raise exception 'Sem permissão.' using errcode = '42501';
  end if;
  v_limite := least(greatest(coalesce(p_limite, 80), 1), 200);   -- entre 1 e 200 (padrão 80)
  v_alvo := coalesce(p_pessoa_id, v_eu);
  if v_alvo <> v_eu and not public.eh_coordenacao() then
    raise exception 'Sem permissão.' using errcode = '42501';
  end if;
  -- Quem tem perfil de executor nunca recebe valor, nem a coordenação vendo como ele.
  select coalesce(pe.perfil = 'executor', false) into v_executor from public.pessoas pe where pe.id = v_alvo;

  return query
  select a.id, a.tipo, a.job_id, j.numero, o.numero, c.nome, a.parte_id, e.etapa_cod, a.texto, a.dados,
         case when v_executor then null else a.valor end,
         case when v_executor then null else a.moeda end,
         a.criado_por, pa.nome, a.criado_em, a.lido_em
  from public.avisos a
  left join public.jobs j on j.id = a.job_id
  left join public.orcamentos o on o.id = j.orcamento_id
  left join public.clientes c on c.id = o.cliente_id
  left join public.job_etapa_partes pt on pt.id = a.parte_id
  left join public.job_etapas e on e.id = pt.etapa_id
  left join public.pessoas pa on pa.id = a.criado_por
  where a.pessoa_id = v_alvo
  order by a.criado_em desc, a.id
  limit v_limite;
end $$;

comment on function public.meus_avisos(integer, uuid) is
  'T-61: os avisos de quem chama (até 200, padrão 80), do mais novo ao mais antigo, com número do job e do orçamento, '
  'cliente, etapa e quem avisou. Executor recebe valor nulo. p_pessoa_id de outra pessoa: só coordenação.';

revoke all on function public.meus_avisos(integer, uuid) from public, anon, authenticated, service_role;
grant execute on function public.meus_avisos(integer, uuid) to authenticated;
