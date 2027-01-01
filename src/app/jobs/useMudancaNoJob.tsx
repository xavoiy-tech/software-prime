import { useQuery } from '@tanstack/react-query'
import { type ReactNode, useCallback, useState } from 'react'
import { BotaoConfirmado } from '@/app/orcamentos/FaixaDaMudanca'
import { useCadastrosDoOrcamento } from '@/app/orcamentos/useCadastrosDoOrcamento'
import { useMudancaDoPedido } from '@/app/orcamentos/useMudancaDoPedido'
import { Botao, CampoAreaTexto } from '@/app/ui'
import type { Perfil } from '@/domain/equipe'
import { perfilPodeMudar, podeMudarOPedido } from '@/domain/job/mudanca'
import { acoesDaMudanca, linhasDoHistorico, textoDaMudancaAguardando } from '@/domain/job/mudancaNoJob'
import { ROTULO_APROVAR_COM_VALOR_A_CONFIRMAR } from '@/domain/job/valorNovoDoFornecedor'
import type { ContextoDoCalculo } from '@/domain/orcamento/calculo'
import type { EstadoDoFormulario } from '@/domain/orcamento/formulario'
import { clienteDoEstado } from '@/domain/orcamento/formularioCabecalho'
import type { OrcamentoGravavel } from '@/domain/orcamento/gravacao'
import { usePessoas } from '@/lib/equipe'
import {
  CHAVE_MUDANCA_DO_PEDIDO,
  lerEstruturaDoJob,
  useMudancaDoPedido as useLeituraDaMudanca,
  useValoresAConfirmar,
} from '@/lib/mudancaDoJob'
import { useOrcamento } from '@/lib/orcamentos'
import { JanelaTirarDoJob } from './JanelaTirarDoJob'
import { ValoresAConfirmar } from './ValoresAConfirmar'

/** Quem lê a mudança do job (as mesmas políticas de `job_mudancas`). */
const PERFIS_QUE_LEEM: readonly Perfil[] = ['coordenacao', 'comercial', 'financeiro']
const LIMITE_DO_MOTIVO = 500
const novoId = () => crypto.randomUUID()
const nada = () => {}

interface Parametros {
  jobId: string
  orcamentoId: string | null
  perfil: Perfil | null
  cancelado: boolean
  liberado: boolean
  emStandBy: boolean
  /** Trabalho sem cobrança (T-120): o valor fica sempre R$ 0,00. */
  semCobranca: boolean
  /** Os botões ficam desligados (janela do job com alteração não salva). */
  desligado?: boolean
  /** "Informar valor novo" (T-196): abre "Mudar o pedido". */
  aoMudarPedido?: () => void
  /** Tirou do job ou fechou a mudança: a janela relê o job. */
  aoMudar?: () => void
}

/**
 * A mudança no pedido na janela e no resumo do job (T-162 C2): o bloco "Mudança no pedido" (a situação, o histórico do
 * que entrou e saiu e, para quem muda o pedido, "Cliente aprovou", "Descartar mudança" e "Manter o valor"), o botão
 * "Tirar do job" e a janela dele. Financeiro só lê. As regras estão em `src/domain/job/mudanca*.ts`.
 */
export function useMudancaNoJob(p: Parametros): { bloco: ReactNode; botaoTirar: ReactNode; janela: ReactNode } {
  const leitor = p.perfil !== null && PERFIS_QUE_LEEM.includes(p.perfil)
  const leitura = useLeituraDaMudanca(p.orcamentoId, leitor)
  const pessoas = usePessoas()
  const valores = useValoresAConfirmar(leitor)
  const [tirando, setTirando] = useState(false)

  const lido = leitura.data
  const job = lido?.job ?? null
  if (!lido || !job || !p.orcamentoId) return { bloco: null, botaoTirar: null, janela: null }

  const podeMudar = podeMudarOPedido({
    perfil: p.perfil,
    desfeito: false,
    cancelado: p.cancelado || job.cancelado,
    liberado: p.liberado || job.liberado,
    emStandBy: p.emStandBy,
  })
  const mudanca = lido.mudanca
  const resumo = mudanca ? { valorPara: mudanca.valorPara, temProposta: mudanca.proposta !== null } : null
  const texto = textoDaMudancaAguardando({ valorDoJob: job.valor, mudanca: resumo })
  const nomes = new Map((pessoas.data ?? []).map((x) => [x.id, x.nome]))
  const historico = linhasDoHistorico(lido.historico, (id) => (id ? (nomes.get(id) ?? '') : ''))

  const pendencias = (valores.data ?? []).filter((v) => v.jobId === p.jobId)

  const bloco =
    texto || historico.length > 0 || pendencias.length > 0 ? (
      <section className="card" aria-label="Mudança no pedido">
        <div className="ficha-campos">
          <b>Mudança no pedido</b>
          {texto && <span role="status">{texto}</span>}
          {pendencias.length > 0 && (
            <ValoresAConfirmar
              pendencias={pendencias}
              orcamentoId={p.orcamentoId}
              itensDoJob={job.itensDoJob}
              proposta={mudanca?.proposta ?? null}
              nomes={nomes}
              podeConfirmar={perfilPodeMudar(p.perfil)}
              aoInformar={podeMudar ? p.aoMudarPedido : undefined}
              desligado={p.desligado ?? false}
            />
          )}
          {historico.length > 0 && (
            <div className="nota-celula">
              {historico.map((l) => (
                <span key={`${l.em}-${l.texto}`} className="linha-celula">
                  {l.texto}
                </span>
              ))}
            </div>
          )}
          {podeMudar && mudanca && (
            <AcoesDaMudanca
              jobId={p.jobId}
              orcamentoId={p.orcamentoId}
              perfil={p.perfil}
              semCobranca={p.semCobranca}
              desligado={p.desligado ?? false}
              aoMudar={p.aoMudar ?? nada}
            />
          )}
        </div>
      </section>
    ) : null

  return {
    bloco,
    botaoTirar: podeMudar ? (
      <Botao disabled={p.desligado} onClick={() => setTirando(true)}>
        Tirar do job
      </Botao>
    ) : null,
    janela: tirando ? (
      <JanelaTirarDoJob
        jobId={p.jobId}
        orcamentoId={p.orcamentoId}
        perfil={p.perfil}
        semCobranca={p.semCobranca}
        leitura={lido}
        aoFechar={() => setTirando(false)}
        aoTirado={p.aoMudar ?? nada}
      />
    ) : null,
  }
}

interface PropsDasAcoes {
  jobId: string
  orcamentoId: string
  perfil: Perfil | null
  semCobranca: boolean
  desligado: boolean
  aoMudar: () => void
}

/** Os botões da mudança aguardando: carrega o pedido e os cadastros só para quem pode agir. */
function AcoesDaMudanca(p: PropsDasAcoes) {
  const cadastros = useCadastrosDoOrcamento()
  const orcamento = useOrcamento(p.orcamentoId)
  if (cadastros.falhou || orcamento.isError) {
    return <span className="erro">Não foi possível carregar o pedido do job.</span>
  }
  if (!cadastros.cad || !orcamento.data) return <span className="nota">Carregando…</span>
  return <AcoesCarregadas {...p} cad={cadastros.cad} pedido={orcamento.data} />
}

function AcoesCarregadas({
  jobId,
  perfil,
  semCobranca,
  desligado,
  aoMudar,
  cad,
  pedido,
}: PropsDasAcoes & {
  cad: NonNullable<ReturnType<typeof useCadastrosDoOrcamento>['cad']>
  pedido: OrcamentoGravavel
}) {
  const [conflito, setConflito] = useState<string | null>(null)
  const [mantendo, setMantendo] = useState(false)
  const [motivo, setMotivo] = useState('')
  const contextoDoCalculo = useCallback(
    (e: EstadoDoFormulario): ContextoDoCalculo => ({
      catalogo: cad.catalogo,
      parametros: cad.parametros.calculo,
      cliente: clienteDoEstado(e, cad.clientes),
      temJob: true,
    }),
    [cad],
  )
  // A mesma regra do "Cliente aprovou", "Descartar mudança" e "Manter o valor" do orçamento (C1).
  const mud = useMudancaDoPedido({
    pedido,
    temJob: true,
    semCobranca,
    perfil,
    cad,
    contextoDoCalculo,
    novoId,
    definirEstado: nada,
    levarAoCampo: nada,
    aoConflito: setConflito,
    aoRecarregar: aoMudar,
  })
  // Os fatos do financeiro (nota, pagamento, baixa sem nota): dizem se o valor novo pode valer e se cabe "Manter o valor".
  const estrutura = useQuery({
    queryKey: [...CHAVE_MUDANCA_DO_PEDIDO, 'estrutura', jobId],
    refetchOnMount: 'always',
    queryFn: () => lerEstruturaDoJob(jobId),
  })
  const job = mud.leitura?.job ?? null
  const mudanca = mud.leitura?.mudanca ?? null
  if (!job || !mudanca) return null
  const acoes = acoesDaMudanca({
    perfil,
    podeMudar: mud.podeMudar,
    mudanca: { temProposta: mudanca.proposta !== null, valorPara: mudanca.valorPara },
    valorDoJob: job.valor,
    financeiro: estrutura.data
      ? {
          notaEmVigor: estrutura.data.notaEmVigor,
          recebidoEmVigor: estrutura.data.recebidoEmVigor,
          pagoSemNota: estrutura.data.pagoSemNota,
        }
      : null,
  })
  const ocupado = desligado || mud.gravando
  const erro = conflito ?? mud.erro

  return (
    <>
      {acoes.recusaDoValor && (
        <span className="aviso-texto">
          {acoes.orientacao ? `${acoes.recusaDoValor} ${acoes.orientacao}` : acoes.recusaDoValor}
        </span>
      )}
      {mantendo && (
        <CampoAreaTexto
          rotulo="Motivo para manter o valor"
          largura="linha"
          rows={2}
          maxLength={LIMITE_DO_MOTIVO}
          value={motivo}
          onChange={(e) => setMotivo(e.target.value)}
        />
      )}
      {erro && (
        <span className="erro" role="alert">
          {erro}
        </span>
      )}
      <div className="ficha-acoes">
        <span className="espaco" />
        {acoes.descartar && (
          <BotaoConfirmado
            rotulo="Descartar mudança"
            rotuloConfirmar="Confirmar: descartar mudança"
            variante="perigo"
            disabled={ocupado}
            aoConfirmar={() => {
              setConflito(null)
              mud.descartar()
            }}
          />
        )}
        {acoes.manterValor && !mantendo && (
          <Botao tamanho="pequeno" disabled={ocupado} onClick={() => setMantendo(true)}>
            Manter o valor
          </Botao>
        )}
        {acoes.manterValor && mantendo && (
          <BotaoConfirmado
            rotulo="Manter o valor"
            rotuloConfirmar="Confirmar: manter o valor"
            variante="primario"
            disabled={ocupado}
            aoConfirmar={() => {
              setConflito(null)
              mud.manterValor(motivo)
            }}
          />
        )}
        {acoes.clienteAprovou && !acoes.recusaDoValor && (
          <BotaoConfirmado
            rotulo="Cliente aprovou"
            rotuloConfirmar={mud.valorAConfirmar ? ROTULO_APROVAR_COM_VALOR_A_CONFIRMAR : 'Confirmar: cliente aprovou'}
            variante="primario"
            disabled={ocupado}
            aoConfirmar={() => {
              setConflito(null)
              mud.clienteAprovou()
            }}
          />
        )}
      </div>
    </>
  )
}
