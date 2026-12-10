# 07. Financeiro

## Condições de pagamento do cliente
Modos (`cond.modo`): `antecipado` (à vista), `nota` (nota fiscal por job), `mensal` (nota fiscal mensal) e `fatura` (invoice para empresa estrangeira).

Condições pré-definidas: À vista; 14, 21, 28, 30, 30/60, 60 ou 90 dias após a entrega do serviço; 30 dias fora o mês; Faturamento mensal; Outro prazo (especificar).

Formas de pagamento: Transferência/Pix, Boleto, Cartão de crédito, Wire/Swift, PayPal, Dinheiro. "Pix", "Transferência" e "Depósito" antigos são tratados como Transferência/Pix.

Regras:
- **Pessoa física** paga antecipado e **não tem nota fiscal**. O e-mail do orçamento leva a chave Pix e pede o comprovante. O ideal é começar a produção só depois do pagamento.
- **PJ**: conforme combinado (ex.: 15, 60 ou 90 dias após a nota, ou nota mensal).
- **Empresa estrangeira**: fatura (invoice). O invoice sai em R$, como todo o sistema (decisão de 09/12/2026, T-140; provisório até a Fernanda confirmar). A forma de pagamento "Wire/Swift" continua na lista de formas.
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

## Telas
- **Resumo e projeção**: mensal e projeção do que entra (a receber) e do que sai (a pagar).
- **Clientes (a receber)**: Antecipados · A faturar · A receber · Vencidos · Pagos.
- **Custos e fornecedores (a pagar)**: A pagar · Pagos · Custo por job (margem).
  - "Sem valor calculado": etapas externas concluídas sem regra de cobrança. É preciso informar o custo no job ou cadastrar a regra do fornecedor.
  - A pagar é agrupado por fornecedor e vencimento. Mostra o que está vencido e uma previsão das etapas externas ainda abertas.
- Na aba Orçamentos, "A faturar" lista os jobs PJ liberados que aguardam nota ou invoice.

## Arquivo
- Jobs concluídos: liberados e com situação financeira diferente de "A faturar". O job sem cobrança (valor zero), entregue, vai para o Arquivo e nunca entra em "A faturar" (07/12/2026; T-120, T-100).
- Orçamentos arquivados (recusados ou sem resposta), com botão Reabrir. Os enviados há 30 dias ou mais aparecem sinalizados.

## Decisões da 1ª rodada (07/12/2026)
Respostas da Fernanda (`gestao/tarefas/T-35.md`). O financeiro ainda não foi construído (T-83 em diante); estas regras valem para ele e prevalecem sobre o protótipo.

- **Moedas**: a Fernanda disse que clientes pagam quase sempre em reais (raro em dólar) e que alguns fornecedores recebem em euro ou dólar canadense. **Substituído em 09/12/2026 (T-140):** o desenvolvedor decidiu que o sistema trabalha só em reais, sem nenhuma moeda estrangeira. Cliente de fora tem orçamento e invoice em R$; o custo do tradutor de fora é digitado em R$ pela coordenação. Nada é convertido pelo sistema. Provisório até a Fernanda confirmar.
- **Cotação do dia** (câmbio): **sem objeto desde 09/12/2026 (T-140)**, já que tudo é em reais. A cotação do orçamento com fornecedor externo (valor e prazo do tradutor) continua.
- **30/60**: duas parcelas, com valores que **variam** conforme o combinado. **Quem registra** (3ª rodada, item 4; T-83 B5, regras provisórias P-47 a P-53): o consultor, **no orçamento**, quando o cliente é empresa e a condição tem parcelas (30/60 ou 30/60/90, nota por job). Ele digita o valor de cada parcela **menos a última**, que fica com o que sobrar do valor aprovado; sem digitar nada, as parcelas são iguais (o centavo que sobra vai na última). Na aprovação as parcelas vão para o job; se a soma das digitadas não deixar sobrar ao menos R$ 0,01 para a última, a aprovação é recusada. Depois de aprovado, as parcelas mudam só no "Financeiro do job", antes da nota. Word, PDF e e-mail do orçamento continuam só com o texto da condição.
- **Vencimento**: conta conforme o cliente (a maioria a partir da **entrega**, alguns a partir da **nota**); caindo em sábado, domingo ou feriado, passa para o **próximo dia útil**. Vale também para o pagamento dos tradutores.
- **Empresa que paga adiantado**: a nota é emitida **quando o dinheiro entra**.
- **Estornar** (recebimento, nota, pagamento a tradutor): coordenação e financeiro. O lançamento não se apaga (T-83, T-86, T-87, T-89).
- **Interpretação e apostilamento**: depois de marcados como realizados, o pagamento ao externo entra em contas a pagar, com o valor do orçamento.
- **Desde o começo**: **custo do trabalho da equipe interna** (T-127) e **previsão de entradas e saídas** (T-92).

Em aberto (2ª rodada): quem registra as parcelas e quantas notas; onde se marca a base do vencimento; como calcular o custo interno. (Parcelas e notas respondidas na 3ª rodada e implementadas na T-83 com regras provisórias, §15 da spec.)

## Indicadores do painel
- Orçamentos feitos hoje, aprovados hoje, liberados hoje.
- Orçado no mês (valor e quantidade).
- Jobs a liberar hoje e atrasados (sem contar os que estão em stand by).
- Jobs em andamento e em stand by.
