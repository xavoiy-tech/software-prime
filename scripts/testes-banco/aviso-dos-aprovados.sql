-- Teste da migração 20261230130000 (T-194: aviso ao financeiro dos jobs já aprovados sem aviso) contra o banco
-- descartável do CI (npm run teste:banco). Tudo roda numa transação que termina em ROLLBACK: nada fica gravado.
-- Usa as pessoas de teste `rls:*`. Monta jobs como o dono do banco, inclui o próprio arquivo da migração (\ir) duas
-- vezes e confere quem recebe, o que o aviso leva, quem fica de fora, que não duplica e que nada lançado muda.
-- Se algo estiver errado, para com "FALHOU: ..."; se tudo passar, devolve "tudo certo".

begin;

create function public._t_igual(p_nome text, p_obtido text, p_esperado text) returns void language plpgsql as $$
begin
  if p_obtido is distinct from p_esperado then
    raise exception 'FALHOU: % | esperava % | veio %', p_nome, p_esperado, p_obtido;
  end if;
end $$;

-- Um job (com o orçamento e a opção dele) no estado pedido; a cópia do aprovado vem pronta.
create function public._t_job(
  p_nome text, p_cliente uuid, p_numero integer, p_copia jsonb, p_aprovado_por uuid,
  p_renomeados boolean default false, p_transferida boolean default false,
  p_liberado boolean default false, p_cancelado boolean default false, p_desfeito boolean default false
) returns uuid language plpgsql as $$
declare
  v_orc uuid := gen_random_uuid();
  v_op  uuid := gen_random_uuid();
  v_job uuid := gen_random_uuid();
begin
  insert into public.orcamentos (id, numero_legado, cliente_id, moeda)
    values (v_orc, 'T194-' || p_nome || '-' || v_orc, p_cliente, 'BRL');
  insert into public.orcamento_opcoes (id, orcamento_id, moeda, numero) values (v_op, v_orc, 'BRL', 1);
  insert into public.jobs (id, orcamento_id, opcao_id, numero, orcamento_aprovado, aprovado_por, arquivos_renomeados,
                           pasta_transferida, liberado_em, cancelado_em, aprovacao_desfeita_em)
    values (v_job, v_orc, v_op, case when p_desfeito then null else p_numero end, p_copia, p_aprovado_por, p_renomeados,
            p_transferida, case when p_liberado then now() end, case when p_cancelado then now() end,
            case when p_desfeito then now() end);
  return v_job;
end $$;

create table public._t194 (nome text primary key, job_id uuid not null);
create table public._t194_antes (job_id uuid primary key, retrato text not null);

do $monta$
declare
  v_coord uuid;
  v_fin   uuid;
  v_cli   uuid;
  v_copia jsonb := '{"valor": "250.00", "moeda": "BRL", "opcao_numero": 1, "opcoes": [{}]}';
  v_duas  jsonb := '{"valor": "180.50", "moeda": "BRL", "opcao_numero": 2, "opcoes": [{}, {}]}';
  v_zero  jsonb := '{"valor": "0.00", "moeda": "BRL", "opcao_numero": 1, "opcoes": [{}]}';
begin
  select id into v_coord from public.pessoas where id_legado = 'rls:coordenacao';
  select id into v_fin from public.pessoas where id_legado = 'rls:financeiro';
  if v_coord is null or v_fin is null then
    raise exception 'FALHOU: pessoas de teste rls:* ausentes (npm run rls:preparar)';
  end if;
  insert into public.clientes (nome, tipo, moeda) values ('T194 Cliente', 'pj', 'BRL') returning id into v_cli;

  insert into public._t194 values
    ('pendente', public._t_job('pendente', v_cli, 999941, v_copia, v_coord)),
    ('opcao', public._t_job('opcao', v_cli, 999942, v_duas, v_coord)),
    ('zero', public._t_job('zero', v_cli, 999943, v_zero, v_coord)),
    ('uma_marca', public._t_job('uma_marca', v_cli, 999944, v_copia, v_coord, p_renomeados := true)),
    ('respondido', public._t_job('respondido', v_cli, 999945, v_copia, v_coord, true, true)),
    ('liberado', public._t_job('liberado', v_cli, 999946, v_copia, v_coord, p_liberado := true)),
    ('cancelado', public._t_job('cancelado', v_cli, 999947, v_copia, v_coord, p_cancelado := true)),
    ('desfeito', public._t_job('desfeito', v_cli, 999948, v_copia, v_coord, p_desfeito := true)),
    ('sem_copia', public._t_job('sem_copia', v_cli, 999949, null, v_coord)),
    ('ja_avisado', public._t_job('ja_avisado', v_cli, 999950, v_copia, v_coord));

  perform public.avisar('aprovado', p_job_id := (select job_id from public._t194 where nome = 'ja_avisado'),
                        p_perfis := '{financeiro}', p_valor := 250, p_moeda := 'BRL');

  insert into public._t194_antes
    select j.id, to_jsonb(j)::text from public.jobs j join public._t194 t on t.job_id = j.id;
end
$monta$;

-- A própria migração, duas vezes: a segunda não pode repetir aviso.
\ir ../../supabase/migrations/20261230130000_aviso_dos_ja_aprovados.sql
\ir ../../supabase/migrations/20261230130000_aviso_dos_ja_aprovados.sql

do $teste$
declare
  v_qtd_fin integer;
  v_nome    text;
begin
  select count(*) into v_qtd_fin from unnest(public.pessoas_por_perfil('{financeiro}'));
  perform public._t_igual('há financeiro para receber', (v_qtd_fin > 0)::text, 'true');

  foreach v_nome in array array['pendente', 'opcao', 'zero', 'uma_marca', 'liberado', 'ja_avisado'] loop
    perform public._t_igual(v_nome || ': um aviso por pessoa do financeiro, sem repetir',
      (select count(*) || '/' || count(distinct a.pessoa_id) from public.avisos a
       join public._t194 t on t.job_id = a.job_id where t.nome = v_nome and a.tipo = 'aprovado'),
      v_qtd_fin || '/' || v_qtd_fin);
  end loop;
  foreach v_nome in array array['respondido', 'cancelado', 'desfeito', 'sem_copia'] loop
    perform public._t_igual(v_nome || ': fica de fora',
      (select count(*)::text from public.avisos a join public._t194 t on t.job_id = a.job_id where t.nome = v_nome), '0');
  end loop;

  perform public._t_igual('pendente: valor, moeda, sem opção, sem texto e sem quem avisou',
    (select string_agg(distinct concat_ws('|', a.valor, a.moeda, a.dados::text, coalesce(a.texto, '-'),
                                          coalesce(a.criado_por::text, '-')), ';')
     from public.avisos a join public._t194 t on t.job_id = a.job_id where t.nome = 'pendente'),
    '250.00|BRL|{}|-|-');
  perform public._t_igual('opção: número da opção',
    (select string_agg(distinct concat_ws('|', a.valor, a.dados::text), ';')
     from public.avisos a join public._t194 t on t.job_id = a.job_id where t.nome = 'opcao'),
    '180.50|{"opcao": 2}');
  perform public._t_igual('valor zero também avisa',
    (select string_agg(distinct a.valor::text, ';')
     from public.avisos a join public._t194 t on t.job_id = a.job_id where t.nome = 'zero'),
    '0.00');
  perform public._t_igual('nenhum job montado mudou',
    (select count(*)::text from public.jobs j join public._t194_antes x on x.job_id = j.id
     where to_jsonb(j)::text <> x.retrato), '0');
end
$teste$;

select 'tudo certo' as resultado;

rollback;
