import type { KeyboardEvent, MouseEvent, ReactNode } from 'react'

export interface Coluna<T> {
  /** Identificador único da coluna (chave do React). */
  id: string
  titulo: string
  celula: (linha: T) => ReactNode
  /** Alinha à direita com algarismos tabulares (valores, quantidades). */
  numerica?: boolean
  /** Largura CSS da coluna, ex.: "120px". */
  largura?: string
}

export interface TabelaProps<T> {
  colunas: Coluna<T>[]
  linhas: T[]
  chave: (linha: T) => string
  /** Torna a linha clicável (mouse e Enter). */
  aoClicarLinha?: (linha: T) => void
  /** Texto quando não há linhas; vem da tela. */
  vazio: string
  /** No celular vira cartões com o nome da coluna à esquerda (padrão: sim). */
  empilhar?: boolean
}

// Clique em botão, link ou campo dentro da linha não abre a linha.
const INTERATIVO = 'button, a, input, select, textarea, label, [role="combobox"]'

/** Tabela densa inspirada nas planilhas (docs/09 Princípios 6 e 9). */
export function Tabela<T>({ colunas, linhas, chave, aoClicarLinha, vazio, empilhar = true }: TabelaProps<T>) {
  if (linhas.length === 0) return <p className="vazio">{vazio}</p>

  const clicar = (linha: T) => (e: MouseEvent<HTMLTableRowElement>) => {
    if ((e.target as HTMLElement).closest(INTERATIVO)) return
    aoClicarLinha?.(linha)
  }
  const teclar = (linha: T) => (e: KeyboardEvent<HTMLTableRowElement>) => {
    if (e.key !== 'Enter' || e.target !== e.currentTarget) return
    e.preventDefault()
    aoClicarLinha?.(linha)
  }

  return (
    <div className="rolagem">
      <table className={empilhar ? 'tabela empilhar' : 'tabela'}>
        <thead>
          <tr>
            {colunas.map((c) => (
              <th key={c.id} className={c.numerica ? 'num' : undefined} style={{ width: c.largura }} scope="col">
                {c.titulo}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {linhas.map((l) =>
            aoClicarLinha ? (
              <tr key={chave(l)} className="clicavel" tabIndex={0} onClick={clicar(l)} onKeyDown={teclar(l)}>
                {celulas(colunas, l)}
              </tr>
            ) : (
              <tr key={chave(l)}>{celulas(colunas, l)}</tr>
            ),
          )}
        </tbody>
      </table>
    </div>
  )
}

function celulas<T>(colunas: Coluna<T>[], linha: T) {
  return colunas.map((c) => (
    <td key={c.id} className={c.numerica ? 'num' : undefined} data-rotulo={c.titulo}>
      {c.celula(linha)}
    </td>
  ))
}
