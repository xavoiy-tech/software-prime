import { useEffect, useState } from 'react'
import { Botao } from '@/app/ui'
import type { BotaoDeDevolver } from '@/domain/job/meusServicos'

interface Props {
  botao: BotaoDeDevolver
  desabilitado: boolean
  /** Só no segundo clique, dentro do prazo. */
  aoConfirmar: () => void
}

/**
 * "Correções a fazer → devolver para EDT" (T-81): o primeiro clique só pede a confirmação; sem o segundo no prazo
 * (5 s), o botão volta ao texto normal. Os textos e o prazo vêm do domínio.
 */
export function BotaoDevolverParaEdt({ botao, desabilitado, aoConfirmar }: Props) {
  const [armado, setArmado] = useState(false)
  const { prazoParaConfirmarMs } = botao

  useEffect(() => {
    if (!armado) return
    const t = setTimeout(() => setArmado(false), prazoParaConfirmarMs)
    return () => clearTimeout(t)
  }, [armado, prazoParaConfirmarMs])

  return (
    <span className="servicos-coordenacao">
      <Botao
        tamanho="linha"
        variante={armado ? 'perigo' : 'neutro'}
        title={botao.dica}
        disabled={desabilitado}
        onClick={() => {
          if (!armado) {
            setArmado(true)
            return
          }
          setArmado(false)
          aoConfirmar()
        }}
      >
        {armado ? botao.rotuloDeConfirmar : botao.rotulo}
      </Botao>
    </span>
  )
}
