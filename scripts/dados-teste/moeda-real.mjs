// Passa para reais o que o banco de teste já tem gravado em outra moeda (T-140, parte 1). Desde a T-187, só no
// banco descartável do CI (a homologação guarda dados reais e é recusada antes de conectar).
//
// Por que um script à parte: o `npm run dados-teste` não regrava essas linhas. A cópia congelada do job, os
// lançamentos do financeiro e as chaves (id, moeda) do orçamento são protegidos pelo banco e o bloco só insere o que
// falta. Aqui tudo é feito numa transação só: os gatilhos de proteção são desligados durante a conversão e religados
// no fim, e a transação inteira volta atrás se, ao final, sobrar qualquer linha fora do real.
//
// Regras da conversão (dados inventados, nada real):
//   - cliente, preços do cliente, regras de cobrança, orçamentos (e tudo que desce deles, por cascata): só a moeda
//     passa a BRL; os números ficam como foram digitados (o sistema não converte nada);
//   - recebimento e pagamento em outra moeda: o valor passa a ser o "valor em reais" que já estava gravado; moeda
//     BRL; cotação e valor em reais à parte ficam vazios;
//   - custo ligado a esse pagamento: acompanha a proporção do pagamento (valor em reais ÷ valor);
//   - cópia congelada do job (orcamento_aprovado): a moeda passa a BRL.
//
// Roda por: npm run dados-teste -- --so-moeda-real [--simular] [--yes]. A trava do dados-teste.mjs (só o banco
// descartável do CI) vale antes de qualquer conexão; --simular faz tudo e desfaz no fim (mostra o que mudaria).

/** Gatilhos de proteção desligados só durante a conversão (tabela → gatilho). */
export const GATILHOS = [
  ['jobs', 'jobs_protege'],
  ['orcamentos', 'orcamentos_protege'],
  ['recebimentos', 'recebimentos_valida'],
  ['pagamentos_fornecedores', 'pagamentos_fornecedores_valida'],
  ['custos', 'custos_valida'],
]

/** SQL da conversão. `aplicar`: false desfaz no fim (simulação). */
export function sqlMoedaReal({ aplicar = true } = {}) {
  const cmds = [
    '-- Gerado por scripts/dados-teste/moeda-real.mjs (só homologação, T-140).',
    'begin;',
    'create temp table _convertidas (tabela text, linhas bigint) on commit drop;',
    ...GATILHOS.map(([t, g]) => `alter table public.${t} disable trigger ${g};`),

    // Cadastros: só a moeda.
    "with u as (update public.clientes set moeda = 'BRL' where moeda <> 'BRL' returning 1) insert into _convertidas select 'clientes', count(*) from u;",
    "with u as (update public.cliente_precos set moeda = 'BRL' where moeda <> 'BRL' returning 1) insert into _convertidas select 'cliente_precos', count(*) from u;",
    "with u as (update public.regras_cobranca set moeda = 'BRL' where moeda <> 'BRL' returning 1) insert into _convertidas select 'regras_cobranca', count(*) from u;",
    "with u as (update public.taxas_arquivo set moeda = 'BRL' where moeda <> 'BRL' returning 1) insert into _convertidas select 'taxas_arquivo', count(*) from u;",
    "with u as (update public.precos_padrao set moeda = 'BRL' where moeda <> 'BRL' returning 1) insert into _convertidas select 'precos_padrao', count(*) from u;",
    "with u as (update public.configuracao_empresa set moeda_precos = 'BRL' where moeda_precos <> 'BRL' returning 1) insert into _convertidas select 'configuracao_empresa', count(*) from u;",

    // Orçamentos: a moeda desce sozinha para opções, itens, destinos, extras e profissionais (ON UPDATE CASCADE).
    "with u as (update public.orcamentos set moeda = 'BRL' where moeda <> 'BRL' returning 1) insert into _convertidas select 'orcamentos', count(*) from u;",

    // Cópia congelada do job: a moeda dentro do JSON.
    `with u as (
  update public.jobs
     set orcamento_aprovado = replace(replace(replace(orcamento_aprovado::text, '"USD"', '"BRL"'), '"EUR"', '"BRL"'), '"CAD"', '"BRL"')::jsonb
   where orcamento_aprovado::text ~ '"(USD|EUR|CAD)"'
  returning 1
) insert into _convertidas select 'jobs (cópia do orçamento)', count(*) from u;`,

    // Recebimentos: o valor passa a ser o valor em reais já gravado.
    `with u as (
  update public.recebimentos
     set valor = coalesce(valor_brl, valor), moeda = 'BRL', cotacao = null, valor_brl = null
   where moeda <> 'BRL'
  returning 1
) insert into _convertidas select 'recebimentos', count(*) from u;`,

    // Pagamentos a fornecedores e os custos ligados a eles, num comando só (a chave composta com a moeda é checada no fim).
    `with cu as (
  update public.custos c
     set valor_manual = case when c.valor_manual is null then null else round(c.valor_manual * coalesce(p.valor_brl, p.valor) / p.valor, 2) end,
         valor_final = round(c.valor_final * coalesce(p.valor_brl, p.valor) / p.valor, 2),
         moeda = 'BRL'
    from public.pagamentos_fornecedores p
   where c.pagamento_id = p.id and p.moeda <> 'BRL'
  returning 1
), sem_pagamento as (
  update public.custos set moeda = 'BRL' where moeda <> 'BRL' and pagamento_id is null returning 1
), pg as (
  update public.pagamentos_fornecedores
     set valor = coalesce(valor_brl, valor), moeda = 'BRL', cotacao = null, valor_brl = null
   where moeda <> 'BRL'
  returning 1
)
insert into _convertidas
select 'custos', (select count(*) from cu) + (select count(*) from sem_pagamento)
union all select 'pagamentos_fornecedores', count(*) from pg;`,

    ...GATILHOS.map(([t, g]) => `alter table public.${t} enable trigger ${g};`),

    // Conferência: nenhuma linha fora do real em coluna do tipo moeda, na configuração nem na cópia dos jobs.
    `do $$
declare r record; n bigint; falta text := '';
begin
  for r in select table_name, column_name from information_schema.columns
            where table_schema = 'public' and udt_name = 'moeda' loop
    execute format('select count(*) from public.%I where %I <> ''BRL''', r.table_name, r.column_name) into n;
    if n > 0 then falta := falta || r.table_name || '.' || r.column_name || ' (' || n || ') '; end if;
  end loop;
  select count(*) into n from public.configuracao_empresa where moeda_precos <> 'BRL';
  if n > 0 then falta := falta || 'configuracao_empresa (' || n || ') '; end if;
  select count(*) into n from public.jobs where orcamento_aprovado::text ~ '"(USD|EUR|CAD)"';
  if n > 0 then falta := falta || 'jobs, cópia do orçamento (' || n || ') '; end if;
  select count(*) into n from public.recebimentos where cotacao is not null or valor_brl is not null;
  if n > 0 then falta := falta || 'recebimentos com cotação (' || n || ') '; end if;
  select count(*) into n from public.pagamentos_fornecedores where cotacao is not null or valor_brl is not null;
  if n > 0 then falta := falta || 'pagamentos com cotação (' || n || ') '; end if;
  if falta <> '' then
    raise exception 'Ainda há registro fora do real: %', falta;
  end if;
end $$;`,

    "select json_build_object('criados', 0, 'atualizados', coalesce((select sum(linhas) from _convertidas), 0), 'por_tabela', (select coalesce(json_object_agg(tabela, linhas), '{}'::json) from _convertidas where linhas > 0))::text as resultado;",
    aplicar ? 'commit;' : 'rollback;',
    '',
  ]
  return cmds.join('\n')
}
