import { describe, expect, it } from 'vitest'
import { catalogoDeTeste } from '@/testes/orcamento'
import { itemComLinhas } from '@/testes/subtotal'
import { formatarDinheiro } from '../formato'
import {
  type ArquivoGravavel,
  type DestinoGravavel,
  type ItemGravavel,
  novoItemGravavel,
  novoOrcamento,
  type OrcamentoGravavel,
} from '../orcamento/gravacao'
import { type ParametrosDoTotal, totalDoOrcamento } from '../orcamento/opcoes'
import {
  comValorMantido,
  type EtapaParaMudanca,
  estruturaDoJob,
  MSG_COORDENACAO_MANTEM_O_VALOR,
  MSG_DESCARTAR_SO_RETIRADA,
  MSG_RETIRADA,
  MSG_VALOR_COM_NOTA_OU_PAGAMENTO,
  MSG_VALOR_PAGO_SEM_NOTA,
  type ParteParaMudanca,
  retiradaDoPedido,
  valorMantidoNoJob,
  valorNovoDoJob,
} from './mudanca'
import {
  AVISO_COMECADO_COORDENACAO,
  acoesDaMudanca,
  linhasDoHistorico,
  type MudancaNoHistorico,
  opcoesDaRetirada,
  textoDaMudancaAguardando,
  textoDepoisDeTirar,
  textoDoQueSai,
} from './mudancaNoJob'

const catalogo = catalogoDeTeste()
const R = (centavos: number) => formatarDinheiro(centavos, 'BRL')

const arq = (id: string): ArquivoGravavel => ({
  id,
  nome: `${id}.pdf`,
  paginas: null,
  imagens: null,
  digitalizado: null,
  palavrasWord: null,
  duracaoSegundos: null,
  selecaoPaginas: '',
  palavras: null,
})
const dest = (id: string, idioma: string): DestinoGravavel => ({
  id,
  idioma,
  preco: 1000,
  precoVideo: null,
  precoLegendaMinuto: null,
  sujeitoAoMinimo: false,
  cotacao: null,
})
/** Simples inglês → espanhol. */
const simples = (id: string, p: Partial<ItemGravavel> = {}): ItemGravavel => ({
  ...novoItemGravavel(id, 'simples', `${id}-d`),
  idiomaOrigem: 'en',
  destinos: [dest(`${id}-es`, 'es')],
  arquivos: [arq(`${id}-a1`), arq(`${id}-a2`)],
  ...p,
})
const pedido = (itens: ItemGravavel[]): OrcamentoGravavel => ({
  ...novoOrcamento(),
  id: 'orc1',
  numero: 34395,
  atualizadoEm: '2026-12-01T10:00:00Z',
  idsDasOpcoes: ['op1'],
  itens,
})
const parte = (p: Partial<ParteParaMudanca> = {}): ParteParaMudanca => ({
  arquivoIds: [],
  iniciada: false,
  concluida: false,
  comRegistro: false,
  custoPago: false,
  ...p,
})
const trd = (itemId: string, destinoId: string, partes: ParteParaMudanca[] = [parte()]): EtapaParaMudanca => ({
  itemId,
  destinoId,
  cadeia: 1,
  removida: false,
  desfeita: false,
  correcao: false,
  rodada: 1,
  partes,
})
const estrutura = (orc: OrcamentoGravavel, etapas: EtapaParaMudanca[]) =>
  estruturaDoJob({
    pedido: orc,
    itensDoJob: orc.itens.map((i) => i.id),
    etapas,
    tjsAtivos: [],
    destinosComCusto: [],
    notaEmVigor: false,
    recebidoEmVigor: false,
    realizado: false,
    itensComEventoRealizado: [],
  })

const SEM_NADA: ParametrosDoTotal = {
  moeda: 'BRL',
  urgencia: { ativa: false, pct: null },
  minimo: null,
  dispensarMinimo: false,
  desconto: null,
  bv: null,
  totalManual: null,
  comOpcoes: false,
  valorPorArquivo: false,
}
/** Conta de teste: R$ 100,00 por arquivo (a conta real do formulário é injetada pela tela). */
const cemReaisPorArquivo = (orc: OrcamentoGravavel) =>
  totalDoOrcamento(
    orc.itens.map((i) => itemComLinhas(i.servico, [['servico', i.arquivos.length * 10_000]], 'BRL')),
    SEM_NADA,
  )
const valorPelaConta = (orc: OrcamentoGravavel) =>
  valorNovoDoJob({
    pedido: orc,
    total: cemReaisPorArquivo(orc),
    itensDoJob: orc.itens.map((i) => i.id),
    semCobranca: false,
  })

// ---------------------------------------------------------------------------

describe('valor mantido (revisão B5 (2), detalhe 2)', () => {
  it('sem "Manter o valor" no job, nunca há diferença (o valor sai da conta, como na aprovação)', () => {
    expect(
      valorMantidoNoJob({
        temValorMantido: false,
        semCobranca: false,
        valorDoJob: 30_000,
        mudanca: null,
        peloPedidoAtual: 25_000,
        pelaProposta: null,
      }),
    ).toBe(0)
  })

  it('sem mudança aguardando: o valor do job menos a conta do pedido gravado', () => {
    const k = valorMantidoNoJob({
      temValorMantido: true,
      semCobranca: false,
      valorDoJob: 30_000,
      mudanca: null,
      peloPedidoAtual: 20_000,
      pelaProposta: null,
    })
    expect(k).toBe(10_000)
  })

  it('com retirada aguardando: o valor guardado nela menos a conta do pedido (já sem o que saiu)', () => {
    const k = valorMantidoNoJob({
      temValorMantido: true,
      semCobranca: false,
      valorDoJob: 30_000,
      mudanca: { valorPara: 20_000, temProposta: false },
      peloPedidoAtual: 10_000,
      pelaProposta: null,
    })
    expect(k).toBe(10_000)
  })

  it('com arquivo a mais guardado: o valor guardado menos a conta da proposta', () => {
    const k = valorMantidoNoJob({
      temValorMantido: true,
      semCobranca: false,
      valorDoJob: 30_000,
      mudanca: { valorPara: 40_000, temProposta: true },
      peloPedidoAtual: 20_000,
      pelaProposta: 30_000,
    })
    expect(k).toBe(10_000)
  })

  it('sem a conta: nulo (a tela não guarda); sem cobrança: zero', () => {
    const base = { temValorMantido: true, valorDoJob: 30_000, pelaProposta: null }
    expect(valorMantidoNoJob({ ...base, semCobranca: false, mudanca: null, peloPedidoAtual: null })).toBeNull()
    expect(valorMantidoNoJob({ ...base, semCobranca: true, mudanca: null, peloPedidoAtual: null })).toBe(0)
  })

  it('comValorMantido soma em centavos e nunca fica abaixo de zero', () => {
    expect(comValorMantido(20_010, 990)).toBe(21_000)
    expect(comValorMantido(5_000, -9_000)).toBe(0)
    expect(() => comValorMantido(1.5, 0)).toThrow(RangeError)
    expect(() => comValorMantido(100, 0.5)).toThrow(RangeError)
  })

  it('caso inteiro: tira, mantém o valor, tira de novo e acrescenta; a diferença mantida nunca some', () => {
    // Job de 3 arquivos (R$ 300,00). Tira o a3: o valor aguardaria R$ 200,00, mas entrou um sinal: a coordenação
    // mantém R$ 300,00. Diferença mantida: R$ 100,00.
    const antes = pedido([simples('s1', { arquivos: [arq('a1'), arq('a2'), arq('a3')] }), simples('s2')])
    const depois = pedido([simples('s1', { arquivos: [arq('a1'), arq('a2')] }), simples('s2')])
    expect(valorPelaConta(antes)).toBe(50_000)
    const k = valorMantidoNoJob({
      temValorMantido: true,
      semCobranca: false,
      valorDoJob: 50_000,
      mudanca: null,
      peloPedidoAtual: valorPelaConta(depois),
      pelaProposta: null,
    })
    expect(k).toBe(10_000)
    // Tira mais um arquivo (sinal estornado, nada impede): o valor novo é a conta (R$ 300,00) + R$ 100,00.
    const r = retiradaDoPedido({
      pedido: depois,
      alvos: [{ alvo: 'arquivo', id: 'a2' }],
      itensDoJob: ['s1', 's2'],
      catalogo,
      calcularTotal: cemReaisPorArquivo,
      dinheiro: {
        valorDoJob: 50_000,
        semCobranca: false,
        notaEmVigor: false,
        recebidoEmVigor: false,
        valorMantido: k ?? 0,
      },
    })
    expect(r.ok && r.valorPara).toBe(40_000)
  })

  it('retirada com sinal: o que conta para M13 é o valor com a diferença mantida', () => {
    // Pedido soma R$ 200,00; o job vale R$ 300,00 (R$ 100,00 mantidos). Tirar o s2 (R$ 200,00 → R$ 0,00 + 100):
    // muda o valor e há recebimento, então recusa; o valor novo sem a diferença seria outro número.
    const orc = pedido([simples('s1', { arquivos: [arq('a1')] }), simples('s2', { arquivos: [arq('b1')] })])
    const dinheiro = {
      valorDoJob: 30_000,
      semCobranca: false,
      notaEmVigor: false,
      recebidoEmVigor: true,
      valorMantido: 10_000,
    }
    const r = retiradaDoPedido({
      pedido: orc,
      alvos: [{ alvo: 'item', id: 's2' }],
      itensDoJob: ['s1', 's2'],
      catalogo,
      calcularTotal: cemReaisPorArquivo,
      dinheiro,
    })
    expect(r).toEqual({ ok: false, mensagem: MSG_VALOR_COM_NOTA_OU_PAGAMENTO })
    // Sem cobrança: a diferença não conta e o valor fica zero.
    const s = retiradaDoPedido({
      pedido: orc,
      alvos: [{ alvo: 'item', id: 's2' }],
      itensDoJob: ['s1', 's2'],
      catalogo,
      calcularTotal: cemReaisPorArquivo,
      dinheiro: { ...dinheiro, valorDoJob: 0, semCobranca: true, recebidoEmVigor: false },
    })
    expect(s.ok && s.valorPara).toBe(0)
  })
})

describe('opcoesDaRetirada (Tirar do job)', () => {
  const orc = pedido([
    simples('s1', { destinos: [dest('s1-es', 'es'), dest('s1-fr', 'fr')] }),
    simples('s2', { arquivos: [arq('s2-a1')] }),
  ])

  it('um bloco por serviço do job, com idiomas e arquivos só quando há 2 ou mais', () => {
    const r = opcoesDaRetirada({ pedido: orc, estrutura: estrutura(orc, []), catalogo, perfil: 'comercial' })
    expect(r.map((s) => s.rotulo)).toEqual([
      '1. Versão dupla Simples · Inglês → Espanhol, Inglês → Francês',
      '2. Versão dupla Simples · Inglês → Espanhol',
    ])
    expect(r[0].idiomas.map((l) => l.rotulo)).toEqual(['Inglês → Espanhol', 'Inglês → Francês'])
    expect(r[0].arquivos.map((l) => l.rotulo)).toEqual(['s1-a1.pdf', 's1-a2.pdf'])
    expect(r[1].idiomas).toEqual([])
    expect(r[1].arquivos).toEqual([])
    expect(r.every((s) => s.classe === 'livre' && s.podeMarcar && s.frase === null)).toBe(true)
  })

  it('começado: a coordenação marca e informa o motivo; o comercial vê "peça à coordenação"', () => {
    const etapas = [trd('s1', 's1-es', [parte({ iniciada: true })])]
    const coord = opcoesDaRetirada({ pedido: orc, estrutura: estrutura(orc, etapas), catalogo, perfil: 'coordenacao' })
    expect(coord[0]).toMatchObject({ classe: 'comecada', podeMarcar: true, frase: AVISO_COMECADO_COORDENACAO })
    const com = opcoesDaRetirada({ pedido: orc, estrutura: estrutura(orc, etapas), catalogo, perfil: 'comercial' })
    expect(com[0]).toMatchObject({ classe: 'comecada', podeMarcar: false, frase: MSG_RETIRADA.comercialComecado })
    // O idioma que ninguém começou continua livre.
    expect(com[0].idiomas[1]).toMatchObject({ classe: 'livre', podeMarcar: true })
  })

  it('bloqueado mostra a frase: concluído, parcial em uso e o último serviço', () => {
    const concluido = [trd('s1', 's1-es', [parte({ iniciada: true, concluida: true })])]
    const r = opcoesDaRetirada({ pedido: orc, estrutura: estrutura(orc, concluido), catalogo, perfil: 'coordenacao' })
    expect(r[0]).toMatchObject({ classe: 'bloqueada', podeMarcar: false, frase: MSG_RETIRADA.concluido })
    const parcial = [trd('s1', 's1-es', [parte({ parcialArquivoId: 's1-a1' })])]
    const p = opcoesDaRetirada({ pedido: orc, estrutura: estrutura(orc, parcial), catalogo, perfil: 'coordenacao' })
    expect(p[0].arquivos[0]).toMatchObject({ classe: 'bloqueada', podeMarcar: false, frase: MSG_RETIRADA.parcial })
    expect(p[0].arquivos[1]).toMatchObject({ classe: 'livre', podeMarcar: true })
    const so = pedido([simples('s1')])
    const u = opcoesDaRetirada({ pedido: so, estrutura: estrutura(so, []), catalogo, perfil: 'coordenacao' })
    expect(u[0]).toMatchObject({ classe: 'bloqueada', frase: MSG_RETIRADA.ultimo, podeMarcar: false })
  })

  it('financeiro e executor não marcam nada', () => {
    const r = opcoesDaRetirada({ pedido: orc, estrutura: estrutura(orc, []), catalogo, perfil: 'financeiro' })
    expect(r.every((s) => !s.podeMarcar)).toBe(true)
  })
})

describe('textos da retirada', () => {
  it('o que sai, no plural certo', () => {
    expect(textoDoQueSai({ itens: ['s1'], destinos: [], arquivos: [] })).toBe('Sai do job: 1 serviço')
    expect(
      textoDoQueSai({
        itens: [],
        destinos: [{ itemId: 's1', id: 'd' }],
        arquivos: [
          { itemId: 's2', id: 'a' },
          { itemId: 's2', id: 'b' },
        ],
      }),
    ).toBe('Sai do job: 1 idioma, 2 arquivos')
    expect(textoDoQueSai({ itens: [], destinos: [], arquivos: [] })).toBe('')
  })

  it('depois de tirar: valor igual fecha; diferente aguarda o cliente', () => {
    expect(textoDepoisDeTirar({ situacao: 'aprovada', valorPara: 30_000 }, 30_000)).toBe(
      `Tirado do job: o valor do job continua ${R(30000)}`,
    )
    expect(textoDepoisDeTirar({ situacao: 'aguardando', valorPara: 20_000 }, 30_000)).toBe(
      `Tirado do job: aguardando o cliente aprovar o novo valor (de ${R(30000)} para ${R(20000)})`,
    )
  })

  it('situação aguardando a partir só do valor do job e da mudança', () => {
    expect(textoDaMudancaAguardando({ valorDoJob: 30_000, mudanca: null })).toBeNull()
    expect(textoDaMudancaAguardando({ valorDoJob: 30_000, mudanca: { valorPara: 30_000, temProposta: false } })).toBe(
      null,
    )
    expect(textoDaMudancaAguardando({ valorDoJob: 30_000, mudanca: { valorPara: 30_000, temProposta: true } })).toBe(
      `Aguardando o cliente aprovar a mudança (o valor continua ${R(30000)})`,
    )
    expect(textoDaMudancaAguardando({ valorDoJob: 80_000, mudanca: { valorPara: 110_000, temProposta: true } })).toBe(
      `Aguardando o cliente aprovar o novo valor (de ${R(80000)} para ${R(110000)})`,
    )
  })
})

describe('acoesDaMudanca', () => {
  const livre = { notaEmVigor: false, recebidoEmVigor: false, pagoSemNota: false }
  const soRetirada = { temProposta: false, valorPara: 20_000 }

  it('sem mudança aguardando: só "Tirar do job"', () => {
    expect(
      acoesDaMudanca({ perfil: 'comercial', podeMudar: true, mudanca: null, valorDoJob: 30_000, financeiro: livre }),
    ).toEqual({
      tirar: true,
      clienteAprovou: false,
      descartar: false,
      manterValor: false,
      recusaDoValor: null,
      orientacao: null,
    })
  })

  it('arquivo a mais guardado: descarta e marca "Cliente aprovou"', () => {
    const r = acoesDaMudanca({
      perfil: 'comercial',
      podeMudar: true,
      mudanca: { temProposta: true, valorPara: 40_000 },
      valorDoJob: 30_000,
      financeiro: livre,
    })
    expect(r).toMatchObject({
      clienteAprovou: true,
      descartar: true,
      manterValor: false,
      recusaDoValor: null,
      orientacao: null,
    })
  })

  it('só retirada: não se descarta (revisão B3, item 5)', () => {
    const r = acoesDaMudanca({
      perfil: 'coordenacao',
      podeMudar: true,
      mudanca: soRetirada,
      valorDoJob: 30_000,
      financeiro: livre,
    })
    expect(r).toMatchObject({ clienteAprovou: true, descartar: false, manterValor: false })
    expect(MSG_DESCARTAR_SO_RETIRADA).toContain('Cliente aprovou')
  })

  it('retirada e depois sinal: a frase da recusa e "Manter o valor" só para a coordenação', () => {
    const base = { podeMudar: true, mudanca: soRetirada, valorDoJob: 30_000 }
    const coord = acoesDaMudanca({ ...base, perfil: 'coordenacao', financeiro: { ...livre, recebidoEmVigor: true } })
    expect(coord).toMatchObject({ manterValor: true, recusaDoValor: MSG_VALOR_COM_NOTA_OU_PAGAMENTO, orientacao: null })
    const com = acoesDaMudanca({ ...base, perfil: 'comercial', financeiro: { ...livre, recebidoEmVigor: true } })
    // Revisão C2, item 2: o comercial fica sabendo quem destrava.
    expect(com).toMatchObject({
      manterValor: false,
      recusaDoValor: MSG_VALOR_COM_NOTA_OU_PAGAMENTO,
      orientacao: MSG_COORDENACAO_MANTEM_O_VALOR,
    })
    // Pago sem nota (T-168): a frase própria.
    const baixa = acoesDaMudanca({
      ...base,
      perfil: 'coordenacao',
      financeiro: { ...livre, pagoSemNota: true, recebidoEmVigor: true },
    })
    expect(baixa).toMatchObject({ manterValor: true, recusaDoValor: MSG_VALOR_PAGO_SEM_NOTA })
    // Fatos ainda não lidos: nada de "Manter o valor".
    expect(acoesDaMudanca({ ...base, perfil: 'coordenacao', financeiro: null }).manterValor).toBe(false)
  })

  it('arquivo a mais com o valor recusado: "Manter o valor" não vale (descarte o arquivo a mais antes)', () => {
    const r = acoesDaMudanca({
      perfil: 'coordenacao',
      podeMudar: true,
      mudanca: { temProposta: true, valorPara: 40_000 },
      valorDoJob: 30_000,
      financeiro: { ...livre, notaEmVigor: true },
    })
    expect(r).toMatchObject({
      manterValor: false,
      descartar: true,
      recusaDoValor: MSG_VALOR_COM_NOTA_OU_PAGAMENTO,
      orientacao: null,
    })
  })

  it('financeiro, executor ou job inativo: nada (só leitura)', () => {
    const r = acoesDaMudanca({
      perfil: 'financeiro',
      podeMudar: false,
      mudanca: soRetirada,
      valorDoJob: 30_000,
      financeiro: livre,
    })
    expect(r).toEqual({
      tirar: false,
      clienteAprovou: false,
      descartar: false,
      manterValor: false,
      recusaDoValor: null,
      orientacao: null,
    })
  })
})

describe('linhasDoHistorico', () => {
  const nomes = new Map([
    ['p1', 'Leonardo'],
    ['p2', 'Fernanda'],
  ])
  const nomeDe = (id: string | null) => (id ? (nomes.get(id) ?? '') : '')
  const mudanca = (p: Partial<MudancaNoHistorico>): MudancaNoHistorico => ({
    situacao: 'aprovada',
    valorDe: 30_000,
    valorPara: 30_000,
    etapasCriadas: 0,
    valorMantidoMotivo: null,
    aprovadaPor: null,
    aprovadaEm: null,
    descartadaPor: null,
    descartadaEm: null,
    motivoDescarte: null,
    retiradas: [],
    ...p,
  })

  it('o que saiu, quem, quando e o motivo; o fechamento de cada mudança; do mais antigo para o mais novo', () => {
    const linhas = linhasDoHistorico(
      [
        mudanca({
          valorPara: 30_000,
          valorMantidoMotivo: 'Cliente já pagou o sinal',
          aprovadaPor: 'p2',
          aprovadaEm: '2026-12-10T15:00:00Z',
          retiradas: [
            {
              alvo: 'arquivo',
              descricao: 'Doc. 03 · contrato.pdf',
              motivo: 'Cliente desistiu',
              feitaPor: 'p2',
              feitaEm: '2026-12-09T15:00:00Z',
            },
          ],
        }),
        mudanca({
          valorDe: 30_000,
          valorPara: 45_000,
          etapasCriadas: 3,
          aprovadaPor: 'p1',
          aprovadaEm: '2026-12-11T15:00:00Z',
        }),
        mudanca({
          situacao: 'descartada',
          descartadaPor: null,
          descartadaEm: '2026-12-12T15:00:00Z',
          motivoDescarte: 'Job cancelado.',
        }),
      ],
      nomeDe,
    )
    expect(linhas.map((l) => l.texto)).toEqual([
      '09/12/2026 · Fernanda · Tirado do job: Doc. 03 · contrato.pdf · Motivo: Cliente desistiu',
      `10/12/2026 · Fernanda · Valor mantido em ${R(30000)} · Motivo: Cliente já pagou o sinal`,
      `11/12/2026 · Leonardo · Cliente aprovou: de ${R(30000)} para ${R(45000)} · 3 etapas novas`,
      '12/12/2026 · Mudança descartada · Job cancelado.',
    ])
  })

  it('retirada que não mudou o valor fecha sozinha: só o valor que continua; a aguardando não tem fechamento', () => {
    const linhas = linhasDoHistorico(
      [
        mudanca({ aprovadaPor: 'p1', aprovadaEm: '2026-12-10T15:00:00Z' }),
        mudanca({
          situacao: 'aguardando',
          valorPara: 20_000,
          retiradas: [
            { alvo: 'item', descricao: 'Serviço 2', motivo: null, feitaPor: 'p1', feitaEm: '2026-12-11T15:00:00Z' },
          ],
        }),
      ],
      nomeDe,
    )
    expect(linhas.map((l) => l.texto)).toEqual([
      `10/12/2026 · Leonardo · Mudança aplicada: o valor do job continua ${R(30000)}`,
      '11/12/2026 · Leonardo · Tirado do job: Serviço 2',
    ])
  })
})
