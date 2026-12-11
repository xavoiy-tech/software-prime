import { useEffect, useState } from 'react'
import { Botao } from '@/app/ui'
import { PRAZO_PARA_CONFIRMAR_MS } from '@/domain/job/correcao'

interface Props {
  rotulo: string
  rotuloDeConfirmar: string
  dica: string
  desligado: boolean
  /** Por que está desligado (vira a dica do botão). */
  motivoDesligado: string | null
  /** Só no segundo clique, dentro do prazo. */
  aoConfirmar: () => void
}

/**
 * "Pedir correção ao tradutor" e "Desfazer correção" (T-76): o primeiro clique só pede a confirmação; sem o segundo no
 * prazo (5 s), o botão volta ao texto normal. Os textos e o prazo vêm do domínio. Estes botões gravam na hora.
 */
export function BotaoDeCorrecao({ rotulo, rotuloDeConfirmar, dica, desligado, motivoDesligado, aoConfirmar }: Props) {
  const [armado, setArmado] = useState(false)

  useEffect(() => {
    if (!armado) return
    const t = setTimeout(() => setArmado(false), PRAZO_PARA_CONFIRMAR_MS)
    return () => clearTimeout(t)
  }, [armado])

  // Se a janela passa a ter alteração não salva, a confirmação pendente cai.
  useEffect(() => {
    if (desligado) setArmado(false)
  }, [desligado])

  return (
    <Botao
      tamanho="linha"
      variante={armado ? 'perigo' : 'neutro'}
      title={desligado && motivoDesligado ? motivoDesligado : dica}
      disabled={desligado}
      onClick={() => {
        if (!armado) {
          setArmado(true)
          return
        }
        setArmado(false)
        aoConfirmar()
      }}
    >
      {armado ? rotuloDeConfirmar : rotulo}
    </Botao>
  )
}
