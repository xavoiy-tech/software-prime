# T-146, etapa 2: auditoria das telas abertas

Feita em 14/12/2026, só leitura, na **homologação** (dados inventados), com os logins de teste dos quatro perfis, em largura de computador (1366 px). Nada foi gravado: os pedidos de gravação ao banco foram barrados no navegador e nenhum botão de salvar, confirmar, aprovar, cancelar ou baixar foi usado. A produção não foi aberta.

**Atenção para ler o relatório:** por causa do E-01, os jobs em aberto não aparecem. Para conseguir auditar o resto, o erro foi contornado **só no navegador da auditoria** (o código não mudou). Tudo o que envolve job em aberto (Jobs, Visão Geral, Executores Internos, custos do Financeiro, janelas do job) foi visto com esse contorno.

**Totais:** 1 quebrado, 7 atrapalham, 14 de acabamento.

## Quebrado

### E-01. Os jobs em aberto somem do sistema
- **Telas e perfis:**
  - Jobs (coordenação, comercial, financeiro): "A alocar", "Em andamento" e "Stand by" vazios; "Todos" mostra só os liberados.
  - Visão Geral: "Próximos prazos" diz "Nenhum job em andamento", ao lado do indicador que mostra 12 em andamento; "Trabalho por executor" todo zerado.
  - Executores Internos (coordenação): resumo da equipe zerado, "Processos abertos" 0 e a frase "Todos os processos em aberto têm executor" (falso: há processos sem executor).
  - Financeiro, custos a pagar: "Previsto (em produção)" R$ 0,00 e os jobs em produção fora da conta.
- **Causa:** `src/lib/jobs.ts`, função `lerEmPaginas` (linhas 292 a 309). A consulta dos liberados é montada antes da escolha e altera a consulta base. Assim, o pedido dos jobs em aberto sai pedindo ao mesmo tempo "liberado" e "não liberado", e volta sempre vazio, sem mensagem de erro. Entrou em 10/12 (commit `fa9d5e9`, T-125, PR #172).
- **Correção sugerida:** montar a consulta separadamente em cada caso (só aplicar o filtro dentro do ramo usado) e criar um teste que confira que um job em aberto aparece na aba "Em andamento".
- **Produção:** não foi conferida. Pelo histórico de publicações, a última é de 09/12, anterior à mudança. **Não publicar antes de corrigir.**

## Atrapalha

### E-02. Nome de quem está logado e "Ver como" passam por cima da tela
- **Tela e perfil:** menu lateral, todos os perfis (o "Ver como", só coordenação).
- **O que se vê:** o nome e a caixa "Ver como…" ficam mais largos que o menu e cobrem tabelas e botões (em Configurações chega a cobrir o "Salvar" do Imposto conforme a rolagem). Aparece com nomes longos, como os dos logins de teste.
- **Correção:** em `src/app/menu/menu.css`, `.barra-rodape { grid-template-columns: minmax(0, 1fr); }` e `min-width: 0` em `.barra-pessoa`, para o nome terminar em reticências.

### E-03. "Trabalho por executor" corta as colunas "Semana" e "Abertos"
- **Tela e perfil:** Visão Geral, coordenação.
- **O que se vê:** em 1366 px é preciso rolar o quadro para o lado para ver as duas últimas colunas. A nota "+ 2 tarefa(s) sem palavras" alarga a tabela.
- **Correção:** deixar a nota quebrar linha (ou mostrar só "+2") e dar mais largura ao quadro.

### E-04. Na janela "Emitir nota", o e-mail é escrito por cima do "Pedido de compra"
- **Tela e perfil:** Financeiro > A faturar > Emitir nota, financeiro (e quem mais emite).
- **O que se vê:** o e-mail do cliente invade a coluna vizinha.
- **Correção:** permitir quebra de linha nos campos só de leitura (`overflow-wrap: anywhere`) ou dar duas colunas ao e-mail (`src/app/financeiro/JanelaEmissao.tsx`).

### E-05. Calendário não deixa ler o nome do cliente
- **Tela e perfil:** Calendário, mês e semana, coordenação e comercial.
- **O que se vê:** "112_34418 …", "108_34414 – A…". No mês, quase todos os nomes ficam cortados.
- **Correção:** permitir duas linhas por job, ou mostrar o número e o começo do nome do cliente, com o nome inteiro ao passar o mouse.

### E-06. Configurações: valores das assinaturas e CNPJ cortados
- **Tela e perfil:** Configurações, coordenação.
- **O que se vê:** na tabela "Assinaturas por consultor", Cargo, Modelo de Word, Tipo e Chave Pix aparecem pela metade ("Coordenac", "Chave alea", "00000000-0"); o CNPJ também ("00.000.000/0000-"). Não dá para conferir o que vai nos documentos.
- **Correção:** alargar os campos ou mostrar um consultor por bloco, em duas linhas.

### E-07. Orçamento com opções: o "Valor total" é o da opção mais barata
- **Tela e perfil:** janela do orçamento, coordenação e comercial (orçamentos com mais de uma opção, como o 34402).
- **O que se vê:** "Valor total" mostra o menor valor entre as opções, embora o cliente ainda vá escolher. A frase do valor mínimo ("os serviços somam R$ 0,00, então o orçamento sai pelo mínimo") não diz de qual opção está falando. No 34402 a lista mostra R$ 190,00 para a opção 2 e a janela, R$ 60,00 (pode ser dado de teste; conferir).
- **Correção:** mostrar um total por opção (ou "a partir de"), e citar a opção na frase do mínimo.

### E-08. Recebido maior que o valor do job, sem aviso
- **Tela e perfil:** Financeiro do job 102, coordenação e comercial.
- **O que se vê:** job de R$ 285,00 com R$ 1.040,00 recebidos e "Saldo R$ 0,00". Nada avisa que há R$ 755,00 a mais. Provável sobra de dado de teste (o valor do job mudou depois dos pagamentos), mas a tela não mostra a diferença.
- **Correção:** quando o recebido passar do valor, mostrar "Recebido a mais: R$ …" no lugar do saldo zerado. Confirmar a regra.

## Acabamento

| Nº | Tela e perfil | O que se vê | Correção sugerida |
|---|---|---|---|
| E-09 | Janela do job (coordenação, comercial) | Faixa colorida vazia só com "Criar trabalho sem cobrança", parece um alerta sem texto. No job liberado, "já foi liberado" aparece duas vezes | Botão solto, sem a faixa; uma só frase de liberação |
| E-10 | "Tirar do job" (coordenação) | Abre só com título, "Voltar" e o botão desligado, sem explicar, quando não há serviço para listar (visto no job 102) | Dizer o motivo, ou não oferecer o botão |
| E-11 | Janela "Job 101 criado" (coordenação) | Nome do arquivo ORG encosta e sai da caixa bege | Quebrar o nome dentro da caixa |
| E-12 | Janela do job, tradução dividida (coordenação) | O campo "Doc." da terceira parte cai para outra linha; no job 110 aparece "Dividido em 1 parte" | Manter as partes alinhadas; esconder o texto com 1 parte |
| E-13 | Visão Geral e Jobs (coordenação) | Etiquetas de etapa empilham e deixam as linhas muito altas (job 111 e 101) | Dar mais largura à coluna |
| E-14 | Orçamentos | Seis indicadores: um fica sozinho na segunda linha | Seis na mesma linha ou três por linha |
| E-15 | Orçamento, "Prazo de cada opção" (coordenação, comercial) | Buraco grande entre o campo e o texto, e "após a aprovação ·sugestão" sem espaço | Aproximar o texto e pôr o espaço |
| E-16 | Lista de Orçamentos | "R$ 0,00" em orçamentos ainda sem valor (34404, 34424) | Mostrar "—" |
| E-17 | Orçamentos, "Aprovados" e "Liberados" | Coluna "Entrega" diz "sem prazo" em jobs que têm prazo 18/12 (a lista lê o prazo do orçamento, não o do job; pode ser só dado de teste) | Conferir; se for o caso, mostrar o prazo atual do job |
| E-18 | Financeiro do job 102 | "Tradução Juramentada", quando no resto do sistema é "Versão Juramentada" | Usar o mesmo nome em todas as telas |
| E-19 | Janelas de cliente e de externo | E-mails dos solicitantes, "Serviço", "Como cobra" e "Faixas" cortados, com espaço sobrando ao lado | Alargar esses campos |
| E-20 | Externo aberto pelo financeiro | Só pode consultar, mas vê o formulário inteiro com "De/Para", "Adicionar", "×" e "+ Valor" | Na consulta, esconder os controles de edição |
| E-21 | Tema Noite | O nome "PRIME" do logo quase some no fundo escuro | Versão clara do logo no tema Noite |
| E-22 | Várias | Textos explicativos fixos (A faturar, tabela de preço no orçamento, notas de Configurações e do fluxo previsto) e a linha difícil de ler "Simples: V — · T R$ 0,20/pal." na lista de Clientes | Tirar ou encurtar, conforme o padrão de tela limpa |

## Confirmados na tela (já estavam na etapa 1, não contados de novo)
- C-07: "Fechar" desligado sem explicar, na janela "Job criado".
- C-15: colunas de executor, prazo e hora sem título na janela do job; o "Salvar" só aparece no fim de uma janela muito comprida.
- D-25: plurais com "(s)" ("7 cliente(s)", "14 job(s)", "9 dia(s) útil(eis)").
- D-03: parece resolvido (Configurações agora diz o que o "Salvar" de cima grava).

## O que abriu sem problema
Entrada dos quatro perfis, sem erro no console e sem rolagem lateral da página; Visão Geral, Orçamentos (todas as abas), Jobs, Calendário (mês e semana), Executores Internos e "Ver trabalho de", Executores Externos, Financeiro (abas de clientes e de fornecedores), Arquivo, Clientes, Configurações e Acessos; janelas de orçamento (novo e existentes), job, financeiro do job, mudar pedido, parciais, dividir, trabalho sem cobrança, conferir, prorrogar, alterar prazos, cancelar job, emitir nota, baixa sem nota, pagar fornecedor, cliente, externo, pessoa da equipe (com ausência), criar login e avisos; "Ver como"; menu recolhido; tema Noite; lista do executor em largura de celular.

## O que não deu para abrir ou conferir
- **"Cliente aprovou" e a lista de "Tirar do job" (T-162):** os jobs de teste não têm a relação dos serviços aprovados, que os jobs aprovados pela tela recebem. Para conferir, é preciso um job aprovado pelo próprio sistema.
- **"Mudar o pedido" no job 102:** mostra "Complete as informações do serviço para definir o prazo" com os campos visíveis preenchidos, sem dizer o que falta e sem os valores. Provável falta no dado de teste; repetir com um job aprovado pela tela.
- **Executor com o próprio login:** o login de teste não tem serviços. A lista dele foi vista pelo "Ver como" de outra pessoa.
- **"Concluir", "Iniciar", "Pausar" e "Retomar":** não usados (alguns gravam direto, sem confirmação).
- **Word, PDF, e-mail, anexar, baixar, salvar, aprovar, enviar:** não usados; o conteúdo dos documentos não foi conferido.
- **A receber, Vencidos, A devolver e "A alocar":** sem registros na homologação, só a tela vazia.
- **Registrar pagamento de cliente:** sem parcela em aberto para abrir.
- **Produção:** fora do escopo.
