import { useState } from 'react'
import { Botao, CampoAreaTexto, useAviso } from '@/app/ui'
import {
  AVISO_DO_EMAIL,
  type EntradaDoEmailDoFormulario,
  emailDoFormulario,
} from '@/domain/orcamento/emailDoFormulario'
import { copiarTexto } from './formulario/useGravarOrcamento'
import { botaoDaSaidaVisivel, criarSaida } from './saidaDoOrcamento'

interface Props {
  /** Montada na hora do clique: o texto sempre reflete o orçamento como está na tela (`recalcular`: depois de salvar). */
  entrada: (recalcular: boolean) => EntradaDoEmailDoFormulario
  /** Enquanto a configuração da empresa (chave Pix) carrega, o botão espera. */
  pronto: boolean
  /** Não falta nada para enviar. Decidido aqui dentro: o componente fica montado durante o clique (salvar antes). */
  visivel: boolean
  /** T-136: o orçamento é novo ou tem alteração não gravada; o clique salva antes (o texto traz o número). */
  precisaSalvar: boolean
  /** Salva sem fechar a janela; devolve se gravou (se não, a tela já mostra o motivo e o texto não abre). */
  salvarAntes: () => Promise<boolean>
  /** Gravando (por este ou por outro botão): o clique espera. */
  gravando: boolean
}

/**
 * Botão "Orçamento e-mail" (N-18): mostra o texto pronto do e-mail numa caixa para copiar. O texto e os
 * bloqueios vêm do domínio (`emailDoFormulario`); aqui só se mostra e se copia.
 */
export function EmailDoOrcamento({ entrada, pronto, visivel, precisaSalvar, salvarAntes, gravando }: Props) {
  const { avisar } = useAviso()
  const [saida] = useState(criarSaida)
  const [aberto, setAberto] = useState(false)
  const [abrindo, setAbrindo] = useState(false)
  const [texto, setTexto] = useState('')
  const [avisos, setAvisos] = useState<string[]>([])
  const [bloqueio, setBloqueio] = useState<string | null>(null)

  async function abrir() {
    if (aberto) {
      setAberto(false)
      return
    }
    if (abrindo) return
    setAbrindo(true)
    try {
      await saida.executar({
        precisaSalvar,
        salvarAntes,
        montar: entrada,
        gerar: (e) => {
          const r = emailDoFormulario(e)
          if (r.ok) {
            setBloqueio(null)
            setTexto(r.texto)
            setAvisos(r.avisos.map((a) => AVISO_DO_EMAIL[a]))
          } else setBloqueio(r.motivo)
          setAberto(true)
        },
      })
    } finally {
      setAbrindo(false)
    }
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
      {botaoDaSaidaVisivel({ podeGerar: visivel, emAndamento: abrindo || aberto }) && (
        <Botao disabled={!pronto || gravando} onClick={() => void abrir()}>
          Orçamento e-mail
        </Botao>
      )}
    </>
  )
}
