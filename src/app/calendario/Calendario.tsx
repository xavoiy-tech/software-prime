import { useQueryClient } from '@tanstack/react-query'
import { type ReactNode, useMemo, useState } from 'react'
import { Navigate } from 'react-router'
import { JanelaDoJob } from '@/app/jobs/JanelaDoJob'
import { ResumoDoJob } from '@/app/jobs/ResumoDoJob'
import { falhouAoCarregar } from '@/app/orcamentos/formulario/carregamento'
import { Botao } from '@/app/ui'
import {
  type EstadoCalendario,
  estadoInicial,
  type FiltroCalendario,
  filtrarItens,
  intervaloDoEstado,
  jobsParaCalendario,
  type ModoCalendario,
  montarItens,
  navegar,
  nomeDoMes,
  podeVerCalendario,
  type ResumoPeriodo,
  tituloMes,
  tituloSemana,
  trocarModo,
  verSemana,
  visaoDaSemana,
  visaoDoMes,
} from '@/domain/calendario'
import { hoje } from '@/domain/diasUteis'
import { formatarData } from '@/domain/formato'
import { useAuth } from '@/lib/auth'
import { CHAVE_JOBS_DO_CALENDARIO, useHoje, useJobsDoCalendario } from '@/lib/calendario'
import { useClientes } from '@/lib/clientes'
import { useCalendario } from '@/lib/feriados'
import { GradeDaSemana, GradeDoMes } from './Grade'

const MODOS: { valor: ModoCalendario; rotulo: string }[] = [
  { valor: 'mes', rotulo: 'Visualizar mês' },
  { valor: 'semana', rotulo: 'Visualizar semana' },
]

const FILTROS: { valor: FiltroCalendario; rotulo: string }[] = [
  { valor: 'todos', rotulo: 'Todos os jobs' },
  { valor: 'abertos', rotulo: 'Em andamento' },
]

interface Vista {
  estado: EstadoCalendario
  filtro: FiltroCalendario
}

/** Modo, período e filtro continuam ao sair da aba e voltar; recarregar a página zera (T-99 R16). */
let vistaLembrada: Vista | null = null

/**
 * Aba Calendário (T-99, N-67): os jobs no dia do prazo, no mês ou na semana, com as palavras. Só coordenação e
 * comercial. Todas as contas vêm de src/domain/calendario.ts. Clicar num job abre a janela do job (coordenação) ou o
 * resumo (comercial).
 */
export function Calendario() {
  const { pessoa } = useAuth()
  if (!pessoa || !podeVerCalendario(pessoa.perfil)) return <Navigate to="/" replace />
  return <Tela ehCoordenacao={pessoa.perfil === 'coordenacao'} />
}

function Tela({ ehCoordenacao }: { ehCoordenacao: boolean }) {
  const diaDeHoje = useHoje()
  const [vista, setVista] = useState<Vista>(() => vistaLembrada ?? { estado: estadoInicial(hoje()), filtro: 'todos' })
  const [aberto, setAberto] = useState<string | null>(null)
  const { estado, filtro } = vista
  const mudar = (nova: Partial<Vista>) => {
    vistaLembrada = { ...vista, ...nova }
    setVista(vistaLembrada)
  }

  const queryClient = useQueryClient()
  const fechar = () => {
    setAberto(null)
    void queryClient.invalidateQueries({ queryKey: CHAVE_JOBS_DO_CALENDARIO })
  }

  const { inicio, fim } = intervaloDoEstado(estado)
  const jobs = useJobsDoCalendario(inicio, fim)
  const clientes = useClientes()
  const feriados = useCalendario()

  const itens = useMemo(() => {
    if (!jobs.data || !clientes.data) return null
    const nome = new Map(clientes.data.map((c) => [c.id, c.nome]))
    const linhas = jobs.data.map((j) => ({ ...j, cliente: (j.clienteId && nome.get(j.clienteId)) || null }))
    // Sem o histórico das planilhas (T-99 R2).
    return montarItens(jobsParaCalendario(linhas), [])
  }, [jobs.data, clientes.data])

  const consultas = [jobs, clientes]
  const semOsDados = falhouAoCarregar(consultas)
  const semana = estado.modo === 'semana'

  let numeros: ReactNode = null
  let grade: ReactNode = null
  // Sem os feriados não há grade nem indicadores (T-13): a média por dia útil sairia errada.
  if (itens && feriados.calendario) {
    const filtrados = filtrarItens(itens, filtro)
    if (semana) {
      const visao = visaoDaSemana(filtrados, estado.segunda, diaDeHoje, feriados.calendario)
      numeros = (
        <Numeros
          resumo={visao.resumo}
          titulo="Palavras na semana"
          nota={`${visao.resumo.jobs} job(s) com prazo nesta semana`}
        />
      )
      grade = <GradeDaSemana visao={visao} aoAbrir={setAberto} />
    } else {
      const visao = visaoDoMes(filtrados, estado.mes, diaDeHoje, feriados.calendario)
      numeros = (
        <Numeros
          resumo={visao.resumo}
          titulo="Palavras no mês"
          nota={`${visao.resumo.jobs} job(s) com prazo em ${nomeDoMes(estado.mes)}`}
        />
      )
      grade = (
        <GradeDoMes
          visao={visao}
          aoAbrir={setAberto}
          aoVerSemana={(segunda) => mudar({ estado: verSemana(estado, segunda) })}
        />
      )
    }
  }

  return (
    <>
      <div className="cabecalho-tela">
        <h1>{semana ? tituloSemana(estado.segunda) : tituloMes(estado.mes)}</h1>
        <Botao
          tamanho="pequeno"
          aria-label={semana ? 'Semana anterior' : 'Mês anterior'}
          onClick={() => mudar({ estado: navegar(estado, -1, diaDeHoje) })}
        >
          ‹ Anterior
        </Botao>
        <Botao tamanho="pequeno" onClick={() => mudar({ estado: navegar(estado, 0, diaDeHoje) })}>
          Hoje
        </Botao>
        <Botao
          tamanho="pequeno"
          aria-label={semana ? 'Próxima semana' : 'Próximo mês'}
          onClick={() => mudar({ estado: navegar(estado, 1, diaDeHoje) })}
        >
          {semana ? 'Próxima ›' : 'Próximo ›'}
        </Botao>
      </div>

      {feriados.erro && (
        <p className="erro" role="alert">
          {feriados.erro}
        </p>
      )}
      {consultas.some((c) => c.isError) && (
        <p className="erro" role="alert">
          {semOsDados ? 'Não foi possível carregar os jobs.' : 'Não foi possível atualizar os jobs.'}
        </p>
      )}
      {numeros}
      {/* Fora das condições de carregamento: não somem ao trocar de período nem quando a leitura falha. */}
      <div className="filtros">
        <Escolha
          legenda="Visualização"
          opcoes={MODOS}
          atual={estado.modo}
          aoEscolher={(modo) => mudar({ estado: trocarModo(estado, modo, diaDeHoje) })}
        />
        <Escolha legenda="Mostrar" opcoes={FILTROS} atual={filtro} aoEscolher={(f) => mudar({ filtro: f })} />
        <span className="cal-legenda">
          <i className="ft">F</i>Prazo fatal · <i className="ft id">I</i>Prazo ideal
        </span>
      </div>
      {grade ?? (!semOsDados && !feriados.erro && <p className="nota">Carregando…</p>)}

      {/* Fora das condições de carregamento: uma releitura que falha não fecha a janela aberta. */}
      {aberto &&
        (ehCoordenacao ? (
          <JanelaDoJob jobId={aberto} aoFechar={fechar} />
        ) : (
          <ResumoDoJob jobId={aberto} aoFechar={fechar} />
        ))}
    </>
  )
}

function Escolha<T extends string>({
  legenda,
  opcoes,
  atual,
  aoEscolher,
}: {
  legenda: string
  opcoes: { valor: T; rotulo: string }[]
  atual: T
  aoEscolher: (valor: T) => void
}) {
  return (
    <fieldset className="filtros-etiquetas">
      <legend className="so-leitor">{legenda}</legend>
      {opcoes.map((o) => (
        <Botao
          key={o.valor}
          tamanho="pequeno"
          variante={atual === o.valor ? 'primario' : 'neutro'}
          aria-pressed={atual === o.valor}
          onClick={() => aoEscolher(o.valor)}
        >
          {o.rotulo}
        </Botao>
      ))}
    </fieldset>
  )
}

function Numeros({ resumo, titulo, nota }: { resumo: ResumoPeriodo; titulo: string; nota: string }) {
  const maior = resumo.diaMaisCarregado
  return (
    <section className="indicadores" aria-label="Palavras do período">
      <div className="indicador">
        <span className="indicador-titulo">{titulo}</span>
        <b className="indicador-valor">{resumo.palavras.toLocaleString('pt-BR')}</b>
        <small className="indicador-nota">{nota}</small>
      </div>
      <div className="indicador">
        <span className="indicador-titulo">Dia mais carregado</span>
        <b className="indicador-valor">{maior ? maior.palavras.toLocaleString('pt-BR') : '—'}</b>
        {maior && <small className="indicador-nota">{formatarData(maior.data)}</small>}
      </div>
      <div className="indicador">
        <span className="indicador-titulo">Média por dia útil</span>
        <b className="indicador-valor">{resumo.mediaPorDiaUtil.toLocaleString('pt-BR')}</b>
      </div>
    </section>
  )
}
