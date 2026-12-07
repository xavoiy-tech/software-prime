import { type DragEvent, type ReactNode, useRef, useState } from 'react'
import { Botao, CampoAreaTexto, useAviso } from '@/app/ui'
import { colarNomesNaLista, nomesDoTextoEditado, trocarListaDeNomes } from '@/domain/orcamento/arquivosDoItem'
import { useFormularioOrcamento } from './ProvedorDoFormulario'

export const AVISO_DE_PASTA = 'Para uma pasta, use Selecionar pasta'

/**
 * Área que aceita arquivos arrastados (R1, R4). Uma pasta arrastada não vale: avisa para usar "Selecionar pasta".
 * Os arquivos só são lidos pelo navegador, no próprio computador.
 */
export function AreaDeSoltar({
  aoSoltar,
  desabilitado,
  children,
}: {
  aoSoltar: (arquivos: File[]) => void
  desabilitado: boolean
  children: ReactNode
}) {
  const { avisar } = useAviso()
  const [solto, setSolto] = useState(false)
  const comArquivos = (e: DragEvent) => Array.from(e.dataTransfer.types ?? []).includes('Files')

  function receber(e: DragEvent) {
    e.preventDefault()
    setSolto(false)
    if (desabilitado) return
    const arquivos: File[] = []
    let pasta = false
    const itens = Array.from(e.dataTransfer.items ?? [])
    if (itens.length) {
      for (const item of itens) {
        if (item.kind !== 'file') continue
        if (item.webkitGetAsEntry?.()?.isDirectory) {
          pasta = true
          continue
        }
        const arquivo = item.getAsFile()
        if (arquivo) arquivos.push(arquivo)
      }
    } else arquivos.push(...Array.from(e.dataTransfer.files))
    if (pasta) avisar(AVISO_DE_PASTA)
    if (arquivos.length) aoSoltar(arquivos)
  }

  return (
    <fieldset
      aria-label="Arquivos do serviço"
      className={solto ? 'w arq-caixa solto' : 'w arq-caixa'}
      onDragOver={(e) => {
        if (!comArquivos(e)) return
        e.preventDefault()
        if (!desabilitado) setSolto(true)
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setSolto(false)
      }}
      onDrop={receber}
    >
      {children}
    </fieldset>
  )
}

/** Texto colado com quebra de linha, barra ou aspas vale na hora (nomes copiados do Explorer). */
const PARECE_LISTA_DE_NOMES = /[\r\n\\/"]/

/**
 * Caixa de arquivos do bloco (R1, R2, R11): rótulo, botões "Selecionar arquivos" e "Selecionar pasta" e o campo
 * onde se colam ou digitam os nomes. Usada no bloco sem lista e em "Editar lista" (`editando`, com os nomes atuais,
 * um por linha; "Pronto" aplica).
 */
export function CaixaDeArquivos({
  indice,
  video,
  editando,
  lendo,
  mensagens,
  aoEscolher,
  aoFechar,
}: {
  indice: number
  video: boolean
  editando: boolean
  lendo: number
  mensagens: string[]
  aoEscolher: (arquivos: File[]) => void
  aoFechar: () => void
}) {
  const { estado, alterar, registrarCampo } = useFormularioOrcamento()
  const item = estado.orc.itens[indice]
  const atuais = item?.arquivos.map((a) => a.nome) ?? []
  const [texto, setTexto] = useState(() => (editando ? atuais.join('\n') : ''))
  const arquivosRef = useRef<HTMLInputElement>(null)
  const pastaRef = useRef<HTMLInputElement>(null)
  const ocupado = lendo > 0

  function colar(t: string) {
    if (!t.trim()) return
    alterar((e, ctx) => colarNomesNaLista(e, indice, t, ctx))
    setTexto('')
  }

  function pronto() {
    if (editando) {
      alterar((e, ctx) => trocarListaDeNomes(e, indice, nomesDoTextoEditado(texto, atuais), ctx))
      aoFechar()
    } else colar(texto)
  }

  function escolhidos(campo: HTMLInputElement) {
    const arquivos = Array.from(campo.files ?? [])
    campo.value = ''
    if (arquivos.length) aoEscolher(arquivos)
  }

  return (
    <>
      <CampoAreaTexto
        rotulo={video ? 'Vídeo(s)' : 'Arquivo(s) *'}
        largura="linha"
        rows={Math.min(6, Math.max(2, (editando ? atuais.length : texto.split('\n').length) + 1))}
        value={texto}
        readOnly={ocupado}
        {...registrarCampo({ nome: 'nomesArquivos', item: indice })}
        onChange={(e) => setTexto(e.target.value)}
        onPaste={(e) => {
          const colado = e.clipboardData.getData('text')
          if (!colado) {
            // Imagem colada não faz nada: a leitura de print por IA não existe (N-73).
            if (e.clipboardData.files.length) e.preventDefault()
            return
          }
          if (editando || !PARECE_LISTA_DE_NOMES.test(colado)) return
          e.preventDefault()
          colar(colado)
        }}
        onBlur={() => {
          if (!editando) colar(texto)
        }}
      />
      <p className="nota">
        {video ? 'Opcional: com os arquivos, a duração é lida sozinha. ' : ''}
        Selecione os arquivos ou a pasta, arraste-os para esta caixa ou cole os nomes, um por linha ou separados por
        ponto e vírgula.
      </p>
      <div className="orc-botoes">
        <Botao tamanho="pequeno" disabled={ocupado} onClick={() => arquivosRef.current?.click()}>
          Selecionar arquivos
        </Botao>
        <Botao tamanho="pequeno" disabled={ocupado} onClick={() => pastaRef.current?.click()}>
          Selecionar pasta
        </Botao>
        {(editando || texto.trim()) && (
          // Sair do campo já aplica o texto digitado; o "Pronto" vale para a lista editada.
          <Botao tamanho="pequeno" variante="primario" disabled={ocupado} onClick={pronto}>
            Pronto
          </Botao>
        )}
        {ocupado && (
          <span className="nota-celula" role="status">
            Lendo {lendo} {lendo === 1 ? 'arquivo' : 'arquivos'}…
          </span>
        )}
      </div>
      {mensagens.map((m) => (
        <p key={m} className="nota">
          {m}
        </p>
      ))}
      <input
        ref={arquivosRef}
        type="file"
        multiple
        hidden
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => escolhidos(e.currentTarget)}
      />
      <input
        ref={pastaRef}
        type="file"
        multiple
        hidden
        tabIndex={-1}
        aria-hidden="true"
        {...({ webkitdirectory: '' } as Record<string, string>)}
        onChange={(e) => escolhidos(e.currentTarget)}
      />
    </>
  )
}
