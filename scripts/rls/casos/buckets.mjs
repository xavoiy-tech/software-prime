// Casos de bucket do Storage do teste de permissões (T-66). A matriz vem de docs/14 §13 conferida com as políticas
// de storage.objects na migração. Nada é gravado: a leitura baixa um objeto que já existe e o envio só é tentado por
// quem NÃO pode enviar (quem pode é conferido em scripts/testes-banco/documentos.sql, numa transação desfeita).

const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'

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
]
