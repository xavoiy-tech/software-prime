import { useMemo, useRef, useState } from 'react'
import { Botao, useAviso } from '@/app/ui'
import { hoje } from '@/domain/diasUteis'
import {
  type AcaoDaLinha,
  argumentosDeConcluir,
  argumentosDeIniciar,
  argumentosDeRetomar,
  EXPLICACAO_DA_LISTA,
  type LinhaDaTela,
  mensagemDepoisDaAcao,
  mostraIndicadores,
  type PalavrasDigitadas,
  resumoDoExecutor,
  TITULO_MEUS_SERVICOS,
  telaDaFila,
  textoDoCampo,
} from '@/domain/job/meusServicos'
import type { RespostaMinhasTarefas } from '@/domain/job/minhasTarefas'
import type { CatalogoIdiomas } from '@/domain/orcamento/item'
import type { Resultado } from '@/domain/partes'
import type { PessoaLogada } from '@/lib/auth'
import { useCatalogoDeIdiomas } from '@/lib/listaOrcamentos'
import {
  concluirParte,
  iniciarParte,
  retomarParte,
  useMarcaDosIndicadores,
  useMinhasTarefas,
  useReler,
  useServicosEmTempoReal,
} from '@/lib/meusServicos'
import { HistoricoDoExecutor } from './HistoricoDoExecutor'
import { JanelaDePalavras } from './JanelaDePalavras'
import { ListaDeServicos } from './ListaDeServicos'
import { ResumoDoExecutor } from './ResumoDoExecutor'

/**
 * "Meus serviços" (T-79, N-47): a fila do executor, com Iniciar, Retomar e Concluir, o resumo do job sem valores e
 * o histórico. Textos, botões e argumentos vêm de src/domain/job/meusServicos.ts.
 */
export function MeusServicos({ pessoa }: { pessoa: PessoaLogada }) {
  const tarefas = useMinhasTarefas(pessoa.id)
  const idiomas = useCatalogoDeIdiomas()
  useServicosEmTempoReal(pessoa.id)

  const falhou = (tarefas.isError && !tarefas.data) || (idiomas.isError && !idiomas.data)

  return (
    <>
      <div className="cabecalho-tela">
        <h1>{TITULO_MEUS_SERVICOS}</h1>
      </div>
      {falhou ? (
        <p className="erro" role="alert">
          Não foi possível carregar os seus serviços. Tente de novo em instantes.
        </p>
      ) : !tarefas.data || !idiomas.data ? (
        <p className="nota">Carregando…</p>
      ) : (
        <Servicos pessoa={pessoa} resposta={tarefas.data} catalogo={idiomas.data} />
      )}
    </>
  )
}

function Servicos({
  pessoa,
  resposta,
  catalogo,
}: {
  pessoa: PessoaLogada
  resposta: RespostaMinhasTarefas
  catalogo: CatalogoIdiomas
}) {
  const { avisar } = useAviso()
  const reler = useReler()
  const marcaDosIndicadores = useMarcaDosIndicadores(pessoa.id)
  const diaDeHoje = hoje()
  const tela = useMemo(
    () => telaDaFila(resposta, pessoa.id, pessoa.perfil, diaDeHoje, catalogo),
    [resposta, pessoa.id, pessoa.perfil, diaDeHoje, catalogo],
  )

  // Fica aqui, e não na linha: a releitura da lista não apaga o que está sendo digitado.
  const [digitado, setDigitado] = useState<PalavrasDigitadas>({})
  const [janela, setJanela] = useState<string | null>(null)
  const [erroDaJanela, setErroDaJanela] = useState<string | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const [aberto, setAberto] = useState<string | null>(null)
  const [enviando, setEnviando] = useState(false)
  const ocupado = useRef(false)
  const campos = useRef(new Map<string, HTMLInputElement>())

  const digitar = (chave: string, texto: string) => setDigitado((d) => ({ ...d, [chave]: texto }))

  /** Monta os argumentos, envia uma vez só, relê a lista e mostra a mensagem. */
  async function executar(acao: AcaoDaLinha, chave: string, naJanela: boolean) {
    if (ocupado.current) return
    const falhar = (mensagem: string) => {
      if (naJanela) setErroDaJanela(mensagem)
      else avisar(mensagem)
    }
    setErro(null)
    setErroDaJanela(null)
    const mensagem = mensagemDepoisDaAcao(resposta, pessoa.id, chave, acao)

    const preparar = <T,>(r: Resultado<T>, chamar: (args: T) => Promise<void>) =>
      r.ok ? () => chamar(r.valor) : r.erro
    const enviar =
      acao === 'iniciar'
        ? preparar(argumentosDeIniciar(resposta, pessoa.id, chave), iniciarParte)
        : acao === 'retomar'
          ? preparar(argumentosDeRetomar(resposta, pessoa.id, chave), retomarParte)
          : preparar(argumentosDeConcluir(resposta, pessoa.id, chave, digitado), concluirParte)
    if (typeof enviar === 'string') {
      falhar(enviar)
      return
    }

    ocupado.current = true
    setEnviando(true)
    try {
      await enviar()
      // Único ponto depois do sucesso (a T-80 liga aqui o aviso de "disponível").
      setJanela(null)
      avisar(mensagem)
    } catch (e) {
      const texto = e instanceof Error ? e.message : 'Não foi possível concluir. Tente de novo.'
      if (naJanela) setErroDaJanela(texto)
      else {
        setErro(texto)
        avisar(texto)
      }
    }
    try {
      // Deu certo ou não, relê: a recusa costuma ser a tela atrasada.
      await reler()
    } finally {
      ocupado.current = false
      setEnviando(false)
    }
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
      const r = argumentosDeConcluir(resposta, pessoa.id, linha.chave, digitado)
      if (!r.ok) {
        avisar(r.erro)
        campos.current.get(linha.chave)?.focus()
        return
      }
    }
    void executar(acao, linha.chave, false)
  }

  const alvo =
    tela.grupos
      .flatMap((grupo) => grupo.linhas.map((linha) => ({ grupo, linha })))
      .find((x) => x.linha.chave === janela) ?? null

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
        <p className="nota">
          {EXPLICACAO_DA_LISTA.map((e, i) => (
            <span key={e.situacao}>
              {i > 0 && ' · '}
              <b>{e.situacao}</b>: {e.texto}
            </span>
          ))}
          .
        </p>
        {erro && (
          <p className="erro" role="alert">
            {erro}
          </p>
        )}
        <ListaDeServicos
          grupos={tela.grupos}
          aoAbrir={setAberto}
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
                  if (e.key === 'Enter') acionar(linha)
                }}
              />
            )
          }}
          acao={(linha) =>
            linha.botao && (
              <Botao
                tamanho="linha"
                variante={linha.botao.acao === 'concluir' ? 'primario' : 'neutro'}
                title={linha.botao.dica ?? undefined}
                disabled={enviando}
                onClick={() => acionar(linha)}
              >
                {linha.botao.rotulo}
              </Botao>
            )
          }
        />
      </section>

      <HistoricoDoExecutor pessoaId={pessoa.id} hoje={diaDeHoje} catalogo={catalogo} />

      {janela && (
        <JanelaDePalavras
          alvo={alvo}
          digitado={digitado}
          aoDigitar={digitar}
          aoConcluir={() => void executar('concluir', janela, true)}
          aoFechar={() => setJanela(null)}
          enviando={enviando}
          erro={erroDaJanela}
        />
      )}
      {aberto && (
        <ResumoDoExecutor
          resumo={resumoDoExecutor(resposta, aberto, pessoa.id, diaDeHoje, catalogo)}
          hoje={diaDeHoje}
          aoFechar={() => setAberto(null)}
        />
      )}
    </>
  )
}
