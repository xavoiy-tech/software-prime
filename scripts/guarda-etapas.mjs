// Guarda da T-125: comercial e financeiro não leem etapas, partes nem executores, e o banco vai deixar de entregá-los
// (docs/03 linhas 8, 9 e 26). Depois do corte, ler `job_etapas(...)` embutido numa tela desses perfis devolve lista vazia
// SEM erro e o status do job sairia errado em silêncio. Por isso:
//  1. As tabelas de etapas e partes só aparecem em `src/lib/jobs.ts`, dentro dos blocos `[leitura-completa]` (leitura da
//     coordenação), e em `src/lib/meusServicos.ts` (o executor lê só a própria parte). Em mais nenhum arquivo de src/ que
//     não seja de domínio, teste ou os tipos gerados.
//  2. A leitura completa (`useJobsDaLista`, `useJob`, `lerJob`, `chaveDoJob`) só nas telas da coordenação e em src/lib.
//  3. `leituraParaCustos` (job sem as etapas de interno) só é usado em `src/lib/custosDosJobs.ts`: ele não serve para status
//     nem lista.
// Comentários não contam. Função pura: recebe os arquivos e devolve os problemas.

const TABELAS = /\b(job_etapas|job_etapa_partes|parte_arquivos|parte_arquivo_palavras|trabalho_eventos)\b/
const PODEM_LER_TUDO = ['src/lib/meusServicos.ts']
const COM_BLOCOS = 'src/lib/jobs.ts'
// Leitura completa (com etapas): só as telas da coordenação (e src/lib). Em tela de comercial ou financeiro ela devolveria
// etapas vazias sem erro depois do corte e o status sairia errado em silêncio.
const LEITURA_COMPLETA = /\b(useJobsDaLista|useJob|lerJob|chaveDoJob)\b/
const TELAS_DA_COORDENACAO = [
  'src/app/jobs/Jobs.tsx',
  'src/app/jobs/JanelaDoJob.tsx',
  'src/app/painel/VisaoGeral.tsx',
  'src/app/executores/ExecutoresDaCoordenacao.tsx',
]
const USA_LEITURA_PARA_CUSTOS = 'src/lib/custosDosJobs.ts'

const semComentarios = (texto) => texto.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/[^\n]*/g, '$1')

/** Tira os blocos `// [leitura-completa:inicio]` ... `// [leitura-completa:fim]`; devolve o resto e os erros de pareamento. */
function semOsBlocos(texto) {
  const linhas = texto.split('\n')
  const resto = []
  const erros = []
  let dentro = false
  for (const l of linhas) {
    if (/\[leitura-completa:inicio\]/.test(l)) {
      if (dentro) erros.push('bloco [leitura-completa:inicio] dentro de outro')
      dentro = true
    } else if (/\[leitura-completa:fim\]/.test(l)) {
      if (!dentro) erros.push('[leitura-completa:fim] sem início')
      dentro = false
    } else if (!dentro) resto.push(l)
  }
  if (dentro) erros.push('bloco [leitura-completa:inicio] sem fim')
  return { resto: resto.join('\n'), erros }
}

/**
 * @param {Record<string, string>} arquivos caminho relativo (com /) -> texto, de tudo que está em src/
 * @returns {string[]} problemas
 */
export function problemasDeLeituraDeEtapas(arquivos) {
  const problemas = []
  for (const [caminho, texto] of Object.entries(arquivos)) {
    if (!/^src\/.+\.(ts|tsx)$/.test(caminho)) continue
    if (/\.test\.(ts|tsx)$/.test(caminho) || caminho === 'src/lib/database.types.ts') continue
    if (caminho.startsWith('src/domain/')) continue
    if (PODEM_LER_TUDO.includes(caminho)) continue

    let codigo = texto
    if (caminho === COM_BLOCOS) {
      const { resto, erros } = semOsBlocos(texto)
      for (const e of erros) problemas.push(`${caminho}: ${e}`)
      codigo = resto
    }
    const achou = semComentarios(codigo).match(TABELAS)
    if (achou)
      problemas.push(
        `${caminho} lê ${achou[1]}: comercial e financeiro não leem etapas, partes nem executores (T-125). Use a leitura resumida (useJobsResumidos, useJobResumido) e, para o custo, src/lib/custosDosJobs.ts; a leitura completa é só da coordenação, nos blocos [leitura-completa] de src/lib/jobs.ts`,
      )
  }
  for (const [caminho, texto] of Object.entries(arquivos)) {
    if (!/^src\/.+\.(ts|tsx)$/.test(caminho) || /\.test\.(ts|tsx)$/.test(caminho)) continue
    if (caminho.startsWith('src/domain/') || caminho.startsWith('src/lib/') || TELAS_DA_COORDENACAO.includes(caminho))
      continue
    const completa = semComentarios(texto).match(LEITURA_COMPLETA)
    if (completa)
      problemas.push(
        `${caminho} usa ${completa[1]}, a leitura completa (com etapas) da coordenação: comercial e financeiro usam useJobsResumidos e useJobResumido (T-125)`,
      )
  }
  for (const [caminho, texto] of Object.entries(arquivos)) {
    if (!/^src\/.+\.(ts|tsx)$/.test(caminho) || /\.test\.(ts|tsx)$/.test(caminho)) continue
    if (caminho === USA_LEITURA_PARA_CUSTOS || caminho === 'src/domain/job/leituraParaCustos.ts') continue
    // Só os tipos (`import type`) podem ser usados em outros lugares.
    const semTipos = semComentarios(texto).replace(/import\s+type\s+[^;]*?from\s+['"][^'"]*leituraParaCustos['"]/g, '')
    if (/\bleituraParaCustos\b/.test(semTipos))
      problemas.push(
        `${caminho} usa leituraParaCustos: o job que ela monta não tem as etapas de quem não é externo e não serve para status nem lista; use filaParaCustos de ${USA_LEITURA_PARA_CUSTOS}`,
      )
  }
  return problemas
}
