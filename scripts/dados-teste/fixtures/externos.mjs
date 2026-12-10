// Executores externos de teste (T-17). Tudo inventado: nomes "… Exemplo", documento só com zeros,
// e-mail em domínio reservado (.invalid), telefone zerado e dados bancários óbvios (banco 000).
// Nº de cadastro na faixa 9101 em diante. Dinheiro: preço unitário com até 4 casas; faixas em centavos inteiros.
// Cobre os casos de borda: valor zero, regra vencida e aberta, faixas por página (e página sem faixas),
// externo pendente e desativado, par raro (japonês), cada modo de pagamento, com e sem direção.

const AVISO_TESTE = 'Cadastro de teste (dados inventados).'
const FONE = '(00) 00000-0000'
const DOC_PF = '00000000000'

const pagamento = (n) => `Banco 000 / agência 0000 / conta 00000-0 / Pix teste-${n}@exemplo.invalid (fictício)`

/** Faixas do exemplo de docs/14 §4.6 ("1:12 | 3:15 | +3 até 10 | +2"), em centavos. */
const FAIXAS_EXEMPLO = {
  patamares: [
    { ate: 1, valor_centavos: 1200 },
    { ate: 3, valor_centavos: 1500 },
  ],
  acrescimos: [
    { por_pagina_centavos: 300, ate: 10 },
    { por_pagina_centavos: 200, ate: null },
  ],
}

/** Só patamares, sem acréscimos. */
const FAIXAS_FISICO = {
  patamares: [
    { ate: 1, valor_centavos: 2000 },
    { ate: 5, valor_centavos: 3500 },
  ],
  acrescimos: [{ por_pagina_centavos: 500, ate: null }],
}

export const EXTERNOS = [
  {
    // Tradutor simples com os dois sentidos; regra vencida e regra nova aberta no mesmo serviço.
    chave: 'ext-01',
    pessoa: {
      num: '9101',
      nome: 'Joana Exemplo',
      funcao: 'Tradutor externo',
      email: 'joana.exemplo@exemplo.invalid',
      telefone: FONE,
      obs: AVISO_TESTE,
      ativo: true,
      pendente: false,
    },
    externo: {
      categorias: ['simples'],
      variante: null,
      forma_pagamento: 'pix',
      pagamento_modo: 'dias',
      pagamento_dias: 30,
      pagamento_texto: null,
    },
    pares: [
      ['en', 'pt'],
      ['pt', 'en'],
    ],
    prioridades: { assinatura: false, traducao: true },
    regras: [
      {
        chave: 'trd-traducao-vencida',
        etapa_cod: 'TRD',
        direcao: 'traducao',
        unidade: 'lauda',
        valor: 40,
        vigente_desde: null,
        vigente_ate: '2025-12-31',
      },
      {
        chave: 'trd-traducao',
        etapa_cod: 'TRD',
        direcao: 'traducao',
        unidade: 'lauda',
        valor: 45.5,
        vigente_desde: '2026-01-01',
        vigente_ate: null,
      },
      { chave: 'trd-versao', etapa_cod: 'TRD', direcao: 'versao', unidade: 'palavra', valor: 0.085 },
      // Sem direção (vale para as duas) e com outro nº de palavras por lauda.
      { chave: 'rev', etapa_cod: 'REV', direcao: null, unidade: 'lauda', valor: 25, palavras_por_lauda: 250 },
    ],
    sensiveis: { documento: DOC_PF, titular: 'Joana Exemplo', dados_pagamento: pagamento('01') },
  },
  {
    // Juramentado que só assina (ASS com prioridade 1). Pagamento todo dia 20 do mês seguinte.
    chave: 'ext-02',
    pessoa: {
      num: '9102',
      nome: 'Karla Exemplo',
      funcao: 'Tradutor externo',
      email: 'karla.exemplo@exemplo.invalid',
      telefone: FONE,
      obs: AVISO_TESTE,
      ativo: true,
      pendente: false,
    },
    externo: {
      categorias: ['juramentada'],
      variante: null,
      forma_pagamento: 'transferencia',
      pagamento_modo: 'mes20',
      pagamento_dias: null,
      pagamento_texto: null,
    },
    pares: [
      ['en', 'pt'],
      ['pt', 'en'],
    ],
    prioridades: { assinatura: true, traducao: false },
    regras: [{ chave: 'ass', etapa_cod: 'ASS', direcao: null, unidade: 'fixo', valor: 35 }],
    sensiveis: { documento: DOC_PF, titular: 'Karla Exemplo', dados_pagamento: pagamento('02') },
  },
  {
    // Juramentado que traduz e assina. Faixas por página (digital e físico) e página sem faixas.
    chave: 'ext-03',
    pessoa: {
      num: '9103',
      nome: 'Lucas Exemplo',
      funcao: 'Tradutor externo',
      email: 'lucas.exemplo@exemplo.invalid',
      telefone: FONE,
      obs: AVISO_TESTE,
      ativo: true,
      pendente: false,
    },
    externo: {
      categorias: ['simples', 'juramentada'],
      variante: null,
      forma_pagamento: 'pix',
      pagamento_modo: 'aprovacao',
      pagamento_dias: null,
      pagamento_texto: null,
    },
    pares: [
      ['es', 'pt'],
      ['pt', 'es'],
    ],
    prioridades: { assinatura: true, traducao: true },
    regras: [
      {
        chave: 'trd-pagina-faixas',
        etapa_cod: 'TRD',
        direcao: 'traducao',
        unidade: 'pagina',
        valor: null,
        faixas_digital: FAIXAS_EXEMPLO,
        faixas_fisico: FAIXAS_FISICO,
      },
      { chave: 'rev-pagina', etapa_cod: 'REV', direcao: null, unidade: 'pagina', valor: 18 },
      { chave: 'ass', etapa_cod: 'ASS', direcao: null, unidade: 'fixo', valor: 30 },
    ],
    sensiveis: { documento: DOC_PF, titular: 'Lucas Exemplo', dados_pagamento: pagamento('03') },
  },
  {
    // Par raro (japonês) e pagamento combinado em texto livre.
    chave: 'ext-04',
    pessoa: {
      num: '9104',
      nome: 'Mira Exemplo',
      funcao: 'Tradutor externo',
      email: 'mira.exemplo@exemplo.invalid',
      telefone: FONE,
      obs: AVISO_TESTE,
      ativo: true,
      pendente: false,
    },
    externo: {
      categorias: ['simples'],
      variante: null,
      forma_pagamento: 'outro',
      pagamento_modo: 'outro',
      pagamento_dias: null,
      pagamento_texto: 'Combinado por mensagem a cada trabalho (texto de exemplo)',
    },
    pares: [
      ['ja', 'pt'],
      ['pt', 'ja'],
    ],
    prioridades: { assinatura: false, traducao: true },
    regras: [{ chave: 'trd', etapa_cod: 'TRD', direcao: null, unidade: 'palavra', valor: 0.12 }],
    sensiveis: { documento: DOC_PF, titular: 'Mira Exemplo', dados_pagamento: pagamento('04') },
  },
  {
    // Intérprete (valor fixo por serviço, qualquer etapa).
    chave: 'ext-05',
    pessoa: {
      num: '9105',
      nome: 'Nando Exemplo',
      funcao: 'Intérprete',
      email: 'nando.exemplo@exemplo.invalid',
      telefone: FONE,
      obs: AVISO_TESTE,
      ativo: true,
      pendente: false,
    },
    externo: {
      categorias: ['interpretacao'],
      variante: null,
      forma_pagamento: 'deposito',
      pagamento_modo: 'dias',
      pagamento_dias: 45,
      pagamento_texto: null,
    },
    pares: [
      ['en', 'pt'],
      ['pt', 'en'],
    ],
    prioridades: { assinatura: false, traducao: false },
    regras: [{ chave: 'servico', etapa_cod: null, direcao: null, unidade: 'fixo', valor: 800 }],
    sensiveis: { documento: DOC_PF, titular: 'Nando Exemplo', dados_pagamento: pagamento('05') },
  },
  {
    // Pendente (veio de importação e ainda precisa de conferência): sem pares, sem valores, sem dados bancários.
    chave: 'ext-06',
    pessoa: {
      num: '9106',
      nome: 'Olga Exemplo',
      funcao: 'Tradutor externo',
      email: null,
      telefone: null,
      obs: `${AVISO_TESTE} Pendente de conferência.`,
      ativo: true,
      pendente: true,
    },
    externo: {
      categorias: ['simples'],
      variante: null,
      forma_pagamento: null,
      pagamento_modo: 'dias',
      pagamento_dias: 30,
      pagamento_texto: null,
    },
    pares: [],
    prioridades: { assinatura: false, traducao: false },
    regras: [],
    sensiveis: null,
  },
  {
    // Desativado.
    chave: 'ext-07',
    pessoa: {
      num: '9107',
      nome: 'Paulo Exemplo',
      funcao: 'Tradutor externo',
      email: 'paulo.exemplo@exemplo.invalid',
      telefone: FONE,
      obs: `${AVISO_TESTE} Desativado de propósito.`,
      ativo: false,
      pendente: false,
    },
    externo: {
      categorias: ['simples'],
      variante: null,
      forma_pagamento: 'pix',
      pagamento_modo: 'dias',
      pagamento_dias: 30,
      pagamento_texto: null,
    },
    pares: [['fr', 'pt']],
    prioridades: { assinatura: false, traducao: true },
    regras: [{ chave: 'trd', etapa_cod: 'TRD', direcao: 'traducao', unidade: 'lauda', valor: 38 }],
    sensiveis: { documento: DOC_PF, titular: 'Paulo Exemplo', dados_pagamento: pagamento('07') },
  },
  {
    // Tradutor do exterior, tudo em reais (T-140); um valor "a combinar" (manual). Pagamento antecipado (legado).
    chave: 'ext-08',
    pessoa: {
      num: '9108',
      nome: 'Quenia Exemplo',
      funcao: 'Tradutor externo',
      email: 'quenia.exemplo@exemplo.invalid',
      telefone: FONE,
      obs: AVISO_TESTE,
      ativo: true,
      pendente: false,
    },
    externo: {
      categorias: ['simples'],
      variante: null,
      forma_pagamento: 'transferencia',
      pagamento_modo: 'antecipado',
      pagamento_dias: null,
      pagamento_texto: null,
    },
    pares: [
      ['pt', 'en'],
      ['pt', 'de'],
    ],
    prioridades: { assinatura: false, traducao: true },
    regras: [
      // As chaves 'trd-usd', 'trd-eur' e 'servico-cad' vêm de quando as regras eram em outra moeda (T-122); ficam
      // iguais para manter os mesmos ids na homologação (as linhas são atualizadas, não recriadas).
      { chave: 'trd-usd', etapa_cod: 'TRD', direcao: 'versao', unidade: 'lauda', valor: 18.5 },
      { chave: 'trd-eur', etapa_cod: 'TRD', direcao: 'traducao', unidade: 'palavra', valor: 0.08 },
      { chave: 'servico-cad', etapa_cod: null, direcao: null, unidade: 'fixo', valor: 200 },
      { chave: 'rev-manual', etapa_cod: 'REV', direcao: null, unidade: 'manual', valor: null },
    ],
    sensiveis: { documento: DOC_PF, titular: 'Quenia Exemplo', dados_pagamento: pagamento('08') },
  },
  {
    // Valor zero (cobrança isenta).
    chave: 'ext-09',
    pessoa: {
      num: '9109',
      nome: 'Rui Exemplo',
      funcao: 'Tradutor externo',
      email: 'rui.exemplo@exemplo.invalid',
      telefone: FONE,
      obs: AVISO_TESTE,
      ativo: true,
      pendente: false,
    },
    externo: {
      categorias: ['simples'],
      variante: null,
      forma_pagamento: 'boleto',
      pagamento_modo: 'combinado',
      pagamento_dias: null,
      pagamento_texto: null,
    },
    pares: [['it', 'pt']],
    prioridades: { assinatura: false, traducao: false },
    regras: [{ chave: 'trd-zero', etapa_cod: 'TRD', direcao: null, unidade: 'lauda', valor: 0 }],
    sensiveis: { documento: DOC_PF, titular: 'Rui Exemplo', dados_pagamento: pagamento('09') },
  },
]
