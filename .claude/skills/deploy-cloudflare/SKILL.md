---
name: deploy-cloudflare
description: Publicar o sistema Prime na Cloudflare (Workers com static assets), prévias por PR e configuração de segredos/variáveis do build. Use quando for publicar, verificar o que está no ar, investigar a prévia de um PR, configurar domínio ou investigar problema de hospedagem.
---

# Publicação na Cloudflare

## Como funciona
- `wrangler.jsonc` define um Worker só de arquivos estáticos (`assets.directory = ./dist`) com `not_found_handling = single-page-application`: qualquer rota devolve o `index.html` e o React Router resolve. `workers_dev` e `preview_urls` ficam ligados: as prévias por PR dependem disso.
- Não há código de servidor na Cloudflare. Dados e permissões ficam no Supabase.
- As variáveis `VITE_*` são **embutidas no build**. Na máquina vêm do `.env.local`; no GitHub Actions vêm das variáveis do repositório. São públicas por natureza (URL e chave anon do Supabase); nunca coloque `SUPABASE_SERVICE_ROLE_KEY` com prefixo `VITE_`.

## Prévia por PR
- Em todo PR do próprio repositório, depois do job `verify`, o job `previa` (`.github/workflows/ci.yml`) constrói com o Supabase de **homologação** e roda `wrangler versions upload --preview-alias pr-<n>`. Isso cria uma **versão** do Worker sem afetar a produção.
- O link `https://pr-<n>-prime-sistema.prime-sistema.workers.dev` aparece num comentário do PR (um só, editado a cada push) e no resumo da execução.
- O job confere por `curl` que `/` e uma rota interna respondem 200.
- Login na prévia: conta de teste da homologação (nunca a senha de produção). Criar com `npm run criar-usuario:hml -- <usuario> "<Nome>" <perfil>` usando um `.env.homologacao` local (ignorado pelo Git) com `VITE_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` e `VITE_LOGIN_DOMAIN` da homologação.
- PR com migração nova: o CI **não** aplica migração na homologação; quem executa a tarefa aplica à mão (homologação já autorizada).
- Se faltar segredo ou variável, o job `previa` falha dizendo qual configurar; o check `verify` não é afetado.
- **Risco aceito:** o job roda com `CLOUDFLARE_API_TOKEN` em todo PR do próprio repositório, antes da revisão; um PR que altere o workflow poderia usar o token. Mitigações: token só com "Edit Cloudflare Workers"; PR que mexe em `.github/workflows/` recebe `precisa-revisao` e o revisor confere o workflow; repositório privado, sem PR de fora (forks não recebem segredos). Detalhes em `docs/13` §5.

## Endereço fixo de testes (T-184)
- Em todo push na main (menos os que só mexem em `gestao/`), depois do `verify`, o job `testes` (`.github/workflows/ci.yml`) constrói com o Supabase de **homologação** e roda `wrangler versions upload --preview-alias testes`. É o mesmo mecanismo da prévia por PR, com um alias que não muda: o endereço `https://testes-prime-sistema.prime-sistema.workers.dev` passa a abrir a versão nova.
- **Não publica produção**: só envia uma versão (nunca `wrangler deploy`) e o Worker de produção, o banco de produção e o `deploy.yml` ficam intocados. Usa os mesmos segredos e variáveis da prévia; nada novo para cadastrar. O job recusa se `HML_SUPABASE_URL` apontar para a produção.
- O build leva `VITE_AMBIENTE=teste`, que liga a faixa vermelha "AMBIENTE DE TESTE" em toda tela, inclusive no login (`src/app/FaixaDeTeste.tsx`). A prévia por PR e o `npm run dev:homologacao` também a mostram; o build de produção e o `npm run dev` comum não.
- Login: os logins de teste da homologação (`npm run dados-teste`, `npm run criar-usuario:hml`). A primeira publicação do alias acontece na primeira integração na main depois deste PR.
- Mudança de banco: o CI não aplica migração na homologação. Se uma tarefa nova depende de migração, aplique-a na homologação antes da integração, ou o endereço de testes abre a tela nova sobre um banco antigo.

## Publicar pelo GitHub Actions (caminho principal)
Só com autorização explícita do desenvolvedor, na main limpa e igual à `origin/main`. Ao pedir a autorização ou relatar o resultado, seja curto e use português simples (o desenvolvedor não é programador): o que passa a valer para quem usa o sistema, **o que você precisa fazer** e **o que o Claude faz**.
```powershell
git switch main; git pull --ff-only; npm.cmd run pr -- deploy --acompanhar
```
`npm run pr -- deploy` dispara `.github/workflows/deploy.yml` (só `workflow_dispatch`, recusa ref diferente de `main`), mostra o link da execução e, com `--acompanhar`, espera o fim. O workflow roda o verify, constrói com as variáveis de **produção**, executa `wrangler deploy` e confere por `curl` que `/` e `/rota-inexistente-teste` respondem 200. Nenhum push na main publica sozinho.

Depois de publicar, confira o login no navegador.

## Publicar da máquina (emergência)
Se o Actions estiver fora do ar, a partir da main atualizada:
```powershell
git switch main; git pull --ff-only; npm.cmd run verify; if ($?) { npm.cmd run deploy }
```
`npm run deploy` = build + `wrangler deploy`, com as variáveis do `.env.local`. Exige `npx wrangler login` na primeira vez (conferir com `npx wrangler whoami`).

## Segredos e variáveis do GitHub
Settings → Secrets and variables → Actions. Cadastro manual pelo desenvolvedor; nunca no Git.

| Nome | Tipo | Valor |
|---|---|---|
| `CLOUDFLARE_API_TOKEN` | segredo | token "Edit Cloudflare Workers" restrito à conta do Worker `prime-sistema` |
| `CLOUDFLARE_ACCOUNT_ID` | variável | ID da conta (`npx wrangler whoami`) |
| `HML_SUPABASE_URL` | variável | `https://yunoqldzhsbqcoqgvmji.supabase.co` |
| `HML_SUPABASE_ANON_KEY` | variável | chave anon/publishable da homologação |
| `PROD_SUPABASE_URL` | variável | `https://vuufhfsmxezfysqrhbiw.supabase.co` |
| `PROD_SUPABASE_ANON_KEY` | variável | chave anon/publishable da produção |
| `LOGIN_DOMAIN` | variável | domínio interno do login (o mesmo `VITE_LOGIN_DOMAIN` do `.env.local`) |
| `HML_SENHA_TESTE_RLS` | **segredo** | senha dos 5 logins de teste `rls.*` da **homologação** (T-04). Gerada por `npm run rls:preparar`, que a grava em `.env.homologacao` como `RLS_SENHA_TESTE`; cadastre o mesmo valor aqui (`npm run rls:preparar -- --enviar-github` ou à mão). Usada só pelo job `rls`. **Nunca** cadastrar chave de serviço, token da conta Supabase, senha do banco nem nada da produção. |

Em Settings → Actions → General, "Workflow permissions" não pode bloquear o `GITHUB_TOKEN` de comentar em PR (o job pede `pull-requests: write`).

## Supabase precisa conhecer o endereço
O login é por usuário e senha (não redireciona), então a prévia não exige mudar o Supabase. Ao mudar o endereço público de produção, atualize `site_url` e `additional_redirect_urls` em `supabase/config.jsonc` e aplique com `npx supabase config push` (com autorização).

## Domínio próprio (futuro)
Com o domínio na Cloudflare: adicionar `"routes": [{ "pattern": "sistema.dominio", "custom_domain": true }]` no `wrangler.jsonc` e publicar de novo.
