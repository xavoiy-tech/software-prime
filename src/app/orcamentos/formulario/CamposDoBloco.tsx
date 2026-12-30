import { Fragment, type ReactNode, useEffect, useId, useState } from 'react'
import { Botao, CaixaMarcar, CampoSelecao, CampoTexto } from '@/app/ui'
import { type Largura, Rotulado } from '@/app/ui/Campos'
import { lerInteiro } from '@/domain/clientes'
import { formatarDecimalBR } from '@/domain/dinheiro'
import { MSG_TIRAR_PELO_JOB } from '@/domain/job/mudancaNoFormulario'
import { palavrasDoBlocoPorArquivo } from '@/domain/orcamento/arquivosDoItem'
import {
  adicionarDestino,
  adicionarDiaDoEvento,
  adicionarOrigem,
  blocoEspelhado,
  definirQuantidadeDeVideos,
  duracaoComParte,
  filhosDoBloco,
  formatacoesDoServico,
  idiomasIndisponiveis,
  idiomasPorGrupo,
  marcarExtra,
  mudarDestino,
  mudarDiaDoEvento,
  mudarDiasDoExtra,
  mudarDuracaoDoVideo,
  mudarEntrega,
  mudarFormatacao,
  mudarMeioDeEnvio,
  mudarOrigem,
  podeAdicionarOrigem,
  removerBloco,
  removerDestino,
  removerDiaDoEvento,
  removerVideo,
  temPalavrasProprias,
  textoDaDuracao,
} from '@/domain/orcamento/formulario'
import { laudasDoCliente } from '@/domain/orcamento/formularioPrevia'
import type { MeioEnvio } from '@/domain/orcamento/gravacao'
import {
  cobrancaDaFormatacao,
  type Formatacao,
  formatarHoras,
  minutosDoEvento,
  NOME_DA_FORMATACAO,
  palavrasOpcionais,
  precisaEnvio,
  resumoDosEventos,
  temPar,
  usaSoOrigem,
} from '@/domain/orcamento/item'
import type { IdiomaDaLista } from '@/lib/orcamentos'
import { AvisoDeFormatacao } from './AvisoDeFormatacao'
import { useFormularioOrcamento } from './ProvedorDoFormulario'

// ---------------------------------------------------------------------------
// Peças pequenas

/** Número inteiro (quantidades e dias): só aceita dígitos; vazio = nulo. */
export function CampoNumero({
  rotulo,
  valor,
  aoMudar,
  ...resto
}: {
  rotulo: ReactNode
  valor: number | null
  aoMudar: (valor: number | null) => void
  title?: string
  readOnly?: boolean
  'data-campo'?: string
  'aria-label'?: string
  'aria-describedby'?: string
  largura?: Largura
}) {
  return (
    <CampoTexto
      rotulo={rotulo}
      inputMode="numeric"
      className="num"
      value={valor ?? ''}
      onChange={(e) => {
        const lido = lerInteiro(e.target.value)
        if (lido.valido) aoMudar(lido.valor)
      }}
      {...resto}
    />
  )
}

/** Entrada pequena "+ N dias úteis" ao lado de uma caixa. */
function DiasUteis({
  rotulo,
  valor,
  aoMudar,
}: {
  rotulo: string
  valor: number | null
  aoMudar: (n: number | null) => void
}) {
  return (
    <span className="orc-dias">
      +
      <input
        className="num"
        inputMode="numeric"
        aria-label={`Dias úteis a mais (${rotulo})`}
        value={valor ?? ''}
        onChange={(e) => {
          const lido = lerInteiro(e.target.value)
          if (lido.valido) aoMudar(lido.valor)
        }}
      />
      dias úteis
    </span>
  )
}

/** Lista de idiomas com os grupos "Mais comuns" e "Todos"; os indisponíveis ficam desabilitados (R16). */
function SelecaoDeIdioma({
  valor,
  idiomas,
  indisponiveis,
  aoMudar,
  ...resto
}: {
  valor: string | null
  idiomas: readonly IdiomaDaLista[]
  indisponiveis: ReadonlySet<string>
  aoMudar: (codigo: string | null) => void
  id?: string
  'aria-label'?: string
  'data-campo'?: string
  disabled?: boolean
  title?: string
}) {
  const { maisComuns, outros } = idiomasPorGrupo(idiomas, valor)
  const opcao = (i: IdiomaDaLista) => (
    <option key={i.codigo} value={i.codigo} disabled={i.codigo !== valor && indisponiveis.has(i.codigo)}>
      {i.nome}
    </option>
  )
  return (
    <select value={valor ?? ''} onChange={(e) => aoMudar(e.target.value || null)} {...resto}>
      <option value="" />
      <optgroup label="Mais comuns">{maisComuns.map(opcao)}</optgroup>
      <optgroup label="Todos">{outros.map(opcao)}</optgroup>
    </select>
  )
}

// ---------------------------------------------------------------------------
// Idiomas (R16, R17)

/** No bloco que copia a opção 1, só os outros idiomas de origem são dele (T-196): o resto fica travado. */
const COPIADO_DA_OPCAO_1 = 'Igual à opção 1. Para mudar, responda "Não" em "mesmos arquivos e mesmo par"'
const travaDaCopia = (copiado: boolean) => (copiado ? { disabled: true, title: COPIADO_DA_OPCAO_1 } : {})

export function CamposDeIdiomas({ n }: { n: number }) {
  const { estado, alterar, cadastros, registrarCampo, travadas } = useFormularioOrcamento()
  const { orc } = estado
  const it = orc.itens[n]
  const idDe = useId()
  const filhos = filhosDoBloco(orc.itens, n)
  const soOrigem = usaSoOrigem(it.servico) || !temPar(it.servico)
  const maisOrigem = podeAdicionarOrigem(orc, n)
  const destinos = it.destinos.map((d) => cadastros.catalogo.get(d.idioma ?? '')?.nome ?? d.idioma).filter(Boolean)

  if (!maisOrigem && filhos.length === 0) {
    return (
      <>
        <Rotulado rotulo={soOrigem ? 'Idioma *' : 'De *'} id={idDe}>
          <SelecaoDeIdioma
            id={idDe}
            valor={it.idiomaOrigem}
            idiomas={cadastros.idiomas}
            indisponiveis={idiomasIndisponiveis(it, 'origem')}
            aoMudar={(c) => alterar((e) => mudarOrigem(e, n, c))}
            {...registrarCampo({ nome: 'origem', item: n })}
          />
        </Rotulado>
        {!soOrigem && <Destinos n={n} filhos={[]} />}
      </>
    )
  }

  return (
    <>
      <fieldset className="orc-linha-idiomas">
        <legend className="campo-rotulo">De *</legend>
        <span className="orc-idiomas">
          <SelecaoDeIdioma
            aria-label="Idioma de origem"
            {...travaDaCopia(blocoEspelhado(orc, n))}
            valor={it.idiomaOrigem}
            idiomas={cadastros.idiomas}
            indisponiveis={idiomasIndisponiveis(it, 'origem')}
            aoMudar={(c) => alterar((e) => mudarOrigem(e, n, c))}
            {...registrarCampo({ nome: 'origem', item: n })}
          />
          {filhos.map((k) => (
            <span key={orc.itens[k].id} className="orc-idioma">
              <SelecaoDeIdioma
                aria-label="Outro idioma de origem"
                valor={orc.itens[k].idiomaOrigem}
                idiomas={cadastros.idiomas}
                indisponiveis={idiomasIndisponiveis(orc.itens[k], 'origem')}
                aoMudar={(c) => alterar((e) => mudarOrigem(e, k, c))}
                {...registrarCampo({ nome: 'origem', item: k })}
              />
              <Botao
                tamanho="linha"
                aria-label="Remover idioma"
                disabled={travadas?.has(orc.itens[k].id)}
                title={travadas?.has(orc.itens[k].id) ? MSG_TIRAR_PELO_JOB : undefined}
                onClick={() => alterar((e) => removerBloco(e, k))}
              >
                ×
              </Botao>
            </span>
          ))}
          {maisOrigem && (
            <Botao
              tamanho="pequeno"
              title="O mesmo arquivo tem partes em outro idioma de origem"
              onClick={() => alterar((e, ctx) => adicionarOrigem(e, n, ctx))}
            >
              + idioma
            </Botao>
          )}
        </span>
      </fieldset>
      <Destinos n={n} filhos={filhos} destinosDoPrincipal={destinos.join(', ')} />
    </>
  )
}

function Destinos({ n, filhos, destinosDoPrincipal }: { n: number; filhos: number[]; destinosDoPrincipal?: string }) {
  const { estado, alterar, cadastros, registrarCampo, travadas } = useFormularioOrcamento()
  const it = estado.orc.itens[n]
  const trava = travaDaCopia(blocoEspelhado(estado.orc, n))
  return (
    <fieldset className="orc-linha-idiomas">
      <legend className="campo-rotulo">Para *</legend>
      <span className="orc-idiomas">
        {it.destinos.map((d, k) => (
          <Fragment key={d.id}>
            <span className="orc-idioma">
              <SelecaoDeIdioma
                aria-label={`Idioma de destino ${k + 1}`}
                {...trava}
                valor={d.idioma}
                idiomas={cadastros.idiomas}
                indisponiveis={idiomasIndisponiveis(it, k)}
                aoMudar={(c) => alterar((e) => mudarDestino(e, n, k, c))}
                {...registrarCampo({ nome: 'destino', item: n, alvo: k })}
              />
              {k > 0 && (
                <Botao
                  tamanho="linha"
                  aria-label="Remover idioma"
                  disabled={travadas?.has(d.id)}
                  title={travadas?.has(d.id) ? MSG_TIRAR_PELO_JOB : undefined}
                  {...trava}
                  onClick={() => alterar((e) => removerDestino(e, n, k))}
                >
                  ×
                </Botao>
              )}
            </span>
            {/* Uma linha por outro idioma de origem, abaixo do destino (T-191). */}
            {k === 0 &&
              filhos.map((j) => (
                <span key={estado.orc.itens[j].id} className="orc-idioma">
                  <span
                    className="orc-somente orc-destino-copia"
                    title="Os idiomas de origem vão todos para o mesmo destino"
                  >
                    <span className="so-leitor">Destino do outro idioma de origem: </span>
                    {destinosDoPrincipal || '—'}
                  </span>
                </span>
              ))}
          </Fragment>
        ))}
        <Botao
          tamanho="pequeno"
          title="Mesmo arquivo traduzido para mais um idioma"
          {...trava}
          onClick={() => alterar((e, ctx) => adicionarDestino(e, n, ctx))}
        >
          + idioma
        </Botao>
      </span>
    </fieldset>
  )
}

// ---------------------------------------------------------------------------
// Palavras e laudas (R18)

export function CamposDePalavras({ n }: { n: number }) {
  const { estado, alterarItem, cadastros, registrarCampo } = useFormularioOrcamento()
  const itens = estado.orc.itens
  const lista = [n, ...filhosDoBloco(itens, n)]
  const nome = (k: number) => cadastros.catalogo.get(itens[k].idiomaOrigem ?? '')?.nome ?? 'outro idioma'
  const rotulo = (k: number) => (palavrasOpcionais(itens[k], cadastros.catalogo) ? 'Palavras (opcional)' : 'Palavras *')
  // Com "valor por arquivo" o campo é só a soma das palavras de cada arquivo (T-55, R17).
  const soma = palavrasDoBlocoPorArquivo(estado.orc, n)
  // "Laudas (cliente)" soma as palavras das páginas previstas do orçamento prévio (T-59, R3).
  const laudas = (k: number) => {
    const l = laudasDoCliente(itens[k], estado.orc.previa)
    return { title: l.titulo, value: l.centesimos === null ? '' : formatarDecimalBR(l.centesimos, 2) }
  }
  const copiado = blocoEspelhado(estado.orc, n) && !temPalavrasProprias(itens, n)
  const dadosDaSoma = (k: number) => {
    if (k !== n) return {}
    if (copiado) return { readOnly: true, title: COPIADO_DA_OPCAO_1 }
    return soma ? { readOnly: true, title: 'Soma das palavras de cada arquivo' } : {}
  }

  if (lista.length === 1) {
    return (
      <>
        <CampoNumero
          rotulo={rotulo(n)}
          valor={itens[n].palavras}
          aoMudar={(palavras) => alterarItem(n, { palavras })}
          {...dadosDaSoma(n)}
          {...registrarCampo({ nome: 'palavras', item: n })}
        />
        <CampoTexto rotulo="Laudas (cliente)" className="num orc-somente" readOnly tabIndex={-1} {...laudas(n)} />
      </>
    )
  }
  return (
    <>
      {lista.map((k) => (
        <CampoNumero
          key={itens[k].id}
          rotulo={`${rotulo(k)} · ${nome(k)}`}
          largura="dupla"
          valor={itens[k].palavras}
          aoMudar={(palavras) => alterarItem(k, { palavras })}
          {...dadosDaSoma(k)}
          {...registrarCampo({ nome: 'palavras', item: k })}
        />
      ))}
      {lista.map((k) => (
        <CampoTexto
          key={`l${itens[k].id}`}
          rotulo={`Laudas (cliente) · ${nome(k)}`}
          largura="dupla"
          className="num orc-somente"
          readOnly
          tabIndex={-1}
          {...laudas(k)}
        />
      ))}
    </>
  )
}

// ---------------------------------------------------------------------------
// Vídeo (R22)

const LEGENDAS = [
  { valor: '', rotulo: '' },
  { valor: 'srt', rotulo: 'Arquivo SRT' },
  { valor: 'queimada', rotulo: 'Legenda queimada' },
]

export function CamposDoVideo({ n }: { n: number }) {
  const { estado, alterar, alterarItem, registrarCampo } = useFormularioOrcamento()
  const it = estado.orc.itens[n]
  const comLista = it.arquivos.some((a) => a.nome.trim())
  const videos = it.videos.length ? it.videos : [{ duracaoSeg: null }]
  const nomes = it.arquivos.map((a) => a.nome)

  function mudar(k: number, parte: 'min' | 'seg', texto: string) {
    const lido = lerInteiro(texto)
    if (!lido.valido) return
    const total = duracaoComParte(videos[k]?.duracaoSeg ?? null, parte, lido.valor)
    alterar((e) => mudarDuracaoDoVideo(e, n, k, total))
  }

  return (
    <>
      {!comLista && (
        <CampoNumero
          rotulo="Qtd. de vídeos *"
          valor={it.videos.length || null}
          aoMudar={(q) => alterar((e) => definirQuantidadeDeVideos(e, n, q))}
          {...registrarCampo({ nome: 'quantidadeVideos', item: n })}
        />
      )}
      <div className="w orc-videos">
        <span className="campo-rotulo">Duração dos vídeos *</span>
        {videos.map((v, k) => {
          const seg = v.duracaoSeg
          return (
            // biome-ignore lint/suspicious/noArrayIndexKey: a posição é o próprio vídeo (sem id)
            <span className="orc-video" key={k}>
              <span className="orc-video-nome">{nomes[k] || `Vídeo ${k + 1}`}</span>
              <input
                className="num"
                inputMode="numeric"
                aria-label={`Minutos do vídeo ${k + 1}`}
                value={seg === null ? '' : Math.floor(seg / 60)}
                onChange={(e) => mudar(k, 'min', e.target.value)}
                {...(k === 0 ? registrarCampo({ nome: 'duracaoVideo', item: n, posicao: k }) : {})}
              />
              <span className="nota-celula">min</span>
              <input
                className="num"
                inputMode="numeric"
                aria-label={`Segundos do vídeo ${k + 1}`}
                value={seg === null ? '' : seg % 60}
                onChange={(e) => mudar(k, 'seg', e.target.value)}
              />
              <span className="nota-celula">s</span>
              {videos.length > 1 && !comLista && (
                <Botao tamanho="linha" aria-label="Remover vídeo" onClick={() => alterar((e) => removerVideo(e, n, k))}>
                  ×
                </Botao>
              )}
            </span>
          )
        })}
        <b>{textoDaDuracao(it)}</b>
      </div>
      <CaixaMarcar
        rotulo="Com legendagem"
        checked={it.legenda}
        onChange={(e) =>
          alterarItem(n, { legenda: e.target.checked, legendaTipo: e.target.checked ? it.legendaTipo : null })
        }
      />
      {it.legenda && (
        <CampoSelecao
          rotulo="Entrega da legenda *"
          opcoes={LEGENDAS}
          value={it.legendaTipo ?? ''}
          onChange={(e) => alterarItem(n, { legendaTipo: (e.target.value || null) as 'srt' | 'queimada' | null })}
          {...registrarCampo({ nome: 'legendaTipo', item: n })}
        />
      )}
      <CampoTexto
        rotulo="Palavras (estimadas)"
        className="num orc-somente"
        readOnly
        tabIndex={-1}
        title="Média de 160 palavras por minuto de fala"
        value={it.palavras ?? ''}
      />
    </>
  )
}

// ---------------------------------------------------------------------------
// Legendagem da Tradução Simples (R23)

/** Minutos com até 2 casas ("12,5"): devolve o número ou nulo (vazio), `undefined` se inválido. */
function lerMinutos(texto: string): number | null | undefined {
  const t = texto.trim()
  if (!t) return null
  if (!/^\d{1,5}(,\d{1,2})?$/.test(t)) return undefined
  return Number(t.replace(',', '.'))
}

export function CamposDaLegenda({ n }: { n: number }) {
  const { estado, alterarItem, registrarCampo } = useFormularioOrcamento()
  const it = estado.orc.itens[n]
  const [texto, setTexto] = useState(() =>
    it.minutosLegenda === null ? '' : String(it.minutosLegenda).replace('.', ','),
  )
  const valor = it.minutosLegenda
  useEffect(() => {
    setTexto((atual) => (lerMinutos(atual) === valor ? atual : valor === null ? '' : String(valor).replace('.', ',')))
  }, [valor])

  return (
    <>
      <CaixaMarcar
        rotulo="Com legendagem"
        checked={it.legenda}
        onChange={(e) => alterarItem(n, { legenda: e.target.checked })}
      />
      {it.legenda && (
        <>
          <CampoSelecao
            rotulo="Entrega da legenda *"
            opcoes={LEGENDAS}
            value={it.legendaTipo ?? ''}
            onChange={(e) => alterarItem(n, { legendaTipo: (e.target.value || null) as 'srt' | 'queimada' | null })}
            {...registrarCampo({ nome: 'legendaTipo', item: n })}
          />
          <CampoTexto
            rotulo="Minutos a legendar *"
            className="num"
            inputMode="decimal"
            title="Preenchido pela duração dos arquivos de áudio/vídeo; pode ajustar"
            value={texto}
            onChange={(e) => {
              setTexto(e.target.value)
              const lido = lerMinutos(e.target.value)
              if (lido !== undefined) alterarItem(n, { minutosLegenda: lido })
            }}
            {...registrarCampo({ nome: 'minutosLegenda', item: n })}
          />
        </>
      )}
    </>
  )
}

// ---------------------------------------------------------------------------
// Interpretação (R24)

export function DiasDoEvento({ n }: { n: number }) {
  const { estado, alterar, registrarCampo } = useFormularioOrcamento()
  const it = estado.orc.itens[n]
  const dias = it.eventos.length ? it.eventos : [{ id: 'novo', data: null, inicio: null, fim: null }]
  return (
    <div className="w orc-videos">
      <span className="campo-rotulo">Dia(s) do evento *</span>
      {dias.map((d, j) => {
        const horas = minutosDoEvento(d)
        return (
          <span className="orc-video" key={d.id}>
            <span>Dia {j + 1}</span>
            <input
              type="date"
              aria-label={`Data do dia ${j + 1}`}
              value={d.data ?? ''}
              onChange={(e) => {
                const data = e.target.value || null
                alterar((x, ctx) => mudarDiaDoEvento(x, n, j, { data }, ctx))
              }}
              {...registrarCampo({ nome: 'eventoData', item: n, posicao: j })}
            />
            <span className="nota-celula">das</span>
            <input
              type="time"
              aria-label={`Início do dia ${j + 1}`}
              value={d.inicio ?? ''}
              onChange={(e) => {
                const inicio = e.target.value || null
                alterar((x, ctx) => mudarDiaDoEvento(x, n, j, { inicio }, ctx))
              }}
              {...registrarCampo({ nome: 'eventoInicio', item: n, posicao: j })}
            />
            <span className="nota-celula">às</span>
            <input
              type="time"
              aria-label={`Término do dia ${j + 1}`}
              value={d.fim ?? ''}
              onChange={(e) => {
                const fim = e.target.value || null
                alterar((x, ctx) => mudarDiaDoEvento(x, n, j, { fim }, ctx))
              }}
              {...registrarCampo({ nome: 'eventoFim', item: n, posicao: j })}
            />
            {horas > 0 && <span className="nota-celula">{formatarHoras(horas)}</span>}
            {dias.length > 1 && (
              <Botao
                tamanho="linha"
                aria-label={`Remover dia ${j + 1}`}
                onClick={() => alterar((x) => removerDiaDoEvento(x, n, j))}
              >
                ×
              </Botao>
            )}
          </span>
        )
      })}
      <span className="orc-video">
        <Botao tamanho="pequeno" onClick={() => alterar((x, ctx) => adicionarDiaDoEvento(x, n, ctx))}>
          + dia do evento
        </Botao>
        <b>{resumoDosEventos(it.eventos)}</b>
      </span>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Formatação (R19)

export function CampoDaFormatacao({ n }: { n: number }) {
  const { estado, alterar, registrarCampo } = useFormularioOrcamento()
  const it = estado.orc.itens[n]
  const opcoes = formatacoesDoServico(it.servico, it.formatacao).map((f) => ({
    valor: f,
    rotulo: NOME_DA_FORMATACAO[f],
  }))
  return (
    <>
      <CampoSelecao
        rotulo="Formatação *"
        largura="dupla"
        opcoes={[{ valor: '', rotulo: '' }, ...opcoes]}
        value={it.formatacao ?? ''}
        onChange={(e) => {
          const f = (e.target.value || null) as Formatacao | null
          alterar((x) => mudarFormatacao(x, n, f))
        }}
        {...registrarCampo({ nome: 'formatacao', item: n })}
      />
      <AvisoDeFormatacao n={n} />
    </>
  )
}

export function QuantidadesDaFormatacao({ n }: { n: number }) {
  const { estado, alterarItem, registrarCampo } = useFormularioOrcamento()
  const it = estado.orc.itens[n]
  if (!it.formatacao) return null
  const cobranca = cobrancaDaFormatacao(it)
  const nome = NOME_DA_FORMATACAO[it.formatacao]
  const porImagem = it.formatacao === 'imagens_diagramadas' || it.formatacao === 'imagens_texto_corrido'
  return (
    <>
      {cobranca && (
        <div className="w orc-linha">
          <CaixaMarcar
            rotulo={`${nome} em todos os arquivos deste serviço`}
            checked={it.formatacaoTodosArquivos}
            onChange={(e) => alterarItem(n, { formatacaoTodosArquivos: e.target.checked })}
          />
          {!it.formatacaoTodosArquivos && (
            <CampoNumero
              rotulo="Quantos arquivos?"
              valor={it.formatacaoQtdArquivos}
              aoMudar={(formatacaoQtdArquivos) => alterarItem(n, { formatacaoQtdArquivos })}
              {...registrarCampo({ nome: 'formatacaoQtdArquivos', item: n })}
            />
          )}
        </div>
      )}
      {cobranca === 'pagina' && (
        <CampoNumero
          rotulo={it.formatacao === 'editoracao' ? 'Páginas a editorar *' : 'Páginas a diagramar *'}
          valor={it.paginas}
          aoMudar={(paginas) => alterarItem(n, { paginas })}
          {...registrarCampo({ nome: 'paginas', item: n })}
        />
      )}
      {porImagem && (
        <CampoNumero
          rotulo="Qtd. de imagens *"
          valor={it.imagens}
          aoMudar={(imagens) => alterarItem(n, { imagens })}
          {...registrarCampo({ nome: 'imagens', item: n })}
        />
      )}
    </>
  )
}

// ---------------------------------------------------------------------------
// Entrega da juramentada (R21)

const EXTRAS = [
  { tipo: 'cdt', rotulo: 'CDT' },
  { tipo: 'apostila', rotulo: 'Apostilamento' },
  { tipo: 'reconhecimento', rotulo: 'Reconhecimento de firma' },
  { tipo: 'etiqueta', rotulo: 'Etiqueta' },
] as const

export function CamposDaEntrega({ n }: { n: number }) {
  const { estado, alterar, calculo, registrarCampo } = useFormularioOrcamento()
  const it = estado.orc.itens[n]
  const x = it.extras
  const envio = precisaEnvio(calculo.itens[n] ?? { servico: it.servico, entrega: it.entrega, extras: x })
  return (
    <div className="w orc-entrega">
      <CampoSelecao
        rotulo="Entrega *"
        opcoes={[
          { valor: '', rotulo: '' },
          { valor: 'digital', rotulo: 'Digital' },
          { valor: 'fisico', rotulo: 'Físico' },
        ]}
        value={it.entrega ?? ''}
        onChange={(e) => {
          const entrega = (e.target.value || null) as 'digital' | 'fisico' | null
          alterar((s) => mudarEntrega(s, n, entrega))
        }}
        {...registrarCampo({ nome: 'entrega', item: n })}
      />
      <span className="orc-linha">
        {EXTRAS.map(({ tipo, rotulo }) => {
          const marcado = tipo === 'etiqueta' ? x.etiqueta : !!x[tipo]
          const dias = tipo === 'etiqueta' ? null : (x[tipo]?.diasUteis ?? null)
          return (
            <span key={tipo} className="orc-linha">
              <CaixaMarcar
                rotulo={rotulo}
                checked={marcado}
                onChange={(e) => {
                  const m = e.target.checked
                  alterar((s) => marcarExtra(s, n, tipo, m))
                }}
              />
              {marcado && tipo !== 'etiqueta' && (
                <DiasUteis
                  rotulo={rotulo}
                  valor={dias}
                  aoMudar={(d) => alterar((s) => mudarDiasDoExtra(s, n, tipo, d))}
                />
              )}
            </span>
          )
        })}
      </span>
      {envio && (
        <span className="orc-linha">
          <CampoSelecao
            rotulo="Envio ao cliente *"
            opcoes={[
              { valor: '', rotulo: '' },
              { valor: 'correios', rotulo: 'Correios' },
              { valor: 'motoboy', rotulo: 'Motoboy' },
            ]}
            value={x.envio?.meio ?? ''}
            onChange={(e) => {
              const meio = (e.target.value || null) as MeioEnvio | null
              alterar((s) => mudarMeioDeEnvio(s, n, meio))
            }}
            {...registrarCampo({ nome: 'envio', item: n })}
          />
          {x.envio?.meio === 'correios' && (
            <DiasUteis
              rotulo="Correios"
              valor={x.envio.diasUteis}
              aoMudar={(d) => alterar((s) => mudarDiasDoExtra(s, n, 'envio', d))}
            />
          )}
        </span>
      )}
    </div>
  )
}
