# Passagem de bastão entre chats do gerente (08/12/2026, troca de conta)

Leia este arquivo antes de agir. O estado das tarefas vale pelo painel (`npm run tarefa -- lista`); este texto guarda o que o painel não mostra. Atualize-o ou apague-o quando ficar velho.

O chat anterior acabou porque a cota de créditos esgotou: **gaste pouco** (agentes em paralelo só quando necessário, respostas curtas).

## Primeiro passo no chat novo
1. `npm.cmd run tarefa -- lista`, `gh pr list`, `git status -sb` (main limpa e igual à origin).
2. Os agentes do chat antigo não passam para o novo. Um só gerente por vez: não retomar chats anteriores.

## Onde parou
**Nada rodando, nada sem salvar.** Integradas: até a T-101 (PR #93), mais as partes sem banco T-75 A (#96), T-76 A (#97), T-80 A (#95), T-81 A (#99) e T-83 A1 (#98).

**Dois PRs abertos, revisados, esperando só o "Libero" do desenvolvedor** (perguntado, ainda sem resposta; ele não liberou adiantado):
1. #94, T-102 ("Ver como"): https://pr-94-prime-sistema.prime-sistema.workers.dev
2. #100, T-10 (aviso de tela com falha): https://pr-100-prime-sistema.prime-sistema.workers.dev

Integrar o #94 primeiro. Depois `gh pr update-branch 100`; há conflito em `src/lib/word/gerarWord.ts` (a solução está na nota da T-10; quem resolve é o executor). Conferir `npm.cmd run pr -- situacao 100` (a última verificação ainda rodava).

Depois disso não há mais nada livre sem o banco de teste ou sem decisão.

## Decisões do desenvolvedor pendentes
- **T-67 (PDF):** caminho A (recomendado: gerado no computador, grátis, parecido com o Word), B ou C. Pode esperar a pergunta 8F da Fernanda.
- **T-10:** decisões 1 a 5 da spec (cópia de segurança e registro de erros) e confirmar se o Supabase está no plano gratuito.

## Reunião com a Fernanda (2ª rodada): ainda não aconteceu
- **Até ela, não mexer no banco de homologação** (sem migração nem dados de teste).
- Perguntas: `gestao/perguntas/Prime_perguntas_Fernanda_rodada_2_atualizado.docx` (28, com 7C TJ, 7D correção e 8F PDF; o sem "atualizado" é o antigo). Roteiro: `gestao/perguntas/Prime_roteiro_teste_Fernanda.docx` (não cobre Calendário, Arquivo nem o menu novo).
- Link para mostrar: o do #94 acima. Logins `teste.*` na homologação.
- Dúvida nova que **trave** ou gere retrabalho vai nesse Word e na T-35 (editar o .docx com script Node e `fflate`).
- Depois da reunião: registrar as respostas na T-35, destravar as tarefas e rodar `npm.cmd run dados-teste -- --so externos` (exemplos em € e CA$).

## Fila depois da reunião
1. Banco, uma migração por vez, data posterior à última: **T-121** (sem resposta às perguntas 8 e 8A a 8E valem os provisórios, menos o caso de dois idiomas e o Pix no e-mail) → T-75 B → T-83 A2 → T-76 B, T-80 B, T-81 B → telas (partes C). Ordem e avisos em cada spec (seção Revisão).
2. Esperam respostas: T-120, T-123, T-124, T-126, T-127, T-129 (11C); T-77 replanejar (pergunta 4); T-74 (pergunta 7); T-83 B (11 e 12) e C (13); T-103 (15); T-125 depois da T-84.
3. Financeiro: T-86/T-87 têm critério novo (coluna Financeiro no Arquivo). Sem a T-84, "Jobs concluídos" do Arquivo fica vazio. A T-100 já trouxe parte da T-120: conferir o que resta.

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
- Dependência nova na main: `npm.cmd install` na pasta principal se o painel falhar na verificação.
- `.claude/settings.json` manda perguntar em `integrar`, deploy e banco de produção; o Claude não altera essas travas.

## Pendências de negócio e de limpeza
- Nada publicado em produção: faltam as migrações desde a Fase 1, a função `logins` + segredos e o deploy. **Banco antes da tela** (T-79 B: sem a coluna nova, os números de carga somem para os executores). Pelas moedas novas, pedir à equipe que recarregue o sistema (F5). Antes de usar em produção: T-129 e a cópia de segurança (T-10).
- Telas a conferir na T-31 (`npm.cmd run dev:homologacao`), incluindo "Reabrir" do Arquivo e a troca de dia no Calendário, nunca testados clicando.
- Ações futuras do desenvolvedor: T-07 (endereço próprio), T-21 (ajustes de escopo).
- Há muitas worktrees antigas em `.claude/worktrees/`: limpar quando nada estiver rodando, só as de tarefas concluídas (manter as dos PRs #94 e #100).
