# AGENTS.md — instruções para agentes de código

Sistema web interno da **Prime Translations** que substitui as planilhas de orçamentos, jobs, alocação, executores e financeiro. Contexto de negócio, pessoas e decisões em [PROJECT.md](PROJECT.md); regras detalhadas em [docs/](docs/).

## Stack
- **Front-end**: React 19 + TypeScript + Vite, React Router, TanStack Query. SPA.
- **Back-end**: Supabase — Postgres, Auth (login por usuário + senha), RLS para permissões, Realtime, Storage, Edge Functions quando precisar de servidor.
- **Hospedagem**: Cloudflare Workers (static assets, `wrangler.jsonc`), endereço provisório `*.workers.dev`.
- **Testes**: Vitest para regras de domínio. Playwright nos fluxos principais (a adicionar).
- **Código**: GitHub, repositório privado.

## Comandos
| Para | Comando |
|---|---|
| Rodar local | `npm run dev` (http://localhost:5173) |
| **Verificar tudo** (guardas, tipos, lint, testes, build; só imprime falhas) | `npm run verify` |
| Formatar e corrigir lint | `npm run format` |
| Painel de tarefas | `npm run tarefa -- nova\|status\|editar\|lista\|ver\|checar\|publicar` |
| PR: abrir / situação / integrar | `npm run pr -- abrir` · `npm run pr -- situacao <n>` · `npm run pr -- integrar <n>` |
| Dados de teste inventados **só no banco descartável do CI** (T-187: recusa a homologação e a produção antes de conectar; no CI, `scripts/ci/banco-descartavel.mjs` roda sozinho) | `npm run dados-teste` · `-- limpar` (desativa, nunca apaga) · `-- status` · `--so equipe,externos,clientes` · `--yes` |
| Carregar a planilha de clientes (T-126) **só na homologação** (ref fixa; recusa produção e `--linked`; planilha no projeto só em `dados/`; mostra só contagens). Já usado em 21/12/2026: 652 clientes carregados | `npm run clientes:planilha -- <arquivo.xlsx>` (conferir, sem conectar) · `--simular` (transação desfeita) · `--gravar --confirmo homologacao [--aceito-outros-clientes N]` |
| Logins de teste de permissão `rls.*` **só no banco descartável do CI** (cria/reativa, gera a senha e a grava no `.env.homologacao` temporário do CI sem mostrá-la; recusa a homologação e a produção) | `npm run rls:preparar` · `-- --rotacionar` (senha nova) · `--yes` |
| Testar permissões por perfil (nunca grava; só no banco descartável do CI, job `banco`; recusa a homologação e a produção). Comportamento do banco, concorrência e telas idem: `teste:banco`, `teste:concorrencia*`, `teste:e2e` | `npm run teste:rls` |
| Abrir o sistema apontando para a homologação (só o desenvolvedor; ela tem dados reais: agente nenhum usa isto para olhar telas) | `npm run dev:homologacao` |
| Endereço fixo de testes (main + homologação, com dados reais; faixa "AMBIENTE DE TESTE"; atualizado pelo CI a cada push na main, sem comando; único lugar de teste da Fernanda, sem prévia por PR) | `https://testes-prime-sistema.prime-sistema.workers.dev` (T-184, `docs/13`) |
| Ver as falhas registradas pelo sistema, agrupadas (só leitura; `erros:hml` mostra só origem, tela, código e quantidade; `erros` lê `.env.local`: produção só com autorização) | `npm run erros:hml -- [--dias 7] [--limite 20]` · `npm run erros` |
| Índice do protótipo | `npm run indice-prototipo` |
| Publicar (só com autorização; na main) | `npm run pr -- deploy [--acompanhar]` (GitHub Actions) · emergência: `npm run deploy` (da máquina) |
| Login na homologação | `npm run criar-usuario:hml -- <usuario> "<Nome>" <perfil>` (lê `.env.homologacao`) |
| Aplicar migrações no Supabase (produção; só com autorização) | `npm run db:push` (pede confirmação no terminal; o Claude, autorizado, usa `npm run db:push -- --yes`) |
| Gerar tipos do banco | `npm run db:types` |
| Criar login (só o primeiro de coordenação e emergências; no dia a dia, tela **Acessos**) | `npm run criar-usuario -- <usuario> "<Nome>" <perfil> [num]` |
| Marcar ou tirar um admin por comando (o primeiro admin; quem recupera o admin, T-182) | homologação: `npm run suporte:hml -- admin <usuario> [--tirar]` (lê só `.env.homologacao`) · produção (só com autorização): `npm run suporte -- admin <usuario> [--tirar] --yes` |
| Publicar a Edge Function `logins` | homologação: `npm run fn:deploy:hml` · produção (só com autorização): `npm run fn:deploy`. Uma vez por projeto, com autorização: `npx supabase secrets set LOGIN_DOMAIN=<igual a VITE_LOGIN_DOMAIN> ORIGENS_PERMITIDAS=<endereços> --remote=<ref>` |

No Windows PowerShell a política de execução bloqueia `npm.ps1`/`npx.ps1`: use `npm.cmd` / `npx.cmd` (ou `& "C:\Program Files\nodejs\npm.cmd" ...`). Rode sempre a partir da pasta do projeto. Se `node`/`npx` não forem encontrados num shell novo, recarregue o PATH: `$env:Path = [Environment]::GetEnvironmentVariable('Path','Machine') + ';' + [Environment]::GetEnvironmentVariable('Path','User')`.

## Estrutura
```
src/domain/      regras puras + testes (*.test.ts): laudas, preço, prazo em dias úteis, etapas, status, custos
src/app/         telas e componentes (uma pasta por módulo quando crescer: orcamentos/, jobs/, ...)
src/lib/         cliente Supabase, auth, utilitários de infraestrutura
supabase/        config.jsonc, migrations/ (SQL versionado), functions/
scripts/         scripts locais (verify, guardas, tarefa, pr, hooks/, criar usuário, migração)
gestao/          PAINEL.md (tarefas T-xx) e tarefas/T-xx.md (specs) — só mudam na main
docs/            especificação de negócio (fonte da verdade, junto com o protótipo)
prototipo/       protótipo validado — referência de COMPORTAMENTO; INDICE.md = função → linha
referencias/     planilhas e modelos Word que o sistema substitui
dados/           dados reais (fora do Git)
```

## Regras inegociáveis
1. **Regras de negócio vêm de `docs/`.** Quando faltar algo, consulte o protótipo e `docs/12-achados-da-leitura-do-prototipo.md`. Se houver conflito ou ambiguidade, **pare e pergunte** — não invente regra. A lista de contradições abertas está em `docs/12`, seção 3.
2. **Regra de cálculo vai para `src/domain/` como função pura com teste.** Nada de cálculo de preço, prazo ou status dentro de componente.
3. **Dinheiro**: totais, valores a receber e a pagar em `numeric(14,2)`; preço unitário (por palavra, lauda etc.) pode ter 4 casas, `numeric(14,4)`. No domínio, centavos inteiros para totais e decimal exato para unitários. Nunca `float` para valor. Sempre guardar a moeda junto.
4. **Prazos em dias úteis** (sem sábado, domingo e feriados nacionais), salvo onde `docs/` disser o contrário.
5. **Permissão é no banco (RLS)**, não só na tela. Toda tabela nova nasce com `enable row level security`, políticas explícitas e **grants explícitos** (`authenticated` só com o que as políticas usam; nada para `anon`; `delete` para ninguém, salvo exceção documentada). Sem grant, a RLS sozinha dá "permission denied" na homologação. Esconder botão é apenas conveniência. Modelo de dados oficial: `docs/14`. **Tabela nova ou função executável nova acrescenta o caso de permissão** em `scripts/rls/casos/` no mesmo PR (quem lê, insere e altera por perfil); o `npm run verify` falha se faltar.
6. **Nada de dado sensível no Git ou em serviço externo**: `dados/`, `referencias/planilhas/`, `referencias/fichas-executores/`, `.env*`. Dados bancários e CPF/CNPJ de pessoas (equipe e fornecedores) ficam em tabela separada, visível só para coordenação e financeiro; o documento fiscal do **cliente** (CPF/CNPJ/Tax ID) também é lido pelo comercial, que emite a nota, e nunca por executor (`docs/14` §13). A auditoria dessas tabelas não copia os valores.
7. **Nunca apagar dado real**: exclusão lógica (`ativo`, `arquivado_em`) e auditoria de jobs, prazos e valores.
8. **Interface limpa e em português** — veja a skill `interface-prime`. Sem placeholders, sem etiquetas redundantes, status não clicável.
9. **Não reproduzir bugs do protótipo** listados em `docs/12`, seção 5.
10. Configuração (CNPJ, chave Pix, cargos, assinaturas, capacidades por pessoa) vai para o **banco**, nunca fixa no código nem ligada ao primeiro nome de alguém.
11. **A homologação guarda dado real** (desde 21/12/2026, T-187: os 652 clientes das planilhas e o que vier depois, que segue para a produção). Nunca grave dado inventado nela, nunca a esvazie e nunca consulte linhas: só contagens. Testes e dados inventados só no banco descartável do CI. Migração na homologação só pelo gerente, com CI e revisão verdes, logo antes de integrar.

## Fluxo de trabalho com agentes
O gerente responde ao desenvolvedor de forma **curta**: só o que afeta o negócio ou exige ação dele, sem relatar o processo interno (revisões, testes, PRs, agentes, código).

Detalhes em `docs/13-fluxo-de-desenvolvimento.md`. Agentes em `.claude/agents/`:
1. **gerente**: papel da sessão principal na main. Registra a tarefa `T-xx`, escolhe a faixa, despacha os demais, confere os portões e integra.
2. **planejador** (faixas difícil e muito complexa, ou média com regra de negócio): grava o plano na spec `gestao/tarefas/T-xx.md`. Não escreve código.
3. **executor**: numa worktree, branch `T-xx-descricao`, implementa com testes, commita e abre o PR com `npm run pr -- abrir`.
4. **revisor**: só quando o PR tem `precisa-revisao` (domínio, banco/RLS, login). Julga regra de negócio e permissões; o que é objetivo já foi checado por script.

### Escolha de modelo e esforço (obrigatório)
Ao chamar planejador, executor ou revisor, use a faixa da tarefa e passe `model` e `effort` explicitamente:

| Complexidade | Exemplos | model | effort |
|---|---|---|---|
| **Fácil** | texto, estilo, renomear, ajuste num arquivo sem regra de negócio | `sonnet` | `medium` |
| **Média** | tela ou CRUD simples, regra já documentada e direta, poucos arquivos | `sonnet` | `medium` |
| **Difícil** | cálculo de preço/prazo/dias úteis/status, políticas RLS, migração de esquema, mudança que cruza módulos | `sonnet` | `high` |
| **Muito complexa** | arquitetura ou modelo de dados de um módulo inteiro, motor de etapas/fluxo do job, migração dos dados do protótipo, geração de Word/PDF, concorrência, segurança | `opus` | `high` |

Na dúvida entre duas faixas, use a mais alta. O revisor recebe a mesma faixa da tarefa que revisa.

## Convenções
- Nomes de domínio em **português** (`orcamento`, `job`, `etapa`, `prazoCliente`), iguais aos de `docs/02-glossario.md`. Código e commits podem misturar termos técnicos em inglês.
- Banco: `snake_case`, tabelas no plural, `id uuid`, `criado_em`/`atualizado_em`. Uma migração por mudança, nunca editar migração já aplicada.
- Commits curtos em português, no imperativo, com o ID da tarefa: `T-12: adiciona cálculo de prazo em dias úteis` (o hook `commit-msg` exige). Atualização só do painel: `painel: ...`.
- Branch: `T-12-descricao-curta`. Push direto na main só para `gestao/`; código entra por PR.
- Antes de dizer que terminou: `npm run verify` passando (o hook de parada também roda).
