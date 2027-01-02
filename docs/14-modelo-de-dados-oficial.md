# 14. Modelo de dados oficial

Mapa único das tabelas do sistema (fases 1 a 7). Substitui `docs/08` como referência de modelo; `docs/08` continua valendo como descrição do **protótipo** (origem da migração).

---

## 0. Como ler

- **Status**: esboço aprovado para começar a Fase 1. A **Fase 1 está detalhada em nível de coluna** (§4): as tarefas T-13 a T-19 e T-23 escrevem as migrações a partir daqui, sem redesenhar. As **fases 2 a 7 estão em nível de entidade** (§5 a §10): finalidade, chaves e campos principais; a coluna exata é decidida na fase.
- **Quem detalha cada parte**: a tarefa de cada fase (ver §18). O planejador da fase parte deste documento e registra na spec o que mudar.
- **Regra de evolução**: toda tarefa que cria ou altera tabela **atualiza este documento no próprio PR** (tabela, colunas, acesso, mapeamento). Migração nova sempre em arquivo novo; nunca editar migração aplicada. **Tabela nova ou função executável nova também ganha o caso de permissão no mesmo PR** (`scripts/rls/casos/tabelas.mjs` e `funcoes.mjs`, T-04): quem lê, insere e altera por perfil, conforme §3.1; o `npm run verify` falha se faltar.
- **Fontes**: `docs/02` a `docs/08`, `docs/12`, `AGENTS.md`, a migração `supabase/migrations/20261205000000_fundacao.sql` e o protótipo (referência de comportamento). As decisões D1 a D32 citadas vêm da spec da T-12 (`gestao/tarefas/T-12.md`).
- **Padrão provisório**: onde há pergunta aberta para a Fernanda (T-20 e `docs/12` §3), o modelo comporta as duas respostas e os **valores iniciais seguem o protótipo** até a resposta.
- Os blocos de código deste documento são **esboço**, não SQL para executar.

---

## 1. Convenções

### 1.1 Nomes e chaves (D1)
- `snake_case`, tabelas no plural, nomes de domínio em português iguais aos de `docs/02` (`orcamento`, `job`, `etapa`, `prazo_cliente`).
- Chave primária `id uuid primary key default gen_random_uuid()`. Exceções justificadas: tabelas 1:1 usam a chave do pai (`pessoa_id`, `cliente_id`); tabelas de referência usam código legível (`idiomas.codigo`, `tipos_etapa.codigo`, `funcoes.nome`); linha única usa `id boolean` (padrão da T-14); `auditoria` usa `bigint identity` (volume e ordem).
- Toda tabela tem `criado_em timestamptz not null default now()` e `atualizado_em timestamptz not null default now()`, com o gatilho existente `tocar_atualizado_em()`.
- Tabelas de negócio (cadastros, orçamentos, jobs, financeiro) têm `criado_por uuid references pessoas(id) default pessoa_atual_id()` (padrão da T-16; nulo quando é script de importação).
- Chave estrangeira escrita com `on delete restrict` explícito (o padrão do Postgres é `no action`, que só checa no fim do comando); nada se apaga em cascata. `on update cascade` só em FK para código de tabela de referência (`tipos_etapa`, `funcoes`). Exceção (T-51, D2): as FKs compostas `(pai_id, moeda)` da família do orçamento usam `on update cascade` para a moeda acompanhar a do orçamento (§5).

### 1.2 Dinheiro e moeda (D2, D3)
- **Totais, valores a receber e a pagar**: `numeric(14,2)`.
- **Preço unitário** (preço por palavra/lauda do cliente e regra do fornecedor): `numeric(14,4)`, porque preço por palavra tem fração de centavo (ex.: R$ 0,0850). Decisão D3, aprovada pelo desenvolvedor em 06/12/2026; a regra 3 do `AGENTS.md` foi atualizada neste PR.
- **Sempre** uma coluna `moeda` (enum `moeda`: `BRL`, `USD`, `EUR`, `CAD`) na mesma linha do valor. **Desde a T-140 (09/12/2026) o sistema trabalha só em reais**: toda coluna do tipo `moeda` (e `configuracao_empresa.moeda_precos`) tem `check (moeda = 'BRL')`, e a migração `20261210100000` abortou se achasse linha fora do real (nada é convertido nem apagado). O enum mantém os quatro valores, porque o Postgres não retira valor de enum sem recriar o tipo; recriá-lo só com `BRL` fica para a parte 7 da T-140. No domínio, `Moeda` é só `'BRL'`; câmbio e cotação do dia deixaram de existir.
- No domínio (`src/domain`): totais em **centavos inteiros**; preço unitário em decimal exato (inteiro na escala 4, `lerDecimalBR(texto, 4)` de `src/domain/dinheiro.ts`, planejado nas T-17/T-18). Nunca `float`.
- Valores dentro de `jsonb` (faixas de cobrança) são **centavos inteiros**, nunca número decimal (o JSON vira `float` no JavaScript).

### 1.3 Percentuais e quantidades (D4)
- Percentual: `numeric(6,2)` (urgência, desconto, BV, acréscimo). Aceita 300% (atalho de cotação). Guardado como número de 0 a 999,99 (100 = 100%). Exceção já planejada: `configuracao_empresa.imposto_padrao_pct numeric(5,2)` (T-14; imposto vai de 0 a 100, cabe).
- Palavras, páginas, imagens, arquivos, documentos: `integer` (`check (>= 0)`).
- Laudas: `numeric(10,2)` quando gravadas (normalmente calculadas: `palavras × 1,15 / 160`, regra de domínio).
- Duração de áudio/vídeo: `integer` em **segundos** (o protótipo guarda `dur`).
- Dias úteis de prazo: `smallint`.

### 1.4 Datas, horas e fuso (D5)
- Datas de negócio (prazos, emissão, vencimento, cliente desde, follow-up, início e fim de stand by): `date`.
- Hora do prazo: `time` separada, usada só no prazo do tipo **data** do orçamento (o antigo "Fatal" do protótipo, que na prática era fatal ou data; padrão 18:00 = `hora_padrao_fatal`, `docs/12` §2 Prazo). "Sem horário definido" = sem hora.
- Eventos (criado, enviado, aprovado, iniciado, concluído, liberado, pago, lido): `timestamptz`.
- "Hoje" e dias úteis são calculados em `src/domain` no fuso `America/Sao_Paulo` (T-13: `hoje()`, `dataDeInstante()`). O banco **não** calcula dias úteis; guarda só os feriados extras (§4.14).
- Prazo gravado é dado: um feriado cadastrado depois não recalcula prazos já gravados (T-13).

### 1.5 Exclusão lógica (D6)
- Nenhuma tabela de negócio tem política de `DELETE`.
- Cadastros: `ativo boolean not null default true` + `desativado_em timestamptz`.
- Orçamento: `arquivado_em` + `motivo_arquivamento` (reabrir = limpar `arquivado_em`, com auditoria).
- Job: `cancelado_em` + `motivo_cancelamento`; "Cancelar aprovação" (clique por engano) = `aprovacao_desfeita_em` (§6).
- **Ligações de configuração** (`pessoa_capacidades`, `pessoa_pares`, `cliente_precos`, e também `cliente_solicitantes` e `regras_cobranca`) têm `ativo boolean not null default true` (e `desativado_em` onde a spec da tarefa prevê): "remover" = `ativo = false`; "adicionar de novo" = reativar a mesma linha (*upsert*). Sem `delete` para ninguém (regra 7).
- Linhas filhas de orçamento (opção, item, destino, intérprete, arquivo, extra, evento, página prevista) podem ser apagadas **enquanto o orçamento não foi aprovado** (o × do arquivo, remover item). Depois da aprovação, nada se apaga. É a primeira exceção à regra 7 (§1.10 C), aplicada **provisoriamente** na T-51: só `salvar_orcamento` apaga (ninguém tem `delete`), e a auditoria guarda a linha inteira com o autor.
- Parte de etapa **nunca trabalhada** (e as suas linhas de `parte_arquivos`) pode ser apagada ao redividir, desfazer a divisão ou remover a parte na janela do job. É a segunda exceção à regra 7 (§1.10 F, T-71): só `salvar_alocacao` apaga (ninguém tem `delete`), a auditoria guarda a linha inteira com o autor, e `job_parciais` nunca se apaga.
- **"Tirar do job"** (T-162): o arquivo, o idioma ou o serviço que sai do pedido **aprovado** tem a linha do pedido apagada. É a terceira exceção à regra 7 (§1.10 H): só por dentro de função `security definer` (parte B4), com a auditoria guardando a linha inteira e o autor, o histórico em `job_retiradas` e a cópia congelada anterior do job em `job_mudancas.copia_anterior`. Etapas, partes, eventos, palavras, custos e TJs **nunca** se apagam: a etapa que sai fica com `removida_em`, e as ligações dela com o pedido viram nulas (`on delete set null`), só depois de a linha sair (§6, "Mudança no pedido").

### 1.6 Enum × tabela de referência (D7)
- **Enum Postgres** para conjuntos fechados e estáveis, que só mudam com código novo (perfil, moeda, tipo de cliente, tipo de prazo, documento fiscal, unidade, direção). Lista completa em §11.
- **Tabela de referência** para listas que a coordenação (ou uma resposta da Fernanda) pode mudar: `funcoes`, `idiomas`, `tipos_etapa`, `condicoes_pagamento`, `formas_pagamento`, `taxas_arquivo`; depois `modelos_documento` (Fase 2) e `siglas_legadas` (Fase 6). Mudar valor é dado, não migração.

### 1.7 Rastro de importação (D8)
- `id_legado text unique` e `origem origem_registro not null default 'sistema'` (`sistema`, `prototipo`, `planilha`) em `pessoas`, `clientes`, `orcamentos` e `jobs`.
- Permite reimportar sem duplicar (T-23 e Fase 7): a importação faz *upsert* por `id_legado`. Substitui o campo `importado` do protótipo.

### 1.8 Permissões (resumo; detalhe em §3)
- Toda tabela nasce com `enable row level security` e políticas explícitas de `select`, `insert` e `update`. Sem política de `delete` (as exceções da regra 7, §1.5 e §1.10 C, F e H, apagam só por dentro de função `security definer`, sem política nem grant de `delete`).
- **Grants explícitos em toda migração de tabela.** No projeto de homologação as tabelas novas não recebem privilégios automáticos, e a RLS sozinha resulta em "permission denied" até para a coordenação (constatado na T-13). Por isso cada migração faz `revoke all on <tabela> from anon` e concede a `authenticated` só o que as políticas usam (`select`, e `insert`/`update` quando houver política de gravação); `delete` para ninguém. Funções novas: `revoke execute … from public, anon` e `grant execute … to authenticated` (ou só a `service_role`, nas funções da T-19). Modelo: `supabase/migrations/20261205130100_feriados_extras_permissoes.sql` (T-13). `pessoas` também está sem grants na homologação e nenhuma migração na main corrige isso; a spec da T-16 (primeira a alterar `pessoas`) ainda não prevê: **o gerente acrescenta** à T-16 uma migração nova com os grants de `pessoas` (não editar a fundação).
- Mudanças de estado com regra (aprovar, liberar, stand by, alterar prazo, numeração) são **funções `security definer`** chamadas pelo app; elas conferem perfil e estado. As políticas de `update` direto ficam restritas a quem edita a linha inteira.
- Orçamento (T-51): o cabeçalho tem `insert`/`update` **por coluna**, só nas colunas editáveis; marcos (enviado, arquivado, documento final, valor revisto, mínimo) e número ficam sem grant e só funções os gravam. As 8 tabelas filhas só se gravam por `salvar_orcamento` (§5); a 9ª, `orcamento_parcelas` (T-83 B5-2), só por `salvar_orcamento_e_parcelas` (§3.2).

### 1.9 Valores calculados × gravados
- **Calculados (não gravados)**: status do orçamento, status do job, situação financeira (`finSt`), laudas, campos-resumo do pedido (serviço, idiomas, palavras do cabeçalho). Ficam em `src/domain` e, quando preciso em lista, em visões.
- **Gravados**: totais do orçamento (sistema e manual) e o que congela na aprovação; custo do fornecedor ao concluir a parte; marcos de tempo (enviado, aprovado, pronto, liberado).

### 1.10 Divergências em relação ao `AGENTS.md` (para o gerente aprovar)

| # | Regra do AGENTS.md | O que o modelo faz | Situação |
|---|---|---|---|
| A | Regra 3: dinheiro em centavos / `numeric(14,2)` | Preço unitário em `numeric(14,4)`; totais seguem `numeric(14,2)` | **Aprovada** (D3, 06/12/2026); regra 3 atualizada neste PR |
| B | Regra 6: CPF visível só para coordenação e financeiro | Documento fiscal do **cliente** (CPF/CNPJ/Tax ID) também lido pelo comercial, que emite a nota; dados bancários e CPF/CNPJ de pessoas continuam só coordenação e financeiro | **Aprovada** (D16, 06/12/2026); regra 6 atualizada neste PR |
| C | Regra 7: nunca apagar dado real | Filhos de orçamento ainda não aprovado (opção, item, destino, intérprete, arquivo, extra, evento, página prevista) podem ser apagados na edição (D6), só por `salvar_orcamento` e com auditoria da linha inteira; as ligações de configuração seguem a regra 7 (coluna `ativo`, §1.5) | **Aplicada provisoriamente na T-51**; aprovação final na Fase 2 |
| D | Convenção "valores em snake_case" | O enum existente `tipo_pessoa` usa `INT`/`EXT` (maiúsculas), herdado da fundação | Mantido (mudar exigiria recriar o tipo); só registro |
| E | Regra 4: prazos em dias úteis | Vencimentos, follow-up e "sem resposta há 30 dias" são `date` e o modelo não decide a contagem | Contradição #11 (`docs/12` §3), decide na Fase 5; o modelo serve às duas |
| F | Regra 7: nunca apagar dado real | Na janela do job, a parte de etapa que **ninguém começou a trabalhar** (sem início, conclusão, palavras contadas, evento de trabalho, palavras por arquivo nem histórico de prazo) é apagada ao redividir, desfazer a divisão ou remover a parte, junto com as suas linhas de `parte_arquivos`; só `salvar_alocacao` apaga (ninguém tem `delete`), a auditoria guarda a linha inteira com o autor e o contexto "alocação do job N", os avisos da parte ficam com `parte_id` nulo (§7) e `job_parciais` nunca se apaga. Parte com qualquer histórico nunca sai ("Esta parte já tem histórico e não pode ser removida.") | **Aprovada** pelo desenvolvedor em 07/12/2026 (T-71 D4); alternativa recusada: marcar a parte como removida, o que mexeria em cerca de 12 funções de trabalho |
| G | Regra 7: nunca apagar dado real | Ao trocar o executor de uma parte de etapa, o gatilho de `job_etapa_partes` apaga **toda** linha de `custos` da parte que não tenha pagamento em vigor: a de valor informado à mão, a que já tinha voltado ao calculado e a de pagamento já estornado (o valor ou o cálculo era do fornecedor anterior; o novo executor volta ao custo calculado ou "a informar"). Depois da troca, a ligação entre um pagamento estornado e a parte deixa de existir no banco (o pagamento estornado continua em `pagamentos_fornecedores`; a T-89 não pode contar com `custos.pagamento_id` para achar a parte). Só o gatilho apaga (ninguém tem `delete`), a auditoria guarda a linha inteira com o autor. Custo pago (pagamento em vigor) nunca se apaga: trocar o executor é recusado | **Aprovada na revisão do PR #116** |
| H | Regra 7: nunca apagar dado real | **"Tirar do job"** depois de aprovado (T-162 M9, D2): o arquivo, o idioma ou o serviço que sai tem a linha do pedido (`orcamento_*`) apagada, só por função `security definer` (T-162 B4; ninguém tem `delete`), com a auditoria guardando a linha inteira e o autor, uma linha em `job_retiradas` (descrição montada antes de apagar, classe e motivo) e a cópia congelada anterior do job inteira em `job_mudancas.copia_anterior`. Etapas, partes, eventos, palavras, custos e TJs nunca se apagam: a etapa que sai recebe `removida_em` e perde item e destino só quando a linha sai (gatilhos de §6). Alternativa recusada: coluna `retirado_em` nas linhas do pedido (todas as leituras do pedido, totais, Word, PDF, listas, executor e custos teriam de filtrar) | **Aprovada** pelo desenvolvedor em 11/12/2026 (T-162 D2); estrutura na T-162 B1, gravação na B4 |

**1ª rodada com a Fernanda (07/12/2026; `gestao/tarefas/T-35.md`).** O modelo abaixo descreve o que existe; estas decisões ainda o mudam, nas tarefas indicadas: o comercial também corrige arquivo a mais ou a menos depois de aprovado (hoje só a coordenação edita orçamento aprovado, D-13; T-77); o executor vê só a parte dele (hoje `minhas_tarefas()` devolve o job inteiro, D-06; a leitura cortada `fila_do_executor`/`historico_do_executor`/`job_do_executor` já existe, §3.3; T-124); comercial e financeiro deixam de ler etapas e executores (T-125); preço padrão por idioma (T-123); vencimento, cotação, parcelas e estorno (§17.2; T-83).

---

## 2. Mapa de entidades por fase

### 2.1 Tabela geral

Legenda de acesso: **C** coordenação, **Co** comercial, **F** financeiro, **E** executor; L = lê, G = grava (insere/altera). "Todos" = qualquer pessoa logada e ativa. Auditoria: **S** = gatilho genérico com valores; **S\*** = só nomes das colunas alteradas (sensível); **N** = sem auditoria (a própria tabela já é histórico, ou é somente leitura).

| Entidade | Fase / tarefa | Finalidade | PK | FKs | Acesso | Aud. | Exclusão |
|---|---|---|---|---|---|---|---|
| `pessoas` | 0 (existe) + T-16, T-19 | Cadastro único (internos e externos) | `id` | `user_id`→auth.users, `funcao`→funcoes, `criado_por` | L C, Co, F; executor só a própria linha (T-152); G C (login só pela Edge Function, T-19) | S | `ativo` + `desativado_em` |
| `funcoes` | 1 / T-16 | Funções da equipe, com marcas `administrativa` e `consultor` | `nome` | — | L todos; G C | S | `ativo` |
| `pessoa_capacidades` | 1 / T-16 | Etapas que cada interno faz, prioridade na lista e "mais comuns" de externos | `id` | pessoas, tipos_etapa | L C; G C | S | `ativo` |
| `externos` | 1 / T-17 | Dados de fornecedor externo (categorias, como recebe) | `pessoa_id` | pessoas, formas_pagamento | L C, Co, F; G C | S | segue `pessoas.ativo` |
| `pessoa_pares` | 1 / T-17 | Pares de idiomas de cada externo | `id` | pessoas, idiomas ×2 | L C, Co, F; G C | S | `ativo` + `desativado_em` |
| `regras_cobranca` | 1 / T-17 | Como o fornecedor cobra, com vigência | `id` | pessoas, tipos_etapa | L C, F; G C (F: T-20 #10) | S | `ativo` + `desativado_em`; `vigente_ate` |
| `pessoas_dados_sensiveis` | 1 / T-17 | CPF/CNPJ e dados bancários de pessoas | `pessoa_id` | pessoas | L C, F; G C (F: T-20 #10) | S\* | não apaga |
| `clientes` | 1 / T-18 | Cadastro de clientes e condições comerciais | `id` | pessoas (atendente), condicoes_pagamento, formas_pagamento | L C, Co, F; G C, Co, F (F: T-20 #10) | S | `ativo` + `desativado_em` |
| `cliente_solicitantes` | 1 / T-18 | Contatos (solicitantes) do cliente | `id` | clientes | L C, Co, F; G C, Co, F | S | `ativo` |
| `cliente_precos` | 1 / T-18 | Tabela de preço do cliente | `id` | clientes, idiomas ×2 | L C, Co, F; G C, Co, F | S | `ativo`; `valor` nulo = sem preço |
| `precos_padrao` | 2 / T-123 | Tabela padrão de preços da Prime (por serviço, par e tipo de cliente) | `id` | idiomas ×2 | L C, Co, F; G C | S | `ativo`; só reais |
| `cliente_dados_fiscais` | 1 / T-18 | CPF/CNPJ/Tax ID do cliente | `cliente_id` | clientes | L C, Co, F; G C, Co, F | S\* | não apaga |
| `idiomas` | 1 / T-17 | Lista de idiomas e suas propriedades | `codigo` | — | L todos; G C | S | `ativo` |
| `taxas_arquivo` | 1 / T-17 | Taxa por arquivo da juramentada, por idioma | `idioma_codigo` | idiomas | L todos; G C | S | `ativo` |
| `tipos_etapa` | 1 / T-16 | Etapas de produção (TRN … CDT) | `codigo` | — | L todos; G C | S | `ativo` |
| `condicoes_pagamento` | 1 / T-18 | Condições de pagamento do cliente | `codigo` | — | L todos; G C | S | `ativo` |
| `formas_pagamento` | 1 / T-17 (estrutura da T-18) | Formas de pagamento (cliente e fornecedor) | `codigo` | — | L todos; G C | S | `ativo` |
| `configuracao_empresa` | 1 / T-14 | Linha única: CNPJ, Pix, cartório, imposto, parâmetros | `id` (boolean) | — | L C, Co, F; G C (imposto: C, F só por `salvar_imposto_padrao`, T-168) | S | não apaga |
| `assinaturas_consultores` | 1 / T-14 | Cargo e modelo de Word por consultor (nome de assinatura fica em `pessoas`) | `pessoa_id` | pessoas | L C, Co, F; G C | S | não apaga |
| `consultores_pix` | 2 / T-121; aposentada na T-175 | **Sem uso** (o Pix de todo documento é o da empresa). Guarda a chave Pix própria que cada consultor chegou a ter | `pessoa_id` | pessoas | L C; ninguém grava | S, sem valores | não apaga |
| `feriados_extras` | 1 / T-13 | Feriados além dos nacionais (locais, pontes) | `id` | — | L todos; G C | S | `ativo` |
| `contadores` | 1 / T-42 | Último número de orçamento e de job | `tipo` | pessoas (`atualizado_por`) | L C, Co; G C, Co (só `ultimo`, ajuste) | S | não apaga |
| `numeros_livres` | 1 / T-42 | Números liberados para reaproveitar | `id` (`unique (tipo, numero)`) | pessoas (`liberado_por`) | L C, Co; G só por função | S | `usado_em` (linha reaberta, nunca apagada) |
| `auditoria` | 1 / T-15 | Quem mudou o quê, quando | `id` (bigint) | — | L C; G só gatilho | N | nunca |
| `orcamentos` | 2 / T-51 | Cabeçalho do orçamento | `id` | clientes, cliente_solicitantes, pessoas ×3, condicoes_pagamento, formas_pagamento | L C, Co, F; G C, Co (colunas editáveis; marcos só por função) | S | `arquivado_em` |
| `orcamento_opcoes` | 2 / T-51 | Opções do orçamento e total de cada uma | `id` | orcamentos (com moeda) | L C, Co, F; G só por função | S | delete só antes de aprovar (pela função) |
| `orcamento_itens` | 2 / T-51 | Itens (serviço, origem, formatação, vídeos) | `id` | orcamento_opcoes (com moeda), idiomas, orcamento_itens ("+ idioma") | idem | S | idem |
| `orcamento_item_destinos` | 2 / T-51 | Destinos do item, preço e cotação de fornecedor | `id` | orcamento_itens (com moeda), idiomas, pessoas (fornecedor) | idem | S | idem |
| `orcamento_destino_profissionais` | 2 / T-51 | Intérpretes da cotação de interpretação | `id` | orcamento_item_destinos (com a moeda do fornecedor), pessoas | idem | S | idem |
| `orcamento_item_arquivos` | 2 / T-51 | Arquivos do cliente por item | `id` | orcamento_itens | idem (E pela fila, Fase 4) | S | idem |
| `orcamento_item_extras` | 2 / T-51 | CDT, apostila, reconhecimento, taxa, envio, etiqueta | `id` (`unique (item_id, tipo)`) | orcamento_itens (com moeda) | idem | S | idem |
| `orcamento_item_eventos` | 2 / T-51 | Datas e horários de interpretação | `id` | orcamento_itens | idem | S | idem |
| `orcamento_item_paginas_previstas` | 2 / T-51 | Páginas previstas da prévia | `id` | orcamento_itens | idem | S | idem |
| `orcamento_parcelas` | 5 / T-83 B5-2 | Parcelas combinadas no orçamento (valor de cada uma menos a última; prazos da condição) | `id` (`unique (orcamento_id, numero)`) | orcamentos | L C, Co, F; G só por `salvar_orcamento_e_parcelas` (coordenação e comercial) | S | apagada pela função enquanto o orçamento não tem job (como as filhas, §1.10 C) |
| `modelos_documento` | 2 / T-66 | Modelos .docx no Storage (um por layout: `padrao`, `coordenacao`) | `id` (`codigo` único) | pessoas (`enviado_por`) | L C, Co; G C (só `arquivo_path`, `nome_arquivo`) | S | `ativo` |
| `orcamento_documentos` | 2 / T-66 | Registro de cada Word/PDF gerado (número impresso, arquivo, modelo, quem, quando) | `id` | orcamentos, modelos_documento, pessoas | L C, Co, F; G só por `registrar_documento_orcamento` (C, Co) | N | não apaga (gatilho recusa alterar e apagar) |
| `jobs` | 3 / T-60 | Orçamento aprovado: produção, liberação, financeiro | `id` | orcamentos, orcamento_opcoes, pessoas | L C, Co, F; G só por função (próximas tarefas) | S | `cancelado_em` / `aprovacao_desfeita_em` |
| `job_etapas` | 3 / T-60 | Etapas geradas por item/destino | `id` | jobs, orcamento_itens, orcamento_item_destinos, tipos_etapa, job_etapas (correção) | L C, Co, F; G só por função | S | `removida_em`; `desfeita_em` (aprovação desfeita) |
| `job_etapa_partes` | 3 / T-60 | Partes da etapa (≥ 1): executor, prazo, andamento | `id` | job_etapas, job_parciais, pessoas | L C, Co, F, E (as suas); G só por função (E: as suas) | S | não apaga, salvo parte nunca trabalhada por `salvar_alocacao` (§1.10 F) |
| `parte_arquivos` | 3 / T-60 | Arquivos de cada parte | `id` (`unique (parte_id, arquivo_id)`) | job_etapa_partes, orcamento_item_arquivos | idem partes | S | não apaga, salvo por `salvar_alocacao` (§1.10 F) |
| `parte_arquivo_palavras` | 3 / T-60 | Palavras informadas por arquivo ao concluir a parte (D3) | `id` (`unique (parte_id, arquivo_id)`) | job_etapa_partes, orcamento_item_arquivos | idem partes | S | não apaga |
| `job_parciais` | 3 / T-60 | Entregas parciais PC1, PC2… (arquivo e páginas) | `id` | jobs, orcamento_itens, orcamento_item_arquivos | L C, Co, F; G só por função | S | não apaga |
| `trabalho_eventos` | 3 / T-60 | Iniciar, pausar, retomar, concluir, reabrir (com hora) | `id` | job_etapa_partes, pessoas | L C, E (os seus); G por função | N (é histórico) | não apaga nem altera |
| `ci_fila` | 0 / T-141 | Fila dos testes do CI na homologação; sem uso desde a T-187 (testes no banco descartável do CI); infraestrutura, sem dado de pessoa ou cliente (§4.23) | `id` | — | nenhum acesso direto; só pelas funções `ci_fila_vez` e `ci_fila_sair` (coordenação) | N (infraestrutura) | não apaga |
| `erros_sistema` | 7 / T-10 | Falhas vistas no navegador, com texto já limpo (§4.22) | `id` | pessoas | L coordenação; G só por `registrar_erro` | N (é histórico) | não apaga nem altera |
| `exportacoes` | 6 / T-103 | Downloads da tela Exportar dados: quem, quando, qual conjunto e quantas linhas (§4.24) | `id` | pessoas | L coordenação; G só por `registrar_exportacao` | N (é histórico) | não apaga nem altera |
| `standby_periodos` | 3 | Períodos de stand by | `id` | jobs, pessoas | L C, Co, F; G por função | S | não apaga |
| `prazo_historico` | 3 / T-73, T-74 | Histórico e pedidos de alteração de prazo | `id` | jobs, job_etapa_partes, standby_periodos, pessoas | L C, Co, F; G por função | S (T-74) | não apaga |
| `job_mudancas` | 3 / T-162 | Mudança no pedido depois de aprovado, aguardando o "Cliente aprovou" (proposta, valor de e para, cópia anterior) | `id` (+ `unique (id, job_id)`; uma aguardando por job) | jobs, pessoas (`criada_por`, `aprovada_por`, `descartada_por`) | L C, Co, F; G só por função (T-162 B3 a B5) | S | não apaga (gatilho); `descartada_em` + `motivo_descarte` |
| `job_retiradas` | 3 / T-162 | O que foi tirado do job depois de aprovado (arquivo, idioma ou serviço), com classe e motivo | `id` | jobs, job_mudancas (`(mudanca_id, job_id)`), pessoas (`feita_por`) | L C, Co, F; G só por função (T-162 B4) | S | não apaga nem altera (gatilho) |
| `job_valores_pendentes` | 3 / T-196 | Valor do fornecedor provisório depois de tirar arquivo de preço fechado, até confirmar ou atualizar | `id` (uma aberta por job e idioma) | jobs, job_mudancas (`(mudanca_id, job_id)`), pessoas (`criada_por`, `resolvida_por`) | L C, Co, F; G só por função e gatilho (T-196 C) | S | não apaga (gatilho); `resolvida_em` |
| `tjs` | 3 / T-75 | Um número de TJ (termo da juramentada) por linha, com livro e folhas | `id` | orcamentos, orcamento_itens, orcamento_item_destinos, pessoas (juramentado) | L C, Co, F; G só por `salvar_tj` (C) | S | `removido_em` |
| `avisos` | 4 | Notificações internas, uma linha por destinatário | `id` | pessoas, jobs, job_etapa_partes (`on delete set null`, T-71) | L o destinatário; G por função | N | não apaga (`lido_em`) |
| `documentos_fiscais` | 5 / T-83 | Notas fiscais e invoices emitidas | `id` (+ `unique (id, moeda)`) | clientes, pessoas (`criado_por`, `estornado_por`) | L C, Co, F; G só por função (T-86: C, Co, F emitem; C, F estornam) | S | `estornado_em/_por` + `motivo_estorno` |
| `documento_fiscal_jobs` | 5 / T-83 | Ligação N:N nota × jobs, com a parte do job | `id` (+ `unique (documento_fiscal_id, job_id)`) | documentos_fiscais (`id`, `moeda`), jobs | L C, Co, F; G só por função (T-86) | S | não muda nem apaga (segue a nota) |
| `job_parcelas` | 5 / T-83 B2 | Parcelas do job (valores livres; ajustadas no job ou congeladas na primeira nota) | `id` (+ `unique (id, job_id)`; vigentes únicas por `(job_id, numero)`) | jobs, pessoas (`criado_por`, `substituida_por`) | L C, Co, F; G só por função (`salvar_cobranca_job`, `registrar_emissao`) | S | `substituida_em/_por` (trocar = substituir) |
| `recebimentos` | 5 / T-83 | Pagamentos recebidos do cliente | `id` | jobs, documentos_fiscais, formas_pagamento | L C, Co, F; G só por função (T-87: C, F) | S | `estornado_em/_por` + `motivo_estorno` |
| `baixas_sem_nota` | 5 / T-168 | Baixa sem nota: o cliente pagou e não precisa de nota (marca "Pago sem nota") | `id` (uma em vigor por job: índice único parcial `(job_id) where estornado_em is null`) | jobs, recebimentos (`unique`), pessoas (`criado_por`, `estornado_por`) | L C, Co, F; G só por função (`dar_baixa_sem_nota`: F; `estornar_baixa_sem_nota`: C, F) | S | `estornado_em/_por` + `motivo_estorno` |
| `pendencias_faturamento` | 5 / T-83 | Bloqueios de emissão (PC, dados, aprovação, outro) | `id` | jobs, pessoas | L C, Co, F; G só por função (T-86: C, Co, F) | S | `resolvida_em/_por` |
| `custos` | 5 / T-83 | Custo do fornecedor externo por parte, destino ou intérprete (congela ao pagar) | `id` | jobs, job_etapa_partes, orcamento_item_destinos, orcamento_destino_profissionais, pessoas, regras_cobranca, pagamentos_fornecedores (`id`, `fornecedor_id`, `moeda`) | L C, F; G só por função (T-85 custo manual, T-89 pagamento) | S | não apaga |
| `pagamentos_fornecedores` | 5 / T-83 | Pagamentos feitos a fornecedores externos | `id` (+ `unique (id, fornecedor_id, moeda)`) | pessoas, formas_pagamento | L C, F; G só por função (T-89: C, F) | S | `estornado_em/_por` + `motivo_estorno` |
| `custo_adiantamentos` | 5 / T-198 | Parte do valor de um serviço paga ao tradutor antes de ele terminar (um por pagamento) | `id` (+ `pagamento_id` unique) | pagamentos_fornecedores (`id`, `fornecedor_id`, `moeda`), jobs, job_etapa_partes, pessoas | L C, F; G só por função (T-198: C, F) | S | imutável; vale enquanto o pagamento não for estornado |
| `parte_aprovacoes_pagamento` | 5 / T-169 C | O consultor marcou que o cliente aprovou o trabalho do tradutor "mediante aprovação": o pagamento só vence do dia da marcação | `parte_id` (FK `job_etapa_partes`) | job_etapa_partes, pessoas | L C, Co, F; G só por função (C, Co) | S | desmarcar = `aprovada_em` e `aprovada_por` nulos; a linha não se apaga |
| `metas_mensais` | 5 / T-83 | Meta de faturamento por mês, em reais | `mes` | pessoas (`criado_por`) | L C, F; G C, F (direto, *upsert*) | S | não apaga |
| `historico_planilhas` | 6 | Jobs antigos das planilhas (só leitura) | `id` | — | L C, Co, F; G só importação | N | nunca |
| `siglas_legadas` | 6 | Conversão de siglas antigas | `sigla` | tipos_etapa | L todos; G C | S | — |
| `importacoes` | 7 | Registro de cada execução de importação | `id` | pessoas | L C; G só script | N | nunca |
| `importacao_ocorrencias` | 7 | Registros não importados ou ajustados, com motivo | `id` | importacoes | L C; G só script | N | nunca |

Visões (sem tabela): painel de indicadores, calendário, fila do executor (`fila_do_executor()`, a leitura cortada da T-124; `minhas_tarefas()` segue no banco até a parte D), consulta de dados brutos dos jobs (Fase 6, D30); o status do job, do orçamento, a situação financeira e "parte disponível" são calculados só em `src/domain` (consolidação T-32, D-06), nunca em visão do banco.

### 2.2 Diagrama ER (entidades centrais)

```mermaid
erDiagram
  pessoas ||--o| externos : "detalha se EXT"
  pessoas ||--o| pessoas_dados_sensiveis : "dados bancarios"
  pessoas ||--o{ pessoa_capacidades : "pode fazer"
  tipos_etapa ||--o{ pessoa_capacidades : "etapa"
  pessoas ||--o{ pessoa_pares : "traduz par"
  idiomas ||--o{ pessoa_pares : "origem e destino"
  pessoas ||--o{ regras_cobranca : "cobra por"
  clientes ||--o{ cliente_solicitantes : "contatos"
  clientes ||--o{ cliente_precos : "tabela de preco"
  clientes ||--o| cliente_dados_fiscais : "documento"
  clientes ||--o{ orcamentos : "pede"
  pessoas ||--o{ orcamentos : "consultor"
  orcamentos ||--|{ orcamento_opcoes : "opcoes"
  orcamento_opcoes ||--|{ orcamento_itens : "itens"
  orcamento_itens ||--|{ orcamento_item_destinos : "destinos e cotacao"
  orcamento_itens ||--o{ orcamento_item_arquivos : "arquivos"
  orcamento_itens ||--o{ orcamento_item_extras : "extras"
  orcamentos ||--o| jobs : "aprovado vira"
  jobs ||--o{ job_etapas : "etapas"
  orcamento_itens ||--o{ job_etapas : "gera"
  tipos_etapa ||--o{ job_etapas : "tipo"
  job_etapas ||--|{ job_etapa_partes : "partes"
  pessoas ||--o{ job_etapa_partes : "executa"
  job_etapa_partes ||--o{ parte_arquivos : "arquivos da parte"
  orcamento_item_arquivos ||--o{ parte_arquivos : "arquivo"
  job_etapa_partes ||--o| custos : "custo"
  regras_cobranca ||--o{ custos : "calculado por"
  pagamentos_fornecedores ||--o{ custos : "quita"
  pessoas ||--o{ pagamentos_fornecedores : "recebe"
  jobs ||--o{ standby_periodos : "stand by"
  jobs ||--o{ prazo_historico : "prazos"
  jobs ||--o{ recebimentos : "recebe"
  jobs ||--o{ documento_fiscal_jobs : "faturado em"
  documentos_fiscais ||--o{ documento_fiscal_jobs : "cobre"
  pessoas ||--o{ avisos : "destinatario"
```

Cadeia entre fases: **cliente → orçamento → opção → item → destino → job → etapa → parte → custo → pagamento ao fornecedor**; e **job → documento fiscal → recebimento**.

---

## 3. Perfis e acesso

### 3.1 Matriz perfil × grupo de tabelas (D32)

Valores provisórios das specs de cada tarefa (T-16, T-17, T-18), que seguem o protótipo ou a decisão de `docs/`. As células marcadas **(#10)** dependem da T-20 #10 (o que o financeiro vê e grava); a resposta muda **só políticas** (§17.1). Decidido em 07/12/2026: o financeiro não tem Calendário nem fila da equipe, altera clientes e só consulta os dados dos externos; ele e o comercial veem do job só a situação (a tabela mostra o banco de hoje; o corte é da T-125).

| Grupo | Coordenação | Comercial | Financeiro | Executor |
|---|---|---|---|---|
| `pessoas` | L G | L | L | só a própria linha (T-152) |
| `pessoa_capacidades` | L G | — | — | — |
| `externos`, `pessoa_pares` | L G | L | L (#10) | — |
| `regras_cobranca` | L G | — | L (#10: gravar?) | — |
| `pessoas_dados_sensiveis` | L G | — | L (#10: gravar?) | — |
| `clientes`, `cliente_solicitantes`, `cliente_precos` | L G | L G | L G (#10) | — |
| `cliente_dados_fiscais` | L G | L G | L G (#10) | — |
| `precos_padrao` (T-123) | L G | L | L | — |
| Referências (`funcoes`, `idiomas`, `taxas_arquivo`, `tipos_etapa`, `feriados_extras`, `condicoes_pagamento`, `formas_pagamento`) | L G | L | L | L |
| `configuracao_empresa`, `assinaturas_consultores` | L G | L | L | — |
| `consultores_pix` (aposentada na T-175) | L | — | — | — |
| `contadores`, `numeros_livres` | L G (ajuste do último número; livres só por função) | L G (idem) | — | — |
| `auditoria` | L | — | — | — |
| Orçamentos (`orcamentos`, `orcamento_*`) | L G (filhas só por `salvar_orcamento`; `orcamento_parcelas` só por `salvar_orcamento_e_parcelas`) | L G (idem; depois de aprovado, não grava) | L | — (só via `fila_do_executor()`/`job_do_executor()`, o job cortado para ele; `minhas_tarefas()` segue no banco até a parte D da T-124) |
| Jobs (`jobs`, `job_etapas`, `job_etapa_partes`, `job_parciais`, `parte_arquivos`, `parte_arquivo_palavras`, TJ) | L G (só por função, T-60) | L (+ liberar por função) | L (T-20 #10) | lê direto as próprias partes e os arquivos e palavras delas, sem valores (T-60 D2); grava via função |
| `standby_periodos`, `prazo_historico` | L G (função: pede, do prazo de entrega ou do prazo ao cliente, e cancela o pedido, prorroga) | L (+ altera o prazo de entrega e o prazo ao cliente, responde ao pedido e prorroga, por função) | L | — |
| `avisos` | os seus | os seus | os seus | os seus |
| `trabalho_eventos` | L | — | — | os seus |
| `ci_fila` | — (só pelas funções da fila, coordenação) | — | — | — |
| `erros_sistema` | L (só por `registrar_erro`) | — | — | — |
| `exportacoes` (T-103) | L (só por `registrar_exportacao`, que a coordenação e o financeiro chamam) | — | G só por função (não lê) | — |
| Financeiro do cliente (`documentos_fiscais`, `documento_fiscal_jobs`, `recebimentos`, `pendencias_faturamento`, `job_parcelas`, `baixas_sem_nota`) | L G (só por função) | L G (emite nota, resolve pendência e ajusta parcelas e base do vencimento, por função; não recebe nem estorna) | L G (só por função) | — |
| Custos e pagamentos a fornecedor (`custos`, `pagamentos_fornecedores`, `custo_adiantamentos`) | L G (só por função) | — | L G (só por função) | — |
| Aprovação do cliente para pagar o tradutor (`parte_aprovacoes_pagamento`) | L G (só por função) | L G (só por função) | L | — |
| `metas_mensais` | L G | — (provisório 6 da T-83) | L G | — |
| `historico_planilhas` | L | L | L | — |

**G** quer dizer "grava", mas só no que a política da tabela permite: `funcoes` e `tipos_etapa` têm só alteração (criar função ou etapa é por migração, §4; em `tipos_etapa` a coordenação altera nome, cor e ativo), e `configuracao_empresa` é linha única já inserida na migração (só alteração, §4.13). O teste de permissões (T-04) segue a política real.

### 3.2 Funções auxiliares
- Existentes (fundação): `perfil_atual()`, `eh_coordenacao()`, `tocar_atualizado_em()`.
- T-182 (`20261221100100_admin_e_email_login.sql`): `eh_admin() returns boolean` (`stable security definer`; `execute` para `authenticated` e `service_role`, nada para `anon`): quem está logado é admin (marca `pessoas.admin`, coordenação interna, ativa, com acesso ativo). Usada pela tela e pela Edge Function `logins`; as funções `login_*` conferem o autor de novo.
- Novas na T-16, no mesmo padrão (`stable security definer set search_path = public`, `execute` só para `authenticated`):
  - `pessoa_atual_id() returns uuid`: `id` da pessoa ativa ligada a `auth.uid()`.
  - `tem_perfil(perfis perfil[]) returns boolean`: `coalesce(perfil_atual() = any(perfis), false)`. Ex.: `tem_perfil('{coordenacao,financeiro}')`.
  - `salvar_pessoa_interna(jsonb, jsonb)` (`security invoker`): grava pessoa e capacidades numa transação.
- T-17: `salvar_pessoa_externa(...)` (`security invoker`), `faixas_validas(jsonb)` (`immutable`).
- T-18: `salvar_cliente(jsonb, timestamptz)` (`security invoker`).
- T-19: redefine `perfil_atual()` e `pessoa_atual_id()` para exigir também `login_desativado_em is null` (todas as políticas herdam); funções `login_*` executáveis só pela `service_role` (Edge Function `logins`), detalhe em §4.1.
- T-42: funções de numeração (`proximo_numero`, `liberar_numero` e internas), sem `execute` para papel do app; detalhe em §12.
- T-51: `salvar_orcamento(jsonb, timestamptz)` (`security definer`, coordenação e comercial) e `orcamento_tem_job(uuid)` (devolvia `false` até a N-28 redefinir, na T-60; `execute` para `authenticated`, porque a política do cabeçalho a chama); detalhe em §5.
- T-52: funções do orçamento, todas com `execute` só para `authenticated` e perfil conferido dentro (coordenação e comercial): `reservar_numero_orcamento(jsonb)`, `criar_cliente_pendente(text, tipo_cliente, text)` e `acrescentar_solicitante(uuid, text, text)` (`security invoker`: a RLS vale), `criar_externo_pendente(...)`, `marcar_enviado`, `arquivar_orcamento`, `reabrir_orcamento`, `descartar_orcamento` e `salvar_padrao_cartorio` (`security definer`), mais `chave_de_nome(text)` (`immutable`); detalhe em §5. `orcamento_tem_job` continua da T-51.
- T-59: `receber_documento_final(uuid, jsonb, numeric, numeric, timestamptz)` (`security definer`, coordenação e comercial; `execute` só para `authenticated`); detalhe em §5.
- T-60: `eh_executor_da_parte(uuid)` e `eh_consultor_do_job(uuid)` (`stable security definer`, `execute` para `authenticated`; só verdadeiro/falso), `orcamento_tem_job(uuid)` redefinida para olhar `jobs` (job com a aprovação não desfeita; o cancelado conta) e `job_travar(uuid, timestamptz)` (interna, sem `execute` para papel nenhum: trava o job até o fim da transação, espera até 5 s e devolve `55P03` se ocupado; versão diferente = `PT409`). Ordem de travamento: orçamento → job → linhas filhas → contador.
- T-61 (avisos, §7): `avisar(...)`, `pessoas_por_perfil(perfil[])` (`security definer`), `marcar_avisos_lidos(uuid[])` e `meus_avisos(integer, uuid)` (`security definer`, `execute` para `authenticated`; cada um só marca e lê os seus). `avisar` tem `execute` **só para `service_role`** (importação da Fase 7, dados de teste); as funções das outras tarefas a chamam por dentro, como `security definer`. `pessoas_por_perfil` não tem `execute` para ninguém. Contrato de `avisar` (nomes dos parâmetros que as tarefas seguintes usam), devolve quantos avisos criou:
  `avisar(p_tipo tipo_aviso, p_job_id uuid = null, p_parte_id uuid = null, p_pessoas uuid[] = '{}', p_perfis perfil[] = '{}', p_sem_pessoa uuid = null, p_texto text = null, p_dados jsonb = '{}', p_valor numeric = null, p_moeda moeda = null) returns integer`.
  Destinatários = `p_pessoas` + todas as pessoas ativas com o perfil de `p_perfis`, sem repetir e sem `p_sem_pessoa` (quem fez a ação); sempre só quem tem perfil, está ativo e não tem o login desativado (externos e inativos saem sozinhos; quem ainda não tem login recebe e vê ao entrar). Recusa: valor para quem tem perfil de executor (nada é gravado), valor sem moeda ou moeda sem valor, valor negativo, parte de outro job, job ou parte inexistente, `p_dados` que não seja objeto, `p_texto` em branco. Sem destinatário válido devolve 0, sem erro. Exemplo: `perform public.avisar('aprovado', p_job_id := v_job, p_perfis := '{financeiro}', p_sem_pessoa := v_eu, p_valor := v_total, p_moeda := v_moeda);`.
  `marcar_avisos_lidos(p_ids uuid[] = null)`: marca como lidos os avisos de quem chama (todos, ou só os `p_ids`; ids de outras pessoas são ignorados), devolve quantos marcou (a segunda chamada devolve 0); sem pessoa atual (visitante, login desativado): 42501.
  `meus_avisos(p_limite integer = 80, p_pessoa_id uuid = null)`: até 80 (pedir mais de 200 devolve 200) do mais novo para o mais antigo, com `job_numero`, `orcamento_numero`, `cliente_nome`, `etapa_cod` e `criado_por_nome` (o executor não lê jobs nem orçamentos, só recebe esses rótulos); quem tem perfil de executor recebe `valor` e `moeda` nulos; `p_pessoa_id` de outra pessoa só para a coordenação ("Ver como", N-70), senão 42501.
- T-63 (N-31, aprovação vira job; detalhe em §6): quatro funções `security definer`, `set lock_timeout = '5s'`, `execute` só para `authenticated` (revogado de `public`, `anon` e `service_role`), perfil conferido dentro (coordenação e comercial; os demais `42501`; quem pode vem de `PERFIS_DA_APROVACAO` em `src/domain/job/aprovacao.ts`). Travam orçamento → job → linhas filhas → contador; versão diferente = `PT409`; trava ocupada mais de 5 s = `55P03` ("O orçamento está sendo gravado por outra pessoa. Tente de novo.").
  - `aprovar_orcamento(p_orcamento_id uuid, p_opcao_id uuid, p_etapas jsonb, p_prazo jsonb, p_valor numeric, p_atualizado_em_esperado timestamptz = null) returns jsonb` (`{job_id, numero, aprovado_em, job_atualizado_em, orcamento_atualizado_em}`). `p_etapas`: lista de `{item_id, destino_id, cadeia, ordem, etapa_cod, executor_id, prazo}` montada pela tela (`montarAprovacao`; o banco confere, não gera); `p_prazo`: `{prazo, prazo_hora, prazo_cliente}`; `p_valor`: valor aprovado com até 2 casas, `>= 0` (zero vale). Recusas (P0001, mensagem para a tela): "Este orçamento já foi aprovado.", arquivado ("Reabra antes de aprovar."), sem consultor, opção de outro orçamento, sem serviço, opção com serviço ligado ("+ idioma" ou a outra etapa da versão dupla) gravado em outra opção (formato antigo; T-196, `20261230150000_aprovar_opcao_inteira.sql`), etapa de item fora da opção, ordem com buraco ou repetida, tipo de etapa inexistente, preparação com destino ou destino de outro item, "Faltam as etapas do serviço N." (interpretação e apostilamento não precisam), executor que não é o fornecedor **ativo** da cotação do destino, "Informe o prazo do job." (exceto só interpretação), hora em prazo que não é fatal nem data, dados ou valor inválidos. Não exige "Enviado" nem confere "aguardando fornecedor" (bloqueio da tela, N-32).
  - `desfazer_aprovacao(p_job_id uuid, p_atualizado_em_esperado timestamptz = null) returns jsonb` (`{orcamento_id, orcamento_atualizado_em, numero_liberado}`). Coordenação sempre; comercial só se foi quem aprovou e a janela "Job criado" ainda está aberta (senão `42501` "Só a coordenação pode desfazer esta aprovação."). Recusa: já desfeita, cancelado, liberado, alguma parte concluída (parte só iniciada não impede) e, desde a T-84, lançamento financeiro em vigor (recebimento ou nota não estornados, ou custo com pagamento não estornado: "Este job já tem lançamento financeiro: estorne antes de desfazer a aprovação.").
  - **Trabalho sem cobrança (T-120 B; migração `20261210140000_trabalho_sem_cobranca.sql`).** `criar_orcamento_sem_cobranca(p_job_original_id uuid, p_itens uuid[], p_atualizado_em timestamptz = null) returns jsonb` (`{orcamento_id, numero, atualizado_em, job_original_id, itens}`; coordenação e comercial, os demais `42501`; **sem uso na tela desde a T-194**, 30/12/2026): trava orçamento → job (→ original, se o job escolhido já for um trabalho sem cobrança, que se liga sempre à **raiz**), recusa job cancelado, desfeito, sem número ou de orçamento antigo sem número, serviço que não é dos aprovados do job ("Um dos serviços marcados não faz parte deste job."), nenhum serviço marcado; leva junto os ligados ("+ idioma" nos dois sentidos, versão dupla); copia para um **orçamento interno** (uma opção, em reais, `total_manual = 0`, sem mínimo, `documento_fiscal = 'sem'`, sem condição de pagamento, nunca enviado) os serviços com destinos, intérpretes, arquivos, extras, eventos e páginas previstas, **sem preço ao cliente** (preço, acréscimo, valor manual e valor de extras saem) e **com a cotação do fornecedor** (é ela que gera o custo, R8); o número é o do orçamento do job original e **nenhum contador anda**. `aprovar_orcamento` (mesma assinatura): orçamento interno só aceita `p_valor = 0`, usa o número do job original (não chama `proximo_numero`), não congela o mínimo do cliente e grava `jobs.job_original_id`; recusa se o original foi cancelado ou desfeito. `desfazer_aprovacao`: recusa o job **original** com trabalho sem cobrança ativo ligado (não cancelado nem desfeito: "Este job tem trabalho sem cobrança ligado. Desfaça primeiro o trabalho sem cobrança."); o **trabalho sem cobrança** fica sem número mas **não o solta** na fila (é do original); o original também não o solta enquanto um ligado cancelado ainda o guarda. Detalhes em §5, §6 e §12; teste: `scripts/testes-banco/sem_cobranca.sql`.
  - `confirmar_job_criado(p_job_id uuid, p_obs text = null, p_obs_faturamento text = null, p_atualizado_em_esperado timestamptz = null) returns jsonb` (`{job_atualizado_em, orcamento_atualizado_em, avisos_criados}`): "Fechar"/"Alocar agora" da janela. Grava as duas marcas (`arquivos_renomeados`, `pasta_transferida`; hoje só valem para o comercial cancelar a própria aprovação) e as observações do orçamento; observação em branco na chamada (omitida, nula, vazia ou só espaços) **mantém** o texto atual, preenchida substitui só a dela (migração `20261206230200_confirmar_job_criado_mantem_obs.sql`, revisão do PR #54); para limpar, a coordenação edita o orçamento. A janela (N-33) abre preenchida com as observações atuais. O aviso `aprovado` ao financeiro sai na aprovação (T-194); esta função só o cria se o job ainda não tiver um (aprovado antes da T-194), **uma vez por job**. Recusa job desfeito ("A aprovação deste job foi desfeita.") ou cancelado; comercial depois de fechada a janela: `42501`. Provisório (pergunta para a T-35, quem pode fechar a janela): o comercial que **não** aprovou também pode fechar a janela de um job aprovado por outra pessoa (dispara o aviso e grava as observações), embora `desfazer_aprovacao` só aceite o comercial que aprovou.
  - `marcar_documento_final_recebido(p_job_id uuid, p_atualizado_em_esperado timestamptz = null) returns timestamptz`: grava `jobs.documento_final_recebido_em` de job de orçamento prévio; recusa não prévio, já registrado, desfeito, cancelado e liberado. Não muda `orcamentos.previa`.
  - `orcamento_copia(uuid) returns jsonb` (interna, `stable security definer`, sem `execute` para papel nenhum): o orçamento inteiro no formato da cópia congelada (§6). Desde a T-83 B5-2 leva também `parcelas`.
  - **Parcelas combinadas no orçamento (T-83 B5-2; migração `20261210160000_orcamento_parcelas.sql`; provisório P-47 a P-53).** `salvar_orcamento_e_parcelas(dados jsonb, atualizado_em_esperado timestamptz = null) returns jsonb` (envelope; mesma resposta de `salvar_orcamento`; coordenação e comercial, os demais `42501` "Você não tem permissão para alterar orçamentos."): chama `salvar_orcamento(dados - 'parcelas', …)` (trava e versão são as dela) e, na mesma transação, grava a chave `parcelas` = `[{numero, valor}]` (o número sai da posição; valor em texto decimal, nulo na última). Chave ausente = não mexe; `[]` = remove as que havia; outro formato: "Dados inválidos (parcelas).". Erro nas parcelas desfaz o orçamento também (nada gravado, nenhum número gasto). Recusas: orçamento interno ("Trabalho sem cobrança não tem parcelas."); cliente pessoa física, condição sem `parcelas_dias` ou que não é nota por job ("Parcelas só valem para nota por job."); quantidade diferente dos prazos da condição ("A condição de pagamento tem N parcelas: …"); valor faltando, zero, negativo, com 3 casas, inválido ou grande demais nas anteriores (frases das parcelas do job); valor na última ("A última parcela fica com o que sobrar: não informe o valor dela."). Com job ativo (P-50): as mesmas parcelas passam sem gravar nada; diferentes: "Depois de aprovado, as parcelas mudam no Financeiro do job.". O total **não** é conferido aqui (o banco não calcula o total do orçamento). Grava só o que mudou; `app.contexto` = "orçamento N: parcelas". Gatilho **`job_parcelas_do_orcamento`** (`after insert on jobs`, interno): cópia com `parcelas` não vazia grava `job_parcelas` (dias = `parcelas_dias[numero]` da condição; a última = valor aprovado − soma das anteriores, em centavos). Recusa (e desfaz a aprovação inteira, sem gastar número): valor zero ("Trabalho sem cobrança não tem parcelas."), pessoa física ou modo que não é nota ("Parcelas só valem para nota por job."), condição trocada no cadastro ("As parcelas do orçamento não conferem com a condição de pagamento. Corrija as parcelas do orçamento.") e soma das anteriores que não deixa sobrar R$ 0,01 ("A soma das parcelas (R$ x) precisa ficar abaixo do valor aprovado (R$ y). Corrija as parcelas do orçamento."). Com as `job_parcelas` gravadas, `job_parcelas_congelar` devolve 0 e a primeira nota usa as combinadas. `aprovar_orcamento`, `desfazer_aprovacao`, `salvar_orcamento` e `registrar_emissao` não mudaram: desfazer deixa as do orçamento e guarda as do job desfeito; aprovar de novo cria outro job com as parcelas daquele momento (P-53). Teste: `scripts/testes-banco/orcamento-parcelas.sql`.
- T-78 (N-46, trabalho do executor; detalhe em §6 "Escrita do trabalho"): seis transições da parte e duas leituras, `security definer`, `set lock_timeout = '5s'`, `execute` só para `authenticated` (revogado de `public`, `anon` e `service_role`); quem pode vem de `PERFIS_DO_TRABALHO` em `src/domain/trabalho.ts`. Ordem das conferências (D11): sem pessoa atual ou perfil errado `42501`; parte inexistente "Parte não encontrada."; executor em parte de outra pessoa `42501` ("Esta parte é de outra pessoa."); depois a trava (`job_travar`, depois a linha da parte), a situação do job (desfeito, cancelado, liberado, etapa removida) e a da parte. Repetir a mesma ação (clique duplo) devolve a parte sem gravar nada (conferido **antes** da versão, D7); versão da parte diferente = `PT409` ("Esta parte foi alterada por outra pessoa. Atualize a lista e tente de novo."). Todas devolvem a linha de `job_etapa_partes`.
  - `iniciar_parte(p_parte_id uuid, p_atualizado_em timestamptz = null, p_arquivo_id uuid = null, p_divisao jsonb = null)`: coordenação e executor (o dele). Grava `iniciada_em` e o evento `iniciar`. Na etapa ainda não dividida, `p_divisao` (`dividirUmPorArquivo`/`divisaoParaIniciar`, `trabalho.ts`) divide a parte em uma por arquivo e `p_arquivo_id` diz qual delas começa; a parte original fica com o 1º arquivo e o número 1. A lista precisa ser **exatamente** a esperada (`divisao_esperada`, migração `20261207110000`): os arquivos contados por arquivo na preparação anterior do mesmo item ou, sem ela, todos os do item; senão "A divisão precisa ter todos os documentos do serviço: atualize a lista." (nenhum documento fica sem parte). Repetir com o mesmo arquivo acha a parte já iniciada (para o executor, só se ela ainda for dele). Recusa: sem executor, pausada ("use Retomar"), stand by, divisão inválida, arquivo repetido ou de outro serviço, arquivo fora da divisão, item com menos de 2 arquivos, etapa já dividida.
  - `pausar_parte(p_parte_id, p_atualizado_em)` (coordenação e executor, o dele; parte já iniciada; o executor não pausa com o job em stand by, a coordenação pausa; T-119, migração `20261207200000`) e `retomar_parte(p_parte_id, p_atualizado_em)` (coordenação e executor; recusa stand by): eventos `pausar`/`retomar`; a pausa avisa o executor (`pausa`, §7), menos quando é ele quem pausa.
  - `priorizar_parte(p_parte_id, p_atualizado_em)` (avisa o executor, `prio`) e `tirar_prioridade(p_parte_id, p_atualizado_em)` (sem aviso): só coordenação; gravam `priorizada_em`.
  - `concluir_parte(p_parte_id uuid, p_palavras integer = null, p_palavras_arquivos jsonb = null, p_proximas uuid[] = null, p_atualizado_em timestamptz = null)`: coordenação e executor (o executor precisa ter iniciado e não estar pausado; a coordenação conclui direto). Palavras conferidas como `conferirPalavrasDaConclusao` (`trabalho.ts`): etapa que exige palavras pede uma por arquivo de `arquivos_para_contar` (`[{arquivo_id, palavras}]`, cada arquivo uma vez, soma igual ao total) ou só o total quando a parte não tem arquivo; as outras aceitam só o total opcional. Grava `concluida_em`/`concluida_por`, `palavras_contadas`, `parte_arquivo_palavras`, o evento `concluir`; na revisão com `revisor_finaliza`, conclui também a FIN do revisor. `p_proximas` (calculado por `proximasDepoisDeConcluir`) só entra no aviso `concluido` para a coordenação (§7), criado apenas quando quem conclui não é da coordenação.
  - `minhas_tarefas(p_pessoa_id uuid = null) returns jsonb` e `meu_historico(p_pessoa_id uuid = null, p_mes text = null) returns jsonb`: os quatro perfis (quem não tem parte recebe `jobs` vazio); outra pessoa só para a coordenação ("Ver como"), senão `42501`; formato em §3.3.
  - `fila_do_executor`, `historico_do_executor` e `job_do_executor` (T-124 B): as mesmas leituras com o job cortado para a pessoa; acesso e formato em §3.3.
  - Internas, sem `execute` para papel nenhum: `parte_para_trabalho`, `parte_conferir_versao`, `etapa_dividida`, `rotulo_da_parte`, `parte_no_aviso`, `texto_da_parte`, `fin_do_revisor`, `executor_principal_da_etapa`, `arquivos_para_contar`, `divisao_esperada`, `registrar_evento`, `job_para_executor`, `trabalho_complementos`, `job_cortado_para_executor`, `fonte_dos_arquivos_do_job`, `complementos_do_executor` (as três da T-124 B), `job_em_standby` e `job_motivo_standby` (desde a T-73 leem o período aberto de `standby_periodos`).
- T-70 (N-38, janela do job; migração `20261207150000`): `salvar_alocacao(p_job_id uuid, p_etapas jsonb = '[]', p_partes jsonb = '[]') returns jsonb`, `security definer`, `set lock_timeout = '5s'`, `search_path` fixo, `execute` só para `authenticated` (revogado de `public`, `anon` e `service_role`). Só a coordenação (`PERFIS_DA_ALOCACAO` em `src/domain/job/alocacao.ts`); os demais `42501` ("Só a coordenação altera a alocação do job."), antes de qualquer leitura. A tela manda só as linhas que mudaram (`mudancasDaAlocacao`), com o valor final completo e o `atualizado_em` lido: etapa `{id, atualizado_em, ordem, revisor_finaliza, revisao_paralela}`, parte `{id, atualizado_em, executor_id, prazo, prazo_hora}` (exatamente essas chaves; senão "Dados inválidos (alocação)."). Trava o job (`job_travar`; ocupado `55P03`) e depois as linhas enviadas; recusa job inexistente, desfeito, cancelado ou liberado (mesmas frases da T-78; job liberado ou cancelado é só leitura). Linha igual ao banco é ignorada (nem gravada, nem conferida, sem auditoria); nas outras, versão diferente = `PT409` ("A alocação deste job foi alterada por outra pessoa. Feche e abra de novo."). Confere: etapa e parte do job, etapa não removida nem desfeita; ordem nova = troca das ordens entre etapas do **mesmo item**; as duas caixas só na REV e não mudam em etapa concluída; hora sem prazo; executor **novo** ativo e capaz (interno não administrativo com capacidade ativa na etapa, ou etapa de "qualquer executor", nunca na assinatura; externo na TRD, na assinatura se juramentado, ou o fornecedor cotado do destino da etapa). Manter o executor atual é sempre aceito. A FIN do revisor (executor novo da FIN igual ao executor principal da REV marcada "o revisor também finaliza", com `fin_do_revisor`) não passa pela conferência de capacidade nem de pessoa ativa: a escolha é a da REV (revisão do PR #62, detalhe 4). Grava `app.contexto` "alocação do job N" e devolve `{etapas: [{id, atualizado_em}], partes: [{id, atualizado_em}]}` das linhas gravadas. Nada vazio: devolve listas vazias (depois da trava e do estado). Nenhum aviso; status calculado.
- T-71 (N-39, partes e parciais na janela do job; migração `20261207190000`): `salvar_alocacao(p_job_id uuid, p_etapas jsonb = '[]', p_partes jsonb = '[]', p_divisoes jsonb = '{}') returns jsonb` substitui a versão de 3 argumentos (`drop` + `create`; uma versão só; a chamada com os 3 argumentos continua igual; mesmos `security definer`, `lock_timeout`, `search_path` e grants). Tudo o que está acima vale; o que muda:
  - `p_divisoes` (`mudancasDaAlocacao.divisoes`, `src/domain/job/alocacao.ts`; chaves exatas, `{}` ou nulo = nada): `parciais: [{chave, item_id, arquivo_id, numero, pagina_de, pagina_ate}]` (parciais novas; várias etapas podem usar a mesma chave; toda chave precisa ser usada; até 200) e `etapas: [{etapa_id, lidas: [{id, atualizado_em}], partes: [{id|null, executor_id, prazo, prazo_hora, palavras, arquivo_ids, parcial_id|null, parcial_chave|null}]}]` (1 a 200 partes; a posição é o número da parte; `id` nulo = parte nova).
  - Etapa com mudança de estrutura vai **inteira** (D2): `lidas` precisa ser exatamente o conjunto de partes de hoje, com as mesmas versões, senão `PT409`; as partes dela não podem ir em `p_partes`. Recusas ("Dados inválidos (alocação)." ou frase própria): formato, lista vazia ou acima de 200, parte fora das lidas ou repetida, etapa ou lida repetida, `parcial_id` e `parcial_chave` juntos, chave inexistente ou parcial sem uso, número ou páginas inválidos, palavras negativas; "Arquivo repetido na parte.", "O arquivo precisa ser do item da etapa.", "A parcial precisa ser do mesmo job e do mesmo item da etapa.", "O arquivo da parte precisa ser o da parcial.", "A parcial precisa de um arquivo do item.", "Informe o prazo antes da hora.", "Este executor não está mais ativo.".
  - Andamento (R9): com alguma parte iniciada ou concluída, recusa parte nova, e a parte iniciada ou concluída precisa continuar com os mesmos arquivos e a mesma parcial ("Esta etapa já tem parte iniciada ou concluída: atualize a janela."); etapa toda concluída: "Esta etapa já foi concluída.". Executor, prazo, hora, palavras previstas e ordem podem mudar.
  - Parte que sai (D4, §1.10 F): apagada só se nunca trabalhada (sem `iniciada_em`, `concluida_em`, `palavras_contadas`, `trabalho_eventos`, `parte_arquivo_palavras` nem `prazo_historico`); senão "Esta parte já tem histórico e não pode ser removida.". As linhas de `parte_arquivos` trocadas também se apagam; a parte mantida com arquivos trocados tem a linha tocada (versão nova). Parte nova de etapa que tinha 1 parte herda `priorizada_em`. `job_parciais` só recebe linhas novas (refazer cria outras; as antigas ficam).
  - Executor novo: a conferência da T-70 passou para a interna `conferir_executor_da_parte` (sem `execute` para papel nenhum), chamada depois de gravar; quem já era executor de alguma parte **da mesma etapa** não é conferido de novo (vale também em `p_partes`).
  - R13: "revisão em paralelo" que passa a verdadeira precisa de TRD viva antes, no mesmo item e destino ("A revisão em paralelo precisa de uma tradução antes dela.").
  - Devolve `{etapas, partes, divisoes: [{etapa_id, partes: [{id, atualizado_em}] na ordem}], parciais: [{chave, id}]}`.
- T-73 (N-41, stand by; migração `20261207160000`): três funções `security definer`, `set lock_timeout = '5s'`, `search_path` fixo, `execute` só para `authenticated` (revogado de `public`, `anon` e `service_role`), que devolvem a linha de `standby_periodos`. Só a coordenação (`PERFIS_DO_STANDBY`, `src/domain/job/standby.ts`); os demais `42501` ("Só a coordenação altera o stand by do job."), antes de qualquer leitura. Travam o job (interna `job_para_standby` = `job_travar` + recusa de desfeito, cancelado e liberado, frases da T-78). "Hoje" = data de São Paulo. Conflito = `PT409` ("O stand by deste job foi alterado por outra pessoa. Feche e abra de novo."). `app.contexto` "stand by do job N". O banco confere, não conta dias úteis: a tela manda o "de" e o "para" de cada prazo; a hora nunca muda.
  - `entrar_standby(p_job_id uuid, p_motivo text, p_periodo_id uuid = null)`: sem `p_periodo_id` abre o período (repetir com o mesmo motivo devolve sem gravar; outro motivo = `PT409`); com ele corrige o motivo do período aberto (senão `PT409`). Motivo vazio: "Informe o motivo do stand by.".
  - `prorrogar_standby(p_periodo_id uuid, p_hoje date, p_dias integer, p_prazo_de date, p_prazo_para date)`: adia só o prazo de entrega, soma `dias_uteis_prorrogados` e grava o histórico. Recusas: "Stand by não encontrado.", período encerrado ou "de" diferente do gravado (`PT409`), "A data mudou. Feche e abra de novo.", e "Dados inválidos (stand by)." (`p_dias < 1`, total prorrogado acima dos dias corridos, sem prazo, ou "para" andando menos que `p_dias`).
  - `sair_standby(p_periodo_id uuid, p_hoje date, p_dias_uteis integer, p_job jsonb, p_partes jsonb = '[]')`: `p_job` = `{prazo_de, prazo_para, prazo_cliente_de, prazo_cliente_para}`; `p_partes` = `[{id, de, para}]`. Já encerrado devolve sem gravar. Confere `0 <= p_dias_uteis <=` dias corridos e os "de" (`PT409`); com 0 dias nada muda (lista vazia); com dias, a lista é exatamente a das partes não concluídas, com prazo, de etapas vivas (`PT409`), cada prazo anda ao menos `p_dias_uteis` (o de entrega, ao menos o que o botão não adiou; se nada falta, fica igual) e data vazia continua vazia. Encerra o período e grava o histórico só se o prazo de entrega mudou (motivo com o total de dias).
- T-74 B (N-42, prazos do job; migração `20261210150000_prazos.sql`): cinco funções `security definer`, `set lock_timeout = '5s'`, `search_path` fixo, `execute` só para `authenticated` (revogado de `public`, `anon` e `service_role`); o perfil é conferido **antes** de qualquer leitura (42501). Todas travam o job (`job_travar`) e recusam, **com a frase da T-73**, o job desfeito ("Este job não está mais ativo."), cancelado, liberado e em stand by ("Este job está em stand by. Tire do stand by antes de mudar os prazos."), exceto recusar e cancelar o pedido, que valem em qualquer situação. O banco confere, não conta dias úteis: o "de" precisa ser o gravado (senão `PT409` "Os prazos deste job foram alterados por outra pessoa. Feche e abra de novo."). R3: o prazo ao cliente nunca é anterior ao de entrega ("O prazo ao cliente (dd/mm) não pode ser anterior ao prazo de entrega (dd/mm)."). Cada função avisa pelo `avisar` (nunca dinheiro, nunca quem agiu). A `alterar_prazo_entrega` (R4) veio na migração `20261211160000_prazo_entrega_direto.sql` (abaixo).
  - `solicitar_prazo_cliente(p_job_id uuid, p_de date, p_para date, p_motivo text) returns prazo_historico`: só coordenação ("Só a coordenação pede a mudança do prazo ao cliente."). Motivo obrigatório ("Informe o motivo."), prazo novo obrigatório, "O novo prazo é igual ao atual.". Grava o pedido (`origem = 'pedido'`, `situacao = 'pendente'`, `campo = 'cliente'`); um pendente por job (índice único parcial): repetir o mesmo pedido devolve o pendente sem gravar, outro = "Já existe um pedido aguardando resposta do comercial.". Aviso `prazo_pedido` para o perfil comercial, `texto` "do prazo ao cliente, do dia dd/mm para dd/mm · motivo" (sem ", do dia dd/mm" se o prazo ao cliente estava vazio; T-161 acrescentou o "do prazo ao cliente"). Desde a T-161 é só o perfil e a chamada da interna `prazo_pedir(p_job_id, p_campo, p_de, p_para, p_motivo)`, que traz as conferências.
  - `alterar_prazo_cliente(p_job_id uuid, p_de date, p_para date, p_motivo text) returns prazo_historico`: só comercial ("Só o comercial altera o prazo ao cliente."). Mesmas conferências; com pedido pendente: "Responda primeiro ao pedido da coordenação."; grava `jobs.prazo_cliente` e a linha `manual`/`aplicado`/`cliente` (sem hora); aviso `prazo_resposta` para a coordenação ("Prazo ao cliente alterado de dd/mm para dd/mm · motivo").
  - `responder_prazo_cliente(p_pedido_id uuid, p_autorizar boolean, p_motivo_resposta text = null) returns prazo_historico`: só comercial. "Pedido não encontrado."; já respondido: "Este pedido já foi respondido." (`PT409`). **Autorizar**: job aberto, prazo ao cliente ainda igual ao `de_data` do pedido (senão `PT409` "O prazo mudou desde o pedido. Recuse e peça de novo."), R3 contra o prazo de entrega de agora; grava `jobs.prazo_cliente`; a linha vira `autorizado`. **Pedido de entrega (T-161)**: a mesma função olha `campo`; com `entrega` confere `jobs.prazo` igual ao `de_data` (senão `PT409`) e R3 do novo prazo contra o prazo ao cliente de agora, e grava `jobs.prazo` (hora e prazo ao cliente intactos). **Recusar**: vale em qualquer situação do job; a linha vira `recusado` (`motivo_resposta` opcional). Em ambos `respondido_por/_em`; aviso `prazo_resposta` para quem pediu e para a coordenação, sem quem respondeu ("Pedido de alteração do prazo ao cliente|de entrega para dd/mm autorizado|recusado[ · motivo]"; `dados.campo` diz qual).
  - `cancelar_pedido_prazo(p_pedido_id uuid) returns prazo_historico`: só coordenação (qualquer pessoa); só o pedido pendente; a linha vira `recusado` com `respondido_por` = quem cancelou e `motivo_resposta` "Pedido cancelado por quem pediu."; sem aviso.
  - `prorrogar_prazos(p_job_id uuid, p_dias integer, p_entrega_de date, p_entrega_para date, p_cliente_de date, p_cliente_para date) returns jsonb` (`{prazo, prazo_cliente}`): coordenação ou comercial ("Só a coordenação e o comercial prorrogam os prazos."). 1 a 120 dias ("Informe um número inteiro de 1 a 120 dias úteis."); `p_entrega_de` nulo = "Este job não tem prazo de entrega."; cada prazo preenchido anda pelo menos `p_dias` dias corridos; cliente os dois nulos ou os dois preenchidos ("Dados inválidos (prazos)."); com pedido pendente: "Responda ou cancele o pedido de mudança do prazo ao cliente antes de prorrogar.". R3 só recusa quando a prorrogação **piora** a relação (job antigo com o cliente já antes da entrega anda normalmente). Atualiza os dois prazos e grava duas linhas (`entrega` e `cliente`, esta só se houver) na mesma transação, sem hora, com o motivo `prorrogado em 1 dia útil` / `prorrogado em N dias úteis`; as etapas e a hora não mudam. Aviso `prazo_resposta` à outra parte (coordenação prorrogou: comercial; comercial prorrogou: coordenação), `texto` "Prazos prorrogados em N dias úteis: entrega dd/mm → dd/mm · cliente dd/mm → dd/mm".
  - `alterar_prazo_entrega(p_job_id uuid, p_de date, p_para date, p_motivo text) returns prazo_historico` (T-74, 4ª rodada, pergunta 11; migração `20261211160000_prazo_entrega_direto.sql`): **só comercial** ("Só o comercial altera o prazo de entrega."); a coordenação nunca altera direto, **pede** (o pedido existente) e o comercial autoriza. Mesmas conferências da `alterar_prazo_cliente`, mais "Este job não tem prazo de entrega." e a R3 sobre o novo prazo: se passar do prazo ao cliente, "O prazo ao cliente (dd/mm) não pode ser anterior ao prazo de entrega (dd/mm). Altere antes o prazo ao cliente." Grava `jobs.prazo` (a hora e o prazo ao cliente não mudam) e a linha `manual`/`aplicado`/`entrega` (sem hora); aviso `prazo_resposta` para a coordenação ("Prazo de entrega alterado de dd/mm para dd/mm · motivo"). Não depende do pedido pendente do prazo ao cliente; com pedido de **entrega** pendente (T-161): "Responda primeiro ao pedido da coordenação.".
  - `solicitar_prazo_entrega(p_job_id uuid, p_de date, p_para date, p_motivo text) returns prazo_historico` (T-161, 4ª rodada, pergunta 11; migração `20261211190000_pedido_prazo_entrega.sql`): só coordenação ("Só a coordenação pede a mudança do prazo de entrega."). Mesmas conferências do pedido do prazo ao cliente, mais "Este job não tem prazo de entrega.", o "de" igual a `jobs.prazo` (`PT409`) e a R3 sobre o novo prazo: se passar do prazo ao cliente, "O prazo ao cliente (dd/mm) não pode ser anterior ao prazo de entrega (dd/mm). Peça antes a mudança do prazo ao cliente.". Um pedido muda um prazo só e há um pendente por job (de qualquer prazo). Grava a linha `pedido`/`pendente`/`entrega` (sem hora nem parte); aviso `prazo_pedido` ao comercial, `texto` "do prazo de entrega, do dia dd/mm para dd/mm · motivo". A data nova não precisa ser dia útil (como na mudança direta). Recriadas na mesma migração, sem mudar assinatura nem permissão: `solicitar_prazo_cliente` (só o perfil e a interna `prazo_pedir`), `responder_prazo_cliente` e `alterar_prazo_entrega`. `cancelar_pedido_prazo`, `liberar_job`, `desfazer_aprovacao` e `prazo_encerrar_pedido` valem para os dois prazos; `prorrogar_prazos` segue direto (ambiguidade H, provisório).
  - `sair_standby` (mesma assinatura, recriada em `20261211160000`): além da linha do prazo de entrega, grava a linha `cliente` do prazo ao cliente que andou sozinho (`origem = 'standby'`, `situacao = 'aplicado'`, sem hora nem parte, motivo "stand by de N dias úteis"); sem aviso a ninguém (T-74, pergunta 10).
  - `liberar_job` e `desfazer_aprovacao` (mesmas assinaturas, recriadas em `20261211160000`): encerram o pedido pendente do job (a linha vira `recusado`, `respondido_por` = quem liberou ou desfez, `motivo_resposta` "Job liberado." ou "Aprovação desfeita."), sem aviso, pela interna `prazo_encerrar_pedido(p_job_id, p_motivo)`. `cancelar_job` (T-77) chama a mesma interna com "Job cancelado.".
  - Internas, sem `execute` para papel nenhum: `prazo_pedir` (T-161), `prazo_encerrar_pedido`, `job_para_prazo` (trava e confere o job), `prazo_exigir_job_aberto` (as quatro recusas do job) e `prazo_conferir_cliente` (R3). Testes: `scripts/testes-banco/prazos.sql`; casos em `scripts/rls/casos/`; o job de teste de prazos é o `job-15` do bloco `jobs` dos dados de teste.
- T-72 (N-40, conclusões pela coordenação; migração `20261207180000`): duas funções `security definer`, `set lock_timeout = '5s'`, `search_path` fixo, `execute` só para `authenticated` (revogado de `public`, `anon` e `service_role`). Só a coordenação (`PERFIS_DO_TRABALHO`); os demais `42501`, antes de qualquer leitura. O banco aceita a coordenação em qualquer parte com executor; o limite "externos e as minhas" é da tela (`src/domain/job/conclusao.ts`).
  - `reabrir_parte(p_parte_id uuid, p_atualizado_em timestamptz = null) returns job_etapa_partes`: desmarca a parte (limpa `concluida_em`, `concluida_por` e `palavras_contadas`, `pausada = false`, evento `reabrir`) e limpa `jobs.pronto_em/_por`. Parte com linhas em `parte_arquivo_palavras` e sem `iniciada_em` recebe `iniciada_em` = a antiga conclusão (não se redivide). Só aquela parte: a FIN do revisor, as palavras passadas adiante e a contagem por arquivo ficam. Parte já aberta volta sem gravar (antes da versão). Vale com o job em stand by; recusa desfeito, cancelado, liberado e etapa removida.
  - `salvar_conclusoes(p_job_id uuid, p_acoes jsonb) returns jsonb` (`{concluidas, reabertas, corrigidas}`): o "Salvar" da janela, tudo ou nada. `p_acoes`: 1 a 200 objetos com exatamente `parte_id`, `acao` (`concluir`, `reabrir`, `palavras`), `atualizado_em`, `palavras`, `palavras_arquivos`, sem parte repetida (senão "Dados inválidos (conclusões)."). Trava o job; toda parte é dele ("Parte não encontrada neste job."). Ação já atendida é ignorada; nas outras, **todas** as versões são conferidas antes de gravar (`PT409`), porque concluir uma muda outras linhas. Ordem: reaberturas (da última etapa para a primeira), correções, conclusões (`concluir_parte`, sem `p_proximas`; nenhum aviso). A correção (`palavras`) vale só em parte concluída de etapa que exige palavras: regrava `palavras_contadas` e a contagem por arquivo, sem mudar data nem autor e sem evento. Na etapa sem divisão, o total informado ou alterado depois vai para as etapas seguintes que continuam abertas e sem número (nunca sobrescreve; protótipo `syncQ`); na dividida a correção não passa nada.
- T-181 (desfazer a conclusão por engano, PR A; migrações `20261217100000_tipo_aviso_conclusao_desfeita.sql` e `20261217100100_desfazer_conclusao.sql`; nenhuma tabela, política nem grant de tabela novos; `reabrir_parte` e `salvar_conclusoes` não mudam). Quem pode vem de `PERFIS_DO_TRABALHO` (`src/domain/trabalho.ts`); regras de tela em `src/domain/job/desfazerConclusao.ts`.
  - `desfazer_conclusao(p_parte_id uuid, p_atualizado_em timestamptz = null) returns job_etapa_partes` (`security definer`, `search_path` fixo, `lock_timeout = '5s'`, `execute` só para `authenticated`): coordenação e executor passam do perfil (os demais, `42501`). Ordem das recusas (a primeira que falha responde): `parte_para_trabalho` (dono: executor só a sua, `42501`; trava o job e a parte; job desfeito, cancelado ou liberado e etapa removida); parte não concluída volta sem gravar (clique repetido); versão (`PT409`); job com nota emitida em vigor ("Este job já tem nota emitida: não dá para desfazer a conclusão."); etapa `com_erros` (manda usar "Desfazer correção"); executor: só a conclusão que ele fez ("Esta conclusão não foi feita por você. Peça à coordenação.") e só até `janela_desfazer_conclusao_s` de `concluida_em` ("O tempo para desfazer acabou. Peça à coordenação."); pagamento em vigor da parte ou da FIN concluída junto **registrado depois da conclusão** (`pagamentos_fornecedores.criado_em >= concluida_em`, T-198: o pagamento adiantado não impede; interna `custo_da_parte_pago_depois_de_concluir`, sem `execute` para ninguém): "O pagamento desta parte já foi feito. Estorne o pagamento antes de desfazer a conclusão." (a mesma condição vale no gatilho `job_etapa_partes_custo_reabrir`: "Esta parte já foi paga ao fornecedor."); etapa seguinte iniciada ou concluída ("A etapa seguinte (REV) já foi iniciada ou concluída. Não dá para desfazer esta conclusão."); aprovação do pagamento marcada pelo consultor (só o executor recusa; a coordenação desfaz e a marcação é zerada, a linha de `parte_aprovacoes_pagamento` fica). Grava como `reabrir_parte` (sem `concluida_em`, `concluida_por`, `palavras_contadas` e pausa; continua iniciada se já era, D3), reabre também a FIN que a REV "o revisor também finaliza" concluiu junto (mesmo instante e mesma pessoa), evento `reabrir` em cada uma, `jobs.pronto_em` nulo, `app.contexto` "trabalho: desfazer conclusão TRD (job 1234)". As palavras já passadas às etapas seguintes não voltam. Vale com o job em stand by. Aviso `conclusao_desfeita` (sem dinheiro; `dados` = `etapa`, `parte`, `jobPronto`) à coordenação (menos quem desfez), ao executor da parte quando foi a coordenação e ao comercial quando o job estava "pronto para liberar"; nenhum aviso antigo é alterado.
  - `salvar_janela_desfazer_conclusao(p_segundos smallint, p_anterior smallint) returns smallint`: só a coordenação (`42501`); de 10 a 600 ("O tempo para desfazer vai de 10 segundos a 10 minutos (600 segundos)."); `p_anterior` diferente do gravado = `PT409`; igual ao gravado não grava; `app.contexto` "tempo para desfazer conclusão: 60 s → 30 s". `segundos_para_desfazer_conclusao() returns integer`: coordenação e executor; só o número (o executor não lê `configuracao_empresa`).
  - Internas, sem `execute`: `partes_fin_juntas(parte)` e `parte_seguinte_ja_comecou(parte)` (etapa viva da mesma cadeia e ordem maior; mesmo destino dentro do serviço, a preparação vale para todos; com arquivos, só as partes seguintes que cobrem algum dos mesmos arquivos; a FIN junto não conta). Comportamento em `scripts/testes-banco/desfazer-conclusao.sql`.
  - Internas, sem `execute` para papel nenhum: `conferir_palavras_da_parte` (a conferência que era o passo 1 de `concluir_parte`, mesmas mensagens), `passar_palavras_adiante` (o passo 3, usado também pela correção) e `corrigir_palavras_da_parte`.
- T-75 (N-43, TJ; migração `20261208120000`): `salvar_tj(p_job_id uuid, p_blocos jsonb) returns void`, `security definer`, `set lock_timeout = '5s'`, `search_path` fixo, `execute` só para `authenticated` (revogado de `public`, `anon` e `service_role`). Só a coordenação (os demais `42501`, antes de qualquer leitura). `p_blocos` (`mudancasDoTj`, `src/domain/job/tj.ts`): 1 a 200 blocos com exatamente `item_id`, `destino_id`, `esperado` (`[{id, atualizado_em}]` das linhas ativas lidas) e `tjs` (`[{numero, livro, folha_inicial, folha_final}]` na ordem dos arquivos; lista vazia retira), sem destino repetido (senão "Dados inválidos (TJ)."). Trava o job; recusa aprovação desfeita e cancelado (**liberado aceita**); o item é da opção aprovada ("Este serviço não é deste job."), juramentado e com idioma estrangeiro `exige_tj` ("Este serviço não pede TJ."; no "+ idioma" de origem o serviço e o idioma de destino vêm do item principal). Linhas ativas diferentes de `esperado`: `PT409`. Tudo ou nada; grava, altera e retira (`removido_em`) só o que mudou. Não confere a quantidade por arquivo (a tela confere). **T-198** (`20261230190000_tj_sem_numero_repetido.sql`): depois da trava do job toma `pg_advisory_xact_lock` próprio do TJ (um Salvar de TJ por vez), lê os pares número e livro que cada bloco já tinha e, depois de gravar todos os blocos, recusa o par **novo** que exista em outra linha ativa do mesmo idioma e livro ("O TJ 0609 do livro X já está no job N. …"); não conta orçamento cujo job em vigor está cancelado (aprovação desfeita conta) nem linha sem destino (sem idioma). Usa as funções internas `tj_chave_do_livro(text)` (espelho de `chaveDoLivro`) e `tj_idioma(item_id, destino_id)` (idioma estrangeiro, com a herança do "+ idioma"), sem `execute` para ninguém de fora. Sem índice único: repetidos antigos continuam.
- T-76 (N-44, correções; migração `20261208150000`): `security definer`, `set lock_timeout = '5s'`, `search_path` fixo. `execute` só para `authenticated` nas duas funções chamadas pela tela (revogado de `public`, `anon` e `service_role`); só a coordenação (`PERFIS_DO_TRABALHO`; os demais `42501`, antes de qualquer leitura). Nenhum aviso é criado.
  - `pedir_correcao_ao_tradutor(p_parte_id uuid, p_atualizado_em timestamptz = null) returns jsonb` (`{etapa_id, parte_id, etapas, rodada, criada}`; T-176 acrescentou `p_partes_lidas`, abaixo): na revisão aberta (sem divisão, ou dividida: T-176), com a tradução anterior do mesmo item e destino de um executor principal externo. Mesmas recusas de job e etapa de `parte_para_trabalho`; versão da **parte** (`PT409`). Revisão já concluída "com erros" com a rodada viva devolve a rodada sem gravar (`criada = false`, antes da versão); concluída de outra forma: "Esta etapa já foi concluída.". Recusa também "A correção é pedida quando o tradutor é de fora." e "Job em stand by: não dá para pedir correção.".
  - `desfazer_correcao(p_etapa_id uuid, p_atualizado_em timestamptz = null) returns jsonb` (`{etapa_id, removidas, desfeita}`): na tradução de correção ou na editoração de rodada 2 ou maior; versão da **etapa** (`PT409`). Marca `removida_em` nas etapas vivas do mesmo `correcao_de_id`, reabre a etapa que pediu (`reabrir_parte`), limpa `com_erros`, devolve `revisor_finaliza` e limpa `jobs.pronto_em/_por`. Etapa já removida devolve sem gravar. Vale com o job em stand by; recusa desfeito, cancelado, liberado, rodada com parte concluída, rodada que já gerou outra viva ("desfaça primeiro a mais nova") e etapa dividida.
  - Interna, sem `execute` para papel nenhum: `criar_rodada_de_correcao(p_parte_id uuid, p_tipo text)` (`tradutor` = TRD de correção + REV; `edt` = EDT + CONF EDT, para a T-81). Conclui a parte que pede sem passar por `concluir_parte` (sem executor obrigatório, sem aviso, sem concluir a FIN), grava `com_erros`, soma 2 à `ordem` das etapas seguintes do job (inclusive removidas), insere as duas etapas com uma parte cada (sem prazo; palavras 0 no tradutor, em branco na editoração) e limpa `jobs.pronto_em/_por`. Uma rodada viva por etapa que pede. Perfil, dono, versão e stand by são de quem chama.
- T-176 (fatia 3, correção do serviço inteiro; migração `20261216160000_correcao_do_servico_inteiro.sql`; nenhuma tabela, coluna, política nem grant de tabela novos): a correção ao tradutor também vale com a revisão **dividida por documento** (resposta 27 da Fernanda). `pedir_correcao_ao_tradutor(p_parte_id uuid, p_atualizado_em timestamptz = null, p_partes_lidas jsonb = null) returns jsonb` (a assinatura de duas entradas foi trocada; mesmos grants: só `authenticated`, só a coordenação, `42501` para os demais): sem divisão, igual a antes (versão da parte); com divisão, `p_partes_lidas` (`[{id, atualizado_em}]` de todas as partes da revisão) é obrigatório (`Dados inválidos (alocação).`) e conferido contra o gravado (parte a mais, a menos, repetida ou com versão diferente: `PT409`), com as partes travadas em ordem de id; o pedido repetido (todas as partes concluídas, `com_erros` e a rodada viva) devolve a rodada sem gravar, antes das versões. A interna `criar_rodada_de_correcao` conclui "com erros" só as partes **abertas** da revisão (as já concluídas seguem; um evento `concluir` em cada) e a nova revisão nasce com **uma parte** e o executor principal da revisão que pediu (`executor_principal_da_etapa`: quem tem mais partes; empate, a menor parte); a tradução de correção vai para o principal da tradução anterior. Para `edt` (T-81) a etapa dividida continua recusada. `desfazer_correcao` reabre, na revisão dividida, só as partes concluídas no instante em que a rodada nasceu ou depois (`concluida_em >= min(criado_em)` da rodada); sem divisão, a parte única, como antes. Espelho: `planoDaRodada`, `planoDeDesfazer`, `podePedirCorrecaoAoTradutor` (`src/domain/job/correcao.ts`); testes `scripts/testes-banco/correcoes.sql` (secção 10).
- T-81 (N-49, devolver para EDT; migração `20261208170000`): `devolver_para_edt(p_parte_id uuid, p_atualizado_em timestamptz = null) returns jsonb` (`{etapa_id, parte_id, etapas, rodada, criada}`), `security definer`, `set lock_timeout = '5s'`, `search_path` fixo, `execute` só para `authenticated` (revogado de `public`, `anon` e `service_role`). Coordenação, e o executor **dono** da parte (`PERFIS_DO_TRABALHO`; outro executor, comercial, financeiro e login desativado `42501`). Mesmas recusas de job e etapa de `parte_para_trabalho`; versão da **parte** (`PT409`). Conferência já concluída "com erros" com a rodada viva devolve a rodada sem gravar (`criada = false`, antes da versão); concluída de outra forma: "Esta etapa já foi concluída.". Exige `CONF EDT` sem divisão e com executor; para o executor, parte iniciada e não pausada; recusa com o job em stand by. Chama `criar_rodada_de_correcao(p_parte_id, 'edt')`. Nenhum aviso é criado.
- T-80 (N-48, aviso "disponível para você"; migração `20261208160000`): `registrar_disponiveis(p_job_id uuid, p_itens jsonb) returns integer` (quantos avisos criou), `security definer`, `set lock_timeout = '5s'`, `search_path` fixo, `execute` só para `authenticated` (revogado de `public`, `anon` e `service_role`). Coordenação, e executor com alguma parte no job (aberta ou concluída); os demais `42501`. A tela calcula o que ficou liberado (`itensParaRegistrar`, `src/domain/job/disponiveis.ts`) e o banco só confere fatos simples: `p_itens` é uma lista de até 200 `{parte_id, documento}`, com `documento` nulo, 2 ou 3 dígitos ou `PC` + número (senão, ou com parte de outro job, "Dados inválidos."). Trava o job; job desfeito, cancelado, liberado ou em stand by devolve 0; parte apagada, concluída, sem executor ou de etapa removida ou desfeita é ignorada. Um aviso `disp` por executor (lido do banco) por chamada, pela `avisar` (sem externo, inativo, login desativado nem quem chamou); não repete serviço que a pessoa já tem em aviso não lido criado depois do último stand by encerrado (§7).
- T-77 B1 (N-45, cancelar o job; migrações `20261211200000_tipo_aviso_job_cancelado.sql` e `20261211200100_cancelar_job.sql`; nenhuma tabela, coluna, política nem grant de tabela novos): `cancelar_job(p_job_id uuid, p_motivo text = null, p_dias_uteis_parados integer = null, p_atualizado_em_esperado timestamptz = null) returns jsonb` (`{cancelado_em, job_atualizado_em, standby_encerrado, avisos_criados}`), `security definer`, `set lock_timeout = '5s'`, `search_path` fixo, `execute` só para `authenticated`. Quem pode: **só o comercial** (`PERFIS_DO_CANCELAMENTO`, `src/domain/job/cancelamento.ts`; T-164, resposta 7 da Fernanda, migração `20261211220200_cancelar_job_so_comercial.sql`, que recria `cancelar_job` só com essa mudança; antes a coordenação também cancelava, provisório); coordenação, financeiro, executor e o login desativado recebem `42501` ("Só o comercial cancela o job.") antes de ler o job. Trava o job; recusa o desfeito ("Este job não está mais ativo."), o já cancelado ("Este job foi cancelado.", também no clique repetido, que não grava de novo) e o liberado ("Este job já foi liberado ao cliente."); a versão velha (`p_atualizado_em_esperado`) é conferida depois dessas recusas (`PT409`). Grava `jobs.cancelado_em` e `motivo_cancelamento` (opcional; em branco vira nulo). **Nada se apaga e nada financeiro é criado:** o número do job fica com ele (só desfazer a aprovação solta número); etapas, partes, custos, notas e recebimentos ficam como estão; estornar recebimento, nota e pagamento segue permitido (é por onde a devolução se registra). Na mesma transação: encerra o stand by aberto (`fim` = hoje, `dias_uteis_parados` = o que a tela mandou, `encerrado_por`; exige os dias, como `liberar_job`; sem mexer em prazo) e o pedido de mudança de prazo pendente (`prazo_encerrar_pedido(job, 'Job cancelado.')`, sem aviso). Avisos `job_cancelado` (sem dinheiro): financeiro, coordenação e comercial (menos quem cancelou), com "há valor recebido a devolver" se há recebimento em vigor e "conferir a nota emitida" se há nota em vigor (os dois juntos dizem as duas coisas; migração `20261211210000_cancelar_job_aviso_a_devolver.sql`, T-77 C1/C2, que recria `cancelar_job` só com esse texto), e cada executor com parte aberta ("Job cancelado."). "A devolver" (soma dos recebimentos em vigor do job cancelado) é calculado em `src/domain` (`aDevolverDoJob`); a lista "A devolver" do financeiro o mostra (T-77 C2): leitura à parte (`useJobsADevolver`), o cancelado nunca entra em "A receber", "A faturar", margem, realizado nem previsão. `desfazer_aprovacao` (mesma assinatura, recriada em `20261211200100`) também encerra o stand by aberto, com zero dia útil parado.
- T-84 (N-52, liberação; migração `20261208180000`): três funções `security definer`, `set lock_timeout = '5s'`, `search_path` fixo, `execute` só para `authenticated` (revogado de `public`, `anon` e `service_role`); quem pode em `PERFIS_DA_LIBERACAO` (`src/domain/job/liberacao.ts`); todas travam o job (`job_travar`) e recusam o desfeito e o cancelado. Devolvem `jsonb`.
  - `marcar_disponivel_para_liberar(p_job_id uuid)` (`{pronto_em, job_atualizado_em, marcado, avisos_criados}`): "Disponível para liberar" / "Realizado". Só a coordenação. Recusa o liberado e o job com serviço aberto (etapa viva sem parte ou com parte aberta; job sem etapas passa): "Ainda há serviços em aberto neste job.". Grava `pronto_em/_por` e cria o aviso `pronto` (§7). Repetida não grava (`marcado = false`). Vale em stand by.
  - `liberar_job(p_job_id uuid, p_dias_uteis_parados integer = null)` (`{liberado_em, job_atualizado_em, standby_encerrado, aviso_faturar}`): comercial; coordenação só nos jobs dos clientes dela (interna `job_e_da_coordenadora`: "Atendido por" ela ou comercial dono do job ausente hoje; T-164, resposta 6 da Fernanda; a regra anterior, consultora do orçamento, saiu), senão `42501`. Recusa o já liberado, sem `pronto_em`, com serviço aberto e o orçamento prévio sem documento final. Com stand by aberto, exige os dias úteis parados (calculados na tela, `contagemDoPeriodo`; entre 0 e os dias corridos) e encerra o período hoje, **sem mexer em prazo nenhum** (um job reaberto depois volta com o prazo antigo). Marca como lidos os avisos `pronto` do job e cria o `faturar` (§7).
  - `reabrir_job(p_job_id uuid)` (`{job_atualizado_em}`): coordenação e comercial (provisório). Limpa `liberado_em/_por`; mantém `pronto_em`, notas e recebimentos. Recusa job não liberado.
  - Gatilho `job_etapa_partes_disponivel` (função `job_perde_o_disponivel`): parte aberta, nova ou reaberta, em etapa viva limpa `jobs.pronto_em/_por` do job não liberado (vale para qualquer caminho, inclusive `salvar_alocacao` e a futura inclusão de etapa).
  - Gatilho `job_etapa_partes_executor_travado` (T-176 fatia 1, migração `20261216140000`; `before update of executor_id`, só dispara quando o executor muda): a parte que **tem executor** e já foi iniciada (`iniciada_em`) ou concluída (`concluida_em`), mesmo reaberta depois, **não troca de executor**, nem para outra pessoa nem para "sem executor": "Este serviço já foi começado: o tradutor não pode ser trocado." ("concluído" quando `concluida_em` está preenchido). Vale por parte, para qualquer caminho (`salvar_alocacao`, divisão, função futura). Preencher parte sem executor continua permitido (a conclusão pela coordenação usa `coalesce(executor_id, principal)`). Convive com `job_etapa_partes_custo_executor` (parte já paga), que dispara antes por ordem de nome e mantém a própria frase. Sem tabela, política nem grant; função interna sem `execute`. Teste: `scripts/testes-banco/executor-travado.sql`.
- T-156 (cliente atendido por e ausência; migração `20261211170000`): coluna `pessoas.ausente` (§4.1) e `definir_ausencia(p_pessoa_id uuid, p_ausente boolean)` (`{ausente, mudou}`), `security invoker`, `lock_timeout = '5s'`, `execute` só para `authenticated`. Só a coordenação (42501 para os demais); recusa pessoa inexistente e quem não é do comercial interno ativo (retirar a marca de quem deixou de ser comercial é permitido); repetir o mesmo valor não grava. A interna `job_e_da_coordenadora(p_job_id, p_pessoa_id)` passa a valer para (a) consultora do orçamento, (b) "Atendido por" do cliente (`clientes.atendente_id`) ou (c) comercial ativo e ausente dono do job (consultor ou atendente), ligadas por `or` num só lugar (provisório, rodada 5). `liberar_job` e `marcar_disponivel_para_liberar` não foram recriadas: o mesmo teste da coordenação vale para (a), (b) e (c), e o aviso `pronto` vai também às coordenadoras de (b) e (c). A mensagem "A coordenação só libera os jobs dos próprios clientes." segue igual.
- **T-164 (ausência por período e liberação só dos clientes dela; migrações `20261211220000_ausencia_por_periodo.sql` e `20261211220100_liberacao_so_clientes_da_coordenadora.sql`; resposta 6 da Fernanda) substitui o parágrafo acima.** `pessoas.ausente` (boolean) sai; entram `pessoas.ausente_de date` e `pessoas.ausente_ate date` (§4.1), juntos ou nenhum, `ausente_ate >= ausente_de` (restrição `pessoas_ausencia_periodo`); grants e políticas de `pessoas` não mudam. O gatilho `pessoas_limpa_ausencia` agora limpa o período de quem deixa de ser da equipe interna ativa (desativar limpa; mudar de perfil **não** limpa: a ausência vale para qualquer funcionário, e quem deixou de ser comercial não abre jobs). `definir_ausencia(p_pessoa_id uuid, p_de date, p_ate date)` (a de dois argumentos `(uuid, boolean)` sai) devolve `{ausente_de, ausente_ate, mudou}`; `security invoker`, `lock_timeout = '5s'`, `execute` só para `authenticated`; só a coordenação (42501); as duas datas juntas marcam, as duas nulas retiram; recusa datas pela metade ("Informe o primeiro e o último dia da ausência."), fim antes do início, fim no passado (dia de São Paulo) e, ao marcar, pessoa que não é da equipe interna ativa; repetir o mesmo período não grava. A interna `job_e_da_coordenadora(p_job_id, p_pessoa_id)` passa a valer só para (a) a pessoa é o "Atendido por" do cliente do orçamento (`clientes.atendente_id`) ou (b) o comercial ativo dono do job (consultor do orçamento ou atendente do cliente) está ausente **hoje em São Paulo** (`ausente_de <= hoje <= ausente_ate`); **ser a consultora do orçamento deixa de bastar**. `liberar_job`, `marcar_disponivel_para_liberar` e `reabrir_job` não foram recriadas. Para os demais perfis a ausência só aparece (Equipe); outro efeito é a pergunta (c) da T-35, em aberto. Testes: `scripts/testes-banco/liberacao.sql`, `src/domain/ausencia.test.ts`.
- T-86 (N-54, faturamento; migração `20261209110000`): cinco funções `security definer`, `set lock_timeout = '5s'`, `search_path` fixo, `execute` só para `authenticated` (revogado de `public`, `anon` e `service_role`). Emitir, anexar o PDF e registrar ou resolver pendência: coordenação, comercial e financeiro (`PERFIS_DA_EMISSAO`, `src/domain/faturamento.ts`); estornar: coordenação e financeiro (`PERFIS_DO_ESTORNO`, `estorno.ts`); os demais `42501`, antes de qualquer leitura. Travam os jobs em ordem de `id` (`job_travar`). Devolvem `jsonb`.
  - `registrar_emissao(p_job_ids uuid[], p_tipo tipo_nota, p_numero text, p_emissao date, p_vencimento date = null, p_descricao text = null, p_pdf_path text = null)` (`{documento_fiscal_id, valor, moeda, recebimentos_ligados, avisos_criados}`): cria `documentos_fiscais` e um `documento_fiscal_jobs` por job (valor do vínculo = valor da cópia congelada; valor da nota = soma). Recusa: lista vazia; número em branco; sem data de emissão; job desfeito ou cancelado; pendência aberta; clientes ou moedas diferentes (mensagens iguais às de `MSG_EMISSAO`); job que já tem nota em vigor; pessoa física; `documento_fiscal = 'sem'`; valor zero; tipo da nota diferente do documento do job; job não liberado (antecipado: sem recebimento em vigor); número já usado por nota em vigor do mesmo tipo ("Já existe nota com este número."). Liga os recebimentos em vigor do job que estavam sem nota à nota nova (T-83 D4, R16) e, quando quem emite não é do financeiro, cria um aviso `nota` ao financeiro (§7). Vencimento: um só, o que a tela manda (o dia útil é sugerido pela tela e a leitura já o aplica; nota por parcela: T-83 B2, abaixo). **T-197 (migração `20261230250000`):** grava em cada vínculo o `imposto`: o percentual de `imposto_padrao_pct` aplicado uma vez sobre o total da nota (meio centavo para cima, como `totaisDaNota`) e repartido entre os jobs em ordem de id, cada um com o seu arredondado e a diferença de centavo no último (se não couber no último, recua para os anteriores: nenhum fica negativo nem maior que o valor). Invoice grava 0. Assinatura e resposta iguais.
  - `registrar_pendencia(p_job_ids uuid[], p_tipo pendencia_faturamento, p_texto text = null)` (`{registradas}`): a nova pendência substitui a aberta do job (**provisório**, D2): resolve a antiga e abre a nova na mesma transação; igual à aberta, nada muda. Texto em branco vira nulo. Recusa job desfeito, cancelado ou com nota em vigor.
  - `resolver_pendencia(p_job_ids uuid[])` (`{resolvidas}`): fecha a aberta de cada job; sem aberta, nada muda.
  - `estornar_nota(p_nota_id uuid, p_motivo text)` (`{documento_fiscal_id, estornado_em}`): coordenação e financeiro; motivo obrigatório ("Informe o motivo do estorno."); a nota deixa de valer e o job volta a "A faturar". O recebimento que apontava para ela continua apontando (T-86 D3).
  - `anexar_pdf_nota(p_nota_id uuid, p_pdf_path text)` (`{documento_fiscal_id, pdf_path}`): anexa ou troca o PDF de nota em vigor (chave no bucket `notas`; o envio ao bucket é da tela).
  - Ajustes da revisão (migração `20261209120000`, mesmas assinaturas): `registrar_emissao` recusa vencimento anterior à emissão e marca como lido o aviso `faturar` dos jobs da nota; `registrar_emissao` e `anexar_pdf_nota` só aceitam chave de arquivo `.pdf` (sem `..`, sem barra no começo).
  - Interna, sem `execute` para papel nenhum: `faturamento_job(p_job_id uuid)` (cliente, moeda, valor, documento fiscal, pessoa física e antecipado, lidos da cópia congelada).
  - T-83 B2 (migração `20261210110000`): `registrar_emissao` foi **recriada** com um 8º parâmetro, `p_parcela_numero smallint = null` (a assinatura de 7 parâmetros saiu; mesmo `execute`). Tudo o que a versão anterior confere continua igual e na mesma ordem. Sem parcela (nota única): recusa o job com qualquer nota em vigor, como antes; job com 2 ou mais parcelas efetivas tem as parcelas congeladas e o vínculo fica com `parcela_id` nulo (a nota cobre todas). Com parcela: um job só ("Nota de parcela é de um job só."); o job precisa ser nota por job com 2 ou mais parcelas ("Este job não tem parcelas."); congela; a parcela precisa existir entre as vigentes ("Parcela não encontrada."); recusa nota única em vigor ("Este job já tem nota emitida") e nota em vigor da mesma parcela ("Esta parcela já tem nota emitida."); nota e vínculo com o valor da parcela. O aviso `nota` leva `parcela_numero` em `dados`; a resposta também. O banco não calcula vencimento (não conhece os feriados nacionais): grava o que a tela manda.
  - `salvar_cobranca_job(p_job_id uuid, p_vencimento_base base_vencimento, p_parcelas jsonb, p_versao_esperada text)` (`{job_id, vencimento_base, parcelas_trocadas, versao, parcelas}`; T-83 B2, recriada na T-88 B com a versão): estado completo da cobrança do job. Coordenação, comercial e financeiro (`PERFIS_DA_COBRANCA`, `src/domain/parcelas.ts`; senão `42501` "Você não tem permissão para mudar a cobrança do job."). Recusa job inexistente, desfeito, cancelado ou sem a cópia congelada, e job com nota em vigor ("Este job já tem nota emitida: estorne a nota antes de mudar a cobrança.", P-07). **`p_versao_esperada` (obrigatório)**: o que a janela leu ao abrir (`versaoDaCobranca`, `src/domain/parcelas.ts`; no banco `job_cobranca_versao`): `"<base do job>|<id das parcelas gravadas vigentes, por número>"`, base vazia = segue o cliente. Diferente da atual: `PT409` "A cobrança deste job foi alterada por outra pessoa. Feche e abra de novo." e nada é gravado; nula: "Informe a versão da cobrança que a tela mostrava." (não usa `jobs.atualizado_em`, que muda por outros motivos). `p_vencimento_base` nulo = segue o cliente. `p_parcelas` nulo ou `[]` = padrão da condição; senão `[{dias, valor}]` na ordem (o número sai da posição), conferido como `lerParcelas`, com as mesmas frases: valor do job zero ("Trabalho sem cobrança não tem parcelas."), só nota por job e cliente que não é pessoa física ("Parcelas só valem para nota por job."; **cliente mensal, inclusive pela marca `jobs.faturamento_mensal`, não tem parcelas**), no máximo 12, dias inteiros de 0 a 9999 e crescentes, valor maior que zero com até 2 casas, soma igual ao valor da cópia congelada ("A soma das parcelas (R$ x) precisa ser igual ao valor do job (R$ y)."). Substitui as vigentes (marca `substituida_em/_por`; nada se apaga) só quando mudaram; `app.contexto` = "cobrança do job N". Devolve as parcelas efetivas e a `versao` nova.
  - Internas da T-83 B2, sem `execute` para papel nenhum: `job_cobranca(p_job_id)` (valor, modo e dias da condição, prazos das parcelas e pessoa física, da cópia congelada; desde a T-88 B o modo passa por `job_modo_cobranca` com a marca `jobs.faturamento_mensal`); `job_parcelas_efetivas(p_job_id)` (as gravadas vigentes; sem elas, as da condição em centavos com o resto na última, espelho de `dividirEmParcelas`; senão parcela única; valor zero, nenhuma); `job_parcelas_congelar(p_job_id)` (sem gravadas e com 2 ou mais efetivas, grava as da condição).
  - `salvar_financeiro_job(p_job_id uuid, p_previsao_recebimento date, p_pedido_compra text, p_faturamento_mensal boolean, p_obs_faturamento text, p_comprovante_path text, p_atualizado_em_esperado timestamptz = null)` (`{job_id, previsao_recebimento, pedido_compra, faturamento_mensal, obs_faturamento, comprovante_path, atualizado_em}`; T-88 B, migração `20261210130000`; recriada sem o imposto na T-168, migração `20261214200000`): estado completo dos campos do "Financeiro do job". Coordenação, comercial e financeiro (`PERFIS_DO_FINANCEIRO_DO_JOB`, `src/domain/financeiroDoJob.ts`; senão `42501` "Você não tem permissão para mudar o financeiro do job."). Recusa job inexistente, desfeito ("Este job não está mais ativo."), cancelado ou sem a cópia congelada; trava o job (`job_travar`) e, com `p_atualizado_em_esperado`, recusa job alterado por outra pessoa (`PT409`). Sem imposto: o job usa o padrão de Configurações (T-168); a função não lê nem grava `jobs.imposto_pct`. Previsão: só a manual. Pedido de compra e informações para o financeiro: vazio grava nulo; as informações vão para `orcamentos.obs_faturamento` (só essa coluna do orçamento). `p_faturamento_mensal` (P-30): nulo segue a condição, verdadeiro = nota do mês, falso = nota individual; verdadeiro é recusado para cliente antecipado ("Cliente que paga antes não entra na nota do mês."); mudar o modo efetivo recusa job com nota em vigor ("Este job já tem nota emitida: estorne a nota antes de mudar entre nota individual e cliente mensal.") e, ao ir para mensal, job com parcelas ajustadas ("Este job tem parcelas ajustadas: volte ao padrão da condição, na cobrança, antes de passar para cliente mensal."). Comprovante (R6, P-26): caminho no bucket `comprovantes-recebimento` (`AAAA/<uuid>.pdf|png|jpg|jpeg`), só cliente antecipado ("O comprovante de pagamento é só de cliente que paga antes."; formato: "O comprovante precisa ser um PDF ou uma imagem (PNG ou JPEG)."); tirar a ligação (nulo) sempre pode, e o arquivo continua no bucket. Só toca no que mudou; `app.contexto` = "financeiro do job N".
  - `salvar_imposto_padrao(p_pct numeric, p_pct_anterior numeric)` (`{imposto_padrao_pct, atualizado_em}`; T-168 parte 2, migração `20261214200000`): a única forma de mudar `configuracao_empresa.imposto_padrao_pct` (o imposto de todo job; invoice não tem, `impostoDoJob`). Coordenação e financeiro (`PERFIS_DO_IMPOSTO_PADRAO`, `src/domain/configuracao.ts`; senão `42501` "Você não tem permissão para mudar o imposto."). Mesmas recusas de `lerImpostoPadrao`: "Informe o imposto.", "O imposto não pode ser negativo.", "O imposto vai de 0 a 100.", "Use no máximo 2 casas decimais.". Trava a linha; `p_pct_anterior` diferente do gravado recusa com `PT409` ("O imposto foi alterado por outra pessoa. Feche e abra de novo."). Valor igual ao gravado não grava. A auditoria da tabela não guarda valores: `app.contexto` = "imposto padrão: 18,00% → 16,00%".
  - Internas da T-88 B, sem `execute` para papel nenhum: `job_modo_cobranca(p_modo_da_condicao, p_faturamento_mensal)` (o modo que vale: antecipado fica antecipado; verdadeiro = mensal; falso = nota; nulo = o da condição; espelho de `condicaoDoJob` em `src/domain/recebimentos.ts`); `job_cobranca_versao(p_job_id)` (a versão da cobrança acima).
  - `registrar_recebimentos(p_itens jsonb, p_data date, p_forma text, p_cotacao numeric = null)` (`{recebimento_ids, avisos_criados}`; T-87 B): coordenação e financeiro (senão `42501` "Só a coordenação e o financeiro registram pagamentos."; o comercial só lê). `p_itens` = `[{job_id, valor}]`: pagamento parcial = um item; a baixa de um grupo = um item por job (a tela manda o saldo de cada um). Uma data e uma forma (de cliente e ativa) para o grupo. Um recebimento por job, em reais. O parâmetro `p_cotacao` é um resíduo: em reais não há cotação ("Recebimento em reais não tem cotação."), então `cotacao` e `valor_brl` ficam sempre nulos; o parâmetro sai na parte 7 da T-140. Data obrigatória e não pode ser futura (hoje no fuso de São Paulo; migração `20261209160000`). Valor maior que zero, com até 2 casas; valor acima do saldo é aceito (o saldo fica zero, sem crédito). `documento_fiscal_id` = a nota em vigor do job, se houver (senão nulo, e a emissão liga depois). Recusa lista vazia, job repetido ou inexistente, job desfeito ou cancelado; tudo ou nada. Cria o aviso `faturar` (§7) quando a empresa paga adiantado, com nota ou invoice (não é pessoa física nem "sem emissão"), valor do job maior que zero, sem nota em vigor e sem nenhum aviso `faturar` do job (lido ou não: pagar em duas parcelas, ou estornar e pagar de novo, avisa uma vez só), para cada pessoa do comercial.
  - `estornar_recebimento(p_id uuid, p_motivo text)` (`{recebimento_id, job_id, estornado_em}`; T-87 B): coordenação e financeiro; motivo obrigatório ("Informe o motivo do estorno."); o recebimento deixa de valer e o saldo do job volta. Recusa o já estornado. O recebido de um job é a soma dos recebimentos em vigor **do job**, não da nota: o pagamento ligado a uma nota estornada não passa para a nota nova.
  - `dar_baixa_sem_nota(p_job_id uuid, p_data date = null, p_forma text = null, p_motivo text = null)` (`{baixa_id, recebimento_id, valor}`; T-168 parte 3, migração `20261214230000`): **só o financeiro** (`PERFIS_DA_BAIXA_SEM_NOTA`, `src/domain/baixaSemNota.ts`; senão `42501` "Só o financeiro dá baixa sem nota.", também para a coordenação). Trava o job e refaz ali todas as conferências de `baixaSemNotaCabe`, na mesma ordem e com as mesmas frases (nada vem da tela): job desfeito ou cancelado ("Este job não está mais ativo."), valor zero ("Trabalho sem cobrança não tem baixa."), pessoa física, "sem emissão", alguma nota ou invoice em vigor, mesmo só de uma parcela (contada em `documento_fiscal_jobs`; "Este job já tem nota emitida: estorne a nota antes."), baixa em vigor ("Este job já foi pago sem nota."), não liberado e não antecipado. Observação opcional (vazia = nula; até 500 caracteres). Quita o job (P-168-04): saldo = valor da cópia − recebimentos em vigor (nunca negativo); com saldo, grava um recebimento desse valor, sem nota, com data (obrigatória, não futura no fuso de São Paulo, não antes de 2020) e forma (de cliente e ativa), com as frases de `registrar_recebimentos`; sem saldo, só a marca (data e forma ignoradas). Grava a baixa e marca como lidos os avisos `faturar` do job (como a emissão); nenhum aviso novo; a pendência de faturamento aberta não é mexida. `app.contexto` = "baixa sem nota do job N".
  - `estornar_baixa_sem_nota(p_id uuid, p_motivo text)` (`{baixa_id, job_id, recebimento_estornado}`; T-168 parte 3): coordenação e financeiro (`PERFIS_DO_ESTORNO_DA_BAIXA`; senão `42501` "Só a coordenação e o financeiro estornam a baixa sem nota."); motivo obrigatório ("Informe o motivo do estorno."). Trava o job, depois a baixa e o recebimento dela; recusa a não encontrada e a já estornada ("Esta baixa sem nota já foi estornada."). Estorna a baixa e, se o recebimento que ela gravou estiver em vigor, ele também, com o mesmo motivo (o job volta ao que era, em geral "A faturar"). Vale em job cancelado (como `estornar_recebimento`). `app.contexto` = "baixa sem nota estornada (job N)".
  - `registrar_pagamento_fornecedor(p_fornecedor_id uuid, p_data date, p_custos jsonb)` (`{pagamento_id, valor, custos}`; T-89 B): coordenação e financeiro (senão `42501` "Só a coordenação e o financeiro registram pagamentos."). **Só em reais** (decisão do desenvolvedor de 09/12/2026: nenhuma moeda estrangeira no sistema): não recebe moeda nem cotação, grava o pagamento em `BRL` (sem `cotacao` nem `valor_brl`) e recusa o custo cuja origem esteja em outra moeda ("Este custo não está em reais. O sistema trabalha só em reais."). `p_custos` = `[{parte_id | destino_id | profissional_id, valor, regra_id?, vencimento?}]` (exatamente uma origem por item; `valor` é o que se paga por aquele custo, maior que zero e com até 2 casas; origem repetida recusada; no máximo 200). O pagamento é do fornecedor externo dado, na data dada (obrigatória, não futura, hoje no fuso de São Paulo), com `valor` = soma e a forma do cadastro do fornecedor (`externos.forma_pagamento`, se for forma de fornecedor). Trava os jobs em ordem de `id` (`job_travar`) e confere, para cada item: a origem é do fornecedor dado (o executor da parte, o fornecedor do destino, a pessoa do intérprete: "Este serviço não é mais deste fornecedor. Feche e abra de novo."); job ativo; parte de etapa não removida e **concluída** (exceções: a já iniciada de job cancelado, T-177; e a de tradutor com `externos.pagamento_modo = 'antecipado'`, em job não cancelado nem liberado, T-198, migração `20261230210000`); serviço sem etapa e intérprete só depois de o job ser marcado como realizado (`pronto_em`), serviço sem etapas e sem intérpretes, intérprete já escolhido; sem pagamento em vigor ("Este serviço já foi pago."). O valor: se há valor informado à mão **para o fornecedor atual**, o enviado precisa ser igual a ele (senão "O custo deste serviço foi alterado por outra pessoa. Feche e abra de novo."); senão vale o do domínio, conferido no que o banco consegue (regra do fornecedor e em reais; sem regra, igual à cotação do destino da parte ou ao valor do orçamento do serviço ou intérprete). Grava ou atualiza a linha de `custos` de cada item (valor congelado em `valor_calculado` e `valor_final`; `moeda` BRL; o valor informado para um fornecedor anterior não passa ao atual: `valor_manual` fica nulo) e liga ao pagamento. Tudo ou nada. Migração `20261209180000`. **T-198, PR 3** (`20261230260000`): cada item aceita também `adiantado` (o que a tela leu como já adiantado; ausente = 0) e `versao` (a da parte, de `partes_externas_dos_jobs`). `valor` continua sendo o custo inteiro; o pagamento é a soma de `valor - adiantado`, e `custos.adiantado` guarda o desconto. `adiantado` diferente do que está em vigor: `PT409` ("O valor adiantado deste serviço foi alterado por outra pessoa. ..."). `versao` diferente: `PT409` ("Este serviço mudou depois que a lista foi lida. ..."); é obrigatória na parte ainda aberta ("Esta tela está desatualizada. ..."). Sem nada a pagar: "Não falta pagar nada deste serviço: ...".
  - `registrar_adiantamento_fornecedor(p_parte_id uuid, p_data date, p_valor numeric, p_ja_adiantado numeric, p_versao text)` (`{pagamento_id, valor, adiantado}`; T-198, `20261230260000`): coordenação e financeiro (senão `42501`, antes de ler). Paga só uma parte de um serviço **ainda não concluído**, de tradutor externo com `pagamento_modo = 'antecipado'`, em job ativo, não cancelado nem liberado, sem quitação em vigor. Data não futura; valor maior que zero, com até 2 casas. Trava o job e confere `p_versao` e `p_ja_adiantado` como acima (duas pessoas ao mesmo tempo: a segunda é recusada). O serviço precisa ter valor: com valor informado à mão, a soma dos adiantamentos não passa dele; sem ele, precisa haver regra ativa do tradutor ou cotação dele no destino, e não ser correção (o teto do valor calculado é da tela). Cria o pagamento e a linha de `custo_adiantamentos`; não cria nem muda linha de `custos`. Internas sem `execute` para ninguém: `parte_adiantado_em_vigor`, `parte_tem_adiantamento`, `custo_da_parte_quitado`, `parte_versao_do_pagamento` (md5 das partes da etapa e da mesma cotação: tradutor, palavras, parcial, arquivos e se concluída; e das palavras e páginas do item; início, pausa e prazo não entram). `custo_da_parte_esta_pago` passou a valer para quitação **ou** adiantamento: trocar o tradutor, tirar a parte, mudar a divisão, começar por documento e desfazer a correção são recusados; `estrutura_do_job_para_mudanca` e `desfazer_aprovacao` também contam o adiantamento.
  - `estornar_pagamento_fornecedor(p_id uuid, p_motivo text)` (`{pagamento_id, fornecedor_id, estornado_em, custos}`; T-89 B): coordenação e financeiro; motivo obrigatório ("Informe o motivo do estorno."); recusa pagamento inexistente e já estornado. O pagamento deixa de valer e os custos voltam a "a pagar"; eles continuam apontando para o pagamento estornado (histórico) até serem pagos de novo ou informados de novo. `custos` devolve a lista dos que o pagamento quitava (`custo_id`, `job_id`, a origem e o `valor`), para a tela mostrar. Trava os jobs dos custos em ordem de `id` e depois o pagamento. Se o executor da parte mudar depois do estorno, o gatilho da T-85 apaga a linha (§1.10 G) e o vínculo fica só na auditoria. **T-198, PR 3**: estorna também o adiantamento (trava o job dele e o devolve em `custos`, sem `custo_id`); se o resto do serviço já foi pago: "O resto deste serviço já foi pago. Estorne primeiro o pagamento do resto."
  - `marcar_aprovacao_pagamento(p_parte_ids uuid[], p_aprovada boolean)` (`integer`, quantas partes mudaram; T-169 C, migração `20261216150000`): **coordenação e comercial** (o consultor; senão `42501` "Só a coordenação e o comercial marcam que o cliente aprovou."); financeiro só lê a tabela. Trava os jobs em ordem de id e recusa tudo se uma parte não servir, com o nome do tradutor, a etapa e o número do job na frase: job cancelado ou com a aprovação desfeita ("o job não está mais ativo"), etapa removida, pagamento da parte em vigor ("Estorne o pagamento antes de mudar a aprovação"), e, para marcar, parte não concluída ou tradutor que não é externo "mediante aprovação" (`externos.pagamento_modo = 'aprovacao'`). Marca com `now()` (o dia que vale é o de São Paulo; não há data digitada); marcar de novo parte já marcada depois da conclusão não muda nada; marcação mais antiga que a conclusão (conclusão desfeita e refeita) não vale e é refeita. Desfazer põe `aprovada_em` e `aprovada_por` em nulo. `app.contexto` = "aprovação do cliente: marcada" ou "desfeita". No domínio: `dataBaseDoPagamento`, `vencimentoDoPagamento` e `aprovadoEmDaParte` (`src/domain/pagamentoFornecedor.ts`).
  - `partes_externas_dos_jobs(p_job_ids uuid[])` (leitura, `stable security definer`; T-125 B, migrações `20261211100000`, `20261211100100` e `20261211100200`): as **partes de etapa cujo executor é fornecedor externo** (`pessoas.tipo = 'EXT'`) dos jobs informados, só com o que o custo usa, **mais** a parte já paga (pagamento em vigor) cujo executor deixou de ser externo (defesa: o gatilho `job_etapa_partes_custo_executor` já impede trocar o executor de parte paga); nessa linha `executor_id` é o fornecedor que foi pago e `executor_externo` é falso, nunca o interno atual. Coordenação e financeiro (senão `42501` "Só a coordenação e o financeiro leem as partes dos fornecedores externos.", antes de qualquer leitura); no máximo 200 ids ("Informe no máximo 200 jobs por vez"); lista vazia ou nula devolve 0 linhas; job com a aprovação desfeita não devolve nada. Uma linha por parte: `parte_id, job_id, etapa_id, etapa_cod, item_id, destino_id, etapa_ordem, etapa_removida` (só etapa viva vem: removida ou desfeita nunca é devolvida, então `etapa_removida` é sempre falso; a coluna fica porque o domínio a espera; `item_id` e `destino_id` podem ser nulos), `etapa_origem`, `etapa_rodada`, `numero`, `partes_na_etapa` (todas as partes da etapa, sem identificar as de fora da lista), `partes_no_grupo_da_cotacao` (partes do conjunto que divide a cotação: etapas vivas, não correção, rodada 1, mesma sigla, item e destino, este comparado com `is not distinct from`; partes de qualquer executor, só a contagem), `executor_id`, `executor_externo`, `concluida_em`, `prazo`, `palavras`, `palavras_contadas`, `parcial_id` e `arquivo_ids uuid[]` (na ordem dos arquivos do item). **Não devolve** parte de executor interno sem pagamento, início, hora do prazo, pausa, prioridade, quem concluiu, eventos de trabalho, versões (`atualizado_em`), correções, "com erros" nem palavras por arquivo. Ordem fixa: job, ordem da etapa, número da parte. Só acrescenta: nenhuma política mudou (o corte de leitura das etapas por comercial e financeiro é a parte D da T-125). Teste: `scripts/testes-banco/partes-dos-custos.sql`. **T-198, PR 3** (`20261230260000`): ganhou a coluna `versao` (resumo do que faz o valor da parte), que a tela devolve ao pagar; não revela dado novo.
  - `destinos_com_etapas_dos_jobs(p_job_ids uuid[])` (leitura, `stable security definer`; T-125 B, migração `20261211100100`): pares `(job_id, destino_id)` dos destinos que têm alguma etapa viva (não removida nem desfeita), de qualquer executor, para o custo não tratar destino só de interno como "serviço sem etapa". Mesmas regras de acesso, limite e job desfeito da função anterior. É uma segunda função (e não coluna da primeira) porque o destino só de interno não tem linha de parte externa.
- T-162 B3 (migração `20261214140000_mudanca_do_job_guardar.sql`): `estrutura_do_job_para_mudanca(p_job_id uuid)` (leitura, `stable`), `guardar_mudanca_do_job(p_job_id, p_proposta, p_valor_para, p_orcamento_versao, p_mudanca_versao = null)` e `descartar_mudanca_do_job(p_mudanca_id, p_atualizado_em, p_valor_para = null)`, todas `security definer` com `execute` só para `authenticated`, coordenação e comercial (`PERFIS_DA_MUDANCA`; os demais `42501` antes de ler); internas sem `execute` para ninguém: `mudanca_bloco_do_item` e `mudanca_falta_cotacao`. Detalhes em §6, "Mudança no pedido".
- T-162 B4 (migrações `20261214210000_retirar_do_job.sql` e `20261214250000_retirar_do_job_correcoes.sql`): `retirar_do_job(p_job_id, p_alvos, p_pedido, p_valor_para, p_motivo, p_orcamento_versao, p_job_versao = null)`, `security definer` com `execute` só para `authenticated`, coordenação e comercial (`PERFIS_DA_MUDANCA`; os demais `42501` antes de ler); internas sem `execute` para ninguém: `job_aplicar_mudanca`, `retirada_itens_junto` e `retirada_descricao`. A mesma migração recria, com a mesma assinatura e as mesmas permissões, `guardar_mudanca_do_job` e `descartar_mudanca_do_job` (recusas novas e descarte que aprova, abaixo), `jobs_protege` e as leituras que passam a ignorar o arquivo que saiu (`iniciar_parte`, `salvar_alocacao`, `job_cortado_para_executor`). Detalhes em §6, "Mudança no pedido".
- Fases seguintes: as funções de transição (`pedir_alteracao_prazo`, `responder_alteracao_prazo`). Cancelar (T-77) encerra o stand by aberto na mesma transação (`cancelar_job`, acima), e desfazer a aprovação também.

### 3.3 Padrão de acesso do executor (D31)
- O executor **não** lê `orcamentos`, `orcamento_*` (valores, cotações) nem tabelas financeiras.
- Lê a própria fila por `fila_do_executor()` (T-124 C; antes `minhas_tarefas()`, T-78, que **segue no banco, devolvendo o job inteiro, até ser cortada na parte D, depois da produção**; função `security definer`; **sem valores**). O que segue descreve o formato da T-78 (o mesmo das funções novas, que só cortam o que não é da pessoa; ver a "Leitura cortada" abaixo); `meu_historico` equivale a `historico_do_executor`. Formato: `{pessoa_id, jobs, pessoas, tipos_etapa}`. `jobs`: cada job **ativo** (aprovação não desfeita, não cancelado, não liberado) em que a pessoa tem parte aberta numa etapa não removida, **inteiro** (todas as etapas e partes, para "quem vem antes/depois"), montado coluna a coluna: cabeçalho (`numero`, `orcamento_numero`, `orcamento_numero_legado`, `cliente_nome`, prazos, `pedido_compra`, `previa`, `obs` de execução, marcas de situação, `em_standby`, `motivo_standby`, `atualizado_em`), `itens` com `destinos` e `arquivos`, `etapas`, `partes`, `parte_arquivos`, `parte_arquivo_palavras`, `parciais`. `pessoas`: `{id, nome, tipo}` dos executores citados; `tipos_etapa`: as marcas dos tipos usados. **Nunca entram** preço, total, desconto, BV, mínimo, urgência, moeda, cotação, fornecedor, condição/forma de pagamento, documento fiscal, `obs_faturamento` nem a cópia congelada (o teste de permissão confere com `chavesDeValor`, `src/domain/job/minhasTarefas.ts`). A tela converte com `jobsDasMinhasTarefas` para o formato da fila. `meu_historico(p_pessoa_id, p_mes 'AAAA-MM')`: o mesmo formato mais `meses` (meses com parte concluída, fuso de São Paulo, do mais novo ao mais antigo) e `mes`; os jobs do mês (liberados e cancelados entram; aprovação desfeita e etapa removida não). A lista do executor é refeita ao chegar aviso, ao voltar à aba e a cada 60 s.
- Lê `job_etapa_partes` direto só para o tempo real (a RLS deixa só as suas).
- Grava só pelas funções `iniciar_parte`, `pausar_parte`, `retomar_parte`, `concluir_parte` (que conferem `executor_id = pessoa_atual_id()`), nunca por `update` direto; priorizar e tirar a prioridade são só da coordenação (§3.2).
- Vê "só a sua parte" (`docs/12` §4, Alterações item 26; confirmado em 07/12/2026). O corte é da T-124, em etapas: a parte B (migração `20261211120000_job_do_executor.sql`) **acrescentou** a leitura cortada abaixo; na parte C a tela passou a ler só por elas ("Meus serviços", histórico, "Ver trabalho de" da coordenação e o aviso "disponível para você", que lê o job por `job_do_executor`); `minhas_tarefas`/`meu_historico` continuam existindo e devolvendo o job inteiro até serem cortadas, depois da produção (parte D). A parcial de outra pessoa vem sem `pagina_de`/`pagina_ate` e os totais do serviço vêm nulos quando a pessoa tem só alguns arquivos; a conversão (`leitura.ts`) aceita os dois.
- **Leitura cortada (T-124 B)**: `fila_do_executor(p_pessoa_id uuid = null)`, `historico_do_executor(p_pessoa_id uuid = null, p_mes text = null)` e `job_do_executor(p_job_id uuid, p_pessoa_id uuid = null)`, todas `stable security definer`, `execute` só para `authenticated`. Mesmos jobs, meses e formato de `minhas_tarefas`/`meu_historico` (`job_do_executor` devolve `{pessoa_id, jobs: [o job], pessoas, tipos_etapa}`), com o job recortado para a pessoa-alvo por `job_cortado_para_executor` (interna):
  - Cabeçalho **sem** `prazo_cliente` e `pedido_compra` (o prazo de entrega, a hora, as observações e o stand by ficam).
  - Partes da pessoa como antes. Partes de **outras pessoas e sem executor**: só `id`, `etapa_id`, `numero`, `parcial_id`, `executor_id` = apelido `outro-1`, `outro-2`… (por job, na ordem do uuid; nulo sem executor) e as marcas `iniciada`, `pausada`, `concluida`. Sem prazo, hora, palavras, prioridade, datas, quem concluiu nem versão.
  - **Arquivos dela**: num serviço em que ela tem parte (aberta ou concluída, em etapa não removida nem desfeita), todos os arquivos do serviço se a parte não tem arquivos nem parcial, senão só os da parte e o da parcial. O serviço que usa os arquivos de outro bloco ("mesmo arquivo do bloco anterior", etapa 2 da versão dupla, "+ idioma" de origem) conta com os arquivos do bloco de onde vem (interna `fonte_dos_arquivos_do_job`, mesma regra de `itemDeOndeVemOsArquivos`). Os arquivos dela saem inteiros (nome, páginas, palavras); os outros só com `id`, `ordem` e `nome_chave`, o resto nulo. Os totais do serviço (`palavras`, `paginas`) só saem quando todos os arquivos do bloco de onde ele tira os arquivos são dela (ou o bloco não tem arquivo); senão vêm nulos, para o total menos os arquivos dela não revelar o tamanho dos arquivos dos colegas (migração `20261211130000_job_do_executor_totais.sql`, revisão do PR 173). `imagens` do serviço sai sempre que ela tem parte nele: é número digitado no serviço (não a soma de `orcamento_item_arquivos.imagens`) e é a quantidade a formatar do trabalho dela (migração `20261211140000_job_do_executor_imagens.sql`, T-153).
  - `nome_chave` em todos os arquivos: número igual para nomes iguais no job (na ordem da primeira aparição), nulo sem nome; serve só para numerar os arquivos ORG sem revelar o nome.
  - Serviço em que ela não tem parte: esqueleto (`id`, `ordem`, `legenda_antes`, `mesmo_arquivo_anterior`, `dupla_grupo`, `dupla_etapa`, `item_origem_de_id`, destinos só com `id` e `ordem`); serviço, idiomas, palavras, páginas, formatação, entrega e legenda nulos. Todos os itens trazem `item_origem_de_id`.
  - `etapas` e `parte_arquivos` de todo o job (só ids e marcas: a regra de "disponível" e o aviso "disponível para você" precisam); `parte_arquivo_palavras` só das partes dela e dos arquivos dela; `parciais` com `pagina_de`/`pagina_ate` só nas parciais das partes dela (as outras só `id`, `job_id`, `item_id`, `arquivo_id`, `numero`).
  - `pessoas`: só a pessoa-alvo; `tipos_etapa` igual.
  - Quem: qualquer login com perfil lê o próprio; outra pessoa só a coordenação, que vê exatamente o mesmo recorte ("Ver como"). Em `job_do_executor`, quem não é coordenação só lê job em que a pessoa tem parte viva (senão `42501`, sem dizer se o job existe); a coordenação recebe "Job não encontrado." para job inexistente. Sem pessoa ou perfil: `42501` antes de qualquer leitura. Teste: `scripts/testes-banco/job-do-executor.sql`.
  - Ainda não muda: `meus_avisos` continua trazendo `criado_por_nome` do executor que avisou (T-124 D7, junto com o corte das antigas).

---

## 4. Fase 1 (detalhada)

Formato das tabelas: **Coluna · Tipo · Nulo/padrão · Restrição/observação**. Todas as tabelas: RLS ligada, políticas explícitas, grants explícitos (§1.8), gatilho `tocar_atualizado_em` e auditoria ligada com `ativar_auditoria(...)` (T-15) quando a T-15 já existir; se a tabela nascer antes da T-15, a T-15 liga.

Onde a spec de uma tarefa já planejada detalha a tabela (T-13, T-14, T-16, T-17, T-18, T-19), este documento **segue a spec**; as diferenças que ainda restam estão listadas em §18.2 para o gerente ajustar a spec ou este documento.

### 4.1 `pessoas` (existe; acréscimos na T-16 e na T-19, migrações novas)

Colunas existentes (fundação, não mudam): `id`, `num text unique`, `nome text not null`, `tipo tipo_pessoa not null default 'INT'`, `funcao text`, `perfil perfil`, `usuario text unique` (minúsculo), `user_id uuid unique → auth.users`, `email text`, `telefone text`, `ativo boolean not null default true`, `criado_em`, `atualizado_em`; checks `usuario_minusculo` e `externo_sem_perfil`.

Acréscimos da **T-16** (D8, D9):

| Coluna | Tipo | Nulo/padrão | Restrição/observação |
|---|---|---|---|
| `id_legado` | `text` | nulo | `unique`; id do protótipo (`p…`) |
| `origem` | `origem_registro` | `not null default 'sistema'` | |
| `pendente` | `boolean` | `not null default false` | externo criado a partir de nome digitado numa cotação, a completar (`docs/06`, `docs/12` §2 Financeiro) |
| `nome_assinatura` | `text` | nulo | "Nome completo (assinatura)" do formulário da equipe (`assin`); usado no Word do orçamento (`assinDe`) |
| `obs` | `text` | nulo | observações gerais (leem coordenação, comercial e financeiro; o executor só a da própria linha. T-152, rodada 5, resposta 35) |
| `desativado_em` | `timestamptz` | nulo | gravado e limpo pelo gatilho `pessoas_marca_desativacao` |
| `ausente_de` | `date` | nulo | **T-164** (substitui `ausente` da T-156): primeiro dia da ausência (férias, viagem) de funcionário interno ativo; marcado pela coordenação por `definir_ausencia` (§3.2). Junto com `ausente_ate`. Leitura por coordenação, comercial e financeiro (o executor só a própria linha, T-152), alteração só da coordenação. A marca "Ausente" e a liberação da coordenação só aparecem em telas desses três perfis |
| `ausente_ate` | `date` | nulo, `>= ausente_de` | **T-164**: último dia da ausência, inclusive. Só vale entre os dois no dia de São Paulo; limpa ao desativar a pessoa. Do comercial ausente, a coordenação libera os jobs (`job_e_da_coordenadora`) |
| `criado_por` | `uuid` | `default pessoa_atual_id()` | `references pessoas(id)` |

Também na T-16:
- FK `funcao references funcoes(nome) on update cascade` (continua nula para quem não tem função); antes, insere em `funcoes` as funções já usadas.
- `check (num is null or num ~ '^[0-9]+$')`.
- Gatilhos `pessoas_marca_desativacao` (grava/limpa `desativado_em`) e `pessoas_protege_coordenacao` (ninguém tira o próprio acesso de coordenação; sempre resta uma coordenação ativa com login).
- "Equipe administrativa não aparece como executor" (`docs/03`) = `funcoes.administrativa` (não há capacidade para função administrativa).

Acréscimos da **T-19** (`20261206170000_logins.sql`):
- `login_desativado_em timestamptz` (nulo = acesso ativo). Desativar o acesso é separado de desativar a pessoa (`ativo`): o login continua ligado e pode ser reativado com o mesmo usuário, perfil e senha.
- Redefinição de `perfil_atual()` e de `pessoa_atual_id()` com `and login_desativado_em is null`: uma sessão ainda aberta perde o acesso na próxima consulta (todas as políticas herdam).
- `pessoas_protege_coordenacao` redefinida: conta só coordenação com acesso ativo (`login_desativado_em is null`).
- Gatilho `pessoas_protege_login` (`proteger_colunas_login()`, `before insert or update`): `user_id`, `usuario`, `login_desativado_em`, `senha_redefinida_em` e `senha_redefinida_por` (T-152) só mudam pela `service_role` (Edge Function `logins`, scripts), pelo dono (`postgres`, migrações e funções `security definer`) ou pelo Auth; pelo app (`authenticated`), nem a coordenação as grava ("Login só pode ser alterado pela tela de Acessos.").
- `senha_redefinida_em timestamptz` (`20261206170100_logins_senha.sql`): data da última redefinição de senha pela coordenação, gravada por `login_registrar_senha(autor, pessoa)` antes da troca no Auth, para a auditoria registrar quem redefiniu, de quem e quando (nunca a senha). Protegida pelo mesmo gatilho abaixo. Desde a T-152 (`20261218120100_senha_trocada.sql`) vale para a última troca de senha, pela coordenação ou pela própria pessoa.
- `senha_redefinida_por uuid references pessoas(id)` (T-152 C2, `20261218120100_senha_trocada.sql`): quem fez a última troca de senha (a coordenação, pela tela Acessos, ou a própria pessoa, pelo "Trocar minha senha"); nulo = nunca trocada pelo sistema. Gravada junto com `senha_redefinida_em` e protegida pelo mesmo gatilho. A tela Acessos mostra "Senha trocada em dd/mm/aaaa por Nome" (`textoSenhaTrocada`, `src/domain/logins.ts`); leitura como o resto da linha.
- `admin boolean not null default false` (T-182, `20261221100100_admin_e_email_login.sql`): marca de admin em pessoas da coordenação (`check pessoas_admin_so_coordenacao`: `not admin or (tipo = 'INT' and perfil = 'coordenacao')`). O admin vê tudo como a coordenação e, na Parte 2 da T-182, pede o link de nova senha em nome de outra pessoa; nunca troca a senha de ninguém (`docs/03`, "Admin e senhas").
- `email_login text` (T-182, mesma migração): e-mail real para o link de nova senha; **não** é o e-mail do login no Auth (que continua o interno sintético `<usuario>@VITE_LOGIN_DOMAIN`, usado só para entrar) nem o `email` de contato. Nulo = sem e-mail de recuperação. `check pessoas_email_login_valido` (minúsculas, sem espaços nas pontas, formato `algo@algo.algo`) e índice único parcial `pessoas_email_login_unico` (`where email_login is not null`). Leitura como o resto da linha (coordenação, comercial e financeiro leem todas; os demais, só a própria).
- `admin` e `email_login` entram no gatilho `proteger_colunas_login()` (recriado na T-182): pelo app ninguém as grava.
- Gatilho `pessoas_protege_admin` (T-182, `before update`, `security definer`; mesma trava `pg_advisory_xact_lock` de `pessoas_protege_coordenacao`): só age quando a linha era admin. Perfil muda com a marca → "Tire a marca de admin antes de mudar o perfil."; a linha deixa de ser admin com acesso ativo (marca, perfil, `ativo`, `login_desativado_em`) sem outro admin com acesso ativo → "O sistema precisa de pelo menos um admin com acesso ativo."; pelo app (com `auth.uid()`, ex.: "Desativar" na Equipe), quem não é admin → "Só um admin desativa o acesso de outro admin."
- Funções da T-182 (`security definer`; `execute` só para `service_role`; gravam `prime.autor`): `login_admin_valido(autor)` (`login_autor_valido` e marcado); `login_definir_admin(autor, pessoa, admin)` (autor admin; marcar só coordenação interna, ativa, com login e acesso ativo; ninguém tira a própria marca); `login_definir_email(autor, pessoa, email)` (autor admin, para qualquer pessoa interna com login; ou a própria pessoa com acesso ativo; normaliza; "Informe o e-mail." / "Confira o e-mail." / "Este e-mail já é de outra pessoa."; o mesmo e-mail não grava; autor ≠ pessoa cria o aviso `email_login_alterado`); `suporte_definir_admin(pessoa, admin)` (sem autor; comando `npm run suporte` do desenvolvedor, para o primeiro admin). `login_definir_desativado` recriada com a mesma assinatura: "Só um admin desativa o acesso de outro admin."
- Revisão do PR #235 (`20261221110000_admin_reativa_e_redefine.sql`, mesmas assinaturas e grants): `login_definir_desativado` também recusa reativar um admin quando o autor não é admin ("Só um admin reativa o acesso de outro admin."); o gatilho `pessoas_protege_admin` faz o mesmo pela Equipe (linha volta a ser admin com acesso ativo e quem grava pelo app não é admin); `login_registrar_senha` recusa redefinir a senha de um admin quando o autor não é admin ("Só um admin redefine a senha de outro admin."). A Edge Function confere as duas regras (`login_admin_valido`) antes de mexer no Auth, e Acessos esconde "Redefinir senha", "Desativar" e "Reativar" na linha de um admin para quem não é admin (`podeMexerNoAcesso`). Auditoria: mudança de `pessoas.admin` sem autor = comando de suporte do desenvolvedor (comentário da coluna).
- Funções da T-152 (`security definer`; `execute` só para `service_role`, chamadas pela Edge Function `logins`): `login_registrar_senha(autor, pessoa)` recriada com a mesma assinatura (grava também `senha_redefinida_por`); `login_avisar_senha_redefinida(autor, pessoa) returns integer` (C1: depois da troca no Auth, confere `login_autor_valido(autor)` e cria o aviso `senha_redefinida` para a pessoa; autor = pessoa não cria nada; troca que falha no Auth não chega a chamá-la; devolve quantos avisos criou); `login_registrar_propria_senha(pessoa)` (C4: a própria pessoa, interna, ativa, com login, perfil e acesso ativo, vai trocar a senha; grava a data e ela mesma como autora, antes da troca no Auth; a Edge Function já conferiu a senha atual no Auth). Nunca a senha.
- "Trocar minha senha" (T-152 C4): ação `trocar_minha_senha` da Edge Function `logins`, aberta a qualquer perfil com acesso ativo (`pessoa_atual_id()`); as demais ações continuam só da coordenação. O login vem do token (nunca do corpo); a senha atual é conferida no Auth com um cliente descartável, cuja sessão é encerrada em seguida; a nova segue `validarTrocaDaPropriaSenha` (mínimo de 8, diferente da atual). Bloqueada no "Ver como" (Edge Function nunca passa, `src/domain/verComo.ts`), e o item nem aparece nesse modo.
- Ações da T-182 na Edge Function `logins`: `meu_email { senha_atual, email }` (qualquer perfil com acesso ativo, como `trocar_minha_senha`: login do token, senha atual conferida no Auth por `conferirSenhaAtual`, depois `login_definir_email(eu, eu, email)`; sem aviso); `definir_admin { pessoa_id, admin }` e `definir_email { pessoa_id, email }` (só admin: `eh_admin()` pelo token de quem chama, senão 403 "Só um admin faz isso."; o próprio e-mail não muda por `definir_email`, 409). O e-mail não vai para o log. Tela: Acessos mostra a etiqueta "admin", a coluna "E-mail de recuperação" e, só para admin, "Tornar admin", "Tirar admin" e "Mudar e-mail de recuperação" (`acoesDeAdmin`, `src/domain/logins.ts`); o menu tem "Meu e-mail de recuperação" (fora do "Ver como").
- Funções `login_vincular(autor, pessoa, user_id, usuario, perfil)`, `login_registrar_senha(autor, pessoa)` e `login_definir_desativado(autor, pessoa, desativado)` (`security definer`; `execute` só para `service_role`), com `login_autor_valido(autor)`: conferem de novo que o autor é coordenação com acesso ativo, a pessoa (interna, ativa, sem login; usuário livre e válido), o próprio acesso e a última coordenação com acesso ativo. Gravam o autor em `set_config('prime.autor', …)` para a auditoria (§14).
- **Edge Function `logins`** (`supabase/functions/logins/`): única peça com a chave de serviço. Confere o token de quem chama no Auth e `eh_coordenacao()` antes de agir (401/403 sem efeito); ações `criar` (cria no Auth e liga; se a ligação falhar, apaga o usuário recém-criado no Auth), `redefinir_senha` (registra antes, depois troca no Auth), `desativar` (grava `login_desativado_em` e bane no Auth; se o banimento falhar, desfaz) e `reativar`. A senha vai só para o Auth: nunca para o banco, a auditoria, o log ou a resposta. Segredos: `LOGIN_DOMAIN` (igual a `VITE_LOGIN_DOMAIN`) e `ORIGENS_PERMITIDAS` (lista separada por vírgula; aceita `*` num trecho; na homologação, `http://localhost:5173` e o endereço fixo de testes `https://testes-prime-sistema.prime-sistema.workers.dev`).

Grants de `pessoas` (§1.8): feitos na migração da T-16 (`20261206120000_equipe_interna.sql`): `select`, `insert`, `update` para `authenticated` e `service_role` (scripts `criar-usuario` e importação da T-23; a `service_role` perdeu os demais privilégios em `20261206120100_equipe_interna_permissoes.sql`); nada para `anon`; `delete` e `truncate` para ninguém, nem para a `service_role`.

### 4.2 `funcoes` (T-16)

| Coluna | Tipo | Nulo/padrão | Restrição/observação |
|---|---|---|---|
| `nome` | `text` | PK | ex.: "Coordenação", "Tradutor/Revisor" |
| `ordem` | `smallint` | `not null` | ordem do protótipo (`FUNCOES`, l. 369) |
| `administrativa` | `boolean` | `not null default false` | Comercial, Financeiro: fora da execução (`ADMF`) |
| `consultor` | `boolean` | `not null default false` | Gerente de projetos, Coordenação, Comercial (`consultores()`) |
| `ve_indicadores_de_carga` | `boolean` | `not null default true` | T-79 (`20261207170000_funcoes_indicadores_de_carga.sql`): quem tem a função vê os números de hoje, amanhã e da semana em "Meus serviços". Falso nas funções com "Preparador" no nome (`vExec` l. 738); pessoa sem função vê |
| `ativo` | `boolean` | `not null default true` | |
| `criado_em`, `atualizado_em` | `timestamptz` | | |

Semente: as 11 funções do protótipo. Leitura: todos; alteração: coordenação; inserção só por migração.

### 4.3 `pessoa_capacidades` (T-16, D11)

Desenho da T-16 (passo 7):

| Coluna | Tipo | Nulo/padrão | Restrição/observação |
|---|---|---|---|
| `id` | `uuid` | PK | |
| `pessoa_id` | `uuid` | `not null` | `references pessoas(id)` |
| `etapa_cod` | `text` | `not null` | `references tipos_etapa(codigo) on update cascade` |
| `prioridade` | `smallint` | `not null default 0` | `check (prioridade >= 0)`; **maior aparece primeiro**; `> 0` = grupo "Prioridade", `0` = "Outros" |
| `par_raro` | `boolean` | `not null default false` | `check (not par_raro or etapa_cod = 'TRD')`: o interno também aparece na TRD de par raro |
| `ativo` | `boolean` | `not null default true` | desmarcar = desativar (regra 7) |
| `criado_por` | `uuid` | `default pessoa_atual_id()` | |
| `criado_em`, `atualizado_em` | `timestamptz` | | |

- `unique (pessoa_id, etapa_cod)`; índice em `etapa_cod`.
- **Internos**: a linha diz que a pessoa faz a etapa (só etapas com `tipos_etapa.regra_executor = 'capacidade'`; função administrativa não tem capacidade; regra na função `salvar_pessoa_interna`). Exemplos: "só a Fernanda faz CERT" = só ela tem linha CERT; "PR JUR: Ranieri e Vitor primeiro" = prioridade `> 0` para eles e `0` para os demais; "TRD em par raro só a Fernanda" = `par_raro` na TRD dela.
- **Externos** (T-17 R20): só a marca "mais comuns": linha ASS (juramentado) ou TRD com `prioridade = 1`. A elegibilidade do externo vem de `externos.categorias` e `pessoa_pares`, não desta tabela.
- Gatilho `pessoa_capacidades_valida` (T-16): linha **ativa** de interno só em etapa com `regra_executor = 'capacidade'` e nunca para função administrativa (vale também para gravação direta, não só pela função `salvar_pessoa_interna`). Linhas de externos não passam por essa checagem (T-17).
- Acesso: só a coordenação lê e grava (a alocação é só dela).

### 4.4 `externos` (T-17, D10)

| Coluna | Tipo | Nulo/padrão | Restrição/observação |
|---|---|---|---|
| `pessoa_id` | `uuid` | PK | `references pessoas(id)`; gatilho `externos_exige_ext` confere `pessoas.tipo = 'EXT'` |
| `categorias` | `categoria_externo[]` | `not null` | `check (cardinality(categorias) >= 1)` |
| `juramentado` | `boolean` | `generated always as ('juramentada' = any(categorias)) stored` | o `jur` do protótipo, sem divergir das categorias |
| `variante` | `text` | nulo | `check (variante is null or btrim(variante) <> '')` |
| `forma_pagamento` | `text` | nulo | `references formas_pagamento(codigo)`; a tela oferece só `uso_fornecedor` |
| `pagamento_modo` | `pagamento_fornecedor_modo` | `not null default 'dias'` | `aprovacao`, `dias`, `mes20`, `outro`, `antecipado`, `combinado` (o formulário oferece as seis formas da Fernanda mais "Outro", T-169 B) |
| `pagamento_dias` | `smallint` | `default 30` | modo `dias` ⇒ `> 0`; demais modos ⇒ nulo |
| `pagamento_texto` | `text` | nulo | modo `outro` ⇒ não vazio |
| `criado_por` | `uuid` | `default pessoa_atual_id()` | |
| `criado_em`, `atualizado_em` | `timestamptz` | | |

Leitura: coordenação, comercial, financeiro. Gravação: coordenação (provisório; T-20 #10).

### 4.5 `pessoa_pares` (T-17)

| Coluna | Tipo | Nulo/padrão | Restrição/observação |
|---|---|---|---|
| `id` | `uuid` | PK | |
| `pessoa_id` | `uuid` | `not null` | `references pessoas(id)` |
| `idioma_origem` | `text` | `not null` | `references idiomas(codigo)` |
| `idioma_destino` | `text` | `not null` | `references idiomas(codigo)`; `check (idioma_origem <> idioma_destino)` |
| `ativo` | `boolean` | `not null default true` | remover = desativar; adicionar de novo = reativar |
| `desativado_em` | `timestamptz` | nulo | |
| `criado_por` | `uuid` | `default pessoa_atual_id()` | |
| `criado_em`, `atualizado_em` | `timestamptz` | | |

`unique (pessoa_id, idioma_origem, idioma_destino)`; índice `(idioma_origem, idioma_destino) where ativo` (lista por par na cotação). Leitura: coordenação, comercial (cotação, `docs/04`), financeiro. Gravação: coordenação.

### 4.6 `regras_cobranca` (T-17, D10)

| Coluna | Tipo | Nulo/padrão | Restrição/observação |
|---|---|---|---|
| `id` | `uuid` | PK | |
| `pessoa_id` | `uuid` | `not null` | `references pessoas(id)` |
| `etapa_cod` | `text` | nulo | `references tipos_etapa(codigo)`; nulo = qualquer etapa (`*`) |
| `direcao` | `direcao` | nulo | `traducao` (estrangeiro → PT), `versao` (PT → estrangeiro); nulo = ambas |
| `unidade` | `unidade_regra` | `not null` | `lauda`, `palavra`, `pagina`, `fixo`, `manual` (preservada exatamente: bug 14) |
| `valor` | `numeric(14,4)` | nulo | `check (valor >= 0)`; obrigatório em `lauda`, `palavra`, `fixo`; nulo em `manual`; em `pagina`, obrigatório **se não houver faixas** |
| `moeda` | `moeda` | `not null default 'BRL'` | |
| `palavras_por_lauda` | `smallint` | `not null default 180` | `check (> 0)` |
| `faixas_digital` | `jsonb` | nulo | só com `unidade = 'pagina'`; `check (faixas_validas(faixas_digital))` |
| `faixas_fisico` | `jsonb` | nulo | só com `pagina`; exige `faixas_digital`; nulo = usa a digital |
| `vigente_desde` | `date` | nulo | nulo = desde sempre |
| `vigente_ate` | `date` | nulo | nulo = sem fim; `check (vigente_desde <= vigente_ate)` |
| `ativo` | `boolean` | `not null default true` | remover = desativar (R16 da T-17) |
| `desativado_em` | `timestamptz` | nulo | |
| `criado_por` | `uuid` | `default pessoa_atual_id()` | |
| `criado_em`, `atualizado_em` | `timestamptz` | | |

- **Por página**: com faixas, calcula pelas faixas, por documento, somando os documentos; **sem faixas, páginas × valor** (protótipo `custo`, l. 605; T-17 R7). O banco aceita as duas formas: `check (unidade <> 'pagina' or valor is not null or faixas_digital is not null)`.
- Índice único parcial `(pessoa_id, coalesce(etapa_cod,'*'), coalesce(direcao::text,''))` `where ativo and vigente_ate is null`: uma regra aberta por serviço e direção.
- **Formato das faixas** (o da T-17, validado no banco por `faixas_validas(jsonb)`), valores em **centavos inteiros** na moeda da regra. Exemplo de `"1:12 | 3:15 | +3 até 10 | +2"` (`docs/06`):
  `{ "patamares": [ {"ate": 1, "valor_centavos": 1200}, {"ate": 3, "valor_centavos": 1500} ], "acrescimos": [ {"por_pagina_centavos": 300, "ate": 10}, {"por_pagina_centavos": 200, "ate": null} ] }`.
- **Vigência** resolve "regra antiga × 2025" (`docs/12` §4); a escolha da regra usa a data de conclusão da parte (`escolherRegra`, T-17). Particularidades sem coluna (ex.: "descontar última página" da Dari, inativa) vão para observações na importação.
- Leitura: coordenação e financeiro. Gravação: coordenação (provisório; T-20 #10).

### 4.7 `pessoas_dados_sensiveis` (T-17, D10)

| Coluna | Tipo | Nulo/padrão | Restrição/observação |
|---|---|---|---|
| `pessoa_id` | `uuid` | PK | `references pessoas(id)` |
| `documento` | `text` | nulo | CPF ou CNPJ, só dígitos: `check (documento ~ '^([0-9]{11}|[0-9]{14})$')` |
| `titular` | `text` | nulo | titular da conta, quando diferente da pessoa |
| `dados_pagamento` | `text` | nulo | texto livre, como `dadosPag` do protótipo (Pix, banco, agência, conta) |
| `contas` | `jsonb` | `not null default '[]'` | `check (jsonb_typeof(contas) = 'array')`; estruturado, reservado para a importação de ficha; a tela da T-17 não edita |
| `criado_por` | `uuid` | `default pessoa_atual_id()` | |
| `criado_em`, `atualizado_em` | `timestamptz` | | |

- Leitura: **só** coordenação e financeiro (AGENTS.md regra 6). Gravação: coordenação (provisório; T-20 #10).
- Auditoria **sem valores** (`ativar_auditoria(..., 'pessoa_id', true)`), §14.
- RG, nascimento, endereço e o arquivo da ficha **não** entram até decisão (§17.3, T-21).

### 4.8 `idiomas` (T-17, D12)

Criada pela T-17 ("Banco 0"), antes das tabelas de externos.

| Coluna | Tipo | Nulo/padrão | Restrição/observação |
|---|---|---|---|
| `codigo` | `text` | PK | ISO 639-1 minúsculo (`pt`, `en`, `es`, `fr`, `it`, `de`, `zh`…) |
| `nome` | `text` | `not null` | `unique`; sem "Chinês" e "Mandarim" duplicados (bug 17): uma linha "Chinês"; a T-23 converte "Mandarim" |
| `sigla` | `text` | nulo | sigla curta exibida (`IDI_C`: EN, ES, FR, DE…); nula = 3 primeiras letras em maiúsculas (`paresCurto`) |
| `ordem` | `smallint` | `not null default 100` | ordem nas listas |
| `mais_comum` | `boolean` | `not null default false` | grupo "Mais comuns" no topo (Inglês, Português, Espanhol, Francês; `idiOpts`) |
| `ativo` | `boolean` | `not null default true` | |
| `alfabeto_latino` | `boolean` | nulo | falso = sem preparação na simples (`NLAT`, l. 535); valores abaixo |
| `conta_palavras` | `boolean` | `not null default false` | contagem automática na origem (`PAL_CONTA`) |
| `orca_interno` | `boolean` | `not null default false` | a empresa orça na hora, sem cotação externa (`LINT`) |
| `raro_juramentada` | `boolean` | `not null default true` | na juramentada, externo faz preparação e tradução (fora de `CASA5`) |
| `raro_simples` | `boolean` | `not null default true` | na simples, internos não aparecem na TRD, só externos do par e quem tem `par_raro` (`parRaro`, fora de `CASA5`) |
| `exige_tj` | `boolean` | `not null default false` | juramentada exige número de TJ (`tjReq`) |
| `tj_so_na_assinatura` | `boolean` | `not null default false` | o TJ só é pedido quando o job chega à assinatura (hoje só o espanhol; T-75) |
| `valor_fechado` | `boolean` | `not null default false` | a equipe faz com o valor final digitado, sem preço automático; também pode ser cotado fora (hoje italiano e alemão; T-167). O valor fica em `orcamento_item_destinos.valor_cliente_manual` |
| `caso_a_caso_sem_pt` | `boolean` | `not null default false` | par sem português com este idioma e outro que a empresa orça na hora: sem preço automático, valor final digitado ou fornecedor (hoje o francês; T-167) |
| `criado_em`, `atualizado_em` | `timestamptz` | | |

- A taxa por arquivo **não** fica aqui (a spec da T-17 prevê `idiomas.taxa_arquivo_juramentada`): fica em `taxas_arquivo` (§4.9), porque todo valor precisa da moeda ao lado (regra 3). Ajuste a fazer na spec da T-17 (§18.2).

Valores iniciais (provisórios, seguem o protótipo; T-20 #1 e #2 mudam só os valores marcados):

| Idioma | orca_interno | conta_palavras | raro_juramentada | raro_simples | alfabeto_latino | exige_tj |
|---|---|---|---|---|---|---|
| Português | sim | sim | não | não | sim | não |
| Inglês | sim | sim | não | não | sim | sim |
| Espanhol | sim | sim | não | não | sim | sim (na assinatura) |
| Francês | sim | sim | não | não | sim | sim |
| Italiano | **não** (T-20 #1) | sim | não | não | sim | não |
| Alemão | não | sim | sim | **sim** (T-20 #2) | sim | não |
| Chinês, Japonês, Coreano, Árabe, Hebraico, Persa, Russo, Ucraniano, Búlgaro, Grego, Tailandês, Sérvio | não | não | sim | sim | **não** | não |
| Demais (Holandês, Polonês, Catalão…) | não | não | sim | sim | sim | não |

Acesso: leitura todos; gravação coordenação.

### 4.9 `taxas_arquivo` (T-17)

Taxa por arquivo da juramentada (Inglês R$ 12, Espanhol R$ 15; `TAXA_ARQ`).

| Coluna | Tipo | Nulo/padrão | Restrição/observação |
|---|---|---|---|
| `idioma_codigo` | `text` | PK | `references idiomas(codigo)`: o idioma estrangeiro do par com português |
| `valor` | `numeric(14,2)` | `not null` | `check (>= 0)` |
| `moeda` | `moeda` | `not null default 'BRL'` | |
| `ativo` | `boolean` | `not null default true` | |
| `criado_em`, `atualizado_em` | `timestamptz` | | |

Se a taxa é somada ou mínima é regra de domínio (contradição #6, Fase 2). Leitura: todos; gravação: coordenação.

### 4.10 `tipos_etapa` (T-16, D13)

Desenho da T-16 (passo 4):

| Coluna | Tipo | Nulo/padrão | Restrição/observação |
|---|---|---|---|
| `codigo` | `text` | PK | sigla exibida, com espaço quando houver (`PR JUR`, `REV ORG`, `CONF EDT`) |
| `nome` | `text` | `not null` | `docs/02` |
| `ordem_padrao` | `smallint` | `not null` | `unique`; ordem de `docs/02` (TRN 1 … CDT 17) |
| `cor` | `text` | `not null` | hex das cores das planilhas |
| `exige_palavras` | `boolean` | `not null default false` | PR JUR, PR SIM, DGR, TRN (`docs/05`) |
| `replica_parcial` | `boolean` | `not null default true` | falso em ASS, CERT, RF, APOST, CDT (`docs/12` §2) |
| `regra_executor` | `regra_executor` | `not null default 'capacidade'` | `qualquer_executor` em RF, APOST, CDT; `juramentado_do_par` em ASS |
| `ativo` | `boolean` | `not null default true` | |
| `criado_em`, `atualizado_em` | `timestamptz` | | |

- Marcas da Fase 3 (T-60, `alter table`; `boolean not null default false`, só por migração, sem grant novo): `preparacao` (criada uma vez por item, sem destino, `PREPC`: TRN, PR JUR, PR SIM, DGR, MM), `recebe_palavras` (herda as palavras contadas, `propagaPal`: TRD, REV, FIN, TRN, MM, REV ORG), `conta_como_tarefa` (na carga conta 1 tarefa, não palavras, `NAOPAL`: PR JUR, PR SIM, DGR, EDT, LEG, CERT, ASS) e `mostra_imagens` (a fila mostra as imagens do item, `imgsX`: PR JUR, PR SIM, DGR, EDT). Nenhuma sigla fixa em regra: `etapas.ts` e `fila.ts` recebem as marcas.
- Cores do protótipo (`STC`): TRN/PR JUR/PR SIM/DGR/MM `#FF9999`; REV ORG/REV `#BDD7EE`; TRD `#FCE4D6`; EDT/LEG `#B889DB`; CONF EDT/FIN `#9BC2E6`; CERT `#FFFF99`; ASS `#3F89CD`; RF/APOST/CDT `#D9EAD3`. Cores de status (ORÇ, ALC, STBY, PRONTO, LIB) são da interface.
- Siglas antigas do histórico (CONS, DSP TRD…) **não** entram aqui: vão para `siglas_legadas` (Fase 6).
- Acesso: leitura todos (executores veem nome e cor); alteração coordenação só de `nome`, `cor` e `ativo` (grant de `update` por coluna); código, ordem e regras só por migração; inserção só por migração.

### 4.11 `condicoes_pagamento` (T-18)

| Coluna | Tipo | Nulo/padrão | Restrição/observação |
|---|---|---|---|
| `codigo` | `text` | PK | `avista`, `d14`, `d15` (T-126), `d21`, `d28`, `d30`, `d3060`, `d306090`, `d60`, `d90`, `dfm30`, `mensal`, `outro` (`CPG`, l. 1409) |
| `nome` | `text` | `not null` | texto exibido, idêntico ao protótipo |
| `modo` | `modo_cobranca` | `not null` | `antecipado`, `nota`, `mensal` (enum; a spec da T-18 previa `text` com check) |
| `dias` | `integer` | nulo | nulo = informado no cliente (`mensal`, `outro`) |
| `fora_o_mes` | `boolean` | `not null default false` | conta a partir do fim do mês da emissão (`vencDe`); verdadeiro em `dfm30` |
| `ordem` | `smallint` | | |
| `ativo` | `boolean` | `not null default true` | |
| `criado_em`, `atualizado_em` | `timestamptz` | | |

"30/60 dias" fica com `dias = 30` (a 1ª parcela), como o protótipo. T-83 B2: `parcelas_dias integer[]` (nulo ou de 2 a 12 prazos de 0 a 9999, crescentes; check escrito por extenso, sem função) guarda o prazo de cada parcela: `d3060` = `{30,60}` e a condição nova `d306090` ("30/60/90 dias após a entrega do serviço", modo `nota`, `dias = 30`, `{30,60,90}`), logo depois de "30/60" na ordem. Leitura: todos; gravação: coordenação (sem tela na Fase 1). Desde a T-83 B5-2, `parcelas_dias` também diz quantas parcelas o orçamento pode combinar (`orcamento_parcelas`, uma por prazo) e os dias de cada uma no job; mudar os prazos de uma condição faz a aprovação de orçamento com parcelas combinadas na quantidade antiga ser recusada.

T-126 (migração `20261221120000_cliente_sem_tipo_e_endereco.sql`, resposta 8 do desenvolvedor de 21/12): condição nova `d15` ("15 dias após a entrega do serviço", modo `nota`, `dias = 15`), logo depois de "14 dias" na ordem (as seguintes andam uma posição). 49 clientes da planilha pagam em 15 dias.

### 4.12 `formas_pagamento` (T-17, com a estrutura da T-18)

| Coluna | Tipo | Nulo/padrão | Restrição/observação |
|---|---|---|---|
| `codigo` | `text` | PK | |
| `nome` | `text` | `not null` | |
| `uso_cliente` | `boolean` | `default true` | lista do cliente (`FORMAS`) |
| `uso_fornecedor` | `boolean` | `default false` | lista do fornecedor (`FPAG`) |
| `ordem` | `smallint` | | |
| `ativo` | `boolean` | `not null default true` | |
| `criado_em`, `atualizado_em` | `timestamptz` | | |

- A T-17 cria a tabela e semeia as do fornecedor: `pix`, `transferencia`, `boleto`, `deposito`, `outro` (`uso_fornecedor = true`; as novas com `uso_cliente = false`).
- A T-18 semeia as do cliente com `insert … on conflict (codigo) do update set uso_cliente = true`: `transferencia_pix` (Transferência/Pix), `boleto`, `cartao_credito`, `wire_swift`, `paypal`, `dinheiro`. "Pix", "Transferência" e "Depósito" antigos de cliente viram `transferencia_pix` na importação (`fpNorm`).
- Leitura: todos; gravação: coordenação.

### 4.13 `configuracao_empresa` e `assinaturas_consultores` (T-14, D17)

Nomes, colunas e tipos **da spec da T-14** (linha única com `id boolean primary key default true check (id)`). A T-14 não amplia o escopo.

**`configuracao_empresa`**

| Coluna | Tipo | Nulo/padrão | Quem cria | Observação |
|---|---|---|---|---|
| `id` | `boolean` | PK `default true check (id)` | T-14 | linha única, inserida vazia na migração |
| `cnpj` | `text` | nulo | T-14 | só dígitos |
| `razao_social` | `text` | nulo | T-14 | |
| `chave_pix`, `tipo_chave_pix`, `titular_pix` | `text` | nulo | T-14 | Pix da empresa (e-mail do orçamento PF/à vista) |
| `banco`, `agencia`, `conta` | `text` | nulo | T-155 | conta da própria empresa, como digitada; sai no texto da nota. Nunca dado bancário de pessoa |
| `preco_apostila` | `numeric(14,2)` | nulo | T-14 | valor do cartório (`config/precos.apostila`) |
| `preco_reconhecimento_firma` | `numeric(14,2)` | nulo | T-14 | `config/precos.recFirma` |
| `moeda_precos` | `text` | `not null default 'BRL'` | T-14 | moeda dos dois preços acima; `text` na T-14 (a conversão para o enum `moeda`, se o gerente quiser, é uma migração futura de uma linha) |
| `imposto_padrao_pct` | `numeric(5,2)` | `not null default 18` (T-168) | T-14 | `impPadrao`; `check (0..100)`. O imposto de todo job (invoice não tem). Sem grant de `update` para `authenticated`: grava só `salvar_imposto_padrao` (coordenação e financeiro; T-168) |
| `imposto_notas_antigas_pct` | `numeric(5,2)` | `not null`, `check (0..100)` | T-197 | percentual do imposto das notas emitidas antes da T-197 (`documento_fiscal_jobs.imposto` nulo), copiado do padrão no dia da migração `20261230250000` (P-197-03). Sem grant de `update` e sem função que o altere |
| `janela_desfazer_conclusao_s` | `smallint` | `not null default 60`, `check (10..600)` (T-181) | T-181 | segundos, contados de `job_etapa_partes.concluida_em`, em que o executor desfaz a própria conclusão. Sem grant de `update` para `authenticated`: grava só `salvar_janela_desfazer_conclusao` (coordenação); o executor lê só o número por `segundos_para_desfazer_conclusao` |
| `acrescimo_cartorio_pct` | `numeric(6,2)` | `not null default 100` | T-51 | extras de cartório (`docs/12` §2) |
| `acrescimo_cotacao_pct` | `numeric(6,2)` | `not null default 100` | T-51 | acréscimo padrão sobre cotação externa |
| `folga_fornecedor_du` | `smallint` | `not null default 3` | T-51 | contradição #4 |
| `folga_prazo_cliente_du` | `smallint` | `not null default 1` | T-51 | prazo ao cliente = ideal + 1 d.u. (`PZ_FOLGA`) |
| `hora_padrao_fatal` | `time` | `not null default '18:00'` | T-51 | |
| `palavras_por_minuto` | `smallint` | `not null default 160` | T-51 | estimativa de áudio/vídeo (`PPM`) |
| `laudas_por_dia`, `paginas_por_dia`, `minutos_por_dia` | `smallint` | `not null default 20 / 30 / 5` | T-51 | sugestão de prazo (`LPD`, `PPD`, `MPD`) |
| `sem_resposta_dias` | `smallint` | `not null default 30` | T-51 | "sem resposta há X dias" |
| `atualizado_em` | `timestamptz` | | T-14 | |

- Colunas de outras fases entram por migração nova (`alter table … add column`) quando a fase precisar.
- O follow-up padrão de 30 dias fica como `default 30` de `clientes.follow_up_dias` (T-18), não aqui.
- A fórmula da lauda (`× 1,15 / 160`) e o arredondamento para múltiplo de R$ 5 são **regra de domínio**, não configuração.
- Acesso (T-14): leitura coordenação, comercial, financeiro; gravação coordenação; executor não lê. As colunas da T-51 têm checks (percentuais 0..999,99; folgas `>= 0`; ritmos por dia e por minuto `>= 1`) e `grant update` por coluna.

**`assinaturas_consultores`**

| Coluna | Tipo | Nulo/padrão | Restrição/observação |
|---|---|---|---|
| `pessoa_id` | `uuid` | PK | `references pessoas(id)` |
| `cargo` | `text` | nulo | o que hoje é fixo no código (`cargoDe`) |
| `modelo_word` | `text` | `not null default 'padrao'` | `check in ('padrao','coordenacao')` (T-14) e FK para `modelos_documento(codigo)` (T-66) |
| `imagem_assinatura_path` | `text` | nulo | chave do objeto no bucket `modelos` (`assinaturas/<pessoa_id>/<uuid>.png` ou `.jpg`); remover = nulo, o arquivo fica. Criada na T-66 |
| `criado_em`, `atualizado_em` | `timestamptz` | | |

O **nome de assinatura** fica em `pessoas.nome_assinatura` (T-16), não aqui: o protótipo o edita no formulário da equipe. A tela da T-14 lê o nome de `pessoas` e grava só cargo e modelo. (O corpo da spec da T-14 ainda põe `nome_assinatura` nesta tabela; ajuste para o gerente, §18.2.)

**`consultores_pix`** (T-121, parte B; migração `20261210120000_consultores_pix.sql`; **aposentada na T-175**, migração `20261216110000_consultores_pix_aposentada.sql`)

| Coluna | Tipo | Nulo/padrão | Restrição/observação |
|---|---|---|---|
| `pessoa_id` | `uuid` | PK | `references pessoas(id) on delete restrict`; gatilho: só pessoa da equipe interna (`tipo = 'INT'`) |
| `chave_pix` | `text` | nulo | como digitada; não vazia (`btrim <> ''`) |
| `tipo_chave_pix` | `text` | nulo | `check in ('cnpj','cpf','email','telefone','aleatoria')` (a da empresa não tem `cpf`) |
| `criado_em`, `atualizado_em` | `timestamptz` | | |

- **Aposentada em 16/12/2026 (T-175, resposta 19 da Fernanda): o Pix impresso em Word, PDF, e-mail e nota é sempre o da empresa (`configuracao_empresa`).** A tabela **fica**, sem uso: nada foi apagado (regra 7; pode haver chave real em produção, que dá para recuperar). A migração só fechou o acesso: política única de leitura para a coordenação (`eh_coordenacao()`, para conferir o que foi cadastrado), sem política de escrita e sem os privilégios `insert` e `update` de `authenticated` (fica `select`; `service_role` só lê; nada a `anon`; sem `delete`). Comercial e financeiro deixaram de ler: a exceção à regra 6 de §13 acabou. Gatilhos, constraints e auditoria seguem como estavam. Remover a tabela por migração de limpeza só depois de a coordenação confirmar que não há chave a guardar.
- Tipo e chave andam juntos: `check ((chave_pix is null) = (tipo_chave_pix is null))`. A auditoria usa `ativar_auditoria(..., true)` (só o nome do campo alterado, nunca a chave).
- A tela **Assinaturas por consultor** não tem mais as colunas de Pix; a função `pixDoDocumento` e a validação da chave do consultor deixaram de existir. A linha do Pix só aparece para cliente pessoa física e, no e-mail do orçamento, também para empresa à vista (T-197).
- Nenhuma chave real em migração, seed ou teste: os dados de teste deixaram de semear chave de consultor.

### 4.14 `feriados_extras` (T-13)

Desenho da T-13 (já na main): os 10 feriados nacionais (9 fixos, incluindo 20/11, + Sexta-feira Santa) são **calculados em `src/domain/diasUteis.ts`** para qualquer ano; a tabela guarda só os extras. Substitui a D18 (tabela `feriados` semeada com os nacionais).

| Coluna | Tipo | Nulo/padrão | Restrição/observação |
|---|---|---|---|
| `id` | `uuid` | PK | |
| `data` | `date` | `not null` | `unique` |
| `nome` | `text` | `not null` | `check (btrim(nome) <> '')` |
| `ativo` | `boolean` | `not null default true` | |
| `criado_em`, `atualizado_em` | `timestamptz` | | |

Leitura todos (executores veem prazos); gravação coordenação.

### 4.15 `clientes` (T-18, D14)

Desenho da T-18:

| Coluna | Tipo | Nulo/padrão | Restrição/observação |
|---|---|---|---|
| `id` | `uuid` | PK | |
| `nome` | `text` | `not null` | `check (btrim(nome) <> '')`; sem `unique` |
| `tipo` | `tipo_cliente` | nulo, `default 'pf'` | `pf`, `pj`, `agencia`, `estrangeira`. **T-126**: nulo = não informado (os clientes da planilha entram assim; resposta 3 do desenvolvedor de 21/12), tratado como empresa: pede solicitante, pode ter parcelas, usa a tabela de preços padrão de pessoa jurídica (§4.17a; resposta 7) e o documento não é conferido. `salvar_cliente` grava nulo quando o tipo vem vazio; a ficha abre em branco e continua em branco se ninguém escolher. **T-190**: o tipo vazio também pode ser preenchido pelo orçamento (campo "Tipo de cliente": pessoa física ou jurídica, não obrigatório); são dois botões e uma confirmação; grava só esta coluna e só se ainda estiver vazia (nunca troca um tipo preenchido). Num orçamento de pessoa física, o "Salvar" que retiraria o solicitante ou as parcelas combinadas gravadas mostra o que sai e só grava com confirmação. Cliente novo (ficha ou orçamento) continua nascendo com o tipo escolhido (`criar_cliente_pendente` exige) |
| `email`, `telefone` | `text` | nulo | |
| `cliente_desde` | `date` | nulo | |
| `atendente_id` | `uuid` | nulo | `references pessoas(id)`: consultor padrão ("Atendido por"). **T-156**: também decide quem libera: a coordenação libera os jobs dos clientes em que é a atendente (`job_e_da_coordenadora`, §3.2) |
| `moeda` | `moeda` | `not null default 'BRL'` | moeda de todos os valores e preços do cliente |
| `valor_minimo` | `numeric(14,2)` | nulo | `>= 0`; nulo = sem mínimo |
| `urgencia_pct` | `numeric(6,2)` | `not null default 0` | `>= 0` |
| `bv_tipo` | `tipo_valor` | `not null default 'pct'` | `pct` ou `valor` |
| `bv_valor` | `numeric(14,2)` | nulo | nulo = sem B.V.; `>= 0`; com `pct`, `<= 100` (a mesma coluna guarda % ou valor, como o protótipo) |
| `condicao_pagamento` | `text` | nulo | `references condicoes_pagamento(codigo)` |
| `condicao_dias` | `integer` | nulo | `>= 0`; dias efetivos sempre gravados |
| `condicao_texto` | `text` | nulo | só "Outro prazo" |
| `documento_fiscal` | `documento_fiscal` | `not null default 'nf'` | `nf`, `invoice`, `sem` |
| `vencimento_base` | `base_vencimento` | `not null default 'entrega'` | T-83 B2: de onde conta o vencimento (entrega = liberação do job; nota = emissão); o job pode ajustar (`jobs.vencimento_base`). "30 dias fora o mês" ignora a base: conta sempre da entrega (T-171) |
| `forma_pagamento` | `text` | nulo | `references formas_pagamento(codigo)` |
| `particularidades_trabalho` | `text` | nulo | campo `regras` do protótipo |
| `particularidades_financeiro` | `text` | nulo | `regrasFin` |
| `obs` | `text` | nulo | |
| `follow_up_ultimo` | `date` | nulo | `follow` |
| `follow_up_dias` | `integer` | `not null default 30` | `>= 1` (`FUP_PAD`) |
| `pendente` | `boolean` | `not null default false` | criado a partir de nome digitado no orçamento |
| `ativo` | `boolean` | `not null default true` | |
| `desativado_em` | `timestamptz` | nulo | `check ((ativo and desativado_em is null) or (not ativo and desativado_em is not null))` |
| `id_legado` | `text` | nulo | `unique` |
| `origem` | `origem_registro` | `not null default 'sistema'` | |
| `criado_por` | `uuid` | nulo | `references pessoas(id)` |
| `criado_em`, `atualizado_em` | `timestamptz` | | |

- "PF paga antecipado e não tem nota fiscal" (`docs/07`) é **padrão da tela** para cliente novo, não `check`.
- Tipo nulo nas funções (T-126): toda leitura compara à prova de nulo (`is distinct from 'pf'`, `coalesce(tipo = 'pf', false)`): `reservar_numero_orcamento` guarda o solicitante e `salvar_orcamento_e_parcelas` aceita parcelas, como para empresa; liberação, faturamento, cobrança e financeiro do job já liam assim a cópia do orçamento.
- Acesso: leitura e gravação por coordenação, comercial e financeiro (financeiro provisório, T-20 #10); executor não lê.

### 4.16 `cliente_solicitantes` (T-18)

| Coluna | Tipo | Nulo/padrão | Restrição/observação |
|---|---|---|---|
| `id` | `uuid` | PK | |
| `cliente_id` | `uuid` | `not null` | `references clientes(id)`; índice |
| `nome` | `text` | `not null` | `check (btrim(nome) <> '')` |
| `email`, `telefone` | `text` | nulo | |
| `ativo` | `boolean` | `not null default true` | solicitante removido = desativado |
| `criado_em`, `atualizado_em` | `timestamptz` | | |

Acesso igual a `clientes`.

### 4.17 `cliente_precos` (T-18, D15)

| Coluna | Tipo | Nulo/padrão | Restrição/observação |
|---|---|---|---|
| `id` | `uuid` | PK | |
| `cliente_id` | `uuid` | `not null` | `references clientes(id)` |
| `servico` | `servico_preco` | `not null` | `simples`, `juramentada`, `revisao`, `diagramacao_pagina`, `imagem` |
| `direcao` | `direcao` | nulo | `traducao`, `versao`; nula em revisão, diagramação, imagem |
| `idioma_origem` | `text` | nulo | `references idiomas(codigo)` (a T-17 já criou `idiomas`); nulo = qualquer |
| `idioma_destino` | `text` | nulo | `references idiomas(codigo)`; nulo = qualquer |
| `unidade` | `unidade` | `not null` | `lauda`/`palavra` (simples, juramentada, revisão); `pagina` (diagramação); `imagem` |
| `valor` | `numeric(14,4)` | nulo | nulo = sem preço; `>= 0`; zero é preço válido |
| `moeda` | `moeda` | `not null` | sempre a do cliente (garantido por `salvar_cliente`) |
| `ativo` | `boolean` | `not null default true` | regra 7: a linha nunca se apaga (acréscimo à spec da T-18, que só usa `valor` nulo) |
| `criado_em`, `atualizado_em` | `timestamptz` | | |

- `unique nulls not distinct (cliente_id, servico, direcao, idioma_origem, idioma_destino)` (Postgres 15+).
- Checks de coerência da T-18: `simples`/`juramentada` exigem `direcao` e unidade `lauda`/`palavra`; `revisao` sem direção, `lauda`/`palavra`; `diagramacao_pagina` sem direção, `pagina`; `imagem` sem direção, `imagem`.
- "Apagar o preço" na tela = `valor = null` (a T-18 já faz assim); `ativo = false` fica para linhas que deixam de existir (ex.: preço por par desfeito, se a T-20 #15 trouxer par).
- T-20 #15 (encerrada pela T-123): as colunas de idioma seguem nulas; o preço por idioma é a tabela padrão (§4.17a).
- Decidido em 09/12/2026 (T-35, 3ª rodada; T-123): **o preço do cliente continua por serviço e direção** (a tela do cliente não muda, as colunas de idioma seguem nulas); o que falta ao cliente vem da tabela padrão da Prime (§4.17a). Sem faixas por idioma.
- Acesso igual a `clientes`.

### 4.17a `precos_padrao` (T-123, migração `20261209200000_precos_padrao.sql`)

Tabela padrão de preços da Prime, usada só quando o cliente **não tem nenhum preço do serviço** (em nenhuma direção). Tudo em reais, por lauda. Os valores estão no banco e a coordenação os altera em Configurações; nada fica fixo no código (regra 10).

| Coluna | Tipo | Nulo/padrão | Restrição/observação |
|---|---|---|---|
| `id` | `uuid` | PK | |
| `servico` | `servico_preco` | `not null` | só `simples`, `juramentada`, `revisao` (os demais valores do enum não têm padrão) |
| `direcao` | `direcao` | nulo | `traducao` (destino português) ou `versao` (origem português); nula na revisão |
| `idioma_origem` | `text` | `not null` | `references idiomas(codigo)`; na revisão, o idioma do texto |
| `idioma_destino` | `text` | nulo | `references idiomas(codigo)`; nulo na revisão |
| `tipo_cliente` | `tipo_cliente` | `not null` | só `pf` e `pj`; `agencia` e `estrangeira` usam `pj` (no domínio) |
| `unidade` | `unidade` | `not null default 'lauda'` | `lauda` ou `palavra` |
| `valor` | `numeric(14,4)` | `not null` | `>= 0`; zero é preço válido |
| `moeda` | `moeda` | `not null default 'BRL'` | o padrão só sugere em orçamento da mesma moeda (R23) |
| `ativo` | `boolean` | `not null default true` | nunca se apaga; desativar = `ativo = false` |
| `valor_minimo` | `numeric(14,2)` | nulo | `>= 0`; mínimo do serviço desta linha (somado por orçamento e aplicado uma vez, só sobre os destinos que a linha marca; T-174; migração `20261211150000`, T-123 4ª rodada). Carga: R$ 180,00 nas 4 linhas da juramentada de francês (FR>PT e PT>FR, `pj` e `pf`). Nulo = sem mínimo |
| `criado_em`, `atualizado_em` | `timestamptz` | | |

- `unique nulls not distinct (servico, direcao, idioma_origem, idioma_destino, tipo_cliente)`. Checks: `valor >= 0`; tipo `pf`/`pj`; unidade `lauda`/`palavra`; simples e juramentada exigem direção e par de idiomas diferentes; revisão sem direção e sem destino.
- Carga da migração (valores da Fernanda, 09/12): 24 linhas de simples e juramentada (6 pares simples e 6 juramentadas, por pessoa jurídica e pessoa física) e 8 de revisão (metade da tradução simples do idioma, em inglês, espanhol, português e francês; confirmado pela Fernanda em 11/12). Italiano, alemão e idiomas raros não têm linha: o consultor digita ou vale a cotação.
- Acesso: leem coordenação, comercial e financeiro; só a coordenação insere e altera; executor e sem login não leem; ninguém apaga. Auditoria com valores (`ativar_auditoria`).
- Ordem da sugestão (`src/domain/orcamento/precoPadrao.ts`): preço do cliente para a direção pedida; depois o do cliente na outra direção; só então o padrão pelo tipo do cliente. Mudar um valor aqui não altera orçamentos já salvos (o orçamento guarda o preço).
- Mínimo (T-123, 4ª rodada, migração `20261211150000_preco_padrao_minimo.sql`; T-174, migração `20261216104000_minimo_por_destino.sql`): o serviço da juramentada de francês nunca custa menos que `valor_minimo` da linha (`max(valor, 180,00)` sobre a **soma do serviço dos destinos marcados** do orçamento, mais a urgência sobre ela, aplicado uma vez; extras e legendagem somam por fora; **não** há coluna de limite de laudas). O item do orçamento guarda a cópia em `orcamento_itens.minimo_padrao numeric(14,2)` e cada destino a marca `orcamento_item_destinos.sujeito_ao_minimo` no momento da sugestão (`orcamento_gravar`, por baixo de `salvar_orcamento`, grava as duas colunas); o mínimo **não depende do preço** (vale com preço mudado ou com preço próprio do cliente), e a caixa "Não aplicar o mínimo" (`dispensa_minimo`) o tira, como o mínimo do cliente. O mínimo do cliente continua sobre o orçamento inteiro e é independente: primeiro o do francês, depois, se ainda faltar, o do cliente (`total.ts`). A migração da T-174 preencheu `sujeito_ao_minimo` nos orçamentos que já tinham mínimo (destino cujo preço era igual ao preço sugerido que trouxe o mínimo) e apagou `minimo_padrao_preco`. A tela de Configurações só mostra o mínimo; mudar o valor é por migração por enquanto.

### 4.18 `cliente_dados_fiscais` (T-18, D16)

| Coluna | Tipo | Nulo/padrão | Restrição/observação |
|---|---|---|---|
| `cliente_id` | `uuid` | PK | `references clientes(id)` |
| `documento` | `text` | nulo | CPF, CNPJ ou Tax ID, como digitado (aparado) |
| `endereco` | `text` | nulo | T-126: endereço do cliente, como digitado (aparado); nulo = sem endereço. Campo "Endereço" da ficha |
| `criado_em`, `atualizado_em` | `timestamptz` | | |

- `salvar_cliente` grava `documento` e `endereco` na mesma linha, cada um só quando a chave vem (ausente = não mexe).
- O endereço fica aqui (e não em `clientes`) porque é dado do cliente que o executor não pode ler (regra 6) e alguns endereços da planilha trazem CPF/CNPJ escrito dentro.
- Leitura e gravação: coordenação, comercial e financeiro; **nunca** executor (D16 aprovada, §1.10 B). Auditoria **sem valores**.

### 4.19 `contadores` e `numeros_livres` (T-42, D19)

Migração `20261206180000_numeracao.sql` (T-42, N-10; a numeração saiu da T-23 pela T-32 D-02).

**`contadores`**

| Coluna | Tipo | Nulo/padrão | Restrição/observação |
|---|---|---|---|
| `tipo` | `tipo_contador` | PK | `orcamento`, `job` |
| `ultimo` | `integer` | `not null` | `check (ultimo >= 0 and ultimo < 2147483647)` (o próximo sempre cabe) |
| `atualizado_por` | `uuid` | nulo | `references pessoas(id) on delete restrict`; preenchido pelo gatilho (nulo em script) |
| `criado_em`, `atualizado_em` | `timestamptz` | `not null default now()` | gatilho `tocar_atualizado_em()` |

Semente na migração, depois de ligar a auditoria: `orcamento` 34395, `job` 21465 (provisórios; a T-23 confere).

**`numeros_livres`**

| Coluna | Tipo | Nulo/padrão | Restrição/observação |
|---|---|---|---|
| `id` | `uuid` | PK `default gen_random_uuid()` | chave da auditoria |
| `tipo` | `tipo_contador` | `not null` | `unique (tipo, numero)` |
| `numero` | `integer` | `not null` | `check (numero > 0)` |
| `motivo` | `text` | `not null` | `check (btrim(motivo) <> '')`; ex.: "aprovação desfeita" |
| `liberado_em` | `timestamptz` | `not null default now()` | |
| `liberado_por` | `uuid` | nulo | `references pessoas(id) on delete restrict`; nulo em script |
| `usado_em` | `timestamptz` | nulo | preenchido quando reaproveitado (não se apaga) |
| `criado_em`, `atualizado_em` | `timestamptz` | `not null default now()` | gatilho `tocar_atualizado_em()` |

Índice parcial `numeros_livres_disponiveis (tipo, numero) where usado_em is null`. A PK é `id`, e não (`tipo`, `numero`), porque `ativar_auditoria` aceita uma coluna-chave só e o mesmo número pode ser liberado, reaproveitado e liberado de novo (aprovação desfeita duas vezes): a linha é **reaberta** (`usado_em = null`), não duplicada, e o `unique (tipo, numero)` continua valendo.

Regras em §12. Acesso: leitura coordenação e comercial; ajuste do último número por coordenação **e comercial** (decisão de 06/12/2026, como no protótipo e em `docs/04`), sempre auditado; `numeros_livres` só é gravada pelas funções de numeração.

Grants: tudo revogado de `public`, `anon`, `authenticated` e `service_role`; depois `select, update (ultimo)` em `contadores` e `select` em `numeros_livres` para `authenticated` e `service_role` (a chave de serviço serve à T-23). Nenhum `insert` ou `delete` para papel do app. Auditoria: `ativar_auditoria('public.contadores', 'tipo')` e `ativar_auditoria('public.numeros_livres')`, com valores (não há dado sensível).

### 4.20 `auditoria` (T-15, D20)

Desenho da T-15:

| Coluna | Tipo | Nulo/padrão | Restrição/observação |
|---|---|---|---|
| `id` | `bigint` | `generated always as identity` PK | ordem real dos eventos |
| `tabela` | `text` | `not null` | |
| `registro_id` | `text` | `not null` | chave do registro em texto (aceita `uuid`, código e `pessoa_id`) |
| `acao` | `acao_auditoria` | `not null` | `insert`, `update`, `delete` |
| `campos_alterados` | `text[]` | nulo | update: colunas que mudaram; insert: colunas não nulas; delete: todas |
| `antes` | `jsonb` | nulo | só as colunas alteradas; nulo em insert e no modo sem valores |
| `depois` | `jsonb` | nulo | só as colunas alteradas; nulo em delete e no modo sem valores |
| `por` | `uuid` | nulo | `references pessoas(id)`; pessoa de `auth.uid()` (sem filtrar `ativo`) ou, na falta, `current_setting('prime.autor')` (funções da T-19) |
| `usuario_auth` | `uuid` | nulo | `auth.uid()` |
| `papel` | `text` | `not null` | `coalesce(auth.role(), current_user)` |
| `contexto` | `text` | nulo | `current_setting('app.contexto')` (ex.: importação) |
| `em` | `timestamptz` | `not null default now()` | |

Índices `(tabela, registro_id, id desc)`, `(por, id desc)`, `(em)`. Detalhes em §14.

### 4.22 `erros_sistema` (T-10 B)

Falhas do sistema vistas no navegador (tela que quebrou, leitura ou gravação que falhou sem explicação). O navegador limpa o texto antes de enviar (`src/domain/erros.ts`): sem valores, CPF/CNPJ, e-mail, nome de pessoa nem o que foi digitado; `details` e `hint` do banco nunca entram.

| Coluna | Tipo | Nulo/padrão | Restrição/observação |
|---|---|---|---|
| `id` | `uuid` | PK `gen_random_uuid()` | |
| `criado_em` | `timestamptz` | `not null default now()` | |
| `pessoa_id` | `uuid` | `not null` | `references pessoas(id)`; quem estava logado. A tela de leitura (`npm run erros`) mostra só o perfil |
| `origem` | `text` | `not null` | `check in ('tela','leitura','gravacao','navegador')` |
| `rota` | `text` | nulo | ≤ 200; sem o que vem depois de `?` ou `#` |
| `mensagem` | `text` | `not null` | não vazia, ≤ 500 |
| `codigo` | `text` | nulo | ≤ 40 (código do banco ou do navegador) |
| `pilha` | `text` | nulo | ≤ 4000; só linhas de chamada |
| `versao` | `text` | nulo | ≤ 40 (versão publicada do sistema, ou `local`) |
| `navegador` | `text` | nulo | ≤ 300 |

Índices `(criado_em desc)` e `(pessoa_id, criado_em desc)`. RLS ligada; política de leitura só `eh_coordenacao()`. Grants: tudo revogado de `public`, `anon`, `authenticated` e `service_role`; depois só `select` para `authenticated` e `service_role`. **Ninguém insere, altera ou apaga direto**: o registro entra só por `registrar_erro(p_origem, p_rota, p_mensagem, p_codigo, p_pilha, p_versao, p_navegador)` (`security definer`, `execute` só para `authenticated`): recusa quem não é pessoa ativa com login ativo (`42501`), origem inválida e mensagem vazia (`P0001`); corta os textos nos limites; acima de 30 registros por pessoa na última hora descarta em silêncio. Sem auditoria (§14) e sem limpeza automática por ora. Leitura de apoio: `npm run erros` (agrupa por mensagem, tela e versão).

### 4.23 `ci_fila` (T-141): infraestrutura do CI, não é dado do negócio

**Sem uso desde a T-187**: os testes passaram para um banco descartável criado do zero a cada rodada do CI (`docs/13` §3), e a fila saiu do `ci.yml` (`scripts/ci/fila.mjs` foi removido). A tabela e as funções continuam no banco, vazias e sem chamador, porque nenhuma migração nova as tira; o teste de permissões e `scripts/testes-banco/fila-ci.sql` seguem conferindo que ninguém tem acesso direto. Descrição original: fila dos jobs `rls` e `e2e` do GitHub Actions, para um só usar a homologação por vez. **Não guarda dado de pessoa nem de cliente** (só a identificação da execução, como `123-1-rls`, e horários) e **não tem uso na produção**: a tabela existe lá só porque as migrações são as mesmas nos dois ambientes, e fica vazia. Colunas: `id` (identidade), `execucao` (único, ≤ 120), `entrou_em`, `visto_em`, `iniciou_em`, `terminou_em`. RLS ligada com política que recusa tudo (`ci_fila_sem_acesso`); **nenhum grant** para `anon`, `authenticated` nem `service_role`. Só se mexe pelas funções `ci_fila_vez(execucao)` e `ci_fila_sair(execucao)` (`security definer`; só coordenação ativa chama, que no CI é o login de teste `rls.coordenacao`). Sem auditoria (entra em `SEM_AUDITORIA`: seria ruído) e sem exclusão: cada vaga guarda a hora em que acabou. Caso de permissão: funções em `scripts/rls/casos/funcoes.mjs`; tabela em `TABELAS_ISENTAS` (sem acesso direto).

### 4.24 `exportacoes` (T-103)

Registro de cada download da tela **Exportar dados** (planilhas CSV). Guarda só quem baixou, quando, qual conjunto e quantas linhas: **nenhum valor exportado é copiado** para cá.

| Coluna | Tipo | Nulo/padrão | Restrição/observação |
|---|---|---|---|
| `id` | `uuid` | PK `gen_random_uuid()` | |
| `criado_em` | `timestamptz` | `not null default now()` | |
| `pessoa_id` | `uuid` | `not null` | `references pessoas(id)`; sempre quem chamou a função (nunca informado pelo chamador) |
| `conjunto` | `text` | `not null` | `check` com a lista fechada de `src/domain/exportacao.ts` (`CONJUNTOS`); conjunto novo = migração nova que troca a lista (um teste compara as duas) |
| `linhas` | `integer` | `not null` | `>= 0` |

Índice `(criado_em desc)`. RLS ligada; política de leitura só `eh_coordenacao()`. Grants: tudo revogado de `public`, `anon`, `authenticated` e `service_role`; depois só `select` para `authenticated` e `service_role`. **Ninguém insere, altera ou apaga direto**: o registro entra só por `registrar_exportacao(p_conjunto, p_linhas)` (`security definer`, `execute` só para `authenticated`): exige pessoa ativa com perfil coordenação ou financeiro (`42501`); o financeiro não registra `etapas-e-partes` (só a coordenação exporta etapas, T-125); recusa conjunto vazio ou fora da lista e linhas negativas ou nulas. Sem auditoria (entra em `SEM_AUDITORIA`: já é histórico só de inserção).

**O que a exportação lê.** Nada de política nova: cada conjunto sai das mesmas tabelas das telas, com as permissões de quem está logado (leitura paginada de 1000 em 1000, ordem por chave). **Nunca sai**: `pessoas_dados_sensiveis`, `consultores_pix`, `cliente_dados_fiscais` (CPF/CNPJ do cliente; pergunta aberta da T-103), `auditoria`, `erros_sistema`, `ci_fila`, `exportacoes` e arquivos do Storage; `src/domain/exportacao.ts` recusa por teste qualquer conjunto com essas tabelas ou colunas como `cpf`, `cnpj`, `conta`, `agencia`, `pix`, `documento`, `pagamento_texto` e a observação (`obs`) de pessoas. Valor fora do padrão numa linha sai como `conferir: <valor>` e o resto da planilha baixa. A situação do orçamento usa a mesma conta da lista de Orçamentos (`statusDoOrcamento`).

### 4.21 Funções da Fase 1
- T-15: `auditar()` (gatilho) e `ativar_auditoria(tabela regclass, chave text default 'id', sem_valores boolean default false)`.
- T-16: `pessoa_atual_id()`, `tem_perfil(perfil[])`, `salvar_pessoa_interna(jsonb, jsonb)`.
- T-17: `faixas_validas(jsonb)`, `salvar_pessoa_externa(...)`.
- T-18: `salvar_cliente(jsonb, timestamptz)`.
- T-103: `registrar_exportacao(p_conjunto text, p_linhas integer)` (registra o download; coordenação e financeiro).
- T-19: `perfil_atual()`, `pessoa_atual_id()` e `pessoas_protege_coordenacao()` redefinidas, `proteger_colunas_login()`, `login_autor_valido(uuid)`, `login_vincular(...)`, `login_registrar_senha(...)`, `login_definir_desativado(...)`.
- T-152 (C1/C2 e C4): `proteger_colunas_login()` e `login_registrar_senha(...)` recriadas; `login_avisar_senha_redefinida(uuid, uuid)` e `login_registrar_propria_senha(uuid)` (§4.1).
- T-182 (Parte 1): `eh_admin()`, `login_admin_valido(uuid)`, `login_definir_admin(uuid, uuid, boolean)`, `login_definir_email(uuid, uuid, text)`, `suporte_definir_admin(uuid, boolean)`; `proteger_colunas_login()` e `login_definir_desativado(...)` recriadas; gatilho `pessoas_protege_admin()` (§3.2, §4.1).
- T-42 (N-10): `proximo_numero(tipo_contador)` e `liberar_numero(tipo_contador, integer, text)`; internas `numero_em_uso(tipo_contador, integer)`, `numero_maximo_em_uso(tipo_contador)`, `numeracao_tabela(tipo_contador)` e o gatilho `contadores_antes_de_alterar()` (§12). Nenhuma tem `execute` para papel do app; só `liberar_numero` para a `service_role`.
- T-51 (N-19, Fase 2): `salvar_orcamento(jsonb, timestamptz)`, `orcamento_tem_job(uuid)`; internas `orcamento_do_item(uuid)`, `orcamento_do_destino(uuid)`; gatilhos `orcamentos_numero()` e `orcamentos_protege()` (§5). Internas e gatilhos sem `execute` para ninguém.
- T-52 (N-20, Fase 2): `reservar_numero_orcamento(jsonb)`, `criar_cliente_pendente(text, tipo_cliente, text)`, `acrescentar_solicitante(uuid, text, text)`, `criar_externo_pendente(text, categoria_externo, text, text)`, `marcar_enviado(uuid, timestamptz)`, `arquivar_orcamento(uuid, text, timestamptz)`, `reabrir_orcamento(uuid, timestamptz)`, `descartar_orcamento(uuid, timestamptz)`, `salvar_padrao_cartorio(numeric, numeric)` e `chave_de_nome(text)`; interna `orcamento_travar(uuid, timestamptz)` (sem `execute` para ninguém). Migrações `20261206200000_orcamento_funcoes.sql` e `20261206200100_orcamento_funcoes_ajustes.sql` (§5).
- T-10 B: `registrar_erro(text, text, text, text, text, text, text)` (§4.22); `execute` só para `authenticated`.
- T-60 (N-28, Fase 3): `eh_executor_da_parte(uuid)`, `eh_consultor_do_job(uuid)`, `orcamento_tem_job(uuid)` redefinida, interna `job_travar(uuid, timestamptz)`; gatilhos `jobs_protege()`, `jobs_etapas_desfeitas()`, `job_etapas_valida()`, `job_etapas_tem_parte()`, `job_parciais_valida()`, `job_etapa_partes_valida()`, `parte_arquivo_valida()`, `trabalho_eventos_imutavel()` (§6). Internas e gatilhos sem `execute` para ninguém.

---

## 5. Fase 2: orçamentos

Criado na T-51 (N-19), migrações `20261206190000_orcamentos.sql` (estrutura, permissões, auditoria), `20261206190100_salvar_orcamento.sql` (gravação) e `20261206190200_salvar_orcamento_clique_duplo.sql` (proteção contra clique duplo, revisão do PR #41). Decisões D1 a D11 e regras R10 a R13 na spec `gestao/tarefas/T-51.md`. Conversão entre o formato do domínio e o do banco: `src/domain/orcamento/gravacao.ts`; leitura e gravação no app: `src/lib/orcamentos.ts`.

Estrutura (D21, D22): `orcamentos` → `orcamento_opcoes` → `orcamento_itens` → `orcamento_item_destinos` (→ `orcamento_destino_profissionais`) / `orcamento_item_arquivos` / `orcamento_item_extras` / `orcamento_item_eventos` / `orcamento_item_paginas_previstas`. Itens, arquivos e destinos são **os mesmos registros** usados pelo job (sem cópia). Status do orçamento **calculado** em `src/domain` (A completar, Aguardando fornecedor, Aguardando cliente se #14 confirmar, Pronto para envio, Aguardando aprovação, Aprovado, Arquivado).

**Moeda em cada linha com valor (D2).** `orcamentos`, `orcamento_opcoes`, `orcamento_itens`, `orcamento_item_destinos` e `orcamento_item_extras` têm `moeda`, garantida por FK composta `(pai_id, moeda) → pai(id, moeda) on update cascade on delete restrict` em cadeia: trocar a moeda do orçamento propaga no banco (desde a T-140 a moeda é sempre `BRL`, por `check`). A cotação tem a moeda do fornecedor (`fornecedor_moeda`, também sempre `BRL`), e os intérpretes seguem essa moeda pela FK `(destino_id, moeda) → orcamento_item_destinos(id, fornecedor_moeda)`.

**`orcamentos`** (cabeçalho)

| Grupo | Colunas | Regra |
|---|---|---|
| Identificação | `id`; `numero integer` (gatilho, §12; **único só entre os orçamentos que não são de trabalho sem cobrança**: índice `orcamentos_numero_unico (numero) where job_original_id is null`); `numero_legado text unique` (orçamentos antigos com "U"); `id_legado text unique`; `origem` | `check (numero is not null or numero_legado is not null)`; `unique (id, moeda)` |
| Trabalho sem cobrança (T-120 B) | `job_original_id uuid` FK `jobs(id)`: nulo no orçamento comum; preenchido no **orçamento interno** do trabalho sem cobrança, ligado ao job original (sempre a raiz). Sem grant de escrita (só `criar_orcamento_sem_cobranca` grava; a tela não a chama desde a T-194) | `check (job_original_id is null or numero is not null)` e `check (job_original_id is null or enviado_em is null)` (nunca enviado); gatilho `orcamentos_sem_cobranca_valida`: o `numero` é o do orçamento do job original (repete, não gasta número), o original é job comum e ativo, e a ligação não muda. Índice `orcamentos_job_original` |
| Cliente | `cliente_id uuid not null` FK `clientes`; `solicitante_id` FK `cliente_solicitantes`; `solicitante_nome text` (digitado, sem cadastro); `consultor_id`, `coordenador_id` FK `pessoas`; `canal text` (sem tela, G-8); `recebido_em date not null default hoje (São Paulo)` | a gravação confere: solicitante do mesmo cliente; consultor e coordenador da equipe interna |
| Valores | `moeda not null default 'BRL'`; `mesmo_servico_e_par boolean` (nulo = não respondida); `com_opcoes` ("o cliente vai escolher"), `opcoes_mesmos_arquivos` (padrão sim), `valor_por_arquivo`, `urgente`, `dispensa_minimo` (`boolean not null`); `urgencia_pct numeric(6,2) not null default 0`; `desconto_tipo tipo_valor`, `desconto_pct numeric(6,2)` (0..100), `desconto_valor numeric(14,2)`; `bv_tipo tipo_valor not null default 'pct'`, `bv_valor numeric(14,2)` (nulo = sem B.V.; em % até 100); `total_manual numeric(14,2)` (D4); `valor_minimo numeric(14,2)` (só a N-31 grava) | percentuais 0..999,99; valores `>= 0` |
| Pagamento (D5) | `condicao_pagamento` FK `condicoes_pagamento`, `condicao_dias integer`, `condicao_texto` (só com `outro`), `documento_fiscal not null default 'nf'`, `forma_pagamento` FK `formas_pagamento` | mesmos nomes de `clientes`; modo e "fora o mês" vêm de `condicoes_pagamento` |
| Prazo | `prazo_tipo prazo_tipo`, `prazo date`, `prazo_hora time` (só `fatal`/`data`), `prazo_dias`, `prazo_cliente_dias smallint >= 0`, `prazo_cliente date`, `prazo_manual boolean` | prazo gravado não é recalculado |
| Prévia e texto | `previa boolean`; `obs`, `obs_faturamento` | páginas previstas em tabela própria |
| Marcos (sem grant: só funções) | `documento_final_em`, `valor_revisto_de/para/em` (os três juntos; N-27); `enviado_em` (T-52, N-27); `arquivado_em` + `motivo_arquivamento` (juntos; T-52) | |
| Controle | `criado_por default pessoa_atual_id()`, `criado_em`, `atualizado_em` | |

Orçamento mínimo (contrato da T-52): só `cliente_id` é obrigatório; pode existir **sem opção e sem item**. A leitura trata "sem opção" como uma opção vazia; `salvar_orcamento` cria a opção 1 na primeira gravação.

**`orcamento_opcoes`**: `orcamento_id`, `moeda` (FK composta), `numero smallint >= 1` com `unique (orcamento_id, numero) deferrable initially deferred` (renumerar na gravação), `total_sistema numeric(14,2)` (total da opção gravado para as listas, D3; subtotais por item e destino **não** são gravados), `prazo_dias`, `prazo date`, `prazo_cliente_dias`, `prazo_manual`. Sem "o cliente vai escolher" = 1 opção com todos os itens e prazos da opção nulos; com ele, uma opção por **grupo** de itens ligados (as etapas da versão dupla e o serviço com o seu "+ idioma"; T-196), com `total_sistema` = a soma do grupo e um prazo só; `orcamento_itens.ordem` é a posição no orçamento inteiro, então os itens de uma opção podem não ser seguidos. Formato antigo (antes da T-196): itens ligados em opções diferentes; a leitura marca (`deLinhas`, `opcoesPorServico`), tudo segue por item, e só "Editar orçamento" junta (`juntarOpcoes`, que mantém o id da opção do serviço principal); nenhuma migração converte. `escolhida` fica para a N-31 (D11).

**`orcamento_itens`**: `opcao_id`, `moeda` (FK composta), `ordem smallint >= 0` (posição global no orçamento; sem `unique`), `servico servico not null`, `idioma_origem` FK `idiomas`, `item_origem_de_id` FK `orcamento_itens` ("+ idioma" de origem; nunca ele mesmo), `dupla_grupo uuid` + `dupla_etapa smallint` (1 | 2; os dois juntos), `dupla_direta`, `mesmo_arquivo_anterior` (nunca em juramentada: check, R25), `palavras`, `quantidade_arquivos`, `paginas`, `imagens`, `formatacao_qtd_arquivos` (`integer >= 0`), `unidade unidade not null default 'palavra'`, `quantidade_manual numeric(12,2)`, `preco_sugerido numeric(14,4)`, `minimo_padrao numeric(14,2)` (T-123, T-174: o maior mínimo da tabela padrão entre os destinos marcados em `orcamento_item_destinos.sujeito_ao_minimo`; nulo = sem mínimo; a coluna `minimo_padrao_preco` saiu na T-174), `unidade_video unidade` (`lauda` ou `palavra`), `videos_duracao_seg integer[] not null default '{}'` (D8; nulo no elemento = sem duração), `formatacao formatacao`, `formatacao_preco_unitario numeric(14,4)`, `formatacao_todos_arquivos` (padrão sim), `formatacao_conferida`, `paginas_parciais`, `sem_taxa_arquivo` (a taxa por arquivo é removida **por item**, como no protótipo), `entrega entrega` (só juramentada), `legenda`, `legendagem legendagem` (só com legenda), `legenda_antes`, `minutos_legenda numeric(8,2)`.

**`orcamento_item_destinos`**: `item_id`, `moeda` (FK composta; a do orçamento), `ordem`, `idioma_destino` FK `idiomas` (nulo no serviço sem par), `preco_unitario`, `preco_video`, `preco_legenda_minuto` (`numeric(14,4) >= 0`). Cotação: `fornecedor_id` FK `pessoas` (externo), `fornecedor_valor numeric(14,2)` (na moeda do fornecedor), `fornecedor_moeda moeda`, `fornecedor_prazo_du smallint`, `acrescimo_pct numeric(6,2)` (nulo = padrão da configuração), `valor_cliente_manual numeric(14,2)` (na moeda do orçamento, R23), `estimada boolean`. `sujeito_ao_minimo boolean not null default false` (T-174, migração `20261216104000`: a tabela padrão marcou este destino com mínimo quando o preço foi sugerido; o mínimo do item vale sobre o serviço desses destinos, mesmo que o preço mude depois). **Cotação existe ⇔ `fornecedor_moeda` preenchida** (D6; check: sem moeda, o resto da cotação vazio). Na interpretação, `fornecedor_id` e `fornecedor_valor` ficam vazios e o valor é a soma dos intérpretes (D7). `unique (id, fornecedor_moeda)` (alvo dos intérpretes).

**`orcamento_destino_profissionais`** (intérpretes, R17): `destino_id`, `moeda` (a do fornecedor do destino, FK composta), `ordem`, `pessoa_id` FK `pessoas` (externo; nulo até escolher), `valor numeric(14,2)` (nulo = sem valor).

**`orcamento_item_arquivos`** (R19): `item_id`, `ordem`, `nome` (nulo ou não vazio), `paginas`, `imagens`, `palavras` (digitadas), `palavras_word` (contadas no Word), `duracao_seg` (`integer >= 0`), `digitalizado boolean` (nulo = desconhecido), `selecao_paginas text` ("1-3, 6"). Sem valor, sem moeda. `nome_org` não foi criado (T-60 D6: o nome `ORG_01_job_nome` é calculado; só seria gravado com integração ao SharePoint, §17.3).

**`orcamento_item_extras`** (R22): `item_id`, `moeda` (FK composta), `tipo extra_tipo`, `unique (item_id, tipo)`, `quantidade integer` (só apostilamento avulso), `valor numeric(14,2)` (apostila e reconhecimento: por unidade, nulo = padrão do cartório; CDT, taxa de serviço e envio: total), `acrescimo_pct numeric(6,2)` (nulo = padrão), `dias_uteis smallint` ("+ dias úteis"), `meio_envio meio_envio` (só no envio). Etiqueta = linha sem valor. Apostilamento avulso = linhas `apostila` + `taxa_servico`.

**`orcamento_item_eventos`** (interpretação, R30): `item_id`, `ordem`, `data date`, `inicio time`, `fim time` (vazios aceitos no rascunho).

**`orcamento_item_paginas_previstas`** (prévia, R16): `item_id`, `ordem`, `descricao`, `paginas`, `palavras` (`integer >= 0`).

**Gatilhos**: `tocar_atualizado_em` nas 9; `orcamentos_numero()` (`before insert`, `security definer`): sem `numero` nem `numero_legado`, pega `proximo_numero('orcamento')`; quem não tem perfil de gravação não chega a pegar número (a política recusa). `orcamentos_protege()` (`before update`): `numero`, `numero_legado`, `origem`, `criado_em` e `criado_por` não mudam; `id_legado` só de nulo para preenchido.

**Gravação: `salvar_orcamento(dados jsonb, atualizado_em_esperado timestamptz default null) returns jsonb`** (`security definer`; coordenação e comercial). Grava o orçamento inteiro numa transação e devolve `{ id, numero, atualizado_em }`. Cada lista do envio é o conjunto completo: o que é do orçamento e não veio é **apagado** (exceção da regra 7, §1.10 C, aplicada provisoriamente; a auditoria guarda a linha inteira com o autor). Confere: perfil; trava (`for update` + `atualizado_em_esperado`, erro `PT409` "alterado por outra pessoa"); posse (nenhum id do envio pode ser de outro orçamento), refeita no orçamento novo **depois** de inserir o cabeçalho, para o clique duplo em "Salvar" não criar um segundo orçamento vazio: a segunda gravação espera a primeira no contador e recebe `PT409` "Este orçamento já foi salvo", e o número volta (isso exige que a tela mande os mesmos ids nos dois cliques); cliente, solicitante, consultor, coordenador, fornecedor e intérprete; "+ idioma" apontando para um item principal do mesmo orçamento; versão dupla com as duas etapas. Grava só o que mudou (histórico sem linhas vazias) e nunca os marcos nem o número, mesmo que venham no envio. Não cria cadastros (a tela chama antes as funções da T-52). Depois de existir job (`orcamento_tem_job`), só a coordenação grava, e por aqui nada se remove nem se acrescenta (T-162 B2: arquivo, idioma ou serviço a mais vai por "Mudar o pedido"; tirar, por "Tirar do job"; ambos chamam por dentro `orcamento_gravar`, §6 "Mudança no pedido"). Erros saem em português (`P0001`).

**Funções do orçamento (T-52, N-20; migração `20261206200000_orcamento_funcoes.sql`).** As únicas portas para mudar a situação do orçamento e criar cadastros pendentes; as telas (N-21, N-22, N-24, N-26) só chamam estas funções. Todas: `revoke execute ... from public, anon` e `grant execute ... to authenticated`; conferem o perfil (coordenação e comercial; financeiro, executor, login desativado e sem login recebem `42501`; matriz única em `PERFIS_POR_FUNCAO`, `src/domain/orcamento/transicoes.ts`); erros em português (`P0001`); as que mexem num orçamento travam a linha (`for update`) e aceitam `atualizado_em_esperado` (versão velha = `PT409` "alterado por outra pessoa"); nenhuma apaga. Quem as chama no app: `src/lib/orcamentoFuncoes.ts`.

| Função | Faz |
|---|---|
| `reservar_numero_orcamento(p_dados jsonb) → jsonb` (`invoker`) | `p_dados`: `cliente_id` **ou** `cliente_nome` + `cliente_tipo`; `solicitante_nome` (só empresa), `consultor_id`, `recebido_em` (padrão hoje, São Paulo). Cliente novo chama `criar_cliente_pendente`. Insere o orçamento mínimo (só o cliente; moeda **sempre BRL**, mesmo com cliente antigo em US$: T-139, migração `20261209140000_orcamento_novo_em_real.sql`); o gatilho `orcamentos_numero` dá o número na mesma transação (se algo falha, o número volta). Devolve `{ id, numero, cliente_id, cliente_nome, cliente_criado, solicitante_id, atualizado_em }`. Solicitante: o do cadastro do cliente se já existe, senão o nome digitado em `solicitante_nome` (não cria solicitante em cliente que já existia). Cliente inexistente ou desativado, consultor inexistente, **desativado** ou fora da equipe interna: erro. |
| `criar_cliente_pendente(p_nome, p_tipo default null, p_solicitante default null) → jsonb` (`invoker`) | Acha cliente **ativo** de mesmo nome (chave: espaços juntos e aparados, sem diferença de maiúscula, **acento diferente é outro nome**, como o protótipo); se existe, devolve o dele (`criado: false`). Senão exige o tipo e cria com `pendente = true`, moeda BRL; pessoa física: condição "À vista" (`avista`, 0 dias, antecipado) e sem solicitante; demais tipos: **sem condição de pagamento** (o protótipo gravava "nota, 0 dias", que não existe como condição) e o solicitante informado vira o primeiro. Trava de aviso (`pg_advisory_xact_lock`) pelo nome: dois pedidos simultâneos geram um cliente só. |
| `acrescentar_solicitante(p_cliente_id, p_nome, p_email default null) → uuid` (`invoker`) | Só cliente ativo que não é pessoa física. Nome já ativo (sem diferença de maiúscula): devolve o id; desativado: reativa; senão cria. Quando muda algo, atualiza `clientes.atualizado_em` (a janela do cliente aberta em outra tela recebe `PT409` ao salvar). Trava a linha do cliente. |
| `criar_externo_pendente(p_nome, p_categoria, p_origem default null, p_destino default null) → jsonb` (`definer`: o comercial não grava em `pessoas`) | Acha pessoa **ativa** de mesmo nome; se existe, devolve `{ id, nome, criado: false, tipo, ativo }` (a tela avisa se `tipo` for `INT`, nome de alguém da equipe). Se só existe homônimo **desativado**, recusa ("Já existe um cadastro desativado com este nome..."): não volta como utilizável. Senão cria `pessoas` (EXT, função "Tradutor externo" ou "Intérprete" se `interpretacao`, sem perfil, sem `num`, `pendente = true`), `externos` (a categoria dada; pagamento `dias`, 30), `pessoa_pares` (se par informado e não é intérprete; origem diferente de destino, idiomas existentes) e `regras_cobranca` manual (`unidade = 'manual'`, sem valor, BRL, 180 palavras por lauda; etapa `TRD`, ou nula para intérprete). Trava de aviso pelo nome. A coordenação completa o cadastro depois. |
| `marcar_enviado(p_orcamento_id, p_atualizado_em_esperado default null) → timestamptz` (`definer`) | Grava `enviado_em = now()` e devolve a data. Recusa: com job, arquivado, já enviado, sem consultor, sem nenhum item. "Completo" e "sem fornecedor pendente" **não** são conferidos no banco (regra de status em `src/domain`, D-06/D-19; risco aceito: por chamada direta alguém marcaria como enviado um orçamento incompleto, sem expor dado). |
| `arquivar_orcamento(p_orcamento_id, p_motivo, p_atualizado_em_esperado default null) → timestamptz` (`definer`) | Motivo só `recusado` ou `sem_resposta` (`descartado` só pela função própria). Recusa: com job, já arquivado, não enviado. Grava `arquivado_em` e o motivo juntos. |
| `reabrir_orcamento(p_orcamento_id, p_atualizado_em_esperado default null) → timestamptz` (`definer`) | Recusa se não está arquivado ou tem job. Limpa `arquivado_em` e `motivo_arquivamento` (inclusive o descartado); `enviado_em` continua. Devolve o novo `atualizado_em`. |
| `descartar_orcamento(p_orcamento_id, p_atualizado_em_esperado default null) → timestamptz` (`definer`) | Substitui o "Excluir" do protótipo: arquiva com o motivo `descartado`, só antes de enviar (recusa: com job, arquivado, enviado: "Depois de enviado, use Arquivar"). **Não devolve o número** (§12). |
| `salvar_padrao_cartorio(p_apostila default null, p_reconhecimento_firma default null) → boolean` (`definer`) | Altera só `configuracao_empresa.preco_apostila` e/ou `preco_reconhecimento_firma`: pelo menos um valor, cada um maior que zero e com no máximo 2 casas (nunca arredonda); valor igual ao atual não faz nada (devolve `false`, sem linha de auditoria). Auditoria da tabela sem valores (T-14): quem, quando e qual campo. O comercial não altera a configuração de outro jeito (a política direta é só da coordenação). |
| `chave_de_nome(p_texto) → text` (`immutable`) | A chave de nome acima; o domínio (`chaveDeNome`) e o SQL têm os mesmos casos de teste. |

**Documento final do orçamento prévio (T-59, N-27; migração `20261207130000_orcamento_documento_final.sql`).** `receber_documento_final(p_orcamento_id, p_dados, p_valor_antes, p_valor_novo, p_atualizado_em_esperado default null) → jsonb` (`definer`; coordenação e comercial): grava o orçamento (o mesmo envio de `salvar_orcamento`, chamada por dentro) e os marcos **numa transação só**, e devolve `{ id, numero, atualizado_em, valor_mudou, reenviar }`. Grava `documento_final_em`; se o valor mudou (qualquer diferença de centavo; sem valor anterior não há comparação), grava `valor_revisto_de/para/em` e, se estava enviado, limpa `enviado_em` (volta a "Pronto para envio"). Recusa: envio com prévia ou páginas previstas, valor negativo ou com mais de 2 casas, id divergente, já registrado, com job, arquivado, não prévio e versão velha (`PT409`). Os valores vêm da tela (a conta é de `src/domain`). Auditoria com o contexto "documento final recebido: orçamento N". Não lê nem grava `jobs`: depois de aprovado vale `marcar_documento_final_recebido` (§3.2).

Quem pode (provisório, até a rodada N-03): coordenação e comercial em todas. `enviado_em`, `arquivado_em`, `motivo_arquivamento` e `numero` não têm grant de gravação para ninguém (nem a coordenação): o teste de permissões confere `update` e `insert` direto com `42501` (`colunasProtegidas`, `scripts/rls/casos/tabelas.mjs`). Aprovar e desfazer a aprovação não entram aqui (N-31/N-32) e nunca mexem em `arquivado_em`.

Resposta ao clique duplo em "Salvar" no orçamento novo (§5, T-51): a segunda gravação recebe `PT409` "Este orçamento já foi salvo (clique duplo ou outra aba). Feche e abra de novo."; se a primeira terminou antes da primeira conferência (clique lento ou outra aba), recebe "Dados inválidos (parte de outro orçamento)."; e se a espera passar de 5 s, `55P03` "A numeração está ocupada por outra gravação. Tente de novo." Nas três nada se grava em dobro e o número volta. Salvar orçamento arquivado ou descartado: o `salvar_orcamento` **não recusa** (o protótipo abre e edita o orçamento arquivado, `abre` l. 1651, sem restrição); pergunta aberta para a Fernanda (rodada T-35): editar exige reabrir antes? Enquanto isso a tela da N-22/T-54 pode esconder "Salvar" no arquivado. Valor devolvido pelas funções de situação: a tela usa a data devolvida como próxima versão esperada. A tela da T-54 gera os ids das opções novas uma vez, antes do primeiro envio, e deixa "Salvar" desabilitado enquanto a gravação não volta.

Acesso (D1): as 9 tabelas são lidas por coordenação, comercial e financeiro; executor não lê nada (§3.3). No cabeçalho, coordenação e comercial inserem e alteram **só as colunas editáveis** (grant por coluna; marcos e número sem grant); depois de aprovado, só a coordenação altera. As 8 tabelas filhas só se gravam por `salvar_orcamento`. Ninguém tem `delete`. Chave de serviço: `select`, `insert`, `update` (importação da Fase 7). Auditoria com valores nas 9. Teste de permissões (T-04): casos das 9 tabelas, de `salvar_orcamento` e de `orcamento_tem_job` em `scripts/rls/casos/`. Dados de teste: bloco `orcamentos` (11 casos de borda).

Aprovação (T-63, N-31; funções em §3.2 e §6): `aprovar_orcamento` congela o mínimo do cliente em `orcamentos.valor_minimo` (só se estava nulo e o cliente tem a mesma moeda do orçamento) e sempre muda `orcamentos.atualizado_em` (formulário aberto em outra tela recebe "alterado por outra pessoa"); `desfazer_aprovacao` devolve o valor de antes, guardado na cópia congelada (`valor_minimo_antes`). A opção aprovada fica em `jobs.opcao_id` e na cópia: **`orcamento_opcoes.escolhida` não foi criada** (D7). Depois de aprovado, o comercial grava as observações (`obs`, `obs_faturamento`) só pela janela "Job criado" (`confirmar_job_criado`) enquanto ela está aberta; a coordenação, sempre. A lista de Orçamentos lê o job ativo de cada orçamento (`useJobsDosOrcamentos`, `src/lib/listaOrcamentos.ts`): com job, a linha vai para a aba Aprovados. Dados de teste: `ORCAMENTOS_PARA_APROVAR` (8 casos enviados e sem job; `orc-ap7` em 30/60/90 com parcelas combinadas, T-83 B5-2; `orc-ap8` com a versão dupla numa opção e um serviço na outra, T-196; o bloco não regrava os que já têm job ativo e não os arquiva na limpeza).

Word do orçamento (T-66, D23; migração `20261207120000_modelos_word.sql`): `modelos_documento` nasce com as duas linhas (`padrao`, `coordenacao`) sem arquivo; a coordenação envia e troca o .docx em Configurações (o navegador confere as âncoras do layout antes de enviar, `src/lib/word/conferirModelo.ts`) e o gatilho preenche `enviado_em`/`enviado_por`. `orcamento_documentos` só recebe linha por `registrar_documento_orcamento` (coordenação e comercial); o gatilho `orcamento_documentos_confere` recusa número impresso diferente de `coalesce(numero, numero_legado)` ("O número impresso no documento não é o número do orçamento.") e `orcamento_documentos_imutavel` recusa alterar e apagar. O arquivo gerado não é guardado (`path` nulo; pergunta 8 da T-66). Geração (parte B): o navegador baixa o modelo do consultor (`assinaturas_consultores.modelo_word`) e a imagem da assinatura do bucket, preenche (`src/lib/word/preencherModelo.ts`, conteúdo pronto de `src/domain/orcamento/conteudoWord.ts`), chama `registrar_documento_orcamento` e só então entrega o arquivo. Teste de permissões: casos das duas tabelas, da função e do bucket `modelos` em `scripts/rls/casos/`; comportamento em `scripts/testes-banco/documentos.sql`. Dados de teste: bloco `modelos` (envia os dois .docx de `referencias/modelos-word/` e registra um documento gerado). PDF (T-67): mesmo caminho, sem tabela nem função nova; o navegador lê o cabeçalho do modelo do consultor (`src/lib/pdf/cabecalhoDoModelo.ts`), desenha o PDF (`src/lib/pdf/definicaoDoPdf.ts`, mesmo conteúdo do Word) e chama `registrar_documento_orcamento` com `p_tipo = 'pdf'` antes de entregar.

Fica para outras tarefas (D11): `orcamentos.aguarda_cliente` (#14), visão de lista e Realtime (T-53).

---

## 6. Fase 3: jobs e alocação

Criado na T-60 (N-28), migrações `20261206210000_jobs.sql` (enums, marcas de `tipos_etapa`, 7 tabelas, gatilhos, RLS, grants, auditoria, Realtime) e `20261206210100_jobs_funcoes.sql` (`orcamento_tem_job` redefinida, `eh_consultor_do_job`, `job_travar`). Decisões D1 a D12 e concorrência C1 a C5 na spec `gestao/tarefas/T-60.md`. Conversão das linhas para as regras de fila, andamento e partes: `src/domain/job/leitura.ts` (`jobParaFila`, `etapasParaReplicar`). O job guarda só fatos (D-06): status, ALC, "disponível" e situação financeira são calculados em `src/domain`.

**Escrita (D1).** Ninguém grava direto pelo app: `authenticated` só tem `select`; as mudanças passam pelas funções `security definer` das próximas tarefas (N-31 aprovar, N-38 alocar, N-40 concluir, N-44 correções, N-46 iniciar/pausar), que começam por `job_travar` (C1; ordem orçamento → job → linhas filhas → contador, C2) e conferem a versão **por linha** (`atualizado_em` de cada linha que muda, C3). Chave de serviço: `select`, `insert`, `update` (importação e dados de teste; em `trabalho_eventos` só `select`, `insert`). `delete` para ninguém.

**Aprovação desfeita (decisão do gerente, Registro da T-60).** Nada se apaga: o job recebe `aprovacao_desfeita_em/_por` e `numero` nulo; cada etapa recebe `desfeita_em/_por`, na mesma transação (gatilho adiado: job desfeito com etapa não desfeita é recusado no fim da transação). Daí em diante o orçamento volta a ser editável e deixa de considerar essas etapas: se a pessoa remover do orçamento a opção, o item, o destino ou o arquivo que um job desfeito usava, a ligação do job desfeito vira nula (`on delete set null` só nessas colunas) e a auditoria guarda o valor antigo. Em job ativo essas ligações nunca viram nulas (os gatilhos recusam). A T-63 (N-31) grava as marcas.

**Aprovação (T-63, N-31).** Migrações `20261206230000_jobs_desfeito_sem_numero.sql` e `20261206230100_aprovacao_funcoes.sql`; funções em §3.2; plano e decisões D1 a D11 na spec `gestao/tarefas/T-63.md`.
- **Regra R17** (`jobs_desfeito_sem_numero`): job com a aprovação desfeita nunca tem número (`aprovacao_desfeita_em is null or numero is null`), nem por gravação direta da chave de serviço.
- **O banco confere, não calcula.** Etapas (`gerarEtapas`), executor e prazo da cotação (`preencherPelaCotacao`), prazo do job (`prazoNaAprovacao`/`prazoSoInterpretacao`) e valor aprovado (`valorAprovado`) vêm montados pela tela com `montarAprovacao` (`src/domain/job/aprovacao.ts`). Cada etapa nasce com origem `gerada` e **uma parte** (número 1). O executor da aprovação só pode ser o fornecedor **ativo** da cotação do destino da etapa (o comercial aprova, não aloca); a cotação com fornecedor desativado leva só o prazo. Job só de interpretação: sem etapas obrigatórias, sem prazo obrigatório; com prazo, o tipo é `data`.
- **Cópia congelada** (`jobs.orcamento_aprovado`, versão 1, montada pelo banco por `orcamento_copia` depois de congelar o mínimo): `versao`, `orcamento` (a linha inteira), `cliente` (`id`, `nome`, `tipo`, `moeda`, `valor_minimo`; sem documento fiscal), `opcoes[]` com `itens[]` e, em cada item, `destinos[]` (com `profissionais[]`), `arquivos[]`, `extras[]`, `eventos[]`, `paginas_previstas[]`, todos com os ids; `parcelas[]` (T-83 B5-2: `{numero, valor}` das parcelas combinadas, valor nulo na última; `[]` sem combinar; jobs aprovados antes não têm a chave); e mais `opcao_id`, `opcao_numero`, `itens_aprovados` (ids, na ordem), `valor` (texto decimal, 2 casas), `moeda`, `aprovado_em` e `valor_minimo_antes` (o mínimo do orçamento antes de congelar; o desfazer o devolve).
- **Opção inteira** (T-196, migração `20261230150000_aprovar_opcao_inteira.sql`): `itens_aprovados` são **todos** os itens da opção, e só eles; o banco recusa a opção que tenha serviço ligado gravado em outra opção (orçamento no formato antigo), antes de gastar número. Jobs já aprovados não mudam. Testes: `scripts/testes-banco/aprovacao.sql`.
- **Desfazer**: na mesma transação, o job recebe `aprovacao_desfeita_em/_por` e `numero` nulo, todas as etapas recebem `desfeita_em/_por`, o mínimo volta ao de antes e, por último, o número entra em `numeros_livres` (§12). A aprovação seguinte do mesmo orçamento cria outro job, que reaproveita o menor número livre; o desfeito continua guardado.
- **Aviso ao financeiro na aprovação** (`aprovar_orcamento`; T-194, migração `20261230120000_aviso_ao_financeiro_na_aprovacao.sql`): um aviso `aprovado` por pessoa do financeiro, com `valor` e `moeda` da cópia (zero e US$ incluídos), **uma vez por job**. O "Fechar" da janela "Job criado" (`confirmar_job_criado`) não repete (o banco confere se já existe aviso `aprovado` do job dentro da trava do job). Aprovação desfeita depois não apaga o aviso. Jobs aprovados antes e sem resposta na janela ficaram sem aviso (pergunta aberta na T-194).
- **Documento final** (`marcar_documento_final_recebido`): grava `jobs.documento_final_recebido_em` em job de orçamento prévio; não muda `orcamentos.previa` ("aguardando documento final" = prévia e data nula, D6).
- Testes: comportamento em `scripts/testes-banco/aprovacao.sql` (`npm run teste:banco`); concorrência com duas sessões em `scripts/testes-banco/concorrencia-aprovacao.mjs` (`npm run teste:concorrencia-aprovacao`, grava no banco descartável do CI e desfaz no fim); permissões das 4 funções em `scripts/rls/casos/funcoes.mjs`.

**`jobs`** (D21)

| Grupo | Colunas | Regra |
|---|---|---|
| Identificação | `id`; `orcamento_id not null` FK `orcamentos`; `opcao_id` (FK composta `(opcao_id, orcamento_id)` → `orcamento_opcoes(id, orcamento_id)`, `on delete set null (opcao_id)`); `numero integer` (nulo depois de desfeita; **único só entre os jobs que não são trabalho sem cobrança**: índice `jobs_numero_unico (numero) where job_original_id is null`); `id_legado text unique`; `origem` | índice único parcial `(orcamento_id) where aprovacao_desfeita_em is null` (um job ativo por orçamento; o cancelado conta); `numero > 0`; `numero` e `opcao_id` só nulos com a aprovação desfeita; com a aprovação desfeita, `numero` sempre nulo (`jobs_desfeito_sem_numero`, T-63) |
| Trabalho sem cobrança (T-120 B) | `job_original_id uuid` FK `jobs(id)` (índice `jobs_job_original`): nulo no job comum; preenchido no trabalho sem cobrança, ligado ao job original (**sempre a raiz**, nunca uma cadeia). Sem grant de escrita: só `aprovar_orcamento` grava | `check (job_original_id <> id)`; gatilho `jobs_sem_cobranca_valida`: o `numero` é o do job original (repete, não gasta número), o original é job comum e ativo, o orçamento do job é o interno ligado ao mesmo original (e job comum só de orçamento comum), e a ligação não muda. O trabalho sem cobrança tem valor R$ 0,00 na cópia congelada, em reais; nunca tem nota, pendência de faturamento nem recebimento (gatilhos `recebimentos_sem_valor`, `pendencias_faturamento_sem_valor`, `documento_fiscal_jobs_sem_valor`); o custo de fornecedor existe como em qualquer job |
| Aprovação | `aprovado_em not null default now()`, `aprovado_por`, `orcamento_aprovado jsonb` (cópia congelada, ex-`orcSnap`; objeto; formato versão 1 acima, T-63) | não mudam; `id_legado` só de nulo para preenchido; a cópia, de nulo para preenchida e, depois, **só pelo "Cliente aprovou"** de uma mudança no pedido (T-162 M15, "Mudança no pedido" abaixo) |
| Prazo atual | `prazo_tipo`, `prazo date`, `prazo_hora time` (só `fatal`/`data`), `prazo_cliente date` | o orçamento guarda o prometido |
| Produção | `arquivos_renomeados`, `pasta_transferida` (`boolean not null default false`), `documento_final_recebido_em`, `valor_revisto_em` | |
| Marcos | `pronto_em/_por`, `liberado_em/_por`, `cancelado_em` + `motivo_cancelamento` (opcional; só com `cancelado_em`, não vazio), `aprovacao_desfeita_em/_por` | quem só com quando; a aprovação desfeita não volta e o número só vira nulo junto com ela |
| Financeiro | `imposto_pct numeric(6,2)` (sem uso desde a T-168: nada lê nem grava; sai na Fase 7), `previsao_recebimento date` (só a manual, T-49), `pedido_compra text` (não vazio) | |
| Controle | `criado_por default pessoa_atual_id()`, `criado_em`, `atualizado_em` | |

Sem coluna de dinheiro: o valor fica no orçamento (e na cópia congelada). Identificação `job_orçamento` e status (`docs/05`) calculados.

**`job_etapas`** (D24): `job_id`; `item_id` FK `orcamento_itens` (`on delete set null`, nulo só em etapa desfeita ou removida, e só depois de a linha do pedido sair; check `job_etapas_item_ou_desfeita`, T-162 B1); `destino_id` (FK composta `(destino_id, item_id)` → `orcamento_item_destinos(id, item_id)`, `on delete set null (destino_id)`; nulo nas de preparação); `cadeia smallint >= 1`; `ordem smallint >= 1` com `unique (job_id, ordem) deferrable initially deferred` (D8: mover e encaixar a correção renumeram numa transação; inclui as removidas); `etapa_cod` FK `tipos_etapa`; `revisao_paralela`, `revisor_finaliza`, `com_erros` (REV/CONF EDT concluída com erros); `rodada smallint >= 1 default 1`; `origem origem_etapa` (`gerada`, `manual`, `correcao`, `rodada`, D4) com `correcao_de_id` (FK `job_etapas`, mesmo job, nunca ela mesma) preenchido **só** em `correcao`/`rodada`; `removida_em`; `desfeita_em/_por`. Gatilhos: job, origem, correção e criação não mudam; não se insere etapa em job desfeito; o item é do orçamento do job (pode ser de outra opção do mesmo orçamento, D7); toda etapa tem ao menos uma parte no fim da transação (D9, gatilho adiado). Geradas **uma vez** na aprovação; nunca regeneradas por cima (bug 7).

**`job_parciais`**: `job_id`; `item_id` (`on delete set null`, nulo só em job desfeito ou, em job ativo, quando a linha do pedido saiu e nenhuma parte de etapa viva usa a parcial, T-162 B1); `arquivo_id` (FK composta `(arquivo_id, item_id)` → `orcamento_item_arquivos(id, item_id)`, `on delete set null (arquivo_id)`; pedido da T-46); `numero smallint >= 1` (PC1…, sem `unique`); `pagina_de >= 1`, `pagina_ate >= pagina_de` (um intervalo contínuo por parcial).

**`job_etapa_partes`**: **toda etapa tem ≥ 1 parte** (sem divisão = 1 parte). `etapa_id`; `numero smallint >= 1` com `unique (etapa_id, numero) deferrable initially deferred`; `parcial_id` (do mesmo job e item da etapa); `executor_id` (interno ou externo; capacidade conferida pela função da N-38, D12); `prazo date`, `prazo_hora time` (só com prazo); `palavras integer` (previstas, `pal`); `palavras_contadas integer` (total informado ao concluir, `palContadas`; 0 continua 0; substitui `palavras_informadas`); `documentos integer` (regra por documento); `priorizada_em timestamptz` (a mais recente passa na frente, R8; substitui `prioridade boolean`); `iniciada_em`; `pausada boolean` (só em parte iniciada e não concluída); `concluida_em`, `concluida_por` (só com `concluida_em`). Índice parcial por executor nas partes não concluídas (fila).

**`parte_arquivos`**: `id`, `parte_id`, `arquivo_id` (`on delete set null`, nulo só em etapa desfeita ou quando o arquivo saiu do pedido, T-162 B1; numa etapa viva, a parte dividida por arquivo nunca fica sem nenhum arquivo do pedido), `unique (parte_id, arquivo_id)`; o arquivo é do item da etapa. Vazio = etapa sem divisão.

**`parte_arquivo_palavras`** (D3): `id`, `parte_id`, `arquivo_id` (idem), `palavras integer not null >= 0`, `unique (parte_id, arquivo_id)`. Palavras informadas por arquivo ao concluir (`palArqs`), separadas de `parte_arquivos` porque a etapa sem divisão (sem `parte_arquivos`) também informa por arquivo.

**`trabalho_eventos`** (D27, D5): `parte_id`, `tipo evento_trabalho` (`iniciar`, `pausar`, `retomar`, `concluir`, `reabrir`), `em timestamptz not null default now()` (a importação grava o instante do protótipo; conclusão só com data entra ao meio-dia de São Paulo), `por default pessoa_atual_id()` (nulo em script), `criado_em`. Só inserção: gatilho recusa `update`, `delete` e `truncate`; fora da auditoria (§14).

**Acesso (D2).** Leitura de `jobs`, `job_etapas`, `job_parciais`: coordenação, comercial e financeiro (financeiro provisório, T-20 #10). `job_etapa_partes`: os três, e o executor só as suas (`executor_id = pessoa_atual_id()`). `parte_arquivos` e `parte_arquivo_palavras`: os três, e o executor só as das suas partes (`eh_executor_da_parte`). `trabalho_eventos`: coordenação e o executor, só os das suas partes. O executor **não** lê `jobs`, `job_etapas` nem `job_parciais` (nada de valores); o resto do job vem de `minhas_tarefas()` (N-46). Realtime: `jobs`, `job_etapas`, `job_etapa_partes` na publicação `supabase_realtime` (a RLS filtra o que cada um recebe). Auditoria com valores nas 6 tabelas (menos `trabalho_eventos`). Teste de permissões: casos das 7 tabelas e de `eh_executor_da_parte`/`eh_consultor_do_job` em `scripts/rls/casos/`; comportamento em `scripts/testes-banco/jobs.sql` (`npm run teste:banco`). Dados de teste: bloco `jobs` (10 casos, sobre `ORCAMENTOS_DE_JOBS`; grava por SQL numa transação pela CLI, porque a etapa precisa de parte no fim da transação).

**Escrita do trabalho (T-78, N-46; `20261207100000_trabalho_executor.sql`, `20261207100100_minhas_tarefas.sql` e `20261207110000_trabalho_divisao_completa.sql`).** Nenhuma tabela nova: `job_etapa_partes` (início, pausa, prioridade, conclusão, palavras), `parte_arquivo_palavras` e `trabalho_eventos` mudam só pelas seis funções de §3.2; a leitura do executor é `minhas_tarefas`/`meu_historico` (§3.3). Regras espelhadas em `src/domain/trabalho.ts` (`acoesDaParte`, `conferirPalavrasDaConclusao`, `proximasDepoisDeConcluir`, `divisaoParaIniciar`, `arquivosParaContar`) e `src/domain/job/minhasTarefas.ts`. Comportamento em `scripts/testes-banco/trabalho.sql` (`npm run teste:banco`); concorrência com sessões reais em `npm run teste:concorrencia-trabalho` (docs/13 §3).

**Conclusões pela coordenação (T-72, N-40; `20261207180000_conclusoes_pela_coordenacao.sql`).** Nenhuma tabela nova: desmarcar, corrigir palavras e o salvamento em lote passam por `reabrir_parte` e `salvar_conclusoes` (§3.2); regras de tela em `src/domain/job/conclusao.ts`. Comportamento em `scripts/testes-banco/conclusoes.sql` (`npm run teste:banco`).

**Correções (T-76, N-44; `20261208150000_correcoes.sql`).** Nenhuma tabela, coluna, política ou grant de tabela novos: a rodada usa `job_etapas.origem` (`correcao`, `rodada`), `rodada`, `correcao_de_id`, `com_erros` e `removida_em`, só pelas funções de §3.2; nada é apagado. Contrato para a T-85: etapa `correcao` ou `rodada` nasce com custo 0. Regras espelhadas em `src/domain/job/correcao.ts` (`planoDaRodada`, `planoDeDesfazer`). Comportamento em `scripts/testes-banco/correcoes.sql` (`npm run teste:banco`).

**Divisão pela coordenação (T-71, N-39; `20261207190000_salvar_alocacao_partes.sql`).** Nenhuma tabela, coluna, política ou grant de tabela novos: dividir, desfazer, mover, remover parte, trocar arquivos e criar parciais vão ao banco no mesmo "Salvar" da alocação, por `salvar_alocacao` com `p_divisoes` (§3.2), tudo ou nada. Parte nunca trabalhada que sai é apagada (§1.10 F); `job_parciais` só cresce. O intervalo de páginas acompanha a parte pela `parcial_id` (D6, `src/domain/partes.ts`), então duas parciais "PC1" do mesmo arquivo em etapas diferentes não se confundem. Comportamento em `scripts/testes-banco/alocacao.sql` (`npm run teste:banco`); duas sessões (executor inicia × coordenação divide; duas abas dividem a mesma etapa) nos casos A5 e A6 de `npm run teste:concorrencia-alocacao`.

**Stand by (T-73, N-41; `20261207160000_standby.sql`; D25).** Gravação só pelas três funções de §3.2; regras de cálculo em `src/domain/job/standby.ts` (o banco confere, não conta dias úteis).

**`standby_periodos`**: `id`; `job_id not null` FK `jobs`; `inicio date not null` (hoje em São Paulo); `fim date` (nulo = em stand by; índice único parcial: um aberto por job); `motivo text not null` (não vazio); `dias_uteis_parados smallint`; `dias_uteis_prorrogados smallint not null default 0` (já adiados no prazo de entrega pelo botão Prorrogar; a saída anda só o que faltar, bug 8); `prorrogacao_aplicada_em timestamptz` (gravada na saída); `iniciado_por`, `encerrado_por`; `criado_em`, `atualizado_em`. Checks: `fim >= inicio`; `dias_uteis_parados` preenchido se e só se `fim` preenchido; dias `>= 0`; `prorrogacao_aplicada_em` e `encerrado_por` só com `fim`. Auditada.

**`prazo_historico`** (T-73; T-74 B, `20261210150000_prazos.sql`): `id`; `job_id not null`; `campo prazo_campo` (`entrega` ou `cliente`; default `entrega`, as linhas da T-73); `parte_id` FK `job_etapa_partes` (nulo = prazo do job; sempre nulo no campo `cliente`); `de_data`, `de_hora`, `para_data not null`, `para_hora` (nulas no campo `cliente`); `motivo text not null`; `origem prazo_origem` (`manual`, `standby`, `pedido`); `situacao prazo_situacao` (`pendente`, `autorizado`, `recusado`, `aplicado`); `standby_id` FK (preenchido se e só se `origem = 'standby'`); `solicitado_por`, `solicitado_em`, `respondido_por`, `respondido_em`; `motivo_resposta text` (nulo ou não vazio: o motivo de quem recusou, ou "Pedido cancelado por quem pediu."); `criado_em`, `atualizado_em`. Recebe: o stand by (`standby`/`aplicado`, motivo "stand by de N dias úteis", só prazo de entrega, com a hora do job); a prorrogação (`manual`/`aplicado`, duas linhas, entrega e cliente, motivo "prorrogado em N dias úteis", sem hora); a mudança direta do comercial no prazo ao cliente (`manual`/`aplicado`, `cliente`); e o **pedido** da coordenação (`origem = 'pedido'`, `campo = 'entrega'` ou `'cliente'` desde a T-161, sem hora e sem parte: `pendente` até o comercial responder, depois `autorizado` ou `recusado`; cancelado = `recusado`). Restrições: o pedido nunca é de uma parte nem leva hora (`prazo_historico_pedido_do_job`, `prazo_historico_pedido_sem_hora`; a restrição antiga `prazo_historico_pedido_cliente`, só do prazo ao cliente, saiu na T-161, migração `20261211190000_pedido_prazo_entrega.sql`); só o pedido tem situação diferente de `aplicado`; `pendente` sem `respondido_*`; `autorizado` e `recusado` com os dois preenchidos; índice único parcial `(job_id) where situacao = 'pendente'` (um pedido por job, de qualquer prazo). **Auditada** desde a T-74 (§14; a resposta altera a linha); a prorrogação e a mudança direta também aparecem na auditoria de `jobs`, com o contexto da operação.

**Acesso das duas**: leitura de coordenação, comercial e financeiro (provisório, T-20 #10); o executor não lê (recebe o stand by e o motivo por `minhas_tarefas`). `authenticated` só `select`; nada para `anon`; chave de serviço `select`, `insert`, `update`; `delete` para ninguém. Testes: `scripts/testes-banco/standby.sql`; concorrência com sessões reais no caso K5 de `npm run teste:concorrencia-trabalho`; dados de teste no `job-12` do bloco `jobs`.

**Mudança no pedido depois de aprovado (T-162; estrutura na parte B1, `20261214110000_mudanca_do_job_estrutura.sql`).** Arquivo, idioma ou serviço a mais fica guardado à parte até o "Cliente aprovou" (M7): o pedido (`orcamento_*`) continua sendo o que está em produção. Tirar do job é imediato na produção e o valor só muda no "Cliente aprovou" (M8). Guardar e descartar a mudança vêm na parte B3, tirar do job na parte B4 e o "Cliente aprovou" na parte B5 (abaixo).

**Gravação interna do pedido (T-162 B2, `20261214120000_orcamento_gravar.sql`).** `orcamento_gravar(dados jsonb, atualizado_em_esperado timestamptz, p_modo text) returns jsonb` (`security definer`; **interna**: sem `execute` para ninguém, nem `authenticated` nem chave de serviço) é o corpo de `salvar_orcamento` sem a conferência de perfil (quem chama confere). O modo só vale quando o orçamento tem job: `normal` recusa linha nova e remoção; `mudanca` (o "Cliente aprovou", B5) aceita linha nova e recusa remoção; `retirada` ("Tirar do job", B4) aceita remoção e recusa linha nova. Sem job, os três gravam, acrescentam e apagam como sempre. Linha nova: opção, item, destino, intérprete, arquivo, evento ou página prevista com id que ainda não existe, ou extra (item, tipo) que ainda não existe. Frases: "Arquivo, idioma ou serviço a mais depois de aprovado aguarda o cliente: use 'Mudar o pedido'." e "Para tirar um arquivo depois de aprovado, use 'Tirar do job' na janela do job." Com job, nos três modos, linha que já existe não muda de lugar (item para outra opção; idioma, arquivo, evento ou página prevista para outro item; intérprete para outro idioma), com a frase da linha nova. No modo `retirada` com job, tirando o que saiu, o pedido fica igual ao gravado: compara o retrato do pedido antes e depois (`orcamento_retrato(uuid)`, interna, sem `execute` para ninguém) nas linhas que ficaram; só podem mudar a numeração e a ordem, o total calculado da opção e, no serviço que perdeu arquivo, palavras, quantidade de arquivos e duração dos vídeos; senão, "A retirada só tira: preço, idioma ou outro dado do pedido não muda junto." `salvar_orcamento` virou casca: perfil → `orcamento_gravar(…, 'normal')`, que confere, com o id já convertido e a linha travada, versão (`PT409`) e, com job, só a coordenação (migração `20261214130000_orcamento_gravar_conferencias.sql`, revisão B2: na casca, o id em outra grafia do mesmo uuid pulava a conferência). Alternativa recusada: marcar a chamada interna com `set_config('app....')` (a permissão dependeria de uma variável de sessão).

**Guardar e descartar a mudança; estrutura do job (T-162 B3, `20261214140000_mudanca_do_job_guardar.sql`).** Nenhuma tabela, coluna, política ou grant de tabela novos. As três funções são `security definer`, com `search_path` fixo, `execute` só para `authenticated` e quem pode vindo de `PERFIS_DA_MUDANCA` (`src/domain/job/mudanca.ts`: coordenação e comercial); financeiro, executor e login desativado recebem `42501` ("Só a coordenação e o comercial mudam o pedido do job.") antes de qualquer leitura. As que gravam travam na ordem orçamento → job (`job_travar`) → mudança aguardando, com `lock_timeout = '5s'` (o job é travado antes de gravar `job_mudancas`: guardar e liberar não correm juntos).
- `estrutura_do_job_para_mudanca(p_job_id uuid) returns jsonb` (`stable`): os fatos do trabalho para classificar o que sai (M12), só verdadeiro/falso, **sem nomes de executor e sem valores** (o comercial não lê as etapas). `{maior_cadeia, nota_em_vigor, recebido_em_vigor, itens: [{id, tem_etapa_viva, cadeia, dividido_por_arquivo, comecado, concluido, tem_custo_pago, tem_custo_registrado, tem_tj_ativo, destinos: [{id, tem_etapa_viva, comecado, concluido, tem_custo_pago, tem_custo_registrado, tem_tj_ativo}], arquivos: [{id, comecado, concluido, tem_custo_pago, tem_custo_registrado, tem_tj_ativo, unico_da_parte, tem_parcial_viva}]}]}`. Só os serviços do job (`itens_aprovados` da cópia) que ainda estão no pedido, na ordem do pedido. Etapa viva = nem removida nem desfeita; "trabalho" = fora de correção e de rodada seguinte; parte começada = iniciada, concluída, com palavras contadas, palavras por arquivo, evento de trabalho ou parcial; custo pago = pagamento não estornado; custo registrado = qualquer custo do destino ou de um intérprete dele; TJ ativo = não removido. O arquivo olha as partes do bloco que o cobrem (ele, a outra etapa da versão dupla, os "+ idioma" e os seguintes "mesmo arquivo", em corrente; interna `mudanca_bloco_do_item`, sem `execute` para ninguém; o "+ idioma" desde a T-196); `tem_parcial_viva` = alguma parte de etapa viva usa uma parcial dele (revisão B1, item 1: o domínio bloqueia com a mesma frase do gatilho). A tela lê com `estruturaDoBanco` (formato diferente é erro, nunca "falso").
- `guardar_mudanca_do_job(p_job_id uuid, p_proposta jsonb, p_valor_para numeric, p_orcamento_versao timestamptz, p_mudanca_versao timestamptz = null) returns jsonb` (`{mudanca_id, atualizado_em}`): cria a mudança aguardando (`valor_de` = valor da cópia) ou troca a proposta e o valor da que existe (mesmo id; vale também por cima da mudança só de retirada). **Não toca o pedido nem o job** (M7): a proposta é conferida num ensaio, gravando-a com `orcamento_gravar(…, 'mudanca')` (o mesmo caminho do "Cliente aprovou") e desfazendo na hora; o ensaio recusa remoção, linha que muda de lugar e dado inválido, e mostra se algo mudou e se falta cotação. Recusas, nesta ordem: job inexistente; desfeito, cancelado ou liberado (frases de `cancelar_job`; stand by não impede); versão da mudança (`PT409`: sem `p_mudanca_versao` e já há mudança aguardando, "Há outra mudança guardada para este job. Feche e abra de novo."; com ela e nenhuma aguardando, "A mudança guardada já foi aprovada ou descartada."); versão do pedido (`PT409` "O pedido mudou depois que você abriu: feche e abra de novo."); só reais; valor `>= 0` com até 2 casas ("Dados inválidos (valor novo)."), trabalho sem cobrança só 0 (M17); proposta de outro orçamento; serviço, idioma ou arquivo que existe e não veio ("Para tirar um arquivo, use 'Tirar do job'."); pedido com opções e serviço ou opção a mais ("Pedido aprovado com opções: por enquanto, serviço a mais não entra pelo sistema.", provisório da pergunta 7; opção nova também, porque o pedido com opções e um serviço passaria a ter duas); "Nada mudou no pedido." (retrato igual, `orcamento_retrato`); cotação sem valor no que entra a mais ("Informe a cotação do fornecedor para o que entra a mais no pedido."; interna `mudanca_falta_cotacao`, a mesma regra de `faltaCotacaoNaMudanca`: alvo que vai para cotação sem o valor do fornecedor nem o valor final da equipe, T-167, e juramentada nova que precisa de envio sem o valor do envio). O valor novo é o que a tela calculou (`valorNovoDoJob`; o valor fechado digitado pela equipe vale). Sem aviso. `app.contexto` "mudança no pedido guardada: job N". Desde a B4 (revisão B3, itens 1 e 2), mais duas recusas: valor diferente do job com nota ou recebimento em vigor (frase da M13, logo depois das do valor); e, conferido no retrato do ensaio, "Na mudança do pedido só entram arquivo, idioma, serviço e preço." quando a proposta troca `cliente_id`, `consultor_id`, `coordenador_id`, `moeda`, `com_opcoes`, `opcoes_mesmos_arquivos` ou `mesmo_servico_e_par`, ou muda, acrescenta ou tira qualquer linha fora dos serviços do job (outras opções e os serviços delas).
- `descartar_mudanca_do_job(p_mudanca_id uuid, p_atualizado_em timestamptz, p_valor_para numeric = null) returns jsonb` (`{mudanca_id, situacao, valor_para, atualizado_em}`): sem retirada, a mudança fica `descartada` (por, em; sem motivo; a proposta fica no histórico); com retirada (`job_retiradas` da mudança), o valor ainda espera o cliente (M8): continua `aguardando`, sem proposta, com `valor_para` = `p_valor_para`, o valor do job pelo pedido atual calculado pela tela (`situacaoDepoisDeDescartar`; obrigatório, `>= 0`, 2 casas). Com retirada e esse valor igual ao do job, não há o que o cliente aprovar: a mudança fica `aprovada` sem etapas novas e a cópia do job é trocada (`job_aplicar_mudanca`, desde a B4; M8). Recusas: "Mudança não encontrada."; repetir ou mudança só de retirada, "Esta mudança já foi descartada." (sem gravar); aprovada, "Esta mudança já foi aprovada."; versão velha `PT409` (conferida depois da situação). Não toca o pedido.

**Tirar do job (T-162 B4, `20261214210000_retirar_do_job.sql`).** Nenhuma tabela, coluna, política ou grant de tabela novos.
- `retirar_do_job(p_job_id uuid, p_alvos jsonb, p_pedido jsonb, p_valor_para numeric, p_motivo text, p_orcamento_versao timestamptz, p_job_versao timestamptz = null) returns jsonb` (`{mudanca_id, situacao, valor_para, etapas_removidas, avisos_criados, orcamento_atualizado_em, job_atualizado_em}`). `p_alvos` = `[{alvo: 'arquivo' | 'destino' | 'item', id}]`, ao menos um; `p_pedido` = o envio inteiro do pedido sem as linhas que saem, com os totais recalculados (`retiradaDoPedido` + `paraEnvio`); `p_valor_para` = o valor do job depois que o cliente aprovar (`retiradaDoPedido.valorPara`). Ordem: perfil (`42501`); formato dos alvos ("Escolha o que tirar do job.", "Dados inválidos (o que sai)."); trava orçamento → job (`job_travar`, sem conferir a versão ainda) → mudança aguardando → partes das etapas do job (`lock_timeout = '5s'`); só job ativo (frases de `cancelar_job`; stand by não impede); cada alvo ainda no pedido e do job ("Este arquivo já saiu do pedido.", "Este idioma já saiu do pedido.", "Este serviço já saiu do pedido.": o clique repetido recebe a frase, não o aviso de versão; "Este serviço não faz parte do job."); versões (`PT409`); mudança aguardando **com proposta** recusa ("Há arquivos a mais aguardando o cliente: marque 'Cliente aprovou' ou descarte a mudança antes de tirar.", provisório); valor (só reais, `>= 0`, 2 casas; sem cobrança só 0).
- **O que sai é calculado pelo banco** a partir do pedido atual (a mesma conta de `oQueSai`/`juntarOQueSai`): o serviço leva a outra etapa da versão dupla, os "+ idioma" de origem e os seguintes "mesmo arquivo" (interna `retirada_itens_junto`, só serviços do job); arquivo único ou idioma único levam o serviço; o idioma sai também, com o mesmo idioma, dos "+ idioma" de origem (o que só tinha esse idioma sai inteiro); o serviço que ficaria sem arquivo ou sem idioma sai inteiro, até não sobrar nenhum; tem de sobrar algum serviço do job no pedido ("Para tirar tudo, cancele o job."). Classificação com os fatos de `estrutura_do_job_para_mudanca` (a mesma ordem de `classificarRetirada`): concluído, custo pago, custo registrado, TJ, único da parte e parcial em uso recusam com as frases de `MSG_RETIRADA`; começado só a coordenação ("Este trabalho já foi começado: peça à coordenação.") e com motivo ("Informe o motivo: este trabalho já foi começado."). Valor diferente com nota ou recebimento em vigor recusa (M13) antes de tirar.
- Grava: as etapas vivas do serviço ou do idioma que sai recebem `removida_em` (arquivo: nenhuma); `app.contexto` "retirada: job N"; `orcamento_gravar(p_pedido, p_orcamento_versao, 'retirada')` (as ligações das etapas removidas, parciais e `parte_arquivos` viram nulas pelo `on delete set null`). Depois confere no retrato do pedido que saiu **exatamente** o que sai (nem linha a mais, nem a menos; opção nunca: "O pedido enviado não confere com o que sai do job: feche e abra de novo.") e que, no serviço que perdeu arquivo, as palavras ficaram iguais ou viraram a soma das dos arquivos que ficaram, a quantidade de arquivos não mudou e a duração dos vídeos perdeu só a dos arquivos que saíram (vídeo) ou não mudou ("A retirada só tira: as palavras, a quantidade de arquivos e a duração dos vídeos do serviço seguem a conta do sistema."). A mudança aguardando (sem proposta) recebe o `valor_para`, ou nasce com `valor_de` = valor da cópia; uma linha em `job_retiradas` por alvo pedido (descrição montada antes de apagar pela interna `retirada_descricao`, classe, motivo, etapas daquele alvo). Valor igual ao do job: a mudança fica `aprovada` na hora (M8), sem etapas novas. Aviso `servico_retirado` ("Serviço retirado do job.", sem valor) aos executores com parte aberta nas etapas removidas, à coordenação e ao comercial, menos quem tirou. Nada financeiro muda.
- `job_aplicar_mudanca(p_mudanca_id, p_itens_novos = '{}', p_etapas_criadas = 0)` (interna): marca a mudança `aprovada` (por, em, `copia_anterior` = cópia atual, `etapas_criadas`) e troca a cópia do job por `orcamento_copia` do pedido atual, com `valor` = `valor_para`, `itens_aprovados` = os serviços do job que ficaram (mais os novos), `mudanca_id`, `mudanca_em` e, copiadas da cópia velha, `opcao_id`, `opcao_numero`, `moeda`, `aprovado_em` e `valor_minimo_antes`. Desde a `20261215030000` (T-162 C1, revisão B5 (2), item 1), do cabeçalho do pedido só entram os campos de preço (`CAMPOS_DE_PRECO_DO_PEDIDO`); a condição de pagamento, o documento fiscal e o resto do cabeçalho, o `cliente` e as `parcelas` ficam os da cópia anterior (o que a coordenação gravou no pedido aprovado, ou o cadastro do cliente mudado, não passa para a cobrança do job por uma mudança). Desde a `20261215040000` (revisão C1, item 1), `mesmo_servico_e_par` também vem do pedido (o "Não" do serviço a mais). Usada pela retirada, pelo descarte com o valor igual e pelo "Cliente aprovou" (B5).
- **Correções da revisão B4 (`20261214250000_retirar_do_job_correcoes.sql`, recria `estrutura_do_job_para_mudanca` e `retirar_do_job` com a mesma assinatura).** (1) No serviço que perdeu arquivo vale a mesma conta do formulário (`semArquivos` no domínio): quantidade de arquivos = os que ficaram (é ela que cobra taxa por arquivo, apostila, reconhecimento de firma, cobrança por documento e os TJs esperados); vídeo: a duração de cada um que ficou e as palavras = a estimativa da duração que fica (160 por minuto, `palavrasEstimadas`; sem duração, vazio); os demais: palavras de antes ou a soma das palavras por arquivo; minutos a legendar (Simples) acompanham a duração dos arquivos de áudio e vídeo quando eram os dela ("A retirada só tira: os minutos a legendar seguem a duração dos arquivos que ficam."); páginas da formatação podem baixar, nunca subir ("A retirada só tira: as páginas da formatação não aumentam."; o domínio as baixa quando eram as consideradas dos arquivos). As páginas e os minutos vão para `orcamento_gravar` com os valores de antes e são gravados depois de conferidos. Assim o valor novo deixa de cobrar o que saiu e, se ele mudar, vai para o "Cliente aprovou". (2) Job marcado "Realizado" (`pronto_em`) ou serviço com evento já acontecido (data até hoje em São Paulo): o serviço, os idiomas e os arquivos contam como **concluídos** em `estrutura_do_job_para_mudanca` (e em `estruturaDoJob`), então interpretação e apostilamento, que não têm etapa e cuja conta a pagar nasce do "Realizado", não saem pelo sistema (frase de concluído). (3) Também recebem o aviso `servico_retirado` os executores com parte aberta numa etapa viva do bloco que cobria o arquivo que saiu (sem divisão por arquivo, ou com ele na divisão), mesmo sem etapa removida. Com vários alvos de uma vez, todas as linhas de `job_retiradas` levam a mesma classe e o mesmo motivo, os do conjunto (se algum foi começado, todos ficam "começado"). Testes: seção 11 de `mudanca-do-job.sql`.
- `jobs_protege` passa a exigir também que a cópia nova tenha o valor que a mudança aprovou, na mesma moeda, e zero no trabalho sem cobrança ("A cópia nova do job precisa ter o valor aprovado pelo cliente, na mesma moeda."; revisão B1, detalhe 2).
- Testes: seção 10 de `scripts/testes-banco/mudanca-do-job.sql` (perfis; livre e começado; concluído; custo pago e o estornado; custo registrado do idioma; TJ e o removido; correção que não conta; único da parte; parcial; versão dupla; "+ idioma"; último serviço; nota e recebimento; sem cobrança; stand by; liberado e cancelado; proposta pendente; descarte que aprova; palavras e vídeos; as recusas novas de guardar; ligações nulas, fila e custo do executor depois de tirar).

**"Cliente aprovou" (T-162 B5, `20261215010000_aprovar_mudanca_do_job.sql`).** Nenhuma tabela, coluna, política ou grant de tabela novos; o tipo de aviso `job_valor_mudou` já existia (B1).
- `aprovar_mudanca_do_job(p_mudanca_id uuid, p_etapas jsonb, p_valor_novo numeric, p_mudanca_versao timestamptz) returns jsonb` (`{mudanca_id, job_id, valor, etapas_criadas, avisos_criados, job_atualizado_em, orcamento_atualizado_em}`; `security definer`, `execute` só para `authenticated`, quem pode vindo de `PERFIS_DA_MUDANCA`). `p_etapas` = as etapas novas como `etapasDaMudanca` devolve (`[{item_id, destino_id, etapa_cod, cadeia, depois_do_item_id, executor_id, prazo}]`; vazio quando nada entra a mais); `p_valor_novo` = o valor que a tela mostrou, que tem de ser o guardado na mudança (`valor_para`; senão `PT409` "O valor aprovado não é o da mudança guardada: feche e abra de novo."). Ordem: perfil (`42501`); formato das etapas ("Dados inválidos (etapas)."); "Mudança não encontrada."; trava orçamento → job (`job_travar`, sem conferir a versão) → mudança → partes das etapas do job (`lock_timeout = '5s'`); aprovada: "Esta mudança já foi aprovada." (o clique repetido não grava de novo); descartada: "Esta mudança foi descartada."; versão da mudança (`PT409` "A mudança foi alterada por outra pessoa. Feche e abra de novo."); só job ativo (frases de `cancelar_job`; stand by não impede); valor (só reais, `>= 0`, 2 casas, sem cobrança só 0, igual ao guardado) e a recusa do valor (abaixo).
- Com proposta: a versão do pedido tem de ser a do momento em que a mudança foi guardada (`PT409` "O pedido mudou depois de guardar a mudança: abra e guarde de novo."); a proposta entra no pedido por `orcamento_gravar(proposta, versão, 'mudanca')`; serviço novo só na opção do job; **M10 conferido de novo** (o trabalho pode ter começado depois de guardar): arquivo novo num serviço do job cujo bloco começou, terminou, está dividido por arquivo ou tem custo pago, "O serviço N já começou: o arquivo novo entra como serviço novo."; arquivo que muda as etapas (áudio ou vídeo num serviço que não tinha; o primeiro que não é de mídia num serviço só de mídia), "O arquivo novo muda as etapas do serviço N: ele entra como serviço novo."; cotação sem valor no que entra a mais (`mudanca_falta_cotacao`). Sem proposta (mudança só de retirada): nenhuma etapa ("Esta mudança não traz arquivo a mais: não há etapas novas.").
- **Etapas novas (M11)**, conferidas e nunca por cima do que existe (bug 7): só de serviço novo (qualquer etapa) ou de idioma novo num serviço do job (as que não são de preparação), senão "Etapa fora do que entrou na mudança."; tipo existente ("Tipo de etapa não encontrado."); destino que confere com o serviço (a conferência de `aprovar_orcamento`); executor só o fornecedor ativo da cotação daquele idioma ("O executor só pode vir da cotação do fornecedor."; o resto fica "A alocar"); cadeia nova, maior que todas as do job, ou, com `depois_do_item_id`, a de uma etapa viva do próprio serviço. Falta etapa: serviço novo fora de interpretação e apostilamento, ou idioma novo num serviço com etapas por idioma, "Faltam as etapas do serviço N.". Gravação na ordem recebida, `origem = 'manual'`, uma parte cada (número 1, executor e prazo da cotação): o idioma novo entra logo depois da última etapa viva do serviço (as seguintes descem uma posição); o serviço novo, no fim. O prazo do job não muda; a parte aberta tira o "Realizado" (gatilho `job_etapa_partes_disponivel`).
- **Parcelas (M14)**: com o valor mudando e parcelas gravadas (`job_parcelas` vigentes), a última vira valor novo − soma das anteriores, por substituição (`substituida_em/_por`, nunca edição); se sobrar menos de R$ 0,01: "As parcelas combinadas passam do valor novo: corrija as parcelas no Financeiro do job." (`parcelasDepoisDaMudanca`). Sem parcelas gravadas, valem as da condição sobre o valor novo da cópia.
- **Cópia (M15)**: `job_aplicar_mudanca(mudança, serviços novos, etapas criadas)`. `app.contexto` "mudança aprovada pelo cliente: job N". **Aviso** `job_valor_mudou` (`textoDoAvisoDaMudanca`), menos quem marcou: valor mudou → financeiro, coordenação e comercial, com o valor novo no campo `valor` (nunca a executor); só etapas novas, mesmo valor → só a coordenação, sem valor ("Arquivo a mais no job: etapas novas a alocar."); nada disso, nenhum aviso.
- **Palavras que ficam na retirada** (T-176, `20261216170000_retirar_do_job_palavras.sql`; recria `retirar_do_job` com a mesma assinatura, mesmos `revoke` e `grant`; nenhuma tabela, política ou grant novos): no serviço que perdeu arquivo, com o valor por arquivo desligado (mesmo com palavras gravadas em cada arquivo pela leitura dos Word) ou sem palavras nos arquivos que ficam, as palavras que ficam podem ser um inteiro de 1 até as de antes (antes só valiam as de antes ou a soma das por arquivo). Maior que as de hoje: "As palavras que ficam não podem passar das de hoje."; 0, negativo, vazio (salvo a soma vazia do pedido por valor por arquivo) ou número solto no pedido por valor por arquivo com palavras nos arquivos: a frase de antes ("A retirada só tira: ..."). Vídeo e o resto não mudam. O espelho no domínio é `itensQuePedemPalavras`/`lerPalavrasQueFicam` (`src/domain/job/mudanca.ts`). O "+ idioma" e a etapa 2 entraram na T-196 (abaixo). Testes: seção 16 de `scripts/testes-banco/mudanca-do-job.sql`.
- **Tirar arquivo baixa tudo que o usa** (T-196, entrega B, `20261230180000_tirar_arquivo_baixa_tudo.sql`; recria três funções com a mesma assinatura, mesmos `revoke` e `grant`; nenhuma tabela, política ou grant novos; nenhum registro alterado):
  - `mudanca_bloco_do_item` inclui o "+ idioma" (`item_origem_de_id`) e segue em corrente, na ordem da tela (`ordem` no orçamento inteiro; quando ela se repete ou contraria o número das opções, a ordem das opções). Por isso `estrutura_do_job_para_mudanca` passa a ver no arquivo o que foi concluído, pago, começado ou tem TJ no outro idioma, o executor dele é avisado e o arquivo a mais não entra em serviço cujo outro idioma já começou. Espelho no domínio: `itensQueUsamOsArquivos`.
  - `orcamento_gravar`, no modo `retirada`, aceita `palavras` diferentes também nos serviços que usam um arquivo que saiu (os "ligados"); quais e quanto, quem confere é `retirar_do_job`.
  - `retirar_do_job`: no ligado que é do job, as palavras ficam como estavam ou são um inteiro de 1 até as de antes ("As palavras que ficam não podem passar das de hoje."); com valor por arquivo, quem tinha as mesmas do dono dos arquivos só aceita as dele. As páginas da formatação da etapa 2 e do "mesmo arquivo" ficam como estavam ou, quando eram iguais às do dono, passam às dele. Serviço que não usa o arquivo, ou fora do job, não muda. Espelhos: `itensQuePedemPalavras`, `palavrasDigitadas` e `retiradaDoPedido`.
  - Destino de preço fechado: nesta entrega o valor não mudava (desde a entrega C, item seguinte). Testes: seção 17 de `scripts/testes-banco/mudanca-do-job.sql`.
- **Valor novo do fornecedor** (T-196, entrega C, `20261230230000_valor_novo_do_fornecedor.sql`; tabela nova `job_valores_pendentes`, abaixo):
  - `retirar_do_job` ganha `p_cotacoes jsonb = null` (último parâmetro; a versão de 7 parâmetros foi removida, mesmos grants): `[{destino_id, valor}]` ou `[{destino_id, pendente: true}]`, cada destino uma vez, valor maior que zero e com até 2 casas. Só aceita destino de preço fechado que fica, de serviço que perdeu arquivo ou usa o arquivo (`fornecedor_moeda` preenchida e valor em vigor maior que zero: `fornecedor_valor` ou, sem fornecedor, `valor_cliente_manual`; nunca interpretação nem apostilamento). O pedido enviado precisa trazer o mesmo valor informado; `orcamento_gravar` grava com o de antes (e recusa qualquer outra mudança) e o valor novo entra depois. O mesmo valor de hoje fecha como `confirmado` a pendência que houver. Destino de preço fechado não informado, inclusive com `p_cotacoes` nulo (tela antiga aberta), vira pendência. Com o valor do job igual (a mudança fecha na hora), chama `avisar_custos_cotados`; senão, o aviso ao financeiro (T-195) sai no "Cliente aprovou".
  - `confirmar_valor_do_fornecedor(p_pendencia_id uuid) returns jsonb` (`security definer`, coordenação e comercial, os demais `42501`): fecha como `confirmado`, sem mudar valor; vale com o job liberado; recusa pendência resolvida, job cancelado ou com a aprovação desfeita.
  - Gatilho `orcamento_item_destinos_valor_pendente`: mudou o valor em vigor do destino, a pendência fecha como `atualizado`; a linha saiu do pedido, como `saiu`. Espelhos: `etapasDePrecoFechado`, `retiradaDoPedido` e `src/domain/job/valorNovoDoFornecedor.ts`. Testes: seção 18 de `mudanca-do-job.sql`.
- **Recusa do valor num ponto só** (interna `mudanca_recusa_do_valor`, espelho de `mudancaDeValorPermitida`), usada por `guardar_mudanca_do_job`, `retirar_do_job` e `aprovar_mudanca_do_job` (as duas primeiras recriadas com a mesma assinatura): com o valor mudando, **baixa sem nota em vigor** (T-168) recusa com "Este job foi pago sem nota. Por enquanto, a mudança de valor desse job não é feita pelo sistema: fale com o financeiro." (decisão provisória do gerente, 14/12/2026; até a revisão B5 a frase mandava desfazer a baixa, o que não destrava: `20261215020000` trocou); nota ou recebimento em vigor, a frase da M13. `estrutura_do_job_para_mudanca` (mesma assinatura) traz também `pago_sem_nota` (lido por `estruturaDoBanco`).
- **Páginas da formatação na retirada** (revisão B4 (2), item 1; decisão do gerente de 14/12/2026): no serviço que perdeu arquivo, as páginas ficam como estavam ou passam a ser **exatamente** a soma das páginas usadas dos arquivos que ficaram, e só quando eram a soma de todos (formatação cobrada por página, diagramação ou editoração, fora do "+ idioma"; `paginasQueFicam`). A seleção de páginas conta pela mesma conta do domínio (interna `paginas_selecionadas`, espelho de `paginasSelecionadas`). Frase: "A retirada só tira: as páginas da formatação seguem as dos arquivos que ficam." (substitui "não aumentam").
- Testes: seção 12 de `scripts/testes-banco/mudanca-do-job.sql` (perfis; recusas sem gravar; etapas no lugar, origem e parte; pedido, mudança, cópia, parcelas e avisos; M10 de novo; arquivo a mais com o mesmo valor; idioma novo com o mesmo valor; retirada aprovada; pago sem nota ao aprovar, guardar e tirar; parcelas que passam; descartada; pedido mudado; páginas com seleção). Permissão em `scripts/rls/casos/funcoes.mjs`.

**Revisão B5 (`20261215020000_cliente_aprovou_correcoes.sql`; a `20261215010000` não muda).**
- **Cabeçalho só de preço** (bloqueio da revisão): no cabeçalho do pedido a mudança só troca os campos que entram no valor (`valor_por_arquivo`, `urgente`, `urgencia_pct`, `desconto_tipo`, `desconto_pct`, `desconto_valor`, `valor_minimo`, `dispensa_minimo`, `total_manual`; `CAMPOS_DE_PRECO_DO_PEDIDO` no domínio). Qualquer outro (condição de pagamento e dias, texto da condição, forma de pagamento, documento fiscal, BV, solicitante, canal, prévia, prazos, observações) é recusado com "Na mudança do pedido só entram arquivo, idioma, serviço e preço.", ao guardar e de novo no "Cliente aprovou" (interna `mudanca_cabecalho_fora_do_preco`, sem `execute` para ninguém; espelho de `cabecalhoForaDoPreco`): a cobrança do job lê da cópia congelada. `guardar_mudanca_do_job` e `aprovar_mudanca_do_job` recriadas com a mesma assinatura. Exceção (`20261215040000`, revisão C1, item 1): `mesmo_servico_e_par` pode passar de `true` ou nulo para `false` (serviço a mais em pedido de um serviço), nunca voltar; sai da lista fixa de `guardar_mudanca_do_job` e a conferência fica em `mudanca_cabecalho_fora_do_preco`.
- **Frase do pago sem nota** sem a instrução de desfazer a baixa (desfazer não destrava: a baixa tem sempre um recebimento em vigor e aí vale a M13). Só `mudanca_recusa_do_valor` foi recriada; guardar, tirar e aprovar passam por ela.
- **"Disponível para liberar"**: serviço ou idioma novo aprovado limpa `jobs.pronto_em/_por` do job não liberado, também quando o serviço novo não tem etapa (apostilamento, interpretação), como `job_perde_o_disponivel`. A mesma etapa (serviço, idioma e sigla) repetida no envio: "Dados inválidos (etapas).".
- **Manter o valor** (decisão provisória do gerente, 14/12/2026, para a pergunta 1): `manter_valor_da_mudanca(p_mudanca_id uuid, p_motivo text, p_mudanca_versao timestamptz) returns jsonb` (`{mudanca_id, job_id, valor, avisos_criados, job_atualizado_em}`; `security definer`, `execute` só para `authenticated`; só a coordenação, `PERFIS_QUE_MANTEM_O_VALOR`, os demais `42501` "Só a coordenação mantém o valor do job." antes de qualquer leitura). Para a retirada que espera o cliente num job que, depois, recebeu pagamento, nota ou baixa sem nota (o "Cliente aprovou" é recusado pela M13 e liberar, pela M16). Recusas: "Informe o motivo para manter o valor." (até 500 caracteres); "Mudança não encontrada."; aprovada ou descartada (frases do aprovar); versão (`PT409`); job desfeito, cancelado ou liberado; arquivo a mais aguardando ("Esta mudança tem arquivo a mais aguardando o cliente: descarte o arquivo a mais antes de manter o valor."); nada impedindo o valor novo ("Nada impede o valor novo: marque 'Cliente aprovou'."). Grava `valor_para` = valor da cópia e o motivo, e fecha por `job_aplicar_mudanca` (aprovada, sem etapas; a cópia passa a ser o pedido atual com o valor de antes). Nada financeiro muda: parcelas, notas, recebimentos e baixas ficam. Aviso `job_valor_mudou` ao financeiro, sem valor, com o motivo ("A coordenação fechou a mudança no pedido mantendo o valor do job (havia pagamento ou nota). Motivo: …"). `app.contexto` "valor mantido pela coordenação: job N". O botão fica para a tela C2 ("Manter o valor").
- Testes: seção 13 de `mudanca-do-job.sql` (cabeçalho ao guardar e ao aprovar; apostilamento novo tira o disponível; etapa repetida; manter o valor por perfil, recusas, gravação, nada financeiro e o job que volta a liberar; "Cliente aprovou" com stand by, cancelado, desfeito e a liberação recusada com a mudança aguardando). Permissão em `scripts/rls/casos/funcoes.mjs`.

**`job_mudancas`**: `id`; `job_id not null` FK `jobs`; `situacao situacao_mudanca not null default 'aguardando'` (`aguardando`, `aprovada`, `descartada`); `proposta jsonb` (o envio do formulário, formato de `salvar_orcamento`; nulo quando a mudança é só de retirada; objeto, e com `orcamento_versao` preenchida); `orcamento_versao timestamptz` (a versão do pedido quando a proposta foi guardada); `valor_de`, `valor_para numeric(14,2) not null` (`>= 0`); `moeda` (só `BRL`); `copia_anterior jsonb` (a cópia congelada do job antes do "Cliente aprovou", inteira); `etapas_criadas smallint >= 0` (só em `aprovada`); `criada_por/_em`, `aprovada_por/_em`, `descartada_por/_em`, `motivo_descarte` (não vazio, só em `descartada`); `valor_mantido_motivo` (revisão B5: o motivo da coordenação ao manter o valor de antes; não vazio, até 500 caracteres, só fora de `descartada` e com `valor_para = valor_de`); `atualizado_em` (a versão da mudança). Checks: `aprovada` ⇔ `aprovada_em` e `copia_anterior` preenchidas; `descartada` ⇔ `descartada_em`. Índice único parcial `(job_id) where situacao = 'aguardando'` (uma aguardando por job, M16). Gatilhos: o job, o valor de antes, a moeda e a criação não mudam; só a aguardando muda, e aprovada ou descartada não volta; mudança aguardando só nasce em job ativo (não liberado, não cancelado, com a aprovação em vigor); nunca se apaga (`delete` e `truncate` recusados).

**`job_retiradas`** (só inserção): `id`; `job_id`; `mudanca_id not null` (FK composta `(mudanca_id, job_id)` → `job_mudancas(id, job_id)`: a mudança nasce antes das retiradas); `alvo alvo_retirada` (`arquivo`, `destino`, `item`); `alvo_id uuid not null` (sem FK: a linha saiu do pedido); `descricao text not null` (montada pelo banco antes de apagar, ex.: "Doc. 03 · contrato.pdf · Tradução juramentada EN>PT"); `classe classe_retirada` (`livre`, `comecada`); `motivo` (não vazio; obrigatório em `comecada`); `etapas_removidas uuid[]` (etapas deste job já com `removida_em`, conferido pelo gatilho); `feita_por/_em`. Gatilho recusa `update`, `delete` e `truncate`.

**`job_valores_pendentes`** (T-196 C): `id`; `job_id`; `mudanca_id not null` (FK composta `(mudanca_id, job_id)` → `job_mudancas(id, job_id)`); `destino_id uuid not null` (sem FK: o idioma pode sair do pedido); `valor_mantido numeric(14,2) > 0`; `moeda` (só `BRL`); `da_equipe` (valor da equipe, sem fornecedor); `criada_por/_em`; `resolucao resolucao_valor_pendente` (`confirmado`, `atualizado`, `saiu`; nula enquanto aberta); `resolvida_por/_em`. Índice único parcial `(job_id, destino_id) where resolvida_em is null` (uma aberta por job e idioma). Gatilhos: só a aberta muda, e só para ser resolvida; nunca se apaga. Leitura, grants e auditoria como as duas de cima. Nunca impede aprovar nem liberar.

**Acesso das duas**: leitura de coordenação, comercial e financeiro (como `jobs`; a proposta e a cópia têm valores); o executor e o visitante não leem. `authenticated` e chave de serviço só `select`; ninguém insere, altera ou apaga direto. Auditadas com valores. Testes: `scripts/testes-banco/mudanca-do-job.sql` (`npm run teste:banco`); permissões em `scripts/rls/casos/tabelas.mjs`; dados de teste no `job-07` do bloco `jobs` (uma mudança descartada pelo cancelamento e uma retirada).

**Gatilhos do job afrouxados na B1** (mesma assinatura): `job_etapas_valida` (item e destino viram nulos em etapa desfeita **ou removida**, só quando a linha do pedido deixou de existir; etapa viva nunca), `job_parciais_valida` (item e arquivo viram nulos em job ativo só quando a linha saiu e nenhuma parte de etapa viva usa a parcial: "Este arquivo tem entrega parcial numa etapa em andamento: não pode sair do pedido."), `parte_arquivo_valida` (arquivo nulo quando o arquivo saiu do pedido; numa etapa viva, a parte dividida por arquivo não fica sem nenhum arquivo: "Este arquivo é o único de uma parte dividida por arquivo: não pode sair do pedido.") e `jobs_protege` (a cópia congelada muda só se existe mudança do job aprovada **na mesma transação**, `aprovada_em = now()`, com `copia_anterior` igual à cópia que sai e cujo id a cópia nova traz em `mudanca_id`; a cópia nova preserva `aprovado_em`, `opcao_id`, `opcao_numero` e `valor_minimo_antes`). Gatilho novo `jobs_mudanca_pendente` (`before update of liberado_em, cancelado_em, aprovacao_desfeita_em`): liberar com mudança aguardando é recusado ("Há uma mudança no pedido aguardando o cliente: marque 'Cliente aprovou' ou descarte a mudança antes de liberar."); cancelar ou desfazer a aprovação marca a aguardando como `descartada` ("Job cancelado." / "Aprovação desfeita."), sem recriar `liberar_job`, `cancelar_job` nem `desfazer_aprovacao`.

**Leituras que ignoram `arquivo_id` nulo (pendência da B1, resolvida na B4, `20261214210000`).** `iniciar_parte`, `salvar_alocacao` e `job_cortado_para_executor` foram recriadas ignorando a linha nula; o domínio já ignorava. A lista original: `iniciar_parte` (`20261207110000`: a conferência `pa.arquivo_id is distinct from p_arquivo_id` conta o nulo como outro arquivo, e "etapa ainda inteira" conta qualquer linha de `parte_arquivos`), `salvar_alocacao` (`20261207190000`: a comparação dos arquivos da parte usa `array_agg(pa.arquivo_id)` com o nulo), `job_cortado_para_executor` (`20261211140000`: a lista `parte_arquivos` devolvida ao executor inclui as linhas nulas) e, no domínio, quem monta a divisão a partir de `parte_arquivos` (`src/domain/job/leitura.ts`, `leituraParaCustos.ts`, `janelaDoJob.ts`, `alocacao.ts`, `partes.ts`, `trabalho.ts`, `minhasTarefas.ts`) e as palavras por arquivo (`parte_arquivo_palavras`). Já ignoram o nulo: `etapa_dividida`, `rotulo_da_parte`, `arquivos_para_contar`, `divisao_esperada` e `partes_externas_dos_jobs`.

**`tjs`** (T-75, N-43; `20261208120000_tj.sql`): uma linha por **número** de TJ. `id`; `orcamento_id not null` (restrict); `item_id` e `destino_id` (do orçamento; viram nulos só se o item ou destino for removido depois de desfeita a aprovação, e o número continua contando como usado); `ordem smallint` (posição do arquivo no bloco, a partir de 1; um ativo por destino e ordem); `numero integer` (> 0); `livro text` (texto livre); `juramentado_id` (preenchido por `salvar_tj` com o executor da ASS do destino; nulo se não há ou há mais de um); `folha_inicial`, `folha_final` (> 0; final ≥ inicial; opcionais; fora da tela desde a T-192, 29/12/2026: a tela só devolve a `salvar_tj` o que já estava gravado); `criado_por`, `removido_em/_por`, `criado_em`, `atualizado_em`. O TJ é do item e destino do orçamento, não do job: continua valendo se a aprovação for refeita. O número não se repete no mesmo idioma e livro (T-198; quem confere é `salvar_tj`, não há índice único, e repetidos gravados antes continuam). Quais idiomas exigem TJ: `idiomas.exige_tj`; quais só na assinatura: `idiomas.tj_so_na_assinatura`. Substitui o esboço D26: sem `livros_tj` (troca de livro é à mão) e sem `arquivo_id` (o item pode ter só a quantidade de arquivos).

**Acesso**: leitura de coordenação, comercial e financeiro (provisório, T-20 #10); o executor não lê. `authenticated` só `select`; nada para `anon`; chave de serviço `select`, `insert`, `update`; `delete` para ninguém. Auditada. Gravação só por `salvar_tj` (§3.2). Testes: `scripts/testes-banco/tj.sql`; dados de teste nos jobs `job-13` e `job-14` do bloco `jobs`.

---

## 7. Fase 4: executores e avisos (esboço)

**`avisos`** (D27; T-61, `20261206220000_avisos.sql` e `20261206220100_avisos_funcoes.sql`): uma linha **por pessoa destinatária** (o papel `exec/comercial/fin/consultor/coord` do protótipo é resolvido em pessoas na criação; "coordenação", "comercial" e "financeiro" são os perfis). Colunas: `id`, `pessoa_id` (destinatário), `tipo tipo_aviso` (10 valores, §11), `job_id`, `parte_id` (opcionais; `avisar` confere que a parte é do job; desde a T-71, `on delete set null`: quando `salvar_alocacao` apaga uma parte nunca trabalhada, §1.10 F, o aviso fica, sem a parte), `texto` (frase pronta só nos tipos que o protótipo já guarda texto: `prio`, `pausa`, `faturar`, `nota`, `prazo_pedido`, `prazo_resposta`; os demais, a tela monta a frase com `dados`), `dados jsonb` (objeto JSON com o que muda por tipo: documentos e etapas do `disp`, `palavras`, `prox`, `precisaAlocar`; **nunca dinheiro nem dado sensível**; cada tarefa que cria um tipo documenta aqui as chaves que usa), `valor numeric(14,2)` + `moeda` (juntos, zero é válido; hoje só o tipo `aprovado` usa, e nunca para quem tem perfil de executor), `criado_por` (nulo = sistema, importação ou chave de serviço), `criado_em`, `lido_em`, `origem`, `id_legado`. Sem `atualizado_em` e sem `ativo`: nada se apaga; a lista mostra só os 80 mais recentes.
- **Acesso**: RLS com uma política só, `avisos_leitura` (`select`, `pessoa_id = pessoa_atual_id()`): cada um lê **só os seus**, inclusive a coordenação. `authenticated` tem só `select`; `anon` nada; `service_role` tem `select`, `insert` e `update (lido_em)`; ninguém tem `delete`. Criar: só `avisar`; marcar como lido: só `marcar_avisos_lidos` (§3.2). O gatilho `avisos_protege` recusa qualquer mudança além de `lido_em` (de vazio para preenchido, uma vez), qualquer exclusão e `truncate`; a única outra mudança aceita é `parte_id` virar nulo quando a parte já não existe (T-71 D5).
- **Fora da auditoria** (`SEM_AUDITORIA`): o aviso é cópia de um fato já auditado na tabela de origem (aprovação, parte, prazo); a própria linha guarda quem criou, quando e quando foi lida.
- **Tempo real**: a tabela está na publicação `supabase_realtime`; cada sessão recebe só as linhas que a política deixa ler (as suas). O filtro `pessoa_id=eq.<minha id>` na assinatura é só economia. Ao (re)conectar ou voltar à aba, a tela refaz a leitura de `meus_avisos` em vez de confiar só nos eventos (avisos criados enquanto estava desconectada). O contador do sino é um `select count` direto na tabela.
- Tipo `pronto` (T-84, criado por `marcar_disponivel_para_liberar`): para cada pessoa do comercial e, no job dela, para a coordenadora (mesmo que seja quem clicou). `texto` e `valor` nulos; `dados` vazio ou `{"documento_final_pendente": true}` (orçamento prévio sem o documento final: a tela não diz que já pode entregar). Marcado como lido por `liberar_job`.
- Tipo `faturar` na liberação (T-84, criado por `liberar_job`): para o comercial, `texto` "Liberado ao cliente: emitir nota fiscal", "Liberado ao cliente: emitir invoice" ou "Liberado ao cliente: entra na nota do mês" (`avisoNaLiberacao`); condição, documento fiscal, tipo do cliente e valor vêm da cópia congelada. Não é criado para pessoa física, `documento_fiscal = 'sem'` (bug 12), pagamento antecipado, valor zero ou job sem cópia, job com nota não estornada, nem quando o job já tem um aviso `faturar`. Sem valor.
- Tipo `faturar` no recebimento (T-87, criado por `registrar_recebimentos`): para cada pessoa do comercial, `texto` "Pagamento recebido: emitir nota fiscal" ou "Pagamento recebido: emitir invoice" (`avisoNoRecebimento`), só para a empresa que paga adiantado com nota ou invoice, com valor maior que zero, sem nota em vigor e sem nenhum aviso `faturar` do job (o da liberação e o do recebimento não se repetem; `registrar_emissao` marca como lido). Sem valor.
- Tipo `nota` na emissão (T-86, criado por `registrar_emissao`): para o financeiro, só quando quem emitiu não é do financeiro e sem repetir quem emitiu. Um aviso por nota, ligado ao primeiro job da lista. `texto` "Nota N emitida · vencimento DD/MM/AAAA" (sem a parte do vencimento quando a nota não tem data); `dados` com `documento_fiscal_id`, `numero` e `job_ids` (a nota mensal lista todos os jobs). Sem valor.
- Tipo `aprovado` (T-63, criado por `aprovar_orcamento` desde a T-194, §6): para cada pessoa do financeiro, sem quem aprovou; `valor` e `moeda` vêm da cópia congelada; `texto` nulo; `dados` só com a chave `opcao` (número da opção aprovada), e só quando o orçamento tinha mais de uma opção; nenhuma chave de dinheiro em `dados`. Um por job. Aviso de job com a aprovação desfeita depois chega com `job_numero` nulo em `meus_avisos` e a frase do sino passa a ser "teve a aprovação cancelada", sem valor nem quem aprovou (T-194; o aviso não é alterado nem apagado). Os jobs aprovados antes, sem o aviso, receberam um uma única vez pela migração 20261230130000 (`criado_por` vazio; inclusive os já liberados; cancelados e com a aprovação desfeita ficam de fora).

- Tipo `senha_redefinida` (T-152 C1, criado só por `login_avisar_senha_redefinida`, §4.1): para a pessoa cuja senha a coordenação trocou na tela Acessos; nunca para quem troca a própria senha. Sem job, `texto` e `valor` nulos, `criado_por` nulo (chave de serviço); `dados`: `autor_nome` (quem trocou) e `em` (instante). Nunca a senha. A tela escreve só "Sua senha foi trocada pela coordenação (Nome) em dd/mm/aaaa às hh:mm." (`frasePorAviso`, fuso de São Paulo; T-190: sem frase de orientação).
- Tipo `email_login_alterado` (T-182, `20261221100000_tipo_aviso_email_login_alterado.sql`; criado só por `login_definir_email`, §4.1): para a pessoa cujo e-mail de recuperação um admin mudou; nunca quando a própria pessoa muda. Sem job, `texto` e `valor` nulos; `dados`: `autor_nome`, `em` e `email_mascarado` ("a***@gmail.com"; nunca o e-mail inteiro). A tela escreve "Fernanda mudou o e-mail de recuperação da sua senha para a***@gmail.com em dd/mm/aaaa às hh:mm." e "Se você não pediu, fale com a coordenação." (`frasePorAviso`, fuso de São Paulo).
- Tipos `custo_informado` e `cobranca_mudou` (T-195, `20261230160000_tipo_aviso_custo_e_cobranca.sql` e `20261230170000_avisos_ao_financeiro.sql`): só para o perfil financeiro, sem quem fez; nenhuma tabela, coluna, política ou grant novos; `texto` nulo; nada de dinheiro em `dados`.
  - `custo_informado`: `valor` e `moeda` do fornecedor; `dados`: `fornecedor_nome` e `mudou` (já havia valor do mesmo fornecedor); `parte_id` quando o custo é de uma parte (no valor cotado, a parte que a cotação paga: TRD, ou REV na revisão e na transcrição). Criado por `informar_custo` e `limpar_custo_manual` (só quando o valor ou o fornecedor muda) e, para o valor cotado no orçamento, por `aprovar_orcamento` e `aprovar_mudanca_do_job` (`avisar_custos_cotados`: um por fornecedor de fora e destino, ou por intérprete; no "Cliente aprovou" só o que entrou ou mudou na cópia do job, sem valor à mão nem pago e sem o fornecedor ter sido trocado na alocação). Internas sem execute: `avisar_custo_informado`, `copia_custos_cotados`, `avisar_custos_cotados`.
  - `cobranca_mudou`: sem `valor`; `dados` só com a chave do que mudou: `parcelas` (lista dos dias das parcelas que passaram a valer), `vencimento` (`'entrega'` ou `'nota'`), `faturamento` (`'mensal'` ou `'nota'`). Criado por `salvar_cobranca_job` (compara as parcelas efetivas e a base efetiva antes e depois; um aviso só) e `salvar_financeiro_job` (quando muda o modo de cobrança).
- Tipos do trabalho da parte (T-78, §3.2). Chave `parte` só quando a etapa está dividida (`'PC1'`, `'doc. 01-03'` ou `'parte N'`); chaves nulas não são gravadas; nunca dinheiro.
  - `concluido`: para cada pessoa da coordenação, sem quem concluiu; só quando quem conclui **não** é da coordenação. `texto` nulo; `dados`: `etapa`, `parte`, `palavras` (total informado), `prox` (frase pronta do que vem depois, ex. `'faltam 2 parte(s) de TRD'`, `'próximo: REV (Bruna), FIN — sem executor, alocar'`, `'pronto para liberar'`), `precisaAlocar` (alguma seguinte sem executor), `faltamPartes`, `pronto` (job sem etapa aberta), `finConcluida` (revisor que finaliza fechou a FIN), `proximas` (`[{etapaId, etapa, executorIds, semExecutor}]`).
  - `pausa`: para o executor da parte, só quando outra pessoa pausa (quem pausa a própria parte não recebe aviso); `texto` `'<etapa>[ · Doc. NN | · PC1] foi pausado pela coordenação'`; `dados`: `etapa`, `parte`.
  - `prio`: para o executor da parte; `texto` `'PRIORIDADE: <etapa…> — passe na frente do que estiver fazendo'`; `dados`: `etapa`, `parte`. Tirar a prioridade não avisa.
- Tipo `disp` (T-80, criado só por `registrar_disponiveis`, §3.2): para o executor do serviço liberado; `texto` e `valor` nulos; `parte_id` só quando o aviso trata de uma parte só; `dados`: `etapa` (siglas na ordem das etapas, ex. `'TRD, REV'`), `documentos` (`['01', '02']` ou `['PC1']`; vazio quando é a etapa sem documento) e `chaves` (`etapa_id|documento`, ou `etapa_id|parte_id` sem documento; só para não repetir o aviso).
- Tipos `prazo_pedido` e `prazo_resposta` (T-74 B, criados por `solicitar_prazo_cliente`, `alterar_prazo_cliente`, `alterar_prazo_entrega`, `responder_prazo_cliente` e `prorrogar_prazos`, §3.2): sempre ligados ao job; `texto` pronto (a tela mostra com o nome de quem agiu em `criado_por`); nunca dinheiro. `prazo_pedido`: para cada pessoa do perfil comercial, sem quem pediu; `dados`: `campo`, `pedido_id`. `prazo_resposta`: resposta ao pedido (para quem pediu e a coordenação, sem quem respondeu; `dados`: `campo`, `pedido_id`, `autorizado`), mudança direta do comercial, do prazo ao cliente ou do de entrega (para a coordenação; `dados`: `campo`) e prorrogação (à outra parte, `dados`: `dias`).

`trabalho_eventos` foi antecipada para a Fase 3 (T-60, §6): histórico com hora de início (Alterações item 10), só inserção.

Fila e carga da equipe: visões/funções sobre `job_etapa_partes` (`minhas_tarefas()`, carga por pessoa, "Processos sem executor").

---

## 8. Fase 5: liberação e financeiro

Liberação usa os marcos de `jobs` (`pronto_em`, `liberado_em`) e as funções da T-84 (§3.2: `marcar_disponivel_para_liberar` só coordenação; `liberar_job` comercial e coordenação; `reabrir_job`; #9). Decidido em 07/12/2026: o comercial libera só depois de `pronto_em`; a coordenação libera apenas os jobs dos próprios clientes (T-84). Interpretação e apostilamento ficam liberáveis quando a coordenação os marcar como realizados.

Banco do financeiro criado na **T-83** (parte A2; migrações `20261208140000_financeiro.sql` e `20261208140100_financeiro_buckets.sql`). Nada antigo migra (tabelas nascem vazias, sem `id_legado`). Todas com `criado_por` (padrão `pessoa_atual_id()`), `criado_em`, `atualizado_em`, FKs `on delete restrict`, auditoria com valores. Gatilhos `security definer` com mensagens em português; sem tempo real (a tela que precisar acrescenta à publicação).

**Gravação só por função (D1).** Nas 6 tabelas de lançamento o app só tem `select`; as funções das telas gravam como `security definer` e conferem o perfil: custo manual (T-85), emissão, pendências e estorno de nota (T-86), recebimento e estorno (T-87), financeiro do job (T-88), pagamento a fornecedor e estorno (T-89). Exceção: `metas_mensais`, gravada direto por coordenação e financeiro.

**Dinheiro (D2).** `numeric(14,2)` com a moeda na mesma linha. Em `recebimentos` e `pagamentos_fornecedores`, as colunas `cotacao numeric(10,4)` e `valor_brl numeric(14,2)` ficam **sempre nulas** desde a T-140 (tudo é em reais; `src/domain/cambio.ts` foi apagado); saem na parte 7. Recebimento, nota e pagamento `> 0`; custo `>= 0`.

**Estorno (D3, D4).** `estornado_em`, `estornado_por`, `motivo_estorno` (tudo junto ou nada; motivo não vazio) em `documentos_fiscais`, `recebimentos` e `pagamentos_fornecedores`. Só de vazio para preenchido; estornado não muda mais ("Este lançamento já foi estornado."). Lançamento registrado não se edita ("Lançamento registrado não se altera: estorne e registre de novo."), com duas exceções: `documentos_fiscais.pdf_path` (anexar ou trocar o PDF) e `recebimentos.documento_fiscal_id` de vazio para uma nota em vigor que cobre o job (pagamento adiantado, R16).

**Moeda e cliente do job (D5).** Interna `financeiro_job(job)`: moeda = `jobs.orcamento_aprovado->>'moeda'` (cópia congelada), cliente = `orcamentos.cliente_id`. Recusa job inexistente, sem a cópia ou com a aprovação desfeita ("A aprovação deste job foi desfeita."). Vale para inserir vínculo, recebimento, pendência e custo.

**`documentos_fiscais`**: `cliente_id`, `tipo tipo_nota`, `numero text` (não vazio), `emissao date`, `vencimento date` (nulo = sem data), `valor numeric(14,2) > 0`, `moeda`, `descricao`, `pdf_path` (chave no bucket `notas`), estorno. Número único entre as não estornadas do mesmo tipo (índice parcial `(tipo, numero) where estornado_em is null`, D10). Gatilho `documentos_fiscais_protege`: só `pdf_path` e o estorno mudam.

**`documento_fiscal_jobs`** (D9): `id`, `documento_fiscal_id`, `job_id`, `valor > 0` (parte do job na nota), `imposto` (T-197: imposto dessa parte, entre 0 e `valor`, gravado na emissão e nunca alterado; invoice = 0; **nulo = nota de antes da T-197**, que usa `configuracao_empresa.imposto_notas_antigas_pct` e não é preenchida), `moeda`; FK `(documento_fiscal_id, moeda)` → `documentos_fiscais (id, moeda)` (D8); `unique (documento_fiscal_id, job_id)`. Um job pode estar em mais de uma nota (estorno e reemissão; uma nota por parcela, T-83 B2: `parcela_id`). Gatilho: nota em vigor, job válido, moeda do job igual à da nota, cliente do orçamento do job igual ao da nota; não se altera. A soma dos vínculos = valor da nota fica na função da T-86.

**`recebimentos`**: `job_id`, `documento_fiscal_id` (nulo: pessoa física, sem emissão ou adiantado antes da nota), `valor > 0`, `moeda` (a do job), `data`, `forma_pagamento` (com `uso_cliente`), `cotacao` e `valor_brl` (sempre nulos), estorno. Com nota: em vigor, cobre o job. O comprovante do cliente fica no job (`jobs.comprovante_path`), não no recebimento (D11).

**`baixas_sem_nota`** (T-168 parte 3, migração `20261214230000`): `id`, `job_id`, `recebimento_id` (`unique`; o recebimento que a baixa gravou com o saldo; nulo = o job já estava pago e só recebeu a marca), `motivo` (observação opcional: nulo ou não vazio, até 500 caracteres), `criado_por not null`, `criado_em`, `atualizado_em`, estorno (como D3). Uma em vigor por job (índice único parcial `(job_id) where estornado_em is null`). Em vigor, o job fica "Pago sem nota": não pede nota (`semEmissaoDeNota`), não tem imposto (`impostoDoJob`) e sai de "A faturar". Gatilho `baixas_sem_nota_protege`: na entrada, job válido (`financeiro_job`) e recebimento do mesmo job (em vigor, numa baixa em vigor); depois, só o estorno muda. Gatilhos novos, separados dos existentes (as funções antigas não foram recriadas): `documento_fiscal_jobs_pago_sem_nota` recusa nota ou invoice nova para job com baixa em vigor ("Este job foi pago sem nota: estorne a baixa antes de emitir.", P-168-07); `recebimentos_da_baixa` recusa estornar qualquer recebimento do job enquanto a baixa vale, inclusive os de antes numa baixa que só pôs a marca ("Desfaça a baixa sem nota antes de estornar o pagamento."; regra **provisória** do gerente em 14/12, migração `20261214240000`, para a rodada 5): senão o job ficaria "Pago sem nota" devendo o valor. Grava só `dar_baixa_sem_nota`; estorna só `estornar_baixa_sem_nota` (§3.2). Leitura: coordenação, comercial (vê "Pago sem nota" para não emitir nota) e financeiro; executor nada; ninguém insere, altera nem apaga direto (chave de serviço: `select`, `insert`, `update`); auditada com valores. As leituras das listas (`src/lib/financeiro.ts`, `arquivo.ts`, `resumoFinanceiro.ts`, `financeiroDoJob.ts`) embutem a tabela no job e preenchem `baixaSemNota`.

**`pendencias_faturamento`** (R9): `job_id`, `tipo pendencia_faturamento`, `texto` (nulo ou não vazio; "outro" sem texto aparece como "Pendência"), `resolvida_em`, `resolvida_por`. Uma aberta por job (índice único parcial). Depois de aberta só se resolve (de vazio para preenchido).

**`custos`** (D-07, D6, D7): `job_id`; exatamente um entre `parte_id` (etapa do próprio job), `destino_id` (destino do orçamento do job sem etapa: cotação, apostilamento) e `profissional_id` (intérprete), cada um `unique` (um custo por origem, bug 5); `fornecedor_id` (sempre `EXT`; custo da equipe é a T-127); `regra_id`; `valor_calculado`, `valor_manual`, `valor_final` (`>= 0`; o manual se houver, senão o calculado, por check); `moeda`; `vencimento`; `calculado_em`; `pagamento_id` com FK `(pagamento_id, fornecedor_id, moeda)` → `pagamentos_fornecedores` (mesmo fornecedor e moeda, D8). Gravado só no custo manual ou no pagamento (o calculado vive em `src/domain`). **Congela** enquanto o pagamento estiver em vigor ("Custo já pago não se altera."); com o pagamento estornado volta ao "a pagar" e pode receber outro pagamento (em vigor). Job e origem não mudam. Sem `verificado` (`docs/12` §4).

**`custos.adiantado`** (T-198, `20261230260000`): `numeric(14,2) not null default 0`, entre 0 e `valor_final`. Quanto já estava adiantado quando o resto foi pago; o valor daquele pagamento é `valor_final - adiantado`. Gatilho `custos_valida_adiantado`: sem `pagamento_id` volta a zero; ao ligar ao pagamento, precisa ser o que está em vigor. As linhas anteriores ficaram com zero.

**`custo_adiantamentos`** (T-198, `20261230260000`): `pagamento_id` (`unique`; FK composta `(pagamento_id, fornecedor_id, moeda)` para `pagamentos_fornecedores`), `job_id`, `parte_id`, `fornecedor_id`, `valor > 0`, `moeda` (`BRL`), `criado_por`, `criado_em`. Gatilho `custo_adiantamentos_valida`: a parte é do job e do tradutor, o pagamento está em vigor, com o mesmo valor e não quita custo; ninguém altera nem apaga. RLS: leem coordenação e financeiro; sem grant de escrita. Falta pagar = valor do serviço menos os adiantamentos em vigor (`faltaPagar`, `src/domain/custos.ts`).

**`pagamentos_fornecedores`** (R11): `fornecedor_id` (só `EXT`), `valor > 0`, `moeda`, `data`, `forma_pagamento` (com `uso_fornecedor`; nulo = o cadastro não informa), `cotacao` e `valor_brl` (sempre nulos), estorno. Sem comprovante. Só o estorno muda. Criado só por `registrar_pagamento_fornecedor` (§3.2), sempre em reais.
**`parte_aprovacoes_pagamento`** (T-169 C, resposta 30 da Fernanda): `parte_id` (chave e FK `restrict` de `job_etapa_partes`), `aprovada_em` e `aprovada_por` (FK `pessoas`; os dois preenchidos ou os dois nulos), `criado_em`, `atualizado_em`. Tabela própria, e não coluna de `job_etapa_partes`, porque o executor lê as próprias partes e não pode ver dado de pagamento. Leem coordenação, comercial e financeiro; ninguém grava direto (nenhuma política de escrita): só `marcar_aprovacao_pagamento` (§3.2). `service_role`: `select, insert, update`. Auditada (guarda quem marcou e desmarcou; nada sensível). No tradutor "mediante aprovação" o vencimento do pagamento conta do dia da marcação; sem marcação não há vencimento e o valor fica em "Aguardando aprovação do cliente", fora de "A pagar" e "Vencido".

**`metas_mensais`** (R10): `mes date` PK (dia 1, check), `valor numeric(14,2) >= 0`, `moeda` (só `BRL`, check: os totais do mês são em reais). Grant `insert (mes, valor)` e `update (mes, valor)` (o *upsert* repete o mês; o gatilho recusa mudá-lo). **Uso (T-90 B, sem migração nova):** a tela do Resumo e projeção faz *upsert* por `mes` (dia 1 do mês escolhido) ao sair do campo; campo apagado grava `0` (a tabela não aceita nulo e a linha nunca é apagada; meta 0 vale como "sem meta"). Quem lê é só coordenação e financeiro (o comercial não vê). O resumo lê o ano por consultas diretas a `orcamentos` e `jobs` (`src/lib/resumoFinanceiro.ts`); nenhuma função nova no banco.

**No job**: `comprovante_path` (chave no bucket `comprovantes-recebimento`; grava só a função da T-88). A seguir (T-88): `previsao_recebimento`, `pedido_compra` (`imposto_pct` ficou sem uso na T-168: o imposto é o padrão de Configurações). Situação financeira, saldo e margem **calculados** (`src/domain/financeiro.ts`, lidos por `src/domain/financeiro-leitura.ts`: só lançamentos em vigor, nota em vigor mais recente, custo pago = pagamento em vigor). Custo interno: T-127.

Acesso (§3.1): coordenação, comercial e financeiro leem o financeiro do cliente; só coordenação e financeiro leem custos, pagamentos e metas; executor e visitante não leem nada; ninguém apaga. Contrato com as T-84 a T-92 na spec da T-83 (Plano §14). Partes B e C substituídas pelo replanejamento de 09/12 (T-83 §12): parcelas e base do vencimento com regras provisórias, tudo em reais.

**Parcelas e base do vencimento (T-83 B2, migração `20261210110000`)**: enum `base_vencimento` (`entrega`, `nota`); `clientes.vencimento_base not null default 'entrega'` (P-01; gravada direto pela coordenação, pelo comercial e pelo financeiro, como o resto do cadastro); `jobs.vencimento_base` (nula = segue a marca **atual** do cliente, P-02; grava só `salvar_cobranca_job`); `condicoes_pagamento.parcelas_dias` (§4.11). **`job_parcelas`**: `id`, `job_id`, `numero smallint` (1 a 12), `dias integer` (0 a 9999, a partir da data-base), `valor numeric(14,2) > 0`, `moeda` só `BRL` (`job_parcelas_somente_reais`), `substituida_em/_por` (as duas ou nenhuma), `criado_por/_em`, `atualizado_em`; `unique (id, job_id)`; índice único parcial `(job_id, numero) where substituida_em is null`. Gatilho `job_parcelas_protege`: só a substituição muda, de vazio para preenchido. Parcelas que valem: as vigentes; sem elas, as da condição da cópia congelada, divididas igual com o centavo a mais na última (P-05); senão parcela única. Na primeira nota de job com 2 ou mais parcelas, as da condição são congeladas em `job_parcelas`. **`documento_fiscal_jobs.parcela_id`** (nula = nota única; FK `(parcela_id, job_id)` → `job_parcelas (id, job_id)`): uma parcela tem no máximo uma nota em vigor; nota única e nota por parcela não convivem em vigor no mesmo job (conferido em `registrar_emissao`). Recebimentos não mudam: o recebido é do job e o domínio abate as parcelas na ordem (P-12). Notas antigas ficam com `parcela_id` nulo (nota única). Leitura: coordenação, comercial e financeiro; executor nada; ninguém grava direto nem apaga; auditada com valores.

**Parcelas combinadas no orçamento (T-83 B5-2, migração `20261210160000`)**: **`orcamento_parcelas`**: `id`, `orcamento_id` (FK `orcamentos`), `numero smallint` (1 a 12), `valor numeric(14,2)` (maior que zero; **nulo só na última** = o que sobrar do valor aprovado), `moeda` só `BRL` (`orcamento_parcelas_somente_reais`), `criado_em`, `atualizado_em`; `unique (orcamento_id, numero)` (o índice serve à busca por orçamento). Sem `dias`: os prazos vêm de `condicoes_pagamento.parcelas_dias` (uma fonte só, P-47). Sem linha = parcelas iguais da condição (P-05, P-48). Grava só `salvar_orcamento_e_parcelas` (§3.2), que também remove as linhas enquanto o orçamento não tem job (exceção §1.10 C, como as filhas); leitura coordenação, comercial e financeiro; executor nada; ninguém tem `insert`/`update`/`delete` direto (chave de serviço: `select`, `insert`, `update`); auditada com valores. Na aprovação o gatilho `job_parcelas_do_orcamento` copia para `job_parcelas` (a última absorve a diferença, P-49); depois disso o job é o dono das parcelas (P-50).

**Financeiro do job (T-88 B, migração `20261210130000`)**: `jobs.faturamento_mensal boolean` (nulo = segue a condição; verdadeiro = cliente mensal, entra na nota do mês; falso = nota individual; P-30, provisório). Sem grant novo: grava só `salvar_financeiro_job` (§3.2). O modo de cobrança do job passa a ser `job_modo_cobranca(condição, marca)`: usado por `job_cobranca`, portanto por `salvar_cobranca_job`, `job_parcelas_efetivas` e `registrar_emissao` (cliente mensal não aceita parcelas nem nota por parcela; o antecipado não muda). `salvar_cobranca_job` passou a exigir a versão que a tela leu (`p_versao_esperada`). Leitura da janela: `src/lib/financeiroDoJob.ts` (job, cobrança com versão, notas, recebimentos, links assinados); custos e pagamentos a fornecedores seguem só para coordenação e financeiro (RLS de `custos` e `pagamentos_fornecedores`, T-83). A auditoria de `jobs` já cobre a coluna.

---

## 9. Fase 6: painel, calendário, arquivo, histórico (esboço)

> 07/12/2026: o histórico das planilhas **não entra** no sistema. `historico_planilhas` e `siglas_legadas` (aqui, em §2.1, §3.1, §11 e §15.8) não serão criadas.

- Painel, calendário e arquivo são **visões/consultas** sobre as tabelas existentes; sem tabela nova (D30).
- **`historico_planilhas`** (somente leitura): colunas normalizadas (`job_numero`, `orcamento_numero`, `cliente`, `prazo date`, `servico`, `idioma_origem`, `idioma_destino`, `palavras`, `formatacao`, `processos jsonb` com `[sigla, executor, INT/EXT]`) + `bruto jsonb` (registro original). Profundidade da normalização sensível a T-21. Registro suspeito (job 22933 / orç. 37164) e erros de digitação tratados na importação.
- **`siglas_legadas`**: `sigla text` PK, `etapa_cod` (FK `tipos_etapa`, nulo = sem equivalente), `observacao`. Cobre CONS, DSP TRD, DSP REV, MMI, MMF, IMP, BI, SRT, APL, CONF LEG, REV TRD, INT, EQUIP e as siglas de assinatura por pessoa (`docs/12` §4), e as siglas antigas de idioma (ING, ESP, FRA…).

---

## 10. Fase 7: migração final (tabelas de apoio)

- **`importacoes`**: `id`, `fonte` (`prototipo`, `planilha`), `arquivo` (nome, sem conteúdo), `iniciada_em`, `concluida_em`, `contagens jsonb` (lidos, inseridos, atualizados, ignorados por tabela), `por`.
- **`importacao_ocorrencias`**: `importacao_id`, `tabela`, `id_legado`, `tipo` (`ignorado`, `ajustado`, `duvida`), `mensagem`. Serve para a conferência com a Fernanda. **Não** guarda o registro bruto (pode conter dado sensível).
- A importação faz *upsert* por `id_legado` (§1.7) e grava `origem`. Nenhuma outra tabela nova; T-23 já usa este mecanismo na Fase 1 (podendo criar estas duas tabelas antes, se quiser o registro desde o início).

---

## 11. Enums

| Enum | Valores | Origem | Tarefa |
|---|---|---|---|
| `perfil` | `coordenacao`, `comercial`, `financeiro`, `executor` | fundação; `docs/03` | existe |
| `tipo_pessoa` | `INT`, `EXT` | fundação; `docs/06` | existe |
| `moeda` | `BRL`, `USD`, `EUR`, `CAD` | `docs/08`; protótipo `MOEDA_OPTS` l. 145 (T-140: só `BRL` em uso, travado por `check`; `USD`, `EUR` e `CAD` ficam no enum até a parte 7 da T-140) | T-17 (primeira a usar; a T-14 usa `text`); `EUR` e `CAD` na T-122 |
| `origem_registro` | `sistema`, `prototipo`, `planilha` | D8 | T-16 |
| `regra_executor` | `capacidade`, `qualquer_executor`, `juramentado_do_par` | T-16 (R6, R7); protótipo `podeFazer` l. 916, `EXEC_FIX` l. 899 | T-16 |
| `tipo_contador` | `orcamento`, `job` (a ordem é a ordem de travamento, §12) | `docs/04`; D19 | T-42 |
| `acao_auditoria` | `insert`, `update`, `delete` | D20 | T-15 |
| `categoria_externo` | `simples`, `juramentada`, `interpretacao` | `docs/06`; protótipo `CATS` l. 374 (`simples`, `jur`, `int`) | T-17 |
| `pagamento_fornecedor_modo` | `aprovacao`, `dias`, `mes20`, `outro`, `antecipado`, `combinado` | `docs/06`; `PAGMODOS` l. 372; formulário `pesForm` l. 1484 (`d30` = `dias` 30; `outro` com texto). `antecipado` ("Adiantado, antes do trabalho") e `combinado` ("caso a caso") aparecem sempre no formulário (T-169 B, resposta 29) | T-17 |
| `direcao` | `traducao`, `versao` | `docs/06` (`dir`: `trad`/`ver`); `RSERV` l. 1457 | T-17 (a T-18 reaproveita) |
| `unidade_regra` | `lauda`, `palavra`, `pagina`, `fixo`, `manual` | `docs/06`; `UNID` l. 371 | T-17 |
| `tipo_cliente` | `pf`, `pj`, `agencia`, `estrangeira` | `docs/08`; `CLITIPOS` l. 377 | T-18 |
| `documento_fiscal` | `nf`, `invoice`, `sem` | `docs/12` §2 Financeiro (`cond.doc`); `cpgSave` l. 1424 | T-18 |
| `modo_cobranca` | `antecipado`, `nota`, `mensal` | `docs/07`; `MODOS` l. 378 (sem `fatura`, #12) | T-18 |
| `tipo_valor` | `pct`, `valor` | `docs/04` (B.V. do cliente; desconto do orçamento na Fase 2) | T-18 |
| `servico_preco` | `simples`, `juramentada`, `revisao`, `diagramacao_pagina`, `imagem` | protótipo `tab`, `precoPag` (diagramação ou editoração, por página), `precoImg` (l. 272, 1824) | T-18 |
| `unidade` | `palavra`, `lauda`, `pagina`, `documento`, `imagem`, `minuto`, `hora` | `docs/04`; `UNIDADES` l. 376 (+ `imagem` do `precoImg`) | T-18 |
| `servico` | `simples`, `juramentada`, `certificada`, `revisao`, `video`, `transcricao`, `interpretacao`, `apostilamento` | `docs/04`, `docs/05`; `SERVICOS` l. 152, `MONO` l. 152 | T-51 |
| `formatacao` | `nao_aplicavel`, `diagramacao`, `imagens_diagramadas`, `imagens_texto_corrido`, `texto_corrido`, `editoracao` | `docs/04`; `FORMATACOES` l. 164 (as do histórico, `docs/12` §4, decididas na Fase 2) | T-51 |
| `entrega` | `digital`, `fisico` | `docs/04`; `ENTREGAS` l. 364 (combinações viram extras) | T-51 |
| `extra_tipo` | `cdt`, `apostila`, `reconhecimento_firma`, `etiqueta`, `taxa_servico`, `envio` | `docs/04`, `docs/12` §2; `ENTX` l. 171 | T-51 |
| `meio_envio` | `correios`, `motoboy` | protótipo (envio "Sedex" importa como `correios`) | T-51 |
| `legendagem` | `srt`, `queimada` | `docs/04` | T-51 |
| `prazo_tipo` | `ideal`, `fatal`, `data` | `docs/04` (`pzModo`) | T-51 |
| `motivo_arquivamento` | `recusado`, `sem_resposta`, `descartado` | `docs/04` (arquivar); `descartado` = "Descartar" (substitui o Excluir), só antes de enviar; o número não volta (T-52) | T-51, T-52 |
| `tipo_documento_gerado` | `docx`, `pdf` | D23 | T-66 |
| `origem_etapa` | `gerada`, `manual`, `correcao`, `rodada` | `docs/12` §2 Correções; T-60 D4 | Fase 3 (T-60) |
| `prazo_origem` | `manual`, `standby`, `pedido` | `docs/03`, `docs/05` | Fase 3 (T-73) |
| `prazo_situacao` | `pendente`, `autorizado`, `recusado`, `aplicado` | `docs/03` | Fase 3 (T-73) |
| `prazo_campo` | `entrega`, `cliente` | `docs/03`, T-74 R4/R8 | Fase 3 (T-74) |
| `tipo_aviso` | `disp`, `prio`, `pausa`, `pronto`, `faturar`, `aprovado`, `prazo_pedido`, `prazo_resposta`, `concluido` (aviso de conclusão à coordenação, sem tipo no protótipo), `nota` (nota de execução), `job_cancelado` (T-77: o job foi cancelado; texto sem dinheiro), `job_valor_mudou` (T-162 B5: o cliente aprovou o valor novo; valor no campo `valor`, nunca ao executor), `servico_retirado` (T-162 B4: serviço tirado do job; sem dinheiro), `conclusao_desfeita` (T-181: a conclusão de uma parte foi desfeita; sem dinheiro; `dados` = `etapa`, `parte`, `jobPronto`), `senha_redefinida` (T-152 C1: a coordenação trocou a senha da pessoa; sem dinheiro e nunca a senha; `dados` = `autor_nome`, `em`), `email_login_alterado` (T-182: um admin mudou o e-mail de recuperação da pessoa; `dados` = `autor_nome`, `em`, `email_mascarado`), `custo_informado` (T-195: valor a pagar a fornecedor ou tradutor de fora digitado ou mudado; só financeiro), `cobranca_mudou` (T-195: parcelas ou forma de pagamento de um job aprovado mudaram; só financeiro, sem dinheiro). Os dois da T-162 nascem na B1 e só entram em `src/lib/database.types.ts` e em `src/domain/avisos.ts` na parte que os usa (`servico_retirado` na B4; `job_valor_mudou` na B5) | `docs/08` Aviso; T-28 §4 | Fase 4 (T-61) |
| `evento_trabalho` | `iniciar`, `pausar`, `retomar`, `concluir`, `reabrir` | `docs/05`; Alterações item 10; T-60 D5 | Fase 3 (T-60) |
| `situacao_mudanca` | `aguardando`, `aprovada`, `descartada` | T-162 M7, M8, M16 | Fase 3 (T-162 B1) |
| `alvo_retirada` | `arquivo`, `destino`, `item` | T-162 M12 | Fase 3 (T-162 B1) |
| `classe_retirada` | `livre`, `comecada` (o "bloqueado" nunca sai, por isso não é valor) | T-162 M12 | Fase 3 (T-162 B1) |
| `tipo_nota` | `nf`, `invoice` | `docs/07` | Fase 5 (T-83) |
| `pendencia_faturamento` | `pc`, `dados`, `aprov`, `outro` | `docs/12` §2 (`fatPend`) | Fase 5 (T-83) |
| `base_vencimento` | `entrega`, `nota` | T-35, 3ª rodada, item 3 (de onde conta o vencimento do cliente) | Fase 5 (T-83 B2) |

Os nomes dos enums da T-17 (`direcao_servico`, `unidade_cobranca`, `modo_pagamento_fornecedor` na spec) cedem aos desta tabela, como a própria spec prevê.

**Listas que são tabela de referência, não enum**: funções da equipe (`funcoes`), idiomas (`idiomas`), etapas (`tipos_etapa`), condições de pagamento (`condicoes_pagamento`), formas de pagamento (`formas_pagamento`), taxa por arquivo (`taxas_arquivo`), modelos de documento (`modelos_documento`), siglas antigas (`siglas_legadas`). Candidatas a decidir na Fase 2: canal do orçamento e formatações do histórico.

**Status não é enum**: status do orçamento, status do job e situação financeira são calculados (§1.9).

---

## 12. Numeração no banco (D19)

Implementada na T-42 (N-10), migrações `20261206180000_numeracao.sql`, `20261206180100_numeracao_livre_vencido.sql` e `20261206180200_numeracao_ajuste_nulo.sql`. Tabelas em §4.19. Teste de permissões (T-04): casos `contadores`, `numeros_livres` e `liberar_numero` em `scripts/rls/casos/`.

- `contadores` guarda o último número por tipo; `numeros_livres` guarda números liberados.
- **Fila única por tipo.** Toda geração, liberação e ajuste do mesmo tipo trava a linha do contador (`select … for update` ou o próprio `update`) e espera a vez; a trava dura até o fim da transação de quem chamou. Com a fila única, número livre, sequência, liberação e ajuste nunca se cruzam (por isso não se usa `for update skip locked`). O volume é pequeno (dezenas por dia).
- **Ordem de travamento**: se uma transação mexe nos dois tipos, trava `orcamento` antes de `job` (a ordem do enum), para não haver impasse.
- `proximo_numero(tipo)` (`security definer`, `set lock_timeout = '5s'` só durante a chamada):
  1. Com login, só coordenação e comercial (`tem_perfil`); sem login (script, chave de serviço), liberado; anônimo, nunca.
  2. Trava a linha do contador.
  3. Entrega o **menor** livre com `numero <= ultimo` (livres acima do contador não valem, como o protótipo) e marca `usado_em`. Livre **vencido** (o número já está em uso, ex.: livres importados antes dos jobs na T-23) é descartado: marca `usado_em`, deixa registro na auditoria com `contexto` "numeração: livre N descartado (já em uso)" e passa ao próximo livre; nunca falha por isso (`20261206180100_numeracao_livre_vencido.sql`, revisão do PR #38).
  4. Sem livre: `ultimo + 1`, e **neutraliza** (marca `usado_em`) um livre igual ao novo número que tenha sobrado acima do contador depois de um ajuste para baixo, para ele nunca sair duas vezes.
  5. Se o número da sequência já está em uso (contador atrasado, ex.: depois de importação), erro: "O número N já está em uso. Ajuste o último número usado na numeração." O ajuste do último número resolve.
  6. Trava ocupada além de 5 s: erro "A numeração está ocupada por outra gravação. Tente de novo." (código `55P03`, `lock_not_available`; substitui o "busy" do protótipo).
- Chamada **na mesma transação** que grava. Se a transação falhar, o número volta (nada se perde, ao contrário de `sequence`). Testado com sessões simultâneas (T-42, C1–C6; na homologação até a T-187, hoje no banco descartável do CI).
- `liberar_numero(tipo, numero, motivo)` (mesmo perfil e `lock_timeout`): motivo vazio é erro; trava o contador; número `<= 0` ou acima do último usado é ignorado (`false`, como o protótipo); número ainda em uso é erro ("O número N ainda está em uso e não pode ser liberado."); já livre devolve `false`; reaproveitado antes, a mesma linha é **reaberta** (`usado_em = null`) e devolve `true`. Diferença deliberada do protótipo: liberar exatamente o último número **não** diminui o contador; o número vai para a lista de livres e é o próximo a sair do mesmo jeito.
- Orçamentos não se apagam (regra 7), então números livres de orçamento só vêm da importação; reaproveitá-los é decisão da Fase 2 (pergunta 4 da T-32). O mecanismo trata os dois tipos igual. Excluir orçamento **não** libera número (protótipo l. 1823 não é reproduzido): o "Descartar" da T-52 arquiva com o motivo `descartado` e o número fica com o orçamento descartado, então a sequência pode ter buracos (provisório; pergunta 1 da T-52). `descartar_orcamento` nunca chama `liberar_numero`.
- **Ajuste manual do último número**: coordenação e comercial, por `update contadores set ultimo = …` (política `contadores_alteracao` com `tem_perfil('{coordenacao,comercial}')`; grant só da coluna `ultimo`). O gatilho `contadores_antes_de_alterar()` recusa mudar `tipo`, valor negativo ("O último número usado não pode ser negativo."; nulo cai no `not null` da coluna, 23502) e **voltar** o contador para baixo do maior número em uso ("Não dá para voltar o último número de orçamento para X: o número Y já está em uso."); subir nunca é recusado. Preenche `atualizado_por` com quem ajustou. Cada ajuste e cada número novo deixam linha em `auditoria` (`ultimo` antes → depois, com o autor). O ajuste entra na mesma fila da geração.
- **Números em uso**: as funções internas `numero_em_uso(tipo, numero)` e `numero_maximo_em_uso(tipo)` olham `orcamentos.numero` (tipo `orcamento`) e `jobs.numero` (tipo `job`) **só se a tabela existir**; sem tabela, `false` / `0`. Tabela existente sem a coluna `numero` dá erro. `jobs.numero` nulo (aprovação desfeita) não conta.
- **Trabalho sem cobrança (T-120 B): números repetidos de propósito.** `jobs.numero` e `orcamentos.numero` deixaram de ser `unique` na tabela inteira: a unicidade (`jobs_numero_unico`, `orcamentos_numero_unico`) vale só onde `job_original_id is null`. O job ligado repete o número do job original e o orçamento interno repete o do orçamento dele (gatilhos conferem); `proximo_numero` não é chamado e **nenhum contador anda** ao criar e aprovar. `numero_em_uso` e `numero_maximo_em_uso` não mudam (contam as linhas ligadas junto com a original, mesmo número). Desfazer o trabalho sem cobrança deixa o job sem número e **não chama `liberar_numero`**; desfazer o original é recusado com trabalho sem cobrança ativo ligado, e não solta o número enquanto um ligado cancelado ainda o guarda (senão `liberar_numero` recusaria "ainda em uso"). Um ligado cancelado de um original desfeito continua mostrando o número, que pode ser de outro job depois: a tela usa `job_original_id` (não o número) para ir ao original.
- Números são `integer` com `unique` (exceto o trabalho sem cobrança, acima); orçamentos antigos com prefixo "U" guardam o texto em `numero_legado` e não passam pelo contador. Valores iniciais (`docs/04`): orçamento 34395, job 21465, conferidos na T-23 contra a exportação.
- Permissões: nenhum papel do app tem `execute` em `proximo_numero`, `liberar_numero` ou nas funções internas; `liberar_numero` só para a `service_role` (importação). Um número pedido por fora, numa chamada solta, seria gravado sozinho e viraria buraco na sequência.
- **Consolidação (T-32, D-02):** a numeração nasce adiantada, numa tarefa própria (N-10), porque a N-19 (número no primeiro salvamento) e a N-31 (número do job) precisam dela. A T-23 só confere os valores iniciais contra a exportação e, se preciso, corrige pelo ajuste auditado.

**Contrato para as próximas tarefas**
- **N-19**: o gatilho `before insert` de `orcamentos` chama `proximo_numero('orcamento')` e **tem de ser `security definer`** (o app não tem `execute`). Não gera número quando o `insert` já traz `numero` (importação). Manter os nomes `orcamentos.numero` e `jobs.numero` (são os que `numero_em_uso` lê).
- **N-31** (cumprido na T-63): `aprovar_orcamento` chama `proximo_numero('job')` depois de conferir tudo (recusa não gasta número); `desfazer_aprovacao` limpa `jobs.numero` e, por último, chama `liberar_numero('job', n, 'aprovação desfeita')`, na mesma transação. Aprovar de novo (o mesmo orçamento ou outro) reaproveita o menor número livre. A auditoria do contador e dos livres leva o contexto "aprovação: orçamento X → job N" / "aprovação desfeita: job N".
- **N-21**: o card mostra "Próximo orçamento / próximo job" com `proximoNumeroPrevisto` (`src/domain/numeracao.ts`), lê o valor digitado com `lerUltimoNumero` e grava o ajuste com `update` em `contadores`; a mensagem de recusa do banco aparece como está. `identificacaoPedido` monta "job_orçamento".
- **T-23**: corrige `contadores.ultimo` com o valor da exportação (update auditado, `app.contexto = 'importacao'`) e, se a pergunta 4 do desenvolvedor permitir, chama `liberar_numero` para cada livre (depois de acertar o contador, porque livre acima do último é ignorado).
- **T-107**: a homologação tem contador próprio e não afeta a produção. Desde a T-187 os dados de teste só existem no banco descartável do CI; na homologação os contadores voltaram a 34395 (orçamento) e 21465 (job) na limpeza de 21/12/2026.

---

## 13. Dados sensíveis e Storage

| Dado | Onde fica | Quem lê | Observação |
|---|---|---|---|
| CPF/CNPJ e contas de fornecedores e da equipe | `pessoas_dados_sensiveis` | coordenação, financeiro (grava: coordenação) | AGENTS.md regra 6 |
| CPF/CNPJ/Tax ID de clientes | `cliente_dados_fiscais` | coordenação, comercial, financeiro | D16 aprovada (§1.10 B) |
| CNPJ e chave Pix da empresa | `configuracao_empresa` | coordenação, comercial, financeiro | dado da empresa, não pessoal; não fica no código |
| Chave Pix própria do consultor (T-121; aposentada na T-175) | `consultores_pix` | só coordenação (ninguém grava) | a chave deixou de ser impressa (vale sempre a da empresa), então a exceção à regra 6 acabou; a linha fica guardada; a auditoria não copia o valor |
| Contato (e-mail, telefone) e observações de pessoas | `pessoas` | coordenação, comercial, financeiro; executor só a própria linha | não é dado sensível pela regra 6; T-152, Fernanda, rodada 5, resposta 35 |
| Contato de clientes | `clientes`, `cliente_solicitantes` | coordenação, comercial, financeiro | executor não lê |

**Storage (buckets privados, políticas por perfil em `storage.objects`)**

| Bucket | Conteúdo | Leitura | Gravação | Fase |
|---|---|---|---|---|
| `modelos` | modelos .docx (`word/<codigo>/<uuid>.docx`) e imagens de assinatura (`assinaturas/<pessoa_id>/<uuid>.png` ou `.jpg`); privado, até 5 MB, só .docx, PNG e JPEG | coordenação, comercial | coordenação, só em `word/` e `assinaturas/`; ninguém altera nem apaga (cada envio é objeto novo) | criado na T-66 |
| `orcamentos` | Word/PDF gerados | coordenação, comercial, financeiro | função de geração | 2 |
| `notas` | PDF de NF/invoice (`AAAA/<uuid>.pdf`); privado, até 10 MB, só PDF | coordenação, comercial, financeiro | coordenação, comercial, financeiro; ninguém altera nem apaga (cada envio é objeto novo) | criado na T-83 |
| `comprovantes-recebimento` | comprovante de pagamento do cliente, ligado ao job por `jobs.comprovante_path` (`AAAA/<uuid>.<ext>`); privado, até 10 MB, PDF, PNG e JPEG | coordenação, comercial, financeiro | coordenação, comercial (também anexa, T-29 pergunta 8) e financeiro; ninguém altera nem apaga | criado na T-83 |
| `comprovantes-pagamento` | não criado: o pagamento a fornecedor não guarda comprovante (T-29 pergunta 12, provisório) | — | — | — |
| `fichas` | ficha de cadastro de executor | coordenação, financeiro | coordenação | só se T-21 decidir guardar |

- Caminhos no banco (`*_path`) guardam a chave do objeto, nunca URL pública. Download por URL assinada de curta duração.
- Nada de dado real em migração, seed, teste ou doc.

---

## 14. Auditoria (D20)

Desenho da T-15:
- **Uma tabela genérica `auditoria`** (§4.20), imutável (gatilho recusa `update`/`delete`), preenchida só pelo gatilho `auditar()` (`security definer`), `after insert or update or delete`, por linha.
- **Ligar numa tabela**: `select public.ativar_auditoria('public.<tabela>', '<coluna-chave>', <sem_valores>);` na migração que cria a tabela (chave padrão `id`; `pessoa_id`, `cliente_id`, `codigo`, `nome` conforme a tabela). A guarda de `scripts/guardas.mjs` (T-15) exige essa linha para toda tabela criada, salvo a lista `SEM_AUDITORIA`.
- **Tabelas auditadas**: todas as de cadastro, referência, configuração, numeração, orçamento, job, alocação, financeiro (marcadas S ou S\* em §2.1).
- **Fora da auditoria** (entram em `SEM_AUDITORIA` na fase em que nascem, com justificativa na spec): a própria `auditoria`; tabelas que já são histórico só de inserção (`trabalho_eventos` (em `SEM_AUDITORIA` desde a T-60; gatilho recusa alterar e apagar), `avisos` (em `SEM_AUDITORIA` desde a T-61; gatilho recusa tudo além de `lido_em`, §7)); `orcamento_documentos` (em `SEM_AUDITORIA` desde a T-66; gatilho recusa alterar e apagar); `erros_sistema` (em `SEM_AUDITORIA` desde a T-10 B; só se grava por `registrar_erro` e ninguém altera nem apaga); `exportacoes` (em `SEM_AUDITORIA` desde a T-103; só se grava por `registrar_exportacao`); tabelas de importação e `historico_planilhas`.
- **O que se grava**: em `update`, só as colunas que mudaram (em `antes` e `depois`) e a lista `campos_alterados`; `update` que só muda `atualizado_em` não gera linha. Em `insert`, as colunas não nulas.
- **Tabelas sensíveis** (`pessoas_dados_sensiveis`, `cliente_dados_fiscais`): `sem_valores = true`; grava só `campos_alterados`, com `antes` e `depois` nulos. A auditoria **não** copia CPF, CNPJ, conta, chave Pix. `documentos_fiscais` e `documento_fiscal_jobs` têm "fiscal" no nome mas não guardam documento de pessoa: são auditadas com valores (lista `NAO_SENSIVEIS` da guarda, T-83).
- **Autor**: `por` = pessoa ligada a `auth.uid()` (sem filtrar `ativo`, para quem é desativado na mesma transação continuar identificado); sem login (`auth.uid()` nulo), `current_setting('prime.autor')` (gravado pelas funções `login_*` da T-19, que rodam com `service_role`, com o id da coordenação que agiu pela tela Acessos; ignorado quando há login, para ninguém se passar por outra pessoa); nulo em script. Também `usuario_auth`, `papel` e `contexto` (`app.contexto`, ex.: importação da T-23).
- Leitura: só coordenação (provisório). Sem `insert`/`update`/`delete`/`truncate` pelo app nem pela `service_role` (só `select`); os gatilhos `auditoria_imutavel` e `auditoria_sem_truncate` recusam alterar, apagar e esvaziar até para o dono do banco.
- **Históricos de negócio** que o usuário vê (`prazo_historico`, `standby_periodos`, `trabalho_eventos`) são tabelas próprias e não substituem a auditoria; a auditoria é a prova técnica de quem mudou o quê. `prazo_historico` é auditada desde a T-74 (a resposta ao pedido altera a linha).

---

## 15. Mapeamento protótipo → modelo

Fonte: `docs/08` (estrutura da exportação) e campos conferidos no protótipo (spec da T-12). "Calculado" = não gravado, derivado em `src/domain`. Toda conversão é feita pela importação (T-23 para cadastros; Fase 7 para pedidos e avisos).

### 15.1 Arquivo de exportação e `config`

| Campo | Destino |
|---|---|
| `exportadoEm` | descartado: metadado do arquivo (a importação registra o nome do arquivo em `importacoes.arquivo`) |
| `contagem` | descartado: conferência da importação (`importacoes.contagens` guarda a contagem do sistema novo) |
| `config.equipe.pessoas[]` | `pessoas` + tabelas de §15.3 |
| `config.contador.orc` | `contadores(tipo='orcamento').ultimo` |
| `config.contador.job` | `contadores(tipo='job').ultimo` |
| `config.contador.livres_orc[]` | `numeros_livres(tipo='orcamento')` |
| `config.contador.livres_job[]` | `numeros_livres(tipo='job')` |
| `config.contador.impPadrao` | `configuracao_empresa.imposto_padrao_pct` |
| `config.contador.metas['AAAA-MM']` | `metas_mensais(mes, valor, moeda='BRL')` (Fase 5) |
| `config.precos.apostila` | `configuracao_empresa.preco_apostila` |
| `config.precos.recFirma` | `configuracao_empresa.preco_reconhecimento_firma` |
| `clientes[]`, `pedidos[]`, `avisos[]` | §15.2, §15.4, §15.7 |

### 15.2 Cliente

| Campo | Destino |
|---|---|
| `id` | `clientes.id_legado` |
| `nome` | `clientes.nome` |
| `tipo` (Pessoa física, Pessoa jurídica, Agência, Empresa estrangeira) | `clientes.tipo` (`pf`, `pj`, `agencia`, `estrangeira`) |
| `documento` | `cliente_dados_fiscais.documento` |
| `email` | `clientes.email` |
| `tel` / `telefone` | `clientes.telefone` |
| `solicitantes[]` (`nome`, `email`) | `cliente_solicitantes` |
| `atendente` | `clientes.atendente_id` (via `pessoas.id_legado`) |
| `desde` | `clientes.cliente_desde` |
| `moeda` | `clientes.moeda` |
| `cond` / `cpg` | `clientes.condicao_pagamento` |
| `modo` | descartado: vem de `condicoes_pagamento.modo`; `fatura` (legado, #12) vira `documento_fiscal = 'invoice'` |
| `dias` | `clientes.condicao_dias` (dias efetivos, sempre gravados; `normalizarCondicao` da T-18) |
| `dfm` | descartado: `condicoes_pagamento.fora_o_mes` (código `dfm30`) |
| `cpgOutro` | `clientes.condicao_texto` |
| `docF` / `docFiscal` | `clientes.documento_fiscal` |
| `formaPag` | `clientes.forma_pagamento` (normalizado por `fpNorm`) |
| `valMin` | `clientes.valor_minimo` |
| `urg` / `urgPct` | `clientes.urgencia_pct` (vazio = 0) |
| `tab.simVer`, `tab.simTrad` | `cliente_precos` (`simples`, `versao` / `traducao`) |
| `tab.jurVer`, `tab.jurTrad` | `cliente_precos` (`juramentada`, `versao` / `traducao`) |
| `tab.rev` | `cliente_precos` (`revisao`, direção nula) |
| `tab.un_sim`, `tab.un_jur`, `tab.un_rev` | `cliente_precos.unidade` da linha correspondente (sem `un_*`, aplica `unDe`/`tabUn` do protótipo) |
| `preco`, `unidade` (legado, antes de `tab`) | `cliente_precos` (`simples`, ambas as direções), só quando não há `tab` (`tabDe`) |
| `precoPag` | `cliente_precos` (`diagramacao_pagina`, unidade `pagina`) |
| `precoImg` | `cliente_precos` (`imagem`, unidade `imagem`) |
| `regras` (texto "Particularidades do trabalho"; `docs/08` chama de preços, #15) | `clientes.particularidades_trabalho` |
| `regrasFin` | `clientes.particularidades_financeiro` |
| `bvTipo` | `clientes.bv_tipo` |
| `bvVal` | `clientes.bv_valor` (% ou valor, conforme `bv_tipo`) |
| `obs` | `clientes.obs` |
| `follow` | `clientes.follow_up_ultimo` |
| `followDias` | `clientes.follow_up_dias` (vazio = 30) |
| `pendente` | `clientes.pendente` |
| `status` | descartado: não existe no formulário do protótipo; se vier na exportação com valor de inativo, vira `ativo = false` |
| `atualizadoEm` | `clientes.atualizado_em` |

### 15.3 Pessoa (`config.equipe.pessoas[]`)

| Campo | Destino |
|---|---|
| `id` | `pessoas.id_legado` |
| `num` | `pessoas.num` |
| `nome` | `pessoas.nome` |
| `tipo` | `pessoas.tipo` |
| `funcao` | `pessoas.funcao` (FK `funcoes.nome`; função ausente da lista é inserida em `funcoes` antes); o perfil de acesso é escolhido no cadastro (T-16), não deduzido do texto |
| `uid` | descartado: identidade do claude.ai; o login novo é `pessoas.user_id` (T-19) |
| `assin` | `pessoas.nome_assinatura` (só internos; protótipo l. 1475) |
| `email` | `pessoas.email` |
| `tel` | `pessoas.telefone` |
| `cats[]` (`simples`, `jur`, `int`) | `externos.categorias` |
| `jur` | `externos.categorias` contém `juramentada` (`externos.juramentado` é coluna gerada) |
| `pares[]` (`"Inglês>Português"`) | `pessoa_pares` (nomes convertidos em `idiomas.codigo`) |
| `variante` | `externos.variante` |
| `regras[].cod` (`TRD`, `REV`, `ASS`, `*`) | `regras_cobranca.etapa_cod` (`*` = nulo) |
| `regras[].dir` (`trad`, `ver`, vazio) | `regras_cobranca.direcao` |
| `regras[].u` | `regras_cobranca.unidade` (preservada: bug 14) |
| `regras[].v` | `regras_cobranca.valor` |
| `regras[].n` | `regras_cobranca.palavras_por_lauda` |
| `regras[].f` | `regras_cobranca.faixas_digital` (texto convertido por `lerFaixas` em `{patamares, acrescimos}` de centavos); sem `f` em `pagina`, `v` vai para `valor` (páginas × valor) |
| `regras[].ff` | `regras_cobranca.faixas_fisico` |
| `pag.modo` (`aprov`, `d30`, `dias`, `mes20`, `outro`, `antecipado`, `combinado`) | `externos.pagamento_modo` (`aprov` → `aprovacao`; `d30` → `dias` 30; `outro` → `outro`; `antecipado` e `combinado` mantidos) |
| `pag.dias` | `externos.pagamento_dias` |
| `pag.txt` | `externos.pagamento_texto` |
| `formaPag` | `externos.forma_pagamento` |
| `dadosPag` | `pessoas_dados_sensiveis.dados_pagamento` (texto como veio; estruturação em `documento`/`contas` só por script, sem abrir o dado no contexto) |
| `obs` | `pessoas.obs` |
| `_ult` | descartado: estado temporário da tela (último par digitado) |
| Capacidades fixas por nome (`CAP`, `EXEC_FIX`, `docs/06`) | `pessoa_capacidades` dos internos (PR JUR de Ranieri e Vitor com `prioridade > 0`; Kaylane e Bruna com PR JUR `prioridade 0`; TRD da Fernanda com `par_raro`) |
| Nomes no topo da TRD (`TRD_EXT_COMUNS`) e ASS mais comuns (`EXEC_FIX.ASS`) | `pessoa_capacidades` do externo (etapa TRD ou ASS, `prioridade = 1`) |

### 15.4 Pedido (orçamento e job)

| Campo | Destino |
|---|---|
| `id` | `orcamentos.id_legado` e `jobs.id_legado` |
| `numero` | `orcamentos.numero` (texto com "U" → `numero_legado`) |
| `job` | `jobs.numero` |
| `status` = `orcamento` | calculado: orçamento sem job ativo |
| `status` = `aprovado` | existe job com a aprovação não desfeita (`jobs.aprovacao_desfeita_em` nulo; o cancelado conta), como `orcamento_tem_job`; aprovado em `jobs.aprovado_em` |
| `status` = `entregue` | `jobs.liberado_em` preenchido |
| `status` = `recusado` | `orcamentos.arquivado_em` preenchido |
| `status` = `cancelado` | `jobs.cancelado_em` preenchido |
| `rascunho` | descartado: "A completar" é calculado pela validação |
| `importado` | `orcamentos.origem = 'planilha'` |
| `clienteId` | `orcamentos.cliente_id` |
| `clienteNome` | `clientes.nome` de um cliente `pendente` criado na importação quando não há `clienteId` |
| `clienteTipo` | `clientes.tipo` (e congelado em `jobs.orcamento_aprovado`) |
| `contato` | `orcamentos.solicitante_id` (se casar com solicitante) ou `orcamentos.solicitante_nome` |
| `consultor` | `orcamentos.consultor_id` |
| `coordenador` | `orcamentos.coordenador_id` |
| `canal` | `orcamentos.canal` |
| `criadoEm` | `orcamentos.criado_em` |
| `recebidoEm` | `orcamentos.recebido_em` |
| `enviadoEm` | `orcamentos.enviado_em` |
| `aprovadoEm` | `jobs.aprovado_em` |
| `recusadoEm` | `orcamentos.arquivado_em` |
| `entregueEm` | `jobs.liberado_em` |
| `atualizadoEm` | `orcamentos.atualizado_em` |
| `itens[]` | `orcamento_itens` (§15.5) |
| `servico`, `servicos[]`, `de`, `para`, `palavras`, `arquivos`, `paginas`, `formatacao`, `entrega`, `tj` (resumo) | descartados: calculados a partir dos itens (visão de lista) |
| `moeda` | `orcamentos.moeda` |
| `qtd`, `preco`, `unidade` (legado) | convertidos em um `orcamento_itens` (unidade, quantidade, preço) |
| `urgente` | `orcamentos.urgente` |
| `urgPct` | `orcamentos.urgencia_pct` |
| `dscTipo` | `orcamentos.desconto_tipo` (`tipo_valor`) |
| `dscPct` | `orcamentos.desconto_pct` |
| `desconto` | `orcamentos.desconto_valor` |
| `bv` | descartado: tem B.V. = `orcamentos.bv_valor` não nulo (`bv_tipo` é sempre preenchido) |
| `bvTipo`, `bvVal` | `orcamentos.bv_tipo`, `bv_valor` |
| `valMin` | `orcamentos.valor_minimo` |
| `semMin` | `orcamentos.dispensa_minimo` |
| `totalSist` | `orcamento_opcoes.total_sistema` |
| `totalMan` | `orcamentos.total_manual` (do pedido, como no protótipo; T-51 D4) |
| `opcoes` | `orcamentos.com_opcoes` (caixa "o cliente vai escolher"); com ela, cada serviço é uma opção, e os ligados (versão dupla, "+ idioma") ficam na mesma (T-196) |
| `opcMesmo` | `orcamentos.opcoes_mesmos_arquivos` |
| `opcEscolhida` | `orcamento_opcoes.escolhida` e `jobs.opcao_id` |
| `valArq` | `orcamentos.valor_por_arquivo` |
| `cond.modo` | descartado: vem de `condicoes_pagamento.modo` da condição escolhida (`fatura` → condição de nota + `documento_fiscal = 'invoice'`, #12; T-51 D5) |
| `cond.cpgTxt` | `orcamentos.condicao_pagamento` (por texto) e `condicao_texto` em "outro" |
| `cond.dias` | `orcamentos.condicao_dias` |
| `cond.doc` | `orcamentos.documento_fiscal` |
| `cond.dfm` | descartado: vem de `condicoes_pagamento.fora_o_mes` (condição `dfm30`; T-51 D5) |
| `formaPag` | `orcamentos.forma_pagamento` |
| `obs` | `orcamentos.obs` |
| `obsFat` | `orcamentos.obs_faturamento` |
| `prazo`, `prazoHora` | `orcamentos.prazo`, `prazo_hora` (e cópia atual em `jobs.prazo`, `prazo_hora`) |
| `prazoCli` | `orcamentos.prazo_cliente` (e `jobs.prazo_cliente`) |
| `prazoTipo` (`Ideal`/`Fatal`), `pzModo` (`ideal`/`fatal`/`data`) | `orcamentos.prazo_tipo` (os dois viram um) |
| `pzDias` | `orcamentos.prazo_dias` |
| `pzCliDias` | `orcamentos.prazo_cliente_dias` |
| `pzMan` | `orcamentos.prazo_manual` |
| `prazoHist[]` (`de`, `deH`, `para`, `paraH`, `motivo`, `por`, `aut`, `em`, `recusado`) | `prazo_historico` (`campo`, `de_data`, `de_hora`, `para_data`, `para_hora`, `motivo`, `solicitado_por`, `respondido_por`, `solicitado_em`, `situacao`, `motivo_resposta`; o protótipo só tinha o prazo de entrega, o prazo ao cliente é o `campo = 'cliente'`) |
| `pzReq` (`para`, `hora`, `motivo`, `por`) | `prazo_historico` com `situacao = 'pendente'`, `origem = 'pedido'`, `campo = 'cliente'` ou `'entrega'` (T-74 e T-161: o pedido é de um prazo só e quem responde é o comercial, não o consultor do job) |
| `procs[]` | `job_etapas` + `job_etapa_partes` (§15.6) |
| `alc` | descartado: ALC é status calculado |
| `stby` | descartado: existe `standby_periodos` com `fim` nulo |
| `stbyMotivo`, `stbyDesde` | `standby_periodos.motivo`, `inicio` (período aberto) |
| `stbyHist[]` (`de`, `ate`, `motivo`, `dias`) | `standby_periodos` (`inicio`, `fim`, `motivo`, `dias_uteis_parados`; `prorrogacao_aplicada_em` preenchido) |
| `pronto`, `prontoEm` | `jobs.pronto_em` |
| `previa` | `orcamentos.previa` (páginas previstas em `orcamento_item_paginas_previstas`, por item) |
| `docFinalEm` | `orcamentos.documento_final_em` (só a função da N-27 grava) |
| `valRevisto` | `orcamentos.valor_revisto_de`, `valor_revisto_para`, `valor_revisto_em` (só a N-27 grava) |
| `orgRenomeado` | `jobs.arquivos_renomeados` |
| `pastaTransferida` | `jobs.pasta_transferida` |
| `pagamentos[]` (`valor`, `data`, `forma`, …) | `recebimentos` |
| `comprovante` (do recebimento) | `jobs.comprovante_path` (o comprovante fica no job, T-32 D-21) |
| `fin.doc` | `documentos_fiscais.numero` (+ `tipo` pela `documento_fiscal` do job) e `documento_fiscal_jobs`; nota estornada fica com `estornado_em` |
| `fin.emissao` | `documentos_fiscais.emissao` |
| `fin.venc` | `documentos_fiscais.vencimento` |
| `fin.prevReceb` / `recPrev` | `jobs.previsao_recebimento` (só o manual; as demais regras são calculadas) |
| `fatPend` (`tipo`, texto) | `pendencias_faturamento` |
| `pc` | `jobs.pedido_compra` |
| `impPct` | `jobs.imposto_pct` |
| `orcSnap` | `jobs.orcamento_aprovado` (`jsonb`) |

### 15.5 Item (`itens[]`)

| Campo | Destino |
|---|---|
| `servico` | `orcamento_itens.servico` |
| `de` | `orcamento_itens.idioma_origem` |
| `deMais` | item próprio com `orcamento_itens.item_origem_de_id` apontando para o principal ("+ idioma" de origem) |
| `para`, `paras[]` | `orcamento_item_destinos.idioma_destino` (uma linha por destino) |
| `desc` (nomes separados por `;`) | `orcamento_item_arquivos.nome` |
| `arquivos` | descartado: contagem de `orcamento_item_arquivos` (sem nomes, a importação cria "Arquivo 1…n") |
| `arqPags[]` (`nome`, `pags`, `scan`, `imgs`, `dur`) | `orcamento_item_arquivos` (`nome`, `paginas`, `digitalizado`, `imagens`, `duracao_seg`) |
| `arqPal[]` (`nome`, `pal`) | `orcamento_item_arquivos.palavras` (digitadas); `palW` → `palavras_word` (contadas no Word) |
| `videos[]` (min/seg) | `orcamento_itens.videos_duracao_seg` (segundos; nulo = sem duração) |
| `prev` (páginas previstas) | `orcamento_item_paginas_previstas` |
| `palavras` | `orcamento_itens.palavras` |
| `paginas` | `orcamento_itens.paginas` |
| `imagens` | `orcamento_itens.imagens` |
| `formatacao` | `orcamento_itens.formatacao` |
| `fmtPreco` | `orcamento_itens.formatacao_preco_unitario` |
| `fmtTodos` | `orcamento_itens.formatacao_todos_arquivos` |
| `fmtArqs` | `orcamento_itens.formatacao_qtd_arquivos` |
| `un` | `orcamento_itens.unidade` |
| `qtd` | `orcamento_itens.quantidade_manual` |
| `preco` | `orcamento_item_destinos.preco_unitario` (destino único) |
| `precoAutoV` | `orcamento_itens.preco_sugerido` |
| `precosL[]` | `orcamento_item_destinos.preco_unitario` (por destino) |
| `taxasArq[]` | descartado: a taxa por arquivo é calculada (`taxas_arquivo` × arquivos) |
| `semTaxa` | `orcamento_itens.sem_taxa_arquivo` (por item, como no protótipo; T-51) |
| `entrega` | `orcamento_itens.entrega` + `orcamento_item_extras` (CDT, apostila, reconhecimento, etiqueta) |
| `envio` | `orcamento_item_extras` (`tipo = 'envio'`, `meio_envio`: "Correios" e "Sedex" → `correios`, "Motoboy" → `motoboy`) |
| `envDias` | `orcamento_item_extras.dias_uteis` (envio) |
| `cdtDias`, `apoDias`, `recDias` | `orcamento_item_extras.dias_uteis` (cdt, apostila, reconhecimento) |
| `xCdt`, `xApo`, `xRec` | `orcamento_item_extras.valor` (CDT: total; apostila e reconhecimento: por unidade, nulo = padrão do cartório) |
| `xTaxa` | `orcamento_item_extras` (`taxa_servico`) |
| `xEnvio` | `orcamento_item_extras` (`envio`).`valor` |
| `legenda` | `orcamento_itens.legenda` |
| `legTipo` | `orcamento_itens.legendagem` (`srt`, `queimada`) |
| `legOrd` | `orcamento_itens.legenda_antes` |
| `mesmo` | `orcamento_itens.mesmo_arquivo_anterior` |
| `etapa` (1 ou 2) | `orcamento_itens.dupla_etapa` |
| `dupla` | `orcamento_itens.dupla_grupo` |
| `direto` | `orcamento_itens.dupla_direta` |
| `cots[destino]` (`forn`, `valor`, `prazo`, `pct`, `estimado`) | `orcamento_item_destinos` (`fornecedor_id`, `fornecedor_valor` + `fornecedor_moeda`, `fornecedor_prazo_du`, `acrescimo_pct`, `estimada`; valor ao cliente digitado em `valor_cliente_manual`); nome sem cadastro cria `pessoas` EXT `pendente` |
| `cots[destino].pros[]` (intérpretes) | `orcamento_destino_profissionais` (`pessoa_id`, `valor`) |
| `tj` (texto, ex.: `0609 Liv B-2026`) | `tjs` (texto interpretado na importação) |
| `tjDe`, `tjAte` | `tjs.numero` (um por arquivo, de `tjDe` a `tjAte`) |
| `tjLivro` | `tjs.livro` |
| `pzDias` | `orcamento_opcoes.prazo_dias` (com "o cliente vai escolher"; um prazo por opção, o maior entre os itens ligados, T-196) |
| `prazoOpc` | `orcamento_opcoes.prazo` |

### 15.6 Processo (`procs[]`) e partes

| Campo | Destino |
|---|---|
| `cod` | `job_etapas.etapa_cod` |
| `it` | `job_etapas.item_id` |
| `lg` | `job_etapas.destino_id` |
| `exec` | `job_etapa_partes.executor_id` (parte única quando não há `partes[]`) |
| `prazo`, `hora` | `job_etapa_partes.prazo`, `prazo_hora` |
| `feito` | `job_etapa_partes.concluida_em` não nulo |
| `feitoEm` | `job_etapa_partes.concluida_em` (só a data, quando falta `feitoTs`: entra ao meio-dia de São Paulo, 15:00 UTC, para não cair no dia anterior) |
| `feitoTs` | `job_etapa_partes.concluida_em` + `trabalho_eventos(concluir)` |
| `iniciado` | `job_etapa_partes.iniciada_em` + `trabalho_eventos(iniciar)` |
| `pausado` | `job_etapa_partes.pausada` |
| `pal` | `job_etapa_partes.palavras` |
| `palArqs[]` (`arq`, `pal`) | `parte_arquivo_palavras` (uma linha por arquivo, D3) |
| `palContadas` | `job_etapa_partes.palavras_contadas` |
| `prio` | `job_etapa_partes.priorizada_em` (instante; sem instante no protótipo, o da importação) |
| `rod` | `job_etapas.rodada` (e `origem = 'rodada'` quando maior que 1) |
| `cor` | `job_etapas.origem = 'correcao'` |
| `comErros` | `job_etapas.com_erros` |
| `docs` | `job_etapa_partes.documentos` |
| `custoMan` | `custos.valor_manual` (texto "1.234,56" convertido sem `float`) |
| `pago` | `custos.pagamento_id` apontando para pagamento em vigor (estornado = volta ao "a pagar") |
| `pagoEm` | `pagamentos_fornecedores.data` (nada antigo migra, T-35 resposta 1: o financeiro começa vazio) |
| `par` | `job_etapas.revisao_paralela` |
| `revFin` | `job_etapas.revisor_finaliza` |
| `ext` | descartado: derivado de `pessoas.tipo` do executor |
| `partes[]` | `job_etapa_partes` (uma linha por parte) |
| `partes[].arqs` | `parte_arquivos` |
| `pc.arq` (parciais) | `job_parciais.arquivo_id` |
| `partes[].exec`, `prazo`, `hora`, `feito`, `feitoEm`, `feitoTs`, `iniciado`, `pausado`, `pal`, `palArqs`, `palContadas`, `prio` | mesmas colunas de `job_etapa_partes` / `parte_arquivo_palavras` acima |

### 15.7 Aviso (`avisos`)

| Campo | Destino |
|---|---|
| `tipo` | `avisos.tipo` (`pzReq` → `prazo_pedido`, `pzResp` → `prazo_resposta`; o aviso de conclusão, sem tipo no protótipo, → `concluido`; a nota de execução → `nota`) |
| `para` (`exec`, `comercial`, `fin`, `consultor`, `coord`) | `avisos.pessoa_id` (papel resolvido em uma linha por pessoa) |
| `exec` | `avisos.pessoa_id` quando `para = exec` |
| `cons` | `avisos.pessoa_id` quando `para = consultor` |
| `pedidoId` | `avisos.job_id` (via `jobs.id_legado`) |
| `job` | descartado: obtido de `jobs.numero` |
| `cliente` | descartado: obtido do job |
| `cod` | `avisos.parte_id` (etapa do aviso; resolvido na importação quando possível) |
| `docs[]`, `palavras`, `prox`, `precisaAlocar` | `avisos.dados` (objeto JSON; `docs[]` também pode ir no texto) |
| `txt` | `avisos.texto` |
| `valor` | `avisos.valor` + `avisos.moeda` (do orçamento) |
| `por` | `avisos.criado_por` |
| `em` | `avisos.criado_em` |
| `lido` | `avisos.lido_em` (data da importação quando `true`) |

Avisos antigos já lidos podem simplesmente não ser importados (decisão da Fase 7).

### 15.8 Histórico das planilhas (`dados/historico_planilhas.json`)

> Sem efeito desde 07/12/2026 (ver §9).

| Campo | Destino |
|---|---|
| `j` (`job_orçamento - Cliente`) | `historico_planilhas.job_numero`, `orcamento_numero`, `cliente` |
| `pr` (`[cod, executor, INT/EXT]`) | `historico_planilhas.processos` (siglas via `siglas_legadas`) |
| `serv`, `de`, `para`, `pal`, `fmt` | `historico_planilhas.servico`, `idioma_origem`, `idioma_destino`, `palavras`, `formatacao` |
| `n`, `o`, `c`, `st`, `ex`, `pe`, `co` | `historico_planilhas.bruto` (normalização decidida na Fase 6, com o significado de cada chave) |

### 15.9 Planilha de clientes (T-126)

Carga da planilha de clientes (aba `Clientes`, 652 linhas, tudo em reais) por script (parte 2 da T-126), sem conectar a nada nos testes; rastro `origem = 'planilha'` e `id_legado = 'planilha:clientes:' + 20 primeiros caracteres do SHA-256 da chave do nome` (§1.7; rodar de novo não duplica). Respostas do desenvolvedor de 21/12 (`gestao/tarefas/T-126.md`).

| Planilha | Destino |
|---|---|
| Empresa | `clientes.nome` (aparado, espaços únicos). Vazio = recusa |
| Follow (data) / (texto) | `follow_up_ultimo` / observações "Follow: …" |
| Ramo, Banco | observações "Ramo: …", "Banco: …" |
| Cliente desde (data) / (texto) | `cliente_desde` / observações |
| Contato | um `cliente_solicitantes` (nome = texto da célula, sem e-mail) |
| Endereço | `cliente_dados_fiscais.endereco` (§4.18) |
| Particularidades | `particularidades_trabalho` |
| E-mail com ao menos um e-mail válido / sem nenhum | `email` (texto inteiro) / observações |
| Telefone | `telefone` (célula numérica vira inteiro em texto) |
| Prazo Pagto | `condicao_pagamento`, `condicao_dias`, `condicao_texto`: "à vista" ou "antecipado" sem número = `avista`; "mensal" = `mensal` (com o número, se houver); "30/60" = `d3060`; N com condição própria (14, 15, 21, 28, 30, 60, 90) = `dN`; outro N, "úteis" ou outra barra = `outro` com o texto; sem número = sem condição e texto nas observações |
| Forma Pagto | `forma_pagamento`: começa com pix, transfer ou depósito = `transferencia_pix` (`fpNorm`); boleto; PayPal; outra = sem forma e texto nas observações |
| Simples V/T, Juramentada V/T, Revisão | `cliente_precos` (`simples`/`juramentada` × `versao`/`traducao`; `revisao` sem direção). Unidade pelo valor: abaixo de R$ 1 = palavra, senão lauda (também na juramentada; resposta 6). Texto, zero ou grupo com unidades diferentes = observações "Preço … na planilha: …" |
| Obs | `obs` (primeiro), seguido das linhas acima, uma por linha |
| (fixo) | `tipo` nulo (§4.15), `moeda` BRL, `documento_fiscal` `nf`, `atendente_id` nulo, ativo, não pendente |

Cores do nome, CPF/CNPJ (não há coluna) e PF/PJ não entram (respostas 1 a 3).

---

## 16. Bugs de `docs/12` §5 evitados pelo modelo

| Bug | Como o modelo impede |
|---|---|
| 1. Dinheiro em `float`; `custoMan` como texto | `numeric(14,2)`/`numeric(14,4)` no banco, centavos no domínio, faixas em `jsonb` de centavos inteiros; importação converte "1.234,56" sem `float` |
| 2. Moedas misturadas | `moeda` em toda linha com valor; cotação com `fornecedor_moeda` própria; nada soma moedas diferentes; **sem objeto desde a T-140 (09/12/2026)**: tudo é em `BRL` por `check`, sem câmbio; `valor_brl` fica sempre nulo |
| 3. Desmarcar etapa apaga pagamento | etapa tem `removida_em` (não se apaga); `custos` e `pagamentos_fornecedores` são tabelas próprias sem `delete`; FK `restrict` (parte com custo não se apaga); pagamento só se estorna |
| 4. "A pagar" recalcula com a regra nova | `custos.valor_final` gravado no custo manual ou no pagamento e congelado enquanto o pagamento estiver em vigor (gatilho `custos_valida`, T-83); regras com vigência |
| 5. Partes com fornecedores diferentes | toda etapa tem partes; `custos` é por parte (`parte_id unique`; também `destino_id` e `profissional_id` sem etapa) |
| 6. ASS gratuita por TRD em qualquer item | custo chega a `job_etapas.item_id`; a regra de domínio compara a TRD **do mesmo item** |
| 7. Aprovar regenera etapas | etapas geradas uma vez por `aprovar_orcamento`; nenhuma função regenera por cima |
| 8. Prorrogação de stand by aplicada duas vezes | `standby_periodos.prorrogacao_aplicada_em` + um período aberto por job |
| 10. Identidade e regras pelo primeiro nome | `pessoas.id`/`user_id`, `funcoes`, `pessoa_capacidades`, `pessoas.nome_assinatura`, `assinaturas_consultores`, `orcamento_item_destinos.fornecedor_id` |
| 12. Aviso "faturar" com `doc = sem` | `documento_fiscal` enum no cliente/orçamento; a função de liberação não cria aviso quando é `sem` |
| 14. Unidade da regra perdida ao salvar | enum `unidade_regra` com 5 valores + `check` por unidade + faixas digital/físico separadas, validadas por `faixas_validas`; por página sem faixas guarda `valor` |
| 15. Exclusão física; ids `Math.random` | sem política nem grant de `delete`; ligações com `ativo`; `gen_random_uuid()` |
| 16. CNPJ, Pix, cargos e nomes no código | `configuracao_empresa`, `assinaturas_consultores` |
| 17. Chinês e Mandarim duplicados | `idiomas` com `nome unique` e uma linha `zh` |

### 16.2 Casos de borda cobertos

| Caso | Como o modelo cobre |
|---|---|
| Orçamento em USD com cotação do fornecedor em BRL | **Sem objeto desde a T-140 (09/12/2026):** orçamento e cotação do fornecedor são sempre `BRL` |
| Valor zero (correção com custo 0) | nova etapa com `origem = 'correcao'`, `correcao_de_id`; `custos.valor_final = 0` é válido (`check >= 0`) |
| Stand by entrando e saindo duas vezes | duas linhas em `standby_periodos`, cada uma com sua `prorrogacao_aplicada_em`; `prazo_historico` com `origem = 'standby'` e `standby_id` |
| Feriado móvel (Sexta-feira Santa) | calculado em `src/domain` a partir da Páscoa (T-13); não depende de linha na tabela |
| Nota mensal com vários jobs | um `documentos_fiscais` + várias linhas em `documento_fiscal_jobs` |
| Etapa dividida com fornecedores diferentes | uma `job_etapas`, várias `job_etapa_partes` com `executor_id` diferentes, um `custos` por parte |
| Orçamento com opções | várias `orcamento_opcoes`; a escolhida em `escolhida` e `jobs.opcao_id`; total listado = menor (domínio) |
| Versão dupla com estimativa | dois itens com o mesmo `dupla_grupo` (`dupla_etapa` 1 e 2); a cotação da etapa 2 com `estimada = true` |

---

## 17. Decisões pendentes

### 17.1 Perguntas da T-20 (Fase 1): as duas saídas

> 07/12/2026: #10 respondida (financeiro sem Calendário nem fila da equipe, altera clientes, só consulta dados dos externos, no job vê só a situação) e #15 respondida (preço por idioma, T-123). #1 e #2 (italiano e alemão) seguem para a 2ª rodada.

| Pergunta | Onde bate | Resposta A | Resposta B | Muda estrutura? |
|---|---|---|---|---|
| #1 Italiano é raro? | `idiomas` (linha `it`): `orca_interno`, `raro_juramentada`, `raro_simples` | **Não é raro** (glossário): `orca_interno = true` | **É raro / cota externo** (protótipo, padrão provisório): `orca_interno = false`; se também na juramentada, `raro_juramentada = true` | Não: só dados |
| #2 Alemão raro na simples? | `idiomas` (linha `de`): `raro_simples`; `pessoa_capacidades` | **Equipe também traduz**: `raro_simples = false` | **Só externo** (protótipo, provisório): `raro_simples = true` | Não: só dados |
| #10 O que o financeiro vê e grava | políticas RLS (§3.1, células "#10") | **Tudo** (protótipo, provisório): lê jobs, etapas, partes, calendário; grava clientes (T-18); só lê regras de cobrança e dados bancários (T-17) | **Só financeiro, orçamentos, clientes, externos, arquivo**: remove as políticas de leitura do financeiro em `job_etapas`, `job_etapa_partes` e visões de produção; e/ou dá gravação em `regras_cobranca` e `pessoas_dados_sensiveis`, ou tira a gravação em clientes | Não: só políticas |
| #15 Preço por par? | `cliente_precos.idioma_origem/destino` | **Por serviço e direção** (protótipo): colunas nulas | **Por par**: colunas preenchidas; a busca de preço tenta o par e cai no geral | Não: só dados (e regra de domínio de busca) |

> **#15 encerrada em 09/12/2026 (T-123):** vale a resposta A para o cliente (por serviço e direção, colunas nulas) e o preço por idioma vem de uma tabela padrão da Prime (`precos_padrao`, §4.17a), sem faixas por idioma e sem moeda estrangeira.

### 17.2 Demais contradições de `docs/12` §3 (por fase)

| # | Assunto | Entidade afetada | Fase em que se decide | Como o modelo absorve |
|---|---|---|---|---|
| 1 | Italiano raro | `idiomas` | 1 (T-20) | dado (§17.1) |
| 2 | Alemão raro na simples | `idiomas`, `pessoa_capacidades` | 1 (T-20) | dado (§17.1) |
| 3 | TJ obrigatório para EN/ES/FR × só EN | `idiomas.exige_tj` | 3 | dado (provisório: EN, ES, FR, como `tjReq`) |
| 4 | Prazo do fornecedor + 3 d.u. | `configuracao_empresa.folga_fornecedor_du` | 2 | dado + regra de domínio |
| 5 | Versão dupla direta (só ES↔EN × qualquer par PT/EN/ES/FR) | `orcamento_itens.dupla_direta` | 2 | regra de domínio |
| 6 | Taxa por arquivo mínima × somada | `taxas_arquivo` | 2 | regra de domínio |
| 7 | ALC some ao iniciar × ao concluir | `job_etapa_partes.iniciada_em`/`concluida_em` | 3 | regra de domínio (o protótipo tem bug; seguir `docs/02`) |
| 8 | Opção "TRD/REV" (revisão em paralelo) | `job_etapas.revisao_paralela` | 3 | manter ou não criar a coluna |
| 9 | Liberação direta pela coordenação | `jobs.pronto_em`, `liberado_em`; função `liberar_job` | 5 | regra/permissão |
| 10 | O que o financeiro vê | políticas | 1 (T-20) | políticas (§17.1) |
| 11 | Dias corridos × úteis em vencimento e follow-up | `documentos_fiscais.vencimento`, `custos.vencimento`, `clientes.follow_up_*` | 5 | regra de domínio (colunas são `date`) |
| 12 | Modo `fatura` | enum `modo_cobranca` sem `fatura`; `documento_fiscal` | 2/5 | importação converte |
| 13 | Custo interno | possível `custos_internos` ou custo por lauda em `pessoa_capacidades`/`pessoas` | 5 | entidade nova se aprovada; não bloqueia |
| 14 | "Aguardando informação do cliente" | possível `orcamentos.aguarda_cliente` | 2 | coluna nova se aprovada |
| 15 | Campos de cliente (preço por par, `regras` texto) | `cliente_precos`, `clientes.particularidades_trabalho` | 1 (T-20) | dado (§17.1) |

Resolvidas em 07/12/2026: #3, #6, #8, #9, #10, #11, #13 e #15 (decisões em `docs/12` §3). Para a Fase 5:
- **Moedas**: `EUR` e `CAD` já no enum (T-122, fornecedores). **Substituído pela T-140 (09/12/2026):** nenhuma moeda estrangeira, sem cotação do dia; `recebimentos.cotacao`/`valor_brl` ficam sempre nulos (T-83 D2 e pergunta 11 sem objeto); margem e totais em reais.
- **Base do vencimento**: por cliente, a partir da entrega ou da nota; sábado, domingo e feriado passam ao próximo dia útil; vale para tradutores.
- **30/60**: duas parcelas com valores variáveis; "30/60/90" = três. Banco na T-83 B2 (`job_parcelas`, `condicoes_pagamento.parcelas_dias`, nota única ou por parcela); a base do vencimento ("entrega" ou "nota") fica no cliente e pode ser ajustada no job (`vencimento_base`). Regras provisórias P-01 a P-46 na spec da T-83 (§15), cada uma marcada no código ("Provisório P-xx"): P-44 (o vencimento sugerido nunca fica antes da emissão da nota; `parcelas.ts`), P-45 (base "nota" com uma nota por parcela: cada parcela conta da emissão da sua nota; `parcelas.ts`) e P-46 (o antecipado continua sugerindo o vencimento a partir da emissão; `faturamento.ts`). O domínio liga na B3: situação, "A faturar", vencimento sugerido, "A receber"/"Vencidos" por parcela cobrada (só o saldo das parcelas vencidas conta como vencido) e baixa pelo saldo da linha. Quem registra os valores (T-83 B5, P-47 a P-53): o consultor, no orçamento (`orcamento_parcelas`, todas menos a última, que fica com o que sobrar); a aprovação copia para `job_parcelas`.

Outras em aberto:
- **Fase 1**: ~~`pessoas.obs`, e-mail e telefone de externos legíveis por todos os logados~~ **resolvido** (Fernanda, rodada 5, resposta 35; T-152): contato e observações da equipe e dos externos são lidos por coordenação, comercial e financeiro; o executor lê só a própria linha de `pessoas` (política `pessoas_leitura`). "Vivian e Jeferson só assinam" (`docs/06`) não tem dado próprio: a elegibilidade de externo vem de categorias e pares (T-17); decidir na Fase 3 se vira capacidade do externo.
- **Fase 2**: reaproveitar números livres de orçamento (orçamento nunca se apaga); canal do orçamento como lista; formatações e entregas do histórico (Editoração com/sem minuta, Bicolunado, Caso especial). Resolvidos ou provisórios na T-51: moeda da cotação quando o orçamento é USD (a cotação tem moeda própria e o valor ao cliente digitado fica na moeda do orçamento, `valor_cliente_manual`); taxa por arquivo removida **por item** (`sem_taxa_arquivo`, como no protótipo); apagar filhos de orçamento não aprovado (§1.10 C, provisório); "+ idioma" de origem e versão dupla conferidos no **mesmo orçamento**, não na mesma opção (com "o cliente vai escolher" cada item é uma opção, então o filho e o principal podem cair em opções diferentes; a tela decide como exibir); #14 (`aguarda_cliente`) não criado.
- **Fase 3**: colunas `tipos_etapa.recebe_palavras` e `preparacao` criadas na T-60 (com `conta_como_tarefa` e `mostra_imagens`); `idiomas.tj_so_na_assinatura` criada na T-75. "Cancelar aprovação" **resolvido** (decisão do gerente na T-60): o job fica com `aprovacao_desfeita_em/_por` e libera o número; as etapas não se apagam, ficam com `desfeita_em/_por` e o orçamento deixa de considerá-las (§6); a T-63 aplica. `orcamento_item_arquivos.nome_org` não foi criado (T-60 D6).
- **Fase 5**: conversão de moeda na margem e parcelamento "30/60 dias": decididos em 07/12/2026 (abaixo da tabela de §17.2); os detalhes estão na 2ª rodada. O comercial não vê metas (provisório 6 da T-83).

### 17.3 Sensível a ajustes de escopo (T-21)

> 07/12/2026: sem efeito as linhas "Executores externos acessam o sistema" (não vão acessar) e "Histórico das planilhas" (não entra; o Calendário fica sem ele). A linha de custo interno está confirmada (T-127).

| Ajuste possível | Parte do modelo que muda |
|---|---|
| Executores externos acessam o sistema (`docs/10`) | `pessoas`: retirar o check `externo_sem_perfil` (ou novo perfil `externo`); RLS de fila para externos em `job_etapa_partes`, `avisos`, `minhas_tarefas()`; o trabalho da parte (T-78) muda só em `PERFIS_DO_TRABALHO`, na conferência de perfil das seis funções de §3.2 e de `minhas_tarefas`/`meu_historico`, e na política de `job_etapa_partes`; talvez leitura dos próprios `custos`/`pagamentos_fornecedores` |
| Login Microsoft (`docs/10`) | `pessoas.usuario`/`user_id` e o fluxo da T-19; tabelas de negócio não mudam |
| Integração com SharePoint (pasta do job, `ORG_01_…`) | colunas de caminho/estado em `jobs` e `orcamento_item_arquivos.nome_org`; sem integração ficam só `arquivos_renomeados` e `pasta_transferida` |
| Emissão de nota integrada | `documentos_fiscais` ganha estado e retorno do emissor |
| Guardar os dados completos da ficha (RG, nascimento, endereço, várias contas, endereço do cartório) e o arquivo | amplia `pessoas_dados_sensiveis`; bucket `fichas` |
| Custo interno e "economias internas" (`docs/12` §4) | entidade nova na Fase 5 (`custos_internos`) |
| Cliente em outra moeda ou câmbio | **Retirado pela T-140 (09/12/2026):** o sistema é só em reais; voltar atrás exige tirar o `check (moeda = 'BRL')` e reconstruir câmbio e escolha de moeda |
| Histórico das planilhas e Calendário (Fase 6) | profundidade da normalização de `historico_planilhas` |
| Modelos Word por pessoa e assinaturas | `assinaturas_consultores`, `modelos_documento` |
| Avisos por e-mail/WhatsApp | canal e estado de envio em `avisos` |

---

## 18. Impacto nas próximas tarefas

### 18.1 O que cada tarefa cria

Ordem decidida pelo gerente: **T-13, T-14 → T-15 → T-16 → T-17 → T-18**; T-19 depois da T-16; T-23 por último.

| Tarefa | Cria / altera | Observações |
|---|---|---|
| T-13 | `feriados_extras` | já na main |
| T-14 | `configuracao_empresa`, `assinaturas_consultores` | escopo da spec, sem ampliação; sem `nome_assinatura` (fica em `pessoas`) |
| T-15 | enum `acao_auditoria`; `auditoria`; `auditar()`, `ativar_auditoria()`; guarda de auditoria; liga o gatilho nas tabelas que já existirem | tabelas criadas depois ligam a auditoria na própria migração |
| T-16 | enums `origem_registro`, `regra_executor`; `funcoes`, `tipos_etapa`, `pessoa_capacidades`; acréscimos em `pessoas` (incluindo `nome_assinatura`, FK `funcao`, gatilhos); `pessoa_atual_id()`, `tem_perfil()`, `salvar_pessoa_interna()` | falta na spec: grants de `pessoas` (§1.8) |
| T-17 | enums `moeda` (se não existir), `categoria_externo`, `direcao`, `unidade_regra`, `pagamento_fornecedor_modo`; `idiomas`, `taxas_arquivo`, `formas_pagamento` (estrutura da T-18, formas do fornecedor); `externos`, `pessoa_pares`, `regras_cobranca`, `pessoas_dados_sensiveis`; `faixas_validas()`, `salvar_pessoa_externa()` | depende de `tipos_etapa`, `pessoa_capacidades` (T-16) |
| T-18 | enums `tipo_cliente`, `documento_fiscal`, `tipo_valor`, `servico_preco`, `unidade`, `modo_cobranca`; `condicoes_pagamento`; formas do cliente em `formas_pagamento` (`on conflict`); `clientes`, `cliente_solicitantes`, `cliente_precos` (FK para `idiomas` direto), `cliente_dados_fiscais`; `salvar_cliente()` | reaproveita `moeda`, `direcao`, `origem_registro`, `idiomas`, `formas_pagamento` |
| T-19 | `pessoas.login_desativado_em`; gatilho `pessoas_protege_login`; `perfil_atual()` redefinida; funções `login_*` | nenhuma tabela nova |
| T-42 (N-10) | enum `tipo_contador`; `contadores`, `numeros_livres`; `proximo_numero()`, `liberar_numero()`, `numero_em_uso()`, `numero_maximo_em_uso()`, `numeracao_tabela()`; gatilho `contadores_antes_de_alterar()` (ajuste auditado); `src/domain/numeracao.ts` | contrato com N-19, N-31, N-21 e T-23 em §12 |
| T-51 (N-19) | enums `servico`, `formatacao`, `entrega`, `extra_tipo`, `meio_envio`, `legendagem`, `prazo_tipo`, `motivo_arquivamento`; 10 colunas em `configuracao_empresa`; as 9 tabelas do orçamento (§5); `salvar_orcamento()`, `orcamento_tem_job()`; gatilhos `orcamentos_numero()`, `orcamentos_protege()`; `src/domain/orcamento/gravacao.ts`, `src/lib/orcamentos.ts` | a T-52 reaproveita `orcamento_tem_job` e o enum `motivo_arquivamento`; a N-28 redefine `orcamento_tem_job` |
| T-52 (N-20) | nenhuma tabela; 9 funções do orçamento (§5): `reservar_numero_orcamento`, `criar_cliente_pendente`, `acrescentar_solicitante`, `criar_externo_pendente`, `marcar_enviado`, `arquivar_orcamento`, `reabrir_orcamento`, `descartar_orcamento`, `salvar_padrao_cartorio`; auxiliar `chave_de_nome`; interna `orcamento_travar`; `src/domain/orcamento/transicoes.ts`, `src/lib/orcamentoFuncoes.ts`; casos de permissão, teste de comportamento (`npm run teste:banco`) e roteiro de concorrência (`npm run teste:concorrencia`, docs/13 §3); migrações `20261206200000` e `20261206200100` | a N-21, N-22, N-24 e N-26 só chamam estas funções; a N-27 precisa de função própria para tirar o "enviado" (`enviado_em` não é gravável direto); a N-28 redefine `orcamento_tem_job`, que as quatro transições já consultam |
| T-60 (N-28) | enums `origem_etapa`, `evento_trabalho`; 4 marcas em `tipos_etapa`; chaves auxiliares `unique (id, orcamento_id)` / `unique (id, item_id)` no orçamento; `jobs`, `job_etapas`, `job_parciais`, `job_etapa_partes`, `parte_arquivos`, `parte_arquivo_palavras`, `trabalho_eventos` (§6); `eh_executor_da_parte`, `eh_consultor_do_job`, `orcamento_tem_job` redefinida, interna `job_travar`; `src/domain/job/leitura.ts`; casos de permissão, `scripts/testes-banco/jobs.sql`, bloco de dados de teste `jobs`; migrações `20261206210000` e `20261206210100` | a N-29 (T-61) usa `jobs.numero`, `jobs.orcamento_id`, `job_etapas.etapa_cod`, `job_etapa_partes.etapa_id`; a N-31 (T-63) grava job, etapas, partes e as marcas de aprovação desfeita, e troca o bloco `jobs` pela função oficial; as funções de gravação começam por `job_travar` e conferem a versão por linha |
| T-63 (N-31) | nenhuma tabela; regra `jobs_desfeito_sem_numero` (R17); `aprovar_orcamento`, `desfazer_aprovacao`, `confirmar_job_criado`, `marcar_documento_final_recebido`, interna `orcamento_copia` (§3.2, §6); `src/domain/job/aprovacao.ts` (`montarAprovacao`, `preencherPelaCotacao`, `valorAprovado`, `podeDesfazerAprovacao`, `nomeOrg`) e correção de `prazoNaAprovacao`; lista de Orçamentos lendo o job ativo; casos de permissão, `scripts/testes-banco/aprovacao.sql`, `npm run teste:concorrencia-aprovacao`, fixtures `ORCAMENTOS_PARA_APROVAR`; migrações `20261206230000`, `20261206230100` e `20261206230200` (observações em branco mantêm o texto) | o bloco de dados de teste `jobs` continua gravando direto (D9), sem passar pela função; contrato com N-32, N-33, N-36/N-37, N-46 e N-52 na spec (§12) |
| T-78 (N-46) | nenhuma tabela; `iniciar_parte`, `pausar_parte`, `retomar_parte`, `priorizar_parte`, `tirar_prioridade`, `concluir_parte`, `minhas_tarefas`, `meu_historico` e internas (§3.2, §3.3, §6); provisórias `job_em_standby`/`job_motivo_standby`; avisos `concluido`, `pausa`, `prio` (§7); `src/domain/trabalho.ts`, `src/domain/job/minhasTarefas.ts`; casos de permissão, `scripts/testes-banco/trabalho.sql`, `npm run teste:concorrencia-trabalho`; migrações `20261207100000`, `20261207100100` e `20261207110000` (divisão com a lista completa, revisão do PR #58) | a T-73 (stand by) redefine `job_em_standby`/`job_motivo_standby`; as telas da fila e do histórico só chamam estas funções |
| T-70 (N-38) | nenhuma tabela, coluna, política ou grant de tabela; `salvar_alocacao()` (§3.2); `src/domain/job/alocacao.ts` (PR A); caso de permissão, `scripts/testes-banco/alocacao.sql`, `npm run teste:concorrencia-alocacao`; migração `20261207150000` | a T-71 (partes, arquivos, parciais) e as seguintes estendem com `create or replace` em migração nova ou criam função própria; a tela (PR C) só chama esta função |
| T-73 (N-41) | enums `prazo_origem`, `prazo_situacao`; `standby_periodos`, `prazo_historico` (§6); `entrar_standby`, `prorrogar_standby`, `sair_standby`, interna `job_para_standby`; `job_em_standby`/`job_motivo_standby` redefinidas; `src/domain/job/standby.ts` (PR A); casos de permissão, `scripts/testes-banco/standby.sql`, caso K5 de `npm run teste:concorrencia-trabalho`, `job-12` nos dados de teste; migração `20261207160000` | a tela (PR C) só chama estas funções; a T-74 reaproveita `prazo_historico`; T-77 e T-84 encerram o período aberto |
| T-74 B (N-42) | enum `prazo_campo`; `prazo_historico` ganha `campo`, `motivo_resposta`, restrições e índice único parcial (um pedido pendente por job) e passa a ser auditada (§6, §14); `solicitar_prazo_cliente`, `alterar_prazo_cliente`, `responder_prazo_cliente`, `cancelar_pedido_prazo`, `prorrogar_prazos`, internas `job_para_prazo`, `prazo_exigir_job_aberto`, `prazo_conferir_cliente` (§3.2); casos de permissão, `scripts/testes-banco/prazos.sql`, `job-15` nos dados de teste; migração `20261210150000`. **Fora (pergunta aberta 1):** `alterar_prazo_entrega` | a tela (PR C) só chama estas funções e acrescenta as cinco a `FUNCOES_DE_GRAVACAO` (`src/domain/verComo.ts`; o teste guarda recusa nome sem chamada); T-77 (cancelar) e T-84 (liberar) deveriam encerrar o pedido pendente do job (hoje ele fica pendente: autorizar já recusa, recusar vale) |
| T-74 (resto) | nenhuma tabela, coluna, política ou grant de tabela; `alterar_prazo_entrega` (só comercial); `sair_standby`, `liberar_job` e `desfazer_aprovacao` recriadas (registro do prazo ao cliente na saída do stand by; encerram o pedido pendente); interna `prazo_encerrar_pedido` (§3.2); casos de permissão, `prazos.sql`, `standby.sql` e `liberacao.sql` estendidos; migração `20261211160000` | a tela (`BlocoPrazos`) ganha "Alterar prazo de entrega" para o comercial; `alterar_prazo_entrega` entra em `FUNCOES_DE_GRAVACAO`; T-77 (cancelar) chama `prazo_encerrar_pedido` com "Job cancelado." |
| T-161 | nenhuma tabela, coluna, política ou grant de tabela; `prazo_historico` troca a restrição `prazo_historico_pedido_cliente` por `prazo_historico_pedido_do_job` e `prazo_historico_pedido_sem_hora`; `solicitar_prazo_entrega`, interna `prazo_pedir`; `solicitar_prazo_cliente`, `responder_prazo_cliente` e `alterar_prazo_entrega` recriadas (§3.2); caso de permissão em `scripts/rls/casos/funcoes.mjs`, `prazos.sql` ampliado (passo 12c); migração `20261211190000` | a tela (`BlocoPrazos`) ganha "Pedir mudança do prazo de entrega" para a coordenação; `solicitar_prazo_entrega` entra em `FUNCOES_DE_GRAVACAO` |
| T-72 (N-40) | nenhuma tabela, política ou grant de tabela; `reabrir_parte`, `salvar_conclusoes`, internas `conferir_palavras_da_parte`, `passar_palavras_adiante` e `corrigir_palavras_da_parte`; `concluir_parte` redefinida (§3.2, §6); `src/domain/job/conclusao.ts`; casos de permissão, `scripts/testes-banco/conclusoes.sql`; migração `20261207180000` | a tela (PR B) só chama `salvar_conclusoes`; T-76 usa `reabrir_parte`; T-80 liga o aviso "disponível" depois do salvamento; T-85/T-89 fazem `reabrir_parte` recusar parte com custo pago |
| T-75 (N-43) | tabela `tjs`, coluna `idiomas.tj_so_na_assinatura`, `salvar_tj` (§3.2, §6); casos de permissão, `scripts/testes-banco/tj.sql`; migração `20261208120000` | a tela (PR C) lê `tjs` ativos (`removido_em` nulo) e grava só por `salvar_tj` |
| T-76 (N-44) | nenhuma tabela, política ou grant de tabela; `pedir_correcao_ao_tradutor`, `desfazer_correcao`, interna `criar_rodada_de_correcao` (§3.2, §6); casos de permissão, `scripts/testes-banco/correcoes.sql`; migração `20261208150000` | a tela (PR C) só chama as duas funções; T-81 cria `devolver_para_edt` sobre a interna; T-80 liga o aviso "disponível" depois do sucesso; T-85 dá custo 0 a etapa `correcao`/`rodada` |
| T-80 (N-48, parte B) | nenhuma tabela, coluna, política ou grant de tabela; `registrar_disponiveis` (§3.2, §7); casos de permissão, `scripts/testes-banco/disponiveis.sql`, caso K6 de `npm run teste:concorrencia-trabalho`; migração `20261208160000` | a tela (PR C) chama a função depois de concluir e do Salvar da janela do job; ação nova que libere serviço (T-76, T-77, T-81) chama do mesmo jeito; a importação (Fase 7) não gera avisos |
| T-81 (N-49, parte B) | nenhuma tabela, coluna, política ou grant de tabela; `devolver_para_edt` (§3.2); casos de permissão, `scripts/testes-banco/correcoes.sql`; migração `20261208170000` | a tela (PR C) chama a função com a versão da parte, relê a lista, registra o "disponível" (T-80) e classifica a função como gravação em `verComo.ts` |
| T-71 (N-39) | nenhuma tabela, política ou grant de tabela; `salvar_alocacao()` recriada com `p_divisoes` (a de 3 argumentos sai), interna `conferir_executor_da_parte`; `avisos.parte_id` `on delete set null` e `avisos_protege` redefinida (§3.2, §6, §7); exceção F à regra 7 (§1.10); `src/domain/job/alocacao.ts`, `partes.ts`, `fila.ts` (PR A); `scripts/testes-banco/alocacao.sql`, casos A5 e A6 de `npm run teste:concorrencia-alocacao`; migração `20261207190000` | a tela (PR C) manda `p_divisoes` e liga a divisão automática; T-77 (remover etapa ou arquivo usado por parte ou parcial), T-80 (aviso "disponível" pode ficar sem parte) e T-85/T-89 (`salvar_alocacao` precisa recusar apagar parte com custo) |
| T-84 (N-52, parte B) | nenhuma tabela, coluna, política ou grant de tabela; `marcar_disponivel_para_liberar`, `liberar_job`, `reabrir_job`, internas `job_e_da_coordenadora`, `job_tem_servico_aberto`, `job_aguarda_documento_final`, gatilho `job_etapa_partes_disponivel`; `desfazer_aprovacao` redefinida (§3.2, §7); casos de permissão, `scripts/testes-banco/liberacao.sql`; migração `20261208180000` | a tela (PR C) chama as três funções, manda os dias parados quando o job está em stand by, trata `documento_final_pendente` no aviso e classifica as funções como gravação em `verComo.ts` |
| T-156 | coluna `pessoas.ausente` (padrão falso; grants e políticas de `pessoas` iguais); `definir_ausencia` (§3.2); `job_e_da_coordenadora` reescrita; caso de permissão em `scripts/rls/casos/funcoes.mjs`; `scripts/testes-banco/liberacao.sql` ampliado; migração `20261211170000` | a tela da Equipe ganha a marca "Ausente" (só comercial); os leitores de jobs trazem `clientes.atendente_id` e a ausência; `definir_ausencia` entra em `FUNCOES_DE_GRAVACAO` |
| T-164 | colunas `pessoas.ausente_de` e `pessoas.ausente_ate` (a `ausente` sai), restrição `pessoas_ausencia_periodo`; `definir_ausencia(uuid, date, date)` no lugar da de dois argumentos; `job_e_da_coordenadora` sem a consultora do orçamento; `cancelar_job` só para o comercial; migrações `20261211220000`, `20261211220100` e `20261211220200`; casos de permissão e `scripts/testes-banco/liberacao.sql` e `cancelamento.sql` atualizados | a tela da Equipe ganha "Ausente de / até" (qualquer funcionário ativo); o botão "Cancelar job" some para a coordenação |
| T-85 (N-53, parte B) | nenhuma tabela, coluna, política ou grant de tabela; `informar_custo` e `limpar_custo_manual` (coordenação e financeiro; §3.2), internas `custo_origem` e `custo_da_parte_esta_pago`, gatilhos de `job_etapa_partes` (parte com custo pago não troca de executor, não se remove nem se reabre; parte com custo não se remove; troca de executor sem pagamento apaga o custo informado, §1.10 G), `custos_valida` com a conferência do fornecedor da origem; casos de permissão, `scripts/testes-banco/custos.sql`; migrações `20261209100000` e `20261209100100` | telas: T-85 C; pagamento: T-89 |
| T-86 (N-54, parte B) | nenhuma tabela, coluna, política ou grant de tabela; `registrar_emissao`, `registrar_pendencia`, `resolver_pendencia`, `estornar_nota` e `anexar_pdf_nota` (§3.2), interna `faturamento_job`; casos de permissão, `scripts/testes-banco/faturamento.sql`; migrações `20261209110000` e `20261209120000` | telas: T-86 C (e T-87 C, listas); o botão "Estornar nota" fica na janela da T-88 |
| T-123 (parte 1) | tabela `precos_padrao` (§4.17a) com a carga inicial (simples, juramentada e revisão em reais); caso de permissão, `scripts/testes-banco/precos-padrao.sql`; `src/domain/orcamento/precoPadrao.ts`, `src/lib/precosPadrao.ts`; migração `20261209200000` | a tela de Configurações edita; o formulário do orçamento sugere o preço por ela quando o cliente não tem preço do serviço; parte 2 (mínimo na juramentada em francês) entregue na 4ª rodada: migração `20261211150000` (`precos_padrao.valor_minimo`, `orcamento_itens.minimo_padrao`, `salvar_orcamento`), `minimoDoPadraoSugerido` e `minimoDoPadraoVigente` em `precoPadrao.ts`, `total.ts` |
| T-87 (N-55, parte B) | nenhuma tabela, coluna, política ou grant de tabela; `registrar_recebimentos` e `estornar_recebimento` (§3.2); aviso `faturar` no recebimento (§3.3); casos de permissão, `scripts/testes-banco/recebimentos.sql`; `src/lib/financeiro.ts` (leitura por job); migrações `20261209150000` e `20261209160000` | telas: T-87 C (aba Financeiro, "Registrar pagamento", "Dar baixa", Arquivo); o botão "Estornar pagamento" fica na janela da T-88 |
| T-89 (N-57, parte B) | nenhuma tabela, coluna, política ou grant de tabela; `registrar_pagamento_fornecedor` e `estornar_pagamento_fornecedor` (§3.2; só em reais); `custos_valida` recriada (o fornecedor da origem também ao ligar o custo ao pagamento, fecha o item 3 da revisão da T-85 B); casos de permissão, `scripts/testes-banco/pagamentos-fornecedores.sql`; migração `20261209180000` | telas: T-89 C; leitura em `src/lib/contasAPagar.ts` |
| T-83 (N-51, parte A2) | enums `tipo_nota`, `pendencia_faturamento`; `documentos_fiscais`, `documento_fiscal_jobs`, `recebimentos`, `pendencias_faturamento`, `pagamentos_fornecedores`, `custos`, `metas_mensais` (§8); `jobs.comprovante_path`; buckets `notas` e `comprovantes-recebimento` (§13); internas `financeiro_job`, `financeiro_so_estorno`, `financeiro_confere_nota` e gatilhos de integridade; `src/domain/financeiro-leitura.ts` (com `cambio.ts` e `estorno.ts` da A1); casos de permissão, `scripts/testes-banco/financeiro.sql`, bloco `financeiro` dos dados de teste; migrações `20261208140000` e `20261208140100` | sem funções de gravação: T-85 a T-89 criam as suas (Plano §14 da spec); T-84 faz `desfazer_aprovacao` recusar job com lançamento em vigor ou custo pago |
| T-83 (N-51, parte B2) | enum `base_vencimento`; `clientes.vencimento_base`, `jobs.vencimento_base`, `condicoes_pagamento.parcelas_dias` e a condição `d306090`; tabela `job_parcelas`; `documento_fiscal_jobs.parcela_id`; `salvar_cobranca_job`; `registrar_emissao` recriada com `p_parcela_numero`; internas `job_cobranca`, `job_parcelas_efetivas`, `job_parcelas_congelar` (§3.2, §8); casos de permissão, `scripts/testes-banco/cobranca.sql`, job 30/60/90 no bloco `financeiro` dos dados de teste; migração `20261210110000` | B3 liga as parcelas e a base ao domínio (`financeiro.ts`, `faturamento.ts`, `recebimentos.ts`); B4 põe "Vencimento conta da" no cadastro do cliente; T-88 C grava pela janela do job (`salvar_cobranca_job`); T-86 C escolhe nota única ou por parcela |
| T-83 (N-51, parte B5-2) | tabela `orcamento_parcelas`; `salvar_orcamento_e_parcelas` (envelope de `salvar_orcamento`); `orcamento_copia` com `parcelas`; gatilho `job_parcelas_do_orcamento` em `jobs` (§3.2, §6, §8); casos de permissão, `scripts/testes-banco/orcamento-parcelas.sql`, orçamento `orc-ap7` (30/60/90 com parcelas) nos dados de teste; migração `20261210160000` | B5-3 (tela) passa a chamar o envelope no lugar de `salvar_orcamento` e lê `orcamento_parcelas`; troca `salvar_orcamento` por `salvar_orcamento_e_parcelas` em `FUNCOES_DE_GRAVACAO` (`src/domain/verComo.ts`) quando o código chamar o envelope. T-77: função que mude o valor da cópia precisa refazer ou recusar as `job_parcelas` gravadas. "Duplicar orçamento", se existir, copia `orcamento_parcelas` pelo envelope |
| T-120 (parte B) | `jobs.job_original_id`, `orcamentos.job_original_id` (sem grant de escrita); índices únicos parciais `jobs_numero_unico` e `orcamentos_numero_unico` no lugar de `jobs_numero_key` e `orcamentos_numero_key`; gatilhos `jobs_sem_cobranca_valida`, `orcamentos_sem_cobranca_valida` e `financeiro_sem_valor_recusa` (3 tabelas do financeiro); `criar_orcamento_sem_cobranca`; `aprovar_orcamento` e `desfazer_aprovacao` redefinidas (§3.2, §5, §6, §12); caso de permissão em `scripts/rls/casos/`, `scripts/testes-banco/sem_cobranca.sql`; migração `20261210140000` | a tela (PR C) chama `criar_orcamento_sem_cobranca` e a aprovação normal com valor 0, mostra "Sem cobrança" e "do job N" pelo `job_original_id`, e só então classifica a função como gravação em `verComo.ts` |
| T-88 (N-56, parte B) | `jobs.faturamento_mensal`; `salvar_financeiro_job`; `salvar_cobranca_job` recriada com `p_versao_esperada` (recusa cobrança alterada por outra pessoa); `job_cobranca` com a marca do job; internas `job_modo_cobranca` e `job_cobranca_versao` (§3.2, §8); casos de permissão, `scripts/testes-banco/financeiro-do-job.sql`, `versaoDaCobranca`, `condicaoDoJob` com a marca, `src/lib/financeiroDoJob.ts`; migração `20261210130000` | T-88 C (a janela) grava com as duas funções, lê a versão em `src/lib/financeiroDoJob.ts`; `src/lib/financeiro.ts` lê `faturamento_mensal` e passa a marca a `condicaoDoJob` |
| T-181 (PR A) | nenhuma tabela, política ou grant de tabela; coluna `configuracao_empresa.janela_desfazer_conclusao_s` (`smallint not null default 60`, 10 a 600, sem grant de `update`); valor `conclusao_desfeita` em `tipo_aviso`; `desfazer_conclusao`, `salvar_janela_desfazer_conclusao`, `segundos_para_desfazer_conclusao`, internas `partes_fin_juntas` e `parte_seguinte_ja_comecou` (§3.2); casos de permissão, `scripts/testes-banco/desfazer-conclusao.sql`; migrações `20261217100000` e `20261217100100` | a tela (PR B) chama `desfazer_conclusao` no aviso do executor e na janela do job, e `salvar_janela_desfazer_conclusao` em Configurações |
| T-152 (C1/C2 e C4) | nenhuma tabela, política ou grant de tabela; coluna `pessoas.senha_redefinida_por` (protegida por `proteger_colunas_login`); valor `senha_redefinida` em `tipo_aviso`; `login_registrar_senha` recriada; `login_avisar_senha_redefinida` e `login_registrar_propria_senha` (só `service_role`, §4.1); casos de permissão; `scripts/testes-banco/senha-trocada.sql`; migrações `20261218120000` e `20261218120100` | Edge Function `logins` avisa a pessoa depois da troca pela coordenação e ganha a ação `trocar_minha_senha`; tela Acessos mostra a última troca; item "Trocar minha senha" no menu |
| T-168 (parte 2) | nenhuma tabela; `configuracao_empresa.imposto_padrao_pct` `not null default 18` (18 onde estava vazio) e sem grant de `update` para `authenticated`; `salvar_imposto_padrao` (coordenação e financeiro; §3.2); `salvar_financeiro_job` recriada sem `p_imposto_pct`; `jobs.imposto_pct` sem uso (comentário, nenhuma linha reescrita); casos de permissão, `scripts/testes-banco/imposto-padrao.sql`; migração `20261214200000` | telas usam `impostoDoJob` (Financeiro do job, emissão, Resumo); bloco "Imposto" em Configurações e no Resumo e projeção |
| T-168 (parte 3) | tabela `baixas_sem_nota` (§8); gatilhos `baixas_sem_nota_protege`, `documento_fiscal_jobs_pago_sem_nota`, `recebimentos_da_baixa` (recriado na `20261214240000`: nenhum estorno de pagamento com baixa em vigor, provisório); `dar_baixa_sem_nota` (F) e `estornar_baixa_sem_nota` (C, F) (§3.2); leituras preenchem `baixaSemNota`; casos de permissão, `scripts/testes-banco/baixa-sem-nota.sql`, baixas no bloco `financeiro` dos dados de teste; migrações `20261214230000` e `20261214240000` | parte 4: botão e janela "Baixa sem nota" (só o financeiro), etiqueta e filtro "Pago sem nota", estorno no Financeiro do job |
| T-197 (PR 3) | nenhuma tabela, função, política ou grant novo; colunas `documento_fiscal_jobs.imposto` (nula; notas antigas não são preenchidas) e `configuracao_empresa.imposto_notas_antigas_pct` (§4.13, §8); `registrar_emissao` recriada com a mesma assinatura (§3.2); `faturamento.sql`, `cobranca.sql` e `imposto-padrao.sql` ampliados; migração `20261230250000` | nada muda na tela; o PR 4 lê as duas colunas para o saldo sem os impostos |
| T-125 (parte B) | nenhuma tabela, coluna, política ou grant de tabela; funções de leitura `partes_externas_dos_jobs` e `destinos_com_etapas_dos_jobs` (§3.2); caso de permissão, `scripts/testes-banco/partes-dos-custos.sql`; migrações `20261211100000`, `20261211100100` e `20261211100200` | partes C e D da T-125: Contas a pagar e a janela "Financeiro do job" passam a ler as partes por esta função; só depois o corte de `job_etapas`, `job_etapa_partes`, `parte_arquivos`, `parte_arquivo_palavras` e `prazo_historico` (parte D) |
| T-124 (parte B) | nenhuma tabela, coluna, política ou grant de tabela; leituras cortadas `fila_do_executor`, `historico_do_executor`, `job_do_executor` e as internas `job_cortado_para_executor`, `fonte_dos_arquivos_do_job`, `complementos_do_executor` (§3.2, §3.3); casos de permissão, `scripts/testes-banco/job-do-executor.sql`; migrações `20261211120000` e `20261211130000` | a tela passou a ler pelas funções novas (parte C); depois da produção, o corte de `minhas_tarefas`/`meu_historico` e o `criado_por_nome` de `meus_avisos` (D7) |
| T-121 (parte B) | tabela `consultores_pix` (§4.13) e a função interna `consultores_pix_valida`; caso de permissão, `scripts/testes-banco/consultores-pix.sql`; migração `20261210120000` | **aposentada na T-175** (migração `20261216110000`): a tabela fica sem uso, só a coordenação lê e ninguém grava; saíram `pixDoDocumento`, `validarChavePixConsultor`, as colunas em Configurações e a chave inventada dos dados de teste |
| T-169 (parte C) | tabela `parte_aprovacoes_pagamento` (§1.10) e a função `marcar_aprovacao_pagamento`; caso de permissão da tabela em `scripts/rls/casos/tabelas.mjs`, da função em `funcoes.mjs` e `scripts/testes-banco/aprovacao-do-pagamento.sql`; migração `20261216150000` | o consultor marca que o cliente aprovou; o vencimento do tradutor "mediante aprovação" conta dessa marcação; a Parte B (T-169) só mostra as seis formas no cadastro, sem banco |
| T-59 (N-27) | nenhuma tabela; `receber_documento_final()` (§3.2, §5); `src/domain/orcamento/previa.ts` e `formularioPrevia.ts` | usa `salvar_orcamento` por dentro; casos em `scripts/rls/casos/funcoes.mjs` e `scripts/testes-banco/documento-final.sql` |
| T-23 (numeração passou para a T-42/N-10, T-32 D-02; a T-23 fica só com a importação dos cadastros) | usa `id_legado`/`origem`; confere e corrige `contadores.ultimo` pelo ajuste auditado e, se a pergunta 4 permitir, importa os livres por `liberar_numero` (chave de serviço); opcionalmente `importacoes` e `importacao_ocorrencias` | valores iniciais conferidos contra a exportação |
| T-198 (PR 2) | nenhuma tabela, coluna, política ou grant de tabela; `registrar_pagamento_fornecedor`, `desfazer_conclusao` e o gatilho `job_etapa_partes_custo_reabrir` recriados (§3.2; pagamento adiantado); `salvar_alocacao` (recusa mudar a divisão de etapa com parte aberta paga), `iniciar_parte` (recusa dividir por documento o serviço pago) e `desfazer_correcao` (recusa rodada com parte paga) recriados; função interna `custo_da_parte_pago_depois_de_concluir`; nenhuma linha alterada; `scripts/testes-banco/pagamentos-fornecedores.sql` e `desfazer-conclusao.sql` e `correcoes.sql`; migração `20261230210000` | telas: "Adiantado (antes do trabalho)" em "A pagar"; leitura do instante do pagamento em `src/lib/custos.ts` |
| T-198 (PR 3) | tabela `custo_adiantamentos` e coluna `custos.adiantado` (§8); `registrar_adiantamento_fornecedor` (§3.2) e quatro internas; recriadas `registrar_pagamento_fornecedor`, `estornar_pagamento_fornecedor`, `estrutura_do_job_para_mudanca`, `desfazer_aprovacao`, `custo_da_parte_esta_pago`, os gatilhos `job_etapa_partes_custo_executor` e `_remover` e `partes_externas_dos_jobs` (coluna `versao`); nenhuma linha alterada; `scripts/testes-banco/adiantamento-parcial.sql` e K7 de `concorrencia-trabalho.mjs`; migração `20261230260000` | telas: "Valor pago agora", "Adiantado · falta", "Pagos" e a coluna "Adiantado" da exportação |

### 18.1.1 Decisões da consolidação das Fases 2 a 6 (T-32)

- **D-01 `jobs` é da Fase 3.** A Fase 3 cria `jobs`, as tabelas do job, `aprovar_orcamento` e `desfazer_aprovacao`; a Fase 2 só faz o botão Aprovar e o bloqueio por pendência. Não existe `jobs` "mínima" na Fase 2.
- **D-05 `avisos` vem cedo:** a tabela nasce logo depois do banco do job e antes de qualquer função que gere aviso; cada tarefa cria o próprio aviso dentro da sua função.
- **D-07 Custo do fornecedor:** calculado em `src/domain` pela regra vigente na data de conclusão. A linha em `custos` só é gravada quando coordenação ou financeiro informa o custo à mão ou quando o pagamento é registrado (aí congela). Prioridade: custo manual, depois valor da cotação (executor da parte é o fornecedor cotado), depois regra de cobrança. Reescreve a D29 de §8.
- **D-06 e D-18:** status e situações só em `src/domain`; telas leem pelas tabelas (RLS) e calculam; visão no banco só se o volume exigir, sempre `security_invoker`.

### 18.2 Ajustes às specs (o gerente decide se atualiza a spec ou este documento)
- **T-14**: o corpo da spec (critério de aceite e Plano, passo 2) ainda põe `nome_assinatura` em `assinaturas_consultores`, contra o próprio Registro; este documento põe em `pessoas` (T-16).
- **T-16**: grants de `pessoas` incluídos na migração (§1.8). As colunas `recebe_palavras` e `preparacao` de `tipos_etapa` ficam para a Fase 3.
- **T-23**: quem tem "todas" no protótipo (`CAP` `'*'`) recebe capacidade só nas etapas com `regra_executor = 'capacidade'`; **não** importar RF, APOST, CDT nem ASS para internos (o banco recusa: gatilho `pessoa_capacidades_valida`).
- **T-17**: taxa por arquivo em `taxas_arquivo` (com moeda), não em `idiomas.taxa_arquivo_juramentada`; criar também `taxas_arquivo`; `idiomas.alfabeto_latino` semeado conforme §4.8 (lista `NLAT`), não nulo para todos; nomes dos enums de §11 (`direcao`, `unidade_regra`, `pagamento_fornecedor_modo`).
- **T-18**: `condicoes_pagamento.modo` como enum `modo_cobranca` (não `text` com check); `cliente_precos.ativo` (regra 7); `cliente_precos.idioma_*` com FK direta para `idiomas` (já existe pela T-17).
- **D9/D10/D11/D12/D15/D18/D20 da spec da T-12** cedem aos planos das tarefas: `nome_assinatura` em `pessoas` (como a D9); `externos.juramentado` gerada; `pessoa_capacidades` com `id`, `prioridade >= 0` (maior primeiro), `par_raro`, `ativo`; `idiomas` com `mais_comum` e `sigla` nula; `servico_preco.diagramacao_pagina`; `feriados_extras` no lugar de `feriados`; `auditoria` com `usuario_auth`, `papel`, `contexto` e chave em `text`. A D24 vale de novo (T-60 D3): `parte_arquivo_palavras` separada de `parte_arquivos` (§6), porque a etapa sem divisão não tem `parte_arquivos` mas guarda as palavras por arquivo.
