---
name: regras-de-negocio
description: Mapa das regras de negócio da Prime Translations (orçamento, preço, laudas, prazo em dias úteis, etapas do job, status, stand by, TJ, custos de fornecedor, financeiro) e onde cada uma está documentada. Use ao implementar, revisar ou planejar qualquer cálculo ou fluxo do sistema, antes de escrever código de domínio.
---

# Regras de negócio da Prime

A fonte da verdade é `docs/`. Esta skill diz **onde** procurar e **como** implementar. Não duplique regra aqui: leia o documento.

## Onde está cada regra
| Tema | Documento | No protótipo (`prototipo/index.html`) |
|---|---|---|
| Siglas, status, lauda, idioma raro | `docs/02` | `PROCS`, `ORDEM`, `LINT`, `CASA5`, `NLAT` |
| Quem pode o quê | `docs/03` | `ehMestre`, `ehDonaJobs`, `ehCom`, `ehFinc`, `podeMarcar` |
| Itens, valores, urgência, desconto, mínimo, BV, opções | `docs/04` | `itemSub0`, `bruto0`, `totalCalc`, `dscVal`, `minApl` |
| Prazo e sugestão de prazo | `docs/04` | `sugPz`, `addDU`, `duEntre`, `feriados` |
| Cotação de fornecedor, versão dupla | `docs/04` | `cotCli`, `extK`, `splitDupla` |
| Etapas por serviço | `docs/05` + `referencias/fluxos_…_Fernanda.txt` | `modeloIt` |
| Etapa atual, status do job | `docs/05` | `grupoAtual`, `stCode` |
| Stand by | `docs/05` | `stbyTrack` |
| TJ | `docs/05` | `tjReq`, `tjAgora`, `tjProx` |
| Capacidades e lista de executores | `docs/06` | `CAP`, `execOpts`, `EXEC_FIX` |
| Custo de fornecedor, vencimento | `docs/06` | `custo`, `faixas`, `venc` |
| Situação financeira, previsão | `docs/07` | `finSt`, `recPrev`, `finCalc` |
| Regras só no código, contradições e bugs | `docs/12` | — |
| Tabelas dos juramentados | `docs/12` §4 + `referencias/planilhas/Calculo_de_Juramentadas_2026.xlsx` | — |

Para achar uma função no protótipo: `Grep` com `function nomeDaFuncao|nomeDaFuncao=` e depois `Read` com `offset` e `limit` pequenos (as linhas têm milhares de caracteres).

## Como implementar
1. **Função pura em `src/domain/<tema>.ts`**, sem React e sem Supabase. Entrada e saída tipadas.
2. **Teste ao lado** (`<tema>.test.ts`) com: o caso documentado, um exemplo real do protótipo e os casos de borda.
3. Valores em **centavos** (`number` inteiro); converta só na borda (tela e banco).
4. Datas como `YYYY-MM-DD` (data civil, sem fuso). Dias úteis excluem sábado, domingo e feriados nacionais (lista em tabela do banco, editável).
5. Se `docs/` e o protótipo divergem, ou o tema aparece em `docs/12` §3, **não escolha sozinho**: registre a pergunta e siga com o que não depende dela.

## Casos de borda que sempre quebram
- Prazo que cai em feriado ou atravessa o fim de semana; Sexta-feira Santa (móvel).
- Stand by: prazo congela; ao sair, todas as etapas abertas andam os dias úteis parados (uma única vez).
- Moeda USD: nunca somar com R$.
- Item com vários destinos (laudas por destino), versão dupla (duas cadeias), "mesmo arquivo".
- Juramentada: taxa por arquivo, TJ por arquivo, ASS cobrada à parte ou não.
- Orçamento prévio: liberação só depois de "Documento final recebido".
