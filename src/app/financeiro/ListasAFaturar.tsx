import { type ReactNode, useState } from 'react'
import { Botao, type Coluna, Etiqueta, Tabela } from '@/app/ui'
import { tituloMes } from '@/domain/calendario'
import {
  documentoDoJob,
  documentoQueDistingueOGrupo,
  type GrupoMensalAFaturar,
  podeEmitir,
  resumoDeParcelasNaLista,
  rotuloDoBotaoEmitir,
} from '@/domain/faturamento'
import { rotuloCurtoPendencia, textoPendencia } from '@/domain/financeiro-nota'
import { formatarData, formatarDinheiro } from '@/domain/formato'
import { useAuth } from '@/lib/auth'
import { JanelaEmissao } from './JanelaEmissao'
import type { AFaturar, JobNaLista } from './useAFaturar'

/** A frase que abre a lista, na aba Orçamentos e na aba Financeiro (um texto só). */
export const FRASE_A_FATURAR =
  'Jobs liberados ao cliente (pessoa jurídica) aguardando nota fiscal ou invoice. Pessoa física não tem emissão. Quem paga adiantado entra depois do primeiro pagamento.'

interface Props {
  dados: AFaturar
  /** Clique no job abre o resumo dele (o resumo mora fora desta lista). */
  aoAbrirJob?: (jobId: string) => void
  /** Outra ação por job, ao lado da emissão (a "Baixa sem nota" da aba Financeiro); nulo = o job não a tem. */
  acaoDoJob?: (jobId: string) => ReactNode
}

/**
 * As duas listas de "A faturar" (T-86 R2): "Nota mensal, por cliente e mês de entrega" e "Nota ou fatura por job",
 * cada uma com o botão que abre a janela de emissão. A lista não decide nada: vem pronta de `useAFaturar`.
 * O mesmo componente serve a aba Orçamentos e, depois, Financeiro › Clientes › A faturar (T-87 C).
 */
export function ListasAFaturar({ dados, aoAbrirJob, acaoDoJob }: Props) {
  const { pessoa } = useAuth()
  const emite = podeEmitir(pessoa?.perfil ?? null)
  // Os jobs como estavam ao abrir: depois de a nota ser registrada eles saem da lista, e a janela precisa continuar
  // aberta (por exemplo, para tentar de novo o PDF).
  const [emitindo, setEmitindo] = useState<JobNaLista[] | null>(null)

  const todos = [...dados.porJob, ...dados.mensais.flatMap((g) => g.jobs)]
  const naJanela = (emitindo ?? []).map((antes) => todos.find((j) => j.id === antes.id) ?? antes)

  const botao = (jobs: JobNaLista[], mensal: boolean) =>
    emite && (
      <Botao tamanho="linha" onClick={() => setEmitindo(jobs)}>
        {rotuloDoBotaoEmitir(documentoDoJob(jobs[0]), mensal)}
      </Botao>
    )

  const colunasPorJob: Coluna<JobNaLista>[] = [
    { id: 'job', titulo: 'Job', celula: (j) => <b>{j.rotulo}</b> },
    {
      id: 'cliente',
      titulo: 'Cliente',
      celula: (j) => (
        <>
          {j.clienteNome}
          {j.pedidoCompra && (
            <span className="nota-celula">
              <span className="linha-celula">PC {j.pedidoCompra}</span>
            </span>
          )}
          {j.regrasDoCliente && <span className="linha-celula aviso-texto">Financeiro: {j.regrasDoCliente}</span>}
          {j.pendencia && (
            <span className="linha-celula">
              <Etiqueta tom="alerta" title={textoPendencia(j.pendencia.tipo, j.pendencia.texto)}>
                {rotuloCurtoPendencia(j.pendencia.tipo, j.pendencia.texto)}
              </Etiqueta>
            </span>
          )}
        </>
      ),
    },
    { id: 'liberado', titulo: 'Liberado em', celula: (j) => formatarData(j.liberadoEm) },
    {
      id: 'condicao',
      titulo: 'Condição',
      celula: (j) => {
        const parcelas = resumoDeParcelasNaLista(j)
        return (
          <>
            {j.condicaoNome || '—'}
            {parcelas && (
              <span className="nota-celula">
                <span className="linha-celula">{parcelas}</span>
              </span>
            )}
          </>
        )
      },
    },
    {
      id: 'valor',
      titulo: 'Valor',
      numerica: true,
      celula: (j) => formatarDinheiro(j.saldo.centavos, j.saldo.moeda),
    },
    {
      id: 'emitir',
      titulo: 'Emissão',
      celula: (j) => (
        <span className="acoes-linha">
          {botao([j], false)}
          {acaoDoJob?.(j.id)}
        </span>
      ),
    },
  ]

  const colunasMensais: Coluna<GrupoMensalAFaturar<JobNaLista>>[] = [
    { id: 'cliente', titulo: 'Cliente', celula: (g) => g.jobs[0].clienteNome },
    { id: 'mes', titulo: 'Mês de entrega', celula: (g) => (g.mes ? tituloMes(g.mes) : 'sem data') },
    {
      id: 'jobs',
      titulo: 'Jobs',
      celula: (g) => {
        const documento = documentoQueDistingueOGrupo(g, dados.mensais)
        const acoes = g.jobs.map((j) => ({ job: j, acao: acaoDoJob?.(j.id) }))
        return (
          <>
            {/* Com ação por job, um job por linha; sem ela, todos na mesma. */}
            {acoes.some((a) => a.acao)
              ? acoes.map(({ job, acao }) => (
                  <span key={job.id} className="linha-celula">
                    {job.rotulo} {acao}
                  </span>
                ))
              : g.jobs.map((j) => j.rotulo).join(', ')}
            {documento && (
              <span className="nota-celula">
                <span className="linha-celula">{documento}</span>
              </span>
            )}
          </>
        )
      },
    },
    { id: 'valor', titulo: 'Valor', numerica: true, celula: (g) => formatarDinheiro(g.saldoTotal, 'BRL') },
    { id: 'emitir', titulo: 'Emissão', celula: (g) => botao(g.jobs, true) },
  ]

  return (
    <>
      {dados.comErro > 0 && (
        <p className="erro" role="alert">
          {dados.comErro === 1 ? 'Um job tem' : `${dados.comErro} jobs têm`} dado inválido e ficou fora da lista.
        </p>
      )}

      {dados.mensais.length > 0 && (
        <section className="card bloco">
          <h2>Nota mensal, por cliente e mês de entrega</h2>
          <Tabela
            colunas={colunasMensais}
            linhas={dados.mensais}
            chave={(g) => `${g.clienteId}|${g.mes ?? ''}|${g.documento}`}
            vazio="Nenhuma nota mensal a emitir."
          />
        </section>
      )}

      <section className="card bloco">
        <h2>Nota ou fatura por job</h2>
        <Tabela
          colunas={colunasPorJob}
          linhas={dados.porJob}
          chave={(j) => j.id}
          aoClicarLinha={aoAbrirJob ? (j) => aoAbrirJob(j.id) : undefined}
          vazio="Nenhum job a faturar."
        />
      </section>

      {emitindo && naJanela.length > 0 && (
        <JanelaEmissao key={emitindo.map((j) => j.id).join('|')} jobs={naJanela} aoFechar={() => setEmitindo(null)} />
      )}
    </>
  )
}
