# Inventário das perguntas ainda sem resposta da Fernanda (para a rodada 5)

Montado em 14/12/2026. Fontes: specs em `gestao/tarefas/`, `docs/12` §3, `docs/04` a `07`, `docs/14` §17, respostas das rodadas 1, 3, 4 e 4b, e o Word da 2ª rodada (nunca respondido; só foram reaproveitadas as perguntas que entraram na 3ª e na 4ª).

Classes:
- **A** mexe em dinheiro, cobrança, pagamento ou documento que sai para o cliente, e errar custa caro.
- **B** trava uma entrega pronta para construir, ou gera retrabalho grande.
- **C** o provisório é razoável e ajustar depois é barato.
- **D** só faz sentido depois de ela ver as telas.

Uma linha é uma pergunta. Perguntas do mesmo assunto e de resposta conjunta foram juntadas. "Código" na coluna Hoje quer dizer conferido no código; o resto vem das specs e docs.

## 1. Contradições entre respostas dela e o que está construído

| Assunto | O que ela disse | O que o sistema faz | Pergunta |
|---|---|---|---|
| Valor da nota | 4b, item 11: a nota mostra o "valor líquido a pagar (já com dedução de impostos)" | Cobra o bruto. Quem pagar o líquido fica com 18% "em aberto" para sempre (código: `saldoDoJob`) | A01 |
| Mínimo de R$ 180 | 4ª rodada: "nunca menos que R$ 180", o consultor pode tirar. 4b: vale no "orçamento inteiro (a soma das laudas)" | Compara com o total inteiro, com os outros serviços, cartório e envio. Some se o consultor muda o preço. Desconto pode levar abaixo de 180 (código) | A05, A06 |
| Chave Pix | 1ª rodada, item 20: a Pix é a escrita no modelo dela | Word usa a chave do consultor; e-mail e nota usam a da empresa (código) | A11 |
| Vencimento do tradutor | 4ª: marcou "dia da conclusão" e "dia da aprovação". 4b: "depende da regra de cada tradutor" | "Mediante aprovação" conta da conclusão (código) | A15 |
| O que o executor vê | 3ª rodada, item 6: só arquivos, prazo, observações e "aguardando a etapa anterior" | Ainda mostra o nome do cliente (código). Prazo do cliente e pedido de compra já saíram | C29 |
| Prioridades | 1ª rodada, item 21: "exportar dados" e "custo da equipe" desde o começo | Exportar não existe. Custo da equipe saiu depois da 3ª rodada ("internos não são remunerados por trabalho") | B03, C73 |

Decisões do desenvolvedor que ela nunca validou: barra lateral no lugar das abas (T-134), retirada das explicações sob os campos (T-137), retirada dos tipos "Agência" e "Empresa estrangeira" (T-138). A decisão "só reais" (T-140) contradizia a 1ª rodada, mas ficou fechada pela 4b, item 1.

## 2. Classe A

| ID | Tarefa | Pergunta | Hoje (provisório) |
|---|---|---|---|
| A01 | T-155 | Cliente empresa paga o bruto ou o líquido (retém os 18%)? Na nota única em parcelas, cada parcela sai por qual valor? E o adiantado, que já pagou, deve receber nota pedindo "líquido a pagar"? | Cobra o bruto; nota mostra líquido, bruto e imposto; parcelas pelo bruto (código) |
| A02 | T-168, T-155 | "Impostos detalhados" na nota: quais impostos e que percentual de cada? | Uma linha "Impostos (18%)" |
| A03 | T-162, T-77 | Job com nota ou pagamento e o cliente aprova outro valor: emite nota da diferença? Se for menor que o pago, vira "a devolver"? Vale também para job "pago sem nota" e para sinal pago depois de um arquivo tirado | O sistema não muda o valor; a coordenação pode "Manter o valor" e o resto é combinado por fora |
| A04 | T-162 | Tirar arquivo de orçamento que não cobra por arquivo: basta alguém corrigir as palavras, ou o sistema deve pedir as palavras novas na hora? | O valor só cai se alguém corrigir as palavras |
| A05 | T-166 | O mínimo de R$ 180 conta só a juramentada de francês, ou tudo o que está no orçamento (outros idiomas, apostila, envio)? Ex.: francês R$ 80 + simples R$ 100 cobra R$ 180 ou R$ 280? | Conta tudo: cobra R$ 180 (código) |
| A06 | T-123 | O mínimo vale também quando o consultor muda o preço, quando o cliente tem preço próprio, e depois do desconto? | Só com preço da tabela padrão; some ao mudar o preço; desconto aplica depois (código, `docs/04`) |
| A07 | T-167 | Italiano, alemão ou japonês: o valor digitado é só o da tradução, com legenda, formatação, urgência e cartório por fora? Legendagem marcada exige o valor da legenda? | Extras somados por fora; orçamento pode ficar pronto com legenda a R$ 0,00 |
| A08 | T-44, T-50, T-63 | Orçamento com opções que tem versão dupla ou "+ idioma": as duas partes são uma opção só? O job leva as duas? | Cada serviço vira uma opção separada, com valor separado; o job leva só a escolhida (código) |
| A09 | T-121 (2ª, 8A) | Valor por arquivo quando há Correios, urgência, desconto ou cartório: a soma não bate com o total. O que mostrar? | Arquivos e total, sem explicar a diferença |
| A10 | T-121, T-44 (2ª, 8B) | Mesmo arquivo em dois idiomas: qual o valor por arquivo (soma, um por idioma, ou só o valor do serviço)? | Mostra só o primeiro idioma; a tabela não fecha com o total (código) |
| A11 | T-121, T-50 (2ª, 8) | A chave Pix do consultor vale também no e-mail e na nota? | Word usa a do consultor; e-mail e nota usam a da empresa (código) |
| A12 | T-50 | Empresa que paga à vista recebe a chave Pix no e-mail e no Word? | Só pessoa física recebe; a empresa é convidada a mandar comprovante sem saber para onde pagar (código) |
| A13 | T-50 | E-mail com opções e valor estimado: deve avisar que é estimado? | E-mail com opções não avisa (código) |
| A14 | T-83 (15) | Cliente que conta o prazo da nota: o orçamento deve dizer "após a emissão da nota fiscal"? | Diz "dias após a entrega do serviço" |
| A15 | T-169 (2) | "Mediante aprovação": quem aprova, onde isso é marcado, e é dessa data que o pagamento do tradutor vence? (trava a Parte C) | Conta do dia em que ele concluiu (código) |
| A16 | T-77 (2) | Job cancelado com parte feita por tradutor de fora sem custo informado: como pagar? Precisa de um botão "Pagar mesmo assim"? | Custo já informado fica em "A pagar" marcado; sem custo informado, nada aparece |

## 3. Classe B

| ID | Tarefa | Pergunta | Hoje (provisório) |
|---|---|---|---|
| B01 | T-169 (1) | Quais são todas as regras de pagamento dos tradutores de fora (inclui antecipado e "caso a caso")? (trava a Parte B) | Mediante aprovação, 30 dias, N dias, dia 20 do mês seguinte, outro |
| B02 | T-171 | Cliente de faturamento mensal marcado "conta da nota": o vencimento passa a contar da entrega? (trava o último passo) | Conta da nota |
| B03 | T-103, T-30 (2ª, 15) | Exportar os dados: para quê, leva CPF e dados bancários, quem pode? (ela pediu "desde o começo") | Não existe |
| B04 | T-152, T-16 (10) | Quem pode ver o cadastro de pessoas (e-mail, telefone e observações da equipe e dos tradutores)? (tarefa de segurança parada) | Todos que entram, inclusive executores |
| B05 | T-148, T-72 (1) | Concluído por engano: o executor desfaz em alguns segundos, ou a coordenação desmarca qualquer pessoa? | Não dá para desfazer o de alguém da equipe |
| B06 | T-76 (1), T-81 | Correção em trabalho com mais de um documento: precisa do botão? De um documento ou do serviço inteiro? | O botão não aparece |
| B07 | T-75 (2ª, 7C) | TJ: folhas por número ou por trabalho? Um TJ por idioma? Cada juramentado tem seu livro? Número repetido bloqueia? (barato mudar só antes de haver TJ real) | Folhas por número, um por idioma, livro digitado, repetido só avisa |
| B08 | T-162, T-77 (4) | Arquivo que o tradutor já terminou e o cliente quer tirar: pode sair do job? (trava essa parte) | Começado sai; terminado não sai |

## 4. Classe C

| ID | Tarefa | Pergunta | Hoje (provisório) |
|---|---|---|---|
| C01 | T-168 (a) | O imposto de 18% vale mesmo em pessoa física? (a marcação dela na 4b ficou dúbia) | Vale |
| C02 | T-168 (c) | Se o imposto mudar, os jobs já faturados passam ao novo percentual? | Todos passam |
| C03 | T-168 (d) | Empresa "sem emissão de nota" desconta imposto? | Desconta |
| C04 | T-168 (e) | Quem desfaz uma "baixa sem nota"? Com a baixa valendo, os outros pagamentos podem ser estornados? | Coordenação e financeiro; não se estorna pagamento |
| C05 | T-155 (5), T-168 | Nota do mês com vários jobs: imposto sobre o total e números e solicitantes numa linha, está certo? | Sim (pode diferir 1 centavo da soma por job) |
| C06 | T-155 (3), T-35 (e) | Banco e Pix da nota são os da Prime para todos os clientes? | Sim |
| C07 | T-162 (2) | Arquivo a mais aprovado em outro mês conta no "Realizado" de qual mês? | No mês da aprovação original |
| C08 | T-162 (5), T-77 (5) | Depois de aprovado, o comercial pode mudar tudo do pedido ou só incluir e tirar arquivos? | Tudo |
| C09 | T-162 (6) | Não deixar liberar job com valor novo esperando o cliente, certo? | Não libera |
| C10 | T-162 (7) | Serviço a mais em pedido aprovado com opções: entra no job ou vira orçamento novo? | O sistema recusa |
| C11 | T-162 | Indicador "Valor orçado" com opções ou item tirado: o que foi orçado ou o que o cliente paga? | O que foi orçado |
| C12 | T-83 (9, 10, 11, 13, 14) | Parcelas no orçamento: reais ou porcentagem; opção menor que as parcelas impede aprovar; só 30/60 e 30/60/90; depois de aprovado muda só no financeiro; quem combina | Reais; impede; só essas; só no financeiro; coordenação e comercial |
| C13 | T-83 (12) | Word, PDF e e-mail devem listar as parcelas e os valores? | Não listam, só a condição |
| C14 | T-87 (3), T-49 | Cliente paga mais que o saldo: guarda crédito? | Não guarda, fica "Pago" |
| C15 | T-77 (1) | Devolução ao cliente: usar "Estornar" ou um botão "Devolvido" com data? | "Estornar" |
| C16 | T-77, T-100 (3) | Onde consultar job cancelado e o orçamento dele (Aprovados ou Arquivo)? | Fora do Arquivo, marcado "Cancelado" |
| C17 | T-60, T-77 (6) | Cancelar exige motivo? | Opcional |
| C18 | T-164 | O comercial, que cancela, deve ver os tradutores de fora que já trabalharam? | Não vê; a coordenação é avisada |
| C19 | T-164 | Um período de ausência por pessoa basta? Mudar de perfil mantém a ausência? | Sim; mantém |
| C20 | T-164, T-35 (c) | Férias de outros funcionários: avisar na alocação? | Só mostra |
| C21 | T-156 (4, 5) | Com o Leonardo ausente, "jobs dele" inclui clientes "atendidos por" ele? Se ele liberar marcado ausente, tudo bem? | Inclui; pode |
| C22 | T-120 (1) | Trabalho sem cobrança com tradutor de fora: a Prime paga a ele? | Paga, valor ajustável para zero |
| C23 | T-120 | Sem cobrança: pode criar com o job ainda em andamento? Orçamento comum de valor zero pode ser aprovado? Job de número antigo importado pode receber sem cobrança? | Qualquer job não cancelado; comum zerado recusado; número antigo não recebe |
| C24 | T-92 (01) | Informar o saldo atual do caixa na previsão? (pede campo novo) | Só o movimento |
| C25 | T-92 (03 a 06, 11, 14) | Previsão: de que data contar (job em produção, parcela manual, parte aberta, sem nota, datas já passadas)? | Prazo do job mais os dias do cliente; passado vai para hoje; sem data fica fora |
| C26 | T-92 (07, 08, 10, 12, 13, 15) | Previsão: o que entra (stand by, custo sem valor, despesas fixas e impostos, antecipado)? | Stand by e sem valor fora; antecipado dentro; sem despesas fixas |
| C27 | T-125 (1) | O financeiro pode ver o fornecedor externo e o serviço na tela de pagamento? | Vê só os externos |
| C28 | T-125 (2 a 4) | Comercial e financeiro: ver só mudanças de prazo de entrega e do cliente; ver parciais; tirar a ordem "prazo da etapa"? | Sim; sim; tira |
| C29 | T-124 (1 a 4) | Executor vê o nome do cliente, o prazo do job e "(você)" no aguardando; siglas das etapas saíram. Está certo? | Como descrito |
| C30 | T-161 (1, 3) | Um pedido de prazo muda um prazo só ou os dois? Muda só o dia, mesmo não útil? | Um só; só o dia |
| C31 | T-74 (2) | Pedido de prazo: responde qualquer pessoa do comercial ou só o consultor do job? | Qualquer uma |
| C32 | T-74 (3), T-73 | Prorrogar move também os prazos das etapas? Prazo de etapa digitado durante a parada anda de novo na saída? | Etapas não; o digitado anda de novo |
| C33 | T-73 (2, 4, 5, 6, 7, 8) | Stand by: só a coordenação para; como contar os dias; ninguém conclui parado; avisar quem está no serviço; data retroativa; liberar encerra | Sim; dia da parada não conta; não conclui; sem aviso; data do registro; encerra |
| C34 | T-84 (3, 4) | Quem reabre job liberado? Etapa reaberta exige clicar de novo em "Disponível"? | Coordenação e quem libera; exige |
| C35 | T-169 (3), T-18, `docs/12` 11 | "X dias" do tradutor, follow-up e "sem resposta há 30 dias" em dias corridos? | Corridos (vencimento cai no próximo dia útil) |
| C36 | T-169 (4, 5) | Regra do tradutor mudada vale para o que não foi pago? Sem regra vence em 30 dias? | Sim; sim |
| C37 | T-85 (1), T-70 (3) | Trocar o executor de serviço já começado ou concluído: permitir? O pagamento vai para o novo? | Permite; vai para o novo |
| C38 | T-85 (2) | Serviço cotado e dividido em partes: como fica o valor de cada uma? | Coordenação informa à mão |
| C39 | T-85 (3) | Assinatura sem custo só quando o mesmo juramentado traduziu o mesmo documento? | Sim |
| C40 | T-76 (2 a 5), T-81 | Correções: tradutor da equipe tem o botão; prazo em branco; sempre sem custo; job parado; descrever o erro; avisar a coordenação | Não; sim; sim; não pode; não descreve; não avisa |
| C41 | T-75 (4, 5), T-35 | TJ do espanhol pendente cedo; corrigir TJ depois de entregue; ao trocar quem assina, o TJ vai junto? | Sim; pode; vai |
| C42 | T-118 (2ª, 7A) | Certificada com editoração ou legenda também fica sem finalização? | Sem finalização |
| C43 | T-119 (2ª, 7B) | Avisar a coordenação quando alguém pausa? Pausada pela coordenação, o executor retoma sozinho? | Não avisa; retoma |
| C44 | T-45, T-27 | Quando o job sai de "A alocar" e quando volta? | Sai ao alocar tudo ou ao começar; volta |
| C45 | T-72 (2, 3), T-78 (6) | Desmarcar revisão desmarca a finalização junto? Palavras corrigidas depois passam adiante e às partes divididas? | Não; não |
| C46 | T-47, T-16, T-32 (20) | Lista de executores: quem só assina; sentido do par; intérprete na tradução; par raro; aviso de mesma pessoa; RF, APOST e CDT para comercial e financeiro; você em ASS | Como o programa de teste; administrativos e você ficam fora |
| C47 | T-167 (1), T-35 (d) | Pares avaliados caso a caso (inglês ou espanhol com francês): quem define valor e prazo? | O consultor |
| C48 | T-167 (2, 3, 5, 6) | Italiano e alemão: prazo sugerido; texto antes do valor; para inglês passa pelo português; quem faz alemão? | Sugerido; "aguardando fornecedor"; duas traduções; como o cadastro |
| C49 | T-43, T-44, T-34 | Diferenças de 1 centavo (soma por linha, urgência, meio centavo, valor final do fornecedor) são aceitáveis? | Sim, arredonda linha a linha |
| C50 | T-44 (2, 5, 7) | Desconto maior que o total zera; B.V. maior que o total; urgência incide na taxa por arquivo? | Zera; aceita negativo; incide |
| C51 | T-38, T-55 | Cabeçalho e rodapé do Word entram na contagem de palavras? | Não entram |
| C52 | T-59 (1, 2, 4) | Orçamento prévio: qualquer centavo pede reenvio; com opções compara a menor; páginas previstas não passam às outras opções? | Sim; sim; não passam |
| C53 | T-63 (2 a 4) | Aviso "aprovado" ao financeiro sai ao fechar a janela; desfazer aprovação com serviço começado; avisar o financeiro ao desfazer? | Ao fechar; pode; não avisa |
| C54 | T-52 (1, 2, 5) | Número descartado não volta; só descarta antes de enviar; reaberto conta do envio original? | Sim; sim; sim |
| C55 | T-52 (4) | Cliente ou tradutor digitado na hora fica pendente (empresa sem condição; tradutor 30 dias)? | Sim |
| C56 | T-52 (3), T-56 (F4) | Enviar, arquivar, reabrir, descartar e salvar padrão do cartório: coordenação e comercial? | Sim |
| C57 | T-150 | "Enviado" por engano pode voltar para "Pronto para envio"? Até quando? | Só arquivando |
| C58 | T-18 (4, 6, 11) | Pessoa física nasce "à vista, sem nota"; nomes repetidos; quem é o "Atendido por" inicial (hoje dá direito de liberar) | Sim; permite; primeiro do comercial |
| C59 | T-126, T-138, T-139 | Na importação: há clientes "Agência" ou "Empresa estrangeira"? Preços em US$ entram em reais digitados por quem? | Tipos fora da lista; entram em reais |
| C60 | T-121 (2ª, 8C) | "Valor por arquivo" marcado no cadastro do cliente? | Marcado em cada orçamento |
| C61 | T-121 (2ª, 8D) | O comercial pode ver a chave Pix pessoal de consultor, inclusive CPF, e-mail e celular? | Vê |
| C62 | T-121, T-67 (2ª, 8E e 8F) | Imagem da assinatura junto ou no lugar do nome; PDF precisa ser idêntico ao Word; letra do nome | Os dois; parecido; letra normal |
| C63 | T-66 (6, 7) | Contatos fixos no rodapé do seu modelo servem para outra coordenadora? Word deve avisar da urgência? | Fixos; Word não avisa |
| C64 | T-50 (5, 6) | O que mais conta como "à vista"? Cliente de fora recebe e-mail em português? | Antecipado ou "vista"; português |
| C65 | T-26 (F-5) | Precisa de "Aguardando informação do cliente"? | Não existe |
| C66 | T-26 (F-7), T-27 | O .bat de renomear e as formatações antigas fazem falta? | Não voltam |
| C67 | T-15, T-32 (9) | Quem vê o histórico de alterações? | Só a coordenação |
| C68 | T-19 (1, 2) | Desativar acesso e desativar pessoa separados? Cada um troca a própria senha? Coordenação redefine a do comercial? | Separados; só a coordenação; redefine |
| C69 | T-101 (1), T-97 (1) | O Leonardo vê "Executores Externos" e a carga de cada pessoa? | Não vê |
| C70 | T-100 (2) | Job entregue e ainda não pago vai para o Arquivo? | Vai |
| C71 | T-90 (2, 3), T-91 | Resumo: orçamento conta no mês em que chegou; sem cobrança conta como aprovado; "Em aberto" inclui em produção? | Sim; sim; sim |
| C72 | T-96 (1) | "Orçamentos feitos hoje": uma regra só ou as duas telas continuam diferentes? | Duas regras |
| C73 | T-35, T-127 | Confirmar que não quer custo da equipe (pediu na 1ª rodada, disse na 3ª que internos não recebem por trabalho) | Não existe |
| C74 | T-154 (3, 4) | Feriados novos mudam contagens antigas exibidas, está bem? Quer tela para cadastrar feriados? | Muda só a exibição; sem tela |
| C75 | T-82 (1, 4) | "Passar na frente": um documento ou o serviço inteiro? Pessoa desativada com serviço pendente precisa de destaque? | Serviço inteiro; sem destaque |

## 5. Classe D

| ID | Tarefa | Pergunta (conferir na tela) | Hoje (provisório) |
|---|---|---|---|
| D01 | T-28, T-48, T-79, T-96 | "Amanhã" e semana em dias corridos; Preparador sem números; parado e aguardando entram na conta | Como o programa de teste |
| D02 | T-78, T-79, T-153 | "Meus serviços": iniciar antes de concluir; prioridade ao dividir; "Revisão + finalização"; parado sem "atrasado"; imagens do serviço inteiro | Como descrito |
| D03 | T-70, T-71 | Janela do job: revisor sempre finaliza; aviso de prazo em fim de semana; setas de ordem; divisão automática; parciais sem arquivo; documento sem ninguém | Como o programa de teste |
| D04 | T-46 (3 a 5) | Parciais sobrepostas; botões "duas metades" e "parte vazia"; cópia entre preparação e tradução | Avisa; sem botões; copia |
| D05 | T-83 (1 a 7), T-86, T-87, T-88 | Parcelas e vencimento no financeiro (divisão igual, ordem de quitação, quem muda, nota única, "A faturar" até todas) | P-01 a P-12 |
| D06 | T-92 (02, 09) | Previsão: quantas semanas e meses, posição na tela, abrir o job com problema | 13 semanas, 6 meses |
| D07 | T-96, T-97, T-30 (17) | Visão Geral: números do mês; qual prazo em cada número; cancelado em "aprovados hoje"; ordem dos prazos | Só o dia |
| D08 | T-99, T-40 | Calendário: qual prazo, vencido em vermelho, parado incluído, troca mês/semana | Prazo do job; sem vermelho |
| D09 | T-61, T-80 | Avisos: lido por pessoa; todos do perfil recebem; "marcar todos" leva o pedido; avisa de novo "disponível" | Sim |
| D10 | T-36, T-54 a T-57, T-59 | Formulário do orçamento: editar arquivado, duas pessoas juntas, rascunho, trocar ou somar arquivos, separar arquivos, prazo das opções e ao reabrir, forma de pagamento vira padrão do cliente | Como o programa de teste |
| D11 | T-136 (1 a 5) | Gerar Word, PDF ou e-mail salva sozinho e cria número | Salva |
| D12 | T-134, T-135, T-137, D-08 | Barra lateral, sem explicações, lista de consultores, ordem dos blocos do Financeiro | Como está |
| D13 | T-16, T-18, T-101, T-34 | Onde fica a equipe, nomes das abas, telefone do solicitante, CPF inválido só avisa, preço por palavra com 3 casas | Como o programa de teste |
| D14 | T-102 (1 a 4) | "Ver como": quem aparece, diferença do que se vê, registrar uso | Ativos com acesso; sem registro |
| D15 | T-106 | PDFs que mostram "?" ou página a mais | A pessoa corrige o número |
| D16 | T-69, T-100 (1, 4), T-162 (3) | Job aprovado: confirmar "documento final", abrir a ficha, aviso de conferência pendente, descartado no Arquivo, arquivo a mais como serviço à parte | Como está |

## 6. Já resolvido (não perguntar de novo)

- Ainda aparecem como abertas em listas ou docs, mas têm resposta ou já foram construídas:
  - T-161 (2), Prorrogar sem autorização: 4b, item 8.
  - T-154 (1, 2 e 5), quarta de cinzas, 20/11 e vencimentos: 4b, item 12, e 1ª rodada, item 8.
  - Rodada 5 do T-35, "sinal depois de arquivo tirado fica travado": já existe "Manter o valor" (o que fazer com a diferença continua em A03).
  - Rodada 5 do T-35, "arquivo a mais em valor fechado, avisar o consultor?": o aviso já existe (código).
  - T-156 (1 a 3): 4b, item 6.
  - D-22, prazo do cliente e pedido de compra para o executor: 3ª rodada, item 6, e T-124.
  - Q-02 (mínimo), T-122 A e B (moedas), pergunta 11 do financeiro: 4ª rodada e T-140.
- Textos desatualizados para corrigir nos docs: `docs/03` (linhas sobre T-124 e "detalhes em aberto, 2ª rodada"), `docs/05` ("Em aberto (2ª rodada)" do arquivo a mais), `docs/14` §17.1 (italiano e alemão).

## 7. Sugestão para montar o Word

Levar A e B. De C, só se couber: C01, C07, C08, C22, C73. D vai como roteiro de conferência na demonstração.
