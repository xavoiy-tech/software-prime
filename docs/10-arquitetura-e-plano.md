# 10. Arquitetura sugerida e plano por fases

O que vem abaixo é uma **sugestão** para discutir com a Fernanda. O Claude Code deve propor a versão final e explicar custos e manutenção em linguagem simples.

## Requisitos não funcionais
- Web, acessível de qualquer computador, em português.
- **Login individual** (e-mail e senha, ou conta Microsoft, já que a empresa usa SharePoint), com perfis: Coordenação, Comercial, Financeiro, Executor.
- Vários usuários ao mesmo tempo, com atualização em tempo real ou quase (avisos, filas).
- Backup automático do banco.
- Registro de quem alterou o quê (auditoria) em jobs, prazos e valores.
- Dados sensíveis (dados bancários de fornecedores, CPF): acesso restrito à coordenação e ao financeiro.

## Stack sugerida (simples de manter)
- **Next.js (React + TypeScript)**, com o front e o back no mesmo projeto.
- **PostgreSQL** gerenciado (ex.: Supabase ou Neon), com **Prisma** ou Drizzle como ORM.
- Autenticação: Supabase Auth ou Auth.js (opção de login Microsoft).
- Hospedagem: Vercel (front/back) + Supabase (banco, autenticação, tempo real).
- Geração de Word: biblioteca `docx` ou preenchimento do modelo .docx (como no protótipo). PDF (T-67, decidido em 08/12/2026): desenhado no navegador de quem gera, com biblioteca pronta (pdfmake), a partir do mesmo conteúdo do Word e do cabeçalho do modelo do consultor; sem servidor e sem serviço externo.
- Feriados nacionais: tabela própria ou biblioteca, com possibilidade de cadastrar feriados locais.
- Testes: Vitest (regras de cálculo) + Playwright (fluxos principais).

Alternativa de menor custo: Supabase completo (banco + auth + realtime) com front em React/Vite.

## Organização do código sugerida
- `src/domain/`: regras puras e testadas: laudas, preços, prazos em dias úteis, sugestão de prazo, etapas por serviço, status do job, stand by, custos de fornecedor, situação financeira.
- `src/app/`: telas (Painel, Orçamentos, Jobs, Calendário, Executores, Externos, Financeiro, Clientes, Equipe, Arquivo, Histórico).
- `src/server/`: acesso ao banco, permissões, avisos, geração de documentos.
- `scripts/migrar-prototipo.ts`: importa `dados/prime-dados-*.json` e `dados/historico_planilhas.json`. (Sugestão superada em 07/12/2026: ver "Troca de sistema".)

## Plano por fases
Cada fase termina com algo que a Fernanda pode testar.

1. **Fundação**: projeto, banco, login, perfis, cadastro de pessoas (equipe e externos) e clientes. Importação desses cadastros. (Mudou em 07/12/2026: só os clientes são trazidos; equipe e externos são cadastrados pelas telas.)
2. **Orçamentos**: numeração, itens, cálculo de valores, cotação de fornecedor, prazos, prévia, e-mail, Word e PDF, envio, aprovação e arquivamento.
3. **Jobs e alocação**: geração de etapas, janela do job, alocação, partes e parciais, stand by, TJ, prazos e histórico, lista de Jobs.
4. **Executores**: "Meus serviços" (iniciar, pausar, concluir, palavras), avisos, prioridade, filas e carga.
5. **Liberação e financeiro**: Disponível para liberar, liberação, a faturar, a receber, pagamentos, a pagar a fornecedores, projeção.
6. **Painel, calendário, arquivo e histórico**.
7. **Troca de sistema** (decidida em 07/12/2026): o que estiver em aberto no dia da troca termina onde está e só o novo entra no sistema. Trazem-se **só os clientes**, das planilhas (T-126); equipe e externos são cadastrados do zero. Sem importação do histórico das planilhas nem de jobs antigos. Conferir com a Fernanda e desativar o protótipo.

### Prioridades (1ª rodada, 07/12/2026)
- **Desde o começo**: exportar os dados (T-103), custo da equipe interna (T-127), "Ver como" (T-102), previsão de entradas e saídas (T-92).
- **Depois**: PDF do orçamento (T-67).
- **Não precisa**: ler lista de arquivos de um print, ler ficha de executor por foto, histórico das planilhas, trazer job antigo, coluna "Verificado", avisos externos.

## Pontos para confirmar com a Fernanda antes de começar
- Login com conta Microsoft (da empresa) ou e-mail e senha?
- Executores externos vão acessar o sistema, por exemplo para marcar entregas e ver pagamentos? **Respondido (07/12/2026): não; a coordenação marca.**
- Integração com o SharePoint (criar a pasta do job automaticamente)?
- Emissão de nota fiscal: continua fora do sistema ou haverá integração?
- Domínio próprio (ex.: sistema.primetranslations.com.br)?
- Orçamento mensal disponível para hospedagem.
