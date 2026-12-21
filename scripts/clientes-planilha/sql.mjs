// SQL da carga da planilha de clientes (T-126, parte 2). Puro: recebe os clientes já mapeados pelo domínio
// (`paraCarga`, src/domain/importacao/clientesDaPlanilha.ts) e devolve um texto SQL único, que roda numa transação:
//   guarda: existe o login rls.coordenacao (só a homologação tem; a produção não) → senão para com PTH01;
//   dados em jsonb entre aspas-dólar com marca sorteada (conferida: não aparece no texto dos dados);
//   clientes: insert … on conflict (id_legado) do nothing; nome que já existe com outra origem fica de fora;
//   solicitante, preços e endereço só dos inseridos agora;
//   no gravar, cliente de outra origem diferente do número aceito → para com PTH02;
//   fim: uma linha "CONTAGENS chave=n …" e rollback (simular) ou commit (gravar).
// O texto gerado tem dado real: vai só para um arquivo temporário apagado no fim (carregar.mjs), nunca para a tela.

import { randomBytes } from 'node:crypto'

export const MODOS = ['simular', 'gravar']

/** Códigos de erro próprios (o carregador mostra só o código e a explicação fixa). */
export const ERROS_DA_CARGA = {
  PTH01: 'o banco não tem o login rls.coordenacao: não parece a homologação (nada foi gravado)',
  PTH02:
    'o número de clientes de outra origem não é o aceito em --aceito-outros-clientes (nada foi gravado; rode --simular e confira)',
}

/** Chaves da linha final de contagens, na ordem em que o SQL as escreve. */
export const CHAVES_DAS_CONTAGENS = [
  'na_planilha',
  'inseridos',
  'ja_carregados',
  'nomes_de_outra_origem',
  'clientes_de_outra_origem',
  'solicitantes',
  'precos',
  'enderecos',
  'clientes_da_planilha_no_banco',
]

function sortearMarca() {
  return `carga_${randomBytes(8).toString('hex')}`
}

/** Marca de aspas-dólar que não aparece no texto (tenta de novo se aparecer). */
export function escolherMarca(texto, sortear = sortearMarca) {
  for (let i = 0; i < 20; i++) {
    const marca = sortear()
    if (!/^[a-z_][a-z0-9_]*$/.test(marca)) throw new Error('marca de aspas-dólar inválida')
    if (!texto.includes(`$${marca}$`) && !texto.includes(marca)) return marca
  }
  throw new Error('não foi possível sortear uma marca de aspas-dólar livre')
}

/**
 * Monta o SQL da carga. `clientes` = saída de `paraCarga`. `modo`: 'simular' (rollback) ou 'gravar' (commit).
 * `outrosAceitos`: no gravar, quantos clientes de outra origem podem existir (padrão 0).
 */
export function montarSql(clientes, { modo, outrosAceitos = 0, sortear } = {}) {
  if (!MODOS.includes(modo)) throw new Error('modo da carga inválido')
  if (!Array.isArray(clientes)) throw new Error('lista de clientes inválida')
  if (!Number.isSafeInteger(outrosAceitos) || outrosAceitos < 0) throw new Error('--aceito-outros-clientes inválido')
  const dados = JSON.stringify(clientes)
  const marca = escolherMarca(dados, sortear)
  const fim = modo === 'gravar' ? 'commit;' : 'rollback;'
  const conferenciaOutros =
    modo === 'gravar'
      ? `
do $outros$
begin
  if (select count(*) from public.clientes where origem <> 'planilha') <> ${outrosAceitos} then
    raise exception using errcode = 'PTH02', message = 'outros clientes';
  end if;
end
$outros$;
`
      : ''

  return `-- Carga da planilha de clientes (T-126). Gerado por scripts/clientes-planilha/sql.mjs (modo ${modo}).
begin;

-- Guarda: só a homologação tem o login de teste rls.coordenacao.
do $guarda$
begin
  if not exists (select 1 from auth.users where lower(split_part(email, '@', 1)) = 'rls.coordenacao') then
    raise exception using errcode = 'PTH01', message = 'guarda';
  end if;
end
$guarda$;
${conferenciaOutros}
select set_config('app.contexto', 'T-126: carga da planilha de clientes', true);

create temp table _carga on commit drop as
select x.*, e.ordem::integer as ordem
from jsonb_array_elements($${marca}$${dados}$${marca}$::jsonb) with ordinality as e(item, ordem)
cross join lateral jsonb_to_record(e.item) as x(
  id_legado text, nome text, email text, telefone text, cliente_desde date, follow_up_ultimo date,
  condicao_pagamento text, condicao_dias integer, condicao_texto text, forma_pagamento text,
  particularidades_trabalho text, obs text, solicitante text, endereco text, precos jsonb
);

-- Já carregados (mesmo id_legado) e nomes que já existem no sistema com outra origem (ficam de fora).
create temp table _ja on commit drop as
select c.id_legado from _carga c where exists (select 1 from public.clientes k where k.id_legado = c.id_legado);

create temp table _outra_origem on commit drop as
select c.id_legado from _carga c
where not exists (select 1 from _ja j where j.id_legado = c.id_legado)
  and exists (
    select 1 from public.clientes k
    where k.origem <> 'planilha' and public.chave_de_nome(k.nome) = public.chave_de_nome(c.nome)
  );

create temp table _novos (id uuid not null, id_legado text not null) on commit drop;

with inseridos as (
  insert into public.clientes (
    nome, tipo, email, telefone, cliente_desde, atendente_id, moeda, condicao_pagamento, condicao_dias,
    condicao_texto, documento_fiscal, forma_pagamento, particularidades_trabalho, obs, follow_up_ultimo,
    pendente, ativo, id_legado, origem
  )
  select c.nome, null, c.email, c.telefone, c.cliente_desde, null, 'BRL', c.condicao_pagamento, c.condicao_dias,
         c.condicao_texto, 'nf', c.forma_pagamento, c.particularidades_trabalho, c.obs, c.follow_up_ultimo,
         false, true, c.id_legado, 'planilha'
  from _carga c
  where not exists (select 1 from _outra_origem o where o.id_legado = c.id_legado)
  order by c.ordem
  on conflict (id_legado) do nothing
  returning id, id_legado
)
insert into _novos (id, id_legado) select id, id_legado from inseridos;

insert into public.cliente_solicitantes (cliente_id, nome)
select n.id, c.solicitante
from _novos n join _carga c on c.id_legado = n.id_legado
where c.solicitante is not null;

insert into public.cliente_dados_fiscais (cliente_id, endereco)
select n.id, c.endereco
from _novos n join _carga c on c.id_legado = n.id_legado
where c.endereco is not null;

insert into public.cliente_precos (cliente_id, servico, direcao, unidade, valor, moeda)
select n.id, (p ->> 'servico')::public.servico_preco, nullif(p ->> 'direcao', '')::public.direcao,
       (p ->> 'unidade')::public.unidade, (p ->> 'valor')::numeric(14,4), 'BRL'
from _novos n
join _carga c on c.id_legado = n.id_legado
cross join lateral jsonb_array_elements(coalesce(c.precos, '[]'::jsonb)) as p;

-- Só contagens (nenhum valor de linha).
select 'CONTAGENS'
  || ' na_planilha=' || (select count(*) from _carga)
  || ' inseridos=' || (select count(*) from _novos)
  || ' ja_carregados=' || (select count(*) from _ja)
  || ' nomes_de_outra_origem=' || (select count(*) from _outra_origem)
  || ' clientes_de_outra_origem=' || (select count(*) from public.clientes where origem <> 'planilha')
  || ' solicitantes=' || (select count(*) from public.cliente_solicitantes s join _novos n on n.id = s.cliente_id)
  || ' precos=' || (select count(*) from public.cliente_precos p join _novos n on n.id = p.cliente_id)
  || ' enderecos=' || (select count(*) from public.cliente_dados_fiscais f join _novos n on n.id = f.cliente_id)
  || ' clientes_da_planilha_no_banco=' || (select count(*) from public.clientes where origem = 'planilha')
  as resultado;

${fim}
`
}

/** "CONTAGENS a=1 b=2" na saída do comando → { a: 1, b: 2 } (só as chaves conhecidas); ausente → null. */
export function lerContagens(saida) {
  const m = /CONTAGENS((?: [a-z_]+=\d+)+)/.exec(String(saida ?? ''))
  if (!m) return null
  const r = {}
  for (const [, chave, n] of m[1].matchAll(/ ([a-z_]+)=(\d+)/g))
    if (CHAVES_DAS_CONTAGENS.includes(chave)) r[chave] = Number(n)
  return CHAVES_DAS_CONTAGENS.every((k) => k in r) ? r : null
}

const CONFERIR_ANTES =
  'não dá para saber se a carga foi gravada: confira com --simular (ele diz quantos já estão carregados) antes de ' +
  'rodar --gravar de novo'

/**
 * Erro do banco → texto seguro: só o código SQLSTATE e o nome da restrição (a mensagem pode trazer valor de célula).
 * Erro com código do banco aborta a transação (o commit é o último comando): nada gravado. Sem código, no gravar,
 * não se sabe (pode ter falhado depois do commit): o texto manda conferir.
 */
export function erroSeguro(saida, modo = 'simular') {
  const s = String(saida ?? '')
  const codigo = /SQLSTATE[^0-9A-Z]{0,4}([0-9A-Z]{5})/.exec(s)?.[1] ?? null
  const restricao = /constraint\s*\\?"([a-z0-9_]+)\\?"/i.exec(s)?.[1] ?? null
  if (codigo && ERROS_DA_CARGA[codigo]) return `${codigo}: ${ERROS_DA_CARGA[codigo]}`
  if (codigo) return `erro do banco ${codigo}${restricao ? ` (restrição ${restricao})` : ''}; nada foi gravado`
  if (/access token|not logged in|supabase login/i.test(s))
    return 'a CLI do Supabase não está conectada à conta (rode npx supabase login); nada foi executado'
  if (modo === 'gravar') return `o comando falhou sem código do banco (saída omitida por segurança); ${CONFERIR_ANTES}`
  return 'o comando falhou sem código do banco (saída omitida por segurança); nada foi gravado (simulação)'
}

/**
 * Saída do comando → { ok: true, contagens } ou { ok: false, mensagem } (texto seguro). Comando sem erro e sem a
 * linha de contagens: no simular nada fica (a transação termina em rollback); no gravar a carga pode ter sido gravada.
 */
export function resultadoDaCarga({ status, saida }, modo) {
  if (status === 0) {
    const contagens = lerContagens(saida)
    if (contagens) return { ok: true, contagens }
    return {
      ok: false,
      mensagem:
        modo === 'gravar'
          ? `o comando terminou sem erro, mas a linha de contagens não veio; ${CONFERIR_ANTES}`
          : 'a simulação terminou sem a linha de contagens; nada foi gravado (a simulação é sempre desfeita)',
    }
  }
  return { ok: false, mensagem: erroSeguro(saida, modo) }
}
