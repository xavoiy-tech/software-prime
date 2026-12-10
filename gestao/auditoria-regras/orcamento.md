# Auditoria das regras de negócio: módulo Orçamentos (T-142)

Feita em 09/12/2026 pelo planejador, só por leitura (nenhum código nem `docs/` alterado). Escopo: preço, laudas, tabela de preços, mínimo, desconto, B.V., opções, prazo, cotação de fornecedor, status, numeração, aprovação e desfazer, e-mail, Word e PDF.

Fontes lidas: `docs/02`, `docs/03`, `docs/04`, `docs/09`, `docs/11`, `docs/12` (§2, §3, §5), `docs/14` (§4.9, §4.13, §4.17, §4.19, §17.2), respostas da Fernanda em `gestao/tarefas/T-35.md` (1ª rodada de 07/12; 3ª rodada e complementares de 09/12; as respostas da 2ª rodada não estão registradas lá), specs T-36, T-37, T-42, T-43, T-44, T-50, T-52, T-59, T-63, T-120, T-123, T-139, trechos do protótipo (linhas citadas) e o código em `src/domain/`, `supabase/migrations/` e `src/app/orcamentos/`.

## Legenda da situação
- **C** = claro e conferido: tem fonte, o código faz o que a fonte diz (conferido por leitura e, quando há conta, por exemplo numérico) e há teste.
- **P** = provisório: o código segue o protótipo ou uma escolha do planejador/desenvolvedor enquanto a pergunta não é respondida pela Fernanda.
- **S** = sem fonte: regra no código sem origem em `docs/`, protótipo ou resposta da Fernanda (suspeita de invenção).
- **D** = divergente: fontes discordam entre si, ou a Fernanda decidiu e o código ainda não faz.

Abreviações: "prot." = `prototipo/index.html` (linha); "F 07/12 nº" = resposta da Fernanda na 1ª rodada; "F 09/12" = 3ª rodada e complementares; caminhos de código relativos a `src/domain/` quando não indicado.

## 1. Quantidades

| # | Regra | Fonte | Código | Teste | Sit. |
|---|---|---|---|---|---|
| O-01 | Laudas = palavras × 1,15 ÷ 160, com 2 casas. Ex.: 1.000 palavras = 7,1875 → **7,19** laudas (conferido). | docs/02 Termos; docs/04 Cálculo; prot. `laudas` l. 363 | `laudas.ts` `laudas` | `laudas.test.ts` "aplica palavras × 1,15 ÷ 160" | C |
| O-02 | Áudio/vídeo: 160 palavras por minuto. | docs/04 Idiomas | `laudas.ts` `PALAVRAS_POR_MINUTO` (fixo no código) | `laudas.test.ts` "estima 160 palavras por minuto" | D (Div-09: existe `configuracao_empresa.palavras_por_minuto`, mas o código não o lê) |
| O-03 | Quantidade do serviço conforme a unidade (palavra, lauda, página, documento = arquivos, hora digitada); páginas previstas do prévio somam. | docs/04 Estrutura; prot. `autoQtd` l. 426 | `orcamento/quantidade.ts` `quantidadeDoServico` | `subtotais.test.ts` "unidade documento usa os arquivos", "hora usa a quantidade digitada" | C |
| O-04 | "Mesmo arquivo do bloco anterior" herda os arquivos; nunca em juramentada (nem em interpretação, diferença deliberada). | docs/04 Estrutura; prot. `podeMesmo` l. 333; T-54 R25 | `orcamento/item.ts` `podeMesmoArquivo`, `usaArquivosDoAnterior` | `item.test.ts` | C |

## 2. Preço sugerido e tabelas

| # | Regra | Fonte | Código | Teste | Sit. |
|---|---|---|---|---|---|
| O-05 | Preço sugerido vem da tabela do cliente por serviço (simples, juramentada, revisão) e direção (tradução/versão); sem preço na direção pedida usa a outra; linha do par vence a geral. | docs/04 l. 34; docs/12 §2; prot. `precoCli` l. 273; F 09/12 (cada cliente tem os seus preços por serviço e direção) | `orcamento/precoSugerido.ts` `precoSugerido` | `precoSugerido.test.ts` "versão sem preço de versão usa o de tradução", "preço por par prevalece" | C |
| O-06 | Certificada e vídeo usam o preço da simples; transcrição, interpretação e apostilamento não têm sugestão. | prot. `precoCli` l. 273 | `precoSugerido.ts` `servicoDoPreco` | `precoSugerido.test.ts` "Certificada e Vídeo usam simples" | C |
| O-07 | Preço digitado pelo consultor nunca é trocado pela sugestão; só troca se vazio ou igual à última sugestão. | prot. `defaultsCli` l. 275 (`precoAutoV`) | `precoSugerido.ts` `aplicarSugestao` | `precoSugerido.test.ts` "preço alterado à mão não é trocado" | C |
| O-08 | Moeda do cliente diferente da do orçamento = sem sugestão. | T-36 R23 (planejador; pergunta 3 da T-36) | `precoSugerido.ts` `comMoeda` | `precoSugerido.test.ts` "cliente em R$ e orçamento em US$" | P (perde importância com o fim do US$, T-139) |
| O-09 | **Tabela padrão da Prime** para quem não tem preço próprio (por lauda): simples EN/ES R$ 20 PJ / R$ 25 PF; tradução juramentada EN/ES→PT R$ 32 / R$ 40; versão juramentada PT→EN/ES R$ 34 / R$ 40; francês simples R$ 27 / R$ 30; francês juramentada R$ 40 / R$ 50. | F 09/12 (T-35, Registro) | não existe (T-123 planejada: `precos_padrao`, `precoPadrao.ts`) | nenhum | D (decidido, ainda não no código) |
| O-10 | Revisão custa "geralmente metade da lauda de tradução ou versão; o consultor ajusta". | F 09/12 | não existe | nenhum | D (decidido, mas falta saber metade de qual preço: Q-01) |
| O-11 | Mínimo de R$ 180,00 até 3 laudas, só na juramentada em francês. | F 09/12 (complementares) | não existe (T-123 parte 2, bloqueada) | nenhum | D (falta o sentido exato: Q-02) |
| O-12 | Italiano e alemão feitos pela equipe: o consultor digita o valor ao cliente (sem tabela). | F 09/12 | `idiomas.orca_interno = false` para `it` e `de` (migração `20261206150000` l. 46): o sistema exige cotação de fornecedor (`item.ts` `vaiParaCotacao`) | `versaoDupla.test.ts` "IT → EN divide (italiano não interno)" | D (Div-02) |
| O-13 | Formatação: preço por página (diagramação, editoração) ou por imagem (imagens diagramadas) sugerido do cliente. | prot. `defaultsCli` l. 275 | `precoSugerido.ts` `precoSugeridoFormatacao` | `precoSugerido.test.ts` "Diagramação e Editoração = por página" | C |

## 3. Subtotal de cada serviço

| # | Regra | Fonte | Código | Teste | Sit. |
|---|---|---|---|---|---|
| O-14 | Subtotal = quantidade × preço por destino + formatação + legendagem + taxa por arquivo + extras da juramentada; cada linha arredondada em centavos e depois somada. | docs/04 Cálculo; prot. `itemSub` l. 465, `itemSub0` l. 466 | `orcamento/subtotais.ts` `linhasDoItem`, `subtotalDoItem` | `subtotais.test.ts` "cada linha é arredondada antes da soma" | P (o protótipo arredonda só no fim: pode dar 1 centavo de diferença; pergunta 1 da T-43) |
| O-15 | **Taxa por arquivo** da juramentada (inglês R$ 12, espanhol R$ 15) é somada (arquivos × taxa), não é piso; só em par com português; não vale em destino com cotação. Ex.: 4 arquivos PT→EN = R$ 48,00 somados ao serviço (conferido). | docs/04 l. 26; docs/12 §2 e §3 #6; F 07/12 nº 4 ("R$ 92, taxa somada"); prot. `taxaSubK` l. 460; valores na tabela `taxas_arquivo` | `subtotais.ts` `taxaDoPar` e bloco "Taxa por arquivo" | `subtotais.test.ts` "4 arquivos × R$ 12,00 em PT→EN, somada ao serviço", "ES→EN (sem português) ... sem taxa" | C |
| O-16 | Taxa por arquivo pode ser **isentada**: o × tira do serviço inteiro e "Recolocar" devolve. | F 07/12 nº 4 ("opção de isentar"); docs/04 l. 26; prot. `taxRow` l. 463 | `formularioValores.ts` (l. 126 e 130); `subtotais.ts` (`semTaxaArquivo`) | `formularioValores.test.ts`, `valoresDaTela.test.ts` | C (isenta o serviço inteiro, não um arquivo: confirmar no teste de tela) |
| O-17 | Apostila e reconhecimento de firma = arquivos × valor do cartório × (1 + acréscimo), padrão 100%; CDT é valor total digitado; taxa de serviço quando há cartório/CDT; envio quando há entrega física ou cartório. Ex.: 2 arquivos × R$ 164,14 × 2 = **R$ 656,56** (conferido). | docs/04 l. 25 e 27; docs/12 §2; prot. `xSub` l. 434 | `subtotais.ts` `partesDoCartorio`; padrões em `configuracao_empresa` (`preco_apostila`, `acrescimo_cartorio_pct` = 100) | `subtotais.test.ts` | C |
| O-18 | Apostilamento avulso = quantidade × cartório × (1 + %) + taxa de serviço. | docs/12 §2; prot. `apoSub` l. 449 | `subtotais.ts` `linhasDeApostilamento` | `subtotais.test.ts` | C |
| O-19 | Padrão do cartório editável e salvo como padrão por coordenação e comercial. | docs/04 l. 27 | função `salvar_padrao_cartorio` (`20261206200000_orcamento_funcoes.sql`); `transicoes.ts` `validarValorPadraoCartorio` | `transicoes.test.ts`; `scripts/rls/casos/funcoes.mjs` | P (quem pode: pergunta 3 da T-52, não enviada) |
| O-20 | Formatação: páginas × preço; editoração cobra uma vez por destino; diagramação uma vez só; o item "+ idioma" não cobra de novo. | docs/04 l. 25; prot. `fmtSub` l. 315, `fmtMult` l. 314 | `subtotais.ts` bloco "Formatação" | `subtotais.test.ts` "Editoração com 3 destinos custa 3 vezes", "Diagramação com 3 destinos cobra uma vez só" | C |
| O-21 | Legendagem por minuto e por destino; no vídeo, pelos segundos exatos. Ex.: 61 s × R$ 2,00/min = R$ 2,03. | docs/04 l. 20; prot. `legSubK` l. 181, `vidSubK` l. 415 | `subtotais.ts` bloco "Legendagem" | `subtotais.test.ts` "legendagem de 61 s usa os segundos exatos" | C |
| O-22 | Juramentada exige entrega e, com envio, o meio (Correios/Motoboy); sem valor do envio o orçamento fica "Aguardando informação do fornecedor". | docs/12 §2; prot. `aguardaForn` l. 201, `precEnv` l. 170 | `item.ts` `precisaEnvio`; `status.ts` `aguardaFornecedor` | `status.test.ts` "juramentada com envio sem o valor do envio" | C |

## 4. Total do orçamento

Conferência numérica (juramentada EN→PT, 2 arquivos, 1.000 palavras a R$ 32/lauda, apostila nos 2 arquivos, taxa de serviço R$ 50, Correios R$ 30, urgência 20%, desconto 10%, mínimo do cliente R$ 500): serviço 7,19 × 32 = 230,08; taxa por arquivo 24,00; parte com urgência 254,08 + 20% = 304,90; fora da urgência 656,56 + 50 + 30 = 736,56; bruto 1.041,46 (acima do mínimo); desconto 104,15; **total R$ 937,31**. O protótipo (`bruto0` l. 476, `dscVal` l. 478, `totalCalc` l. 479) dá o mesmo valor.

| # | Regra | Fonte | Código | Teste | Sit. |
|---|---|---|---|---|---|
| O-23 | Urgência: % sobre o total, sem incidir em extras de cartório, taxa de serviço, envio, Interpretação e Apostilamento; a taxa por arquivo recebe urgência. | docs/04 l. 28; docs/12 §2; prot. `bruto0` l. 476, `SEMURG` l. 468 | `orcamento/total.ts` `totalDoBloco`, `separarPelaUrgencia` | `total.test.ts` "20% sobre R$ 1.000,00 e extras de cartório de R$ 300,00 ficam de fora", "taxa por arquivo entra na urgência" | C (urgência na taxa por arquivo segue o protótipo: Q-11) |
| O-24 | Urgência arredondada em centavos antes de somar (o protótipo arredonda só no fim). | T-44 pergunta 1 | `total.ts` `totalDoBloco` | `total.test.ts` "R$ 100,10 × 5% = R$ 5,005 arredonda para R$ 5,01" | P |
| O-25 | **Mínimo do cliente**: se o bruto (já com urgência) for menor, cobra o mínimo; aplicado antes do desconto; pode ser dispensado no orçamento. Ex.: bruto R$ 80, mínimo R$ 100, desconto 10% → R$ 90. | docs/04 l. 30; docs/12 §2; prot. `minBase`/`bruto` l. 472–474 | `total.ts` `totalDoBloco`, `minimoVigente`; `formularioValores.ts` `dispensarMinimo` | `total.test.ts` "bruto R$ 80,00 e mínimo R$ 100,00 ...", "o mínimo é comparado depois da urgência" | C |
| O-26 | Mínimo copiado do cliente só enquanto é orçamento; congela na aprovação e volta ao de antes se a aprovação for desfeita. Orçamento arquivado perde o mínimo do cadastro. | docs/12 §2; prot. `minBase` l. 472; T-63 R9 | `total.ts` `minimoVigente`; `calculo.ts` `situacaoParaMinimo`; `aprovar_orcamento` e `desfazer_aprovacao` (`20261206230100_aprovacao_funcoes.sql` l. 264–283 e 383–392) | `total.test.ts` "qual mínimo vale ..." | C (o arquivado sem mínimo vem só do protótipo: Div-10) |
| O-27 | Mínimo do cliente em outra moeda não é aplicado e a tela avisa. | T-44 pergunta 6 (planejador) | `total.ts` (`minimoEmOutraMoeda`); o banco só congela na mesma moeda | `total.test.ts` "mínimo em outra moeda não se aplica" | P (quase sem efeito depois do fim do US$) |
| O-28 | Desconto em % ou em R$, mostrando o equivalente no outro formato; desconto maior que o valor zera o total (nunca negativo). | docs/04 l. 29; docs/11; prot. `dscVal` l. 478, `dscInfo` l. 522 | `total.ts` `totalDoBloco`, `equivalenteDoDesconto` | `total.test.ts` "equivalentes: 10% de R$ 80,00 = R$ 8,00 ...", "desconto maior que o bruto: total zero" | C (o "zera" segue o protótipo: Q-12) |
| O-29 | Desconto não existe em orçamento só de Apostilamento. | docs/12 §2; prot. `soApoP` l. 471 | `total.ts` `descontoPermitido` | `total.test.ts` "orçamento só de Apostilamento: desconto zero" | C |
| O-30 | **B.V.** em % ou valor sobre o total final, mostrando o líquido para a empresa; não aparece ao cliente. | docs/04 l. 31; prot. `bvValor` l. 520 | `total.ts` `valorDoBV` | `opcoes.test.ts` "B.V. sobre o menor total", "B.V. sobre o total digitado" | C (B.V. maior que o total deixa o líquido negativo: pergunta 7 da T-44, provisório) |
| O-31 | Total digitado à mão (ex.: arredondar), mostrando a diferença em valor e %; não existe com opções nem com valor por arquivo. | docs/04 l. 32; prot. `tInfo` l. 519 e l. 996 (`totalMan` nulo com `valArq` ou opções) | `total.ts` `ajusteManual`, `podeDigitarTotal` | `opcoes.test.ts` "digitado vale no lugar do calculado", "com valor por arquivo o digitado é ignorado" | C |
| O-32 | "Arredondar" = próximo múltiplo de R$ 5 para cima, sobre o calculado. Ex.: R$ 105,01 → R$ 110,00; R$ 105,00 fica. | docs/12 §2; prot. `arred` l. 1773 | `total.ts` `arredondarParaCima5` | `total.test.ts` | C |
| O-33 | **Opções**: cada serviço é uma opção, calculada como orçamento separado (mesma urgência, mínimo e desconto); o total listado é o menor; opção sem valor puxa o menor para zero. | docs/04 l. 33; docs/12 §2; prot. `optList`/`total` l. 512–513 | `orcamento/opcoes.ts` `totalDoOrcamento`, `totaisDasOpcoes` | `opcoes.test.ts` "cada item é uma opção ... o total é o menor" | C (versão dupla ou "+ idioma" dentro de opções: pergunta 3 da T-44, provisório) |
| O-34 | **Valor por arquivo**: quantidade × preço do 1º destino + taxa por arquivo; formatação rateada por páginas → palavras → igual; diferença menor que R$ 1,00 vai para o último arquivo. | docs/12 §2; docs/04 l. 89; F 07/12 nº 20; prot. `porArq` l. 1338 | `orcamento/valorPorArquivo.ts` `valorPorArquivo` | `valorPorArquivo.test.ts` | C (com 2 ou mais destinos usa só o 1º: Q-14) |
| O-35 | Orçamento com total zerado não fica "Pronto para envio"; o trabalho sem cobrança nasce do job original, com o mesmo número. | F 07/12 nº 12; F 09/12 (a partir do job, mesmo número); T-120 R9 | `orcamento/validacao.ts` `bloqueioDoOrcamento` (l. 437) | `status.test.ts` "total zero = A completar" | C (o caminho do trabalho sem cobrança ainda está em construção, T-120) |
| O-36 | Preço de cada serviço tem de ser maior que zero para enviar. | prot. `valFalta` l. 298 | `validacao.ts` `faltaDeValores` | `validacao.test.ts` | C |

## 5. Idiomas, versão dupla e cotação de fornecedor

| # | Regra | Fonte | Código | Teste | Sit. |
|---|---|---|---|---|---|
| O-37 | Orça na hora só português, inglês, espanhol e francês; os demais pedem cotação de tradutor de fora. | docs/04 l. 39; prot. `LINT`/`extK` l. 196 | `item.ts` `vaiParaCotacao` + `idiomas.orca_interno` (migração `20261206150000` l. 46) | `subtotais.test.ts` "item misto: um destino interno e um externo" | D (docs/02 diz que italiano não é raro: Div-03) |
| O-38 | Contagem de palavras obrigatória só com origem em PT, EN, ES, FR, IT ou DE. | docs/02; docs/04 l. 43 | `item.ts` `palavrasOpcionais`; `idiomas.conta_palavras` (l. 45) | `item.test.ts` | C |
| O-39 | Valor ao cliente = valor do fornecedor × (1 + acréscimo), padrão 100% (configurável); atalhos +50/+80/+100/+200/+300%. Ex.: R$ 300 + 37,33% = R$ 411,99. | docs/04 l. 40; docs/12 §2; prot. `cotCli` l. 199 | `orcamento/cotacao.ts` `valorAoCliente`; `configuracao_empresa.acrescimo_cotacao_pct` = 100 | `cotacao.test.ts` "R$ 100,00 + 100% (padrão) = R$ 200,00", "37,33% sobre R$ 300,00 = R$ 411,99" | C |
| O-40 | Digitar o valor final recalcula o acréscimo com 2 casas (R$ 300 → R$ 1.000 vira 233,33% e R$ 999,99); valor final abaixo do do fornecedor é recusado. | prot. `cotPct` l. 1777; T-43 pergunta 3 | `cotacao.ts` `acrescimoPeloValorFinal` | `cotacao.test.ts` "R$ 1.000,00 sobre R$ 300,00 = 233,33%" | P |
| O-41 | Fornecedor em moeda diferente da do orçamento: sem conversão; o valor ao cliente é digitado. | T-43 pergunta 4; docs/12 §5 bug 2 | `cotacao.ts` `valorAoCliente` | `cotacao.test.ts` "orçamento em dólar com fornecedor em reais: só vale o valor digitado" | P (pergunta 11B da 2ª rodada sem resposta registrada) |
| O-42 | Interpretação: soma dos intérpretes; algum sem valor = cotação incompleta. | prot. `addInt` l. 1775 | `cotacao.ts` `totalDosInterpretes` | `cotacao.test.ts` "dois intérpretes somam" | C |
| O-43 | Cotação pode ser "estimada": o e-mail avisa que será confirmada. | docs/04 l. 40 e 76 | `status.ts` `temCotacaoEstimada`; `emailOrcamento.ts` `FRASE_DE_ESTIMADOS` | `status.test.ts`, `emailOrcamento.test.ts` | C (com opções o aviso não sai: pergunta 3 da T-50, provisório) |
| O-44 | Campo Fornecedor lista só os tradutores do par; sem nenhum, avisa e permite digitar um nome novo, que vira cadastro pendente. | docs/04 l. 41; docs/11; docs/12 §2 | `valoresDaTela.ts` `fornecedoresDoAlvo`; `executores.ts` `msgSemFornecedor`; função `criar_externo_pendente` | `valoresDaTela.test.ts`; `scripts/rls/casos/funcoes.mjs` | C |
| O-45 | Enquanto falta cotação: "Aguardando informação do fornecedor", sem botões Enviado e Aprovado. | docs/04 l. 42; docs/11 | `status.ts` `aguardaFornecedor`, `acoesDaLista` | `status.test.ts` "Aguardando fornecedor e A completar = nenhum" | C |
| O-46 | **Versão dupla**: par sem português passa por português em duas etapas; pares só entre PT/EN/ES/FR vão direto; botão "Fazer direto". | docs/04 l. 44 ("espanhol ↔ inglês costuma ser direto"); docs/12 §3 #5; prot. `splitDupla` l. 158 | `orcamento/versaoDupla.ts` `precisaDividir`, `fazerDireto` | `versaoDupla.test.ts` "EN → ES e FR → EN não dividem (contradição #5)" | D (Div-04) |

## 6. Prazo

| # | Regra | Fonte | Código | Teste | Sit. |
|---|---|---|---|---|---|
| O-47 | Dias úteis: sem sábado, domingo, 9 feriados nacionais fixos (com 20/11) e Sexta-feira Santa, mais feriados extras cadastrados pela coordenação; Carnaval e Corpus Christi não contam. | docs/04 l. 48; docs/12 §2; AGENTS regra 4; prot. `feriados` l. 203 | `diasUteis.ts`; tabela `feriados_extras` | `diasUteis.test.ts`; `prazo-orcamento.test.ts` "Sexta-feira Santa não conta no prazo", "feriado extra cadastrado ... não conta" | P (Carnaval e Corpus Christi: pergunta aberta da T-13) |
| O-48 | A contagem começa hoje, ou no próximo dia útil se hoje não for útil. Ex.: sábado + 2 d.u. = quarta. | docs/12 §2; prot. `baseDU` l. 210 | `diasUteis.ts` `baseDeContagem` | `prazo-orcamento.test.ts` "hoje sábado: conta a partir de segunda; 2 d.u. → quarta" | C |
| O-49 | Sugestão: laudas ÷ 20 por dia (mín. 1, para cima) + páginas de diagramação/editoração ÷ 30 + minutos de vídeo ÷ 5 + dias extras de CDT, apostilamento, reconhecimento e Correios (o maior de cada tipo). Laudas somam uma vez por destino. Ex.: 2.800 palavras = 20,13 laudas → 2 dias; 3.000 palavras × 2 destinos = 43,12 laudas → 3 dias (conferido). | docs/04 l. 50; docs/12 §2; prot. `sugPz` l. 212–216 | `prazo-orcamento.ts` `sugerirPrazo`; parâmetros em `configuracao_empresa` (20/30/5) | `prazo-orcamento.test.ts` "2.800 palavras ... → 2 dias", "laudas somam uma vez por destino" | C |
| O-50 | Extra marcado sem "+ dias úteis" bloqueia a sugestão (Motoboy não bloqueia). | docs/12 §2; prot. `sugPz` l. 213–214 | `sugerirPrazo` (passo b) | `prazo-orcamento.test.ts` "CDT marcado sem dias ... → falta" | C |
| O-51 | **Com fornecedor de fora**: docs mandam prazo do fornecedor + 3 dias úteis de folga; protótipo e sistema deixam o prazo manual (só mostram a entrega do fornecedor e avisam se o prazo não é posterior). | docs/04 l. 50 × prot. `sugPz` l. 212 (`manual`); docs/12 §3 #4 | `sugerirPrazo` (passo a, `manual_fornecedor`); `infoFornecedor`; a coluna `folga_fornecedor_du` = 3 existe e não é usada | `prazo-orcamento.test.ts` "destino com fornecedor externo ... o prazo passa a ser manual" | D (Div-05, Q-05) |
| O-52 | Tipos: **Ideal** (cliente = ideal + 1 dia útil, "2-3 dias úteis após a aprovação"), **Fatal** (cliente = mesmos dias), **Data** (pedida pelo cliente; só aqui há horário, padrão 18:00). | docs/04 l. 49; docs/02 Termos; prot. `pzCliTxt` l. 483, `pzFolga` l. 481 | `prazo-orcamento.ts` `datasDoPrazo`, `textoPrazoCliente`; `folga_prazo_cliente_du` = 1, `hora_padrao_fatal` = 18:00 | `prazo-orcamento.test.ts` "ideal 2: ... '2-3 dias úteis após a aprovação'", "fatal 1: cliente = prazo" | C |
| O-53 | Ao cliente, o prazo vai em dias úteis "após a aprovação", nunca como data, salvo o tipo Data ("até 15/12/2026 às 18:00"). | docs/04 l. 48 e 74 | `textoPrazoCliente` | `prazo-orcamento.test.ts` "data com e sem hora" | C |
| O-54 | Só Interpretação: prazo = data e hora do primeiro evento; o e-mail não tem linha de prazo. | docs/12 §2; prot. `soInt` | `prazoSoInterpretacao`, `ehSoInterpretacao` | `prazo-orcamento.test.ts` "prazo = primeiro evento" | C |
| O-55 | Opções: cada opção tem o seu prazo; o prazo geral é o maior. | docs/12 §2; prot. `pzOpcUpd` l. 504–509 | `prazosDasOpcoes` | `prazo-orcamento.test.ts` "cada opção com a sua sugestão; prazo geral = maior data" | C |
| O-56 | Os dias acompanham a sugestão enquanto ninguém digitou; aviso de feriado no período; alerta se o prazo é anterior à sugestão. | prot. `pzUiUpd` l. 493, `ferAviso` l. 206 | `diasDoPrazo`, `avisoFeriados`, `alertaPrazoAntesDaSugestao` | `prazo-orcamento.test.ts` | C |
| O-57 | Na aprovação, ideal e fatal são recontados a partir do dia da aprovação, **inclusive o prazo do cliente**. | docs/04 l. 48 ("após a aprovação") × prot. `aprova` l. 885 (recalcula só o interno) | `prazoNaAprovacao`; `job/aprovacao.ts` `montarAprovacao` | `prazo-orcamento.test.ts` | D (Div-12, Q-06) |
| O-58 | Orçamento antigo sem dias gravados: dias úteis entre a criação e o prazo do cliente. | docs/12 §2; prot. `pzTxt` l. 498 | `diasPrazoLegado` | `prazo-orcamento.test.ts` "criado em 01/12/2026, prazo do cliente 04/12/2026 → 3 dias úteis" | C |
| O-59 | As seções de prazo e valores só aparecem com serviços e arquivos suficientes e somem se os arquivos saem. | docs/04 l. 51; docs/11 | `orcamento/revelacao.ts` `etapasVisiveis` | `revelacao.test.ts` | C |

## 7. Status, fluxo e numeração

| # | Regra | Fonte | Código | Teste | Sit. |
|---|---|---|---|---|---|
| O-60 | Status calculado, nunca escolhido: Arquivado > Aprovado > Aguardando aprovação > Aguardando informação do fornecedor > Pronto para envio > A completar. | docs/02 Status; docs/09 nº 3; docs/11 | `orcamento/status.ts` `statusDoOrcamento` | `status.test.ts` | C |
| O-61 | "A completar" junta o "A completar" e o "Em preparação" do protótipo. | T-36 pergunta 2 | `statusDoOrcamento` | `status.test.ts` | P |
| O-62 | Sem condição de pagamento o orçamento fica "A completar" (o protótipo mostrava "Pronto" na lista). | T-36 pergunta 3 | `validacao.ts` `bloqueioDoOrcamento` | `status.test.ts` "sem condição de pagamento = A completar" | P (Q-13) |
| O-63 | "Aguardando informação do cliente" nunca aparece. | docs/12 §3 #14; docs/11 (sugerida, sem resposta) | `status.ts` (tipo `StatusCalculado`) | `status.test.ts` "... nunca 'Aguardando informação do cliente'" | P (Div-13) |
| O-64 | "Sem resposta há X dias" em vermelho a partir de 30 dias corridos desde o envio (configurável); ao reabrir, continua contando do envio original. | docs/04 l. 62; docs/12 §2 e §3 #11 | `status.ts` `diasSemResposta`; `sem_resposta_dias` = 30 | `status.test.ts` "29 dias = 0; 30 dias = 30", "dias corridos, não úteis" | P (Div-14; reabertura: pergunta 5 da T-52) |
| O-65 | "Enviado" só em "Pronto para envio"; "Aprovado" e "Arquivar" só em "Aguardando aprovação"; coordenação e comercial. | docs/04 Fluxo; docs/03; docs/11 | `status.ts` `acoesDaLista`; `transicoes.ts`; funções `marcar_enviado`, `arquivar_orcamento` | `status.test.ts`; `scripts/rls/casos/funcoes.mjs` | C (o banco não confere "completo" no Enviado, só o domínio: pergunta 8 da T-52) |
| O-66 | Arquivar exige motivo (recusou / não respondeu); reabrir só o arquivado. | docs/02; docs/11 ("Arquivado no lugar de recusado") | `arquivar_orcamento`, `reabrir_orcamento`; `transicoes.ts` `podeArquivar`, `podeReabrir` | `transicoes.test.ts` | C |
| O-67 | "Descartar" (no lugar do Excluir) só antes de enviar; depois de enviado, Arquivar. | T-52 pergunta 2 | `descartar_orcamento`; `transicoes.ts` `podeDescartar` | `transicoes.test.ts` | P |
| O-68 | Número do orçamento nasce no primeiro salvamento; o do job, na aprovação; sem repetir nem pular com duas pessoas ao mesmo tempo. | docs/04 l. 4; docs/14 §12; prot. `novoNumero` l. 879 | `proximo_numero` (`20261206180100`), `reservar_numero_orcamento` (`20261209140000`) | casos de permissão; testes B1–B8 da T-42 | C |
| O-69 | Números livres são reaproveitados antes de seguir a sequência, do menor para o maior. | docs/04 l. 5; prot. `novoNumero` l. 879 | `proximo_numero`; `liberar_numero` | testes da T-42 | D (vale para job; orçamento descartado **não** devolve o número: `descartar_orcamento` não chama `liberar_numero`; Div-06, Q-07) |
| O-70 | Coordenação e comercial ajustam o último número usado; o banco recusa voltar para baixo de um número em uso. | docs/04 l. 6; docs/14 §4.19 | gatilho `contadores_antes_de_alterar` (`20261206180200`) | `scripts/rls/casos/tabelas.mjs` | C |
| O-71 | Moeda: orçamento novo nasce em R$; US$ só aparece em registro antigo (nada é convertido). | docs/04 l. 10; docs/11 (decisão do desenvolvedor, 09/12, T-139/T-140) | `reservar_numero_orcamento` (`20261209140000` l. 81–82); `src/app/orcamentos/formulario/valores/useMoedaRetirada.ts` | testes da T-139 | P (decisão do desenvolvedor; perguntas 11A e 11C da 2ª rodada sem resposta registrada) |

## 8. Aprovação e desfazer

| # | Regra | Fonte | Código | Teste | Sit. |
|---|---|---|---|---|---|
| O-72 | Aprovar vira job: número da fila, etapas, prazo, cópia congelada do orçamento e valor aprovado; com opções, o cliente escolhe uma e o valor é o calculado daquela opção. | docs/04 l. 33 e 63; prot. `aprova` l. 885 | `aprovar_orcamento` (`20261206230100`); `job/aprovacao.ts` `montarAprovacao`, `valorAprovado` | `job/aprovacao.test.ts`; casos de permissão | C |
| O-73 | O valor aprovado é calculado na tela; o banco aceita qualquer valor ≥ 0 com 2 casas, sem recalcular. | T-63 (valor zero aceito); T-52 D-06 | `aprovar_orcamento` l. 142 | casos de permissão | S (escolha técnica; Div-11) |
| O-74 | Aprovar exige consultor e recusa orçamento arquivado (reabrir antes); o protótipo não conferia. | T-63 pergunta técnica 3 | `aprovar_orcamento` l. 154–168 | casos de permissão | P |
| O-75 | Janela "Job criado": nome da pasta `job_orç - Cliente` com Copiar; perguntas "Arquivos renomeados?" e "Pasta transferida?"; arquivos passam a `ORG_01_job_nome original`. | docs/04 l. 63; docs/12 §2 | `transicoes.ts` `nomeDaPasta`; `job/aprovacao.ts` `nomeOrg`; `confirmar_job_criado` | `transicoes.test.ts`, `job/aprovacao.test.ts` | C |
| O-76 | O financeiro recebe o aviso com o valor ao **fechar** a janela "Job criado" (uma vez por job), não no clique de aprovar. | docs/04 l. 64 ("ao aprovar"); docs/03; T-63 pergunta 2 | `confirmar_job_criado` l. 466–473 | casos de permissão | P (Q-10) |
| O-77 | "Cancelar aprovação": a coordenação sempre; o comercial só o job que ele aprovou e com a janela ainda aberta; nunca com etapa concluída, job liberado ou cancelado; serviço começado e não concluído não impede. | docs/04 l. 63; docs/03 (coordenação "cancelar aprovação"); T-63 D5 e pergunta 3 | `desfazer_aprovacao` l. 350–371; `job/aprovacao.ts` `podeDesfazerAprovacao` | `job/aprovacao.test.ts`; casos de permissão | D (Div-08, Q-09) |
| O-78 | Desfazer não apaga nada: job e etapas marcados como desfeitos, o número do job volta à fila, o mínimo volta ao de antes. | AGENTS regra 7; docs/12 §5 bug 7; T-63 R14–R16 | `desfazer_aprovacao` l. 373–394 | casos de permissão | C |
| O-79 | Opção com "+ idioma" ou versão dupla: o job leva só o serviço da opção escolhida. | T-63 pergunta 1 (provisório = protótipo) | `job/aprovacao.ts` `itensDaAprovacao` | `job/aprovacao.test.ts` | P |
| O-80 | Só a coordenação altera orçamento que já tem job. | docs/03; docs/11 ("Só a Fernanda edita jobs") | política `orcamentos_alteracao` (`20261206190000` l. 552–555) | `scripts/rls/casos/tabelas.mjs` | D (F 07/12 nº 9: arquivo a mais ou a menos também pelo comercial; T-77 ainda não feita; Div-08) |

## 9. Saídas: e-mail, Word e PDF

| # | Regra | Fonte | Código | Teste | Sit. |
|---|---|---|---|---|---|
| O-81 | E-mail começa "Segue o orçamento nº X para o serviço solicitado:" (ou "com as opções solicitadas:"), sem saudação nem assinatura, termina em "Atenciosamente,"; sem laudas; sem linha de condição; "Valor total" e "Valor total com desconto"; "(inclui taxa de urgência de X%)". | docs/04 l. 66–76; prot. `orcEmail` l. 1043 | `orcamento/emailOrcamento.ts` `montarEmailDoOrcamento` | `emailOrcamento.test.ts` | C |
| O-82 | Com total digitado à mão, a linha "com desconto" não aparece (só o total). | prot. `orcEmail` | `orcamento/saidas.ts` (l. 385) | `saidas.test.ts` | P (sem regra escrita em docs/) |
| O-83 | Chave Pix no e-mail só para pessoa física; empresa à vista recebe o pedido de comprovante sem a chave. | docs/04 l. 75 ("PF **ou à vista**: chave Pix") × prot. `pixDe` l. 303 (só PF); T-50 pergunta 1 | `emailOrcamento.ts` `linhaDoPix`, `fechamentoDeAprovacao` | `emailOrcamento.test.ts` | D (Div-07, Q-08) |
| O-84 | Pix por consultor: nos orçamentos da Fernanda vale a chave escrita no modelo dela. | F 07/12 nº 20; docs/04 l. 98–100 | não existe: hoje uma chave só, da empresa, em Configurações (`conteudoWord.ts` l. 211) | nenhum | D (decidido, ainda não no código; parte da T-121) |
| O-85 | Word: modelo escolhido pelo consultor em Configurações (nunca pelo nome); data = dia da geração por extenso; forma de entrega na juramentada; valor por arquivo quando marcado; versão dupla em uma linha; nome `número - cliente.docx`; cada geração registrada com o número conferido pelo banco; arquivo não guardado. | docs/04 l. 80–92; F 07/12 nº 20; docs/12 §4 (número interno ≠ nome) | `orcamento/conteudoWord.ts` `montarConteudoDoWord`; `documento.ts` `dataPorExtenso`, `nomeDoArquivoDoOrcamento`, `modeloDoConsultor`; `registrar_documento_orcamento`, `orcamento_documentos_confere` (`20261207120000`) | `conteudoWord.test.ts`, `documento.test.ts`, `src/lib/word/preencherModelo.test.ts` | C |
| O-86 | Botões Word, PDF e e-mail só aparecem com o orçamento completo e sem fornecedor pendente; antes de gerar, salvam o que mudou. | docs/04 l. 82–83 (T-136) | `orcamento/botaoWord.ts` `estadoDoBotaoWord`; `emailDoFormulario.ts` | `botaoWord.test.ts`, `emailDoFormulario.test.ts` | P (perguntas 1 a 5 da T-136) |
| O-87 | PDF com as mesmas informações do Word, desenhado no navegador. | docs/04 l. 93–96 (decisão de 08/12) | `src/lib/pdf/definicaoDoPdf.ts`; `orcamento/textoDoPdf.ts` | `src/lib/pdf/definicaoDoPdf.test.ts`, `gerador.test.ts` | C (letra manuscrita: pergunta 3 da T-67, provisório) |
| O-88 | Orçamento prévio: texto "Orçamento prévio: elaborado com base em versão preliminar..." no e-mail, Word e PDF; "Documento final recebido" permite rever o valor; qualquer diferença (até R$ 0,01) tira o "Enviado". | docs/04 l. 53–57; T-59 | `orcamento/previa.ts` `textoOrcamentoPrevio`; `receber_documento_final` (`20261207130000`) | `previa.test.ts` | C (o "R$ 0,01 já conta" é provisório: pergunta 1 da T-59) |
| O-89 | Texto sempre em português, mesmo em moeda estrangeira. | T-50 pergunta 6 | `emailOrcamento.ts` | `emailOrcamento.test.ts` | P (perde importância sem US$) |

## 10. Divergências encontradas

- **Div-01 (O-09, O-10, O-11) Tabela padrão, revisão e mínimo do francês decididos em 09/12 e ainda fora do sistema.** Hoje, cliente sem tabela própria não recebe sugestão de preço. A T-123 tem o plano (parte 1 pode começar; revisão e mínimo dependem de Q-01 e Q-02). `docs/04` l. 35 ainda fala em "tabela por idioma", que a Fernanda descartou (não há faixas por idioma).
- **Div-02 (O-12) Italiano e alemão feitos pela equipe.** A Fernanda disse (09/12) que a equipe pode fazer e que, nesse caso, o consultor digita o valor. O sistema trata os dois sempre como idioma de fora: exige fornecedor e valor do fornecedor, deixa o prazo manual e põe o orçamento em "Aguardando informação do fornecedor". Num italiano feito em casa, o consultor teria de inventar um "fornecedor".
- **Div-03 (O-37) Glossário × resto.** `docs/02` diz "idioma raro = fora de PT, EN, ES, FR **e IT**" (italiano não é raro); `docs/04`, o protótipo (`LINT`) e o banco (`orca_interno`) tratam italiano como de fora. Contradição #1 de `docs/12` §3 continua aberta nos documentos.
- **Div-04 (O-46) Versão dupla direta.** `docs/04`: só espanhol ↔ inglês costuma ir direto. Código e protótipo: qualquer par entre PT/EN/ES/FR (francês → inglês vai direto, sem passar por português). Contradição #5, adiada nas rodadas.
- **Div-05 (O-51) Prazo com fornecedor.** `docs/04` manda somar 3 dias úteis ao prazo do fornecedor; o sistema deixa o prazo manual, como o protótipo. A configuração `folga_fornecedor_du = 3` existe e não é usada. Contradição #4, nunca perguntada.
- **Div-06 (O-69) Número de orçamento descartado.** `docs/04` l. 5 diz que números de orçamentos excluídos voltam para a fila; no sistema o descartado guarda o número e a sequência fica com buraco (pergunta 1 da T-52, nunca enviada).
- **Div-07 (O-83, O-84) Pix.** `docs/04` l. 75 manda chave Pix também para empresa "à vista"; o código só põe Pix para pessoa física. E a decisão da Fernanda (Pix do modelo dela nos orçamentos dela) ainda não está no sistema.
- **Div-08 (O-77, O-80) Quem mexe depois da aprovação.** `docs/03` diz que só a coordenação cancela aprovação e edita job; o sistema deixa o comercial desfazer a própria aprovação enquanto a janela "Job criado" está aberta (escolha do planejador para o clique por engano). No sentido contrário, a Fernanda autorizou (07/12 nº 9) o comercial a ajustar arquivo a mais ou a menos, e o banco ainda só deixa a coordenação alterar orçamento com job (T-77 pendente).
- **Div-09 (O-02, O-51) Configuração sem efeito.** `configuracao_empresa.palavras_por_minuto` e `folga_fornecedor_du` podem ser alterados, mas o código usa 160 fixo e ignora a folga. Contraria a regra 10 do `AGENTS.md`, ou as colunas sobram. Questão técnica, não da Fernanda.
- **Div-10 (O-26) Orçamento arquivado perde o mínimo do cliente**: o valor mostrado cai abaixo do mínimo enquanto arquivado e volta ao reabrir. Vem do protótipo (`minBase` l. 472), sem regra em `docs/`. Efeito pequeno, mas ninguém decidiu.
- **Div-11 (O-73) O banco confia no valor aprovado enviado pela tela.** Não é regra de negócio, mas um erro de cálculo na tela vira o valor do job sem conferência no servidor. Para o revisor (segurança e integridade); não vai à Fernanda.
- **Div-12 (O-57) Prazo do cliente na aprovação.** O sistema reconta o prazo do cliente a partir do dia da aprovação (segue `docs/04`); o protótipo mantinha a data calculada no dia do orçamento. Parece o certo, mas nunca foi confirmado (pergunta 1 da T-37).
- **Div-13 (O-63) Cor de um status que não existe.** `docs/09` define cor para "Aguardando informação do cliente", que o sistema nunca mostra (contradição #14).
- **Div-14 (O-64) "Sem resposta há 30 dias"** em dias corridos, contra a regra geral de dias úteis (`AGENTS` regra 4); ficou provisório (a 1ª rodada decidiu só os vencimentos).

Nos exemplos numéricos conferidos (O-01, O-15, O-17, a conta completa da seção 4, O-32, O-39, O-49) o código dá o mesmo valor do protótipo. As diferenças possíveis de 1 centavo (O-14, O-24) são escolhas documentadas.

## 11. Perguntas para a Fernanda (rodada 4)

Texto de negócio, com exemplo; nomes e valores inventados. Em ordem de prioridade.

**Q-01. Preço da revisão.** Você disse que a revisão custa em geral metade da lauda. Exemplo: revisão de um texto em inglês de 10 laudas para a Construtora Alfa (empresa). A metade é de qual preço?
- ( ) Da tradução simples (R$ 20 → R$ 10 por lauda; pessoa física R$ 25 → R$ 12,50).
- ( ) Da juramentada (R$ 32 → R$ 16).
- ( ) Depende do que foi traduzido (diga como).
E em francês, a metade de R$ 27 (R$ 13,50)? ( ) Sim ( ) Outro valor: ____

**Q-02. Mínimo de R$ 180 na juramentada de francês.** Exemplo: empresa, juramentada de francês a R$ 40 por lauda.
- 2 laudas (R$ 80) passam a R$ 180. Certo? ( ) Sim ( ) Não
- 4 laudas (R$ 160): ( ) cobra R$ 160 (o mínimo só vale até 3 laudas) ( ) cobra R$ 180 (nunca menos que R$ 180)
- O consultor pode tirar esse mínimo num orçamento? ( ) Sim ( ) Não

**Q-03. Italiano ou alemão feito pela equipe.** Exemplo: tradução simples de italiano para português que a Bruna vai fazer. Hoje o sistema pede um tradutor de fora e o valor dele, e o orçamento fica "aguardando informação do fornecedor". Como deve ser?
- ( ) Uma marca "a equipe faz" no serviço: some o pedido de fornecedor e o consultor digita o preço por lauda.
- ( ) O consultor digita o valor final do serviço, sem preço por lauda.
- ( ) Deixe como está (quase sempre vai para fora).

**Q-04. Pares sem português feitos direto.** Exemplo: tradução simples de francês para inglês. Hoje o sistema faz direto (uma tradução só). Os documentos antigos diziam que só espanhol ↔ inglês é direto e os demais passam pelo português (duas traduções).
- ( ) Direto em qualquer par entre inglês, espanhol e francês.
- ( ) Direto só espanhol ↔ inglês; os outros passam pelo português.
- ( ) Depende (diga quando).

**Q-05. Prazo quando há tradutor de fora.** Exemplo: o tradutor de japonês entrega em 5 dias úteis. Hoje você escreve o prazo à mão; o sistema só mostra "o fornecedor entrega em 5 dias úteis".
- ( ) Está bom assim: eu decido o prazo.
- ( ) O sistema já sugere o prazo do tradutor + 3 dias úteis (8 dias), e eu posso mudar.
- ( ) Outra folga: ___ dias úteis.

**Q-06. Prazo do cliente quando o orçamento é aprovado dias depois.** Exemplo: orçamento feito em 01/03 com "3-4 dias úteis após a aprovação"; o cliente aprova em 10/03. O sistema conta o prazo do cliente a partir de 10/03, e não de 01/03. Certo? ( ) Sim ( ) Não (explique)

**Q-07. Número de orçamento que alguém desistiu.** Exemplo: o 34396 foi aberto por engano e descartado antes de enviar. No sistema antigo o número voltava; no novo o 34396 fica guardado como "descartado" e o próximo é o 34397.
- ( ) Pode ficar o buraco na sequência.
- ( ) O número deve voltar para ser usado no próximo orçamento.

**Q-08. Chave Pix para empresa que paga à vista.** Exemplo: a Construtora Alfa (empresa) vai pagar à vista. Hoje o e-mail pede o comprovante, mas não mostra a chave Pix (ela só aparece para pessoa física).
- ( ) Mostrar a chave Pix também para empresa à vista.
- ( ) Não mostrar; a empresa recebe os dados de outro jeito.

**Q-09. Quem pode cancelar uma aprovação feita por engano.** Exemplo: o Leonardo clica "Aprovado" no orçamento errado. Hoje ele mesmo pode cancelar enquanto a janela "Job criado" está aberta; depois disso, só você.
- ( ) Está certo.
- ( ) Só a coordenação cancela, sempre.
E se alguém já começou a traduzir (sem terminar), ainda pode voltar para orçamento? ( ) Sim ( ) Não

**Q-10. Quando o Vieira é avisado da aprovação.** Hoje o aviso "orçamento aprovado, R$ 900,00" sai quando quem aprovou fecha a janela "Job criado" respondendo às duas perguntas. ( ) Está bom ( ) Deve sair já no clique "Aprovado". Se a aprovação for cancelada depois, ele recebe outro aviso? ( ) Sim ( ) Não

**Q-11. Taxa por arquivo e urgência.** Exemplo: juramentada de inglês, 4 arquivos (taxa de R$ 48) e urgência de 20%. Hoje a urgência incide também sobre os R$ 48 (que viram R$ 57,60), como no sistema antigo. ( ) Certo ( ) A taxa por arquivo fica fora da urgência

**Q-12. Desconto maior que o valor.** Exemplo: orçamento de R$ 1.000 e alguém digita desconto de R$ 1.500. Hoje o total vira R$ 0,00 e o orçamento fica "A completar". ( ) Está bom ( ) O sistema deve recusar o desconto e avisar

**Q-13. Orçamento sem condição de pagamento.** Um orçamento completo, mas sem condição de pagamento, hoje fica "A completar" (não aparece "Pronto para envio"). ( ) Certo ( ) Deve aparecer "Pronto para envio" mesmo assim

**Q-14. Valor por arquivo com dois idiomas de destino.** Exemplo: certidão traduzida para inglês e espanhol, e o cliente pediu valor por arquivo. Hoje sai o valor por arquivo só do inglês. ( ) Somar os dois idiomas em cada arquivo ( ) Um valor por arquivo para cada idioma ( ) Nesse caso, só o total

**Para o gerente (técnicas, não vão à Fernanda):** Div-09 (usar ou retirar `palavras_por_minuto` e `folga_fornecedor_du`; a folga depende de Q-05), Div-11 (conferir o valor aprovado no servidor) e o arredondamento de 1 centavo (O-14, O-24), que pode seguir provisório sem pergunta.

## 12. Resumo dos números
89 regras auditadas: **54 claras e conferidas** (algumas com um detalhe provisório anotado entre parênteses), **20 provisórias**, **1 sem fonte** (O-73, técnica) e **14 divergentes**, das quais 5 já decididas pela Fernanda e ainda fora do sistema (O-09, O-10, O-11, O-12, O-84). Nenhuma regra de cálculo conferida por exemplo numérico deu resultado diferente do protótipo.
