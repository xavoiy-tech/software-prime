import { type FormEvent, useState } from 'react'
import { Botao, CampoTexto } from '@/app/ui'
import { useAuth } from '@/lib/auth'

export function Login() {
  const { entrar } = useAuth()
  const [usuario, setUsuario] = useState('')
  const [senha, setSenha] = useState('')
  const [erro, setErro] = useState<string | null>(null)
  const [enviando, setEnviando] = useState(false)

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    setEnviando(true)
    setErro(await entrar(usuario, senha))
    setEnviando(false)
  }

  return (
    <main className="login">
      <form className="card login-card" onSubmit={onSubmit}>
        <img src="/logo.png" alt="Prime Translations" className="login-logo" />
        <CampoTexto
          rotulo="Usuário"
          autoComplete="username"
          autoFocus
          value={usuario}
          onChange={(e) => setUsuario(e.target.value)}
          required
        />
        <CampoTexto
          rotulo="Senha"
          tipo="password"
          autoComplete="current-password"
          value={senha}
          onChange={(e) => setSenha(e.target.value)}
          required
        />
        {erro && <p className="erro">{erro}</p>}
        <Botao type="submit" variante="primario" disabled={enviando}>
          Entrar
        </Botao>
      </form>
    </main>
  )
}
