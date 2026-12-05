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

## Documentos de alterações
Os pedidos em lote estão em `referencias/pedidos-de-alteracao/Alteracoes_10.docx` (itens 1 a 10) e `Alteracoes_20.docx` (itens 11 a 28). Todos foram implementados no protótipo.

## Pendências e ideias não decididas
- Remover outros placeholders que ainda existam no sistema.
- Voltar a saudação no e-mail do orçamento: a Fernanda não pediu.
- Caixa manual "Aguardando informação do cliente" no orçamento: sugerida, sem resposta.
- Regra dos botões no estado "Em preparação": sugerida, sem resposta.
