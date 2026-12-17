-- T-103: registro de cada download da tela "Exportar dados" (docs/14 §4.24).
-- Guarda só QUEM baixou, QUANDO, QUAL conjunto e QUANTAS linhas: nenhum valor exportado é copiado para cá.
-- Só a coordenação lê. Ninguém grava direto (nem a coordenação): o registro entra só por registrar_exportacao(),
-- que a coordenação e o financeiro chamam. Sem alteração, sem exclusão e sem auditoria (histórico só de inserção).

-- 1. Tabela ----------------------------------------------------------------------------------------------------

create table public.exportacoes (
  id         uuid primary key default gen_random_uuid(),
  criado_em  timestamptz not null default now(),
  pessoa_id  uuid not null references public.pessoas (id),
  conjunto   text not null,
  linhas     integer not null,
  -- Lista fechada dos conjuntos de src/domain/exportacao.ts. Conjunto novo = migração nova que troca esta lista.
  constraint exportacoes_conjunto check (conjunto in (
    'clientes', 'solicitantes', 'precos-clientes', 'precos-padrao',
    'orcamentos', 'orcamento-itens',
    'jobs', 'etapas-e-partes',
    'a-receber', 'recebimentos', 'notas', 'jobs-das-notas', 'a-pagar', 'pagamentos-fornecedores',
    'equipe', 'externos', 'pares-dos-externos', 'regras-de-cobranca',
    'idiomas', 'funcoes', 'condicoes-de-pagamento', 'formas-de-pagamento', 'feriados-extras'
  )),
  constraint exportacoes_linhas check (linhas >= 0)
);

comment on table public.exportacoes is
  'Downloads da tela Exportar dados (T-103): quem, quando, qual conjunto e quantas linhas. Nunca guarda o conteúdo exportado. Só a coordenação lê; só se grava por registrar_exportacao().';

create index exportacoes_criado_em_idx on public.exportacoes (criado_em desc);

-- 2. Permissões (AGENTS.md regra 5) ------------------------------------------------------------------------------

alter table public.exportacoes enable row level security;

create policy exportacoes_leitura on public.exportacoes
for select to authenticated
using ((select public.eh_coordenacao()));

revoke all on table public.exportacoes from public, anon, authenticated, service_role;
grant select on table public.exportacoes to authenticated, service_role;

-- 3. Registrar ------------------------------------------------------------------------------------------------------

-- Coordenação e financeiro. A pessoa gravada é sempre a de quem chama (nunca uma informada pelo chamador).
create function public.registrar_exportacao(p_conjunto text, p_linhas integer) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_pessoa uuid := public.pessoa_atual_id();
begin
  if v_pessoa is null or coalesce(public.perfil_atual() not in ('coordenacao', 'financeiro'), true) then
    raise exception 'Sem permissão para exportar dados.' using errcode = '42501';
  end if;
  if p_conjunto is null or btrim(p_conjunto) = '' then
    raise exception 'Conjunto da exportação vazio.';
  end if;
  if p_linhas is null or p_linhas < 0 then
    raise exception 'Número de linhas da exportação inválido.';
  end if;
  -- A etapa e as partes dos jobs só a coordenação lê (T-125): o financeiro não registra esse conjunto.
  if p_conjunto = 'etapas-e-partes' and public.perfil_atual() <> 'coordenacao' then
    raise exception 'Sem permissão para exportar este conjunto.' using errcode = '42501';
  end if;

  insert into public.exportacoes (pessoa_id, conjunto, linhas)
  values (v_pessoa, p_conjunto, p_linhas);
end $$;

revoke all on function public.registrar_exportacao(text, integer) from public, anon, authenticated, service_role;
grant execute on function public.registrar_exportacao(text, integer) to authenticated;
