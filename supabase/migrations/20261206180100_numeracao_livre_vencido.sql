-- T-42 (N-10) — Livre vencido não trava a numeração (revisão do PR #38, item importante).
-- Um número livre que passou a estar em uso (ex.: livres importados antes dos jobs, T-23) ficava
-- sendo o menor livre em toda chamada e a geração do tipo falhava sem saída pelo sistema.
-- Agora proximo_numero descarta esse livre (marca usado_em, com registro na auditoria pelo
-- app.contexto) e passa ao próximo; o erro "já está em uso" fica só para a sequência, que o
-- ajuste do último número resolve. docs/14 §12.

create or replace function public.proximo_numero(p_tipo public.tipo_contador) returns integer
language plpgsql volatile security definer set search_path = public set lock_timeout = '5s' as $$
declare
  v_ultimo   integer;
  v_id       uuid;
  v_numero   integer;
  v_achou    boolean := false;
  v_contexto text;
begin
  if (auth.uid() is not null and not public.tem_perfil('{coordenacao,comercial}'))
     or (auth.uid() is null and auth.role() = 'anon') then
    raise exception 'Só a coordenação e o comercial geram números.';
  end if;
  if p_tipo is null then
    raise exception 'Informe o tipo de número.';
  end if;

  begin
    -- Fila única do tipo: quem chega depois espera aqui (até 5 s).
    select ultimo into v_ultimo from public.contadores where tipo = p_tipo for update;
    if not found then
      raise exception 'Contador de % não existe.', p_tipo;
    end if;

    -- Menor livre até o último usado (livres acima do contador não valem, como no protótipo).
    -- Livre que já está em uso (vencido): descartado com registro, e segue para o próximo.
    loop
      select id, numero into v_id, v_numero
      from public.numeros_livres
      where tipo = p_tipo and usado_em is null and numero <= v_ultimo
      order by numero
      limit 1
      for update;
      exit when not found;

      if public.numero_em_uso(p_tipo, v_numero) then
        v_contexto := current_setting('app.contexto', true);
        perform set_config('app.contexto',
          format('numeração: livre %s descartado (já em uso)', v_numero), true);
        update public.numeros_livres set usado_em = now() where id = v_id;
        perform set_config('app.contexto', coalesce(v_contexto, ''), true);
        continue;
      end if;

      update public.numeros_livres set usado_em = now() where id = v_id;
      v_achou := true;
      exit;
    end loop;

    if not v_achou then
      update public.contadores set ultimo = ultimo + 1 where tipo = p_tipo returning ultimo into v_numero;
      -- Livre igual ao novo número (sobrou acima do contador após um ajuste para baixo): neutraliza,
      -- para não ser entregue de novo.
      update public.numeros_livres set usado_em = now()
      where tipo = p_tipo and numero = v_numero and usado_em is null;
    end if;
  exception when lock_not_available then
    raise exception 'A numeração está ocupada por outra gravação. Tente de novo.'
      using errcode = 'lock_not_available';
  end;

  -- Contador atrasado (ex.: depois de importação): nunca entrega número que já existe.
  if not v_achou and public.numero_em_uso(p_tipo, v_numero) then
    raise exception 'O número % já está em uso. Ajuste o último número usado na numeração.', v_numero;
  end if;
  return v_numero;
end $$;

-- create or replace mantém os privilégios; repetido para deixar explícito.
revoke all on function public.proximo_numero(public.tipo_contador) from public, anon, authenticated, service_role;
