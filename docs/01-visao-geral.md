# 01. Visão geral

## A empresa
A Prime Translations é uma empresa brasileira de tradução. Atende clientes diretos (pessoa física e jurídica), agências e empresas estrangeiras. Os pedidos chegam por e-mail ou WhatsApp.

Serviços: tradução e versão **simples**, **juramentada** e **certificada**, revisão, tradução de áudio/vídeo (com transcrição e legendagem), interpretação e apostilamento. Também há diagramação, editoração e preparação de arquivos como etapas internas.

- "Tradução" = idioma estrangeiro → português. "Versão" = português → idioma estrangeiro.
- "Versão dupla" = entre dois idiomas estrangeiros (ex.: inglês → espanhol), em geral passando pelo português.
- A empresa não trabalha aos sábados, domingos e feriados. Todos os prazos são em **dias úteis**.

## Equipe (dezembro de 2026)
Internos (nº de cadastro entre parênteses):
- **Fernanda** (001): coordenação / gerente de projetos. Faz orçamentos, distribui todos os serviços, executa qualquer processo, é a única que faz certificação (CERT). Só ela mexe na alocação dos jobs.
- **Vieira** (002): financeiro.
- **Leonardo Peixoto** (003): comercial (Sales Manager). Faz orçamentos, atende a maioria dos clientes, confirma a liberação do job ao cliente e emite a nota fiscal.
- **André** (006), **Bruna** (024), **Kaylane** (039): tradução, revisão, transcrição; Bruna e Kaylane também conferem editoração; Kaylane também legenda.
- **Albert** (031): revisão, conferência de editoração, revisão do original, finalização.
- **Ranieri** (027) e **Vitor** (012): preparadores (PR SIM, PR JUR, DGR, EDT, TRN, MM, LEG).

Externos: tradutores juramentados (Vivian Azem e Jeferson Dias La Roca só assinam; Júnia Botelho assina ou traduz e assina; Bianca dos Santos Gasperazzo traduz e assina) e tradutores externos de idiomas e pares diversos. A lista completa, com pares de idiomas e regras de cobrança, vem na exportação de dados (`config.equipe`).

## O problema
Hoje o controle fica espalhado em várias planilhas Excel (em `referencias/planilhas/`):
- **Controle de Numeração**: números de orçamento e de job;
- **Controle de Jobs**: planilha geral dos projetos;
- **Controle de Executores Internos**: trabalho de cada pessoa;
- **Controle de Custos**: quem fez cada etapa e quanto pagar a cada fornecedor (INT = interno, EXT = externo);
- **Cálculo de Juramentadas**: tabela de valores das juramentadas.

## Objetivo do sistema
Um único sistema web, usado por toda a equipe, com login e níveis de acesso, que:
1. numera e monta orçamentos (com cálculo de preço e prazo) e gera e-mail, Word e PDF;
2. transforma orçamento aprovado em job, com as etapas de produção certas para cada serviço;
3. permite à coordenação alocar executores, acompanhar etapas, prazos e stand by;
4. dá a cada executor a sua fila de trabalho;
5. controla o que faturar, receber e pagar a fornecedores;
6. guarda clientes, executores externos e o histórico das planilhas.

## Módulos (abas do protótipo)
| Aba | Para quê |
|---|---|
| Visão Geral (painel) | Indicadores do dia e do mês, próximos prazos, trabalho por executor. |
| Orçamentos | Pendentes, Aguardando aprovação, Aprovados, Disponível para liberar, Liberados, A faturar; card de numeração. |
| Jobs | A alocar, Em andamento, Stand by, Liberados, Todos; alocação de processos. |
| Calendário | Jobs por prazo (mês/semana). |
| Executores (internos) | Fila de cada pessoa, "Meus serviços", processos sem executor. |
| Externos | Cadastro de executores externos (pares, regras de cobrança, pagamento, dados bancários), importação de ficha. |
| Financeiro | Resumo e projeção; clientes (a receber); custos e fornecedores (a pagar). |
| Clientes | Cadastro, condições comerciais, preços por serviço, follow-up. |
| Equipe | Cadastro da equipe interna e administrativa; exportação de dados. |
| Arquivo | Jobs concluídos e orçamentos arquivados. |
| Histórico | Consulta ao histórico importado das planilhas. |
