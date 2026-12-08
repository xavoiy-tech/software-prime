# Passagem de bastão entre chats do gerente (08/12/2026)

Leia este arquivo antes de agir. O estado das tarefas vale pelo painel (`npm run tarefa -- lista`); este texto guarda o que o painel não mostra. Atualize-o ou apague-o quando ficar velho.

## Primeiro passo no chat novo
1. `npm.cmd run tarefa -- lista`, `gh pr list`, `git status -sb` (main limpa e igual à origin).
2. Os agentes do chat antigo não passam para o novo. Um só gerente por vez: não retomar chats anteriores.

## Onde parou
Integradas: T-130, T-131, T-132, T-133, T-128, T-99 (Calendário), T-100 (Arquivo) e T-101 (menu por perfil, PR #93, 08/12).

**Próximo passo: T-102** ("Ver como"): planejar; se o plano pedir mudança no banco, a execução espera a reunião. T-103 espera a pergunta 15 e a T-10.

## Ausência do desenvolvedor (pedida em 08/12/2026)
Pediu para seguir executando o que der. Fila: T-102 (construção e revisão) → planos de T-75, T-76, T-80, T-81 → planos de T-83, T-67 (opções de PDF para ele decidir) e T-10. Plano que não mexa no banco pode ser executado. Sem migração na homologação, sem produção, sem deploy. Tela pronta espera "Libero", salvo se ele liberar adiantado.

## Reunião com a Fernanda (2ª rodada): ainda não aconteceu
- Confirmado pelo desenvolvedor em 07/12. **Até ela, não mexer no banco de homologação** (sem migração nem dados de teste).
- Perguntas: `gestao/perguntas/Prime_perguntas_Fernanda_rodada_2_atualizado.docx` (28 perguntas, com 7C TJ, 7D correção e 8F PDF; o sem "atualizado" é o antigo). Roteiro: `gestao/perguntas/Prime_roteiro_teste_Fernanda.docx` (não cobre Calendário nem Arquivo).
- Link para mostrar: https://pr-93-prime-sistema.prime-sistema.workers.dev (tem Calendário, Arquivo e o menu novo). Logins `teste.*` na homologação.
- Dúvidas novas que **travem** ou gerem retrabalho vão nesse Word (pedido dele) e na T-35; editar o .docx com script Node e `fflate`, não `.ps1`. As perguntas menores da T-99 e da T-100 ficaram só nas specs (valem os padrões provisórios).
- Depois da reunião: registrar as respostas na T-35, destravar as tarefas e rodar `npm.cmd run dados-teste -- --so externos` (exemplos em € e CA$).

## Fila depois da T-101
1. Depois da reunião, fila do banco (uma migração por vez, data posterior à última): **T-121** (plano pronto; esperava as perguntas 8 e 8A a 8E; sem resposta, valem os provisórios, menos o caso de dois idiomas e o Pix no e-mail) → T-83 e demais.
2. Livres com padrão provisório, mas devem mexer no banco (por isso esperam a reunião): T-75, T-76, T-80, T-81.
3. Esperam a 2ª rodada: T-120, T-123, T-124, T-126, T-127, T-129 (11C); T-77 replanejar (pergunta 4); T-74 (pergunta 7); T-125 depois da T-84.
4. Financeiro (T-83 em diante): antes, ler as notas das specs e as perguntas 11 a 14. T-86/T-87 têm critério novo (coluna Financeiro no Arquivo).
5. T-84: sem a liberação de job, "Jobs concluídos" do Arquivo fica vazio. A T-100 já trouxe a parte "sem cobrança, liberado, vai ao Arquivo": conferir o escopo restante da T-120.
6. T-67 (PDF) fica para depois e precisa de decisão do desenvolvedor sobre como gerar o PDF.

## Autorizações do desenvolvedor
Ver `.claude/agents/gerente.md` (T-113) e a spec `gestao/tarefas/T-113.md`. Resumo: integrar PR aprovado, seguir e retomar trabalho, usar a homologação, sem perguntar de novo. **Liberação de tela: pedir a cada vez** (o aplicativo bloqueia o rótulo sem isso); ele responde "Libero". Depois: rótulo `aprovado-fernanda`, comentário "Conferência visual adiada (T-31)." e nota na T-31. **Produção (db:push, config push, segredos, deploy, função `logins`): só com ordem explícita.**

## Como falar com o desenvolvedor
Não é programador. Português simples, 1 a 4 linhas, só impacto no negócio e ações dele; sem relatar PRs, testes ou agentes.

## Pedidos de permissão do aplicativo
`.claude/settings.json` manda perguntar em `integrar`, deploy e banco de produção. O Claude não altera essas travas; o desenvolvedor foi orientado a usar o modo Auto (`/permissions`) e, se quiser, retirar ele mesmo a regra de `integrar`. Use comandos curtos e separados (os liberados não perguntam).

## Cuidados que já custaram retrabalho
- Antes de `integrar`, rodar `tarefa publicar` (main com alteração pendente faz falhar). `publicar` leva tudo que estiver em `gestao/`.
- Revisor e planejador não fazem checkout na pasta principal (`gh pr diff` ou a worktree do executor).
- Tarefa sem spec: `tarefa editar T-xx --spec` e preencher os critérios antes de despachar.
- Migração na homologação antes de integrar pode derrubar o `rls` dos outros PRs: aplicar no fim e integrar logo.
- Nenhum teste de permissão grava na homologação; dados de teste ligados ao login do executor quebram o `rls`.
- Worktrees não têm `.env.homologacao`: usar `--ambiente D:\Software_prime_orcamentos\prime-sistema\.env.homologacao`.
- Tarefa em partes: depois de integrar uma, o status volta para planejada.
- `e2e`: a instabilidade do login foi tratada na T-132 (espera de até 30 s). Falha nova: ler o log antes de repetir (a última era um erro real de seletor). PR antigo recebe a correção com `gh pr update-branch <n>`.
- Dependência nova na main: rodar `npm.cmd install` na pasta principal se o painel falhar na verificação.
- No PowerShell, `npm.cmd`.

## Pendências de negócio e de limpeza
- Nada publicado em produção: faltam as migrações desde a Fase 1, a função `logins` + segredos e o deploy. **Ordem na publicação: banco antes da tela** (T-79 B: sem a coluna nova, os números de carga somem para todos os executores). Pelas moedas novas, pedir à equipe que recarregue o sistema (F5). Antes de usar em produção: T-129 (cartório em dólar) e T-10 (cópia de segurança).
- Perguntas para a Fernanda consolidadas na T-35. Telas a conferir na T-31 (`npm.cmd run dev:homologacao`); incluem o botão "Reabrir" do Arquivo e a troca de dia no Calendário, nunca testados clicando.
- Ações futuras do desenvolvedor: T-07 (endereço próprio), T-21 (ajustes de escopo).
- Há cerca de 90 worktrees antigas em `.claude/worktrees/`: limpar quando nada estiver rodando, só as de tarefas concluídas.
