import { Botao, Janela } from '@/app/ui'
import type { ConfirmacaoDaConclusao } from '@/domain/job/filaDaCoordenacao'
import { avisoDaJanelaSemCampos, type GrupoDaFila, type LinhaDaTela } from '@/domain/job/meusServicos'

// Confirmação antes de a coordenação concluir o serviço de outra pessoa (T-82): os textos vêm de
// filaDaCoordenacao.ts. Nenhum botão recebe o foco sozinho: um Enter repetido não confirma.

interface Props {
  /** Nulo = o serviço saiu da lista enquanto a janela estava aberta. */
  alvo: { grupo: GrupoDaFila; linha: LinhaDaTela } | null
  confirmacao: ConfirmacaoDaConclusao | null
  aoConfirmar: () => void
  aoFechar: () => void
  enviando: boolean
  erro: string | null
}

export function JanelaDeConfirmacao({ alvo, confirmacao, aoConfirmar, aoFechar, enviando, erro }: Props) {
  if (!alvo || !confirmacao || alvo.linha.botao?.acao !== 'concluir') {
    return (
      <Janela aberta aoFechar={aoFechar} titulo="Concluir">
        <p className="erro" role="alert">
          {erro ?? avisoDaJanelaSemCampos(alvo?.linha ?? null, false)}
        </p>
      </Janela>
    )
  }

  const { grupo, linha } = alvo
  return (
    <Janela aberta aoFechar={aoFechar} titulo={`Concluir ${linha.sigla}${linha.rotulo ? ` · ${linha.rotulo}` : ''}`}>
      <p>
        {grupo.numero} – {grupo.cliente}
      </p>
      {confirmacao.contagens.map((c) => (
        <p key={c}>
          <b>{c}</b>
        </p>
      ))}
      {confirmacao.avisos.map((a) => (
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
        <Botao variante="primario" disabled={enviando} onClick={aoConfirmar}>
          {confirmacao.botao}
        </Botao>
      </div>
    </Janela>
  )
}
