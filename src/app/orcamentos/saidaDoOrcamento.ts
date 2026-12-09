/**
 * T-136: o passo a passo de "Orçamento Word", "Orçamento PDF" e "Orçamento e-mail": salvar antes (sem fechar a
 * janela) quando o orçamento é novo ou tem alteração não gravada, montar a saída DEPOIS disso (com o número e os
 * cadastros reais do que foi gravado) e gerar. Um clique por vez: o segundo, enquanto o primeiro não terminou, não
 * faz nada (não salva nem gera duas vezes, não gasta dois números).
 */

export type ResultadoDaSaida<R> =
  | { tipo: 'ocupado' }
  /** Salvar falhou ou faltou algo: a tela já mostra o motivo; nada foi gerado. */
  | { tipo: 'nao-gravou' }
  | { tipo: 'feito'; valor: R }

export interface PassosDaSaida<E, R> {
  precisaSalvar: boolean
  /** Salva sem fechar a janela; devolve se gravou. */
  salvarAntes: () => Promise<boolean>
  /** `recalcular`: o orçamento acabou de ser gravado, então o cálculo da última tela desenhada está velho. */
  montar: (recalcular: boolean) => E
  gerar: (entrada: E) => Promise<R> | R
}

export function criarSaida() {
  let ocupado = false
  return {
    async executar<E, R>(p: PassosDaSaida<E, R>): Promise<ResultadoDaSaida<R>> {
      if (ocupado) return { tipo: 'ocupado' }
      ocupado = true
      try {
        if (p.precisaSalvar && !(await p.salvarAntes())) return { tipo: 'nao-gravou' }
        const entrada = p.montar(p.precisaSalvar)
        return { tipo: 'feito', valor: await p.gerar(entrada) }
      } finally {
        ocupado = false
      }
    },
  }
}

/**
 * O botão da saída fica na tela enquanto ela pode ser gerada e também enquanto o clique está em andamento: ao salvar
 * um cliente ou solicitante novo, a lista da tela fica velha por um instante e o orçamento parece incompleto; sem
 * isto o botão sumiria no meio do clique e o resultado se perderia (T-136).
 */
export function botaoDaSaidaVisivel(p: { podeGerar: boolean; emAndamento: boolean }): boolean {
  return p.podeGerar || p.emAndamento
}
