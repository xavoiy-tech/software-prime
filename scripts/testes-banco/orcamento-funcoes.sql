-- Teste de comportamento das funções do orçamento (T-52) contra o banco descartável do CI (npm run teste:banco).
-- Tudo roda numa transação que termina em ROLLBACK: nada fica gravado (nem número gasto, nem cliente).
--
--   npx supabase db query -f scripts/testes-banco/orcamento-funcoes.sql
--
-- Usa as pessoas de teste `rls:*` (npm run rls:preparar). Se algo estiver errado, o script para com a
-- mensagem "FALHOU: ..."; se tudo passar, devolve uma linha "tudo certo".
-- O que NÃO cabe numa transação (duas sessões ao mesmo tempo) fica no PR: ver "Concorrência".

begin;

create function public._t_uid(p text) returns uuid language sql security definer set search_path = public as $$
  select user_id from public.pessoas where id_legado = 'rls:' || p
$$;
create function public._t_como(p text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', public._t_uid(p), 'role', 'authenticated')::text, true);
  set local role authenticated;
end $$;
create function public._t_anonimo() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '', true);
  set local role anon;
end $$;
-- Executa o comando e confirma que deu erro com o texto (ou o código) esperado.
create function public._t_erra(p_sql text, p_esperado text) returns void language plpgsql as $$
declare v text;
begin
  begin
    execute p_sql;
  exception when others then
    v := sqlerrm || ' [' || sqlstate || ']';
  end;
  if v is null then
    raise exception 'FALHOU: esperava erro "%" em: %', p_esperado, p_sql;
  end if;
  if position(p_esperado in v) = 0 then
    raise exception 'FALHOU: erro diferente em: %  |  veio: %  |  esperava: %', p_sql, v, p_esperado;
  end if;
end $$;
create function public._t_igual(p_nome text, p_obtido text, p_esperado text) returns void language plpgsql as $$
begin
  if p_obtido is distinct from p_esperado then
    raise exception 'FALHOU: % | esperava % | veio %', p_nome, p_esperado, p_obtido;
  end if;
end $$;
grant execute on function public._t_uid(text), public._t_como(text), public._t_anonimo(),
  public._t_erra(text, text), public._t_igual(text, text, text) to public;

do $teste$
declare
  v_perfil   text;
  v_ultimo0  integer;
  v_livres0  integer;
  v_livres1  integer;
  v_ultimo   integer;
  v_r1       jsonb;
  v_r2       jsonb;
  v_r3       jsonb;
  v_r4       jsonb;
  v_orc      uuid;
  v_orc2     uuid;
  v_cli      uuid;
  v_pf       jsonb;
  v_atual    timestamptz;
  v_antes    integer;
  v_id1      text;
  v_id2      text;
  v_enviado  timestamptz;
  v_motivo   text;
  v_idioma1  text;
  v_idioma2  text;
  v_ext      jsonb;
  v_ext2     jsonb;
  v_pessoa   uuid;
  v_aud      record;
  v_consultor uuid;
  v_func     text;
  v_args     text;
  v_funcoes  text[][] := array[
    ['reservar_numero_orcamento', $$'{}'::jsonb$$],
    ['criar_cliente_pendente', $$''$$],
    ['acrescentar_solicitante', $$'00000000-0000-0000-0000-000000000000'::uuid, ''$$],
    ['criar_externo_pendente', $$'', 'simples'$$],
    ['marcar_enviado', $$'00000000-0000-0000-0000-000000000000'::uuid$$],
    ['arquivar_orcamento', $$'00000000-0000-0000-0000-000000000000'::uuid, 'recusado'$$],
    ['reabrir_orcamento', $$'00000000-0000-0000-0000-000000000000'::uuid$$],
    ['descartar_orcamento', $$'00000000-0000-0000-0000-000000000000'::uuid$$],
    ['salvar_padrao_cartorio', $$null::numeric, null::numeric$$]
  ];
  v_linhas integer;
  i integer;
begin
  select id into v_consultor from public.pessoas where id_legado = 'rls:executor';
  if v_consultor is null then raise exception 'FALHOU: pessoas de teste rls:* ausentes (npm run rls:preparar)'; end if;
  select codigo into v_idioma1 from public.idiomas order by codigo limit 1;
  select codigo into v_idioma2 from public.idiomas order by codigo offset 1 limit 1;

  -- 1. Chave de nome: os mesmos casos do domínio (src/domain/orcamento/transicoes.test.ts) -------------------
  perform public._t_igual('chave 1', public.chave_de_nome(' Maria  da Silva '), 'maria da silva');
  perform public._t_igual('chave 2', public.chave_de_nome('ACME Ltda'), public.chave_de_nome('acme ltda'));
  if public.chave_de_nome('José') = public.chave_de_nome('Jose') then raise exception 'FALHOU: acento deveria diferir'; end if;
  perform public._t_igual('chave 3', public.chave_de_nome('   '), '');
  perform public._t_igual('chave 4', public.chave_de_nome(null), '');
  perform public._t_igual('chave 5', public.chave_de_nome(E'Ana\t\nLima'), 'ana lima');

  -- 2. Permissão: quem pode e quem não pode, em cada uma das 9 funções ---------------------------------------
  foreach v_perfil in array array['financeiro', 'executor', 'inativo'] loop
    perform public._t_como(v_perfil);
    for i in 1..array_length(v_funcoes, 1) loop
      perform public._t_erra(format('select public.%s(%s)', v_funcoes[i][1], v_funcoes[i][2]), '[42501]');
    end loop;
    reset role;
  end loop;
  perform public._t_anonimo();
  for i in 1..array_length(v_funcoes, 1) loop
    perform public._t_erra(format('select public.%s(%s)', v_funcoes[i][1], v_funcoes[i][2]), '[42501]');
  end loop;
  reset role;
  -- Coordenação e comercial passam da autorização e recusam só o dado inválido (mensagem do negócio).
  foreach v_perfil in array array['coordenacao', 'comercial'] loop
    perform public._t_como(v_perfil);
    perform public._t_erra('select public.reservar_numero_orcamento(''{}''::jsonb)', 'Informe o cliente');
    perform public._t_erra('select public.criar_cliente_pendente('''')', 'Informe o nome do cliente');
    perform public._t_erra('select public.acrescentar_solicitante(''00000000-0000-0000-0000-000000000000''::uuid, '''')', 'Informe o nome do solicitante');
    perform public._t_erra('select public.criar_externo_pendente('''', ''simples'')', 'Informe o nome do fornecedor');
    perform public._t_erra('select public.marcar_enviado(''00000000-0000-0000-0000-000000000000''::uuid)', 'Orçamento não encontrado');
    perform public._t_erra('select public.arquivar_orcamento(''00000000-0000-0000-0000-000000000000''::uuid, ''recusado'')', 'Orçamento não encontrado');
    perform public._t_erra('select public.reabrir_orcamento(''00000000-0000-0000-0000-000000000000''::uuid)', 'Orçamento não encontrado');
    perform public._t_erra('select public.descartar_orcamento(''00000000-0000-0000-0000-000000000000''::uuid)', 'Orçamento não encontrado');
    perform public._t_erra('select public.salvar_padrao_cartorio()', 'Informe o valor');
    reset role;
  end loop;

  -- 3. Gravação direta dos marcos: ninguém, nem a coordenação -------------------------------------------------
  foreach v_perfil in array array['coordenacao', 'comercial'] loop
    perform public._t_como(v_perfil);
    perform public._t_erra('update public.orcamentos set enviado_em = now() where false', '[42501]');
    perform public._t_erra('update public.orcamentos set arquivado_em = now() where false', '[42501]');
    perform public._t_erra('update public.orcamentos set motivo_arquivamento = ''recusado'' where false', '[42501]');
    perform public._t_erra('update public.orcamentos set numero = 1 where false', '[42501]');
    perform public._t_erra('insert into public.orcamentos (cliente_id, enviado_em) values (gen_random_uuid(), now())', '[42501]');
    perform public._t_erra('insert into public.orcamentos (cliente_id, arquivado_em) values (gen_random_uuid(), now())', '[42501]');
    perform public._t_erra('insert into public.orcamentos (cliente_id, numero) values (gen_random_uuid(), 1)', '[42501]');
    perform public._t_erra('delete from public.orcamentos where false', '[42501]');
    perform public._t_erra('delete from public.clientes where false', '[42501]');
    reset role;
  end loop;
  -- o comercial não altera a configuração direto (a política deixa 0 linhas); só a função dele
  perform public._t_como('comercial');
  update public.configuracao_empresa set preco_apostila = 1;
  get diagnostics v_linhas = row_count;
  if v_linhas <> 0 then raise exception 'FALHOU: comercial alterou configuracao_empresa direto'; end if;
  reset role;

  -- 4. Reservar número e cliente pendente -------------------------------------------------------------------------
  perform public._t_como('comercial');
  select ultimo into v_ultimo0 from public.contadores where tipo = 'orcamento';
  select count(*) into v_livres0 from public.numeros_livres where tipo = 'orcamento' and usado_em is null;

  v_r1 := public.reservar_numero_orcamento(jsonb_build_object(
    'cliente_nome', '  T52 Cliente   Novo ', 'cliente_tipo', 'pj', 'solicitante_nome', 'Fulana de Tal'));
  if (v_r1 ->> 'numero')::integer is null or (v_r1 ->> 'numero')::integer <= 0 then raise exception 'FALHOU: número vazio'; end if;
  -- sem número livre na fila, o número é o seguinte ao último
  if v_livres0 = 0 and (v_r1 ->> 'numero')::integer <> v_ultimo0 + 1 then
    raise exception 'FALHOU: número esperado %, veio %', v_ultimo0 + 1, v_r1 ->> 'numero';
  end if;
  perform public._t_igual('cliente criado', v_r1 ->> 'cliente_criado', 'true');
  perform public._t_igual('nome copiado e aparado', v_r1 ->> 'cliente_nome', 'T52 Cliente Novo');
  v_orc := (v_r1 ->> 'id')::uuid;
  v_cli := (v_r1 ->> 'cliente_id')::uuid;
  if (select count(*) from public.clientes where id = v_cli and pendente and moeda = 'BRL'
        and condicao_pagamento is null and tipo = 'pj') <> 1 then
    raise exception 'FALHOU: cliente PJ pendente (BRL, sem condição) não foi criado como esperado';
  end if;
  if (select count(*) from public.cliente_solicitantes where cliente_id = v_cli and ativo and nome = 'Fulana de Tal') <> 1 then
    raise exception 'FALHOU: PJ novo deveria ter 1 solicitante';
  end if;
  if (select solicitante_id from public.orcamentos where id = v_orc) is null then
    raise exception 'FALHOU: orçamento deveria apontar para o solicitante criado';
  end if;
  if (select count(*) from public.orcamentos where id = v_orc and recebido_em = (now() at time zone 'America/Sao_Paulo')::date
        and enviado_em is null and arquivado_em is null and consultor_id is null) <> 1 then
    raise exception 'FALHOU: orçamento mínimo deveria ter recebido_em = hoje e nenhum marco';
  end if;

  -- mesmo nome em outra caixa: o mesmo cliente, outro número; solicitante em outra caixa não duplica
  v_r2 := public.reservar_numero_orcamento(jsonb_build_object(
    'cliente_nome', 't52 cliente novo', 'cliente_tipo', 'pj', 'solicitante_nome', 'FULANA DE TAL'));
  perform public._t_igual('mesmo cliente', v_r2 ->> 'cliente_id', v_cli::text);
  perform public._t_igual('não criou de novo', v_r2 ->> 'cliente_criado', 'false');
  if (v_r2 ->> 'numero')::integer = (v_r1 ->> 'numero')::integer then raise exception 'FALHOU: números deveriam ser diferentes'; end if;
  if (select count(*) from public.cliente_solicitantes where cliente_id = v_cli) <> 1 then
    raise exception 'FALHOU: solicitante em outra caixa não deveria duplicar';
  end if;
  v_orc2 := (v_r2 ->> 'id')::uuid;

  -- PF novo: "À vista", sem solicitante, mesmo que informado
  v_r3 := public.reservar_numero_orcamento(jsonb_build_object(
    'cliente_nome', 'T52 Pessoa Física', 'cliente_tipo', 'pf', 'solicitante_nome', 'Ignorado'));
  if (select count(*) from public.clientes where id = (v_r3 ->> 'cliente_id')::uuid and pendente
        and condicao_pagamento = 'avista' and condicao_dias = 0) <> 1 then
    raise exception 'FALHOU: PF novo deveria nascer À vista';
  end if;
  if (select count(*) from public.cliente_solicitantes where cliente_id = (v_r3 ->> 'cliente_id')::uuid) <> 0 then
    raise exception 'FALHOU: PF não tem solicitante';
  end if;
  perform public._t_erra('select public.reservar_numero_orcamento(jsonb_build_object(''cliente_nome'', ''T52 Sem Tipo''))', 'informe se é pessoa física ou jurídica');
  perform public._t_erra('select public.reservar_numero_orcamento(jsonb_build_object(''cliente_id'', gen_random_uuid()))', 'Cliente não encontrado');
  perform public._t_erra('select public.reservar_numero_orcamento(jsonb_build_object(''cliente_id'', ''' || v_cli || ''', ''consultor_id'', gen_random_uuid()))', 'Consultor não encontrado');
  perform public._t_erra('select public.reservar_numero_orcamento(jsonb_build_object(''cliente_id'', ''abc''))', 'Dados inválidos');

  -- se o insert falha, o número volta
  select ultimo into v_antes from public.contadores where tipo = 'orcamento';
  perform public._t_erra('select public.reservar_numero_orcamento(jsonb_build_object(''cliente_id'', ''' || v_cli || ''', ''consultor_id'', gen_random_uuid()))', 'Consultor não encontrado');
  select ultimo into v_ultimo from public.contadores where tipo = 'orcamento';
  perform public._t_igual('número voltou', v_ultimo::text, v_antes::text);

  -- cliente desativado não reserva
  reset role;
  update public.clientes set ativo = false where id = (v_r3 ->> 'cliente_id')::uuid;
  perform public._t_como('comercial');
  perform public._t_erra('select public.reservar_numero_orcamento(jsonb_build_object(''cliente_id'', ''' || (v_r3 ->> 'cliente_id') || '''))', 'Cliente não encontrado ou desativado');

  -- T-140: só reais. O cliente não aceita outra moeda e o orçamento novo nasce em real.
  reset role;
  perform public._t_erra(format('update public.clientes set moeda = ''USD'' where id = %L', v_cli), 'clientes_somente_reais');
  perform public._t_erra(format('update public.clientes set moeda = ''EUR'' where id = %L', v_cli), 'clientes_somente_reais');
  perform public._t_como('comercial');
  v_r4 := public.reservar_numero_orcamento(jsonb_build_object('cliente_id', v_cli));
  if (select moeda from public.orcamentos where id = (v_r4 ->> 'id')::uuid) <> 'BRL' then
    raise exception 'FALHOU: orçamento novo deveria nascer em BRL';
  end if;
  reset role;
  perform public._t_erra(format('update public.orcamentos set moeda = ''CAD'' where id = %L', (v_r4 ->> 'id')::uuid), 'orcamentos_somente_reais');
  perform public._t_como('comercial');

  -- 5. Solicitante novo ---------------------------------------------------------------------------------------------
  v_id1 := public.acrescentar_solicitante(v_cli, '  Beltrano  ', 'b@x.com')::text;
  perform public._t_igual('mesmo solicitante em outra caixa', public.acrescentar_solicitante(v_cli, 'BELTRANO')::text, v_id1);
  if (select count(*) from public.cliente_solicitantes where cliente_id = v_cli and ativo) <> 2 then raise exception 'FALHOU: 2 solicitantes ativos'; end if;
  reset role;
  update public.cliente_solicitantes set ativo = false where id = v_id1::uuid;
  select atualizado_em into v_atual from public.clientes where id = v_cli;
  perform public._t_como('comercial');
  perform public._t_igual('reativa o desativado', public.acrescentar_solicitante(v_cli, 'beltrano')::text, v_id1);
  if not (select ativo from public.cliente_solicitantes where id = v_id1::uuid) then raise exception 'FALHOU: deveria reativar'; end if;
  perform public._t_erra('select public.acrescentar_solicitante(''' || (v_r3 ->> 'cliente_id') || '''::uuid, ''X'')', 'Cliente não encontrado ou desativado');
  reset role;
  update public.clientes set ativo = true where id = (v_r3 ->> 'cliente_id')::uuid;
  perform public._t_como('comercial');
  perform public._t_erra('select public.acrescentar_solicitante(''' || (v_r3 ->> 'cliente_id') || '''::uuid, ''X'')', 'pessoa física não tem solicitante');

  -- 6. Marcar como enviado ------------------------------------------------------------------------------------------
  select atualizado_em into v_atual from public.orcamentos where id = v_orc;
  perform public._t_erra('select public.marcar_enviado(''' || v_orc || ''')', 'Informe o consultor');
  reset role;
  update public.orcamentos set consultor_id = v_consultor where id = v_orc;
  perform public._t_como('comercial');
  perform public._t_erra('select public.marcar_enviado(''' || v_orc || ''')', 'Acrescente pelo menos um serviço');
  reset role;
  insert into public.orcamento_opcoes (orcamento_id, moeda, numero) select id, moeda, 1 from public.orcamentos where id = v_orc;
  insert into public.orcamento_itens (opcao_id, moeda, ordem, servico)
    select o.id, o.moeda, 0, 'simples' from public.orcamento_opcoes o where o.orcamento_id = v_orc;
  perform public._t_como('comercial');
  -- versão velha: PT409
  perform public._t_erra('select public.marcar_enviado(''' || v_orc || ''', ''2000-01-01T00:00:00Z'')', '[PT409]');
  select atualizado_em into v_atual from public.orcamentos where id = v_orc;
  v_enviado := public.marcar_enviado(v_orc, v_atual);
  if v_enviado is null or (select enviado_em from public.orcamentos where id = v_orc) is distinct from v_enviado then
    raise exception 'FALHOU: enviado_em não foi gravado';
  end if;
  perform public._t_erra('select public.marcar_enviado(''' || v_orc || ''')', 'já foi enviado');
  perform public._t_erra('select public.descartar_orcamento(''' || v_orc || ''')', 'Depois de enviado, use Arquivar');

  -- 7. Arquivar e reabrir ---------------------------------------------------------------------------------------------
  perform public._t_erra('select public.arquivar_orcamento(''' || v_orc || ''', ''descartado'')', 'Escolha o motivo');
  perform public._t_erra('select public.arquivar_orcamento(''' || v_orc || ''', null)', 'Escolha o motivo');
  perform public._t_erra('select public.arquivar_orcamento(''' || v_orc2 || ''', ''recusado'')', 'Só se arquiva um orçamento que já foi enviado');
  perform public._t_erra('select public.reabrir_orcamento(''' || v_orc || ''')', 'não está arquivado');
  perform public.arquivar_orcamento(v_orc, 'sem_resposta');
  if (select motivo_arquivamento::text from public.orcamentos where id = v_orc) <> 'sem_resposta'
     or (select arquivado_em from public.orcamentos where id = v_orc) is null then
    raise exception 'FALHOU: arquivamento não gravado';
  end if;
  perform public._t_erra('select public.arquivar_orcamento(''' || v_orc || ''', ''recusado'')', 'já está arquivado');
  perform public._t_erra('select public.marcar_enviado(''' || v_orc || ''')', 'está arquivado');
  perform public._t_erra('select public.descartar_orcamento(''' || v_orc || ''')', 'já está arquivado');
  perform public.reabrir_orcamento(v_orc);
  if (select arquivado_em from public.orcamentos where id = v_orc) is not null
     or (select motivo_arquivamento from public.orcamentos where id = v_orc) is not null
     or (select enviado_em from public.orcamentos where id = v_orc) is distinct from v_enviado then
    raise exception 'FALHOU: reabrir deveria limpar o arquivamento e manter o envio';
  end if;
  perform public.arquivar_orcamento(v_orc, 'recusado');

  -- 8. Descartar: arquiva com motivo próprio e não devolve o número -----------------------------------------------------
  select ultimo into v_antes from public.contadores where tipo = 'orcamento';
  select count(*) into v_livres1 from public.numeros_livres where tipo = 'orcamento';
  perform public.descartar_orcamento(v_orc2);
  perform public._t_igual('motivo descartado', (select motivo_arquivamento::text from public.orcamentos where id = v_orc2), 'descartado');
  if (select count(*) from public.numeros_livres where tipo = 'orcamento') <> v_livres1
     or exists (select 1 from public.numeros_livres where tipo = 'orcamento' and numero = (v_r2 ->> 'numero')::integer) then
    raise exception 'FALHOU: descartar não devolve o número';
  end if;
  select ultimo into v_ultimo from public.contadores where tipo = 'orcamento';
  perform public._t_igual('contador não mexeu', v_ultimo::text, v_antes::text);
  perform public._t_erra('select public.descartar_orcamento(''' || v_orc2 || ''')', 'já está arquivado');
  perform public.reabrir_orcamento(v_orc2);   -- reabre também o descartado
  perform public.descartar_orcamento(v_orc2); -- e descarta de novo
  perform public.reabrir_orcamento(v_orc2);

  -- 9. Com job (auxiliar forçado a verdadeiro): as quatro transições recusam ------------------------------------------------
  reset role;
  create or replace function public.orcamento_tem_job(p_orcamento_id uuid) returns boolean
    language sql stable security definer set search_path = public as $f$ select true $f$;
  perform public._t_como('comercial');
  perform public._t_erra('select public.marcar_enviado(''' || v_orc2 || ''')', 'já foi aprovado');
  perform public._t_erra('select public.arquivar_orcamento(''' || v_orc2 || ''', ''recusado'')', 'já foi aprovado');
  perform public._t_erra('select public.reabrir_orcamento(''' || v_orc || ''')', 'já foi aprovado');
  perform public._t_erra('select public.descartar_orcamento(''' || v_orc2 || ''')', 'já foi aprovado');
  reset role;
  create or replace function public.orcamento_tem_job(p_orcamento_id uuid) returns boolean
    language sql stable security definer set search_path = public as $f$ select false $f$;

  -- 10. Auditoria: quem fez e o quê -------------------------------------------------------------------------------------------
  select por, campos_alterados into v_aud from public.auditoria
    where tabela = 'orcamentos' and registro_id = v_orc::text and acao = 'update'
      and 'enviado_em' = any (campos_alterados)
    order by id desc limit 1;
  if v_aud.por is distinct from (select id from public.pessoas where id_legado = 'rls:comercial') then
    raise exception 'FALHOU: auditoria do envio sem a pessoa certa';
  end if;
  if not exists (select 1 from public.auditoria where tabela = 'orcamentos' and registro_id = v_orc::text
                 and acao = 'update' and campos_alterados = array['arquivado_em', 'motivo_arquivamento']) then
    raise exception 'FALHOU: auditoria do arquivamento sem os campos certos';
  end if;

  -- 11. Fornecedor novo ---------------------------------------------------------------------------------------------------------
  perform public._t_como('comercial');
  v_ext := public.criar_externo_pendente('  T52 Tradutor   Novo ', 'simples', v_idioma1, v_idioma2);
  perform public._t_igual('externo criado', v_ext ->> 'criado', 'true');
  v_pessoa := (v_ext ->> 'id')::uuid;
  reset role;
  if (select count(*) from public.pessoas where id = v_pessoa and tipo = 'EXT' and pendente and perfil is null
        and funcao = 'Tradutor externo' and num is null and nome = 'T52 Tradutor Novo') <> 1 then
    raise exception 'FALHOU: pessoa externa pendente';
  end if;
  if (select count(*) from public.externos where pessoa_id = v_pessoa and categorias = array['simples']::public.categoria_externo[]
        and pagamento_modo = 'dias' and pagamento_dias = 30) <> 1 then
    raise exception 'FALHOU: externos (30 dias)';
  end if;
  if (select count(*) from public.pessoa_pares where pessoa_id = v_pessoa and ativo
        and idioma_origem = v_idioma1 and idioma_destino = v_idioma2) <> 1 then
    raise exception 'FALHOU: par de idiomas';
  end if;
  if (select count(*) from public.regras_cobranca where pessoa_id = v_pessoa and ativo and unidade = 'manual'
        and etapa_cod = 'TRD' and valor is null and moeda = 'BRL' and palavras_por_lauda = 180) <> 1 then
    raise exception 'FALHOU: regra de cobrança manual';
  end if;
  perform public._t_como('comercial');
  v_ext2 := public.criar_externo_pendente('t52 TRADUTOR novo', 'simples', v_idioma1, v_idioma2);
  perform public._t_igual('não duplica', v_ext2 ->> 'criado', 'false');
  perform public._t_igual('mesmo id', v_ext2 ->> 'id', v_pessoa::text);
  v_ext := public.criar_externo_pendente('T52 Intérprete Novo', 'interpretacao', v_idioma1, v_idioma2);
  reset role;
  if (select count(*) from public.pessoas where id = (v_ext ->> 'id')::uuid and funcao = 'Intérprete' and pendente) <> 1
     or exists (select 1 from public.pessoa_pares where pessoa_id = (v_ext ->> 'id')::uuid)
     or (select etapa_cod from public.regras_cobranca where pessoa_id = (v_ext ->> 'id')::uuid) is not null then
    raise exception 'FALHOU: intérprete sem par e sem etapa';
  end if;
  perform public._t_como('comercial');
  -- nome de pessoa da equipe interna já existente: devolve a existente
  v_ext := public.criar_externo_pendente((select nome from public.pessoas where id = v_consultor), 'simples');
  perform public._t_igual('devolve a existente', v_ext ->> 'id', v_consultor::text);
  perform public._t_igual('não criou', v_ext ->> 'criado', 'false');
  perform public._t_erra('select public.reservar_numero_orcamento(jsonb_build_object(''cliente_id'', ''' || v_cli || ''', ''consultor_id'', ''' || v_pessoa || '''))', 'equipe interna');
  perform public._t_erra(format('select public.criar_externo_pendente(''T52 X'', ''simples'', %L, %L)', v_idioma1, v_idioma1), 'precisam ser diferentes');
  perform public._t_erra(format('select public.criar_externo_pendente(''T52 X'', ''simples'', %L, ''zzz'')', v_idioma1), 'Idioma não encontrado');
  perform public._t_erra(format('select public.criar_externo_pendente(''T52 X'', ''simples'', %L, null)', v_idioma1), 'dois idiomas');

  -- 11b. Homônimo desativado não volta como utilizável; consultor desativado não reserva número -------------------------
  perform public._t_igual('devolve o tipo', v_ext2 ->> 'tipo', 'EXT');
  perform public._t_igual('devolve ativo', v_ext2 ->> 'ativo', 'true');
  reset role;
  update public.pessoas set ativo = false where id = v_pessoa;
  perform public._t_como('comercial');
  perform public._t_erra('select public.criar_externo_pendente(''t52 tradutor novo'', ''simples'')', 'cadastro desativado');
  reset role;
  update public.pessoas set ativo = true where id = v_pessoa;
  update public.pessoas set ativo = false where id = v_consultor;
  perform public._t_como('comercial');
  select ultimo into v_antes from public.contadores where tipo = 'orcamento';
  perform public._t_erra('select public.reservar_numero_orcamento(jsonb_build_object(''cliente_id'', ''' || v_cli || ''', ''consultor_id'', ''' || v_consultor || '''))', 'consultor está desativado');
  select ultimo into v_ultimo from public.contadores where tipo = 'orcamento';
  perform public._t_igual('número voltou (consultor desativado)', v_ultimo::text, v_antes::text);
  reset role;
  update public.pessoas set ativo = true where id = v_consultor;
  perform public._t_como('comercial');

  -- 12. Padrão do cartório ----------------------------------------------------------------------------------------------------------
  perform public._t_como('comercial');
  perform public._t_erra('select public.salvar_padrao_cartorio(0)', 'maior que zero');
  perform public._t_erra('select public.salvar_padrao_cartorio(-5)', 'maior que zero');
  perform public._t_erra('select public.salvar_padrao_cartorio(1.005)', '2 casas');
  perform public._t_erra('select public.salvar_padrao_cartorio(10, 0)', 'maior que zero');
  perform public._t_erra('select public.salvar_padrao_cartorio(null, null)', 'Informe o valor');
  perform public._t_erra('select public.salvar_padrao_cartorio(1e15)', 'grande demais');
  reset role;
  -- sem o login do comercial nas marcas de auditoria do preparo
  perform set_config('request.jwt.claims', '', true);
  update public.configuracao_empresa set preco_apostila = 1, preco_reconhecimento_firma = 1;
  perform public._t_como('comercial');
  perform public._t_igual('apostila grava', public.salvar_padrao_cartorio(164.14)::text, 'true');
  perform public._t_igual('reconhecimento grava', public.salvar_padrao_cartorio(null, 33.5)::text, 'true');
  perform public._t_igual('igual ao atual não faz nada', public.salvar_padrao_cartorio(164.14, 33.5)::text, 'false');
  perform public._t_igual('só um valor altera só ele', public.salvar_padrao_cartorio(null, 40)::text, 'true');
  reset role;
  if (select preco_apostila from public.configuracao_empresa) <> 164.14
     or (select preco_reconhecimento_firma from public.configuracao_empresa) <> 40 then
    raise exception 'FALHOU: valores do cartório';
  end if;
  -- auditoria sem valores: só o nome do campo, uma linha por alteração e nenhuma para "igual ao atual"
  if (select count(*) from public.auditoria where tabela = 'configuracao_empresa' and acao = 'update'
        and em = now() and por = (select id from public.pessoas where id_legado = 'rls:comercial')) <> 3
     or exists (select 1 from public.auditoria where tabela = 'configuracao_empresa' and em = now()
                and (antes is not null or depois is not null)) then
    raise exception 'FALHOU: auditoria do cartório (3 linhas, sem valores)';
  end if;
  if not exists (select 1 from public.auditoria where tabela = 'configuracao_empresa' and em = now()
                 and campos_alterados = array['preco_apostila'])
     or (select count(*) from public.auditoria where tabela = 'configuracao_empresa' and em = now()
         and campos_alterados = array['preco_reconhecimento_firma']) < 2 then
    raise exception 'FALHOU: auditoria do cartório sem os campos certos';
  end if;
end
$teste$;

select 'tudo certo' as resultado;

rollback;
