import { Fragment, useMemo, useState } from 'react'
import { Botao, CaixaMarcar, Carregando, FalhaAoCarregar } from '@/app/ui'
import type { Centavos } from '@/domain/dinheiro'
import {
  DIAS_DOS_INDICADORES,
  HORIZONTES,
  type LancamentoPrevisto,
  type LinhaDoFluxo,
  montarFluxoPrevisto,
  textoDosSemData,
  textoDosSemValor,
  VISAO_INICIAL,
  type VisaoDoFluxo,
} from '@/domain/fluxoPrevisto'
import { formatarData, formatarDinheiro } from '@/domain/formato'
import { type NomesDoFluxo, useFluxoPrevisto } from './useFluxoPrevisto'

const reais = (centavos: Centavos) => formatarDinheiro(centavos, 'BRL')

const VISOES: { codigo: VisaoDoFluxo; rotulo: string }[] = [
  { codigo: 'mes', rotulo: 'Por mês' },
  { codigo: 'semana', rotulo: 'Por semana' },
]

const UNIDADE: Record<VisaoDoFluxo, { um: string; varios: string }> = {
  semana: { um: 'semana', varios: 'semanas' },
  mes: { um: 'mês', varios: 'meses' },
}

const textoDoHorizonte = (visao: VisaoDoFluxo, n: number) =>
  `${n} ${n === 1 ? UNIDADE[visao].um : UNIDADE[visao].varios}`

function Indicador({
  titulo,
  valor,
  nota,
  negativo,
  destaque,
}: {
  titulo: string
  valor: string
  nota?: string
  negativo?: boolean
  destaque?: boolean
}) {
  return (
    <div className={destaque ? 'indicador alerta' : 'indicador'}>
      <span className="indicador-titulo">{titulo}</span>
      <b className={negativo && !destaque ? 'indicador-valor valor-negativo' : 'indicador-valor'}>{valor}</b>
      {nota && <small className="indicador-nota">{nota}</small>}
    </div>
  )
}

/** Valor com o sinal da cor: negativo em vermelho (saldo do período e acumulado). */
function Saldo({ centavos }: { centavos: Centavos }) {
  return <span className={centavos < 0 ? 'valor-negativo' : undefined}>{reais(centavos)}</span>
}

function detalheDoLancamento(l: LancamentoPrevisto, nomes: NomesDoFluxo): string {
  const o = l.origem
  if (o.tipo === 'fornecedor') return l.confirmado ? o.processo : `${o.processo} · previsto`
  if (o.fase === 'em-producao') return 'Previsto: job em produção'
  const base =
    o.fase === 'cobrada'
      ? (nomes.textoDaNota(o.notaId) ?? 'Sem emissão de nota')
      : o.fase === 'a-faturar'
        ? 'A faturar'
        : 'Antecipado'
  const parcela = o.parcelaNumero !== null ? ` · ${o.parcelaNumero}ª de ${o.totalDeParcelas}` : ''
  return `${base}${parcela}${l.confirmado ? '' : ' · previsto'}`
}

/** Lançamentos de um período: quem, job, detalhe e o valor na coluna de entrada ou de saída. */
function Lancamentos({ linha, nomes }: { linha: LinhaDoFluxo; nomes: NomesDoFluxo }) {
  return (
    <div className="rolagem">
      <table className="tabela">
        <thead>
          <tr>
            <th scope="col">Data</th>
            <th scope="col">Cliente ou fornecedor</th>
            <th scope="col">Job</th>
            <th scope="col">Detalhe</th>
            <th scope="col" className="num">
              Entrada
            </th>
            <th scope="col" className="num">
              Saída
            </th>
          </tr>
        </thead>
        <tbody>
          {linha.lancamentos.map((l, i) => {
            const quem =
              l.origem.tipo === 'cliente' ? nomes.clienteDoJob(l.origem.jobId) : nomes.fornecedor(l.origem.fornecedorId)
            return (
              // biome-ignore lint/suspicious/noArrayIndexKey: o lançamento não tem identidade própria; a ordem é fixa na leitura
              <tr key={i}>
                <td>{formatarData(l.data)}</td>
                <td>{quem}</td>
                <td>
                  <b>{nomes.rotuloDoJob(l.origem.jobId)}</b>
                </td>
                <td className="nota-celula">{detalheDoLancamento(l, nomes)}</td>
                <td className="num">{l.sentido === 'entrada' ? reais(l.valor) : ''}</td>
                <td className="num">{l.sentido === 'saida' ? reais(l.valor) : ''}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

/**
 * Financeiro › Fluxo previsto (T-92 C): quanto deve entrar e sair, por semana ou por mês, com o saldo acumulado. Só lê e
 * mostra: a leitura é `useFluxoPrevisto` e toda a conta é `montarFluxoPrevisto` (domínio). Dinheiro sempre em reais, a
 * partir de centavos inteiros. Nada é gravado aqui (as baixas ficam nas outras duas seções).
 */
export function FluxoPrevisto() {
  const { dados, nomes, carregando, atualizando, erro } = useFluxoPrevisto()
  const [visao, setVisao] = useState<VisaoDoFluxo>(VISAO_INICIAL)
  const [horizonte, setHorizonte] = useState<number>(HORIZONTES[VISAO_INICIAL].padrao)
  const [incluirPrevisoes, setIncluirPrevisoes] = useState(true)
  /** Linha com os lançamentos abertos: "atrasado" ou o início do período. */
  const [aberta, setAberta] = useState<string | null>(null)

  const resultado = useMemo(() => {
    if (!dados) return null
    try {
      return montarFluxoPrevisto({
        jobs: dados.jobs,
        origens: dados.origens,
        hoje: dados.hoje,
        calendario: dados.calendario,
        visao,
        horizonte,
        incluirPrevisoes,
      })
    } catch {
      return 'falhou' as const
    }
  }, [dados, visao, horizonte, incluirPrevisoes])

  // Com erro de leitura `dados` vem vazio: nunca se mostra total antigo como se estivesse completo.
  if (erro || resultado === 'falhou')
    return <FalhaAoCarregar mensagem="Não foi possível carregar o fluxo previsto. Os valores não são mostrados." />
  if (carregando || !dados || !resultado) return <Carregando />

  const fluxo = resultado
  const { indicadores } = fluxo
  const haAtrasado = indicadores.atrasado.entradas > 0 || indicadores.atrasado.saidas > 0
  const haLancamentos = fluxo.atrasado.lancamentos.length > 0 || fluxo.periodos.some((p) => p.lancamentos.length > 0)

  // Os jobs com parte ou tudo fora do fluxo: os que a leitura ignorou e os que o cálculo recusou, sem repetir.
  const doCalculo = new Set(fluxo.comProblema)
  const ignorados = new Map<string, string>()
  for (const j of dados.jobsIgnoradosNaLeitura) {
    const lado = doCalculo.has(j.jobId) ? 'ambos' : j.lado
    ignorados.set(j.jobId, lado === 'entradas' ? 'só a receber' : lado === 'saidas' ? 'só a pagar' : '')
  }
  for (const id of doCalculo) if (!ignorados.has(id)) ignorados.set(id, '')
  const jobsComProblema = [...ignorados.entries()]
    .map(([id, lado]) => ({ id, texto: `${nomes.rotuloDoJob(id)}${lado ? ` (${lado})` : ''}` }))
    .sort((a, b) => a.texto.localeCompare(b.texto, 'pt-BR', { numeric: true }))

  const foraDeData = textoDosSemData(fluxo.semData.quantidade)
  const valoresSemData = [
    fluxo.semData.entradas > 0 ? `${reais(fluxo.semData.entradas)} a receber` : null,
    fluxo.semData.saidas > 0 ? `${reais(fluxo.semData.saidas)} a pagar` : null,
  ].filter(Boolean)
  const semValor = textoDosSemValor(fluxo.semValorCalculado)
  const alem = fluxo.alemDoHorizonte
  const valoresAlem = [
    alem.entradas > 0 ? `${reais(alem.entradas)} a receber` : null,
    alem.saidas > 0 ? `${reais(alem.saidas)} a pagar` : null,
  ].filter(Boolean)

  function trocarVisao(nova: VisaoDoFluxo) {
    setVisao(nova)
    setHorizonte(HORIZONTES[nova].padrao)
    setAberta(null)
  }

  const linhaDeTabela = (chave: string, rotulo: string, linha: LinhaDoFluxo, negrito = false) => {
    const aberto = aberta === chave
    const quantidade = linha.lancamentos.length
    return (
      <Fragment key={chave}>
        <tr>
          <td>{negrito ? <b>{rotulo}</b> : rotulo}</td>
          <td className="num">{reais(linha.entradas)}</td>
          <td className="num">{reais(linha.saidas)}</td>
          <td className="num">
            <Saldo centavos={linha.saldo} />
          </td>
          <td className="num">
            <b>
              <Saldo centavos={linha.acumulado} />
            </b>
          </td>
          <td>
            {quantidade > 0 && (
              <Botao
                tamanho="linha"
                aria-expanded={aberto}
                aria-label={`${aberto ? 'Ocultar' : 'Ver'} lançamentos de ${rotulo}`}
                onClick={() => setAberta(aberto ? null : chave)}
              >
                {aberto ? 'Ocultar' : `Ver lançamentos (${quantidade})`}
              </Botao>
            )}
          </td>
        </tr>
        {aberto && (
          <tr>
            <td colSpan={6}>
              <Lancamentos linha={linha} nomes={nomes} />
            </td>
          </tr>
        )}
      </Fragment>
    )
  }

  return (
    <>
      <section className="indicadores" aria-label="Indicadores do fluxo previsto">
        <Indicador titulo={`A receber nos próximos ${DIAS_DOS_INDICADORES} dias`} valor={reais(indicadores.aReceber)} />
        <Indicador titulo={`A pagar nos próximos ${DIAS_DOS_INDICADORES} dias`} valor={reais(indicadores.aPagar)} />
        <Indicador
          titulo={`Saldo previsto dos próximos ${DIAS_DOS_INDICADORES} dias`}
          valor={reais(indicadores.saldo)}
          negativo={indicadores.saldo < 0}
        />
        <Indicador
          titulo="Atrasado"
          valor={reais(indicadores.atrasado.saldo)}
          nota={
            haAtrasado
              ? `${reais(indicadores.atrasado.entradas)} a receber · ${reais(indicadores.atrasado.saidas)} a pagar`
              : undefined
          }
          destaque={haAtrasado}
        />
      </section>

      <div className="filtros">
        <fieldset className="filtros-etiquetas">
          <legend className="so-leitor">Visão do fluxo</legend>
          {VISOES.map((v) => (
            <Botao
              key={v.codigo}
              tamanho="pequeno"
              variante={visao === v.codigo ? 'primario' : 'neutro'}
              aria-pressed={visao === v.codigo}
              onClick={() => trocarVisao(v.codigo)}
            >
              {v.rotulo}
            </Botao>
          ))}
        </fieldset>
        <fieldset className="filtros-etiquetas">
          <legend className="so-leitor">Horizonte</legend>
          {HORIZONTES[visao].opcoes.map((n) => (
            <Botao
              key={n}
              tamanho="pequeno"
              variante={horizonte === n ? 'primario' : 'neutro'}
              aria-pressed={horizonte === n}
              onClick={() => {
                setHorizonte(n)
                setAberta(null)
              }}
            >
              {textoDoHorizonte(visao, n)}
            </Botao>
          ))}
        </fieldset>
        <CaixaMarcar
          rotulo="Incluir jobs em produção"
          checked={incluirPrevisoes}
          onChange={(e) => setIncluirPrevisoes(e.target.checked)}
        />
        {atualizando && (
          <span className="nota" role="status">
            Atualizando…
          </span>
        )}
      </div>

      {haLancamentos ? (
        <div className="rolagem">
          <table className="tabela">
            <thead>
              <tr>
                <th scope="col">Período</th>
                <th scope="col" className="num">
                  Entradas
                </th>
                <th scope="col" className="num">
                  Saídas
                </th>
                <th scope="col" className="num">
                  Saldo do período
                </th>
                <th scope="col" className="num">
                  Saldo acumulado
                </th>
                <th scope="col">
                  <span className="so-leitor">Lançamentos</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {linhaDeTabela('atrasado', 'Atrasado', fluxo.atrasado, true)}
              {fluxo.periodos.map((p) => linhaDeTabela(p.inicio, p.rotulo, p))}
              <tr className="total">
                <td>
                  <b>Total</b>
                </td>
                <td className="num">
                  <b>{reais(fluxo.total.entradas)}</b>
                </td>
                <td className="num">
                  <b>{reais(fluxo.total.saidas)}</b>
                </td>
                <td className="num">
                  <b>
                    <Saldo centavos={fluxo.total.saldo} />
                  </b>
                </td>
                <td />
                <td />
              </tr>
            </tbody>
          </table>
        </div>
      ) : (
        <p className="vazio">Nada a receber nem a pagar no período.</p>
      )}

      {jobsComProblema.length > 0 && (
        <p className="erro" role="alert">
          {jobsComProblema.length} {jobsComProblema.length === 1 ? 'job' : 'jobs'} com parte ou tudo fora do fluxo (dado
          inválido): {jobsComProblema.map((j) => j.texto).join(', ')}.
        </p>
      )}
      {foraDeData && (
        <p className="nota">
          {foraDeData}
          {valoresSemData.length > 0 ? `: ${valoresSemData.join(' e ')}` : ''}.
        </p>
      )}
      {semValor && <p className="nota">{semValor}.</p>}
      {alem.quantidade > 0 && (
        <p className="nota">
          {alem.quantidade} {alem.quantidade === 1 ? 'lançamento depois' : 'lançamentos depois'} do último período, fora
          dos totais: {valoresAlem.join(' e ')}.
        </p>
      )}
      <p className="nota">
        Entradas: jobs aprovados e não cancelados, menos os já pagos há muito tempo. Saídas: trabalhos de fornecedores
        de jobs em produção e de jobs liberados desde {formatarData(dados.liberadosDesde)}; o que foi liberado antes
        disso e ainda não foi pago ao fornecedor não aparece. "Atrasado" é o que venceu antes de hoje e não foi pago. O
        saldo acumulado mostra só o movimento a partir de hoje, sem o saldo do banco, e não inclui impostos nem despesas
        fixas. Valores em reais.
      </p>
    </>
  )
}
