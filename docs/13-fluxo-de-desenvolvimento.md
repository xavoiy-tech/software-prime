# 13. Fluxo de desenvolvimento: tarefas, portões e aprovação

Definido em 05/12/2026 (T-01). Objetivo: qualidade com o menor custo de tokens. Tudo o que é objetivo é decidido por **script**; o modelo de IA só entra para julgar regra de negócio; a Fernanda só aprova o que consegue ver.

## 1. Papéis

| Quem | Onde | Faz |
|---|---|---|
| **Desenvolvedor** | conversa só com o gerente | decide escopo, autoriza deploy e banco de produção (integrar PR aprovado já está autorizado: `.claude/agents/gerente.md`), repassa perguntas e aceites da Fernanda |
| **Gerente** (sessão principal) | checkout principal, branch `main` | registra tarefas, despacha agentes e sessões, confere portões, integra PRs |
| **Planejador** | main | escreve o plano na spec `gestao/tarefas/T-xx.md` |
| **Executor** | worktree própria, branch `T-xx-...` | implementa, commita, abre o PR |
| **Revisor** | main, lendo `gh pr diff` | julga regra de negócio e RLS; grava na spec |
| **Fernanda** | endereço fixo de testes | testa mudanças visíveis e aprova |

O papel é definido pela branch, no início de cada sessão, pelo hook `scripts/hooks/claude-inicio.mjs`: na `main` ele injeta o playbook do gerente e as tarefas abertas; numa branch `T-xx-...`, injeta o procedimento do executor e a spec. Abra o Claude Code na pasta `prime-sistema` (é onde ficam `.claude/settings.json` e os hooks).

Comunicação com o desenvolvedor: respostas curtas, só com o que tem impacto no negócio ou exige ação dele. Sem relatar revisões, correções, testes, PRs, agentes ou código, e sem narrar cada passo.

## 2. Painel de tarefas (`gestao/PAINEL.md`)
- Toda demanda vira uma tarefa `T-xx` **antes** de qualquer trabalho. Numeração sequencial, nunca reaproveitada.
- Só se altera por script, o que garante numeração única e formato válido:
  ```
  npm run tarefa -- nova "Título" --tipo feat --fase 2 --faixa media [--spec]
  npm run tarefa -- status T-12 em-andamento [--pr 7] [--nota "texto"]
  npm run tarefa -- editar T-12 --faixa dificil
  npm run tarefa -- lista [--todas] [--status bloqueada] [--fase 2]
  npm run tarefa -- ver T-12
  npm run tarefa -- publicar "mensagem"     # na main: commit + push só de gestao/
  ```
- **Status:** `backlog` → `planejada` → `em-andamento` → `em-revisao` → `aguardando-fernanda` → `concluida`, além de `bloqueada` e `cancelada`.
- **Tipos:** `feat`, `fix`, `infra`, `doc`, `decisao` (pergunta para a Fernanda/desenvolvedor), `pesquisa`.
- **Spec** (`gestao/tarefas/T-xx.md`, modelo em `_modelo.md`): obrigatória nas faixas `dificil` e `muito-complexa`, criada automaticamente. Guarda objetivo, regras com origem, critérios de aceite, plano, testes, o que a Fernanda testa, perguntas abertas, revisão e o registro de status.
- `gestao/` **só muda na main**: isso evita conflito entre branches. As guardas recusam um PR que altere `gestao/`.

## 3. Ciclo de uma tarefa

```
pedido → gerente registra T-xx → (planejador grava a spec) → painel publicado na main
      → executor em worktree, branch T-xx-... → commits "T-xx: ..." → npm run pr -- abrir
      → P2 CI → (P3 revisor) → (P4 Fernanda) → npm run pr -- integrar → concluida
      → deploy: passo separado, só com ordem do desenvolvedor (npm run pr -- deploy, na main)
```

`npm run pr -- deploy` dispara o workflow de produção (`.github/workflows/deploy.yml`) no GitHub Actions; nenhum push na main publica sozinho. `npm run deploy` na máquina fica como alternativa de emergência (skill `deploy-cloudflare`).

Tarefas independentes podem rodar em paralelo, cada uma numa sessão ou worktree própria. Duas tarefas que tocam os mesmos arquivos rodam uma de cada vez.

Tarefa que cria tabela acrescenta o bloco de dados de teste (`scripts/dados-teste/blocos/_modelo.mjs`: um arquivo de bloco, as fixtures inventadas e uma linha em `blocos/index.mjs`). Desde a T-187 esses dados inventados só alimentam o **banco descartável do CI** (testes de permissão, de banco e de telas): a homologação guarda dados reais e nunca recebe dado inventado.

Tarefa que cria tabela, política ou função executável por `authenticated` acrescenta também o **caso de permissão** (`scripts/rls/casos/`, T-04): a matriz de quem lê, insere e altera cada tabela por perfil (conferida com `docs/14` §3.1). O `npm run verify` falha se faltar caso para uma tabela ou função das migrações. Desde a T-187 (parte A), o CI prova o SQL e as permissões num **banco descartável** (job `banco`): criado do zero a cada rodada com todas as migrações do PR, inclusive as que só mudam política de tabela existente, e jogado fora no fim.

**Rotina com a homologação (T-187).** A homologação guarda **dados reais**: desde 21/12/2026 os dados inventados foram apagados de vez e entraram os 652 clientes das planilhas (T-126); o que for cadastrado ali daqui em diante vai para a produção. Por isso ela **nunca recebe dado inventado, nunca é esvaziada** e só se olha **contagem**, nunca linha.
- O executor não aplica migração nem grava nada na homologação; SQL e permissão são provados pelo CI do PR.
- O gerente aplica a migração na homologação (`--remote=yunoqldzhsbqcoqgvmji`) com o CI e a revisão verdes, logo antes de integrar; com a cópia de segurança ligada (§8), faz a cópia antes.
- Ninguém consulta linhas na homologação (só contagens), abre o endereço de testes com login por ferramenta de navegador ou captura de tela, nem usa `npm run dev:homologacao` para um agente olhar telas.
- `npm run erros:hml` mostra só origem, tela, código e quantidade (a mensagem pode carregar um valor digitado).
- `dados-teste`, `rls:preparar`, `teste:rls`, `teste:e2e`, `teste:banco` e `teste:concorrencia*` recusam a homologação e a produção antes de conectar: só rodam no banco descartável do CI (`scripts/ci/banco-descartavel.mjs`).

**Testes de comportamento do banco (T-52).** O teste de permissões só confere quem pode; o que a função faz (estados, número que volta, auditoria, duplicidade) tem dois testes à parte. Desde a T-187 os dois rodam **só no CI, no banco descartável** (job `banco`): `teste:banco` em todo PR que mexe em banco, scripts, telas ou testes; os roteiros de concorrência quando o PR mexe em `supabase/` (ou nos próprios roteiros). Ninguém os roda na homologação nem na máquina do desenvolvedor: os comandos recusam antes de conectar. Quem mexer nas funções do orçamento, em `orcamento_travar`, nas travas de aviso (`pg_advisory_xact_lock`), na numeração (`proximo_numero`), em `orcamento_tem_job` ou nas tabelas e funções do job (T-60: gatilhos, `job_travar`) confere o resultado desses passos no CI do PR:
- `npm run teste:banco`: roda `scripts/testes-banco/orcamento-funcoes.sql`, `scripts/testes-banco/jobs.sql`, `scripts/testes-banco/avisos.sql` (T-61: `avisar`, o gatilho, `marcar_avisos_lidos`, `meus_avisos` e os privilégios), `scripts/testes-banco/aprovacao.sql` (T-63: aprovar, desfazer, janela "Job criado", documento final, regra do job desfeito sem número) e `scripts/testes-banco/documentos.sql` (T-66: `registrar_documento_orcamento`, número impresso e legado, `orcamento_documentos` imutável, `modelos_documento` e o bucket `modelos`, inclusive o envio da coordenação, que o teste de permissões não pode fazer sem gravar) no banco descartável do CI, numa transação que termina em `rollback` (nada fica gravado; o script recusa arquivo sem `rollback`). Mostra só a primeira falha ("FALHOU: ..."). Tarefa nova que cria função do banco com regra de estado acrescenta o seu arquivo `.sql` em `scripts/testes-banco/` e na lista de `rodar.mjs`.
- `npm run teste:concorrencia`: roteiro repetível com sessões de verdade (logins `rls.*` do banco descartável) que confere: 5 reservas simultâneas dão 5 números diferentes e um só cliente pendente com um só solicitante; 3 fornecedores novos simultâneos dão um só cadastro; versão velha dá `PT409`; dois descartes simultâneos, um vence e o outro recusa; acrescentar solicitante muda `clientes.atualizado_em`. **Grava** no banco descartável do CI (gasta números) e no fim descarta os orçamentos e desativa os cadastros (nunca apaga).
- `npm run teste:concorrencia-aprovacao` (T-63): mesmas sessões; confere C1 duas aprovações do mesmo orçamento (uma vence, a outra recebe "já foi aprovado", um job), C2 aprovação × salvar (versão velha `PT409`; comercial depois da aprovação `42501`), C3 aprovações de orçamentos diferentes (números diferentes), C4 desfazer × "Fechar" (serializados), C5 clique duplo em "Fechar" (avisos uma vez) e em desfazer (o número entra uma vez nos livres), C6 trava segura por mais de 5 s (`55P03`; a trava é segurada por uma sessão do dono, em transação desfeita). **Grava** no banco descartável do CI (gasta números de orçamento e de job, cria avisos "aprovado" para o financeiro de teste) e no fim desfaz as aprovações, descarta os orçamentos e desativa o cliente. Obrigatório para quem mexer nas funções da aprovação.
- `npm run teste:concorrencia-trabalho` (T-78): mesmas sessões (comercial, coordenação e executor de teste); confere K1 clique duplo em Iniciar (os dois respondem, um evento), K2 coordenação pausa × executor conclui a mesma parte (um vence, o outro recebe `PT409` ou a recusa de estado), K3 clique duplo em Concluir (um evento, o aviso "concluído" uma vez por pessoa) e K4 trava do job segura pela sessão do dono (outro job não espera; o mesmo recebe `55P03` em ~5 s). **Grava** no banco descartável do CI (gasta números, cria eventos e avisos "concluído" para a coordenação de teste; o executor da parte entra pela sessão do dono) e no fim passa as partes para o login `rls.coordenacao` (o teste de permissões exige que `rls.executor` não tenha parte nenhuma, nem de job cancelado; o roteiro falha se sobrar alguma), cancela os jobs com o motivo "[TESTE] limpeza" (etapa concluída não volta para orçamento) e desativa o cliente. Obrigatório para quem mexer nas funções do trabalho da parte.
- `npm run teste:concorrencia-alocacao` (T-70): sessões da coordenação (duas abas), do executor e do comercial de teste; confere A1 trava do job segura por outra sessão por ~4 s (a gravação espera e grava, sem `55P03`), A2 duas abas gravam o prazo da mesma parte com a mesma versão (uma grava, a outra recebe `PT409`), A3 a aba que perdeu grava outra parte com a versão que leu (passa: versão por linha) e A4 o executor inicia a parte dele enquanto a coordenação salva outra (as duas gravam); desde a T-71, A5 o executor inicia a parte enquanto a coordenação divide a mesma etapa (uma grava, a outra recebe `PT409`; nunca as duas) e A6 duas abas dividem a mesma etapa (uma grava, a outra `PT409`). **Grava** no banco descartável do CI (um número de orçamento e de job, um evento "iniciar") e no fim passa a parte do executor de teste para `rls.coordenacao`, cancela o job com o motivo "[TESTE] limpeza" e desativa o cliente. Obrigatório para quem mexer em `salvar_alocacao`.
- `scripts/testes-banco/concorrencia-documento-final.mjs` (T-59): concorrência de `receber_documento_final`. Sem comando no `npm`; desde a T-187 roda no mesmo passo "Testar a concorrência" do CI.

## 4. Portões

| Portão | Quando | Quem roda | Custo de tokens | O que garante |
|---|---|---|---|---|
| **P0 edição** | a cada arquivo editado pelo Claude | hook `PostToolUse` → Biome no arquivo | ~0 (só fala se houver erro) | formatação, imports e lint |
| **P1 verify** | fim de cada turno (hook `Stop`), fim do executor (`SubagentStop`) e todo commit (`pre-commit`) | `npm run verify` | ~0 em sucesso (uma linha); pula se nada mudou desde a última verificação | guardas, typecheck, lint, testes (+ build no completo) |
| **P2 CI** | todo PR e push na main | GitHub Actions (`.github/workflows/ci.yml`) | 0 | o mesmo verify sem correção automática, mais T-xx no título e na branch; o job `banco` cria um **banco descartável** do zero (todas as migrações), enche com dados inventados e roda permissões (`teste:rls`), comportamento do banco (`teste:banco`), concorrência (quando o PR mexe em `supabase/`) e telas (`teste:e2e`), sem tocar a homologação nem a produção e sem segredo nenhum. Sem prévia por PR (removida na T-187) |
| **P3 revisão por IA** | só se o PR tem `precisa-revisao` (mudou `src/domain/`, `supabase/`, `src/lib/auth\|supabase`, `scripts/migrar*`, `.github/workflows/`, `wrangler.jsonc`) | agente revisor | médio, só onde importa | regra de negócio, RLS correta por perfil, casos de borda |
| **P4 Fernanda** | só se o PR tem `precisa-fernanda` (mudou `src/app/`, estilos, `public/`) | Fernanda, no **endereço fixo de testes** (abaixo), guiada pelo "O que a Fernanda testa" | 0 | aceite de negócio |

Os rótulos são postos automaticamente por `npm run pr -- abrir`. `npm run pr -- integrar <n>` só faz o merge se: título `T-xx:`, todos os checks verdes, sem conflito, `revisado` quando há `precisa-revisao`, e `aprovado-fernanda` quando há `precisa-fernanda`.

Sem prévia por PR, a tela nova só aparece para a Fernanda no endereço fixo de testes, depois de integrada na main. Enquanto durar a migração do protótipo, o aceite visual (P4) fica adiado: o gerente põe `aprovado-fernanda` com o comentário "Conferência visual adiada (T-31).".

### Endereço fixo de testes (T-184)
A Fernanda (e quem ela indicar) testa em **https://testes-prime-sistema.prime-sistema.workers.dev**: sempre a versão mais recente da main, ligada à **homologação**, que desde 21/12/2026 guarda **dados reais** (T-187 e T-126), sem depender do computador do desenvolvedor. É o único lugar de teste visual: a prévia por PR foi removida na T-187 (prévias antigas continuam no ar, mas exigem login e a permissão é do banco). O job `testes` do CI (`ci.yml`) roda a cada push na main e reaponta o alias `testes` do mesmo Worker para uma versão nova (`wrangler versions upload --preview-alias testes`), com o token da Cloudflare e as variáveis `HML_SUPABASE_URL`, `HML_SUPABASE_ANON_KEY` e `LOGIN_DOMAIN`. Nunca faz `wrangler deploy`: a produção (`deploy.yml`, só manual) e o banco de produção não são tocados, e o job recusa se a URL do Supabase for a de produção. Toda tela do build de teste mostra a faixa vermelha "AMBIENTE DE TESTE" (variável de build `VITE_AMBIENTE=teste`, também ligada no `dev:homologacao`). O CI não aplica migração: o gerente a aplica na homologação com o CI e a revisão verdes, logo antes de integrar (§3). Agente nenhum abre esse endereço com login por ferramenta de navegador ou captura de tela.

### Push só em `gestao/` não roda o CI (T-141)
O `push` na main tem `paths-ignore: gestao/**`, então publicar o painel (`npm run tarefa -- publicar`, dezenas por dia) não dispara o CI. Se o push mexer em `gestao/` **e** em outra pasta, roda tudo. PRs não são afetados (o filtro é só do `push`); `npm run pr -- integrar` lê os checks do PR, não da main, e o GitHub Free não exige checks por proteção de branch, então nenhum check exigido deixa de rodar.

A fila única da homologação no CI (T-141) saiu na T-187: cada rodada tem o seu banco descartável, então não há o que disputar. A tabela `ci_fila` e as funções `ci_fila_vez`/`ci_fila_sair` continuam no banco, sem uso (nenhuma migração nova as tira).

### Guardas (`scripts/guardas.mjs`)
Substituem leitura de código pelo revisor:
- arquivos sensíveis (`dados/`, planilhas, fichas, `.env*`) no Git;
- segredos (JWT, `sb_secret_`, chave privada, token do GitHub), `service_role` em `src/`, `VITE_*SERVICE*`;
- migração com nome fora do padrão, tabela sem `enable row level security` ou sem `create policy`;
- migração já integrada que foi alterada ou apagada;
- `parseFloat`/`toFixed` em `src/domain/` e arquivo de domínio sem `*.test.ts`;
- `placeholder=` nas telas;
- painel inconsistente, e `gestao/` alterado pela própria branch (o que veio da main num merge não conta).

Nova regra objetiva que se repete nas revisões? Vira guarda (script), não instrução para o modelo.

## 5. Proteções locais (o GitHub Free não protege branch de repositório privado)
- Hooks de git em `.githooks/` (ativados por `npm install` via `prepare`): `pre-commit` roda o verify, `commit-msg` exige `T-xx: `, e `pre-push` bloqueia código direto na main e branch fora do padrão.
- `.claude/settings.json`:
  - **pede confirmação** para deploy (`npm run deploy`, `npm run pr -- deploy`, `gh workflow run`), `db push`, `config push` e merge de PR;
  - **bloqueia** leitura de `dados/`, planilhas, fichas e `.env.local`, além de `--force` e `--no-verify`.
- O workflow de produção só roda por disparo manual e recusa qualquer ref diferente de `main`.
- **Segredos no CI (T-187):** o job `banco`, que roda o código do PR antes da revisão, não recebe segredo nenhum (as chaves são as do banco local e as senhas são sorteadas na hora) e não guarda o token do GitHub. Só o job `testes`, que roda no push da main (código já revisado e integrado), usa o `CLOUDFLARE_API_TOKEN` (permissão só "Edit Cloudflare Workers"). Nenhum job usa senha da homologação nem da produção (o segredo antigo `HML_SENHA_TESTE_RLS` ficou sem uso e a senha que guardava deixou de valer na limpeza da T-187). Todo PR que mexe em `.github/workflows/` recebe `precisa-revisao`; PRs de fora (forks) não recebem segredos.
- **Senha dos logins `rls.*` da homologação:** na limpeza da T-187 recebeu um valor sorteado e não guardado em lugar nenhum (o acesso existe, mas ninguém o usa). Os testes usam os `rls.*` do banco descartável, com senha sorteada a cada rodada.
- **O teste de permissões nunca grava** (regra da T-04, de quando ele rodava na homologação, que não desfaz escritas: o cabeçalho `Prefer: tx=rollback` é ignorado). Continua assim no banco descartável: leitura direta; inserção e alteração desenhadas para falhar numa restrição da tabela depois da política (o erro de restrição prova que a política deixou passar); exclusão com identificador inexistente, que precisa dar `42501`; funções com dado inválido. Ao fim, as linhas de auditoria dos logins `rls.*` precisam estar iguais às do início.
- Com GitHub Pro (ou repositório na organização da Prime com plano pago), dá para tornar o check do CI obrigatório também no servidor.

## 6. Economia de tokens: regras práticas
1. Saídas de script curtas: o verify imprime uma linha em sucesso e no máximo 40 linhas na falha.
2. Verificação acontece uma vez por estado do código (cache por impressão digital), não uma vez por agente.
3. Revisão por IA só em PR de risco, e o revisor não repete o que o CI já checou.
4. Planejador e revisor gravam o trabalho na spec e devolvem só um resumo; os agentes recebem o caminho da spec, não o conteúdo.
5. Protótipo pelo índice (`prototipo/INDICE.md`), nunca o arquivo inteiro. Estado do projeto por `npm run tarefa -- lista`.
6. Uma sessão ou worktree por tarefa e `/clear` entre assuntos.
7. Modelo e esforço pela faixa (AGENTS.md): Opus só para `muito-complexa`.

## 7. Ainda não implantado
Registrado como tarefa no painel:
- **T-02** concluída: homologação no projeto `prime-testes` (recriado na T-143, ref yunoqldzhsbqcoqgvmji) (ver PROJECT.md, Ambientes).
- **T-03** concluída: deploy pelo GitHub Actions (skill `deploy-cloudflare`). A prévia por PR que ela criou saiu na T-187.
- **T-04**: testes de permissão (RLS) por perfil no CI (`npm run teste:rls`; desde a T-187 no banco descartável do job `banco`).
- **T-09** Playwright.
- **T-10** backup e registro de erros antes da produção.

## 8. Cópia de segurança (T-10)

### 8.1 Para o desenvolvedor (passo a passo)
**O que é**: todo dia, o seu computador tira uma cópia completa do sistema (cadastros, orçamentos, jobs, valores, logins e os arquivos enviados), tranca essa cópia com uma senha e guarda na Cloudflare. Na Cloudflare fica só o arquivo trancado: sem a senha, ninguém abre.

**A senha da cópia**: fica no seu cofre de senhas, e uma segunda via fica com a Prime. Sem ela, nenhuma cópia pode ser aberta, nem por você.

**Deixar a cópia diária ligada (uma vez só)**, no Agendador de Tarefas do Windows:
1. Abra o "Agendador de Tarefas" e clique em "Criar Tarefa Básica". Nome: "Cópia Prime".
2. Quando: **diariamente**, num horário em que o computador costuma estar ligado.
3. Ação: "Iniciar um programa". Em "Programa", escreva `cmd.exe`. Em "Adicionar argumentos", cole `/c npm.cmd run copia -- fazer >> "%LOCALAPPDATA%\prime-copia.txt" 2>&1`. Em "Iniciar em", cole o endereço da pasta do projeto.
4. Ao terminar, abra as propriedades da tarefa e marque: "Executar a tarefa assim que possível após uma inicialização agendada ter sido perdida", "Executar estando o usuário conectado ou não" e "Parar a tarefa se ela for executada por mais de **3 horas**".

**Conferir se está funcionando**: uma vez por semana, peça ao Claude "confere a cópia de segurança" (ou rode `npm run copia -- status`). A resposta diz a data da última cópia e avisa se ela tem mais de 2 dias ou se o espaço gratuito da Cloudflare está acabando.

**Se um dia os dados se perderem**: peça ao Claude a restauração. O que só você pode fazer: criar um projeto novo no Supabase e colar o endereço e a chave desse projeto no arquivo de configuração (`.env.local`), nos nomes que o Claude indicar. O Claude restaura a cópia nesse projeto novo, confere se está tudo igual e **fecha o cadastro aberto** do projeto novo (que já vem ligado). Depois, confira no painel do Supabase que a opção de cadastro aberto ("Allow new users to sign up") está desligada.

**Regra**: antes de qualquer mudança no banco da produção, o Claude tira uma cópia.

### 8.2 Técnico
Programa `npm run copia` (`scripts/copia-seguranca.mjs` e `scripts/copia-seguranca/`). Um arquivo só, trancado com AES-256-GCM (chave por scrypt), enviado ao Cloudflare R2 e conferido. O nome leva só a origem e a data com segundos (`producao/prime-copia-producao-AAAA-MM-DD-HHMMSS.cifrado`); o envio usa `If-None-Match: *` e nunca substitui um arquivo que já exista.

**Conteúdo**: papéis próprios do banco; estrutura de `public` (sem os privilégios padrão de papéis do Supabase, que o usuário `postgres` não pode recriar); políticas de `auth` e `storage` e só os gatilhos nossos (que chamam função de `public`), com `DROP POLICY IF EXISTS` e `CREATE OR REPLACE TRIGGER` para não colidir com o que o projeto novo já tem; as tabelas da publicação `supabase_realtime` (arquivo `realtime.sql`, religadas na restauração); histórico de migrações; todos os dados (`public`, `auth`, `storage`); os arquivos de **todos** os buckets; manifesto com contagens por tabela, tabelas do Realtime, lista de arquivos e assinatura SHA-256. **Não vai**: a função `logins` e as configurações do projeto (estão no Git, em `supabase/`) e os segredos (`LOGIN_DOMAIN`, `ORIGENS_PERMITIDAS`), refeitos à mão.

**Configuração** (só no `.env.local`; nomes em `.env.example`): `COPIA_BANCO_URL` (endereço "Session pooler" da produção, com senha), `COPIA_SENHA` (16+ caracteres), `R2_CONTA`, `R2_CHAVE_ID`, `R2_CHAVE_SECRETA`, `R2_PASTA`; para restaurar, `COPIA_DESTINO_BANCO_URL` e `COPIA_DESTINO_CHAVE_SERVICO`. A chave de serviço da produção é a `SUPABASE_SERVICE_ROLE_KEY`. Faltando algo, o programa diz o nome, nunca o valor. Requer PostgreSQL 17 (PATH ou `C:\Program Files\PostgreSQL\<versão>\bin`). Os programas auxiliares recebem só o ambiente necessário (sem a senha da cópia nem as chaves do R2); cada um tem tempo limite de 2 horas, e os pedidos ao R2 também têm tempo limite.

| Comando | O que faz |
|---|---|
| `npm run copia -- fazer` | copia a produção, tranca, reabre e confere, envia, confere tamanho e assinatura no R2, apaga o temporário e limpa as antigas. Falha antes do fim: apaga o temporário, tira do R2 o que subiu nesta execução e não limpa nada |
| `npm run copia -- fazer --origem homologacao` | o mesmo com a homologação (`COPIA_BANCO_URL` do `.env.homologacao`). Desde a T-187 ela guarda dados reais |
| `npm run copia -- status` | última cópia de cada origem, quantidade e espaço; avisa com mais de 2 dias ou 8 GB. Não precisa da senha |
| `npm run copia -- lista` | todas as cópias guardadas |
| `npm run copia -- conferir [nome]` (ou `abrir`) | baixa, confere a etiqueta antes de extrair, abre num temporário, confere com o manifesto, mostra e apaga |
| `npm run copia -- restaurar [nome] --destino <ref>` | só em projeto **novo e vazio**; recusa a produção sempre e a homologação para cópia da produção; pede o código do projeto; carga numa transação só; religa o Realtime; devolve os arquivos; compara as contagens |

**Guarda (D3)**: as dos últimos 30 dias e a mais recente de cada um dos últimos 12 meses; só arquivos do programa e da mesma origem; nunca a mais recente. Envio único: acima de 4 GB, recusa.

**Pastas temporárias**: ficam na pasta Temp do usuário, nunca dentro do projeto, com acesso só do usuário (700 no Linux; no Windows, sem permissões herdadas). Cada uma registra o processo dono; no início de todo comando, as que sobraram de uma execução interrompida (computador desligado, tarefa parada) são apagadas. Ctrl+C e sinais de parada também apagam antes de sair.

**Restaurar** (o Claude faz, com o projeto novo criado pelo desenvolvedor): `restaurar` → aplicar as configurações do projeto (`supabase/config.jsonc`: cadastro aberto desligado, MFA) com autorização → publicar a função `logins` e os segredos → conferir no painel que o cadastro aberto está desligado → apontar o sistema para o projeto novo.

**Roteiro do ensaio (C2)**, com a cópia da homologação num projeto temporário (desde a T-187 com dados reais: o projeto temporário é apagado no fim): `fazer --origem homologacao`; `status` e `lista`; `conferir`; `restaurar`; contagens iguais; entrar com um login; baixar um arquivo; **criar um aviso e ver que ele aparece no sino de outra pessoa sem recarregar a página** (Realtime religado); aplicar as configurações e conferir o cadastro aberto desligado; rotação com cópias de datas simuladas na pasta `homologacao/`; avaliar `PGSSLMODE=verify-full` com o certificado do Supabase.
