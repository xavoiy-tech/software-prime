// Partes e parciais de uma etapa (T-46; docs/05 "Processo" e "Avanço", docs/02 "Partes" e "Parcial/PC",
// docs/12 §2 "Parciais" e "escolher executor numa etapa com 2+ arquivos divide automaticamente",
// docs/14 §6 job_etapa_partes, parte_arquivos, job_parciais, tipos_etapa.replica_parcial).
// Regras puras, sem banco e sem tela. Referências do protótipo (prototipo/index.html):
// arqLbl l.555, dividir l.556-558, arqLabels l.566, partLabels l.568, palArqsDe l.570, pcNome/pagU l.709-710,
// escolha de executor que divide sozinha l.1327, mesmoGr l.1539, isPC/pcPags/pcPanel l.1543-1546,
// qPartes l.1573-1575, syncQ l.1576, qmvParte l.1664, qpcGo l.1666-1669, qdiv/qparte/qrmParte/qjunta l.1670-1672.
//
// O modelo guarda arquivos por id; o rótulo "01-03" é só a forma de mostrar e de digitar (posição do arquivo
// na lista do item, a partir de 1). A regra trabalha com ids e posições; quem chama converte.
//
// Diferenças deliberadas em relação ao protótipo:
// - Rótulo de arquivos (R1): posição 0 e posição acima do total de arquivos do item viram erro (o protótipo
//   aceitava "0" e ignorava a posição inexistente, contando 0 página).
// - Desfazer divisão (R5): as palavras da etapa passam a ser a soma das partes quando todas têm palavras
//   (o protótipo deixava as palavras como estavam antes de dividir).
// - Prazo da etapa (R7): a hora acompanha a parte de maior prazo (o protótipo não trata a hora da etapa);
//   as partes novas herdam também a hora (o protótipo a zerava).
// - Parciais (R8): um intervalo contínuo por parcial (job_parciais guarda pagina_de e pagina_ate; o protótipo
//   aceitava "1-5, 8-10"); qualquer pedaço ilegível recusa a linha inteira (o protótipo contava "1-5, abc" como
//   5 páginas); sobreposição entre parciais e página acima do total do arquivo viram aviso, não bloqueio.
// - Validação (R12): nova; o protótipo só tolerava texto livre.
// - Andamento não se perde (R13, regra 7 do AGENTS.md): dividir, desfazer, remover parte e criar parciais
//   recusam se a parte atingida já foi iniciada ou concluída; replicar pula a etapa que já começou (o
//   protótipo apagava as partes e as marcas de início e conclusão).
// - Intervalo da parcial pela parte (T-71 R11): a parte guarda o intervalo da sua parcial (`parcial`); a busca por
//   número e arquivo fica só como reserva. Duas parciais "PC1" do mesmo arquivo em etapas diferentes não se misturam.
// - Página acima do total (T-71 R12): o aviso compara com o total de páginas do arquivo (`paginasTotais`), não com a
//   seleção de páginas.
//
// As funções não alteram a entrada. Datas são texto "AAAA-MM-DD" e horas "HH:MM", comparadas como texto.
// Nada de sigla de etapa, de idioma ou de nome de pessoa (regra 10): a replicação lê `replicaParcial` e a
// preparação vem por parâmetro.

import { type EtapaParaAndamento, etapaConcluida, mesmoGrupo } from './andamento'

export type Resultado<T> = { ok: true; valor: T } | { ok: false; erro: string }

export interface ArquivoParaDivisao {
  id: string
  nome: string
  /** Palavras do arquivo no item (arqPal). */
  palavras: number | null
  /** Já com a seleção de páginas (paginasUsadas de arquivos.ts); 0 = desconhecido. */
  paginas: number
  /** Total de páginas do arquivo, sem a seleção (T-71 R12); ausente = `paginas`. 0 = desconhecido. */
  paginasTotais?: number
}

/** Arquivo e páginas de uma parcial (job_parciais), guardados na parte que a usa (T-71 R11). */
export interface IntervaloDaParcial {
  arquivoId: string
  paginaDe: number
  paginaAte: number
}

export interface ParteDaEtapa {
  /** Ausente na parte nova. */
  id?: string
  arquivoIds: string[]
  /** PC1, PC2…; nulo fora de parcial. */
  parcialNumero: number | null
  /** Intervalo da parcial desta parte (job_parciais pela parcial_id); ausente = procurar pelo número. */
  parcial?: IntervaloDaParcial | null
  executorId: string | null
  /** 'AAAA-MM-DD'. */
  prazo: string | null
  /** 'HH:MM'. */
  hora: string | null
  palavras: number | null
  iniciada: boolean
  pausada: boolean
  concluida: boolean
}

export interface ParcialDoItem {
  numero: number
  arquivoId: string
  paginaDe: number
  paginaAte: number
}

export interface EtapaParaReplicar {
  id: string
  itemId: string
  destinoId: string | null
  ordem: number
  /** tipos_etapa.replica_parcial. */
  replicaParcial: boolean
  /** removida_em preenchido. */
  removida?: boolean
  partes: readonly ParteDaEtapa[]
}

export type MotivoPulada = 'concluida' | 'nao_replica' | 'ja_comecou'

export interface ResultadoReplicacao {
  replicadas: { etapaId: string; partes: ParteDaEtapa[] }[]
  puladas: { etapaId: string; motivo: MotivoPulada }[]
}

export interface ResultadoParciais extends ResultadoReplicacao {
  parciais: ParcialDoItem[]
  /** Substitui as partes da etapa de origem. */
  partesDaEtapa: ParteDaEtapa[]
  avisos: string[]
}

export interface ValidacaoPartes {
  erros: string[]
  avisos: string[]
}

const ok = <T>(valor: T): Resultado<T> => ({ ok: true, valor })
const erro = (mensagem: string): Resultado<never> => ({ ok: false, erro: mensagem })

const LIMITE_INTERVALO = 200
const INTERVALO = /^(\d+)\s*(?:-|–|até|a)\s*(\d+)$/i

const dois = (n: number): string => String(n).padStart(2, '0')

function copiar(p: ParteDaEtapa): ParteDaEtapa {
  return { ...p, arquivoIds: [...p.arquivoIds], ...(p.parcial ? { parcial: { ...p.parcial } } : {}) }
}

function parteNova(o: Partial<ParteDaEtapa> = {}): ParteDaEtapa {
  return {
    arquivoIds: [],
    parcialNumero: null,
    executorId: null,
    prazo: null,
    hora: null,
    palavras: null,
    iniciada: false,
    pausada: false,
    concluida: false,
    ...o,
  }
}

const comAndamento = (partes: readonly ParteDaEtapa[]): boolean => partes.some((p) => p.iniciada || p.concluida)

const recusaPorAndamento = (acao: string) =>
  erro(`Esta etapa já tem parte iniciada ou concluída: não dá para ${acao} sem perder o andamento.`)

// ---------------------------------------------------------------------------
// R1, R2: rótulo de arquivos

/**
 * `partLabels` (l.568). Posições (a partir de 1) de "01-03", "1 a 3", "1 até 3", "1, 3; 5", sem repetir,
 * na ordem digitada. Vazio = nenhum arquivo (não é erro).
 */
export function lerRotuloDeArquivos(texto: string, totalArquivos: number): Resultado<number[]> {
  const posicoes: number[] = []
  const vistas = new Set<number>()
  const entrar = (n: number) => {
    if (!vistas.has(n)) {
      vistas.add(n)
      posicoes.push(n)
    }
  }
  for (const bruto of String(texto ?? '').split(/[,;]+/)) {
    const trecho = bruto.trim()
    if (!trecho) continue
    const m = trecho.match(INTERVALO)
    let de: number
    let ate: number
    if (m) {
      de = Number(m[1])
      ate = Number(m[2])
    } else if (/^\d+$/.test(trecho)) {
      de = ate = Number(trecho)
    } else {
      return erro(`Arquivos inválidos: "${trecho}". Use números como 03 ou intervalos como 01-03.`)
    }
    if (de < 1) return erro(`Arquivos inválidos: "${trecho}". A numeração começa em 01.`)
    if (ate < de) return erro(`Arquivos inválidos: "${trecho}". O fim vem antes do início.`)
    if (ate - de + 1 > LIMITE_INTERVALO) {
      return erro(`Arquivos inválidos: "${trecho}". O intervalo passa de ${LIMITE_INTERVALO} arquivos.`)
    }
    if (ate > totalArquivos) {
      return erro(
        `Arquivos inválidos: "${trecho}". O item tem ${totalArquivos} arquivo${totalArquivos === 1 ? '' : 's'}.`,
      )
    }
    for (let k = de; k <= ate; k++) entrar(k)
  }
  return ok(posicoes)
}

/** `arqLbl` (l.555) e `dividir` (l.558): "01", "01-02", "01-03, 05". */
export function escreverRotuloDeArquivos(posicoes: readonly number[]): string {
  const ord = [...new Set(posicoes)].sort((a, b) => a - b)
  const trechos: string[] = []
  let i = 0
  while (i < ord.length) {
    let j = i
    while (j + 1 < ord.length && ord[j + 1] === ord[j] + 1) j++
    trechos.push(j > i ? `${dois(ord[i])}-${dois(ord[j])}` : dois(ord[i]))
    i = j + 1
  }
  return trechos.join(', ')
}

/** Rótulo mostrado da parte: "PC1" na parcial; senão as posições dos arquivos ("01-03"). */
export function rotuloDaParte(
  parte: Pick<ParteDaEtapa, 'arquivoIds' | 'parcialNumero'>,
  arquivos: readonly ArquivoParaDivisao[],
): string {
  if (parte.parcialNumero !== null) return `PC${parte.parcialNumero}`
  const posicoes = parte.arquivoIds.map((id) => arquivos.findIndex((a) => a.id === id) + 1).filter((n) => n > 0)
  return escreverRotuloDeArquivos(posicoes)
}

/** Texto digitado ("01-03") para ids de arquivo do item. Junta R1 e a posição → id, para a tela. */
export function arquivoIdsDoRotulo(texto: string, arquivos: readonly ArquivoParaDivisao[]): Resultado<string[]> {
  const r = lerRotuloDeArquivos(texto, arquivos.length)
  if (!r.ok) return r
  return ok(r.valor.map((n) => arquivos[n - 1].id))
}

// ---------------------------------------------------------------------------
// R7: executor principal e prazo da etapa

/** `syncQ` (l.1576): o executor que aparece em mais partes (conta as concluídas); empate: o primeiro. */
export function executorPrincipal(partes: readonly Pick<ParteDaEtapa, 'executorId'>[]): string | null {
  const contagem = new Map<string, number>()
  for (const p of partes) {
    if (p.executorId) contagem.set(p.executorId, (contagem.get(p.executorId) ?? 0) + 1)
  }
  let melhor: string | null = null
  let max = 0
  for (const [id, n] of contagem) {
    if (n > max) {
      melhor = id
      max = n
    }
  }
  return melhor
}

/** `syncQ` (l.1576): o maior prazo entre as partes; a hora acompanha a parte de maior prazo (empate: a maior hora). */
export function prazoDaEtapa(
  partes: readonly Pick<ParteDaEtapa, 'prazo' | 'hora'>[],
): { prazo: string; hora: string | null } | null {
  let prazo: string | null = null
  for (const p of partes) if (p.prazo && (prazo === null || p.prazo > prazo)) prazo = p.prazo
  if (prazo === null) return null
  let hora: string | null = null
  for (const p of partes) if (p.prazo === prazo && p.hora && (hora === null || p.hora > hora)) hora = p.hora
  return { prazo, hora }
}

interface BaseDaEtapa {
  executorId: string | null
  prazo: string | null
  hora: string | null
}

function baseDaEtapa(partes: readonly ParteDaEtapa[]): BaseDaEtapa {
  const pz = prazoDaEtapa(partes)
  return { executorId: executorPrincipal(partes), prazo: pz?.prazo ?? null, hora: pz?.hora ?? null }
}

/** Base ao dividir de novo (`qdiv`, l.1670): o primeiro executor encontrado entre as partes (`find(q=>q.exec)`). */
function baseParaDividir(partes: readonly ParteDaEtapa[]): BaseDaEtapa {
  return { ...baseDaEtapa(partes), executorId: partes.find((p) => p.executorId)?.executorId ?? null }
}

// ---------------------------------------------------------------------------
// R3, R4: dividir

/**
 * `dividir(…,'um')` (l.557). Uma parte por arquivo, na ordem da lista, com executor, prazo e hora da etapa.
 * Palavras: as da preparação anterior (`palArqsDe`, l.570; por id de arquivo) e, se não houver, as do arquivo.
 * Se a preparação trouxe só alguns arquivos, só esses viram parte. Item com 0 ou 1 arquivo: 1 parte.
 */
export function dividirUmPorArquivo(
  partes: readonly ParteDaEtapa[],
  arquivos: readonly ArquivoParaDivisao[],
  palavrasDaPreparacao?: ReadonlyMap<string, number>,
): Resultado<ParteDaEtapa[]> {
  if (arquivos.length < 2) return desfazerDivisao(partes)
  if (comAndamento(partes)) return recusaPorAndamento('dividir de novo')
  const base = baseParaDividir(partes)
  const daPreparacao = palavrasDaPreparacao && palavrasDaPreparacao.size > 0 ? palavrasDaPreparacao : null
  let escolhidos = daPreparacao ? arquivos.filter((a) => daPreparacao.has(a.id)) : [...arquivos]
  const usaPreparacao = escolhidos.length > 0 && daPreparacao !== null
  if (escolhidos.length === 0) escolhidos = [...arquivos]
  return ok(
    escolhidos.map((a) =>
      parteNova({
        ...base,
        arquivoIds: [a.id],
        palavras: (usaPreparacao ? daPreparacao?.get(a.id) : undefined) ?? a.palavras ?? null,
      }),
    ),
  )
}

/**
 * `dividir(…,'metades')` (l.558). Com N ≥ 2 arquivos: a 1ª parte fica com os ceil(N/2) primeiros e o
 * executor da etapa; a 2ª com os demais e sem executor. Com menos de 2: duas partes sem arquivos.
 */
export function dividirEmMetades(
  partes: readonly ParteDaEtapa[],
  arquivos: readonly ArquivoParaDivisao[],
): Resultado<ParteDaEtapa[]> {
  if (comAndamento(partes)) return recusaPorAndamento('dividir de novo')
  const base = baseParaDividir(partes)
  const n = arquivos.length
  if (n < 2) return ok([parteNova(base), parteNova({ ...base, executorId: null })])
  const h = Math.ceil(n / 2)
  return ok([
    parteNova({ ...base, arquivoIds: arquivos.slice(0, h).map((a) => a.id) }),
    parteNova({ ...base, executorId: null, arquivoIds: arquivos.slice(h).map((a) => a.id) }),
  ])
}

// ---------------------------------------------------------------------------
// R5, R6: desfazer, remover, mover, acrescentar

/**
 * `qjunta` (l.1670-1671). Volta a 1 parte sem arquivos e sem parcial, com o primeiro executor encontrado,
 * o prazo da etapa e as palavras somadas quando todas as partes têm palavras. Etapa de 1 parte: igual.
 */
export function desfazerDivisao(partes: readonly ParteDaEtapa[]): Resultado<ParteDaEtapa[]> {
  if (partes.length <= 1) return ok(partes.map(copiar))
  if (comAndamento(partes)) return recusaPorAndamento('desfazer a divisão')
  const pz = prazoDaEtapa(partes)
  const todasComPalavras = partes.every((p) => p.palavras !== null)
  return ok([
    parteNova({
      executorId: partes.find((p) => p.executorId)?.executorId ?? null,
      prazo: pz?.prazo ?? null,
      hora: pz?.hora ?? null,
      palavras: todasComPalavras ? partes.reduce((s, p) => s + (p.palavras ?? 0), 0) : null,
    }),
  ])
}

/** `qrmParte` (l.1672). Não deixa com 1 parte só e não remove parte iniciada ou concluída. */
export function removerParte(partes: readonly ParteDaEtapa[], indice: number): Resultado<ParteDaEtapa[]> {
  if (!Number.isInteger(indice) || indice < 0 || indice >= partes.length) return erro('Parte não encontrada.')
  if (partes.length <= 1) return erro('A etapa precisa ter pelo menos uma parte.')
  const alvo = partes[indice]
  if (alvo.iniciada || alvo.concluida) return recusaPorAndamento('remover esta parte')
  return ok(partes.filter((_, i) => i !== indice).map(copiar))
}

/** `qmvParte` (l.1664). Troca a parte com a vizinha; no começo ou no fim não faz nada. */
export function moverParte(partes: readonly ParteDaEtapa[], indice: number, direcao: -1 | 1): ParteDaEtapa[] {
  const lista = partes.map(copiar)
  const destino = indice + direcao
  if (!Number.isInteger(indice) || indice < 0 || indice >= lista.length || destino < 0 || destino >= lista.length) {
    return lista
  }
  ;[lista[indice], lista[destino]] = [lista[destino], lista[indice]]
  return lista
}

/** `qparte` (l.1671). Parte vazia com o prazo (e a hora) da etapa. */
export function acrescentarParte(partes: readonly ParteDaEtapa[]): ParteDaEtapa[] {
  const pz = prazoDaEtapa(partes)
  return [...partes.map(copiar), parteNova({ prazo: pz?.prazo ?? null, hora: pz?.hora ?? null })]
}

// ---------------------------------------------------------------------------
// R8: parciais

/** `pcPags` (l.1544), limitado a um intervalo contínuo: "1-69", "70", "1 a 69", "1 até 69". */
export function lerIntervaloDePaginas(texto: string): Resultado<{ de: number; ate: number }> {
  const t = String(texto ?? '').trim()
  const invalido = erro(`Intervalo inválido: ${t}`)
  const m = t.match(INTERVALO)
  let de: number
  let ate: number
  if (m) {
    de = Number(m[1])
    ate = Number(m[2])
  } else if (/^\d+$/.test(t)) {
    de = ate = Number(t)
  } else return invalido
  if (de < 1 || ate < de) return invalido
  return ok({ de, ate })
}

/** Avisos (R8c, R12): parciais do mesmo arquivo que se sobrepõem e página acima do total do arquivo. */
function avisosDeParciais(parciais: readonly ParcialDoItem[], arquivos: readonly ArquivoParaDivisao[]): string[] {
  const avisos: string[] = []
  for (const p of parciais) {
    const arq = arquivos.find((a) => a.id === p.arquivoId)
    const total = arq ? (arq.paginasTotais ?? arq.paginas) : 0
    if (arq && total > 0 && p.paginaAte > total) {
      avisos.push(`PC${p.numero} vai até a página ${p.paginaAte}, mas o arquivo ${arq.nome} tem ${total} páginas.`)
    }
  }
  for (let i = 0; i < parciais.length; i++) {
    for (let j = i + 1; j < parciais.length; j++) {
      const a = parciais[i]
      const b = parciais[j]
      if (a.arquivoId === b.arquivoId && a.paginaDe <= b.paginaAte && b.paginaDe <= a.paginaAte) {
        avisos.push(
          `PC${a.numero} e PC${b.numero} se sobrepõem nas páginas ${Math.max(a.paginaDe, b.paginaDe)} a ${Math.min(a.paginaAte, b.paginaAte)}.`,
        )
      }
    }
  }
  return avisos
}

function partesDasParciais(parciais: readonly ParcialDoItem[], base: BaseDaEtapa): ParteDaEtapa[] {
  return parciais.map((p) =>
    parteNova({
      ...base,
      arquivoIds: [p.arquivoId],
      parcialNumero: p.numero,
      parcial: { arquivoId: p.arquivoId, paginaDe: p.paginaDe, paginaAte: p.paginaAte },
    }),
  )
}

export interface EntradaParciais {
  /** Etapa de origem: onde as parciais são criadas. */
  origem: Pick<EtapaParaReplicar, 'id' | 'itemId' | 'destinoId' | 'ordem'>
  /** Partes atuais da etapa de origem. */
  partes: readonly ParteDaEtapa[]
  arquivoId: string
  /** Uma linha de páginas por parcial, em ordem ("1-69", "70-160"). */
  linhas: readonly string[]
  arquivos: readonly ArquivoParaDivisao[]
  /** Todas as etapas do job (só as de `ordem` maior que a da origem entram). */
  etapasSeguintes: readonly EtapaParaReplicar[]
  /** "Usar as mesmas parciais nas etapas seguintes" (ligada por padrão na tela). */
  replicar: boolean
  /** O item tem um destino só: preparação e destino contam como o mesmo grupo. */
  destinoUnico?: boolean
}

/**
 * `qpcGo` (l.1666-1669). Substitui as partes da etapa por PC1, PC2… (executor principal e prazo da etapa)
 * e, se `replicar`, copia as parciais para as etapas seguintes (R9).
 */
export function criarParciais(entrada: EntradaParciais): Resultado<ResultadoParciais> {
  const linhas = entrada.linhas.map((l) => String(l ?? '').trim()).filter(Boolean)
  if (linhas.length === 0) return erro('Informe as páginas de cada parcial')
  const intervalos: { de: number; ate: number }[] = []
  for (const l of linhas) {
    const r = lerIntervaloDePaginas(l)
    if (!r.ok) return r
    intervalos.push(r.valor)
  }
  if (linhas.length < 2) return erro('Informe pelo menos duas parciais')
  if (!entrada.arquivos.some((a) => a.id === entrada.arquivoId)) return erro('Arquivo não encontrado neste item.')
  if (comAndamento(entrada.partes)) return recusaPorAndamento('criar parciais')

  const parciais: ParcialDoItem[] = intervalos.map((iv, k) => ({
    numero: k + 1,
    arquivoId: entrada.arquivoId,
    paginaDe: iv.de,
    paginaAte: iv.ate,
  }))
  const replicacao: ResultadoReplicacao = entrada.replicar
    ? replicarParciais(entrada.origem, parciais, entrada.etapasSeguintes, { destinoUnico: entrada.destinoUnico })
    : { replicadas: [], puladas: [] }
  return ok({
    parciais,
    partesDaEtapa: partesDasParciais(parciais, baseDaEtapa(entrada.partes)),
    ...replicacao,
    avisos: avisosDeParciais(parciais, entrada.arquivos),
  })
}

// ---------------------------------------------------------------------------
// R9: usar as parciais nas etapas seguintes

/** Etapa concluída = regra de `etapaConcluida` (andamento.ts), aplicada às partes desta etapa. */
function concluidaPorPartes(e: EtapaParaReplicar): boolean {
  return etapaConcluida({
    id: e.id,
    etapaCod: '',
    itemId: e.itemId,
    destinoId: e.destinoId,
    cadeia: 0,
    ordem: e.ordem,
    revisaoParalela: false,
    partes: e.partes.map((p, i) => ({
      id: p.id ?? String(i),
      executorId: p.executorId,
      executorExterno: false,
      iniciada: p.iniciada,
      pausada: p.pausada,
      concluida: p.concluida,
    })),
  } satisfies EtapaParaAndamento)
}

/**
 * `qpcGo` (l.1668). Copia as parciais para toda etapa posterior, do mesmo item e destino (item de destino
 * único: do mesmo item), que não foi removida, cujo tipo replica parcial e que ainda não começou. Cada
 * etapa copiada recebe as mesmas parciais com o seu executor principal e o seu prazo. Etapa anterior,
 * removida ou de outro grupo não entra nem aparece em `puladas`.
 */
export function replicarParciais(
  origem: Pick<EtapaParaReplicar, 'id' | 'itemId' | 'destinoId' | 'ordem'>,
  parciais: readonly ParcialDoItem[],
  etapas: readonly EtapaParaReplicar[],
  opcoes: { destinoUnico?: boolean } = {},
): ResultadoReplicacao {
  const resultado: ResultadoReplicacao = { replicadas: [], puladas: [] }
  for (const e of etapas) {
    if (e.id === origem.id || e.ordem <= origem.ordem || e.removida) continue
    const mesmo = opcoes.destinoUnico ? e.itemId === origem.itemId : mesmoGrupo(origem, e)
    if (!mesmo) continue
    if (concluidaPorPartes(e)) {
      resultado.puladas.push({ etapaId: e.id, motivo: 'concluida' })
    } else if (!e.replicaParcial) {
      resultado.puladas.push({ etapaId: e.id, motivo: 'nao_replica' })
    } else if (comAndamento(e.partes)) {
      resultado.puladas.push({ etapaId: e.id, motivo: 'ja_comecou' })
    } else {
      resultado.replicadas.push({ etapaId: e.id, partes: partesDasParciais(parciais, baseDaEtapa(e.partes)) })
    }
  }
  return resultado
}

// ---------------------------------------------------------------------------
// R10, R11, R12

/**
 * Intervalo da parcial de uma parte: o que a parte guarda (`parcial`, T-71 R11); sem ele, a parcial do item com o
 * mesmo número e um arquivo da parte e, por último, a primeira com o mesmo número. Fora de parcial: nulo.
 */
export function intervaloDaParte(
  parte: Pick<ParteDaEtapa, 'arquivoIds' | 'parcialNumero' | 'parcial'>,
  parciais: readonly ParcialDoItem[],
): IntervaloDaParcial | null {
  if (parte.parcialNumero === null) return null
  if (parte.parcial) return parte.parcial
  const pc =
    parciais.find((p) => p.numero === parte.parcialNumero && parte.arquivoIds.includes(p.arquivoId)) ??
    parciais.find((p) => p.numero === parte.parcialNumero)
  return pc ? { arquivoId: pc.arquivoId, paginaDe: pc.paginaDe, paginaAte: pc.paginaAte } : null
}

/**
 * `pagU` (l.710). Parcial: as páginas do intervalo da parte (`intervaloDaParte`). Com arquivos: soma das páginas de cada um (arquivo sem
 * página conhecida vale 0 e não cai no total do item). Sem arquivos: total de páginas de todos os arquivos.
 */
export function paginasDaParte(
  parte: Pick<ParteDaEtapa, 'arquivoIds' | 'parcialNumero' | 'parcial'>,
  arquivos: readonly ArquivoParaDivisao[],
  parciais: readonly ParcialDoItem[],
): number {
  if (parte.parcialNumero !== null) {
    const pc = intervaloDaParte(parte, parciais)
    return pc ? Math.max(0, pc.paginaAte - pc.paginaDe + 1) : 0
  }
  if (parte.arquivoIds.length === 0) return arquivos.reduce((s, a) => s + (a.paginas || 0), 0)
  return parte.arquivoIds.reduce((s, id) => s + (arquivos.find((a) => a.id === id)?.paginas || 0), 0)
}

/** l.1327: etapa de 1 parte, nada começou e o item tem 2 ou mais arquivos: ao escolher o executor, divide. */
export function deveDividirAoEscolherExecutor(
  partes: readonly ParteDaEtapa[],
  arquivos: readonly ArquivoParaDivisao[],
): boolean {
  return partes.length === 1 && !comAndamento(partes) && arquivos.length >= 2
}

/**
 * Erros: arquivo que não existe no item e parcial que não existe. Avisos (não impedem gravar): arquivo em duas
 * partes que não são parciais, arquivo do item sem parte (em etapa dividida) e parciais que se sobrepõem ou
 * passam do total de páginas. Rótulo ilegível é erro de `lerRotuloDeArquivos`/`arquivoIdsDoRotulo`, na digitação.
 */
export function validarPartes(
  partes: readonly ParteDaEtapa[],
  arquivos: readonly ArquivoParaDivisao[],
  parciais: readonly ParcialDoItem[],
): ValidacaoPartes {
  const erros: string[] = []
  const avisos: string[] = []
  const ids = new Set(arquivos.map((a) => a.id))
  partes.forEach((p, i) => {
    for (const id of p.arquivoIds) {
      if (!ids.has(id)) erros.push(`A parte ${i + 1} aponta para um arquivo que não existe neste item.`)
    }
    if (p.parcialNumero !== null && intervaloDaParte(p, parciais) === null) {
      erros.push(`A parte ${i + 1} usa a parcial PC${p.parcialNumero}, que não existe.`)
    }
  })
  const semCobertura = partes.length === 1 && partes[0].arquivoIds.length === 0
  for (const a of arquivos) {
    const normais = partes.filter((p) => p.parcialNumero === null && p.arquivoIds.includes(a.id)).length
    const emParcial = partes.some((p) => p.parcialNumero !== null && p.arquivoIds.includes(a.id))
    if (normais + (emParcial ? 1 : 0) > 1) avisos.push(`O arquivo ${a.nome} está em mais de uma parte.`)
    if (normais === 0 && !emParcial && !semCobertura) avisos.push(`O arquivo ${a.nome} não está em nenhuma parte.`)
  }
  // As parciais em uso, pelo intervalo de cada parte (T-71 R11), sem repetir a mesma parcial.
  const usadas = new Map<string, ParcialDoItem>()
  for (const p of partes) {
    const iv = intervaloDaParte(p, parciais)
    if (p.parcialNumero === null || iv === null) continue
    const pc: ParcialDoItem = { numero: p.parcialNumero, ...iv }
    usadas.set(`${pc.numero}|${pc.arquivoId}|${pc.paginaDe}|${pc.paginaAte}`, pc)
  }
  avisos.push(...avisosDeParciais([...usadas.values()], arquivos))
  return { erros, avisos }
}
