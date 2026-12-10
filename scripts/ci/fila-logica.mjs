// Fila única dos testes de homologação no CI (T-141): lógica pura, sem rede (a rede entra por funções recebidas).
// O banco decide a ordem (funções ci_fila_vez e ci_fila_sair); aqui ficam a identificação da execução e a espera.

/** Cada job tem uma vaga própria: execução + tentativa + nome do job (rls, e2e). */
export function identificarExecucao(env) {
  const run = String(env?.GITHUB_RUN_ID ?? '').trim()
  const tentativa = String(env?.GITHUB_RUN_ATTEMPT ?? '').trim()
  const job = String(env?.FILA_JOB ?? '').trim()
  if (!/^\d+$/.test(run) || !/^\d+$/.test(tentativa) || !/^[a-z0-9_-]{1,30}$/.test(job)) {
    throw new Error(
      'A fila só roda no GitHub Actions (faltam GITHUB_RUN_ID, GITHUB_RUN_ATTEMPT ou FILA_JOB). Localmente, não há fila.',
    )
  }
  return `${run}-${tentativa}-${job}`
}

export const INTERVALO_MS = 20_000
export const LIMITE_ESPERA_MS = 140 * 60_000
export const FALHAS_SEGUIDAS_MAX = 30 // 30 falhas x 20 s de pausa = cerca de 10 min no mínimo (mais se cada tentativa demorar) antes de desistir
export const AVISO_A_CADA_MS = 60_000

/**
 * Espera chegar a vez. `pedirVez()` devolve { frente: número } (0 = pode executar) ou { erro, fatal }.
 * Erro fatal (sem permissão, função inexistente) para na hora; erro de rede é tentado de novo, até
 * FALHAS_SEGUIDAS_MAX vezes seguidas. Passou do limite de espera: erro, e quem chamou sai da fila.
 * @returns {Promise<{ esperouMs: number }>}
 */
export async function esperarVez({
  pedirVez,
  dormir,
  agora,
  aviso,
  limiteMs = LIMITE_ESPERA_MS,
  intervaloMs = INTERVALO_MS,
  falhasMax = FALHAS_SEGUIDAS_MAX,
  avisoACadaMs = AVISO_A_CADA_MS,
}) {
  const inicio = agora()
  let falhas = 0
  let ultimoAviso = -Infinity
  let ultimaFrente = null
  for (;;) {
    const r = await pedirVez()
    if (r.erro) {
      if (r.fatal) throw new Error(r.erro)
      falhas += 1
      aviso(`Fila: falha passageira ${falhas}/${falhasMax} (${r.erro}); tento de novo.`)
      if (falhas >= falhasMax) throw new Error(`A fila não respondeu ${falhas} vezes seguidas (${r.erro}).`)
    } else {
      falhas = 0
      if (r.frente === 0) return { esperouMs: agora() - inicio }
      if (r.frente !== ultimaFrente || agora() - ultimoAviso >= avisoACadaMs) {
        aviso(
          `Na fila dos testes da homologação: ${r.frente} na frente. Espera até agora: ${Math.round((agora() - inicio) / 60_000)} min.`,
        )
        ultimaFrente = r.frente
        ultimoAviso = agora()
      }
    }
    if (agora() - inicio >= limiteMs) {
      throw new Error(
        `Esperou ${Math.round(limiteMs / 60_000)} minutos na fila dos testes da homologação sem chegar a vez. Rode o job de novo.`,
      )
    }
    await dormir(intervaloMs)
  }
}

/** Classifica o erro do banco: o que não adianta tentar de novo (permissão, função que não existe). */
export function classificarErro(error) {
  const codigo = error?.code ?? ''
  const msg = error?.message ?? 'sem mensagem'
  if (codigo === '42501')
    return { erro: 'o login de teste da coordenação não tem permissão na fila (42501).', fatal: true }
  if (codigo === 'PGRST202' || codigo === '42883')
    return {
      erro: 'a fila não existe na homologação: aplique a migração 20261209190000_fila_ci.sql (T-141).',
      fatal: true,
    }
  if (codigo === 'P0001') return { erro: `a fila recusou o pedido (${msg}).`, fatal: true }
  return { erro: `${msg}${codigo ? ` (${codigo})` : ''}`, fatal: false }
}

/** Resposta de ci_fila_vez: só um inteiro >= 0 vale. Vazia, nula ou estranha é falha passageira (nunca "é a sua vez"). */
export function interpretarFrente(dado) {
  if (Number.isInteger(dado) && dado >= 0) return { frente: dado }
  return { erro: 'a fila devolveu uma resposta vazia ou inválida', fatal: false }
}
