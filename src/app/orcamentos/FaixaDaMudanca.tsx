import { useEffect, useState } from 'react'
import { Botao } from '@/app/ui'

/** Botão de dois cliques: o primeiro arma (o rótulo pede a confirmação), o segundo faz. Desarma sozinho em 5 s. */
export function BotaoConfirmado({
  rotulo,
  rotuloConfirmar,
  variante,
  disabled,
  aoConfirmar,
}: {
  rotulo: string
  rotuloConfirmar: string
  variante: 'primario' | 'perigo'
  disabled: boolean
  aoConfirmar: () => void
}) {
  const [armado, setArmado] = useState(false)
  useEffect(() => {
    if (!armado) return
    const t = setTimeout(() => setArmado(false), 5000)
    return () => clearTimeout(t)
  }, [armado])
  return (
    <Botao
      tamanho="pequeno"
      variante={armado || variante === 'primario' ? variante : 'neutro'}
      disabled={disabled}
      onClick={() => {
        if (!armado) {
          setArmado(true)
          return
        }
        setArmado(false)
        aoConfirmar()
      }}
    >
      {armado ? rotuloConfirmar : rotulo}
    </Botao>
  )
}

/**
 * Faixa do orçamento aprovado com mudança aguardando o cliente (T-162, parte C1): "Aguardando o cliente aprovar o
 * novo valor (de R$ X para R$ Y)", com "Descartar mudança" (só com arquivo, idioma ou serviço a mais guardado) e
 * "Cliente aprovou", os dois com dois cliques, para quem muda o pedido.
 */
export function FaixaDaMudanca({
  texto,
  podeAgir,
  temProposta,
  rotuloClienteAprovou,
  ocupado,
  aoDescartar,
  aoClienteAprovou,
}: {
  texto: string
  podeAgir: boolean
  temProposta: boolean
  /** O segundo clique, que avisa do valor a confirmar (T-196); não impede. */
  rotuloClienteAprovou: string
  ocupado: boolean
  aoDescartar: () => void
  aoClienteAprovou: () => void
}) {
  return (
    <div className="orc-faixa" role="status">
      <span>{texto}</span>
      <span className="espaco" />
      {podeAgir && temProposta && (
        <BotaoConfirmado
          rotulo="Descartar mudança"
          rotuloConfirmar="Confirmar: descartar mudança"
          variante="perigo"
          disabled={ocupado}
          aoConfirmar={aoDescartar}
        />
      )}
      {podeAgir && (
        <BotaoConfirmado
          rotulo="Cliente aprovou"
          rotuloConfirmar={rotuloClienteAprovou}
          variante="primario"
          disabled={ocupado}
          aoConfirmar={aoClienteAprovou}
        />
      )}
    </div>
  )
}
