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
| T-89 A, T-90 A, T-91 A, T-83 A2 | **integradas** (#108, #107, #106, #109); migração do financeiro já na homologação | — |
| T-67 (PDF, caminho A) | **integrada** (#110), liberada pelo desenvolvedor; conferência visual na T-31 | — |
| T-76 B (correções, banco) | **integrada** (#111), migração na homologação; falta a parte C | — |
| T-80 B (aviso "disponível para você", banco) | **integrada** (#112), migração na homologação; falta a parte C | — |
| T-81 B (devolver para EDT, banco) | **integrada** (#113), migração na homologação; falta a parte C | — |
| T-84 B (liberação de job, banco) | **integrada** (#114), migração na homologação; falta a parte C (ver nota na spec) | — |
| T-85 B, T-87 A | **integradas** (#116, #115); T-85 B com duas migrações na homologação |  — |
| 09/12, quatro frentes rodando em paralelo (conferir `git worktree list`, PRs e se há migração aplicada sem PR) | T-86 B (banco do faturamento, uma migração); T-134 (barra lateral); T-135 (formulário do orçamento); T-137 partes 1 e 2 (tirar explicações sob campos) | `.claude/worktrees/` |

**BLOQUEIO (09/12, tarde): o GitHub parou de rodar as conferências automáticas** ("recent account payments have failed or your spending limit needs to be increased", job falha em 3 s). Sem isso nenhum PR passa nos checks nem gera prévia. O desenvolvedor precisa ajustar o faturamento/limite de gasto do GitHub Actions. Quando ele avisar: `gh run rerun <run> --failed` nos PRs #117, #118, #119, #120 (e no da T-86 B) e seguir. PRs abertos: #117 e #118 (T-137 partes 1 e 2, esperando checks e "Libero"), #119 (T-135, em revisão), #120 (T-134, em revisão). Não integrar sem os checks verdes.

**Word de ajustes do desenvolvedor (09/12)**: `gestao/ajustes/Alteracoes-layout-09-12.docx` (13 itens, 14 imagens) virou T-134 a T-139. Ordem: T-134 ∥ T-135 → T-136 (botões antes de salvar, depois da T-135) e T-138 (tipo de cliente, depois da T-135) → T-137 partes 3 (orçamento; depois de T-135, T-136, T-139), 4 (jobs e executores) e 5 (sino; depois da T-134). **T-139 (tirar US$) bloqueada**: esperando o desenvolvedor dizer se tira só da tela de novo orçamento ou do sistema todo (conflita com cliente de fora, T-83, T-122, T-129). Telas pedem o "Libero" a cada vez.

Fila do financeiro depois da T-86 B: T-87 B (antes: corrigir aviso duplicado "emitir nota"), T-88, T-89 B, T-90 B, T-91 B (uma migração por vez). Regra do desenvolvedor (09/12): avançar o que gera retrabalho pequeno ou médio, esperar só o crítico; pode abrir várias frentes (tem créditos), mas sem ordem errada nem arquivos em conflito.

Tudo o que a interrupção deixou pela metade foi recuperado. A cópia `D:\Software_prime_orcamentos\copia-retomada-08-12\` já não é necessária (pode ser apagada).

As partes B do financeiro (T-84 a T-91) estão destravadas pela T-83 A2.
Fase 7 (migração do protótipo): job ativo importado sem a cópia do orçamento aprovado não consegue receber nota nem recebimento; prever (revisão da T-83).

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
- **PRODUÇÃO PUBLICADA em 09/12/2026, por ordem do desenvolvedor ("se for bom, pode fazer")**: as 52 migrações até 20261209160000, a função `logins` com segredos `LOGIN_DOMAIN=usuarios.prime.interno` e `ORIGENS_PERMITIDAS` (endereço de produção e localhost:5173), e o sistema (`pr deploy`, conferência de produção passou). Produção não tinha dado real. **Não digitar nem importar dado real em produção até a cópia de segurança (T-10, Cloudflare R2) funcionar e o ensaio de restauração ser feito.** Mudanças novas no banco: aplicar na homologação, depois em produção só com ordem. Pedir à equipe que recarregue o sistema (F5).
- Dólar: o desenvolvedor decidiu (09/12) que US$ não será usado em lugar nenhum. T-139 tirou das escolhas de dado novo; T-140 (backlog) retira o resto do suporte.
- T-10: D2 = Cloudflare R2, D3 diária, D4 computador do desenvolvedor, D5 erros dentro do sistema; D1 (plano pago do Supabase) em aberto. Partes B (erros no banco) e C1 (programa da cópia) em execução. C2 (ensaio) e P dependem do desenvolvedor (criar o espaço na Cloudflare e a chave).
- Testes de tela do GitHub (e2e) usam logins de teste compartilhados: vários PRs rodando juntos se atrapalham e dão falha ou cancelamento. Rodar um por vez; repetir com `gh run rerun <run> --failed` só quando nenhum outro rodar.
- Telas a conferir na T-31 (`npm.cmd run dev:homologacao`), incluindo "Reabrir" do Arquivo e a troca de dia no Calendário, nunca testados clicando.
- Ações futuras do desenvolvedor: T-07 (endereço próprio), T-21 (ajustes de escopo).
- Há muitas worktrees antigas em `.claude/worktrees/`: limpar quando nada estiver rodando, só as de tarefas concluídas.
