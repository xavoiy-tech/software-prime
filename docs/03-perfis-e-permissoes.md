# 03. Perfis e permissões

No protótipo, a pessoa logada é ligada ao seu cadastro na equipe (botão "Sou eu"), e o perfil vem do campo `funcao`. Existe também o modo **"ver como"** (só para a coordenação), que mostra o sistema como outra pessoa vê, sem salvar nada. No sistema oficial, cada pessoa terá login próprio.

| Perfil | Quem | Pode |
|---|---|---|
| **Coordenação / Gerente de projetos** (mestre) | Fernanda (Vitor também tem acesso de mestre no protótipo) | Tudo. É a **única que edita jobs e alocação** (botões de alocar, "Disponível para liberar", cancelar aprovação). Exporta dados. Usa "ver como". |
| **Comercial** | Leonardo | Orçamentos (criar, enviar, aprovar, arquivar), clientes, **marcar job como liberado** ao cliente, emissão de nota fiscal, financeiro do job. Vê o status simplificado dos jobs. |
| **Financeiro** | Vieira | Financeiro: faturar, receber, pagar fornecedores, financeiro do job. Recebe aviso quando um orçamento é aprovado. |
| **Executor interno** | André, Bruna, Kaylane, Albert, Ranieri, Vitor | Vê a própria fila ("Meus serviços"), inicia, pausa e conclui as suas etapas/partes, informa palavras contadas. Só marca como concluídas as **próprias** tarefas. |
| **Executor externo** | Tradutores externos | Não acessam o sistema no protótipo. A coordenação marca as etapas deles. |

## Regras específicas
- A equipe administrativa (Comercial e Financeiro) não aparece nas listas de execução nem como opção de executor.
- Na tela de cadastro da equipe **não se mostram cargos** de assinatura.
- Consultor do job é sempre Leonardo ou Fernanda.
- **Alteração de prazo**: se quem altera é o consultor do job, a mudança vale na hora. Se não, vira um pedido com aviso para o consultor, com botões Autorizar/Recusar, e o resultado volta como aviso para a coordenação. Tudo fica no histórico de prazo do job.
- Avisos (notificações internas) por destinatário: `exec` (executor), `comercial`, `fin` (financeiro), `consultor`, `coord`.
