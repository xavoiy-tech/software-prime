# Passagem de bastão entre chats do gerente (atualizada em 08/12/2026, à noite)

Leia este arquivo antes de agir. O estado das tarefas vale pelo painel (`npm run tarefa -- lista`); este texto guarda o que o painel não mostra. Atualize-o ou apague-o quando ficar velho.

A cota de créditos já esgotou duas vezes com trabalho no meio: **gaste pouco** (poucos agentes por vez, respostas curtas).

## Primeiro passo no chat novo
1. `npm.cmd run tarefa -- lista`, `gh pr list`, `git status -sb` e `git worktree list`.
2. Os agentes do chat antigo não passam para o novo. Um só gerente por vez: não retomar chats anteriores.

## Onde parou
Integradas hoje: T-121 A, T-75 B (migração do TJ já na homologação), T-85 A, T-84 A (#103) e T-86 A (#105). `verify` da main ok depois delas.

A cota acabou às 18:24 com agentes no meio. Retomada na mesma noite:

| Tarefa | Situação | Onde está |
|---|---|---|
| T-91 A | PR #106 aberto, falta revisão | — |
| T-90 A | PR #107 aberto, falta revisão | — |
| T-89 A | 1 commit + `src/domain/contasAPagar.ts` e teste sem commit, sem PR | `.claude/worktrees/agent-aea46c578f7c10643` |
| T-83 A2 | só a migração `20261208140000_financeiro.sql` escrita, sem commit; **não aplicada** na homologação; faltam testes, casos de permissão e tipos | `.claude/worktrees/agent-a5cc7b5217c30e313` |
| T-67 (PDF, caminho A) | pela metade, sem commit | `.claude/worktrees/agent-aa3e6654cc3a5ba6c` |

Cópia de segurança do que não tem commit: `D:\Software_prime_orcamentos\copia-retomada-08-12\` (apagar quando T-67, T-83 A2 e T-89 forem integradas). **Não limpar essas três worktrees.**

Ordem de retomada: revisões #106 e #107 + T-89 → T-83 A2 (destrava as partes B do financeiro) → T-67. Executor retoma na worktree existente (sem `isolation`).

## Decisões do desenvolvedor pendentes
- **T-10:** decisões 1 a 5 da spec (cópia de segurança e registro de erros) e confirmar se o Supabase está no plano gratuito.

## Reunião com a Fernanda (2ª rodada): ainda não aconteceu
- **Banco de homologação liberado pelo desenvolvedor em 08/12.** Preferir mudanças que não quebrem a versão que ela vai ver (só acrescentar). Os dados de teste em € e CA$ continuam para depois da reunião.
- Perguntas: `gestao/perguntas/Prime_perguntas_Fernanda_rodada_2_atualizado.docx` (o sem "atualizado" é o antigo). Roteiro: `gestao/perguntas/Prime_roteiro_teste_Fernanda.docx` (não cobre Calendário, Arquivo nem o menu novo).
- Link para mostrar (com o "Ver como"): https://pr-100-prime-sistema.prime-sistema.workers.dev . Logins `teste.*` na homologação.
- Dúvida nova que **trave** ou gere retrabalho vai nesse Word e na T-35 (editar o .docx com script Node e `fflate`).
- Depois da reunião: registrar as respostas na T-35, destravar as tarefas e rodar `npm.cmd run dados-teste -- --so externos`.

## Fila
1. Banco, uma migração por vez, data posterior à última: T-83 A2 → T-76 B, T-80 B, T-81 B → partes B do financeiro (T-84 a T-91) → telas (partes C). Ordem e avisos em cada spec (seção Revisão).
2. Esperam respostas: T-120, T-123, T-124, T-126, T-127, T-129 (11C); T-77 replanejar (pergunta 4); T-74 (pergunta 7); T-83 B (11 e 12) e C (13); T-103 (15); T-125 depois da T-84.
3. A T-100 já trouxe parte da T-120: conferir o que resta. Sem as partes B e C da T-84, "Jobs concluídos" do Arquivo fica vazio.

## Autorizações do desenvolvedor
Ver `.claude/agents/gerente.md` e `gestao/tarefas/T-113.md`: integrar PR aprovado, seguir e retomar trabalho, sem perguntar de novo. **Liberação de tela: pedir a cada vez**; ele responde "Libero". Depois: rótulo `aprovado-fernanda`, comentário "Conferência visual adiada (T-31)." e nota na T-31. **Produção (db:push, config push, segredos, deploy, função `logins`): só com ordem explícita.**

## Como falar com o desenvolvedor
Não é programador. Português simples, 1 a 4 linhas, só impacto no negócio e ações dele; sem relatar PRs, testes ou agentes.

## Cuidados que já custaram retrabalho
- Comandos do painel pelo **PowerShell** com `npm.cmd` (`tarefa publicar` falha pelo Bash).
- Antes de `integrar`, rodar `tarefa publicar`. `publicar` leva tudo que estiver em `gestao/`.
- Tarefa em partes: `integrar` marca como concluída; voltar o status para planejada e publicar.
- Revisor e planejador não fazem checkout na pasta principal (`gh pr diff` ou a worktree do executor).
- Tarefa sem spec: `tarefa editar T-xx --spec` e preencher os critérios antes de despachar.
- Migração na homologação antes de integrar pode derrubar o `rls` dos outros PRs: aplicar no fim e integrar logo.
- Nenhum teste de permissão grava na homologação; dados de teste ligados ao login do executor quebram o `rls`.
- Worktrees não têm `.env.homologacao`: usar `--ambiente D:\Software_prime_orcamentos\prime-sistema\.env.homologacao`.
- Falha no `e2e`: ler o log antes de repetir. PR antigo recebe correção da main com `gh pr update-branch <n>`.
- Dependência nova na main: `npm.cmd install` na pasta principal se o painel falhar na verificação (a T-67 acrescenta dependências).
- `.claude/settings.json` manda perguntar em `integrar`, deploy e banco de produção; o Claude não altera essas travas.

## Pendências de negócio e de limpeza
- Nada publicado em produção: faltam as migrações desde a Fase 1, a função `logins` + segredos e o deploy. **Banco antes da tela** (T-79 B: sem a coluna nova, os números de carga somem para os executores). Pelas moedas novas, pedir à equipe que recarregue o sistema (F5). Antes de usar em produção: T-129 e a cópia de segurança (T-10).
- Telas a conferir na T-31 (`npm.cmd run dev:homologacao`), incluindo "Reabrir" do Arquivo e a troca de dia no Calendário, nunca testados clicando.
- Ações futuras do desenvolvedor: T-07 (endereço próprio), T-21 (ajustes de escopo).
- Há muitas worktrees antigas em `.claude/worktrees/`: limpar quando nada estiver rodando, só as de tarefas concluídas.
