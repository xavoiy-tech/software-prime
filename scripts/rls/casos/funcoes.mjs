// Casos de funções do teste de permissões (T-04): funções executáveis por `authenticated` ou só pela chave de serviço.
// Chamadas SEM efeito: as que gravam (salvar_*, login_*) recebem dado inválido de propósito e recusam antes de gravar.
//
//   executam   perfis que passam da autorização (a função executa, ou recusa só o dado inválido, P0001)
//   verifica   (perfil, valor) => texto do problema, ou nulo; confere o valor devolvido
//   semSucesso a chamada nunca pode terminar com sucesso (se terminar, a função gravou: o teste para)
// Sem login e todos os não listados em `executam` precisam ser recusados (42501).

import { PERFIS_DA_AUSENCIA } from '../../../src/domain/ausencia'
import { PERFIS_DA_BAIXA_SEM_NOTA, PERFIS_DO_ESTORNO_DA_BAIXA } from '../../../src/domain/baixaSemNota'
import { PERFIS_DA_JANELA_DE_DESFAZER, PERFIS_DO_IMPOSTO_PADRAO } from '../../../src/domain/configuracao'
import { PERFIS_DO_A_PAGAR } from '../../../src/domain/contasAPagar'
import { PERFIS_DO_CUSTO } from '../../../src/domain/custos'
import { PERFIS_DO_ESTORNO } from '../../../src/domain/estorno'
import { PERFIS_DA_EMISSAO } from '../../../src/domain/faturamento'
import { PERFIS_DO_FINANCEIRO_DO_JOB } from '../../../src/domain/financeiroDoJob'
import { PERFIS_DA_ALOCACAO } from '../../../src/domain/job/alocacao'
import { PERFIS_DA_APROVACAO } from '../../../src/domain/job/aprovacao'
import { PERFIS_DO_CANCELAMENTO } from '../../../src/domain/job/cancelamento'
import { PERFIS_DA_LIBERACAO } from '../../../src/domain/job/liberacao'
import { chavesDeValor, vazamentosParaExecutor } from '../../../src/domain/job/minhasTarefas'
import { PERFIS_DA_MUDANCA, PERFIS_QUE_MANTEM_O_VALOR } from '../../../src/domain/job/mudanca'
import { PERFIS_DO_PRAZO } from '../../../src/domain/job/prazos'
import { PERFIS_QUE_CRIAM_SEM_COBRANCA } from '../../../src/domain/job/semCobranca'
import { PERFIS_DO_STANDBY } from '../../../src/domain/job/standby'
import { PERFIS_POR_FUNCAO } from '../../../src/domain/orcamento/transicoes'
import { PERFIS_DA_APROVACAO_DO_PAGAMENTO } from '../../../src/domain/pagamentoFornecedor'
import { PERFIS_DA_COBRANCA } from '../../../src/domain/parcelas'
import { PERFIS_DO_RECEBIMENTO } from '../../../src/domain/recebimentos'
import { PERFIS_DO_TRABALHO } from '../../../src/domain/trabalho'

const C = ['coordenacao']
const CCF = ['coordenacao', 'comercial', 'financeiro']
const COM_LOGIN = ['coordenacao', 'comercial', 'financeiro', 'executor', 'inativo']
const NINGUEM = []
const ZERO = '00000000-0000-0000-0000-000000000000'

const perfilEsperado = {
  coordenacao: 'coordenacao',
  comercial: 'comercial',
  financeiro: 'financeiro',
  executor: 'executor',
}

export const FUNCOES = [
  {
    funcao: 'perfil_atual',
    migracao: '20261206170000_logins.sql',
    args: {},
    executam: COM_LOGIN,
    // desativado: a função devolve nulo (perde tudo)
    verifica: (perfil, v) =>
      (perfilEsperado[perfil] ?? null) === v ? null : `devolveu ${v === null ? 'nulo' : 'outro perfil'} para ${perfil}`,
  },
  {
    funcao: 'eh_coordenacao',
    migracao: '20261205000000_fundacao.sql',
    args: {},
    executam: COM_LOGIN,
    verifica: (perfil, v) => (v === (perfil === 'coordenacao') ? null : `devolveu ${v} para ${perfil}`),
  },
  {
    funcao: 'pessoa_atual_id',
    migracao: '20261206170000_logins.sql',
    args: {},
    executam: COM_LOGIN,
    verifica: (perfil, v) =>
      perfil === 'inativo' ? (v === null ? null : 'devolveu id para a pessoa desativada') : v ? null : 'devolveu nulo',
  },
  {
    funcao: 'tem_perfil',
    migracao: '20261206120000_equipe_interna.sql',
    args: { perfis: '{coordenacao,financeiro}' },
    executam: COM_LOGIN,
    verifica: (perfil, v) => {
      const esperado = perfil === 'coordenacao' || perfil === 'financeiro'
      return v === esperado ? null : `devolveu ${v} para ${perfil}`
    },
  },
  {
    funcao: 'faixas_validas',
    migracao: '20261206150100_externos.sql',
    args: { f: [] },
    executam: COM_LOGIN,
    verifica: (_perfil, v) => (typeof v === 'boolean' ? null : 'não devolveu verdadeiro/falso'),
  },
  {
    funcao: 'salvar_pessoa_interna',
    migracao: '20261206120000_equipe_interna.sql',
    args: { p_pessoa: {} },
    executam: C,
    semSucesso: true,
  },
  {
    funcao: 'salvar_pessoa_externa',
    migracao: '20261206150100_externos.sql',
    args: { p_pessoa: {}, p_externo: {} },
    executam: C,
    provisorio: ['financeiro'], // T-20 #10: o financeiro grava externos?
    semSucesso: true,
  },
  {
    funcao: 'salvar_cliente',
    migracao: '20261206160000_clientes.sql',
    args: { dados: {} },
    executam: CCF, // financeiro provisório (T-20 #10)
    provisorio: ['financeiro'],
    semSucesso: true,
  },
  // Só a chave de serviço (Edge Function `logins`, T-19): nenhum perfil nem o visitante pode chamar.
  {
    funcao: 'login_autor_valido',
    migracao: '20261206170000_logins.sql',
    args: { p_autor: ZERO },
    executam: NINGUEM,
    semSucesso: true,
  },
  {
    funcao: 'login_vincular',
    migracao: '20261206170000_logins.sql',
    args: { p_autor: ZERO, p_pessoa: ZERO, p_user_id: ZERO, p_usuario: 'x', p_perfil: 'executor' },
    executam: NINGUEM,
    semSucesso: true,
  },
  {
    funcao: 'login_definir_desativado',
    migracao: '20261206170000_logins.sql',
    args: { p_autor: ZERO, p_pessoa: ZERO, p_desativado: true },
    executam: NINGUEM,
    semSucesso: true,
  },
  // T-42: só a chave de serviço (importação, T-23). Dado inválido (número 0, motivo vazio) para nunca gravar.
  // proximo_numero e as funções internas da numeração não têm grant para ninguém (só funções do banco chamam).
  {
    funcao: 'liberar_numero',
    migracao: '20261206180000_numeracao.sql',
    args: { p_tipo: 'job', p_numero: 0, p_motivo: '' },
    executam: NINGUEM,
    semSucesso: true,
  },
  // T-51: gravação do orçamento. Envio vazio: a autorização passa (coordenação e comercial) e a função recusa
  // "Escolha um cliente." (P0001) antes de gravar qualquer coisa. Desde a T-162 B2 é casca de orcamento_gravar
  // (20261214120000), interna sem grant para ninguém (conferida em scripts/testes-banco/mudanca-do-job.sql, seção 8).
  {
    funcao: 'salvar_orcamento',
    migracao: '20261206190100_salvar_orcamento.sql',
    args: { dados: {} },
    executam: ['coordenacao', 'comercial'],
    semSucesso: true,
  },
  // T-83 B5-2: o envelope que grava o orçamento e as parcelas combinadas. Envio vazio: a autorização passa
  // (coordenação e comercial) e salvar_orcamento, chamada por dentro, recusa "Escolha um cliente." (P0001) antes de
  // gravar qualquer coisa; financeiro, executor e visitante recebem 42501. Recusas das parcelas e a aprovação ficam em
  // scripts/testes-banco/orcamento-parcelas.sql.
  {
    funcao: 'salvar_orcamento_e_parcelas',
    migracao: '20261210160000_orcamento_parcelas.sql',
    args: { dados: {} },
    executam: ['coordenacao', 'comercial'],
    semSucesso: true,
  },
  // Só verdadeiro/falso (a política de alteração do cabeçalho a chama com o papel de quem está logado).
  {
    funcao: 'orcamento_tem_job',
    migracao: '20261206190000_orcamentos.sql',
    args: { p_orcamento_id: ZERO },
    executam: COM_LOGIN,
    verifica: (_perfil, v) => (v === false ? null : `devolveu ${v}`),
  },
  // T-52: funções do orçamento. Quem pode vem da matriz do domínio (src/domain/orcamento/transicoes.ts,
  // PERFIS_POR_FUNCAO): mudar uma sem a outra quebra o teste. Dado inválido de propósito: a autorização passa
  // (coordenação e comercial) e a função recusa antes de gravar qualquer coisa (P0001); os demais recebem 42501.
  {
    funcao: 'reservar_numero_orcamento',
    migracao: '20261206200000_orcamento_funcoes.sql',
    args: { p_dados: {} }, // "Informe o cliente para reservar o número."
    executam: PERFIS_POR_FUNCAO.reservar_numero_orcamento,
    semSucesso: true,
  },
  {
    funcao: 'criar_cliente_pendente',
    migracao: '20261206200000_orcamento_funcoes.sql',
    args: { p_nome: '' },
    executam: PERFIS_POR_FUNCAO.criar_cliente_pendente,
    semSucesso: true,
  },
  {
    funcao: 'acrescentar_solicitante',
    migracao: '20261206200000_orcamento_funcoes.sql',
    args: { p_cliente_id: ZERO, p_nome: '' },
    executam: PERFIS_POR_FUNCAO.acrescentar_solicitante,
    semSucesso: true,
  },
  {
    funcao: 'criar_externo_pendente',
    migracao: '20261206200000_orcamento_funcoes.sql',
    args: { p_nome: '', p_categoria: 'simples' },
    executam: PERFIS_POR_FUNCAO.criar_externo_pendente,
    semSucesso: true,
  },
  {
    funcao: 'marcar_enviado',
    migracao: '20261206200000_orcamento_funcoes.sql',
    args: { p_orcamento_id: ZERO }, // "Orçamento não encontrado."
    executam: PERFIS_POR_FUNCAO.marcar_enviado,
    semSucesso: true,
  },
  {
    funcao: 'arquivar_orcamento',
    migracao: '20261206200000_orcamento_funcoes.sql',
    args: { p_orcamento_id: ZERO, p_motivo: 'recusado' },
    executam: PERFIS_POR_FUNCAO.arquivar_orcamento,
    semSucesso: true,
  },
  {
    funcao: 'reabrir_orcamento',
    migracao: '20261206200000_orcamento_funcoes.sql',
    args: { p_orcamento_id: ZERO },
    executam: PERFIS_POR_FUNCAO.reabrir_orcamento,
    semSucesso: true,
  },
  {
    funcao: 'descartar_orcamento',
    migracao: '20261206200000_orcamento_funcoes.sql',
    args: { p_orcamento_id: ZERO },
    executam: PERFIS_POR_FUNCAO.descartar_orcamento,
    semSucesso: true,
  },
  {
    funcao: 'salvar_padrao_cartorio',
    migracao: '20261206200000_orcamento_funcoes.sql',
    args: { p_apostila: 0 }, // "O valor precisa ser maior que zero."
    executam: PERFIS_POR_FUNCAO.salvar_padrao_cartorio,
    semSucesso: true,
  },
  // T-59: documento final do orçamento prévio. Id inexistente: a autorização e o formato passam e a função recusa
  // "Orçamento não encontrado." na trava, antes de gravar qualquer coisa.
  {
    funcao: 'receber_documento_final',
    migracao: '20261207130000_orcamento_documento_final.sql',
    args: { p_orcamento_id: ZERO, p_dados: { id: ZERO }, p_valor_antes: null, p_valor_novo: 0 },
    executam: PERFIS_POR_FUNCAO.receber_documento_final,
    semSucesso: true,
  },
  // Só calcula a chave de um nome (sem tocar em tabela): qualquer login executa. Mesmos casos do domínio.
  {
    funcao: 'chave_de_nome',
    migracao: '20261206200000_orcamento_funcoes.sql',
    args: { p_texto: ' Maria  da Silva ' },
    executam: COM_LOGIN,
    verifica: (_perfil, v) => (v === 'maria da silva' ? null : `devolveu ${JSON.stringify(v)}`),
  },
  // T-60: só verdadeiro/falso (as políticas das tabelas do job chamam eh_executor_da_parte com o papel de quem
  // está logado). Com o id zerado, nenhuma parte nem job existe: falso para todos. job_travar não tem grant.
  {
    funcao: 'eh_executor_da_parte',
    migracao: '20261206210000_jobs.sql',
    args: { p_parte_id: ZERO },
    executam: COM_LOGIN,
    verifica: (_perfil, v) => (v === false ? null : `devolveu ${v}`),
  },
  {
    funcao: 'eh_consultor_do_job',
    migracao: '20261206210100_jobs_funcoes.sql',
    args: { p_job_id: ZERO },
    executam: COM_LOGIN,
    verifica: (_perfil, v) => (v === false ? null : `devolveu ${v}`),
  },
  // T-61: avisos. marcar_avisos_lidos com lista vazia não marca nada (devolve 0) e não grava; o desativado e o
  // visitante são recusados (42501). meus_avisos devolve só os avisos de quem chama (a leitura de outra pessoa,
  // p_pessoa_id, fica no teste de banco: o motor não manda esse argumento). avisar é só da chave de serviço: com
  // job inexistente, se alguém conseguisse chamar, ela recusaria antes de gravar. pessoas_por_perfil não tem grant.
  {
    funcao: 'marcar_avisos_lidos',
    migracao: '20261206220100_avisos_funcoes.sql',
    args: { p_ids: [] },
    executam: ['coordenacao', 'comercial', 'financeiro', 'executor'],
    verifica: (_perfil, v) => (v === 0 ? null : `devolveu ${JSON.stringify(v)}, esperava 0`),
  },
  {
    funcao: 'meus_avisos',
    migracao: '20261206220100_avisos_funcoes.sql',
    args: { p_limite: 1 },
    executam: ['coordenacao', 'comercial', 'financeiro', 'executor'],
    verifica: (perfil, v) => {
      if (!Array.isArray(v) || v.length > 1) return 'não devolveu no máximo 1 aviso'
      if (perfil === 'executor' && v.some((a) => a.valor !== null || a.moeda !== null))
        return 'o executor recebeu valor'
      return null
    },
  },
  {
    funcao: 'avisar',
    migracao: '20261206220100_avisos_funcoes.sql',
    args: { p_tipo: 'nota', p_job_id: ZERO },
    executam: NINGUEM,
    semSucesso: true,
  },
  // T-63: aprovação vira job. Quem pode vem de PERFIS_DA_APROVACAO (src/domain/job/aprovacao.ts). Ids zerados: a
  // autorização passa (coordenação e comercial) e a função recusa "Orçamento não encontrado." / "Job não
  // encontrado." (P0001) antes de gravar qualquer coisa; os demais recebem 42501. orcamento_copia não tem grant.
  {
    funcao: 'aprovar_orcamento',
    migracao: '20261230150000_aprovar_opcao_inteira.sql',
    args: { p_orcamento_id: ZERO, p_opcao_id: ZERO, p_etapas: [], p_prazo: {}, p_valor: '0.00' },
    executam: PERFIS_DA_APROVACAO.aprovar_orcamento,
    semSucesso: true,
  },
  {
    funcao: 'desfazer_aprovacao',
    migracao: '20261206230100_aprovacao_funcoes.sql',
    args: { p_job_id: ZERO },
    executam: PERFIS_DA_APROVACAO.desfazer_aprovacao,
    semSucesso: true,
  },
  {
    funcao: 'confirmar_job_criado',
    migracao: '20261206230100_aprovacao_funcoes.sql',
    args: { p_job_id: ZERO },
    executam: PERFIS_DA_APROVACAO.confirmar_job_criado,
    semSucesso: true,
  },
  {
    funcao: 'marcar_documento_final_recebido',
    migracao: '20261206230100_aprovacao_funcoes.sql',
    args: { p_job_id: ZERO },
    executam: PERFIS_DA_APROVACAO.marcar_documento_final_recebido,
    semSucesso: true,
  },
  // T-78: trabalho de cada parte. Quem pode vem de PERFIS_DO_TRABALHO (src/domain/trabalho.ts). Id zerado: a
  // autorização passa (coordenação e executor em iniciar, retomar, concluir e pausar; só a coordenação na
  // prioridade) e a função recusa
  // "Parte não encontrada." (P0001) antes de travar ou gravar qualquer coisa; os demais recebem 42501. As internas
  // (parte_para_trabalho, job_para_executor, job_em_standby…) não têm grant.
  ...['iniciar_parte', 'retomar_parte', 'concluir_parte', 'pausar_parte', 'priorizar_parte', 'tirar_prioridade'].map(
    (funcao) => ({
      funcao,
      migracao: '20261207100000_trabalho_executor.sql',
      args: { p_parte_id: ZERO },
      executam: PERFIS_DO_TRABALHO[funcao],
      semSucesso: true,
    }),
  ),
  // T-72: desmarcar e salvar as conclusões da janela do job. Só a coordenação (PERFIS_DO_TRABALHO). Ids zerados: a
  // coordenação passa da autorização e recebe "Parte não encontrada." ou "Job não encontrado." (P0001) antes de
  // gravar; os demais recebem 42501 antes de qualquer leitura. Recusas e gravações ficam em
  // scripts/testes-banco/conclusoes.sql.
  ...[
    ['reabrir_parte', { p_parte_id: ZERO }],
    [
      'salvar_conclusoes',
      {
        p_job_id: ZERO,
        p_acoes: [
          {
            parte_id: ZERO,
            acao: 'concluir',
            atualizado_em: '2000-01-03T00:00:00Z',
            palavras: null,
            palavras_arquivos: null,
          },
        ],
      },
    ],
  ].map(([funcao, args]) => ({
    funcao,
    migracao: '20261207180000_conclusoes_pela_coordenacao.sql',
    args,
    executam: PERFIS_DO_TRABALHO[funcao],
    semSucesso: true,
  })),
  // T-181: desfazer a conclusão por engano. Coordenação e executor passam da autorização (PERFIS_DO_TRABALHO); com a
  // parte zerada recebem "Parte não encontrada." (P0001) antes de gravar; comercial, financeiro, visitante e login
  // desativado recebem 42501 antes de qualquer leitura. As internas (partes_fin_juntas, parte_seguinte_ja_comecou) não
  // têm grant. Dono, janela, recusas e gravações ficam em scripts/testes-banco/desfazer-conclusao.sql.
  {
    funcao: 'desfazer_conclusao',
    migracao: '20261217100100_desfazer_conclusao.sql',
    args: { p_parte_id: ZERO },
    executam: PERFIS_DO_TRABALHO.desfazer_conclusao,
    semSucesso: true,
  },
  // T-181: o tempo que o executor tem para desfazer. Mudar: só a coordenação (PERFIS_DA_JANELA_DE_DESFAZER); 5 segundos
  // está abaixo do mínimo e recusa (P0001) antes de ler a configuração; os demais recebem 42501. Ler: coordenação e
  // executor recebem só o número (o executor não lê configuracao_empresa); os demais, 42501.
  {
    funcao: 'salvar_janela_desfazer_conclusao',
    migracao: '20261217100100_desfazer_conclusao.sql',
    args: { p_segundos: 5, p_anterior: 60 },
    executam: PERFIS_DA_JANELA_DE_DESFAZER,
    semSucesso: true,
  },
  {
    funcao: 'segundos_para_desfazer_conclusao',
    migracao: '20261217100100_desfazer_conclusao.sql',
    args: {},
    executam: PERFIS_DO_TRABALHO.desfazer_conclusao,
    verifica: (_perfil, v) =>
      Number.isInteger(v) && v >= 10 && v <= 600 ? null : `devolveu ${JSON.stringify(v)} em vez de segundos (10 a 600)`,
  },
  // T-76: pedir e desfazer correção. Só a coordenação (PERFIS_DO_TRABALHO). Ids zerados: ela passa da autorização e
  // recebe "Parte não encontrada." ou "Etapa não encontrada." (P0001) antes de gravar; os demais recebem 42501 antes
  // de qualquer leitura. A interna (criar_rodada_de_correcao) não tem grant. Recusas e gravações ficam em
  // scripts/testes-banco/correcoes.sql.
  // T-176: pedir_correcao_ao_tradutor ganhou p_partes_lidas (correção do serviço inteiro); a chamada com a parte zerada
  // continua igual (os outros argumentos têm valor padrão).
  ...[
    ['pedir_correcao_ao_tradutor', { p_parte_id: ZERO }, '20261216160000_correcao_do_servico_inteiro.sql'],
    ['desfazer_correcao', { p_etapa_id: ZERO }, '20261208150000_correcoes.sql'],
  ].map(([funcao, args, migracao]) => ({
    funcao,
    migracao,
    args,
    executam: PERFIS_DO_TRABALHO[funcao],
    semSucesso: true,
  })),
  // T-81: devolver para EDT. Coordenação e executor (PERFIS_DO_TRABALHO). Parte zerada: os dois passam da autorização e
  // recebem "Parte não encontrada." (P0001) antes de gravar; os demais recebem 42501 antes de qualquer leitura. Dono,
  // recusas e gravações ficam em scripts/testes-banco/correcoes.sql.
  {
    funcao: 'devolver_para_edt',
    migracao: '20261208170000_devolver_para_edt.sql',
    args: { p_parte_id: ZERO },
    executam: PERFIS_DO_TRABALHO.devolver_para_edt,
    semSucesso: true,
  },
  // Leitura da fila e do histórico: a de quem chama (comercial e financeiro sem parte recebem jobs vazios), com o job
  // inteiro e nenhuma chave de valor em nenhum nível. Outra pessoa (p_pessoa_id) fica no teste de banco.
  ...['minhas_tarefas', 'meu_historico'].map((funcao) => ({
    funcao,
    migracao: '20261207100100_minhas_tarefas.sql',
    args: {},
    executam: PERFIS_DO_TRABALHO[funcao],
    verifica: (_perfil, v) => {
      if (!v || typeof v !== 'object' || !Array.isArray(v.jobs)) return 'não devolveu { jobs: [...] }'
      const proibidas = chavesDeValor(v)
      return proibidas.length ? `devolveu chave de valor: ${proibidas.join(', ')}` : null
    },
  })),
  // T-124 (parte B): a fila e o histórico CORTADOS para a pessoa. Mesmos perfis de minhas_tarefas/meu_historico; além de
  // nenhuma chave de valor, nada de prazo ao cliente, pedido de compra, outras pessoas nem dados das partes, arquivos e
  // serviços dos outros (`vazamentosParaExecutor`). Os casos montados (herança, divisão, parcial) ficam em
  // scripts/testes-banco/job-do-executor.sql.
  ...[
    ['fila_do_executor', 'minhas_tarefas'],
    ['historico_do_executor', 'meu_historico'],
  ].map(([funcao, irma]) => ({
    funcao,
    migracao: '20261211120000_job_do_executor.sql',
    args: {},
    executam: PERFIS_DO_TRABALHO[irma],
    verifica: (_perfil, v) => {
      if (!v || typeof v !== 'object' || !Array.isArray(v.jobs)) return 'não devolveu { jobs: [...] }'
      const proibidas = chavesDeValor(v)
      if (proibidas.length) return `devolveu chave de valor: ${proibidas.join(', ')}`
      // A mesma conferência dos testes de unidade (src/domain/job/minhasTarefas.ts): nada que não seja da pessoa.
      const vazou = vazamentosParaExecutor(v, v.pessoa_id)
      return vazou.length ? `entregou o que não é da pessoa: ${vazou.join('; ')}` : null
    },
  })),
  // T-124 (parte B): um job no recorte da pessoa. Job zerado: a coordenação passa da autorização e recebe "Job não
  // encontrado." (P0001); os demais não têm parte nele e recebem 42501 (sem saber se o job existe).
  {
    funcao: 'job_do_executor',
    migracao: '20261211120000_job_do_executor.sql',
    args: { p_job_id: ZERO },
    executam: C,
  },
  // T-66: registro do Word/PDF gerado. Orçamento zerado: a autorização passa (coordenação e comercial) e a função
  // recusa "Orçamento não encontrado." (P0001) antes de gravar; os demais recebem 42501. O número errado, o número
  // legado e o registro aceito ficam no teste de banco (scripts/testes-banco/documentos.sql, desfeito no fim).
  {
    funcao: 'registrar_documento_orcamento',
    migracao: '20261207120000_modelos_word.sql',
    args: {
      p_orcamento_id: ZERO,
      p_tipo: 'docx',
      p_modelo: 'padrao',
      p_numero_impresso: '0',
      p_nome_arquivo: 'teste-rls.docx',
    },
    executam: ['coordenacao', 'comercial'],
    semSucesso: true,
  },
  // T-70: gravação da alocação; a T-71 (parte B) a recriou com p_divisoes (partes e parciais). Quem pode vem de
  // PERFIS_DA_ALOCACAO (src/domain/job/alocacao.ts). Job zerado: a coordenação passa da autorização e recebe "Job não
  // encontrado." (P0001) na trava, antes de gravar; os demais recebem 42501 antes de qualquer leitura. Recusas e
  // gravações ficam em scripts/testes-banco/alocacao.sql.
  {
    funcao: 'salvar_alocacao',
    migracao: '20261207190000_salvar_alocacao_partes.sql',
    args: { p_job_id: ZERO },
    executam: PERFIS_DA_ALOCACAO,
    semSucesso: true,
  },
  // T-73: stand by. Quem pode vem de PERFIS_DO_STANDBY (src/domain/job/standby.ts). Ids zerados: a coordenação passa
  // da autorização e recebe "Job não encontrado." ou "Stand by não encontrado." (P0001) antes de gravar; os demais
  // recebem 42501 antes de qualquer leitura. Recusas e gravações ficam em scripts/testes-banco/standby.sql.
  ...[
    ['entrar_standby', { p_job_id: ZERO, p_motivo: 'teste de permissão' }],
    [
      'prorrogar_standby',
      { p_periodo_id: ZERO, p_hoje: '2000-01-03', p_dias: 1, p_prazo_de: '2000-01-03', p_prazo_para: '2000-01-04' },
    ],
    [
      'sair_standby',
      {
        p_periodo_id: ZERO,
        p_hoje: '2000-01-03',
        p_dias_uteis: 0,
        p_job: { prazo_de: null, prazo_para: null, prazo_cliente_de: null, prazo_cliente_para: null },
      },
    ],
  ].map(([funcao, args]) => ({
    funcao,
    migracao: '20261207160000_standby.sql',
    args,
    executam: PERFIS_DO_STANDBY,
    semSucesso: true,
  })),
  // T-74 B: prazos do job. Quem pode vem de PERFIS_DO_PRAZO (src/domain/job/prazos.ts): coordenação pede e cancela o
  // pedido; comercial altera o prazo ao cliente e o de entrega e responde ao pedido; os dois prorrogam. Ids zerados: quem pode passa
  // da autorização e recebe "Job não encontrado." ou "Pedido não encontrado." (P0001) antes de gravar; os demais
  // recebem 42501 antes de qualquer leitura (coordenação nas do comercial e o contrário, financeiro, executor e login
  // desativado em todas). Recusas e gravações ficam em scripts/testes-banco/prazos.sql.
  ...[
    [
      'solicitar_prazo_cliente',
      { p_job_id: ZERO, p_de: '2000-01-03', p_para: '2000-01-04', p_motivo: 'teste de permissão' },
      PERFIS_DO_PRAZO.pedir,
    ],
    [
      // T-161: a coordenação também pede a mudança do prazo de entrega (o comercial autoriza pelo mesmo responder_prazo_cliente).
      'solicitar_prazo_entrega',
      { p_job_id: ZERO, p_de: '2000-01-03', p_para: '2000-01-04', p_motivo: 'teste de permissão' },
      PERFIS_DO_PRAZO.pedir,
      '20261211190000_pedido_prazo_entrega.sql',
    ],
    [
      'alterar_prazo_cliente',
      { p_job_id: ZERO, p_de: '2000-01-03', p_para: '2000-01-04', p_motivo: 'teste de permissão' },
      PERFIS_DO_PRAZO.clienteDireto,
    ],
    [
      'alterar_prazo_entrega',
      { p_job_id: ZERO, p_de: '2000-01-03', p_para: '2000-01-04', p_motivo: 'teste de permissão' },
      PERFIS_DO_PRAZO.entrega,
      '20261211160000_prazo_entrega_direto.sql',
    ],
    [
      'responder_prazo_cliente',
      { p_pedido_id: ZERO, p_autorizar: true, p_motivo_resposta: null },
      PERFIS_DO_PRAZO.responder,
    ],
    ['cancelar_pedido_prazo', { p_pedido_id: ZERO }, PERFIS_DO_PRAZO.pedir],
    [
      'prorrogar_prazos',
      {
        p_job_id: ZERO,
        p_dias: 1,
        p_entrega_de: '2000-01-03',
        p_entrega_para: '2000-01-04',
        p_cliente_de: '2000-01-03',
        p_cliente_para: '2000-01-04',
      },
      PERFIS_DO_PRAZO.prorrogar,
    ],
  ].map(([funcao, args, executam, migracao]) => ({
    funcao,
    migracao: migracao ?? '20261210150000_prazos.sql',
    args,
    executam,
    semSucesso: true,
  })),
  // T-75: TJ do job. Só a coordenação, que com o job inexistente passa da autorização e recebe "Job não encontrado."
  // (P0001) antes de gravar. Recusas e gravações ficam em scripts/testes-banco/tj.sql.
  {
    funcao: 'salvar_tj',
    migracao: '20261208120000_tj.sql',
    args: { p_job_id: ZERO, p_blocos: [{ item_id: ZERO, destino_id: ZERO, esperado: [], tjs: [] }] },
    executam: C,
    semSucesso: true,
  },
  // T-80: aviso "disponível para você". Coordenação e executor; com o job inexistente os dois passam da autorização e
  // recebem "Job não encontrado." (P0001) antes de gravar; os demais recebem 42501 antes de qualquer leitura. Executor
  // sem parte no job, recusas e gravações ficam em scripts/testes-banco/disponiveis.sql.
  {
    funcao: 'registrar_disponiveis',
    migracao: '20261208160000_registrar_disponiveis.sql',
    args: { p_job_id: ZERO, p_itens: [] },
    executam: ['coordenacao', 'executor'],
    semSucesso: true,
  },
  // T-84: marcar disponível, liberar e reabrir o job. Quem pode vem de PERFIS_DA_LIBERACAO (src/domain/job/
  // liberacao.ts). Job zerado: quem pode passa da autorização e recebe "Job não encontrado." (P0001) antes de gravar;
  // os demais recebem 42501 antes de qualquer leitura. "Coordenação só nos jobs dela", recusas e gravações ficam em
  // scripts/testes-banco/liberacao.sql.
  ...['marcar_disponivel_para_liberar', 'liberar_job', 'reabrir_job'].map((funcao) => ({
    funcao,
    migracao: '20261208180000_liberacao.sql',
    args: { p_job_id: ZERO },
    executam: PERFIS_DA_LIBERACAO[funcao],
    semSucesso: true,
  })),
  // T-77: cancelar o job. Quem pode vem de PERFIS_DO_CANCELAMENTO (src/domain/job/cancelamento.ts). Job zerado: quem pode
  // passa da autorização e recebe "Job não encontrado." (P0001) antes de gravar; os demais recebem 42501 antes de qualquer
  // leitura. Recusas e gravações ficam em scripts/testes-banco/cancelamento.sql.
  {
    funcao: 'cancelar_job',
    migracao: '20261211220200_cancelar_job_so_comercial.sql',
    args: { p_job_id: ZERO },
    executam: PERFIS_DO_CANCELAMENTO,
    semSucesso: true,
  },
  // T-164: marcar a ausência (de/até) de qualquer funcionário. Quem pode vem de PERFIS_DA_AUSENCIA (src/domain/ausencia.ts).
  // Pessoa zerada e período válido: a coordenação passa da autorização e recebe "Pessoa não encontrada." (P0001) antes
  // de gravar; os demais recebem 42501. Recusas e gravações ficam em scripts/testes-banco/liberacao.sql.
  {
    funcao: 'definir_ausencia',
    migracao: '20261211220000_ausencia_por_periodo.sql',
    args: { p_pessoa_id: ZERO, p_de: '2099-01-01', p_ate: '2099-01-02' },
    executam: PERFIS_DA_AUSENCIA,
    semSucesso: true,
  },
  // T-162 B3: mudança no pedido depois de aprovado (ler a estrutura do job, guardar e descartar a mudança). Quem pode vem
  // de PERFIS_DA_MUDANCA (src/domain/job/mudanca.ts). Job ou mudança zerados: quem pode passa da autorização e recebe
  // "Job não encontrado." ou "Mudança não encontrada." (P0001) antes de gravar; os demais recebem 42501 antes de
  // qualquer leitura. Recusas e gravações ficam em scripts/testes-banco/mudanca-do-job.sql.
  {
    funcao: 'estrutura_do_job_para_mudanca',
    migracao: '20261214140000_mudanca_do_job_guardar.sql',
    args: { p_job_id: ZERO },
    executam: PERFIS_DA_MUDANCA,
    semSucesso: true,
  },
  {
    funcao: 'guardar_mudanca_do_job',
    migracao: '20261214140000_mudanca_do_job_guardar.sql',
    args: { p_job_id: ZERO, p_proposta: {}, p_valor_para: 0, p_orcamento_versao: '2099-01-01T00:00:00Z' },
    executam: PERFIS_DA_MUDANCA,
    semSucesso: true,
  },
  {
    funcao: 'descartar_mudanca_do_job',
    migracao: '20261214140000_mudanca_do_job_guardar.sql',
    args: { p_mudanca_id: ZERO, p_atualizado_em: '2099-01-01T00:00:00Z' },
    executam: PERFIS_DA_MUDANCA,
    semSucesso: true,
  },
  // T-162 B4: tirar do job. Alvo e job zerados: quem pode recebe "Job não encontrado." (P0001) antes de gravar.
  {
    funcao: 'retirar_do_job',
    migracao: '20261230230000_valor_novo_do_fornecedor.sql',
    args: {
      p_job_id: ZERO,
      p_alvos: [{ alvo: 'item', id: ZERO }],
      p_pedido: {},
      p_valor_para: 0,
      p_motivo: null,
      p_orcamento_versao: '2099-01-01T00:00:00Z',
    },
    executam: PERFIS_DA_MUDANCA,
    semSucesso: true,
  },
  // T-196 C: "O valor continua o mesmo". Pendência zerada: quem pode recebe "Pendência não encontrada." (P0001) antes de
  // gravar; os demais, 42501 antes de qualquer leitura. Gravações em scripts/testes-banco/mudanca-do-job.sql (seção 18).
  {
    funcao: 'confirmar_valor_do_fornecedor',
    migracao: '20261230230000_valor_novo_do_fornecedor.sql',
    args: { p_pendencia_id: ZERO },
    executam: PERFIS_DA_MUDANCA,
    semSucesso: true,
  },
  // T-162 B5: "Cliente aprovou". Mudança zerada: quem pode recebe "Mudança não encontrada." (P0001) antes de gravar; os
  // demais, 42501 antes de qualquer leitura. Recusas e gravações em scripts/testes-banco/mudanca-do-job.sql (seção 12).
  {
    funcao: 'aprovar_mudanca_do_job',
    migracao: '20261215010000_aprovar_mudanca_do_job.sql',
    args: { p_mudanca_id: ZERO, p_etapas: [], p_valor_novo: 0, p_mudanca_versao: '2099-01-01T00:00:00Z' },
    executam: PERFIS_DA_MUDANCA,
    semSucesso: true,
  },
  // T-162 B5 (revisão, pergunta 1): manter o valor. Só a coordenação (PERFIS_QUE_MANTEM_O_VALOR); mudança zerada: ela
  // recebe "Mudança não encontrada." (P0001) antes de gravar; os demais, 42501 antes de qualquer leitura.
  {
    funcao: 'manter_valor_da_mudanca',
    migracao: '20261215020000_cliente_aprovou_correcoes.sql',
    args: { p_mudanca_id: ZERO, p_motivo: 'teste de permissão', p_mudanca_versao: '2099-01-01T00:00:00Z' },
    executam: PERFIS_QUE_MANTEM_O_VALOR,
    semSucesso: true,
  },
  // T-85: custo informado à mão. Quem pode vem de PERFIS_DO_CUSTO (src/domain/custos.ts). Parte zerada: quem pode passa
  // da autorização e recebe "Parte não encontrada." (P0001) antes de gravar; os demais recebem 42501 antes de qualquer
  // leitura. Recusas e gravações ficam em scripts/testes-banco/custos.sql.
  {
    funcao: 'informar_custo',
    migracao: '20261209100000_custos_funcoes.sql',
    args: { p_parte_id: ZERO, p_valor: 1, p_moeda: 'BRL' },
    executam: PERFIS_DO_CUSTO,
    semSucesso: true,
  },
  {
    funcao: 'limpar_custo_manual',
    migracao: '20261209100000_custos_funcoes.sql',
    args: { p_parte_id: ZERO, p_valor_calculado: 1 },
    executam: PERFIS_DO_CUSTO,
    semSucesso: true,
  },
  // T-86: emissão da nota ou invoice, pendência de faturamento, estorno e PDF da nota. Quem emite, registra pendência e
  // anexa o PDF vem de PERFIS_DA_EMISSAO (src/domain/faturamento.ts); quem estorna, de PERFIS_DO_ESTORNO
  // (src/domain/estorno.ts). Job ou nota zerados: quem pode passa da autorização e recebe "Job não encontrado." ou "Nota
  // não encontrada." (P0001) antes de gravar; os demais recebem 42501 antes de qualquer leitura. Recusas e gravações
  // ficam em scripts/testes-banco/faturamento.sql.
  {
    funcao: 'registrar_emissao',
    migracao: '20261210110000_cobranca_parcelas.sql', // recriada com p_parcela_numero (T-83 B2)
    args: { p_job_ids: [ZERO], p_tipo: 'nf', p_numero: 'TESTE-RLS', p_emissao: '2000-01-03', p_parcela_numero: 1 },
    executam: PERFIS_DA_EMISSAO,
    semSucesso: true,
  },
  {
    funcao: 'registrar_pendencia',
    migracao: '20261209110000_faturamento_funcoes.sql',
    args: { p_job_ids: [ZERO], p_tipo: 'pc' },
    executam: PERFIS_DA_EMISSAO,
    semSucesso: true,
  },
  {
    funcao: 'resolver_pendencia',
    migracao: '20261209110000_faturamento_funcoes.sql',
    args: { p_job_ids: [ZERO] },
    executam: PERFIS_DA_EMISSAO,
    semSucesso: true,
  },
  {
    funcao: 'anexar_pdf_nota',
    migracao: '20261209110000_faturamento_funcoes.sql',
    args: { p_nota_id: ZERO, p_pdf_path: '2000/teste-rls.pdf' },
    executam: PERFIS_DA_EMISSAO,
    semSucesso: true,
  },
  {
    funcao: 'estornar_nota',
    migracao: '20261209110000_faturamento_funcoes.sql',
    args: { p_nota_id: ZERO, p_motivo: 'teste de permissão' },
    executam: PERFIS_DO_ESTORNO,
    semSucesso: true,
  },
  // T-87: recebimento do cliente e estorno. Quem pode vem de PERFIS_DO_RECEBIMENTO (src/domain/recebimentos.ts). Job ou
  // recebimento zerados: quem pode passa da autorização e recebe "Job não encontrado." ou "Recebimento não encontrado."
  // (P0001) antes de gravar; os demais recebem 42501 antes de qualquer leitura. Recusas e gravações ficam em
  // scripts/testes-banco/recebimentos.sql.
  {
    funcao: 'registrar_recebimentos',
    migracao: '20261209150000_recebimentos_funcoes.sql',
    args: { p_itens: [{ job_id: ZERO, valor: 1 }], p_data: '2000-01-03', p_forma: 'boleto' },
    executam: PERFIS_DO_RECEBIMENTO,
    semSucesso: true,
  },
  {
    funcao: 'estornar_recebimento',
    migracao: '20261209150000_recebimentos_funcoes.sql',
    args: { p_id: ZERO, p_motivo: 'teste de permissão' },
    executam: PERFIS_DO_RECEBIMENTO,
    semSucesso: true,
  },
  // T-89 B: pagamento a fornecedor externo e estorno. Quem pode vem de PERFIS_DO_A_PAGAR (src/domain/contasAPagar.ts).
  // Fornecedor ou pagamento zerados: quem pode passa da autorização e recebe "Fornecedor não encontrado." ou "Pagamento
  // não encontrado." (P0001) antes de gravar; os demais recebem 42501 antes de qualquer leitura. Recusas e gravações
  // ficam em scripts/testes-banco/pagamentos-fornecedores.sql.
  {
    funcao: 'registrar_pagamento_fornecedor',
    migracao: '20261209180000_pagamentos_fornecedores_funcoes.sql',
    args: { p_fornecedor_id: ZERO, p_data: '2000-01-03', p_custos: [{ parte_id: ZERO, valor: 1 }] },
    executam: PERFIS_DO_A_PAGAR,
    semSucesso: true,
  },
  {
    funcao: 'estornar_pagamento_fornecedor',
    migracao: '20261209180000_pagamentos_fornecedores_funcoes.sql',
    args: { p_id: ZERO, p_motivo: 'teste de permissão' },
    executam: PERFIS_DO_A_PAGAR,
    semSucesso: true,
  },
  // T-169 C: o consultor marca que o cliente aprovou o trabalho do tradutor "mediante aprovação". Quem pode vem de
  // PERFIS_DA_APROVACAO_DO_PAGAMENTO (src/domain/pagamentoFornecedor.ts): coordenação e comercial. Parte zerada: quem
  // pode recebe "Parte não encontrada." (P0001) antes de gravar; financeiro, executor, desativado e visitante, 42501.
  // Recusas e gravações ficam em scripts/testes-banco/aprovacao-do-pagamento.sql.
  {
    funcao: 'marcar_aprovacao_pagamento',
    migracao: '20261216150000_aprovacao_do_pagamento.sql',
    args: { p_parte_ids: [ZERO], p_aprovada: true },
    executam: PERFIS_DA_APROVACAO_DO_PAGAMENTO,
    semSucesso: true,
  },
  // T-83 B2: base do vencimento e parcelas do job. Quem pode vem de PERFIS_DA_COBRANCA (src/domain/parcelas.ts). Job
  // zerado: quem pode passa da autorização e recebe "Job não encontrado." (P0001) antes de gravar; os demais recebem
  // 42501 antes de qualquer leitura. Recusas e gravações ficam em scripts/testes-banco/cobranca.sql.
  {
    funcao: 'salvar_cobranca_job',
    migracao: '20261210130000_financeiro_do_job.sql',
    args: { p_job_id: ZERO, p_vencimento_base: 'entrega', p_parcelas: [], p_versao_esperada: '|' },
    executam: PERFIS_DA_COBRANCA,
    semSucesso: true,
  },
  // T-88 B: previsão, pedido de compra, nota individual/mensal, informações para o financeiro e comprovante do cliente
  // (sem imposto desde a T-168). Quem pode vem de PERFIS_DO_FINANCEIRO_DO_JOB (src/domain/financeiroDoJob.ts). Job
  // zerado: quem pode recebe "Job não encontrado." (P0001) antes de gravar; os demais, 42501. Recusas e gravações ficam
  // em scripts/testes-banco/financeiro-do-job.sql.
  {
    funcao: 'salvar_financeiro_job',
    migracao: '20261214200000_imposto_padrao_fixo.sql',
    args: {
      p_job_id: ZERO,
      p_previsao_recebimento: null,
      p_pedido_compra: null,
      p_faturamento_mensal: null,
      p_obs_faturamento: null,
      p_comprovante_path: null,
    },
    executam: PERFIS_DO_FINANCEIRO_DO_JOB,
    semSucesso: true,
  },
  // T-168 parte 2: o imposto padrão (o de todo job). Quem pode vem de PERFIS_DO_IMPOSTO_PADRAO
  // (src/domain/configuracao.ts). 101% recusa "O imposto vai de 0 a 100." (P0001) antes de ler a configuração; os demais
  // perfis recebem 42501 antes. Recusas, versão e gravação ficam em scripts/testes-banco/imposto-padrao.sql.
  {
    funcao: 'salvar_imposto_padrao',
    migracao: '20261214200000_imposto_padrao_fixo.sql',
    args: { p_pct: 101, p_pct_anterior: 18 },
    executam: PERFIS_DO_IMPOSTO_PADRAO,
    semSucesso: true,
  },
  // T-168 parte 3: baixa sem nota (só o financeiro) e o estorno dela (coordenação e financeiro). Quem pode vem de
  // src/domain/baixaSemNota.ts. Job ou baixa zerados: quem pode passa da autorização e recebe "Job não encontrado." ou
  // "Baixa sem nota não encontrada." (P0001) antes de gravar; os demais, 42501 antes de qualquer leitura. Recusas,
  // gravação e estorno ficam em scripts/testes-banco/baixa-sem-nota.sql.
  {
    funcao: 'dar_baixa_sem_nota',
    migracao: '20261214230000_baixa_sem_nota.sql',
    args: { p_job_id: ZERO, p_data: '2000-01-03', p_forma: 'boleto', p_motivo: 'teste de permissão' },
    executam: PERFIS_DA_BAIXA_SEM_NOTA,
    semSucesso: true,
  },
  {
    funcao: 'estornar_baixa_sem_nota',
    migracao: '20261214230000_baixa_sem_nota.sql',
    args: { p_id: ZERO, p_motivo: 'teste de permissão' },
    executam: PERFIS_DO_ESTORNO_DA_BAIXA,
    semSucesso: true,
  },
  // T-120 B: trabalho sem cobrança. Quem pode vem de PERFIS_QUE_CRIAM_SEM_COBRANCA (src/domain/job/semCobranca.ts).
  // Job zerado: coordenação e comercial passam da autorização e recebem "Job não encontrado." (P0001) antes de gravar;
  // os demais, 42501. Cópia, número e recusas ficam em scripts/testes-banco/sem_cobranca.sql.
  {
    funcao: 'criar_orcamento_sem_cobranca',
    migracao: '20261210140000_trabalho_sem_cobranca.sql',
    args: { p_job_original_id: ZERO, p_itens: [ZERO] },
    executam: PERFIS_QUE_CRIAM_SEM_COBRANCA,
    semSucesso: true,
  },
  // T-125 B: leitura (não grava) das partes de fornecedores externos para o custo. Só coordenação e financeiro; os demais
  // recebem 42501 antes de qualquer leitura. A chamada de teste leva lista vazia (devolve 0 linhas) e a verificação
  // confere que o resultado é uma lista vazia. Conteúdo, colunas e limite de 200 ficam em
  // scripts/testes-banco/partes-dos-custos.sql.
  {
    funcao: 'partes_externas_dos_jobs',
    migracao: '20261211100200_partes_dos_custos_vivas.sql',
    args: { p_job_ids: [] },
    executam: ['coordenacao', 'financeiro'],
    verifica: (_perfil, v) => (Array.isArray(v) && v.length === 0 ? null : 'não devolveu lista vazia para lista vazia'),
  },
  // T-125 B: leitura (não grava) dos destinos com etapa viva, para o custo não tratar destino só de interno como
  // "serviço sem etapa". Mesmas regras de acesso e a mesma chamada de teste da função anterior.
  {
    funcao: 'destinos_com_etapas_dos_jobs',
    migracao: '20261211100200_partes_dos_custos_vivas.sql',
    args: { p_job_ids: [] },
    executam: ['coordenacao', 'financeiro'],
    verifica: (_perfil, v) => (Array.isArray(v) && v.length === 0 ? null : 'não devolveu lista vazia para lista vazia'),
  },
  // T-10 B: registro de falha. Qualquer pessoa ativa executa; a chamada de teste leva mensagem vazia: passa da
  // autorização e a função recusa o dado (P0001) antes de gravar. Sem login ou com acesso desativado: 42501.
  {
    funcao: 'registrar_erro',
    migracao: '20261209170000_erros_sistema.sql',
    args: { p_origem: 'tela', p_rota: '/teste-rls', p_mensagem: '' },
    executam: ['coordenacao', 'comercial', 'financeiro', 'executor'],
    semSucesso: true,
  },
  // T-103: registro do download da tela Exportar dados. Coordenação e financeiro passam da autorização; a chamada de
  // teste leva o conjunto vazio e a função recusa o dado (P0001) antes de gravar. Comercial, executor e visitante: 42501.
  {
    funcao: 'registrar_exportacao',
    migracao: '20261216180000_exportacoes.sql',
    args: { p_conjunto: '', p_linhas: 0 },
    executam: ['coordenacao', 'financeiro'],
    semSucesso: true,
  },
  // T-141: fila dos testes do CI. Só a coordenação (o login de teste) chama. A chamada de teste leva a identificação
  // vazia: quem é da coordenação passa da autorização e a função recusa o dado (P0001) antes de gravar; os demais
  // recebem 42501. Quem espera, entra e sai de verdade é testado em scripts/testes-banco/fila-ci.sql.
  {
    funcao: 'ci_fila_vez',
    migracao: '20261209190000_fila_ci.sql',
    args: { p_execucao: '' },
    executam: C,
    semSucesso: true,
  },
  {
    funcao: 'ci_fila_sair',
    migracao: '20261209190000_fila_ci.sql',
    args: { p_execucao: '' },
    executam: C,
    semSucesso: true,
  },
  {
    funcao: 'login_registrar_senha',
    migracao: '20261206170100_logins_senha.sql',
    args: { p_autor: ZERO, p_pessoa: ZERO },
    executam: NINGUEM,
    semSucesso: true,
  },
  // T-152 C1/C2 e C4: só a Edge Function `logins` (chave de serviço) chama; nenhum perfil logado executa.
  {
    funcao: 'login_avisar_senha_redefinida',
    migracao: '20261218120100_senha_trocada.sql',
    args: { p_autor: ZERO, p_pessoa: ZERO },
    executam: NINGUEM,
    semSucesso: true,
  },
  {
    funcao: 'login_registrar_propria_senha',
    migracao: '20261218120100_senha_trocada.sql',
    args: { p_pessoa: ZERO },
    executam: NINGUEM,
    semSucesso: true,
  },
  // T-182 (Parte 1): quem é admin. Todo login executa e recebe só verdadeiro/falso; nenhum login rls.* é admin (nem a
  // coordenação de teste), então é falso para todos. O desativado também executa e recebe falso.
  {
    funcao: 'eh_admin',
    migracao: '20261221100100_admin_e_email_login.sql',
    args: {},
    executam: COM_LOGIN,
    verifica: (perfil, v) => (v === false ? null : `devolveu ${v} para ${perfil}`),
  },
  // T-199: perfil ou admin. Interna das funções que o admin também pode chamar: nenhum login executa direto. O admin não
  // tem login de teste: as ações dele ficam em scripts/testes-banco/admin-acesso-total.sql, e os casos das seis funções
  // (liberar, cancelar, prazos, baixa sem nota) seguem provando que a coordenação sem a marca é recusada.
  {
    funcao: 'tem_perfil_ou_admin',
    migracao: '20261230270000_admin_acesso_total.sql',
    args: { perfis: '{coordenacao,comercial,financeiro,executor}' },
    executam: NINGUEM,
    semSucesso: true,
  },
  // T-182 (Parte 1): marca de admin e e-mail de recuperação. Só a Edge Function `logins` (chave de serviço) e o comando
  // de suporte do desenvolvedor chamam; nenhum perfil logado executa. Recusas e gravações em
  // scripts/testes-banco/admin-e-email.sql.
  ...[
    ['login_admin_valido', { p_autor: ZERO }],
    ['login_definir_admin', { p_autor: ZERO, p_pessoa: ZERO, p_admin: true }],
    ['login_definir_email', { p_autor: ZERO, p_pessoa: ZERO, p_email: 'x' }],
    ['suporte_definir_admin', { p_pessoa: ZERO, p_admin: true }],
  ].map(([funcao, args]) => ({
    funcao,
    migracao: '20261221100100_admin_e_email_login.sql',
    args,
    executam: NINGUEM,
    semSucesso: true,
  })),
]

/** Funções executáveis que não precisam de caso, com o motivo (vazio hoje). */
export const FUNCOES_ISENTAS = {}
