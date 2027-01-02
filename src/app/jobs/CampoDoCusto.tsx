import { useId, useState } from 'react'
import { Botao } from '@/app/ui'
import { lerCustoManual } from '@/domain/custos'
import type { CustoNaTela } from '@/domain/job/custosDoJob'

interface Props {
  /** Nome do custo para leitor de tela e para o campo: "Custo de TRD", "Custo de Intérprete · Ana". */
  nome: string
  custo: CustoNaTela
  /** Coordenação e financeiro; o banco confere de novo. */
  podeEditar: boolean
  /** Lança o erro já em português quando o banco recusa. */
  aoInformar: (centavos: number) => Promise<void>
  aoVoltar: () => Promise<void>
}

/**
 * O custo do fornecedor de uma parte ou serviço: o valor com a origem ("R$ 120,00 · pela regra") ou "a informar" em
 * vermelho. Quem pode clica e informa o valor em reais, com vírgula; o valor pago só se lê. A tela do financeiro
 * (T-89) usa este mesmo campo para os custos sem valor calculado.
 */
export function CampoDoCusto({ nome, custo, podeEditar, aoInformar, aoVoltar }: Props) {
  const [aberto, setAberto] = useState(false)
  const [texto, setTexto] = useState('')
  const [erro, setErro] = useState<string | null>(null)
  const [gravando, setGravando] = useState(false)

  function abrir() {
    setTexto(custo.valorDoCampo)
    setErro(null)
    setAberto(true)
  }

  async function gravar(acao: () => Promise<void>) {
    setGravando(true)
    setErro(null)
    try {
      await acao()
      setAberto(false)
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Não foi possível concluir. Tente de novo.')
    }
    setGravando(false)
  }

  function informar() {
    if (gravando) return
    const lido = lerCustoManual(texto)
    if (!lido.ok) {
      setErro(lido.mensagem)
      return
    }
    void gravar(() => aoInformar(lido.centavos))
  }

  const editavel = podeEditar && !custo.pago
  const idErro = useId()

  let valor = (
    <span className={custo.aInformar ? 'aloc-a-informar' : undefined}>
      {custo.aInformar ? 'a informar' : custo.texto}
    </span>
  )
  if (editavel) {
    valor = (
      <Botao
        tamanho="linha"
        className={custo.aInformar ? 'aloc-a-informar' : undefined}
        aria-label={custo.aInformar ? `${nome}: informar` : `${nome}: ${custo.texto}, alterar`}
        onClick={abrir}
      >
        {custo.aInformar ? 'a informar' : custo.texto}
      </Botao>
    )
  }

  return (
    <div className="aloc-custo">
      <span>Custo:</span>
      {aberto ? (
        <>
          <input
            type="text"
            inputMode="decimal"
            autoComplete="off"
            className="num aloc-numero"
            aria-label={`${nome} (R$)`}
            aria-invalid={erro ? true : undefined}
            aria-describedby={erro ? idErro : undefined}
            autoFocus
            value={texto}
            disabled={gravando}
            // O custo grava na hora: digitar aqui não conta como mudança não salva da janela (o Esc não pede confirmação).
            onInput={(e) => e.stopPropagation()}
            onChange={(e) => {
              e.stopPropagation()
              setTexto(e.target.value)
              setErro(null)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') informar()
              if (e.key === 'Escape') {
                e.preventDefault()
                e.stopPropagation()
                setAberto(false)
              }
            }}
          />
          <Botao tamanho="linha" variante="primario" disabled={gravando} onClick={informar}>
            Gravar
          </Botao>
          <Botao tamanho="linha" disabled={gravando} onClick={() => setAberto(false)}>
            Cancelar
          </Botao>
          {custo.voltar && (
            <Botao tamanho="linha" disabled={gravando} onClick={() => void gravar(aoVoltar)}>
              Voltar ao calculado
            </Botao>
          )}
        </>
      ) : (
        valor
      )}
      {custo.textoAdiantado && <span className="nota-celula">{custo.textoAdiantado}</span>}
      {erro && (
        <span className="campo-erro" id={idErro} role="alert">
          {erro}
        </span>
      )}
    </div>
  )
}
