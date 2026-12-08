import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { Botao } from './Botao'

// Carregamento e falha das telas (T-101), no lugar de tela em branco. Sem Supabase: a tela de cadastro também usa.

const ESPERA_ANTES_DO_AVISO_MS = 10_000

export function TextoDeCarregamento({ demorou }: { demorou: boolean }) {
  return (
    <>
      <p className="nota">Carregando…</p>
      {demorou && (
        <p className="nota" role="status">
          Os dados ainda não responderam. Verifique a conexão.
        </p>
      )}
    </>
  )
}

export function Carregando() {
  const [demorou, setDemorou] = useState(false)
  useEffect(() => {
    const relogio = setTimeout(() => setDemorou(true), ESPERA_ANTES_DO_AVISO_MS)
    return () => clearTimeout(relogio)
  }, [])
  return <TextoDeCarregamento demorou={demorou} />
}

/** Só para quando o dado nunca chegou; "Tentar de novo" relê o que a tela usa, sem recarregar a página. */
export function FalhaAoCarregar({ mensagem }: { mensagem: string }) {
  const consultas = useQueryClient()
  return (
    <>
      <p className="erro" role="alert">
        {mensagem}
      </p>
      <Botao variante="primario" onClick={() => consultas.refetchQueries({ type: 'active' })}>
        Tentar de novo
      </Botao>
    </>
  )
}
