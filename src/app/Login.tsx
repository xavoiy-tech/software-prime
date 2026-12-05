import { useState, type FormEvent } from 'react'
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
        <label>
          Usuário
          <input
            autoComplete="username"
            autoFocus
            value={usuario}
            onChange={(e) => setUsuario(e.target.value)}
            required
          />
        </label>
        <label>
          Senha
          <input
            type="password"
            autoComplete="current-password"
            value={senha}
            onChange={(e) => setSenha(e.target.value)}
            required
          />
        </label>
        {erro && <p className="erro">{erro}</p>}
        <button type="submit" className="btn primario" disabled={enviando}>
          Entrar
        </button>
      </form>
    </main>
  )
}
