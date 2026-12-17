import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useMemo, useRef, useState } from 'react'
import { BotaoConfirmado } from '@/app/orcamentos/FaixaDaMudanca'
import { contaDoPedido, diferencaMantida } from '@/app/orcamentos/mudancaGuardada'
import { useCadastrosDoOrcamento } from '@/app/orcamentos/useCadastrosDoOrcamento'
import { Botao, CaixaMarcar, CampoAreaTexto, CampoTexto, Janela, useAviso } from '@/app/ui'
import type { Perfil } from '@/domain/equipe'
import { formatarDinheiro } from '@/domain/formato'
import {
  type Alvo,
  AVISO_ACOMPANHANTES_NAO_MUDAM,
  AVISO_PALAVRAS_IGUAIS,
  classificarRetirada,
  type EstruturaDoJob,
  type ItemQuePedePalavras,
  itensQuePedemPalavras,
  lerPalavrasQueFicam,
  PERFIS_DA_RETIRADA_COMECADA,
  palavrasIguaisAsDeHoje,
  podeRetirar,
  retiradaDoPedido,
} from '@/domain/job/mudanca'
import { MSG_SEM_CALCULO } from '@/domain/job/mudancaNoFormulario'
import { type LinhaParaRetirar, opcoesDaRetirada, textoDepoisDeTirar, textoDoQueSai } from '@/domain/job/mudancaNoJob'
import { type OrcamentoGravavel, paraEnvio } from '@/domain/orcamento/gravacao'
import { CHAVE_MUDANCA_DO_PEDIDO, lerEstruturaDoJob, type MudancaDoPedido, retirarDoJob } from '@/lib/mudancaDoJob'
import { ErroDoOrcamento } from '@/lib/orcamentoFuncoes'
import { useOrcamento } from '@/lib/orcamentos'

/** O motivo do começado vai a `job_retiradas.motivo` (o banco aceita texto livre; a tela limita como no cancelamento). */
const LIMITE_DO_MOTIVO = 500
const novoId = () => crypto.randomUUID()
const chave = (a: Alvo) => `${a.alvo}:${a.id}`

interface Props {
  jobId: string
  orcamentoId: string
  perfil: Perfil | null
  semCobranca: boolean
  /** O job e a mudança lidos (a diferença mantida e o valor do job saem daqui). */
  leitura: MudancaDoPedido
  aoFechar: () => void
  /** Tirou: a janela do job relê o que mudou. */
  aoTirado: () => void
}

/**
 * "Tirar do job" (T-162 C2; regras M5, M8, M12): os serviços do job, com os idiomas e os arquivos que saem sozinhos, e a
 * classe de cada um (livre; começado, só a coordenação, com motivo; bloqueado, com a frase). As etapas do que sai deixam
 * a fila na hora; o valor do job só muda no "Cliente aprovou". O banco (`retirar_do_job`) confere tudo de novo.
 */
export function JanelaTirarDoJob(p: Props) {
  const cadastros = useCadastrosDoOrcamento()
  const orcamento = useOrcamento(p.orcamentoId)
  const estrutura = useQuery({
    queryKey: [...CHAVE_MUDANCA_DO_PEDIDO, 'estrutura', p.jobId],
    refetchOnMount: 'always',
    queryFn: () => lerEstruturaDoJob(p.jobId),
  })
  const falhou = cadastros.falhou || orcamento.isError || estrutura.isError
  const cad = cadastros.cad
  if (falhou || !cad || !orcamento.data || !estrutura.data) {
    return (
      <Janela aberta aoFechar={p.aoFechar} titulo="Tirar do job">
        {falhou ? (
          <p className="erro">Não foi possível carregar o pedido do job.</p>
        ) : (
          <p className="nota">Carregando…</p>
        )}
      </Janela>
    )
  }
  return <Conteudo {...p} cad={cad} pedido={orcamento.data} estrutura={estrutura.data} />
}

function Conteudo({
  jobId,
  perfil,
  semCobranca,
  leitura,
  aoFechar,
  aoTirado,
  cad,
  pedido,
  estrutura,
}: Props & {
  cad: NonNullable<ReturnType<typeof useCadastrosDoOrcamento>['cad']>
  pedido: OrcamentoGravavel
  estrutura: EstruturaDoJob
}) {
  const { avisar } = useAviso()
  const qc = useQueryClient()
  const ocupado = useRef(false)
  const [gravando, setGravando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const [marcados, setMarcados] = useState<Alvo[]>([])
  const [motivo, setMotivo] = useState('')
  /** As palavras que ficam digitadas, por serviço (só vale o que a prévia pede, T-176). */
  const [palavras, setPalavras] = useState<Record<string, string>>({})

  const servicos = useMemo(
    () => opcoesDaRetirada({ pedido, estrutura, catalogo: cad.catalogo, perfil }),
    [pedido, estrutura, cad.catalogo, perfil],
  )
  const conta = useMemo(() => contaDoPedido(cad), [cad])
  const job = leitura.job

  /** O que sai e o valor novo, com o que está marcado (a mesma conta que vai ao banco). */
  const previa = useMemo(() => {
    if (!marcados.length || !job) return null
    const classificacao = classificarRetirada({ alvos: marcados, pedido, estrutura })
    if (classificacao.classe === 'bloqueada')
      return { erro: classificacao.motivo, classificacao, pedem: [], novas: new Map<string, number>() }
    // T-176: o serviço cobrado por palavras que perde arquivo pede as palavras que ficam; sem elas, não há valor novo.
    const pedem: ItemQuePedePalavras[] = classificacao.sai
      ? itensQuePedemPalavras({ pedido, sai: classificacao.sai, itensDoJob: job.itensDoJob, catalogo: cad.catalogo })
      : []
    const novas = new Map<string, number>()
    for (const item of pedem) {
      const lida = lerPalavrasQueFicam(palavras[item.itemId] ?? '', item.palavrasHoje)
      if (lida.ok) novas.set(item.itemId, lida.valor)
    }
    if (novas.size < pedem.length) return { classificacao, pedem, novas }
    try {
      const r = retiradaDoPedido({
        pedido,
        alvos: marcados,
        itensDoJob: job.itensDoJob,
        catalogo: cad.catalogo,
        palavrasNovas: novas,
        calcularTotal: (orc) => {
          const total = conta(orc)
          if (!total) throw new Error(MSG_SEM_CALCULO)
          return total
        },
        dinheiro: {
          valorDoJob: job.valor,
          semCobranca,
          notaEmVigor: estrutura.notaEmVigor,
          recebidoEmVigor: estrutura.recebidoEmVigor,
          pagoSemNota: estrutura.pagoSemNota,
          valorMantido: diferencaMantida({ leitura, pedido, semCobranca, conta }),
        },
      })
      return r.ok ? { retirada: r, classificacao, pedem, novas } : { erro: r.mensagem, classificacao, pedem, novas }
    } catch (e) {
      return { erro: e instanceof Error ? e.message : MSG_SEM_CALCULO, classificacao, pedem, novas }
    }
  }, [marcados, job, pedido, estrutura, conta, semCobranca, leitura, cad.catalogo, palavras])

  // Desmarcou o arquivo: o campo das palavras some e o que estava digitado vai junto.
  const quemPede = previa?.pedem.map((i) => i.itemId).join(',') ?? ''
  useEffect(() => {
    const ids = new Set(quemPede ? quemPede.split(',') : [])
    setPalavras((m) =>
      Object.keys(m).every((k) => ids.has(k)) ? m : Object.fromEntries(Object.entries(m).filter(([k]) => ids.has(k))),
    )
  }, [quemPede])

  const pedeMotivo =
    previa?.classificacao.classe === 'comecada' && perfil !== null && PERFIS_DA_RETIRADA_COMECADA.includes(perfil)

  function marcar(alvo: Alvo, sim: boolean) {
    setErro(null)
    setMarcados((m) =>
      sim ? [...m.filter((x) => chave(x) !== chave(alvo)), alvo] : m.filter((x) => chave(x) !== chave(alvo)),
    )
  }

  async function tirar() {
    if (ocupado.current || !job || !previa || !('retirada' in previa) || !previa.retirada) return
    const decisao = podeRetirar({ perfil, classificacao: previa.classificacao, motivo })
    if (!decisao.ok) {
      setErro(decisao.mensagem)
      return
    }
    ocupado.current = true
    setGravando(true)
    setErro(null)
    try {
      const r = previa.retirada
      const feita = await retirarDoJob({
        jobId,
        alvos: marcados,
        pedido: paraEnvio(r.pedido, r.totaisPorOpcao, novoId),
        valorPara: r.valorPara,
        motivo: decisao.motivo,
        orcamentoVersao: pedido.atualizadoEm ?? '',
      })
      await Promise.all([
        qc.invalidateQueries({ queryKey: CHAVE_MUDANCA_DO_PEDIDO }),
        qc.invalidateQueries({ queryKey: ['jobs'] }),
        qc.invalidateQueries({ queryKey: ['orcamentos'] }),
        qc.invalidateQueries({ queryKey: ['avisos'] }),
        // A etapa que saiu deixa a fila e o histórico do executor.
        qc.invalidateQueries({ queryKey: ['meus-servicos'] }),
      ])
      avisar(textoDepoisDeTirar(feita, job.valor))
      aoTirado()
      aoFechar()
    } catch (e) {
      const mensagem = e instanceof Error ? e.message : 'Não foi possível tirar do job. Tente de novo.'
      setErro(mensagem)
      // Versão velha ou recusa por algo que mudou: relê o pedido e os fatos para a tela mostrar o que está gravado.
      if (e instanceof ErroDoOrcamento && e.alteradoPorOutraPessoa) {
        void qc.invalidateQueries({ queryKey: ['orcamentos'] })
        void qc.invalidateQueries({ queryKey: CHAVE_MUDANCA_DO_PEDIDO })
      }
    } finally {
      ocupado.current = false
      setGravando(false)
    }
  }

  const marcado = (a: Alvo) => marcados.some((x) => chave(x) === chave(a))
  const caixa = (l: LinhaParaRetirar) => (
    <div key={chave(l.alvo)}>
      <CaixaMarcar
        rotulo={l.rotulo}
        checked={marcado(l.alvo)}
        disabled={!l.podeMarcar}
        onChange={(e) => marcar(l.alvo, e.target.checked)}
      />
      {l.frase && <span className="nota-celula"> {l.frase}</span>}
    </div>
  )

  return (
    <Janela aberta aoFechar={aoFechar} titulo="Tirar do job" alterado={marcados.length > 0}>
      <fieldset disabled={gravando} className="ficha-campos">
        {servicos.length === 0 && (
          <p className="aviso-texto">
            Este job não tem a lista dos serviços aprovados, por isso não há o que tirar por aqui.
          </p>
        )}
        {servicos.map((s) => (
          <section key={s.alvo.id} className="card">
            <div className="ficha-campos">
              {caixa(s)}
              {[...s.idiomas, ...s.arquivos].length > 0 && (
                <div className="ficha-campos" style={{ paddingLeft: '1.5rem' }}>
                  {s.idiomas.map(caixa)}
                  {s.arquivos.map(caixa)}
                </div>
              )}
            </div>
          </section>
        ))}

        {previa?.pedem.map((item) => {
          const texto = palavras[item.itemId] ?? ''
          const lida = lerPalavrasQueFicam(texto, item.palavrasHoje)
          return (
            <div key={item.itemId} style={{ display: 'flex', alignItems: 'flex-end', gap: '0.75rem' }}>
              <CampoTexto
                rotulo={
                  previa.pedem.length > 1
                    ? `Palavras do serviço depois de tirar: ${item.rotulo}`
                    : 'Palavras do serviço depois de tirar'
                }
                inputMode="numeric"
                value={texto}
                erro={texto.trim() !== '' && !lida.ok ? lida.mensagem : null}
                onChange={(e) => {
                  setErro(null)
                  setPalavras((m) => ({ ...m, [item.itemId]: e.target.value }))
                }}
              />
              <span className="nota-celula">hoje: {item.palavrasHoje.toLocaleString('pt-BR')}</span>
            </div>
          )
        })}

        {previa?.pedem.some((i) => i.acompanhantes > 0) && (
          <p className="aviso-texto" role="status">
            {AVISO_ACOMPANHANTES_NAO_MUDAM}
          </p>
        )}

        {previa?.novas && palavrasIguaisAsDeHoje(previa.pedem, previa.novas) && (
          <p className="aviso-texto" role="status">
            {AVISO_PALAVRAS_IGUAIS}
          </p>
        )}

        {previa && 'retirada' in previa && previa.retirada && job && (
          <p role="status">
            {textoDoQueSai(previa.retirada.sai)}
            {' · '}
            {previa.retirada.valorPara === job.valor
              ? `o valor do job continua ${formatarDinheiro(job.valor, 'BRL')}`
              : `valor do job depois que o cliente aprovar: ${formatarDinheiro(previa.retirada.valorPara, 'BRL')} (hoje ${formatarDinheiro(job.valor, 'BRL')})`}
          </p>
        )}

        {pedeMotivo && (
          <CampoAreaTexto
            rotulo="Motivo"
            largura="linha"
            rows={2}
            maxLength={LIMITE_DO_MOTIVO}
            value={motivo}
            onChange={(e) => {
              setErro(null)
              setMotivo(e.target.value)
            }}
          />
        )}

        {(erro ?? (previa && 'erro' in previa ? previa.erro : null)) && (
          <p className="erro" role="alert">
            {erro ?? (previa && 'erro' in previa ? previa.erro : null)}
          </p>
        )}

        <div className="ficha-acoes">
          <span className="espaco" />
          <Botao onClick={aoFechar}>Voltar</Botao>
          <BotaoConfirmado
            rotulo="Tirar do job"
            rotuloConfirmar="Confirmar: tirar do job"
            variante="perigo"
            disabled={gravando || !previa || !('retirada' in previa) || !previa.retirada}
            aoConfirmar={() => void tirar()}
          />
        </div>
      </fieldset>
    </Janela>
  )
}
