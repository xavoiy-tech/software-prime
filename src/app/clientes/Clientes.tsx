import { useMemo, useState } from 'react'
import { Navigate } from 'react-router'
import { falhouAoCarregar } from '@/app/orcamentos/formulario/carregamento'
import {
  Botao,
  CaixaMarcar,
  CampoTexto,
  Carregando,
  type Coluna,
  Etiqueta,
  FalhaAoCarregar,
  Tabela,
  useAviso,
} from '@/app/ui'
import {
  type ClienteCadastro,
  filtrarClientes,
  followUpAFazer,
  ROTULO_DOCUMENTO_FISCAL,
  ROTULO_TIPO_CLIENTE,
  resumoTabelaPrecos,
  situacaoFollowUp,
  textoCondicao,
  textoFollowUp,
} from '@/domain/clientes'
import { emAbertoPorCliente, textoEmAberto } from '@/domain/clientesEmAberto'
import { hoje } from '@/domain/diasUteis'
import { formatarDecimalBR } from '@/domain/dinheiro'
import { pagamentosDoJob } from '@/domain/financeiro-leitura'
import { formatarData } from '@/domain/formato'
import { useAuth } from '@/lib/auth'
import {
  mensagemDeErroCliente,
  useClientes,
  useCondicoesPagamento,
  useFollowUpHoje,
  useFormasPagamento,
} from '@/lib/clientes'
import { usePessoas } from '@/lib/equipe'
import { useJobsDoFinanceiro } from '@/lib/financeiro'
import { JanelaCliente } from './JanelaCliente'

type Visao = 'todos' | 'pendentes' | 'followup' | 'desativados'

/**
 * Aba Clientes: coordenação, comercial e financeiro veem e editam (a RLS garante no banco). Os demais
 * perfis são devolvidos ao início.
 */
export function Clientes() {
  const { pessoa } = useAuth()
  const permitido =
    pessoa?.perfil === 'coordenacao' || pessoa?.perfil === 'comercial' || pessoa?.perfil === 'financeiro'
  const clientes = useClientes()
  const condicoes = useCondicoesPagamento()
  const formas = useFormasPagamento()
  const pessoas = usePessoas()
  const fiz = useFollowUpHoje()
  const jobsFinanceiro = useJobsDoFinanceiro()
  const { avisar, avisarErro } = useAviso()
  const [busca, setBusca] = useState('')
  const [visao, setVisao] = useState<Visao>('todos')
  const [ordenar, setOrdenar] = useState(false)
  // undefined = fechada; null = novo cliente
  const [aberto, setAberto] = useState<ClienteCadastro | null | undefined>(undefined)

  const diaDeHoje = hoje()
  const todos = clientes.data
  const nomeDe = useMemo(() => new Map((pessoas.data ?? []).map((p) => [p.id, p.nome])), [pessoas.data])
  const nomeForma = useMemo(() => new Map((formas.data ?? []).map((f) => [f.codigo, f.nome])), [formas.data])

  const ativos = useMemo(() => (todos ?? []).filter((c) => c.ativo), [todos])
  const qtdPendentes = ativos.filter((c) => c.pendente).length
  const qtdFollowUp = ativos.filter((c) => followUpAFazer(c.followUpUltimo, c.followUpDias, diaDeHoje)).length
  const qtdDesativados = (todos?.length ?? 0) - ativos.length

  const lista = useMemo(
    () =>
      filtrarClientes(
        todos ?? [],
        {
          busca,
          pendentes: visao === 'pendentes',
          followUp: visao === 'followup',
          // com o filtro de follow-up a lista já vem pela data, como o protótipo
          ordenarPorFollowUp: ordenar || visao === 'followup',
          ativos: visao !== 'desativados',
        },
        diaDeHoje,
      ),
    [todos, busca, visao, ordenar, diaDeHoje],
  )

  // Em aberto por cliente: só os recebimentos em vigor. Job com dado inválido fica fora da soma, sem derrubar a lista.
  const emAberto = useMemo(
    () =>
      jobsFinanceiro.jobs &&
      emAbertoPorCliente(
        jobsFinanceiro.jobs.flatMap(({ entrada }) => {
          try {
            return [
              {
                clienteId: entrada.clienteId,
                ativo: entrada.ativo,
                total: entrada.total,
                recebimentos: pagamentosDoJob(entrada.recebimentos),
              },
            ]
          } catch {
            return []
          }
        }),
      ),
    [jobsFinanceiro.jobs],
  )

  if (pessoa && !permitido) return <Navigate to="/" replace />
  const consultas = [clientes, condicoes, formas, pessoas]
  // Só a falta do dado tira a tela (e a janela de cadastro junto); releitura que falha vira aviso (T-131).
  if (falhouAoCarregar(consultas)) return <FalhaAoCarregar mensagem="Não foi possível carregar os clientes." />
  if (!todos || !condicoes.data || !formas.data || !pessoas.data) return <Carregando />

  async function fizHoje(c: ClienteCadastro) {
    try {
      await fiz.mutateAsync(c.id)
      avisar('Follow-up registrado')
    } catch (erro) {
      avisarErro(mensagemDeErroCliente(erro))
    }
  }

  const colunas: Coluna<ClienteCadastro>[] = [
    {
      id: 'cliente',
      titulo: 'Cliente',
      celula: (c) => (
        <>
          <b>{c.nome}</b>
          {c.pendente && (
            <>
              {' '}
              <Etiqueta tom="alerta">Cadastro pendente</Etiqueta>
            </>
          )}
          {!c.ativo && visao !== 'desativados' && (
            <>
              {' '}
              <Etiqueta tom="mudo">desativado</Etiqueta>
            </>
          )}
          <span className="nota-celula">
            <span className="linha-celula">
              {ROTULO_TIPO_CLIENTE[c.tipo]}
              {c.solicitantes.length > 0 && ` · ${c.solicitantes.map((s) => s.nome).join(', ')}`}
            </span>
            <span className="linha-celula">Atendido por: {(c.atendenteId && nomeDe.get(c.atendenteId)) || '—'}</span>
          </span>
        </>
      ),
    },
    {
      id: 'preco',
      titulo: 'Preço',
      celula: (c) => (
        <span className="nota-celula">
          {resumoTabelaPrecos(c.precos, c.moeda).map((linha) => (
            <span key={linha} className="linha-celula">
              {linha}
            </span>
          ))}
          <span className="linha-celula">
            {c.urgenciaPct > 0
              ? `urgência +${formatarDecimalBR(c.urgenciaPct, 2, { minimoCasas: 0 })}%`
              : 'sem taxa de urgência'}
          </span>
        </span>
      ),
    },
    {
      id: 'pagamento',
      titulo: 'Pagamento',
      celula: (c) => {
        const condicao = textoCondicao(
          { codigo: c.condicaoPagamento, dias: c.condicaoDias, texto: c.condicaoTexto },
          condicoes.data,
        )
        const forma = c.formaPagamento ? (nomeForma.get(c.formaPagamento) ?? c.formaPagamento) : ''
        return (
          <span className="nota-celula">
            <span className="linha-celula">{condicao || '—'}</span>
            {forma && <span className="linha-celula">{forma}</span>}
            {c.documentoFiscal !== 'nf' && (
              <span className="linha-celula">{ROTULO_DOCUMENTO_FISCAL[c.documentoFiscal]}</span>
            )}
          </span>
        )
      },
    },
    {
      id: 'followup',
      titulo: 'Follow-up',
      celula: (c) => {
        const s = situacaoFollowUp(c.followUpUltimo, c.followUpDias, diaDeHoje)
        return (
          <span className="nota-celula">
            {s.tipo === 'sem-registro' ? (
              <span className="linha-celula">sem registro</span>
            ) : (
              <>
                <span className="linha-celula">último: {formatarData(c.followUpUltimo)}</span>
                <span className="linha-celula">
                  próximo: {formatarData(s.proximo)} ·{' '}
                  {s.tipo === 'futuro' ? (
                    textoFollowUp(s)
                  ) : (
                    <Etiqueta tom={s.tipo === 'em-breve' ? 'alerta' : 'atraso'}>{textoFollowUp(s)}</Etiqueta>
                  )}
                </span>
              </>
            )}
            {c.ativo && (
              <Botao tamanho="linha" onClick={() => fizHoje(c)} disabled={fiz.isPending}>
                Fiz hoje
              </Botao>
            )}
          </span>
        )
      },
    },
    {
      id: 'em-aberto',
      titulo: 'Em aberto',
      numerica: true,
      celula: (c) => {
        if (!emAberto) return null
        const dele = emAberto.get(c.id)
        return (
          <>
            {textoEmAberto(dele?.emAberto)}
            {dele && dele.comErro > 0 && (
              <>
                {' '}
                <Etiqueta tom="alerta">conferir job</Etiqueta>
              </>
            )}
          </>
        )
      },
    },
  ]

  const chips: Array<{ valor: Visao; rotulo: string }> = [
    { valor: 'todos', rotulo: 'Todos' },
    { valor: 'pendentes', rotulo: `Cadastro pendente (${qtdPendentes})` },
    { valor: 'followup', rotulo: `Follow-up a fazer (${qtdFollowUp})` },
    ...(qtdDesativados > 0 ? [{ valor: 'desativados' as const, rotulo: `Desativados (${qtdDesativados})` }] : []),
  ]

  const vazio = todos.length ? 'Nenhum cliente encontrado.' : 'Nenhum cliente cadastrado ainda.'

  return (
    <>
      <div className="cabecalho-tela">
        <h1>Clientes</h1>
        <Botao variante="primario" onClick={() => setAberto(null)}>
          + Novo cliente
        </Botao>
      </div>

      {consultas.some((c) => c.isError) && (
        <p className="erro" role="alert">
          Não foi possível atualizar os clientes.
        </p>
      )}

      <div className="filtros">
        <CampoTexto rotulo="Buscar" tipo="text" value={busca} onChange={(e) => setBusca(e.target.value)} />
        <fieldset className="filtros-etiquetas">
          <legend className="so-leitor">Mostrar</legend>
          {chips.map((o) => (
            <Botao
              key={o.valor}
              tamanho="pequeno"
              variante={visao === o.valor ? 'primario' : 'neutro'}
              aria-pressed={visao === o.valor}
              onClick={() => setVisao(o.valor)}
            >
              {o.rotulo}
            </Botao>
          ))}
        </fieldset>
        <CaixaMarcar
          rotulo="Ordenar pelo próximo follow-up"
          checked={ordenar}
          onChange={(e) => setOrdenar(e.target.checked)}
        />
        <span className="nota">{lista.length} cliente(s)</span>
      </div>

      <section className="card bloco">
        <Tabela
          colunas={colunas}
          linhas={lista}
          chave={(c) => c.id}
          aoClicarLinha={(c) => setAberto(c)}
          vazio={vazio}
        />
      </section>

      {aberto !== undefined && (
        <JanelaCliente
          // reabre limpa a cada cadastro (o formulário nasce do que está gravado)
          key={aberto?.id ?? 'novo'}
          cliente={aberto}
          aoFechar={() => setAberto(undefined)}
        />
      )}
    </>
  )
}
