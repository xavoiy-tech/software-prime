# 02. Glossário

## Processos (etapas de produção)
| Sigla | Nome | Observação |
|---|---|---|
| TRN | Transcrição | Áudio/vídeo para texto. |
| PR JUR | Preparação juramentada | Prepara o arquivo no formato da juramentada. |
| PR SIM | Preparação simples | Texto corrido / imagens em texto corrido / editoração. |
| DGR | Diagramação | PDF/imagem com diagramação, imagens diagramadas. |
| MM | Montagem | |
| REV ORG | Revisão do original | |
| TRD | Tradução | |
| REV | Revisão | Pode ser em paralelo com TRD (TRD/REV). Às vezes o próprio revisor finaliza (REV + FIN juntos). |
| EDT | Editoração | InDesign, editoração no PDF. |
| CONF EDT | Conferência da editoração | Se achar erro, volta para EDT e CONF EDT de novo até sair certo. |
| LEG | Legendagem | Pode vir antes ou depois da TRD. |
| FIN | Finalização | Entra em todo serviço, exceto a tradução certificada. |
| CERT | Certificação | Só Fernanda. Tradução certificada. |
| ASS | Assinatura | Só tradutor juramentado do par. |
| RF | Reconhecimento de firma | Entrega com reconhecimento. |
| APOST | Apostilamento | Entrega com apostila. |
| CDT | Registro em CDT | Cartório de títulos e documentos. |

Ordem padrão: TRN → PR JUR → DGR → PR SIM → MM → REV ORG → TRD → REV → EDT → CONF EDT → LEG → FIN → CERT → ASS → RF → APOST → CDT.

## Status de job (códigos)
| Código | Significado |
|---|---|
| ORÇ | Ainda é orçamento. |
| ALC | A alocar: job aprovado sem executores definidos. Sai de ALC assim que qualquer etapa começa ou termina. |
| (sigla da etapa) | Etapa atual, ex.: TRD, PR JUR, TRD/REV. |
| STBY | Stand by: job parado (com motivo obrigatório). O prazo congela. |
| PRONTO | Todas as etapas concluídas: "Disponível para liberar". |
| LIB | Liberado (entregue ao cliente). |
| ARQUIVADO | Orçamento arquivado (recusado ou sem resposta). |
| CANCELADO | Job cancelado (só o comercial cancela; ver `docs/05`). |

Para o **consultor/comercial**, só interessam quatro status: **Em andamento**, **Disponível para liberar**, **Stand by** e **Liberado**. A fase interna (TRD, REV etc.) aparece apenas para a coordenação, na aba Jobs.

## Status do orçamento
| Status | Quando |
|---|---|
| A completar | Rascunho salvo sem dados obrigatórios, inclusive o valor do envio ao cliente da juramentada que precisa de envio (0 quando não se cobra; T-193). A tela diz o que falta. |
| Aguardando informação do fornecedor | Há item sem cotação do tradutor (idioma raro) ou, no italiano, no alemão e nos pares avaliados caso a caso, sem valor digitado nem fornecedor (`docs/04`). Vale só para falta de valor de tradutor, não para o valor do envio. |
| Pronto para envio | Orçamento completo (cliente, consultor, prazo, valores). |
| Aguardando aprovação | Marcado como enviado ao cliente. Depois de 30 dias sem resposta, mostra "sem resposta há X dias". |
| Aprovado | Vira job (recebe número de job). |
| Arquivado | Cliente recusou ou não respondeu. Pode ser reaberto. |

## Termos
- **Lauda**: unidade de cobrança. No sistema: `laudas = palavras × 1,15 / 160` (arredondado a 2 casas). Para fornecedores, a lauda costuma ser de 180 palavras (campo `n` da regra de cobrança).
- **Job**: orçamento aprovado. Identificação `job_orçamento`, ex.: `21465_34395`. A pasta no SharePoint se chama `job_orçamento - Cliente`.
- **Orçamento prévio**: feito com documento ainda não definitivo; o valor é confirmado quando o documento final chega.
- **Prazo ideal**: referência interna. **Prazo para o cliente** = ideal + 1 dia útil. Passar do ideal não é atraso para o cliente.
- **Prazo fatal**: a entrega não pode passar daquele dia de jeito nenhum.
- **Idioma raro**: qualquer idioma fora de português, inglês, espanhol, francês e italiano. Exige cotação de tradutor externo. Exceção no orçamento: italiano e alemão feitos pela equipe levam só o valor final digitado pelo consultor (4ª rodada, 11/12/2026; `docs/04`).
- **Dia útil** (4ª rodada, 11/12/2026): segunda a sexta, menos as folgas. São folga: os feriados nacionais (01/01, Sexta-feira Santa, 21/04, 01/05, 07/09, 12/10, 02/11, 15/11, 25/12), Carnaval (segunda e terça), Corpus Christi, aniversário da cidade de São Paulo (25/01), Revolução de 1932 (09/07) e os dias avulsos cadastrados pela coordenação. **São dias úteis**: a Quarta-feira de Cinzas e a Consciência Negra (20/11). Prazo já gravado não muda quando o calendário muda.
- **A devolver**: dinheiro recebido de um job que foi cancelado depois de pago (`docs/07`).
- **Pago sem nota**: job quitado por baixa do financeiro porque o cliente pagou e não precisa de nota (`docs/07`).
- **Ausência**: período (de/até) em que um funcionário está fora, como as férias (`docs/03`).
- **Idiomas com contagem de palavras**: origem em português, inglês, espanhol, francês, italiano ou alemão. Em chinês, japonês, coreano e outros com caracteres, quem cota é o tradutor.
- **TJ**: número do termo da juramentada no livro (ex.: `0609 Liv B-2026`). Exigido para juramentadas de inglês, espanhol e francês.
- **PF / PJ**: pessoa física / jurídica. PF paga antecipado e não tem nota fiscal.
- **Parcial / PC**: entrega parcial (PC1, PC2…) dentro de um job.
- **Partes**: divisão de uma etapa por arquivo/documento (ex.: Doc. 01, 02), cada parte com executor e prazo próprios.
