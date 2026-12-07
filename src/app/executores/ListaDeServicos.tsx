import type { KeyboardEvent, MouseEvent, ReactNode } from 'react'
import { Etiqueta } from '@/app/ui'
import { COR_PRIORIDADE, CORES_SITUACAO_DA_PARTE } from '@/domain/cores'
import { type GrupoDaFila, type LinhaDaTela, ROTULO_DA_SITUACAO } from '@/domain/job/meusServicos'

// A lista de serviços (T-79), só de leitura: os botões e o campo de palavras vêm de quem usa (na coluna Situação
// entram "Pausar" e, na lista de outra pessoa, a prioridade; T-82, T-119). Nada é calculado aqui.

interface Props {
  grupos: GrupoDaFila[]
  /** "Seu prazo" na própria lista; "Prazo" na de outra pessoa. */
  tituloDoPrazo: string
  aoAbrir: (jobId: string) => void
  /** Botão da linha. */
  acao: (linha: LinhaDaTela) => ReactNode
  /** Conteúdo da coluna Palavras (número ou campo). */
  palavras: (linha: LinhaDaTela) => ReactNode
  /** Botões embaixo da situação. */
  naSituacao?: (linha: LinhaDaTela) => ReactNode
}

// Clique em botão ou campo dentro da linha não a abre.
const INTERATIVO = 'button, a, input, select, textarea, label'

export function ListaDeServicos({ grupos, tituloDoPrazo, aoAbrir, acao, palavras, naSituacao }: Props) {
  if (grupos.length === 0) return <p className="vazio">Nenhum serviço atribuído.</p>

  const clicar = (jobId: string) => (e: MouseEvent<HTMLTableRowElement>) => {
    if ((e.target as HTMLElement).closest(INTERATIVO)) return
    aoAbrir(jobId)
  }
  const teclar = (jobId: string) => (e: KeyboardEvent<HTMLTableRowElement>) => {
    if (e.key !== 'Enter' || e.target !== e.currentTarget) return
    e.preventDefault()
    aoAbrir(jobId)
  }

  return (
    <div className="rolagem">
      <table className="tabela empilhar servicos">
        <thead>
          <tr>
            <th className="num" scope="col">
              #
            </th>
            <th scope="col">Processo</th>
            <th className="num" scope="col">
              Páginas
            </th>
            <th className="num" scope="col">
              Palavras
            </th>
            <th scope="col">{tituloDoPrazo}</th>
            <th scope="col">Situação</th>
            <th scope="col">
              <span className="so-leitor">Ação</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {/* Linhas irmãs com chave estável: o campo em digitação não é recriado na releitura. */}
          {grupos.flatMap((g) => [
            <tr key={`grupo-${g.chave}`} className="servicos-grupo">
              <td colSpan={7}>
                <b>{g.numero}</b> <span>{g.cliente}</span> <span className="nota-celula">{g.servicos}</span>
              </td>
            </tr>,
            ...g.linhas.map((l) => (
              <tr
                key={l.chave}
                className={l.situacao === 'aguardando' ? 'clicavel espera' : 'clicavel'}
                tabIndex={0}
                onClick={clicar(l.jobId)}
                onKeyDown={teclar(l.jobId)}
              >
                <td className="num nota-celula" data-rotulo="#">
                  {l.ordem}
                </td>
                <td data-rotulo="Processo">
                  <Processo linha={l} />
                </td>
                <td className="num" data-rotulo="Páginas">
                  {l.paginas}
                </td>
                <td className="num" data-rotulo="Palavras">
                  {palavras(l)}
                </td>
                <td data-rotulo={tituloDoPrazo}>
                  <PrazoDaLinha linha={l} />
                </td>
                <td data-rotulo="Situação">
                  <Situacao linha={l} />
                  {naSituacao?.(l)}
                </td>
                <td data-rotulo="">{acao(l)}</td>
              </tr>
            )),
          ])}
        </tbody>
      </table>
    </div>
  )
}

function Processo({ linha }: { linha: LinhaDaTela }) {
  return (
    <>
      <b>{linha.etapa}</b>
      {linha.rodada}
      {linha.par && <> · {linha.par}</>}
      {linha.imagens && (
        <>
          {' · '}
          <Etiqueta title={linha.imagens.titulo}>{linha.imagens.texto}</Etiqueta>
        </>
      )}
      {linha.rotulo && (
        <>
          {' · '}
          <b>{linha.rotulo}</b>
        </>
      )}
      {linha.detalhe && <span className="nota-celula linha-celula">{linha.detalhe}</span>}
    </>
  )
}

function PrazoDaLinha({ linha }: { linha: LinhaDaTela }) {
  const p = linha.prazo
  return (
    <span className={p.atrasado ? 'prazo atraso' : 'prazo'}>
      {p.data}
      {p.complemento && <span className={p.standBy ? 'prazo stby' : undefined}> · {p.complemento}</span>}
    </span>
  )
}

function Situacao({ linha }: { linha: LinhaDaTela }) {
  if (linha.situacao === 'aguardando') return <span className="nota-celula">{linha.espera}</span>
  return (
    <span className="servicos-situacao">
      <Etiqueta cores={CORES_SITUACAO_DA_PARTE[linha.situacao]}>{ROTULO_DA_SITUACAO[linha.situacao]}</Etiqueta>
      {linha.prioridade && <Etiqueta cores={COR_PRIORIDADE}>Prioridade</Etiqueta>}
    </span>
  )
}
