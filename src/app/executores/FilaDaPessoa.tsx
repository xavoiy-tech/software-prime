import { type ReactNode, useMemo, useRef, useState } from 'react'
import { Botao, Carregando, FalhaAoCarregar, useAviso } from '@/app/ui'
import { hoje } from '@/domain/diasUteis'
import { instanteDeEncerrar } from '@/domain/job/desfazerConclusao'
import {
  type AcaoDaCoordenacao,
  argumentosDaCoordenacao,
  type BotaoDaCoordenacao,
  botoesDaSituacao,
  confirmacaoDaConclusao,
  confirmacaoDoProprioServico,
  mensagemDaCoordenacao,
  type QuemOlha,
  textosDaLista,
} from '@/domain/job/filaDaCoordenacao'
import {
  type AcaoDaLinha,
  argumentosDeConcluir,
  argumentosDeDevolver,
  argumentosDeIniciar,
  argumentosDeRetomar,
  type LinhaDaTela,
  localizarLinha,
  mensagemDepoisDaAcao,
  mensagemDepoisDeDevolver,
  mensagemParaQuemOlha,
  mostraIndicadores,
  type PalavrasDigitadas,
  telaDaFila,
  textoDoCampo,
} from '@/domain/job/meusServicos'
import type { RespostaMinhasTarefas } from '@/domain/job/minhasTarefas'
import type { CatalogoIdiomas } from '@/domain/orcamento/item'
import type { Resultado } from '@/domain/partes'
import { leitorPelaListaDaPessoa, lerDisponiveis, registrarDisponiveis } from '@/lib/disponiveis'
import { pausarParte, priorizarParte, tirarPrioridade } from '@/lib/executores'
import { useCatalogoDeIdiomas } from '@/lib/listaOrcamentos'
import {
  concluirParte,
  devolverParaEdt,
  iniciarParte,
  retomarParte,
  useDesfazerConclusao,
  useMarcaDosIndicadores,
  useMinhasTarefas,
  useReler,
  useSegundosParaDesfazer,
  useServicosEmTempoReal,
} from '@/lib/meusServicos'
import { BotaoDevolverParaEdt } from './BotaoDevolverParaEdt'
import { HistoricoDoExecutor } from './HistoricoDoExecutor'
import { JanelaDeConfirmacao } from './JanelaDeConfirmacao'
import { JanelaDePalavras } from './JanelaDePalavras'
import { ListaDeServicos } from './ListaDeServicos'

/** O que a janela aberta pelo clique numa linha pode precisar. */
export interface DadosDaFila {
  resposta: RespostaMinhasTarefas
  hoje: string
  catalogo: CatalogoIdiomas
}

interface Props {
  /** De quem é a lista. */
  pessoaId: string
  /** Quem está na tela: a própria pessoa ou a coordenação (T-82). */
  quemOlha: QuemOlha
  /** O que abrir ao clicar numa linha. */
  abrirJob: (jobId: string, aoFechar: () => void, dados: DadosDaFila) => ReactNode
  /** Releitura extra depois de uma ação (a coordenação relê o resumo da equipe). */
  aoMudar?: () => Promise<unknown>
}

/**
 * Lista de serviços e histórico de uma pessoa: "Meus serviços" (T-79) e "Ver trabalho de" (T-82). Usar com
 * `key={pessoaId}`, para o que foi digitado numa lista não passar para outra. Textos, botões e argumentos vêm de
 * src/domain/job/.
 */
export function FilaDaPessoa(props: Props) {
  const { pessoaId, quemOlha } = props
  const tarefas = useMinhasTarefas(pessoaId)
  const idiomas = useCatalogoDeIdiomas()
  useServicosEmTempoReal(pessoaId)

  const falhou = (tarefas.isError && !tarefas.data) || (idiomas.isError && !idiomas.data)
  if (falhou) {
    const quais = pessoaId === quemOlha.id ? 'os seus serviços' : 'os serviços'
    return <FalhaAoCarregar mensagem={`Não foi possível carregar ${quais}. Tente de novo em instantes.`} />
  }
  if (!tarefas.data || !idiomas.data) return <Carregando />
  return <Servicos {...props} resposta={tarefas.data} catalogo={idiomas.data} />
}

function Servicos({
  pessoaId,
  quemOlha,
  abrirJob,
  aoMudar,
  resposta,
  catalogo,
}: Props & { resposta: RespostaMinhasTarefas; catalogo: CatalogoIdiomas }) {
  const { avisar, avisarErro, avisarComAcao } = useAviso()
  const reler = useReler()
  const desfazerNoBanco = useDesfazerConclusao()
  // Quanto tempo o aviso de "Concluído" oferece o "Desfazer" (vem do banco, T-181); só quem olha a própria lista.
  const segundosParaDesfazer = useSegundosParaDesfazer(pessoaId === quemOlha.id)
  const marcaDosIndicadores = useMarcaDosIndicadores(pessoaId)
  const diaDeHoje = hoje()
  const propria = pessoaId === quemOlha.id
  const { id: quemOlhaId, perfil } = quemOlha
  const tela = useMemo(
    () => telaDaFila(resposta, pessoaId, perfil, diaDeHoje, catalogo, quemOlhaId),
    [resposta, pessoaId, perfil, diaDeHoje, catalogo, quemOlhaId],
  )
  const daSituacao = useMemo(
    () => botoesDaSituacao(resposta, pessoaId, { id: quemOlhaId, perfil }),
    [resposta, pessoaId, quemOlhaId, perfil],
  )

  // Fica aqui, e não na linha: a releitura da lista não apaga o que está sendo digitado.
  const [digitado, setDigitado] = useState<PalavrasDigitadas>({})
  const [janela, setJanela] = useState<string | null>(null)
  const [erroDaJanela, setErroDaJanela] = useState<string | null>(null)
  const [aberto, setAberto] = useState<string | null>(null)
  const [enviando, setEnviando] = useState(false)
  const ocupado = useRef(false)
  const campos = useRef(new Map<string, HTMLInputElement>())

  const digitar = (chave: string, texto: string) => setDigitado((d) => ({ ...d, [chave]: texto }))

  /** Monta os argumentos, envia uma vez só, relê a lista e mostra a mensagem. */
  async function executar(acao: AcaoDaLinha | AcaoDaCoordenacao | 'devolver', chave: string, naJanela: boolean) {
    if (ocupado.current) return
    const falhar = (mensagem: string) => {
      if (naJanela) setErroDaJanela(mensagem)
      else avisarErro(mensagem)
    }
    setErroDaJanela(null)

    const preparar = <T,>(r: Resultado<T>, chamar: (args: T) => Promise<void>) =>
      r.ok ? () => chamar(r.valor) : mensagemParaQuemOlha(r.erro, propria)
    const daParte = () => argumentosDaCoordenacao(resposta, pessoaId, chave)
    // A mensagem é calculada com a lista de antes da ação.
    let mensagem: string
    let enviar: (() => Promise<void>) | string
    if (acao === 'pausar' || acao === 'priorizar' || acao === 'tirar_prioridade') {
      mensagem = mensagemDaCoordenacao(resposta, pessoaId, chave, acao)
      const chamar = { pausar: pausarParte, priorizar: priorizarParte, tirar_prioridade: tirarPrioridade }[acao]
      enviar = preparar(daParte(), chamar)
    } else if (acao === 'devolver') {
      mensagem = mensagemDepoisDeDevolver(resposta, pessoaId, chave)
      enviar = preparar(argumentosDeDevolver(resposta, pessoaId, chave, perfil), devolverParaEdt)
    } else {
      mensagem = mensagemDepoisDaAcao(resposta, pessoaId, chave, acao)
      enviar =
        acao === 'iniciar'
          ? preparar(argumentosDeIniciar(resposta, pessoaId, chave), iniciarParte)
          : acao === 'retomar'
            ? preparar(argumentosDeRetomar(resposta, pessoaId, chave), retomarParte)
            : preparar(argumentosDeConcluir(resposta, pessoaId, chave, digitado), concluirParte)
    }
    if (typeof enviar === 'string') {
      falhar(enviar)
      return
    }

    ocupado.current = true
    setEnviando(true)
    try {
      // Aviso "disponível para você" (T-80): só ao concluir ou devolver para a EDT (T-81, a nova editoração fica
      // disponível). O "antes" é lido do banco agora, não da lista da tela.
      const jobId =
        acao === 'concluir' || acao === 'devolver' ? localizarLinha(resposta, pessoaId, chave)?.linha.jobId : undefined
      const ler = jobId ? leitorPelaListaDaPessoa(jobId, pessoaId) : null
      const antes = ler ? await lerDisponiveis(ler) : null
      await enviar()
      const registrado = jobId && ler ? registrarDisponiveis({ jobId, antes, ler, quemAgiu: quemOlhaId }) : null
      setJanela(null)
      if (acao === 'concluir' && propria && segundosParaDesfazer) {
        // O "Desfazer" fica na tela pelos segundos de Configurações, menos a margem do relógio da tela (T-181).
        const agora = Date.now()
        const parteId = localizarLinha(resposta, pessoaId, chave)?.linha.parteId
        if (parteId) {
          avisarComAcao(mensagem, {
            rotulo: 'Desfazer',
            duracaoMs: Math.max(0, instanteDeEncerrar(agora, segundosParaDesfazer) - agora),
            aoClicar: () => void desfazer(parteId, registrado),
          })
        } else avisar(mensagem)
      } else avisar(mensagem)
    } catch (e) {
      const texto = e instanceof Error ? e.message : 'Não foi possível concluir. Tente de novo.'
      if (naJanela) setErroDaJanela(texto)
      else avisarErro(texto)
    }
    try {
      // Deu certo ou não, relê: a recusa costuma ser a tela atrasada.
      await Promise.all([reler(), aoMudar?.()])
    } finally {
      ocupado.current = false
      setEnviando(false)
    }
  }

  /**
   * "Desfazer" do aviso (T-181): espera o aviso "disponível para você" da etapa seguinte terminar de ser pedido (para
   * não sair depois do desfazer), pede ao banco, relê a lista e diz o que aconteceu. O banco decide; recusa vira aviso.
   */
  async function desfazer(parteId: string, registrado: Promise<void> | null) {
    try {
      await registrado
      await desfazerNoBanco(parteId)
      await aoMudar?.()
      avisar('Conclusão desfeita. O serviço voltou para a sua lista.')
    } catch (e) {
      avisarErro(e instanceof Error ? e.message : 'Não foi possível desfazer. Tente de novo.')
    }
  }

  // Durante a gravação a janela não fecha (Cancelar, X ou Esc): se falhar, o erro aparece nela, e não se perde.
  const fecharJanela = () => {
    if (!ocupado.current) setJanela(null)
  }

  function acionar(linha: LinhaDaTela) {
    const acao = linha.botao?.acao
    if (!acao) return
    if (acao === 'concluir' && linha.campos.modo === 'janela') {
      setErroDaJanela(null)
      setJanela(linha.chave)
      return
    }
    if (acao === 'concluir' && linha.campos.modo === 'linha') {
      const r = argumentosDeConcluir(resposta, pessoaId, linha.chave, digitado)
      if (!r.ok) {
        avisarErro(mensagemParaQuemOlha(r.erro, propria))
        campos.current.get(linha.chave)?.focus()
        return
      }
    }
    // Concluir não grava no primeiro toque (nem no Enter da caixa de palavras): a janela diz o que acontece e só o
    // botão dela confirma (T-148). Vale para a própria lista e para a de outra pessoa.
    if (acao === 'concluir') {
      setErroDaJanela(null)
      setJanela(linha.chave)
      return
    }
    void executar(acao, linha.chave, false)
  }

  const alvo =
    tela.grupos
      .flatMap((grupo) => grupo.linhas.map((linha) => ({ grupo, linha })))
      .find((x) => x.linha.chave === janela) ?? null
  const confirmacao = !alvo
    ? null
    : propria
      ? confirmacaoDoProprioServico(resposta, pessoaId, alvo.linha, digitado, segundosParaDesfazer ?? undefined)
      : confirmacaoDaConclusao(resposta, pessoaId, quemOlhaId, alvo.linha, digitado)
  // A janela de palavras serve ao serviço com mais de um campo; os demais só pedem a confirmação.
  const pedePalavras = alvo?.linha.campos.modo === 'janela'
  const textos = textosDaLista(propria)

  const desenharBotoes = (botoes: BotaoDaCoordenacao[], chave: string) =>
    botoes.length > 0 && (
      <span className="servicos-coordenacao">
        {botoes.map((b) => (
          <Botao
            key={b.acao}
            tamanho="linha"
            title={b.dica ?? undefined}
            disabled={enviando}
            onClick={() => void executar(b.acao, chave, false)}
          >
            {b.rotulo}
          </Botao>
        ))}
      </span>
    )

  return (
    <>
      {mostraIndicadores(marcaDosIndicadores.data) && (
        <div className="indicadores">
          {tela.indicadores.map((i) => (
            <div key={i.titulo} className="indicador">
              <span className="indicador-titulo">{i.titulo}</span>
              <span className="indicador-valor">{i.valor}</span>
              {i.nota && <span className="indicador-nota">{i.nota}</span>}
            </div>
          ))}
        </div>
      )}

      <section className="card bloco">
        <h2>Lista de serviços ({tela.total})</h2>
        <ListaDeServicos
          grupos={tela.grupos}
          tituloDoPrazo={textos.tituloDoPrazo}
          aoAbrir={setAberto}
          naSituacao={(linha) => desenharBotoes(daSituacao.get(linha.chave) ?? [], linha.chave)}
          palavras={(linha) => {
            if (linha.campos.modo !== 'linha') return linha.palavras
            const { campo } = linha.campos
            return (
              <input
                type="text"
                inputMode="numeric"
                autoComplete="off"
                className="num servicos-palavras"
                aria-label={`Palavras do arquivo ${campo.posicao} depois da ${linha.etapa.toLowerCase()}`}
                title={`Palavras deste arquivo depois da ${linha.etapa.toLowerCase()}`}
                ref={(el) => {
                  if (el) campos.current.set(linha.chave, el)
                  else campos.current.delete(linha.chave)
                }}
                value={textoDoCampo(campo, digitado)}
                onChange={(e) => digitar(campo.chave, e.target.value)}
                onKeyDown={(e) => {
                  if (e.key !== 'Enter') return
                  // Sem isto o mesmo Enter acionaria o botão da janela que abre.
                  e.preventDefault()
                  acionar(linha)
                }}
              />
            )
          }}
          acao={(linha) => (
            <>
              {linha.botao && (
                <Botao
                  tamanho="linha"
                  variante={linha.botao.acao === 'concluir' ? 'primario' : 'neutro'}
                  title={linha.botao.dica ?? undefined}
                  disabled={enviando}
                  onClick={() => acionar(linha)}
                >
                  {linha.botao.rotulo}
                </Botao>
              )}
              {linha.devolver && (
                <BotaoDevolverParaEdt
                  botao={linha.devolver}
                  desabilitado={enviando}
                  aoConfirmar={() => void executar('devolver', linha.chave, false)}
                />
              )}
            </>
          )}
        />
      </section>

      <HistoricoDoExecutor pessoaId={pessoaId} hoje={diaDeHoje} catalogo={catalogo} />

      {janela &&
        (pedePalavras ? (
          <JanelaDePalavras
            alvo={alvo}
            propria={propria}
            confirmacao={confirmacao}
            digitado={digitado}
            aoDigitar={digitar}
            aoConcluir={() => void executar('concluir', janela, true)}
            aoFechar={fecharJanela}
            enviando={enviando}
            erro={erroDaJanela}
          />
        ) : (
          <JanelaDeConfirmacao
            alvo={alvo}
            propria={propria}
            confirmacao={confirmacao}
            aoConfirmar={() => void executar('concluir', janela, true)}
            aoFechar={fecharJanela}
            enviando={enviando}
            erro={erroDaJanela}
          />
        ))}
      {aberto && abrirJob(aberto, () => setAberto(null), { resposta, hoje: diaDeHoje, catalogo })}
    </>
  )
}
