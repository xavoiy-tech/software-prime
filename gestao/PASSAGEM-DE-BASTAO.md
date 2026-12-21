# Passagem de bastão entre chats do gerente (atualizada em 21/12/2026)

Leia este arquivo antes de agir. O estado das tarefas vale pelo painel (`npm.cmd run tarefa -- lista`); este texto guarda o que o painel não mostra. Atualize-o quando ficar velho. A versão de 11/12 está no histórico do Git.

## Primeiro passo no chat novo
1. `npm.cmd run tarefa -- lista`, `gh pr list`, `git status -sb`.
2. Agentes do chat antigo não passam para o novo. Um só gerente por vez: não retomar o chat anterior.
3. Fale com o desenvolvedor em português simples, curto, só impacto de negócio. Ele não é programador; a Fernanda (dona do produto) também não.

## Demanda ativa (pedido do desenvolvedor, 21/12), antes do teste da Fernanda
> "limpar todos os dados fakes e carregarmos a primeira leva de infos no sistema. Em anexo envio uma planilha com as infos dos clientes que temos na base, faça o cadastro de todos eles, no que tiver dúvida, me pergunte"

- **T-187** limpar os dados inventados do ambiente de testes. **T-126** cadastrar os clientes da planilha.
- **Planilha:** `Cadastro_de_Clientes_Completo_Roger.xlsx`. O desenvolvedor vai **anexá-la no chat novo** (nada foi aberto nem copiado no chat antigo; a cópia para `dados/` foi bloqueada pela verificação de permissões e não se contorna). Dados reais: processar só por script (skill `migracao-prototipo`), sem abrir o conteúdo no contexto; mostrar só nomes de colunas, contagens e tipos de problema. Não versionar no Git.
- **FEITO (21/12):** inventados apagados de vez (T-187 partes A, B, C) e **652 clientes reais carregados** na homologação (T-126). T-187 parte D integrada (PR 240); troca de senha liberada no endereço de testes (21/12; sem troca real testada). Falta: apagar no GitHub o segredo sem uso `HML_SENHA_TESTE_RLS`; o roteiro da Fernanda **não será refeito** (decisão do desenvolvedor, 21/12; o antigo manda criar dados inventados: **não usar**), cópia de segurança (T-10) e cada um trocar a senha.
- **Decidido (21/12, desenvolvedor):** os clientes reais entram **primeiro no ambiente de testes** (homologação). Depois de alguns ajustes, vai-se ao sistema oficial **levando os dados dali em diante**. Logo a homologação passa a guardar dado real: não rodar `dados-teste`, não criar dado inventado nela, não apagar depois da carga, não abrir o conteúdo no contexto; senhas fortes antes de carregar. PROJECT.md e AGENTS.md ainda dizem "só dados inventados" (ajustar na T-187).
- **Decidido (21/12):** apagar de vez os dados inventados (T-187, em planejamento); **não trocar** as senhas dos `teste.*`.
- **Falta:** planilha sem senha (a anexada está protegida, nada foi lido); senhas de `fernanda`, `vieira` e `leonardo`: **decidido em 21/12 não exigir troca antes da carga**; cada um troca depois em "Trocar minha senha" (e assim testa a função). Risco avisado. Avisar o desenvolvedor quando os clientes entrarem.
- **Perguntado antes da decisão:**
  1. Onde entram os clientes reais? A homologação (endereço de testes) é hoje "só dados inventados" (PROJECT.md), é aberta na internet com senhas fáceis e é usada pelas verificações automáticas e prévias. A produção está com versão antiga, sem cópia de segurança (T-10, ensaio adiado) e sem os ajustes desde 09/12. Qualquer das duas precisa de decisão dele.
  2. Se for na homologação: trocar as senhas por senhas fortes antes, e conferir o que os registros das verificações automáticas mostram.
  3. "Limpar": o projeto nunca apaga, desativa (`npm.cmd run dados-teste -- limpar`, só homologação). Orçamentos e jobs criados em testes continuam lá. Ele quer só sumir das telas ou apagar de fato os inventados?
  4. Dúvidas do conteúdo da planilha (colunas, repetidos, sem documento, etc.), em uma lista só.
- **Cuidado na limpeza:** manter os logins `rls.*` (verificações automáticas) e conferir o que `rls`/`e2e` precisam antes de desativar dados. Os logins `teste.financeiro` e `teste.executor` são usados no roteiro da Fernanda.
- Regra já respondida (rodada 5, resposta 40): cliente só PF ou PJ; valor em reais informado pelo consultor. Nenhuma moeda estrangeira (T-140). CPF/CNPJ do cliente: coordenação, financeiro e comercial (AGENTS.md regra 6).

## Onde parou
- Nenhum PR aberto e nenhum executor rodando. Último integrado: **PR 235 (T-182 parte 1)**, admin e e-mail de recuperação. As verificações da main depois dele passaram (21/12) e o endereço de testes abre: nada em andamento.
- **T-182 partes 2 e 3** (envio do link por e-mail; fim do "Redefinir senha") esperam o desenvolvedor: conta num serviço de envio (proposta Resend), autorização para nome/usuário/e-mail passarem por ele, uma caixa dele para testes.
- **Teste da Fernanda:** endereço `https://testes-prime-sistema.prime-sistema.workers.dev` (atualiza sozinho a cada integração). Roteiro em `gestao/perguntas/Prime_roteiro_teste_Fernanda.docx` (texto na spec T-185; gerador ficou na pasta temporária do chat antigo). Ela ainda não começou. O que ela anotar vira tarefas e respostas na T-35.
- **Logins na homologação:** `fernanda` (coordenação, admin), `vieira` (coordenação), `leonardo` (comercial), `teste.*` e `rls.*`. E-mails de recuperação dos três gravados só no banco (não pôr e-mail nem senha no Git). Senhas dos três: padrão que o desenvolvedor passou no chat antigo; se precisar, perguntar.
- Perfis: ficam como estão; a Fernanda decide no teste (cancelar job é só do comercial; baixa sem nota só do financeiro; o que o comercial não vê).

## Publicação (só com ordem explícita)
Produção intocada desde 09/12 (migrações até `20261209160000`); na homologação vão até `20261221110000`. Ordem obrigatória: `db:push`, depois `fn:deploy`, depois o site; fora dela ninguém passa da tela de entrada. Antes: conferir o preenchimento de dados antigos de T-173/T-174; publicar T-181 inteira; avisar financeiro e Fernanda que pagamentos "mediante aprovação" já concluídos passam a "Aguardando aprovação do cliente" (T-169). Não importar dado real na produção antes da cópia de segurança (T-10) funcionar. T-124 D, T-125 D e T-140 parte 7: só depois da produção.

## Autorizações do desenvolvedor
- Integrar o que passou nas verificações (e na revisão quando pedida), seguir e retomar tarefas, migrações e testes na **homologação**, sem perguntar de novo.
- **Liberação de tela: perguntar "Libero ...?" a cada vez.** Depois do "Libero": rótulo `aprovado-fernanda`, comentário "Conferência visual adiada (T-31).", nota na T-31.
- Produção, apagar dado real e ações irreversíveis ou externas: só com ordem explícita.
- Não quer gastar com aumento de plano do banco de testes.

## Cuidados
- Painel e PR pelo PowerShell (`node scripts/...` ou `npm.cmd`), com `VITEST_MAX_WORKERS=2`. Antes de `integrar`, `tarefa publicar`; tarefa em partes volta a `planejada`/`bloqueada` com nota.
- `.claude/launch.json` sem versionar faz `pr integrar` recusar ("alterações não commitadas"): mover para fora durante o comando e devolver.
- **Nunca `--linked`** (é PRODUÇÃO). Homologação: `--remote=yunoqldzhsbqcoqgvmji`. Nunca ler `dados/`, `referencias/planilhas/`, `referencias/fichas-executores/`, `.env.local`; nunca imprimir `.env.homologacao`. Sem `git push --force`, `--no-verify`, `commit -n`.
- Não rodar vários `teste:rls` ao mesmo tempo na homologação (estouro de tempo 57014).
- Há muitas worktrees antigas (~70) que podem ser limpas quando nada estiver rodando.
