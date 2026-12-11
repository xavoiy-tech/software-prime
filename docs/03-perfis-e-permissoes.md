# 03. Perfis e permissões

No protótipo, a pessoa logada é ligada ao seu cadastro na equipe (botão "Sou eu"), e o perfil vem do campo `funcao`. Existe também o modo **"ver como"** (só para a coordenação), que mostra o sistema como outra pessoa vê, sem salvar nada. No sistema oficial, cada pessoa terá login próprio.

| Perfil | Quem | Pode |
|---|---|---|
| **Coordenação / Gerente de projetos** (mestre) | Fernanda (Vitor também tem acesso de mestre no protótipo) | Tudo, menos liberar ao cliente jobs que não sejam dos clientes dela nem do comercial ausente. É a **única que edita jobs e alocação** (botões de alocar, "Disponível para liberar", cancelar aprovação; exceção: arquivo a mais ou a menos, ver abaixo). Exporta dados. Usa "ver como". |
| **Comercial** | Leonardo | Orçamentos (criar, enviar, aprovar, arquivar), clientes, **marcar job como liberado** ao cliente, emissão de nota fiscal, financeiro do job. Vê o status simplificado dos jobs, sem as etapas e sem quem executa. |
| **Financeiro** | Vieira | Financeiro: faturar, receber, pagar fornecedores, financeiro do job. Recebe aviso quando um orçamento é aprovado. Sem Calendário e sem fila da equipe; altera clientes; só consulta os dados dos externos. Nos jobs vê só a situação, sem as etapas e sem quem executa. |
| **Executor interno** | André, Bruna, Kaylane, Albert, Ranieri, Vitor | Vê a própria fila ("Meus serviços"), inicia, pausa e conclui as suas etapas/partes, informa palavras contadas. Só marca como concluídas as **próprias** tarefas. Ao abrir um serviço, vê **só a parte dele**. |
| **Executor externo** | Tradutores externos | Não acessam o sistema (confirmado em 07/12/2026). A coordenação marca as etapas deles. |

## Regras específicas
- A equipe administrativa (Comercial e Financeiro) não aparece nas listas de execução nem como opção de executor.
- Na tela de cadastro da equipe **não se mostram cargos** de assinatura.
- Consultor do job é sempre Leonardo ou Fernanda.
- **Alteração de prazo** (T-35 3ª rodada, resp. 9; T-74): o prazo ao cliente só muda pelo **comercial**: na hora, com motivo, ou autorizando o pedido da coordenação. A **coordenação não altera** o prazo ao cliente: ela **pede** ao comercial (um pedido por job, motivo obrigatório; todo o comercial recebe o aviso, com botões Autorizar/Recusar) e o resultado volta como aviso para a coordenação. A coordenação pode cancelar o pedido pendente. O **prazo de entrega** (interno) também só muda direto pelo comercial (com motivo, sem mexer no prazo ao cliente); a coordenação sempre **pede** (4ª rodada, pergunta 11; T-161): o pedido é de **um prazo só** (entrega ou cliente), com motivo, e o comercial autoriza ou recusa pela mesma faixa e o mesmo aviso; o prazo de entrega pedido não passa do prazo ao cliente (se passar, a coordenação pede antes a mudança do prazo ao cliente). Com um pedido de entrega pendente, o comercial responde antes de alterar a entrega na hora. Coordenação e comercial ganham o botão **Prorrogar N dias úteis**, que adia o prazo de entrega e o prazo ao cliente juntos e avisa a outra parte. Com o job em stand by, liberado ou cancelado, nada disso grava; liberar o job ou desfazer a aprovação encerra o pedido pendente. O prazo ao cliente **nunca é anterior ao prazo de entrega**. Tudo fica no histórico de prazo do job. (Substitui a regra do protótipo, que usava o consultor do job.)
- Avisos (notificações internas) por destinatário: `exec` (executor), `comercial`, `fin` (financeiro), `consultor`, `coord`.

## Decisões da 1ª rodada (07/12/2026)
Respostas da Fernanda (`gestao/tarefas/T-35.md`). Entre parênteses, a tarefa que trata de cada ponto. Onde a tabela acima difere do sistema de hoje, vale como regra a aplicar.

- **Liberação ao cliente**: o comercial só libera **depois** do clique "Disponível para liberar" da coordenação. A coordenação **não** libera, exceto os jobs dos próprios clientes dela (T-84) e os do comercial **ausente** (T-156). "Os clientes dela": os jobs em que ela é a consultora do orçamento **ou** os de cliente cujo cadastro diz "Atendido por" ela (provisório, rodada 5: um critério ou o outro). A ausência é uma marca "Ausente" que a coordenação liga e desliga no cadastro do comercial (tela Equipe), sem data de volta; ela só **acrescenta** quem pode liberar, e o comercial ausente continua liberando normalmente. Os jobs dele são os de orçamento em que ele é o consultor ou de cliente em que ele é o "Atendido por" (provisório).
- **Arquivo a mais ou a menos depois de aprovado**: corrige-se no próprio job, criando ou tirando etapas; o valor só muda depois que o cliente aprovar de novo. Podem fazer a coordenação **e o comercial** (T-77). Detalhes em aberto (2ª rodada).
- **Cancelar o job** (4ª rodada, pergunta 13; T-77): o **comercial** cancela; a coordenação também, provisório (ambiguidade G). Financeiro e executor não. Só job em andamento (não o liberado); o motivo é opcional. Tradutor de fora que já fez parte: a coordenação decide caso a caso. Cancelado depois de pago: cancela, e o valor recebido fica visível como "a devolver".
- **Executor** também pausa o próprio serviço (T-119, já no sistema) e vê só a parte dele (T-124, ainda não aplicado; falta definir na 2ª rodada o que mais ele pode ver).
- **Comercial e financeiro** veem só a situação do job; o corte das etapas e de quem executa deve valer também no banco, não só na tela (T-125).
- **Estornar** (recebimento, nota, pagamento a tradutor): coordenação e financeiro (T-83, T-86, T-87, T-89).
