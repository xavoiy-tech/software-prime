# Auditoria das regras: jobs, etapas, prazos e alocação (T-142)

Feita em 09/12/2026 sobre a main (último commit `0b5cd6f`). Só relata: nada de código nem de `docs/` foi alterado.

**Fontes lidas**: `docs/03`, `docs/05`, `docs/11`, `docs/12` (§2, §3, §5), trechos de `docs/04`, `docs/07` e `docs/14`; protótipo (só as linhas citadas); `gestao/tarefas/T-35.md` (respostas da Fernanda de 07/12 e da 3ª rodada de 09/12; o Word da 2ª rodada, de 08/12, **não foi respondido em separado**: só parte das perguntas voltou na 3ª rodada); specs T-13, T-63, T-73, T-74, T-84; `src/domain/` (diasUteis, etapas, andamento, fila, standby, liberacao, aprovacao, prazo-orcamento, correcao, tj, lista, resumo, arquivo, verComo, botaoAprovar); migrações de jobs, avisos, aprovação, trabalho do executor, stand by, TJ, correções e liberação.

**Legenda da situação**
- **Claro**: a regra tem fonte (docs, protótipo ou Fernanda) e o código lido faz o que ela diz.
- **Provisório**: o código segue o protótipo ou uma decisão interna; precisa da Fernanda.
- **Sem fonte**: regra que não está em docs, protótipo nem resposta da Fernanda (decisão do planejador ou do gerente).
- **Divergente**: fontes discordam entre si, ou o código não faz o que a fonte diz.
- "Tela pendente" = banco e domínio já fazem; o botão ainda não existe para quem usa.

Siglas: `F 07/12` = resposta da Fernanda na 1ª rodada (T-35, item n); `F 09/12` = 3ª rodada (T-35, Registro de 09/12); `l.` = linha de `prototipo/index.html`.

---

## A. Dias úteis e feriados

| # | Regra | Fonte | Código | Teste | Situação |
|---|---|---|---|---|---|
| A1 | Dia útil = sem sábado, domingo e feriado nacional (9 fixos, com 20/11, + Sexta-feira Santa) | AGENTS.md regra 4; `docs/12` §2 "Prazo"; `feriados` l. 203, `ehUtil` l. 207 | `diasUteis.ts` `feriadosNacionais`, `ehDiaUtil` | `diasUteis.test.ts` "gera exatamente 10 feriados", "ehDiaUtil" | Claro (amostra 1) |
| A2 | Carnaval e Corpus Christi **contam como dia útil** | protótipo l. 203; pergunta 1 da T-13, sem resposta | `feriadosMoveis` (só Sexta-feira Santa) | "não inclui Carnaval nem Corpus Christi" | **Provisório** (amostra 5) |
| A3 | Feriado extra cadastrado pela coordenação também não é útil | T-13 R10; `docs/10` ("feriados locais"); `docs/14` §4.14 | `criarCalendario`; tabela `feriados_extras` (lê quem tem perfil; só coordenação grava; ninguém apaga) | "feriados extras"; `scripts/rls/casos/tabelas.mjs` | Claro (`docs/04` l. 48 ainda fala só de feriados nacionais) |
| A4 | 20/11 vale em todos os anos | T-13 pergunta 5 | `FERIADOS_FIXOS` | idem A1 | Claro (sem efeito: o histórico começa em 2024) |
| A5 | Contagem: começa hoje se hoje é útil, senão no próximo útil; soma N dias úteis a partir do dia seguinte | `docs/12` §2; `baseDU` l. 210, `addDU` l. 208 | `baseDeContagem`, `somarDiasUteis` | "base é hoje se útil", "exemplo oficial de docs/05" | Claro (amostras 1 e 2) |
| A6 | "Hoje" é a data de São Paulo, nunca a do UTC | T-13; `docs/14` l. 45 | `hoje`, `dataDeInstante` | "usa a data de Brasília" | Claro |

## B. Prazo do job na aprovação

| # | Regra | Fonte | Código | Teste | Situação |
|---|---|---|---|---|---|
| B1 | Ideal e fatal são recontados a partir do dia da aprovação; o prazo ao cliente também (ideal + folga; fatal = mesmo dia) | `docs/04` l. 48-49 ("após a aprovação"); `aprova` l. 885 (o protótipo só recontava o interno) | `prazoNaAprovacao` (`prazo-orcamento.ts:668`); `montarAprovacao` | `prazo-orcamento.test.ts`, `aprovacao.test.ts` | Claro (diferença deliberada do protótipo, apoiada em `docs/04`; amostras 2 e 3) |
| B2 | Tipo "data": mantém data e hora | `docs/04` l. 49 | `prazoNaAprovacao` | idem | Claro |
| B3 | Opção escolhida sem prazo: pede o prazo antes de criar o job (não herda de outra opção) | T-63; nota da T-37 | `montarAprovacao` (`falta: 'prazo'`); banco "Informe o prazo do job." | `aprovacao.test.ts`; `aprovacao.sql` | Claro |
| B4 | Só interpretação: prazo = data e hora do primeiro evento | `docs/12` §2 | `prazoSoInterpretacao` | `prazo-orcamento.test.ts` | Claro |
| B5 | A folga do prazo ao cliente (1 dia útil) vem da configuração | `docs/04` l. 49; AGENTS.md regra 10 | `ParametrosPrazo.folgaPrazoClienteDu` | idem | Claro |
| B6 | Em que tipo de prazo existe horário | `docs/12` §2: "só no prazo Fatal; padrão 18:00"; T-37 R14: "só no tipo data" | orçamento: só "data" (`datasDoPrazo`); aprovação com prazo digitado: fatal ou data (`aceitaHoraNoPrazo`); banco: fatal ou data (`jobs_prazo_hora`); o fatal recontado na aprovação perde a hora | `botaoAprovar.test.ts`, `prazo-orcamento.test.ts` | **Divergente** |
| B7 | Destino com cotação externa: a TRD (e a REV de revisão/transcrição) nasce com o fornecedor (se ativo) e prazo = dia da aprovação + prazo do fornecedor em dias úteis, sem folga | `cotProcs` l. 886; T-63 R7 | `preencherPelaCotacao` | `aprovacao.test.ts` | Claro |
| B8 | Aviso "aprovado" ao financeiro, com o valor | `docs/04` item 5 ("ao aprovar"); `avisoFin` l. 1771 (no "Fechar"); T-63 pergunta 2 | `confirmar_job_criado`: sai no "Fechar" da janela "Job criado", uma vez | `aprovacao.sql`, `avisos.sql` | **Provisório** (se a janela não for fechada pelo botão, o financeiro não é avisado) |

## C. Criação do job

| # | Regra | Fonte | Código | Teste | Situação |
|---|---|---|---|---|---|
| C1 | Aprovar vira job uma única vez, com número próprio; aprovar de novo não refaz as etapas | `docs/04` l. 4; `docs/05` l. 4; `docs/12` §5 bug 7 | `aprovar_orcamento` ("Este orçamento já foi aprovado.") | `aprovacao.sql` | Claro |
| C2 | Aprovam: coordenação e comercial | `docs/03` | `PERFIS_DA_APROVACAO`; banco 42501 | `rls/casos/funcoes.mjs` | Claro |
| C3 | Só os itens da opção escolhida vão para o job ("+ idioma" e a outra etapa da versão dupla não vão juntos) | `aprovaOpc` (protótipo); T-63 pergunta 1 | `LEVAR_ITENS_LIGADOS = false` | `aprovacao.test.ts` | **Provisório** |
| C4 | "Cancelar aprovação": coordenação sempre; comercial só o job que ele aprovou e com a janela "Job criado" aberta; nunca com parte concluída, job cancelado ou liberado, nem com lançamento financeiro em vigor | `docs/03` (botão **da coordenação**); `paCancel` l. 1765 (quem aprovou); T-63 R15/R16; T-84 R12 | `podeDesfazerAprovacao`; `desfazer_aprovacao` | `aprovacao.test.ts`, `aprovacao.sql`, `liberacao.sql` | **Divergente** (`docs/03` × protótipo e código) |
| C5 | Pasta `job_orç - Cliente` e arquivos `ORG_01_job_nome` | `docs/04` item 4; `orgNovo` l. 1579 | `jobCriado.ts` (`nomeDaPasta`, `nomeOrg`) e outra `nomeOrg` em `aprovacao.ts` | `jobCriado.test.ts`, `aprovacao.test.ts` | Claro (duas funções iguais, argumentos em ordem diferente) |
| C6 | O job começa "A alocar" | `docs/05` l. 4 | `statusDoJob` | `andamento.test.ts` | Claro |

## D. Etapas geradas na aprovação

| # | Regra | Fonte | Código | Teste | Situação |
|---|---|---|---|---|---|
| D1 | Revisão: REV, FIN; Transcrição: TRN, REV, FIN; Interpretação e Apostilamento: nenhuma | `docs/05` l. 8-10; `modeloIt` l. 538 | `etapasDoItem` | `etapas.test.ts` "serviços de etapa fixa" | Claro |
| D2 | Ordem: TRN, preparação, LEG antes, TRD, REV, EDT + CONF EDT, LEG depois, FIN ou CERT, ASS, RF, APOST, CDT | `docs/05` itens 1-9; l. 541-544 | `etapasDoItem` | "juramentada", "vídeo e áudio" | Claro |
| D3 | Preparação: juramentada PR JUR; diagramação DGR; texto corrido e editoração PR SIM; nenhuma se a origem é rara ou se tudo é áudio/vídeo | `docs/05` item 2; l. 542 | `preparacaoDoItem` | "simples EN → PT por formatação" | Claro |
| D4 | Juramentada de origem rara (fora de PT, EN, ES, FR, IT; **alemão é rara**): TRD, REV, FIN, ASS, sem PR JUR (o tradutor de fora prepara) | `docs/05` l. 24; `CASA5` l. 534; seed `idiomas.raro_juramentada` | `origemRara` | "alemão → PT é raro: sem preparação" | **Provisório**: F 09/12 diz que a equipe também pode fazer alemão; se fizer, a preparação não é criada |
| D5 | Simples de origem rara (sem alfabeto latino): sem preparação; do português, prepara normalmente | `docs/05` l. 25; `NLAT` l. 535 | `origemRara` + `idiomas.alfabeto_latino` | "simples com idioma raro" | Claro |
| D6 | Certificada sem FIN: TRD, REV, CERT | F 07/12 item 15 (diferença proposital do protótipo) | `etapasDoItem` | "certificada (sem FIN)" | Claro |
| D7 | Editoração gera EDT e CONF EDT só fora da juramentada | `docs/05` item 5 | `etapasDoItem` | "com Editoração não gera EDT" | Claro |
| D8 | Vários destinos: preparação uma vez, demais etapas por destino | `docs/12` §2 | `gerarEtapas` | "PR JUR uma vez, demais por destino" | Claro |
| D9 | Revisão seguida de item "mesmo arquivo": só REV ORG | `docs/12` §2; `revOrg` l. 352 | `geraRevOrg` | "Revisão + Simples mesmo arquivo" | Claro |
| D10 | "Mesmo arquivo" e versão dupla formam uma só cadeia | `docs/05` l. 42; l. 578 | `cadeiasDosItens` | "cadeiasDosItens" | Claro |
| D11 | Versão dupla: as duas traduções completas | F 07/12 item 15 | `gerarEtapas` | "versão dupla juramentada" | Claro |
| D12 | MM nunca é gerada sozinha (entra à mão) | `modeloIt` não cria MM | `etapas.ts` (comentário) | — | Claro |
| D13 | Algum arquivo de áudio/vídeo cria TRN; todos de áudio/vídeo tiram a preparação | `docs/05` itens 1-2; l. 539-542 | `temAudioVideo`, `soAudioVideo` | "vídeo e áudio" | Claro |
| D14 | Certificada com editoração ou legenda também fica sem FIN | T-118 (provisório); pergunta 7A da 2ª rodada, sem resposta | `etapasDoItem` | "certificada ... com Editoração" | **Provisório** |

## E. Andamento e status

| # | Regra | Fonte | Código | Teste | Situação |
|---|---|---|---|---|---|
| E1 | Etapa atual = primeira não concluída de cada cadeia (por idioma de destino) | `docs/05` l. 39; `grupoAtual` l. 577-583 | `etapasAtuais` | `andamento.test.ts` | Claro |
| E2 | A etapa seguinte entra quando a anterior tem ao menos uma parte concluída (flui por documento) | `docs/05` l. 40; `flui` l. 575 | `fluxoLibera` | idem | Claro (amostra 9) |
| E3 | Revisão "em paralelo" anda junto (TRD/REV) | `docs/05` l. 41; F 07/12 item 16 | `fluxoLibera` (`revisaoParalela`) | idem | Claro (amostra 9) |
| E4 | Status: LIB, CANCELADO, STBY, ALC, PRONTO, senão as siglas atuais | `docs/05` l. 56; `stCode` l. 584 | `statusDoJob` | idem | Claro |
| E5 | "A alocar" sai quando todas as etapas têm executor ou quando qualquer parte começa ou termina | `docs/05` l. 57; `docs/11`; `docs/12` §3 #7 (bug do protótipo) | `emAlocacao` | idem | Claro (amostra 9) |
| E6 | Status calculado, nunca gravado nem clicável | `docs/05` l. 55; `docs/12` §5 bug 3 | `andamento.ts` (sem `setStatus`) | — | Claro |
| E7 | Comercial e financeiro veem "Disponível para liberar" **só depois do clique da coordenação** | F 07/12 item 13; `docs/03`; `docs/05` l. 66-67 | `statusParaConsultor` está certo, mas `lista.ts` e `painel.ts` usam a chave de transição `TELA_TEM_O_CLIQUE = false`: hoje o rótulo aparece assim que as etapas acabam | `andamento.test.ts`, `lista.test.ts` | **Divergente** (temporário, até a tela da T-84 C) |
| E8 | Atrasado: prazo de entrega já passou, contado em dias **corridos**; nunca em stand by, liberado ou cancelado | `docs/05` l. 84; `late` l. 526, `pzC` l. 617; T-22 pergunta 1 | `jobAtrasado`, `rotuloPrazo` | `andamento.test.ts`, `prazo-rotulo.test.ts` | **Provisório** quanto a corridos × úteis (amostra 8) |
| E9 | Cores por etapa = as das planilhas | `docs/05` l. 58; `STC` l. 548 | `cores.ts` | `cores.test.ts` | Claro (não conferido cor a cor) |
| E10 | REV com "o revisor também finaliza" conclui a FIN junto | `docs/12` §2; l. 560 | `fin_do_revisor`, `concluir_parte`; `finalizacaoOculta` | `trabalho.sql`, `fila.test.ts` | Claro |
| E11 | Palavras obrigatórias ao concluir PR JUR, PR SIM, DGR, TRN; passam às etapas seguintes | `docs/05` l. 36; `PREPW` l. 564, `propagaPal` l. 574 | `concluir_parte`, `passar_palavras_adiante` | `trabalho.sql`, `conclusoes.sql` | Claro |

## F. Partes e parciais

| # | Regra | Fonte | Código | Teste | Situação |
|---|---|---|---|---|---|
| F1 | Dividir "um por arquivo" ou "em duas metades"; desfazer a divisão | `docs/05` l. 33; `dividir` l. 556 | `dividirEtapa` (`alocacao.ts`), `salvar_alocacao` | `alocacao.test.ts`, `alocacao.sql` | Claro (não conferido em detalhe) |
| F2 | Parcial é sempre um trecho seguido, no mínimo 2; divisão já começada não se refaz | F 07/12 item 18; `docs/12` §2 | `partes.ts`; banco "Esta etapa já tem parte iniciada ou concluída" | `partes.test.ts`, `alocacao.sql` | Claro |
| F3 | Escolher executor numa etapa com 2+ arquivos já divide "um por arquivo" | `docs/12` §2 (protótipo); adiada na T-35 (T-71) | `definirExecutor` → `dividirEtapa` | `alocacao.test.ts` | **Provisório** |

## G. Alocação

| # | Regra | Fonte | Código | Teste | Situação |
|---|---|---|---|---|---|
| G1 | Só a coordenação aloca (executor, prazo, hora, ordem, divisão) | `docs/03`; `docs/05` l. 92 | `PERFIS_DA_ALOCACAO`; `salvar_alocacao` 42501 | `rls/casos/funcoes.mjs`, `alocacao.sql` | Claro |
| G2 | Executores pela capacidade de cada pessoa; comercial e financeiro nunca executam | `docs/03` "Regras específicas"; `docs/06`; `CAP` l. 915 (era por nome: bug 10) | `executores.ts`, `equipe.ts`; banco "Essa pessoa não faz a etapa", "Função administrativa não recebe etapas" | `executores.test.ts`, `equipe.test.ts`, `alocacao.sql` | Claro |
| G3 | Par raro na simples: só externos do par e internos marcados com "par raro" | `parRaro` l. 912; seed `idiomas.raro_simples` | `executores.ts` | "par raro: interno sem par_raro fica fora" | Claro |
| G4 | Hora da etapa só com prazo preenchido | `salvar_alocacao` | `MSG_HORA_SEM_PRAZO` | `alocacao.test.ts` | Claro |
| G5 | Revisão em paralelo precisa de uma tradução antes | `salvar_alocacao` | idem | `alocacao.sql` | Claro |
| G6 | Executor desativado não recebe etapa | `salvar_alocacao` | idem | idem | Claro |

## H. Trabalho do executor

| # | Regra | Fonte | Código | Teste | Situação |
|---|---|---|---|---|---|
| H1 | O executor inicia, pausa, retoma e conclui só as próprias partes | `docs/03`; `docs/05` l. 98 | `acoesDaParte` (`trabalho.ts`); banco "Esta parte é de outra pessoa." | `trabalho.test.ts`, `trabalho.sql` | Claro |
| H2 | O executor também pausa; com o job parado, não | F 07/12 item 19 | `pausar_parte` (20261207200000) | `trabalho.sql` | Claro |
| H3 | O executor retoma mesmo se foi a coordenação que pausou; a coordenação não é avisada quando ele pausa | T-119; pergunta 7B da 2ª rodada, sem resposta | `retomar_parte` | idem | **Provisório** |
| H4 | A coordenação pausa qualquer parte (também com o job parado) e passa uma parte na frente, com aviso ao executor | `docs/05` l. 44 | `pausar_parte`, `priorizar_parte` | idem | Claro |
| H5 | Só se começa uma etapa disponível (a anterior daquele documento concluída) | `docs/05` l. 40 e 43; `dispList` l. 1399 | só na tela (`motivoDeEspera`, `fila.ts`); o banco não confere (D-06 da T-32) | `fila.test.ts` | Claro (ressalva: o banco não impede) |
| H6 | Pela janela do job, a coordenação marca concluído só o que é de externo ou dela mesma | `podeMarcar` l. 571; T-72 R2 | tela; o banco aceita a coordenação em qualquer parte com executor | `conclusao.test.ts` | Claro (ressalva: regra só na tela) |
| H7 | Com o job parado ninguém inicia, retoma nem conclui, nem a coordenação | T-73 pergunta 5 (o protótipo deixava a coordenação concluir) | `concluir_parte`, `salvar_conclusoes` | `standby.sql`, `conclusoes.sql` | **Provisório** |
| H8 | Ordem de "Meus serviços": em andamento, prioridade, pausados, disponíveis, aguardando | `vExec` l. 721-741 | `filaDoExecutor` | `fila.test.ts` | Claro |
| H9 | "Aguardando a etapa anterior" **sem o nome** de quem está com ela | F 09/12 item 6 | `textoDoMotivo` mostra o nome ("Aguardando tradução do Doc. 02 (André)") | `fila.test.ts` l. 222 consagra o nome | **Divergente** (T-124) |
| H10 | Ao abrir o serviço, o executor vê **só a parte dele** | F 07/12 item 3; `docs/03`; T-74 R9 (não vê prazo ao cliente) | `job_para_executor` entrega o job inteiro: todas as partes, os executores das outras, prazo ao cliente e pedido de compra | `trabalho.sql` | **Divergente** (T-124, backlog) |
| H11 | O executor nunca vê valor | `docs/14` §3.3 | `job_para_executor` montado coluna a coluna, sem dinheiro | `minhasTarefas.test.ts` (`chavesDeValor`) | Claro |

## I. Avisos do job

| # | Regra | Fonte | Código | Teste | Situação |
|---|---|---|---|---|---|
| I1 | "Disponível para você" ao executor quando a etapa dele fica livre | `docs/05` l. 43; `avisaDisp` l. 1402 | `disponiveis.ts`; `registrar_disponiveis` | `disponiveis.test.ts`, `disponiveis.sql` | Claro (tela pendente: T-80 C; hoje ninguém recebe) |
| I2 | "Concluído" à coordenação quando o executor conclui (não quando ela mesma conclui) | l. 563 | `concluir_parte` | `trabalho.sql` | Claro |
| I3 | "Pausado" ao executor quando outra pessoa pausa a parte dele | tipo `pausa` l. 1674 | `pausar_parte` | idem | Claro |
| I4 | "Pode ser entregue ao cliente" ao comercial (e à coordenadora, no job dela) ao marcar disponível | `docs/05` l. 66; `lpronto` l. 1676 | `marcar_disponivel_para_liberar` | `liberacao.sql` | Claro |
| I5 | Ao liberar: "emitir nota fiscal/invoice" (mensal: "entra na nota do mês"); nada para pessoa física, "sem emissão", pagamento antecipado, valor zero ou nota já emitida | `docs/05` l. 68; `savePed` l. 1403; `docs/12` §5 itens 12 e 21 | `avisoNaLiberacao`; `liberar_job` | `liberacao.test.ts`, `liberacao.sql` | Claro |

## J. Stand by

| # | Regra | Fonte | Código | Teste | Situação |
|---|---|---|---|---|---|
| J1 | Só a coordenação para e retoma; motivo obrigatório; job ativo (também se já estiver pronto) | `docs/05` l. 61; `docs/03`; T-73 R1-R3 (pergunta 2: "o consultor também?") | `podeMexerNoStandBy`; `entrar_standby` | `standby.test.ts`, `standby.sql` | Claro |
| J2 | Parado: prazo congela, nunca atrasado, prazo "02/12 · stand by" | `docs/05` l. 62; `docs/11` | `jobAtrasado`, `rotuloPrazo` | idem | Claro (amostra 8) |
| J3 | Dias parados = dias úteis do dia seguinte ao que parou até o dia em que voltou | `docs/05` l. 63 (02/12 a 08/12 = 4) | `contagemDoPeriodo`, `diasUteisEntre` | "exemplo oficial: 02/12 a 08/12 são 4" | Claro (amostra 6) |
| J4 | Ao sair, o prazo de entrega, **o prazo ao cliente** e as partes abertas andam os dias parados | `docs/05` l. 63; `stbyTrack` l. 1395 | `planoDeSaida`; `sair_standby` | "adia prazo de entrega, prazo do cliente e partes" | **Divergente**: F 09/12 item 9 diz que o prazo ao cliente "raramente muda e só pelo comercial" (amostra 6) |
| J5 | Prazo de etapa digitado durante a parada anda de novo na saída | T-73 revisão, detalhe 2 (igual ao protótipo) | `planoDeSaida` | idem | **Provisório** |
| J6 | Botão "Prorrogar prazo" dentro do stand by: só coordenação, só o prazo de entrega, só os dias ainda não adiados; a saída completa o resto (corrige o bug 8) | `docs/12` §2; `stbyProrroga` l. 1654; bug 8; T-73 pergunta 1 | `prorrogacaoDisponivel`; `prorrogar_standby` | "depois de prorrogar, a saída completa o que falta" | **Provisório** (amostra 7) |
| J7 | Job parado pode ser marcado disponível e liberado; a liberação encerra a parada sem mexer nos prazos | T-84 D4; T-73 pergunta 8 | `statusSemStandBy`; `liberar_job` | `liberacao.test.ts`, `liberacao.sql` | **Provisório** |
| J8 | Registro "Prazo alterado de 02/12 para 08/12 · stand by de 4 dias úteis", só do prazo de entrega | `docs/05` l. 63; `pzHistHtml` l. 1559 | `textoDoHistoricoDePrazo`; `prazo_historico` | `standby.test.ts` "textos" | Claro |
| J9 | A parada conta do dia em que foi marcada (não dá para informar uma data anterior) | T-73 pergunta 7 | `entrar_standby` (início = hoje) | `standby.sql` | **Provisório** |
| J10 | Quem está no meio de um serviço não é avisado quando o job para ou volta (só vê na lista) | T-73 pergunta 6 | — | — | **Provisório** |

## K. Mudança de prazo fora do stand by

| # | Regra | Fonte | Código | Teste | Situação |
|---|---|---|---|---|---|
| K1 | Quem muda o prazo ao cliente; "Prorrogar N dias úteis" | `docs/03` l. 17 (consultor muda na hora; os outros pedem autorização); F 09/12 item 9 e complementos (prazo ao cliente só pelo comercial; "Prorrogar N dias úteis" para coordenação e comercial, movendo os dois prazos) | na main não há forma de mudar prazo fora do stand by; T-74 parte A (`prazos.ts`) em revisão no PR #133 | — | **Divergente** (`docs/03` desatualizado; nada construído) |
| K2 | A coordenação muda o prazo interno na hora, sem mexer no prazo ao cliente | T-74 pergunta 1 | — | — | **Provisório** (bloqueia o botão na T-74) |
| K3 | O prazo ao cliente nunca fica antes do prazo interno | T-74 R3, decisão do gerente ("coerente com `docs/04`", diz o revisor) | `prazos.ts` (PR #133) | `prazos.test.ts` (PR #133) | **Sem fonte** (dedução; precisa da Fernanda) |
| K4 | "Prorrogar N dias úteis" não move os prazos das etapas dos executores | T-74 pergunta 3 | PR #133 | PR #133 | **Provisório** |

## L. Correções

| # | Regra | Fonte | Código | Teste | Situação |
|---|---|---|---|---|---|
| L1 | "Pedir correção ao tradutor": só coordenação; revisão aberta, sem divisão, tradutor de fora, job fora de stand by; cria tradução "correção" (mesmo tradutor) e revisão "2ª" (mesmo revisor), sem prazo, sem palavras, sem custo | `docs/05` l. 48; `qExtras`/`qvolta` l. 1550, 1659-1662 | `podePedirCorrecaoAoTradutor`, `planoDaRodada`; `pedir_correcao_ao_tradutor` | `correcao.test.ts`, `correcoes.sql` | Claro (tela pendente: T-76 C) |
| L2 | "Desfazer correção": só coordenação; não com etapa da correção concluída; primeiro a mais nova | `docs/05` l. 49; `qdesfaz` l. 1656 | `planoDeDesfazer`; `desfazer_correcao` | idem | Claro (tela pendente) |
| L3 | Conferência da editoração com erro: nova EDT e CONF EDT "2ª"; quem: o dono da conferência (iniciada, não pausada) ou a coordenação; só a coordenação desfaz | `docs/05` l. 50-51; T-81 | `podeDevolverParaEdt`; `devolver_para_edt` | `correcao.test.ts`, `correcoes.sql` | Claro (tela pendente: T-81 C) |
| L4 | Correção não vale para etapa dividida (vários documentos) | `docs/05` ("sem divisão"); pergunta 7D da 2ª rodada, sem resposta | `MSG_ETAPA_DIVIDIDA` | `correcao.test.ts` | **Provisório** |
| L5 | A rodada de correção do tradutor de fora não é paga | l. 1661 (`custoMan:'0'`); `docs/12` §2 | contrato com a T-85 | — | Claro |

## M. TJ (termo da juramentada)

| # | Regra | Fonte | Código | Teste | Situação |
|---|---|---|---|---|---|
| M1 | Obrigatório na juramentada de inglês, espanhol e francês (o idioma estrangeiro do par) | `docs/05` l. 73-74; F 07/12 item 17; `tjReq`/`tjEstr` l. 908-909 | `blocosDeTj`; `idiomas.exige_tj` | `tj.test.ts`, `tj.sql` | Claro |
| M2 | Um TJ por arquivo | `docs/12` §2; `tjMsg` l. 905 | `validarBloco` | `tj.test.ts` | Claro |
| M3 | No espanhol, o TJ só é exigido na assinatura | `docs/05` l. 75; `tjAgora` l. 910 | `tjDevidoAgora`; `idiomas.tj_so_na_assinatura` | idem | Claro |
| M4 | Guardar folha inicial e final; troca de livro à mão | F 07/12 item 17 | tabela `tjs`; `salvar_tj` | `tj.sql` | Claro |
| M5 | Sugestão do próximo número e da próxima folha (última final do livro + 1), sempre editável | `tjProx` l. 903; T-35 linha 17 (provisório) | `proximoNumero`, `proximaFolha` | `tj.test.ts` | **Provisório** |
| M6 | Só a coordenação registra o TJ | `docs/03` (só ela edita jobs) | `podeEditarTj`; `salvar_tj` 42501 | `rls/casos/funcoes.mjs` | Claro |
| M7 | Na lista de Jobs: "pendente" ou "na assinatura" | `docs/05` l. 75 | `celulaDoTj` (a lista ainda não tem a coluna) | `tj.test.ts` | Claro (tela pendente: T-75 C) |

## N. Liberação ao cliente

| # | Regra | Fonte | Código | Teste | Situação |
|---|---|---|---|---|---|
| N1 | A coordenação clica "Disponível para liberar" só com todas as etapas concluídas | `docs/05` l. 66; `prontoCel` l. 593 | `podeMarcarDisponivel`; `marcar_disponivel_para_liberar` | `liberacao.test.ts`, `liberacao.sql` | Claro (tela: T-84 C) |
| N2 | O comercial libera só depois do clique; a coordenação só libera os jobs dos clientes dela | F 07/12 item 13; `docs/03`; `docs/12` §3 #9 | `podeLiberar`; `liberar_job` | idem | Claro (tela: T-84 C) |
| N3 | "Clientes dela" = jobs em que ela é a consultora do orçamento | T-84 D1; pergunta 5 da 2ª rodada, sem resposta | `ehJobDaCoordenadora`; `job_e_da_coordenadora` | idem | **Provisório** |
| N4 | Comercial ausente: os jobs dele esperam | T-84 D2; pergunta 5 da 2ª rodada | — | — | **Provisório** |
| N5 | Orçamento prévio só libera depois do "Documento final recebido" | `docs/05` l. 69; `docs/04` l. 57 | `aguardandoDocumentoFinal`; `job_aguarda_documento_final` | `resumo.test.ts`, `liberacao.sql` | Claro |
| N6 | Interpretação e apostilamento: botão "Realizado" no lugar de "Disponível para liberar" | F 07/12 item 14 | `rotuloDoBotaoPronto` | `liberacao.test.ts` | Claro |
| N7 | Etapa reaberta (ou acrescentada) depois do clique desfaz o "disponível": é preciso clicar de novo | T-84 R11 e pergunta 4 (igual ao protótipo) | gatilho `job_perde_o_disponivel` | `liberacao.sql` | **Provisório** |
| N8 | Reabrir job liberado: coordenação e comercial; volta a "Disponível para liberar"; nota e recebimentos ficam | `reabre` l. 1818; T-84 D3 e pergunta 3 | `podeReabrir`; `reabrir_job` | `liberacao.test.ts`, `liberacao.sql` | **Provisório** |
| N9 | Não existe "Salvar e liberar" que pule o comercial | `docs/12` §3 #9 | `liberacao.ts` (não reproduz) | — | Claro |

## O. Cancelamento e mudanças depois de aprovado

| # | Regra | Fonte | Código | Teste | Situação |
|---|---|---|---|---|---|
| O1 | Cancelar um job em andamento (cliente desistiu): quem pode e o que acontece com o trabalho feito | nada em `docs/` (só `jobs.cancelado_em` e o motivo; o protótipo tem o status `cancelado`, l. 584) | nenhuma função cancela (T-77, planejada) | — | **Sem fonte** |
| O2 | Arquivo a mais ou a menos: corrige no job (cria ou tira etapas); o novo só entra em produção depois de o cliente aprovar o novo valor (aviso por fora; no sistema marca "cliente aprovou"); o que sai depois de começado, a coordenação decide; coordenação e comercial | F 07/12 item 9; F 09/12 item 7 | não construído (T-77) | — | Claro (regra respondida; `docs/05` l. 95 e `docs/03` l. 24 ainda dizem "em aberto") |
| O3 | Trabalho sem cobrança: nasce do job original, ligado a ele, com o mesmo número; coordenação e comercial; entregue, vai ao Arquivo | F 07/12 item 12; F 09/12 item 8 e complemento | Arquivo já aceita valor zero (`jobEstaNoArquivo`); o resto na T-120 (PR #132) | `financeiro.test.ts`, `arquivo.test.ts` | Claro (parcial) |

## P. O que cada perfil vê nos jobs

| # | Regra | Fonte | Código | Teste | Situação |
|---|---|---|---|---|---|
| P1 | Só a coordenação edita job e alocação | `docs/03` | as funções de gravação do job conferem o perfil | `rls/casos/funcoes.mjs` | Claro |
| P2 | Comercial e financeiro veem só a situação, sem etapas e sem quem executa, **também no banco** | F 07/12 item 3; `docs/03`; AGENTS.md regra 5 | a tela esconde; as políticas `job_etapas_leitura`, `job_etapa_partes_leitura` e `standby_periodos_leitura` deixam os dois lerem etapas e `executor_id` | `rls/casos/tabelas.mjs` (testa o que existe) | **Divergente** (T-125, backlog) |
| P3 | Financeiro sem Calendário e sem fila da equipe | `docs/03`; F 07/12 item 3 | `menu.ts`, `menuLateral.ts` (T-101) | `menu.test.ts` | Claro (não conferido em detalhe) |
| P4 | Tradutores externos não entram no sistema; a coordenação marca as etapas deles | F 07/12 item 2 | logins só para a equipe | — | Claro |

## Q. Arquivo

| # | Regra | Fonte | Código | Teste | Situação |
|---|---|---|---|---|---|
| Q1 | Jobs concluídos: liberados e fora de "A faturar"; o de valor zero liberado também vai | `docs/07` "Arquivo"; `arqJob` l. 677; F 07/12 item 12 | `jobEstaNoArquivo`, `jobConcluidoDaLista` | `financeiro.test.ts`, `arquivo.test.ts` | Claro |
| Q2 | "Liberado N dias úteis antes do prazo" (prazo ao cliente; sem ele, o interno) | `antesTxt` l. 678 | `textoAntesDoPrazo` | `arquivo.test.ts` | Claro |
| Q3 | Veem coordenação, comercial e financeiro; executor não | `tabOk` l. 634; T-100 R13 | `PERFIS_DO_ARQUIVO` | `arquivo.test.ts` | Claro |

## R. Ver como

| # | Regra | Fonte | Código | Teste | Situação |
|---|---|---|---|---|---|
| R1 | Só quem é coordenação usa; escolhe pessoa da equipe ativa e com login | `docs/03`; F 07/12 item 21 | `podeUsarVerComo`, `pessoasParaVerComo` | `verComo.test.ts` | Claro |
| R2 | Nada é salvo no modo: toda gravação é barrada por padrão, inclusive funções novas | `docs/03`; `docs/12` §5 bug 9 | `pedidoPermitidoNoVerComo` | `verComo.test.ts`, `verComo.guarda.test.ts` | Claro (ressalva: o bloqueio é no navegador) |

---

## Conferência por amostragem (domínio rodado em 09/12/2026; calendário só com os feriados nacionais, salvo indicação)

| # | Caso | Resultado do sistema | Esperado | Confere |
|---|---|---|---|---|
| 1 | Sexta 18/12/2026 + 5 dias úteis | 28/12 | 21, 22, 23, 24, (25 Natal), 28 | sim |
| 2 | Aprovado no sábado 19/12, prazo ideal de 3 dias úteis | interno 24/12; cliente 28/12 | conta a partir da segunda 21/12; cliente = +1 dia útil, pulando o Natal | sim |
| 2b | Mesmo caso com 24/12 cadastrado como feriado extra ("Recesso") | interno 28/12; cliente 29/12 | o extra é pulado | sim |
| 3 | Aprovado em 31/12, prazo fatal de 2 dias úteis | interno e cliente 05/01/2027 | pula 01/01 e o fim de semana; no fatal, cliente = interno | sim |
| 4 | 01/04/2027 + 1 dia útil | 02/04/2027 | a Sexta-feira Santa de 2027 é 26/03 | sim |
| 5 | Sexta 05/02/2027 + 1 dia útil | **08/02/2027 (segunda de Carnaval)** | depende da resposta à pergunta 2 (A2) | provisório |
| 6 | Parado de 23/12 a 04/01/2027 | 6 dias úteis; cliente 28/12 → 06/01; parte aberta 24/12 → 05/01; parte concluída não anda | 24, 28, 29, 30, 31, 04 | sim (a regra J4 é que está em dúvida) |
| 7 | Mesmo período; prazo de entrega 24/12 com 2 dias já prorrogados pelo botão | a saída anda só os 4 que faltam (→ 31/12); sem prorrogação antes, o botão oferecia 6 (→ 05/01) | nunca contar duas vezes (bug 8) | sim |
| 8 | Prazo 08/12, hoje 09/12 | atrasado; prazo 09/12 hoje: não; em stand by: nunca | `late` l. 526 | sim |
| 9 | Status: TRD e REV sem executor → ALC; os dois alocados → TRD; TRD iniciada e REV sem executor → TRD; TRD dividida com 1 parte pronta → TRD/REV; REV em paralelo → TRD/REV | — | `docs/05` "Status do job" e "Avanço das etapas" | sim |

## Observações técnicas que afetam as regras (para o gerente)
1. **Dias úteis só no navegador**: o banco não conhece feriados; no stand by e na liberação ele só confere que os dias informados cabem no período em dias corridos (`sair_standby`, `prorrogar_standby`, `liberar_job`). Decisão registrada (T-13, T-73 D1/D2), mas um erro de cálculo na tela passaria pelo banco.
2. **Regras de fluxo só na tela**: começar uma etapa que ainda aguarda a anterior (H5) e a coordenação concluir a parte de um interno (H6).
3. **Banco pronto, botão ausente**: aviso "disponível para você" (I1), correções (L1 a L3), TJ na lista (M7) e o clique "Disponível para liberar" (E7, N1, N2). Enquanto a T-84 C não entra, o comercial vê "Disponível para liberar" sem o clique da coordenação.
4. `nomeOrg` existe duas vezes (`aprovacao.ts:350` e `jobCriado.ts:39`), com argumentos em ordem diferente: unificar evita nomes de arquivo divergentes.
5. `docs/` atrasado em relação às respostas de 09/12: `docs/03` l. 17 (prazo com autorização do consultor) e l. 23-25 ("em aberto"); `docs/05` l. 95 e l. 99; `docs/04` l. 48 (só feriados nacionais). Sugere-se uma tarefa de atualização de `docs/` depois da reunião.

## Divergências encontradas
1. **E7, "Disponível para liberar" do comercial**: a Fernanda quer só depois do clique da coordenação; hoje aparece assim que as etapas acabam (chave de transição até a T-84 C).
2. **H9 e H10, o que o executor vê**: a Fernanda quer só a parte dele e "aguardando" sem nome; hoje a tela mostra o nome de quem está com a etapa anterior e a função do banco entrega o job inteiro, com o prazo ao cliente e o pedido de compra (T-124).
3. **P2, comercial e financeiro**: a tela esconde etapas e executores, mas o banco deixa os dois lerem (T-125).
4. **J4, prazo ao cliente no stand by**: `docs/05` e o protótipo empurram o prazo ao cliente sozinho; a Fernanda disse em 09/12 que esse prazo raramente muda e só pelo comercial.
5. **K1, mudança de prazo**: `docs/03` ainda descreve a autorização do consultor; a resposta de 09/12 trocou a regra; nada construído na main (T-74 em revisão).
6. **B6, horário do prazo**: `docs/12` diz "só no fatal", a T-37 decidiu "só no tipo data", a aprovação e o banco aceitam os dois, e a recontagem do fatal na aprovação apaga o horário.
7. **C4, cancelar aprovação**: `docs/03` diz que é botão da coordenação; o protótipo e o sistema deixam o comercial cancelar a aprovação que ele mesmo fez, enquanto a janela "Job criado" está aberta.
8. **B8, aviso ao financeiro** (classificado como provisório): `docs/04` diz "ao aprovar"; o sistema avisa ao fechar a janela "Job criado", como o protótipo.
9. **D4, alemão na juramentada** (classificado como provisório): o cadastro de idiomas trata o alemão como raro (sem preparação), mas a Fernanda disse em 09/12 que a equipe também faz alemão.

## Perguntas para a Fernanda (português simples, com exemplo e opções)
As primeiras mudam prazo ou entrega; as do fim podem esperar o teste das telas.

**1. Prazo ao cliente quando o job sai do stand by** (J4)
Exemplo: o job 21500 ficou parado de 23/12 a 04/01 (6 dias úteis). O prazo interno era 24/12 e o prazo ao cliente 28/12. Hoje, ao tirar do stand by, o sistema muda sozinho o interno (para 05/01) e o do cliente (para 06/01). Você disse que o prazo ao cliente raramente muda e só pelo comercial.
- ( ) Os dois mudam sozinhos, como hoje.
- ( ) Só o interno muda sozinho; o do cliente fica, e o comercial decide se muda.
- ( ) Os dois mudam sozinhos e o comercial recebe um aviso.

**2. Carnaval e Corpus Christi** (A2)
Exemplo: job aprovado na sexta 05/02/2027 com prazo de 1 dia útil. Hoje o sistema marca para segunda 08/02, que é Carnaval.
- ( ) Carnaval (segunda e terça) e Corpus Christi não contam como dia útil.
- ( ) Contam como dia útil (como hoje).
- ( ) A coordenação cadastra a cada ano os dias de folga da Prime.
Há feriado da cidade ou do estado que deva valer para todos os prazos? ( ) Não ( ) Sim (quais)

**3. Prazo interno mudado pela coordenação** (K2)
Exemplo: prazo interno 10/03, prazo ao cliente 11/03. A coordenação muda o interno para 09/03.
- ( ) Vale na hora, sem pedir a ninguém; o prazo ao cliente não muda.
- ( ) Precisa da autorização do comercial.

**4. Prazo ao cliente antes do prazo interno** (K3)
Exemplo: prazo interno 10/03; o comercial quer pôr o prazo ao cliente em 09/03.
- ( ) Não pode: o prazo ao cliente é sempre igual ou depois do interno.
- ( ) Pode, em casos especiais.

**5. Botão "Prorrogar" com o job parado** (J6)
Exemplo: job parado há 4 dias úteis. Hoje existe dentro do stand by um botão, só da coordenação, que adia só o prazo interno pelos dias parados. Vai existir também o "Prorrogar N dias úteis" que você pediu, que adia os dois prazos.
- ( ) Manter os dois botões.
- ( ) Só o novo; com o job parado ninguém mexe em prazo até tirar do stand by.

**6. Juramentada de alemão feita pela equipe** (D4)
Exemplo: juramentada de alemão para português traduzida por alguém da equipe. Hoje o sistema trata o alemão como idioma raro e não cria a preparação (PR JUR), supondo que o tradutor de fora prepara.
- ( ) Está certo, mesmo quando a equipe traduz.
- ( ) Quando a equipe traduz, precisa da preparação.
- ( ) A coordenação acrescenta a preparação à mão quando precisar.

**7. Horário do prazo** (B6)
Exemplo: o cliente precisa até 15/03 às 14h.
Em que tipo de prazo o horário aparece? ( ) Só no fatal ( ) Só quando o cliente pede uma data ( ) Nos dois

**8. Quem libera os jobs dos seus clientes** (N3, N4; já estava na 2ª rodada, sem resposta)
Exemplo: job 21500, de um cliente que você atende.
"Os seus clientes" são: ( ) os jobs em que você é a consultora do orçamento ( ) os clientes marcados como seus no cadastro.
Com o Leonardo ausente, os jobs dele: ( ) você libera ( ) esperam ele voltar ( ) outra pessoa libera (quem).

**9. Cancelar um job em andamento** (O1)
Exemplo: o cliente desiste do job 21500 com a tradução pela metade.
Quem cancela? ( ) Só a coordenação ( ) Coordenação e comercial.
O tradutor de fora que já fez parte: ( ) recebe pelo que fez ( ) a coordenação decide caso a caso.

**10. Liberar um job parado** (J7)
Exemplo: job em stand by porque o cliente sumiu; o trabalho está todo pronto e ele aparece pedindo.
- ( ) Pode liberar direto; a parada termina ali.
- ( ) Precisa tirar do stand by antes.

**11. Atraso** (E8)
Exemplo: prazo na sexta 11/12; na segunda 14/12 o job aparece como "3d atraso" (dias corridos).
- ( ) Está certo, dias corridos.
- ( ) Deveria ser "1d atraso", em dias úteis.

**Podem esperar o teste das telas** (até lá vale o programa de teste)
- O aviso ao financeiro sai quando a janela "Job criado" é fechada, não no clique "Aprovado" (B8): está bom?
- O Leonardo pode "Cancelar aprovação" do job que ele aprovou enquanto a janela "Job criado" está aberta (C4), ou só a coordenação?
- Com o job parado, a coordenação pode marcar como concluído o trabalho que um tradutor de fora entregou (H7)? Hoje não.
- A coordenação pausou o serviço de uma tradutora da equipe: ela pode retomar sozinha? A coordenação quer aviso quando o executor pausa (H3)?
- Quem está no meio de um serviço recebe aviso quando o job para ou volta (J10)? Hoje não.
- O job parou dias antes de alguém marcar: precisa informar a data em que parou (J9)?
- Prazo de etapa definido durante a parada anda de novo ao sair (J5)? Exemplo: parado desde 02/12; em 07/12 a tradução ficou para 15/12; ao sair em 08/12 vira 21/12.
- Escolher o executor de uma etapa com vários arquivos já divide um por arquivo (F3)?
- Certificada com editoração ou legenda também fica sem finalização (D14)?
- Pedir correção ao tradutor quando a revisão foi dividida por documento (L4)? Hoje não pode.
- Etapa reaberta depois do "Disponível para liberar": precisa clicar de novo (N7)? Quem reabre um job já liberado (N8)?
- O cliente escolhe a opção de um "+ idioma" ou de uma etapa da versão dupla: o serviço ligado vai junto para o job (C3)? Hoje não.
- A sugestão do próximo número do TJ e da próxima folha (M5) está boa?
- O novo "Prorrogar N dias úteis" mexe também nos prazos das etapas dos executores (K4)? Hoje a proposta é que não.

## Resumo
117 regras: 85 claras, 22 provisórias, 2 sem fonte, 8 divergentes. Das claras, várias dependem de tela ainda não entregue (I1, L1 a L3, M7, N1, N2, O2, O3).
