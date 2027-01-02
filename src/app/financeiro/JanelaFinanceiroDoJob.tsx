import { useQueryClient } from '@tanstack/react-query'
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react'
import { Campo } from '@/app/jobs/ResumoDoJob'
import {
  Botao,
  CampoAreaTexto,
  CampoData,
  CampoSelecao,
  CampoTexto,
  type Coluna,
  Janela,
  Tabela,
  useAviso,
} from '@/app/ui'
import { podeEstornarBaixa, podeEstornarPagamento, ROTULO_PAGO_SEM_NOTA } from '@/domain/baixaSemNota'
import { type Calendario, type DataISO, dataDeInstante, hoje } from '@/domain/diasUteis'
import { type Centavos, formatarDecimalBR } from '@/domain/dinheiro'
import { podeEstornar } from '@/domain/estorno'
import {
  impostoDoJob,
  type JobFinanceiro,
  type MotivoSemImposto,
  pagoAMais,
  previsaoRecebimento,
  saldoDoJob,
  semEmissaoDeNota,
  somaEmReais,
  vencimentoDoJob,
} from '@/domain/financeiro'
import { pagamentosDoJob } from '@/domain/financeiro-leitura'
import {
  chaveDoComprovante,
  cobrancaParaGravar,
  custosDasLinhas,
  type DadosParaGravar,
  dadosAtuaisDoJob,
  dadosIguais,
  dadosParaGravar,
  extensaoDoComprovante,
  faturamentoMensalEfetivo,
  faturamentoParaGravar,
  type LinhaDeParcelaDigitada,
  linhasDaCobranca,
  linhasDigitadasDasParcelas,
  type ModoDaCondicao,
  opcoesDaBase,
  ordemDosSalvamentos,
  podeAbrirFinanceiroDoJob,
  podeEscolherFaturamento,
  podeVerCustos,
  ROTULO_DA_SITUACAO_DO_CUSTO,
  TEXTO_DA_FALTA,
  textoDaBase,
  validarComprovante,
  valoresDoJob,
} from '@/domain/financeiroDoJob'
import { formatarData, formatarDinheiro } from '@/domain/formato'
import { identificacaoPedido } from '@/domain/numeracao'
import {
  type BaseVencimento,
  baseDoVencimento,
  type CondicaoDasParcelas,
  contaSempreDaEntrega,
  MAX_PARCELAS,
  type Parcela,
  parcelasEfetivas,
  parcelasPadrao,
  podeAjustarCobranca,
  podeTerParcelas,
  regraDaCobranca,
  type SituacaoDaParcela,
} from '@/domain/parcelas'
import { condicaoDoJob } from '@/domain/recebimentos'
import { useAuth } from '@/lib/auth'
import { useCondicoesPagamento, useFormasPagamento } from '@/lib/clientes'
import { useConfiguracaoEmpresa } from '@/lib/configuracao'
import { usePessoas } from '@/lib/equipe'
import { useCalendario } from '@/lib/feriados'
import { notasEmVigor, type RecebimentoLido } from '@/lib/financeiro'
import {
  type BucketDoFinanceiro,
  enviarComprovante,
  type FinanceiroDoJobLido,
  lerObsFaturamento,
  linkAssinadoDoArquivo,
  salvarCobrancaDoJob,
  salvarFinanceiroDoJob,
  useFinanceiroDoJob,
} from '@/lib/financeiroDoJob'
import { EstornoDaBaixa } from './EstornoDaBaixa'
import { EstornoDaNota } from './EstornoDaNota'
import { EstornoDoRecebimento } from './EstornoDoRecebimento'
import { type CustosDaJanela, useCustosDoFinanceiro } from './useCustosDoFinanceiro'

interface Props {
  jobId: string
  aoFechar: () => void
}

type Condicoes = NonNullable<ReturnType<typeof useCondicoesPagamento>['data']>

/**
 * Janela "Financeiro do job" (T-88 C, N-56): num lugar só os dados de cobrança, os valores (imposto, líquido, custos e
 * margem), a cobrança em parcelas, o recebimento, a nota e os pagamentos e os custos com fornecedores. Coordenação,
 * comercial e financeiro abrem e gravam; custos e margem só coordenação e financeiro; estornar só coordenação e
 * financeiro. Só mostra e chama: as contas e conferências estão em `financeiroDoJob.ts` e `parcelas.ts`, e o banco
 * confere tudo de novo (`salvar_financeiro_job`, `salvar_cobranca_job`).
 */
export function JanelaFinanceiroDoJob({ jobId, aoFechar }: Props) {
  const { pessoa } = useAuth()
  const perfil = pessoa?.perfil ?? null
  const consulta = useFinanceiroDoJob(jobId)
  const condicoes = useCondicoesPagamento()
  const configuracao = useConfiguracaoEmpresa()
  const pessoas = usePessoas()
  const formas = useFormasPagamento()
  const feriados = useCalendario()

  // A janela se monta com o que o banco tinha ao abrir (versões da gravação), não com a cópia guardada nem com
  // as leituras seguintes: elas não podem trocar o que a pessoa está digitando.
  const [lido, setLido] = useState<FinanceiroDoJobLido | null>(null)
  useEffect(() => {
    if (lido === null && consulta.data && !consulta.isFetching) setLido(consulta.data)
  }, [lido, consulta.data, consulta.isFetching])

  const falhou =
    [consulta, condicoes, configuracao, pessoas, formas].some((c) => c.isError && c.data === undefined) ||
    !!feriados.erro
  const titulo = lido
    ? `Financeiro · ${identificacaoPedido(lido.job.orcamentoNumero ?? lido.job.numeroLegado ?? '', lido.job.numero)}`
    : 'Financeiro do job'

  let conteudo: ReactNode
  if (!podeAbrirFinanceiroDoJob(perfil)) {
    conteudo = <p className="erro">Você não tem acesso ao financeiro do job.</p>
  } else if (falhou) {
    conteudo = (
      <p className="erro" role="alert">
        Não foi possível carregar o financeiro do job.
      </p>
    )
  } else if (lido && condicoes.data && configuracao.data && pessoas.data && formas.data && feriados.calendario) {
    const formulario = (custos: CustosDaJanela | null) => (
      <Formulario
        lido={lido}
        condicoes={condicoes.data}
        impostoPadrao={configuracao.data.impostoPct}
        calendario={feriados.calendario as Calendario}
        nomeDoConsultor={pessoas.data.find((p) => p.id === lido.job.consultorId)?.nome ?? null}
        nomeDaForma={formas.data.find((f) => f.codigo === lido.job.formaPagamento)?.nome ?? null}
        nomeDaPessoa={(id) => pessoas.data.find((p) => p.id === id)?.nome ?? '—'}
        custos={custos}
        aoFechar={aoFechar}
      />
    )
    conteudo = podeVerCustos(perfil) ? (
      <ComCustos jobId={jobId}>{(custos) => formulario(custos)}</ComCustos>
    ) : (
      formulario(null)
    )
  } else {
    conteudo = <p className="nota">Carregando…</p>
  }

  return (
    <Janela aberta aoFechar={aoFechar} titulo={titulo}>
      {conteudo}
    </Janela>
  )
}

/** Liga a leitura dos custos só para quem pode vê-los (o comercial nem faz a consulta). */
function ComCustos({ jobId, children }: { jobId: string; children: (custos: CustosDaJanela) => ReactNode }) {
  return <>{children(useCustosDoFinanceiro(jobId))}</>
}

interface FormularioProps {
  lido: FinanceiroDoJobLido
  condicoes: Condicoes
  /** Imposto padrão de Configurações (escala 2): o de todo job, salvo invoice (T-168). */
  impostoPadrao: number
  calendario: Calendario
  nomeDoConsultor: string | null
  nomeDaForma: string | null
  nomeDaPessoa: (id: string) => string
  /** Nulo = o perfil não vê custos nem margem. */
  custos: CustosDaJanela | null
  aoFechar: () => void
}

const ROTULO_DA_SITUACAO: Record<SituacaoDaParcela, string> = {
  paga: 'Paga',
  'a vencer': 'A vencer',
  vencida: 'Vencida',
  'sem vencimento': '—',
}

/** Por que o job não tem imposto (T-168), como a janela mostra. */
const TEXTO_SEM_IMPOSTO: Record<MotivoSemImposto, string> = {
  invoice: 'Não se aplica (invoice)',
  'sem-nota': 'Não se aplica (pago sem nota)',
}

const MENSAGEM_ALTERADO = 'As informações para o financeiro foram alteradas por outra pessoa. Feche e abra de novo.'

function mensagemDe(e: unknown, padrao: string): string {
  return e instanceof Error && e.message ? e.message : padrao
}

function Formulario({
  lido,
  condicoes,
  impostoPadrao,
  calendario,
  nomeDoConsultor,
  nomeDaForma,
  nomeDaPessoa,
  custos,
  aoFechar,
}: FormularioProps) {
  const { job, financeiro, arquivosDasNotas } = lido
  const { pessoa } = useAuth()
  const perfil = pessoa?.perfil ?? null
  const { avisar } = useAviso()
  const qc = useQueryClient()
  const diaDeHoje = hoje()
  const verCustos = podeVerCustos(perfil)
  const estorna = podeEstornar(perfil)
  /** A baixa sem nota em vigor (T-168): o job está "Pago sem nota". */
  const baixa = lido.baixas.find((b) => b.estornadoEm === null) ?? null

  const total: Centavos = job.valor ?? 0
  const semCobranca = total === 0
  const temNota = financeiro.notas.length > 0
  const ativo = job.ativo
  const semEmissao = semEmissaoDeNota(job)

  // --- A condição de cobrança (a do cadastro e a que vale com a escolha desta janela) ---------------------------
  const mapaDeCondicoes = useMemo(
    () =>
      new Map(
        condicoes.map((c) => [
          c.codigo,
          { modo: c.modo, dias: c.dias, foraOMes: c.foraOMes, parcelasDias: c.parcelasDias },
        ]),
      ),
    [condicoes],
  )
  const cadastroDaCondicao = condicoes.find((c) => c.codigo === job.condicaoPagamento)
  const modoDaCondicao: ModoDaCondicao = cadastroDaCondicao?.modo ?? 'nota'
  const [mensal, setMensal] = useState(() => faturamentoMensalEfetivo(modoDaCondicao, job.faturamentoMensal))
  const faturamentoDaTela = faturamentoParaGravar(job.faturamentoMensal, mensal, modoDaCondicao)
  const condicao = condicaoDoJob(job.condicaoPagamento, job.condicaoDias, mapaDeCondicoes, faturamentoDaTela)
  const condicaoAoAbrir = condicaoDoJob(job.condicaoPagamento, job.condicaoDias, mapaDeCondicoes, job.faturamentoMensal)
  const antecipado = condicao.modo === 'antecipado'

  // --- Recebido, saldo, previsão -------------------------------------------------------------------------------
  const pagos = pagamentosDoJob(financeiro.recebimentos)
  const recebido = somaEmReais(pagos)
  const jobFinanceiro: JobFinanceiro = {
    ativo,
    total: { centavos: total, moeda: 'BRL' },
    pagamentos: pagos,
    condicao: condicaoAoAbrir,
    documentoFiscal: job.documentoFiscal,
    clientePessoaFisica: job.clientePessoaFisica,
    liberadoEm: job.liberadoEm,
    nota: financeiro.nota ? { vencimento: financeiro.nota.vencimento as DataISO | null } : null,
    notas: notasEmVigor(financeiro),
    parcelas: financeiro.parcelas,
    baseVencimento: baseDoVencimento(job.baseDoJob, job.baseDoCliente),
    baixaSemNota: job.baixaSemNota,
  }
  const previsaoAutomatica = previsaoRecebimento(
    {
      manual: null,
      vencimentoNota: financeiro.nota ? vencimentoDoJob(jobFinanceiro, calendario) : null,
      condicao: condicaoAoAbrir,
      aprovadoEm: dataDeInstante(job.aprovadoEm),
      liberadoEm: job.liberadoEm,
      prazo: job.prazoDeEntrega,
    },
    diaDeHoje,
    calendario,
  )

  // --- Campos do financeiro ------------------------------------------------------------------------------------
  const [pedido, setPedido] = useState(job.pedidoCompra ?? '')
  const [previsao, setPrevisao] = useState<string>(job.previsaoManual ?? previsaoAutomatica ?? '')
  const [obs, setObs] = useState(job.obsFaturamento ?? '')
  const [comprovanteRemovido, setComprovanteRemovido] = useState(false)
  const [comprovante, setComprovante] = useState<File | null>(null)
  const [erroDoComprovante, setErroDoComprovante] = useState<string | null>(null)
  const [erroDoArquivo, setErroDoArquivo] = useState<string | null>(null)
  const campoDoComprovante = useRef<HTMLInputElement>(null)
  const envioDoComprovante = useRef<{ arquivo: File; chave: string; enviado: boolean } | null>(null)

  // --- Cobrança: base e parcelas -------------------------------------------------------------------------------
  const gravadas: Parcela[] = useMemo(
    () => job.parcelasGravadas.map((p) => ({ numero: p.numero, dias: p.dias, valor: p.valor })),
    [job.parcelasGravadas],
  )
  const condicaoDasParcelas: CondicaoDasParcelas = {
    modo: condicao.modo,
    dias: condicao.dias,
    parcelasDias: condicao.parcelasDias ?? null,
    clientePessoaFisica: job.clientePessoaFisica,
  }
  const podeParcelas = podeTerParcelas({
    modo: condicao.modo,
    totalCentavos: total,
    clientePessoaFisica: job.clientePessoaFisica,
  })
  const [baseEscolhida, setBaseEscolhida] = useState<BaseVencimento | null>(job.baseDoJob)
  const [noPadrao, setNoPadrao] = useState(gravadas.length === 0)
  const [linhas, setLinhas] = useState<LinhaDeParcelaDigitada[]>(() => linhasDigitadasDasParcelas(gravadas))
  const linhasDaTabela = noPadrao ? linhasDigitadasDasParcelas(parcelasPadrao(total, condicaoDasParcelas)) : linhas
  const cobranca = cobrancaParaGravar({
    baseDoJob: job.baseDoJob,
    baseEscolhida,
    linhas,
    noPadrao,
    parcelasGravadas: gravadas,
    total,
    condicao: condicaoDasParcelas,
  })
  const mostrarBase = !semCobranca && !antecipado && !semEmissao
  const mostrarParcelas = !semCobranca && podeParcelas
  const editaCobranca = ativo && podeAjustarCobranca(perfil, temNota)

  const previa =
    cobranca.ok && mostrarParcelas
      ? linhasDaCobranca({
          parcelas: parcelasEfetivas(cobranca.parcelas, total, condicaoDasParcelas),
          regra: regraDaCobranca(condicao, baseDoVencimento(baseEscolhida, job.baseDoCliente)),
          liberadoEm: job.liberadoEm,
          semEmissao,
          notas: financeiro.notas.map((n) => ({
            parcelaNumero: n.parcelaNumero,
            emissao: n.emissao as DataISO,
            vencimento: n.vencimento as DataISO | null,
          })),
          pagoCentavos: recebido,
          hoje: diaDeHoje,
          cal: calendario,
        })
      : null

  // --- Gravação -------------------------------------------------------------------------------------------------
  const [tentou, setTentou] = useState(false)
  const [erros, setErros] = useState<string[]>([])
  const [errosDaCobranca, setErrosDaCobranca] = useState<string[]>([])
  const [gravando, setGravando] = useState(false)
  const ocupado = useRef(false)
  /** Versões lidas ao abrir; sobem a cada gravação desta janela (a repetição de uma gravação é segura). */
  const versaoDoJob = useRef(job.atualizadoEm)
  const versaoDaCobranca = useRef(job.versaoDaCobranca)
  /**
   * O que já foi gravado por esta janela. Depois de um salvamento parcial (o financeiro gravou e a cobrança foi
   * recusada), o segundo "Salvar" parte daqui: o texto "informações para o financeiro" não pode parecer alterado por
   * outra pessoa, e o que já foi gravado não é gravado de novo.
   */
  const obsLida = useRef<string | null>(job.obsFaturamento)
  const dadosJaGravados = useRef<DadosParaGravar | null>(null)
  const cobrancaJaGravada = useRef<string | null>(null)

  // T-168: o imposto é o padrão de Configurações (invoice e pago sem nota, sem imposto); o job não tem imposto próprio.
  const imposto = impostoDoJob({
    padraoPct: impostoPadrao,
    documentoFiscal: job.documentoFiscal,
    baixaSemNota: job.baixaSemNota,
  })
  const valores = valoresDoJob({
    total,
    impostoPct: imposto.pct,
    custos: custos?.estado === 'ok' ? custosDasLinhas(custos.linhas) : [],
  })

  function escolherComprovante(arquivo: File | null) {
    if (!arquivo) return
    const problema = validarComprovante(arquivo)
    setErroDoComprovante(problema)
    if (campoDoComprovante.current) campoDoComprovante.current.value = ''
    if (problema) return
    const extensao = extensaoDoComprovante(arquivo)
    if (extensao === null) return
    envioDoComprovante.current = {
      arquivo,
      chave: chaveDoComprovante(diaDeHoje, crypto.randomUUID(), extensao),
      enviado: false,
    }
    setComprovante(arquivo)
    setComprovanteRemovido(false)
  }

  function tirarComprovante() {
    envioDoComprovante.current = null
    setComprovante(null)
    setComprovanteRemovido(true)
    setErroDoComprovante(null)
  }

  async function abrirArquivo(bucket: BucketDoFinanceiro, caminho: string) {
    setErroDoArquivo(null)
    try {
      const link = await linkAssinadoDoArquivo(bucket, caminho)
      window.open(link, '_blank', 'noopener,noreferrer')
    } catch {
      setErroDoArquivo('Não foi possível abrir o arquivo. Tente de novo.')
    }
  }

  async function salvar() {
    if (ocupado.current) return
    setTentou(true)
    setErros([])
    setErrosDaCobranca([])
    if (!cobranca.ok) return
    ocupado.current = true
    setGravando(true)
    let atualizouAlgo = false
    try {
      // "Informações para o financeiro" moram no orçamento e a versão do job não as cobre: confere agora. Quem não mexeu
      // no texto manda o que está no banco (nunca desfaz a mudança de outra pessoa).
      const obsNoBanco = await lerObsFaturamento(job.orcamentoId)
      const obsMudou = obs.trim() !== (obsLida.current ?? '').trim()
      if (obsMudou && (obsNoBanco ?? '').trim() !== (obsLida.current ?? '').trim()) {
        setErros([MENSAGEM_ALTERADO])
        return
      }
      const caminhoDoComprovante = envioDoComprovante.current
        ? envioDoComprovante.current.chave
        : comprovanteRemovido
          ? null
          : job.comprovantePath
      const leitura = dadosParaGravar({
        pedidoCompra: pedido,
        previsaoManual: previsao,
        previsaoAutomatica,
        faturamentoMensal: faturamentoDaTela,
        obsFaturamento: obsMudou ? obs : (obsNoBanco ?? ''),
        comprovantePath: caminhoDoComprovante,
      })
      if (!leitura.ok) {
        setErros(leitura.mensagens)
        return
      }
      const dadosDeAgora = dadosJaGravados.current ?? dadosAtuaisDoJob({ ...job, obsFaturamento: obsNoBanco })
      const mudouFinanceiro = !dadosIguais(leitura.dados, dadosDeAgora)
      const chaveDaCobranca = JSON.stringify([cobranca.base, cobranca.parcelas])

      const gravarFinanceiro = async (): Promise<boolean> => {
        try {
          const envio = envioDoComprovante.current
          if (envio && !envio.enviado) {
            await enviarComprovante(envio.arquivo, envio.chave)
            envio.enviado = true
          }
          const r = await salvarFinanceiroDoJob(job.id, leitura.dados, versaoDoJob.current)
          versaoDoJob.current = r.atualizadoEm
          dadosJaGravados.current = leitura.dados
          obsLida.current = leitura.dados.obsFaturamento
          atualizouAlgo = true
          return true
        } catch (e) {
          setErros([mensagemDe(e, 'Não foi possível salvar o financeiro do job. Tente de novo.')])
          return false
        }
      }
      const gravarCobranca = async (): Promise<boolean> => {
        try {
          versaoDaCobranca.current = await salvarCobrancaDoJob(
            job.id,
            cobranca.base,
            cobranca.parcelas,
            versaoDaCobranca.current,
          )
          cobrancaJaGravada.current = chaveDaCobranca
          atualizouAlgo = true
          return true
        } catch (e) {
          setErrosDaCobranca([mensagemDe(e, 'Não foi possível salvar a cobrança do job. Tente de novo.')])
          return false
        }
      }

      const ordem = ordemDosSalvamentos({
        mensalAntes: faturamentoMensalEfetivo(modoDaCondicao, job.faturamentoMensal),
        mensalDepois: faturamentoMensalEfetivo(modoDaCondicao, faturamentoDaTela),
      })
      for (const passo of ordem) {
        if (passo === 'financeiro' && mudouFinanceiro && !(await gravarFinanceiro())) return
        if (
          passo === 'cobranca' &&
          cobranca.mudou &&
          cobrancaJaGravada.current !== chaveDaCobranca &&
          !(await gravarCobranca())
        )
          return
      }
      await qc.invalidateQueries({ queryKey: ['jobs'] })
      if (atualizouAlgo) avisar('Financeiro do job salvo')
      aoFechar()
    } catch (e) {
      setErros([mensagemDe(e, 'Não foi possível salvar o financeiro do job. Tente de novo.')])
    } finally {
      ocupado.current = false
      setGravando(false)
      // A recusa quase sempre quer dizer que outra pessoa mexeu antes, e o que já foi gravado muda as listas.
      if (atualizouAlgo) await qc.invalidateQueries({ queryKey: ['jobs'] })
    }
  }

  const formasDoCliente = useFormasDoCliente()
  const [estornandoNota, setEstornandoNota] = useState<string | null>(null)
  const [estornando, setEstornando] = useState<RecebimentoLido | null>(null)
  const [estornandoBaixa, setEstornandoBaixa] = useState(false)
  const recebimentoDaBaixa = financeiro.recebimentos.find((r) => r.id === baixa?.recebimentoId) ?? null

  // --- Tabelas ---------------------------------------------------------------------------------------------------
  const mexerNasLinhas = (mudar: (atuais: LinhaDeParcelaDigitada[]) => LinhaDeParcelaDigitada[]) => {
    setLinhas(mudar(linhasDaTabela))
    setNoPadrao(false)
    setErrosDaCobranca([])
  }
  const colunasDasParcelas: Coluna<number>[] = [
    { id: 'numero', titulo: 'Parcela', celula: (i) => `${i + 1}ª` },
    {
      id: 'dias',
      titulo: 'Dias',
      numerica: true,
      celula: (i) =>
        editaCobranca ? (
          <input
            className="num"
            inputMode="numeric"
            aria-label={`Dias da parcela ${i + 1}`}
            value={linhasDaTabela[i].diasTexto}
            onChange={(e) =>
              mexerNasLinhas((atuais) => atuais.map((l, k) => (k === i ? { ...l, diasTexto: e.target.value } : l)))
            }
          />
        ) : (
          linhasDaTabela[i].diasTexto
        ),
    },
    {
      id: 'valor',
      titulo: 'Valor',
      numerica: true,
      celula: (i) =>
        editaCobranca ? (
          <input
            className="num"
            inputMode="decimal"
            aria-label={`Valor da parcela ${i + 1}`}
            value={linhasDaTabela[i].valorTexto}
            onChange={(e) =>
              mexerNasLinhas((atuais) => atuais.map((l, k) => (k === i ? { ...l, valorTexto: e.target.value } : l)))
            }
          />
        ) : previa?.[i] ? (
          formatarDinheiro(previa[i].valor, 'BRL')
        ) : (
          linhasDaTabela[i].valorTexto
        ),
    },
    { id: 'vencimento', titulo: 'Vencimento previsto', celula: (i) => formatarData(previa?.[i]?.vencimento) },
    { id: 'situacao', titulo: 'Situação', celula: (i) => (previa?.[i] ? ROTULO_DA_SITUACAO[previa[i].situacao] : '—') },
    ...(editaCobranca && linhasDaTabela.length > 1
      ? [
          {
            id: 'tirar',
            titulo: '',
            celula: (i: number) => (
              <Botao
                tamanho="linha"
                aria-label={`Tirar a parcela ${i + 1}`}
                onClick={() => mexerNasLinhas((atuais) => atuais.filter((_, k) => k !== i))}
              >
                Tirar
              </Botao>
            ),
          },
        ]
      : []),
  ]

  const numeroDaNota = (id: string | null) => financeiro.notas.find((n) => n.id === id)?.numero ?? null
  const colunasDasNotas: Coluna<(typeof financeiro.notas)[number]>[] = [
    {
      id: 'nota',
      titulo: 'Nota/fatura',
      celula: (n) => <b>{`${n.tipo === 'invoice' ? 'Invoice' : 'Nota'} ${n.numero}`}</b>,
    },
    { id: 'emissao', titulo: 'Emissão', celula: (n) => formatarData(n.emissao) },
    { id: 'vencimento', titulo: 'Vencimento', celula: (n) => formatarData(n.vencimento) },
    {
      id: 'parcela',
      titulo: 'Cobre',
      celula: (n) => (n.parcelaNumero === null ? 'o job' : `${n.parcelaNumero}ª parcela`),
    },
    {
      id: 'acoes',
      titulo: '',
      celula: (n) => {
        const pdf = arquivosDasNotas.find((a) => a.notaId === n.id)?.pdfPath ?? null
        return (
          <span className="acoes-linha">
            {pdf && (
              <Botao tamanho="linha" onClick={() => void abrirArquivo('notas', pdf)}>
                Abrir PDF
              </Botao>
            )}
            {estorna && (
              <Botao tamanho="linha" onClick={() => setEstornandoNota(n.id)}>
                Estornar nota
              </Botao>
            )}
          </span>
        )
      },
    },
  ]
  const notaParaEstornar = financeiro.notas.find((n) => n.id === estornandoNota) ?? null
  const valorDoRecebimento = (r: RecebimentoLido) => pagamentosDoJob([r])[0]?.centavos ?? 0

  const colunasDosRecebimentos: Coluna<RecebimentoLido>[] = [
    { id: 'data', titulo: 'Data', celula: (r) => <Riscado r={r}>{formatarData(r.data)}</Riscado> },
    {
      id: 'forma',
      titulo: 'Forma',
      celula: (r) => <Riscado r={r}>{formasDoCliente.get(r.forma_pagamento) ?? r.forma_pagamento}</Riscado>,
    },
    {
      id: 'nota',
      titulo: 'Nota/fatura',
      celula: (r) => <Riscado r={r}>{numeroDaNota(r.documento_fiscal_id) ?? '—'}</Riscado>,
    },
    {
      id: 'valor',
      titulo: 'Valor',
      numerica: true,
      celula: (r) => <Riscado r={r}>{formatarDinheiro(valorDoRecebimento(r), 'BRL')}</Riscado>,
    },
    {
      id: 'situacao',
      titulo: '',
      celula: (r) =>
        r.estornado_em === null ? (
          podeEstornarPagamento(perfil, job.baixaSemNota) && (
            <Botao tamanho="linha" onClick={() => setEstornando(r)}>
              Estornar
            </Botao>
          )
        ) : (
          <span className="nota-celula">estornado{r.motivo_estorno ? `: ${r.motivo_estorno}` : ''}</span>
        ),
    },
  ]
  const linhasDeCusto = custos?.estado === 'ok' ? custos.linhas : []
  const nomeDoFornecedor = (id: string | null) => (id && custos?.estado === 'ok' ? (custos.nomes.get(id) ?? '—') : '—')
  const colunasDosCustos: Coluna<(typeof linhasDeCusto)[number]>[] = [
    { id: 'processo', titulo: 'Processo', celula: (l) => l.processo },
    { id: 'fornecedor', titulo: 'Fornecedor', celula: (l) => nomeDoFornecedor(l.fornecedorId) },
    {
      id: 'valor',
      titulo: 'Valor',
      numerica: true,
      celula: (l) => (
        <>
          {l.valor === null ? <span className="aloc-a-informar">a informar</span> : formatarDinheiro(l.valor, 'BRL')}
          {l.textoAdiantado && <span className="nota-celula linha-celula">{l.textoAdiantado}</span>}
        </>
      ),
    },
    {
      id: 'previsao',
      titulo: 'Previsão de pagamento',
      celula: (l) => (l.situacao === null || l.previsao === null ? '—' : formatarData(l.previsao)),
    },
    { id: 'situacao', titulo: 'Situação', celula: (l) => (l.situacao ? ROTULO_DA_SITUACAO_DO_CUSTO[l.situacao] : '—') },
  ]

  const comprovanteAtual = comprovanteRemovido ? null : job.comprovantePath
  const errosDoCobrancaNaTela = [...(tentou && !cobranca.ok ? cobranca.mensagens : []), ...errosDaCobranca]
  const formaDoJob = !job.clientePessoaFisica ? nomeDaForma : null
  const nomeDaCondicao = !job.clientePessoaFisica ? (cadastroDaCondicao?.nome ?? null) : null

  return (
    <fieldset disabled={gravando} className="ficha-campos">
      {!ativo && <p className="aviso-texto">Este job foi cancelado ou teve a aprovação desfeita.</p>}

      <section className="ficha-campos">
        <h3>Job</h3>
        <div className="grade-form">
          <Campo rotulo="Cliente">{job.clienteNome ?? '—'}</Campo>
          {!job.clientePessoaFisica && job.solicitanteNome && <Campo rotulo="Solicitante">{job.solicitanteNome}</Campo>}
          <Campo rotulo="Aprovado em">{formatarData(dataDeInstante(job.aprovadoEm))}</Campo>
          <Campo rotulo="Prazo de entrega">{formatarData(job.prazoDeEntrega)}</Campo>
          <Campo rotulo="Serviço">{job.servicos.join(', ') || '—'}</Campo>
          {nomeDoConsultor && <Campo rotulo="Consultor">{nomeDoConsultor}</Campo>}
          {nomeDaCondicao && <Campo rotulo="Condição de pagamento">{nomeDaCondicao}</Campo>}
          {formaDoJob && <Campo rotulo="Forma de pagamento">{formaDoJob}</Campo>}
        </div>
      </section>

      <section className="ficha-campos">
        <h3>Valores</h3>
        <div className="grade-form">
          <Campo rotulo="Valor do job">
            {job.valor === null ? (
              <span className="aloc-a-informar">a informar</span>
            ) : (
              formatarDinheiro(valores.bruto, 'BRL')
            )}
          </Campo>
          {imposto.semImposto ? (
            <Campo rotulo="Imposto">{TEXTO_SEM_IMPOSTO[imposto.semImposto]}</Campo>
          ) : (
            <Campo rotulo={`Imposto · ${formatarDecimalBR(imposto.pct, 2)}%`}>
              {formatarDinheiro(valores.imposto, 'BRL')}
            </Campo>
          )}
          <Campo rotulo="Líquido">{formatarDinheiro(valores.liquido, 'BRL')}</Campo>
          {verCustos && (
            <>
              <Campo rotulo={valores.falta ? 'Custos já informados' : 'Custos com fornecedores'}>
                {custos?.estado === 'ok' ? formatarDinheiro(valores.custos, 'BRL') : '—'}
              </Campo>
              <Campo rotulo="Margem">
                {custos?.estado !== 'ok' ? (
                  custos?.estado === 'erro' ? (
                    <span className="aviso-texto">Não foi possível carregar os custos.</span>
                  ) : (
                    '—'
                  )
                ) : valores.margem === null ? (
                  <span className="aviso-texto">{valores.falta ? TEXTO_DA_FALTA[valores.falta] : '—'}</span>
                ) : (
                  formatarDinheiro(valores.margem, 'BRL')
                )}
              </Campo>
            </>
          )}
        </div>
        {semCobranca && job.valor === 0 && <span className="nota-celula">Trabalho sem cobrança.</span>}
      </section>

      {(mostrarBase || mostrarParcelas) && (
        <section className="ficha-campos">
          <h3>Cobrança</h3>
          {mostrarBase &&
            (contaSempreDaEntrega(condicao) ? (
              <Campo rotulo="Vencimento conta da">Entrega do serviço (30 dias fora o mês)</Campo>
            ) : editaCobranca ? (
              <div className="grade-form">
                <CampoSelecao
                  rotulo="Vencimento conta da"
                  largura="dupla"
                  value={baseEscolhida ?? ''}
                  onChange={(e) => {
                    setBaseEscolhida(e.target.value === '' ? null : (e.target.value as BaseVencimento))
                    setErrosDaCobranca([])
                  }}
                  opcoes={opcoesDaBase(job.baseDoCliente).map((o) => ({ valor: o.valor ?? '', rotulo: o.rotulo }))}
                />
              </div>
            ) : (
              <Campo rotulo="Vencimento conta da">{textoDaBase(baseEscolhida, job.baseDoCliente)}</Campo>
            ))}
          {mostrarParcelas && (
            <>
              <Tabela
                colunas={colunasDasParcelas}
                linhas={linhasDaTabela.map((_, i) => i)}
                chave={(i) => String(i)}
                vazio="Sem parcelas."
              />
              {editaCobranca && (
                <div className="ficha-acoes">
                  <Botao
                    tamanho="pequeno"
                    disabled={linhasDaTabela.length >= MAX_PARCELAS}
                    onClick={() => mexerNasLinhas((atuais) => [...atuais, { diasTexto: '', valorTexto: '' }])}
                  >
                    Adicionar parcela
                  </Botao>
                  {!noPadrao && (
                    <Botao
                      tamanho="pequeno"
                      onClick={() => {
                        setNoPadrao(true)
                        setErrosDaCobranca([])
                      }}
                    >
                      Voltar ao padrão da condição
                    </Botao>
                  )}
                </div>
              )}
            </>
          )}
          {temNota && <p className="nota">Para mudar, estorne a nota.</p>}
          {cobranca.ok && cobranca.desfazAjustadas && (
            <p className="aviso-texto">As parcelas ajustadas deste job serão desfeitas ao salvar.</p>
          )}
          {errosDoCobrancaNaTela.length > 0 && (
            <div role="alert">
              {errosDoCobrancaNaTela.map((e) => (
                <p key={e} className="erro">
                  {e}
                </p>
              ))}
            </div>
          )}
        </section>
      )}

      {!semCobranca && (
        <section className="ficha-campos">
          <h3>Recebimento</h3>
          <div className="grade-form">
            {podeEscolherFaturamento(modoDaCondicao) && !semEmissao && (
              <CampoSelecao
                rotulo="Faturamento"
                value={mensal ? 'mensal' : 'individual'}
                disabled={!ativo || temNota}
                onChange={(e) => {
                  setMensal(e.target.value === 'mensal')
                  setErrosDaCobranca([])
                }}
                opcoes={[
                  { valor: 'individual', rotulo: 'Nota individual' },
                  { valor: 'mensal', rotulo: 'Cliente mensal' },
                ]}
              />
            )}
            <CampoTexto
              rotulo="Pedido de compra"
              maxLength={120}
              value={pedido}
              disabled={!ativo}
              onChange={(e) => setPedido(e.target.value)}
            />
            <CampoData
              rotulo="Previsão de recebimento"
              value={previsao}
              disabled={!ativo}
              onChange={(e) => setPrevisao(e.target.value)}
            />
          </div>
          {antecipado && (
            <div className="ficha-acoes">
              <input
                ref={campoDoComprovante}
                type="file"
                accept="application/pdf,image/png,image/jpeg"
                hidden
                onChange={(e) => escolherComprovante(e.target.files?.[0] ?? null)}
              />
              <span className="campo-rotulo">Comprovante de pagamento</span>
              {comprovanteAtual && !comprovante && (
                <Botao
                  tamanho="pequeno"
                  onClick={() => void abrirArquivo('comprovantes-recebimento', comprovanteAtual)}
                >
                  Abrir comprovante
                </Botao>
              )}
              {ativo && (
                <Botao tamanho="pequeno" onClick={() => campoDoComprovante.current?.click()}>
                  {comprovanteAtual || comprovante ? 'Trocar comprovante' : 'Anexar comprovante'}
                </Botao>
              )}
              {comprovante && <span className="nota-celula">{comprovante.name}</span>}
              {ativo && (comprovanteAtual || comprovante) && (
                <Botao tamanho="pequeno" onClick={tirarComprovante}>
                  Tirar comprovante
                </Botao>
              )}
            </div>
          )}
          {erroDoComprovante && (
            <p className="erro" role="alert">
              {erroDoComprovante}
            </p>
          )}
          <CampoAreaTexto
            rotulo="Informações para o financeiro"
            rows={3}
            maxLength={2000}
            value={obs}
            disabled={!ativo}
            onChange={(e) => setObs(e.target.value)}
          />
        </section>
      )}

      {!semCobranca && (
        <section className="ficha-campos">
          <h3>Nota e pagamentos</h3>
          <div className="grade-form">
            <Campo rotulo="Recebido">{formatarDinheiro(recebido, 'BRL')}</Campo>
            <Campo rotulo="Saldo">{formatarDinheiro(saldoDoJob(jobFinanceiro), 'BRL')}</Campo>
            {ativo && pagoAMais(jobFinanceiro) > 0 && (
              <Campo rotulo="Pago a mais">{formatarDinheiro(pagoAMais(jobFinanceiro), 'BRL')}</Campo>
            )}
          </div>
          {baixa && (
            <div className="ficha-acoes">
              <span>
                <b>{ROTULO_PAGO_SEM_NOTA}</b> em {formatarData(dataDeInstante(baixa.criadoEm))} por{' '}
                {nomeDaPessoa(baixa.criadoPor)}
                {baixa.motivo && <span className="nota-celula linha-celula">{baixa.motivo}</span>}
              </span>
              {podeEstornarBaixa(perfil) && !estornandoBaixa && (
                <Botao tamanho="pequeno" onClick={() => setEstornandoBaixa(true)}>
                  Estornar baixa
                </Botao>
              )}
            </div>
          )}
          {baixa && estornandoBaixa && (
            <EstornoDaBaixa
              baixaId={baixa.id}
              pagamento={
                recebimentoDaBaixa && {
                  data: recebimentoDaBaixa.data,
                  valor: valorDoRecebimento(recebimentoDaBaixa),
                }
              }
              aoCancelar={() => setEstornandoBaixa(false)}
              aoEstornar={aoFechar}
            />
          )}
          <Tabela
            colunas={colunasDasNotas}
            linhas={[...financeiro.notas]}
            chave={(n) => n.id}
            vazio="Nenhuma nota emitida."
          />
          {notaParaEstornar && (
            <EstornoDaNota nota={notaParaEstornar} aoCancelar={() => setEstornandoNota(null)} aoEstornar={aoFechar} />
          )}
          <Tabela
            colunas={colunasDosRecebimentos}
            linhas={[...financeiro.recebimentos]}
            chave={(r) => r.id}
            vazio="Nenhum pagamento registrado."
          />
          {estornando && (
            <EstornoDoRecebimento
              recebimento={{ id: estornando.id, data: estornando.data, valor: valorDoRecebimento(estornando) }}
              aoCancelar={() => setEstornando(null)}
              aoEstornar={aoFechar}
            />
          )}
        </section>
      )}

      {verCustos && (
        <section className="ficha-campos">
          <h3>Custos com fornecedores (contas a pagar)</h3>
          {custos?.estado === 'erro' ? (
            <p className="erro" role="alert">
              Não foi possível carregar os custos.
            </p>
          ) : custos?.estado === 'ok' ? (
            <Tabela
              colunas={colunasDosCustos}
              linhas={linhasDeCusto}
              chave={(l) => String(linhasDeCusto.indexOf(l))}
              vazio="Nenhum custo com fornecedor neste job."
            />
          ) : (
            <p className="nota">Carregando…</p>
          )}
        </section>
      )}

      {erroDoArquivo && (
        <p className="erro" role="alert">
          {erroDoArquivo}
        </p>
      )}
      {erros.length > 0 && (
        <div role="alert">
          {erros.map((e) => (
            <p key={e} className="erro">
              {e}
            </p>
          ))}
        </div>
      )}

      {ativo && (
        <div className="ficha-acoes">
          <span className="espaco" />
          <Botao variante="primario" disabled={gravando} onClick={() => void salvar()}>
            Salvar
          </Botao>
        </div>
      )}
    </fieldset>
  )
}

/** Pagamento estornado aparece riscado (o motivo fica na última coluna). */
function Riscado({ r, children }: { r: RecebimentoLido; children: ReactNode }) {
  return r.estornado_em === null ? <>{children}</> : <span className="riscado">{children}</span>
}

/** Forma de pagamento do cliente pelo código (nome para a tela). */
function useFormasDoCliente(): ReadonlyMap<string, string> {
  const formas = useFormasPagamento()
  return useMemo(() => new Map((formas.data ?? []).map((f) => [f.codigo, f.nome])), [formas.data])
}
