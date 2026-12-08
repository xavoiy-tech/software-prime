import { useMemo, useState } from 'react'
import { Navigate } from 'react-router'
import { falhouAoCarregar } from '@/app/orcamentos/formulario/carregamento'
import {
  Botao,
  CaixaMarcar,
  CampoSelecao,
  CampoTexto,
  Carregando,
  type Coluna,
  Etiqueta,
  FalhaAoCarregar,
  Tabela,
} from '@/app/ui'
import {
  CATEGORIAS_EXTERNO,
  type CategoriaExterno,
  filtrarExternos,
  idiomasDosPares,
  ordenarExternos,
  paresCurto,
  ROTULO_CATEGORIA,
  ROTULO_CATEGORIA_CURTO,
  siglasPorCodigo,
} from '@/domain/externos'
import { textoPagamento } from '@/domain/pagamentoFornecedor'
import { textoValores } from '@/domain/regrasCobranca'
import { useAuth } from '@/lib/auth'
import { useTiposEtapa } from '@/lib/equipe'
import { type ExternoCadastro, useExternos, useIdiomas } from '@/lib/externos'
import { JanelaExterno } from './JanelaExterno'

/**
 * Aba Externos: coordenação cadastra e edita; financeiro vê tudo, sem gravar. Os demais perfis são
 * devolvidos ao início (a RLS também nega a leitura dos valores e dos dados para pagamento).
 */
export function Externos() {
  const { pessoa } = useAuth()
  const permitido = pessoa?.perfil === 'coordenacao' || pessoa?.perfil === 'financeiro'
  const externos = useExternos(permitido)
  const idiomas = useIdiomas()
  const etapas = useTiposEtapa()
  const [busca, setBusca] = useState('')
  const [idioma, setIdioma] = useState('')
  const [categoria, setCategoria] = useState<CategoriaExterno | ''>('')
  const [mostrarDesativados, setMostrarDesativados] = useState(false)
  // undefined = fechada; null = novo executor
  const [aberto, setAberto] = useState<ExternoCadastro | null | undefined>(undefined)

  const siglas = useMemo(() => siglasPorCodigo(idiomas.data ?? []), [idiomas.data])
  const nomesEtapas = useMemo(
    () => Object.fromEntries((etapas.data ?? []).map((t) => [t.codigo, t.nome])),
    [etapas.data],
  )
  const todos = externos.data
  const nomeIdioma = useMemo(() => new Map((idiomas.data ?? []).map((i) => [i.codigo, i.nome])), [idiomas.data])

  const lista = useMemo(
    () =>
      ordenarExternos(
        filtrarExternos(
          (todos ?? []).filter((x) => mostrarDesativados || x.ativo),
          { busca, idioma, categoria },
        ),
      ),
    [todos, busca, idioma, categoria, mostrarDesativados],
  )
  const idiomasDaLista = useMemo(
    () =>
      [...new Set((todos ?? []).flatMap((x) => idiomasDosPares(x.pares)))]
        .map((codigo) => ({ valor: codigo, rotulo: nomeIdioma.get(codigo) ?? codigo }))
        .sort((a, b) => a.rotulo.localeCompare(b.rotulo, 'pt-BR')),
    [todos, nomeIdioma],
  )

  if (pessoa && !permitido) return <Navigate to="/" replace />
  const consultas = [externos, idiomas, etapas]
  // Só a falta do dado tira a tela (e a janela de cadastro junto); releitura que falha vira aviso (T-131).
  if (falhouAoCarregar(consultas))
    return <FalhaAoCarregar mensagem="Não foi possível carregar os executores externos." />
  if (!todos || !idiomas.data || !etapas.data) return <Carregando />

  const podeEditar = pessoa?.perfil === 'coordenacao'

  const colunas: Coluna<ExternoCadastro>[] = [
    { id: 'num', titulo: 'Nº', largura: '60px', celula: (x) => x.num ?? '—' },
    {
      id: 'nome',
      titulo: 'Nome',
      celula: (x) => (
        <>
          <b>{x.nome}</b>
          {!x.ativo && (
            <>
              {' '}
              <Etiqueta tom="mudo">desativado</Etiqueta>
            </>
          )}
        </>
      ),
    },
    {
      id: 'categoria',
      titulo: 'Categoria',
      celula: (x) =>
        CATEGORIAS_EXTERNO.filter((c) => x.categorias.includes(c))
          .map((c) => ROTULO_CATEGORIA_CURTO[c])
          .join(', '),
    },
    {
      id: 'pares',
      titulo: 'Pares de idioma',
      celula: (x) => (
        <>
          {x.pares.length > 0 ? paresCurto(x.pares, siglas) : <span className="aviso-texto">a preencher</span>}
          {x.variante && (
            <>
              {' '}
              <Etiqueta title="Variante específica">{x.variante}</Etiqueta>
            </>
          )}
        </>
      ),
    },
    {
      id: 'valores',
      titulo: 'Valores',
      celula: (x) => (
        <span className="nota-celula">
          {textoValores(x.regras, nomesEtapas).map((linha) => (
            <span key={linha} className="linha-celula">
              {linha}
            </span>
          ))}
        </span>
      ),
    },
    {
      id: 'pagar',
      titulo: 'Quando pagar',
      celula: (x) => (
        <span className="nota-celula">{textoPagamento(x.pagamento.modo, x.pagamento.dias, x.pagamento.texto)}</span>
      ),
    },
    { id: 'obs', titulo: 'Observações', celula: (x) => <span className="nota-celula">{x.obs ?? ''}</span> },
    ...(podeEditar
      ? [
          {
            id: 'editar',
            titulo: '',
            largura: '1%',
            celula: (x: ExternoCadastro) => (
              <Botao tamanho="linha" onClick={() => setAberto(x)}>
                Editar
              </Botao>
            ),
          },
        ]
      : []),
  ]

  return (
    <>
      <div className="cabecalho-tela">
        <h1>Executores Externos</h1>
        {podeEditar && (
          <Botao variante="primario" onClick={() => setAberto(null)}>
            + Novo executor externo
          </Botao>
        )}
      </div>

      {consultas.some((c) => c.isError) && (
        <p className="erro" role="alert">
          Não foi possível atualizar os executores externos.
        </p>
      )}

      <div className="filtros">
        <CampoTexto rotulo="Buscar" tipo="text" value={busca} onChange={(e) => setBusca(e.target.value)} />
        <CampoSelecao
          rotulo="Idioma"
          opcoes={[{ valor: '', rotulo: 'Todos os idiomas' }, ...idiomasDaLista]}
          value={idioma}
          onChange={(e) => setIdioma(e.target.value)}
        />
        <fieldset className="filtros-etiquetas">
          <legend className="so-leitor">Categoria</legend>
          {[
            { valor: '' as const, rotulo: 'Todos' },
            ...CATEGORIAS_EXTERNO.map((c) => ({ valor: c, rotulo: ROTULO_CATEGORIA[c] })),
          ].map((o) => (
            <Botao
              key={o.valor}
              tamanho="pequeno"
              variante={categoria === o.valor ? 'primario' : 'neutro'}
              aria-pressed={categoria === o.valor}
              onClick={() => setCategoria(o.valor)}
            >
              {o.rotulo}
            </Botao>
          ))}
        </fieldset>
        <CaixaMarcar
          rotulo="Mostrar desativados"
          checked={mostrarDesativados}
          onChange={(e) => setMostrarDesativados(e.target.checked)}
        />
        <span className="nota">{lista.length} pessoa(s)</span>
      </div>

      <section className="card bloco">
        <Tabela
          colunas={colunas}
          linhas={lista}
          chave={(x) => x.id}
          aoClicarLinha={(x) => setAberto(x)}
          vazio="Ninguém neste filtro."
        />
      </section>

      {aberto !== undefined && (
        <JanelaExterno
          // reabre limpa a cada cadastro (o formulário nasce do que está gravado)
          key={aberto?.id ?? 'novo'}
          externo={aberto}
          externos={todos}
          aoFechar={() => setAberto(undefined)}
        />
      )}
    </>
  )
}
