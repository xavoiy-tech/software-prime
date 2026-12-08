import { useState } from 'react'
import { useNavigate } from 'react-router'
import { Botao, Etiqueta, Janela } from '@/app/ui'
import { contarNaoLidos, explicacaoDaLista, frasePorAviso, haQuantoTempo, rotuloContador } from '@/domain/avisos'
import { avisoLevaAosServicos } from '@/domain/job/meusServicos'
import type { PessoaLogada } from '@/lib/auth'
import { useAvisos, useAvisosEmTempoReal, useContadorAvisos, useMarcarLidos } from '@/lib/avisos'

/**
 * Sino da barra de cima: mostra quantos avisos novos há e abre a lista (protótipo `updBell` e `avisosForm`).
 * `verComo`: a pessoa é a vista no "Ver como" (T-102): o número sai da lista dela e nada é marcado como lido.
 */
export function Sino({ pessoa, verComo = false }: { pessoa: PessoaLogada; verComo?: boolean }) {
  const [aberta, setAberta] = useState(false)
  useAvisosEmTempoReal(pessoa.id)
  const contador = useContadorAvisos(pessoa.id, !verComo)
  const listaVista = useAvisos(pessoa.id, verComo, true)
  const novos = verComo ? contarNaoLidos(listaVista.data ?? []) : (contador.data ?? 0)
  const rotulo = rotuloContador(novos)

  return (
    <>
      <button
        type="button"
        className="sino"
        onClick={() => setAberta(true)}
        aria-label={novos > 0 ? `Avisos: ${novos} ${novos === 1 ? 'novo' : 'novos'}` : 'Avisos'}
        title="Avisos"
      >
        <svg
          viewBox="0 0 24 24"
          width="20"
          height="20"
          aria-hidden="true"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
        >
          <path d="M6 9a6 6 0 1 1 12 0c0 6 2 7.5 2 7.5H4S6 15 6 9Z" strokeLinejoin="round" />
          <path d="M10 20a2 2 0 0 0 4 0" strokeLinecap="round" />
        </svg>
        {rotulo && <span className="sino-n">{rotulo}</span>}
      </button>
      {aberta && <ListaAvisos pessoa={pessoa} novos={novos} verComo={verComo} aoFechar={() => setAberta(false)} />}
    </>
  )
}

function ListaAvisos({
  pessoa,
  novos,
  verComo,
  aoFechar,
}: {
  pessoa: PessoaLogada
  novos: number
  verComo: boolean
  aoFechar: () => void
}) {
  const avisos = useAvisos(pessoa.id, true, verComo)
  const marcar = useMarcarLidos(pessoa.id)
  const navegar = useNavigate()
  const lista = avisos.data ?? []
  const agora = new Date()
  const ocultarValor = pessoa.perfil === 'executor'

  return (
    <Janela aberta aoFechar={aoFechar} titulo="Avisos">
      <p className="nota">{explicacaoDaLista(pessoa.perfil)}</p>
      {avisos.isPending ? (
        <p className="nota">Carregando os avisos…</p>
      ) : avisos.isError ? (
        <p className="erro" role="alert">
          Não foi possível carregar os avisos. Tente de novo em instantes.
        </p>
      ) : lista.length === 0 ? (
        <p className="vazio">Nenhum aviso ainda.</p>
      ) : (
        <ul className="avisos-lista">
          {lista.map((a) => {
            const f = frasePorAviso(a, { ocultarValor })
            const novo = !a.lidoEm
            return (
              <li key={a.id} className={novo ? 'aviso-item novo' : 'aviso-item'}>
                <div className="aviso-texto">
                  <b>{f.titulo}</b>
                  {f.corpo && (
                    <>
                      {f.titulo ? ' ' : ''}
                      <span className={f.tom === 'normal' ? undefined : `aviso-${f.tom}`}>{f.corpo}</span>
                    </>
                  )}
                  <br />
                  <span className="nota">
                    {[haQuantoTempo(a.criadoEm, agora), f.apoio].filter(Boolean).join(' · ')}
                  </span>
                  {f.precisaAlocar && (
                    <>
                      {' '}
                      <Etiqueta tom="atraso">alocar próximo</Etiqueta>
                    </>
                  )}
                </div>
                {avisoLevaAosServicos(a.tipo, pessoa) && (
                  <Botao
                    tamanho="pequeno"
                    onClick={() => {
                      // No "Ver como" o "Ver" só navega: nada é marcado como lido.
                      if (novo && !verComo) marcar.mutate([a.id])
                      aoFechar()
                      navegar('/executores')
                    }}
                  >
                    Ver
                  </Botao>
                )}
                {!novo ? (
                  <span className="nota">lido</span>
                ) : (
                  !verComo && (
                    <Botao tamanho="pequeno" disabled={marcar.isPending} onClick={() => marcar.mutate([a.id])}>
                      Marcar como lido
                    </Botao>
                  )
                )}
              </li>
            )
          })}
        </ul>
      )}
      {marcar.isError && (
        <p className="erro" role="alert">
          Não foi possível marcar como lido. Tente de novo.
        </p>
      )}
      {!verComo && (
        <div className="acoes">
          <Botao
            disabled={(contarNaoLidos(lista) === 0 && novos === 0) || marcar.isPending}
            onClick={() => marcar.mutate(undefined)}
          >
            Marcar todos como lidos
          </Botao>
        </div>
      )}
    </Janela>
  )
}
