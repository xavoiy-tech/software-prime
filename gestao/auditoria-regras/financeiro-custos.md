# Auditoria das regras: Financeiro e custos (T-142)

Feita em 09/12/2026 pelo planejador, sobre a main `611e287`. Só leitura: nada de código nem de `docs/` foi alterado.

**O que foi lido.** `docs/07`, `docs/06`, `docs/03`, `docs/12` (§2 Financeiro, §3, §5), `docs/14` (§1.2, §8, §17.2, §18.1.1); respostas da Fernanda em `gestao/tarefas/T-35.md` (1ª rodada 07/12; 3ª rodada e complementos 09/12); specs T-83 a T-92, T-127, T-139 e T-140; protótipo (`saldo` l. 524, `custo` l. 600, `venc` l. 608, `finSt` l. 610, `aPagar`/`vForn` l. 745-760, `duMes`/`vFinRes` l. 766-792, `fatHtml` l. 795, `CPG` l. 1409, `vencDe` l. 1425, `emitirForm` l. 1516, `finCalc`/`recPrev` l. 1584-1585, `salvaEmissao`/`salvaBaixa`/`salvaPagaForn` l. 1835-1844); `src/domain` (financeiro, financeiro-nota, financeiro-leitura, faturamento, recebimentos, estorno, cambio, custos, regrasCobranca, faixas, pagamentoFornecedor, contasAPagar, resumoFinanceiro, clientesEmAberto, arquivo, job/liberacao); migrações `20261206160000` (condições e formas), `20261208140000/140100` (banco do financeiro), `20261208180000` (liberação), `20261209100000/100100` (custos), `20261209110000/120000` (faturamento), `20261209150000/160000` (recebimentos); `src/lib/financeiro.ts` e `src/lib/arquivo.ts`.

**Estado do código na data.** Fora da main: a função de pagamento a fornecedor (T-89 B, PR #131, migração `20261209180000`, lida no ramo `origin/T-89-banco`) e as telas da liberação (T-84 C, PR #130). A T-140 (tudo em reais) está **planejada, não executada**: o código ainda tem câmbio e várias moedas. Nenhuma tela do financeiro existe ainda (T-86 C, T-87 C, T-88, T-89 C, T-90 C, T-91 C, T-92); a única tela que já lê o financeiro é o Arquivo.

**Situação.** CLARO = claro e conferido (fonte firme, código faz o que a regra diz, há teste). PROV = provisório, precisa da Fernanda. SEM FONTE = regra que entrou no código sem fonte de negócio (proteção técnica ou escolha do executor). DIV = fontes divergem entre si ou com o código.

---

## 1. Regras

### A. Condições e formas de pagamento
| # | Regra | Fonte | Código | Teste | Situação |
|---|---|---|---|---|---|
| A1 | Modos de cobrança: antecipado, nota por job, mensal; documento do cliente: nota fiscal, invoice ou "sem emissão" (o modo "fatura" virou documento invoice) | docs/07 "Condições"; docs/12 §2 e §3 #12; protótipo `CPG` l. 1409, `DOCF` l. 1411 | enum `modo_cobranca`, `condicoes_pagamento` e enum `documento_fiscal` (`20261206160000_clientes.sql` l. 10-51); `rotuloDocumento` (`financeiro-nota.ts` l. 143) | `financeiro-nota.test.ts` | CLARO |
| A2 | Condições prontas: À vista; 14, 21, 28, 30, 60, 90 dias; 30/60; 30 dias fora o mês; Faturamento mensal; Outro prazo | docs/07; protótipo `CPG` l. 1409 | carga de `condicoes_pagamento` (`20261206160000` l. 40-51) | nenhum (é carga de dado) | CLARO |
| A3 | Parcelas: 30/60 em duas parcelas de valores que variam; geralmente 30/60/90, sem entrada; o consultor registra no orçamento; nota "depende" (duas notas, ou uma com os vencimentos no corpo) | Fernanda 07/12 (T-35 resp. 7) e 09/12 (3ª rodada, item 4) | **não existe**: "30/60" vale um vencimento só, em 30 dias (`CondicaoCobranca`, `financeiro.ts` l. 16; carga `d3060` com 30); não há condição 30/60/90; `registrar_emissao` recusa 2ª nota para o mesmo job | `financeiro.test.ts` "30/60 dias entra como 30 dias" (protege o provisório antigo) | DIV |
| A4 | Formas do cliente: Transferência/Pix, Boleto, Cartão de crédito, Wire/Swift, PayPal, Dinheiro | docs/07; protótipo `FORMAS` | carga `formas_pagamento` com `uso_cliente` (`20261206160000` l. 57-64); `registrar_recebimentos` recusa forma fora do uso do cliente (`20261209160000` l. 88) | `scripts/testes-banco/recebimentos.sql` | CLARO |
| A5 | "Pix", "Transferência" e "Depósito" antigos contam como Transferência/Pix | docs/07 l. 8 | nenhum (essas três formas existem só para fornecedor). Só importa na importação dos clientes (T-126) | nenhum | CLARO (falta código, T-126) |
| A6 | Forma sugerida ao registrar recebimento | docs/12 §5 bug 19 (Pix em R$, Wire/Swift fora); T-140 R5 (sempre Transferência/Pix) | `formaPagamentoPadrao` (`financeiro-nota.ts` l. 169) ainda dá Wire/Swift fora do real e devolve o **nome** "Transferência/Pix", mas o banco recebe o **código** `transferencia_pix` | `financeiro-nota.test.ts` l. 165-168 | DIV |
| A7 | Pessoa física paga antecipado e não tem nota | docs/07 "Regras"; docs/02 | `situacaoFinanceira` trata PF como "sem emissão" (`financeiro.ts` l. 106); `registrar_emissao` recusa PF (`20261209120000` l. 100) | `financeiro.test.ts` "antecipado de pessoa física… não pede nota" | CLARO |
| A8 | Empresa estrangeira recebe invoice; a invoice sai em R$ | docs/07 l. 13; T-140 R5 e pergunta 1 | tipo `invoice`; `registrar_emissao` confere tipo × documento do job (l. 109) | `faturamento.sql` | PROV |
| A9 | Emitir nota e registrar/resolver pendência: coordenação, comercial e financeiro | docs/03 (comercial "emissão de nota", financeiro "faturar"); docs/14 §3.1; docs/07 l. 15 cita só o comercial | `PERFIS_DA_EMISSAO` (`faturamento.ts` l. 27); `registrar_emissao`/`registrar_pendencia` | `faturamento.test.ts` "coordenação, comercial e financeiro emitem"; `scripts/rls/casos/funcoes.mjs` | CLARO |

### B. Vencimento e dia útil
| # | Regra | Fonte | Código | Teste | Situação |
|---|---|---|---|---|---|
| B1 | Vencimento do cliente em dias corridos; caindo em sábado, domingo ou feriado vai ao próximo dia útil | Fernanda 07/12 (resp. 8); docs/07 "Decisões"; docs/12 §3 #11 | `vencimentoCliente` + `emDiaUtil` (`financeiro.ts` l. 51-71) | `financeiro.test.ts` (sábado, 15/11, feriado extra) | CLARO |
| B2 | **De quando conta**: da entrega (a maioria) ou da nota; marcado no cadastro do cliente ou no próprio job; "entrega" = dia da liberação ao cliente | Fernanda 07/12 (resp. 8) e 09/12 (3ª rodada, item 3) | empresa: conta **da emissão da nota** para todos (`vencimentoSugerido`, `faturamento.ts` l. 80, provisório do protótipo `emitirForm` l. 1522); PF e "sem emissão": da liberação (`vencimentoDoJob` l. 80). Não há marca no cliente nem no job (T-83 Parte C não feita). O nome da condição diz "após a **entrega** do serviço" | `faturamento.test.ts` "conta da emissão…" (protege o provisório) | DIV |
| B3 | "Fora o mês": do último dia do mês + dias (sem dias, 30) | protótipo `vencDe` l. 1425 | `vencimentoCliente` l. 69 | `financeiro.test.ts` "fora o mês…" | CLARO |
| B4 | Vencimento digitado na nota em dia não útil: vale o próximo dia útil | docs/07 "Decisões"; T-86 revisão A | `vencimentoDoJob` l. 79; `previsaoRecebimento` l. 154 | `financeiro.test.ts` "vencimento da nota digitado no sábado…" | CLARO |
| B5 | Vencimento não pode ser antes da emissão | revisão da T-86 B (proteção contra erro de ano) | só no banco (`20261209120000` l. 54); `validarEmissao` não confere | `faturamento.sql` | SEM FONTE (proteção técnica) |
| B6 | Fornecedor: dia 20 do mês seguinte, ou N dias corridos (padrão 30) da conclusão; passa ao próximo dia útil | docs/06 "Quando o fornecedor recebe"; protótipo `venc` l. 608; Fernanda 07/12 (resp. 8, "vale para tradutores") | `vencimentoFornecedor` (`pagamentoFornecedor.ts` l. 30-51) | `pagamentoFornecedor.test.ts` | CLARO |
| B7 | Fornecedor "mediante aprovação", "outro", "antecipado", "combinado": vence no dia da conclusão | protótipo `venc` l. 608; T-89 pergunta 2 | `vencimentoNoCalendario` l. 50 | `pagamentoFornecedor.test.ts` "aprovação, outro…" | PROV |

### C. Situação financeira do job (`finSt`)
| # | Regra | Fonte | Código | Teste | Situação |
|---|---|---|---|---|---|
| C1 | Situações: Em produção, Aguardando pagamento, A faturar, A receber, Vencido, Pago | docs/07 "Situação"; protótipo `finSt` l. 610 | `situacaoFinanceira` (`financeiro.ts` l. 101-115) | `financeiro.test.ts` bloco `situacaoFinanceira` | CLARO |
| C2 | Saldo = total − recebimentos em vigor, nunca negativo | docs/07; protótipo `saldo` l. 524 | `saldoDoJob` l. 44 | `financeiro.test.ts` bloco `saldoDoJob` | CLARO |
| C3 | Pago a mais: saldo zero, sem crédito para o próximo job | T-87 R10 (o protótipo não confere) | `saldoDoJob`; `clientesEmAberto.ts` | "pagamento acima do total dá saldo 0"; "pago a mais não vira crédito" | PROV |
| C4 | Trabalho sem cobrança (valor zero): vira job, não tem situação, nunca entra em A faturar, entregue vai ao Arquivo | Fernanda 07/12 (resp. 12) e 09/12 (item 8); docs/07 "Arquivo"; docs/12 §5 bug 20 | `situacaoFinanceira` l. 103; `jobEstaNoArquivo` l. 126; `registrar_emissao` l. 106 | "valor zero (cortesia) não tem situação"; "valor zero liberado vai para o Arquivo" | CLARO |
| C5 | Empresa que pagou antes da nota (ou nota paga e depois estornada) fica em "A faturar" até a nota, não em "Pago" | T-86 R1/R7 e revisão do PR #105; o protótipo mostraria "Pago" | `situacaoFinanceira` l. 108-109 | "PJ que pagou antes da nota…"; "nota paga e depois estornada volta a A faturar" | PROV |
| C6 | Empresa que paga adiantado: a nota sai quando o dinheiro entra (entra em A faturar no 1º recebimento, mesmo antes da liberação) | Fernanda 07/12 (resp. 10); docs/07; docs/12 §5 bug 21 | `situacaoFinanceira` l. 108; `registrar_emissao` l. 112-115 | "antecipado PJ com recebimento parcial ou total e sem nota = A faturar" | CLARO |
| C7 | Adiantado pago **em parte** já pede a nota pelo valor cheio e aparece em "Antecipados" e em "A faturar" | T-86 D1 e revisão 3 (interpretação) | `situacaoFinanceira`; `antecipadoComSaldo` (`recebimentos.ts` l. 205) | `recebimentos.test.ts` "pago em parte e sem nota…" | PROV |
| C8 | Pessoa física e "sem emissão": vencimento conta da liberação; não liberado = Em produção | protótipo `finSt` l. 610 (`vencDe(entregueEm)`) | `vencimentoDoJob` l. 80 | "pessoa física liberada sem nota, 30 dias…" | CLARO |
| C9 | Vencido só no dia seguinte ao vencimento; nota sem vencimento fica "A receber" | protótipo `dias(v)<0` | `vencidoOuAReceber` l. 86 | "com nota: vence hoje = A receber, ontem = Vencido, sem data = A receber" | CLARO |
| C10 | Stand by não muda a situação financeira | T-49 pergunta 6 (provisório) | comentário l. 99 | `faturamento.test.ts` "stand by não muda nada" | PROV |

### D. A faturar, nota, invoice e pendência
| # | Regra | Fonte | Código | Teste | Situação |
|---|---|---|---|---|---|
| D1 | A faturar = empresa, com nota ou invoice, valor > 0, sem nota em vigor, liberado (ou adiantado com pagamento) | docs/07; T-86 R1 | `listasAFaturar` (`faturamento.ts` l. 51); `registrar_emissao` l. 98-118 | `faturamento.test.ts` "ficam fora…"; `faturamento.sql` | CLARO |
| D2 | Duas listas: "Nota mensal, por cliente e mês de entrega" e "Nota ou fatura por job" | protótipo `fatHtml` l. 795-797 | `agruparNotaMensal` (`financeiro-nota.ts` l. 73), mês da liberação | "mensal agrupa por cliente e mês da liberação" | CLARO |
| D3 | Cada job entra na nota pelo **valor cheio**; um job só tem uma nota em vigor | T-86 R4 (provisório 1); protótipo usa o **saldo** (`fatHtml` l. 797); Fernanda 09/12: com parcelas pode haver **duas notas** | `listasAFaturar` l. 58; `valoresDaNota` l. 133; `registrar_emissao` recusa job com nota em vigor (l. 89-95) | "A faturar soma o valor do job, não o saldo" | DIV |
| D4 | Número da nota obrigatório; não repete entre as não estornadas do mesmo tipo (comparado como texto: "0123" e "123" passam como diferentes) | protótipo l. 1837 (obrigatório); T-83 D10 (único: provisório 3) | `validarEmissao` l. 113; índice parcial e `registrar_emissao` l. 122 | `faturamento.sql` | PROV (só a unicidade) |
| D5 | Uma nota: um cliente, uma moeda, um tipo (nota ou invoice conforme o job) | T-83 §4; T-86 B | `validarEmissao`; `registrar_emissao` l. 77-111; gatilho `documento_fiscal_jobs_valida` | `faturamento.test.ts`; `faturamento.sql` | CLARO |
| D6 | Pendência (pedido de compra, dados do cliente, aprovação da medição, outro + detalhe) impede registrar a emissão até "Pendência resolvida" | docs/12 §2; docs/07 l. 14; protótipo l. 1413, 1835-1837 | `textoPendencia` (`financeiro-nota.ts` l. 156); índice único parcial; `registrar_emissao` l. 74 | `faturamento.test.ts`; `faturamento.sql` | CLARO |
| D7 | Nova pendência no mesmo job substitui a anterior | protótipo l. 1835 (sobrescreve); T-86 D2 | `registrar_pendencia` | `faturamento.sql` | PROV |
| D8 | Descrição sugerida da nota (serviço, documentos, idiomas, jobs, pedido de compra) | protótipo `descNF` l. 1416; docs/12 §2 | `descricaoNota` (`financeiro-nota.ts` l. 44) | `financeiro-nota.test.ts` | CLARO |
| D9 | PDF da nota só em PDF, até 10 MB (o protótipo aceitava foto) | T-83 §6; T-86 R12 | bucket `notas` (`20261208140100`) | casos de bucket | PROV |
| D10 | Nota registrada por quem não é do financeiro avisa o financeiro ("Nota N emitida · vencimento") | protótipo l. 1838 | `registrar_emissao` l. 151-162 | `faturamento.sql` | CLARO |
| D11 | Estornar nota: o job volta a "A faturar" | Fernanda 07/12 (resp. 11); T-86 R7 | `notaDoJob` (`financeiro-leitura.ts` l. 121); `estornar_nota` | `financeiro-leitura.test.ts` "nota estornada: null…" | CLARO |
| D12 | Lançamento com erro (inclusive vencimento da nota) não se edita: estorna e lança de novo | T-83 D4 (provisório 2) | gatilhos `documentos_fiscais_protege`, `recebimentos_valida` | `financeiro.sql` | PROV |

### E. Recebimentos
| # | Regra | Fonte | Código | Teste | Situação |
|---|---|---|---|---|---|
| E1 | "Registrar pagamento" (parcial, um job) e "Dar baixa" (integral do grupo: um recebimento por job com saldo; pula saldo zero) | protótipo `baixaForm` l. 1525, `salvaBaixa` l. 1839-1840 | `validarRecebimento`, `baixaIntegral` (`recebimentos.ts` l. 104, 151); `registrar_recebimentos` | `recebimentos.test.ts`; `recebimentos.sql` | CLARO |
| E2 | Recebimento só com valor maior que zero | protótipo l. 1840; T-83 R14 | `lerValor` l. 80; banco l. 68 | "valor vazio, zero e negativo são recusados" | CLARO |
| E3 | Data de recebimento e de pagamento a fornecedor não pode ser no futuro | revisões T-87 B e T-89 B (proteção) | só no banco (`20261209160000` l. 82; `20261209180000` l. 101, fora da main); `validarRecebimento` não confere | `recebimentos.sql` | SEM FONTE (proteção técnica) |
| E4 | Registrar e estornar recebimento: coordenação e financeiro; o comercial só vê | docs/03; T-83 §5; T-87 R5 (pergunta 4) | `PERFIS_DO_RECEBIMENTO` l. 37; banco 42501 | `recebimentos.test.ts`; casos de permissão | PROV (parte do comercial) |
| E5 | Aviso "Pagamento recebido: emitir nota" ao comercial: empresa adiantada com nota/invoice, valor > 0, sem nota; um aviso por job | T-35 Impacto linha 10; docs/12 §5 bug 21 | `avisoNoRecebimento` l. 333; `registrar_recebimentos` l. 166 | `recebimentos.test.ts` (6 casos); `recebimentos.sql` | CLARO |
| E6 | Filtros Antecipados, A faturar, A receber, Vencidos, Pagos (100 mais recentes); A receber agrupado por cliente + nota; indicadores com destaque do vencido | protótipo `vFin` l. 799-813; docs/07 "Telas" | `FILTROS_DO_RECEBER`, `filtrarFinanceiroCliente`, `gruposDoReceber`, `indicadoresDoReceber` | `recebimentos.test.ts` | CLARO |
| E7 | Comprovante do cliente fica no job; o comercial também anexa; PDF, PNG ou JPEG | protótipo `finForm` l. 1596; T-83 R8 (provisório 4) | bucket `comprovantes-recebimento`; `jobs.comprovante_path` | casos de bucket | PROV |
| E8 | Job cancelado ou com aprovação desfeita não recebe pagamento (estorno continua permitido). Cancelar job que já recebeu: sem regra | decisão do executor aceita na revisão da T-87 B | `registrar_recebimentos` l. 97-100; `src/lib/financeiro.ts` filtra cancelados | `recebimentos.sql` | SEM FONTE |

### F. Estorno
| # | Regra | Fonte | Código | Teste | Situação |
|---|---|---|---|---|---|
| F1 | Estornar recebimento, nota e pagamento a tradutor: coordenação e financeiro, com motivo; nada se apaga, deixa de valer | Fernanda 07/12 (resp. 11); docs/03, docs/07 | `estorno.ts`; colunas `estornado_*` (T-83 D3); `estornar_nota`, `estornar_recebimento`, `estornar_pagamento_fornecedor` | `estorno.test.ts`; `financeiro.sql` | CLARO |

### G. Custos de fornecedor por parte
| # | Regra | Fonte | Código | Teste | Situação |
|---|---|---|---|---|---|
| G1 | Custo só de executor externo; equipe interna não tem custo por job | docs/07 "etapas externas"; protótipo `custo` l. 600; Fernanda 09/12 (item 5: equipe é assalariada; T-127 sem objeto) | `custoDaParte` l. 138 (`custos.ts`) | "equipe interna e parte sem executor não têm custo" | CLARO |
| G2 | Um custo por parte (partes de fornecedores diferentes separadas) | docs/12 §5 bug 5 | `custos.parte_id` único (`20261208140000`) | `financeiro.sql` | CLARO |
| G3 | Ordem: valor informado à mão → valor da cotação (se o executor é o fornecedor cotado) → regra de cobrança vigente na data da conclusão | D-07 (docs/14 §18.1.1); docs/06 "custo manual tem prioridade" | `custoDaParte` l. 136-158 | `custos.test.ts` | CLARO |
| G4 | Regras: lauda = palavras ÷ palavras por lauda × valor; palavra; fixo; página com faixas (digital/físico); "informado pelo tradutor" = sem valor | docs/06 "Regras de cobrança"; protótipo l. 601-606 | `custoPorRegra` (`regrasCobranca.ts` l. 78); `valorPorFaixas` | `regrasCobranca.test.ts`, `custos.test.ts`, `faixas.test.ts` | CLARO |
| G5 | Vale a regra mais específica (etapa e direção > etapa > direção > qualquer); direção pelo par (português → estrangeiro = versão) | protótipo l. 601; docs/06 | `escolherRegra` l. 113; `direcaoDoPar` l. 69 | "a regra mais específica vence a genérica…" | CLARO |
| G6 | Palavras da parte: as contadas; sem elas, as previstas **da parte** | T-85 R4 e revisão (corrige o protótipo, que usava o total do item) | `custoPelaRegra` l. 126 | "sem palavras contadas, usa as previstas" | CLARO |
| G7 | Correção ao tradutor custa zero | docs/05 l. 48; docs/12 §2 "Correções" | `custoDaParte` l. 142 | "correção ao tradutor custa zero, mesmo com cotação" | CLARO |
| G8 | Assinatura grátis quando o mesmo juramentado traduziu **o mesmo documento** | docs/06 (Júnia); docs/12 §5 bug 6 (leitura do planejador, não perguntada) | `traduziuOItem` l. 108 | "assinatura de quem traduziu o mesmo item é gratuita…" | PROV |
| G9 | Serviço cotado dividido em partes: a coordenação informa o valor à mão | T-85 D1 | `custoDaParte` l. 153 | "etapa dividida não usa a cotação" | PROV |
| G10 | Tradutor trocado antes do pagamento: o custo passa ao novo; o valor digitado para o anterior é apagado | T-85 R12/D2; docs/14 §1.10 G | `manualDoFornecedor` l. 96; gatilho de `job_etapa_partes` (`20261209100000`) | "valor informado para outro fornecedor é ignorado"; `custos.sql` | PROV |
| G11 | Custo à mão: coordenação e financeiro; zero vale; lido com vírgula | D-07; docs/14 §3.1; docs/12 §5 bug 1 | `lerCustoManual` l. 206; `PERFIS_DO_CUSTO`; `informar_custo` | `custos.test.ts`; `custos.sql` | CLARO |
| G12 | Custo pago congela: mudar a regra não muda; parte paga não troca de executor, não se remove nem se reabre | docs/12 §5 bugs 3 e 4 | `custoDaParte` l. 137; `custos_valida`; gatilhos da T-85 B | "pago não muda com regra nova…"; `custos.sql` | CLARO |
| G13 | Interpretação e apostilamento: depois do "Realizado", custo = valor do orçamento (intérprete ou cotação do destino) | Fernanda 07/12 (resp. 14); docs/05 item 5; docs/07 | `custoDoRealizado` l. 171 | "antes do Realizado não há custo"; "depois, vale o valor do orçamento" | CLARO |
| G14 | Transcrição de idioma raro cotada: a cotação paga a revisão e a transcrição vai pela regra do tradutor (pode somar as duas) | D-07; revisão da T-85 A | `etapaPagaPelaCotacao` l. 102 | "na revisão e na transcrição, a cotação vale para a REV" | PROV |

### H. Contas a pagar e pagamento ao externo
| # | Regra | Fonte | Código | Teste | Situação |
|---|---|---|---|---|---|
| H1 | A pagar = trabalhos de externos concluídos (e interpretação/apostilamento realizados), sem pagamento em vigor, valor diferente de zero | protótipo `aPagar` l. 745; T-89 R1 | `itensAPagar` (`contasAPagar.ts` l. 62) | `contasAPagar.test.ts` | CLARO |
| H2 | "Sem valor calculado": lista à parte, com o aviso para informar o custo ou cadastrar a regra | docs/07; protótipo l. 753 | `semValorCalculado` l. 72 | "concluído sem valor vai só para sem valor calculado" | CLARO |
| H3 | Grupos por fornecedor e vencimento, do mais antigo para o mais novo | protótipo `vForn` l. 748 | `agruparAPagar` l. 93 | `contasAPagar.test.ts` | CLARO |
| H4 | Indicadores: A pagar (concluído), Vencido (vencimento antes de hoje), Previsto (em produção) | protótipo l. 760 | `indicadoresAPagar` l. 124; `previstosEmProducao` l. 77 | "vencido ontem conta; o que vence hoje não" | CLARO |
| H5 | Dar baixa: só a data; a forma vem do cadastro do tradutor; sem comprovante | protótipo l. 1842-1844; T-83 R11 (provisório 5) | `registrar_pagamento_fornecedor` (`20261209180000`, PR #131, fora da main) | `pagamentos-fornecedores.sql` (no PR) | PROV |
| H6 | "Pagos": o valor gravado no pagamento, nunca recalculado; 150 mais recentes | docs/12 §5 bug 4; protótipo l. 755 | `pagos` l. 191 | "mais recentes primeiro, sem os estornados, com o valor gravado" | CLARO |
| H7 | "Custo por job": valor do job, custo externo, % de custo | protótipo l. 757-758 | `custoPorJob` l. 258 | "job de R$ 1.000,00 com custo de R$ 250,00: 25%" | CLARO |
| H8 | Estornar pagamento: os serviços voltam a "a pagar" | Fernanda 07/12 (resp. 11); T-83 D7 | `custoEstaPago` (`financeiro-leitura.ts` l. 148); `estornar_pagamento_fornecedor` | `financeiro-leitura.test.ts`; `financeiro.sql` | CLARO |

### I. Financeiro do job: imposto, margem, previsão
| # | Regra | Fonte | Código | Teste | Situação |
|---|---|---|---|---|---|
| I1 | Imposto % por job; vazio = padrão de Configurações; imposto arredondado ao centavo; líquido = bruto − imposto | docs/12 §2 "Impostos e margem"; protótipo `finCalc` l. 1584. O tema "imposto do job" foi adiado na T-35 (l. 62) e nunca perguntado | `impostoEfetivoPct`, `calcularValoresDoJob` (`financeiro.ts` l. 168, 186); `configuracao_empresa.imposto_padrao_pct`; `jobs.imposto_pct` ainda não existe (T-88) | "6,5% sobre R$ 1.234,57 dá R$ 80,25" | PROV |
| I2 | Mudar o imposto de um job **não** muda o padrão da empresa (o protótipo mudava) | T-88 R2 (pergunta 2) | a construir (T-88) | nenhum | PROV |
| I3 | Margem = líquido − custos com fornecedores, em reais | docs/12 §2; protótipo `finCalc`; docs/07 "Decisões" | `calcularValoresDoJob` l. 186 | "margem com custos na mesma moeda" | CLARO |
| I4 | Previsão de recebimento: a digitada > vencimento da nota > aprovação (adiantado) > condição contada do prazo (mensal: fim do mês + dias, 30 sem dias); só grava se for diferente da automática | protótipo `recPrev` l. 1585, `finSync` l. 1601 | `previsaoRecebimento`, `previsaoParaGravar` (`financeiro.ts` l. 151, 163) | `financeiro.test.ts` bloco `previsaoRecebimento` | CLARO |
| I5 | Botões "Nota individual / Cliente mensal" por job | protótipo `finFat` l. 1593 | a construir (`jobs.faturamento_mensal`, T-88 D1) | nenhum | PROV |
| I6 | Comercial abre o financeiro do job, mas não vê custos nem margem | docs/03 (comercial: "financeiro do job"); banco: só coordenação e financeiro leem custos (T-83 §5) | políticas de `custos` (`20261208140000`); tela a construir | casos de permissão | PROV |

### J. Resumo, projeção e meta
| # | Regra | Fonte | Código | Teste | Situação |
|---|---|---|---|---|---|
| J1 | Meta do mês em reais, gravada pela coordenação e pelo financeiro; o comercial não vê | docs/12 §2 "Meta mensal"; T-83 R10 (provisório 6) | `metas_mensais` (grants em `20261208140000`); `lerMeta` (teto de R$ 1 bilhão, técnico) | `resumoFinanceiro.test.ts`; `financeiro.sql` | PROV |
| J2 | Projeção: dias úteis do mês com feriados (mês atual até hoje, inclusive); meta diária = meta ÷ dias úteis; meta do período = meta × dias passados ÷ dias do mês; diferença | protótipo `duMes` l. 766, `vFinRes` l. 775-787 | `diasUteisDoMes`, `projecaoDoMes` (`resumoFinanceiro.ts` l. 69, 141) | `resumoFinanceiro.test.ts` | CLARO |
| J3 | O que é "Realizado" na projeção | protótipo: soma do **aprovado** no mês (`vFinRes` l. 773); docs/07 "Telas": "projeção do que entra (a receber) e do que sai (a pagar)" | `projecaoDoMes` recebe o realizado de quem chama (tela T-90 C ainda não feita) | nenhum | DIV |
| J4 | Orçado conta pelo dia em que o orçamento foi recebido (na falta, criado), sem "A completar" e sem cancelados | protótipo (só com `recebidoEm`); T-90 D2 e pergunta 2 | `orcamentosContados` l. 188 | "usa o dia do recebimento e, na falta, o da criação" | PROV |
| J5 | Aprovado = jobs sem aprovação desfeita e sem cancelamento, pelo dia da aprovação; valor zero conta como aprovação de R$ 0,00 | T-90 R6; protótipo | `jobsAprovados` l. 194 | "job desfeito e cancelado não contam"; "valor zero conta…" | CLARO |
| J6 | Tabela mensal do ano (atual e dois anteriores): orçamentos nº e R$, aprovações nº, % nº, R$, % R$, margem R$ e % | protótipo l. 788-792 | `tabelaMensal`, `anosDoFiltro` | `resumoFinanceiro.test.ts` | CLARO |

### K. Em aberto por cliente
| # | Regra | Fonte | Código | Teste | Situação |
|---|---|---|---|---|---|
| K1 | Em aberto = soma do saldo dos jobs ativos do cliente; pago a mais num job não abate outro | protótipo `vCli` l. 824, `saldo` l. 524 | `emAbertoPorCliente` (`clientesEmAberto.ts` l. 40) | `clientesEmAberto.test.ts` | CLARO |
| K2 | Inclui os jobs ainda em produção (não entregues) | protótipo l. 524; T-91 pergunta 1 | idem | sem caso próprio | PROV |

### L. Valor mínimo
| # | Regra | Fonte | Código | Teste | Situação |
|---|---|---|---|---|---|
| L1 | Mínimo do cliente: aplicado antes do desconto, dispensável, congelado na aprovação; o financeiro usa o valor congelado do job | docs/04; docs/12 §2 | `minimoVigente` (`orcamento/total.ts` l. 130); cópia congelada lida por `src/lib/financeiro.ts` | `orcamento/total.test.ts` | CLARO |
| L2 | Mínimo de R$ 180,00 até 3 laudas na juramentada em francês | Fernanda 09/12 (complementos) | não existe (T-123 parte 2, bloqueada pela pergunta 2 da T-123) | nenhum | PROV |

### M. Dinheiro e moeda
| # | Regra | Fonte | Código | Teste | Situação |
|---|---|---|---|---|---|
| M1 | Valores em centavos inteiros; preço unitário com 4 casas; banco `numeric(14,2)`/`(14,4)`; meio centavo para cima | AGENTS.md regra 3; docs/14 §1.2; docs/12 §5 bug 1 | `dinheiro.ts` (`lerDecimalBR`, `dividirArredondando`, `aplicarPercentual`) | `dinheiro.test.ts` | CLARO |
| M2 | Valor sempre com a sua moeda; moedas nunca se somam | AGENTS.md regra 3; docs/12 §5 bug 2 | `somarValores`, `somarPorMoeda` | `financeiro.test.ts` bloco "somas por moeda" | CLARO |
| M3 | **Tudo em reais**: nenhuma moeda estrangeira, sem cotação do dia | decisão do desenvolvedor 09/12 (T-140); contraria a resposta 6 da Fernanda (07/12: tradutores às vezes em € e CA$, raros clientes em US$) | o código ainda é de várias moedas: `cambio.ts`; cotação em `validarRecebimento` (l. 113) e `validarBaixaFornecedor` (l. 155); margem nula com custo em outra moeda (`financeiro.ts` l. 178); nota mensal separada por moeda (`faturamento.ts` l. 63); `outrasMoedas` no resumo; banco aceita € e CA$ com cotação em `recebimentos` e `informar_custo(p_moeda)`. Só a T-89 B (fora da main) já recusa o que não é real | `cambio.test.ts`, `recebimentos.test.ts`, `contasAPagar.test.ts` (protegem o que vai sair) | DIV |

### N. Permissões
| # | Regra | Fonte | Código | Teste | Situação |
|---|---|---|---|---|---|
| N1 | Notas, recebimentos e pendências: leem coordenação, comercial e financeiro; executor não lê nada do financeiro | docs/14 §3.1; docs/03 | RLS de `20261208140000` | `scripts/rls/casos/tabelas.mjs`; `financeiro.sql` | CLARO |
| N2 | Custos, pagamentos a fornecedor e metas: só coordenação e financeiro | docs/14 §3.1; T-83 §5 | idem | idem | CLARO |
| N3 | Gravação só pelas funções, que conferem o perfil; ninguém apaga | docs/14 §1.8 e §8; AGENTS.md regras 5 e 7 | funções `security definer` das T-84 a T-89 | `scripts/rls/casos/funcoes.mjs` | CLARO |

### O. Ligações com liberação e Arquivo
| # | Regra | Fonte | Código | Teste | Situação |
|---|---|---|---|---|---|
| O1 | Arquivo = liberados com situação diferente de "A faturar" (e os de valor zero) | docs/07 "Arquivo"; protótipo `arqJob` l. 677 | `jobEstaNoArquivo` (`financeiro.ts` l. 123); `jobConcluidoDaLista` (`arquivo.ts` l. 145) | `financeiro.test.ts` bloco "Arquivo e Liberados"; `arquivo.test.ts` | CLARO |
| O2 | Aviso na liberação: empresa com nota/invoice, fora do adiantado e sem nota → "emitir nota fiscal/invoice"; mensal → "entra na nota do mês"; nada para PF, "sem emissão", adiantado, valor zero ou nota já emitida | docs/05 "Liberação" 3; docs/12 §5 bugs 12 e 21 | `avisoNaLiberacao` (`job/liberacao.ts` l. 145); `liberar_job` (`20261208180000`) | `job/liberacao.test.ts`; `liberacao.sql` | CLARO |
| O3 | Desfazer a aprovação é recusado com nota ou recebimento em vigor ou custo pago | T-83 §14; protótipo l. 991 | `desfazer_aprovacao` (`20261208180000`) | `liberacao.sql` | CLARO |
| O4 | Ao aprovar, o financeiro recebe aviso com o valor | docs/04 "Aprovação" 5 | `confirmar_job_criado` (`20261206230100` l. 466-473) | `aprovacao.sql` | CLARO |

### P. Previsão de entradas e saídas
| # | Regra | Fonte | Código | Teste | Situação |
|---|---|---|---|---|---|
| P1 | Previsão de entradas e saídas desde o começo | Fernanda 07/12 (resp. 21); docs/07 "Decisões" | nada (T-92 com spec vazia; depende das parcelas, A3) | nenhum | PROV (regra ainda não escrita) |

---

## 2. Conferência por amostragem (rodada no código, 09/12/2026)
Script descartável fora do projeto, chamando as funções de `src/domain` com o calendário de feriados nacionais.

| Caso | Esperado pela regra | Código deu | Bate? |
|---|---|---|---|
| Cliente, 30 dias a partir de 05/12/2026 | 04/01/2027 (segunda) | 04/01/2027 | sim |
| 30 dias a partir de 15/10/2026 (cai no sábado 14/11) | segunda 16/11 | 16/11/2026 | sim |
| 30 dias a partir de 21/10/2026 (cai em 20/11, feriado) | 23/11 | 23/11/2026 | sim |
| "30 dias fora o mês", emissão 10/11/2026 | 30/11 + 30 = 30/12/2026 | 30/12/2026 | sim |
| "30/60", emissão 01/12/2026 | Fernanda: duas parcelas (30 e 60 dias) | um vencimento só, 31/12/2026 | **não** (A3) |
| Nota com vencimento digitado no sábado 09/01/2027 | só vence depois da segunda 11/01 | seg 11/01 "A receber"; ter 12/01 "Vencido" | sim |
| Tradutor "dia 20 do mês seguinte", concluiu 18/12/2026 | 20/01/2027 | 20/01/2027 | sim |
| Tradutor 30 dias, concluiu 21/10/2026 (cai em 20/11, feriado) | 23/11 | 23/11/2026 | sim |
| Tradutor "dia 20", concluiu em maio (20/06/2026 é sábado) | 22/06 | 22/06/2026 | sim |
| Tradutor "mediante aprovação", concluiu no sábado 05/12 | segunda 07/12 | 07/12/2026 | sim |
| Empresa, nota por job, não liberada | Em produção | Em produção | sim |
| Empresa, nota por job, liberada, sem nota | A faturar | A faturar | sim |
| Empresa, liberada, pagou tudo antes da nota | A faturar (T-86) | A faturar | sim (o protótipo diria "Pago": C5) |
| Empresa adiantada, sem pagamento | Aguardando pagamento | Aguardando pagamento | sim |
| Empresa adiantada, pagou 40%, sem nota | A faturar (e em Antecipados) | A faturar | sim (C7) |
| Pessoa física adiantada, liberada, sem pagamento | Aguardando pagamento | Aguardando pagamento | sim |
| Pessoa física 30 dias, liberada 01/12, hoje 09/12 | A receber | A receber | sim |
| Job de R$ 0,00 liberado | sem situação, no Arquivo | sem situação, no Arquivo | sim |
| Pagamento de R$ 1.200 num job de R$ 1.000 | saldo R$ 0,00 | 0 | sim |
| R$ 1.000,00 com 6% e custo R$ 300,00 | imposto R$ 60,00; líquido R$ 940,00; margem R$ 640,00 | 60,00 / 940,00 / 640,00 | sim |
| R$ 1.234,57 com 6,5% | imposto R$ 80,25 | 80,25 | sim |
| Previsão, cliente mensal, prazo 10/12/2026 | 31/12 + 30 = 30/01/2027 (sábado) → 01/02 | 01/02/2027 | sim |
| Dias úteis de novembro/2026 | 21 − 2 (dias 2 e 20; o 15 é domingo) = 19 | 19 | sim |
| Dias úteis de dezembro/2026 até 09/12 | 22 no mês (Natal sexta), 7 passados | 22 / 7 | sim |
| Meta R$ 125.000, 21 dias úteis, 10 passados, realizado R$ 50.000 | diária R$ 5.952,38; período R$ 59.523,81; diferença −R$ 9.523,81 | 5.952,38 / 59.523,81 / −9.523,81 | sim |
| 1.800 palavras a R$ 30,00 a lauda de 180 | R$ 300,00 | 300,00 | sim |
| Faixas "1:12 · 3:15 · +3 até 10 · +2" com 1, 2, 3, 4, 5, 10, 12 páginas | 12, 15, 15, 18, 21, 36, 40 (docs/12 §4, Jeferson) | 12, 15, 15, 18, 21, 36, 40 | sim |
| Em aberto: job R$ 1.000 com R$ 400 pagos + job R$ 500 pago a mais + job cancelado R$ 700 | R$ 600,00 | R$ 600,00 | sim |
| Custo por job: R$ 1.000 com custo R$ 250 | 25% | 25,00% | sim |
| Custo por job com um tradutor "a informar" | aviso de que falta custo | custo R$ 0,00 e 0%, com `aInformar = 1` | parcial (a tela precisa avisar: herança da T-89 C) |

---

## 3. Divergências
1. **De quando conta o vencimento (B2).** A Fernanda disse em 09/12 que a maioria conta da entrega (liberação), marcada no cadastro do cliente ou no job. O código conta da emissão da nota para toda empresa; o nome da própria condição diz "após a entrega do serviço"; o protótipo também contava da emissão. Até a T-83 Parte C, o vencimento sugerido sai alguns dias mais tarde que o combinado para a maioria dos clientes.
2. **Parcelas (A3, D3).** Resposta de 09/12: consultor registra no orçamento; 30/60/90; às vezes duas notas. Código: 30/60 é um vencimento em 30 dias; não existe 30/60/90; o banco recusa a segunda nota do mesmo job; cada nota leva o valor cheio do job.
3. **Moeda (M3, A6, A8).** Decisão do desenvolvedor de 09/12 (tudo em reais) × código e banco ainda com cotação do dia, euro e dólar canadense × `docs/07` (l. 13, 46-47) e `docs/14` (§1.2, §8, §17.2) × resposta 6 da Fernanda (07/12). A T-140 resolve código e docs; falta a Fernanda confirmar (T-140, perguntas 1 e 2).
4. **Forma sugerida (A6).** `formaPagamentoPadrao` devolve o nome "Transferência/Pix", o banco espera o código `transferencia_pix`; e ainda sugere Wire/Swift fora do real.
5. **Custo da equipe interna.** `docs/07` l. 53 e `docs/14` §17.3 ainda dizem "custo do trabalho da equipe interna desde o começo"; a Fernanda respondeu em 09/12 que não há custo por job (T-127 encerrada sem objeto). `docs/07` "Em aberto (2ª rodada)" também já foi respondido e precisa ser atualizado.
6. **Resumo e projeção (J3).** `docs/07` fala em "projeção do que entra e do que sai"; o protótipo mostra meta × aprovado do mês. A T-90 seguiu o protótipo; a previsão de caixa é a T-92, sem regra escrita.
7. **Deliberadas, com fonte, contra o protótipo:** valor a faturar = valor cheio e não o saldo (D3); empresa que pagou antes da nota fica "A faturar" e não "Pago" (C5); imposto do job não muda o padrão (I2); "Pagos" do fornecedor com valor gravado (H6, bug 4); palavras previstas da parte e não do item (G6); "% custo" com 2 casas (o protótipo mostra 1).
8. **Domínio × banco.** "Vencimento antes da emissão" (B5) e "data no futuro" (E3) só o banco recusa; as telas vão receber a mensagem do banco em vez de mostrar o erro antes de gravar.
9. **Lacuna: cancelar job que já recebeu (E8).** Nenhuma regra; a leitura do financeiro ignora jobs cancelados, então um adiantamento recebido some das listas e dos totais (revisão da T-87 B, a tratar na T-77).
10. **Fora da main.** T-89 B (pagamento a fornecedor) e T-84 C (telas da liberação) estão em PR; H5 e parte de E3 foram lidas no ramo.

## 4. O que as telas ainda não construídas vão herdar
| Tela | Decisões provisórias ou divergentes que entram com ela |
|---|---|
| **T-86 C** (A faturar e emissão) | vencimento sugerido conta da emissão (B2, DIV); uma nota por job, pelo valor cheio (D3, DIV com parcelas); 30/60 com um vencimento (A3); número único comparado como texto (D4); só PDF (D9); nova pendência substitui (D7); nota mensal separada por moeda (M3, sai com a T-140); "vencimento antes da emissão" só no banco (B5); emissão também pelo comercial (A9) |
| **T-87 C** (recebimentos e aba Financeiro) | cotação do dia na janela (M3: a T-140 manda não pedir); forma sugerida por nome e Wire/Swift (A6); data futura só no banco (E3); comercial só vê (E4); pago a mais sem crédito (C3); empresa paga antes da nota em "A faturar" (C5); adiantado parcial nas duas listas (C7); comprovante no job, PDF/PNG/JPEG (E7); job cancelado com dinheiro some (E8); a leitura de todos os jobs pode ficar lenta com o histórico (revisão T-87 B) |
| **T-88** (Financeiro do job) | imposto por job com padrão de Configurações (I1) e sem mudar o padrão (I2), tema nunca perguntado à Fernanda; "Nota individual / Cliente mensal" por job (I5); comercial sem custos nem margem (I6); margem incompleta com custo "a informar"; a margem soma também os custos previstos de partes não concluídas, como o protótipo (`finCalc` conta todos os processos externos): confirmar ao construir; previsão a partir do prazo (I4) |
| **T-89 C** (contas a pagar) | "mediante aprovação" e "outro" vencem no dia da conclusão (B7); baixa sem comprovante e com a forma do cadastro (H5); "% custo" mostra 0% quando falta custo (H7: precisa aviso); custo só oferecido em parte concluída (revisão T-85 B, item 4); troca de tradutor apaga o valor digitado (G10); cotação dividida e assinatura do mesmo documento (G9, G8); sem cotação do dia (M3) |
| **T-90 C** (resumo e projeção) | "Realizado" = aprovado do mês (J3, DIV); orçado pelo dia em que foi recebido/criado (J4); meta só coordenação e financeiro (J1); avisos de "outra moeda" (M3, saem com a T-140); margem sem custo interno (G1, já confirmado) |
| T-91 C (em aberto) | inclui jobs em produção (K2) |
| T-92 (previsão de caixa) | sem regra escrita; depende das parcelas (A3) e da base do vencimento (B2) |
| T-84 C (liberação, em PR) | "clientes da coordenadora" = jobs em que ela é a consultora; reabrir: coordenação e comercial; liberar job em stand by é permitido |

## 5. Perguntas para a Fernanda (ordem: quanto destravam)

**1. De quando conta o prazo de pagamento do cliente**
Você contou que a maioria conta da entrega e alguns da nota, e que isso fica marcado no cadastro do cliente ou no próprio job.
Exemplo: serviço entregue em 08/03, nota emitida em 11/03, condição "30 dias". Da entrega, vence em 07/04; da nota, em 10/04.
- Como fica: ( ) o cadastro do cliente diz "conta da entrega" ou "conta da nota" e, num job, dá para trocar; ( ) só no cadastro; ( ) só no job.
- Quando o cliente não tem nada marcado, vale: ( ) da entrega; ( ) da nota.
- E no "30 dias fora o mês": conta do fim do mês da ( ) entrega ( ) nota?
Destrava: o vencimento sugerido na emissão da nota, as listas "A receber" e "Vencidos" e a previsão de entradas (hoje o sistema conta sempre da nota).

**2. Como registrar e cobrar as parcelas**
Você contou: o consultor registra as parcelas no orçamento, geralmente 30/60/90, e a nota "depende".
Exemplo: job de R$ 3.000 em 30/60/90: R$ 1.000 + R$ 1.000 + R$ 1.000.
- Quando é "duas notas", cada nota leva só o valor da sua parcela e o seu vencimento? ( ) Sim ( ) Não (explique).
- Quem escolhe, na hora de emitir, se é uma nota só ou uma por parcela? ( ) Quem emite, na hora ( ) Fica marcado no cliente.
- Os valores das parcelas podem ser diferentes (R$ 1.000 + R$ 2.000)? ( ) Sim ( ) Não, sempre iguais.
- Um cliente que atrasa uma parcela fica todo como "Vencido" ou só aquela parcela? ( ) Só a parcela ( ) O job inteiro.
Destrava: emissão de nota, recebimentos, "Em aberto" e previsão de entradas (hoje "30/60" vira um vencimento só, em 30 dias).

**3. Tudo em reais**
O sistema passa a trabalhar só em reais (decisão de 09/12).
Exemplo: o tradutor de alemão cobra € 150; o dinheiro que saiu da conta foi R$ 930.
- O custo dele é registrado como R$ 930, o valor que de fato saiu? ( ) Sim ( ) Não (explique).
- A invoice de uma empresa de fora sai em reais? ( ) Sim ( ) Não.
Destrava: as janelas de pagamento ao cliente e ao tradutor (deixam de pedir a cotação do dia).

**4. Empresa que paga antes da nota**
Exemplo: Construtora Alfa (nota por job) paga os R$ 1.000 do job antes de a nota sair; ou paga só R$ 400 de um adiantado.
- O job continua em "A faturar" até a nota ser emitida, em vez de ir para "Pago"? ( ) Sim ( ) Não.
- No adiantado pago em parte (R$ 400 de R$ 1.000), a nota já sai pelos R$ 1.000? ( ) Sim ( ) Não, só depois de pagar tudo ( ) Sai pelos R$ 400.

**5. O que é "Realizado" no Resumo do mês, e a previsão de caixa**
Exemplo: em março foram aprovados R$ 80.000 e entraram na conta R$ 60.000.
- Para comparar com a meta, "Realizado" é: ( ) o aprovado no mês (como no programa de teste) ( ) o que entrou na conta.
- Na previsão de entradas e saídas, o que você quer ver? ( ) Por semana ( ) Por mês; ( ) só o que entra ( ) o que entra e o que sai para tradutores.

**6. Imposto do job**
Exemplo: job de R$ 1.000; imposto padrão de 6% dá R$ 60 e líquido R$ 940.
- Existe um imposto padrão para todos os jobs? ( ) Sim, ____% ( ) Não.
- Um job pode ter um imposto diferente? ( ) Sim ( ) Não.
- Mudar num job muda o padrão da empresa? ( ) Não, só aquele job ( ) Sim.

**7. O que o Leonardo vê e faz no financeiro**
- Na janela financeira do job ele vê o custo dos tradutores e a margem? ( ) Sim ( ) Não.
- Ele registra pagamento de cliente? ( ) Sim ( ) Não, só o Vieira e você.
- Ele vê a meta do mês? ( ) Sim ( ) Não.

**8. Job cancelado depois de pago**
Exemplo: cliente adiantado pagou R$ 1.000 e o job foi cancelado.
- ( ) Não pode cancelar antes de devolver o dinheiro (estornar). ( ) Cancela, e o valor fica visível como "a devolver". ( ) Outro (explique).

**9. Pagamento aos tradutores**
- Tradutor que recebe "mediante aprovação" ou "outro": o vencimento é o dia em que ele concluiu o serviço? ( ) Sim ( ) Não (qual).
- Ao pagar, basta a data (sem anexar comprovante)? ( ) Sim ( ) Não, quero anexar.

**10. Custos dos tradutores (confirmar)**
- A assinatura sai grátis só quando o juramentado traduziu aquele mesmo documento (e não outro documento do mesmo job)? ( ) Sim ( ) Não.
- Serviço cotado com um tradutor e dividido em partes com ele: você digita o valor de cada parte? ( ) Sim ( ) Outro.
- Tradutor trocado depois de concluído e antes de pagar: o valor passa para o novo? ( ) Sim ( ) Não.
- Transcrição de idioma raro com preço combinado: o valor combinado já cobre transcrever e revisar? ( ) Sim ( ) Não.

**11. Confirmações rápidas (o sistema já faz assim)**
- Nota, pagamento ou vencimento lançado errado não se edita: estorna e lança de novo. ( ) Ok ( ) Não.
- O mesmo número de nota não pode ser usado duas vezes (a não ser que a primeira tenha sido estornada). ( ) Ok ( ) Não.
- O PDF da nota é sempre PDF (não foto). ( ) Ok ( ) Não.
- Nova pendência no mesmo job substitui a anterior. ( ) Ok ( ) Não.
- O comercial também anexa o comprovante do cliente. ( ) Ok ( ) Não.
- Cliente que paga a mais: o sistema não guarda crédito. ( ) Ok ( ) Não.
- "Em aberto" do cliente inclui jobs ainda em produção. ( ) Ok ( ) Não.
- Job em stand by não muda a situação de pagamento. ( ) Ok ( ) Não.

Já perguntado em outra tarefa (não repetir): mínimo de R$ 180 na juramentada em francês, até 3 laudas (T-123, pergunta 2).

## 6. Contagem
96 regras: 61 claras e conferidas, 26 provisórias, 3 sem fonte (proteções técnicas ou escolha do executor: B5, E3, E8), 6 divergentes (A3, A6, B2, D3, J3, M3). Na amostragem, 28 de 30 casos batem; não bate o 30/60 (A3) e fica parcial o "% custo" com custo a informar (herança da T-89 C).
