---
name: interface-prime
description: Padrão visual e de texto exigido pela Fernanda para as telas do sistema Prime — interface limpa, sem placeholders, status não clicável, tabelas densas, cores por etapa, vocabulário. Use ao criar, alterar ou revisar qualquer tela, componente, tabela, botão ou texto visível ao usuário.
---

# Interface do sistema Prime

Fonte completa: `docs/09-interface-e-preferencias.md` e `docs/11-historico-de-decisoes.md` (o que já foi rejeitado). Leia os dois antes de desenhar uma tela nova.

## Checklist antes de entregar uma tela
- [ ] Tudo em português do Brasil, textos curtos ("Salvar", não "Salvar alocação").
- [ ] **Nenhum placeholder ou exemplo** dentro de campos ("ex.: …").
- [ ] **Nenhum texto explicativo** sob ou ao lado de campo, botão de escolha ou caixa de marcar; só rótulo curto. Dúvida de uso vai para o rótulo ou para a documentação, não para a tela. Ficam só erro, bloqueio e resultado de cálculo.
- [ ] Nenhuma etiqueta repetindo informação de outra coluna. Na dúvida, mostre menos.
- [ ] **Status é calculado e não clicável.** Ações são botões claros.
- [ ] Botão dentro de linha de tabela tem formato de etiqueta, do mesmo tamanho do texto da tabela.
- [ ] Colunas alinhadas, sem texto cortado; tabelas densas, inspiradas nas planilhas.
- [ ] Autocompletar aparece só **enquanto se digita** (exceções: Solicitante e Fornecedor da cotação abrem ao clicar).
- [ ] Cada perfil vê só o que lhe interessa (o comercial vê 4 status: Em andamento, Disponível para liberar, Stand by, Liberado).
- [ ] Funciona no modo claro e no escuro (tokens em `src/styles.css`).

## Identidade
- Fontes: **Fraunces** (títulos, 600) e **Manrope** (texto).
- Marca `#2f2a86`; atraso `#d6402a`; ok `#1f7a6c`; alerta `#a86400`.
- Cores por etapa: tabela "Cores por etapa" em `docs/09` (mesmas das planilhas). Centralize numa constante única em `src/domain/` ou `src/app/`, nunca espalhe hex pelas telas.
- Prazo: atrasado em vermelho com "Xd atraso"; em stand by, data + "· stand by" em marrom, nunca atrasado; marcador **F** (fatal, vermelho) ou **I** (ideal, índigo).

## Vocabulário fixo
"Arquivado" (não "recusado") · "Criado em" (não "Recebido em") · "Disponível para liberar" · "Liberado" · "Stand by". Não mostrar cargos na tela da equipe.

## Nunca reintroduzir
Detecção automática de idioma; lista suspensa de status do orçamento; etiquetas "atrasado / a alocar / stand by / liberado" embaixo dos processos; "enviado em" embaixo de "Aguardando aprovação"; botões Enviado/Aprovado enquanto falta cotação do fornecedor; dicas fixas sob os botões do tipo de prazo e frases como "Pode deixar em branco..." sob os campos.
