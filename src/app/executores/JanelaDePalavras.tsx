import type { FormEvent } from 'react'
import { Botao, CampoTexto, GradeFormulario, Janela } from '@/app/ui'
import type { ConfirmacaoDaConclusao } from '@/domain/job/filaDaCoordenacao'
import {
  avisoDaJanelaSemCampos,
  type CampoDePalavra,
  type GrupoDaFila,
  type LinhaDaTela,
  NOTA_DAS_PALAVRAS,
  type PalavrasDigitadas,
  textoDoCampo,
  totalDigitado,
} from '@/domain/job/meusServicos'

// Janela "Concluir <sigla>" (T-79 R9): pede as palavras quando há dois ou mais arquivos, ou um total só. O que foi
// digitado fica com quem abriu a janela, então a releitura da lista não apaga nada. Na lista de outra pessoa (T-82)
// a janela avisa o que será gravado e só o botão de confirmar grava: Enter não envia.

interface Props {
  /** Nulo = o serviço saiu da lista enquanto a janela estava aberta; sem campos = mudou (ex.: pausado). */
  alvo: { grupo: GrupoDaFila; linha: LinhaDaTela } | null
  /** Quem olha é a dona da lista (falso = a coordenação, T-82). */
  propria: boolean
  /** Avisos e texto do botão quando o serviço é de outra pessoa; nulo na própria lista. */
  confirmacao: ConfirmacaoDaConclusao | null
  digitado: PalavrasDigitadas
  aoDigitar: (chave: string, texto: string) => void
  aoConcluir: () => void
  aoFechar: () => void
  enviando: boolean
  erro: string | null
}

export function JanelaDePalavras(props: Props) {
  const { alvo, propria, confirmacao, digitado, aoDigitar, aoConcluir, aoFechar, enviando, erro } = props
  const campos: CampoDePalavra[] = alvo?.linha.campos.modo === 'janela' ? alvo.linha.campos.campos : []

  function enviar(e: FormEvent) {
    e.preventDefault()
    aoConcluir()
  }

  if (!alvo || campos.length === 0) {
    return (
      <Janela aberta aoFechar={aoFechar} titulo="Concluir">
        <p className="erro" role="alert">
          {erro ?? avisoDaJanelaSemCampos(alvo?.linha ?? null, propria)}
        </p>
      </Janela>
    )
  }

  const { grupo, linha } = alvo
  const porArquivo = campos[0].arquivoId !== null

  return (
    <Janela aberta aoFechar={aoFechar} titulo={`Concluir ${linha.sigla}${linha.rotulo ? ` · ${linha.rotulo}` : ''}`}>
      <form onSubmit={enviar} noValidate>
        <p>
          {grupo.numero} – {grupo.cliente}
        </p>
        {porArquivo && (
          <p>
            <b>Palavras de cada arquivo depois da {linha.etapa.toLowerCase()} *</b>
          </p>
        )}
        <GradeFormulario>
          {campos.map((c, i) => (
            <CampoTexto
              key={c.chave}
              rotulo={c.rotulo}
              inputMode="numeric"
              autoComplete="off"
              autoFocus={propria && i === 0}
              value={textoDoCampo(c, digitado)}
              onChange={(e) => aoDigitar(c.chave, e.target.value)}
              onKeyDown={(e) => {
                if (!propria && e.key === 'Enter') e.preventDefault()
              }}
            />
          ))}
        </GradeFormulario>
        {porArquivo && (
          <>
            <p>
              <b>{totalDigitado(campos, digitado)}</b>
            </p>
            <p className="nota">{NOTA_DAS_PALAVRAS}</p>
          </>
        )}
        {confirmacao?.avisos.map((a) => (
          <p key={a} className="aviso-texto">
            {a}
          </p>
        ))}
        {erro && (
          <p className="erro" role="alert">
            {erro}
          </p>
        )}
        <div className="acoes">
          <Botao onClick={aoFechar}>Cancelar</Botao>
          <Botao type="submit" variante="primario" disabled={enviando}>
            {confirmacao?.botao ?? 'Concluir'}
          </Botao>
        </div>
      </form>
    </Janela>
  )
}
