import { useState } from 'react'
import { Botao, CaixaMarcar, Etiqueta } from '@/app/ui'
import { type Coluna, Tabela } from '@/app/ui/Tabela'
import { tipoDeArquivo } from '@/domain/arquivos'
import { lerInteiro } from '@/domain/clientes'
import { corDoTipoDeArquivo } from '@/domain/cores'
import { MSG_TIRAR_PELO_JOB } from '@/domain/job/mudancaNoFormulario'
import {
  alternarPaginasParciais,
  cabecalhoDaLista,
  ligarValorPorArquivo,
  mudarPaginasDoArquivo,
  mudarPalavrasDoArquivo,
  mudarSelecaoDePaginas,
  palavrasDoBlocoPorArquivo,
  palavrasDoVideo,
  podeSepararArquivos,
  removerArquivo,
  separarArquivos,
  situacaoDaSelecao,
} from '@/domain/orcamento/arquivosDoItem'
import type { ArquivoGravavel } from '@/domain/orcamento/gravacao'
import { useFormularioOrcamento } from './ProvedorDoFormulario'

interface Linha {
  a: ArquivoGravavel
  k: number
}

const formatar = (n: number) => n.toLocaleString('pt-BR')

/** "2 min 06 s" (`l. 1385` do protótipo). */
const textoDaDuracao = (segundos: number | null | undefined) =>
  segundos && segundos > 0 ? `${Math.floor(segundos / 60)} min ${String(segundos % 60).padStart(2, '0')} s` : ''

/** Campo numérico pequeno dentro da tabela: só dígitos; vazio = nulo. */
function CampoNaLinha({
  valor,
  rotulo,
  aoMudar,
  curto = false,
}: {
  valor: number | null
  rotulo: string
  aoMudar: (valor: number | null) => void
  curto?: boolean
}) {
  return (
    <input
      className={curto ? 'num arq-campo curto' : 'num arq-campo'}
      inputMode="numeric"
      aria-label={rotulo}
      value={valor ?? ''}
      onChange={(e) => {
        const lido = lerInteiro(e.target.value)
        if (lido.valido) aoMudar(lido.valor)
      }}
    />
  )
}

/**
 * Lista dos arquivos do bloco (R6 a R12, R17, R21): uma linha por arquivo com o que foi lido, as páginas, a seleção
 * de páginas, as palavras por arquivo e o ×. Só leitura: a lista completa, sem botões nem campos.
 */
export function ListaDeArquivos({
  indice,
  lendo,
  mensagens,
  aoEditar,
}: {
  indice: number
  lendo: number
  mensagens: string[]
  aoEditar: () => void
}) {
  const { estado, alterar, somenteLeitura, travadas } = useFormularioOrcamento()
  const { orc } = estado
  const item = orc.itens[indice]
  const [separando, setSeparando] = useState(false)
  const [marcados, setMarcados] = useState<ReadonlySet<string>>(new Set())
  const [digitando, setDigitando] = useState<ReadonlySet<string>>(new Set())
  if (!item) return null

  const video = item.servico === 'video'
  const ocupado = lendo > 0
  const editavel = !somenteLeitura
  const cabecalho = cabecalhoDaLista(item)
  const linhas: Linha[] = item.arquivos.map((a, k) => ({ a, k }))
  const ehMidia = (a: ArquivoGravavel) => tipoDeArquivo(a.nome).audioOuVideo
  const comPaginasLidas = !video && item.arquivos.some((a) => (a.paginas ?? 0) > 0)
  const parcial = comPaginasLidas && (item.paginasParciais || item.arquivos.some((a) => a.selecaoPaginas.trim()))
  const mostraPaginas = !video && item.arquivos.some((a) => !ehMidia(a))
  const mostraDuracao = video || item.arquivos.some(ehMidia)
  const porArquivo = palavrasDoBlocoPorArquivo(orc, indice)
  const estimativaDoVideo = video && orc.valorPorArquivo
  const separar = separando && editavel

  const colunas: Coluna<Linha>[] = []
  if (separar)
    colunas.push({
      id: 'marcar',
      titulo: 'Mover',
      largura: '4.5em',
      celula: ({ a }) => (
        <CaixaMarcar
          rotulo={<span className="so-leitor">Separar {a.nome}</span>}
          checked={marcados.has(a.id)}
          onChange={(e) => {
            const marcado = e.target.checked
            setMarcados((antes) => {
              const depois = new Set(antes)
              if (marcado) depois.add(a.id)
              else depois.delete(a.id)
              return depois
            })
          }}
        />
      ),
    })
  colunas.push(
    {
      id: 'tipo',
      titulo: 'Tipo',
      celula: ({ a }) => (
        <Etiqueta cores={corDoTipoDeArquivo(tipoDeArquivo(a.nome).rotulo)}>{tipoDeArquivo(a.nome).rotulo}</Etiqueta>
      ),
    },
    {
      id: 'arquivo',
      titulo: 'Arquivo',
      celula: ({ a }) => (
        <>
          <span className="arq-nome" title={a.nome}>
            {a.nome}
          </span>
          <span className="arq-marcas">
            {a.digitalizado && (
              <Etiqueta tom="alerta" title="PDF sem texto selecionável: provavelmente digitalizado">
                digitalizado
              </Etiqueta>
            )}
            {(a.imagens ?? 0) > 0 && (
              <Etiqueta tom="alerta" title="O arquivo tem imagens: confira se há texto dentro delas">
                {a.imagens} {a.imagens === 1 ? 'imagem' : 'imagens'}
              </Etiqueta>
            )}
            {(a.palavrasWord ?? 0) > 0 && (
              <span
                className="nota-celula"
                title="Contagem do Word, com caixas de texto, notas de rodapé e notas de fim"
              >
                {formatar(a.palavrasWord ?? 0)} palavras
              </span>
            )}
          </span>
        </>
      ),
    },
  )
  if (mostraDuracao)
    colunas.push({
      id: 'duracao',
      titulo: 'Duração',
      numerica: true,
      celula: ({ a, k }) => (
        <span className="nota-celula">{textoDaDuracao(video ? item.videos[k]?.duracaoSeg : a.duracaoSegundos)}</span>
      ),
    })
  if (mostraPaginas)
    colunas.push({
      id: 'paginas',
      titulo: 'Págs.',
      numerica: true,
      celula: ({ a, k }) => {
        if (ehMidia(a)) return null
        // Total que o sistema não descobriu ("?"): a pessoa digita; o campo fica enquanto ela digita.
        if (!editavel || (a.paginas !== null && !digitando.has(a.id)))
          return <span className="nota-celula">{a.paginas === null ? '?' : formatar(a.paginas)}</span>
        return (
          <CampoNaLinha
            curto
            valor={a.paginas}
            rotulo={`Total de páginas de ${a.nome}`}
            aoMudar={(p) => {
              setDigitando((antes) => new Set(antes).add(a.id))
              alterar((e) => mudarPaginasDoArquivo(e, indice, k, p))
            }}
          />
        )
      },
    })
  if (parcial)
    colunas.push({
      id: 'selecao',
      titulo: 'Páginas a considerar',
      celula: ({ a, k }) => {
        if (ehMidia(a)) return null
        const situacao = situacaoDaSelecao(a)
        return (
          <span className="arq-selecao">
            {editavel ? (
              <input
                className="arq-campo"
                aria-label={`Páginas a considerar de ${a.nome}`}
                value={a.selecaoPaginas}
                onChange={(e) => {
                  const selecao = e.target.value
                  alterar((x) => mudarSelecaoDePaginas(x, indice, k, selecao))
                }}
              />
            ) : (
              <span>{a.selecaoPaginas || 'todas'}</span>
            )}
            {situacao.texto && <span className={situacao.valida ? 'nota-celula' : 'campo-erro'}>{situacao.texto}</span>}
          </span>
        )
      },
    })
  if (porArquivo || estimativaDoVideo)
    colunas.push({
      id: 'palavras',
      titulo: video ? 'Palavras (estimativa)' : 'Palavras',
      numerica: true,
      celula: ({ a, k }) => {
        if (video) {
          const p = palavrasDoVideo(item.videos[k]?.duracaoSeg ?? null)
          return <span className="nota-celula">{p ? `≈ ${formatar(p)}` : '—'}</span>
        }
        if (!editavel) return <span>{a.palavras === null ? '' : formatar(a.palavras)}</span>
        return (
          <CampoNaLinha
            valor={a.palavras}
            rotulo={`Palavras de ${a.nome}`}
            aoMudar={(p) => alterar((e) => mudarPalavrasDoArquivo(e, indice, k, p))}
          />
        )
      },
    })
  if (editavel)
    colunas.push({
      id: 'remover',
      titulo: 'Remover',
      largura: '4.5em',
      celula: ({ a, k }) => (
        <Botao
          tamanho="linha"
          aria-label={`Remover ${a.nome}`}
          title={travadas?.has(a.id) ? MSG_TIRAR_PELO_JOB : 'Remover este arquivo'}
          disabled={ocupado || travadas?.has(a.id)}
          onClick={() => alterar((e) => removerArquivo(e, indice, k))}
        >
          ×
        </Botao>
      ),
    })

  function moverParaNovoBloco() {
    const posicoes = item.arquivos.flatMap((a, k) => (marcados.has(a.id) ? [k] : []))
    let moveu = false
    alterar((e, ctx) => {
      const r = separarArquivos(e, indice, posicoes, ctx)
      moveu = r.estado !== e
      return r
    })
    if (moveu) {
      setSeparando(false)
      setMarcados(new Set())
    }
  }

  return (
    <>
      <div className="arq-topo">
        <b>{cabecalho.titulo}</b>
        {cabecalho.paginas && <span className="nota-celula">{cabecalho.paginas}</span>}
        {ocupado && (
          <span className="nota-celula" role="status">
            Lendo {lendo} {lendo === 1 ? 'arquivo' : 'arquivos'}…
          </span>
        )}
        <span className="espaco" />
        {editavel && (
          <>
            {!video && (
              <CaixaMarcar
                rotulo="Valor por arquivo"
                checked={orc.valorPorArquivo}
                onChange={(e) => {
                  const ligado = e.target.checked
                  alterar((x) => ligarValorPorArquivo(x, ligado))
                }}
              />
            )}
            {comPaginasLidas && (
              <CaixaMarcar
                rotulo="Só parte das páginas"
                checked={parcial}
                onChange={(e) => {
                  const ligado = e.target.checked
                  alterar((x) => alternarPaginasParciais(x, indice, ligado))
                }}
              />
            )}
            {!separar && podeSepararArquivos(orc, indice) && (
              <Botao
                tamanho="pequeno"
                title="Use quando parte dos arquivos tiver outro par de idiomas ou outro serviço"
                disabled={ocupado}
                onClick={() => setSeparando(true)}
              >
                Separar arquivos
              </Botao>
            )}
            <Botao
              tamanho="pequeno"
              title="Adicionar, remover ou trocar arquivos desta lista"
              disabled={ocupado}
              onClick={aoEditar}
            >
              Editar lista
            </Botao>
          </>
        )}
      </div>
      {separar && (
        <div className="arq-separar">
          <span>
            Marque os arquivos que têm <b>outro par de idiomas</b> ou outro serviço. Eles vão para um bloco próprio,
            logo abaixo.
          </span>
          <span className="espaco" />
          <Botao
            tamanho="pequeno"
            onClick={() => {
              setSeparando(false)
              setMarcados(new Set())
            }}
          >
            Cancelar
          </Botao>
          <Botao tamanho="pequeno" variante="primario" onClick={moverParaNovoBloco}>
            Mover para um novo bloco
          </Botao>
        </div>
      )}
      <Tabela colunas={colunas} linhas={linhas} chave={({ a }) => a.id} vazio="Nenhum arquivo." />
      {mensagens.map((m) => (
        <p key={m} className="nota">
          {m}
        </p>
      ))}
    </>
  )
}
