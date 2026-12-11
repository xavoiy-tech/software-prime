import { type ReactNode, useState } from 'react'
import { falhouAoCarregar } from '@/app/orcamentos/formulario/carregamento'
import { Botao, Carregando, type Coluna, Etiqueta, EtiquetaEtapa, FalhaAoCarregar, Tabela, useAviso } from '@/app/ui'
import { ausenteNoDia } from '@/domain/ausencia'
import { hoje } from '@/domain/diasUteis'
import { type Capacidade, separarEquipe, type TipoEtapa } from '@/domain/equipe'
import { useAuth } from '@/lib/auth'
import {
  mensagemDeErro,
  type PessoaCadastro,
  useCapacidades,
  useDefinirAtivo,
  useFuncoes,
  usePessoas,
  useTiposEtapa,
} from '@/lib/equipe'
import { PessoaInternaForm } from './PessoaInternaForm'
import { ROTULO_PERFIL, SEM_ACESSO } from './rotulos'

/** Siglas das etapas da pessoa, na ordem padrão. */
function etapasDa(pessoaId: string, capacidades: Capacidade[], tiposEtapa: TipoEtapa[]): string[] {
  const minhas = new Set(capacidades.filter((c) => c.ativo && c.pessoaId === pessoaId).map((c) => c.etapaCod))
  return tiposEtapa.filter((t) => minhas.has(t.codigo)).map((t) => t.codigo)
}

interface Props {
  /** Conteúdo entre o cabeçalho e os blocos do cadastro. */
  children?: ReactNode
  /** Só o cabeçalho e o conteúdo: a coordenação está vendo o trabalho de uma pessoa (T-82). */
  semBlocos?: boolean
  /** "Processos abertos" por pessoa; ausente = ainda não lido. */
  processosAbertos?: ReadonlyMap<string, number>
}

/** Executores Internos da coordenação: cadastro da equipe (a RLS garante a permissão no banco). */
export function CadastroEquipe({ children, semBlocos = false, processosAbertos }: Props) {
  const { pessoa: eu } = useAuth()
  const { avisar, avisarErro } = useAviso()
  const pessoas = usePessoas()
  const funcoes = useFuncoes()
  const tiposEtapa = useTiposEtapa()
  const capacidades = useCapacidades(true)
  const definirAtivo = useDefinirAtivo()
  // undefined = fechado; null = nova pessoa
  const [aberta, setAberta] = useState<PessoaCadastro | null | undefined>(undefined)

  const consultas = [pessoas, funcoes, tiposEtapa, capacidades]
  // Só a falta do dado tira a tela (e a janela do job aberta dentro dela); releitura que falha vira aviso (T-130).
  if (falhouAoCarregar(consultas)) return <FalhaAoCarregar mensagem="Não foi possível carregar a equipe." />
  if (!pessoas.data || !funcoes.data || !tiposEtapa.data || !capacidades.data || !eu) return <Carregando />

  const listaPessoas = pessoas.data
  const listaFuncoes = funcoes.data
  const listaEtapas = tiposEtapa.data
  const listaCapacidades = capacidades.data
  const { execucao, administrativa, inativos } = separarEquipe(listaPessoas, listaFuncoes)

  const colNum: Coluna<PessoaCadastro> = {
    id: 'num',
    titulo: 'Nº',
    largura: '60px',
    celula: (p) => p.num ?? '—',
  }
  const colNome: Coluna<PessoaCadastro> = {
    id: 'nome',
    titulo: 'Nome',
    celula: (p) => (
      <>
        <b>{p.nome}</b>
        {p.id === eu.id && (
          <>
            {' '}
            <Etiqueta tom="ok">você</Etiqueta>
          </>
        )}
        {p.ativo && ausenteNoDia({ de: p.ausenteDe, ate: p.ausenteAte }, hoje()) && (
          <>
            {' '}
            <Etiqueta tom="alerta">Ausente</Etiqueta>
          </>
        )}
      </>
    ),
  }
  const colFuncao: Coluna<PessoaCadastro> = { id: 'funcao', titulo: 'Função', celula: (p) => p.funcao ?? '' }
  const colEtapas: Coluna<PessoaCadastro> = {
    id: 'etapas',
    titulo: 'Etapas',
    celula: (p) => (
      <span className="lista-etapas">
        {etapasDa(p.id, listaCapacidades, listaEtapas).map((s) => (
          <EtiquetaEtapa key={s} sigla={s} />
        ))}
      </span>
    ),
  }
  const colAcesso: Coluna<PessoaCadastro> = {
    id: 'acesso',
    titulo: 'Acesso',
    celula: (p) => (p.perfil ? ROTULO_PERFIL[p.perfil] : SEM_ACESSO),
  }
  const colAbertos: Coluna<PessoaCadastro> = {
    id: 'abertos',
    titulo: 'Processos abertos',
    numerica: true,
    celula: (p) => (processosAbertos ? (processosAbertos.get(p.id) ?? 0) : '…'),
  }
  const colEditar: Coluna<PessoaCadastro> = {
    id: 'editar',
    titulo: '',
    largura: '1%',
    celula: (p) => (
      <Botao tamanho="linha" onClick={() => setAberta(p)}>
        Editar
      </Botao>
    ),
  }
  const colReativar: Coluna<PessoaCadastro> = {
    id: 'reativar',
    titulo: '',
    largura: '1%',
    celula: (p) => (
      <Botao tamanho="linha" disabled={definirAtivo.isPending} onClick={() => reativar(p)}>
        Reativar
      </Botao>
    ),
  }

  async function reativar(p: PessoaCadastro) {
    try {
      await definirAtivo.mutateAsync({ id: p.id, ativo: true })
      avisar('Pessoa reativada')
    } catch (erro) {
      avisarErro(mensagemDeErro(erro))
    }
  }

  return (
    <>
      <div className="cabecalho-tela">
        <h1>Executores Internos</h1>
        <Botao variante="primario" onClick={() => setAberta(null)}>
          + Novo executor interno
        </Botao>
      </div>

      {consultas.some((c) => c.isError) && (
        <p className="erro" role="alert">
          Não foi possível atualizar a equipe.
        </p>
      )}

      {children}

      {!semBlocos && (
        <section className="card bloco">
          <h3>Cadastro da equipe interna</h3>
          <Tabela
            colunas={[colNum, colNome, colFuncao, colEtapas, colAcesso, colAbertos, colEditar]}
            linhas={execucao}
            chave={(p) => p.id}
            vazio="Ninguém cadastrado."
          />
        </section>
      )}

      {!semBlocos && administrativa.length > 0 && (
        <section className="card bloco">
          <h3>Equipe administrativa</h3>
          <Tabela
            colunas={[colNum, colNome, colFuncao, colAcesso, colEditar]}
            linhas={administrativa}
            chave={(p) => p.id}
            vazio="Ninguém cadastrado."
          />
        </section>
      )}

      {!semBlocos && inativos.length > 0 && (
        <details className="card bloco recolhido">
          <summary>
            <h3>Inativos</h3>
          </summary>
          <Tabela
            colunas={[colNum, colNome, colFuncao, colReativar]}
            linhas={inativos}
            chave={(p) => p.id}
            vazio="Ninguém inativo."
          />
        </details>
      )}

      {aberta !== undefined && (
        <PessoaInternaForm
          pessoa={aberta}
          pessoas={listaPessoas}
          funcoes={listaFuncoes}
          tiposEtapa={listaEtapas}
          capacidades={listaCapacidades}
          eu={eu.id}
          aoFechar={() => setAberta(undefined)}
        />
      )}
    </>
  )
}
