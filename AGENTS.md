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
| Checar tipos | `npm run typecheck` |
| Testes | `npm test` |
| Build | `npm run build` |
| Publicar | `npm run deploy` |
| Aplicar migrações no Supabase | `npm run db:push` |
| Gerar tipos do banco | `npm run db:types` |
| Criar login | `npm run criar-usuario -- <usuario> "<Nome>" <perfil> [num]` |

No Windows PowerShell a política de execução bloqueia `npm.ps1`/`npx.ps1`: use `npm.cmd` / `npx.cmd` (ou `& "C:\Program Files\nodejs\npm.cmd" ...`). Rode sempre a partir da pasta do projeto. Se `node`/`npx` não forem encontrados num shell novo, recarregue o PATH: `$env:Path = [Environment]::GetEnvironmentVariable('Path','Machine') + ';' + [Environment]::GetEnvironmentVariable('Path','User')`.

## Estrutura
```
src/domain/      regras puras + testes (*.test.ts): laudas, preço, prazo em dias úteis, etapas, status, custos
src/app/         telas e componentes (uma pasta por módulo quando crescer: orcamentos/, jobs/, ...)
src/lib/         cliente Supabase, auth, utilitários de infraestrutura
supabase/        config.jsonc, migrations/ (SQL versionado), functions/
scripts/         scripts locais (criar usuário, migrar dados do protótipo)
docs/            especificação de negócio (fonte da verdade, junto com o protótipo)
prototipo/       protótipo validado — referência de COMPORTAMENTO, não de arquitetura
referencias/     planilhas e modelos Word que o sistema substitui
dados/           dados reais (fora do Git)
```

## Regras inegociáveis
1. **Regras de negócio vêm de `docs/`.** Quando faltar algo, consulte o protótipo e `docs/12-achados-da-leitura-do-prototipo.md`. Se houver conflito ou ambiguidade, **pare e pergunte** — não invente regra. A lista de contradições abertas está em `docs/12`, seção 3.
2. **Regra de cálculo vai para `src/domain/` como função pura com teste.** Nada de cálculo de preço, prazo ou status dentro de componente.
3. **Dinheiro em centavos (inteiro)** no domínio e `numeric(14,2)` no banco. Nunca `float` para valor. Sempre guardar a moeda junto.
4. **Prazos em dias úteis** (sem sábado, domingo e feriados nacionais), salvo onde `docs/` disser o contrário.
5. **Permissão é no banco (RLS)**, não só na tela. Toda tabela nova nasce com `enable row level security` e políticas explícitas. Esconder botão é apenas conveniência.
6. **Nada de dado sensível no Git ou em serviço externo**: `dados/`, `referencias/planilhas/`, `referencias/fichas-executores/`, `.env*`. Dados bancários e CPF ficam em tabela separada, visível só para coordenação e financeiro.
7. **Nunca apagar dado real**: exclusão lógica (`ativo`, `arquivado_em`) e auditoria de jobs, prazos e valores.
8. **Interface limpa e em português** — veja a skill `interface-prime`. Sem placeholders, sem etiquetas redundantes, status não clicável.
9. **Não reproduzir bugs do protótipo** listados em `docs/12`, seção 5.
10. Configuração (CNPJ, chave Pix, cargos, assinaturas, capacidades por pessoa) vai para o **banco**, nunca fixa no código nem ligada ao primeiro nome de alguém.

## Fluxo de trabalho com agentes
Tarefas não triviais seguem **planejador → executor → revisor** (agentes em `.claude/agents/`):
1. **planejador** lê `docs/`, o protótipo e o código e devolve um plano com arquivos, passos, testes e perguntas abertas. Não escreve código.
2. **executor** implementa o plano aprovado, com testes, e roda `typecheck`, `test` e `build`.
3. **revisor** revisa o diff contra as regras deste arquivo e de `docs/`, procurando bugs, falhas de RLS e violações da interface. Não corrige: reporta.

Tarefa trivial (texto, estilo, um ajuste pontual) pode ir direto ao executor.

### Escolha de modelo e esforço (obrigatório)
Ao chamar qualquer um dos três agentes, classifique a tarefa e passe `model` e `effort` explicitamente:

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
- Commits curtos em português, no imperativo: `adiciona cálculo de prazo em dias úteis`.
- Antes de dizer que terminou: `npm run typecheck`, `npm test` e `npm run build` passando.
