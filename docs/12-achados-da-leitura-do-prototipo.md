# 12. Achados da leitura completa do protótipo e das referências

Leitura feita em 05/12/2026 sobre `prototipo/index.html` (1930 linhas, lido por inteiro), `referencias/` (Word, planilhas, fichas, pedidos de alteração) e `dados/historico_planilhas.json`. Este documento registra o que **não está em `docs/01–11`**, o que **contradiz** esses documentos e os **bugs** a não reproduzir. Serve de insumo para o PRD.

> Nenhum dado pessoal (CPF, contas, chaves Pix pessoais) foi copiado para cá.

---

## 1. Como o protótipo funciona por dentro

- Roda dentro do ambiente de artifacts do Claude: `claude.use('db' | 'user' | 'assets' | 'downloads' | 'sample')`. Fora dele não abre.
- Banco tipo Firestore: coleções `clientes`, `pedidos`, `avisos`; documentos `config/equipe` (array inteiro de pessoas), `config/precos`, `config/contador` (inclui `metas['AAAA-MM']` e `impPadrao`).
- Numeração com trava (`acquire`, ttl 6 s, 8 tentativas) e reaproveitamento de números livres.
- `pedidos` são gravados inteiros, sem merge (o último a salvar vence).
- Identidade: `uid` do usuário claude.ai ligado à pessoa pelo botão "Sou eu"; na falta, pelo **primeiro nome**. Coordenação reconhecida também pelos nomes fixos "fernanda" e "vitor".
- `canWrite` vem do compartilhamento do artifact; não há autorização no servidor.
- localStorage: `gt_jo`, `gt_me`, `pt_tema`, `pt_rasc_<id>` (rascunho de orçamento com "Recuperar / Descartar").
- IA usada em dois pontos: ler foto de ficha de executor e ler lista de nomes de arquivos a partir de um print (`ocrArqs`).
- Word: modelos .docx guardados como JSON base64; o preenchimento procura textos literais entre colchetes e clona linhas de tabela. PDF: conversor DOCX→PDF escrito à mão (todas as fontes viram Helvetica).

## 2. Regras de negócio presentes no código e ausentes em `docs/`

### Orçamento e valores
- **Taxa por arquivo da juramentada** (`TAXA_ARQ` Inglês 12, Espanhol 15) é **somada** (arquivos × taxa), não é piso. Só PT↔EN/ES; não se aplica a destino com cotação externa.
- **Extras de cartório**: apostila e reconhecimento = `arquivos × valor do cartório × (1 + acréscimo%)`, acréscimo **padrão 100%**. CDT é valor total digitado. "Taxa de serviço (deslocamento)" e envio (Correios/Motoboy) aparecem conforme a entrega. Existe a entrega **Etiqueta**.
- **Apostilamento avulso**: `qtd × cartório × (1 + %)` + taxa de serviço, % padrão 100.
- **Urgência** não incide sobre extras de cartório, taxa de serviço, envio, Interpretação e Apostilamento.
- **Mínimo do cliente** aplicado **antes** do desconto; copiado do cliente só enquanto é orçamento (congela na aprovação).
- Desconto é zero em orçamento só de Apostilamento.
- **Opções**: cada opção é calculada como orçamento separado; o total listado é o **menor**; o prazo geral é o maior. No protótipo cada serviço é uma opção; no sistema, as etapas da versão dupla e o "+ idioma" ficam na mesma opção (T-196, `docs/04`).
- **Arredondar** = próximo múltiplo de R$ 5 para cima.
- **Valor por arquivo**: rateio de formatação por páginas → palavras → igual; diferença de arredondamento vai para o último arquivo.
- **Tabela de preço do cliente** é por serviço e direção (`simVer, simTrad, jurVer, jurTrad, rev` + unidades), não por par. `regras` do cliente é texto livre ("Particularidades do trabalho").
- Cotação externa: acréscimo padrão **100%**; atalhos +50/+80/+100/+200/+300%.
- `aguardaForn` também fica verdadeiro quando há envio físico/cartório sem valor de envio.
- Alerta de formatação: "Não aplicável" com PDF/imagem → caixa "Conferi: não há diagramação…".
- Contagem de páginas de PDF/Office e detecção de PDF digitalizado automáticas.

### Prazo
- Base: hoje, ou o próximo dia útil se hoje não é útil. Laudas somam **por destino**; páginas de editoração e minutos de vídeo multiplicam pelo número de destinos. Extras sem "+ dias úteis" bloqueiam a sugestão.
- Feriados: 9 fixos nacionais (inclui 20/11) + Sexta-feira Santa. Sem Carnaval, Corpus Christi ou locais.
- Prazo ao cliente no e-mail/Word é contado a partir de `criadoEm`.
- Só Interpretação: prazo = data/hora do primeiro evento, tipo Fatal.
- Horário só no prazo Fatal; padrão 18:00.

### Jobs, etapas e alocação
- Com vários destinos, etapas de preparação (TRN, PR JUR, PR SIM, DGR, MM) são criadas uma vez; as demais, por destino.
- Revisão seguida de tradução "mesmo arquivo" vira **REV ORG**.
- `TRD_EXT_COMUNS` (dois tradutores externos fixos) no topo da lista de TRD sem par definido.
- Escolher executor numa etapa com 2+ arquivos divide automaticamente "um por arquivo".
- REV com `revFin` concluída marca a FIN como concluída.
- `propagaPal` copia as palavras para TRD, REV, FIN, TRN, MM, REV ORG seguintes.
- **Correções**: "Pedir correção ao tradutor" (TRD externa) cria nova TRD+REV com custo 0; "Correções → devolver para EDT" cria nova EDT+CONF EDT com custo 0.
- **Parciais (PC)**: intervalos de páginas, mínimo 2, replicáveis nas etapas seguintes (exceto ASS, CERT, RF, APOST, CDT).
- **TJ**: 1 TJ por arquivo (`tjAte − tjDe + 1 = arquivos`), sugere próximo número livre do livro e o livro do último job; mínimo 4 dígitos.
- Arquivos do cliente renomeados `ORG_01_job_nome` (havia um gerador de .bat para renomear).
- Stand by tem também o botão "Prorrogar prazo em N d.u." (`stbyComp`).

### Financeiro
- Documento fiscal: `cond.doc` = `nf` | `invoice` | `sem`. O modo `fatura` virou legado.
- **Impostos e margem**: `impPct` por job (padrão global `impPadrao`); líquido = bruto − imposto; margem = líquido − custos externos.
- **Meta mensal**: meta diária = meta ÷ dias úteis do mês; acompanhamento do período.
- **Pendência de faturamento** `fatPend {tipo: pc|dados|aprov|outro}` bloqueia "Registrar emissão".
- Descrição sugerida da NF montada automaticamente.
- Previsão de recebimento `recPrev` (manual → vencimento → aprovação → fim do mês + dias → prazo + dias).
- Vencimentos, follow-up e "sem resposta há 30 dias" contam **dias corridos**.
- Anexos: PDF da NF e comprovante de pagamento.
- Pagamento a fornecedor: modos no formulário `aprov`, `d30`, `dias`, `mes20`, `outro`. Formas `FPAG` = Pix, Transferência, Boleto, Depósito, Outro.
- Nomes digitados numa cotação viram **pessoa EXT automaticamente** (regra manual, pagamento 30 dias).

### Word
- Modelo da Fernanda quando o consultor é ela **ou** tem função Coordenação.
- Assinatura e cargo fixos no código ("Sales Manager" / "Managing Partner"); imagem de assinatura removida para quem não é o Leonardo.
- PF no modelo padrão: "Chave pix (CNPJ)" fixa no código. Modelo da Fernanda tem chave Pix **pessoal** fixa no próprio .docx.
- Modelo da Fernanda usa a fonte "High Empathy" e Arial Narrow.

## 3. Contradições a decidir com a Fernanda

| # | Assunto | Docs dizem | Código / referência diz |
|---|---|---|---|
| 1 | Italiano é idioma raro? | Glossário: não é raro | Código cota externo (fora de `LINT`); docs/04 concorda com o código |
| 2 | Alemão na tradução simples é "raro"? | Raro na simples = sem alfabeto latino | `parRaro` usa a lista de 5 idiomas e esconde os internos na TRD |
| 3 | TJ obrigatório para | Inglês, espanhol e francês | Alterações item 12: "a TJ diz respeito apenas ao inglês" |
| 4 | Sugestão de prazo com fornecedor | Prazo do fornecedor + 3 dias úteis | Vira "manual"; o cálculo +3 está morto |
| 5 | Versão dupla direta | Só ES↔EN | Qualquer par entre PT/EN/ES/FR vai direto |
| 6 | Taxa "mínima" por arquivo | Mínimo | É somada por arquivo |
| 7 | ALC some ao iniciar etapa | Sim | Bug: só some ao concluir |
| 8 | "TRD/REV" na alocação | Opção "revisão em paralelo" | Alterações item 25: não precisa existir |
| 9 | Liberação | Coordenação marca "Disponível" → comercial libera | Botão "Salvar e liberar (LIB)" pula o comercial |
| 10 | Perfil Financeiro | Financeiro e job | Vê todas as abas |
| 11 | Vencimentos e follow-up | "Dias úteis" é regra geral | Dias corridos |
| 12 | Modo de pagamento `fatura` | Existe | Legado; substituído por `cond.doc = invoice` |
| 13 | Custo interno | Não citado | Planilha de custos custeia trabalho interno por lauda e calcula % custo/valor |
| 14 | "Aguardando informação do cliente" | Pendência sem resposta | Gravado mas nunca exibido |
| 15 | Campos de cliente | `docF`, `urg`, `regras` = preços | `docFiscal`, `urgPct`, `regras` = texto livre |

### Resolvidas na 1ª rodada com a Fernanda (07/12/2026, `gestao/tarefas/T-35.md`)

| # | Decisão |
|---|---|
| 3 | TJ para inglês, espanhol e francês; guardar folha inicial e final; troca de livro à mão. Desde 29/12/2026 (T-192) as folhas não aparecem na tela; o gravado continua no banco. |
| 6 | A taxa por arquivo é somada, com opção de isentar (no sistema, por item). |
| 8 | A opção "TRD/REV" fica. |
| 9 | O comercial libera só depois do clique da coordenação; a coordenação não libera, exceto os jobs dos clientes dela. |
| 10 | Financeiro sem Calendário nem fila da equipe; altera clientes; só consulta dados dos externos; nos jobs vê só a situação. |
| 11 | Vencimento conta da entrega ou da nota, conforme o cliente, e passa ao próximo dia útil. Follow-up e "sem resposta há 30 dias" seguem em dias corridos (provisório). |
| 13 | O custo da equipe interna entra desde o começo (como calcular: 2ª rodada). |
| 15 | O preço depende do idioma, para todos. **Encerrada em 09/12/2026 (T-123):** cada cliente tem os seus preços por serviço e direção; o que ele não tem vem de uma tabela padrão da Prime por serviço, direção e tipo de cliente (em reais, sem faixas por idioma). |

## 4. O que está nas referências e não está em `docs/`

- **Tabelas de cobrança por juramentado** (`Calculo_de_Juramentadas_2026.xlsx`), por documento/TJ:
  - Vivian: até 2 páginas R$ 12; acima, 12 + (p − 2) × 2.
  - Jeferson: 1 folha R$ 12; até 3, R$ 15; 4ª a 10ª +R$ 3/folha; acima de 10, 36 + (f − 10) × 2.
  - Júnia: palavras ÷ 180 × 18 (traduz e assina) ou × 10 (só assina).
  - Dari (inativa): regras antiga e 2025, com preço físico diferente e "descontar última página".
  - Coluna "Verificado" para conferir antes de pagar.
- **Livro de TJ por juramentado** com numeração própria (Vivian reinicia por ano; Jeferson troca de livro a cada 500 folhas e controla folha inicial/final).
- **Custo interno**: a planilha de custos custeia o trabalho interno por lauda de 180 palavras e mostra "economias internas".
- Formatações e entregas do histórico que faltam no sistema: Editoração com/sem minuta, Bicolunado, Caso especial, Digital+Etiqueta, Simples+Certificação.
- Siglas antigas fora do glossário (CONS, DSP TRD, DSP REV, MMI, MMF, IMP, BI, SRT, APL, CONF LEG, REV TRD, INT, EQUIP) e siglas de assinatura por pessoa: precisam de tabela de conversão para o histórico.
- Ficha de executor existe em **duas versões** do formulário; tem campos sem lugar no modelo (RG, nascimento, endereço, endereço do cartório, várias contas, titular com CNPJ, serviços Editoração/Transcrição/Legendagem/Interpretação consecutiva × simultânea).
- Numeração: orçamentos antigos com prefixo "U"; consultores inativos ou parceiros no histórico.
- Histórico (`historico_planilhas.json`): 4.909 registros, prazos de 07/2024 a 12/2026; alimenta também o **Calendário**; tem registro suspeito (job 22933 / orç. 37164) e erros de digitação a normalizar.
- Pedidos de alteração 1–28: todos implementados no protótipo; os itens 10, 14, 22, 26 e 27 trazem detalhes de tela que `docs/` resume pouco (histórico com hora de início, botões da CONF EDT, observação de liberação antes do prazo, executor vê só a sua parte, chip "REV+FIN").
- O exemplo de Word gerado tem número interno (34381) diferente do nome do arquivo (34384): testar que sempre batem.

Decisão de 07/12/2026 sobre esta lista: o histórico das planilhas (e a conversão das siglas antigas), a coluna "Verificado" e a leitura de ficha por foto **não precisam** entrar no sistema.

## 5. Bugs e dívida técnica a NÃO reproduzir

1. Dinheiro em float e `custoMan` como string com vírgula; `num()` quebra "1.234,56". → centavos inteiros.
2. Moedas misturadas (cotação com "R$" fixo em orçamento USD; margem soma custo em R$ com receita em USD). → **sem objeto desde a T-140 (09/12/2026):** o sistema é só em reais.
3. Desmarcar etapa ou voltar status zera `pago` e apaga o registro de pagamento ao fornecedor.
4. "A pagar" e "Pagos" recalculam o custo na hora: mudar a regra altera o histórico. → gravar o valor pago.
5. Custo de partes com fornecedores diferentes não é separado.
6. ASS gratuita se o executor fez TRD em **qualquer** item do job, não no mesmo item.
7. `aprova` regenera as etapas e apaga prazos/custos já preenchidos.
8. Stand by: prorrogação pode ser aplicada duas vezes.
9. "Ver como" não bloqueia todas as gravações; nenhuma autorização no servidor.
10. Identidade e regras ligadas ao primeiro nome (capacidades, assinatura, modelo, fornecedor da cotação). → IDs e configuração.
11. Bloco "Processos sem executor" inalcançável; vários trechos mortos (`porExt`, `jobFlags`, `EXEC_FIX || ...`, ações sem botão).
12. Aviso "faturar" gerado mesmo com `cond.doc = sem`.
13. Placeholders ainda presentes (contra `docs/09`): "ex.: 119", "ex.: nome@dominio.com", "Arquivos (ex.: 01-03)" etc.
14. Regras de cobrança com unidade `palavra`/`fixo`/`ff` viram `lauda` ao salvar no editor (perda de dados).
15. Exclusões físicas sem lixeira; IDs gerados com `Math.random`.
16. CNPJ, chave Pix, cargos e nomes fixos no código. → tabela de configuração. Resolvido no Word do orçamento (T-66): chave Pix, nome de assinatura, cargo, imagem e modelo vêm de Configurações.
17. Lista de idiomas com "Chinês" e "Mandarim" duplicados.
18. Gerador de PDF e conversor DOCX→PDF próprios. → resolvido no PDF do orçamento (T-67, 08/12/2026): biblioteca pronta (pdfmake) no navegador, sem conversor próprio, com letras embutidas que desenham acentos, "ç", "US$" e "→" (nada vira "?").
19. Janela "Dar baixa" sugere a forma "Pix", que não existe na lista de formas do cliente (`baixaForm`, `FORMAS`). → padrão "Transferência/Pix" em R$ e "Wire/Swift" em US$. **Sem objeto desde a T-140 (09/12/2026):** tudo é em R$, a forma sugerida é sempre Transferência/Pix.
20. Job de valor zero não tem situação financeira (`finSt`), por isso nunca vai para o Arquivo e fica para sempre em "Liberados" (`arqJob`, filtro `libd`). → decidido (07/12/2026): trabalho sem cobrança vira job e, entregue, vai ao Arquivo (T-120).
21. PJ com pagamento antecipado recebe o aviso "emitir nota" na liberação (`savePed`), mas nunca aparece em "A faturar" (`finSt` devolve "Aguardando pagamento"). → decidido (07/12/2026): na empresa que paga adiantado, a nota é emitida quando o dinheiro entra (T-86, T-87).

## 6. Pendências de dados

- **Falta o arquivo `dados/prime-dados-AAAA-MM-DD.json`** (exportação do protótipo). Sem ele não há migração de orçamentos, jobs, clientes e equipe. Deixou de ser necessário em 07/12/2026: só os clientes são trazidos, das planilhas (`docs/10`).
