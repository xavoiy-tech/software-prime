import type { ButtonHTMLAttributes } from 'react'

export interface BotaoProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** Neutro (padrão), primário (ação principal), perigo (excluir, arquivar) ou ok (avançar o job: liberar). */
  variante?: 'neutro' | 'primario' | 'perigo' | 'ok'
  /** `linha`: dentro de linha de tabela, com o formato e o tamanho de uma etiqueta (docs/09 Princípio 5). */
  tamanho?: 'normal' | 'pequeno' | 'linha'
}

/** Botão com texto curto ("Salvar"). Ações são sempre botões; status nunca é. */
export function Botao({ variante = 'neutro', tamanho = 'normal', type = 'button', className, ...resto }: BotaoProps) {
  const classes = ['btn', variante !== 'neutro' && variante, tamanho !== 'normal' && tamanho, className]
  return <button type={type} className={classes.filter(Boolean).join(' ')} {...resto} />
}
