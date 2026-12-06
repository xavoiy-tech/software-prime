---
name: deploy-cloudflare
description: Publicar o sistema Prime na Cloudflare (Workers com static assets) e configurar as variáveis de ambiente do build. Use quando for publicar, verificar o que está no ar, configurar domínio ou investigar problema de hospedagem.
---

# Publicação na Cloudflare

## Como funciona
- `wrangler.jsonc` define um Worker só de arquivos estáticos (`assets.directory = ./dist`) com `not_found_handling = single-page-application`: qualquer rota devolve o `index.html` e o React Router resolve.
- Não há código de servidor na Cloudflare. Dados e permissões ficam no Supabase.
- As variáveis `VITE_*` são **embutidas no build**. Elas vêm do `.env.local` da máquina que roda o build. São públicas por natureza (URL e chave anon do Supabase); nunca coloque `SUPABASE_SERVICE_ROLE_KEY` com prefixo `VITE_`.

## Publicar
Só com autorização explícita do usuário, sempre a partir da main atualizada (código integrado por PR). Ao pedir a autorização ou relatar o resultado, use português simples (o desenvolvedor não é programador): o que passa a valer para quem usa o sistema, **o que você precisa fazer** e **o que o Claude faz**.
```powershell
git switch main; git pull --ff-only; npm.cmd run verify; if ($?) { npm.cmd run deploy }
```
`npm run deploy` = `vite build` + `wrangler deploy`. O endereço sai no final da saída (`https://prime-sistema.<conta>.workers.dev`).

Depois de publicar, confira: a página de login abre, uma rota interna recarregada (F5) não dá 404, e o login funciona.

## Primeira vez numa máquina
`npx wrangler login` abre o navegador para o dono da conta autorizar. Conferir com `npx wrangler whoami`.

## Supabase precisa conhecer o endereço
Ao mudar o endereço público, atualize `site_url` e `additional_redirect_urls` em `supabase/config.jsonc` e aplique com `npx supabase config push` (com autorização).

## Domínio próprio (futuro)
Com o domínio na Cloudflare: adicionar `"routes": [{ "pattern": "sistema.dominio", "custom_domain": true }]` no `wrangler.jsonc` e publicar de novo.
