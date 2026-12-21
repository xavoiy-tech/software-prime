---
name: deploy-cloudflare
description: Publicar o sistema Prime na Cloudflare (Workers com static assets), endereço fixo de testes e configuração de segredos/variáveis do build. Use quando for publicar, verificar o que está no ar, investigar o endereço de testes, configurar domínio ou investigar problema de hospedagem.
---

# Publicação na Cloudflare

## Como funciona
- `wrangler.jsonc` define um Worker só de arquivos estáticos (`assets.directory = ./dist`) com `not_found_handling = single-page-application`: qualquer rota devolve o `index.html` e o React Router resolve. `workers_dev` e `preview_urls` ficam ligados: o endereço fixo de testes depende disso.
- Não há código de servidor na Cloudflare. Dados e permissões ficam no Supabase.
- As variáveis `VITE_*` são **embutidas no build**. Na máquina vêm do `.env.local`; no GitHub Actions vêm das variáveis do repositório. São públicas por natureza (URL e chave anon do Supabase); nunca coloque `SUPABASE_SERVICE_ROLE_KEY` com prefixo `VITE_`.

## Endereço fixo de testes (T-184)
- Em todo push na main (menos os que só mexem em `gestao/`), depois do `verify`, o job `testes` (`.github/workflows/ci.yml`) constrói com o Supabase de **homologação** e roda `wrangler versions upload --preview-alias testes`. O alias não muda: o endereço `https://testes-prime-sistema.prime-sistema.workers.dev` passa a abrir a versão nova. Confere por `curl` que `/` e uma rota interna respondem 200.
- **Não publica produção**: só envia uma versão (nunca `wrangler deploy`) e o Worker de produção, o banco de produção e o `deploy.yml` ficam intocados. O job recusa se `HML_SUPABASE_URL` apontar para a produção. Roda só no push da main (código já revisado e integrado), nunca em PR.
- O build leva `VITE_AMBIENTE=teste`, que liga a faixa vermelha "AMBIENTE DE TESTE" em toda tela, inclusive no login (`src/app/FaixaDeTeste.tsx`). O `npm run dev:homologacao` também a mostra; o build de produção e o `npm run dev` comum não.
- **A homologação guarda dados reais** (T-187, desde 21/12/2026: os 652 clientes das planilhas). Quem entra no endereço de testes usa o próprio login (fernanda, vieira, leonardo) ou os `teste.*`. Agente nenhum abre esse endereço com login por ferramenta de navegador ou captura de tela.
- Mudança de banco: o CI não aplica migração na homologação. O gerente a aplica, com o CI e a revisão verdes, logo antes de integrar; senão o endereço de testes abre a tela nova sobre um banco antigo.

## Sem prévia por PR (T-187)
O job `previa` saiu do CI na T-187: ele publicava código ainda não revisado ligado à homologação, que agora tem dados reais. A tela nova aparece só no endereço fixo de testes, depois de integrada. As prévias antigas (`https://pr-<n>-prime-sistema.prime-sistema.workers.dev`) continuam no ar, mas exigem login e a permissão é do banco (risco aceito no plano da T-187).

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

Os testes do CI (job `banco`) não usam segredo nenhum: rodam num banco descartável com chaves locais e senhas sorteadas na hora. O antigo `HML_SENHA_TESTE_RLS` (senha dos `rls.*` da homologação, usada pelo job `rls`) saiu de uso na T-187 e deve ser apagado (`gh secret delete HML_SENHA_TESTE_RLS`). **Nunca** cadastrar chave de serviço, token da conta Supabase, senha do banco, senha de login nem nada da produção.

## Supabase precisa conhecer o endereço
O login é por usuário e senha (não redireciona), então o endereço de testes não exige mudar a configuração do Auth. A Edge Function `logins` (Acessos, "Trocar minha senha") só atende os endereços do segredo `ORIGENS_PERMITIDAS` de cada projeto (skill `supabase-prime`). Ao mudar o endereço público de produção, atualize `site_url` e `additional_redirect_urls` em `supabase/config.jsonc` e aplique com `npx supabase config push` (com autorização).

## Domínio próprio (futuro)
Com o domínio na Cloudflare: adicionar `"routes": [{ "pattern": "sistema.dominio", "custom_domain": true }]` no `wrangler.jsonc` e publicar de novo.
