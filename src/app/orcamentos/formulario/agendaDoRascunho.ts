/**
 * Agenda da gravação do rascunho (T-54, R31): grava cerca de 0,7 s depois da última mudança e, ao fechar a janela
 * com uma gravação pendente, grava na hora (protótipo l. 1895), para a última tecla não se perder.
 */
export interface AgendaDoRascunho<T> {
  /** Troca a gravação pendente por esta (a anterior, ainda não gravada, é descartada). */
  agendar: (chave: string, valor: T) => void
  /** Esquece a gravação pendente (depois de salvar ou reservar). */
  cancelar: () => void
  /** Grava já a pendente, se houver (ao fechar a janela). */
  descarregar: () => void
}

export function criarAgendaDoRascunho<T>(
  gravar: (chave: string, valor: T) => void,
  esperaMs: number,
): AgendaDoRascunho<T> {
  let pendente: { chave: string; valor: T } | null = null
  let timer: ReturnType<typeof setTimeout> | null = null

  const parar = () => {
    if (timer !== null) clearTimeout(timer)
    timer = null
  }
  const gravarPendente = () => {
    parar()
    const p = pendente
    pendente = null
    if (p) gravar(p.chave, p.valor)
  }

  return {
    agendar(chave, valor) {
      parar()
      pendente = { chave, valor }
      timer = setTimeout(gravarPendente, esperaMs)
    },
    cancelar() {
      parar()
      pendente = null
    },
    descarregar: gravarPendente,
  }
}
