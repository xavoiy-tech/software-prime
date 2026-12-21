import { type FormEvent, useState } from 'react'
import { Botao, CaixaMarcar, CampoTexto, GradeFormulario, Janela, useAviso } from '@/app/ui'
import { MSG_SENHA_ATUAL_VAZIA, normalizarEmail, validarEmail } from '@/domain/logins'
import { useAuth } from '@/lib/auth'
import { useAcaoLogin } from '@/lib/logins'

/**
 * "Meu e-mail de recuperação" (T-182, Parte 1): qualquer pessoa com acesso vê e muda o e-mail para onde vai o link de
 * nova senha, confirmando com a senha atual (como "Trocar minha senha"). A Edge Function `logins` confere a senha no
 * servidor e muda só o do próprio login. Não aparece no "Ver como". A validação repete a do servidor.
 */
export function MeuEmailDeRecuperacao({ aoFechar }: { aoFechar: () => void }) {
  const { eu, relerCadastro } = useAuth()
  const { avisar } = useAviso()
  const acao = useAcaoLogin()
  const [email, setEmail] = useState(eu?.email_login ?? '')
  const [atual, setAtual] = useState('')
  const [mostrar, setMostrar] = useState(false)
  const [erroEmail, setErroEmail] = useState<string | null>(null)
  const [erroAtual, setErroAtual] = useState<string | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState(false)

  async function enviar(e: FormEvent) {
    e.preventDefault()
    setErro(null)
    const ee = validarEmail(email)
    const ea = atual === '' ? MSG_SENHA_ATUAL_VAZIA : null
    setErroEmail(ee)
    setErroAtual(ea)
    if (ee || ea) return

    setOcupado(true)
    const falha = await acao({ acao: 'meu_email', senha_atual: atual, email: normalizarEmail(email) })
    setOcupado(false)
    if (falha) {
      setErro(falha)
      return
    }
    setAtual('')
    relerCadastro()
    avisar('E-mail de recuperação salvo')
    aoFechar()
  }

  return (
    <Janela aberta aoFechar={aoFechar} titulo="Meu e-mail de recuperação">
      <form className="ficha" onSubmit={enviar} noValidate autoComplete="off">
        <GradeFormulario>
          <CampoTexto
            rotulo="E-mail de recuperação"
            tipo="email"
            largura="dupla"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            erro={erroEmail}
            autoComplete="email"
            autoCapitalize="none"
            spellCheck={false}
            required
            autoFocus
          />
          <CampoTexto
            rotulo="Senha atual"
            tipo={mostrar ? 'text' : 'password'}
            value={atual}
            onChange={(e) => setAtual(e.target.value)}
            erro={erroAtual}
            autoComplete="current-password"
            autoCapitalize="none"
            spellCheck={false}
            required
          />
          <CaixaMarcar rotulo="Mostrar" checked={mostrar} onChange={(e) => setMostrar(e.target.checked)} />
        </GradeFormulario>

        {erro && (
          <p className="erro" role="alert">
            {erro}
          </p>
        )}

        <div className="ficha-acoes">
          <span className="espaco" />
          <Botao onClick={aoFechar} disabled={ocupado}>
            Cancelar
          </Botao>
          <Botao variante="primario" type="submit" disabled={ocupado}>
            Salvar
          </Botao>
        </div>
      </form>
    </Janela>
  )
}
