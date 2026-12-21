import { type FormEvent, useState } from 'react'
import { Botao, CampoTexto, GradeFormulario, Janela, useAviso } from '@/app/ui'
import { normalizarEmail, validarEmail } from '@/domain/logins'
import { type PessoaAcesso, useAcaoLogin } from '@/lib/logins'

export type ModoFormAdmin = 'tornar_admin' | 'tirar_admin' | 'email'

interface Props {
  modo: ModoFormAdmin
  pessoa: PessoaAcesso
  aoFechar: () => void
}

const TITULO: Record<ModoFormAdmin, string> = {
  tornar_admin: 'Tornar admin',
  tirar_admin: 'Tirar admin',
  email: 'E-mail de recuperação',
}

const SUCESSO: Record<ModoFormAdmin, string> = {
  tornar_admin: 'Marca de admin colocada',
  tirar_admin: 'Marca de admin retirada',
  email: 'E-mail de recuperação salvo',
}

/**
 * Ações do admin em Acessos (T-182, Parte 1): tornar admin, tirar a marca e mudar o e-mail de recuperação de outra
 * pessoa. Os botões só aparecem para admin (`acoesDeAdmin`); quem garante é a Edge Function `logins` e o banco.
 */
export function FormAdmin({ modo, pessoa, aoFechar }: Props) {
  const { avisar } = useAviso()
  const acao = useAcaoLogin()
  const [email, setEmail] = useState(pessoa.email_login ?? '')
  const [erroEmail, setErroEmail] = useState<string | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState(false)

  async function enviar(e: FormEvent) {
    e.preventDefault()
    setErro(null)
    if (modo === 'email') {
      const erroValidacao = validarEmail(email)
      setErroEmail(erroValidacao)
      if (erroValidacao) return
    }

    setOcupado(true)
    const falha =
      modo === 'email'
        ? await acao({ acao: 'definir_email', pessoa_id: pessoa.id, email: normalizarEmail(email) })
        : await acao({ acao: 'definir_admin', pessoa_id: pessoa.id, admin: modo === 'tornar_admin' })
    setOcupado(false)
    if (falha) {
      setErro(falha)
      return
    }
    avisar(SUCESSO[modo])
    aoFechar()
  }

  return (
    <Janela aberta aoFechar={aoFechar} titulo={`${TITULO[modo]} · ${pessoa.nome}`}>
      <form className="ficha" onSubmit={enviar} noValidate autoComplete="off">
        {modo === 'email' ? (
          <GradeFormulario>
            <CampoTexto
              rotulo="E-mail de recuperação"
              tipo="email"
              largura="dupla"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              erro={erroEmail}
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              required
              autoFocus
            />
          </GradeFormulario>
        ) : (
          <p>
            {modo === 'tornar_admin' ? `Tornar ${pessoa.nome} admin?` : `Tirar a marca de admin de ${pessoa.nome}?`}
          </p>
        )}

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
          <Botao variante={modo === 'tirar_admin' ? 'perigo' : 'primario'} type="submit" disabled={ocupado}>
            {modo === 'email' ? 'Salvar' : TITULO[modo]}
          </Botao>
        </div>
      </form>
    </Janela>
  )
}
