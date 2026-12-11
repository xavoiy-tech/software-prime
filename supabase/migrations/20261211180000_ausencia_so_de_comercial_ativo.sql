-- T-156 (revisão do PR #187) — A marca "Ausente" não fica presa: ela só existe em quem é do comercial interno ativo.
-- Antes, quem era marcado ausente e depois desativado (ou mudava de perfil) mantinha a marca gravada; o banco a ignorava
-- enquanto a pessoa estava fora, mas ao reativá-la meses depois ela voltava "ausente" sem ninguém ter marcado, e a
-- coordenação passava a liberar os jobs dela sem saber.
--
-- `job_e_da_coordenadora` (20261211170000) já só conta como ausente o comercial ativo; não muda. Acrescenta só: (1) um
-- gatilho que limpa a marca quando a pessoa deixa de ser comercial interno ativo, (2) a limpeza do que já ficou preso e
-- (3) `definir_ausencia` confere a coordenação antes de olhar os dados (como as demais funções).
-- Espelho: src/domain/job/liberacao.ts (`mapaDeAusencia`) e a etiqueta da tela Equipe.

create function public.pessoas_limpa_ausencia() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  if new.ausente and not (new.tipo = 'INT' and new.ativo and new.perfil = 'comercial') then
    new.ausente := false;
  end if;
  return new;
end $$;

comment on function public.pessoas_limpa_ausencia() is
  'T-156 (gatilho): pessoas.ausente só vale para comercial interno ativo; desativar ou mudar de perfil limpa a marca.';

revoke all on function public.pessoas_limpa_ausencia() from public, anon, authenticated, service_role;

create trigger pessoas_limpa_ausencia
before insert or update on public.pessoas
for each row execute function public.pessoas_limpa_ausencia();

-- O que já ficou preso (o gatilho limpa a linha ao atualizá-la; nada se apaga).
update public.pessoas set ausente = false
where ausente and not (tipo = 'INT' and ativo and perfil = 'comercial');

-- Mesma função, mesma assinatura e permissões; só a ordem das conferências muda (a coordenação primeiro).
create or replace function public.definir_ausencia(p_pessoa_id uuid, p_ausente boolean) returns jsonb
language plpgsql security invoker set search_path = public, pg_temp set lock_timeout = '5s' as $$
declare
  v_pessoa public.pessoas;
begin
  if not public.eh_coordenacao() then
    raise exception 'Só a coordenação marca a ausência.' using errcode = '42501';
  end if;
  if p_ausente is null then
    raise exception 'Dados inválidos (ausência).';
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

revoke all on function public.definir_ausencia(uuid, boolean) from public, anon, authenticated, service_role;
grant execute on function public.definir_ausencia(uuid, boolean) to authenticated;
