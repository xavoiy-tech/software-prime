# Passagem de bastão entre chats do gerente (07/12/2026)

Leia este arquivo antes de agir. O estado das tarefas vale pelo painel (`npm run tarefa -- lista`); este texto guarda o que o painel não mostra. Atualize-o ou apague-o quando ficar velho.

## Primeiro passo no chat novo
1. `npm.cmd run tarefa -- lista`, `gh pr list`, `git status -sb` (main limpa e igual à origin).
2. Os agentes do chat antigo não passam para o novo.

## Trabalho em andamento
07/12/2026 (fim da tarde): integradas T-69, T-59, T-66, T-70, T-73, T-79, T-82, T-114, T-115, T-116, T-72 e T-71 inteiras. T-118 e T-119 integradas. T-121 e T-122 planejadas e **paradas até o fim da reunião** (não mexer no banco de homologação durante a demonstração; link usado: prévia do PR #82). Quando voltarem as respostas: registrar na T-35 e iniciar T-121, depois T-122. Até a reunião, dúvidas novas vão para `gestao/perguntas/Prime_perguntas_Fernanda_rodada_2_atualizado.docx` (pedido do desenvolvedor). O desenvolvedor está em reunião com a Fernanda (versão de teste: prévia do PR #80; 2ª rodada de perguntas entregue; respostas da 1ª na T-35). `e2e` falhou duas vezes à toa no login (07/12); se repetir, abrir tarefa. Tarefa em partes: depois de integrar uma, o status volta para planejada. Liberação de tela: pedir ao desenvolvedor a cada vez (o aplicativo bloqueia o rótulo sem isso). Dependência nova na main: rodar `npm.cmd install` na pasta principal se o painel falhar na verificação. Financeiro (T-83 em diante): antes de começar, ler as notas das specs e as perguntas 11 a 14 da 2ª rodada. Histórico das planilhas cancelado.

T-117 e T-122 integradas. **Esperando o desenvolvedor:** T-97 (Visão Geral, PR #85), revisada e corrigida; com a liberação, integrar e começar a T-130 (janela do job). Falta rodar `npm.cmd run dados-teste -- --so externos` (exemplos em € e CA$) só depois da reunião, porque prévias antigas (até #83) não reconhecem essas moedas. Na publicação em produção, pedir à equipe que recarregue o sistema (F5) por causa das moedas novas.

## Fila (ordem combinada)
1. Fila do banco (uma migração por vez, data posterior à última): **T-119** → T-121 → T-122 → T-83 e demais. Bloqueadas pela 2ª rodada: T-120, T-123, T-124, T-126, T-127; T-77 replanejar (pergunta 4); T-125 depois da T-84.
2. Sem migração, em paralelo se não mexerem nos mesmos arquivos: T-118, T-117, T-97 etc. T-128 (documentos) quando nenhuma outra estiver editando `docs/`.
3. T-67 (PDF) precisa de decisão do desenvolvedor sobre como gerar o PDF.

## Autorizações do desenvolvedor
Ver `.claude/agents/gerente.md` (T-113) e a spec `gestao/tarefas/T-113.md`. Resumo: integrar PR aprovado, seguir e retomar trabalho, usar a homologação, sem perguntar de novo. **Produção (db:push, config push, segredos, deploy, função `logins`): só com ordem explícita.**

## Como falar com o desenvolvedor
Não é programador. Português simples, 1 a 4 linhas, só impacto no negócio e ações dele; sem relatar PRs, testes ou agentes.

## Pedidos de permissão do aplicativo
`.claude/settings.json` manda perguntar em `integrar`, deploy e banco de produção. O Claude não altera essas travas; o desenvolvedor foi orientado a usar o modo Auto (`/permissions`) e, se quiser, retirar ele mesmo a regra de `integrar`. Use comandos curtos e separados (os liberados não perguntam).

## Cuidados que já custaram retrabalho
- Antes de `integrar`, rodar `tarefa publicar` (main com alteração pendente faz falhar).
- Revisor e planejador não fazem checkout na pasta principal (`gh pr diff` ou a worktree do executor).
- Nenhum teste de permissão grava na homologação; dados de teste ligados ao login do executor quebram o `rls`.
- Worktrees não têm `.env.homologacao`: usar `--ambiente D:\Software_prime_orcamentos\prime-sistema\.env.homologacao`.
- No PowerShell, `npm.cmd`.

## Pendências de negócio e de limpeza
- Nada novo publicado em produção: faltam as migrações desde a Fase 1, a função `logins` + segredos e o deploy. **Ordem na publicação: banco antes da tela** (T-79 B: sem a coluna nova, os números de carga somem para todos os executores).
- Perguntas para a Fernanda estão em "Perguntas abertas" das specs (consolidar na T-35). Telas a conferir na T-31 (`npm.cmd run dev:homologacao`).
- Ações futuras do desenvolvedor: T-07 (endereço próprio), T-21 (ajustes de escopo). Bloqueadas: T-24, T-105. Só se a Fernanda pedir: T-92, T-103, T-104.
- Há cerca de 55 worktrees antigas em `.claude/worktrees/`: limpar quando nada estiver rodando, só as de tarefas concluídas.
- Estimativa dada: cerca de metade do esforço restante (07/12/2026).
