# Prime Translations: pacote para o desenvolvimento oficial do sistema

Este pacote reúne tudo o que foi construído e decidido no protótipo, para começar o desenvolvimento oficial no Claude Code.

## Como começar

1. Descompacte esta pasta no seu computador. Ela será a pasta do projeto, por exemplo `C:\Projetos\prime-sistema` ou `~/Projetos/prime-sistema`.
2. No protótipo, abra a aba **Equipe** e clique em **Exportar todos os dados**. Salve o arquivo `prime-dados-AAAA-MM-DD.json` dentro da pasta `dados/` deste pacote. Ele traz os orçamentos, jobs, clientes, equipe, avisos, numeração e preços padrão que estão hoje no protótipo.
3. Abra o Claude Code **dentro desta pasta**. Ele lê o arquivo `CLAUDE.md` automaticamente.
4. Copie o texto de `PROMPT_INICIAL.md` e cole como primeira mensagem.

## O que tem em cada pasta

| Pasta / arquivo | Conteúdo |
|---|---|
| `CLAUDE.md` | Instruções permanentes para o Claude Code: o que é o projeto, regras de trabalho, onde está cada coisa. |
| `PROMPT_INICIAL.md` | A primeira mensagem para colar no Claude Code. |
| `docs/` | A especificação: visão geral, glossário, perfis, orçamentos, jobs, executores, financeiro, modelo de dados, interface, arquitetura sugerida e histórico de decisões. |
| `prototipo/` | O protótipo completo (`index.html`) e os modelos de Word usados para gerar orçamentos (`orcamento_padrao.json`, `orcamento_fernanda.json`) e o logo. Serve como referência de comportamento. Não roda sozinho fora do Claude porque depende do banco de dados da página. |
| `referencias/planilhas/` | As planilhas que o sistema substitui: Controle de Jobs, Controle de Numeração, Controle de Executores Internos, Controle de Custos e Cálculo de Juramentadas. |
| `referencias/modelos-word/` | Os modelos de orçamento em Word (padrão e da Fernanda) e um orçamento gerado pelo protótipo. |
| `referencias/fichas-executores/` | Exemplos da ficha de cadastro de executores externos (o sistema lê essas fichas). |
| `referencias/pedidos-de-alteracao/` | Os documentos "Alterações 10" e "Alterações 20" com ajustes pedidos durante o protótipo. |
| `referencias/fluxos_de_processos_por_servico_respostas_da_Fernanda.txt` | As respostas da Fernanda sobre quais etapas cada tipo de serviço tem. |
| `dados/historico_planilhas.json` | Histórico de jobs importado das planilhas (cerca de 1,5 MB). |
| `dados/` (você completa) | O arquivo exportado do protótipo no passo 2. |

## Cuidados

- `dados/` contém informações reais de clientes e dados bancários de fornecedores (CPF, Pix, contas). **Não publique em repositório público.** Se usar GitHub, deixe o repositório privado e coloque `dados/` no `.gitignore`.
- O protótipo continua funcionando normalmente enquanto o sistema oficial é construído. A equipe pode seguir usando o protótipo até a migração.
