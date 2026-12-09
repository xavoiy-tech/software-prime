// Agrupamento das falhas registradas (T-10 B), sem rede. Entra só o que `npm run erros` lê da tabela erros_sistema;
// nenhum nome de pessoa: o perfil vem de `pessoas` pelo identificador e o identificador não sai daqui.

/** Chave do grupo: a mesma falha, na mesma tela e origem. */
const chaveDe = (e) => `${e.origem}|${e.rota ?? ''}|${e.codigo ?? ''}|${e.mensagem}`

/**
 * @param {{ criado_em: string, origem: string, rota?: string|null, mensagem: string, codigo?: string|null,
 *   versao?: string|null, pessoa_id: string }[]} erros
 * @param {Record<string, string|null>} perfilDe  id da pessoa → perfil
 * @returns {{ origem: string, rota: string, codigo: string, mensagem: string, vezes: number, primeira: string,
 *   ultima: string, versoes: string[], perfis: Record<string, number> }[]} do mais frequente para o menos
 */
export function agrupar(erros, perfilDe = {}) {
  const grupos = new Map()
  for (const e of erros) {
    const chave = chaveDe(e)
    let g = grupos.get(chave)
    if (!g) {
      g = {
        origem: e.origem,
        rota: e.rota ?? '',
        codigo: e.codigo ?? '',
        mensagem: e.mensagem,
        vezes: 0,
        primeira: e.criado_em,
        ultima: e.criado_em,
        versoes: new Set(),
        perfis: {},
      }
      grupos.set(chave, g)
    }
    g.vezes++
    if (Date.parse(e.criado_em) < Date.parse(g.primeira)) g.primeira = e.criado_em
    if (Date.parse(e.criado_em) > Date.parse(g.ultima)) g.ultima = e.criado_em
    if (e.versao) g.versoes.add(e.versao)
    const perfil = perfilDe[e.pessoa_id] ?? 'sem perfil'
    g.perfis[perfil] = (g.perfis[perfil] ?? 0) + 1
  }
  return [...grupos.values()]
    .map((g) => ({ ...g, versoes: [...g.versoes].sort() }))
    .sort((a, b) => b.vezes - a.vezes || Date.parse(b.ultima) - Date.parse(a.ultima))
}

const dataEmSaoPaulo = (iso) =>
  new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
    .format(new Date(iso))
    .replace(',', '')

/** Texto de um grupo, em português, para o terminal. */
export function descreverGrupo(g) {
  const perfis = Object.entries(g.perfis)
    .sort((a, b) => b[1] - a[1])
    .map(([p, n]) => `${p} ${n}`)
    .join(', ')
  const quando =
    g.vezes === 1 ? dataEmSaoPaulo(g.ultima) : `de ${dataEmSaoPaulo(g.primeira)} a ${dataEmSaoPaulo(g.ultima)}`
  return [
    `${g.vezes}x  ${g.mensagem}`,
    `     tela ${g.rota || '(sem endereço)'} · origem ${g.origem}${g.codigo ? ` · código ${g.codigo}` : ''}`,
    `     ${quando} · versão ${g.versoes.join(', ') || 'sem versão'} · perfil ${perfis}`,
  ].join('\n')
}
