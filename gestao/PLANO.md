# Plano de execução: sistema Prime

Definido em 06/12/2026. Substitui o PRD (T-08): a especificação de negócio já existe em `docs/01–12` e o protótipo validado é a referência de comportamento. Este arquivo diz **em que ordem** construir. O estado de cada tarefa fica no painel (`npm run tarefa -- lista`).

## Princípios
1. **Sem PRD.** `docs/` é a especificação. O que mudar em relação a ela vira decisão registrada (spec da tarefa ou `docs/11`), não documento novo.
2. **Specs na hora certa:** só as 2 ou 3 próximas tarefas têm plano detalhado. Respostas da Fernanda e ajustes do desenvolvedor mudariam specs feitas cedo demais.
3. **Modelo de dados primeiro.** A T-12 esboça todas as entidades do sistema antes da primeira tabela de negócio, para que pessoas e clientes já sirvam a orçamento, alocação, custos e financeiro. As tarefas seguintes detalham só a sua parte.
4. **Perguntas por fase.** Cada fase abre só as contradições de `docs/12` §3 que ela usa. O resto espera.
5. **Ajustes de escopo do desenvolvedor** entram pela T-21, antes do planejamento de cada fase.
6. **Cada fase termina com algo que a Fernanda testa** no sistema publicado.

## Pronta para executar quando
- a spec tem critérios de aceite verificáveis e plano aprovado;
- não há pergunta aberta que afete o que será construído (perguntas que não afetam ficam anotadas);
- as tarefas de que ela depende estão `concluida`.

## Fase 0: infraestrutura (fechamento)
| Tarefa | Depende de | Observação |
|---|---|---|
| T-11 correções da auditoria | — | em andamento |
| T-02 homologação | senha do banco antigo | sem ela, migrações só vão à produção depois do PR integrado |
| T-03 prévia por PR | — | pode correr em paralelo à Fase 1 |

## Fase 1: fundação (cadastros e base)
Entrega para a Fernanda: entrar com o próprio login, cadastrar e consultar equipe, externos e clientes, e ver os cadastros atuais importados do protótipo.

| Ordem | Tarefa | Faixa | Depende de | Pode em paralelo com |
|---|---|---|---|---|
| 1 | **T-12** modelo de dados geral (documento) | muito-complexa | T-21 (se houver ajuste que mude dados) | T-13, T-14 |
| 1 | **T-13** dias úteis e feriados | dificil | — | T-12, T-14 |
| 1 | **T-14** configurações da empresa | media | — | T-12, T-13 |
| 2 | T-15 auditoria de alterações | dificil | T-12 | T-19, T-22 |
| 2 | T-22 componentes base de interface | media | — | T-15, T-19 |
| 2 | T-19 gestão de logins pela coordenação | dificil | T-12 | T-15, T-22 |
| 3 | T-16 equipe interna e capacidades | dificil | T-12, T-15, T-22, T-20 (#10) | T-18 |
| 3 | T-17 executores externos | dificil | T-16, T-20 (#1, #2) | T-18 |
| 3 | T-18 clientes | dificil | T-12, T-15, T-22, T-20 (#15) | T-16 |
| 4 | T-23 importação dos cadastros do protótipo | muito-complexa | T-16, T-17, T-18, T-06 | — |
| — | **T-20** perguntas da Fase 1 para a Fernanda | decisao | — | tudo |
| — | **T-21** ajustes de escopo do desenvolvedor | decisao | — | tudo |

## Fases seguintes (tarefas registradas quando a fase anterior estiver perto do fim)
- **Fase 2, orçamentos:** numeração no banco; itens e cálculo de valores (laudas, taxa por arquivo, extras de cartório, urgência, mínimo, desconto, BV, opções); cotação de fornecedor e versão dupla; sugestão de prazo; orçamento prévio; e-mail; Word e PDF (motor de template no servidor); fluxo enviar/aprovar/arquivar. Perguntas: #3 a #6, #12.
- **Fase 3, jobs e alocação:** geração de etapas por serviço; cadeias e etapa atual; status do job; janela de alocação (partes, parciais, paralelo, revisor finaliza); stand by; TJ; histórico e pedido de alteração de prazo; lista de Jobs. Perguntas: #7, #8.
- **Fase 4, executores:** "Meus serviços" (iniciar, pausar, concluir, palavras); avisos em tempo real; prioridade; carga; correções (CONF EDT → EDT, correção do tradutor).
- **Fase 5, liberação e financeiro:** Disponível para liberar e liberação; a faturar; nota e invoice; pagamentos; a pagar a fornecedores (com tabelas dos juramentados); impostos, margem e meta; projeção. Perguntas: #9, #11, #13.
- **Fase 6, painel, calendário, arquivo e histórico** (histórico das planilhas em modo consulta).
- **Fase 7, migração final:** importar orçamentos e jobs; conferência com a Fernanda; backup (T-10); desligar o protótipo.
