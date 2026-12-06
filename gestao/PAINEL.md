# Painel de tarefas: sistema Prime

Fonte única de tudo o que será feito. **Não edite a tabela à mão**: use `npm run tarefa -- <comando>` (veja [docs/13](../docs/13-fluxo-de-desenvolvimento.md)).
Para consultar, prefira `npm run tarefa -- lista` em vez de ler este arquivo inteiro.

Status: `backlog` → `planejada` → `em-andamento` → `em-revisao` → `aguardando-fernanda` → `concluida` (e também `bloqueada`, `cancelada`).
Faixa (modelo/esforço dos agentes, ver AGENTS.md): `facil`, `media`, `dificil`, `muito-complexa`. Faixas `dificil` e `muito-complexa` sempre têm spec.

<!-- tabela:inicio -->
| ID | Título | Tipo | Fase | Faixa | Status | Spec | PR | Atualizado |
|---|---|---|---|---|---|---|---|---|
| T-01 | Fluxo de trabalho: portões, painel de tarefas e agente gerente | infra | 0 | dificil | concluida | [spec](tarefas/T-01.md) | #1 | 2026-12-05 |
| T-02 | Homologação: reaproveitar o projeto Supabase antigo (xavoiy-tech prime) | infra | 0 | media | bloqueada |  |  | 2026-12-05 |
| T-03 | Prévia por PR na Cloudflare e deploy pelo GitHub Actions | infra | 0 | dificil | backlog | [spec](tarefas/T-03.md) |  | 2026-12-05 |
| T-04 | Testes de RLS por perfil contra a homologação, no CI | infra | 1 | dificil | backlog | [spec](tarefas/T-04.md) |  | 2026-12-05 |
| T-05 | Responder com a Fernanda as contradições de docs/12 seção 3 | decisao |  |  | backlog |  |  | 2026-12-05 |
| T-06 | Receber a exportação do protótipo (dados/prime-dados-*.json) | decisao |  |  | backlog |  |  | 2026-12-05 |
| T-07 | Decidir domínio próprio | decisao |  |  | backlog |  |  | 2026-12-05 |
| T-08 | Briefing e PRD oficial de desenvolvimento | doc |  |  | backlog |  |  | 2026-12-05 |
| T-09 | Playwright nos fluxos principais (rodando só no CI) | infra | 2 | media | backlog |  |  | 2026-12-05 |
| T-10 | Antes da produção: backup do banco e registro de erros do front-end | infra | 7 | dificil | backlog | [spec](tarefas/T-10.md) |  | 2026-12-05 |
| T-11 | Correções da auditoria do fluxo (gitignore, pr integrar, scripts do Supabase, PROJECT.md, hook de parada) | fix | 0 | facil | em-andamento |  |  | 2026-12-05 |
<!-- tabela:fim -->
