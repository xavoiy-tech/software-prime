---
name: supabase-prime
description: Como trabalhar com o banco Supabase do sistema Prime — criar migrações SQL, políticas RLS por perfil (coordenacao, comercial, financeiro, executor), dinheiro e datas no Postgres, auditoria, tipos TypeScript, login por usuário e criação de contas. Use ao criar ou alterar tabelas, permissões, funções SQL, Edge Functions ou ao mexer em autenticação.
---

# Supabase no sistema Prime

## Ambiente
- Não há banco local na máquina do desenvolvedor (sem Docker). O projeto de produção está ligado com `npx supabase link`. O CI cria, a cada rodada, um **banco descartável** do zero (`supabase start`, todas as migrações do PR), testa permissões, funções e telas nele e o joga fora (T-187).
- Migrações em `supabase/migrations/AAAAMMDDHHMMSS_descricao.sql`. Aplicar na produção: `npm run db:push`. Depois: `npm run db:types` para atualizar `src/lib/database.types.ts`.
- **Nunca edite uma migração já aplicada**: crie outra.
- **A homologação guarda dados reais (T-187).** Executor e revisor nunca aplicam migração nem rodam SQL nela (nem `db push --remote`, nem `db query --remote`): a migração é provada pelo CI do PR, no banco descartável. Só o **gerente** aplica a migração na homologação (`--remote=yunoqldzhsbqcoqgvmji`), com o CI e a revisão do PR verdes, logo antes de integrar (com a cópia de segurança ligada, faz a cópia antes). Na homologação, só contagens: nunca consultar linhas. Aplicar na **produção** e mudar configuração de Auth (`npx supabase config push`) só com autorização explícita do usuário. Ao pedir, explique em poucas linhas, em português simples, o que muda para quem usa o sistema (o desenvolvedor não é programador) e separe o que ele precisa fazer do que o Claude faz.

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
- **Auditoria** (T-15, `docs/14` §14): toda tabela nova liga o gatilho genérico **na migração que a cria**, numa linha:
  - `select public.ativar_auditoria('public.<tabela>');` (chave `id`);
  - `select public.ativar_auditoria('public.<tabela>', '<coluna-chave>');` quando a chave é outra (`codigo`, `nome`, `pessoa_id`, `cliente_id`);
  - `select public.ativar_auditoria('public.<tabela>', '<coluna-chave>', true);` (**modo sem valores**) em tabela sensível (`pessoas_dados_sensiveis`, `cliente_dados_fiscais`, qualquer uma com CPF, CNPJ, conta ou Pix): grava só os nomes dos campos alterados, nunca os valores.
  - A guarda (`scripts/guardas.mjs`) recusa tabela criada sem essa linha. Exceção só com justificativa na spec, acrescentando a tabela em `SEM_AUDITORIA` (históricos só de inserção, como `prazo_historico`; tabelas só de leitura importadas, como `historico_planilhas`).
  - A tabela `auditoria` é imutável e só a coordenação lê; o app não grava nela. Ler: `useHistoricoAlteracoes(tabela, id)` (`src/lib/auditoria.ts`) e `descreverAlteracao` (`src/domain/auditoria.ts`).
  - Script com a chave de serviço identifica-se com `set local app.contexto = 'importacao T-23'` na transação; funções sem login informam o autor com `set_config('prime.autor', <pessoa_id>, true)`.
  - Históricos que o usuário vê (`prazo_historico`, `standby_periodos`, `trabalho_eventos`) continuam sendo tabelas próprias: a auditoria não os substitui.
- **Numeração** de orçamento e job: função SQL com `for update` / sequência no banco, com reaproveitamento de números livres (`docs/04`). Nunca calcular no navegador.
- Regra que precisa ser garantida (ex.: só coordenação aloca) vai em RLS ou em função `security definer` com checagem; esconder botão não basta.
- A chave `service_role` **nunca** vai para o front-end, para o Git ou para a Cloudflare. Só `.env.local` para scripts e segredos de Edge Functions.

## Login por usuário
- O app converte `usuario` em `usuario@VITE_LOGIN_DOMAIN` (`src/lib/supabase.ts`).
- Cadastro aberto desligado (`enable_signup: false`).
- **No dia a dia (T-19)**: a coordenação usa a tela **Acessos** (link no topo, só coordenação), que chama a Edge Function `logins` (`supabase/functions/logins/`): criar login de pessoa interna ativa, redefinir senha, desativar e reativar o acesso. Regras de usuário e senha em `src/domain/logins.ts` (a função importa o mesmo módulo, que por isso não tem imports).
- Desativar = `pessoas.login_desativado_em` (corta a RLS via `perfil_atual()`) + banimento no Auth (`ban_duration`). Nunca apagar o usuário do Auth.
- `user_id`, `usuario` e `login_desativado_em` são protegidos pelo gatilho `pessoas_protege_login`: pelo app ninguém os altera; só a chave de serviço (Edge Function, scripts) e o dono do banco.
- O script `npm run criar-usuario -- <usuario> "<Nome>" <perfil> [num]` (pede a senha no terminal) fica para o primeiro login de coordenação (sem coordenação não há quem use a tela) e para emergências. Redefinição de senha: pela coordenação, nunca por e-mail.
- Publicar a função: `npm run fn:deploy:hml` (homologação) e `npm run fn:deploy` (produção, só com autorização). Checklist de publicação em cada projeto (uma vez, com autorização), **os dois segredos**:
  - `LOGIN_DOMAIN` = o mesmo valor de `VITE_LOGIN_DOMAIN` (sem ele, "Criar login" responde "O servidor não está configurado").
  - `ORIGENS_PERMITIDAS` = endereços do sistema separados por vírgula; aceita `*` num trecho. Homologação: `http://localhost:5173,https://testes-prime-sistema.prime-sistema.workers.dev` (o endereço fixo de testes, onde a Fernanda, o comercial e o financeiro trocam a própria senha; as prévias `https://pr-*-...` saíram na T-187). Produção: `https://prime-sistema.prime-sistema.workers.dev` (mais o domínio próprio, quando houver). Sem ele, só `localhost:5173` chama a função e a tela mostra "Não foi possível falar com o servidor." (o log da função avisa que o segredo falta).
  - Comando: `npx supabase secrets set LOGIN_DOMAIN=<valor> ORIGENS_PERMITIDAS=<lista> --remote=<ref>`; conferir os nomes com `npx supabase secrets list --remote=<ref>`. `SUPABASE_URL` e as chaves já vêm do Supabase.
- Redefinir senha grava `pessoas.senha_redefinida_em` (função `login_registrar_senha`), para a auditoria mostrar quem redefiniu e de quem; a senha nunca vai para o banco. O log da função registra só ação, id do autor e id da pessoa.
- **Emergência, login sem dono**: se a função cair entre criar o usuário no Auth e ligá-lo à pessoa, sobra um usuário no Auth sem pessoa, e "Criar login" com aquele usuário passa a responder "Este usuário já existe.". Conferir no painel do Supabase (Authentication → Users) que o e-mail `<usuario>@<domínio>` não está em nenhuma `pessoas.user_id` e apagar esse usuário lá (único caso em que se apaga um usuário do Auth).
