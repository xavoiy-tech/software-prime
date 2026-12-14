# 04. Orçamentos

## Numeração
- Cada orçamento recebe um número sequencial quando é **criado/salvo pela primeira vez**. O job recebe o seu número quando o orçamento é **aprovado**.
- Contador guardado em `config/contador`: `{ orc: último nº de orçamento, job: último nº de job, livres_orc: [], livres_job: [] }`. Números "livres" (de orçamentos excluídos) são reaproveitados antes de seguir a sequência.
- Card "Numeração de orçamentos e jobs" (na aba Orçamentos, só coordenação/comercial) permite ajustar o último número usado.
- Último número em 05/12/2026: orçamento 34395, job 21465.

## Estrutura de um orçamento
Cabeçalho: cliente (cadastrado ou digitado), tipo de cliente, solicitante (contato, para PJ), consultor (Leonardo ou Fernanda), canal, "Criado em", moeda (sempre R$: desde 09/12/2026, T-140, o sistema não tem moeda estrangeira), condição e forma de pagamento, observações, observações para faturamento.

**Parcelas combinadas** (T-83 B5; provisório, P-47 a P-53): com a condição em parcelas (30/60 ou 30/60/90), cliente empresa e orçamento comum, o consultor pode registrar o valor de cada parcela, menos a última, que fica com o que sobrar do valor aprovado (opção escolhida, mínimo, desconto e urgência mudam só a última). Os prazos vêm da condição. Sem registrar nada, as parcelas são iguais. Trocar a condição ou o cliente limpa as parcelas. Na aprovação elas vão para o job; se não sobrar ao menos R$ 0,01 para a última, a aprovação é recusada. Depois de aprovado, mudam só no "Financeiro do job". Word, PDF e e-mail não mostram as parcelas. Regras no `docs/07` ("30/60").

**Itens** (um por serviço/arquivo/par). Cada item tem:
- serviço: Tradução Simples, Juramentada, Certificada, Revisão, Tradução de Vídeo (áudio/vídeo), Interpretação, Apostilamento;
- **De** (idioma de origem; pode ter "+ idioma" para arquivos com partes em mais de um idioma, todos indo para o mesmo destino) e **Para** (um ou mais destinos);
- arquivos (com nº de páginas, se é digitalizado, nº de imagens, duração para áudio/vídeo; × para remover um arquivo da lista);
- palavras (contagem automática de .docx incluindo caixas de texto, notas de rodapé e de fim; ou digitada);
- formatação: Não aplicável, Diagramação, Imagens diagramadas, Imagens em texto corrido (pede **Qtd. de imagens**), Texto corrido, Editoração;
- unidade e preço: palavra, lauda, página, documento, minuto, hora;
- entrega (juramentada): Digital, Físico, +CDT, +Apostilamento, +Reconhecimento de firma, envio pelos Correios;
- legendagem (SRT ou queimada) para vídeo;
- "mesmo arquivo do bloco anterior": só quando, no mesmo arquivo, traduzem trechos e revisam outros já no idioma de destino. **Nunca em juramentada.**

## Cálculo de valores
- `laudas = palavras × 1,15 / 160` (2 casas).
- Subtotal do item = quantidade × preço (por destino, se houver mais de um) + formatação (preço por página × páginas) + legendagem + taxa por arquivo (juramentada) + extras de entrega (CDT, apostilamento, reconhecimento de firma, taxa, envio).
- **Taxa por arquivo** na juramentada (padrão: Inglês R$ 12, Espanhol R$ 15): é **somada** ao valor (arquivos × taxa), não é piso (confirmado em 07/12/2026). Pode ser **isentada**: o × tira a taxa do item inteiro e "Recolocar" devolve.
- Valores padrão de cartório editáveis e salvos como padrão (`config/precos`): apostila R$ 164,14 e reconhecimento de firma R$ 8,94 (no protótipo).
- **Urgência**: % sobre o total (não se aplica a Interpretação e Apostilamento).
- **Desconto**: em % ou em R$ (mostra o equivalente no outro formato).
- **Valor mínimo do cliente**: se o total ficar abaixo do mínimo cadastrado no cliente, cobra o mínimo (pode ser dispensado no orçamento).
- **BV** (bonificação ao intermediário): % ou valor; mostra o líquido para a empresa.
- Total manual: o consultor pode digitar o total final (ex.: arredondar).
- **Opções**: um orçamento pode ter opções alternativas (Opção 1, 2…); o cliente escolhe uma ao aprovar.
- Preço sugerido vem do cadastro do cliente (preço por serviço/par) ou das tabelas padrão.
- **O preço por lauda vem sozinho** (decidido em 09/12/2026, T-123): primeiro o preço do próprio cliente (por serviço e direção, como na tela do cliente); se o cliente não tem preço daquele serviço, a **tabela padrão da Prime** (por serviço, direção e tipo de cliente: pessoa jurídica ou física), que a coordenação altera em Configurações. A tabela é em reais: orçamento ou cliente em outra moeda não recebe o padrão. Italiano, alemão e idiomas raros não têm padrão: o consultor define o valor (ou vale a cotação do tradutor externo), e o mesmo vale para os pares inglês↔francês e espanhol↔francês (ver "Idiomas e cotação de fornecedor"). Revisão (resposta de 11/12/2026): a metade da lauda da **tradução simples** do idioma do texto (R$ 10,00 em inglês, espanhol e português; R$ 13,50 em francês; pessoa física R$ 12,50 e R$ 15,00); o consultor ajusta. O que o consultor digita nunca é trocado. **Mínimo na juramentada de francês** (resposta de 11/12/2026): o trabalho nunca custa menos de R$ 180,00 (tradução e versão, pessoa jurídica e física), pelo orçamento inteiro: 2 laudas = R$ 180,00, 4 laudas de pessoa jurídica = R$ 180,00, 5 laudas = R$ 200,00. Vale só quando o preço vem da tabela padrão; some se o consultor digita outro preço ou marca "Não aplicar o mínimo". O valor do mínimo é uma coluna da tabela padrão (a coordenação não o altera na tela, por enquanto); o orçamento guarda a cópia, e mudar a tabela depois não altera orçamento salvo.
- **Trabalho sem cobrança** (valor zero) vira job e, entregue, vai ao Arquivo (decidido em 07/12/2026; T-120). Nasce a partir de um job que já existe ("correção do job 21500"): a coordenação ou o comercial escolhem os serviços a refazer, o sistema monta um orçamento interno sem preço, em reais, que se aprova pelo fluxo normal (etapas, executores, prazo) com valor R$ 0,00 e sem mínimo do cliente. Ele **mantém o mesmo número** do job original (e o orçamento interno, o do orçamento original), sem gastar número novo. Orçamento comum com total zerado continua recusado: o zero só existe por este caminho, e o orçamento interno nunca é enviado nem gera Word, PDF ou e-mail. O banco já recusa nota, pendência de faturamento e recebimento em job de valor zero; o custo do tradutor de fora existe como em qualquer job.

## Idiomas e cotação de fornecedor
- A empresa tem valores pré-definidos apenas para português, inglês, espanhol e francês. **Italiano e alemão feitos pela equipe** (4ª rodada, esclarecimento 10, 11/12/2026): o consultor digita o **valor final do serviço**, sem preço por lauda, e o orçamento fica **pronto na hora**, sem pedir nada a fornecedor. Continua podendo pedir a um tradutor externo. Qualquer outro idioma exige consultar um tradutor externo, que passa **valor e prazo** (inclusive italiano ou alemão combinado com idioma raro, como italiano → japonês).
- Valor digitado no italiano e no alemão (**provisório**, T-167): é o do serviço daquele par; formatação, legenda, cartório, envio, urgência, desconto e mínimo do cliente continuam como na cotação de fornecedor. Vale para qualquer tipo de serviço, menos interpretação. O prazo é sugerido pelas laudas e pode ser mudado. Sem valor digitado nem fornecedor, o orçamento fica "Aguardando informação do fornecedor". Trocar o idioma ou escolher um fornecedor apaga o valor digitado.
- Para cada destino de idioma raro há uma **cotação**: fornecedor, valor dele, prazo dele (em dias úteis) e o % de acréscimo para o cliente (dobro, triplo, +40% etc.). Pode ser marcada como **estimada** (o e-mail avisa que será confirmada).
- O campo Fornecedor lista **só os tradutores cadastrados para aquele par** (aparece ao clicar). Se não houver nenhum, avisa "não cadastrado" e permite digitar um nome novo (para cadastrar depois).
- Enquanto faltar cotação, o orçamento fica "Aguardando informação do fornecedor".
- Contagem de palavras só quando a origem é português, inglês, espanhol, francês, italiano ou alemão. CJK e similares: o tradutor cota.
- **Pares sem português** (4ª rodada, esclarecimento 9): **inglês↔espanhol é direto**, com preço por lauda. **Inglês↔francês e espanhol↔francês são avaliados caso a caso**: nenhum preço aparece sozinho (nem o da tabela do cliente), e o consultor digita o valor final ou pede a um fornecedor. **Provisório:** quem define valor e prazo nesses pares (hoje: o consultor) é pergunta aberta.
- **Versão dupla** (par sem português com idioma que a equipe não orça na hora, **inclusive italiano e alemão**, por exemplo italiano → inglês): o sistema divide automaticamente em duas etapas via português (estrangeiro → português; português → estrangeiro). O cliente recebe as duas traduções. Às vezes o tradutor da 2ª etapa só cota com o português em mãos: usa-se estimativa. **Provisório** para italiano e alemão: a resposta da Fernanda falou só de inglês, espanhol e francês.
- Áudio/vídeo: estimar **160 palavras por minuto**.

## Prazo
- Sempre em **dias úteis** (sem fins de semana, feriados nacionais, Carnaval, Corpus Christi, 25/01, 09/07 e dias avulsos cadastrados; a Quarta-feira de Cinzas e 20/11 são dias úteis; lista completa em `docs/02`). Ao cliente, o prazo é comunicado em dias úteis **após a aprovação**, nunca como data, exceto quando o tipo é "data".
- Tipos: **Ideal** (interno; cliente recebe ideal + 1 dia útil, ex.: "2-3 dias úteis após a aprovação"), **Fatal** (data limite), **Data** (o cliente pediu uma data).
- **Sugestão automática de prazo**: laudas ÷ 20 por dia (mín. 1) + páginas de formatação ÷ 30 por dia + minutos de vídeo ÷ 5 por dia + dias extras de CDT, apostilamento, reconhecimento de firma e Correios. Se houver fornecedor externo, **não há prazo sugerido**: o consultor decide, vendo o prazo informado pelo fornecedor (4ª rodada, pergunta 20: "está bom como hoje"; substitui o "fornecedor + 3 dias úteis" do protótipo).
- As seções de prazo e valores só aparecem quando já há arquivos/itens suficientes. Se os arquivos forem removidos, somem de novo.
- O **prazo ao cliente nunca é anterior ao prazo de entrega** (na aprovação é o de entrega mais a folga; depois, em toda mudança de prazo do job, T-74 R3). Mesmo dia vale.

## Orçamento prévio
Quando o cliente manda uma versão preliminar do documento:
- caixa discreta "Orçamento prévio" com páginas previstas e descrição;
- o e-mail, o Word e o PDF trazem o texto: "Orçamento prévio: elaborado com base em versão preliminar do documento, considerando N páginas previstas (…). O valor será confirmado após o recebimento do documento final.";
- após aprovado, o job mostra "aguardando documento final" e o botão "Documento final recebido" (que permite rever o valor). A liberação ao cliente só aparece depois disso.

## Fluxo e botões
1. **Novo orçamento** → preencher → salvar (gera número). Incompleto = "A completar".
2. Completo → "Pronto para envio" → botão **Enviado** (registra a data de envio; status "Aguardando aprovação").
3. Botões **Aprovado** (vira job) e **Arquivar** (recusado/sem resposta). Após 30 dias sem resposta, aparece "sem resposta há X dias" em vermelho.
4. Ao aprovar: o sistema mostra a janela "Job criado" com o nome da pasta (`job_orç - Cliente`, com botão Copiar) e perguntas de checagem ("Arquivos renomeados?", "Pasta transferida para Jobs em andamento?"). Há **Cancelar aprovação** para o caso de clique por engano. Os arquivos do cliente passam a se chamar `ORG_01_job_nome original` (numerados em sequência).
5. Ao aprovar, o financeiro recebe aviso com o valor.

## Saídas do orçamento
### E-mail (texto para copiar)
- Começa com "Segue o orçamento nº X para o serviço solicitado:" (ou "…com as opções solicitadas:").
- **Sem saudação e sem assinatura**. Termina com "Atenciosamente,".
- Lista os serviços; os arquivos aparecem depois do último item de um grupo "mesmo arquivo".
- Não informa a quantidade de laudas. Mostra só o **valor total** (valor por arquivo apenas se o cliente pediu).
- Não tem linha de "Condição".
- Linhas de valor: "Valor total: …" (com "inclui taxa de urgência de X%" se houver); com desconto, "Valor total" e "Valor total com desconto".
- "Prazo de entrega: N dias úteis após a aprovação" (ou "até DD/MM").
- PF ou à vista: chave Pix e texto pedindo o comprovante. Demais: "Aguardo sua aprovação para iniciarmos o serviço e, desde já, te agradeço."
- Cotação estimada: "Os valores marcados como estimados serão confirmados após o recebimento da tradução intermediária."
- Botão **Orçamento e-mail** (T-136): aparece nas mesmas situações do Word (sem exigir a forma de pagamento) e, como o texto traz o número, salva antes quando o orçamento é novo ou tem alteração não gravada. Não grava registro.

### Word e PDF
- Gerados a partir dos modelos em `prototipo/orcamento_padrao.json` e `orcamento_fernanda.json` (são os .docx de `referencias/modelos-word/` convertidos em JSON: cada chave é um arquivo interno do .docx). O modelo da Fernanda é usado nos orçamentos em que ela é a consultora.
- No sistema (T-66): os dois modelos ("Padrão" e "Coordenação") ficam guardados no próprio Supabase, e a coordenação os envia e troca em **Configurações > Modelos de Word**. Antes de enviar, o sistema confere se o arquivo é mesmo o modelo de orçamento daquele tipo e recusa com a lista do que falta ("Este arquivo não é o modelo de orçamento. Falta: ..."). O arquivo antigo fica guardado. Em **Configurações > Assinaturas por consultor**, cada consultor tem cargo, modelo de Word e imagem da assinatura (PNG ou JPEG até 1 MB). A escolha do modelo é pelo consultor do orçamento, nunca pelo nome da pessoa.
- Botão **Orçamento Word** no rodapé da janela do orçamento (novo, em edição ou só para ver), para coordenação e comercial, enquanto o orçamento não foi aprovado (pendente, enviado ou arquivado), não aguarda o fornecedor e **não falta nada para enviá-lo** (T-136; provisório, perguntas 1 a 5 da T-136): cliente, consultor, serviço, prazo e tipo de prazo, valores, condição de pagamento e, para empresa no modelo padrão, a forma de pagamento. Os botões Word, PDF e e-mail aparecem já com o orçamento ainda não salvo e somem na hora se um desses campos for apagado.
- **Gerar sempre a partir do orçamento salvo (T-136):** se o orçamento é novo ou tem alteração não gravada, o clique em Word, PDF ou e-mail **salva primeiro** (cria o número se for o primeiro salvamento, grava cliente novo e demais cadastros pendentes como o "Salvar", avisa "Orçamento N salvo"), **sem fechar a janela**, e gera o documento do que acabou de ser gravado, com o número real. Se salvar falhar, nada é gerado nem registrado e a tela mostra o mesmo erro do "Salvar". Orçamento já salvo e sem alteração (comparando o conteúdo com o último gravado) não grava de novo. Enquanto grava, o formulário não aceita digitação. Com "Recebi o documento final" em andamento, os três botões não aparecem (gerar arquivo não deve gravar os marcos do orçamento prévio). Alterar o orçamento depois não invalida o Word já baixado; um novo clique gera outro documento (e outra linha no registro). O Word é montado no próprio navegador (nenhum dado do orçamento vai para serviço externo); o modelo e a imagem da assinatura vêm do Storage do Supabase.
- Conteúdo igual ao do e-mail (T-50): uma linha por serviço (a versão dupla e os "+ idioma" entram na linha do principal), com idiomas, quantidade (arquivos, apostilas, vídeos com a duração total no modelo padrão, ou os dias do evento na interpretação) e os nomes dos arquivos; formatação e legenda de vídeo marcadas só no modelo padrão; valor total (riscado + "com desconto" quando há desconto; "(valor estimado, a confirmar)" com cotação estimada), prazo, condição de pagamento (com "sem emissão de nota fiscal" ou "emissão de invoice") e, com opções, valor e prazo de cada opção no lugar do total. Moeda do orçamento em todos os valores; texto sempre em português. Orçamento prévio: o texto do prévio logo depois das condições.
- Pagamento: no modelo padrão, a forma de pagamento do orçamento (empresa) ou a chave Pix (pessoa física); no modelo da coordenação, só a linha do Pix para pessoa física. A chave escrita no modelo nunca aparece: vale a de **Configurações**.
- Chave Pix por consultor (T-121, parte B): em **Configurações > Assinaturas por consultor** cada consultor pode ter a própria chave (tipo e chave, em "Chave Pix"). Vale a do **consultor do orçamento** (não de quem clica, nem do modelo): com chave própria sai a dele; em branco, a chave da empresa; sem nenhuma das duas, a linha sai e a tela avisa. "Chave pix (CNPJ):" para CNPJ; "Chave pix:" para CPF, e-mail, celular e chave aleatória, impressa como digitada. Só a coordenação grava; coordenação, comercial e financeiro leem (a chave sai impressa no orçamento que o comercial gera). O e-mail continua com a chave da empresa (pergunta 8 da 2ª rodada).
- Assinatura: nome de assinatura do consultor (ou o nome), cargo e imagem de **Configurações** (nos dois modelos são os dois parágrafos depois de "Atenciosamente,"). Sem cargo, a linha do cargo sai e a tela avisa "Cargo de <nome> não configurado em Configurações". A imagem que vier no modelo sai sempre.
- Data (T-121): o **dia em que o Word é gerado** (horário de São Paulo), por extenso ("5 de dezembro de 2026"). A data em que o pedido chegou não aparece.
- Forma de entrega (T-121): cada serviço juramentado ganha, depois dos nomes dos arquivos (ou da quantidade, sem nomes), "Forma de entrega: ..." com o mesmo texto do e-mail (ex.: "Via física + apostilamento · envio por Correios"). Sem valores nem prazo de cartório; sem nada marcado, não sai.
- Valor por arquivo (T-121), com a marca "valor por arquivo" no orçamento, com os mesmos valores do e-mail e na moeda do orçamento: "• nome: R$ 120,00". Onde não há valor de cada arquivo (versão dupla, vídeo, interpretação, apostilamento, cotação de fornecedor, arquivo sem palavras ou sem nome), sai "Valor: ..." no serviço, com "(estimado)" se for o caso; com opções não sai, porque a opção já tem o valor. Total, desconto e prazo não mudam; a diferença entre a soma dos arquivos e o total não é explicada (pergunta aberta). Serviço com 2 ou mais idiomas de destino, ou com "+ idioma" de origem, sai só com os nomes até a Fernanda decidir.
- Cada Word gerado fica registrado (número impresso, nome do arquivo, modelo, quem e quando); o banco recusa registrar um número diferente do número do orçamento. Se o registro falhar, o arquivo não é entregue. O arquivo gerado não é guardado.
- Nome do arquivo: **`número - cliente`**, ex.: `34398 - David do Nascimento.docx` (caracteres que o Windows não aceita viram espaço; sem cliente, só `34398.docx`).
- O orçamento só é gerado se estiver completo: faltando algo, os botões nem aparecem (quem quer saber o que falta usa "Salvar"). Se, na hora de salvar, ainda faltar algo, aparece "Orçamento incompleto, não foi gerado. Falta: ..." e a tela vai ao campo. Modelo ainda não enviado: "O modelo de Word ainda não foi enviado. A coordenação envia em Configurações."
- **PDF (T-67, caminho A decidido em 08/12/2026):** botão **Orçamento PDF** logo depois do **Orçamento Word**, nas mesmas situações, para os mesmos perfis e com as mesmas mensagens de falta. O PDF é **desenhado pelo próprio sistema, no navegador de quem clica** (nada do orçamento vai para serviço externo; só o registro vai ao banco), com **as mesmas informações do Word** do mesmo orçamento, montadas pela mesma regra. Visual parecido com o modelo, não idêntico: espaçamentos e letras podem diferir um pouco (letras livres de licença com as mesmas medidas de Arial e Arial Narrow). A letra manuscrita do nome no modelo da coordenação sai em letra normal (provisório, pergunta 3 da T-67), com a imagem da assinatura quando houver.
  - Do modelo de Word do consultor o PDF lê, a cada geração: o **cabeçalho** (logotipo, endereço, CNPJ, contatos), o tamanho e as margens da página, as faixas decorativas, a cidade antes da data e os textos fixos do fim (avisos, contato e "Atenciosamente,"). Trocar o modelo em Configurações troca isso no PDF. Mudar a ordem das seções ou os textos do **corpo** (serviços, valores, condições) não muda o PDF sozinho: precisa de ajuste no sistema.
  - Cabeçalho do modelo ilegível: o PDF sai sem ele e a tela avisa "Cabeçalho do modelo de Word não pôde ser lido: o PDF saiu sem ele. Troque o modelo em Configurações." Os outros avisos são os do Word, falando do PDF.
  - Cada serviço fica inteiro numa página; o cabeçalho se repete em todas. Registro igual ao do Word (tipo `pdf`): sem registro, nenhum arquivo. Nome `número - cliente.pdf`. O arquivo não é guardado. Sucesso: "Orçamento em PDF gerado"; qualquer falha técnica: "Não foi possível gerar o PDF. Tente de novo."

#### Decidido em 07/12/2026, a aplicar no Word (T-121)
Os itens acima descrevem o sistema como está (data da geração, forma de entrega, valor por arquivo e chave Pix por consultor já aplicados). O restante fica como está:
- chave Pix: **uma por consultor**, em Configurações (nunca lida do modelo nem ligada ao nome da pessoa); a chave que está escrita no modelo da coordenação é digitada pela coordenação na produção;
- e-mail e WhatsApp continuam fixos;
- versão dupla continua em uma linha; não se guarda cópia do arquivo gerado.

Dúvidas sobre esses pontos (inclusive o que muda no e-mail) estão na 2ª rodada.

## Listas da aba Orçamentos
Abas: Pendentes · Aguardando aprovação · Aprovados · Disponível para liberar · Liberados · A faturar (com contadores).
- Colunas: Nº (com "prévia" embaixo, se for o caso), Cliente (consultor embaixo), Serviço, Data/Aprovado em, Entrega (vermelha se atrasado), Valor, Status, ações.
- Na coluna Status de jobs aprovados, só: Em andamento (amarelo), Disponível para liberar (verde, com botão "Marcar como liberado" para comercial/coordenação), Stand by (cinza, motivo no tooltip), Liberado (verde-azulado).
- Quem marca como liberado (07/12/2026): o comercial, depois do clique da coordenação; a coordenação, só nos jobs dos clientes marcados como dela ("Atendido por") e nos do comercial ausente no período marcado; orçamento feito por ela de cliente que não é dela não conta (`docs/03`; T-84, T-156, T-164).
- Ao marcar como liberado, a tela vai para a aba **Liberados**.
- Não mostrar "enviado em" embaixo de "Aguardando aprovação".
