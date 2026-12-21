import type { ReactNode } from 'react'

// Ícones da barra lateral (T-134): SVG em linha, no mesmo estilo do sino. Ficam no app, não no domínio.
// Rota sem ícone próprio (tela nova) usa o genérico, sem precisar mexer aqui.

function Svg({ children }: { children: ReactNode }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="20"
      height="20"
      aria-hidden="true"
      focusable="false"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {children}
    </svg>
  )
}

const POR_ROTA: Record<string, ReactNode> = {
  '/': (
    <>
      <path d="M3 11.5 12 4l9 7.5" />
      <path d="M5.5 10v10h13V10" />
    </>
  ),
  '/orcamentos': (
    <>
      <path d="M6 3h8l4 4v14H6z" />
      <path d="M9 12h6M9 16h6" />
    </>
  ),
  '/jobs': (
    <>
      <rect x="3" y="7" width="18" height="13" rx="2" />
      <path d="M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2M3 13h18" />
    </>
  ),
  '/calendario': (
    <>
      <rect x="3.5" y="5" width="17" height="15" rx="2" />
      <path d="M3.5 10h17M8 3v4M16 3v4" />
    </>
  ),
  '/executores': (
    <>
      <circle cx="12" cy="8" r="3.5" />
      <path d="M5 20a7 7 0 0 1 14 0" />
    </>
  ),
  '/externos': (
    <>
      <circle cx="9" cy="8" r="3" />
      <path d="M3 19a6 6 0 0 1 12 0M16 5.5a3 3 0 0 1 0 5.5M18 14.5A6 6 0 0 1 21 19" />
    </>
  ),
  '/arquivo': (
    <>
      <rect x="3" y="4" width="18" height="4" rx="1" />
      <path d="M5 8v11h14V8M10 12h4" />
    </>
  ),
  '/clientes': (
    <>
      <rect x="4" y="3.5" width="14" height="17" rx="2" />
      <circle cx="11" cy="10" r="2.5" />
      <path d="M7 17a4 4 0 0 1 8 0M20 8v3M20 14v2" />
    </>
  ),
  '/exportar': (
    <>
      <path d="M12 4v11M7.5 10.5 12 15l4.5-4.5" />
      <path d="M5 19h14" />
    </>
  ),
  '/configuracoes': (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1" />
    </>
  ),
  '/financeiro': (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M14.5 9.2c-.5-.8-1.4-1.2-2.5-1.2-1.4 0-2.5.7-2.5 1.8 0 2.7 5 1.3 5 4 0 1.1-1.1 1.9-2.5 1.9-1.1 0-2.1-.5-2.6-1.4M12 6.5V8m0 8v1.5" />
    </>
  ),
}

const GENERICO = (
  <>
    <rect x="4" y="4" width="16" height="16" rx="3" />
    <path d="M9 9h6M9 13h6" />
  </>
)

/** Ícone da tela pela rota (item de rota desconhecida recebe o genérico). */
export function IconeDoMenu({ rota }: { rota: string }) {
  return <Svg>{POR_ROTA[rota] ?? GENERICO}</Svg>
}

export function IconeAcessos() {
  return (
    <Svg>
      <rect x="5" y="11" width="14" height="9" rx="2" />
      <path d="M8 11V8a4 4 0 0 1 8 0v3" />
    </Svg>
  )
}

/** Chave: "Trocar minha senha" (T-152 C4). */
export function IconeSenha() {
  return (
    <Svg>
      <circle cx="8" cy="15" r="4" />
      <path d="M11 12l8-8M16 7l2.5 2.5M14 9l2 2" />
    </Svg>
  )
}

/** Envelope: "Meu e-mail de recuperação" (T-182). */
export function IconeEmail() {
  return (
    <Svg>
      <rect x="4" y="6" width="16" height="12" rx="2" />
      <path d="M4 8l8 5 8-5" />
    </Svg>
  )
}

export function IconeSair() {
  return (
    <Svg>
      <path d="M10 4H5v16h5M14 8l4 4-4 4M18 12H9" />
    </Svg>
  )
}

export function IconeMenu() {
  return (
    <Svg>
      <path d="M4 7h16M4 12h16M4 17h16" />
    </Svg>
  )
}

export function IconeFechar() {
  return (
    <Svg>
      <path d="M6 6l12 12M18 6 6 18" />
    </Svg>
  )
}

/** Setas para recolher (esquerda) e expandir (direita) a barra. */
export function IconeRecolher({ recolhida }: { recolhida: boolean }) {
  return (
    <Svg>
      <path d={recolhida ? 'M9 6l6 6-6 6' : 'M15 6l-6 6 6 6'} />
    </Svg>
  )
}

export function IconeSeta({ aberta }: { aberta: boolean }) {
  return (
    <Svg>
      <path d={aberta ? 'M6 14l6-6 6 6' : 'M6 10l6 6 6-6'} />
    </Svg>
  )
}
