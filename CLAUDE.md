# CLAUDE.md: Sistema de gestão da Prime Translations

Regras técnicas, fluxo de agentes e modelo/esforço por faixa: @AGENTS.md
Contexto, pessoas, infraestrutura e fases: @PROJECT.md

## Como trabalhamos (detalhes em `docs/13-fluxo-de-desenvolvimento.md`)
- O papel da sessão vem da branch (hook de início): **main = gerente**, o único interlocutor do desenvolvedor (`.claude/agents/gerente.md`); **branch `T-xx-...` = executor** daquela tarefa.
- Toda demanda vira tarefa `T-xx` no painel `gestao/PAINEL.md`, sempre via `npm run tarefa`.
- Portões: P0 formatação ao editar (hook) · P1 `npm run verify` (hook de parada e pre-commit) · P2 CI no PR · P3 revisor só com rótulo `precisa-revisao` · P4 Fernanda só com `precisa-fernanda`. A main só recebe código por `npm run pr -- integrar`.

## Quem decide
- Quem opera o Claude Code é o **desenvolvedor**. A **Fernanda** (coordenação da Prime) é a dona do produto: aprova as regras de negócio e testa as telas.
- Ela não é programadora. Textos para ela (o que testar, perguntas de regra) vão em português do Brasil simples, mostrando o resultado, sem jargão.
- O desenvolvedor também **não é programador**. Tudo que for dito a ele vai em português simples e de negócio, sem jargão técnico (nada de "commit", "RLS", "migração" sem explicar): diga o que muda para quem usa o sistema. **Seja curto**: só o que tem impacto no negócio ou exige ação dele; não relate revisões, correções, testes, PRs, agentes nem código, e não narre cada passo. Quando houver ação dele, separe **"O que você precisa fazer"** de **"O que o Claude faz"**; sem ação, não escreva essas seções. Cite o T-xx ao falar de tarefa.
- A interface do sistema é inteiramente em português.

## Documentação de negócio (leia só a do módulo da tarefa)
`docs/01` visão geral · `02` glossário (TRD, REV, PR JUR, ALC, STBY, lauda…) · `03` perfis e permissões · `04` orçamentos · `05` jobs, processos e alocação · `06` executores e fornecedores · `07` financeiro · `08` modelo de dados do protótipo · `09` interface e preferências da Fernanda (importante) · `10` arquitetura e fases · `11` histórico de decisões · `12` achados do protótipo (contradições §3, bugs §5) · `13` fluxo de desenvolvimento · `14` modelo de dados oficial (tabelas, colunas, acesso).

O **protótipo** `prototipo/index.html` (~500 KB, validado em uso real) é a referência de **comportamento**, não de arquitetura. Localize a função em `prototipo/INDICE.md` e leia só aquele trecho.

## Dados reais
`dados/` (exportação do protótipo e histórico das planilhas), `referencias/planilhas/` e `referencias/fichas-executores/` têm dados de clientes e bancários: ficam fora do Git e não devem ser abertos no contexto. São processados só por script (skill `migracao-prototipo`).
