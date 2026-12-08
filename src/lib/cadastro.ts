// Leitura do cadastro de quem entrou (T-133). Fora do React para poder ser testada.
// "Sem acesso" só vale quando o banco respondeu; falha de conexão é outra coisa e tenta de novo sozinha.
import { registrarErro } from './erros'

/** `lido` com `pessoa: null` é a resposta do banco: o acesso não está ativo. */
export type Cadastro<P> = { estado: 'carregando' } | { estado: 'falhou' } | { estado: 'lido'; pessoa: P | null }

/** Pausas entre as tentativas automáticas, em milissegundos; a última se repete. */
export const PAUSAS = [3_000, 6_000, 12_000, 30_000]

interface Opcoes<P> {
  ler: () => PromiseLike<{ data: P | null; error: unknown }>
  /** O cadastro deste login já foi lido antes: falha de releitura é ignorada (T-130). */
  jaLido: boolean
  aoLer: (pessoa: P | null) => void
  aoFalhar: () => void
}

export function acompanharCadastro<P>({ ler, jaLido, aoLer, aoFalhar }: Opcoes<P>) {
  let lido = jaLido
  let parado = false
  let falhas = 0
  let proxima: ReturnType<typeof setTimeout> | undefined

  function falhou() {
    if (parado || lido) return
    aoFalhar()
    clearTimeout(proxima)
    proxima = setTimeout(reler, PAUSAS[Math.min(falhas, PAUSAS.length - 1)])
    falhas += 1
  }

  function reler() {
    clearTimeout(proxima)
    ler().then(({ data, error }) => {
      if (parado) return
      if (error) {
        registrarErro(error, 'leitura')
        return falhou()
      }
      lido = true
      clearTimeout(proxima)
      aoLer(data)
    }, falhou)
  }

  return {
    reler,
    parar() {
      parado = true
      clearTimeout(proxima)
    },
  }
}
