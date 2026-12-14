import { useMemo, useState } from 'react'
import { CampoSelecao, CampoTexto, Carregando, FalhaAoCarregar, useAviso } from '@/app/ui'
import { type MesISO, mesDe, nomeDoMes, tituloMes } from '@/domain/calendario'
import { podeAlterarImpostoPadrao } from '@/domain/configuracao'
import type { DataISO } from '@/domain/diasUteis'
import type { Centavos } from '@/domain/dinheiro'
import { formatarDinheiro } from '@/domain/formato'
import {
  anosDoFiltro,
  custosPorJobDasOrigens,
  diasUteisDoMes,
  indicadoresDoResumo,
  jobsParaOResumo,
  type LinhaMensal,
  mesesDoFiltro,
  metaParaGravar,
  notasDaMargem,
  projecaoDoMes,
  realizadoDoMes,
  semCustoLidoPorMes,
  type TotaisDaTabela,
  tabelaMensal,
  textoDaMeta,
  textoDeQuantidade,
  textoDoPercentual,
} from '@/domain/resumoFinanceiro'
import { useAuth } from '@/lib/auth'
import { useHoje } from '@/lib/calendario'
import { useConfiguracaoEmpresa } from '@/lib/configuracao'
import { useCalendario } from '@/lib/feriados'
import { mensagemDeErroDaMeta, useMetaDoMes, useResumoDosAnos, useSalvarMeta } from '@/lib/resumoFinanceiro'
import { BlocoImpostoPadrao } from './BlocoImpostoPadrao'
import { useContasAPagar } from './useContasAPagar'

const reais = (centavos: Centavos) => formatarDinheiro(centavos, 'BRL')
const capitalizar = (texto: string) => texto.charAt(0).toUpperCase() + texto.slice(1)

function Indicador({ titulo, valor, nota }: { titulo: string; valor: string; nota?: string }) {
  return (
    <div className="indicador">
      <span className="indicador-titulo">{titulo}</span>
      <b className="indicador-valor">{valor}</b>
      {nota && <small className="indicador-nota">{nota}</small>}
    </div>
  )
}

/** A meta do mês grava ao sair do campo (T-90 R10); campo apagado grava zero, que vale como "sem meta". */
function CampoDaMeta({ mes, gravada, desabilitado }: { mes: MesISO; gravada: Centavos | null; desabilitado: boolean }) {
  const salvar = useSalvarMeta()
  const { avisar } = useAviso()
  const [texto, setTexto] = useState(textoDaMeta(gravada))
  const [erro, setErro] = useState<string | null>(null)

  async function aoSair() {
    const lida = metaParaGravar(texto)
    if (!lida.ok) {
      setErro(lida.mensagem)
      return
    }
    setErro(null)
    const nova = lida.valor ?? 0
    setTexto(textoDaMeta(nova))
    if (nova === (gravada ?? 0)) return
    try {
      await salvar.mutateAsync({ mes, centavos: nova })
      avisar('Meta salva')
    } catch (e) {
      setErro(mensagemDeErroDaMeta(e))
    }
  }

  return (
    <CampoTexto
      rotulo="Meta do mês"
      inputMode="decimal"
      className="num"
      value={texto}
      disabled={desabilitado}
      erro={erro}
      onChange={(e) => {
        setTexto(e.target.value)
        setErro(null)
      }}
      onBlur={aoSair}
    />
  )
}

function Diferenca({ centavos }: { centavos: Centavos }) {
  return <b className={centavos < 0 ? 'valor-negativo' : 'valor-positivo'}>{reais(centavos)}</b>
}

function CelulasDaLinha({ t, margemPronta }: { t: TotaisDaTabela; margemPronta: boolean }) {
  return (
    <>
      <td className="num">{t.orcamentos.quantidade}</td>
      <td className="num">{reais(t.orcamentos.centavos)}</td>
      <td className="num">{t.aprovacoes.quantidade}</td>
      <td className="num">{textoDoPercentual(t.aprovacoes.pctQuantidade)}</td>
      <td className="num">{reais(t.aprovacoes.centavos)}</td>
      <td className="num">{textoDoPercentual(t.aprovacoes.pctValor)}</td>
      <td className="num">{margemPronta ? reais(t.margem.centavos) : '—'}</td>
      <td className="num">{margemPronta ? textoDoPercentual(t.margem.pct) : '—'}</td>
    </>
  )
}

const NOME_CURTO = (mes: MesISO) => capitalizar(nomeDoMes(mes).slice(0, 3))

/**
 * Financeiro › Resumo e projeção (T-90 C): indicadores do dia e do mês, projeção do mês pela meta (dias úteis com os
 * feriados do calendário) e a tabela mensal do ano. Tudo em reais; as contas estão em `resumoFinanceiro.ts`. A margem
 * só aparece onde os custos dos fornecedores foram lidos (as mesmas leituras de "Custos e fornecedores (a pagar)").
 */
export function ResumoEProjecao() {
  const { pessoa } = useAuth()
  const hoje = useHoje() as DataISO
  const feriados = useCalendario()
  const [mes, setMes] = useState<MesISO>(() => mesDe(hoje))
  const [anoDaTabela, setAnoDaTabela] = useState(() => Number(hoje.slice(0, 4)))

  const anoDeHoje = Number(hoje.slice(0, 4))
  const lido = useResumoDosAnos([anoDeHoje, Number(mes.slice(0, 4)), anoDaTabela])
  const meta = useMetaDoMes(mes)
  const configuracao = useConfiguracaoEmpresa()
  const contas = useContasAPagar()

  const custosPorJob = useMemo(
    () => (contas.dados ? custosPorJobDasOrigens(contas.dados.contas.origens, contas.dados.jobsLidos) : null),
    [contas.dados],
  )
  const custosDaMargem = configuracao.data !== undefined ? custosPorJob : null
  const margemPronta = custosDaMargem !== null
  // Sem o imposto padrão lido, nenhuma margem é calculada (custos vazios = margem nula): nunca imposto chutado.
  const impostoPadrao = configuracao.data?.impostoPct ?? null
  const jobs = useMemo(
    () =>
      lido.dados
        ? jobsParaOResumo(lido.dados.jobs, {
            impostoPadrao: impostoPadrao ?? 0,
            custosPorJob: impostoPadrao === null ? new Map() : (custosPorJob ?? new Map()),
          })
        : null,
    [lido.dados, impostoPadrao, custosPorJob],
  )

  const calendario = feriados.calendario
  if (lido.falhou || feriados.erro)
    return <FalhaAoCarregar mensagem="Não foi possível carregar o resumo do financeiro." />
  if (!lido.dados || !jobs || !calendario) return <Carregando />

  const orcamentos = lido.dados.orcamentos
  const dias = diasUteisDoMes(mes, hoje, calendario)
  const indicadores = indicadoresDoResumo({ orcamentos, jobs, hoje, mes, diasUteis: dias })
  const projecao = projecaoDoMes({
    meta: meta.data ?? null,
    realizado: realizadoDoMes({ jobs, mes }),
    diasUteis: dias,
  })
  const { linhas, geral } = tabelaMensal({ ano: anoDaTabela, orcamentos, jobs })
  // Mês (e "Geral") com job sem custo lido: sem margem, nunca R$ 0,00 nem valor parcial.
  const semCustoLido = custosDaMargem ? semCustoLidoPorMes(lido.dados.jobs, custosDaMargem, anoDaTabela) : null
  const totalSemCustoLido = [...(semCustoLido?.values() ?? [])].reduce((a, n) => a + n, 0)
  const notas = custosDaMargem
    ? notasDaMargem({ semMargem: geral.margem.semMargem, semCustoLido: totalSemCustoLido })
    : []
  const semLeituraDosCustos = (!contas.dados && !!contas.erro) || configuracao.isError

  return (
    <>
      <section className="indicadores" aria-label="Indicadores do resumo">
        <Indicador
          titulo="Orçado hoje"
          valor={reais(indicadores.orcadoHoje.centavos)}
          nota={textoDeQuantidade(indicadores.orcadoHoje.quantidade, 'orçamento', 'orçamentos')}
        />
        <Indicador
          titulo="Orçado no mês"
          valor={reais(indicadores.orcadoNoMes.centavos)}
          nota={textoDeQuantidade(indicadores.orcadoNoMes.quantidade, 'orçamento', 'orçamentos')}
        />
        <Indicador
          titulo="Aprovado hoje"
          valor={reais(indicadores.aprovadoHoje.centavos)}
          nota={textoDeQuantidade(indicadores.aprovadoHoje.quantidade, 'job', 'jobs')}
        />
        <Indicador
          titulo="Aprovado no mês"
          valor={reais(indicadores.aprovadoNoMes.centavos)}
          nota={`${textoDeQuantidade(indicadores.aprovadoNoMes.quantidade, 'job', 'jobs')} · ${textoDoPercentual(indicadores.aprovadoNoMes.pctDosOrcamentos)} dos orçamentos`}
        />
        <Indicador
          titulo="Média por dia útil"
          valor={reais(indicadores.mediaPorDiaUtil.centavos)}
          nota={`${indicadores.mediaPorDiaUtil.passados} de ${indicadores.mediaPorDiaUtil.total} dias úteis`}
        />
      </section>

      <section className="card bloco" aria-label="Projeção">
        <h3>Projeção</h3>
        <div className="filtros">
          <CampoSelecao
            rotulo="Mês"
            value={mes}
            onChange={(e) => setMes(e.target.value)}
            opcoes={mesesDoFiltro(hoje).map((m) => ({ valor: m, rotulo: capitalizar(tituloMes(m)) }))}
          />
          <CampoDaMeta
            key={`${mes}:${meta.isSuccess}`}
            mes={mes}
            gravada={meta.data ?? null}
            desabilitado={!meta.isSuccess}
          />
        </div>
        {meta.isError && (
          <p className="erro" role="alert">
            Não foi possível ler a meta do mês.
          </p>
        )}
        {projecao ? (
          <>
            <div className="rolagem">
              <table className="tabela">
                <thead>
                  <tr>
                    <th scope="col">Meta</th>
                    <th scope="col" className="num">
                      Realizado
                    </th>
                    <th scope="col" className="num">
                      A realizar
                    </th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>
                      <b>{reais(projecao.meta)}</b>
                    </td>
                    <td className="num">{reais(projecao.realizado)}</td>
                    <td className="num">{reais(projecao.aRealizar)}</td>
                  </tr>
                  <tr>
                    <td>{projecao.diasUteis.total} dias úteis</td>
                    <td className="num">{textoDoPercentual(projecao.pctRealizado)}</td>
                    <td className="num">{textoDoPercentual(projecao.pctARealizar)}</td>
                  </tr>
                  <tr>
                    <td className="nota-celula">dias úteis</td>
                    <td className="num">{projecao.diasUteis.passados} passados</td>
                    <td className="num">{projecao.diasUteis.restantes} restantes</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <div className="rolagem">
              <table className="tabela">
                <thead>
                  <tr>
                    <th scope="col">Média por dia</th>
                    <th scope="col" className="num">
                      Meta diária
                    </th>
                    <th scope="col" className="num">
                      Meta para o período
                    </th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>
                      <b>{reais(projecao.mediaPorDia)}</b>
                      <span className="nota-celula"> ({textoDoPercentual(projecao.pctMediaPorDia)} da meta)</span>
                    </td>
                    <td className="num">
                      <b>{reais(projecao.metaDiaria)}</b>
                      <span className="nota-celula"> ({textoDoPercentual(projecao.pctMetaDiaria)})</span>
                    </td>
                    <td className="num">
                      <b>{reais(projecao.metaDoPeriodo)}</b>
                    </td>
                  </tr>
                  <tr>
                    <td className="nota-celula">% do mês já decorrido: {textoDoPercentual(projecao.pctDecorrido)}</td>
                    <td />
                    <td className="num">
                      Diferença: <Diferenca centavos={projecao.diferenca} />
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </>
        ) : (
          meta.isSuccess && <p className="nota">Informe a meta do mês para ver a projeção.</p>
        )}
      </section>

      <section className="card bloco" aria-label="Mensal">
        <h3>Mensal</h3>
        <div className="filtros">
          <CampoSelecao
            rotulo="Ano"
            value={String(anoDaTabela)}
            onChange={(e) => setAnoDaTabela(Number(e.target.value))}
            opcoes={anosDoFiltro(hoje).map((a) => ({ valor: String(a), rotulo: String(a) }))}
          />
        </div>
        <div className="rolagem">
          <table className="tabela">
            <thead>
              <tr>
                <th scope="col" rowSpan={2}>
                  Mês
                </th>
                <th scope="colgroup" colSpan={2} className="centro">
                  Orçamentos
                </th>
                <th scope="colgroup" colSpan={4} className="centro">
                  Aprovações
                </th>
                <th scope="colgroup" colSpan={2} className="centro">
                  Margem de contribuição
                </th>
              </tr>
              <tr>
                {['nº', 'R$', 'nº', '% nº', 'R$', '% R$', 'R$', '%'].map((titulo, i) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: os títulos se repetem; a posição é a identidade
                  <th key={i} scope="col" className="num">
                    {titulo}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {linhas.map((l: LinhaMensal) => (
                <tr key={l.mes}>
                  <td>
                    <b>{NOME_CURTO(l.mes)}</b>
                  </td>
                  <CelulasDaLinha t={l} margemPronta={margemPronta && !semCustoLido?.has(l.mes)} />
                </tr>
              ))}
              <tr className="total">
                <td>
                  <b>Geral</b>
                </td>
                <CelulasDaLinha t={geral} margemPronta={margemPronta && totalSemCustoLido === 0} />
              </tr>
            </tbody>
          </table>
        </div>
        <p className="nota">
          Orçamentos contados pelo dia em que foram recebidos (na falta, criados); aprovações pelo mês da aprovação.
          Margem = valor aprovado − impostos − custos com fornecedores. Valores em reais.
        </p>
        {notas.map((n) => (
          <p key={n} className="nota">
            {n}
          </p>
        ))}
        {!margemPronta && (
          <p className={semLeituraDosCustos ? 'erro' : 'nota'} role={semLeituraDosCustos ? 'alert' : undefined}>
            {semLeituraDosCustos
              ? 'Não foi possível ler os custos dos fornecedores: a margem não aparece.'
              : 'Lendo os custos dos fornecedores para calcular a margem…'}
          </p>
        )}
      </section>

      {podeAlterarImpostoPadrao(pessoa?.perfil) && configuracao.data && (
        <BlocoImpostoPadrao atual={configuracao.data.impostoPct} />
      )}
    </>
  )
}
