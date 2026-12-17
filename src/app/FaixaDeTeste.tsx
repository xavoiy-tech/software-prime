import { useEffect } from 'react'
import { EH_AMBIENTE_DE_TESTE, TEXTO_AMBIENTE_DE_TESTE } from '@/lib/ambiente'

/** Aviso fixo em toda tela (inclusive o login) das versões de teste, para ninguém confundir com a produção (T-184). */
export function FaixaDeTeste() {
  useEffect(() => {
    if (!EH_AMBIENTE_DE_TESTE) return
    const antes = document.title
    document.title = `[TESTE] ${antes}`
    return () => {
      document.title = antes
    }
  }, [])
  if (!EH_AMBIENTE_DE_TESTE) return null
  return (
    <div className="faixa-de-teste" role="status">
      {TEXTO_AMBIENTE_DE_TESTE}
    </div>
  )
}
