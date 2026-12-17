import { hoje } from '../domain/diasUteis'
import { type Conjunto, nomeDoArquivo } from '../domain/exportacao'
import { registrarErro } from './erros'
import { type ClienteDeLeitura, ErroDeExportacao, gerarCsvDoConjunto, mensagemDaExportacao } from './exportacaoLeitura'
import { supabase } from './supabase'
import { entregarArquivo } from './word/bucket'

// Baixar um conjunto da tela "Exportar dados" (T-103). Lê todas as linhas (paginado), registra o download no banco
// (quem, quando, qual conjunto, quantas linhas; nenhum valor) e só então entrega o arquivo: se o registro falhar,
// o arquivo não sai (a trilha é parte da regra).

/** Baixa o conjunto; devolve quantas linhas de dados o arquivo tem. Falha lança `ErroDeExportacao` (texto em português). */
export async function baixarConjunto(conjunto: Conjunto): Promise<number> {
  try {
    const { csv, linhas } = await gerarCsvDoConjunto(supabase as unknown as ClienteDeLeitura, conjunto)
    const { error } = await supabase.rpc('registrar_exportacao', { p_conjunto: conjunto.id, p_linhas: linhas })
    if (error) throw error
    entregarArquivo(new TextEncoder().encode(csv), nomeDoArquivo(conjunto.id, hoje()), 'text/csv;charset=utf-8')
    return linhas
  } catch (erro) {
    // A falha entra no registro do sistema (T-10); quem usa vê só a mensagem em português.
    registrarErro(erro instanceof ErroDeExportacao && erro.cause ? erro.cause : erro, 'leitura')
    throw erro instanceof ErroDeExportacao ? erro : new ErroDeExportacao(mensagemDaExportacao(erro), erro)
  }
}
