// Casos de bucket do Storage do teste de permissões (T-66). A matriz vem de docs/14 §13 conferida com as políticas
// de storage.objects na migração. Nada é gravado: a leitura baixa um objeto que já existe e o envio só é tentado por
// quem NÃO pode enviar (quem pode é conferido em scripts/testes-banco/documentos.sql, numa transação desfeita).

const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
const CCF = ['coordenacao', 'comercial', 'financeiro']

export const BUCKETS = [
  {
    bucket: 'modelos',
    migracao: '20261207120000_modelos_word.sql',
    // Testemunha: o arquivo de um modelo já enviado (o bloco "modelos" dos dados de teste envia os dois).
    testemunha: async (coordenacao) => {
      const { data, error } = await coordenacao
        .from('modelos_documento')
        .select('arquivo_path')
        .not('arquivo_path', 'is', null)
        .order('codigo')
        .limit(1)
      if (error) return null
      return data?.[0]?.arquivo_path ?? null
    },
    leitura: ['coordenacao', 'comercial'],
    envio: ['coordenacao'],
    caminhoEnvio: (perfil) => `word/padrao/teste-rls-${perfil}.docx`,
    tipoEnvio: DOCX,
  },
  // T-83: PDF da nota. Testemunha: o PDF da nota do bloco "financeiro" dos dados de teste.
  {
    bucket: 'notas',
    migracao: '20261208140100_financeiro_buckets.sql',
    testemunha: async (coordenacao) => {
      const { data, error } = await coordenacao
        .from('documentos_fiscais')
        .select('pdf_path')
        .not('pdf_path', 'is', null)
        .order('criado_em')
        .limit(1)
      if (error) return null
      return data?.[0]?.pdf_path ?? null
    },
    leitura: CCF,
    envio: CCF,
    caminhoEnvio: (perfil) => `2026/teste-rls-${perfil}.pdf`,
    tipoEnvio: 'application/pdf',
  },
  // T-83 R8: comprovante de pagamento do cliente, no job (o comercial também envia). Testemunha: o comprovante do job
  // do bloco "financeiro" dos dados de teste.
  {
    bucket: 'comprovantes-recebimento',
    migracao: '20261208140100_financeiro_buckets.sql',
    testemunha: async (coordenacao) => {
      const { data, error } = await coordenacao
        .from('jobs')
        .select('comprovante_path')
        .not('comprovante_path', 'is', null)
        .order('criado_em')
        .limit(1)
      if (error) return null
      return data?.[0]?.comprovante_path ?? null
    },
    leitura: CCF,
    envio: CCF,
    caminhoEnvio: (perfil) => `2026/teste-rls-${perfil}.png`,
    tipoEnvio: 'image/png',
  },
]
