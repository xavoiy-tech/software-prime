// Casos por tabela do teste de permissões (T-04). A matriz de quem lê, insere e altera vem de docs/14 §3.1 conferida
// com as políticas das migrações. Se uma política real divergir daqui, PARE e pergunte: não ajuste o esperado só
// para o teste passar. Exclusão: ninguém, em nenhuma tabela (AGENTS.md regra 7); isso é conferido em todas.
//
// Campos de cada caso:
//   tabela        nome em public
//   migracao      arquivo que cria a tabela (aparece na mensagem "aplique a migração")
//   chave         coluna que identifica a linha (padrão 'id')
//   inexistente   valor de `chave` que nunca existe (padrão: uuid zerado), para a exclusão
//   colunaNula    coluna OBRIGATÓRIA e sem proteção de gatilho, posta em nulo na alteração (nunca grava: 23502)
//   alteracao     { coluna: valor } que fere uma restrição (check) da tabela, no lugar da colunaNula, quando as
//                 colunas que se podem alterar aceitam nulo; exige alteracaoSegura com o motivo (nunca grava: 23514)
//   alvoFiltro    como achar a linha-alvo da alteração (padrão: a primeira linha que a coordenação lê)
//   insercao      (alvo) => linha enviada na inserção; padrão {} (falha no "não nulo", depois da política)
//   leitura, permiteInserir, permiteAlterar: perfis com permissão (coordenacao, comercial, financeiro, executor)
//   colunasProtegidas  { coluna: valor } que ninguém grava direto (só função); insercaoProtegida: colunas obrigatórias da inserção
//   soDono        perfil dono da linha-alvo: só ele a lê; os outros logins (e o visitante) veem 0 (T-61, avisos)
//   podeFicarVazia  tabela aposentada que pode estar vazia na homologação: sem linha-testemunha, só confere o que dá (T-175)
//   propriaLinha  perfil fora de `leitura` que lê só a própria linha (a linha-alvo de `alvoFiltro` precisa ser a dele):
//                 lendo a tabela inteira recebe só ela; não vê `outraLinha` (filtro de outra pessoa); os perfis de
//                 `leitura` veem as duas (T-152, pessoas)
//   provisorio    perfis cuja célula depende de T-20 #10 (docs/14 §3.1): se a Fernanda mudar a resposta, muda a matriz
//
// Nada aqui é gravado: as escritas sempre falham numa restrição da tabela (ver resultado.mjs).

const C = ['coordenacao']
const CCF = ['coordenacao', 'comercial', 'financeiro']
const CC = ['coordenacao', 'comercial']
const CF = ['coordenacao', 'financeiro']
const TODOS = ['coordenacao', 'comercial', 'financeiro', 'executor']
const NINGUEM = []

const base = (migracao, extra) => ({ migracao, chave: 'id', colunaNula: 'nome', ...extra })

export const TABELAS = [
  // T-152 (Fernanda, rodada 5, resposta 35): coordenação, comercial e financeiro leem todas as pessoas; o executor
  // lê só a própria linha (a linha-alvo é a do login executor) e não vê a do comercial de teste.
  base('20261205000000_fundacao.sql', {
    tabela: 'pessoas',
    alvoFiltro: { id_legado: 'rls:executor' },
    leitura: CCF,
    propriaLinha: 'executor',
    outraLinha: { id_legado: 'rls:comercial' },
    permiteInserir: C,
    permiteAlterar: C,
  }),
  base('20261206120000_equipe_interna.sql', {
    tabela: 'funcoes',
    chave: 'nome',
    inexistente: '__sem_registro__',
    colunaNula: 'ordem',
    leitura: TODOS,
    permiteInserir: NINGUEM, // criar função só por migração (comentário da migração; docs/14 §4)
    permiteAlterar: C,
  }),
  base('20261206120000_equipe_interna.sql', {
    tabela: 'tipos_etapa',
    chave: 'codigo',
    inexistente: '__sem_registro__',
    leitura: TODOS,
    permiteInserir: NINGUEM, // criar etapa só por migração; a coordenação altera nome, cor e ativo
    permiteAlterar: C,
  }),
  base('20261206120000_equipe_interna.sql', {
    tabela: 'pessoa_capacidades',
    colunaNula: 'prioridade',
    leitura: C,
    permiteInserir: C,
    permiteAlterar: C,
  }),
  base('20261205130000_feriados_extras.sql', {
    tabela: 'feriados_extras',
    leitura: TODOS,
    permiteInserir: C,
    permiteAlterar: C,
  }),
  base('20261206130000_auditoria.sql', {
    tabela: 'auditoria',
    inexistente: -1,
    colunaNula: 'tabela',
    leitura: C,
    permiteInserir: NINGUEM,
    permiteAlterar: NINGUEM,
  }),
  base('20261206140000_configuracoes_empresa.sql', {
    tabela: 'configuracao_empresa',
    inexistente: false,
    colunaNula: 'moeda_precos',
    leitura: CCF,
    insercaoSegura: 'linha única (id = true) já existe: a inserção vazia repete a chave e o banco barra (23505)',
    permiteInserir: NINGUEM, // a linha única já existe; ninguém insere
    permiteAlterar: C,
  }),
  base('20261206140000_configuracoes_empresa.sql', {
    tabela: 'assinaturas_consultores',
    chave: 'pessoa_id',
    colunaNula: 'modelo_word',
    insercao: (alvo) => ({ pessoa_id: alvo.pessoa_id }), // repete a chave: a política passa e a chave repetida barra
    leitura: CCF,
    permiteInserir: C,
    permiteAlterar: C,
  }),
  // T-175: a chave Pix por consultor (T-121) foi aposentada. A tabela fica com o que já tinha: só a coordenação lê e
  // ninguém grava (sem privilégio de inserir e alterar: permission denied). A linha-testemunha vem das chaves
  // inventadas que o bloco "assinaturas" dos dados de teste já semeou antes da aposentadoria (nada é apagado).
  // Numa homologação refeita a tabela nasce vazia: `podeFicarVazia` faz o teste seguir sem a testemunha.
  base('20261216110000_consultores_pix_aposentada.sql', {
    tabela: 'consultores_pix',
    chave: 'pessoa_id',
    colunaNula: 'criado_em',
    podeFicarVazia: true,
    leitura: C,
    permiteInserir: NINGUEM,
    permiteAlterar: NINGUEM,
  }),
  // T-169 C: marcação do consultor de que o cliente aprovou o trabalho do tradutor "mediante aprovação". Leem
  // coordenação, comercial e financeiro; executor e visitante não. Ninguém grava direto (só a função
  // `marcar_aprovacao_pagamento`, que fica em scripts/testes-banco/aprovacao-do-pagamento.sql). A tabela nasce vazia e só
  // ganha linha quando alguém marca: sem testemunha, conferem-se as escritas e quem não pode ler (`podeFicarVazia`).
  base('20261216150000_aprovacao_do_pagamento.sql', {
    tabela: 'parte_aprovacoes_pagamento',
    chave: 'parte_id',
    colunaNula: 'criado_em',
    podeFicarVazia: true,
    leitura: CCF,
    permiteInserir: NINGUEM,
    permiteAlterar: NINGUEM,
  }),
  base('20261206150000_idiomas_formas_pagamento.sql', {
    tabela: 'idiomas',
    chave: 'codigo',
    inexistente: '__sem_registro__',
    leitura: TODOS,
    permiteInserir: C,
    permiteAlterar: C,
  }),
  base('20261206150000_idiomas_formas_pagamento.sql', {
    tabela: 'taxas_arquivo',
    chave: 'idioma_codigo',
    inexistente: '__sem_registro__',
    colunaNula: 'valor',
    leitura: TODOS,
    permiteInserir: C,
    permiteAlterar: C,
  }),
  base('20261206150000_idiomas_formas_pagamento.sql', {
    tabela: 'formas_pagamento',
    chave: 'codigo',
    inexistente: '__sem_registro__',
    leitura: TODOS,
    permiteInserir: C,
    permiteAlterar: C,
  }),
  base('20261206150100_externos.sql', {
    tabela: 'externos',
    chave: 'pessoa_id',
    colunaNula: 'categorias',
    insercao: (alvo) => ({ pessoa_id: alvo.pessoa_id }), // o gatilho exige externo existente; "categorias" obrigatória barra
    leitura: CCF,
    permiteInserir: C,
    permiteAlterar: C,
    provisorio: ['financeiro'], // T-20 #10: financeiro lê e (por ora) não grava cadastro de externos
  }),
  base('20261206150100_externos.sql', {
    tabela: 'pessoa_pares',
    colunaNula: 'idioma_origem',
    leitura: CCF,
    permiteInserir: C,
    permiteAlterar: C,
    provisorio: ['financeiro'],
  }),
  base('20261206150100_externos.sql', {
    tabela: 'regras_cobranca',
    colunaNula: 'unidade',
    leitura: CF,
    permiteInserir: C,
    permiteAlterar: C,
    provisorio: ['financeiro'], // T-20 #10: o financeiro grava?
  }),
  base('20261206150100_externos.sql', {
    tabela: 'pessoas_dados_sensiveis',
    chave: 'pessoa_id',
    colunaNula: 'contas',
    leitura: CF,
    permiteInserir: C,
    permiteAlterar: C,
    provisorio: ['financeiro'],
  }),
  base('20261206160000_clientes.sql', {
    tabela: 'condicoes_pagamento',
    chave: 'codigo',
    inexistente: '__sem_registro__',
    leitura: TODOS,
    permiteInserir: C,
    permiteAlterar: C,
  }),
  base('20261206160000_clientes.sql', {
    tabela: 'clientes',
    leitura: CCF,
    permiteInserir: CCF,
    permiteAlterar: CCF,
    provisorio: ['financeiro'], // T-20 #10
  }),
  base('20261206160000_clientes.sql', {
    tabela: 'cliente_solicitantes',
    leitura: CCF,
    permiteInserir: CCF,
    permiteAlterar: CCF,
    provisorio: ['financeiro'],
  }),
  base('20261206160000_clientes.sql', {
    tabela: 'cliente_precos',
    colunaNula: 'servico',
    leitura: CCF,
    permiteInserir: CCF,
    permiteAlterar: CCF,
    provisorio: ['financeiro'],
  }),
  // T-126: a coluna `endereco` (20261221120000) segue as mesmas políticas e grants da tabela (sem grant por coluna):
  // executor não lê. A leitura e a gravação do endereço por perfil estão em scripts/testes-banco/cliente-sem-tipo.sql.
  base('20261206160000_clientes.sql', {
    tabela: 'cliente_dados_fiscais',
    chave: 'cliente_id',
    colunaNula: 'criado_em', // atualizado_em não serve: o gatilho a reescreve e a alteração gravaria
    leitura: CCF,
    permiteInserir: CCF,
    permiteAlterar: CCF,
    provisorio: ['financeiro'],
  }),
  // T-42: numeração. Chave `ultimo` (e não `tipo`): `tipo` é enum de dois valores, sem valor que nunca exista
  // para a exclusão; `ultimo` nunca é -1 (check >= 0). A alteração põe `ultimo` em nulo (única coluna com grant
  // de update; o gatilho deixa o nulo cair no not null, 23502, desde 20261206180200) e nunca grava.
  base('20261206180000_numeracao.sql', {
    tabela: 'contadores',
    chave: 'ultimo',
    inexistente: -1,
    colunaNula: 'ultimo',
    alvoFiltro: { tipo: 'job' },
    leitura: CC,
    permiteInserir: NINGUEM, // as duas linhas nascem na migração
    permiteAlterar: CC, // ajuste do último número (docs/14 §4.19)
  }),
  // A linha-testemunha vem do `rls:preparar` (T-187: o job nº 1 liberado pela função liberar_numero).
  base('20261206180000_numeracao.sql', {
    tabela: 'numeros_livres',
    colunaNula: 'motivo',
    leitura: CC,
    permiteInserir: NINGUEM, // só as funções de numeração gravam
    permiteAlterar: NINGUEM,
  }),
  // T-51: orçamento. Cabeçalho: coordenação e comercial inserem e alteram as colunas editáveis (grant por coluna);
  // financeiro só lê; executor não lê nada. A inserção vazia cai no "não nulo" de cliente_id depois da política
  // (o número que o gatilho pega volta com a transação). Quem não pode gravar não chega a gerar número: o gatilho
  // deixa a política recusar (42501).
  base('20261206190000_orcamentos.sql', {
    tabela: 'orcamentos',
    colunaNula: 'com_opcoes',
    leitura: CCF,
    permiteInserir: CC,
    permiteAlterar: CC,
    // T-52: os marcos só mudam pelas funções (reservar, enviar, arquivar, reabrir, descartar). Nem a coordenação
    // grava direto: sem grant de coluna, o banco recusa com 42501 antes de olhar a linha.
    insercaoProtegida: { cliente_id: '00000000-0000-0000-0000-000000000000' },
    colunasProtegidas: {
      enviado_em: '2000-01-01T00:00:00Z',
      arquivado_em: '2000-01-01T00:00:00Z',
      motivo_arquivamento: 'recusado',
      numero: 1,
      // T-120 B: a ligação com o job original só nasce em criar_orcamento_sem_cobranca.
      job_original_id: '00000000-0000-0000-0000-000000000000',
    },
  }),
  // As 9 tabelas filhas só se gravam por salvar_orcamento (e as parcelas combinadas, T-83 B5-2, por
  // salvar_orcamento_e_parcelas): sem grant de insert/update para ninguém (42501). A linha-testemunha das parcelas vem
  // do orçamento orc-ap7 (30/60/90) do bloco "orcamentos" dos dados de teste.
  ...[
    ['orcamento_opcoes', 'numero'],
    ['orcamento_itens', 'ordem'],
    ['orcamento_item_destinos', 'ordem'],
    ['orcamento_destino_profissionais', 'ordem'],
    ['orcamento_item_arquivos', 'ordem'],
    ['orcamento_item_extras', 'tipo'],
    ['orcamento_item_eventos', 'ordem'],
    ['orcamento_item_paginas_previstas', 'ordem'],
    ['orcamento_parcelas', 'numero', '20261210160000_orcamento_parcelas.sql'],
  ].map(([tabela, colunaNula, migracao = '20261206190000_orcamentos.sql']) =>
    base(migracao, {
      tabela,
      colunaNula,
      leitura: CCF,
      permiteInserir: NINGUEM,
      permiteAlterar: NINGUEM,
    }),
  ),
  // T-60: job. Tudo só se grava pelas funções das próximas tarefas: sem grant de insert/update para ninguém (42501).
  // Leitura: coordenação, comercial e financeiro (docs/14 §3.1); trabalho_eventos só a coordenação. O executor lê
  // as próprias partes, os arquivos e as palavras delas e os seus eventos; o login rls.executor não tem parte, então
  // ver 0 linhas prova o isolamento (a leitura do executor com parte é conferida em scripts/testes-banco/jobs.sql).
  ...[
    ['jobs', 'arquivos_renomeados', CCF],
    ['job_etapas', 'cadeia', CCF],
    ['job_parciais', 'numero', CCF],
    ['job_etapa_partes', 'pausada', CCF],
    ['parte_arquivos', 'parte_id', CCF],
    ['parte_arquivo_palavras', 'palavras', CCF],
    ['trabalho_eventos', 'tipo', C],
  ].map(([tabela, colunaNula, leitura]) =>
    base('20261206210000_jobs.sql', {
      tabela,
      colunaNula,
      leitura,
      permiteInserir: NINGUEM,
      permiteAlterar: NINGUEM,
      provisorio: ['financeiro'], // T-20 #10: o financeiro vê a produção dos jobs? (provisório: vê, como o protótipo)
    }),
  ),
  // T-61: avisos. Cada login lê só os SEUS (o rls:preparar cria um aviso para cada um dos 4 logins ativos); ninguém
  // insere nem altera pela API (sem grant: 42501). `soDono`: o aviso lido como testemunha é o da coordenação; os
  // outros perfis, o desativado e o visitante não podem vê-lo.
  base('20261206220000_avisos.sql', {
    tabela: 'avisos',
    colunaNula: 'tipo',
    alvoFiltro: { id_legado: 'rls:aviso:coordenacao' },
    leitura: TODOS,
    permiteInserir: NINGUEM,
    permiteAlterar: NINGUEM,
    soDono: 'coordenacao',
  }),
  // T-10 B: falhas do sistema. Só a coordenação lê; ninguém insere, altera ou apaga direto (só registrar_erro, que o
  // caso em funcoes.mjs confere). A linha-testemunha vem do `rls:preparar` (uma falha de teste, texto inventado).
  base('20261209170000_erros_sistema.sql', {
    tabela: 'erros_sistema',
    colunaNula: 'mensagem',
    leitura: C,
    permiteInserir: NINGUEM,
    permiteAlterar: NINGUEM,
  }),
  // T-103: downloads da tela Exportar dados. Só a coordenação lê; ninguém insere, altera ou apaga direto (só pela função
  // registrar_exportacao, que o caso em funcoes.mjs confere). A linha-testemunha vem do `rls:preparar`.
  base('20261216180000_exportacoes.sql', {
    tabela: 'exportacoes',
    colunaNula: 'conjunto',
    leitura: C,
    permiteInserir: NINGUEM,
    permiteAlterar: NINGUEM,
  }),
  // T-66: modelos de Word. Coordenação e comercial leem; só a coordenação troca o arquivo (grant só de
  // arquivo_path e nome_arquivo, colunas que aceitam nulo): a alteração de teste põe um caminho fora de "word/",
  // que o check recusa (23514) depois da política. Ninguém insere: as duas linhas nascem na migração.
  base('20261207120000_modelos_word.sql', {
    tabela: 'modelos_documento',
    chave: 'codigo',
    inexistente: '__sem_registro__',
    alteracao: { arquivo_path: 'fora-da-pasta/teste-rls.docx' },
    alteracaoSegura: 'check modelos_documento_arquivo (arquivo_path like word/%) barra o caminho de teste',
    leitura: CC,
    permiteInserir: NINGUEM,
    permiteAlterar: C,
  }),
  // T-66: registro de cada Word/PDF gerado. Só pela função registrar_documento_orcamento; leitura da coordenação,
  // do comercial e do financeiro; ninguém insere, altera ou apaga direto (sem grant: 42501). A linha-testemunha vem
  // do bloco "modelos" dos dados de teste.
  base('20261207120000_modelos_word.sql', {
    tabela: 'orcamento_documentos',
    colunaNula: 'nome_arquivo',
    leitura: CCF,
    permiteInserir: NINGUEM,
    permiteAlterar: NINGUEM,
  }),
  // T-73: stand by e histórico de prazo. Só se grava pelas funções (entrar_standby, prorrogar_standby, sair_standby):
  // sem grant de insert/update para ninguém (42501). O executor recebe o stand by pela minhas_tarefas, não lê as
  // tabelas. As linhas-testemunha vêm do job-12 do bloco "jobs" dos dados de teste.
  // T-74 B: o prazo_historico ganhou os pedidos de mudança do prazo ao cliente (pendente, autorizado, recusado) e
  // passou a ser auditado; a política de leitura e os grants são os mesmos (só as funções solicitar_prazo_cliente,
  // alterar_prazo_cliente, alterar_prazo_entrega, responder_prazo_cliente, cancelar_pedido_prazo e prorrogar_prazos gravam).
  // T-161: o pedido também pode ser do prazo de entrega (solicitar_prazo_entrega); nenhuma política nem grant novo.
  ...['standby_periodos', 'prazo_historico'].map((tabela) =>
    base('20261207160000_standby.sql', {
      tabela,
      colunaNula: 'motivo',
      leitura: CCF,
      permiteInserir: NINGUEM,
      permiteAlterar: NINGUEM,
      provisorio: ['financeiro'], // T-20 #10
    }),
  ),
  // T-75: TJ. Só se grava por salvar_tj: sem grant de insert/update para ninguém (42501). O executor não lê. A
  // linha-testemunha vem do job-14 do bloco "jobs" dos dados de teste.
  base('20261208120000_tj.sql', {
    tabela: 'tjs',
    colunaNula: 'numero',
    leitura: CCF,
    permiteInserir: NINGUEM,
    permiteAlterar: NINGUEM,
    provisorio: ['financeiro'], // T-20 #10
  }),
  // T-83: financeiro. Os lançamentos só se gravam pelas funções das telas (T-85 a T-89): sem grant de insert/update
  // para ninguém (42501). O financeiro do cliente (notas, vínculos, recebimentos, pendências) é lido pela coordenação,
  // pelo comercial e pelo financeiro; custos e pagamentos a fornecedor, só pela coordenação e pelo financeiro. O
  // executor não lê nada. As linhas-testemunha vêm do bloco "financeiro" dos dados de teste.
  ...[
    ['documentos_fiscais', 'numero', CCF],
    ['documento_fiscal_jobs', 'valor', CCF],
    ['recebimentos', 'data', CCF],
    ['pendencias_faturamento', 'tipo', CCF],
    ['pagamentos_fornecedores', 'data', CF],
    ['custos', 'valor_final', CF],
  ].map(([tabela, colunaNula, leitura]) =>
    base('20261208140000_financeiro.sql', {
      tabela,
      colunaNula,
      leitura,
      permiteInserir: NINGUEM,
      permiteAlterar: NINGUEM,
    }),
  ),
  // T-198 (PR 3): parte do serviço paga antes ao tradutor. Só se grava por registrar_adiantamento_fornecedor: sem grant de
  // insert/update para ninguém (42501). Leem coordenação e financeiro, como custos. Só ganha linha quando alguém adianta:
  // sem testemunha, conferem-se as escritas e quem não pode ler (`podeFicarVazia`); a leitura com linhas, por perfil, está
  // em scripts/testes-banco/adiantamento-parcial.sql.
  base('20261230260000_adiantamento_parcial_a_tradutor.sql', {
    tabela: 'custo_adiantamentos',
    colunaNula: 'valor',
    leitura: CF,
    permiteInserir: NINGUEM,
    permiteAlterar: NINGUEM,
    podeFicarVazia: true,
  }),
  // T-83 R10: meta do mês, gravada direto (upsert) pela coordenação e pelo financeiro; o comercial não vê
  // (provisório 6 da spec). A inserção vazia barra no "mês obrigatório" (23502) e a alteração põe o valor em nulo.
  base('20261208140000_financeiro.sql', {
    tabela: 'metas_mensais',
    chave: 'mes',
    inexistente: '1900-01-01',
    colunaNula: 'valor',
    leitura: CF,
    permiteInserir: CF,
    permiteAlterar: CF,
  }),
  // T-83 B2: parcelas do job. Só se gravam por salvar_cobranca_job e registrar_emissao (congela na primeira nota): sem
  // grant de insert/update para ninguém (42501). Financeiro do cliente: coordenação, comercial e financeiro leem; o
  // executor não. A linha-testemunha vem do job-14 (30/60/90) do bloco "financeiro" dos dados de teste.
  base('20261210110000_cobranca_parcelas.sql', {
    tabela: 'job_parcelas',
    colunaNula: 'valor',
    leitura: CCF,
    permiteInserir: NINGUEM,
    permiteAlterar: NINGUEM,
  }),
  // T-168 parte 3: baixa sem nota. Só se grava por dar_baixa_sem_nota e estornar_baixa_sem_nota: sem grant de
  // insert/update para ninguém (42501). Financeiro do cliente: coordenação, comercial (vê "Pago sem nota" para não emitir
  // nota) e financeiro leem; o executor não. A linha-testemunha vem do bloco "financeiro" dos dados de teste.
  base('20261214230000_baixa_sem_nota.sql', {
    tabela: 'baixas_sem_nota',
    colunaNula: 'job_id',
    leitura: CCF,
    permiteInserir: NINGUEM,
    permiteAlterar: NINGUEM,
  }),
  // T-162 B1: mudança no pedido depois de aprovado e o histórico do que saiu do job. Coordenação, comercial e financeiro
  // leem (como jobs; a proposta e a cópia anterior têm valores); o executor não. Ninguém insere nem altera direto: só as
  // funções das partes B3 a B5 (sem grant de insert/update, 42501). A linha-testemunha vem do job-07 (cancelado, com uma
  // mudança descartada e uma retirada) do bloco "jobs" dos dados de teste.
  ...[
    ['job_mudancas', 'valor_de'],
    ['job_retiradas', 'descricao'],
  ].map(([tabela, colunaNula]) =>
    base('20261214110000_mudanca_do_job_estrutura.sql', {
      tabela,
      colunaNula,
      leitura: CCF,
      permiteInserir: NINGUEM,
      permiteAlterar: NINGUEM,
    }),
  ),
  // T-196 C: valor do fornecedor que ficou provisório ao tirar arquivo. Lê quem lê job_mudancas (tem valor); ninguém grava
  // direto: só `retirar_do_job`, `confirmar_valor_do_fornecedor` e o gatilho do pedido. Testemunha: job-07.
  base('20261230230000_valor_novo_do_fornecedor.sql', {
    tabela: 'job_valores_pendentes',
    colunaNula: 'valor_mantido',
    leitura: CCF,
    permiteInserir: NINGUEM,
    permiteAlterar: NINGUEM,
  }),
  // T-123: tabela padrão de preços. Coordenação, comercial e financeiro leem (o formulário do orçamento sugere o
  // preço); só a coordenação grava; executor e sem login não leem. A carga da migração garante a linha-alvo.
  base('20261209200000_precos_padrao.sql', {
    tabela: 'precos_padrao',
    colunaNula: 'servico',
    leitura: CCF,
    permiteInserir: C,
    permiteAlterar: C,
  }),
]

/** Tabelas que não precisam de caso, com o motivo. */
export const TABELAS_ISENTAS = {
  // T-141: fila dos testes do CI. Ninguém lê nem grava direto (sem grant para authenticated e anon); só as funções
  // ci_fila_vez e ci_fila_sair, que têm caso em funcoes.mjs. O caso por tabela exige uma linha-testemunha legível,
  // que esta tabela de propósito não tem.
  ci_fila:
    'sem acesso direto para nenhum perfil; o acesso é só pelas funções ci_fila_vez e ci_fila_sair (casos em funcoes.mjs)',
}
