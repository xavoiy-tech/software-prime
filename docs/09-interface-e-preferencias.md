# 09. Interface e preferências da Fernanda

Estas preferências foram dadas repetidamente durante o protótipo. **Respeite-as desde o início.**

## Princípios
1. **Limpo, sem poluição visual.** Nada de etiquetas repetidas, tags que não ajudam a decidir, ou duas informações dizendo a mesma coisa. Na dúvida, mostre menos.
2. **Sem exemplos nem placeholders** dentro dos campos (como "ex.: 01-03" ou "Faturar para CNPJ XXX").
3. **Status não é clicável.** É calculado e só informativo. Ações são botões claros.
4. **Cada perfil vê só o que interessa a ele.** Por exemplo, o consultor vê só Em andamento, Disponível para liberar, Stand by e Liberado. A fase interna (TRD, REV…) é assunto da coordenação.
5. **Botões e etiquetas do mesmo tamanho** que o resto da tabela. Um botão dentro de uma linha de tabela deve ter o formato de etiqueta, sem fonte grande.
6. **Linhas alinhadas.** Valores e colunas bem distribuídos, sem texto cortado.
7. **Listas de sugestão** (autocompletar) só aparecem **enquanto se digita**. Exceções: o campo Solicitante do cliente e o campo Fornecedor da cotação mostram a lista ao clicar.
8. **Textos curtos nos botões.** Ex.: "Salvar" e não "Salvar alocação".
9. Visual inspirado nas planilhas Excel da empresa: tabelas densas e legíveis.
10. Nada de "a alocar" ou "liberado" como etiqueta extra embaixo dos processos. Essas informações ficam na coluna certa.
11. **Sem texto explicativo fixo** sob ou ao lado de campos, botões de escolha e caixas de marcar. O rótulo basta. Ficam só erro, bloqueio (o que impede de seguir) e resultado de cálculo (um número ou prazo que o sistema calculou).

## Identidade visual do protótipo
- Fontes: **Fraunces** (títulos) e **Manrope** (texto).
- Cores: marca `#2f2a86` (índigo), atraso `#d6402a`, ok `#1f7a6c`, alerta `#a86400`. Tem modo claro e escuro.
- Logo em `prototipo/logo.png`.

## Cores por etapa (iguais às planilhas)
| Etapa | Cor |
|---|---|
| PR JUR, PR SIM, DGR, TRN, MM | `#FF9999` |
| TRD, TRD/REV | `#FCE4D6` |
| REV, REV ORG | `#BDD7EE` |
| FIN, CONF EDT | `#9BC2E6` |
| ASS | `#3F89CD` |
| LEG, EDT | `#B889DB` |
| CERT, ALC | `#FFFF99` |
| RF, APOST, CDT | `#D9EAD3` |
| LIB, PRONTO | `#CCFFCC` |
| STBY | `#D9D9D9` |
| ORÇ | `#FFF2CC` |

## Cores de texto e etiquetas já combinadas
- Coluna do executor: "concluído" em verde (`#15803D`) e negrito; "alocar" em vermelho (`#B3261E`) e negrito; "na fila" em amarelo-âmbar (`#D97706`) e negrito; "em andamento" em verde; "pausado" em marrom.
- Status do consultor: Em andamento (fundo `#FEF3C7`, texto `#92400E`); Disponível para liberar (fundo `#DCFCE7`, texto `#166534`); Stand by (cinza `#E5E7EB` / `#374151`); Liberado (fundo `#CCFBF1`, texto `#0F766E`).
- Orçamento: A completar (amarelo); Aguardando informação do fornecedor (laranja); Aguardando informação do cliente (lilás); Pronto para envio (verde); Aguardando aprovação (azul); Arquivado (cinza).
- Prazo atrasado em vermelho. Em stand by: data + "· stand by" em marrom, nunca atraso.
- Prazo de entrega com marcador **F** (fatal, vermelho) ou **I** (ideal, índigo).

## Vocabulário
- "Arquivado" (não "recusado"). "Criado em" (não "Recebido em"). "Disponível para liberar". "Liberado". "Stand by".
- Não mostrar cargos na tela da equipe.
- "Pago sem nota", "A devolver" e "Cancelado" (4ª rodada, 11/12/2026). "Pago sem nota" é uma marca de texto, não clicável, com filtro próprio (`docs/07`).
