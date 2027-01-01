# 06. Executores internos e externos (fornecedores)

## Cadastro único de pessoas
Todas as pessoas, internas e externas, ficam em `config/equipe.pessoas[]`. Campos principais:
- `id`, `nome`, `num` (nº de cadastro, ex.: "001"), `tipo` (`INT` ou `EXT`), `funcao` (Coordenação, Comercial, Financeiro, Preparador, Tradutor/Revisor, Tradutor externo…), `uid` (vínculo com o login).
- Externos: `cats` (simples, jur, int), `jur` (é juramentado), `pares` (ex.: `"Inglês>Português"`), `variante` (ex.: "espanhol da Espanha"), `regras` (como cobra), `pag` (quando recebe), `formaPag`, `dadosPag` (Pix, banco, agência, conta, CPF/CNPJ), `email`, `tel`, `obs`.

## Quem pode fazer cada etapa (internos)
| Pessoa | Etapas |
|---|---|
| Fernanda | Todas (única que faz CERT). |
| Ranieri, Vitor | PR SIM, PR JUR, DGR, EDT, TRN, MM, LEG. |
| André | TRD, REV, TRN, REV ORG, FIN. |
| Bruna | TRD, REV, TRN, CONF EDT, REV ORG, FIN. |
| Kaylane | TRD, REV, TRN, LEG, CONF EDT, REV ORG, FIN. |
| Albert | REV, CONF EDT, REV ORG, FIN. |

Regras da lista de executores:
- **PR JUR**: prioridade Ranieri e Vitor; depois Fernanda, Kaylane e Bruna.
- **ASS**: mais comuns Vivian Azem, Jeferson Dias La Roca, Júnia Botelho e Bianca dos Santos Gasperazzo; depois os outros juramentados, sempre **do par de idiomas** do item.
- **TRD** em par raro: internos não aparecem, exceto a Fernanda. Entram os externos cadastrados no par.
- Comercial e Financeiro nunca aparecem como executores.

## Juramentados externos: particularidades
- Vivian e Jeferson **só assinam**. A tradução é feita pela equipe ou por tradutor externo não juramentado (ex.: Márcio Pinheiro, Juliana Rala, de inglês).
- Júnia: às vezes só assina (R$ 10 por lauda), às vezes traduz e assina (R$ 18 por lauda). Se a mesma pessoa fez a TRD, a ASS não é cobrada à parte.
- Bianca: a equipe faz a PR JUR; ela traduz; a equipe revisa; ela devolve assinado.
- Idioma raro na juramentada: o tradutor externo faz preparação e tradução. A equipe revisa. Havendo erro, volta para ele corrigir, e depois vem a liberação.

## Regras de cobrança do fornecedor (`regras[]`)
Cada regra tem: `cod` (etapa, ou `*` para qualquer), `dir` (`trad` = estrangeiro → PT, `ver` = PT → estrangeiro, vazio = ambos), `u` (unidade), `v` (valor), `n` (palavras por lauda, normalmente 180) e `f` / `ff` (faixas por página, digital e físico).
- `lauda`: palavras ÷ n × v. `palavra`: palavras × v. `fixo`: v. `manual`: informado pelo tradutor.
- `pagina` com faixas, por documento. Exemplo de faixas: `"1:12 | 3:15 | +3 até 10 | +2"` significa: até 1 página, R$ 12; até 3 páginas, R$ 15; da 4ª à 10ª, +R$ 3 por página; acima disso, +R$ 2 por página. O cálculo é por documento, somando os documentos (campo `docs`/páginas). A tabela de referência está em `referencias/planilhas/Calculo_de_Juramentadas_2026.xlsx`.
- Custo manual no job (`custoMan`) tem prioridade sobre a regra.

## Quando o fornecedor recebe (`pag.modo`)
- **Depende do tradutor: cada um tem a sua regra no cadastro dele**, no campo "Quando pagar" (4ª rodada, esclarecimento 5, 11/12/2026; T-169).
- `aprov`: mediante aprovação. `mes20`: dia 20 do mês seguinte (Vivian, Jeferson). `dias`: X dias após a entrega (ex.: 30). `antecipado`: adiantado, antes do trabalho. `combinado`: caso a caso. O cadastro oferece sempre as seis formas que a Fernanda marcou (aprovação, 30 dias, N dias, dia 20, adiantado e caso a caso) mais "Outro (descrever)" (T-169 B).
- **"Adiantado, antes do trabalho" (respostas de 30/12/2026, pergunta 12; T-198)**: o financeiro informa o valor e registra o pagamento **antes de o serviço terminar**. Em Financeiro › "A pagar", a parte aberta aparece no bloco "Adiantado (antes do trabalho)", sem vencimento e sem entrar em "A pagar" nem em "Vencido". Na janela do pagamento, com mais de um serviço, nenhum vem marcado: marca-se o que foi pago. Serviço pago antes de terminar **não muda de divisão** (dividir, parciais, desfazer divisão, começar por documento) nem some ao desfazer uma correção; antes é preciso estornar o pagamento. Só vale para quem está como "adiantado" no cadastro, em job em produção (não cancelado nem liberado); intérprete e apostilamento continuam depois do "Realizado". Depois de concluído, o que não foi pago entra em "A pagar" como antes; o que foi pago não volta. O pagamento feito antes de concluir **não impede desfazer a conclusão nem reabrir a parte**; o registrado depois da conclusão continua impedindo. Estorno devolve o serviço à lista. **Provisório**: na previsão de caixa, o adiantado ainda não pago aparece no dia de hoje.
- **Uma parte antes e o resto depois (30/12/2026, resposta final 4; T-198)**: na janela do pagamento de **um** serviço adiantado, "Valor pago agora" abre com o que falta. Menor que isso registra uma parte antes, e o sistema passa a mostrar "Adiantado R$ 500,00 · falta R$ 500,00"; igual paga o que falta; maior é recusado. Pode haver mais de um adiantamento. O custo do serviço não muda: "Custo por job" e a margem contam o valor inteiro uma vez, e "A pagar", "Vencido" e "Previsto" contam só o que falta. Depois da entrega, só o resto fica a pagar. O serviço precisa ter valor (calculado ou informado) antes do primeiro adiantamento. Se o valor diminuir depois, a tela avisa "Adiantado a mais: R$ 100,00"; só avisa, a devolução é combinada fora do sistema. Com adiantamento em vigor não se troca o tradutor, não se divide a etapa, não se tira o serviço do job nem se desfaz a aprovação: estorna-se antes. Concluir, desfazer a conclusão e cancelar o job continuam livres. Cada adiantamento é um pagamento em "Pagos" ("TRD · adiantado") e se estorna sozinho; se o resto já foi pago, estorna-se primeiro o resto. **Provisório**: depois do primeiro adiantamento, o resto aparece na previsão de caixa no prazo da parte (ou do job).
- **Serviço que mudou enquanto a tela estava aberta (T-198)**: se o serviço foi dividido, trocou de tradutor ou de palavras, ou foi concluído depois que a lista foi lida, o sistema recusa o pagamento e atualiza a lista, para ninguém pagar o valor antigo. Se os valores mudarem com a janela do pagamento aberta (outra pessoa registrou antes, ou o pagamento foi gravado e a internet caiu antes da resposta), o valor digitado e as marcações somem e a janela pede para conferir em "Pagos" antes de dar baixa. Em job cancelado antes de o serviço começar, aparece só "Adiantado R$ 100,00": nada mais é devido.
- O vencimento é calculado a partir de `feitoEm` da etapa; caindo em dia que não é útil, passa ao próximo dia útil.
- Para registrar o pagamento ao tradutor basta a data, sem comprovante (4ª rodada, pergunta 9).
- **"Mediante aprovação" (rodada 5, resposta 30; T-169 C)**: quem aprova é o consultor, depois de receber a aprovação do cliente. O pagamento só vence depois que o consultor (coordenação ou comercial) clica em "Cliente aprovou" no job, por parte; vence no dia da marcação (próximo dia útil se for folga). Antes da marcação o valor fica em "Aguardando aprovação do cliente", sem vencimento, fora de "A pagar" e "Vencido". Desfazer só antes do pagamento. Os outros modos continuam contando da conclusão. Intérprete e apostilamento vencem do dia do "Realizado" (provisório).
- **Provisório** (rodada 5): "X dias" são dias corridos; mudar a regra no cadastro muda o que ainda não foi pago (a marcação deixa de valer se o tradutor deixa de ser "mediante aprovação"); o consultor só marca depois de o tradutor concluir; qualquer pessoa da coordenação ou do comercial pode marcar.
- Sistema novo (T-169): fornecedor sem "quando pagar" no cadastro vence em 30 dias da entrega, igual em "A pagar", no financeiro do job e na previsão de caixa (provisório, a confirmar com a Fernanda).

## Aba Externos
- Lista de externos com nº, nome, pares, como cobra e forma de pagamento.
- **Importar ficha**: lê a "Ficha de Cadastro de Executores" em Word (.docx) ou foto e preenche nome, contato, pares, serviços, dados bancários e áreas. Se a pessoa não preencheu as áreas de experiência, nada é preenchido (não colocar "Áreas: Áreas de experiência"). Exemplos em `referencias/fichas-executores/`.
- Nomes digitados numa cotação que não estejam cadastrados devem ser cadastrados depois.

## Equipe interna e administrativa (aba Equipe)
- "Cadastro da equipe interna", com nº, nome, função e processos abertos.
- "Equipe administrativa" em card separado (Leonardo 003, Vieira 002): não fazem parte da execução.
- Botão "Sou eu" para vincular o login à pessoa.
- Exportar dados: no protótipo era um card da aba Equipe que baixava um JSON inteiro, só para a coordenação. No sistema virou a tela própria **Exportar dados** (T-103), para a **coordenação e o financeiro** (rodada 5, resposta 38): uma planilha CSV por conjunto (abre no Excel em português), sempre sem CPF/CNPJ, dados bancários, Pix de pessoas nem auditoria. O financeiro não recebe "Etapas e partes dos jobs".
