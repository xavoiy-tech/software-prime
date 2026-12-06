# 14. Modelo de dados oficial

Mapa único das tabelas do sistema (fases 1 a 7). Substitui `docs/08` como referência de modelo; `docs/08` continua valendo como descrição do **protótipo** (origem da migração).

---

## 0. Como ler

- **Status**: esboço aprovado para começar a Fase 1. A **Fase 1 está detalhada em nível de coluna** (§4): as tarefas T-13 a T-19 e T-23 escrevem as migrações a partir daqui, sem redesenhar. As **fases 2 a 7 estão em nível de entidade** (§5 a §10): finalidade, chaves e campos principais; a coluna exata é decidida na fase.
- **Quem detalha cada parte**: a tarefa de cada fase (ver §18). O planejador da fase parte deste documento e registra na spec o que mudar.
- **Regra de evolução**: toda tarefa que cria ou altera tabela **atualiza este documento no próprio PR** (tabela, colunas, acesso, mapeamento). Migração nova sempre em arquivo novo; nunca editar migração aplicada.
- **Fontes**: `docs/02` a `docs/08`, `docs/12`, `AGENTS.md`, a migração `supabase/migrations/20261205000000_fundacao.sql` e o protótipo (referência de comportamento). As decisões D1 a D32 citadas vêm da spec da T-12 (`gestao/tarefas/T-12.md`).
- **Padrão provisório**: onde há pergunta aberta para a Fernanda (T-20 e `docs/12` §3), o modelo comporta as duas respostas e os **valores iniciais seguem o protótipo** até a resposta.
- Os blocos de código deste documento são **esboço**, não SQL para executar.

---

## 1. Convenções

### 1.1 Nomes e chaves (D1)
- `snake_case`, tabelas no plural, nomes de domínio em português iguais aos de `docs/02` (`orcamento`, `job`, `etapa`, `prazo_cliente`).
- Chave primária `id uuid primary key default gen_random_uuid()`. Exceções justificadas: tabelas 1:1 usam a chave do pai (`pessoa_id`, `cliente_id`); tabelas de referência usam código legível (`idiomas.codigo`, `tipos_etapa.codigo`); linha única usa `id boolean` (padrão da T-14); `auditoria` usa `bigint identity` (volume e ordem).
- Toda tabela tem `criado_em timestamptz not null default now()` e `atualizado_em timestamptz not null default now()`, com o gatilho existente `tocar_atualizado_em()`.
- Tabelas de negócio (cadastros, orçamentos, jobs, financeiro) têm `criado_por uuid references pessoas(id)`, preenchido com `pessoa_atual_id()` (nulo quando é script de importação).
- Chave estrangeira sempre com `on delete restrict` (padrão do Postgres), salvo onde indicado. Nada se apaga em cascata.

### 1.2 Dinheiro e moeda (D2, D3)
- **Totais, valores a receber e a pagar**: `numeric(14,2)`.
- **Preço unitário** (preço por palavra/lauda do cliente e regra do fornecedor): `numeric(14,4)`, porque preço por palavra tem fração de centavo (ex.: R$ 0,0850). Decisão D3, aprovada pelo desenvolvedor em 06/12/2026; a regra 3 do `AGENTS.md` foi atualizada neste PR.
- **Sempre** uma coluna `moeda` (enum `moeda`: `BRL`, `USD`) na mesma linha do valor. Nunca somar moedas diferentes, nem no banco nem no domínio.
- No domínio (`src/domain`): totais em **centavos inteiros**; preço unitário em decimal exato (inteiro em décimos de milésimo, ou biblioteca decimal; a T-18 escolhe). Nunca `float`.
- Valores dentro de `jsonb` (faixas de cobrança) são **centavos inteiros**, nunca número decimal (o JSON vira `float` no JavaScript).

### 1.3 Percentuais e quantidades (D4)
- Percentual: `numeric(6,2)` (urgência, desconto, BV, acréscimo, imposto). Aceita 300% (atalho de cotação). Guardado como número de 0 a 999,99 (100 = 100%).
- Palavras, páginas, imagens, arquivos, documentos: `integer` (`check (>= 0)`).
- Laudas: `numeric(10,2)` quando gravadas (normalmente calculadas: `palavras × 1,15 / 160`, regra de domínio).
- Duração de áudio/vídeo: `integer` em **segundos** (o protótipo guarda `dur`).
- Dias úteis de prazo: `smallint`.

### 1.4 Datas, horas e fuso (D5)
- Datas de negócio (prazos, emissão, vencimento, cliente desde, follow-up, início e fim de stand by): `date`.
- Hora do prazo: `time` separada, usada só no prazo **Fatal** (padrão 18:00, `docs/12` §2 Prazo).
- Eventos (criado, enviado, aprovado, iniciado, concluído, liberado, pago, lido): `timestamptz`.
- "Hoje" e dias úteis são calculados em `src/domain` no fuso `America/Sao_Paulo` (T-13: `hoje()`, `dataDeInstante()`). O banco **não** calcula dias úteis; guarda só os feriados extras (§4.17).
- Prazo gravado é dado: um feriado cadastrado depois não recalcula prazos já gravados (T-13).

### 1.5 Exclusão lógica (D6)
- Nenhuma tabela de negócio tem política de `DELETE`.
- Cadastros: `ativo boolean not null default true` + `desativado_em timestamptz`.
- Orçamento: `arquivado_em` + `motivo_arquivamento` (reabrir = limpar `arquivado_em`, com auditoria).
- Job: `cancelado_em` + `motivo_cancelamento`; "Cancelar aprovação" (clique por engano) = `aprovacao_desfeita_em` (§6).
- Linhas filhas de orçamento (item, destino, arquivo, extra, evento) podem ser apagadas **enquanto o orçamento não foi aprovado** (o × do arquivo, remover item). Depois da aprovação, nada se apaga.
- Exceção a aprovar (§1.10): ligações de configuração (`pessoa_capacidades`, `pessoa_pares`, `cliente_precos`) aceitam `DELETE` pela coordenação (e comercial, no caso de preços), com o valor anterior guardado na auditoria.

### 1.6 Enum × tabela de referência (D7)
- **Enum Postgres** para conjuntos fechados e estáveis, que só mudam com código novo (perfil, moeda, tipo de cliente, tipo de prazo, documento fiscal, unidade, direção). Lista completa em §11.
- **Tabela de referência** para listas que a coordenação (ou uma resposta da Fernanda) pode mudar: `idiomas`, `tipos_etapa`, `condicoes_pagamento`, `formas_pagamento`, `taxas_arquivo`; depois `modelos_documento` (Fase 2) e `siglas_legadas` (Fase 6). Mudar valor é dado, não migração.

### 1.7 Rastro de importação (D8)
- `id_legado text unique` e `origem origem_registro not null default 'sistema'` (`sistema`, `prototipo`, `planilha`) em `pessoas`, `clientes`, `orcamentos` e `jobs`.
- Permite reimportar sem duplicar (T-23 e Fase 7): a importação faz *upsert* por `id_legado`. Substitui o campo `importado` do protótipo.

### 1.8 Permissões (resumo; detalhe em §3)
- Toda tabela nasce com `enable row level security` e políticas explícitas de `select`, `insert` e `update`. Sem política de `delete`, salvo as exceções de §1.5.
- **Grants explícitos em toda migração de tabela.** No projeto de homologação as tabelas novas não recebem privilégios automáticos, e a RLS sozinha resulta em "permission denied" até para a coordenação (constatado na T-13). Por isso cada migração faz `revoke all on <tabela> from anon` e concede a `authenticated` só o que as políticas usam (`select`, e `insert`/`update` quando houver política de gravação); `delete` só nas tabelas com exceção de §1.5. Funções novas: `revoke execute … from public, anon` e `grant execute … to authenticated`. Modelo: `supabase/migrations/20261205130100_feriados_extras_permissoes.sql` (T-13). `pessoas` também está sem grants na homologação: se nenhuma migração já tiver corrigido, a T-16 (que altera `pessoas`) inclui os grants numa migração nova (não editar a fundação).
- Mudanças de estado com regra (aprovar, liberar, stand by, alterar prazo, numeração) são **funções `security definer`** chamadas pelo app; elas conferem perfil e estado. As políticas de `update` direto ficam restritas a quem edita a linha inteira.

### 1.9 Valores calculados × gravados
- **Calculados (não gravados)**: status do orçamento, status do job, situação financeira (`finSt`), laudas, campos-resumo do pedido (serviço, idiomas, palavras do cabeçalho). Ficam em `src/domain` e, quando preciso em lista, em visões.
- **Gravados**: totais do orçamento (sistema e manual) e o que congela na aprovação; custo do fornecedor ao concluir a parte; marcos de tempo (enviado, aprovado, pronto, liberado).

### 1.10 Divergências em relação ao `AGENTS.md` (para o gerente aprovar)

| # | Regra do AGENTS.md | O que o modelo faz | Situação |
|---|---|---|---|
| A | Regra 3: dinheiro em centavos / `numeric(14,2)` | Preço unitário em `numeric(14,4)`; totais seguem `numeric(14,2)` | **Aprovada** (D3, 06/12/2026); regra 3 atualizada neste PR |
| B | Regra 6: CPF visível só para coordenação e financeiro | Documento fiscal do **cliente** (CPF/CNPJ/Tax ID) também lido pelo comercial, que emite a nota; dados bancários de fornecedores continuam só coordenação e financeiro | **Aprovada** (D16, 06/12/2026) |
| C | Regra 7: nunca apagar dado real | Ligações de configuração (`pessoa_capacidades`, `pessoa_pares`, `cliente_precos`) aceitam `DELETE`, com o valor anterior na auditoria; filhos de orçamento não aprovado também | **A aprovar**. Alternativa sem divergência: coluna `ativo` nessas três tabelas (sem mudar o resto) |
| D | Convenção "valores em snake_case" | O enum existente `tipo_pessoa` usa `INT`/`EXT` (maiúsculas), herdado da fundação | Mantido (mudar exigiria recriar o tipo); só registro |
| E | Regra 4: prazos em dias úteis | Vencimentos, follow-up e "sem resposta há 30 dias" são `date` e o modelo não decide a contagem | Contradição #11 (`docs/12` §3), decide na Fase 5; o modelo serve às duas |

---

## 2. Mapa de entidades por fase

### 2.1 Tabela geral

Legenda de acesso: **C** coordenação, **Co** comercial, **F** financeiro, **E** executor; L = lê, G = grava (insere/altera). "Todos" = qualquer pessoa logada e ativa. Auditoria: **S** = gatilho genérico com valores; **S\*** = só nomes das colunas alteradas (sensível); **N** = sem auditoria (a própria tabela já é histórico, ou é somente leitura).

| Entidade | Fase / tarefa | Finalidade | PK | FKs | Acesso | Aud. | Exclusão |
|---|---|---|---|---|---|---|---|
| `pessoas` | 0 (existe) + T-16 | Cadastro único (internos e externos) | `id` | `user_id`→auth.users, `criado_por` | L todos; G C | S | `ativo` + `desativado_em` |
| `pessoa_capacidades` | 1 / T-16 | Quais etapas cada pessoa pode fazer e em que ordem aparece | (`pessoa_id`,`etapa_cod`) | pessoas, tipos_etapa | L C; G C | S | delete (C) — §1.10 C |
| `externos` | 1 / T-17 | Dados de fornecedor externo (categorias, como recebe) | `pessoa_id` | pessoas, formas_pagamento | L C, Co, F; G C | S | segue `pessoas.ativo` |
| `pessoa_pares` | 1 / T-17 | Pares de idiomas de cada externo | `id` | pessoas, idiomas ×2 | L C, Co, F; G C | S | delete (C) — §1.10 C |
| `regras_cobranca` | 1 / T-17 | Como o fornecedor cobra, com vigência | `id` | pessoas, tipos_etapa | L C, F; G C, F | S | `vigente_ate` (nunca apaga) |
| `pessoas_dados_sensiveis` | 1 / T-17 | CPF/CNPJ e dados bancários de pessoas | `pessoa_id` | pessoas | L C, F; G C, F | S\* | não apaga |
| `clientes` | 1 / T-18 | Cadastro de clientes e condições comerciais | `id` | pessoas (atendente), condicoes_pagamento, formas_pagamento | L C, Co, F; G C, Co | S | `ativo` + `desativado_em` |
| `cliente_solicitantes` | 1 / T-18 | Contatos (solicitantes) do cliente | `id` | clientes | L C, Co, F; G C, Co | S | `ativo` |
| `cliente_precos` | 1 / T-18 | Tabela de preço do cliente | `id` | clientes, idiomas ×2 | L C, Co, F; G C, Co | S | delete (C, Co) — §1.10 C |
| `cliente_dados_fiscais` | 1 / T-18 | CPF/CNPJ/Tax ID do cliente | `cliente_id` | clientes | L C, Co, F; G C, Co | S\* | não apaga |
| `idiomas` | 1 / T-16 | Lista de idiomas e suas propriedades | `codigo` | — | L todos; G C | S | `ativo` |
| `taxas_arquivo` | 1 / T-16 | Taxa por arquivo da juramentada, por idioma | `idioma_codigo` | idiomas | L C, Co, F; G C | S | `ativo` |
| `tipos_etapa` | 1 / T-16 | Etapas de produção (TRN … CDT) | `codigo` | — | L todos; G C | S | `ativo` |
| `condicoes_pagamento` | 1 / T-14 | Condições de pagamento do cliente | `codigo` | — | L C, Co, F; G C | S | `ativo` |
| `formas_pagamento` | 1 / T-14 | Formas de pagamento (cliente e fornecedor) | `codigo` | — | L C, Co, F; G C | S | `ativo` |
| `configuracao_empresa` | 1 / T-14 | Linha única: CNPJ, Pix, cartório, imposto, parâmetros | `id` (boolean) | — | L C, Co, F; G C | S | não apaga |
| `assinaturas_consultores` | 1 / T-14 | Nome de assinatura, cargo e modelo de Word por pessoa | `pessoa_id` | pessoas | L C, Co, F; G C | S | não apaga |
| `feriados_extras` | 1 / T-13 | Feriados além dos nacionais (locais, pontes) | `id` | — | L todos; G C | S | `ativo` |
| `contadores` | 1 / T-23 | Último número de orçamento e de job | `tipo` | pessoas (`atualizado_por`) | L C, Co; G C, Co (ajuste) | S | não apaga |
| `numeros_livres` | 1 / T-23 | Números liberados para reaproveitar | (`tipo`,`numero`) | pessoas | L C, Co; G só por função | S | `usado_em` |
| `auditoria` | 1 / T-15 | Quem mudou o quê, quando | `id` (bigint) | — | L C; G só gatilho | N | nunca |
| `orcamentos` | 2 | Cabeçalho do orçamento | `id` | clientes, cliente_solicitantes, pessoas ×2, condicoes_pagamento, formas_pagamento | L C, Co, F; G C, Co | S | `arquivado_em` |
| `orcamento_opcoes` | 2 | Opções do orçamento (≥ 1) e totais | `id` | orcamentos | L C, Co, F; G C, Co | S | delete só antes de aprovar |
| `orcamento_itens` | 2 | Itens (serviço, origem, formatação) | `id` | orcamento_opcoes, idiomas | idem | S | delete só antes de aprovar |
| `orcamento_item_destinos` | 2 | Destinos do item, preço e cotação de fornecedor | `id` | orcamento_itens, idiomas, pessoas (fornecedor) | idem | S | delete só antes de aprovar |
| `orcamento_item_arquivos` | 2 | Arquivos do cliente por item | `id` | orcamento_itens | idem (+ E via função) | S | delete só antes de aprovar |
| `orcamento_item_extras` | 2 | CDT, apostila, reconhecimento, taxa, envio, etiqueta | `id` | orcamento_itens | idem | S | delete só antes de aprovar |
| `orcamento_item_eventos` | 2 | Datas e horários de interpretação | `id` | orcamento_itens | idem | S | delete só antes de aprovar |
| `modelos_documento` | 2 | Modelos .docx no Storage | `id` | — | L C, Co; G C | S | `ativo` |
| `orcamento_documentos` | 2 | Word/PDF gerados | `id` | orcamentos, pessoas | L C, Co, F; G por função | N | não apaga |
| `jobs` | 3 | Orçamento aprovado: produção, liberação, financeiro | `id` | orcamentos, orcamento_opcoes, pessoas | L C, Co, F; G C (+ funções) | S | `cancelado_em` / `aprovacao_desfeita_em` |
| `job_etapas` | 3 | Etapas geradas por item/destino | `id` | jobs, orcamento_itens, orcamento_item_destinos, tipos_etapa, job_etapas (correção) | L C, Co, F; G C | S | `removida_em` |
| `job_etapa_partes` | 3 | Partes da etapa (≥ 1): executor, prazo, andamento | `id` | job_etapas, job_parciais, pessoas | L C, Co, F, E (as suas); G C, E (as suas, por função) | S | não apaga |
| `parte_arquivos` | 3 | Arquivos de cada parte e palavras contadas | (`parte_id`,`arquivo_id`) | job_etapa_partes, orcamento_item_arquivos | idem partes | S | não apaga |
| `job_parciais` | 3 | Entregas parciais PC1, PC2… | `id` | jobs, orcamento_itens | L C, Co, F; G C | S | não apaga |
| `standby_periodos` | 3 | Períodos de stand by | `id` | jobs, pessoas | L C, Co, F; G por função | S | não apaga |
| `prazo_historico` | 3 | Histórico e pedidos de alteração de prazo | `id` | jobs, job_etapa_partes, standby_periodos, pessoas | L C, Co, F; G por função | N (é histórico) | não apaga |
| `livros_tj` | 3 | Livros de termos de cada juramentado | `id` | pessoas | L C; G C | S | `ativo` |
| `tjs` | 3 | Número do termo por arquivo | `id` | orcamento_item_arquivos, orcamento_item_destinos, livros_tj | L C, Co; G C | S | não apaga |
| `avisos` | 4 | Notificações internas, uma linha por destinatário | `id` | pessoas, jobs, job_etapa_partes | L o destinatário; G por função | N | não apaga (`lido_em`) |
| `trabalho_eventos` | 4 | Iniciar, pausar, retomar, concluir (com hora) | `id` | job_etapa_partes, pessoas | L C, E (os seus); G por função | N (é histórico) | não apaga |
| `documentos_fiscais` | 5 | Notas fiscais e invoices emitidas | `id` | clientes, pessoas | L C, Co, F; G C, Co, F | S | `cancelado_em` |
| `documento_fiscal_jobs` | 5 | Ligação N:N nota × jobs | (`documento_fiscal_id`,`job_id`) | documentos_fiscais, jobs | idem | S | não apaga |
| `recebimentos` | 5 | Pagamentos recebidos do cliente | `id` | jobs, documentos_fiscais, formas_pagamento | L C, Co, F; G C, F | S | `estornado_em` |
| `pendencias_faturamento` | 5 | Bloqueios de emissão (PC, dados, aprovação) | `id` | jobs, pessoas | L C, Co, F; G C, Co, F | S | `resolvida_em` |
| `custos` | 5 | Custo do fornecedor por parte (congela ao pagar) | `id` | job_etapa_partes, pessoas, regras_cobranca, pagamentos_fornecedores | L C, F; G C, F (+ função ao concluir) | S | não apaga |
| `pagamentos_fornecedores` | 5 | Pagamentos feitos a fornecedores | `id` | pessoas, formas_pagamento | L C, F; G C, F | S | `estornado_em` |
| `metas_mensais` | 5 | Meta de faturamento por mês | `mes` | — | L C, F (Co a decidir); G C | S | não apaga |
| `historico_planilhas` | 6 | Jobs antigos das planilhas (só leitura) | `id` | — | L C, Co, F; G só importação | N | nunca |
| `siglas_legadas` | 6 | Conversão de siglas antigas | `sigla` | tipos_etapa | L todos; G C | S | — |
| `importacoes` | 7 | Registro de cada execução de importação | `id` | pessoas | L C; G só script | N | nunca |
| `importacao_ocorrencias` | 7 | Registros não importados ou ajustados, com motivo | `id` | importacoes | L C; G só script | N | nunca |

Visões (sem tabela): painel de indicadores, calendário, fila do executor (`minhas_tarefas()`), lista de jobs com status calculado (Fase 6, D30).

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

Valores provisórios seguindo o protótipo; a T-20 #10 (o que o financeiro vê) muda **só políticas** (§17.1).

| Grupo | Coordenação | Comercial | Financeiro | Executor |
|---|---|---|---|---|
| `pessoas` | L G | L | L | L |
| `pessoa_capacidades` | L G | — | — | — |
| `externos`, `pessoa_pares` | L G | L | L | — |
| `regras_cobranca` | L G | — | L G | — |
| `pessoas_dados_sensiveis` | L G | — | L G | — |
| `clientes`, `cliente_solicitantes`, `cliente_precos` | L G | L G | L | — |
| `cliente_dados_fiscais` | L G | L G | L | — |
| Referências (`idiomas`, `tipos_etapa`, `feriados_extras`) | L G | L | L | L |
| Referências comerciais (`taxas_arquivo`, `condicoes_pagamento`, `formas_pagamento`) | L G | L | L | — |
| `configuracao_empresa`, `assinaturas_consultores` | L G | L | L | — |
| `contadores`, `numeros_livres` | L G | L G | — | — |
| `auditoria` | L | — | — | — |
| Orçamentos (`orcamentos`, `orcamento_*`) | L G | L G | L | — (só via `minhas_tarefas()`) |
| Jobs (`jobs`, `job_etapas`, `job_etapa_partes`, `job_parciais`, TJ) | L G | L (+ liberar por função) | L | as próprias partes, via função |
| `standby_periodos`, `prazo_historico` | L G (função) | L (+ autorizar prazo, se consultor) | L | — |
| `avisos` | os seus | os seus | os seus | os seus |
| `trabalho_eventos` | L | — | — | os seus |
| Financeiro do cliente (`documentos_fiscais`, `recebimentos`, `pendencias_faturamento`) | L G | L G (emite nota) | L G | — |
| Custos e pagamentos a fornecedor | L G | — | L G | — |
| `metas_mensais` | L G | a decidir (Fase 5) | L | — |
| `historico_planilhas` | L | L | L | — |

### 3.2 Funções auxiliares
- Existentes (fundação): `perfil_atual()`, `eh_coordenacao()`, `tocar_atualizado_em()`.
- Novas na T-16, no mesmo padrão (`stable security definer set search_path = public`, `execute` só para `authenticated`):
  - `pessoa_atual_id() returns uuid`: `id` da pessoa ativa ligada a `auth.uid()`.
  - `tem_perfil(variadic perfis perfil[]) returns boolean`: `coalesce(perfil_atual() = any(perfis), false)`. Ex.: `tem_perfil('coordenacao','financeiro')`.
- Fases seguintes: `eh_executor_da_parte(parte_id)`, `eh_consultor_do_job(job_id)`, e as funções de transição (`aprovar_orcamento`, `desfazer_aprovacao`, `marcar_disponivel`, `liberar_job`, `entrar_standby`, `sair_standby`, `pedir_alteracao_prazo`, `responder_alteracao_prazo`, `iniciar_parte`, `pausar_parte`, `concluir_parte`).

### 3.3 Padrão de acesso do executor (D31)
- O executor **não** lê `orcamentos`, `orcamento_*` (valores, cotações) nem tabelas financeiras.
- Lê a própria fila por `minhas_tarefas()` (função `security definer` que devolve só: job, cliente, serviço, idiomas, arquivos e palavras da sua parte, etapa, prazo, situação; **sem valores**). Formato (visão × função) confirmado na Fase 4.
- Grava só pelas funções `iniciar_parte`, `pausar_parte`, `concluir_parte` (que conferem `executor_id = pessoa_atual_id()`), nunca por `update` direto.
- Vê "só a sua parte" (`docs/12` §4, Alterações item 26).

---

## 4. Fase 1 (detalhada)

Formato das tabelas: **Coluna · Tipo · Nulo/padrão · Restrição/observação**. Todas as tabelas: RLS ligada, políticas explícitas, grants explícitos (§1.8), gatilho `tocar_atualizado_em` e gatilho de auditoria (T-15) quando a T-15 já existir; se a tabela nascer antes da T-15, a T-15 liga o gatilho nela.

### 4.1 `pessoas` (existe; acréscimos na T-16, migração nova)

Colunas existentes (fundação, não mudam): `id`, `num text unique`, `nome text not null`, `tipo tipo_pessoa not null default 'INT'`, `funcao text`, `perfil perfil`, `usuario text unique` (minúsculo), `user_id uuid unique → auth.users`, `email text`, `telefone text`, `ativo boolean not null default true`, `criado_em`, `atualizado_em`; checks `usuario_minusculo` e `externo_sem_perfil`.

Acréscimos (D9):

| Coluna | Tipo | Nulo/padrão | Restrição/observação |
|---|---|---|---|
| `desativado_em` | `timestamptz` | nulo | preenchido quando `ativo` vira falso |
| `pendente` | `boolean` | `not null default false` | `check (not pendente or tipo = 'EXT')`: externo criado a partir de nome digitado numa cotação, a completar (`docs/06`, `docs/12` §2 Financeiro) |
| `obs` | `text` | nulo | observações gerais |
| `id_legado` | `text` | nulo | `unique`; id do protótipo (`p…`) |
| `origem` | `origem_registro` | `not null default 'sistema'` | |
| `criado_por` | `uuid` | nulo | `references pessoas(id)` |

- **Não** entra `nome_assinatura` em `pessoas` (ajuste da D9): o nome de assinatura só é usado no Word do orçamento (`assinDe`, protótipo l. 404) e já tem lugar em `assinaturas_consultores` (§4.16, planejada na T-14). Um lugar só.
- "Equipe administrativa não aparece como executor" (`docs/03`) não precisa de coluna: quem não tem linha em `pessoa_capacidades` não aparece nas listas de execução.
- Leitura continua aberta a todo perfil logado (nomes em todas as telas). `email` e `telefone` de externos ficam visíveis a executores; se o revisor considerar isso exposição indevida, a saída é mover contato de externos para `externos` (sem outra mudança).

### 4.2 `pessoa_capacidades` (T-16, D11)

| Coluna | Tipo | Nulo/padrão | Restrição/observação |
|---|---|---|---|
| `pessoa_id` | `uuid` | `not null` | `references pessoas(id)`; parte da PK |
| `etapa_cod` | `text` | `not null` | `references tipos_etapa(codigo)`; parte da PK |
| `prioridade` | `smallint` | `not null default 100` | `check (prioridade between 1 and 999)`; menor aparece primeiro |
| `criado_em`, `atualizado_em` | `timestamptz` | `not null default now()` | |

- PK (`pessoa_id`, `etapa_cod`).
- Vale para **internos e externos**: a linha diz que a pessoa faz a etapa; para externos, a lista de executores ainda filtra pelo par (`pessoa_pares`) e pela categoria (`externos.categorias`). Exemplos: "só a Fernanda faz CERT" = só ela tem linha CERT; "PR JUR: Ranieri e Vitor primeiro" = prioridade 1 para eles, 2 para os demais; "ASS: os mais comuns primeiro" e "Vivian e Jeferson só assinam" = externos com linha só em ASS, prioridade 1; os dois tradutores externos fixos no topo da TRD sem par (`TRD_EXT_COMUNS`, `docs/12` §2) = linha TRD prioridade 1.
- Acesso: coordenação lê e grava; `delete` pela coordenação (§1.10 C).

### 4.3 `externos` (T-17, D10)

| Coluna | Tipo | Nulo/padrão | Restrição/observação |
|---|---|---|---|
| `pessoa_id` | `uuid` | PK | `references pessoas(id)`; gatilho confere `pessoas.tipo = 'EXT'` |
| `categorias` | `categoria_externo[]` | `not null default '{}'` | `simples`, `juramentada`, `interpretacao`. "É juramentado" = `'juramentada' = any(categorias)` (sem coluna própria: o `jur` do protótipo vira categoria) |
| `variante` | `text` | nulo | ex.: "espanhol da Espanha" |
| `forma_pagamento_cod` | `text` | nulo | `references formas_pagamento(codigo)` (com `uso_fornecedor`) |
| `pagamento_modo` | `pagamento_fornecedor_modo` | `not null default 'dias'` | `aprovacao`, `dias`, `mes20`, `antecipado`, `combinado` |
| `pagamento_dias` | `smallint` | nulo | `check (pagamento_modo <> 'dias' or pagamento_dias > 0)`; protótipo padrão 30 |
| `pagamento_texto` | `text` | nulo | descrição do caso a caso (`pag.txt`) |
| `criado_em`, `atualizado_em` | `timestamptz` | | |

- Leitura: coordenação, comercial, financeiro. Gravação: coordenação.

### 4.4 `pessoa_pares` (T-17)

| Coluna | Tipo | Nulo/padrão | Restrição/observação |
|---|---|---|---|
| `id` | `uuid` | PK | |
| `pessoa_id` | `uuid` | `not null` | `references pessoas(id)` |
| `idioma_origem` | `text` | `not null` | `references idiomas(codigo)` |
| `idioma_destino` | `text` | `not null` | `references idiomas(codigo)`; `check (idioma_origem <> idioma_destino)` |
| `criado_em`, `atualizado_em` | `timestamptz` | | |

- `unique (pessoa_id, idioma_origem, idioma_destino)`.
- Leitura: coordenação, comercial (lista de fornecedor na cotação, `docs/04`) e financeiro. Gravação: coordenação; `delete` pela coordenação (§1.10 C).

### 4.5 `regras_cobranca` (T-17, D10)

| Coluna | Tipo | Nulo/padrão | Restrição/observação |
|---|---|---|---|
| `id` | `uuid` | PK | |
| `pessoa_id` | `uuid` | `not null` | `references pessoas(id)` |
| `etapa_cod` | `text` | nulo | `references tipos_etapa(codigo)`; nulo = qualquer etapa (`*`) |
| `direcao` | `direcao` | nulo | `traducao` (estrangeiro → PT), `versao` (PT → estrangeiro); nulo = ambas |
| `unidade` | `unidade_regra` | `not null` | `lauda`, `palavra`, `pagina`, `fixo`, `manual` (preservada exatamente: bug 14) |
| `valor` | `numeric(14,4)` | nulo | `check (valor >= 0)`; obrigatório em `lauda`, `palavra`, `fixo`; nulo em `manual` e `pagina` |
| `moeda` | `moeda` | `not null default 'BRL'` | |
| `palavras_por_lauda` | `smallint` | `not null default 180` | `check (> 0)` |
| `faixas_digital` | `jsonb` | nulo | obrigatório em `pagina`; ver formato abaixo |
| `faixas_fisico` | `jsonb` | nulo | faixas da entrega física (`ff`); nulo = igual à digital |
| `vigente_desde` | `date` | `not null default current_date` | |
| `vigente_ate` | `date` | nulo | `check (vigente_ate is null or vigente_ate >= vigente_desde)` |
| `obs` | `text` | nulo | particularidades (ex.: "descontar última página" da regra antiga da Dari; se virar regra de cálculo, a T-17 cria coluna própria) |
| `criado_por`, `criado_em`, `atualizado_em` | | | |

- Checks por unidade: `(unidade in ('lauda','palavra','fixo')) = (valor is not null)` e `(unidade = 'pagina') = (faixas_digital is not null)`.
- **Formato das faixas** (centavos inteiros, validado em `src/domain` e por `check (jsonb_typeof(faixas_digital) = 'array')`). Exemplo de `"1:12 | 3:15 | +3 até 10 | +2"` (`docs/06`):
  `[{"ate": 1, "total_centavos": 1200}, {"ate": 3, "total_centavos": 1500}, {"ate": 10, "por_pagina_centavos": 300}, {"por_pagina_centavos": 200}]`.
- **Vigência** resolve "regra antiga × 2025" (`docs/12` §4): alterar valor de regra já usada em custo = encerrar a atual (`vigente_ate`) e criar outra. Regra nunca usada pode ser editada (com auditoria). Nunca se apaga.
- Leitura e gravação: coordenação e financeiro.

### 4.6 `pessoas_dados_sensiveis` (T-17, D10)

| Coluna | Tipo | Nulo/padrão | Restrição/observação |
|---|---|---|---|
| `pessoa_id` | `uuid` | PK | `references pessoas(id)` |
| `documento` | `text` | nulo | CPF ou CNPJ, só dígitos; `check (documento ~ '^[0-9]{11}$|^[0-9]{14}$')` |
| `titular` | `text` | nulo | titular da conta, quando diferente da pessoa |
| `contas` | `jsonb` | `not null default '[]'` | lista de contas: `{tipo: "pix"|"banco", chave_pix, tipo_chave, banco, agencia, conta, tipo_conta, titular, documento_titular}` |
| `dados_pagamento_texto` | `text` | nulo | texto livre `dadosPag` do protótipo, guardado como veio até alguém estruturar |
| `criado_em`, `atualizado_em` | `timestamptz` | | |

- Leitura e gravação: **só** coordenação e financeiro (AGENTS.md regra 6).
- Auditoria registra **só os nomes das colunas alteradas**, sem valores (§14).
- RG, nascimento, endereço e o arquivo da ficha **não** entram até decisão (§17.3, T-21).

### 4.7 `clientes` (T-18, D14)

| Coluna | Tipo | Nulo/padrão | Restrição/observação |
|---|---|---|---|
| `id` | `uuid` | PK | |
| `nome` | `text` | `not null` | `check (btrim(nome) <> '')` |
| `tipo` | `tipo_cliente` | `not null` | `pf`, `pj`, `agencia`, `estrangeira` |
| `email` | `text` | nulo | |
| `telefone` | `text` | nulo | |
| `cliente_desde` | `date` | nulo | |
| `atendente_id` | `uuid` | nulo | `references pessoas(id)`: consultor padrão |
| `moeda` | `moeda` | `not null default 'BRL'` | moeda dos valores do cliente |
| `valor_minimo` | `numeric(14,2)` | nulo | `check (>= 0)`; na moeda do cliente |
| `urgencia_pct` | `numeric(6,2)` | nulo | taxa de urgência padrão |
| `bv_tipo` | `tipo_ajuste` | nulo | `pct` ou `valor`; nulo = sem BV |
| `bv_pct` | `numeric(6,2)` | nulo | usado quando `bv_tipo = 'pct'` |
| `bv_valor` | `numeric(14,2)` | nulo | usado quando `bv_tipo = 'valor'` (moeda do cliente) |
| `condicao_pagamento_cod` | `text` | nulo | `references condicoes_pagamento(codigo)` |
| `condicao_dias` | `smallint` | nulo | só na condição "outro" (ou mensal com dias) |
| `condicao_texto` | `text` | nulo | texto do "Outro prazo (especificar)" |
| `documento_fiscal` | `documento_fiscal` | `not null default 'nf'` | `nf`, `invoice`, `sem` (padrão do protótipo `cpgSave`) |
| `forma_pagamento_cod` | `text` | nulo | `references formas_pagamento(codigo)` (com `uso_cliente`) |
| `particularidades_trabalho` | `text` | nulo | campo `regras` do protótipo |
| `particularidades_financeiro` | `text` | nulo | `regrasFin` |
| `obs` | `text` | nulo | |
| `follow_up_ultimo` | `date` | nulo | `follow` |
| `follow_up_dias` | `smallint` | nulo | `check (> 0)`; nulo = padrão da configuração (30) |
| `pendente` | `boolean` | `not null default false` | criado a partir de nome digitado no orçamento |
| `ativo` | `boolean` | `not null default true` | |
| `desativado_em` | `timestamptz` | nulo | |
| `id_legado` | `text` | nulo | `unique` |
| `origem` | `origem_registro` | `not null default 'sistema'` | |
| `criado_por`, `criado_em`, `atualizado_em` | | | |

- Checks: `bv_tipo is null or (bv_tipo = 'pct' and bv_pct is not null) or (bv_tipo = 'valor' and bv_valor is not null)`.
- "PF não tem nota fiscal e paga antecipado" (`docs/07`) é **padrão sugerido** pela tela, não `check`: os dados importados podem divergir.
- Leitura: coordenação, comercial, financeiro. Gravação: coordenação e comercial. Se o financeiro precisar editar "Particularidades do financeiro", vira política adicional (pergunta da T-18).

### 4.8 `cliente_solicitantes` (T-18)

| Coluna | Tipo | Nulo/padrão | Restrição/observação |
|---|---|---|---|
| `id` | `uuid` | PK | |
| `cliente_id` | `uuid` | `not null` | `references clientes(id)` |
| `nome` | `text` | `not null` | `check (btrim(nome) <> '')` |
| `email` | `text` | nulo | |
| `telefone` | `text` | nulo | |
| `ativo` | `boolean` | `not null default true` | |
| `criado_em`, `atualizado_em` | `timestamptz` | | |

Acesso igual a `clientes`.

### 4.9 `cliente_precos` (T-18, D15)

| Coluna | Tipo | Nulo/padrão | Restrição/observação |
|---|---|---|---|
| `id` | `uuid` | PK | |
| `cliente_id` | `uuid` | `not null` | `references clientes(id)` |
| `servico` | `servico_preco` | `not null` | `simples`, `juramentada`, `revisao`, `formatacao_pagina`, `imagem` |
| `direcao` | `direcao` | nulo | `traducao`, `versao`; nulo = ambas (revisão, formatação, imagem) |
| `idioma_origem` | `text` | nulo | `references idiomas(codigo)`; nulo = qualquer (padrão do protótipo) |
| `idioma_destino` | `text` | nulo | `references idiomas(codigo)`; nulo = qualquer |
| `unidade` | `unidade` | `not null` | `lauda` ou `palavra` (simples, juramentada, revisão); `pagina` (formatação); `imagem` |
| `valor` | `numeric(14,4)` | `not null` | `check (valor >= 0)` |
| `moeda` | `moeda` | `not null` | igual à do cliente na criação |
| `criado_em`, `atualizado_em` | `timestamptz` | | |

- `unique nulls not distinct (cliente_id, servico, direcao, idioma_origem, idioma_destino)` (Postgres 15+).
- `servico = 'formatacao_pagina'` (o "Preço por página" do protótipo cobre diagramação e editoração, por isso não se chama `diagramacao_pagina` como na D15).
- T-20 #15: hoje as colunas de idioma ficam nulas; se houver preço por par, basta preencher (§17.1).
- Acesso: leitura coordenação, comercial, financeiro; gravação e `delete` coordenação e comercial (§1.10 C).

### 4.10 `cliente_dados_fiscais` (T-18, D16)

| Coluna | Tipo | Nulo/padrão | Restrição/observação |
|---|---|---|---|
| `cliente_id` | `uuid` | PK | `references clientes(id)` |
| `documento` | `text` | nulo | CPF, CNPJ ou Tax ID (estrangeiro: formato livre) |
| `criado_em`, `atualizado_em` | `timestamptz` | | |

- Endereço de faturamento entra aqui se vier a existir (T-21).
- Leitura: coordenação, comercial e financeiro; **nunca** executor. Gravação: coordenação e comercial. Auditoria sem valores (S\*). Decisão D16 aprovada (§1.10 B).

### 4.11 `idiomas` (T-16, D12)

| Coluna | Tipo | Nulo/padrão | Restrição/observação |
|---|---|---|---|
| `codigo` | `text` | PK | ISO 639-1 minúsculo (`pt`, `en`, `es`, `fr`, `it`, `de`, `zh`…); `check (codigo ~ '^[a-z]{2,3}(-[a-z]{2})?$')` |
| `nome` | `text` | `not null` | `unique` (corrige Chinês/Mandarim duplicado: uma linha `zh`, "Chinês (mandarim)") |
| `sigla` | `text` | `not null` | `unique`; sigla curta exibida (EN, ES, FR, DE…; `IDI_C` do protótipo) |
| `ordem` | `smallint` | `not null default 100` | ordem nas listas (protótipo: inglês, português, espanhol, francês, depois alfabética) |
| `ativo` | `boolean` | `not null default true` | |
| `alfabeto_latino` | `boolean` | `not null default true` | falso = sem preparação na simples (`NLAT`) |
| `conta_palavras` | `boolean` | `not null default false` | contagem automática de palavras na origem (`PAL_CONTA`) |
| `orca_interno` | `boolean` | `not null default false` | a empresa orça na hora, sem cotação externa (`LINT`) |
| `raro_juramentada` | `boolean` | `not null default true` | na juramentada, externo faz preparação e tradução (fora de `CASA5`) |
| `raro_simples` | `boolean` | `not null default true` | na simples, internos não aparecem na TRD, só externos do par e a Fernanda (`parRaro`, fora de `CASA5`) |
| `exige_tj` | `boolean` | `not null default false` | juramentada exige número de TJ (`tjReq`) |
| `tj_so_na_assinatura` | `boolean` | `not null default false` | TJ só cobrado na ASS (espanhol, `docs/05`) |
| `criado_em`, `atualizado_em` | `timestamptz` | | |

Valores iniciais (provisórios, seguem o protótipo; T-20 #1 e #2 mudam só os valores marcados):

| Idioma | orca_interno | conta_palavras | raro_juramentada | raro_simples | alfabeto_latino | exige_tj |
|---|---|---|---|---|---|---|
| Português | sim | sim | não | não | sim | não |
| Inglês | sim | sim | não | não | sim | sim |
| Espanhol | sim | sim | não | não | sim | sim (só na assinatura) |
| Francês | sim | sim | não | não | sim | sim |
| Italiano | **não** (T-20 #1) | sim | não | não | sim | não |
| Alemão | não | sim | sim | **sim** (T-20 #2) | sim | não |
| Chinês, Japonês, Coreano, Árabe, Hebraico, Persa, Russo, Ucraniano, Búlgaro, Grego, Tailandês, Sérvio | não | não | sim | sim | **não** | não |
| Demais (Holandês, Polonês, Catalão…) | não | não | sim | sim | sim | não |

Acesso: leitura todos; gravação coordenação.

### 4.12 `taxas_arquivo` (T-16)

Taxa por arquivo da juramentada (Inglês R$ 12, Espanhol R$ 15; `TAXA_ARQ`). Em tabela própria, e não em `idiomas`, porque todo valor precisa da moeda ao lado (regra 3).

| Coluna | Tipo | Nulo/padrão | Restrição/observação |
|---|---|---|---|
| `idioma_codigo` | `text` | PK | `references idiomas(codigo)`: o idioma estrangeiro do par com português |
| `valor` | `numeric(14,2)` | `not null` | `check (>= 0)` |
| `moeda` | `moeda` | `not null default 'BRL'` | |
| `ativo` | `boolean` | `not null default true` | |
| `criado_em`, `atualizado_em` | `timestamptz` | | |

Se somada ou mínima é regra de domínio (contradição #6, Fase 2). Leitura: coordenação, comercial, financeiro; gravação: coordenação.

### 4.13 `tipos_etapa` (T-16, D13)

| Coluna | Tipo | Nulo/padrão | Restrição/observação |
|---|---|---|---|
| `codigo` | `text` | PK | sigla exibida, com espaço quando houver (`PR JUR`, `REV ORG`, `CONF EDT`) |
| `nome` | `text` | `not null` | `docs/02` |
| `ordem_padrao` | `smallint` | `not null` | `unique`; ordem de `docs/02` |
| `cor` | `text` | `not null` | `check (cor ~ '^#[0-9A-Fa-f]{6}$')`; cores das planilhas (`STC`) |
| `exige_palavras` | `boolean` | `not null default false` | PR JUR, PR SIM, DGR, TRN (`docs/05`, `PREPW`) |
| `recebe_palavras` | `boolean` | `not null default false` | etapas que herdam as palavras contadas (`propagaPal`: TRD, REV, FIN, TRN, MM, REV ORG) |
| `preparacao` | `boolean` | `not null default false` | criada uma vez por item, não por destino (`PREPC`: TRN, PR JUR, PR SIM, DGR, MM) |
| `replica_parcial` | `boolean` | `not null default true` | falso para ASS, CERT, RF, APOST, CDT (`docs/12` §2) |
| `ativo` | `boolean` | `not null default true` | |
| `criado_em`, `atualizado_em` | `timestamptz` | | |

Valores iniciais (17 linhas, `docs/02`): TRN, PR JUR, DGR, PR SIM, MM, REV ORG, TRD, REV, EDT, CONF EDT, LEG, FIN, CERT, ASS, RF, APOST, CDT. Cores do protótipo: TRN/PR JUR/PR SIM/DGR/MM `#FF9999`; REV ORG/REV `#BDD7EE`; TRD `#FCE4D6`; EDT/LEG `#B889DB`; CONF EDT/FIN `#9BC2E6`; CERT `#FFFF99`; ASS `#3F89CD`; RF/APOST/CDT `#D9EAD3`. Cores de status (ORÇ, ALC, STBY, PRONTO, LIB) são da interface e ficam no código.

Siglas antigas do histórico (CONS, DSP TRD…) **não** entram aqui: vão para `siglas_legadas` (Fase 6).

Acesso: leitura todos; gravação coordenação.

### 4.14 `condicoes_pagamento` (T-14)

| Coluna | Tipo | Nulo/padrão | Restrição/observação |
|---|---|---|---|
| `codigo` | `text` | PK | `avista`, `d14`, `d21`, `d28`, `d30`, `d3060`, `d60`, `d90`, `dfm30`, `mensal`, `outro` (`CPG`, protótipo l. 1409) |
| `nome` | `text` | `not null` | texto exibido ("30 dias fora o mês") |
| `modo` | `modo_cobranca` | `not null` | `antecipado`, `nota`, `mensal` |
| `dias` | `smallint` | nulo | dias após a entrega/emissão; nulo em `mensal` e `outro` |
| `dias_fora_mes` | `boolean` | `not null default false` | conta a partir do fim do mês da emissão (`vencDe`) |
| `exige_texto` | `boolean` | `not null default false` | verdadeiro em `outro` |
| `ordem` | `smallint` | `not null default 100` | |
| `ativo` | `boolean` | `not null default true` | |
| `criado_em`, `atualizado_em` | `timestamptz` | | |

"30/60 dias" usa 30 no protótipo (sem parcelas). Parcelamento, se existir, é decisão da Fase 5.

### 4.15 `formas_pagamento` (T-14)

| Coluna | Tipo | Nulo/padrão | Restrição/observação |
|---|---|---|---|
| `codigo` | `text` | PK | |
| `nome` | `text` | `not null` | `unique` |
| `uso_cliente` | `boolean` | `not null default false` | lista do cliente (`FORMAS`) |
| `uso_fornecedor` | `boolean` | `not null default false` | lista do fornecedor (`FPAG`) |
| `ordem` | `smallint` | `not null default 100` | |
| `ativo` | `boolean` | `not null default true` | |
| `criado_em`, `atualizado_em` | `timestamptz` | | |

Valores iniciais: cliente: `transferencia_pix` (Transferência/Pix), `boleto`, `cartao_credito`, `wire_swift`, `paypal`, `dinheiro`; fornecedor: `pix`, `transferencia`, `boleto`, `deposito`, `outro`. "Pix", "Transferência" e "Depósito" antigos de cliente viram `transferencia_pix` na importação (`fpNorm`).

### 4.16 `configuracao_empresa` e `assinaturas_consultores` (T-14, D17)

Nomes e formato já planejados na T-14 (linha única com `id boolean primary key default true check (id)`); este documento adota os da T-14 em vez de `configuracoes` / `id smallint` da D17 (mesma ideia, nome já combinado).

**`configuracao_empresa`**

| Coluna | Tipo | Nulo/padrão | Quem cria | Observação |
|---|---|---|---|---|
| `id` | `boolean` | PK `default true check (id)` | T-14 | linha única, inserida vazia na migração |
| `cnpj` | `text` | nulo | T-14 | só dígitos |
| `razao_social` | `text` | nulo | T-14 | |
| `chave_pix`, `tipo_chave_pix`, `titular_pix` | `text` | nulo | T-14 | Pix da empresa (e-mail do orçamento PF/à vista) |
| `preco_apostila` | `numeric(14,2)` | nulo | T-14 | valor do cartório (`config/precos.apostila`) |
| `preco_reconhecimento_firma` | `numeric(14,2)` | nulo | T-14 | `config/precos.recFirma` |
| `moeda_precos` | `moeda` | `not null default 'BRL'` | T-14 | moeda dos dois preços acima (enum, não `text`) |
| `imposto_padrao_pct` | `numeric(6,2)` | nulo | T-14 | `impPadrao`; `check (0..100)` |
| `follow_up_dias_padrao` | `smallint` | `not null default 30` | T-18 | `FUP_PAD` |
| `acrescimo_cartorio_pct` | `numeric(6,2)` | `not null default 100` | Fase 2 | extras de cartório (`docs/12` §2) |
| `acrescimo_cotacao_pct` | `numeric(6,2)` | `not null default 100` | Fase 2 | acréscimo padrão sobre cotação externa |
| `folga_fornecedor_du` | `smallint` | `not null default 3` | Fase 2 | contradição #4 |
| `folga_prazo_cliente_du` | `smallint` | `not null default 1` | Fase 2 | prazo ao cliente = ideal + 1 d.u. (`PZ_FOLGA`) |
| `hora_padrao_fatal` | `time` | `not null default '18:00'` | Fase 2 | |
| `palavras_por_minuto` | `smallint` | `not null default 160` | Fase 2 | estimativa de áudio/vídeo (`PPM`) |
| `laudas_por_dia`, `paginas_por_dia`, `minutos_por_dia` | `smallint` | `not null default 20 / 30 / 5` | Fase 2 | sugestão de prazo (`LPD`, `PPD`, `MPD`) |
| `sem_resposta_dias` | `smallint` | `not null default 30` | Fase 2 | "sem resposta há X dias" |
| `atualizado_em` | `timestamptz` | | T-14 | |

- Colunas de outras fases entram por migração nova (`alter table … add column`) quando a fase precisar: é acréscimo, não retrabalho.
- A fórmula da lauda (`× 1,15 / 160`) e o arredondamento para múltiplo de R$ 5 são **regra de domínio**, não configuração.
- Acesso (T-14): leitura coordenação, comercial, financeiro; gravação coordenação; executor não lê.

**`assinaturas_consultores`**

| Coluna | Tipo | Nulo/padrão | Restrição/observação |
|---|---|---|---|
| `pessoa_id` | `uuid` | PK | `references pessoas(id)`; qualquer pessoa interna (a tela mostra comercial e coordenação) |
| `nome_assinatura` | `text` | nulo | nome completo de assinatura (`assin`) |
| `cargo` | `text` | nulo | ex.: o que hoje é fixo no código (`cargoDe`) |
| `modelo_word` | `text` | `not null default 'padrao'` | `check in ('padrao','coordenacao')` na T-14; na Fase 2 vira `modelo_documento_id` (FK `modelos_documento`) |
| `imagem_assinatura_path` | `text` | nulo | caminho no Storage (Fase 2) |
| `criado_em`, `atualizado_em` | `timestamptz` | | |

### 4.17 `feriados_extras` (T-13)

Adota o desenho da T-13 (em andamento): os 10 feriados nacionais (9 fixos, incluindo 20/11, + Sexta-feira Santa) são **calculados em `src/domain/diasUteis.ts`** para qualquer ano; a tabela guarda só os extras. Isso substitui a D18 (tabela `feriados` semeada com os nacionais): uma fonte só, testada, que não envelhece.

| Coluna | Tipo | Nulo/padrão | Restrição/observação |
|---|---|---|---|
| `id` | `uuid` | PK | |
| `data` | `date` | `not null` | `unique` |
| `nome` | `text` | `not null` | `check (btrim(nome) <> '')` |
| `ativo` | `boolean` | `not null default true` | |
| `criado_em`, `atualizado_em` | `timestamptz` | | |

Leitura todos (executores veem prazos); gravação coordenação.

### 4.18 `contadores` e `numeros_livres` (T-23, D19)

**`contadores`**

| Coluna | Tipo | Nulo/padrão | Restrição/observação |
|---|---|---|---|
| `tipo` | `tipo_contador` | PK | `orcamento`, `job` |
| `ultimo` | `integer` | `not null` | `check (ultimo >= 0)` |
| `atualizado_por` | `uuid` | nulo | `references pessoas(id)` |
| `criado_em`, `atualizado_em` | `timestamptz` | | |

**`numeros_livres`**

| Coluna | Tipo | Nulo/padrão | Restrição/observação |
|---|---|---|---|
| `tipo` | `tipo_contador` | `not null` | parte da PK |
| `numero` | `integer` | `not null` | parte da PK |
| `motivo` | `text` | `not null` | ex.: "aprovação desfeita" |
| `liberado_em` | `timestamptz` | `not null default now()` | |
| `liberado_por` | `uuid` | nulo | `references pessoas(id)` |
| `usado_em` | `timestamptz` | nulo | preenchido quando reaproveitado (não se apaga) |

Regras em §12. Acesso: leitura coordenação e comercial; ajuste do último número por coordenação **e comercial** (decisão de 06/12/2026, como no protótipo e em `docs/04`), sempre auditado; `numeros_livres` só é gravada pelas funções de numeração.

### 4.19 `auditoria` (T-15, D20)

| Coluna | Tipo | Nulo/padrão | Restrição/observação |
|---|---|---|---|
| `id` | `bigint` | `generated always as identity` PK | |
| `tabela` | `text` | `not null` | |
| `registro_id` | `text` | `not null` | chave do registro em texto (aceita `uuid`, código e chave composta `a|b`); ajuste da D20, que previa `uuid` |
| `acao` | `acao_auditoria` | `not null` | `insert`, `update`, `delete` |
| `campos_alterados` | `text[]` | nulo | nomes das colunas que mudaram (em `update`) |
| `antes` | `jsonb` | nulo | linha anterior; **nulo em tabela sensível** |
| `depois` | `jsonb` | nulo | linha nova; **nulo em tabela sensível** |
| `por` | `uuid` | nulo | `pessoa_atual_id()`; nulo = script/sistema |
| `em` | `timestamptz` | `not null default now()` | |

Índice (`tabela`, `registro_id`, `em`). Detalhes em §14.

### 4.20 Funções da Fase 1
- T-16: `pessoa_atual_id()`, `tem_perfil(variadic perfil[])` (§3.2).
- T-15: `auditar()` (gatilho genérico; argumento `'sensivel'` omite valores).
- T-23: `proximo_numero(tipo_contador)`, `liberar_numero(tipo_contador, integer, text)` (§12).

---

## 5. Fase 2: orçamentos (esboço)

Estrutura (D21, D22): `orcamentos` → `orcamento_opcoes` (≥ 1) → `orcamento_itens` → `orcamento_item_destinos` / `orcamento_item_arquivos` / `orcamento_item_extras` / `orcamento_item_eventos`. Itens, arquivos e destinos são **os mesmos registros** usados pelo job (sem cópia). Status do orçamento **calculado** em `src/domain` (A completar, Aguardando fornecedor, Aguardando cliente se #14 confirmar, Pronto para envio, Aguardando aprovação, Aprovado, Arquivado).

**`orcamentos`** (campos principais)
- Identificação: `numero integer not null unique` (gerado ao primeiro salvamento, §12), `numero_legado text` (orçamentos antigos com "U"), `id_legado`, `origem`.
- Cliente: `cliente_id uuid not null` (nome digitado cria cliente `pendente`), `solicitante_id uuid` (FK `cliente_solicitantes`) e `solicitante_nome text` (quando não cadastrado), `consultor_id`, `coordenador_id` (FK `pessoas`), `canal text` (lista a definir; pode virar tabela de referência), `recebido_em date`.
- Valores: `moeda`, `urgente boolean`, `urgencia_pct numeric(6,2)`, `desconto_tipo tipo_ajuste`, `desconto_pct numeric(6,2)`, `desconto_valor numeric(14,2)`, `bv_tipo`, `bv_pct`, `bv_valor`, `valor_minimo numeric(14,2)` (cópia do cliente, congela na aprovação), `dispensa_minimo boolean`, `valor_por_arquivo boolean`, `opcoes_mesmos_arquivos boolean`.
- Pagamento (cópia do cliente, editável): `condicao_pagamento_cod`, `condicao_modo modo_cobranca`, `condicao_dias`, `dias_fora_mes`, `condicao_texto`, `documento_fiscal`, `forma_pagamento_cod`.
- Prazo: `prazo_tipo prazo_tipo` (`ideal`, `fatal`, `data`), `prazo date`, `prazo_hora time`, `prazo_dias smallint`, `prazo_cliente date`, `prazo_cliente_dias smallint`, `prazo_manual boolean`.
- Prévia: `previa boolean`, `previa_paginas integer`, `previa_descricao text`.
- Texto: `obs`, `obs_faturamento`.
- Marcos: `criado_em`, `enviado_em`, `arquivado_em`, `motivo_arquivamento` (aprovado = existe `jobs` ativo). Possível `aguarda_cliente boolean` (#14).

**`orcamento_opcoes`**: `orcamento_id`, `numero smallint` (`unique (orcamento_id, numero)`), `escolhida boolean` (índice único parcial: uma escolhida), `total_sistema numeric(14,2)`, `total_manual numeric(14,2)` (prevalece), `moeda`, `prazo_dias`, `prazo date`. Sem opções = 1 opção. Total listado = menor opção; prazo geral = maior (domínio).

**`orcamento_itens`**: `opcao_id`, `ordem`, `servico servico` (enum §11), `idioma_origem` (FK `idiomas`), `idiomas_origem_extra text[]` ("+ idioma"), `formatacao formatacao`, `formatacao_preco_unitario numeric(14,4)`, `formatacao_todos_arquivos boolean`, `formatacao_qtd_arquivos integer`, `unidade unidade`, `quantidade numeric(12,2)`, `preco_sugerido numeric(14,4)` (para saber se o consultor alterou), `palavras`, `paginas`, `imagens` (`integer`), `entrega entrega`, `legendagem legendagem` (nulo = sem), `legenda_antes boolean`, `legenda_segundos integer`, `mesmo_arquivo_anterior boolean` (nunca em juramentada: `check`), `dupla_grupo uuid` + `dupla_etapa smallint` (1 | 2), `dupla_direta boolean`, `sem_taxa_arquivo boolean`, `prazo_dias smallint`. Preço de vídeo (`vPreco`/`vUn`) detalhado na fase.

**`orcamento_item_destinos`**: `item_id`, `idioma_destino`, `ordem`, `preco_unitario numeric(14,4)`, `taxa_arquivo numeric(14,2)`, `subtotal numeric(14,2)` (gravado); cotação: `fornecedor_id` (FK `pessoas`), `fornecedor_valor numeric(14,2)`, `fornecedor_moeda moeda`, `fornecedor_prazo_du smallint`, `acrescimo_pct numeric(6,2)`, `estimada boolean`. A moeda do fornecedor é própria e pode diferir da do orçamento.

**`orcamento_item_arquivos`**: `item_id`, `ordem`, `nome`, `paginas`, `digitalizado boolean`, `imagens`, `duracao_seg`, `palavras` (`integer`); `nome_org text` (nome renomeado `ORG_01_job_…`, Fase 3). Se a taxa por arquivo se remove por arquivo (`docs/04`) ou por item (protótipo `semTaxa`), decide a Fase 2 (coluna `sem_taxa_arquivo` num dos dois lugares).

**`orcamento_item_extras`**: `item_id`, `tipo extra_tipo` (`cdt`, `apostila`, `reconhecimento_firma`, `etiqueta`, `taxa_servico`, `envio`), `quantidade`, `valor_unitario numeric(14,2)`, `moeda`, `acrescimo_pct`, `dias_uteis smallint`, `descricao` (meio de envio: Correios, Sedex, Motoboy).

**`orcamento_item_eventos`** (interpretação): `item_id`, `data date`, `inicio time`, `fim time`.

**`modelos_documento`** (D23): `nome`, `arquivo_path` (Storage), `ativo`. **`orcamento_documentos`**: `orcamento_id`, `tipo` (`docx`, `pdf`), `numero_impresso integer` (teste: igual a `orcamentos.numero`, `docs/12` §4), `path`, `gerado_em`, `gerado_por`.

Acesso: coordenação e comercial leem e gravam; financeiro lê; executor não lê. Auditoria em todas, menos `orcamento_documentos`.

---

## 6. Fase 3: jobs e alocação (esboço)

**`jobs`** (D21): `orcamento_id` (índice único parcial onde `aprovacao_desfeita_em is null`), `numero integer` (`unique`; nulo depois de desfeita a aprovação), `opcao_id` (opção escolhida), `aprovado_em timestamptz`, `aprovado_por`, `orcamento_aprovado jsonb` (cópia congelada, ex-`orcSnap`), `prazo date`, `prazo_hora time`, `prazo_tipo`, `prazo_cliente date` (prazo **atual**; o orçamento guarda o prometido), `arquivos_renomeados boolean`, `pasta_transferida boolean`, `documento_final_recebido_em`, `valor_revisto_em`, `pronto_em`, `pronto_por`, `liberado_em`, `liberado_por`, `cancelado_em`, `motivo_cancelamento`, `aprovacao_desfeita_em`, `imposto_pct numeric(6,2)`, `previsao_recebimento date`, `pedido_compra text`, `id_legado`, `origem`. Identificação `job_orçamento` e status (`docs/05`) **calculados**.

**`job_etapas`** (D24): `job_id`, `item_id`, `destino_id` (nulo nas de preparação), `cadeia smallint` (itens "mesmo arquivo" e as duas etapas da versão dupla formam uma cadeia), `ordem`, `etapa_cod`, `revisao_paralela boolean` (#8), `revisor_finaliza boolean`, `origem origem_etapa` (`gerada`, `correcao`), `correcao_de_id` (FK `job_etapas`), `removida_em`. Geradas **uma vez** na aprovação; nunca regeneradas por cima (bug 7).

**`job_etapa_partes`**: **toda etapa tem ≥ 1 parte** (sem divisão = 1 parte). `etapa_id`, `numero smallint`, `parcial_id` (FK `job_parciais`), `executor_id`, `prazo date`, `prazo_hora time`, `palavras integer`, `palavras_informadas boolean`, `documentos integer` (regra por página), `prioridade boolean`, `iniciada_em`, `pausada boolean`, `concluida_em`, `concluida_por`.

**`parte_arquivos`**: (`parte_id`, `arquivo_id`) PK, `palavras integer` (palavras contadas daquele arquivo naquela parte). Junta as duas tabelas previstas na D24 (`parte_arquivos` + `parte_arquivo_palavras`): a palavra é um atributo da mesma ligação.

**`job_parciais`**: `job_id`, `item_id`, `numero smallint` (PC1…), `pagina_de`, `pagina_ate` (`check (pagina_ate >= pagina_de)`).

**`standby_periodos`** (D25): `job_id`, `inicio date`, `fim date` (nulo = em stand by; índice único parcial: um aberto por job), `motivo text not null`, `dias_uteis_parados smallint`, `prorrogacao_aplicada_em timestamptz` (impede aplicar duas vezes, bug 8), `iniciado_por`, `encerrado_por`.

**`prazo_historico`** (D25): `job_id`, `parte_id` (nulo = prazo do job), `de_data`, `de_hora`, `para_data`, `para_hora`, `motivo`, `origem prazo_origem` (`manual`, `standby`, `pedido`), `situacao prazo_situacao` (`pendente`, `autorizado`, `recusado`, `aplicado`), `standby_id`, `solicitado_por`, `solicitado_em`, `respondido_por`, `respondido_em`. Cobre o pedido de alteração (`pzReq`) e a autorização do consultor (`docs/03`).

**`livros_tj`** (D26): `pessoa_id` (juramentado), `nome` (ex.: "Liv B-2026"), `ano smallint`, `folha_inicial`, `folha_final`, `ativo`. **`tjs`**: `arquivo_id`, `destino_id`, `numero integer`, `livro_id`; `unique (livro_id, numero)` e `unique (arquivo_id, destino_id)` (1 TJ por arquivo e destino). Quais idiomas exigem TJ: `idiomas.exige_tj` (#3).

Acesso: coordenação edita (alocação só dela, `docs/03`); comercial e financeiro leem; executor só as próprias partes via função. Transições por função.

---

## 7. Fase 4: executores e avisos (esboço)

**`avisos`** (D27): uma linha **por pessoa destinatária** (o papel `exec/comercial/fin/consultor/coord` do protótipo é resolvido em pessoas na criação). `pessoa_id`, `tipo tipo_aviso` (`disp`, `prio`, `pausa`, `pronto`, `faturar`, `aprovado`, `prazo_pedido`, `prazo_resposta`), `job_id`, `parte_id`, `texto`, `valor numeric(14,2)`, `moeda`, `criado_por`, `criado_em`, `lido_em`. RLS: cada um lê e marca como lido os seus; criação só por função/gatilho. Realtime filtrado por `pessoa_id`. "Faturar" não é criado quando `documento_fiscal = 'sem'` (bug 12).

**`trabalho_eventos`** (D27): `parte_id`, `tipo evento_trabalho` (`iniciar`, `pausar`, `retomar`, `concluir`), `em timestamptz`, `por`. Histórico com hora de início (Alterações item 10). Só inserção.

Fila e carga da equipe: visões/funções sobre `job_etapa_partes` (`minhas_tarefas()`, carga por pessoa, "Processos sem executor").

---

## 8. Fase 5: liberação e financeiro (esboço)

Liberação usa os marcos de `jobs` (`pronto_em`, `liberado_em`) e funções (`marcar_disponivel` só coordenação; `liberar_job` comercial e coordenação; #9).

**`documentos_fiscais`** (D28): `cliente_id`, `tipo tipo_nota` (`nf`, `invoice`), `numero text`, `emissao date`, `vencimento date`, `valor numeric(14,2)`, `moeda`, `descricao`, `pdf_path`, `emitido_por`, `cancelado_em`. **`documento_fiscal_jobs`**: (`documento_fiscal_id`, `job_id`) PK, `valor numeric(14,2)` (parcela do job). A nota mensal cobre vários jobs.

**`recebimentos`**: `job_id`, `documento_fiscal_id`, `valor`, `moeda`, `data date`, `forma_pagamento_cod`, `comprovante_path`, `registrado_por`, `estornado_em`.

**`pendencias_faturamento`**: `job_id`, `tipo pendencia_faturamento` (`pc`, `dados`, `aprov`, `outro`), `texto`, `aberta_em`, `aberta_por`, `resolvida_em`, `resolvida_por`. Pendência aberta bloqueia "Registrar emissão".

**`custos`** (D29): `parte_id` (`unique`), `fornecedor_id`, `regra_id`, `valor_calculado numeric(14,2)`, `valor_manual numeric(14,2)` (prioridade, ex-`custoMan`), `valor_final numeric(14,2) not null`, `moeda`, `vencimento date`, `verificado boolean`, `verificado_por`, `pagamento_id`, `calculado_em`. Gravado quando a parte é concluída; **congela** quando `pagamento_id` é preenchido (gatilho recusa alteração). Correção ao tradutor = parte nova com custo 0 (valor zero é válido: `check (valor_final >= 0)`).

**`pagamentos_fornecedores`**: `fornecedor_id`, `valor`, `moeda`, `data`, `forma_pagamento_cod`, `comprovante_path`, `registrado_por`, `estornado_em`.

**`metas_mensais`**: `mes date` PK (primeiro dia do mês), `valor numeric(14,2)`, `moeda`.

No job: `imposto_pct`, `previsao_recebimento`, `pedido_compra`. Situação financeira (`finSt`), saldo e margem **calculados**. Possível `custos_internos` (#13).

Acesso: financeiro e coordenação gravam o financeiro; comercial emite nota (grava `documentos_fiscais`, `pendencias_faturamento`) e lê recebimentos; custos e pagamentos a fornecedor só coordenação e financeiro.

---

## 9. Fase 6: painel, calendário, arquivo, histórico (esboço)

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
| `moeda` | `BRL`, `USD` | `docs/08`; protótipo `MOEDA_OPTS` l. 145 (EUR e GBP existem em `MOEDAS` mas não são oferecidos) | T-14 (primeira a usar) |
| `origem_registro` | `sistema`, `prototipo`, `planilha` | D8 | T-16 |
| `tipo_contador` | `orcamento`, `job` | `docs/04`; D19 | T-23 |
| `acao_auditoria` | `insert`, `update`, `delete` | D20 | T-15 |
| `categoria_externo` | `simples`, `juramentada`, `interpretacao` | `docs/06`; protótipo `CATS` l. 374 (`simples`, `jur`, `int`) | T-17 |
| `pagamento_fornecedor_modo` | `aprovacao`, `dias`, `mes20`, `antecipado`, `combinado` | `docs/06`; `PAGMODOS` l. 372 (o formulário usa `d30` = `dias` 30 e `outro` = `combinado` + texto) | T-17 |
| `direcao` | `traducao`, `versao` | `docs/06` (`dir`: `trad`/`ver`); `RSERV` l. 1457 | T-17 |
| `unidade_regra` | `lauda`, `palavra`, `pagina`, `fixo`, `manual` | `docs/06`; `UNID` l. 371 | T-17 |
| `tipo_cliente` | `pf`, `pj`, `agencia`, `estrangeira` | `docs/08`; `CLITIPOS` l. 377 | T-18 |
| `documento_fiscal` | `nf`, `invoice`, `sem` | `docs/12` §2 Financeiro (`cond.doc`); `cpgSave` l. 1424 | T-18 |
| `modo_cobranca` | `antecipado`, `nota`, `mensal` | `docs/07`; `MODOS` l. 378 (sem `fatura`, #12) | T-14 |
| `tipo_ajuste` | `pct`, `valor` | `docs/04` (desconto, BV) | T-18 |
| `servico_preco` | `simples`, `juramentada`, `revisao`, `formatacao_pagina`, `imagem` | protótipo `tab`, `precoPag`, `precoImg` (l. 272, 1824) | T-18 |
| `unidade` | `palavra`, `lauda`, `pagina`, `documento`, `imagem`, `minuto`, `hora` | `docs/04`; `UNIDADES` l. 376 (+ `imagem` do `precoImg`) | T-18 |
| `servico` | `simples`, `juramentada`, `certificada`, `revisao`, `video`, `transcricao`, `interpretacao`, `apostilamento` | `docs/04`, `docs/05`; `SERVICOS` l. 152, `MONO` l. 152 | Fase 2 |
| `formatacao` | `nao_aplicavel`, `diagramacao`, `imagens_diagramadas`, `imagens_texto_corrido`, `texto_corrido`, `editoracao` | `docs/04`; `FORMATACOES` l. 164 (as do histórico, `docs/12` §4, decididas na Fase 2) | Fase 2 |
| `entrega` | `digital`, `fisico` | `docs/04`; `ENTREGAS` l. 364 (combinações viram extras) | Fase 2 |
| `extra_tipo` | `cdt`, `apostila`, `reconhecimento_firma`, `etiqueta`, `taxa_servico`, `envio` | `docs/04`, `docs/12` §2; `ENTX` l. 171 | Fase 2 |
| `legendagem` | `srt`, `queimada` | `docs/04` | Fase 2 |
| `prazo_tipo` | `ideal`, `fatal`, `data` | `docs/04` (`pzModo`) | Fase 2 |
| `tipo_documento_gerado` | `docx`, `pdf` | D23 | Fase 2 |
| `origem_etapa` | `gerada`, `correcao` | `docs/12` §2 Correções | Fase 3 |
| `prazo_origem` | `manual`, `standby`, `pedido` | `docs/03`, `docs/05` | Fase 3 |
| `prazo_situacao` | `pendente`, `autorizado`, `recusado`, `aplicado` | `docs/03` | Fase 3 |
| `tipo_aviso` | `disp`, `prio`, `pausa`, `pronto`, `faturar`, `aprovado`, `prazo_pedido`, `prazo_resposta` | `docs/08` Aviso | Fase 4 |
| `evento_trabalho` | `iniciar`, `pausar`, `retomar`, `concluir` | `docs/05`; Alterações item 10 | Fase 4 |
| `tipo_nota` | `nf`, `invoice` | `docs/07` | Fase 5 |
| `pendencia_faturamento` | `pc`, `dados`, `aprov`, `outro` | `docs/12` §2 (`fatPend`) | Fase 5 |

**Listas que são tabela de referência, não enum**: idiomas (`idiomas`), etapas (`tipos_etapa`), condições de pagamento (`condicoes_pagamento`), formas de pagamento (`formas_pagamento`), taxa por arquivo (`taxas_arquivo`), modelos de documento (`modelos_documento`), siglas antigas (`siglas_legadas`). Candidatas a decidir na Fase 2: canal do orçamento e formatações do histórico.

**Status não é enum**: status do orçamento, status do job e situação financeira são calculados (§1.9).

---

## 12. Numeração no banco (D19)

- `contadores` guarda o último número por tipo; `numeros_livres` guarda números liberados.
- `proximo_numero(tipo)` (`security definer`): 1) pega o **menor** número livre não usado com `for update skip locked` e marca `usado_em`; 2) se não houver, faz `update contadores set ultimo = ultimo + 1 … returning ultimo` (a linha fica travada até o fim da transação).
- Chamada **na mesma transação** que grava: gatilho `before insert` em `orcamentos` (número no primeiro salvamento) e dentro de `aprovar_orcamento` (número do job). Se a transação falhar, o número volta (nada se perde, ao contrário de `sequence`).
- `liberar_numero(tipo, numero, motivo)`: usado por `desfazer_aprovacao` (número do job volta à fila, `docs/04`). Orçamentos não se apagam (regra 7), então números livres de orçamento só vêm da importação; reaproveitá-los é decisão da Fase 2.
- Ajuste manual do último número: coordenação e comercial (`update` em `contadores`, política com `tem_perfil('coordenacao','comercial')`, auditado). O banco recusa ajuste para baixo de um número já usado (`check` na função/gatilho).
- Números são `integer` com `unique`; orçamentos antigos com prefixo "U" guardam o texto em `numero_legado`. Valores iniciais (`docs/04`): orçamento 34395, job 21465, conferidos na T-23 contra a exportação.
- Substitui a trava de 6 s do protótipo (`docs/12` §1).

Esboço (não executar):

```sql
-- esboço: proximo_numero
-- with livre as (select numero from numeros_livres where tipo = $1 and usado_em is null
--                order by numero limit 1 for update skip locked)
-- update numeros_livres set usado_em = now() where (tipo, numero) = ($1, (select numero from livre))
-- returning numero;
-- senão: update contadores set ultimo = ultimo + 1 where tipo = $1 returning ultimo;
```

---

## 13. Dados sensíveis e Storage

| Dado | Onde fica | Quem lê | Observação |
|---|---|---|---|
| CPF/CNPJ e contas de fornecedores e da equipe | `pessoas_dados_sensiveis` | coordenação, financeiro | AGENTS.md regra 6 |
| CPF/CNPJ/Tax ID de clientes | `cliente_dados_fiscais` | coordenação, comercial, financeiro | D16 aprovada (§1.10 B) |
| CNPJ e chave Pix da empresa | `configuracao_empresa` | coordenação, comercial, financeiro | dado da empresa, não pessoal; não fica no código |
| Contato (e-mail, telefone) de pessoas | `pessoas` | todos os logados | não é dado sensível pela regra 6; ver nota em §4.1 |
| Contato de clientes | `clientes`, `cliente_solicitantes` | coordenação, comercial, financeiro | executor não lê |

**Storage (buckets privados, políticas por perfil em `storage.objects`)**

| Bucket | Conteúdo | Leitura | Gravação | Fase |
|---|---|---|---|---|
| `modelos` | modelos .docx e imagens de assinatura | coordenação, comercial (e a função que gera documentos) | coordenação | 2 |
| `orcamentos` | Word/PDF gerados | coordenação, comercial, financeiro | função de geração | 2 |
| `notas` | PDF de NF/invoice | coordenação, comercial, financeiro | coordenação, comercial, financeiro | 5 |
| `comprovantes-recebimento` | comprovantes de clientes | coordenação, comercial, financeiro | coordenação, financeiro | 5 |
| `comprovantes-pagamento` | comprovantes de pagamento a fornecedores (têm dados bancários) | coordenação, financeiro | coordenação, financeiro | 5 |
| `fichas` | ficha de cadastro de executor | coordenação, financeiro | coordenação | só se T-21 decidir guardar |

- Caminhos no banco (`*_path`) guardam a chave do objeto, nunca URL pública. Download por URL assinada de curta duração.
- Nada de dado real em migração, seed, teste ou doc.

---

## 14. Auditoria (D20)

- **Uma tabela genérica `auditoria`** (§4.19), preenchida só pelo gatilho `auditar()` (`security definer`), `after insert or update or delete`, por linha.
- **Tabelas auditadas**: todas as de cadastro, referência, configuração, numeração, orçamento, job, alocação, financeiro (marcadas S ou S\* em §2.1).
- **Fora da auditoria**: a própria `auditoria`; tabelas que já são histórico só de inserção (`prazo_historico`, `trabalho_eventos`, `avisos`); `orcamento_documentos`; tabelas de importação e `historico_planilhas`.
- **Tabelas sensíveis** (`pessoas_dados_sensiveis`, `cliente_dados_fiscais`): o gatilho recebe o argumento `'sensivel'` e grava só `campos_alterados`, com `antes` e `depois` nulos. A auditoria **não** copia CPF, CNPJ, conta, chave Pix.
- `update` que não muda nada (só `atualizado_em`) não gera linha.
- `por` = `pessoa_atual_id()`; nulo quando é script (importação, que se identifica em `importacoes`).
- Leitura: só coordenação (provisório). Sem `insert`/`update`/`delete` pelo app.
- **Históricos de negócio** que o usuário vê (`prazo_historico`, `standby_periodos`, `trabalho_eventos`) são tabelas próprias e não substituem a auditoria; a auditoria é a prova técnica de quem mudou o quê.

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
| `cond` / `cpg` | `clientes.condicao_pagamento_cod` |
| `modo` | descartado: vem de `condicoes_pagamento.modo`; `fatura` (legado, #12) vira `documento_fiscal = 'invoice'` |
| `dias` | `clientes.condicao_dias` (só em `outro`/`mensal`; nas demais vem da condição) |
| `dfm` | descartado: `condicoes_pagamento.dias_fora_mes` (código `dfm30`) |
| `cpgOutro` | `clientes.condicao_texto` |
| `docF` / `docFiscal` | `clientes.documento_fiscal` |
| `formaPag` | `clientes.forma_pagamento_cod` (normalizado por `fpNorm`) |
| `valMin` | `clientes.valor_minimo` |
| `urg` / `urgPct` | `clientes.urgencia_pct` |
| `tab.simVer`, `tab.simTrad` | `cliente_precos` (`simples`, `versao` / `traducao`) |
| `tab.jurVer`, `tab.jurTrad` | `cliente_precos` (`juramentada`, `versao` / `traducao`) |
| `tab.rev` | `cliente_precos` (`revisao`, direção nula) |
| `tab.un_sim`, `tab.un_jur`, `tab.un_rev` | `cliente_precos.unidade` da linha correspondente (sem `un_*`, aplica `unDe`/`tabUn` do protótipo) |
| `preco`, `unidade` (legado, antes de `tab`) | `cliente_precos` (`simples`, ambas as direções), só quando não há `tab` (`tabDe`) |
| `precoPag` | `cliente_precos` (`formatacao_pagina`, unidade `pagina`) |
| `precoImg` | `cliente_precos` (`imagem`, unidade `imagem`) |
| `regras` (texto "Particularidades do trabalho"; `docs/08` chama de preços, #15) | `clientes.particularidades_trabalho` |
| `regrasFin` | `clientes.particularidades_financeiro` |
| `bvTipo` | `clientes.bv_tipo` |
| `bvVal` | `clientes.bv_pct` ou `clientes.bv_valor`, conforme `bvTipo` |
| `obs` | `clientes.obs` |
| `follow` | `clientes.follow_up_ultimo` |
| `followDias` | `clientes.follow_up_dias` (nulo se igual ao padrão 30) |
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
| `funcao` | `pessoas.funcao` (texto exibido); o perfil de acesso é decidido na criação do login (T-19), não pelo texto |
| `uid` | descartado: identidade do claude.ai; o login novo é `pessoas.user_id` (T-19) |
| `assin` | `assinaturas_consultores.nome_assinatura` (só internos; protótipo l. 1475) |
| `email` | `pessoas.email` |
| `tel` | `pessoas.telefone` |
| `cats[]` (`simples`, `jur`, `int`) | `externos.categorias` |
| `jur` | `externos.categorias` contém `juramentada` |
| `pares[]` (`"Inglês>Português"`) | `pessoa_pares` (nomes convertidos em `idiomas.codigo`) |
| `variante` | `externos.variante` |
| `regras[].cod` (`TRD`, `REV`, `ASS`, `*`) | `regras_cobranca.etapa_cod` (`*` = nulo); também gera `pessoa_capacidades` iniciais do externo |
| `regras[].dir` (`trad`, `ver`, vazio) | `regras_cobranca.direcao` |
| `regras[].u` | `regras_cobranca.unidade` (preservada: bug 14) |
| `regras[].v` | `regras_cobranca.valor` |
| `regras[].n` | `regras_cobranca.palavras_por_lauda` |
| `regras[].f` | `regras_cobranca.faixas_digital` (texto convertido em `jsonb` de centavos) |
| `regras[].ff` | `regras_cobranca.faixas_fisico` |
| `pag.modo` (`aprov`, `d30`, `dias`, `mes20`, `antecipado`, `combinado`, `outro`) | `externos.pagamento_modo` (`d30` → `dias` 30; `outro` → `combinado`) |
| `pag.dias` | `externos.pagamento_dias` |
| `pag.txt` | `externos.pagamento_texto` |
| `formaPag` | `externos.forma_pagamento_cod` |
| `dadosPag` | `pessoas_dados_sensiveis.dados_pagamento_texto` (estruturação em `documento`/`contas` só por script, sem abrir o dado no contexto) |
| `obs` | `pessoas.obs` |
| `_ult` | descartado: estado temporário da tela (último par digitado) |
| Capacidades fixas por nome (`CAP`, `docs/06`) | `pessoa_capacidades` |
| Nomes no topo da TRD (`TRD_EXT_COMUNS`) e ASS mais comuns | `pessoa_capacidades.prioridade` |

### 15.4 Pedido (orçamento e job)

| Campo | Destino |
|---|---|
| `id` | `orcamentos.id_legado` e `jobs.id_legado` |
| `numero` | `orcamentos.numero` (texto com "U" → `numero_legado`) |
| `job` | `jobs.numero` |
| `status` = `orcamento` | calculado: orçamento sem job ativo |
| `status` = `aprovado` | existe `jobs` (aprovado em `jobs.aprovado_em`) |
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
| `dscTipo` | `orcamentos.desconto_tipo` |
| `dscPct` | `orcamentos.desconto_pct` |
| `desconto` | `orcamentos.desconto_valor` |
| `bv` | descartado: `orcamentos.bv_tipo` não nulo |
| `bvTipo`, `bvVal` | `orcamentos.bv_tipo`, `bv_pct` / `bv_valor` |
| `valMin` | `orcamentos.valor_minimo` |
| `semMin` | `orcamentos.dispensa_minimo` |
| `totalSist` | `orcamento_opcoes.total_sistema` |
| `totalMan` | `orcamento_opcoes.total_manual` |
| `opcoes` | descartado: "tem opções" = mais de uma linha em `orcamento_opcoes` (no protótipo cada item é uma opção) |
| `opcMesmo` | `orcamentos.opcoes_mesmos_arquivos` |
| `opcEscolhida` | `orcamento_opcoes.escolhida` e `jobs.opcao_id` |
| `valArq` | `orcamentos.valor_por_arquivo` |
| `cond.modo` | `orcamentos.condicao_modo` (`fatura` → `nota` + `documento_fiscal = 'invoice'`, #12) |
| `cond.cpgTxt` | `orcamentos.condicao_pagamento_cod` (por texto) e `condicao_texto` em "outro" |
| `cond.dias` | `orcamentos.condicao_dias` |
| `cond.doc` | `orcamentos.documento_fiscal` |
| `cond.dfm` | `orcamentos.dias_fora_mes` |
| `formaPag` | `orcamentos.forma_pagamento_cod` |
| `obs` | `orcamentos.obs` |
| `obsFat` | `orcamentos.obs_faturamento` |
| `prazo`, `prazoHora` | `orcamentos.prazo`, `prazo_hora` (e cópia atual em `jobs.prazo`, `prazo_hora`) |
| `prazoCli` | `orcamentos.prazo_cliente` (e `jobs.prazo_cliente`) |
| `prazoTipo` (`Ideal`/`Fatal`), `pzModo` (`ideal`/`fatal`/`data`) | `orcamentos.prazo_tipo` (os dois viram um) |
| `pzDias` | `orcamentos.prazo_dias` |
| `pzCliDias` | `orcamentos.prazo_cliente_dias` |
| `pzMan` | `orcamentos.prazo_manual` |
| `prazoHist[]` (`de`, `deH`, `para`, `paraH`, `motivo`, `por`, `aut`, `em`, `recusado`) | `prazo_historico` (`de_data`, `de_hora`, `para_data`, `para_hora`, `motivo`, `solicitado_por`, `respondido_por`, `solicitado_em`, `situacao`) |
| `pzReq` (`para`, `hora`, `motivo`, `por`) | `prazo_historico` com `situacao = 'pendente'`, `origem = 'pedido'` |
| `procs[]` | `job_etapas` + `job_etapa_partes` (§15.6) |
| `alc` | descartado: ALC é status calculado |
| `stby` | descartado: existe `standby_periodos` com `fim` nulo |
| `stbyMotivo`, `stbyDesde` | `standby_periodos.motivo`, `inicio` (período aberto) |
| `stbyHist[]` (`de`, `ate`, `motivo`, `dias`) | `standby_periodos` (`inicio`, `fim`, `motivo`, `dias_uteis_parados`; `prorrogacao_aplicada_em` preenchido) |
| `pronto`, `prontoEm` | `jobs.pronto_em` |
| `previa` | `orcamentos.previa` (+ `previa_paginas`, `previa_descricao`) |
| `valRevisto` | `jobs.valor_revisto_em` |
| `orgRenomeado` | `jobs.arquivos_renomeados` |
| `pastaTransferida` | `jobs.pasta_transferida` |
| `pagamentos[]` (`valor`, `data`, `forma`, …) | `recebimentos` |
| `comprovante` (do recebimento) | `recebimentos.comprovante_path` |
| `fin.doc` | `documentos_fiscais.numero` (+ `tipo` pela `documento_fiscal` do job) e `documento_fiscal_jobs` |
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
| `deMais` | `orcamento_itens.idiomas_origem_extra` |
| `para`, `paras[]` | `orcamento_item_destinos.idioma_destino` (uma linha por destino) |
| `desc` (nomes separados por `;`) | `orcamento_item_arquivos.nome` |
| `arquivos` | descartado: contagem de `orcamento_item_arquivos` (sem nomes, a importação cria "Arquivo 1…n") |
| `arqPags[]` (`nome`, `pags`, `scan`, `imgs`, `dur`) | `orcamento_item_arquivos` (`nome`, `paginas`, `digitalizado`, `imagens`, `duracao_seg`) |
| `arqPal[]` (`nome`, `pal`) | `orcamento_item_arquivos.palavras` |
| `palavras` | `orcamento_itens.palavras` |
| `paginas` | `orcamento_itens.paginas` |
| `imagens` | `orcamento_itens.imagens` |
| `formatacao` | `orcamento_itens.formatacao` |
| `fmtPreco` | `orcamento_itens.formatacao_preco_unitario` |
| `fmtTodos` | `orcamento_itens.formatacao_todos_arquivos` |
| `fmtArqs` | `orcamento_itens.formatacao_qtd_arquivos` |
| `un` | `orcamento_itens.unidade` |
| `qtd` | `orcamento_itens.quantidade` |
| `preco` | `orcamento_item_destinos.preco_unitario` (destino único) |
| `precoAutoV` | `orcamento_itens.preco_sugerido` |
| `precosL[]` | `orcamento_item_destinos.preco_unitario` (por destino) |
| `taxasArq[]` | `orcamento_item_destinos.taxa_arquivo` |
| `semTaxa` | `orcamento_itens.sem_taxa_arquivo` (ou por arquivo, Fase 2) |
| `entrega` | `orcamento_itens.entrega` + `orcamento_item_extras` (CDT, apostila, reconhecimento, etiqueta) |
| `envio` | `orcamento_item_extras` (`tipo = 'envio'`, `descricao`) |
| `envDias` | `orcamento_item_extras.dias_uteis` (envio) |
| `cdtDias`, `apoDias`, `recDias` | `orcamento_item_extras.dias_uteis` (cdt, apostila, reconhecimento) |
| `xCdt`, `xApo`, `xRec` | `orcamento_item_extras.valor_unitario` (cdt, apostila, reconhecimento) |
| `xTaxa` | `orcamento_item_extras` (`taxa_servico`) |
| `xEnvio` | `orcamento_item_extras` (`envio`).`valor_unitario` |
| `legenda` | `orcamento_itens.legendagem` não nulo |
| `legTipo` | `orcamento_itens.legendagem` (`srt`, `queimada`) |
| `legOrd` | `orcamento_itens.legenda_antes` |
| `mesmo` | `orcamento_itens.mesmo_arquivo_anterior` |
| `etapa` (1 ou 2) | `orcamento_itens.dupla_etapa` |
| `dupla` | `orcamento_itens.dupla_grupo` |
| `direto` | `orcamento_itens.dupla_direta` |
| `cots[destino]` (`forn`, `valor`, `prazo`, `pct`, `estimado`) | `orcamento_item_destinos` (`fornecedor_id`, `fornecedor_valor` + `fornecedor_moeda`, `fornecedor_prazo_du`, `acrescimo_pct`, `estimada`); nome sem cadastro cria `pessoas` EXT `pendente` |
| `tj` (texto, ex.: `0609 Liv B-2026`) | `tjs` + `livros_tj` (texto interpretado na importação) |
| `tjDe`, `tjAte` | `tjs.numero` (um por arquivo, de `tjDe` a `tjAte`) |
| `tjLivro` | `tjs.livro_id` (`livros_tj.nome`) |
| `pzDias` | `orcamento_itens.prazo_dias` |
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
| `feitoEm` | `job_etapa_partes.concluida_em` (data, quando falta `feitoTs`) |
| `feitoTs` | `job_etapa_partes.concluida_em` + `trabalho_eventos(concluir)` |
| `iniciado` | `job_etapa_partes.iniciada_em` + `trabalho_eventos(iniciar)` |
| `pausado` | `job_etapa_partes.pausada` |
| `pal` | `job_etapa_partes.palavras` |
| `palArqs[]` (`arq`, `pal`) | `parte_arquivos.palavras` |
| `palContadas` | `job_etapa_partes.palavras_informadas` |
| `docs` | `job_etapa_partes.documentos` |
| `custoMan` | `custos.valor_manual` (texto "1.234,56" convertido sem `float`) |
| `pago` | `custos.pagamento_id` não nulo |
| `pagoEm` | `pagamentos_fornecedores.data` (um pagamento por fornecedor e data na importação) |
| `par` | `job_etapas.revisao_paralela` |
| `revFin` | `job_etapas.revisor_finaliza` |
| `ext` | descartado: derivado de `pessoas.tipo` do executor |
| `partes[]` | `job_etapa_partes` (uma linha por parte) |
| `partes[].arqs` | `parte_arquivos` |
| `partes[].exec`, `prazo`, `hora`, `feito`, `feitoEm`, `feitoTs`, `iniciado`, `pausado`, `pal`, `palArqs`, `palContadas` | mesmas colunas de `job_etapa_partes` / `parte_arquivos` acima |

### 15.7 Aviso (`avisos`)

| Campo | Destino |
|---|---|
| `tipo` | `avisos.tipo` (`pzReq` → `prazo_pedido`, `pzResp` → `prazo_resposta`) |
| `para` (`exec`, `comercial`, `fin`, `consultor`, `coord`) | `avisos.pessoa_id` (papel resolvido em uma linha por pessoa) |
| `exec` | `avisos.pessoa_id` quando `para = exec` |
| `cons` | `avisos.pessoa_id` quando `para = consultor` |
| `pedidoId` | `avisos.job_id` (via `jobs.id_legado`) |
| `job` | descartado: obtido de `jobs.numero` |
| `cliente` | descartado: obtido do job |
| `cod` | `avisos.parte_id` (etapa do aviso; resolvido na importação quando possível) |
| `docs[]` | `avisos.texto` (lista de documentos no texto) |
| `txt` | `avisos.texto` |
| `valor` | `avisos.valor` + `avisos.moeda` (do orçamento) |
| `por` | `avisos.criado_por` |
| `em` | `avisos.criado_em` |
| `lido` | `avisos.lido_em` (data da importação quando `true`) |

Avisos antigos já lidos podem simplesmente não ser importados (decisão da Fase 7).

### 15.8 Histórico das planilhas (`dados/historico_planilhas.json`)

| Campo | Destino |
|---|---|
| `j` (`job_orçamento - Cliente`) | `historico_planilhas.job_numero`, `orcamento_numero`, `cliente` |
| `pr` (`[cod, executor, INT/EXT]`) | `historico_planilhas.processos` (siglas via `siglas_legadas`) |
| `serv`, `de`, `para`, `pal`, `fmt` | `historico_planilhas.servico`, `idioma_origem`, `idioma_destino`, `palavras`, `formatacao` |
| `n`, `o`, `c`, `st`, `ex`, `pe`, `co` | `historico_planilhas.bruto` (normalização decidida na Fase 6, com o significado de cada chave) |

---

## 16. Bugs de `docs/12` §5 evitados pelo modelo

| Bug | Como o modelo impede |
|---|---|
| 1. Dinheiro em `float`; `custoMan` como texto | `numeric(14,2)`/`numeric(14,4)` no banco, centavos no domínio, faixas em `jsonb` de centavos inteiros; importação converte "1.234,56" sem `float` |
| 2. Moedas misturadas | `moeda` em toda linha com valor; cotação com `fornecedor_moeda` própria; nada soma moedas diferentes; margem por moeda até a Fase 5 decidir câmbio |
| 3. Desmarcar etapa apaga pagamento | etapa tem `removida_em` (não se apaga); `custos` e `pagamentos_fornecedores` são tabelas próprias sem `delete`; FK `restrict` |
| 4. "A pagar" recalcula com a regra nova | `custos.valor_final` gravado na conclusão e congelado ao pagar; regras com vigência |
| 5. Partes com fornecedores diferentes | toda etapa tem partes; `custos` é por parte (`parte_id unique`) |
| 6. ASS gratuita por TRD em qualquer item | custo chega a `job_etapas.item_id`; a regra de domínio compara a TRD **do mesmo item** |
| 7. Aprovar regenera etapas | etapas geradas uma vez por `aprovar_orcamento`; nenhuma função regenera por cima |
| 8. Prorrogação de stand by aplicada duas vezes | `standby_periodos.prorrogacao_aplicada_em` + um período aberto por job |
| 10. Identidade e regras pelo primeiro nome | `pessoas.id`/`user_id`, `pessoa_capacidades`, `assinaturas_consultores`, `cotação.fornecedor_id` |
| 12. Aviso "faturar" com `doc = sem` | `documento_fiscal` enum no cliente/orçamento; a função de liberação não cria aviso quando é `sem` |
| 14. Unidade da regra perdida ao salvar | enum `unidade_regra` com 5 valores + `check` por unidade + faixas digital/físico separadas |
| 15. Exclusão física; ids `Math.random` | sem política de `delete` (exceções de §1.5); `gen_random_uuid()` |
| 16. CNPJ, Pix, cargos e nomes no código | `configuracao_empresa`, `assinaturas_consultores` |
| 17. Chinês e Mandarim duplicados | `idiomas` com `nome unique` e uma linha `zh` |

### 16.2 Casos de borda cobertos

| Caso | Como o modelo cobre |
|---|---|
| Orçamento em USD com cotação do fornecedor em BRL | `orcamentos.moeda = USD`; `orcamento_item_destinos.fornecedor_moeda = BRL`; o preço ao cliente fica em USD; nenhuma soma entre os dois; câmbio é decisão da Fase 2/5 |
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

| Pergunta | Onde bate | Resposta A | Resposta B | Muda estrutura? |
|---|---|---|---|---|
| #1 Italiano é raro? | `idiomas` (linha `it`): `orca_interno`, `raro_juramentada`, `raro_simples` | **Não é raro** (glossário): `orca_interno = true` | **É raro / cota externo** (protótipo, padrão provisório): `orca_interno = false`; se também na juramentada, `raro_juramentada = true` | Não: só dados |
| #2 Alemão raro na simples? | `idiomas` (linha `de`): `raro_simples`; `pessoa_capacidades` | **Equipe também traduz**: `raro_simples = false` | **Só externo** (protótipo, provisório): `raro_simples = true` | Não: só dados |
| #10 O que o financeiro vê | políticas RLS (§3.1) | **Tudo** (protótipo, provisório): políticas de leitura do financeiro em jobs, etapas, partes, calendário | **Só financeiro, orçamentos, clientes, externos, arquivo**: remove as políticas de leitura do financeiro em `job_etapas`, `job_etapa_partes` e visões de produção | Não: só políticas |
| #15 Preço por par? | `cliente_precos.idioma_origem/destino` | **Por serviço e direção** (protótipo, provisório): colunas nulas | **Por par**: colunas preenchidas; a busca de preço tenta o par e cai no geral | Não: só dados (e regra de domínio de busca) |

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

Outras em aberto:
- **Fase 2**: reaproveitar números livres de orçamento (orçamento nunca se apaga); moeda da cotação quando o orçamento é USD e como chegar ao preço ao cliente; remoção da taxa por arquivo por item ou por arquivo; canal do orçamento como lista; formatações e entregas do histórico (Editoração com/sem minuta, Bicolunado, Caso especial).
- **Fase 3**: "Cancelar aprovação" guarda o job com `aprovacao_desfeita_em` e libera o número (proposta deste documento; alternativa: apagar o job se nenhuma etapa começou, o que exigiria exceção à regra 7).
- **Fase 5**: conversão de moeda na margem (receita USD × custo BRL): guardar taxa de câmbio por job ou mostrar margem por moeda; parcelamento "30/60 dias"; se o comercial vê metas.

### 17.3 Sensível a ajustes de escopo (T-21)

| Ajuste possível | Parte do modelo que muda |
|---|---|
| Executores externos acessam o sistema (`docs/10`) | `pessoas`: retirar o check `externo_sem_perfil` (ou novo perfil `externo`); RLS de fila para externos em `job_etapa_partes`, `avisos`, `minhas_tarefas()`; talvez leitura dos próprios `custos`/`pagamentos_fornecedores` |
| Login Microsoft (`docs/10`) | `pessoas.usuario`/`user_id` e o fluxo da T-19; tabelas de negócio não mudam |
| Integração com SharePoint (pasta do job, `ORG_01_…`) | colunas de caminho/estado em `jobs` e `orcamento_item_arquivos.nome_org`; sem integração ficam só `arquivos_renomeados` e `pasta_transferida` |
| Emissão de nota integrada | `documentos_fiscais` ganha estado e retorno do emissor |
| Guardar os dados completos da ficha (RG, nascimento, endereço, várias contas, endereço do cartório) e o arquivo | amplia `pessoas_dados_sensiveis`; bucket `fichas` |
| Custo interno e "economias internas" (`docs/12` §4) | entidade nova na Fase 5 (`custos_internos`) |
| Multimoeda além de BRL/USD ou câmbio | valores novos no enum `moeda` (EUR, GBP já aparecem no protótipo); colunas de taxa de câmbio |
| Histórico das planilhas e Calendário (Fase 6) | profundidade da normalização de `historico_planilhas` |
| Modelos Word por pessoa e assinaturas | `assinaturas_consultores`, `modelos_documento` |
| Avisos por e-mail/WhatsApp | canal e estado de envio em `avisos` |

---

## 18. Impacto nas próximas tarefas

| Tarefa | Cria / altera | Observações |
|---|---|---|
| T-13 | `feriados_extras` | como já planejado na T-13 (nacionais no código) |
| T-14 | enums `moeda` e `modo_cobranca`; `configuracao_empresa`, `assinaturas_consultores`, `condicoes_pagamento`, `formas_pagamento` | ajustes à spec da T-14 abaixo |
| T-15 | enum `acao_auditoria`; `auditoria`; função `auditar()`; liga o gatilho em todas as tabelas que já existirem | tabelas criadas depois ligam o gatilho na própria migração |
| T-16 | enum `origem_registro`; acréscimos em `pessoas` (§4.1); `idiomas`, `taxas_arquivo`, `tipos_etapa` (com valores iniciais); `pessoa_capacidades`; funções `pessoa_atual_id()` e `tem_perfil()` | valores de `idiomas` provisórios até a T-20 |
| T-17 | enums `categoria_externo`, `pagamento_fornecedor_modo`, `direcao`, `unidade_regra`; `externos`, `pessoa_pares`, `regras_cobranca`, `pessoas_dados_sensiveis` | depende de `idiomas`, `tipos_etapa`, `formas_pagamento` |
| T-18 | enums `tipo_cliente`, `documento_fiscal`, `tipo_ajuste`, `servico_preco`, `unidade`; `clientes`, `cliente_solicitantes`, `cliente_precos`, `cliente_dados_fiscais`; coluna `configuracao_empresa.follow_up_dias_padrao` | depende de `condicoes_pagamento`, `formas_pagamento`, `idiomas` |
| T-19 | nenhuma tabela nova (usa `pessoas.usuario`, `user_id`, `perfil`, `ativo`, `desativado_em`) | |
| T-23 | enum `tipo_contador`; `contadores`, `numeros_livres`, funções `proximo_numero()`/`liberar_numero()`; usa `id_legado`/`origem`; opcionalmente `importacoes` e `importacao_ocorrencias` | valores iniciais conferidos contra a exportação |

Ordem sugerida: T-13 e T-14 (independentes) → T-15 → T-16 → T-17 e T-18 → T-19 → T-23.

**Ajustes às specs já planejadas** (o gerente decide se atualiza a spec):
- **T-14**: usar o enum `moeda` em `moeda_precos` (em vez de `text`); `imposto_padrao_pct` como `numeric(6,2)` (padrão de percentual deste documento; `numeric(5,2)` também comporta 0 a 100); acrescentar `imagem_assinatura_path` só na Fase 2; incluir `condicoes_pagamento` e `formas_pagamento` (tabelas de referência de configuração editadas pela coordenação), o que pode subir a faixa da T-14. Responde a pergunta 1 da T-14: assinatura, cargo e modelo ficam em `assinaturas_consultores` ligada a `pessoas` por `pessoa_id`; `pessoas` não ganha coluna de assinatura.
- **T-13**: sem ajuste; este documento adota `feriados_extras` no lugar da `feriados` da D18.
- **D9/D10/D20 da spec da T-12** foram ajustadas aqui e justificadas: sem `pessoas.nome_assinatura` (§4.1), sem `externos.juramentado` (§4.3), `auditoria.registro_id` em `text` (§4.19); `parte_arquivo_palavras` unida a `parte_arquivos` (§6); `diagramacao_pagina` → `formatacao_pagina` (§4.9).
