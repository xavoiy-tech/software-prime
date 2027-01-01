# 05. Jobs, processos e alocação

## Do orçamento ao job
Quando o orçamento é aprovado, ele vira job: recebe número de job e uma lista de **processos** (etapas), gerada automaticamente por item a partir do serviço, da formatação e da entrega. O job começa em **ALC** (a alocar).

**Trabalho sem cobrança (T-120).** É um job novo, ligado a um job original ativo (`job_original_id`; se o ponto de partida já é um trabalho sem cobrança, liga-se à raiz, nunca em cadeia), com o **mesmo número** dele, valor R$ 0,00 e etapas normais (`gerada`). Não usa a correção da T-76 (que abre etapas dentro do mesmo job). Entregue, vai ao Arquivo e nunca entra em "A faturar". Desfazer a aprovação do trabalho sem cobrança não devolve o número (é do original); desfazer a do job original é recusado enquanto houver trabalho sem cobrança ativo ligado a ele. Desde 30/12/2026 (T-194) a tela não cria trabalho sem cobrança novo; para refazer um job entregue resta "Reabrir job".

## Etapas padrão por tipo de serviço
Regra do protótipo (`modeloIt` no código):
- **Revisão**: REV, FIN.
- **Transcrição** (mesmo idioma): TRN, REV, FIN.
- **Interpretação** e **Apostilamento**: sem etapas de produção.
- Demais serviços, montados nesta ordem:
  1. TRN, se houver áudio/vídeo;
  2. preparação, se o idioma de origem **não** for raro e o item não for só áudio/vídeo:
     - juramentada → PR JUR;
     - Diagramação / Imagens diagramadas → DGR;
     - Texto corrido / Imagens em texto corrido / Editoração → PR SIM;
  3. LEG, se a legendagem vier **antes** da tradução;
  4. TRD, REV;
  5. EDT e CONF EDT, se a formatação for Editoração (não juramentada);
  6. LEG, se a legendagem vier **depois**;
  7. FIN, exceto na certificada, que fica sem finalização (TRD, REV, CERT): diferença **proposital** em relação ao protótipo, que põe FIN antes da CERT (resposta da Fernanda de 07/12/2026, T-118);
  8. CERT, se for certificada;
  9. ASS, se for juramentada; depois RF, APOST e/ou CDT conforme a entrega.
- **Idioma raro na juramentada**: qualquer origem fora de português, inglês, espanhol, francês e italiano. O tradutor externo faz preparação e tradução; a equipe só revisa. Etapas: TRD, REV, FIN, ASS.
- **Idioma raro na simples**: chinês, japonês, coreano, árabe, russo e outros sem alfabeto latino. Não há preparação. Se a origem é o português, a preparação é feita normalmente antes de enviar ao tradutor.
- **Versão dupla**: duas cadeias (etapa 1: estrangeiro → PT; etapa 2: PT → estrangeiro), cada uma com TRD, REV…
- **CONF EDT com erro**: volta para EDT e depois CONF EDT, até sair correta. O sistema precisa prever esse ciclo.

O detalhamento original da Fernanda está em `referencias/fluxos_de_processos_por_servico_respostas_da_Fernanda.txt`.

## Processo (etapa)
Campos principais: `cod`, `it` (índice do item a que pertence), `exec` (executor), `prazo` e `hora`, `feito`, `feitoEm`, `feitoTs`, `iniciado`, `pausado`, `pal` (palavras), `custoMan` (custo manual do fornecedor), `pago` e `pagoEm`, `par` (revisão em paralelo com a tradução), `revFin` (o revisor também finaliza) e `lg` (idioma de destino, quando o item tem vários).
- **Partes**: uma etapa pode ser dividida por arquivo/documento (`partes[]`, cada parte com `arqs`, `exec`, `prazo`, `feito`, `pal`, `iniciado`, `pausado`). Opções: "um por arquivo" ou "em duas metades". Também é possível desfazer a divisão.
- **Parciais (PC1, PC2…)**: entregas parciais por intervalo de páginas.
- Confirmado em 07/12/2026: a parcial é sempre um trecho seguido, e uma divisão já começada não se refaz.
- **Palavras obrigatórias**: ao concluir PR JUR, PR SIM, DGR ou TRN, o executor informa as palavras de cada arquivo. Isso alimenta a contagem do job e as etapas seguintes. Etapas já concluídas antes da regra não são cobradas.

## Avanço das etapas ("pipeline")
- A **etapa atual** é a primeira etapa não concluída de cada cadeia de itens.
- A próxima etapa fica disponível quando a anterior tem ao menos uma parte concluída: o trabalho flui por documento (o Doc. 01 pode estar na REV enquanto o Doc. 02 ainda está na TRD).
- REV marcada "em paralelo" anda junto com a TRD (status TRD/REV).
- Itens "mesmo arquivo" e as duas etapas de uma versão dupla formam uma única cadeia.
- Quando uma etapa fica disponível, o executor da próxima recebe um **aviso** ("disp").
- A coordenação pode **pausar** a parte de alguém e mandar **aviso de prioridade** ("passe na frente do que estiver fazendo").
- O executor também **pausa a própria parte** (07/12/2026); com o job em stand by, não.

## Correções
- **Pedir correção ao tradutor** (só a coordenação): na revisão aberta, quando o tradutor é de fora. Com a revisão **dividida por documento** o pedido vale para o **serviço inteiro** (resposta 27 da Fernanda, T-176): uma tradução de correção e uma nova revisão para todos os documentos, com o tradutor que fez mais documentos e o revisor que tem mais partes na revisão (a coordenação ajusta depois na janela); as partes abertas da revisão ficam concluídas "com erros" e as que já estavam concluídas seguem como estão. A revisão fica concluída "com erros" e entram, logo depois, uma tradução "correção" (mesmo tradutor) e uma revisão "2ª" (mesmo revisor), sem prazo, sem palavras e sem custo. A caixa "o revisor também finaliza" passa para a nova revisão. Com o job em stand by não se pede; enquanto a correção existir, a mesma revisão não pede outra.
- **Desfazer correção** (só a coordenação): as duas etapas saem (nada se apaga) e a revisão volta a ficar pendente, com a caixa do revisor de volta. Com a revisão dividida, voltam a ficar pendentes só as partes que o pedido concluiu, não as que já estavam concluídas antes. "Devolver para EDT" (editoração) continua só sem divisão. Não se desfaz com etapa da correção já concluída; havendo uma correção mais nova, primeiro se desfaz a mais nova.
- A editoração com erro segue a mesma ideia (nova EDT e CONF EDT "2ª").
- **Devolver para EDT**: quem confere a editoração (o executor dono, com o serviço iniciado e não pausado) ou a coordenação, na conferência aberta e sem divisão e fora de stand by. A conferência fica concluída "com erros", sem aviso de "concluído" à coordenação e sem campo para descrever os erros. Só a coordenação desfaz.
- O banco já faz tudo isso; os botões ainda não estão na tela (T-76 e T-81, partes C).

## Desfazer a conclusão (T-181, 5ª rodada, resposta 26)
- **Quem desfaz.** (a) Quem marcou "Concluir" por engano, só nos segundos logo depois, pelo botão "Desfazer" do aviso; (b) a coordenação, a qualquer momento, na janela do job. O executor só desfaz a conclusão que ele mesmo fez (a feita pela coordenação em nome dele, só a coordenação desfaz).
- **O tempo do executor** fica em Configurações (padrão 60 segundos, de 10 segundos a 10 minutos; só a coordenação muda) e conta da hora gravada da conclusão, não do relógio da tela. A tela tira o botão 3 segundos antes do fim; o banco recusa depois do tempo ("O tempo para desfazer acabou. Peça à coordenação.").
- **Nunca se desfaz quando já houve efeito** (vale para os dois; a coordenação não força): pagamento ao tradutor feito (estornar o pagamento antes; o pagamento nunca é zerado, ao contrário do protótipo, `docs/12` §5 item 3); etapa seguinte já iniciada ou concluída (com a etapa dividida por documento, só a seguinte do mesmo documento conta); job liberado ao cliente, cancelado ou com nota emitida; etapa concluída "com erros" (para isso existe "Desfazer correção"). Tradutor de idioma raro "mediante aprovação" com "Cliente aprovou" já marcado: o executor não desfaz; a coordenação desfaz e a marcação é zerada (a linha fica na auditoria).
- **O que a parte volta a ser.** Sem data de conclusão, sem quem concluiu, sem total de palavras e sem pausa. Se já tinha sido iniciada, volta "em andamento" na lista de quem fazia (que pode concluir de novo); se a coordenação a concluiu direto, volta "não iniciada". O job deixa de estar "pronto para liberar". Nada se apaga: ficam o evento "reabrir" no histórico da parte e a auditoria.
- **Revisão que finaliza junto.** Se a revisão "o revisor também finaliza" foi concluída e a finalização veio junto (mesmo instante, mesma pessoa), desfazer a revisão reabre as duas. Finalização mexida depois: não desfaz.
- **Palavras já passadas adiante não voltam.** Se concluir de novo com outro número, as etapas seguintes ficam com o antigo; a coordenação corrige na janela do job (T-72). Pagamento do tradutor: enquanto não pago, o vencimento conta da nova conclusão; a parte reaberta sai de "A pagar".
- **Aviso "conclusão desfeita"** (sem dinheiro): coordenação (menos quem desfez), o executor da parte quando foi a coordenação, e o comercial se o job estava pronto para liberar. Avisos antigos não são apagados. Vale com o job em stand by.
- Provisório até a Fernanda confirmar (rodada 6): 60 segundos e os limites; desfazer da coordenação com "Cliente aprovou" marcado; palavras corrigidas à mão; quem é avisado; revisão e finalização juntas. O banco e as regras de tela já estão prontos (T-181, parte A); os botões vêm na parte B.

## Status do job
Calculado, não editável: o status não é clicável e muda sozinho conforme as etapas são concluídas.
- LIB se entregue; STBY se em stand by; ALC se ainda não começou e não está alocado; PRONTO se todas as etapas foram concluídas; senão, as siglas da etapa atual (ex.: `TRD/REV`).
- **ALC some** assim que qualquer etapa começa ou termina.
- Cores por etapa: as mesmas das planilhas (ver `STC` em `docs/09`).

## Stand by
- Caixa "Deixar job em stand by" com **motivo obrigatório**. Grava `stbyDesde`.
- Enquanto está em stand by, **o prazo congela**: o job não aparece como atrasado, e o prazo é exibido como "02/12 · stand by" (motivo no tooltip).
- Ao sair do stand by, o sistema conta os **dias úteis parados** e empurra nesse número de dias o prazo de entrega, o prazo do cliente e o prazo de cada etapa ou parte ainda aberta. Fica registro em `stbyHist` e no histórico de prazo ("Prazo alterado de 02/12 para 08/12 · stand by de 4 dias úteis").
- Confirmado na 4ª rodada (11/12/2026): os dois prazos andam sozinhos, sem aviso, e **com o job parado ninguém mexe no prazo** (o botão que adiava só o prazo interno saiu).

## Liberação ao cliente
1. Todas as etapas concluídas → a coordenação clica em **Disponível para liberar**. O botão aparece na própria lista de Jobs, na coluna do executor, como etiqueta verde do tamanho das outras, e também no fim da janela do job. O comercial recebe o aviso "pode ser entregue ao cliente".
2. O comercial clica em **Marcar como liberado** na aba Orçamentos, só depois do passo 1. A coordenação não libera, exceto os jobs dos clientes marcados como dela (07/12/2026; T-84; "Atendido por") e os do comercial ausente (T-156). T-164 (resposta 6 da Fernanda): ser a consultora do orçamento **não** basta; a ausência é um período (de/até) marcado pela coordenação na tela Equipe, vale só dentro dele e pode ser de qualquer funcionário (só o do comercial abre jobs; o dos demais só aparece). O job vai para "Liberados" e registra `entregueEm`.
3. PJ que não estava faturado → aviso ao comercial: "Liberado ao cliente: emitir nota fiscal" (cliente mensal: "entra na nota do mês").
4. Job de **orçamento prévio** só pode ser liberado depois do "Documento final recebido".
5. **Interpretação e apostilamento** (sem etapas): ficam liberáveis quando a coordenação marcar como **realizado**; o pagamento ao externo entra em contas a pagar (07/12/2026; T-84, T-85, T-89).

## TJ (termo da juramentada)
- Obrigatório para juramentadas de inglês, espanhol e francês. Campos: TJ de, até e livro, por item (ex.: `0609 Liv B-2026`).
- Confirmado em 07/12/2026: vale para inglês, espanhol e francês; guardar também a **folha inicial e a folha final**; a troca de livro é feita à mão (T-75).
- 29/12/2026 (T-192): a folha inicial e a folha final **saíram da tela** e não são mais sugeridas. O que já foi digitado continua guardado no banco, inclusive quando o TJ é salvo de novo.
- 30/12/2026 (T-194): volta, na janela do job (coordenação, com um TJ por arquivo), a lista com o número de TJ de cada arquivo ("TJ 0609 · nome do arquivo"), sem as folhas.
- Na lista de Jobs: mostra "pendente" quando já deveria estar preenchido, ou "na assinatura" quando ainda não é a hora. No espanhol, o TJ só é exigido na assinatura.
- 30/12/2026 (T-198): o **número não se repete no mesmo idioma e no mesmo livro**; o sistema recusa o Salvar e diz em qual job o número já está. Vale o idioma estrangeiro (inglês → português e português → inglês são o mesmo), sem olhar quem assina; "B-2026", "Liv B-2026" e "livro b-2026" são o mesmo livro.
  - Não se compara: TJ sem livro, e TJ de um serviço que saiu do orçamento (só avisa).
  - TJ de trabalho **cancelado** fica livre para ser usado de novo, e continua guardado no trabalho cancelado. Aprovação desfeita não é cancelamento: o número continua contando.
  - Repetidos gravados antes não são alterados: salvar o mesmo bloco sem trocar o número nem o livro continua aceito.
  - A sugestão do próximo número olha o livro do mesmo juramentado ou do mesmo idioma, para nunca sugerir um número que seria recusado.

## Aba Jobs (coordenação)
Filtros: A alocar · Em andamento · Stand by · Liberados · Todos. Ordenar por: prazo de entrega, prazo da etapa atual, nº do job ou cliente.

Colunas: Job · Cliente · Serviço · Idiomas · palavras · TJ · Processos (siglas coloridas, ✓ nas concluídas, contorno na atual) · **Executor · prazo exec.** · Prazo de entrega (F = fatal, I = ideal).
- Coluna do executor: "Nome (em andamento)" em verde, "(pausado)" em marrom, "(na fila)" em amarelo e negrito, **alocar** em vermelho e negrito quando não tem executor, **concluído** em verde e negrito, e o botão "Disponível para liberar" quando tudo está feito.
- Job com vários itens: uma linha por item. O botão aparece só na primeira linha, e as de baixo ficam vazias quando tudo está concluído.
- No filtro **Liberados**, a coluna vira **Liberado** e mostra "liberado em DD/MM" em verde. Sem etiqueta "liberado" embaixo dos processos.
- Atrasado: prazo em vermelho, "Xd atraso". Em stand by, nunca atrasado.

## Janela do job (alocação)
- Cabeçalho com o nome da pasta e o status. Dados: serviço, idiomas, palavras, formatação, entrega, laudas, arquivos.
- Status (chips só informativos) e a caixa de stand by.
- **Alocação**: abas por item/destino; para cada etapa, executor (lista filtrada por capacidade, ver `docs/06`), prazo, hora, dividir em partes, revisão em paralelo, revisor finaliza.
- **Tradutor não troca depois de começar (T-176, resposta 34 da Fernanda: "isso nunca aconteceu, não troca")**: a parte que já tem executor e foi iniciada ou concluída (mesmo reaberta depois) fica com o campo Executor desligado, com a explicação "Este serviço já foi começado: o tradutor não pode ser trocado." (ou "concluído"); o banco recusa a troca por qualquer caminho. Vale por parte: na etapa dividida por documento, o documento que ninguém começou ainda troca. Só a **troca** é bloqueada (para outra pessoa ou para "sem executor"); **preencher** parte sem executor continua valendo (a coordenação conclui parte sem executor).
- Prazos (T-74): prazo de entrega e prazo ao cliente atuais; o comercial altera o prazo ao cliente (ou autoriza o pedido da coordenação), a coordenação pede essa mudança, e os dois prorrogam N dias úteis (os dois prazos juntos); tudo no histórico de prazo. Ver `docs/03`.
- No fim: o botão **Disponível para liberar** e, depois, os botões **Fechar** e **Salvar**.
- Só a coordenação edita (ver também "Mudanças depois de aprovado"). Os outros perfis veem um resumo.

## Cancelar o job (T-77, 4ª rodada, 11/12/2026)
**Só o comercial** cancela um job em andamento (T-164, resposta 7 da Fernanda; coordenação, financeiro e executor não). Só job ativo: o liberado, o já cancelado e o de aprovação desfeita são recusados. Confirma em dois cliques; o motivo é opcional. Nada se apaga: o job continua com o número, as etapas, os custos, as notas e os recebimentos, e passa a aparecer como **Cancelado** em todas as telas (só leitura; some da fila do executor, do Calendário e dos indicadores de produção). Cancelar encerra o stand by e o pedido de mudança de prazo que estiver esperando, e avisa o financeiro, a coordenação, o comercial e os executores com serviço aberto. **Tradutor de fora que já fez parte: a coordenação decide caso a caso**; o sistema não paga nada sozinho. **Cancelado depois de pago:** cancela, e o dinheiro recebido fica visível como **"a devolver"** (não bloqueia o cancelamento); o botão "Cancelar job" (só o comercial, na janela e no resumo do job) pede confirmação com o motivo opcional e mostra o que acontece junto (stand by, pedido de prazo, valor a devolver, nota). A linha dos tradutores de fora com parte feita só aparece a quem lê as etapas, e o comercial não lê: **provisório**, pergunta aberta (T-164). O job aparece no Financeiro › Clientes › **A devolver**, com o valor e um total próprio (fora de "A receber", "A faturar", margem e previsão), e a devolução se registra estornando o recebimento na janela "Financeiro do job". Desfazer a aprovação (clique por engano) é outra coisa: solta o número, exige estornar antes qualquer lançamento financeiro e também encerra o stand by.

## Mudanças depois de aprovado (07/12/2026)
Arquivo a mais ou a menos: corrige-se **no próprio job**, criando ou tirando as etapas; o valor só muda depois que o cliente aprovar de novo. Podem fazer a coordenação e o comercial (T-77). Em aberto (2ª rodada): se o arquivo novo entra em produção antes da nova aprovação, como o cliente recebe o novo valor e o que acontece com o que já foi começado.

**Tirar do job** (T-162, regras M5, M8, M12 e M13; no banco desde a parte B4, tela na parte C2): sai um arquivo, um idioma ou um serviço inteiro do pedido aprovado, na hora.
- Junto saem a outra etapa da versão dupla, o mesmo idioma nos "+ idioma" de origem e os serviços seguintes marcados "mesmo arquivo". O arquivo único de um serviço, ou o idioma único, leva o serviço inteiro. Não se tira tudo: "Para tirar tudo, cancele o job."
- As etapas que só existiam pelo que saiu deixam a fila de quem estava nelas (ficam guardadas como removidas, nunca apagadas). Tirar só um arquivo não tira etapa: ela segue com os outros arquivos.
- Ninguém começou: a coordenação ou o comercial tiram. Alguém já começou: só a coordenação, com o motivo. Não sai pelo sistema o trabalho concluído, pago ao fornecedor, com custo registrado ou com TJ, o arquivo único de uma parte dividida por arquivo e o arquivo com entrega parcial em uso.
- Tirar um arquivo refaz o que depende dele, como o formulário: quantidade de arquivos (taxas, apostila, reconhecimento, cobrança por documento), palavras do vídeo pela duração que fica, minutos a legendar e páginas da formatação. Job marcado "Realizado" ou interpretação cujo evento já aconteceu: nada sai pelo sistema (o fornecedor já tem a receber).
- **Palavras que ficam** (T-176, resposta 24 da Fernanda; fecha a pergunta 8 da T-162): no serviço cobrado por palavras ou lauda, sem valor por arquivo e fora de cotação de fornecedor, tirar um arquivo pede as palavras que ficam (campo obrigatório, de 1 até as de hoje, sem valor sugerido), para o valor baixar. Com as mesmas palavras de hoje confirma, com o aviso de que o valor não vai baixar. Vídeo (duração), valor por arquivo (soma das palavras dos arquivos), cobrança por documento ou página, cotação e serviço inteiro não perguntam.
- **Baixa tudo que usa o arquivo** (T-196, resposta 14 da Fernanda, 30/12/2026; vale também para quem usa o "mesmo arquivo"): tirar um arquivo baixa as palavras e o valor de todas as etapas e idiomas do job que o usam: a outra etapa da versão dupla, os "+ idioma" e os serviços seguintes "mesmo arquivo".
  - Com as mesmas palavras hoje, a janela mostra um campo só, "Palavras depois de tirar, em cada etapa ou idioma"; a caixa "As palavras que ficam são diferentes" abre um campo para cada. Com contagens diferentes, já abre um campo para cada etapa ou idioma.
  - Valor por arquivo: quem tinha as mesmas palavras do serviço dono dos arquivos acompanha a soma dos que ficam; quem tinha outra contagem informa a dela.
  - Páginas da diagramação ou editoração da etapa 2 e do "mesmo arquivo": acompanham quando eram iguais às do serviço dono dos arquivos; diferentes, ficam como estavam.
  - Preço fechado (cotação de fornecedor ou valor da equipe): a janela pede o "Valor novo de <fornecedor>", com o de hoje ao lado, ou a caixa "Ainda não tenho o valor novo" (T-196, resposta 3 da Fernanda de 30/12/2026). Só confirma com um dos dois. Com o valor novo, o preço ao cliente sai dele pela conta de sempre e entra no mesmo valor novo do job. O mesmo valor de hoje conta como confirmado.
  - Sem o valor novo, o arquivo sai, o valor antigo fica provisório e aparece "Valor do fornecedor a confirmar" na janela do job, nas listas de Jobs e de Orçamentos, no "A pagar" (também no quadro "Adiantado"), ao clicar em "Cliente aprovou" e ao liberar. Só avisa, nunca impede; ao liberar pede um segundo clique, porque depois de liberado o valor do job não muda mais. Termina de três jeitos: "O valor continua o mesmo"; valor novo em "Mudar o pedido", depois do "Cliente aprovou" (ou informado ao tirar outro arquivo); ou quando a etapa ou o idioma sai. Fica guardado quem e quando. Coordenação e comercial informam e confirmam; o financeiro só vê; o executor não vê. Job cancelado não mostra. Nada é criado para arquivos tirados antes.
  - O que já foi feito em outra etapa ou idioma que usa o arquivo também conta: concluído, pago ou com TJ, o arquivo não sai; começado, só a coordenação, com o motivo. Quem está com esses serviços é avisado.
  - Job aprovado no formato antigo, com a outra etapa ou o outro idioma fora do job: só baixa o que é do job.
- O valor do job só muda quando o cliente aprovar o novo valor ("Cliente aprovou", parte B5). Se o valor não muda, a mudança já fica aprovada. Job com nota emitida ou dinheiro recebido não muda de valor pelo sistema (provisório; fale com o financeiro). Job pago sem nota também não: "Este job foi pago sem nota. Por enquanto, a mudança de valor desse job não é feita pelo sistema: fale com o financeiro." (provisório, decisão do gerente de 14/12/2026; desfazer a baixa não destrava, porque o pagamento continua registrado).
- Páginas da diagramação ou editoração do serviço que perdeu arquivo: ficam como estavam ou passam a ser exatamente a soma das páginas dos arquivos que ficaram (contando a seleção de páginas), só quando eram a soma de todos (decisão do gerente de 14/12/2026).
- Avisam-se, sem valores, os executores com parte aberta nas etapas que saíram, a coordenação e o comercial (menos quem tirou). Custos, pagamentos, notas e recebimentos não mudam. O histórico guarda o que saiu, quem tirou, quando e o motivo.

**Mudar o pedido** (T-162, regras M7, M10 e M13; tela do orçamento desde a parte C1): no orçamento aprovado, a coordenação e o comercial abrem o pedido para acrescentar arquivo, idioma ou serviço e mudar preço, e clicam em **Guardar mudança**. O job continua como estava (valor e etapas) e o orçamento mostra "Aguardando o cliente aprovar o novo valor (de R$ X para R$ Y)".
- O que o pedido aprovado já tem não sai por aqui (o "×" fica desabilitado): para tirar, use "Tirar do job" na janela do job. Cabeçalho, prazos, pagamento (condição, forma e parcelas), B.V., "o cliente vai escolher um desses serviços" e observações ficam como aprovados, com os campos desligados; urgência, desconto, mínimo e valor final continuam livres.
- Serviço a mais em pedido respondido "Sim" em "Todos os arquivos terão o mesmo serviço e o mesmo par de idiomas?": a pessoa responde "Não" e marca o serviço novo. Na mudança a resposta só vai de "Sim" para "Não"; o serviço aprovado e o valor dele não mudam.
- Arquivo a mais que não muda o valor (palavras digitadas para o serviço inteiro, cotação de tradutor de fora, valor fechado): o primeiro clique em **Guardar mudança** avisa "O valor não mudou com o arquivo a mais: confira as palavras do serviço, a cotação ou o valor fechado." e só o seguinte guarda. O sistema não inventa preço.
- Arquivo a mais num serviço que alguém já começou (ou dividido por arquivo, ou vídeo/áudio que muda as etapas) vai na hora para um serviço à parte, no fim do pedido, e a tela avisa. Se esse serviço é de tradutor de fora, a cotação do arquivo novo precisa ser informada antes de guardar. O serviço à parte leva também a outra etapa e o "+ idioma" que usam o arquivo (T-196); o idioma que tinha contagem própria vem sem palavras, para serem informadas. Se o outro idioma já começou, o arquivo novo também vai para o serviço à parte.
- **Descartar mudança** (dois cliques) apaga o que foi guardado sem mexer no pedido nem no job. **Cliente aprovou** (dois cliques) fica na mesma faixa. Word, PDF e e-mail não mudam: o aviso ao cliente é por fora.
- A mudança que muda o valor é recusada já ao guardar se o job tem nota, pagamento ou baixa sem nota (mesma frase do "Cliente aprovou").

**Cliente aprovou** (T-162, regras M10, M11, M13 a M15; no banco desde a parte B5, tela nas partes C1 e C2): a coordenação ou o comercial marcam que o cliente aprovou a mudança guardada.
- O que estava guardado entra no pedido. O arquivo a mais fica no serviço se ninguém começou; se alguém começou depois de guardar, o sistema recusa ("O serviço N já começou: o arquivo novo entra como serviço novo.") e a mudança precisa ser guardada de novo.
- As etapas novas nascem "A alocar" (o executor só vem da cotação do fornecedor): idioma novo num serviço logo depois das etapas daquele serviço; serviço novo no fim do job. As etapas existentes nunca são refeitas. O prazo do job não muda.
- O valor do job passa a ser o valor novo, e a última parcela combinada absorve a diferença. Se as parcelas já combinadas passarem do valor novo, o sistema recusa: corrija as parcelas no Financeiro do job.
- Aviso "o valor do job mudou" ao financeiro, à coordenação e ao comercial (menos quem marcou), com o valor novo. Só etapas novas, sem mudar o valor: aviso só à coordenação ("Arquivo a mais no job: etapas novas a alocar.").
- Na mudança só entram arquivo, idioma, serviço e preço: condição de pagamento, documento fiscal, forma de pagamento, BV, solicitante, canal, prévia, prazos e observações do pedido ficam como foram aprovados (o que entra no preço pode mudar: valor por arquivo, urgência, desconto, mínimo e total digitado). Também na cópia do job: quando a mudança é aplicada, a cobrança do job continua com a condição, o documento fiscal e os dados do cliente da aprovação, mesmo que o pedido ou o cadastro do cliente tenham sido mudados depois (T-162 C1).
- Serviço ou idioma a mais tira o "Disponível para liberar" do job, também quando o serviço novo não tem etapa (apostilamento).
- **Manter o valor** (provisório, decisão do gerente de 14/12/2026, enquanto a pergunta 1 não tem resposta): se depois de tirar algo do job o cliente pagou, ou já há nota, o valor novo não entra pelo sistema e o job ficaria sem poder liberar. A **coordenação** fecha a mudança mantendo o valor de antes, com motivo obrigatório; nada financeiro muda (parcelas, notas e pagamentos ficam) e o financeiro é avisado. Vale só sem arquivo a mais esperando o cliente e só quando o pagamento ou a nota impedem o valor novo. O que fazer com a diferença é combinado por fora. Botão na tela da parte C2. Enquanto isso, quem não é da coordenação vê junto da recusa "A coordenação pode fechar a mudança mantendo o valor.", e liberar o job responde "…peça à coordenação para manter o valor antes de liberar." (revisão C2).
- **A diferença mantida não se perde** (T-162 C2): depois de "Manter o valor", o job vale mais que a conta do pedido. A mudança seguinte (tirar ou acrescentar) soma essa diferença ao valor novo, e "Descartar mudança" volta ao valor com a diferença.

**Na janela e no resumo do job** (T-162 C2): o botão **Tirar do job** (coordenação e comercial, job ativo) abre a lista dos serviços do job, com os idiomas e os arquivos que podem sair sozinhos; o que não pode sair aparece desligado com a frase do motivo, e o começado pede o motivo à coordenação. Antes de confirmar (dois cliques), a tela mostra o que sai e o valor do job depois que o cliente aprovar. O bloco **Mudança no pedido** mostra a situação ("Aguardando o cliente aprovar o novo valor…"), o histórico (o que saiu, quem, quando e o motivo; cliente aprovou; valor mantido; mudança descartada) e, para quem muda o pedido, "Cliente aprovou", "Descartar mudança" (só com arquivo, idioma ou serviço a mais guardado: a retirada não se descarta) e "Manter o valor" (coordenação). O financeiro só lê. As listas de Jobs e de Orçamentos marcam "aguardando cliente" no job com mudança esperando. A linha do aprovado na lista de Orçamentos mostra o valor do job; o indicador "Valor orçado" continua somando a conta do pedido, como a Visão Geral e o Resumo do ano (provisório, decisão do gerente de 14/12/2026).

## Aba Executores (internos)
- "Meus serviços": cada executor vê as suas etapas e partes disponíveis, com Iniciar, Pausar e Concluir (com palavras, quando obrigatório) e o prazo.
- Ao abrir o serviço, o executor vê **só a parte dele** (07/12/2026; T-124, ainda não aplicado).
- Resumo da equipe interna (carga por pessoa), lista de serviços e "Processos sem executor".
- Histórico por executor: o que concluiu e quando (`feitoTs`).
