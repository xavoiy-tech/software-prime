// Entrada do login de teste da coordenação (T-107), sem rede: a decisão fica aqui para ser testada.
// Na limpeza, "não consegui entrar" só pode virar "nada a fazer" se a coordenação de teste JÁ foi limpa.
// Se ela ainda está ativa (ex.: a senha do arquivo mudou desde que se semeou), a senha do login de teste é
// ajustada com a chave de serviço e se tenta de novo; se mesmo assim não entrar, é FALHA (o comando termina com erro),
// para os feriados [TESTE] nunca ficarem ativos sem ninguém perceber.

/**
 * @param {object} p
 * @param {'semear'|'limpar'|'status'} p.modo
 * @param {() => Promise<{ error?: { message: string } | null }>} p.entrar tenta o login
 * @param {() => Promise<boolean>} p.pessoaAtiva a pessoa de coordenação de teste existe e está ativa?
 * @param {() => Promise<void>} p.corrigirSenha põe no login de teste a senha atual do arquivo
 * @returns {Promise<{ ok: true } | { pular: true } | { erro: string }>}
 */
export async function entrarComoCoordenacao({ modo, entrar, pessoaAtiva, corrigirSenha }) {
  const primeira = await entrar()
  if (!primeira.error) return { ok: true }
  if (modo !== 'limpar')
    return { erro: `Não consegui entrar com o login de teste da coordenação: ${primeira.error.message}` }

  if (!(await pessoaAtiva())) return { pular: true }

  await corrigirSenha()
  const segunda = await entrar()
  if (!segunda.error) return { ok: true }
  return {
    erro: `Não consegui entrar com o login de teste da coordenação para limpar feriados, configurações e assinaturas (${segunda.error.message}). Nada foi dado como limpo.`,
  }
}
