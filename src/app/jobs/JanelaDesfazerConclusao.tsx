import { Botao, Janela } from '@/app/ui'
import type { ConfirmacaoDeDesfazer } from '@/domain/job/desfazerConclusao'

interface Props {
  /** "TRD · Doc. 01": o serviço que será reaberto. */
  servico: string
  confirmacao: ConfirmacaoDeDesfazer
  enviando: boolean
  /** Recusa do banco (já em português), mostrada na própria janela. */
  erro: string | null
  aoConfirmar: () => void
  aoFechar: () => void
}

/**
 * Confirmação do "Desfazer conclusão" da coordenação (T-181): diz o que muda antes de gravar. Nenhum botão recebe o foco
 * sozinho, para um Enter repetido não confirmar. O que muda vem de `confirmacaoDeDesfazer`.
 */
export function JanelaDesfazerConclusao({ servico, confirmacao, enviando, erro, aoConfirmar, aoFechar }: Props) {
  return (
    <Janela aberta aoFechar={() => (enviando ? undefined : aoFechar())} titulo={confirmacao.titulo}>
      <p>
        <b>{servico}</b>
      </p>
      <ul>
        {confirmacao.linhas.map((l) => (
          <li key={l}>{l}</li>
        ))}
      </ul>
      {erro && (
        <p className="erro" role="alert">
          {erro}
        </p>
      )}
      <div className="acoes">
        <Botao disabled={enviando} onClick={aoFechar}>
          Cancelar
        </Botao>
        <Botao variante="primario" disabled={enviando} onClick={aoConfirmar}>
          {confirmacao.botao}
        </Botao>
      </div>
    </Janela>
  )
}
