# Passagem de bastão entre chats do gerente (07/12/2026, fim da tarde)

Leia este arquivo antes de agir. O estado das tarefas vale pelo painel (`npm run tarefa -- lista`); este texto guarda o que o painel não mostra. Atualize-o ou apague-o quando ficar velho.

## Primeiro passo no chat novo
1. `npm.cmd run tarefa -- lista`, `gh pr list`, `git status -sb` (main limpa e igual à origin).
2. Os agentes do chat antigo não passam para o novo. Um só gerente por vez: não retomar chats das contas anteriores.

## Onde parou (troca de conta por falta de créditos)
**Nada rodando, nenhum PR aberto, nada sem salvar.** Integradas hoje: T-97, T-117, T-118, T-119, T-122, T-71 e T-72 inteiras, além das anteriores. **T-130 não foi iniciada** (planejada; critério no Registro): é a próxima.

## Reunião com a Fernanda
- O desenvolvedor reúne com ela para a 2ª rodada. Documento final: `gestao/perguntas/Prime_perguntas_Fernanda_rodada_2_atualizado.docx` (25 perguntas; o sem "atualizado" é o antigo). Roteiro de teste: `gestao/perguntas/Prime_roteiro_teste_Fernanda.docx`.
- Link mais completo para mostrar: https://pr-85-prime-sistema.prime-sistema.workers.dev. Logins `teste.*` na homologação.
- Até a reunião, dúvidas novas que devam entrar na rodada vão nesse Word (pedido dele); anotar também na T-35. Para editar o .docx, usar um script Node com `fflate` (já instalado), não `.ps1`.
- Depois da reunião: registrar as respostas na T-35, destravar as tarefas e rodar `npm.cmd run dados-teste -- --so externos` (exemplos em € e CA$; prévias até o PR #83 não reconhecem essas moedas).

## Fila
1. **T-130** (janela do job; sem migração).
2. Fila do banco (uma migração por vez, data posterior à última): **T-121** (plano pronto; esperava as perguntas 8 e 8A a 8E; sem resposta, valem os provisórios, menos o caso de dois idiomas e o Pix no e-mail) → T-83 e demais.
3. T-128 (documentos) quando nenhuma outra estiver editando `docs/`. Livres com padrão provisório: T-75, T-76, T-80, T-81, T-99, T-100, T-101.
4. Esperam a 2ª rodada: T-120, T-123, T-124, T-126, T-127, T-129 (11C); T-77 replanejar (pergunta 4); T-74 (pergunta 7); T-125 depois da T-84.
5. Financeiro (T-83 em diante): antes, ler as notas das specs e as perguntas 11 a 14.
6. T-67 (PDF) fica para depois e precisa de decisão do desenvolvedor sobre como gerar o PDF.

## Autorizações do desenvolvedor
Ver `.claude/agents/gerente.md` (T-113) e a spec `gestao/tarefas/T-113.md`. Resumo: integrar PR aprovado, seguir e retomar trabalho, usar a homologação, sem perguntar de novo. **Liberação de tela: pedir a cada vez** (o aplicativo bloqueia o rótulo sem isso). **Produção (db:push, config push, segredos, deploy, função `logins`): só com ordem explícita.**

## Como falar com o desenvolvedor
Não é programador. Português simples, 1 a 4 linhas, só impacto no negócio e ações dele; sem relatar PRs, testes ou agentes.

## Pedidos de permissão do aplicativo
`.claude/settings.json` manda perguntar em `integrar`, deploy e banco de produção. O Claude não altera essas travas; o desenvolvedor foi orientado a usar o modo Auto (`/permissions`) e, se quiser, retirar ele mesmo a regra de `integrar`. Use comandos curtos e separados (os liberados não perguntam).

## Cuidados que já custaram retrabalho
- Antes de `integrar`, rodar `tarefa publicar` (main com alteração pendente faz falhar). `publicar` leva tudo que estiver em `gestao/`.
- Revisor e planejador não fazem checkout na pasta principal (`gh pr diff` ou a worktree do executor).
- Migração na homologação antes de integrar pode derrubar o `rls` dos outros PRs: aplicar no fim e integrar logo.
- Nenhum teste de permissão grava na homologação; dados de teste ligados ao login do executor quebram o `rls`.
- Worktrees não têm `.env.homologacao`: usar `--ambiente D:\Software_prime_orcamentos\prime-sistema\.env.homologacao`.
- Tarefa em partes: depois de integrar uma, o status volta para planejada.
- `e2e` falhou duas vezes à toa no login (07/12); se repetir, abrir tarefa.
- Dependência nova na main: rodar `npm.cmd install` na pasta principal se o painel falhar na verificação.
- No PowerShell, `npm.cmd`.

## Pendências de negócio e de limpeza
- Nada novo publicado em produção: faltam as migrações desde a Fase 1, a função `logins` + segredos e o deploy. **Ordem na publicação: banco antes da tela** (T-79 B: sem a coluna nova, os números de carga somem para todos os executores). Pelas moedas novas, pedir à equipe que recarregue o sistema (F5). Antes de usar em produção: T-129 (cartório em dólar) e T-10 (cópia de segurança).
- Perguntas para a Fernanda consolidadas na T-35. Telas a conferir na T-31 (`npm.cmd run dev:homologacao`).
- Ações futuras do desenvolvedor: T-07 (endereço próprio), T-21 (ajustes de escopo).
- Há cerca de 80 worktrees antigas em `.claude/worktrees/`: limpar quando nada estiver rodando, só as de tarefas concluídas.
