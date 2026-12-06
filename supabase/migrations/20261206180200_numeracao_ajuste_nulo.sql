-- T-42 (N-10) — Ajuste do último número com valor nulo cai na restrição "não nulo" (23502).
-- O gatilho recusava nulo com a mensagem de "negativo" (P0001). Agora deixa o nulo seguir para o
-- not null da coluna, que é o erro esperado pelo teste de permissões da T-04 (scripts/rls): a
-- alteração de teste põe a coluna em nulo e nunca grava. O resto do gatilho não muda.

create or replace function public.contadores_antes_de_alterar() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_maximo integer;
  v_nome   text := case new.tipo when 'orcamento' then 'orçamento' else 'job' end;
begin
  if new.tipo is distinct from old.tipo then
    raise exception 'O tipo do contador não pode ser alterado.';
  end if;
  if new.ultimo is null then
    return new;  -- o not null da coluna recusa (23502)
  end if;
  if new.ultimo < 0 then
    raise exception 'O último número usado não pode ser negativo.';
  end if;
  if new.ultimo >= 2147483647 then
    raise exception 'Número grande demais.';
  end if;
  if new.ultimo < old.ultimo then
    v_maximo := public.numero_maximo_em_uso(new.tipo);
    if new.ultimo < v_maximo then
      raise exception 'Não dá para voltar o último número de % para %: o número % já está em uso.',
        v_nome, new.ultimo, v_maximo;
    end if;
  end if;
  new.atualizado_por := public.pessoa_atual_id();
  return new;
end $$;

revoke all on function public.contadores_antes_de_alterar() from public, anon, authenticated, service_role;
