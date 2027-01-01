// Jobs de teste (T-60, Plano §10): os 10 casos de borda do banco do job, o job 111 de "Meus serviços" (T-79), o job
// 112 em stand by (T-73), os jobs 113 e 114 do TJ (T-75) e o job 115 dos prazos (T-74), sobre os orçamentos ORCAMENTOS_DE_JOBS (fixtures/orcamentos.mjs). Nada real: pessoas,
// clientes e orçamentos são os de teste. Referências simbólicas,
// resolvidas pelo bloco:
//   orcamento: 'orc-jNN'                        → orçamento de teste (id_legado 'teste:orc-jNN')
//   opcao/item/destino/arquivo: 'o1','i1','d1','a1' → ids fixos daquele orçamento (UUID v5, como o bloco orcamentos)
//   'pessoa:<chave>'                            → pessoa de teste (equipe ou externo)
//   etapa/parcial: chave local ('e1', 'pc1')    → id fixo do job
// Números baixos (101+), longe da numeração real (D11). Instantes em UTC: 12:00 em São Paulo = 15:00Z.

const COORD = 'pessoa:eq-01'
/** A pessoa do login `teste.executor`. */
const EXECUTOR = 'pessoa:eq-07'

/** Dia útil (segunda a sexta) de São Paulo a `n` dias úteis de hoje, sem contar feriados (só para os dados de teste). */
function emDiasUteis(n) {
  const dia = new Date(`${emDias(0)}T12:00:00Z`)
  for (let feitos = 0; feitos < n; ) {
    dia.setUTCDate(dia.getUTCDate() + 1)
    if (dia.getUTCDay() !== 0 && dia.getUTCDay() !== 6) feitos++
  }
  return dia.toISOString().slice(0, 10)
}

/** Data de São Paulo a `n` dias de hoje: semear de novo traz os prazos do job 111 para a data atual. */
function emDias(n) {
  const hoje = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date())
  const [ano, mes, dia] = hoje.split('-').map(Number)
  return new Date(Date.UTC(ano, mes - 1, dia + n, 12)).toISOString().slice(0, 10)
}

function job(chave, numero, orcamento, p = {}) {
  return {
    chave,
    numero,
    orcamento,
    opcao: 'o1',
    aprovado_em: '2026-12-02T13:00:00Z',
    aprovado_por: COORD,
    prazo_tipo: 'data',
    prazo: '2026-12-18',
    prazo_hora: null,
    prazo_cliente: null,
    arquivos_renomeados: false,
    pasta_transferida: false,
    pronto_em: null,
    pronto_por: null,
    liberado_em: null,
    liberado_por: null,
    cancelado_em: null,
    motivo_cancelamento: null,
    /** { em, por }: a aprovação foi desfeita (número volta a nulo, etapas desfeitas). */
    desfeita: null,
    parciais: [],
    etapas: [],
    /** Períodos de stand by (fim nulo = parado) e as linhas do registro de prazo (T-73). */
    standby: [],
    prazoHistorico: [],
    /** Números de TJ (T-75): um por arquivo do item e destino. */
    tjs: [],
    /** Job de teste dos prazos (T-74): ao semear de novo, o pedido de mudança que ficou pendente é encerrado. */
    encerrarPedidos: false,
    /**
     * Mudanças no pedido depois de aprovado (T-162), com o que saiu do job em `retiradas` e, em
     * `valoresPendentes`, o valor do fornecedor que ficou provisório (T-196). Valores em texto decimal.
     * Linhas imutáveis no banco: semear de novo não as reescreve.
     */
    mudancas: [],
    ...p,
  }
}

function etapa(chave, ordem, etapaCod, p = {}) {
  return {
    chave,
    ordem,
    etapa_cod: etapaCod,
    item: 'i1',
    destino: 'd1',
    cadeia: 1,
    revisao_paralela: false,
    revisor_finaliza: false,
    com_erros: false,
    rodada: 1,
    origem: 'gerada',
    correcao_de: null,
    removida_em: null,
    partes: [parte()],
    ...p,
  }
}

function parte(p = {}) {
  return {
    numero: 1,
    executor: null,
    prazo: null,
    prazo_hora: null,
    palavras: null,
    palavras_contadas: null,
    documentos: null,
    priorizada_em: null,
    iniciada_em: null,
    pausada: false,
    concluida_em: null,
    concluida_por: null,
    parcial: null,
    /** Ids locais dos arquivos do item (vazio = etapa sem divisão). */
    arquivos: [],
    /** { a1: 400 }: palavras informadas por arquivo ao concluir. */
    palavrasPorArquivo: {},
    /** [{ tipo, em, por? }]; sem `por`, o executor da parte. */
    eventos: [],
    ...p,
  }
}

function tj(ordem, numero, p = {}) {
  return {
    item: 'i1',
    destino: 'd1',
    ordem,
    numero,
    livro: 'A-2026',
    juramentado: 'pessoa:ext-02',
    folha_inicial: null,
    folha_final: null,
    ...p,
  }
}

/** Parte concluída por `executor` entre `de` e `ate`, com os eventos iniciar e concluir. */
const feita = (executor, de, ate, p = {}) =>
  parte({
    executor,
    iniciada_em: de,
    concluida_em: ate,
    concluida_por: executor,
    eventos: [
      { tipo: 'iniciar', em: de },
      { tipo: 'concluir', em: ate },
    ],
    ...p,
  })

/** Parte iniciada por `executor` e ainda aberta. */
const andando = (executor, p = {}) =>
  parte({
    executor,
    iniciada_em: '2026-12-05T13:30:00Z',
    eventos: [{ tipo: 'iniciar', em: '2026-12-05T13:30:00Z' }],
    ...p,
  })

export const JOBS = [
  // 1. Simples com 2 destinos: preparação uma vez (sem destino), TRD/REV/FIN por destino; o 2º destino sem
  //    executor (ALC); a preparação concluída.
  job('job-01', 101, 'orc-j01', {
    etapas: [
      etapa('e1', 1, 'PR SIM', {
        destino: null,
        partes: [feita('pessoa:eq-05', '2026-12-03T12:00:00Z', '2026-12-03T14:00:00Z')],
      }),
      etapa('e2', 2, 'TRD', { partes: [parte({ executor: 'pessoa:eq-07', prazo: '2026-12-10', palavras: 1200 })] }),
      etapa('e3', 3, 'REV', { partes: [parte({ executor: 'pessoa:eq-08', prazo: '2026-12-11' })] }),
      etapa('e4', 4, 'FIN', { partes: [parte({ executor: 'pessoa:eq-07', prazo: '2026-12-11' })] }),
      etapa('e5', 5, 'TRD', { destino: 'd2' }),
      etapa('e6', 6, 'REV', { destino: 'd2' }),
      etapa('e7', 7, 'FIN', { destino: 'd2' }),
    ],
  }),

  // 2. Juramentada de cliente do exterior (em R$): PR JUR concluída com palavras por arquivo; TRD dividida por arquivo entre interno e
  //    externo (iniciada, pausada, priorizada); REV com finalização; ASS do juramentado.
  job('job-02', 102, 'orc-j02', {
    prazo_tipo: 'fatal',
    prazo: '2026-12-16',
    prazo_hora: '18:00',
    prazo_cliente: '2026-12-17',
    arquivos_renomeados: true,
    etapas: [
      etapa('e1', 1, 'PR JUR', {
        destino: null,
        partes: [
          feita('pessoa:eq-06', '2026-12-03T12:00:00Z', '2026-12-03T18:30:00Z', {
            palavras_contadas: 1250,
            documentos: 3,
            palavrasPorArquivo: { a1: 300, a2: 550, a3: 400 },
          }),
        ],
      }),
      etapa('e2', 2, 'TRD', {
        partes: [
          parte({
            numero: 1,
            executor: 'pessoa:eq-07',
            arquivos: ['a1'],
            prazo: '2026-12-09',
            palavras: 300,
            iniciada_em: '2026-12-04T12:10:00Z',
            eventos: [{ tipo: 'iniciar', em: '2026-12-04T12:10:00Z' }],
          }),
          parte({
            numero: 2,
            executor: 'pessoa:ext-02',
            arquivos: ['a2'],
            prazo: '2026-12-10',
            prazo_hora: '12:00',
            palavras: 550,
            iniciada_em: '2026-12-04T13:00:00Z',
            pausada: true,
            eventos: [
              { tipo: 'iniciar', em: '2026-12-04T13:00:00Z' },
              { tipo: 'pausar', em: '2026-12-04T16:45:00Z' },
            ],
          }),
          parte({
            numero: 3,
            executor: 'pessoa:eq-08',
            arquivos: ['a3'],
            prazo: '2026-12-09',
            palavras: 400,
            priorizada_em: '2026-12-04T11:00:00Z',
          }),
        ],
      }),
      etapa('e3', 3, 'REV', {
        revisor_finaliza: true,
        partes: [parte({ executor: 'pessoa:eq-08', prazo: '2026-12-14' })],
      }),
      etapa('e4', 4, 'ASS', { partes: [parte({ executor: 'pessoa:ext-02', prazo: '2026-12-15' })] }),
    ],
  }),

  // 3. Parciais PC1 e PC2 do mesmo arquivo, replicadas na REV.
  job('job-03', 103, 'orc-j03', {
    parciais: [
      { chave: 'pc1', numero: 1, item: 'i1', arquivo: 'a1', pagina_de: 1, pagina_ate: 15 },
      { chave: 'pc2', numero: 2, item: 'i1', arquivo: 'a1', pagina_de: 16, pagina_ate: 30 },
    ],
    etapas: [
      etapa('e1', 1, 'TRD', {
        partes: [
          parte({ numero: 1, executor: 'pessoa:eq-07', parcial: 'pc1', arquivos: ['a1'], palavras: 4500 }),
          parte({ numero: 2, executor: 'pessoa:ext-01', parcial: 'pc2', arquivos: ['a1'], palavras: 4500 }),
        ],
      }),
      etapa('e2', 2, 'REV', {
        partes: [
          parte({ numero: 1, executor: 'pessoa:eq-08', parcial: 'pc1', arquivos: ['a1'] }),
          parte({ numero: 2, executor: 'pessoa:eq-08', parcial: 'pc2', arquivos: ['a1'] }),
        ],
      }),
    ],
  }),

  // 4. Correção: REV concluída com erros, TRD de correção, REV da rodada 2; a FIN foi removida.
  job('job-04', 104, 'orc-j04', {
    etapas: [
      etapa('e1', 1, 'TRD', { partes: [feita('pessoa:eq-07', '2026-12-03T12:00:00Z', '2026-12-04T19:00:00Z')] }),
      etapa('e2', 2, 'REV', {
        com_erros: true,
        partes: [feita('pessoa:eq-08', '2026-12-05T12:00:00Z', '2026-12-05T17:00:00Z')],
      }),
      etapa('e3', 3, 'TRD', {
        origem: 'correcao',
        correcao_de: 'e2',
        partes: [parte({ executor: 'pessoa:eq-07', prazo: '2026-12-09' })],
      }),
      etapa('e4', 4, 'REV', {
        origem: 'rodada',
        rodada: 2,
        correcao_de: 'e2',
        partes: [parte({ executor: 'pessoa:eq-08', prazo: '2026-12-10' })],
      }),
      etapa('e5', 5, 'FIN', { removida_em: '2026-12-05T17:30:00Z' }),
    ],
  }),

  // 5. Pronto: todas as etapas concluídas.
  job('job-05', 105, 'orc-j05', {
    pronto_em: '2026-12-05T20:00:00Z',
    pronto_por: COORD,
    etapas: [
      etapa('e1', 1, 'TRD', { partes: [feita('pessoa:eq-07', '2026-12-03T12:00:00Z', '2026-12-04T15:00:00Z')] }),
      etapa('e2', 2, 'REV', { partes: [feita('pessoa:eq-08', '2026-12-04T16:00:00Z', '2026-12-05T19:00:00Z')] }),
    ],
  }),

  // 6. Liberado.
  job('job-06', 106, 'orc-j06', {
    pasta_transferida: true,
    pronto_em: '2026-12-04T20:00:00Z',
    pronto_por: COORD,
    liberado_em: '2026-12-05T13:00:00Z',
    liberado_por: COORD,
    etapas: [
      etapa('e1', 1, 'TRD', { partes: [feita('pessoa:ext-04', '2026-12-03T12:00:00Z', '2026-12-04T15:00:00Z')] }),
      etapa('e2', 2, 'REV', { partes: [feita('pessoa:eq-08', '2026-12-04T16:00:00Z', '2026-12-04T19:00:00Z')] }),
    ],
  }),

  // 7. Cancelado. Antes de cancelar, um arquivo que ninguém tinha começado saiu do job (T-162) e a mudança de valor,
  //    que aguardava o cliente, foi descartada pelo cancelamento.
  job('job-07', 107, 'orc-j07', {
    cancelado_em: '2026-12-04T14:00:00Z',
    motivo_cancelamento: 'Cliente desistiu (exemplo)',
    etapas: [etapa('e1', 1, 'TRD', { partes: [parte({ executor: 'pessoa:eq-07', prazo: '2026-12-09' })] })],
    mudancas: [
      {
        chave: 'm1',
        valor_de: '250.00',
        valor_para: '200.00',
        criada_por: COORD,
        criada_em: '2026-12-03T15:00:00Z',
        descartada_por: COORD,
        descartada_em: '2026-12-04T14:00:00Z',
        motivo_descarte: 'Job cancelado.',
        retiradas: [
          {
            chave: 'r1',
            alvo: 'arquivo',
            descricao: 'Doc. 02 · anexo-exemplo.pdf · Tradução simples',
            classe: 'livre',
            feita_por: COORD,
            feita_em: '2026-12-03T15:00:00Z',
          },
        ],
        valoresPendentes: [
          {
            chave: 'v1',
            valor_mantido: '90.00',
            criada_por: COORD,
            criada_em: '2026-12-03T15:00:00Z',
            resolucao: 'confirmado',
            resolvida_por: COORD,
            resolvida_em: '2026-12-04T13:00:00Z',
          },
        ],
      },
    ],
  }),

  // 8. Aprovação desfeita (número nulo, etapa desfeita) e, depois, outro job ativo no mesmo orçamento, com o
  //    número que voltou.
  job('job-08a', 108, 'orc-j08', {
    aprovado_em: '2026-12-02T12:00:00Z',
    desfeita: { em: '2026-12-02T12:20:00Z', por: COORD },
    etapas: [etapa('e1', 1, 'TRD'), etapa('e2', 2, 'REV')],
  }),
  job('job-08b', 108, 'orc-j08', {
    aprovado_em: '2026-12-02T14:00:00Z',
    etapas: [
      etapa('e1', 1, 'TRD', { partes: [parte({ executor: 'pessoa:eq-07', prazo: '2026-12-10' })] }),
      etapa('e2', 2, 'REV', { partes: [parte({ executor: 'pessoa:eq-08', prazo: '2026-12-11' })] }),
    ],
  }),

  // 9. Orçamento de valor zero.
  job('job-09', 109, 'orc-j09', {
    etapas: [
      etapa('e1', 1, 'TRD', { partes: [parte({ executor: 'pessoa:eq-07' })] }),
      etapa('e2', 2, 'REV', { partes: [parte({ executor: 'pessoa:eq-08' })] }),
    ],
  }),

  // 10. Eventos com hora (São Paulo): iniciar 09:00, pausar 12:00, retomar 13:00, concluir 17:30; a REV foi
  //     concluída sem início, como na importação (só a data: meio-dia de São Paulo).
  job('job-10', 110, 'orc-j10', {
    etapas: [
      etapa('e1', 1, 'TRD', {
        partes: [
          parte({
            executor: 'pessoa:eq-07',
            iniciada_em: '2026-12-03T12:00:00Z',
            concluida_em: '2026-12-03T20:30:00Z',
            concluida_por: 'pessoa:eq-07',
            palavras_contadas: 1200,
            palavrasPorArquivo: { a1: 1200 },
            arquivos: ['a1'],
            eventos: [
              { tipo: 'iniciar', em: '2026-12-03T12:00:00Z' },
              { tipo: 'pausar', em: '2026-12-03T15:00:00Z' },
              { tipo: 'retomar', em: '2026-12-03T16:00:00Z' },
              { tipo: 'concluir', em: '2026-12-03T20:30:00Z' },
            ],
          }),
        ],
      }),
      etapa('e2', 2, 'REV', {
        partes: [
          parte({
            executor: 'pessoa:eq-08',
            concluida_em: '2026-12-05T15:00:00Z',
            concluida_por: COORD,
            eventos: [{ tipo: 'concluir', em: '2026-12-05T15:00:00Z', por: COORD }],
          }),
        ],
      }),
    ],
  }),

  // 11. "Meus serviços" (T-79), tudo do `teste.executor`: preparação iniciada com 3 arquivos (janela de palavras) e
  //     com 1 arquivo (campo na linha), tradução inteira com 3 arquivos, parte pausada, parte com prioridade e uma
  //     revisão aguardando. Uma cadeia por serviço, para um não segurar o outro.
  job('job-11', 111, 'orc-j11', {
    aprovado_em: '2026-12-05T13:00:00Z',
    prazo_tipo: 'fatal',
    prazo: emDias(4),
    prazo_hora: '18:00',
    prazo_cliente: emDias(5),
    etapas: [
      etapa('e1', 1, 'PR JUR', { destino: null, partes: [andando(EXECUTOR, { prazo: emDias(0) })] }),
      etapa('e2', 2, 'TRD', { partes: [parte({ executor: 'pessoa:eq-08', prazo: emDias(2) })] }),
      etapa('e3', 3, 'PR SIM', {
        item: 'i2',
        destino: null,
        cadeia: 2,
        partes: [andando(EXECUTOR, { prazo: emDias(0), prazo_hora: '17:00' })],
      }),
      etapa('e4', 4, 'TRD', {
        item: 'i3',
        destino: 'd3',
        cadeia: 3,
        partes: [parte({ executor: EXECUTOR, prazo: emDias(1) })],
      }),
      etapa('e5', 5, 'REV', {
        item: 'i3',
        destino: 'd3',
        cadeia: 3,
        partes: [parte({ executor: EXECUTOR, prazo: emDias(3) })],
      }),
      etapa('e6', 6, 'TRD', {
        item: 'i4',
        destino: 'd4',
        cadeia: 4,
        partes: [
          parte({
            executor: EXECUTOR,
            prazo: emDias(1),
            palavras: 1000,
            iniciada_em: '2026-12-05T14:00:00Z',
            pausada: true,
            eventos: [
              { tipo: 'iniciar', em: '2026-12-05T14:00:00Z' },
              { tipo: 'pausar', em: '2026-12-05T16:00:00Z' },
            ],
          }),
        ],
      }),
      etapa('e7', 7, 'REV', {
        item: 'i5',
        destino: 'd5',
        cadeia: 5,
        partes: [parte({ executor: EXECUTOR, prazo: emDias(0), priorizada_em: '2026-12-05T17:00:00Z' })],
      }),
    ],
  }),

  // 12. Em stand by desde 01/12 (T-73): prazo de entrega com hora, prazo do cliente e partes abertas com prazo, para
  //     testar Prorrogar e a saída com dias parados; e um período anterior (23 a 26/11, 3 dias úteis) com a linha do
  //     registro. Semear de novo reabre o período e volta os prazos. (O job-11 é o de "Meus serviços", T-79.)
  job('job-12', 112, 'orc-j12', {
    aprovado_em: '2026-11-19T13:00:00Z',
    prazo_tipo: 'fatal',
    prazo: '2026-12-10',
    prazo_hora: '18:00',
    prazo_cliente: '2026-12-11',
    etapas: [
      etapa('e1', 1, 'PR SIM', {
        destino: null,
        partes: [feita('pessoa:eq-05', '2026-11-19T14:00:00Z', '2026-11-19T18:00:00Z', { prazo: '2026-11-19' })],
      }),
      etapa('e2', 2, 'TRD', {
        partes: [
          parte({
            executor: 'pessoa:eq-07',
            prazo: '2026-12-07',
            palavras: 1200,
            iniciada_em: '2026-11-30T13:00:00Z',
            eventos: [{ tipo: 'iniciar', em: '2026-11-30T13:00:00Z' }],
          }),
        ],
      }),
      etapa('e3', 3, 'REV', {
        partes: [parte({ executor: 'pessoa:eq-08', prazo: '2026-12-08', prazo_hora: '12:00' })],
      }),
      etapa('e4', 4, 'FIN', { partes: [parte({ executor: 'pessoa:eq-07', prazo: '2026-12-09' })] }),
    ],
    standby: [
      {
        chave: 'sb1',
        inicio: '2026-11-23',
        fim: '2026-11-26',
        motivo: 'Cliente conferindo os arquivos (exemplo)',
        dias_uteis_parados: 3,
        dias_uteis_prorrogados: 0,
        prorrogacao_aplicada_em: '2026-11-26T15:00:00Z',
        iniciado_por: COORD,
        encerrado_por: COORD,
      },
      {
        chave: 'sb2',
        inicio: '2026-12-01',
        fim: null,
        motivo: 'Aguardando o cliente confirmar o conteúdo (exemplo)',
        dias_uteis_parados: null,
        dias_uteis_prorrogados: 0,
        prorrogacao_aplicada_em: null,
        iniciado_por: COORD,
        encerrado_por: null,
      },
    ],
    prazoHistorico: [
      {
        chave: 'h1',
        standby: 'sb1',
        de_data: '2026-12-07',
        de_hora: '18:00',
        para_data: '2026-12-10',
        para_hora: '18:00',
        motivo: 'stand by de 3 dias úteis',
        solicitado_por: COORD,
        solicitado_em: '2026-11-26T15:00:00Z',
      },
    ],
  }),

  // 13. TJ de espanhol (T-75): ainda na tradução, a lista mostra "na assinatura"; concluindo até a ASS, "pendente".
  job('job-13', 113, 'orc-j13', {
    etapas: [
      etapa('e1', 1, 'PR JUR', {
        destino: null,
        partes: [feita('pessoa:eq-06', '2026-12-03T12:00:00Z', '2026-12-03T15:00:00Z')],
      }),
      etapa('e2', 2, 'TRD', { partes: [parte({ executor: 'pessoa:eq-07', prazo: '2026-12-11', palavras: 600 })] }),
      etapa('e3', 3, 'REV', { partes: [parte({ executor: 'pessoa:eq-08', prazo: '2026-12-15' })] }),
      etapa('e4', 4, 'ASS', { partes: [parte({ executor: 'pessoa:ext-02', prazo: '2026-12-16' })] }),
    ],
  }),

  // 14. TJ preenchido (T-75): juramentada de francês liberada, 2 arquivos, 2 números com folhas.
  job('job-14', 114, 'orc-j14', {
    pasta_transferida: true,
    pronto_em: '2026-12-04T20:00:00Z',
    pronto_por: COORD,
    liberado_em: '2026-12-05T13:00:00Z',
    liberado_por: COORD,
    etapas: [
      etapa('e1', 1, 'TRD', { partes: [feita('pessoa:eq-07', '2026-12-03T12:00:00Z', '2026-12-03T18:00:00Z')] }),
      etapa('e2', 2, 'REV', { partes: [feita('pessoa:eq-08', '2026-12-04T12:00:00Z', '2026-12-04T15:00:00Z')] }),
      etapa('e3', 3, 'ASS', { partes: [feita('pessoa:ext-02', '2026-12-04T16:00:00Z', '2026-12-04T19:00:00Z')] }),
    ],
    tjs: [tj(1, 412, { folha_inicial: 118, folha_final: 119 }), tj(2, 413, { folha_inicial: 120, folha_final: 120 })],
  }),

  // 15. Prazos do job (T-74): fora do stand by, não liberado, com prazo de entrega (fatal, 18:00) e prazo ao cliente
  //     um dia depois, e etapas abertas. Para a coordenação pedir a mudança do prazo ao cliente, o comercial
  //     autorizar ou recusar e alterar direto, e os dois prorrogarem N dias úteis. Semear de novo volta os prazos
  //     (dias úteis a partir de hoje) e encerra o pedido que tenha ficado pendente; o registro de prazos nunca se apaga.
  job('job-15', 115, 'orc-j15', {
    prazo_tipo: 'fatal',
    prazo: emDiasUteis(5),
    prazo_hora: '18:00',
    prazo_cliente: emDiasUteis(6),
    encerrarPedidos: true,
    etapas: [
      etapa('e1', 1, 'TRD', { partes: [parte({ executor: 'pessoa:eq-07', prazo: emDiasUteis(3), palavras: 1200 })] }),
      etapa('e2', 2, 'REV', { partes: [parte({ executor: 'pessoa:eq-08', prazo: emDiasUteis(4) })] }),
    ],
  }),
]
