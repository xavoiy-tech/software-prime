---
name: migracao-prototipo
description: Importar os dados reais do protótipo (dados/prime-dados-*.json) e o histórico das planilhas (dados/historico_planilhas.json) para o Supabase do sistema Prime, com normalização e conferência. Use ao escrever ou rodar scripts de migração/importação ou ao mapear campos antigos para o novo modelo.
---

# Migração dos dados do protótipo

## Fontes
- `dados/prime-dados-AAAA-MM-DD.json` — exportação do protótipo (aba Equipe → "Exportar todos os dados"). Estrutura em `docs/08`. **Ainda não recebido.**
- `dados/historico_planilhas.json` — 4.909 jobs antigos, formato compacto (campos em `docs/12` §4 e `docs/08`). Só consulta (aba Histórico e Calendário).
- Os dois têm dados reais e sensíveis: nunca versionar, nunca enviar a serviço externo, nunca colar conteúdo em respostas.

## Como escrever o script
- `scripts/migrar-prototipo.mjs` (Node, `--env-file=.env.local`, chave `service_role`).
- **Idempotente**: guarda o `id` antigo (`origem_id`) e faz upsert; pode rodar várias vezes.
- Planilha de clientes (T-126): `scripts/clientes-planilha/` (`npm run clientes:planilha`); mapeamento em `docs/14` §15.9 e regras puras em `src/domain/importacao/clientesDaPlanilha.ts`. Rastro `origem = 'planilha'` + `id_legado`; rodar de novo não duplica. Já carregada na homologação em 21/12/2026 (652 clientes).

## Onde os dados reais entram (T-187)
- A **homologação** recebe os dados reais primeiro: desde 21/12/2026 ela foi esvaziada dos dados inventados e guarda os 652 clientes das planilhas; o que for cadastrado ali segue depois para a produção. Fernanda, comercial e financeiro (`origem = 'prototipo'`) e os logins `teste.*`/`rls.*` continuam lá.
- Por isso ela **nunca recebe dado inventado e nunca é esvaziada**. A marca de `origem` (`prototipo`/`planilha`) faz `dados-teste` e `rls:preparar` recusarem, inclusive em cópias antigas do código. Carregador novo de dado real **não** usa `verificarSemDadoReal` (`scripts/dados-teste/seguranca.mjs`), que existe justamente para recusar quando há dado real.
- Carregador novo segue o modelo do de clientes: ref fixa da homologação (nunca `--linked`, recusa a produção antes de conectar), padrão só conferir, `--simular` com `rollback`, `--gravar --confirmo homologacao`, saída só com contagens, e prova no banco descartável do CI com planilha inventada. Na homologação, só contagens: nunca consultar linhas.
- Ordem: pessoas → clientes → pedidos (orçamentos/jobs) → itens → etapas/partes → pagamentos → avisos → contador.
- Dinheiro: converter para centavos/decimal exato (`custoMan` vem como string com vírgula; `num("1.234,56")` do protótipo estava errado).
- IDs de pessoa por **id**, nunca por primeiro nome.
- Normalizar: status legados (`liberado`, `concluido`, `p.lib` → `entregue`); `fatura` → `cond.doc = invoice`; formas "Pix/Transferência/Depósito" → "Transferência/Pix"; "Bicolunado" → "Texto corrido"; "Faltal" → "Fatal"; espaços extras em nomes.
- Dados bancários vão para a tabela sensível, não para `pessoas`.
- Registros suspeitos (ex.: job 22933 / orç. 37164) vão para um relatório, não são corrigidos em silêncio.

## Conferência (obrigatória antes de desligar o protótipo)
Relatório com contagens por tabela, soma de valores por status e por mês, últimos números de orçamento/job, e uma amostra de 10 jobs para a Fernanda comparar lado a lado com o protótipo.
