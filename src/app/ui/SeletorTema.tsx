import { useEffect, useState } from 'react'
import { aplicarTema, lerTema, type Tema, temaEfetivo } from '@/lib/tema'

/** Grupo "Aparência" com Dia e Noite. Sem escolha guardada, acompanha o sistema. */
export function SeletorTema() {
  const [tema, setTema] = useState<Tema>(temaEfetivo)

  useEffect(() => {
    const mq = matchMedia('(prefers-color-scheme: dark)')
    const mudou = () => {
      if (!lerTema()) setTema(mq.matches ? 'noite' : 'dia')
    }
    mq.addEventListener('change', mudou)
    return () => mq.removeEventListener('change', mudou)
  }, [])

  const escolher = (t: Tema) => {
    aplicarTema(t)
    setTema(t)
  }

  return (
    <fieldset className="seletor-tema">
      <legend className="so-leitor">Aparência</legend>
      <button type="button" aria-pressed={tema === 'dia'} onClick={() => escolher('dia')}>
        <span aria-hidden="true">☀</span> Dia
      </button>
      <button type="button" aria-pressed={tema === 'noite'} onClick={() => escolher('noite')}>
        <span aria-hidden="true">☾</span> Noite
      </button>
    </fieldset>
  )
}
