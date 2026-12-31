// Orçamentos de teste (T-51): os casos de borda do Plano §7, no formato exato do envio de salvar_orcamento
// (o mesmo que `paraEnvio` monta; fixtures.test confere com o domínio). Nada real: clientes e pessoas são os
// de teste. Referências simbólicas, resolvidas pelo bloco:
//   ids locais ('i1', 'd1', 'grupo'...)  → UUID v5 fixo por orçamento (rodar de novo não cria nada)
//   'pessoa:<chave>'                     → pessoa de teste (equipe ou externo)
//   'cliente:<chave>' / 'solicitante:<cliente>:<chave>' → cliente e solicitante de teste
// Valores em texto decimal exato ("0.0850"), como o banco recebe.

/** Cabeçalho completo com os padrões da tela; `p` sobrescreve. */
function orcamento(chave, p) {
  return {
    chave,
    dados: {
      cliente_id: 'cliente:cli-01',
      solicitante_id: null,
      solicitante_nome: null,
      consultor_id: 'pessoa:eq-02',
      coordenador_id: 'pessoa:eq-01',
      canal: null,
      recebido_em: '2026-12-01',
      moeda: 'BRL',
      mesmo_servico_e_par: null,
      com_opcoes: false,
      opcoes_mesmos_arquivos: true,
      valor_por_arquivo: false,
      urgente: false,
      urgencia_pct: '0.00',
      desconto_tipo: 'pct',
      desconto_pct: null,
      desconto_valor: null,
      bv_tipo: 'pct',
      bv_valor: null,
      dispensa_minimo: false,
      total_manual: null,
      condicao_pagamento: null,
      condicao_dias: null,
      condicao_texto: null,
      documento_fiscal: 'nf',
      forma_pagamento: null,
      prazo_tipo: null,
      prazo: null,
      prazo_hora: null,
      prazo_dias: null,
      prazo_cliente: null,
      prazo_cliente_dias: null,
      prazo_manual: false,
      previa: false,
      obs: null,
      obs_faturamento: null,
      ...p,
    },
  }
}

/** Uma opção; `ordem` dos itens é a posição global no orçamento (o bloco não renumera). */
const opcao = (id, numero, itens, p = {}) => ({
  id,
  numero,
  total_sistema: null,
  prazo_dias: null,
  prazo: null,
  prazo_cliente_dias: null,
  prazo_manual: false,
  ...p,
  itens,
})

const item = (id, ordem, servico, p = {}) => ({
  id,
  ordem,
  servico,
  idioma_origem: null,
  item_origem_de_id: null,
  dupla_grupo: null,
  dupla_etapa: null,
  dupla_direta: false,
  mesmo_arquivo_anterior: false,
  palavras: null,
  quantidade_arquivos: null,
  unidade: 'palavra',
  quantidade_manual: null,
  preco_sugerido: null,
  minimo_padrao: null,
  unidade_video: 'lauda',
  videos_duracao_seg: [],
  formatacao: null,
  formatacao_preco_unitario: null,
  formatacao_todos_arquivos: true,
  formatacao_qtd_arquivos: null,
  formatacao_conferida: false,
  paginas: null,
  imagens: null,
  paginas_parciais: false,
  entrega: null,
  sem_taxa_arquivo: false,
  legenda: false,
  legendagem: null,
  legenda_antes: false,
  minutos_legenda: null,
  destinos: [],
  arquivos: [],
  extras: [],
  eventos: [],
  paginas_previstas: [],
  ...p,
})

const destino = (id, ordem, idioma, p = {}) => ({
  id,
  ordem,
  idioma_destino: idioma,
  preco_unitario: null,
  preco_video: null,
  preco_legenda_minuto: null,
  sujeito_ao_minimo: false,
  cotacao: null,
  ...p,
})

const cotacao = (p = {}) => ({
  fornecedor_id: null,
  fornecedor_valor: null,
  fornecedor_moeda: 'BRL',
  fornecedor_prazo_du: null,
  acrescimo_pct: null,
  valor_cliente_manual: null,
  estimada: false,
  interpretes: [],
  ...p,
})

const arquivo = (id, ordem, p = {}) => ({
  id,
  ordem,
  nome: null,
  paginas: null,
  imagens: null,
  palavras: null,
  palavras_word: null,
  duracao_seg: null,
  digitalizado: null,
  selecao_paginas: null,
  ...p,
})

const extra = (tipo, p = {}) => ({
  tipo,
  quantidade: null,
  valor: null,
  acrescimo_pct: null,
  dias_uteis: null,
  meio_envio: null,
  ...p,
})

export const ORCAMENTOS = [
  // 1. Simples PT→EN por palavra a 0,0850, com arquivo do Word
  orcamento('orc-01', {
    solicitante_id: 'solicitante:cli-01:a',
    condicao_pagamento: 'd30',
    condicao_dias: 30,
    forma_pagamento: 'pix',
    obs: 'Orçamento de teste: tradução simples',
    opcoes: [
      opcao('o1', 1, [
        item('i1', 0, 'simples', {
          idioma_origem: 'pt',
          palavras: 1200,
          formatacao: 'texto_corrido',
          destinos: [destino('d1', 0, 'en', { preco_unitario: '0.0850' })],
          arquivos: [arquivo('a1', 0, { nome: 'contrato.docx', paginas: 4, palavras: 1200, palavras_word: 1187 })],
        }),
      ]),
    ],
  }),

  // 2. Juramentada física com CDT, apostila, reconhecimento, envio pelos Correios e taxa de arquivo removida
  orcamento('orc-02', {
    cliente_id: 'cliente:cli-03',
    solicitante_id: 'solicitante:cli-03:b',
    prazo_tipo: 'fatal',
    prazo: '2026-12-18',
    prazo_hora: '18:00',
    prazo_manual: true,
    opcoes: [
      opcao('o1', 1, [
        item('i1', 0, 'juramentada', {
          idioma_origem: 'pt',
          unidade: 'lauda',
          paginas: 3,
          entrega: 'fisico',
          sem_taxa_arquivo: true,
          destinos: [
            destino('d1', 0, 'en', {
              preco_unitario: '95.0000',
              cotacao: cotacao({ fornecedor_id: 'pessoa:ext-02', fornecedor_valor: '180.00', fornecedor_prazo_du: 4 }),
            }),
          ],
          arquivos: [arquivo('a1', 0, { nome: 'certidao.pdf', paginas: 3, digitalizado: true })],
          extras: [
            extra('cdt', { valor: '45.00', dias_uteis: 2 }),
            extra('apostila', { acrescimo_pct: '100.00', dias_uteis: 3 }),
            extra('reconhecimento_firma', { valor: '12.50', acrescimo_pct: '150.00', dias_uteis: 1 }),
            extra('etiqueta'),
            extra('envio', { valor: '35.00', dias_uteis: 2, meio_envio: 'correios' }),
          ],
        }),
      ]),
    ],
  }),

  // 3. Versão dupla JA→PT→EN: etapa 1 simples, etapa 2 juramentada com cotação estimada
  orcamento('orc-03', {
    opcoes: [
      opcao('o1', 1, [
        item('i1', 0, 'simples', {
          idioma_origem: 'ja',
          dupla_grupo: 'grupo',
          dupla_etapa: 1,
          unidade: 'lauda',
          quantidade_manual: '12.00',
          destinos: [destino('d1', 0, 'pt', { preco_unitario: '70.0000' })],
        }),
        item('i2', 1, 'juramentada', {
          idioma_origem: 'pt',
          dupla_grupo: 'grupo',
          dupla_etapa: 2,
          unidade: 'lauda',
          quantidade_manual: '12.00',
          destinos: [
            destino('d2', 0, 'en', {
              preco_unitario: '95.0000',
              cotacao: cotacao({ fornecedor_id: 'pessoa:ext-03', fornecedor_valor: '900.00', estimada: true }),
            }),
          ],
        }),
      ]),
    ],
  }),

  // 4. Orçamento de cliente do exterior (em R$) com fornecedor em R$ e valor ao cliente digitado
  orcamento('orc-04', {
    cliente_id: 'cliente:cli-04',
    solicitante_id: 'solicitante:cli-04:a',
    moeda: 'BRL',
    documento_fiscal: 'invoice',
    forma_pagamento: 'wire_swift',
    bv_tipo: 'valor',
    bv_valor: '25.00',
    opcoes: [
      opcao('o1', 1, [
        item('i1', 0, 'simples', {
          idioma_origem: 'en',
          palavras: 3000,
          destinos: [
            destino('d1', 0, 'pt', {
              preco_unitario: '0.0900',
              cotacao: cotacao({
                fornecedor_id: 'pessoa:ext-01',
                fornecedor_valor: '450.00',
                fornecedor_moeda: 'BRL',
                fornecedor_prazo_du: 5,
                acrescimo_pct: '80.00',
                valor_cliente_manual: '310.00',
              }),
            }),
          ],
        }),
      ]),
    ],
  }),

  // 5. Interpretação com 2 intérpretes (um sem valor ainda) e 2 dias de evento
  orcamento('orc-05', {
    cliente_id: 'cliente:cli-02',
    solicitante_nome: 'Solicitante digitado Exemplo',
    opcoes: [
      opcao('o1', 1, [
        item('i1', 0, 'interpretacao', {
          idioma_origem: 'pt',
          destinos: [
            destino('d1', 0, 'en', {
              cotacao: cotacao({
                acrescimo_pct: '100.00',
                interpretes: [
                  { id: 'p1', ordem: 0, pessoa_id: 'pessoa:ext-05', valor: '800.00' },
                  { id: 'p2', ordem: 1, pessoa_id: 'pessoa:ext-04', valor: null },
                ],
              }),
            }),
          ],
          eventos: [
            { id: 'e1', ordem: 0, data: '2026-12-15', inicio: '09:00', fim: '12:00' },
            { id: 'e2', ordem: 1, data: '2026-12-16', inicio: '14:00', fim: '18:30' },
          ],
        }),
      ]),
    ],
  }),

  // 6. Apostilamento avulso: 3 apostilas, valor do cartório padrão (nulo), taxa de serviço 0
  orcamento('orc-06', {
    opcoes: [
      opcao('o1', 1, [
        item('i1', 0, 'apostilamento', {
          extras: [
            extra('apostila', { quantidade: 3, acrescimo_pct: '100.00' }),
            extra('taxa_servico', { valor: '0.00' }),
          ],
        }),
      ]),
    ],
  }),

  // 7. "O cliente vai escolher": 3 opções, cada uma com o prazo do seu item
  orcamento('orc-07', {
    cliente_id: 'cliente:cli-08',
    solicitante_id: 'solicitante:cli-08:b',
    com_opcoes: true,
    opcoes: [
      opcao(
        'o1',
        1,
        [
          item('i1', 0, 'simples', {
            idioma_origem: 'pt',
            palavras: 800,
            destinos: [destino('d1', 0, 'es', { preco_unitario: '0.1000' })],
          }),
        ],
        { total_sistema: '80.00', prazo_dias: 3 },
      ),
      opcao(
        'o2',
        2,
        [
          item('i2', 1, 'juramentada', {
            idioma_origem: 'pt',
            unidade: 'lauda',
            paginas: 2,
            entrega: 'digital',
            destinos: [destino('d2', 0, 'es', { preco_unitario: '95.0000' })],
          }),
        ],
        { total_sistema: '190.00', prazo_dias: 5, prazo_cliente_dias: 6 },
      ),
      opcao(
        'o3',
        3,
        [
          item('i3', 2, 'certificada', {
            idioma_origem: 'pt',
            palavras: 800,
            destinos: [destino('d3', 0, 'es', { preco_unitario: '0.1200' })],
          }),
        ],
        { total_sistema: '96.00', prazo_dias: 4, prazo: '2026-12-11', prazo_manual: true },
      ),
    ],
  }),

  // 8. Prévia: páginas ainda não recebidas entram no valor
  orcamento('orc-08', {
    previa: true,
    opcoes: [
      opcao('o1', 1, [
        item('i1', 0, 'juramentada', {
          idioma_origem: 'pt',
          unidade: 'lauda',
          entrega: 'digital',
          destinos: [destino('d1', 0, 'fr', { preco_unitario: '95.0000' })],
          arquivos: [arquivo('a1', 0, { nome: 'historico.pdf', paginas: 6 })],
          paginas_previstas: [
            { id: 'pv1', ordem: 0, descricao: 'Diploma (ainda não enviado)', paginas: 2, palavras: null },
            { id: 'pv2', ordem: 1, descricao: null, paginas: 1, palavras: 250 },
          ],
        }),
      ]),
    ],
  }),

  // 9. Valor zero: preço 0, cotação 0, CDT 0 (zero grava zero, não some)
  orcamento('orc-09', {
    dispensa_minimo: true,
    total_manual: '0.00',
    opcoes: [
      opcao('o1', 1, [
        item('i1', 0, 'juramentada', {
          idioma_origem: 'pt',
          unidade: 'lauda',
          paginas: 1,
          entrega: 'digital',
          destinos: [
            destino('d1', 0, 'en', {
              preco_unitario: '0.0000',
              cotacao: cotacao({ fornecedor_id: 'pessoa:ext-09', fornecedor_valor: '0.00', acrescimo_pct: '0.00' }),
            }),
          ],
          extras: [extra('cdt', { valor: '0.00' })],
        }),
      ]),
    ],
  }),

  // 10. Vídeo: 2 vídeos (um sem duração ainda), legenda SRT
  orcamento('orc-10', {
    opcoes: [
      opcao('o1', 1, [
        item('i1', 0, 'video', {
          idioma_origem: 'en',
          unidade_video: 'lauda',
          videos_duracao_seg: [95, null],
          legenda: true,
          legendagem: 'srt',
          minutos_legenda: '1.58',
          destinos: [destino('d1', 0, 'pt', { preco_video: '40.0000', preco_legenda_minuto: '12.5000' })],
          arquivos: [
            arquivo('a1', 0, { nome: 'entrevista.mp4', duracao_seg: 95 }),
            arquivo('a2', 1, { nome: 'making-of.mp4' }),
          ],
        }),
      ]),
    ],
  }),

  // 11. "+ idioma" de origem: o filho aponta para o principal (mesma opção), com seleção de páginas
  orcamento('orc-11', {
    mesmo_servico_e_par: false,
    opcoes: [
      opcao('o1', 1, [
        item('i1', 0, 'simples', {
          idioma_origem: 'pt',
          palavras: 500,
          paginas_parciais: true,
          destinos: [destino('d1', 0, 'en', { preco_unitario: '0.0850' })],
          arquivos: [arquivo('a1', 0, { nome: 'manual.pdf', paginas: 10, selecao_paginas: '1-3, 6' })],
        }),
        item('i2', 1, 'simples', {
          idioma_origem: 'es',
          item_origem_de_id: 'i1',
          palavras: 200,
          destinos: [destino('d2', 0, 'en', { preco_unitario: '0.0900' })],
        }),
      ]),
    ],
  }),
]

// Orçamentos dos jobs de exemplo (T-60). Separados dos 11 casos de borda acima, que precisam continuar editáveis
// pelo comercial (orçamento com job fica travado). Os ids locais ('o1', 'i1', 'd1', 'a1') são os que
// fixtures/jobs.mjs cita. Nada real.
const simplesParaJob = (chave, p = {}, doItem = {}) =>
  orcamento(chave, {
    obs: 'Orçamento de teste com job',
    ...p,
    opcoes: [
      opcao('o1', 1, [
        item('i1', 0, 'simples', {
          idioma_origem: 'pt',
          palavras: 1200,
          formatacao: 'texto_corrido',
          destinos: [destino('d1', 0, 'en', { preco_unitario: '0.0850' })],
          arquivos: [arquivo('a1', 0, { nome: 'relatorio.docx', paginas: 5, palavras: 1200, palavras_word: 1200 })],
          ...doItem,
        }),
      ]),
    ],
  })

/** Juramentada do português com um arquivo de uma página por nome (T-75). */
const juramentadaParaJob = (chave, para, nomes) =>
  orcamento(chave, {
    cliente_id: 'cliente:cli-03',
    obs: 'Orçamento de teste com job',
    opcoes: [
      opcao('o1', 1, [
        item('i1', 0, 'juramentada', {
          idioma_origem: 'pt',
          unidade: 'lauda',
          paginas: nomes.length,
          palavras: 300 * nomes.length,
          entrega: 'digital',
          destinos: [destino('d1', 0, para, { preco_unitario: '95.0000' })],
          arquivos: nomes.map((nome, n) => arquivo(`a${n + 1}`, n, { nome, paginas: 1, palavras: 300 })),
        }),
      ]),
    ],
  })

export const ORCAMENTOS_DE_JOBS = [
  // job-01: dois destinos (preparação uma vez, TRD/REV/FIN por destino)
  simplesParaJob(
    'orc-j01',
    {},
    {
      destinos: [
        destino('d1', 0, 'en', { preco_unitario: '0.0850' }),
        destino('d2', 1, 'es', { preco_unitario: '0.0850' }),
      ],
    },
  ),

  // job-02: juramentada de cliente do exterior (em R$), 3 arquivos, formatação de imagens
  orcamento('orc-j02', {
    cliente_id: 'cliente:cli-04',
    solicitante_id: 'solicitante:cli-04:a',
    moeda: 'BRL',
    documento_fiscal: 'invoice',
    forma_pagamento: 'wire_swift',
    obs: 'Orçamento de teste com job',
    opcoes: [
      opcao('o1', 1, [
        item('i1', 0, 'juramentada', {
          idioma_origem: 'pt',
          unidade: 'lauda',
          paginas: 9,
          palavras: 1250,
          imagens: 6,
          formatacao: 'imagens_diagramadas',
          entrega: 'digital',
          destinos: [destino('d1', 0, 'en', { preco_unitario: '30.0000' })],
          arquivos: [
            arquivo('a1', 0, { nome: 'diploma.pdf', paginas: 2, digitalizado: true }),
            arquivo('a2', 1, { nome: 'historico.pdf', paginas: 4, digitalizado: true }),
            arquivo('a3', 2, { nome: 'certidao.pdf', paginas: 3, digitalizado: true }),
          ],
        }),
      ]),
    ],
  }),

  // job-03: um arquivo longo entregue em parciais (PC1, PC2)
  simplesParaJob(
    'orc-j03',
    {},
    { palavras: 9000, arquivos: [arquivo('a1', 0, { nome: 'manual-tecnico.pdf', paginas: 30, palavras: 9000 })] },
  ),

  // job-04: correção (TRD de correção e REV da rodada 2)
  simplesParaJob('orc-j04'),
  // job-05 pronto, job-06 liberado, job-07 cancelado
  simplesParaJob('orc-j05', { cliente_id: 'cliente:cli-02' }),
  simplesParaJob('orc-j06', { cliente_id: 'cliente:cli-02' }),
  simplesParaJob('orc-j07', { cliente_id: 'cliente:cli-03' }),
  // job-08: aprovação desfeita e outro job ativo no mesmo orçamento
  simplesParaJob('orc-j08', { cliente_id: 'cliente:cli-03' }),

  // job-09: orçamento de valor zero
  simplesParaJob(
    'orc-j09',
    { dispensa_minimo: true, total_manual: '0.00' },
    { destinos: [destino('d1', 0, 'en', { preco_unitario: '0.0000' })] },
  ),

  // job-10: eventos de trabalho com hora
  simplesParaJob('orc-j10'),

  // job-11: casos de "Meus serviços" (T-79), um serviço por caso
  orcamento('orc-j11', {
    obs: 'Orçamento de teste com job\nUsar o glossário de exemplo',
    opcoes: [
      opcao('o1', 1, [
        // preparação com 3 arquivos: pede as palavras numa janela
        item('i1', 0, 'juramentada', {
          idioma_origem: 'pt',
          unidade: 'lauda',
          paginas: 6,
          palavras: 900,
          entrega: 'digital',
          destinos: [destino('d1', 0, 'en', { preco_unitario: '95.0000' })],
          arquivos: [
            arquivo('a1', 0, { nome: 'registro.pdf', paginas: 1, palavras: 200 }),
            arquivo('a2', 1, { nome: 'boletim.pdf', paginas: 2, palavras: 300 }),
            arquivo('a3', 2, { nome: 'declaracao.pdf', paginas: 3, palavras: 400 }),
          ],
        }),
        // preparação com 1 arquivo: o campo de palavras fica na linha
        item('i2', 1, 'simples', {
          idioma_origem: 'pt',
          palavras: 750,
          formatacao: 'texto_corrido',
          destinos: [destino('d2', 0, 'en', { preco_unitario: '0.0850' })],
          arquivos: [arquivo('a4', 0, { nome: 'procuracao.docx', paginas: 3, palavras: 750 })],
        }),
        // tradução ainda inteira com 3 arquivos: uma linha por documento
        item('i3', 2, 'simples', {
          idioma_origem: 'pt',
          palavras: 1800,
          formatacao: 'texto_corrido',
          destinos: [destino('d3', 0, 'es', { preco_unitario: '0.0850' })],
          arquivos: [
            arquivo('a5', 0, { nome: 'catalogo-1.docx', paginas: 2, palavras: 500 }),
            arquivo('a6', 1, { nome: 'catalogo-2.docx', paginas: 2, palavras: 600 }),
            arquivo('a7', 2, { nome: 'catalogo-3.docx', paginas: 3, palavras: 700 }),
          ],
        }),
        // parte pausada
        item('i4', 3, 'simples', {
          idioma_origem: 'en',
          palavras: 1000,
          destinos: [destino('d4', 0, 'pt', { preco_unitario: '0.0850' })],
          arquivos: [arquivo('a8', 0, { nome: 'relatorio-anual.docx', paginas: 4, palavras: 1000 })],
        }),
        // parte com prioridade
        item('i5', 4, 'simples', {
          idioma_origem: 'es',
          palavras: 450,
          destinos: [destino('d5', 0, 'pt', { preco_unitario: '0.0850' })],
          arquivos: [arquivo('a9', 0, { nome: 'comunicado.docx', paginas: 2, palavras: 450 })],
        }),
      ]),
    ],
  }),
  // job-12: em stand by, com um período anterior (T-73)
  simplesParaJob('orc-j12', { cliente_id: 'cliente:cli-02' }),
  // job-13: juramentada de espanhol que ainda não chegou à assinatura (T-75: TJ "na assinatura")
  juramentadaParaJob('orc-j13', 'es', ['procuracao.pdf', 'contrato-social.pdf']),
  // job-14: juramentada de francês já liberada, com o TJ preenchido (T-75)
  juramentadaParaJob('orc-j14', 'fr', ['certidao-nascimento.pdf', 'certidao-casamento.pdf']),
  // job-15: prazos do job (T-74): fora do stand by, com prazo de entrega e do cliente, para pedir, autorizar e prorrogar
  simplesParaJob('orc-j15', { cliente_id: 'cliente:cli-02' }),
]

// Orçamentos prontos para aprovar (T-63, Plano §9): enviados e completos, sem job. O bloco não regrava os que já
// têm job ativo e não os arquiva na limpeza; para recomeçar, a coordenação desfaz a aprovação. Nada real.
const paraAprovar = (chave, p) => ({
  ...orcamento(chave, { obs: 'Orçamento de teste para aprovar', ...p }),
  enviado: true,
})

export const ORCAMENTOS_PARA_APROVAR = [
  // (a) japonês → português com fornecedor externo cotado em 5 dias úteis
  paraAprovar('orc-ap1', {
    prazo_tipo: 'ideal',
    prazo_dias: 7,
    prazo_cliente_dias: 8,
    opcoes: [
      opcao('o1', 1, [
        item('i1', 0, 'simples', {
          idioma_origem: 'ja',
          palavras: 2000,
          destinos: [
            destino('d1', 0, 'pt', {
              preco_unitario: '0.1500',
              cotacao: cotacao({ fornecedor_id: 'pessoa:ext-03', fornecedor_valor: '400.00', fornecedor_prazo_du: 5 }),
            }),
          ],
          arquivos: [arquivo('a1', 0, { nome: 'manual.docx', paginas: 6, palavras: 2000, palavras_word: 2000 })],
        }),
      ]),
    ],
  }),

  // (b) 3 opções (inglês, espanhol, japonês); a 3ª sem prazo
  paraAprovar('orc-ap2', {
    com_opcoes: true,
    prazo_tipo: 'ideal',
    opcoes: [
      opcao(
        'o1',
        1,
        [
          item('i1', 0, 'simples', {
            idioma_origem: 'pt',
            palavras: 1500,
            destinos: [destino('d1', 0, 'en', { preco_unitario: '0.0850' })],
          }),
        ],
        { prazo_dias: 3 },
      ),
      opcao(
        'o2',
        2,
        [
          item('i2', 1, 'simples', {
            idioma_origem: 'pt',
            palavras: 1500,
            destinos: [destino('d2', 0, 'es', { preco_unitario: '0.0850' })],
          }),
        ],
        { prazo_dias: 4 },
      ),
      opcao('o3', 3, [
        item('i3', 2, 'simples', {
          idioma_origem: 'pt',
          palavras: 1500,
          destinos: [destino('d3', 0, 'ja', { preco_unitario: '0.1800' })],
        }),
      ]),
    ],
  }),

  // (c) juramentada de cliente do exterior (em R$) com entrega física e CDT
  paraAprovar('orc-ap3', {
    cliente_id: 'cliente:cli-04',
    solicitante_id: 'solicitante:cli-04:a',
    moeda: 'BRL',
    documento_fiscal: 'invoice',
    forma_pagamento: 'wire_swift',
    prazo_tipo: 'ideal',
    prazo_dias: 5,
    opcoes: [
      opcao('o1', 1, [
        item('i1', 0, 'juramentada', {
          idioma_origem: 'pt',
          unidade: 'lauda',
          paginas: 4,
          entrega: 'fisico',
          destinos: [destino('d1', 0, 'en', { preco_unitario: '30.0000' })],
          arquivos: [arquivo('a1', 0, { nome: 'certidao.pdf', paginas: 4, digitalizado: true })],
          extras: [extra('cdt', { valor: '15.00', dias_uteis: 2 })],
        }),
      ]),
    ],
  }),

  // (d) valor zero
  paraAprovar('orc-ap4', {
    cliente_id: 'cliente:cli-02',
    dispensa_minimo: true,
    total_manual: '0.00',
    prazo_tipo: 'ideal',
    prazo_dias: 2,
    opcoes: [
      opcao('o1', 1, [
        item('i1', 0, 'simples', {
          idioma_origem: 'pt',
          palavras: 300,
          destinos: [destino('d1', 0, 'en', { preco_unitario: '0.0000' })],
        }),
      ]),
    ],
  }),

  // (e) prévia (documento ainda não definitivo)
  paraAprovar('orc-ap5', {
    cliente_id: 'cliente:cli-03',
    previa: true,
    prazo_tipo: 'ideal',
    prazo_dias: 4,
    opcoes: [
      opcao('o1', 1, [
        item('i1', 0, 'juramentada', {
          idioma_origem: 'pt',
          unidade: 'lauda',
          paginas: 2,
          entrega: 'digital',
          destinos: [destino('d1', 0, 'en', { preco_unitario: '95.0000' })],
          paginas_previstas: [{ id: 'pv1', ordem: 0, descricao: 'Diploma (prévia)', paginas: 2, palavras: null }],
        }),
      ]),
    ],
  }),

  // (f) só interpretação
  paraAprovar('orc-ap6', {
    cliente_id: 'cliente:cli-02',
    opcoes: [
      opcao('o1', 1, [
        item('i1', 0, 'interpretacao', {
          idioma_origem: 'pt',
          destinos: [
            destino('d1', 0, 'en', {
              cotacao: cotacao({
                acrescimo_pct: '100.00',
                interpretes: [{ id: 'p1', ordem: 0, pessoa_id: 'pessoa:ext-05', valor: '600.00' }],
              }),
            }),
          ],
          eventos: [{ id: 'e1', ordem: 0, data: '2026-12-22', inicio: '09:00', fim: '12:00' }],
        }),
      ]),
    ],
  }),

  // (g) empresa em 30/60/90 com parcelas combinadas (T-83 B5-2): 1ª R$ 1.000,00, 2ª R$ 1.200,00 e a 3ª fica com o
  // que sobrar do valor aprovado. As parcelas ficam fora de `dados` (o envio de salvar_orcamento) e o bloco grava
  // por salvar_orcamento_e_parcelas.
  {
    ...paraAprovar('orc-ap7', {
      condicao_pagamento: 'd306090',
      condicao_dias: 30,
      prazo_tipo: 'ideal',
      prazo_dias: 5,
      opcoes: [
        opcao('o1', 1, [
          item('i1', 0, 'simples', {
            idioma_origem: 'pt',
            palavras: 20000,
            destinos: [destino('d1', 0, 'en', { preco_unitario: '0.1500' })],
          }),
        ]),
      ],
    }),
    parcelas: [
      { numero: 1, valor: '1000.00' },
      { numero: 2, valor: '1200.00' },
      { numero: 3, valor: null },
    ],
  },

  // (h) duas opções (T-196): a 1ª é uma versão dupla (alemão → português → inglês), com as duas etapas na mesma opção
  paraAprovar('orc-ap8', {
    com_opcoes: true,
    opcoes_mesmos_arquivos: false,
    mesmo_servico_e_par: false,
    prazo_tipo: 'ideal',
    opcoes: [
      opcao(
        'o1',
        1,
        [
          item('i1', 0, 'certificada', {
            idioma_origem: 'de',
            dupla_grupo: 'grupo',
            dupla_etapa: 1,
            palavras: 1000,
            quantidade_arquivos: 1,
            formatacao: 'nao_aplicavel',
            destinos: [
              destino('d1', 0, 'pt', {
                cotacao: cotacao({
                  fornecedor_id: 'pessoa:ext-03',
                  fornecedor_valor: '400.00',
                  fornecedor_prazo_du: 3,
                  acrescimo_pct: '50.00',
                }),
              }),
            ],
            arquivos: [arquivo('a1', 0, { nome: 'vertrag.docx', paginas: 3, palavras: 1000, palavras_word: 1000 })],
          }),
          item('i2', 1, 'certificada', {
            idioma_origem: 'pt',
            dupla_grupo: 'grupo',
            dupla_etapa: 2,
            palavras: 1000,
            formatacao: 'nao_aplicavel',
            destinos: [destino('d2', 0, 'en', { preco_unitario: '0.4000' })],
          }),
        ],
        { prazo_dias: 8 },
      ),
      opcao(
        'o2',
        2,
        [
          item('i3', 2, 'simples', {
            idioma_origem: 'en',
            palavras: 1000,
            quantidade_arquivos: 1,
            formatacao: 'nao_aplicavel',
            destinos: [destino('d3', 0, 'pt', { preco_unitario: '0.5000' })],
            arquivos: [arquivo('a3', 0, { nome: 'contract.docx', paginas: 3, palavras: 1000, palavras_word: 1000 })],
          }),
        ],
        { prazo_dias: 3 },
      ),
    ],
  }),
]
