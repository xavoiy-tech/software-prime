import { Component, type ReactNode } from 'react'
import { Botao } from './Botao'

// Falha ao desenhar vira aviso em vez de página em branco (T-10). O registro é feito pelo `createRoot` em main.tsx.

export class LimiteDeErro extends Component<{ children: ReactNode }, { falhou: boolean }> {
  state = { falhou: false }

  static getDerivedStateFromError() {
    return { falhou: true }
  }

  render() {
    if (!this.state.falhou) return this.props.children
    return (
      <section className="card" role="alert">
        <h1>Algo deu errado nesta tela.</h1>
        <p>Recarregue a página. Se continuar, avise a coordenação.</p>
        <Botao variante="primario" onClick={() => window.location.reload()}>
          Recarregar
        </Botao>
      </section>
    )
  }
}
