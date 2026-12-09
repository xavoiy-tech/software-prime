-- T-86 (N-54, parte B) — Ajustes pedidos na revisão do PR #121, em migração nova (a 20261209110000 já está aplicada).
-- Só redefine duas funções, com a mesma assinatura e as mesmas permissões (create or replace mantém o grant):
--   registrar_emissao  (1) recusa vencimento anterior à emissão (um erro de ano faria a nota nascer "Vencida");
--                      (2) a chave do PDF precisa ter o formato de um arquivo .pdf (sem "..", sem barra no começo);
--                      (3) marca como lido o aviso "faturar" dos jobs da nota (o comercial emitiu: o sino não pede mais).
--   anexar_pdf_nota    (2) a mesma conferência do formato do PDF.
-- Nada de tabela, coluna ou grant novos; ninguém ganha delete.

create or replace function public.registrar_emissao(
  p_job_ids    uuid[],
  p_tipo       public.tipo_nota,
  p_numero     text,
  p_emissao    date,
  p_vencimento date default null,
  p_descricao  text default null,
  p_pdf_path   text default null
) returns jsonb
language plpgsql security definer set search_path = public, pg_temp set lock_timeout = '5s' as $$
declare
  v_eu      uuid := public.pessoa_atual_id();
  v_ids     uuid[];
  v_id      uuid;
  v_job     public.jobs;
  v_f       record;
  v_numero  text := btrim(coalesce(p_numero, ''));
  v_desc    text := nullif(btrim(coalesce(p_descricao, '')), '');
  v_pdf     text := nullif(btrim(coalesce(p_pdf_path, '')), '');
  v_cliente uuid;
  v_moeda   public.moeda;
  v_total   numeric(14,2) := 0;
  v_nota    public.documentos_fiscais;
  v_ligados integer;
  v_avisos  integer := 0;
  v_texto   text;
begin
  if v_eu is null or not public.tem_perfil('{coordenacao,comercial,financeiro}') then
    raise exception 'Você não tem permissão para emitir nota fiscal ou invoice.' using errcode = '42501';
  end if;
  if coalesce(cardinality(p_job_ids), 0) = 0 then
    raise exception 'Escolha ao menos um job para a nota.';
  end if;
  if array_position(p_job_ids, null) is not null then
    raise exception 'Job não encontrado.';
  end if;
  if p_tipo is null then
    raise exception 'Escolha se é nota fiscal ou invoice.';
  end if;
  if v_numero = '' then
    raise exception 'Informe o número da nota/fatura';
  end if;
  if p_emissao is null then
    raise exception 'Informe a data de emissão';
  end if;
  if p_vencimento is not null and p_vencimento < p_emissao then
    raise exception 'O vencimento não pode ser anterior à data de emissão.';
  end if;
  if v_pdf is not null and v_pdf !~* '^([A-Za-z0-9_-]+/)*[A-Za-z0-9_-]+\.pdf$' then
    raise exception 'O arquivo da nota precisa ser um PDF.';
  end if;

  -- Sem repetidos e em ordem de id: a mesma ordem de trava de todas as funções do financeiro.
  select coalesce(array_agg(x.id order by x.id), '{}') into v_ids from (select distinct unnest(p_job_ids) as id) x;
  foreach v_id in array v_ids loop
    v_job := public.job_travar(v_id);
    if v_job.aprovacao_desfeita_em is not null then
      raise exception 'Este job não está mais ativo.';
    end if;
    if v_job.cancelado_em is not null then
      raise exception 'Este job foi cancelado.';
    end if;
    perform 1 from public.faturamento_job(v_id);   -- recusa job sem a cópia congelada
  end loop;

  if exists (select 1 from public.pendencias_faturamento p where p.job_id = any (v_ids) and p.resolvida_em is null) then
    raise exception 'Há pendência registrada: clique em “Pendência resolvida” antes de emitir';
  end if;
  select count(distinct f.fj_cliente_id) as n_clientes, count(distinct f.fj_moeda) as n_moedas,
         min(f.fj_cliente_id::text) as um_cliente, min(f.fj_moeda::text) as uma_moeda
    into v_f
  from unnest(v_ids) as i(id), lateral public.faturamento_job(i.id) f;
  if v_f.n_clientes > 1 then
    raise exception 'Jobs de clientes diferentes não entram na mesma nota';
  end if;
  if v_f.n_moedas > 1 then
    raise exception 'Jobs em moedas diferentes não entram na mesma nota';
  end if;
  v_cliente := v_f.um_cliente::uuid;
  v_moeda := v_f.uma_moeda::public.moeda;
  if exists (
    select 1 from public.documento_fiscal_jobs v
    join public.documentos_fiscais d on d.id = v.documento_fiscal_id
    where v.job_id = any (v_ids) and d.estornado_em is null
  ) then
    raise exception 'Este job já tem nota emitida';
  end if;

  -- R1: o que precisa valer para o job pedir nota.
  foreach v_id in array v_ids loop
    select * into v_f from public.faturamento_job(v_id);
    if v_f.fj_pessoa_fisica then
      raise exception 'Pessoa física não tem emissão de nota fiscal ou invoice.';
    end if;
    if v_f.fj_documento = 'sem' then
      raise exception 'Este job é sem emissão de nota fiscal ou invoice.';
    end if;
    if v_f.fj_valor is null or v_f.fj_valor <= 0 then
      raise exception 'Este job não tem valor a faturar.';
    end if;
    if v_f.fj_documento::text <> (case p_tipo when 'invoice' then 'invoice' else 'nf' end) then
      raise exception 'O tipo da nota não confere com o documento fiscal do job.';
    end if;
    if v_f.fj_antecipado then
      if not exists (select 1 from public.recebimentos r where r.job_id = v_id and r.estornado_em is null) then
        raise exception 'A empresa que paga adiantado só recebe a nota depois do primeiro pagamento.';
      end if;
    elsif (select j.liberado_em from public.jobs j where j.id = v_id) is null then
      raise exception 'Este job ainda não foi liberado ao cliente.';
    end if;
    v_total := v_total + v_f.fj_valor;
  end loop;

  if exists (select 1 from public.documentos_fiscais d where d.tipo = p_tipo and d.numero = v_numero and d.estornado_em is null) then
    raise exception 'Já existe nota com este número.';
  end if;

  perform set_config('app.contexto', format('faturamento: nota %s emitida', v_numero), true);
  begin
    insert into public.documentos_fiscais (cliente_id, tipo, numero, emissao, vencimento, valor, moeda, descricao, pdf_path)
    values (v_cliente, p_tipo, v_numero, p_emissao, p_vencimento, v_total, v_moeda, v_desc, v_pdf)
    returning * into v_nota;
  exception when unique_violation then
    raise exception 'Já existe nota com este número.';
  end;

  insert into public.documento_fiscal_jobs (documento_fiscal_id, job_id, valor, moeda)
  select v_nota.id, i.id, f.fj_valor, v_moeda
  from unnest(v_ids) as i(id), lateral public.faturamento_job(i.id) f;
  if (select sum(v.valor) from public.documento_fiscal_jobs v where v.documento_fiscal_id = v_nota.id) is distinct from v_nota.valor then
    raise exception 'A soma dos jobs não confere com o valor da nota.';
  end if;

  -- R8: o dinheiro que entrou antes da nota passa a apontar para ela.
  update public.recebimentos r set documento_fiscal_id = v_nota.id
  where r.job_id = any (v_ids) and r.documento_fiscal_id is null and r.estornado_em is null;
  get diagnostics v_ligados = row_count;

  -- Emitida a nota, o aviso "faturar" do comercial não pede mais nada (como liberar_job faz com "pronto").
  update public.avisos set lido_em = now() where job_id = any (v_ids) and tipo = 'faturar' and lido_em is null;

  -- R9: quem não é do financeiro avisa o financeiro (um aviso por nota; o do primeiro job da lista).
  if not public.tem_perfil('{financeiro}') then
    v_texto := format('Nota %s emitida', v_numero)
      || case when p_vencimento is not null then ' · vencimento ' || to_char(p_vencimento, 'DD/MM/YYYY') else '' end;
    v_avisos := public.avisar(
      'nota',
      p_job_id := p_job_ids[1],
      p_perfis := '{financeiro}',
      p_sem_pessoa := v_eu,
      p_texto := v_texto,
      p_dados := jsonb_build_object('documento_fiscal_id', v_nota.id, 'numero', v_numero, 'job_ids', to_jsonb(v_ids))
    );
  end if;

  return jsonb_build_object(
    'documento_fiscal_id', v_nota.id, 'valor', v_nota.valor, 'moeda', v_nota.moeda,
    'recebimentos_ligados', v_ligados, 'avisos_criados', v_avisos
  );
end $$;

create or replace function public.anexar_pdf_nota(p_nota_id uuid, p_pdf_path text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp set lock_timeout = '5s' as $$
declare
  v_pdf  text := nullif(btrim(coalesce(p_pdf_path, '')), '');
  v_nota public.documentos_fiscais;
begin
  if public.pessoa_atual_id() is null or not public.tem_perfil('{coordenacao,comercial,financeiro}') then
    raise exception 'Você não tem permissão para anexar o PDF da nota.' using errcode = '42501';
  end if;
  if v_pdf is null then
    raise exception 'Informe o PDF da nota.';
  end if;
  if v_pdf !~* '^([A-Za-z0-9_-]+/)*[A-Za-z0-9_-]+\.pdf$' then
    raise exception 'O arquivo da nota precisa ser um PDF.';
  end if;
  begin
    select * into v_nota from public.documentos_fiscais d where d.id = p_nota_id for update;
  exception when lock_not_available then
    raise exception 'A nota está sendo gravada por outra pessoa. Tente de novo.' using errcode = '55P03';
  end;
  if v_nota.id is null then
    raise exception 'Nota não encontrada.';
  end if;
  if v_nota.estornado_em is not null then
    raise exception 'Esta nota foi estornada.';
  end if;

  perform set_config('app.contexto', format('faturamento: PDF da nota %s', v_nota.numero), true);
  update public.documentos_fiscais set pdf_path = v_pdf where id = v_nota.id returning * into v_nota;
  return jsonb_build_object('documento_fiscal_id', v_nota.id, 'pdf_path', v_nota.pdf_path);
end $$;
