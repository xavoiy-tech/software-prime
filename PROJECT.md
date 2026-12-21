# PROJECT.md — Sistema de gestão da Prime Translations

## Objetivo
Substituir as planilhas (Numeração, Controle de Jobs, Executores Internos, Controle de Custos, Cálculo de Juramentadas) por um sistema web único, com login individual e níveis de acesso, mantendo a lógica validada no protótipo. Detalhes em `docs/01-visao-geral.md`.

## Pessoas
| Papel | Quem |
|---|---|
| Desenvolvedor responsável | dono das contas de GitHub, Supabase e Cloudflare durante o desenvolvimento. Não é programador: comunicação em português simples e de negócio, sem jargão técnico, separando o que ele precisa fazer do que o Claude faz |
| Dona do produto (cliente) | Fernanda, coordenação / gerente de projetos da Prime. Não é programadora: comunicação em português simples, mostrando o resultado |
| Usuários | coordenação, comercial (Leonardo), financeiro (Vieira), executores internos |

## Decisões de infraestrutura (05/12/2026)
| Tema | Decisão |
|---|---|
| Front-end | React + Vite (SPA) |
| Banco, login, permissões | Supabase (Postgres + Auth + RLS + Realtime + Storage) |
| Login | **usuário + senha**. Por baixo, e-mail interno sintético `<usuario>@VITE_LOGIN_DOMAIN`. Sem cadastro aberto: a coordenação cria as contas. T-182 (17/12/2026): ninguém troca a senha de ninguém; cada login terá um **e-mail de recuperação** (o real, guardado à parte) só para receber o link de nova senha, pedido por um **admin** (marca em pessoas da coordenação). A entrada continua por usuário. Até o envio por e-mail funcionar na produção, a coordenação ainda redefine |
| Hospedagem | Cloudflare Workers (static assets), endereço provisório `*.workers.dev`; domínio próprio depois |
| Código | GitHub, repositório privado |
| Contas | em nome do desenvolvedor; transferir à Prime na entrega |
| Banco local | não usado (sem Docker); desenvolvimento contra o projeto Supabase na nuvem |

## Ambientes
| Ambiente | Endereço | Observação |
|---|---|---|
| Local | http://localhost:5173 | `npm run dev` com `.env.local` |
| Produção (provisório) | https://prime-sistema.prime-sistema.workers.dev | publicado por `npm run pr -- deploy` (GitHub Actions, Worker `prime-sistema`); emergência: `npm run deploy` |
| Endereço fixo de testes | `https://testes-prime-sistema.prime-sistema.workers.dev` | T-184. Versão mais recente da **main**, ligada à **homologação** (dados inventados, nunca produção), atualizada pelo CI a cada integração na main (alias fixo `testes` do mesmo Worker). Mostra a faixa vermelha "AMBIENTE DE TESTE". É onde a Fernanda testa sem depender de prévia por PR |
| Prévia por PR | `https://pr-<n>-prime-sistema.prime-sistema.workers.dev` | versão do mesmo Worker, criada pelo CI em cada PR e ligada ao Supabase de homologação; link comentado no PR |
| Supabase (produção) | projeto `prime-sistema`, ref `vuufhfsmxezfysqrhbiw` | região São Paulo (sa-east-1), org `xavoiy-tech`. Ligado ao repositório (`supabase/.temp`) |
| Supabase (homologação) | projeto `prime-testes`, ref `yunoqldzhsbqcoqgvmji` | EUA leste (us-east-1), mesma org. Para testes, CI e prévias; nunca recebe dados reais. Comandos com `--remote=yunoqldzhsbqcoqgvmji` (não relinkar o repositório) |
| GitHub | https://github.com/xavoiy-tech/software-prime | privado, branch `main` |

Segurança verificada em 05/12/2026: sem login não se lê nem grava em `pessoas` (RLS) e o cadastro aberto está bloqueado. MFA (TOTP) do Supabase segue habilitado.

## Fases (de `docs/10`, a refinar no PRD)
0. **Infra** — repositório, Supabase, login, deploy. No ar desde 05/12/2026 (login `fernanda` testado em produção). Concluída: homologação (T-02) e prévia por PR/deploy pelo GitHub Actions (T-03).
1. Fundação — pessoas (equipe e externos), clientes, perfis, importação desses cadastros.
2. Orçamentos.
3. Jobs e alocação.
4. Executores (filas, avisos).
5. Liberação e financeiro.
6. Painel, calendário, arquivo, histórico.
7. Migração final e desligamento do protótipo.

## Próximos documentos
- Briefing do projeto.
- **PRD oficial de desenvolvimento** — incorpora `docs/01–12` e os ajustes de escopo que ainda serão definidos.

## Pendências e tarefas
Todas no painel `gestao/PAINEL.md` (`npm run tarefa -- lista`). Fluxo de trabalho em `docs/13-fluxo-de-desenvolvimento.md`.
