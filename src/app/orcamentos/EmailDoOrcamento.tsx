import { useState } from 'react'
import { Botao, CampoAreaTexto, useAviso } from '@/app/ui'
import {
  AVISO_DO_EMAIL,
  type EntradaDoEmailDoFormulario,
  emailDoFormulario,
} from '@/domain/orcamento/emailDoFormulario'
import { copiarTexto } from './formulario/useGravarOrcamento'

interface Props {
  /** Montada na hora do clique: o texto sempre reflete o orçamento como está na tela. */
  entrada: () => EntradaDoEmailDoFormulario
  /** Enquanto a configuração da empresa (chave Pix) carrega, o botão espera. */
  pronto: boolean
}

/**
 * Botão "Orçamento e-mail" (N-18): mostra o texto pronto do e-mail numa caixa para copiar. O texto e os
 * bloqueios vêm do domínio (`emailDoFormulario`); aqui só se mostra e se copia.
 */
export function EmailDoOrcamento({ entrada, pronto }: Props) {
  const { avisar } = useAviso()
  const [aberto, setAberto] = useState(false)
  const [texto, setTexto] = useState('')
  const [avisos, setAvisos] = useState<string[]>([])
  const [bloqueio, setBloqueio] = useState<string | null>(null)

  function abrir() {
    if (aberto) {
      setAberto(false)
      return
    }
    const r = emailDoFormulario(entrada())
    if (r.ok) {
      setBloqueio(null)
      setTexto(r.texto)
      setAvisos(r.avisos.map((a) => AVISO_DO_EMAIL[a]))
    } else setBloqueio(r.motivo)
    setAberto(true)
  }

  return (
    <>
      {aberto && (
        <div className="orc-faixa" style={{ flexBasis: '100%', flexDirection: 'column', alignItems: 'stretch' }}>
          {bloqueio ? (
            <p className="erro" role="alert">
              {bloqueio}
            </p>
          ) : (
            <>
              <CampoAreaTexto
                rotulo="Texto do e-mail"
                rows={12}
                readOnly
                value={texto}
                onFocus={(ev) => ev.currentTarget.select()}
              />
              {avisos.map((a) => (
                <p key={a} className="nota">
                  {a}
                </p>
              ))}
              <div>
                <Botao
                  variante="primario"
                  onClick={async () => {
                    if (await copiarTexto(texto)) avisar('Texto copiado')
                    else avisar('Não foi possível copiar. Selecione o texto e copie.')
                  }}
                >
                  Copiar
                </Botao>
              </div>
            </>
          )}
        </div>
      )}
      <Botao disabled={!pronto} onClick={abrir}>
        Orçamento e-mail
      </Botao>
    </>
  )
}
