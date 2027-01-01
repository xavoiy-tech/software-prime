import { useEffect, useState } from 'react'
import { Botao } from '@/app/ui'
import { AVISO_LIBERAR_COM_VALOR_A_CONFIRMAR, ROTULO_LIBERAR_MESMO_ASSIM } from '@/domain/job/valorNovoDoFornecedor'
import { useValoresAConfirmar } from '@/lib/mudancaDoJob'

/**
 * "Marcar como liberado". Com valor do fornecedor a confirmar no job (T-196), o primeiro clique mostra o aviso (depois de
 * liberado o valor do job não muda mais) e o segundo libera; sem pendência, um clique, como sempre. Desarma em 15 s.
 */
export function BotaoLiberar({
  jobId,
  tamanho,
  disabled,
  aoLiberar,
}: {
  jobId: string
  tamanho: 'pequeno' | 'linha'
  disabled: boolean
  aoLiberar: () => void
}) {
  const valores = useValoresAConfirmar()
  const [armado, setArmado] = useState(false)
  useEffect(() => {
    if (!armado) return
    const t = setTimeout(() => setArmado(false), 15_000)
    return () => clearTimeout(t)
  }, [armado])
  const pendente = valores.data?.some((v) => v.jobId === jobId) ?? false
  return (
    <>
      {armado && pendente && (
        <span className="aviso-texto" role="alert">
          {AVISO_LIBERAR_COM_VALOR_A_CONFIRMAR}{' '}
        </span>
      )}
      <Botao
        tamanho={tamanho}
        variante="ok"
        // Enquanto as pendências não chegam, espera; se a leitura falhar, libera como antes.
        disabled={disabled || valores.isLoading}
        onClick={() => {
          if (pendente && !armado) {
            setArmado(true)
            return
          }
          setArmado(false)
          aoLiberar()
        }}
      >
        {armado && pendente ? ROTULO_LIBERAR_MESMO_ASSIM : 'Marcar como liberado'}
      </Botao>
    </>
  )
}
