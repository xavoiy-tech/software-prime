// Ordem em que as janelas (fichas) foram abertas, para saber qual está no topo. A ordem delas no documento não serve:
// uma janela aberta depois pode vir antes no documento, e só a do topo recebe clique (as outras ficam inertes).

const abertas: HTMLDialogElement[] = []

/** Chamado pela `Janela` logo depois de abrir. */
export function registrarJanelaAberta(janela: HTMLDialogElement): void {
  const i = abertas.indexOf(janela)
  if (i >= 0) abertas.splice(i, 1)
  abertas.push(janela)
}

/** A janela do topo: a última aberta que ainda está aberta e na página. Nenhuma janela aberta: `null`. */
export function janelaDoTopo(): HTMLDialogElement | null {
  for (let i = abertas.length - 1; i >= 0; i--) {
    const j = abertas[i]
    if (j?.open && j.isConnected) return j
    // fechada ou removida da página: sai da lista
    abertas.splice(i, 1)
  }
  return null
}
