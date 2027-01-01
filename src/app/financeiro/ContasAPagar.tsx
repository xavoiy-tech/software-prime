import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { CampoDoCusto } from '@/app/jobs/CampoDoCusto'
import { ResumoDoJob } from '@/app/jobs/ResumoDoJob'
import { Botao, Carregando, type Coluna, Etiqueta, FalhaAoCarregar, Prazo, Tabela } from '@/app/ui'
import { podeVerAPagar, textoSemValorCalculado, totalQueFalta } from '@/domain/contasAPagar'
import {
  AVISO_CUSTO_A_INFORMAR,
  FILTROS_DO_PAGAR,
  type FiltroDoPagar,
  type GrupoParaPagar,
  type LinhaDoCustoPorJob,
  MSG_JOB_ILEGIVEL,
  type OrigemDoJob,
  TEXTO_AGUARDANDO_APROVACAO,
  TITULO_DO_ADIANTADO,
  textoDoPctDoCusto,
  VAZIO_DO_PAGAR,
  valorAConfirmarNoPagar,
} from '@/domain/contasAPagarDosJobs'
import { podeInformarCusto } from '@/domain/custos'
import { podeEstornar } from '@/domain/estorno'
import { formatarData, formatarDinheiro } from '@/domain/formato'
import { textoDoValorAConfirmar } from '@/domain/job/valorNovoDoFornecedor'
import { QUANDO_PAGAR_PADRAO, textoPagamento } from '@/domain/pagamentoFornecedor'
import { useAuth } from '@/lib/auth'
import { chaveDasContasAPagar } from '@/lib/contasAPagar'
import { informarCusto, voltarAoCalculado } from '@/lib/custos'
import { useValoresAConfirmar } from '@/lib/mudancaDoJob'
import { JanelaEstornoDoPagamento } from './JanelaEstornoDoPagamento'
import { JanelaPagamentoAFornecedor } from './JanelaPagamentoAFornecedor'
import { type DadosDasContas, type ServicoPago, useContasAPagar } from './useContasAPagar'

type OrigemSemValor = DadosDasContas['contas']['semValor'][number]
type OrigemAguardando = DadosDasContas['contas']['aguardando'][number]
type GrupoAdiantado = DadosDasContas['contas']['adiantados'][number]
type GrupoAVencer = DadosDasContas['contas']['grupos'][number]

function Indicador({
  titulo,
  valor,
  nota,
  destaque,
}: {
  titulo: string
  valor: string
  nota?: string
  destaque?: boolean
}) {
  return (
    <div className={destaque ? 'indicador alerta' : 'indicador'}>
      <span className="indicador-titulo">{titulo}</span>
      <b className="indicador-valor">{valor}</b>
      {nota && <small className="indicador-nota">{nota}</small>}
    </div>
  )
}

/** Fornecedor e vencimento: a mesma chave que reúne os serviços de um pagamento. */
const chaveDoGrupo = (g: GrupoParaPagar) => `${g.fornecedorId}|${g.vencimento}`

/**
 * Financeiro › Custos e fornecedores (a pagar) (T-89 C): três indicadores, três filtros ("A pagar", "Pagos", "Custo por job"), a
 * janela "Pagamento a <fornecedor>" e o estorno. Cada lista vem pronta de `contasAPagarDosJobs.ts`; aqui só se desenha e se
 * abrem as janelas.
 */
export function ContasAPagar() {
  const { pessoa } = useAuth()
  const qc = useQueryClient()
  const perfil = pessoa?.perfil ?? null
  const { dados, carregando, erro } = useContasAPagar()
  const valores = useValoresAConfirmar(podeVerAPagar(perfil)).data
  const [filtro, setFiltro] = useState<FiltroDoPagar>('a-pagar')
  const [baixando, setBaixando] = useState<string | null>(null)
  const [estornando, setEstornando] = useState<string | null>(null)
  const [resumoDoJob, setResumoDoJob] = useState<string | null>(null)

  if (!podeVerAPagar(perfil)) return null
  if (erro && !dados) return <FalhaAoCarregar mensagem="Não foi possível carregar as contas a pagar." />
  if (carregando || !dados) return <Carregando />

  const { contas, hoje } = dados
  const aConfirmar = new Set((valores ?? []).flatMap((v) => (v.daEquipe ? [] : [v.destinoId])))
  const { indicadores } = contas
  const pode = podeVerAPagar(perfil)
  const grupoAberto = baixando
    ? ([...contas.grupos, ...contas.adiantados].find((g) => chaveDoGrupo(g) === baixando) ?? null)
    : null
  const totalDeAdiantados = contas.adiantados.reduce((n, g) => n + g.servicos.length, 0)
  const pagamentoAberto = estornando ? (dados.pagamentos.find((p) => p.pagamentoId === estornando) ?? null) : null

  /** Informar ou voltar ao calculado: o custo grava na hora; a lista e o job releem. */
  async function depoisDoCusto() {
    await Promise.all([
      qc.invalidateQueries({ queryKey: chaveDasContasAPagar }),
      qc.invalidateQueries({ queryKey: ['jobs', 'custos'] }),
    ])
  }

  const custoDe = (o: OrigemDoJob) => (
    <CampoDoCusto
      nome={`Custo de ${o.processo} do job ${o.jobRotulo}`}
      custo={o.naTela}
      podeEditar={podeInformarCusto(perfil)}
      aoInformar={async (centavos) => {
        await informarCusto(o.gravacao, centavos)
        await depoisDoCusto()
      }}
      aoVoltar={async () => {
        if (o.naTela.voltar) await voltarAoCalculado(o.gravacao, o.naTela.voltar)
        await depoisDoCusto()
      }}
    />
  )

  const botaoDarBaixa = (g: GrupoParaPagar) => (
    <Botao tamanho="linha" variante="primario" onClick={() => setBaixando(chaveDoGrupo(g))}>
      Dar baixa
    </Botao>
  )

  const abreJob = (id: string, rotulo: string) => (
    <Botao tamanho="linha" variante="neutro" onClick={() => setResumoDoJob(id)}>
      {rotulo}
    </Botao>
  )

  /** T-196: o valor do fornecedor que ficou provisório ao tirar um arquivo do job. */
  const avisoDoValor = (o: Parameters<typeof valorAConfirmarNoPagar>[0]) =>
    valorAConfirmarNoPagar(o, aConfirmar) && (
      <span className="nota-celula linha-celula">{textoDoValorAConfirmar([{ daEquipe: false }])}</span>
    )

  const colunasSemValor: Coluna<OrigemSemValor>[] = [
    { id: 'fornecedor', titulo: 'Fornecedor', celula: (o) => dados.nomeDoFornecedor(o.fornecedorId) },
    {
      id: 'job',
      titulo: 'Job',
      celula: (o) => (
        <>
          {abreJob(o.jobId, o.jobRotulo)}
          <span className="nota-celula"> · {dados.clienteDoJob(o.jobId)}</span>
          {avisoDoValor(o)}
        </>
      ),
    },
    { id: 'processo', titulo: 'Processo', celula: (o) => o.processo },
    { id: 'concluido', titulo: 'Concluído em', celula: (o) => formatarData(o.concluidaEm) },
    { id: 'custo', titulo: 'Custo', celula: custoDe },
  ]

  const colunasAguardando: Coluna<OrigemAguardando>[] = [
    { id: 'fornecedor', titulo: 'Fornecedor', celula: (o) => dados.nomeDoFornecedor(o.fornecedorId) },
    {
      id: 'job',
      titulo: 'Job',
      celula: (o) => (
        <>
          {abreJob(o.jobId, o.jobRotulo)}
          <span className="nota-celula"> · {dados.clienteDoJob(o.jobId)}</span>
          {avisoDoValor(o)}
        </>
      ),
    },
    { id: 'processo', titulo: 'Processo', celula: (o) => o.processo },
    { id: 'concluido', titulo: 'Concluído em', celula: (o) => formatarData(o.concluidaEm) },
    {
      id: 'valor',
      titulo: 'Valor',
      numerica: true,
      celula: (o) => (
        <>
          {formatarDinheiro(totalQueFalta([o]), 'BRL')}
          {o.naTela.textoAdiantado && <span className="nota-celula linha-celula">{o.naTela.textoAdiantado}</span>}
        </>
      ),
    },
  ]

  const colunasDosAdiantados: Coluna<GrupoAdiantado>[] = [
    { id: 'fornecedor', titulo: 'Fornecedor', celula: (g) => <b>{dados.nomeDoFornecedor(g.fornecedorId)}</b> },
    {
      id: 'jobs',
      titulo: 'Jobs',
      celula: (g) =>
        g.servicos.map((o) => (
          <div key={o.chave} className="linha-celula">
            {abreJob(o.jobId, o.jobRotulo)}
            <span className="nota-celula">
              {' '}
              · {dados.clienteDoJob(o.jobId)} · {o.processo}
            </span>
            {custoDe(o)}
            {avisoDoValor(o)}
          </div>
        )),
    },
    { id: 'total', titulo: 'Total', numerica: true, celula: (g) => <b>{formatarDinheiro(g.total.centavos, 'BRL')}</b> },
    ...(pode
      ? [{ id: 'acao', titulo: '', celula: (g: GrupoAdiantado) => (g.itens.length > 0 ? botaoDarBaixa(g) : null) }]
      : []),
  ]

  const colunasDosGrupos: Coluna<GrupoAVencer>[] = [
    {
      id: 'fornecedor',
      titulo: 'Fornecedor',
      celula: (g) => {
        const quando = dados.pagamentoDoFornecedor(g.fornecedorId)
        // Sem "quando pagar" no cadastro vale o padrão da empresa: a tela diz que é o padrão (revisão do PR #155, D-m).
        const texto = quando
          ? textoPagamento(quando.modo, quando.dias, quando.texto)
          : `${textoPagamento(QUANDO_PAGAR_PADRAO.modo, QUANDO_PAGAR_PADRAO.dias, null)} (padrão)`
        return (
          <>
            <b>{dados.nomeDoFornecedor(g.fornecedorId)}</b>
            <span className="nota-celula linha-celula">{texto}</span>
          </>
        )
      },
    },
    { id: 'vencimento', titulo: 'Vencimento', celula: (g) => <Prazo data={g.vencimento} hoje={hoje} /> },
    {
      id: 'jobs',
      titulo: 'Jobs',
      celula: (g) =>
        g.itens.map((i) => (
          <span key={i.chave} className="linha-celula">
            {abreJob(i.jobId, i.jobRotulo)}
            <span className="nota-celula">
              {' '}
              · {i.processo} · {formatarDinheiro(i.valor.centavos, 'BRL')}
            </span>
            {i.naTela.textoAdiantado && <span className="nota-celula linha-celula">{i.naTela.textoAdiantado}</span>}
            {avisoDoValor(i)}
          </span>
        )),
    },
    { id: 'total', titulo: 'Total', numerica: true, celula: (g) => <b>{formatarDinheiro(g.total.centavos, 'BRL')}</b> },
    ...(pode ? [{ id: 'acao', titulo: '', celula: botaoDarBaixa }] : []),
  ]

  const colunasPagos: Coluna<ServicoPago>[] = [
    { id: 'data', titulo: 'Pago em', celula: (c) => formatarData(c.data) },
    { id: 'fornecedor', titulo: 'Fornecedor', celula: (c) => c.fornecedorNome },
    { id: 'job', titulo: 'Job', celula: (c) => c.jobRotulo },
    { id: 'processo', titulo: 'Processo', celula: (c) => c.processo },
    { id: 'valor', titulo: 'Valor', numerica: true, celula: (c) => formatarDinheiro(c.valor.centavos, 'BRL') },
    ...(podeEstornar(perfil)
      ? [
          {
            id: 'acao',
            titulo: '',
            celula: (c: ServicoPago) => (
              <Botao tamanho="linha" onClick={() => setEstornando(c.pagamentoId)}>
                Estornar pagamento
              </Botao>
            ),
          },
        ]
      : []),
  ]

  const colunasCustoPorJob: Coluna<LinhaDoCustoPorJob>[] = [
    {
      id: 'job',
      titulo: 'Job',
      celula: (l) => (
        <>
          <b>{l.rotulo}</b>
          <span className="nota-celula"> · {dados.clienteDoJob(l.jobId)}</span>
        </>
      ),
    },
    {
      id: 'situacao',
      titulo: 'Situação',
      celula: (l) => <Etiqueta tom={l.situacao === 'Liberado' ? 'ok' : 'neutro'}>{l.situacao}</Etiqueta>,
    },
    {
      id: 'valor',
      titulo: 'Valor do job',
      numerica: true,
      celula: (l) => (l.valorDoJob === null ? '—' : formatarDinheiro(l.valorDoJob, 'BRL')),
    },
    { id: 'custo', titulo: 'Custo externo', numerica: true, celula: (l) => formatarDinheiro(l.custoExterno, 'BRL') },
    {
      id: 'pct',
      titulo: '% custo',
      numerica: true,
      celula: (l) => (
        <>
          {textoDoPctDoCusto(l)}
          {l.aInformar > 0 && <span className="nota-celula linha-celula">{AVISO_CUSTO_A_INFORMAR}</span>}
        </>
      ),
    },
  ]

  return (
    <>
      <section className="indicadores" aria-label="Indicadores das contas a pagar">
        <Indicador
          titulo="A pagar (concluído)"
          valor={formatarDinheiro(indicadores.aPagar, 'BRL')}
          nota={textoSemValorCalculado(contas.semValor.length)}
        />
        <Indicador
          titulo="Vencido"
          valor={formatarDinheiro(indicadores.vencido, 'BRL')}
          destaque={indicadores.temVencido}
        />
        <Indicador
          titulo="Previsto (em produção)"
          valor={formatarDinheiro(indicadores.previsto, 'BRL')}
          nota="processos externos ainda não concluídos"
        />
      </section>

      {dados.comProblema.length > 0 && (
        <section className="card bloco" role="alert">
          <h2>Jobs que não puderam ser lidos (ficam fora das listas e dos totais)</h2>
          <Tabela
            colunas={[
              { id: 'job', titulo: 'Job', celula: (j) => <b>{j.rotulo}</b> },
              { id: 'erro', titulo: 'Situação', celula: () => <span className="erro">{MSG_JOB_ILEGIVEL}</span> },
            ]}
            linhas={dados.comProblema}
            chave={(j) => j.id}
            vazio=""
          />
        </section>
      )}

      <div className="filtros">
        <fieldset className="filtros-etiquetas">
          <legend className="so-leitor">Mostrar custos e fornecedores</legend>
          {FILTROS_DO_PAGAR.map((f) => (
            <Botao
              key={f.codigo}
              tamanho="pequeno"
              variante={filtro === f.codigo ? 'primario' : 'neutro'}
              aria-pressed={filtro === f.codigo}
              onClick={() => setFiltro(f.codigo)}
            >
              {f.rotulo}
            </Botao>
          ))}
        </fieldset>
      </div>
      <p className="nota">Considera os jobs em produção e os liberados no último ano.</p>

      {filtro === 'a-pagar' && (
        <>
          {contas.semValor.length > 0 && (
            <section className="card bloco">
              <h3>Sem valor calculado ({contas.semValor.length})</h3>
              <p className="nota">
                Informe o custo no job, ou cadastre os valores do fornecedor em Executores Externos.
              </p>
              <Tabela colunas={colunasSemValor} linhas={contas.semValor} chave={(o) => o.chave} vazio="" />
            </section>
          )}
          {contas.adiantados.length > 0 && (
            <section className="card bloco">
              <h3>
                {TITULO_DO_ADIANTADO} ({totalDeAdiantados}) · {formatarDinheiro(contas.totalAdiantado, 'BRL')}
              </h3>
              <Tabela colunas={colunasDosAdiantados} linhas={contas.adiantados} chave={chaveDoGrupo} vazio="" />
            </section>
          )}
          {contas.aguardando.length > 0 && (
            <section className="card bloco">
              <h3>
                Aguardando aprovação do cliente ({contas.aguardando.length}) ·{' '}
                {formatarDinheiro(contas.totalAguardando, 'BRL')}
              </h3>
              <p className="nota">{TEXTO_AGUARDANDO_APROVACAO}</p>
              <Tabela colunas={colunasAguardando} linhas={contas.aguardando} chave={(o) => o.chave} vazio="" />
            </section>
          )}
          <section className="card bloco">
            <Tabela
              colunas={colunasDosGrupos}
              linhas={contas.grupos}
              chave={chaveDoGrupo}
              vazio={VAZIO_DO_PAGAR['a-pagar']}
            />
          </section>
        </>
      )}
      {filtro === 'pagos' && (
        <section className="card bloco">
          <Tabela colunas={colunasPagos} linhas={dados.pagos} chave={(c) => c.custoId} vazio={VAZIO_DO_PAGAR.pagos} />
        </section>
      )}
      {filtro === 'custo-por-job' && (
        <section className="card bloco">
          <Tabela
            colunas={colunasCustoPorJob}
            linhas={contas.custoPorJob}
            chave={(l) => l.jobId}
            aoClicarLinha={(l) => setResumoDoJob(l.jobId)}
            vazio={VAZIO_DO_PAGAR['custo-por-job']}
          />
        </section>
      )}

      {grupoAberto && (
        <JanelaPagamentoAFornecedor
          grupo={grupoAberto}
          fornecedor={dados.nomeDoFornecedor(grupoAberto.fornecedorId)}
          forma={dados.formaDoFornecedor(grupoAberto.fornecedorId)}
          aoFechar={() => setBaixando(null)}
        />
      )}
      {pagamentoAberto && (
        <JanelaEstornoDoPagamento
          pagamento={pagamentoAberto}
          fornecedor={dados.nomeDoFornecedor(pagamentoAberto.fornecedorId)}
          aoFechar={() => setEstornando(null)}
        />
      )}
      {resumoDoJob && <ResumoDoJob jobId={resumoDoJob} aoFechar={() => setResumoDoJob(null)} />}
    </>
  )
}
