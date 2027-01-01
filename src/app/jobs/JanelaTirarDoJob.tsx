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
  avisoDasPalavrasIguais,
  chaveDasPalavras,
  classificarRetirada,
  type EstruturaDoJob,
  etapasDePrecoFechado,
  type GrupoDePalavras,
  type ItemQuePedePalavras,
  itensQuePedemPalavras,
  lerPalavrasQueFicam,
  PERFIS_DA_RETIRADA_COMECADA,
  palavrasDigitadas,
  podeRetirar,
  retiradaDoPedido,
  umCampoSo,
} from '@/domain/job/mudanca'
import { MSG_SEM_CALCULO } from '@/domain/job/mudancaNoFormulario'
import { type LinhaParaRetirar, opcoesDaRetirada, textoDepoisDeTirar, textoDoQueSai } from '@/domain/job/mudancaNoJob'
import {
  CAIXA_SEM_VALOR_NOVO,
  type EtapaDePrecoFechado,
  lerValorNovo,
  rotuloDoValorNovo,
  valoresNovosDigitados,
} from '@/domain/job/valorNovoDoFornecedor'
import { type OrcamentoGravavel, paraEnvio } from '@/domain/orcamento/gravacao'
import { usePessoas } from '@/lib/equipe'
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
  /** As palavras que ficam digitadas, por campo (`chaveDasPalavras`; só vale o que a prévia pede, T-176 e T-196). */
  const [palavras, setPalavras] = useState<Record<string, string>>({})
  /** Os serviços com a caixa "As palavras que ficam são diferentes" ligada (um campo por etapa ou idioma). */
  const [separados, setSeparados] = useState<ReadonlySet<string>>(new Set())

  /** T-196: o valor novo digitado e a caixa "Ainda não tenho o valor novo", por idioma de preço fechado. */
  const [valores, setValores] = useState<Record<string, string>>({})
  const [semValor, setSemValor] = useState<ReadonlySet<string>>(new Set())
  const pessoas = usePessoas()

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
      return { erro: classificacao.motivo, classificacao, pedem: [], novas: new Map<string, number>(), fechadas: [] }
    // T-176 e T-196: as etapas e os idiomas cobrados por palavras que usam o arquivo pedem as palavras que ficam; sem elas,
    // não há valor novo.
    const doQueSai = classificacao.sai && {
      pedido,
      sai: classificacao.sai,
      itensDoJob: job.itensDoJob,
      catalogo: cad.catalogo,
    }
    const pedem: GrupoDePalavras[] = doQueSai ? itensQuePedemPalavras(doQueSai) : []
    // T-196 (D7, D8): cada etapa ou idioma de preço fechado pede o valor novo, ou a caixa de que ainda não o tem.
    const fechadas: EtapaDePrecoFechado[] = doQueSai ? etapasDePrecoFechado(doQueSai) : []
    const novas = palavrasDigitadas(pedem, palavras, separados)
    const valoresNovos = valoresNovosDigitados(fechadas, valores, semValor)
    const base = { classificacao, pedem, novas, fechadas }
    if (novas.size < pedem.reduce((n, g) => n + g.itens.length, 0) || valoresNovos.size < fechadas.length) return base
    try {
      const r = retiradaDoPedido({
        pedido,
        alvos: marcados,
        itensDoJob: job.itensDoJob,
        catalogo: cad.catalogo,
        palavrasNovas: novas,
        valoresNovos,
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
      return r.ok ? { ...base, retirada: r } : { ...base, erro: r.mensagem }
    } catch (e) {
      return { ...base, erro: e instanceof Error ? e.message : MSG_SEM_CALCULO }
    }
  }, [
    marcados,
    job,
    pedido,
    estrutura,
    conta,
    semCobranca,
    leitura,
    cad.catalogo,
    palavras,
    separados,
    valores,
    semValor,
  ])

  // Desmarcou o arquivo: os campos das palavras e a caixa somem, e o que estava digitado vai junto.
  const campos =
    previa?.pedem
      .flatMap((g) => [chaveDasPalavras(g, null), ...g.itens.map((i) => chaveDasPalavras(g, i.itemId))])
      .join(',') ?? ''
  const donos = previa?.pedem.map((g) => g.principalId).join(',') ?? ''
  useEffect(() => {
    const chaves = new Set(campos.split(','))
    setPalavras((m) =>
      Object.keys(m).every((k) => chaves.has(k))
        ? m
        : Object.fromEntries(Object.entries(m).filter(([k]) => chaves.has(k))),
    )
  }, [campos])
  useEffect(() => {
    const ids = new Set(donos.split(','))
    setSeparados((s) => ([...s].every((k) => ids.has(k)) ? s : new Set([...s].filter((k) => ids.has(k)))))
  }, [donos])

  const fechados = previa?.fechadas.map((f) => f.destinoId).join(',') ?? ''
  useEffect(() => {
    const ids = new Set(fechados.split(','))
    setValores((m) =>
      Object.keys(m).every((k) => ids.has(k)) ? m : Object.fromEntries(Object.entries(m).filter(([k]) => ids.has(k))),
    )
    setSemValor((s) => ([...s].every((k) => ids.has(k)) ? s : new Set([...s].filter((k) => ids.has(k)))))
  }, [fechados])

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
        valoresNovos: r.valoresNovos,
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

  function separar(g: GrupoDePalavras, sim: boolean) {
    setErro(null)
    setSeparados((s) => {
      const novo = new Set(s)
      if (sim) novo.add(g.principalId)
      else novo.delete(g.principalId)
      return novo
    })
  }

  const campoDasPalavras = (chaveDoCampo: string, rotulo: string, palavrasHoje: number) => {
    const texto = palavras[chaveDoCampo] ?? ''
    const lida = lerPalavrasQueFicam(texto, palavrasHoje)
    return (
      <div key={chaveDoCampo} style={{ display: 'flex', alignItems: 'flex-end', gap: '0.75rem' }}>
        <CampoTexto
          rotulo={rotulo}
          inputMode="numeric"
          value={texto}
          erro={texto.trim() !== '' && !lida.ok ? lida.mensagem : null}
          onChange={(e) => {
            setErro(null)
            setPalavras((m) => ({ ...m, [chaveDoCampo]: e.target.value }))
          }}
        />
        <span className="nota-celula">hoje: {palavrasHoje.toLocaleString('pt-BR')}</span>
      </div>
    )
  }

  /** As palavras que ficam: um campo para todos, ou um por etapa ou idioma (contagens diferentes ou a caixa ligada). */
  const camposDoGrupo = (g: GrupoDePalavras, unico: boolean) => {
    const rotulos = (itens: readonly ItemQuePedePalavras[]) => itens.map((i) => i.rotulo).join('; ')
    if (!umCampoSo(g, separados))
      return g.itens.map((i) =>
        campoDasPalavras(chaveDasPalavras(g, i.itemId), `Palavras depois de tirar: ${i.rotulo}`, i.palavrasHoje),
      )
    const rotulo =
      g.itens.length > 1
        ? `Palavras depois de tirar, em cada etapa ou idioma${unico ? '' : `: ${rotulos(g.itens)}`}`
        : `Palavras do serviço depois de tirar${unico ? '' : `: ${rotulos(g.itens)}`}`
    return campoDasPalavras(chaveDasPalavras(g, null), rotulo, g.itens[0].palavrasHoje)
  }

  /** "Valor novo de <fornecedor>" com o de hoje ao lado, ou a caixa "Ainda não tenho o valor novo". */
  const campoDoValorNovo = (f: EtapaDePrecoFechado, unica: boolean) => {
    const pendente = semValor.has(f.destinoId)
    const texto = pendente ? '' : (valores[f.destinoId] ?? '')
    const lido = lerValorNovo(texto)
    const fornecedor = pessoas.data?.find((x) => x.id === f.fornecedorId)?.nome ?? null
    return (
      <div key={f.destinoId} className="ficha-campos">
        <div style={{ display: 'flex', alignItems: 'flex-end', gap: '0.75rem' }}>
          <CampoTexto
            rotulo={rotuloDoValorNovo(f, fornecedor, unica)}
            inputMode="decimal"
            value={texto}
            disabled={pendente}
            erro={texto.trim() !== '' && !lido.ok ? lido.mensagem : null}
            onChange={(e) => {
              setErro(null)
              setValores((m) => ({ ...m, [f.destinoId]: e.target.value }))
            }}
          />
          <span className="nota-celula">hoje: {formatarDinheiro(f.valorHoje, 'BRL')}</span>
        </div>
        <CaixaMarcar
          rotulo={CAIXA_SEM_VALOR_NOVO}
          checked={pendente}
          onChange={(e) => {
            const sim = e.target.checked
            setErro(null)
            setSemValor((s) => {
              const novo = new Set(s)
              if (sim) novo.add(f.destinoId)
              else novo.delete(f.destinoId)
              return novo
            })
          }}
        />
      </div>
    )
  }

  const iguais = previa ? avisoDasPalavrasIguais(previa.pedem, previa.novas) : null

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

        {previa?.pedem.map((g) => (
          <div key={g.principalId} className="ficha-campos">
            {camposDoGrupo(g, previa.pedem.length === 1)}
            {g.itens.length > 1 && g.mesmasPalavras && (
              <CaixaMarcar
                rotulo="As palavras que ficam são diferentes"
                checked={separados.has(g.principalId)}
                onChange={(e) => separar(g, e.target.checked)}
              />
            )}
          </div>
        ))}

        {previa?.fechadas.map((f) => campoDoValorNovo(f, previa.fechadas.length === 1))}

        {iguais && (
          <p className="aviso-texto" role="status">
            {iguais}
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
