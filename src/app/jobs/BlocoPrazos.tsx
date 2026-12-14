import { useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { Botao, CampoData, CampoTexto, useAviso } from '@/app/ui'
import {
  erroAoAutorizarPedido,
  erroPorPedidoPendente,
  LIMITE_DO_MOTIVO_DO_PRAZO,
  lerDiasDaProrrogacao,
  MSG_FERIADOS_DOS_PRAZOS,
  MSG_JOB_LIBERADO,
  MSG_PEDIDO_CANCELADO,
  MSG_PEDIDO_ENVIADO,
  MSG_PEDIDO_RECUSADO,
  MSG_PRAZO_CLIENTE_ALTERADO,
  MSG_PRAZO_ENTREGA_ALTERADO,
  mensagemDoPedidoAutorizado,
  pedidoPendente,
  perfilMexeNosPrazos,
  permissoesDePrazo,
  planoDeProrrogacao,
  textoDaPrevia,
  textoDoPedido,
  validarMudancaDePrazo,
} from '@/domain/job/prazos'
import { diasUteisPorExtenso } from '@/domain/job/standby'
import { useAuth } from '@/lib/auth'
import { useCalendario } from '@/lib/feriados'
import {
  alterarPrazoCliente,
  alterarPrazoEntrega,
  cancelarPedidoDePrazo,
  type JobDoResumoSimples,
  prorrogarPrazos,
  responderPedidoDePrazo,
  solicitarPrazoCliente,
  solicitarPrazoEntrega,
} from '@/lib/jobs'

type Formulario = 'pedir' | 'pedirEntrega' | 'alterar' | 'entrega' | 'prorrogar' | 'recusar'

interface Props {
  job: JobDoResumoSimples
}

/**
 * Prazos do job (T-74, PR C). Coordenação: pede ao comercial a mudança do prazo ao cliente ou do prazo de entrega (T-161),
 * cancela o pedido e prorroga os dois prazos. Comercial: altera o prazo ao cliente e o de entrega na hora, autoriza ou recusa o pedido e prorroga. Financeiro e
 * executor não veem este bloco (o registro das mudanças fica no resumo). Com o job liberado, cancelado ou em stand by só
 * sobram "Recusar" e "Cancelar pedido", com a frase do motivo. As regras (quem pode, datas, dias úteis, textos) ficam em
 * `src/domain/job/prazos.ts`; o banco confere tudo de novo. Gravar é sempre um clique de cada vez.
 */
export function BlocoPrazos({ job }: Props) {
  const { pessoa } = useAuth()
  const perfil = pessoa?.perfil ?? null
  const { avisar } = useAviso()
  const qc = useQueryClient()
  const calendario = useCalendario()
  const ocupado = useRef(false)
  const [gravando, setGravando] = useState(false)
  const [aberto, setAberto] = useState<Formulario | null>(null)
  const [novoPrazo, setNovoPrazo] = useState('')
  const [motivo, setMotivo] = useState('')
  const [dias, setDias] = useState('')
  const [motivoDaRecusa, setMotivoDaRecusa] = useState('')
  const [erro, setErro] = useState<string | null>(null)

  if (!perfilMexeNosPrazos(perfil)) return null

  const permissoes = permissoesDePrazo(perfil, {
    liberado: job.job.liberado_em !== null,
    cancelado: job.job.cancelado_em !== null,
    desfeito: job.job.aprovacao_desfeita_em !== null,
    emStandBy: job.semEtapas.emStandBy,
  })
  const pendente = pedidoPendente(job.historicoDePrazo)
  const cal = calendario.pronto ? calendario.calendario : undefined
  const plano =
    aberto === 'prorrogar' && cal
      ? planoDeProrrogacao({
          dias: lerDiasDaProrrogacao(dias),
          prazo: job.job.prazo,
          prazoCliente: job.prazoCliente,
          cal,
        })
      : null
  const erroDoPlano = plano && 'erro' in plano && dias.trim() !== '' ? plano.erro : null
  const erroDosFeriados = aberto === 'prorrogar' && !cal ? (calendario.erro ?? MSG_FERIADOS_DOS_PRAZOS) : null

  function fechar() {
    setAberto(null)
    setNovoPrazo('')
    setMotivo('')
    setDias('')
    setMotivoDaRecusa('')
    setErro(null)
  }

  function abrir(formulario: Formulario) {
    setErro(null)
    const acao =
      formulario === 'pedir' || formulario === 'pedirEntrega'
        ? 'pedir'
        : formulario === 'alterar'
          ? 'alterarCliente'
          : formulario === 'entrega'
            ? 'alterarEntrega'
            : 'prorrogar'
    // Alterar o prazo de entrega só espera o pedido do prazo de entrega; o pedido do prazo ao cliente não o impede
    // (o banco confere o limite do prazo ao cliente).
    const recusa = erroPorPedidoPendente(acao, pendente)
    if (recusa) {
      setErro(recusa)
      return
    }
    setAberto(formulario)
  }

  /** Um clique de cada vez. Dando certo ou não, as telas releem: uma recusa quase sempre quer dizer que outra pessoa mexeu antes. */
  async function executar(passos: () => Promise<string>) {
    if (ocupado.current) return
    ocupado.current = true
    setGravando(true)
    setErro(null)
    try {
      avisar(await passos())
      fechar()
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Não foi possível concluir. Tente de novo.')
    }
    try {
      await Promise.all([qc.invalidateQueries({ queryKey: ['jobs'] }), qc.invalidateQueries({ queryKey: ['avisos'] })])
    } finally {
      ocupado.current = false
      setGravando(false)
    }
  }

  /** "Enviar pedido" da coordenação, do prazo de entrega: só a data; a hora e o prazo ao cliente não mudam. */
  function confirmarPedidoDeEntrega() {
    if (aberto !== 'pedirEntrega' || !job.job.prazo) return
    const falha = validarMudancaDePrazo({
      campo: 'entrega',
      quem: 'pedido',
      de: job.job.prazo,
      para: novoPrazo || null,
      motivo: motivo.trim(),
      prazoEntrega: job.job.prazo,
      prazoCliente: job.prazoCliente,
    })
    if (falha) {
      setErro(falha)
      return
    }
    const de = job.job.prazo
    void executar(async () => {
      await solicitarPrazoEntrega(job.job.id, de, novoPrazo, motivo.trim())
      return MSG_PEDIDO_ENVIADO
    })
  }

  /** "Enviar pedido" (coordenação) e "Alterar prazo" (comercial): o mesmo formulário. */
  function confirmarPrazoAoCliente() {
    if (aberto !== 'pedir' && aberto !== 'alterar') return
    const falha = validarMudancaDePrazo({
      campo: 'cliente',
      de: job.prazoCliente,
      para: novoPrazo || null,
      motivo: motivo.trim(),
      prazoEntrega: job.job.prazo,
      prazoCliente: job.prazoCliente,
    })
    if (falha) {
      setErro(falha)
      return
    }
    const pedir = aberto === 'pedir'
    void executar(async () => {
      if (pedir) await solicitarPrazoCliente(job.job.id, job.prazoCliente, novoPrazo, motivo.trim())
      else await alterarPrazoCliente(job.job.id, job.prazoCliente, novoPrazo, motivo.trim())
      return pedir ? MSG_PEDIDO_ENVIADO : MSG_PRAZO_CLIENTE_ALTERADO
    })
  }

  /** "Alterar prazo de entrega" (comercial): só a data; a hora e o prazo ao cliente não mudam. */
  function confirmarPrazoDeEntrega() {
    if (aberto !== 'entrega' || !job.job.prazo) return
    const falha = validarMudancaDePrazo({
      campo: 'entrega',
      de: job.job.prazo,
      para: novoPrazo || null,
      motivo: motivo.trim(),
      prazoEntrega: job.job.prazo,
      prazoCliente: job.prazoCliente,
    })
    if (falha) {
      setErro(falha)
      return
    }
    const de = job.job.prazo
    void executar(async () => {
      await alterarPrazoEntrega(job.job.id, de, novoPrazo, motivo.trim())
      return MSG_PRAZO_ENTREGA_ALTERADO
    })
  }

  function confirmarProrrogacao() {
    // Sem feriados não se calcula nem se grava; o erro dos feriados e o dos dias já estão na tela.
    if (!cal) return
    const feito = planoDeProrrogacao({
      dias: lerDiasDaProrrogacao(dias),
      prazo: job.job.prazo,
      prazoCliente: job.prazoCliente,
      cal,
    })
    if ('erro' in feito) {
      if (!erroDoPlano) setErro(feito.erro)
      return
    }
    void executar(async () => {
      await prorrogarPrazos(job.job.id, feito)
      return `Prazos prorrogados em ${diasUteisPorExtenso(feito.dias)}.`
    })
  }

  function autorizar() {
    if (!pendente) return
    const falha = erroAoAutorizarPedido({
      campo: pendente.campo,
      pedidoDe: pendente.deData,
      pedidoPara: pendente.paraData,
      prazoEntrega: job.job.prazo,
      prazoCliente: job.prazoCliente,
    })
    if (falha) {
      setErro(falha)
      return
    }
    void executar(async () => {
      await responderPedidoDePrazo(pendente.id, true)
      return mensagemDoPedidoAutorizado(pendente.campo)
    })
  }

  function recusar() {
    if (!pendente) return
    void executar(async () => {
      await responderPedidoDePrazo(pendente.id, false, motivoDaRecusa.trim())
      return MSG_PEDIDO_RECUSADO
    })
  }

  function cancelar() {
    if (!pendente) return
    void executar(async () => {
      await cancelarPedidoDePrazo(pendente.id)
      return MSG_PEDIDO_CANCELADO
    })
  }

  const recusando = aberto === 'recusar'
  const podeProrrogar = permissoes.prorrogar && job.job.prazo !== null
  const podeAlterarEntrega = permissoes.alterarEntrega && job.job.prazo !== null
  const podePedirEntrega = permissoes.pedirEntrega && job.job.prazo !== null
  const temAcao =
    permissoes.pedirCliente || podePedirEntrega || permissoes.alterarCliente || podeAlterarEntrega || podeProrrogar
  const preencheuPrazo = aberto === 'pedir' || aberto === 'pedirEntrega' || aberto === 'alterar' || aberto === 'entrega'
  const doPrazoDeEntrega = aberto === 'pedirEntrega' || aberto === 'entrega'

  return (
    <section className="prazos-bloco" aria-label="Prazos">
      {pendente && (
        <div className="orc-faixa">
          <span>
            {textoDoPedido(pendente)}
            {permissoes.cancelarPedido && ' · aguardando o comercial'}
          </span>
          <span className="espaco" />
          {permissoes.responderPedido && !recusando && (
            <Botao tamanho="pequeno" variante="primario" disabled={gravando} onClick={autorizar}>
              Autorizar
            </Botao>
          )}
          {permissoes.recusarPedido && !recusando && (
            <Botao tamanho="pequeno" disabled={gravando} onClick={() => setAberto('recusar')}>
              Recusar
            </Botao>
          )}
          {permissoes.cancelarPedido && (
            <Botao tamanho="pequeno" disabled={gravando} onClick={cancelar}>
              Cancelar pedido
            </Botao>
          )}
        </div>
      )}

      {pendente && recusando && (
        <div className="prazos-linha">
          <CampoTexto
            rotulo="Motivo da recusa (opcional)"
            value={motivoDaRecusa}
            maxLength={LIMITE_DO_MOTIVO_DO_PRAZO}
            disabled={gravando}
            onChange={(e) => setMotivoDaRecusa(e.target.value)}
          />
          <Botao variante="perigo" disabled={gravando} onClick={recusar}>
            Confirmar recusa
          </Botao>
          <Botao disabled={gravando} onClick={fechar}>
            Voltar
          </Botao>
        </div>
      )}

      {/* Job liberado: a faixa "Liberado ao cliente em …", logo acima, já diz. */}
      {permissoes.motivoDoBloqueio && permissoes.motivoDoBloqueio !== MSG_JOB_LIBERADO && (
        <p className="nota-celula">{permissoes.motivoDoBloqueio}</p>
      )}

      {aberto === null && temAcao && (
        <div className="prazos-acoes">
          {permissoes.pedirCliente && (
            <Botao tamanho="pequeno" disabled={gravando} onClick={() => abrir('pedir')}>
              Pedir mudança do prazo ao cliente
            </Botao>
          )}
          {podePedirEntrega && (
            <Botao tamanho="pequeno" disabled={gravando} onClick={() => abrir('pedirEntrega')}>
              Pedir mudança do prazo de entrega
            </Botao>
          )}
          {permissoes.alterarCliente && (
            <Botao tamanho="pequeno" disabled={gravando} onClick={() => abrir('alterar')}>
              Alterar prazo ao cliente
            </Botao>
          )}
          {podeAlterarEntrega && (
            <Botao tamanho="pequeno" disabled={gravando} onClick={() => abrir('entrega')}>
              Alterar prazo de entrega
            </Botao>
          )}
          {podeProrrogar && (
            <Botao tamanho="pequeno" disabled={gravando} onClick={() => abrir('prorrogar')}>
              Prorrogar prazos
            </Botao>
          )}
        </div>
      )}

      {preencheuPrazo && (
        <div className="prazos-linha">
          <CampoData
            rotulo={doPrazoDeEntrega ? 'Novo prazo de entrega' : 'Novo prazo ao cliente'}
            value={novoPrazo}
            disabled={gravando}
            onChange={(e) => setNovoPrazo(e.target.value)}
          />
          <CampoTexto
            rotulo="Motivo"
            largura="dupla"
            value={motivo}
            maxLength={LIMITE_DO_MOTIVO_DO_PRAZO}
            disabled={gravando}
            onChange={(e) => setMotivo(e.target.value)}
          />
          <Botao
            variante="primario"
            disabled={gravando}
            onClick={
              aberto === 'entrega'
                ? confirmarPrazoDeEntrega
                : aberto === 'pedirEntrega'
                  ? confirmarPedidoDeEntrega
                  : confirmarPrazoAoCliente
            }
          >
            {aberto === 'pedir' || aberto === 'pedirEntrega' ? 'Enviar pedido' : 'Alterar prazo'}
          </Botao>
          <Botao disabled={gravando} onClick={fechar}>
            Voltar
          </Botao>
        </div>
      )}

      {aberto === 'prorrogar' && (
        <>
          <div className="prazos-linha">
            <CampoTexto
              rotulo="Dias úteis"
              inputMode="numeric"
              maxLength={3}
              value={dias}
              disabled={gravando}
              onChange={(e) => setDias(e.target.value)}
            />
            <Botao variante="primario" disabled={gravando} onClick={confirmarProrrogacao}>
              Confirmar prorrogação
            </Botao>
            <Botao disabled={gravando} onClick={fechar}>
              Voltar
            </Botao>
          </div>
          {plano && !('erro' in plano) && <p className="nota-celula">{textoDaPrevia(plano)}</p>}
          {plano && !('erro' in plano) && plano.aviso && <p className="aviso-texto">{plano.aviso}</p>}
          {(erroDoPlano ?? erroDosFeriados) && <p className="erro">{erroDoPlano ?? erroDosFeriados}</p>}
        </>
      )}

      {erro && (
        <p className="erro" role="alert">
          {erro}
        </p>
      )}
    </section>
  )
}
