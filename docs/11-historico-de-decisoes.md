# 11. Histórico de decisões do protótipo

Registro do que a Fernanda pediu, mudou ou retirou durante o protótipo. Serve para **não repetir** soluções que ela já rejeitou.

## Retirado ou rejeitado
- **Detecção automática de idioma nos arquivos**: foi construída, gerou falsos positivos (catalão, polonês, espanhol e alemão onde não havia) e deixou de detectar italiano. A Fernanda pediu para tirar: "pode mais confundir do que ajudar". **Não reintroduzir.**
- Campo "orçamento de referência" no orçamento prévio: retirado.
- Etiqueta "aguardando informações" e lista suspensa para mudar o status do orçamento: retiradas. O status é estático e muda só quando as informações são preenchidas.
- Botões "Enviado" e "Aprovado" enquanto o orçamento aguarda informação do fornecedor: não aparecem.
- "Pronto para envio" em orçamento incompleto: não pode aparecer.
- Lista de sugestões ao clicar no campo (cliente etc.): só ao digitar. Exceções: Solicitante e Fornecedor da cotação.
- Exemplos e placeholders nos campos: retirados.
- Explicações fixas sob ou ao lado de campos, botões de escolha e caixas de marcar: tirar, por ordem do desenvolvedor em 09/12/2026 (T-137). Ficam só erro, bloqueio e resultado de cálculo.
- Etiquetas "atrasado", "a alocar", "stand by" e "liberado" embaixo dos processos: retiradas (a informação está nas colunas).
- Status com muitas etiquetas: simplificado para **uma** etiqueta.
- "enviado em" embaixo de "Aguardando aprovação": retirado.
- Cargos na tela da equipe: não mostrar.
- Leonardo e Vieira na lista de execução: movidos para o card "Equipe administrativa".

## Mudanças de comportamento
- O prazo e os valores só aparecem quando há arquivos. Ao excluir os arquivos, somem de novo.
- O prazo do fornecedor é dado em dias úteis.
- Fornecedor da cotação: lista só quem é do par; sem ninguém, avisa e permite digitar.
- "+ idioma" embaixo de **De**: outro idioma de origem no mesmo item (mesmo arquivo). O destino é o mesmo e aparece só para leitura ao lado.
- Recuperar orçamento: o nome do cliente já vem preenchido.
- Orçamento prévio, com caixa discreta.
- "Criado em" no lugar de "Recebido em".
- Qtd. de imagens para "Imagens em texto corrido".
- **Cancelar aprovação** na janela "Job criado".
- ALC some assim que alguma etapa começa ou termina.
- Importar ficha de executor externo (Word ou foto).
- Numeração de orçamentos e jobs na aba Orçamentos.
- Novo texto do e-mail de orçamento (ver `docs/04`).
- Nome do Word/PDF: "número - cliente".
- × para remover arquivo; × para remover a taxa mínima por arquivo (com "Recolocar").
- Desconto em % ou R$.
- Status do consultor reduzido a Em andamento, Disponível para liberar, Stand by e Liberado.
- Botão "Disponível para liberar" movido para o fim da janela do job e também colocado na lista de Jobs, como etiqueta verde pequena.
- Depois de "Marcar como liberado", a tela vai para a aba **Liberados**, que é nova em Orçamentos. Em Jobs › Liberados, a coluna do executor vira "Liberado" com a data.
- Cores da coluna do executor: concluído (verde), alocar (vermelho), na fila (amarelo), todos em negrito.
- **Stand by congela o prazo**: sem atraso enquanto parado; ao sair, os prazos andam os dias úteis parados.
- "Salvar alocação" virou "Salvar".
- Só a Fernanda edita jobs. Arquivado no lugar de recusado.

## Decisões da 1ª rodada do sistema oficial (07/12/2026)
Perguntas e respostas completas em `gestao/tarefas/T-35.md`. As regras detalhadas estão no documento de cada módulo.

1. Troca de sistema: o que está em aberto termina onde está; trazem-se só os clientes, das planilhas; executores cadastrados do zero.
2. Externos não entram no sistema.
3. Financeiro sem Calendário nem fila da equipe; comercial e financeiro veem só a situação do job; executor vê só a parte dele.
4. Taxa por arquivo somada, com opção de isentar.
5. Preço depende do idioma, para todos.
6. Cotação por job, do dia em que o dinheiro entrou.
7. 30/60: duas parcelas de valores variáveis.
8. Vencimento conforme o cliente (entrega ou nota), no próximo dia útil; vale para tradutores.
9. Arquivo a mais ou a menos: corrige no job; valor muda só com nova aprovação; coordenação e comercial.
10. Adiantado: nota quando o dinheiro entra.
11. Estornar: coordenação e financeiro.
12. Trabalho sem cobrança vira job e vai ao Arquivo.
13. Comercial libera só depois do clique da coordenação; a coordenação só libera os dos clientes dela.
14. Interpretação e apostilamento liberáveis quando marcados como realizados; o pagamento ao externo entra em contas a pagar.
15. Versão dupla: as duas traduções completas. Certificada: TRD, REV, CERT (sem FIN).
16. "TRD/REV" (revisão em paralelo) fica.
17. TJ em inglês, espanhol e francês, com folha inicial e final; troca de livro à mão.
18. Parcial sempre trecho seguido; divisão começada não se refaz.
19. Executor também pode pausar.
20. Word: data da geração; Pix a do modelo dela; e-mail e WhatsApp fixos; versão dupla em uma linha; sem guardar cópia; forma de entrega na juramentada e valor por arquivo quando o cliente pede.
21. Desde o começo: exportar dados, custo da equipe, "Ver como", previsão de entradas e saídas. Depois: PDF. Não precisa: ler print, ficha por foto, histórico das planilhas, trazer job antigo, "Verificado", avisos externos.

## Decisão de 09/12/2026: sem US$ nas escolhas (T-139)
O desenvolvedor decidiu tirar o dólar (US$) do sistema todo: cliente, orçamento e fornecedor novos não oferecem mais US$ (fornecedor segue com real, euro e dólar canadense). Registro que já está em US$ continua aparecendo, calculando, sendo cobrado e gerando Word, PDF e e-mail em US$; nada é apagado nem convertido, e a moeda retirada só aparece na lista do registro que já a tem. Orçamento novo de cliente antigo em US$ nasce em R$, sem aplicar a tabela e o mínimo em US$ (os avisos de hoje aparecem). O banco continua aceitando US$ (leitura e importação das planilhas). Provisório até a Fernanda responder: invoice de empresa estrangeira em R$; tradutor de fora que cobra em dólar fica só com o que já está gravado. **Ampliada pela T-140 (abaixo).**

## Decisão de 09/12/2026: nenhuma moeda estrangeira (T-140)
O desenvolvedor decidiu que o sistema trabalha **só em reais**: nem US$, nem euro, nem dólar canadense, e sem câmbio nem cotação do dia. Escolha de moeda, cotação e valor em reais à parte do recebimento e do pagamento a fornecedor saíram; o campo `moeda` continua em cada valor, travado em R$, e o banco recusa outra moeda. Nada é convertido pelo sistema: não há dado real em moeda estrangeira em produção. Provisório até a Fernanda confirmar (perguntas 1 a 3 da T-140): (1) invoice de empresa estrangeira em R$; (2) tradutor de fora, com custo digitado em R$ pela coordenação; (3) orçamento ou cliente antigo em moeda estrangeira, se existir, é refeito em R$ com valor digitado. Substitui a decisão da 1ª rodada sobre moedas e cotação do dia (T-35, resposta 6) e a decisão de 09/12 (T-139) acima. **4ª rodada, 11/12/2026:** a Fernanda confirmou os itens (1) e (2): invoice só com o valor em reais (o dólar ela coloca na invoice, fora do sistema) e custo do tradutor de fora em reais. O item (3) segue provisório.

## Decisão de 09/12/2026: preço padrão por idioma (T-123, T-35 3ª rodada)
Cada cliente continua com os seus preços por serviço e direção. O que o cliente não tem vem de uma tabela padrão da Prime, por serviço, direção, par de idiomas e tipo de cliente (pessoa jurídica ou física), em reais, editável pela coordenação em Configurações. Sem faixas por idioma e sem moeda estrangeira na tabela. Italiano e alemão: o consultor define o valor; idioma raro: o tradutor externo avalia (cotação). Revisão: em geral metade da lauda da simples. **4ª rodada, 11/12/2026:** a revisão é a metade da tradução simples do idioma (confirmado; pessoa física R$ 12,50, francês R$ 13,50 e R$ 15,00). O mínimo de R$ 180,00 na juramentada de francês vale como "nunca menos que" (4 laudas de pessoa jurídica = R$ 180,00; 5 laudas = R$ 200,00), para tradução e versão, pessoa jurídica e física, pelo orçamento inteiro, e o consultor pode dispensá-lo. Isso substitui o "até 3 laudas" da 3ª rodada. **Confirmado nos esclarecimentos (11/12/2026):** vale pelo orçamento inteiro, somando as laudas, e não por documento (T-166). **Provisório:** o desconto vem depois do mínimo.

## Decisão de 10/12/2026: lista de Jobs do comercial e do financeiro sem etapas (T-125, parte C)
Comercial e financeiro passam a ver o job só pela situação (Em andamento, Disponível para liberar, Stand by, Liberado), lida sem etapas nem executores. Uma consequência na aba Jobs: **job sem nenhuma etapa com 2 ou mais itens** (por exemplo, interpretação junto de apostilamento) mostrava só 1 linha para eles; agora mostra **uma linha por item**, como manda `docs/05` ("job com vários itens: uma linha por item"), e a busca por esse serviço passa a achar o job. A coordenação segue como hoje. Contas a pagar e a janela "Financeiro do job" mostram as mesmas linhas, vencimentos e totais de antes (as partes dos fornecedores externos vêm de funções do banco, em lotes de 100 jobs).

## Decisões da 4ª rodada e esclarecimentos (11/12/2026)
Respostas completas em `gestao/tarefas/T-35.md`. A regra detalhada está no documento de cada módulo.

| Assunto | Decisão | O que mudou em relação a antes | Onde |
|---|---|---|---|
| Dias de folga | Entram Carnaval, Corpus Christi, 25/01 e 09/07; Quarta-feira de Cinzas e 20/11 são dias úteis | Antes: só feriados nacionais, com 20/11 (T-154, T-165) | `docs/02` |
| Imposto | Fixo em 18%, alterado por coordenação ou financeiro; sem imposto em invoice de fora e em baixa sem nota | Antes: cada job podia ter o seu (T-168) | `docs/07` |
| Cliente que não precisa de nota | O financeiro dá a baixa; marca "Pago sem nota" | Não existia (T-168) | `docs/07` |
| Cancelado depois de pago | Valor fica "a devolver" | Antes: o job sumia das listas (T-77) | `docs/07` |
| Parcelas e vencimento | Nota única ou por parcela, na hora; só a atrasada vence; "fora o mês" conta da entrega | Base "nota" contava da emissão | `docs/07` |
| Previsão e realizado | Previsão por mês, com entradas e saídas; realizado = aprovado no mês | Abria por semana (T-159) | `docs/07` |
| Pagamento a tradutor | Vencimento conforme o cadastro de cada um; só a data basta | (T-169) | `docs/06` |
| Liberação | A coordenação libera só clientes marcados como dela e, na ausência por período, os do comercial | Ser consultora do orçamento não basta (T-164) | `docs/03` |
| Cancelamento | Só o comercial | Antes: coordenação e comercial (T-164) | `docs/05` |
| Prazos | Coordenação pede o prazo interno ao comercial; "Prorrogar N dias úteis" vale na hora, com aviso; com o job parado ninguém mexe | (T-160, T-161) | `docs/03` |
| Mínimo de R$ 180 | Juramentada de francês, tradução e versão, pessoa jurídica e física, orçamento inteiro | Antes: "até 3 laudas" (T-166) | `docs/04` |
| Mínimo de R$ 180 (rodada 5) | Só sobre a juramentada de francês (o resto soma por fora), vale com preço mudado e com preço próprio do cliente, desconto depois do mínimo (T-174) | Antes: sobre o orçamento inteiro e só com o preço da tabela | `docs/04` |
| Legendagem em idioma de cotação | Marcada sem valor impede "Pronto para envio" e o botão "Enviado" (T-174) | Antes: só pedia com valor da equipe | `docs/04` |
| Revisão | Metade da tradução simples | Confirmado | `docs/04` |
| Italiano e alemão pela equipe | Valor final digitado, pronto na hora | Antes: esperava o fornecedor (T-167) | `docs/04` |
| Pares sem português | Inglês↔espanhol direto; com francês, caso a caso | Antes: diretos, com preço por lauda (T-167) | `docs/04` |
| Prazo com tradutor de fora | O consultor decide, sem sugestão | Protótipo: fornecedor + 3 dias | `docs/04` |
| Texto da nota | CNPJ do cliente no cabeçalho da NF; discriminação, pagamento, líquido, bruto e impostos | (T-155) | `docs/07` |

Perguntas que seguem abertas (vale o provisório marcado em cada documento): imposto em pessoa física; quais impostos detalhar; o que fazer com ausências além de mostrá-las; quem avalia os pares caso a caso; dados de banco na nota; regras de pagamento de tradutor.

## Decisões da 5ª rodada: documentos do orçamento (16/12/2026, T-175)
| Assunto | Decisão | O que mudou em relação a antes | Onde |
|---|---|---|---|
| Extras com valor por arquivo | Cada extra (CDT, apostilamento, reconhecimento de firma, taxa de serviço, envio) e a urgência em linha própria; a conta fecha | Os extras ficavam só dentro do total (resposta 16) | `docs/04` |
| Dois idiomas | Nunca valor por arquivo; só os nomes e o valor do serviço (a soma dos idiomas) | Word e e-mail divergiam (resposta 17) | `docs/04` |
| Pix | Sempre o da Prime, em Word, PDF, e-mail e nota; some o Pix por consultor | Cada consultor podia ter o seu no Word (resposta 19; revoga a R4 da T-121) | `docs/04`, `docs/14` |
| Valor estimado com opções | O e-mail traz a frase de estimados e "(estimado)" na opção; Word e PDF trazem o aviso na opção | Só o e-mail sem opções avisava (resposta 21) | `docs/04` |

## Decisões do desenvolvedor sobre senhas e admin (17/12/2026, T-182)
| Assunto | Decisão | O que mudou em relação a antes | Onde |
|---|---|---|---|
| Quem troca senha | Ninguém troca a senha de ninguém; cada pessoa escolhe a sua (com a senha atual ou por link no próprio e-mail) | A coordenação redefinia a senha dos outros em Acessos (continua só até o envio por e-mail funcionar na produção) | `docs/03`, `PROJECT.md` |
| Admin | Marca em pessoas da coordenação (a Fernanda e mais 2 ou 3); vê tudo; só pede o link de nova senha em nome de outra pessoa; um admin recupera o outro | Não existia | `docs/03`, `docs/14` §4.1 |
| E-mail de recuperação | Campo próprio por login, mudado só pelo admin (com aviso à pessoa) ou pela própria pessoa (com a senha atual); o login continua por usuário | Não havia e-mail de recuperação | `docs/03`, `docs/14` §4.1 |

## Ajuste pedido em 29/12/2026 (T-192)
| Assunto | Decisão | O que mudou em relação a antes | Onde |
|---|---|---|---|
| Folhas do TJ | "Folha inicial" e "Folha final" saem da tela do job; o que já foi digitado fica guardado | Em 07/12/2026 eram digitadas (opcionais) e sugeridas pelo livro | `docs/05`, `docs/14` |

## Respostas de 30/12/2026 à rodada 6 (T-194)
| Assunto | Decisão | O que mudou em relação a antes | Onde |
|---|---|---|---|
| Trabalho sem cobrança | Tirar o botão "Criar trabalho sem cobrança" | Coordenação e comercial criavam a partir de um job (T-120); os já criados continuam | `docs/04`, `docs/05` |
| Aviso "Falta conferir os arquivos e a pasta" | Sai de todos os lugares; o financeiro é avisado já na aprovação | O aviso ao financeiro saía só ao fechar a janela "Job criado" | `docs/04`, `docs/14` |
| Número de TJ | Continua aparecendo por arquivo; folhas não | A lista tinha saído junto com as folhas (T-192) | `docs/05` |
| Jobs já aprovados sem o aviso (rodada 7) | O aviso é mandado uma única vez ao financeiro, inclusive dos já entregues (cancelados e com aprovação desfeita não); nada lançado muda | Só receberiam ao responder a janela "Job criado", que não volta | `docs/14` |
| Aprovação cancelada depois do aviso (rodada 7) | O aviso continua no sino e passa a dizer "teve a aprovação cancelada", sem valor | Continuava dizendo que foi aprovado | `docs/04`, `docs/14` |

## Respostas de 30/12/2026: opção inteira (T-196)
| Assunto | Decisão | O que mudou em relação a antes | Onde |
|---|---|---|---|
| Etapas e idiomas do mesmo arquivo nas opções | Formam uma opção só, com um valor e um prazo para o cliente; ao aprovar, vai tudo para o job | Cada etapa ou idioma era uma opção separada, e o cliente podia aprovar metade do trabalho | `docs/04`, `docs/14` |
| Tirar arquivo que serve a mais de uma etapa ou idioma | Baixa as palavras e o valor de todos os que usam o arquivo; com contagens diferentes, informa-se a de cada um | Só baixava o serviço dono do arquivo; a etapa 2 e o "+ idioma" ficavam com as palavras e o valor de antes | `docs/05`, `docs/14` |
| Tirar arquivo de etapa de preço fechado | O sistema pede o valor novo do fornecedor (ou da equipe); se ainda não houver, o arquivo sai, o valor antigo fica provisório e a pendência aparece até alguém confirmar ou atualizar; só avisa, não impede | O valor ficava como estava, sem pergunta nem aviso de pendência | `docs/05`, `docs/14` |

## Respostas de 30/12/2026: avisos ao financeiro (T-195)
| Assunto | Decisão | O que mudou em relação a antes | Onde |
|---|---|---|---|
| Valor do tradutor de fora ou outro fornecedor | O financeiro é avisado quando alguém digita ou muda o valor; o já digitado no orçamento é avisado na aprovação | O financeiro só via o valor se abrisse a tela | `docs/07`, `docs/14` |
| Parcelas e forma de pagamento do cliente | O financeiro é avisado quando mudam num job já aprovado | Não havia aviso | `docs/07`, `docs/14` |

## Respostas de 30/12/2026: TJ repetido (T-198)
| Assunto | Decisão | O que mudou em relação a antes | Onde |
|---|---|---|---|
| Número de TJ repetido | O sistema recusa o mesmo número no mesmo idioma e no mesmo livro, sem olhar quem assina; TJ sem livro não é comparado; repetidos já gravados não mudam | O sistema só avisava e deixava salvar (T-75) | `docs/05`, `docs/14` |
| Número de TJ de trabalho cancelado | Pode ser usado de novo; continua guardado no trabalho cancelado | Contava como usado | `docs/05`, `docs/14` |
| Pagamento ao tradutor "adiantado" | O financeiro informa o valor e registra o pagamento antes de o serviço terminar | Só se pagava parte concluída (ou de job cancelado) | `docs/06`, `docs/07`, `docs/14` |
| Uma parte antes e o resto depois | O financeiro registra só o que pagou; o sistema mostra o adiantado e o que falta, e o resto fica a pagar depois da entrega. Valor que diminui depois só gera aviso | O pagamento quitava sempre o serviço inteiro | `docs/06`, `docs/07`, `docs/14` |

## Respostas de 30/12/2026: cobrança do cliente (T-197)
| Assunto | Decisão | O que mudou em relação a antes | Onde |
|---|---|---|---|
| Chave Pix para empresa que paga à vista (resposta 8) | O e-mail do orçamento mostra a chave Pix da Prime também para empresa à vista, seja qual for a forma de pagamento; empresa a prazo não; Word e PDF não mudam | Só pessoa física recebia a chave; a empresa à vista recebia o pedido de comprovante sem a chave | `docs/04`, `docs/07` |

## Documentos de alterações
Os pedidos em lote estão em `referencias/pedidos-de-alteracao/Alteracoes_10.docx` (itens 1 a 10) e `Alteracoes_20.docx` (itens 11 a 28). Todos foram implementados no protótipo.

## Pendências e ideias não decididas
- Remover outros placeholders que ainda existam no sistema.
- Voltar a saudação no e-mail do orçamento: a Fernanda não pediu.
- Caixa manual "Aguardando informação do cliente" no orçamento: sugerida, sem resposta.
- Regra dos botões no estado "Em preparação": sugerida, sem resposta.
