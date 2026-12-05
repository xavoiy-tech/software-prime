# CLAUDE.md: Sistema de gestão da Prime Translations

Instruções técnicas, fluxo planejador → executor → revisor e **escolha obrigatória de modelo/esforço por complexidade**: @AGENTS.md
Contexto do projeto, decisões de infra e fases: @PROJECT.md

Quem opera o Claude Code neste repositório é o **desenvolvedor**. A Fernanda é a dona do produto do lado do cliente: textos para ela (o que testar, perguntas de regra) continuam em português simples.

## O projeto
Sistema web interno da Prime Translations (empresa brasileira de tradução) para substituir as planilhas de controle: numeração de orçamentos e jobs, orçamentos, jobs e alocação de processos, executores internos e externos, custos com fornecedores, financeiro (faturar, receber, pagar), clientes, calendário e histórico.

Existe um **protótipo funcional** em `prototipo/index.html` (um único arquivo HTML+CSS+JS, cerca de 500 KB). Ele foi validado em uso real pela equipe e é a **referência de comportamento**: quando a especificação em `docs/` não for suficiente, consulte o código do protótipo. Não copie a arquitetura dele (tudo num arquivo, estado global, HTML montado por string): reescreva de forma organizada.

## Quem decide
- **Fernanda** (gerente de projetos / coordenação) é a dona do produto. Ela distribui todos os serviços, aprova as regras de negócio e testa as telas.
- Ela não é programadora: explique em português simples, sem jargão, e mostre o resultado (prints ou passos para testar) em vez de descrever código.
- Toda a comunicação com ela é em **português do Brasil**. A interface do sistema também é inteiramente em português.

## Documentação (leia antes de implementar cada módulo)
- `docs/01-visao-geral.md`: empresa, equipe, objetivos, módulos.
- `docs/02-glossario.md`: siglas e termos (TRD, REV, PR JUR, ALC, STBY, lauda, versão dupla…).
- `docs/03-perfis-e-permissoes.md`: quem vê e faz o quê.
- `docs/04-orcamentos.md`: regras de orçamento, preço, prazo, cotação de fornecedor, e-mail, Word/PDF.
- `docs/05-jobs-processos-alocacao.md`: fluxo de etapas, alocação, status, stand by, liberação.
- `docs/06-executores-e-fornecedores.md`: equipe interna, externos, capacidades, regras de cobrança.
- `docs/07-financeiro.md`: faturar, receber, pagar fornecedores, projeção.
- `docs/08-modelo-de-dados.md`: entidades e campos (baseado no protótipo).
- `docs/09-interface-e-preferencias.md`: preferências visuais da Fernanda (importantes!).
- `docs/10-arquitetura-e-plano.md`: stack sugerida e plano por fases.
- `docs/11-historico-de-decisoes.md`: decisões tomadas durante o protótipo (o que foi pedido, retirado ou mudado).

## Regras de trabalho
1. **Siga as regras de negócio documentadas.** Se algo estiver ambíguo ou em conflito, pergunte à Fernanda antes de inventar uma regra.
2. **Interface limpa.** A Fernanda rejeita telas poluídas: sem etiquetas redundantes, sem textos de exemplo/placeholder nos campos, sem informações que não ajudam a decisão daquela tela. Veja `docs/09`.
3. **Datas e prazos em dias úteis** (sem sábados, domingos e feriados nacionais). A empresa não trabalha aos fins de semana.
4. **Dinheiro**: guarde em centavos (inteiro) ou decimal exato; nunca float para valores.
5. **Nunca apague dados reais** sem confirmação explícita. `dados/` contém dados reais de clientes e dados bancários: não publique, não envie para serviços externos, mantenha fora do Git (`.gitignore`).
6. Trabalhe em fases pequenas e testáveis (ver `docs/10`). Ao terminar cada fase, diga à Fernanda o que testar.
7. Escreva testes automatizados para as regras de cálculo (preço, laudas, prazos em dias úteis, sugestão de prazo, status do job, valores a pagar a fornecedores).

## Dados para migração
- `dados/prime-dados-*.json`: exportação completa do protótipo (gerada pela Fernanda pelo botão "Exportar todos os dados" na aba Equipe). Estrutura em `docs/08-modelo-de-dados.md`.
- `dados/historico_planilhas.json`: histórico de jobs vindo das planilhas antigas (somente leitura, para consulta).
