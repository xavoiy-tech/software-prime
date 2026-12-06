# Painel de tarefas: sistema Prime

Fonte única de tudo o que será feito. **Não edite a tabela à mão**: use `npm run tarefa -- <comando>` (veja [docs/13](../docs/13-fluxo-de-desenvolvimento.md)).
Para consultar, prefira `npm run tarefa -- lista` em vez de ler este arquivo inteiro.

Status: `backlog` → `planejada` → `em-andamento` → `em-revisao` → `aguardando-fernanda` → `concluida` (e também `bloqueada`, `cancelada`).
Faixa (modelo/esforço dos agentes, ver AGENTS.md): `facil`, `media`, `dificil`, `muito-complexa`. Faixas `dificil` e `muito-complexa` sempre têm spec.

<!-- tabela:inicio -->
| ID | Título | Tipo | Fase | Faixa | Status | Spec | PR | Atualizado |
|---|---|---|---|---|---|---|---|---|
| T-01 | Fluxo de trabalho: portões, painel de tarefas e agente gerente | infra | 0 | dificil | concluida | [spec](tarefas/T-01.md) | #1 | 2026-12-05 |
| T-02 | Homologação: reaproveitar o projeto Supabase antigo (xavoiy-tech prime) | infra | 0 | media | concluida |  | #3 | 2026-12-05 |
| T-03 | Prévia por PR na Cloudflare e deploy pelo GitHub Actions | infra | 0 | dificil | bloqueada | [spec](tarefas/T-03.md) | #7 | 2026-12-05 |
| T-04 | Testes de RLS por perfil contra a homologação, no CI | infra | 1 | dificil | backlog | [spec](tarefas/T-04.md) |  | 2026-12-05 |
| T-05 | Responder com a Fernanda as contradições de docs/12 seção 3 | decisao |  |  | backlog |  |  | 2026-12-05 |
| T-06 | Receber a exportação do protótipo (dados/prime-dados-*.json) | decisao |  |  | backlog |  |  | 2026-12-05 |
| T-07 | Decidir domínio próprio | decisao |  |  | backlog |  |  | 2026-12-05 |
| T-08 | Briefing e PRD oficial de desenvolvimento | doc |  |  | cancelada |  |  | 2026-12-05 |
| T-09 | Playwright nos fluxos principais (rodando só no CI) | infra | 2 | media | backlog |  |  | 2026-12-05 |
| T-10 | Antes da produção: backup do banco e registro de erros do front-end | infra | 7 | dificil | backlog | [spec](tarefas/T-10.md) |  | 2026-12-05 |
| T-11 | Correções da auditoria do fluxo (gitignore, pr integrar, scripts do Supabase, PROJECT.md, hook de parada) | fix | 0 | facil | concluida |  | #2 | 2026-12-05 |
| T-12 | Modelo de dados geral: esboço de todas as entidades do sistema | doc | 1 | muito-complexa | concluida | [spec](tarefas/T-12.md) | #6 | 2026-12-05 |
| T-13 | Dias úteis e feriados (regra de domínio e tabela de feriados) | feat | 1 | dificil | concluida | [spec](tarefas/T-13.md) | #4 | 2026-12-05 |
| T-14 | Configurações da empresa (CNPJ, Pix, assinaturas e cargos, preços de cartório, imposto padrão) | feat | 1 | media | planejada | [spec](tarefas/T-14.md) |  | 2026-12-05 |
| T-15 | Auditoria de alterações (histórico de quem mudou o quê) | infra | 1 | dificil | em-andamento | [spec](tarefas/T-15.md) |  | 2026-12-05 |
| T-16 | Equipe interna: cadastro, perfis e capacidades por etapa | feat | 1 | dificil | concluida | [spec](tarefas/T-16.md) | #9 | 2026-12-05 |
| T-17 | Executores externos: pares, regras de cobrança, pagamento e dados bancários restritos | feat | 1 | dificil | planejada | [spec](tarefas/T-17.md) |  | 2026-12-05 |
| T-18 | Clientes: cadastro, solicitantes, condições comerciais e tabela de preço | feat | 1 | dificil | planejada | [spec](tarefas/T-18.md) |  | 2026-12-05 |
| T-19 | Gestão de logins pela coordenação (criar, redefinir senha, desativar) | feat | 1 | muito-complexa | planejada | [spec](tarefas/T-19.md) |  | 2026-12-05 |
| T-20 | Perguntas da Fase 1 para a Fernanda (contradições 1, 2, 10 e 15 de docs/12) | decisao | 1 |  | backlog | [spec](tarefas/T-20.md) |  | 2026-12-05 |
| T-21 | Ajustes de escopo do desenvolvedor (lista antes do planejamento de cada fase) | decisao |  |  | backlog |  |  | 2026-12-05 |
| T-22 | Componentes base de interface (tabela densa, etiquetas, botões, formulários, tema) | feat | 1 | media | concluida | [spec](tarefas/T-22.md) | #5 | 2026-12-05 |
| T-23 | Importação dos cadastros do protótipo (equipe, externos, clientes, contador, preços) | feat | 1 | muito-complexa | backlog | [spec](tarefas/T-23.md) |  | 2026-12-05 |
| T-24 | Importar ficha do executor (leitura de foto/PDF com dados sensíveis) | feat | 1 | muito-complexa | backlog | [spec](tarefas/T-24.md) |  | 2026-12-05 |
| T-25 | Linguagem simples com o desenvolvedor (não é programador): CLAUDE.md, PROJECT.md e agentes | doc | 0 | facil | concluida |  | #8 | 2026-12-05 |
| T-26 | Planejar Fase 2 (Orçamentos): quebrar em tarefas | doc | 2 | muito-complexa | em-revisao | [spec](tarefas/T-26.md) |  | 2026-12-05 |
| T-27 | Planejar Fase 3 (Jobs e alocação): quebrar em tarefas | doc | 3 | muito-complexa | em-revisao | [spec](tarefas/T-27.md) |  | 2026-12-05 |
| T-28 | Planejar Fase 4 (Executores: Meus serviços, avisos, filas): quebrar em tarefas | doc | 4 | muito-complexa | em-revisao | [spec](tarefas/T-28.md) |  | 2026-12-05 |
| T-29 | Planejar Fase 5 (Liberação e financeiro): quebrar em tarefas | doc | 5 | muito-complexa | em-revisao | [spec](tarefas/T-29.md) |  | 2026-12-05 |
| T-30 | Planejar Fase 6 (Painel, calendário, arquivo e histórico): quebrar em tarefas | doc | 6 | muito-complexa | em-revisao | [spec](tarefas/T-30.md) |  | 2026-12-05 |
| T-31 | Conferência visual acumulada das telas (desenvolvedor, quando houver versão de teste) | decisao | 1 |  | bloqueada |  |  | 2026-12-05 |
| T-32 | Consolidar os planos das Fases 2 a 6 numa lista única de tarefas | doc | 2 | muito-complexa | backlog | [spec](tarefas/T-32.md) |  | 2026-12-05 |
<!-- tabela:fim -->
