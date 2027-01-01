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
| T-03 | Prévia por PR na Cloudflare e deploy pelo GitHub Actions | infra | 0 | dificil | concluida | [spec](tarefas/T-03.md) | #7 | 2026-12-06 |
| T-04 | Testes de RLS por perfil contra a homologação, no CI | infra | 1 | dificil | concluida | [spec](tarefas/T-04.md) | #37 | 2026-12-06 |
| T-05 | Responder com a Fernanda as contradições de docs/12 seção 3 | decisao |  |  | cancelada |  |  | 2026-12-07 |
| T-06 | Receber a exportação do protótipo (dados/prime-dados-*.json) | decisao |  |  | cancelada |  |  | 2026-12-06 |
| T-07 | Decidir domínio próprio | decisao |  |  | backlog |  |  | 2026-12-05 |
| T-08 | Briefing e PRD oficial de desenvolvimento | doc |  |  | cancelada |  |  | 2026-12-05 |
| T-09 | Playwright nos fluxos principais (rodando só no CI) | infra | 2 | media | concluida |  | #39 | 2026-12-06 |
| T-10 | Antes da produção: backup do banco e registro de erros do front-end | infra | 7 | dificil | planejada | [spec](tarefas/T-10.md) | #128 | 2026-12-09 |
| T-11 | Correções da auditoria do fluxo (gitignore, pr integrar, scripts do Supabase, PROJECT.md, hook de parada) | fix | 0 | facil | concluida |  | #2 | 2026-12-05 |
| T-12 | Modelo de dados geral: esboço de todas as entidades do sistema | doc | 1 | muito-complexa | concluida | [spec](tarefas/T-12.md) | #6 | 2026-12-05 |
| T-13 | Dias úteis e feriados (regra de domínio e tabela de feriados) | feat | 1 | dificil | concluida | [spec](tarefas/T-13.md) | #4 | 2026-12-05 |
| T-14 | Configurações da empresa (CNPJ, Pix, assinaturas e cargos, preços de cartório, imposto padrão) | feat | 1 | media | concluida | [spec](tarefas/T-14.md) | #22 | 2026-12-06 |
| T-15 | Auditoria de alterações (histórico de quem mudou o quê) | infra | 1 | dificil | concluida | [spec](tarefas/T-15.md) | #15 | 2026-12-06 |
| T-16 | Equipe interna: cadastro, perfis e capacidades por etapa | feat | 1 | dificil | concluida | [spec](tarefas/T-16.md) | #9 | 2026-12-05 |
| T-17 | Executores externos: pares, regras de cobrança, pagamento e dados bancários restritos | feat | 1 | dificil | concluida | [spec](tarefas/T-17.md) | #24 | 2026-12-06 |
| T-18 | Clientes: cadastro, solicitantes, condições comerciais e tabela de preço | feat | 1 | dificil | concluida | [spec](tarefas/T-18.md) | #26 | 2026-12-06 |
| T-19 | Gestão de logins pela coordenação (criar, redefinir senha, desativar) | feat | 1 | muito-complexa | concluida | [spec](tarefas/T-19.md) | #27 | 2026-12-06 |
| T-20 | Perguntas da Fase 1 para a Fernanda (contradições 1, 2, 10 e 15 de docs/12) | decisao | 1 |  | cancelada | [spec](tarefas/T-20.md) |  | 2026-12-07 |
| T-21 | Ajustes de escopo do desenvolvedor (lista antes do planejamento de cada fase) | decisao |  |  | backlog |  |  | 2026-12-07 |
| T-22 | Componentes base de interface (tabela densa, etiquetas, botões, formulários, tema) | feat | 1 | media | concluida | [spec](tarefas/T-22.md) | #5 | 2026-12-05 |
| T-23 | Importação dos cadastros do protótipo (equipe, externos, clientes, contador, preços) | feat | 1 | muito-complexa | cancelada | [spec](tarefas/T-23.md) |  | 2026-12-06 |
| T-24 | Importar ficha do executor (leitura de foto/PDF com dados sensíveis) | feat | 1 | muito-complexa | cancelada | [spec](tarefas/T-24.md) |  | 2026-12-07 |
| T-25 | Linguagem simples com o desenvolvedor (não é programador): CLAUDE.md, PROJECT.md e agentes | doc | 0 | facil | concluida |  | #8 | 2026-12-05 |
| T-26 | Planejar Fase 2 (Orçamentos): quebrar em tarefas | doc | 2 | muito-complexa | concluida | [spec](tarefas/T-26.md) |  | 2026-12-05 |
| T-27 | Planejar Fase 3 (Jobs e alocação): quebrar em tarefas | doc | 3 | muito-complexa | concluida | [spec](tarefas/T-27.md) |  | 2026-12-05 |
| T-28 | Planejar Fase 4 (Executores: Meus serviços, avisos, filas): quebrar em tarefas | doc | 4 | muito-complexa | concluida | [spec](tarefas/T-28.md) |  | 2026-12-05 |
| T-29 | Planejar Fase 5 (Liberação e financeiro): quebrar em tarefas | doc | 5 | muito-complexa | concluida | [spec](tarefas/T-29.md) |  | 2026-12-05 |
| T-30 | Planejar Fase 6 (Painel, calendário, arquivo e histórico): quebrar em tarefas | doc | 6 | muito-complexa | concluida | [spec](tarefas/T-30.md) |  | 2026-12-05 |
| T-31 | Conferência visual acumulada das telas (desenvolvedor, quando houver versão de teste) | decisao | 1 |  | bloqueada | [spec](tarefas/T-31.md) |  | 2027-01-01 |
| T-32 | Consolidar os planos das Fases 2 a 6 numa lista única de tarefas | doc | 2 | muito-complexa | concluida | [spec](tarefas/T-32.md) |  | 2026-12-05 |
| T-33 | N-01: Registrar as decisões da consolidação em docs/14 e docs/12 | doc | 2 | facil | concluida |  | #18 | 2026-12-06 |
| T-34 | N-02: Dinheiro com 2 e 4 casas decimais (dinheiro.ts) | feat | 1 | dificil | concluida | [spec](tarefas/T-34.md) | #12 | 2026-12-05 |
| T-35 | N-03: Perguntas à Fernanda (1ª rodada, só o que trava ou gera retrabalho) | decisao | 2 |  | aguardando-fernanda | [spec](tarefas/T-35.md) |  | 2026-12-14 |
| T-36 | N-04: Regras do item, validação e status do orçamento | feat | 2 | dificil | concluida | [spec](tarefas/T-36.md) | #17 | 2026-12-06 |
| T-37 | N-05: Prazo do orçamento (regra) | feat | 2 | dificil | concluida | [spec](tarefas/T-37.md) | #16 | 2026-12-06 |
| T-38 | N-06: Leitura dos arquivos do cliente (páginas, palavras, duração) | feat | 2 | dificil | concluida | [spec](tarefas/T-38.md) | #14 | 2026-12-06 |
| T-39 | N-07: Geração das etapas do job (regra) | feat | 3 | dificil | concluida | [spec](tarefas/T-39.md) | #13 | 2026-12-05 |
| T-40 | N-08: Regras do calendário | feat | 6 | dificil | concluida | [spec](tarefas/T-40.md) | #11 | 2026-12-05 |
| T-41 | N-09: Janela que não perde o que foi digitado ao fechar | feat | 6 | media | concluida |  | #10 | 2026-12-05 |
| T-42 | N-10: Numeração de orçamentos e jobs no banco | feat | 1 | muito-complexa | concluida | [spec](tarefas/T-42.md) | #38 | 2026-12-06 |
| T-43 | N-11: Subtotais de cada item do orçamento | feat | 2 | dificil | concluida | [spec](tarefas/T-43.md) | #21 | 2026-12-06 |
| T-44 | N-12: Total do orçamento, opções e valor por arquivo | feat | 2 | dificil | concluida | [spec](tarefas/T-44.md) | #31 | 2026-12-06 |
| T-45 | N-13: Andamento e status do job | feat | 3 | dificil | concluida | [spec](tarefas/T-45.md) | #19 | 2026-12-06 |
| T-46 | N-14: Partes e parciais (regra) | feat | 3 | dificil | concluida | [spec](tarefas/T-46.md) | #23 | 2026-12-06 |
| T-47 | N-15: Lista de executores por etapa | feat | 3 | dificil | concluida | [spec](tarefas/T-47.md) | #29 | 2026-12-06 |
| T-48 | N-16: Regras da fila e da carga do executor | feat | 4 | dificil | concluida | [spec](tarefas/T-48.md) | #34 | 2026-12-06 |
| T-49 | N-17: Regras do financeiro do cliente (situação, saldo, vencimento, Arquivo) | feat | 5 | dificil | concluida | [spec](tarefas/T-49.md) | #20 | 2026-12-06 |
| T-50 | N-18: Texto do e-mail do orçamento | feat | 2 | dificil | concluida | [spec](tarefas/T-50.md) | #30 | 2026-12-06 |
| T-51 | N-19: Banco do orçamento: tabelas, permissões e gravação | feat | 2 | muito-complexa | concluida | [spec](tarefas/T-51.md) | #41 | 2026-12-06 |
| T-52 | N-20: Funções do orçamento: reservar número, enviar, arquivar, reabrir, descartar, cadastros pendentes, padrão do cartório | feat | 2 | dificil | concluida | [spec](tarefas/T-52.md) | #42 | 2026-12-06 |
| T-53 | N-21: Tela: lista de Orçamentos e numeração | feat | 2 | media | concluida |  | #43 | 2026-12-06 |
| T-54 | N-22: Tela: formulário do orçamento (cabeçalho, serviços e itens) | feat | 2 | muito-complexa | concluida | [spec](tarefas/T-54.md) | #45 | 2026-12-06 |
| T-55 | N-23: Tela: arquivos de cada item | feat | 2 | dificil | concluida | [spec](tarefas/T-55.md) | #48 | 2026-12-06 |
| T-56 | N-24: Tela: valores e cotação de fornecedor | feat | 2 | dificil | concluida | [spec](tarefas/T-56.md) | #49 | 2026-12-06 |
| T-57 | N-25: Tela: prazo do orçamento | feat | 2 | dificil | concluida | [spec](tarefas/T-57.md) | #47 | 2026-12-06 |
| T-58 | N-26: Enviar, arquivar e reabrir (botões e motivo) | feat | 2 | media | concluida |  | #50 | 2026-12-06 |
| T-59 | N-27: Orçamento prévio e "Recebi o documento final" | feat | 2 | dificil | concluida | [spec](tarefas/T-59.md) | #63 | 2026-12-07 |
| T-60 | N-28: Banco do job: jobs, etapas, partes, arquivos da parte, parciais, eventos de trabalho | feat | 3 | muito-complexa | concluida | [spec](tarefas/T-60.md) | #44 | 2026-12-06 |
| T-61 | N-29: Avisos no banco: tabela, destinatários, leitura e tempo real | feat | 4 | dificil | concluida | [spec](tarefas/T-61.md) | #46 | 2026-12-06 |
| T-62 | N-30: Sino e lista de avisos | feat | 4 | media | concluida |  | #51 | 2026-12-06 |
| T-63 | N-31: Aprovação vira job (banco): número, etapas, prazo, cópia congelada, aviso ao financeiro, desfazer | feat | 3 | muito-complexa | concluida | [spec](tarefas/T-63.md) | #54 | 2026-12-06 |
| T-64 | N-32: Botão Aprovar, escolha da opção e bloqueio por pendência | feat | 2 | media | concluida |  | #55 | 2026-12-06 |
| T-65 | N-33: Janela "Job criado" e "Cancelar aprovação" | feat | 3 | media | concluida |  | #57 | 2026-12-07 |
| T-66 | N-34: Word do orçamento | feat | 2 | muito-complexa | concluida | [spec](tarefas/T-66.md) | #66 | 2026-12-07 |
| T-67 | N-35: PDF do orçamento | feat | 2 | muito-complexa | concluida | [spec](tarefas/T-67.md) | #110 | 2026-12-08 |
| T-68 | N-36: Tela: aba Jobs | feat | 3 | media | concluida |  | #53 | 2026-12-06 |
| T-69 | N-37: Resumo do job (com "Documento final recebido") | feat | 3 | media | concluida | [spec](tarefas/T-69.md) | #60 | 2026-12-07 |
| T-70 | N-38: Janela do job: alocar executor, prazo, ordem, revisor finaliza, revisão em paralelo | feat | 3 | muito-complexa | concluida | [spec](tarefas/T-70.md) | #68 | 2026-12-07 |
| T-71 | N-39: Partes e parciais na janela do job | feat | 3 | muito-complexa | concluida | [spec](tarefas/T-71.md) | #80 | 2026-12-07 |
| T-72 | N-40: Concluir etapas pela coordenação e palavras obrigatórias | feat | 3 | dificil | concluida | [spec](tarefas/T-72.md) | #78 | 2026-12-07 |
| T-73 | N-41: Stand by | feat | 3 | dificil | concluida | [spec](tarefas/T-73.md) | #73 | 2026-12-07 |
| T-74 | N-42: Alteração do prazo de entrega com autorização do consultor | feat | 3 | dificil | concluida | [spec](tarefas/T-74.md) | #186 | 2026-12-11 |
| T-75 | N-43: TJ (termo da juramentada) | feat | 3 | dificil | concluida | [spec](tarefas/T-75.md) | #190 | 2026-12-11 |
| T-76 | N-44: Correções: pedir ao tradutor e desfazer | feat | 3 | dificil | concluida | [spec](tarefas/T-76.md) | #193 | 2026-12-11 |
| T-77 | N-45: Ajustar etapas depois da aprovação e cancelar o job | feat | 3 | dificil | concluida | [spec](tarefas/T-77.md) | #192 | 2026-12-11 |
| T-78 | N-46: Trabalho do executor no banco: iniciar, pausar, retomar, prioridade, concluir, fila | feat | 4 | muito-complexa | concluida | [spec](tarefas/T-78.md) | #58 | 2026-12-07 |
| T-79 | N-47: Tela "Meus serviços" | feat | 4 | dificil | concluida | [spec](tarefas/T-79.md) | #72 | 2026-12-07 |
| T-80 | N-48: Aviso "disponível para você" | feat | 4 | dificil | concluida | [spec](tarefas/T-80.md) | #134 | 2026-12-09 |
| T-81 | N-49: CONF EDT com erros: botão "devolver para EDT" | feat | 4 | dificil | concluida | [spec](tarefas/T-81.md) | #189 | 2026-12-11 |
| T-82 | N-50: Executores Internos (coordenação): resumo da equipe, filas, processos sem executor | feat | 4 | dificil | concluida | [spec](tarefas/T-82.md) | #76 | 2026-12-07 |
| T-83 | N-51: Banco do financeiro: tabelas, permissões, buckets | feat | 5 | muito-complexa | concluida | [spec](tarefas/T-83.md) | #166 | 2026-12-14 |
| T-84 | N-52: Liberação: Disponível para liberar, Marcar como liberado, Reabrir job | feat | 5 | dificil | concluida | [spec](tarefas/T-84.md) | #130 | 2026-12-09 |
| T-85 | N-53: Custos de fornecedor por parte | feat | 5 | dificil | concluida | [spec](tarefas/T-85.md) | #135 | 2026-12-10 |
| T-86 | N-54: A faturar e emissão de nota fiscal ou invoice | feat | 5 | dificil | concluida | [spec](tarefas/T-86.md) | #149 | 2026-12-10 |
| T-87 | N-55: Recebimentos: antecipados, a receber, vencidos, pagos | feat | 5 | dificil | concluida | [spec](tarefas/T-87.md) | #152 | 2026-12-10 |
| T-88 | N-56: Janela "Financeiro do job" | feat | 5 | dificil | concluida | [spec](tarefas/T-88.md) | #156 | 2026-12-10 |
| T-89 | N-57: Contas a pagar a fornecedores | feat | 5 | dificil | concluida | [spec](tarefas/T-89.md) | #155 | 2026-12-10 |
| T-90 | N-58: Resumo e projeção (meta do mês, tabela mensal) | feat | 5 | dificil | concluida | [spec](tarefas/T-90.md) | #158 | 2026-12-10 |
| T-91 | N-59: Coluna "Em aberto" na lista de clientes | feat | 5 | media | concluida | [spec](tarefas/T-91.md) | #146 | 2026-12-10 |
| T-92 | N-60: Fluxo previsto de entradas e saídas | feat | 5 | dificil | concluida | [spec](tarefas/T-92.md) | #178 | 2026-12-11 |
| T-93 | N-61: Histórico das planilhas: tabelas, siglas antigas e permissões | feat | 6 | dificil | cancelada | [spec](tarefas/T-93.md) |  | 2026-12-07 |
| T-94 | N-62: Importar o histórico das planilhas (script) | feat | 6 | muito-complexa | cancelada | [spec](tarefas/T-94.md) |  | 2026-12-07 |
| T-95 | N-63: Tela Histórico e ficha do registro | feat | 6 | media | cancelada |  |  | 2026-12-07 |
| T-96 | N-64: Regras dos indicadores (Visão Geral e aba Orçamentos) | feat | 6 | dificil | concluida | [spec](tarefas/T-96.md) | #40 | 2026-12-06 |
| T-97 | N-65: Tela Visão Geral | feat | 6 | media | concluida | [spec](tarefas/T-97.md) | #85 | 2026-12-07 |
| T-98 | N-66: Indicadores do dia na aba Orçamentos | feat | 6 | media | concluida |  | #56 | 2026-12-06 |
| T-99 | N-67: Tela Calendário (mês e semana) | feat | 6 | dificil | concluida | [spec](tarefas/T-99.md) | #89 | 2026-12-07 |
| T-100 | N-68: Tela Arquivo (jobs concluídos e orçamentos arquivados) | feat | 6 | dificil | concluida | [spec](tarefas/T-100.md) | #92 | 2026-12-08 |
| T-101 | N-69: Menu final por perfil, página inicial e mensagens de carregamento | feat | 6 | media | concluida | [spec](tarefas/T-101.md) | #93 | 2026-12-08 |
| T-102 | N-70: "Ver como" (coordenação vê como outra pessoa, sem gravar) | feat | 6 | muito-complexa | concluida | [spec](tarefas/T-102.md) | #94 | 2026-12-08 |
| T-103 | N-71: Exportar os dados | feat | 6 | dificil | concluida | [spec](tarefas/T-103.md) | #229 | 2026-12-17 |
| T-104 | N-72: Trazer um job do histórico para o sistema (só se a Fernanda pedir) | feat | 6 | muito-complexa | cancelada | [spec](tarefas/T-104.md) |  | 2026-12-07 |
| T-105 | N-73: Ler a lista de arquivos de um print (IA) | feat | 2 | muito-complexa | cancelada | [spec](tarefas/T-105.md) |  | 2026-12-07 |
| T-106 | Melhorar a leitura de PDFs que hoje aparecem com '?' nas páginas | feat | 2 | dificil | concluida | [spec](tarefas/T-106.md) | #33 | 2026-12-06 |
| T-107 | Dados de teste inventados na homologação (equipe, externos, clientes, orçamentos e jobs fictícios) | infra | 1 | dificil | concluida | [spec](tarefas/T-107.md) | #25 | 2026-12-06 |
| T-108 | Guarda do painel dá falso positivo em merge com conflito (pre-commit recusa) | fix | 0 | media | concluida |  | #32 | 2026-12-06 |
| T-109 | Dados de teste: clientes fictícios (bloco clientes da T-107) | infra | 1 | media | concluida |  | #28 | 2026-12-06 |
| T-110 | Alinhar o e-mail do orçamento (T-50) com os resultados da T-44 (campo urgência do total, moeda do valor por arquivo) | fix | 2 | media | concluida |  | #35 | 2026-12-06 |
| T-111 | Instruções base: relatórios curtos ao desenvolvedor, só o que tem impacto no negócio | doc | 0 | facil | concluida |  | #36 | 2026-12-06 |
| T-112 | Botão Orçamento e-mail (texto do e-mail do orçamento na janela do orçamento) | feat | 2 | media | concluida |  | #52 | 2026-12-06 |
| T-113 | Registrar nas instruções as autorizações permanentes do desenvolvedor | doc |  | facil | concluida | [spec](tarefas/T-113.md) | #59 | 2026-12-07 |
| T-114 | Checagem de permissões falha quando duas rodam ao mesmo tempo | fix | 1 | media | concluida |  | #69 | 2026-12-07 |
| T-115 | Janela do orçamento abre com dados antigos guardados no navegador | fix | 2 | media | concluida |  | #71 | 2026-12-07 |
| T-116 | Botão Alocar agora depois de aprovar o orçamento | feat | 3 | media | concluida |  | #75 | 2026-12-07 |
| T-117 | Ajustes de aviso e botoes na divisao em partes (4 detalhes da revisao do PR 80, na spec T-71) | fix | 3 | facil | concluida |  | #83 | 2026-12-07 |
| T-118 | Certificada sem FIN (TRD, REV, CERT) | fix | 3 | media | concluida | [spec](tarefas/T-118.md) | #81 | 2026-12-07 |
| T-119 | Executor pausa o próprio serviço | feat | 4 | dificil | concluida | [spec](tarefas/T-119.md) | #82 | 2026-12-07 |
| T-120 | Trabalho sem cobrança vira job e vai ao Arquivo | feat | 2 | dificil | concluida | [spec](tarefas/T-120.md) | #153 | 2026-12-10 |
| T-121 | Word: data da geração, entrega da juramentada, valor por arquivo e Pix por consultor | feat | 2 | dificil | concluida | [spec](tarefas/T-121.md) | #148 | 2026-12-16 |
| T-122 | Moedas euro e dólar canadense | feat | 2 | dificil | concluida | [spec](tarefas/T-122.md) | #84 | 2026-12-09 |
| T-123 | Preço por idioma: tabela padrão e preço do cliente | feat | 2 | dificil | concluida | [spec](tarefas/T-123.md) | #184 | 2026-12-16 |
| T-124 | Executor vê só a parte dele | feat | 4 | muito-complexa | planejada | [spec](tarefas/T-124.md) | #177 | 2026-12-11 |
| T-125 | Comercial e financeiro não leem etapas nem executores | fix | 5 | dificil | planejada | [spec](tarefas/T-125.md) | #172 | 2026-12-10 |
| T-126 | Importar os clientes das planilhas | feat | 7 | muito-complexa | concluida | [spec](tarefas/T-126.md) | #239 | 2026-12-21 |
| T-127 | Custo do trabalho da equipe interna | feat | 5 | dificil | concluida | [spec](tarefas/T-127.md) |  | 2026-12-09 |
| T-128 | Registrar nos documentos as decisões da 1ª rodada | doc | 2 | facil | concluida | [spec](tarefas/T-128.md) | #88 | 2026-12-07 |
| T-129 | Cartorio em orcamento em dolar: o valor padrao em reais entra como dolar | fix | 2 | dificil | concluida | [spec](tarefas/T-129.md) |  | 2026-12-09 |
| T-130 | Janela do job: falha ao reler (voltar a aba) nao pode apagar o que ainda nao foi salvo | fix | 3 | media | concluida | [spec](tarefas/T-130.md) | #86 | 2026-12-07 |
| T-131 | Clientes, Externos e Configurações: falha ao atualizar nao pode fechar o cadastro nem apagar o digitado | fix | 1 | media | concluida | [spec](tarefas/T-131.md) | #87 | 2026-12-07 |
| T-132 | Teste automático das telas falha às vezes no login (estabilizar) | fix | 0 | media | concluida | [spec](tarefas/T-132.md) | #90 | 2026-12-07 |
| T-133 | Apos o login pisca 'Seu acesso nao esta ativo', e o aviso fica preso se a primeira leitura falhar | fix | 0 | media | concluida | [spec](tarefas/T-133.md) | #91 | 2026-12-08 |
| T-134 | Barra lateral que recolhe e expande, no lugar do menu superior | feat | 1 | dificil | concluida | [spec](tarefas/T-134.md) | #120 | 2026-12-09 |
| T-135 | Orçamento: ajustes do formulário (consultor, criado em, prévio, idiomas, tamanho das caixas, tipo de prazo) | feat | 2 | dificil | concluida | [spec](tarefas/T-135.md) | #119 | 2026-12-09 |
| T-136 | Orçamento: botões Word, PDF e e-mail aparecem antes de salvar | feat | 2 | dificil | concluida | [spec](tarefas/T-136.md) | #123 | 2026-12-09 |
| T-137 | Tirar as explicações sob os campos em todo o sistema | feat | 2 | dificil | concluida | [spec](tarefas/T-137.md) | #129 | 2026-12-09 |
| T-138 | Tipo de cliente: tirar Agência e Empresa estrangeira | fix | 1 | media | concluida | [spec](tarefas/T-138.md) | #122 | 2026-12-09 |
| T-139 | Orçamento: tirar a opção US$ da moeda | decisao | 2 | dificil | concluida | [spec](tarefas/T-139.md) | #124 | 2026-12-09 |
| T-140 | Dólar em lugar nenhum: retirar o suporte a US$ (ordem do desenvolvedor, 09/12) | feat | 2 | dificil | planejada | [spec](tarefas/T-140.md) | #143 | 2026-12-10 |
| T-141 | Testes de tela e permissões em fila única no GitHub (sem colisão entre PRs) | infra | 0 | dificil | concluida | [spec](tarefas/T-141.md) | #137 | 2026-12-09 |
| T-142 | Auditoria das regras de negócio: regra, fonte, código e teste (o que é claro, o que é provisório, o que depende da Fernanda) | pesquisa | 0 | muito-complexa | concluida | [spec](tarefas/T-142.md) |  | 2026-12-09 |
| T-143 | Apontar tudo para o novo projeto de testes (prime-testes) | infra | 0 | dificil | concluida | [spec](tarefas/T-143.md) | #138 | 2026-12-09 |
| T-144 | Testes mais leves para o banco de testes (menos logins e limpeza de sessões) | infra | 0 | dificil | concluida | [spec](tarefas/T-144.md) | #168 | 2026-12-10 |
| T-145 | Auditoria geral do sistema: permissões, segurança, erros e testes (só leitura) | pesquisa | 0 | muito-complexa | concluida | [spec](tarefas/T-145.md) |  | 2026-12-10 |
| T-146 | Auditoria de design e experiência de uso das telas (só leitura; etapa 1 pelo código) | pesquisa | 0 | dificil | concluida | [spec](tarefas/T-146.md) |  | 2026-12-14 |
| T-147 | Falhas ao salvar visíveis: tempo máximo nos pedidos, aviso que não some e erro de rede claro no login | fix | 0 | dificil | concluida | [spec](tarefas/T-147.md) | #179 | 2026-12-11 |
| T-148 | Executor no celular: botões maiores e confirmar o Concluir | fix | 0 | dificil | concluida | [spec](tarefas/T-148.md) | #174 | 2026-12-16 |
| T-149 | Configurações: o Salvar do topo salva tudo, inclusive a tabela de preços | fix | 0 | media | concluida | [spec](tarefas/T-149.md) | #169 | 2026-12-10 |
| T-150 | Orçamentos: escolher o cliente da lista, confirmar o Enviado e buscar/ordenar a lista | fix | 0 | dificil | concluida | [spec](tarefas/T-150.md) | #170 | 2026-12-10 |
| T-151 | Clientes e Arquivo mais leves: não ler o histórico inteiro ao abrir | fix | 0 | dificil | concluida | [spec](tarefas/T-151.md) | #176 | 2026-12-10 |
| T-152 | Segurança: quem vê o cadastro de pessoas, segundo fator da coordenação e troca de senha pela coordenação | fix | 0 | muito-complexa | concluida | [spec](tarefas/T-152.md) | #232 | 2026-12-17 |
| T-153 | Executor vê a quantidade de imagens a formatar do serviço dele | fix | 4 | dificil | concluida | [spec](tarefas/T-153.md) | #180 | 2026-12-11 |
| T-154 | Feriados: Carnaval, Corpus Christi, aniversário de São Paulo e Revolução de 1932 contam como folga (rodada 4, pergunta 14) | feat | 3 | dificil | concluida | [spec](tarefas/T-154.md) | #181 | 2026-12-11 |
| T-155 | Texto da nota: orçamento, idioma, solicitante, parcela vigente, pagamento e dados fiscais (rodada 4, pergunta 2) | feat | 5 | dificil | concluida | [spec](tarefas/T-155.md) | #211 | 2026-12-14 |
| T-156 | Cliente atendido por: coordenação libera os jobs dos clientes dela e os do comercial ausente (rodada 4, pergunta 12) | feat | 5 | dificil | concluida | [spec](tarefas/T-156.md) | #187 | 2026-12-11 |
| T-157 | Docs: registrar as decisões da 4ª rodada (feriados, imposto, parcelas, a devolver, mínimo de R$ 180) | doc | 0 | facil | concluida |  | #205 | 2026-12-14 |
| T-158 | Retirar colunas sem uso: folga do fornecedor e palavras por minuto (rodada 4, pergunta 20) | infra | 0 | facil | backlog |  |  | 2026-12-11 |
| T-159 | Previsão de caixa: abrir por mês (rodada 4, pergunta 7) | feat | 5 | media | concluida |  | #182 | 2026-12-11 |
| T-160 | Stand by: tirar o botão que adia só o prazo interno (rodada 4, pergunta 15) | feat | 3 | media | concluida |  | #183 | 2026-12-11 |
| T-161 | Pedido da coordenação para mudar o prazo de entrega, com autorização do comercial (rodada 4, pergunta 11) | feat | 3 | dificil | concluida | [spec](tarefas/T-161.md) | #188 | 2026-12-11 |
| T-162 | Arquivo a mais ou a menos depois de aprovado: Cliente aprovou, tirar do job e valor novo (desdobrada da T-77) | feat | 3 | muito-complexa | concluida | [spec](tarefas/T-162.md) | #215 | 2026-12-16 |
| T-163 | Estabilizar os testes que estouram 5 s sob carga (bomba de PDF, gerador de PDF, guarda-gestao) | infra | 0 | facil | concluida |  | #194 | 2026-12-11 |
| T-164 | Liberação e cancelamento conforme a Fernanda: só clientes dela, ausência por período para qualquer funcionário, só o comercial cancela | feat | 3 | dificil | concluida | [spec](tarefas/T-164.md) | #198 | 2026-12-14 |
| T-165 | Calendário: Consciência Negra (20/11) é dia útil | fix | 3 | dificil | concluida | [spec](tarefas/T-165.md) | #196 | 2026-12-11 |
| T-166 | Mínimo de R$ 180 sobre o orçamento inteiro (soma das laudas) | fix | 2 | dificil | concluida | [spec](tarefas/T-166.md) | #195 | 2026-12-16 |
| T-167 | Italiano e alemão prontos na hora; pares de idiomas sem português | feat | 2 | dificil | concluida | [spec](tarefas/T-167.md) | #202 | 2026-12-14 |
| T-168 | Financeiro: imposto fixo de 18%, baixa sem nota (Pago sem nota) e previsão com entradas e saídas | feat | 5 | muito-complexa | concluida | [spec](tarefas/T-168.md) | #210 | 2026-12-14 |
| T-169 | Vencimento do pagamento ao tradutor conforme o cadastro dele | feat | 5 | dificil | concluida | [spec](tarefas/T-169.md) | #225 | 2026-12-16 |
| T-170 | Testes de PDF com limite de tempo interno que falha sob carga (1 s para textos de 4 MB, bomba de PDF) | infra | 0 | facil | concluida |  | #200 | 2026-12-14 |
| T-171 | Vencimento '30 dias fora o mês' conta sempre da entrega (cliente com base na nota ainda conta da emissão) | fix | 5 | dificil | concluida | [spec](tarefas/T-171.md) | #212 | 2026-12-16 |
| T-172 | Jobs em aberto somem das listas de coordenacao, comercial e financeiro (leitura dos jobs) | fix | 3 | media | concluida |  | #216 | 2026-12-14 |
| T-173 | Acertos das telas vistas na auditoria: texto cortado, sobreposicoes e acabamento (T-146, E-02 a E-21) | fix | 0 | media | concluida |  | #217 | 2026-12-14 |
| T-174 | Preco: minimo de R$ 180 so na juramentada de frances, vale com preco mudado, e legenda obrigatoria (rodada 5: 10, 11, 13) | fix | 2 | dificil | concluida | [spec](tarefas/T-174.md) | #219 | 2026-12-16 |
| T-175 | Documentos do orcamento: linha para cada extra, dois idiomas sem valor por arquivo, Pix sempre da Prime e aviso de valor estimado (rodada 5: 16, 17, 19, 21) | feat | 2 | dificil | concluida | [spec](tarefas/T-175.md) | #221 | 2026-12-16 |
| T-176 | Jobs: palavras ao tirar arquivo, nao trocar tradutor depois de comecar e correcao com varios documentos (rodada 5: 24, 27, 34) | feat | 3 | dificil | concluida | [spec](tarefas/T-176.md) | #228 | 2026-12-16 |
| T-177 | Financeiro: pago a mais aparece como aviso e cancelado sem valor do tradutor aparece em A pagar (rodada 5: 5, 32) | feat | 5 | media | concluida | [spec](tarefas/T-177.md) | #218 | 2026-12-16 |
| T-178 | Acrescentar servico em orcamento aprovado que tinha opcoes (cliente quer uma nota so) - rodada 5: 18 | feat | 3 | dificil | backlog | [spec](tarefas/T-178.md) |  | 2026-12-16 |
| T-179 | Corrigir dois testes de banco que falham na main: precos-padrao.sql (linha 90) e erros.sql (conta erros antigos da homologacao) | fix | 0 | facil | concluida |  | #226 | 2026-12-16 |
| T-180 | Documentos: linha do complemento do valor minimo para a conta fechar (continuacao da T-175) | fix | 2 | media | concluida | [spec](tarefas/T-180.md) | #224 | 2026-12-16 |
| T-181 | Desfazer a conclusao por engano: quem concluiu desfaz em segundos; a coordenacao desfaz a qualquer momento (rodada 5, resposta 26; fecha a pergunta 1 da T-72 e a da T-148) | feat | 4 | dificil | concluida | [spec](tarefas/T-181.md) | #231 | 2026-12-17 |
| T-182 | Usuario admin: recuperar a senha de qualquer usuario; coordenacao nao troca senha de coordenacao (T-152 C3, decisao 17/12) | feat | 0 | muito-complexa | bloqueada | [spec](tarefas/T-182.md) | #235 | 2026-12-21 |
| T-183 | Corrigir teste de tela do Ver como que quebrou na main com o desfazer concluido (T-181) | fix | 4 | facil | concluida | [spec](tarefas/T-183.md) | #233 | 2026-12-17 |
| T-184 | Endereco fixo de testes para a Fernanda: versao mais recente da main ligada a homologacao (nao e producao) | infra | 0 | dificil | concluida | [spec](tarefas/T-184.md) | #234 | 2026-12-17 |
| T-185 | Roteiro de teste do fluxo completo para a Fernanda (orcamento ate pagamento) e folha para anotar achados | doc | 6 | media | concluida | [spec](tarefas/T-185.md) |  | 2026-12-17 |
| T-186 | Acessos da equipe no ambiente de testes (Fernanda, Vieira, Leonardo) antes do teste da Fernanda | infra | 1 | facil | concluida |  |  | 2026-12-21 |
| T-187 | Limpar os dados inventados do ambiente de testes antes do teste da Fernanda (pedido de 21/12) | infra | 7 | muito-complexa | concluida | [spec](tarefas/T-187.md) | #240 | 2026-12-21 |
| T-188 | Aviso do ambiente de testes diz que ha clientes reais | fix | 7 | facil | concluida |  | #241 | 2026-12-21 |
| T-189 | Auditar a carga dos 652 clientes da planilha (planilha x banco de testes, só contagens) | pesquisa | 1 | dificil | concluida | [spec](tarefas/T-189.md) |  | 2026-12-21 |
| T-190 | Ajustes de 29/12 (1): cliente PF/PJ, digitar o prazo, textos e trabalho sem cobrança | fix | 2 | dificil | concluida | [spec](tarefas/T-190.md) | #243 | 2026-12-30 |
| T-191 | Ajustes de 29/12 (2): valor do tradutor externo, idioma repetido e status aguardando fornecedor | fix | 3 | dificil | concluida | [spec](tarefas/T-191.md) | #242 | 2026-12-30 |
| T-192 | Ajustes de 29/12 (3): aviso da tela do job na aprovação e folha inicial/final | fix | 3 | dificil | concluida | [spec](tarefas/T-192.md) | #244 | 2026-12-30 |
| T-193 | Respostas de 30/12 (1): 'A completar' depois do envio 0, envio obrigatorio e valor do tradutor externo | fix | 3 | dificil | concluida | [spec](tarefas/T-193.md) | #245 | 2026-12-30 |
| T-194 | Respostas de 30/12 (2): tirar trabalho sem cobranca, aviso de conferencia e numero de TJ | fix | 3 | dificil | concluida | [spec](tarefas/T-194.md) | #247 | 2026-12-30 |
| T-195 | Avisar o financeiro: valor a pagar a tradutor/fornecedor e mudanca de parcelas ou forma de pagamento (rodada 8) | feat | 5 | dificil | concluida | [spec](tarefas/T-195.md) | #251 | 2027-01-01 |
| T-196 | Respostas de 30/12 (3): etapas e idiomas juntos na opcao aprovada e ao tirar arquivo (perguntas 4 e 14) | fix | 3 | muito-complexa | concluida | [spec](tarefas/T-196.md) | #257 | 2027-01-01 |
| T-197 | Respostas de 30/12 (4): cobranca do cliente: liquido de impostos, nota quando o valor muda, so o financeiro registra, chave Pix (perguntas 5 a 8) | feat | 5 | muito-complexa | em-andamento | [spec](tarefas/T-197.md) | #258 | 2027-01-01 |
| T-198 | Respostas de 30/12 (5): pagamento adiantado a tradutor e TJ repetido (perguntas 12 e 13) | feat | 5 | dificil | em-revisao | [spec](tarefas/T-198.md) | #259 | 2027-01-01 |
| T-199 | Fernanda, dona da empresa, pode usar todas as funcoes do sistema | feat | 1 | muito-complexa | em-revisao | [spec](tarefas/T-199.md) | #260 | 2027-01-01 |
<!-- tabela:fim -->
