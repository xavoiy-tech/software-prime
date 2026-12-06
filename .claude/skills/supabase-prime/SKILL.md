---
name: supabase-prime
description: Como trabalhar com o banco Supabase do sistema Prime — criar migrações SQL, políticas RLS por perfil (coordenacao, comercial, financeiro, executor), dinheiro e datas no Postgres, auditoria, tipos TypeScript, login por usuário e criação de contas. Use ao criar ou alterar tabelas, permissões, funções SQL, Edge Functions ou ao mexer em autenticação.
---

# Supabase no sistema Prime

## Ambiente
- Não há banco local (sem Docker). Trabalhamos contra o projeto na nuvem, ligado com `npx supabase link`.
- Migrações em `supabase/migrations/AAAAMMDDHHMMSS_descricao.sql`. Aplicar: `npm run db:push`. Depois: `npm run db:types` para atualizar `src/lib/database.types.ts`.
- **Nunca edite uma migração já aplicada**: crie outra.
- Aplicar migração no banco remoto e mudar configuração de Auth (`npx supabase config push`) só com autorização explícita do usuário. Ao pedir, explique em português simples o que muda para quem usa o sistema (o desenvolvedor não é programador) e separe o que ele precisa fazer do que o Claude faz.

- Supabase CLI v3: comandos no projeto remoto exigem `--remote` (ex.: `db push --remote`) e, sem terminal interativo, `--yes`. Antes de `config push`, rode `config diff`: ele envia **tudo** que o `config.jsonc` declara (pode desligar MFA, confirmações etc.).
- `projects api-keys` devolve a chave secreta **mascarada**; use `--reveal` para obter o valor real.

## Perfis e funções de apoio (migração `fundacao`)
- `public.perfil` = `coordenacao | comercial | financeiro | executor`.
- `public.perfil_atual()` → perfil de quem está logado (null se sem acesso ou inativo).
- `public.eh_coordenacao()` → boolean.
- A pessoa logada é `pessoas.user_id = auth.uid()`.

## Padrão de toda tabela nova
```sql
create table public.exemplos (
  id            uuid primary key default gen_random_uuid(),
  -- ...
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create trigger exemplos_atualizado_em before update on public.exemplos
  for each row execute function public.tocar_atualizado_em();
alter table public.exemplos enable row level security;
-- políticas explícitas por operação e perfil; sem política de delete se não houver exclusão
```

## Regras
- **Dinheiro**: `numeric(14,2)` + coluna `moeda` (`BRL`/`USD`). No TypeScript, centavos inteiros.
- **Datas de prazo**: `date` + `time` separado quando houver horário. Timestamps de evento: `timestamptz`.
- **Dados sensíveis** (dados bancários, CPF/CNPJ de fornecedor) em tabela própria, com RLS só para `coordenacao` e `financeiro`.
- **Exclusão lógica** (`ativo`, `arquivado_em`, `cancelado_em`). Sem `delete` pelo app em dados de negócio.
- **Auditoria** de jobs, prazos e valores: tabela de histórico alimentada por trigger (quem, quando, antes, depois).
- **Numeração** de orçamento e job: função SQL com `for update` / sequência no banco, com reaproveitamento de números livres (`docs/04`). Nunca calcular no navegador.
- Regra que precisa ser garantida (ex.: só coordenação aloca) vai em RLS ou em função `security definer` com checagem; esconder botão não basta.
- A chave `service_role` **nunca** vai para o front-end, para o Git ou para a Cloudflare. Só `.env.local` para scripts e segredos de Edge Functions.

## Login por usuário
- O app converte `usuario` em `usuario@VITE_LOGIN_DOMAIN` (`src/lib/supabase.ts`).
- Cadastro aberto desligado (`enable_signup: false`). Contas: `npm run criar-usuario -- <usuario> "<Nome>" <perfil> [num]` (pede a senha no terminal). Mais tarde, uma tela/Edge Function só para a coordenação.
- Redefinição de senha: pela coordenação (mesmo script), não por e-mail.
