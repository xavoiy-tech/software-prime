import { type CampoDePalavra, type PalavrasDigitadas, textoDoCampo, totalDigitado } from '@/domain/job/meusServicos'

interface Props {
  /** "TRD" ou "TRD Parte 2", para o nome de cada campo. */
  servico: string
  sigla: string
  /** De `camposDaConclusao`: um por arquivo, ou um total só. */
  campos: readonly CampoDePalavra[]
  digitado: PalavrasDigitadas
  /** `chave` do campo que impediu o salvamento. */
  comErro: string | null
  desligado: boolean
  aoDigitar: (chave: string, texto: string) => void
}

/** Palavras obrigatórias ao concluir uma preparação, abaixo da linha da etapa ou da parte (T-72 R6 a R8). */
export function PalavrasDaConclusao({ servico, sigla, campos, digitado, comErro, desligado, aoDigitar }: Props) {
  if (campos.length === 0) return null
  const porArquivo = campos[0].arquivoId !== null

  const campo = (c: CampoDePalavra) => (
    <input
      type="text"
      inputMode="numeric"
      autoComplete="off"
      className="num aloc-numero"
      aria-label={`Palavras de ${servico}${c.posicao ? `, Doc. ${c.posicao}` : ''}`}
      aria-invalid={comErro === c.chave ? true : undefined}
      data-chave={c.chave}
      value={textoDoCampo(c, digitado)}
      disabled={desligado}
      onChange={(e) => aoDigitar(c.chave, e.target.value)}
    />
  )

  return (
    <div className="aloc-palavras">
      <span>{porArquivo ? `Palavras de cada arquivo após ${sigla} *` : `Palavras após ${sigla} *`}</span>
      {campos.map((c) =>
        porArquivo ? (
          <span key={c.chave} className="aloc-arquivo">
            {c.rotulo}
            {campo(c)}
          </span>
        ) : (
          <span key={c.chave}>{campo(c)}</span>
        ),
      )}
      {campos.length > 1 && <b>{totalDigitado(campos, digitado)}</b>}
    </div>
  )
}
