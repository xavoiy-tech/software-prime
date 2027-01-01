# 07. Financeiro

## Condições de pagamento do cliente
Modos (`cond.modo`): `antecipado` (à vista), `nota` (nota fiscal por job), `mensal` (nota fiscal mensal) e `fatura` (invoice para empresa estrangeira).

Condições pré-definidas: À vista; 14, 21, 28, 30, 30/60, 60 ou 90 dias após a entrega do serviço; 30 dias fora o mês; Faturamento mensal; Outro prazo (especificar).

Formas de pagamento: Transferência/Pix, Boleto, Cartão de crédito, Wire/Swift, PayPal, Dinheiro. "Pix", "Transferência" e "Depósito" antigos são tratados como Transferência/Pix.

Regras:
- **Pessoa física** paga antecipado e **não tem nota fiscal**. O e-mail do orçamento leva a chave Pix e pede o comprovante. O ideal é começar a produção só depois do pagamento.
- **PJ**: conforme combinado (ex.: 15, 60 ou 90 dias após a nota, ou nota mensal). Empresa que paga **à vista** também recebe a chave Pix da Prime no e-mail do orçamento, com o pedido de comprovante (T-197, 30/12/2026); empresa a prazo não.
- **Empresa estrangeira**: fatura (invoice). O invoice sai em R$, como todo o sistema (decisão de 09/12/2026, T-140, confirmada pela Fernanda em 11/12/2026: o valor em dólar ela coloca na invoice, fora do sistema). A forma de pagamento "Wire/Swift" continua na lista de formas.
- A emissão da nota pode ficar travada aguardando pedido de compra (PC) ou dados do cliente (CNPJ etc.).
- Quem emite a nota é o comercial (Leonardo), depois da liberação (empresa que paga adiantado: ver "Decisões da 1ª rodada").

## Situação financeira do job (`finSt`)
| Situação | Quando |
|---|---|
| Em produção | Ainda não liberado (e sem documento emitido). |
| Aguardando pagamento | À vista / antecipado com saldo em aberto. |
| A faturar | PJ liberado sem nota/fatura emitida. |
| A receber | Nota emitida (ou PF/sem documento liberado) e dentro do vencimento. |
| Vencido | Passou do vencimento. |
| Pago | Saldo zero. |

- Saldo = total − soma dos pagamentos registrados (`pagamentos[]`).
- Dados do documento fiscal: `fin.doc` (nº da nota/fatura), `fin.emissao` e `fin.venc`.
- "Financeiro do job": janela com valores, pagamentos, nota, vencimento e custos.

## Imposto, baixa sem nota, a devolver e texto da nota (4ª rodada e esclarecimentos, 11/12/2026)
Valem sobre o protótipo (`docs/12` §2) e sobre o "imposto por job" da T-88. O que ainda não está no sistema é aplicado pelas T-168 e T-155.

### Imposto
- **Fixo em 18%**: é o padrão, e **o job não tem outro percentual**.
- Quem altera o padrão: **coordenação ou financeiro**.
- **Não há imposto** em invoice de empresa de fora nem em job pago sem nota.
- **Provisório** (rodada 5): vale em pessoa física; vale também para empresa "sem emissão de nota"; mudar o padrão muda as contas de todos os jobs, inclusive os antigos.

### Cliente que pagou e não precisa de nota
- O job fica "A faturar" até o **financeiro** dar a **baixa sem nota**. Só ele dá a baixa; o motivo não é obrigatório.
- O job passa a ter a marca **"Pago sem nota"**, que se pode filtrar.
- **Provisório** (T-168): a baixa quita o saldo inteiro (não há baixa parcial); vale para empresa com nota ou invoice, sem nota emitida em vigor; desfazem a coordenação ou o financeiro, com motivo.
- Pagamento parcial de quem precisa de nota: a nota sai pelo valor cheio.

### Cancelado depois de pago
- O cancelamento não é bloqueado. O valor recebido fica visível como **"a devolver"** (Clientes › A devolver), fora de "A receber", "A faturar", margem e previsão; a devolução se registra estornando o recebimento (`docs/05`).

### Texto da nota
- O **CNPJ do cliente fica no cabeçalho da nota fiscal**, não no texto.
- Discriminação, nesta ordem: tradução nº (nº do orçamento) e idioma, solicitante e pedido de compras (quando houver), com a parcela vigente na nota por parcela; instruções de pagamento (data de vencimento, banco, agência, conta e Pix); **valor líquido a pagar** (já sem impostos); **valor total bruto** e, abaixo, os **impostos detalhados**.
- **Provisório** (rodada 5): uma linha "Impostos (18%)"; banco e Pix são os da Prime cadastrados em Configurações, nunca de uma pessoa.

## Avisos ao financeiro (T-195; respostas de 30/12/2026)
Vão para o sino de cada pessoa do financeiro, menos para quem fez a mudança. Nada é retroativo.
- **Valor a pagar a tradutor de fora ou outro fornecedor**: no primeiro valor gravado (zero também) e quando muda, inclusive por "Voltar ao calculado".
- **Valor já digitado no orçamento** (fornecedor cotado ou intérprete): avisado na aprovação, um por fornecedor e idioma, e no "Cliente aprovou" quando entra ou muda um valor cotado. Se já há valor informado à mão ou pago, ou o fornecedor cotado já foi trocado na alocação, a cotação não avisa.
- **Parcelas e forma de o cliente pagar de um job aprovado**: parcelas (quantidade, dias ou valores), base do vencimento e nota individual × cliente mensal. Gravar o mesmo resultado (parcelas iguais ao padrão, a mesma base do cadastro) não avisa. No "Cliente aprovou", a mudança das parcelas não gera aviso a mais.
- Não avisa: previsão de recebimento, pedido de compra, informações para o financeiro, comprovante, valor calculado pela regra do fornecedor, troca de executor ou retirada que apaga o valor, registro ou estorno de pagamento, mudança no cadastro do cliente.

## Telas
- **Resumo e projeção**: mensal e projeção do que entra (a receber) e do que sai (a pagar). A previsão abre **por mês**, mostrando o que entra dos clientes **e** o que sai para os tradutores; por semana é a segunda opção (4ª rodada).
- **Clientes (a receber)**: Antecipados · A faturar · A receber · Vencidos · Pagos.
- **Custos e fornecedores (a pagar)**: A pagar · Pagos · Custo por job (margem).
  - "Sem valor calculado": etapas externas concluídas sem regra de cobrança. É preciso informar o custo no job ou cadastrar a regra do fornecedor.
  - A pagar é agrupado por fornecedor e vencimento. Mostra o que está vencido e uma previsão das etapas externas ainda abertas.
  - "Adiantado (antes do trabalho)" (T-198): as partes abertas de tradutor "adiantado", que o financeiro pode pagar antes da entrega (`docs/06`). Não têm vencimento e não mudam os três indicadores.
- Na aba Orçamentos, "A faturar" lista os jobs PJ liberados que aguardam nota ou invoice.

## Arquivo
- Jobs concluídos: liberados e com situação financeira diferente de "A faturar". O job sem cobrança (valor zero), entregue, vai para o Arquivo e nunca entra em "A faturar" (07/12/2026; T-120, T-100).
- Orçamentos arquivados (recusados ou sem resposta), com botão Reabrir. Os enviados há 30 dias ou mais aparecem sinalizados.

## Decisões da 1ª rodada (07/12/2026)
Respostas da Fernanda (`gestao/tarefas/T-35.md`). O financeiro ainda não foi construído (T-83 em diante); estas regras valem para ele e prevalecem sobre o protótipo.

- **Moedas**: a Fernanda disse que clientes pagam quase sempre em reais (raro em dólar) e que alguns fornecedores recebem em euro ou dólar canadense. **Substituído em 09/12/2026 (T-140):** o desenvolvedor decidiu que o sistema trabalha só em reais, sem nenhuma moeda estrangeira. Cliente de fora tem orçamento e invoice em R$; o custo do tradutor de fora é digitado em R$ pela coordenação. Nada é convertido pelo sistema. Confirmado pela Fernanda em 11/12/2026.
- **Cotação do dia** (câmbio): **sem objeto desde 09/12/2026 (T-140)**, já que tudo é em reais. A cotação do orçamento com fornecedor externo (valor e prazo do tradutor) continua.
- **30/60**: duas parcelas, com valores que **variam** conforme o combinado. **Quem registra** (3ª rodada, item 4; T-83 B5, regras provisórias P-47 a P-53): o consultor, **no orçamento**, quando o cliente é empresa e a condição tem parcelas (30/60 ou 30/60/90, nota por job). Ele digita o valor de cada parcela **menos a última**, que fica com o que sobrar do valor aprovado; sem digitar nada, as parcelas são iguais (o centavo que sobra vai na última). Na aprovação as parcelas vão para o job; se a soma das digitadas não deixar sobrar ao menos R$ 0,01 para a última, a aprovação é recusada. Depois de aprovado, as parcelas mudam só no "Financeiro do job", antes da nota. Exceção (T-162 M14): quando o cliente aprova uma mudança no pedido que muda o valor do job ("Cliente aprovou"), a última parcela combinada passa a ser o valor novo menos as anteriores; se as anteriores já passarem do valor novo, o "Cliente aprovou" é recusado até alguém corrigir as parcelas no Financeiro do job. Job pago sem nota (baixa sem nota em vigor) não muda de valor pelo sistema: fale com o financeiro (provisório, decisão do gerente de 14/12/2026). Retirada esperando o cliente num job já pago ou com nota: a coordenação pode fechar a mudança **mantendo o valor de antes**, com motivo; nada financeiro muda e o financeiro recebe o aviso com o motivo (provisório, pergunta 1). O financeiro recebe o aviso "o valor do job mudou", com o valor novo. Word, PDF e e-mail do orçamento continuam só com o texto da condição. 4ª rodada (11/12/2026): quem emite escolhe na hora **nota única ou uma por parcela**; os valores podem ser diferentes; **só a parcela atrasada fica "Vencida"**.
- **Vencimento** (4ª rodada, 11/12/2026): a base é marcada no cadastro do cliente e pode ser trocada em cada job; **sem marca, vale a entrega** (dia da liberação); alguns contam a partir da **nota**. **"30 dias fora o mês" conta sempre do fim do mês da entrega**, qualquer que seja a base. Caindo em dia que não é útil (`docs/02`), passa para o **próximo dia útil**. O vencimento do pagamento a tradutor segue a regra do cadastro dele (`docs/06`).
- **Empresa que paga adiantado**: a nota é emitida **quando o dinheiro entra**.
- **Registrar pagamento de cliente** ("Registrar pagamento" e "Dar baixa" em Clientes): **só o financeiro** (30/12/2026; T-197). A coordenação continua vendo listas, saldos e pagamentos, sem esses botões; o que ela já registrou continua valendo.
- **Estornar** (recebimento, nota, pagamento a tradutor): coordenação e financeiro. O lançamento não se apaga (T-83, T-86, T-87, T-89).
- **Interpretação e apostilamento**: depois de marcados como realizados, o pagamento ao externo entra em contas a pagar, com o valor do orçamento.
- **Desde o começo**: **custo do trabalho da equipe interna** (T-127) e **previsão de entradas e saídas** (T-92).

As perguntas que ficaram em aberto (parcelas, notas e base do vencimento) foram respondidas na 3ª e na 4ª rodada. O custo interno ficou sem objeto na 3ª rodada: a equipe não é remunerada por trabalho.

## Indicadores do painel
- Orçamentos feitos hoje, aprovados hoje, liberados hoje.
- Orçado no mês (valor e quantidade).
- **Realizado** = o que foi **aprovado no mês** (4ª rodada, pergunta 7).
- Jobs a liberar hoje e atrasados (sem contar os que estão em stand by).
- Jobs em andamento e em stand by.
